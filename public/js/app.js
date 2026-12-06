const $ = (id) => document.getElementById(id);
const symbols = ["R_10", "R_25", "R_50", "R_75", "R_100"];
const labels = { R_10:"Volatility 10", R_25:"Volatility 25", R_50:"Volatility 50", R_75:"Volatility 75", R_100:"Volatility 100" };
const history = Object.fromEntries(symbols.map(s => [s, []]));
const latest = {};
let selected = "R_10";
let socket;
let chartMode = "line";
let tickTotal = 0;
let appId = "";

async function init() {
  try {
    const config = await fetch("/api/config", {cache:"no-store"}).then(r => r.json());
    appId = config.appId || "";
  } catch {}
  $("connectBtn").addEventListener("click", () => {
    if (!appId) {
      alert("Deriv account sign-in is not ready yet. The owner must register a Deriv OAuth app and add its App ID to the hosting environment first.");
      return;
    }
    window.location.href = "/auth/deriv";
  });
  $("marketSelect").addEventListener("change", e => selectMarket(e.target.value));
  document.querySelectorAll(".market-row").forEach(btn => btn.addEventListener("click", () => selectMarket(btn.dataset.symbol)));
  document.querySelectorAll(".chart-toggle").forEach(btn => btn.addEventListener("click", () => {
    chartMode = btn.dataset.mode;
    document.querySelectorAll(".chart-toggle").forEach(b => b.classList.toggle("active", b === btn));
    drawChart();
  }));
  $("balanceInput").addEventListener("input", updateRisk);
  $("riskInput").addEventListener("input", updateRisk);
  updateRisk();
  resizeChart();
  window.addEventListener("resize", resizeChart);
  if (appId) connectFeed();
  else $("chartEmpty").textContent = "Add your Deriv App ID in hosting settings to start the public feed.";
}

function connectFeed() {
  try {
    socket = new WebSocket(`wss://api.derivws.com/trading/v1/options/ws/public?app_id=${encodeURIComponent(appId)}`);
    socket.addEventListener("open", () => {
      $("feedDot").classList.add("on");
      $("feedLabel").textContent = "Market feed connected";
      $("chartEmpty").style.display = "none";
      symbols.forEach((symbol, index) => setTimeout(() => socket?.readyState === 1 && socket.send(JSON.stringify({ticks: symbol, subscribe: 1})), index * 180));
    });
    socket.addEventListener("message", event => {
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.error) { $("chartEmpty").style.display = "grid"; $("chartEmpty").textContent = data.error.message || "Market feed error"; return; }
      if (data.tick) handleTick(data.tick);
    });
    socket.addEventListener("close", () => {
      $("feedDot").classList.remove("on");
      $("feedLabel").textContent = "Market feed offline";
      $("chartEmpty").style.display = "grid";
      $("chartEmpty").textContent = "Market feed disconnected. Refresh to reconnect.";
    });
    socket.addEventListener("error", () => {
      $("feedDot").classList.remove("on");
      $("feedLabel").textContent = "Feed connection issue";
    });
  } catch {
    $("feedLabel").textContent = "Feed unavailable";
  }
}

function handleTick(tick) {
  const symbol = tick.symbol;
  if (!symbols.includes(symbol)) return;
  const quote = Number(tick.quote);
  if (!Number.isFinite(quote)) return;
  const item = {quote, epoch: tick.epoch || Date.now()/1000};
  latest[symbol] = item;
  history[symbol].push(item);
  if (history[symbol].length > 100) history[symbol].shift();
  tickTotal++;
  const price = formatQuote(quote);
  const row = document.querySelector(`.market-row[data-symbol="${symbol}"] strong`);
  if (row) row.textContent = price;
  $("tickCount").textContent = tickTotal + " updates";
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
function formatQuote(n) { return n.toFixed(3); }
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
    const step = w/Math.max(points.length,30), candleW=Math.max(2,step*.58);
    xy.forEach((p,i)=>{const prev=xy[Math.max(0,i-1)];const up=points[i].quote>=points[Math.max(0,i-1)].quote;ctx.strokeStyle=up?"#4fdb9b":"#ff7185";ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.moveTo(p.x,p.y-5);ctx.lineTo(p.x,p.y+5);ctx.stroke();ctx.fillRect(p.x-candleW/2,Math.min(p.y,prev.y),candleW,Math.max(2,Math.abs(p.y-prev.y)));});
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
