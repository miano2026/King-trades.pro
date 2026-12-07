(()=>{
 const $=id=>document.getElementById(id);
 let ws=null,req=400,offset=0,rows=[],currency="—",loading=false;
 const say=s=>$("historyMessage").textContent=s;
 const status=s=>$("historyStatus").textContent=s;
 const send=o=>{if(!ws||ws.readyState!==WebSocket.OPEN)throw Error("Deriv statement connection is not open.");ws.send(JSON.stringify({...o,req_id:++req}));};
 function render(){
  const body=$("historyRows");body.replaceChildren();
  if(!rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=6;td.textContent="No transactions found for this filter.";td.style.padding="14px";td.style.color="#7898b7";tr.append(td);body.append(tr);}
  rows.forEach(tx=>{
   const tr=document.createElement("tr");tr.style.borderBottom="1px solid #173451";
   const date=new Date(Number(tx.transaction_time||0)*1000);
   const vals=[date.toLocaleString(),String(tx.action_type||"activity").toUpperCase(),tx.longcode||tx.shortcode||"—",Number(tx.amount||0).toFixed(2)+" "+(tx.currency||currency),tx.balance_after==null?"—":Number(tx.balance_after).toFixed(2)+" "+(tx.currency||currency),tx.contract_id||"—"];
   vals.forEach((v,i)=>{const td=document.createElement("td");td.textContent=v;td.style.padding="10px";td.style.textAlign=i===3||i===4?"right":"left";tr.append(td);});body.append(tr);
  });
  $("historyCount").textContent=rows.length;
  $("historyBuys").textContent=rows.filter(x=>x.action_type==="buy").length;
  $("historySells").textContent=rows.filter(x=>x.action_type==="sell").length;
  $("historyCurrency").textContent=currency;
 }
 async function loadAccounts(){
  const res=await fetch("/api/session",{cache:"no-store"}),data=await res.json(),sel=$("historyAccount");sel.replaceChildren();
  if(!data.connected){sel.add(new Option("Connect Deriv first",""));status("NOT CONNECTED");return;}
  const accounts=data.accounts||[];
  if(!accounts.length){sel.add(new Option("No authorised accounts returned",""));status("ACCOUNT UNAVAILABLE");return;}
  accounts.forEach(a=>sel.add(new Option((a.loginId||a.accountId)+" · "+(a.accountType||"account")+" · "+(a.currency||""),a.accountId)));
  currency=accounts[0].currency||"—";$("historyCurrency").textContent=currency;status("DERIV AUTHORISED");$("historyLoad").disabled=false;
  say("Choose an account and load its Deriv statement.");
 }
 async function connect(){
  const accountId=$("historyAccount").value;if(!accountId)throw Error("Select an authorised Deriv account first.");
  status("CONNECTING");say("Requesting a secure one-time Deriv connection…");
  const r=await fetch("/api/account/otp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({accountId})}),d=await r.json();
  if(!r.ok||!d.url)throw Error(d.error||"Could not create the Deriv statement session.");
  if(ws)ws.close();
  await new Promise((resolve,reject)=>{
   const socket=new WebSocket(d.url);ws=socket;const timer=setTimeout(()=>reject(Error("Deriv connection timed out.")),12000);
   socket.onopen=()=>{clearTimeout(timer);status("CONNECTED");resolve();};
   socket.onerror=()=>{clearTimeout(timer);reject(Error("Could not connect to Deriv."));};
   socket.onclose=()=>{status("DISCONNECTED");$("historyLoad").disabled=true;$("historyMore").disabled=true;};
   socket.onmessage=ev=>{let m;try{m=JSON.parse(ev.data)}catch{return;}
    if(m.error){loading=false;say(m.error.message||"Deriv returned a statement error.");$("historyMore").disabled=false;return;}
    if(m.msg_type==="statement"&&m.statement){
     const got=m.statement.transactions||[];rows=offset===0?got:rows.concat(got);offset+=got.length;loading=false;render();
     $("historyMore").disabled=got.length<Number($("historyLimit").value);
     say(got.length?"Loaded "+got.length+" transactions from Deriv.":"No more transactions for this statement.");
    }
   };
  });
 }
 function requestStatement(reset=true){
  if(loading)return;
  if(reset){rows=[];offset=0;render();}
  const filter=$("historyType").value,limit=Number($("historyLimit").value);
  const reqBody={statement:1,description:1,limit,offset};
  if(filter)reqBody.action_type=filter;
  loading=true;$("historyMore").disabled=true;say("Loading statement from Deriv…");
  try{send(reqBody);}catch(e){loading=false;say(e.message);}
 }
 $("historyConnect").onclick=()=>location.href="/auth/deriv";
 $("historyLoad").onclick=async()=>{try{if(!ws||ws.readyState!==WebSocket.OPEN)await connect();requestStatement(true);}catch(e){status("CONNECTION ERROR");say(e.message);}};
 $("historyMore").onclick=()=>requestStatement(false);
 $("historyType").onchange=()=>{if(ws&&ws.readyState===WebSocket.OPEN)requestStatement(true);};
 $("historyLimit").onchange=()=>{if(ws&&ws.readyState===WebSocket.OPEN)requestStatement(true);};
 loadAccounts().catch(e=>say("Could not load Deriv accounts: "+e.message));
})();
