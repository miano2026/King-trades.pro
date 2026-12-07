(()=>{
 const $=id=>document.getElementById(id);
 let ws=null,req=200,active=false,accountCurrency="USD",proposalPending=false,openContract=null,tickSub=null,contractSub=null,lastTradeAt=0;
 let stats={trades:0,wins:0,losses:0,pl:0},limits={},waiting=false;
 const say=(s)=>$("botStatus").textContent=s;
 const log=(s)=>{const d=document.createElement("div");d.className="journal-entry";d.textContent=new Date().toLocaleTimeString()+" · "+s;$("botLog").prepend(d);while($("botLog").children.length>30)$("botLog").lastChild.remove();};
 const render=()=>{$("statTrades").textContent=stats.trades;$("statWins").textContent=stats.wins;$("statLosses").textContent=stats.losses;$("statPL").textContent=stats.pl.toFixed(2)+" "+accountCurrency;};
 const send=o=>{if(!ws||ws.readyState!==WebSocket.OPEN)throw Error("Deriv demo connection is closed.");ws.send(JSON.stringify({...o,req_id:++req}));};
 const config=()=>({market:$("botMarket").value,type:$("botType").value,barrier:Number($("botBarrier").value),signal:$("botSignal").value,signalDigit:Number($("botSignalDigit").value),stake:Number($("botStake").value),duration:Number($("botDuration").value),maxTrades:Number($("botMaxTrades").value),maxLoss:Number($("botMaxLoss").value),takeProfit:Number($("botTakeProfit").value),cooldown:Number($("botCooldown").value)});
 function validate(c){if(!["any","above","below","equals","even","odd"].includes(c.signal))throw Error("Choose a valid IF condition block.");if(!Number.isInteger(c.signalDigit)||c.signalDigit<0||c.signalDigit>9)throw Error("Condition digit must be from 0 to 9.");if(!Number.isInteger(c.barrier)||c.barrier<0||c.barrier>9)throw Error("Barrier must be from 0 to 9.");if(!Number.isFinite(c.stake)||c.stake<.35)throw Error("Stake must be at least 0.35.");if(!Number.isInteger(c.duration)||c.duration<1||c.duration>10)throw Error("Duration must be 1–10 ticks.");if(!Number.isInteger(c.maxTrades)||c.maxTrades<1||c.maxTrades>100)throw Error("Max trades must be 1–100.");if(!Number.isFinite(c.maxLoss)||c.maxLoss<c.stake)throw Error("Maximum session loss must be at least one stake.");if(!Number.isFinite(c.takeProfit)||c.takeProfit<=0)throw Error("Take profit must be greater than zero.");if(!Number.isInteger(c.cooldown)||c.cooldown<0||c.cooldown>300)throw Error("Cooldown must be 0–300 seconds.");}
 async function accounts(){const r=await fetch("/api/session",{cache:"no-store"}),d=await r.json(),sel=$("botAccount");sel.replaceChildren();if(!d.connected){sel.add(new Option("Connect to Deriv first",""));$("botConnection").textContent="NOT CONNECTED";return;}const demos=(d.accounts||[]).filter(a=>String(a.accountType||"").toLowerCase()==="demo");if(!demos.length){sel.add(new Option("No demo account available",""));$("botConnection").textContent="NO DEMO ACCOUNT";return;}demos.forEach(a=>sel.add(new Option((a.loginId||a.accountId)+" · "+(a.currency||"USD"),a.accountId)));accountCurrency=demos[0].currency||"USD";$("botConnection").textContent="DERIV AUTHORISED";$("botStart").disabled=false;say("Demo account found. Select it, review limits, then start.");}
 $("botConnect").onclick=async()=>{try{say("Opening secure Deriv authorisation…");location.href="/auth/deriv";}catch(e){say(e.message);}};
 $("botSave").onclick=()=>{try{const c=config();validate(c);localStorage.setItem("kt_bot_strategy",JSON.stringify(c));say("Strategy saved on this device.");}catch(e){say(e.message);}};
 $("botLoad").onclick=()=>{try{const c=JSON.parse(localStorage.getItem("kt_bot_strategy")||"null");if(!c)throw Error("No saved strategy on this device.");for(const [k,v] of Object.entries({botMarket:c.market,botType:c.type,botBarrier:c.barrier,botSignal:c.signal||"any",botSignalDigit:c.signalDigit??5,botStake:c.stake,botDuration:c.duration,botMaxTrades:c.maxTrades,botMaxLoss:c.maxLoss,botTakeProfit:c.takeProfit,botCooldown:c.cooldown}))$(k).value=v;say("Saved strategy loaded. Check all settings before running.");}catch(e){say(e.message);}};
 function updateButtons(){ $("botStart").disabled=active||!ws||ws.readyState!==WebSocket.OPEN;$("botStop").disabled=!active;$("botRunState").textContent=active?"RUNNING":"STOPPED";}
 async function connectSocket(){const accountId=$("botAccount").value;if(!accountId)throw Error("Select a Deriv demo account first.");const r=await fetch("/api/account/otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId})}),d=await r.json();if(!r.ok||!d.url)throw Error(d.error||"Could not create Deriv session.");if(ws)ws.close();return new Promise((resolve,reject)=>{const s=new WebSocket(d.url);ws=s;const timer=setTimeout(()=>reject(Error("Deriv connection timed out.")),12000);s.onopen=()=>{clearTimeout(timer);resolve();};s.onerror=()=>{clearTimeout(timer);reject(Error("Could not connect to Deriv. Try reconnecting."));};s.onmessage=ev=>{let m;try{m=JSON.parse(ev.data)}catch{return;}handle(m);};s.onclose=()=>{if(active)stopBot("Connection closed. Bot stopped for safety.");};});}
 function handle(m){if(m.error){proposalPending=false;waiting=false;log("Deriv error: "+m.error.message);say("Deriv error: "+m.error.message);if(active)stopBot("Deriv returned an error; bot stopped.");return;}
  if(m.tick){
   if(m.subscription?.id)tickSub=m.subscription.id;
   if(active&&!openContract&&!proposalPending&&!waiting){
    const c=limits;
    const precision=Number.isInteger(Number(m.tick.pip_size))?Number(m.tick.pip_size):2;
    const printed=Number(m.tick.quote).toFixed(Math.max(0,Math.min(10,precision)));
    const digit=Number(printed.slice(-1));
    const signal=c.signal==="any"||
      (c.signal==="above"&&digit>c.signalDigit)||
      (c.signal==="below"&&digit<c.signalDigit)||
      (c.signal==="equals"&&digit===c.signalDigit)||
      (c.signal==="even"&&digit%2===0)||
      (c.signal==="odd"&&digit%2===1);
    if(signal&&Date.now()-lastTradeAt>=c.cooldown*1000)placeTrade();
   }
  }
  if(m.proposal){proposalPending=false;if(!active)return;try{send({buy:m.proposal.id,price:Number(m.proposal.ask_price)});proposalPending=true;}catch(e){stopBot(e.message);}}
  if(m.buy){proposalPending=false;waiting=false;openContract=m.buy.contract_id;stats.trades++;render();log("Demo order opened · contract "+openContract);send({proposal_open_contract:1,contract_id:openContract,subscribe:1});}
  if(m.proposal_open_contract){
   if(m.subscription?.id)contractSub=m.subscription.id;
   const c=m.proposal_open_contract;
   if(c.is_sold||["won","lost","sold"].includes(String(c.status||"").toLowerCase())){
    const profit=Number(c.profit||0);stats.pl+=profit;
    if(profit>0)stats.wins++;else stats.losses++;
    render();log("Contract settled · "+(profit>=0?"+":"")+profit.toFixed(2)+" "+accountCurrency);
    openContract=null;contractSub=null;lastTradeAt=Date.now();
    if(active){
     if(stats.trades>=limits.maxTrades)stopBot("Maximum trade count reached.");
     else if(stats.pl<=-limits.maxLoss)stopBot("Maximum session loss reached.");
     else if(stats.pl>=limits.takeProfit)stopBot("Session take-profit reached.");
     else say("Running · waiting for next eligible tick.");
    } else {
     say("Stopped. Existing demo contract has settled; no further trades will open.");
     closeSocket();
    }
   }
  }
 }
 function placeTrade(){if(!active||proposalPending||openContract||waiting)return;try{proposalPending=true;send({proposal:1,amount:limits.stake,basis:"stake",contract_type:limits.type,currency:accountCurrency,duration:limits.duration,duration_unit:"t",underlying_symbol:limits.market,barrier:String(limits.barrier)});say("Requesting trade quote…");}catch(e){proposalPending=false;stopBot(e.message);}}
 async function startBot(){try{limits=config();validate(limits);if(!ws||ws.readyState!==WebSocket.OPEN)await connectSocket();if(!ws||ws.readyState!==WebSocket.OPEN)throw Error("Deriv connection is not ready.");stats={trades:0,wins:0,losses:0,pl:0};render();active=true;proposalPending=false;openContract=null;lastTradeAt=0;updateButtons();say("Starting demo bot · "+limits.type+" "+limits.barrier+" · "+limits.market);log("Bot started on demo account. Max trades "+limits.maxTrades+", max loss "+limits.maxLoss+" "+accountCurrency+".");send({ticks:limits.market,subscribe:1});}catch(e){active=false;updateButtons();say(e.message);}}
 function closeSocket(){
  if(ws){const old=ws;ws=null;try{old.close();}catch{}}
  tickSub=null;contractSub=null;updateButtons();
 }
 function stopBot(reason){
  active=false;proposalPending=false;waiting=false;
  if(ws&&ws.readyState===WebSocket.OPEN){
   try{if(tickSub)send({forget:tickSub});}catch{}
   tickSub=null;
  }
  updateButtons();
  const message=reason||"Emergency stop activated. No new trades will open.";
  say(openContract?message+" Monitoring the already-open demo contract until settlement.":message);
  log("STOP · "+message);
  if(!openContract)closeSocket();
 }
 $("botStart").onclick=startBot;$("botStop").onclick=()=>stopBot("Emergency stop activated by user.");
 const params=new URLSearchParams(location.search),preset=params.get("preset");if(preset==="over1"||preset==="over2"){$("botType").value="DIGITOVER";$("botBarrier").value=preset==="over1"?1:2;}if(preset==="under8"){$("botType").value="DIGITUNDER";$("botBarrier").value=8;}
 accounts().catch(e=>say("Could not load Deriv accounts: "+e.message));$("botConnect").textContent="Reconnect / Deriv login";
 if(params.has("deriv")){history.replaceState({}, "", "/bots.html");}
})();