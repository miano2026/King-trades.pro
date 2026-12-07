(() => {
  const $ = id => document.getElementById(id);
  const presets = {
    cautious:{contract:"under",barrier:8,duration:5,stake:.35,note:"Conservative practice preset; not a recommended live strategy."},
    balanced:{contract:"over",barrier:4,duration:5,stake:.5,note:"Balanced practice example; outcomes vary."},
    quick:{contract:"under",barrier:7,duration:1,stake:.35,note:"One-tick practice example; highly variable."}
  };
  const sidebar = document.querySelector(".primary-nav");
  if (sidebar) {
    const links = [["#bot-studio","Bot studio","⌘"],["#ai-analyst","AI analyst","✧"],["#journal","Paper journal","▤"]];
    links.forEach(([href,label,icon]) => {
      if (sidebar.querySelector('a[href="'+href+'"]')) return;
      const a=document.createElement("a");a.className="nav";a.href=href;
      const mark=document.createElement("span");mark.className="nav-icon";mark.textContent=icon;
      a.append(mark,document.createTextNode(label));sidebar.appendChild(a);
    });
  }
  const strategy=$("strategy");
  if (!strategy) return;
  const section=document.createElement("section");
  section.className="module-grid";
  section.innerHTML =
    '<article class="module-card" id="bot-studio"><div class="panel-kicker">BOT WORKSPACE · PRACTICE ONLY</div><h3>Bot studio</h3><p>Choose a starter template to prefill Strategy Lab. This version does not run a live bot or place orders.</p><label class="module-muted" for="botPreset">STARTER TEMPLATE</label><select id="botPreset"><option value="cautious">Cautious practice · Under 8</option><option value="balanced">Balanced practice · Over 4</option><option value="quick">One-tick practice · Under 7</option></select><p id="presetNote">Conservative practice preset; not a recommended live strategy.</p><button class="module-action" id="applyPreset">Load into Strategy Lab →</button></article>' +
    '<article class="module-card" id="ai-analyst"><div class="panel-kicker">MARKET OBSERVATIONS</div><h3>AI analyst</h3><p id="aiBrief">Waiting for enough public market ticks to describe recent activity.</p><p class="module-muted">Rule-based summary of displayed data, not an AI prediction or trade signal.</p><button class="module-action" id="refreshBrief">Refresh market brief ↻</button></article>' +
    '<article class="module-card" id="journal"><div class="panel-kicker">PAPER TEST RECORDS</div><h3>Practice journal</h3><p>Completed Strategy Lab tests are saved in this browser on this device only. Not Deriv trade history.</p><div class="journal-list" id="journalList"></div><button class="module-action" id="clearJournal">Clear paper journal</button></article>' +
    '<article class="module-card"><div class="panel-kicker">PRODUCT ROADMAP</div><h3>Advanced workspace</h3><ul><li>Deriv account centre and secure account switching</li><li>Live trading controls with an emergency stop</li><li>Trade history, performance reports and alerts</li><li>Advanced bot builder and strategy backtesting</li><li>Additional market analysis tools</li></ul><p class="module-muted">These advanced capabilities are not enabled in this version and require further secure development and testing.</p></article>';
  strategy.after(section);
  // Execution safety centre: this release deliberately does not submit real orders.
  const safety=document.createElement("section");
  safety.className="module-grid";
  safety.innerHTML =
    '<article class="module-card" id="execution-safety" style="grid-column:1/-1">' +
    '<div class="panel-kicker">EXECUTION PERMISSIONS</div><h3>Automation & safety controls</h3>' +
    '<p>Demo practice is available in Strategy Lab. Live-money execution is locked in this release until Deriv contract placement, account selection and server-side risk enforcement are verified.</p>' +
    '<div class="safety-status"><b>DEMO</b><span>Paper testing only · no real orders</span></div>' +
    '<div class="safety-status"><b>REAL</b><span>LOCKED · approval required for every trade</span></div>' +
    '<label class="module-muted" for="maxPracticeStake">MAXIMUM PAPER STAKE (USD)</label>' +
    '<input id="maxPracticeStake" type="number" min="0.35" max="100" step="0.01" value="1">' +
    '<label class="module-muted" for="dailyPracticeStop">DAILY PAPER LOSS STOP (USD)</label>' +
    '<input id="dailyPracticeStop" type="number" min="0.35" max="500" step="0.01" value="2">' +
    '<div class="safety-actions"><button class="module-action" id="saveSafety">Save practice limits</button>' +
    '<button class="module-action" id="emergencyStop" aria-pressed="false">Emergency STOP: OFF</button></div>' +
    '<p class="module-muted" id="safetyMessage" aria-live="polite">Limits are saved on this device and are not yet enforced by a live trading engine.</p></article>';
  strategy.after(safety);
  const safetyKey="kingtrades.safety.v1";
  const loadSafety=()=>{try{return JSON.parse(localStorage.getItem(safetyKey)||"{}")}catch{return {}}};
  const savedSafety=loadSafety();
  if(Number.isFinite(savedSafety.maxStake)) $("maxPracticeStake").value=savedSafety.maxStake;
  if(Number.isFinite(savedSafety.dailyStop)) $("dailyPracticeStop").value=savedSafety.dailyStop;
  let stopped=Boolean(savedSafety.stopped);
  const paintStop=()=>{
    $("emergencyStop").textContent=stopped?"Emergency STOP: ON":"Emergency STOP: OFF";
    $("emergencyStop").setAttribute("aria-pressed",String(stopped));
    $("emergencyStop").style.borderColor=stopped?"#ff7185":"";
    $("emergencyStop").style.color=stopped?"#ff9aa8":"";
  };
  paintStop();
  $("saveSafety").addEventListener("click",()=>{
    const maxStake=Number($("maxPracticeStake").value),dailyStop=Number($("dailyPracticeStop").value);
    if(!Number.isFinite(maxStake)||maxStake<0.35||maxStake>100||!Number.isFinite(dailyStop)||dailyStop<0.35||dailyStop>500){
      $("safetyMessage").textContent="Enter a maximum paper stake from $0.35–$100 and a daily paper stop from $0.35–$500.";return;
    }
    localStorage.setItem(safetyKey,JSON.stringify({maxStake,dailyStop,stopped}));
    $("safetyMessage").textContent="Practice limits saved on this device. They do not control or restrict live Deriv orders.";
  });
  $("emergencyStop").addEventListener("click",()=>{
    stopped=!stopped;
    if(stopped) window.dispatchEvent(new CustomEvent("kingtrades:emergency-stop"));
    localStorage.setItem(safetyKey,JSON.stringify({...loadSafety(),stopped}));
    paintStop();
    $("safetyMessage").textContent=stopped?"STOP is ON for the local practice workspace. No live trading engine is connected.":"STOP is OFF for the local practice workspace. Live trading remains locked.";
    if(stopped && $("paperStart")) {
      $("paperStart").disabled=true;
      $("paperState").textContent="Stopped · practice controls paused";
    } else if($("paperStart")) {
      $("paperStart").disabled=false;
      $("paperState").textContent="Ready · waiting for your test";
    }
  });

  $("botPreset").addEventListener("change",()=>{$("presetNote").textContent=presets[$("botPreset").value].note;});
  $("applyPreset").addEventListener("click",()=>{\n    if(stopped){$("paperResult").textContent="Emergency STOP is ON. Turn it off before starting another practice test.";return;}
    const p=presets[$("botPreset").value];
    $("paperContract").value=p.contract;$("paperBarrier").value=p.barrier;
    $("paperDuration").value=p.duration;$("paperStake").value=p.stake;
    $("strategy").scrollIntoView({behavior:"smooth",block:"center"});
    $("paperResult").textContent="Practice template loaded. Review settings before starting the paper test.";
  });
  const brief=()=>{
    const q=$("latestQuote")?.textContent||"—",m=$("selectedMarket")?.textContent||"selected market";
    const d=$("insightText")?.textContent||"Digit observations are collecting.";
    const t=$("tickCount")?.textContent||"0 updates";
    $("aiBrief").textContent=q==="—"?"No quote yet. Wait for the public feed to deliver live ticks.":m+" is displaying "+q+". Feed: "+t+". "+d;
  };
  $("refreshBrief").addEventListener("click",brief);
  setInterval(brief,5000);
  const key="kingtrades.paperJournal.v1";
  const read=()=>{try{return JSON.parse(localStorage.getItem(key)||"[]")}catch{return []}};
  const render=()=>{
    const list=$("journalList");list.replaceChildren();
    const entries=read();
    if(!entries.length){const empty=document.createElement("div");empty.className="module-muted";empty.textContent="No paper tests recorded yet.";list.appendChild(empty);return;}
    entries.forEach(e=>{
      const item=document.createElement("div");item.className="journal-entry";
      const title=document.createElement("b");title.textContent=e.result||"PAPER TEST";
      const detail=document.createElement("div");detail.textContent=e.detail||"";
      const time=document.createElement("span");time.className="module-muted";time.textContent=e.time||"";
      item.append(title,detail,time);list.appendChild(item);
    });
  };
  let previous="";
  const node=$("paperResult");
  new MutationObserver(()=>{
    const value=node.textContent||"";
    if(value===previous||!value.startsWith("HYPOTHETICAL "))return;
    previous=value;
    const entries=read();
    entries.unshift({result:value.startsWith("HYPOTHETICAL WIN")?"PAPER WIN":"PAPER LOSS",detail:value,time:new Date().toLocaleString()});
    try{localStorage.setItem(key,JSON.stringify(entries.slice(0,30)));}catch{}
    render();
  }).observe(node,{childList:true,subtree:true,characterData:true});
  $("clearJournal").addEventListener("click",()=>{
    if(confirm("Clear paper journal entries saved on this device?")){localStorage.removeItem(key);render();}
  });
  render();
})();