const $ = (id) => document.getElementById(id);
const symbols = ["R_10", "R_25", "R_50", "R_75", "R_100"];
const labels = { R_10:"Volatility 10", R_25:"Volatility 25", R_50:"Volatility 50", R_75:"Volatility 75", R_100:"Volatility 100" };
const history = Object.fromEntries(symbols.map(s => [s, []]));
const latest = {};
const pipSizes = {};
let selected = "R_10";
let socket;
let reconnectTimer = null;
let connectTimeout = null;
let reconnectDelay = 1500;
let activeSubscription = null;
let activeHistoryRequest = 0;
let requestCounter = 10;
let chartMode = "line";
let tickTotal = 0;
let appId = "";
let paperTest = null;

async function init() {
  try {
    const config = await fetch("/api/config", {cache:"no-store"}).then(r => r.json());
    appId = config.appId || "";
  } catch {}
  $("connectBtn").addEventListener("click", async () => {
    const connected = $("connectBtn").dataset.connected === "true";
    if (connected) {
      await fetch("/api/disconnect", {method:"POST"});
      updateAccountUI({connected:false});
    } else {
      window.location.href = "/auth/deriv";
    }
  });
  await refreshAccountState();
  const params = new URLSearchParams(window.location.search);
  if (params.get("deriv") === "connected") {
    await refreshAccountState();
    history.replaceState({}, "", window.location.pathname);
  } else if (params.get("deriv") === "error") {
    alert("Deriv connection was not completed. Please try again and approve the requested permissions.");
    history.replaceState({}, "", window.location.pathname);
  }
  $("marketSelect").addEventListener("change", e => selectMarket(e.target.value));
  document.querySelectorAll(".market-row").forEach(btn => btn.addEventListener("click", () => selectMarket(btn.dataset.symbol)));
  document.querySelectorAll(".chart-toggle").forEach(btn => btn.addEventListener("click", () => {
    chartMode = btn.dataset.mode;
    document.querySelectorAll(".chart-toggle").forEach(b => b.classList.toggle("active", b === btn));
    drawChart();
  }));
  $("paperStart").addEventListener("click", startPaperTest);
  $("balanceInput").addEventListener("input", updateRisk);
  $("riskInput").addEventListener("input", updateRisk);
  updateRisk();
  resizeChart();
  window.addEventListener("resize", resizeChart);
  connectFeed();
}

function connectFeed() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (connectTimeout) { clearTimeout(connectTimeout); connectTimeout = null; }
  try {
    $("feedDot").classList.remove("on");
    $("feedLabel").textContent = "Connecting to Deriv public data…";
    const ws = new WebSocket("wss://api.derivws.com/trading/v1/options/ws/public");
    socket = ws;

    connectTimeout = setTimeout(() => {
      if (ws.readyState === WebSocket.CONNECTING) {
        $("feedLabel").textContent = "Connection timed out · retrying…";
        ws.close();
      }
    }, 12000);

    ws.addEventListener("open", () => {
      if (connectTimeout) { clearTimeout(connectTimeout); connectTimeout = null; }
      reconnectDelay = 1500;
      $("feedDot").classList.add("on");
      $("feedLabel").textContent = "Connected · loading recent prices…";
      loadMarket(selected);
    });

    ws.addEventListener("message", event => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.error) {
        $("feedLabel").textContent = "Market data error · " + (data.error.message || "try again");
        $("chartEmpty").style.display = "grid";
        $("chartEmpty").textContent = data.error.message || "Deriv returned a market data error.";
        return;
      }
      if (data.msg_type === "history" && data.history && data.req_id === activeHistoryRequest) {
        const prices = data.history.prices || [];
        const times = data.history.times || [];
        if (Number.isInteger(Number(data.pip_size))) pipSizes[selected] = Number(data.pip_size);
        history[selected] = prices.map((price, i) => ({
          quote: Number(price),
          epoch: Number(times[i]) || Date.now() / 1000
        })).filter(point => Number.isFinite(point.quote)).slice(-100);
        if (history[selected].length) {
          const last = history[selected][history[selected].length - 1];
          latest[selected] = last;
          $("feedLabel").textContent = "Live market feed connected";
          $("chartEmpty").style.display = "none";
          $("latestQuote").textContent = formatQuote(last.quote);
          $("chartPrice").textContent = formatQuote(last.quote);
          $("quoteTime").textContent = new Date(last.epoch * 1000).toLocaleTimeString();
          drawChart();
          updateDigitStats();
        }
      }
      if (data.msg_type === "tick" && data.tick) {
        if (data.subscription?.id) activeSubscription = data.subscription.id;
        handleTick(data.tick);
      }
    });

    ws.addEventListener("close", () => {
      if (ws !== socket) return;
      if (connectTimeout) { clearTimeout(connectTimeout); connectTimeout = null; }
      activeSubscription = null;
      $("feedDot").classList.remove("on");
      $("feedLabel").textContent = "Feed disconnected · reconnecting…";
      $("chartEmpty").style.display = "grid";
      $("chartEmpty").textContent = "Reconnecting to live market data…";
      scheduleFeedReconnect();
    });

    ws.addEventListener("error", () => {
      if (ws !== socket) return;
      $("feedDot").classList.remove("on");
      $("feedLabel").textContent = "Connection issue · retrying…";
    });
  } catch {
    $("feedLabel").textContent = "Feed unavailable · retrying…";
    scheduleFeedReconnect();
  }
}

