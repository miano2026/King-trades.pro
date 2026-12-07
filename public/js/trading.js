(() => {
  const $ = id => document.getElementById(id);
  const panel = document.createElement("section");
  panel.className = "panel";
  panel.id = "deriv-demo-terminal";
  panel.style.margin = "18px 0";
  panel.innerHTML = `
    <div class="panel-heading"><div><div class="panel-kicker">DERIV EXECUTION · DEMO FIRST</div><h3>Demo trading terminal</h3></div><span class="status-tag amber" id="dtStatus">NOT CONNECTED</span></div>
    <p class="panel-description">Connect an authorised Deriv demo account, request a live price proposal, then confirm each practice order. Real accounts are not enabled here.</p>
    <div class="strategy-fields">
      <label>DEMO ACCOUNT<select id="dtAccount"><option value="">Connect Deriv to load demo accounts</option></select></label>
      <label>MARKET<select id="dtMarket"><option value="R_10">Volatility 10</option><option value="R_25">Volatility 25</option><option value="R_50">Volatility 50</option><option value="R_75">Volatility 75</option><option value="R_100">Volatility 100</option></select></label>
      <label>CONTRACT<select id="dtContract"><option value="DIGITOVER">Digit Over</option><option value="DIGITUNDER">Digit Under</option></select></label>
      <label>BARRIER DIGIT<input id="dtBarrier" type="number" min="0" max="9" value="5"></label>
      <label>STAKE (<span id="dtCurrency">USD</span>)<input id="dtStake" type="number" min="0.35" step="0.01" value="1"></label>
      <label>DURATION (TICKS)<input id="dtDuration" type="number" min="1" max="10" value="1"></label>
    </div>
    <div class="strategy-actions" style="flex-wrap:wrap">
      <button class="primary-button" id="dtConnect">Connect demo session</button>
      <button class="outline-action" id="dtQuote" disabled>Get price proposal</button>
      <button class="primary-button" id="dtBuy" disabled>Confirm demo purchase</button>
    </div>
    <div class="paper-result" id="dtProposal">No proposal requested yet.</div>
    <div class="paper-result" id="dtTrade">No demo trade placed in this session.</div>
    <p class="disclaimer">Demo account only. Every purchase requires a separate confirmation. Never enter or share your Deriv password or API token on this page.</p>`;
  const target = document.querySelector("#manual-trader .manual-panel");
  if (!target || document.getElementById("deriv-demo-terminal")) return;
  target.after(panel);
  let ws = null, req = 100, pendingProposal = null, currentContract = null, currency = "USD";
  const status = (s, msg) => { $("dtStatus").textContent=s; if(msg) $("dtProposal").textContent=msg; };
  const send = obj => { if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error("Demo trading session is not connected."); ws.send(JSON.stringify({...obj, req_id:++req})); };
  async function loadAccounts() {
    const res = await fetch("/api/session",{cache:"no-store"});
    const data = await res.json();
    const select=$("dtAccount"); select.replaceChildren();
    const demos=(data.accounts||[]).filter(a=>String(a.accountType||"").toLowerCase()==="demo");
    if(!data.connected){select.add(new Option("Connect Deriv first",""));status("NOT CONNECTED");return;}
    if(!demos.length){select.add(new Option("No demo account returned by Deriv",""));status("ACCOUNT CHECK");return;}
    demos.forEach(a=>select.add(new Option((a.loginId||a.accountId)+" · "+(a.currency||"USD"),a.accountId)));
    currency=demos[0].currency||"USD";$("dtCurrency").textContent=currency;
    status("AUTHORISED","Demo account found. Select it and connect the trading session.");
  }
  $("dtConnect").addEventListener("click",async()=>{
    try {
      const accountId=$("dtAccount").value;
      if(!accountId) throw new Error("Connect Deriv and select a demo account first.");
      status("CONNECTING","Requesting a secure, one-time Deriv WebSocket login…");
      const response=await fetch("/api/account/otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId})});
      const payload=await response.json();
      if(!response.ok||!payload.url) throw new Error(payload.error||"Could not create Deriv session.");
      if(ws) ws.close();
      ws=new WebSocket(payload.url);
      ws.addEventListener("open",()=>{status("DEMO ONLINE","Authenticated demo session connected. Request a price proposal.");$("dtQuote").disabled=false;});
      ws.addEventListener("message",event=>{
        let m;try{m=JSON.parse(event.data)}catch{return}
        if(m.error){status("API ERROR",m.error.message||"Deriv request failed.");$("dtBuy").disabled=true;return;}
        if(m.proposal){pendingProposal=m.proposal;$("dtProposal").textContent="Live proposal received · Ask price: "+m.proposal.ask_price+" "+currency+" · Payout: "+(m.proposal.payout??"—")+" · Review then confirm below.";$("dtBuy").disabled=false;}
        if(m.buy){currentContract=m.buy.contract_id;$("dtTrade").textContent="Demo contract purchased · Contract ID "+currentContract+" · Buy price "+m.buy.buy_price+" "+currency+". Waiting for contract updates…";$("dtBuy").disabled=true;send({proposal_open_contract:1,contract_id:currentContract,subscribe:1});}
        if(m.proposal_open_contract){const c=m.proposal_open_contract;$("dtTrade").textContent="Contract "+(c.contract_id||currentContract)+" · Status: "+(c.status||"open")+" · P/L: "+(c.profit??"—")+" "+currency+(c.is_sold?" · Settled":"");}
      });
      ws.addEventListener("close",()=>{status("DISCONNECTED","Deriv demo session closed. Reconnect to continue.");$("dtQuote").disabled=true;$("dtBuy").disabled=true;});
      ws.addEventListener("error",()=>status("CONNECTION ERROR","The authenticated Deriv connection failed. Reconnect and try again."));
    } catch(e){status("ERROR",e.message);}
  });
  $("dtQuote").addEventListener("click",()=>{
    try{
      const barrier=Number($("dtBarrier").value),stake=Number($("dtStake").value),duration=Number($("dtDuration").value);
      if(!Number.isInteger(barrier)||barrier<0||barrier>9||!Number.isFinite(stake)||stake<0.35||!Number.isInteger(duration)||duration<1||duration>10)throw new Error("Check barrier (0–9), stake (minimum 0.35), and duration (1–10 ticks).");
      pendingProposal=null;$("dtBuy").disabled=true;
      send({proposal:1,amount:stake,basis:"stake",contract_type:$("dtContract").value,currency, duration,duration_unit:"t",underlying_symbol:$("dtMarket").value,barrier:String(barrier)});
      $("dtProposal").textContent="Requesting a live price proposal…";
    }catch(e){$("dtProposal").textContent=e.message;}
  });
  $("dtBuy").addEventListener("click",()=>{
    if(!pendingProposal?.id)return;
    if(!confirm("Confirm this DEMO purchase? This sends an order to your Deriv demo account, not a real account."))return;
    try{send({buy:pendingProposal.id,price:Number(pendingProposal.ask_price)});pendingProposal=null;$("dtBuy").disabled=true;$("dtProposal").textContent="Demo purchase submitted. Waiting for Deriv confirmation…";}
    catch(e){$("dtTrade").textContent=e.message;}
  });
  loadAccounts().catch(()=>status("ERROR","Could not load Deriv account information."));
  document.getElementById("connectBtn")?.addEventListener("click",()=>setTimeout(()=>loadAccounts().catch(()=>{}),1800));
})();