function scheduleFeedReconnect() {
  if (reconnectTimer) return;
  const delay = reconnectDelay;
  reconnectDelay = Math.min(reconnectDelay * 2, 20000);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectFeed();
  }, delay);
}

function loadMarket(symbol) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (activeSubscription) {
    socket.send(JSON.stringify({forget: activeSubscription}));
    activeSubscription = null;
  }
  history[symbol] = [];
  $("chartEmpty").style.display = "grid";
  $("chartEmpty").textContent = "Loading recent " + labels[symbol] + " prices…";
  $("feedLabel").textContent = "Loading " + labels[symbol] + " market data…";
  const historyReq = ++requestCounter;
  activeHistoryRequest = historyReq;
  socket.send(JSON.stringify({
    ticks_history: symbol,
    count: 100,
    end: "latest",
    style: "ticks",
    req_id: historyReq
  }));
  socket.send(JSON.stringify({
    ticks: symbol,
    subscribe: 1,
    req_id: ++requestCounter
  }));
}

function handleTick(tick) {
  const symbol = tick.symbol;
  if (!symbols.includes(symbol)) return;
  const quote = Number(tick.quote);
  if (!Number.isFinite(quote)) return;
  if (Number.isInteger(Number(tick.pip_size))) pipSizes[symbol] = Number(tick.pip_size);
  const item = {quote, epoch: tick.epoch || Date.now()/1000};
  latest[symbol] = item;
  history[symbol].push(item);
  if (history[symbol].length > 100) history[symbol].shift();
  tickTotal++;
  const price = formatQuote(quote, symbol);
  const row = document.querySelector(`.market-row[data-symbol="${symbol}"] strong`);
  if (row) row.textContent = price;
  $("tickCount").textContent = tickTotal + " updates";
  if (paperTest && symbol === paperTest.symbol) processPaperTick(item);
  if (symbol === selected) {
    $("latestQuote").textContent = price;
    $("chartPrice").textContent = price;
    $("lastDigit").textContent = String(price).replace(/\D/g,"").slice(-1) || "—";
    $("quoteTime").textContent = new Date(item.epoch * 1000).toLocaleTimeString();
    $("chartEmpty").style.display = "none";
    drawChart();
    updateDigitStats();
  }
}
function formatQuote(n, symbol = selected) {
  const precision = Number.isInteger(pipSizes[symbol]) ? Math.min(10, Math.max(0, pipSizes[symbol])) : 3;
  return Number(n).toFixed(precision);
}
function selectMarket(symbol) {
  selected = symbol;
  $("marketSelect").value = symbol;
  $("selectedMarket").textContent = labels[symbol];
  document.querySelectorAll(".market-row").forEach(btn => btn.classList.toggle("selected", btn.dataset.symbol === symbol));
  const item = latest[symbol];
  $("latestQuote").textContent = item ? formatQuote(item.quote) : "—";
  $("chartPrice").textContent = item ? formatQuote(item.quote) : "—";
  $("lastDigit").textContent = item ? formatQuote(item.quote).replace(/\D/g,"").slice(-1) : "—";
  $("quoteTime").textContent = item ? new Date(item.epoch*1000).toLocaleTimeString() : "Waiting for market feed";
  drawChart();
  updateDigitStats();
  if (socket && socket.readyState === WebSocket.OPEN) loadMarket(symbol);
}
function resizeChart() {
  const canvas = $("priceChart");
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, rect.width * ratio);
  canvas.height = Math.max(1, rect.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio,0,0,ratio,0,0);
  drawChart();
}
function drawChart() {
  const canvas = $("priceChart");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0,0,w,h);
  ctx.strokeStyle = "#1d3046"; ctx.lineWidth = 1;
  for (let i=1;i<5;i++){const y=h*i/5;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  const points = history[selected] || [];
  if (points.length < 2) return;
  const values = points.map(p=>p.quote);
  const min = Math.min(...values), max = Math.max(...values);
  const spread = max-min || 1;
  const xy = values.map((v,i)=>({x: i/(Math.max(1,values.length-1))*w, y:h-12-((v-min)/spread)*(h-24)}));
  if (chartMode === "line") {
    ctx.beginPath(); xy.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
    ctx.strokeStyle="#35e0cf";ctx.lineWidth=2;ctx.stroke();
    const last=xy[xy.length-1];ctx.fillStyle="#35e0cf";ctx.beginPath();ctx.arc(last.x,last.y,3,0,Math.PI*2);ctx.fill();
  } else {
    // Build true OHLC candles from 10-second tick buckets.
    const buckets = new Map();
    points.forEach(point => {
      const key = Math.floor(point.epoch / 10);
      const candle = buckets.get(key);
      if (!candle) buckets.set(key, {open:point.quote,high:point.quote,low:point.quote,close:point.quote});
      else { candle.high=Math.max(candle.high,point.quote); candle.low=Math.min(candle.low,point.quote); candle.close=point.quote; }
    });
    const candles = Array.from(buckets.values());
    const lo = Math.min(...candles.map(c=>c.low)), hi = Math.max(...candles.map(c=>c.high));
    const range = hi-lo || 1, step = w/Math.max(candles.length,1), candleW=Math.max(2,step*.58);
    candles.forEach((c,i) => {
      const x=(i+.5)*step, y=v=>h-12-((v-lo)/range)*(h-24);
      const rising=c.close>=c.open, color=rising?"#4fdb9b":"#ff7185";
      ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=1;
      ctx.beginPath();ctx.moveTo(x,y(c.high));ctx.lineTo(x,y(c.low));ctx.stroke();
      const top=Math.min(y(c.open),y(c.close)), body=Math.max(2,Math.abs(y(c.open)-y(c.close)));
      ctx.fillRect(x-candleW/2,top,candleW,body);
    });
  }
}
function updateDigitStats() {
  const values = history[selected].slice(-100).map(p => Number(formatQuote(p.quote).replace(/\D/g,"").slice(-1))).filter(Number.isFinite);
  if (!values.length) return;
  const counts = Array(10).fill(0); values.forEach(n=>counts[n]++);
  $("digitStats").innerHTML = counts.map((n,i)=>`<div class="digit-cell"><b>${i}</b><small>${Math.round(n/values.length*100)}%</small></div>`).join("");
  const max = Math.max(...counts), digit = counts.indexOf(max);
  $("insightText").textContent = `In the last ${values.length} displayed ticks, digit ${digit} appeared most often (${Math.round(max/values.length*100)}%). This is a historical description, not a prediction of the next tick.`;
}
function updateRisk() {
  const balance = Math.max(0, Number($("balanceInput").value)||0);
  const risk = Math.min(100, Math.max(0, Number($("riskInput").value)||0));
  $("riskAmount").textContent = "$" + (balance*risk/100).toFixed(2);
}
init();

function startPaperTest() {
  try { if (JSON.parse(localStorage.getItem("kingtrades.safety.v1") || "{}").stopped) { $("paperResult").textContent = "Emergency STOP is ON. Turn it off in Automation & safety controls before starting a practice test."; return; } } catch {}
  if (paperTest) {
    $("paperState").textContent = "A paper test is already running";
    return;
  }
  const barrier = Number($("paperBarrier").value);
  const duration = Number($("paperDuration").value);
  const stake = Number($("paperStake").value);
  const contract = $("paperContract").value;
  if (!Number.isInteger(barrier) || barrier < 0 || barrier > 9 ||
      !Number.isInteger(duration) || duration < 1 || duration > 100 ||
      !Number.isFinite(stake) || stake < 0.35) {
    $("paperResult").textContent = "Check your settings: barrier 0–9, duration 1–100 ticks, and practice stake at least $0.35.";
    return;
  }
  paperTest = {symbol:selected, contract, barrier, duration, stake, seen:0};
  $("paperState").textContent = "Running · " + labels[selected];
  $("paperResult").textContent = "Paper test started. Waiting for " + duration + " new ticks on " + labels[selected] + ".";
  $("paperStart").textContent = "Test running…";
  $("paperStart").disabled = true;
}
window.addEventListener("kingtrades:emergency-stop", () => {
  if (paperTest) {
    paperTest = null;
    $("paperState").textContent = "Stopped · practice test cancelled";
    $("paperResult").textContent = "Emergency STOP cancelled the active paper test. No real trade was placed.";
    $("paperStart").disabled = true;
    $("paperStart").textContent = "Practice stopped";
  }
});
function processPaperTick(item) {
  if (!paperTest) return;
  paperTest.seen++;
  const digit = Number(formatQuote(item.quote, paperTest.symbol).replace(/\D/g,"").slice(-1));
  $("paperResult").textContent = "Tick " + paperTest.seen + " of " + paperTest.duration + " · latest digit: " + digit;
  if (paperTest.seen < paperTest.duration) return;
  const test = paperTest;
  const won = test.contract === "over" ? digit > test.barrier : digit < test.barrier;
  paperTest = null;
  $("paperState").textContent = "Completed · " + labels[test.symbol];
  $("paperStart").disabled = false;
  $("paperStart").textContent = "Run another paper test";
  $("paperResult").textContent = (won ? "HYPOTHETICAL WIN" : "HYPOTHETICAL LOSS") +
    " · Final digit " + digit + " · " + (test.contract === "over" ? "Over " : "Under ") +
    test.barrier + " · " + test.duration + " ticks · Practice stake $" + test.stake.toFixed(2) +
    ". No payout or profit is calculated; this was not a real trade.";
}


async function refreshAccountState() {
  try {
    const response = await fetch("/api/session", {cache:"no-store"});
    const data = await response.json();
    updateAccountUI(data);
  } catch {
    updateAccountUI({connected:false});
  }
}
function updateAccountUI(data) {
  const connected = Boolean(data.connected);
  $("connectBtn").textContent = connected ? "Disconnect Deriv" : "Connect Deriv";
  $("connectBtn").dataset.connected = String(connected);
  $("accountState").textContent = connected ? "Deriv connected" : "Not connected";
  $("accountValue").textContent = connected ? "Connected" : "Not linked";
  const mini = document.querySelector(".account-mini small");
  if (mini) {
    const first = data.accounts && data.accounts[0];
    mini.textContent = connected
      ? (first?.loginId ? "Account " + first.loginId : "Authorised · account data loading")
      : "Connect your Deriv account";
  }
}
