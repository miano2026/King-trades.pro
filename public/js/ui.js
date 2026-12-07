(() => {
 const $=id=>document.getElementById(id);
 const toast=(msg)=>{const n=$("uiToast");if(!n)return;n.textContent=msg;n.style.display="block";clearTimeout(window.ktToastTimer);window.ktToastTimer=setTimeout(()=>n.style.display="none",2600)};
 document.querySelectorAll(".primary-nav .nav").forEach(a=>a.addEventListener("click",()=>{document.querySelectorAll(".primary-nav .nav").forEach(x=>x.classList.toggle("active",x===a));}));
 $("refreshPage")?.addEventListener("click",()=>location.reload());
 $("connectTop")?.addEventListener("click",()=>$("connectBtn")?.click());
 $("cashierBtn")?.addEventListener("click",()=>toast("Cashier account services are not available inside this independent demo interface."));
 $("menuToggle")?.addEventListener("click",()=>document.querySelector(".primary-nav")?.scrollTo({left:0,behavior:"smooth"}));
 document.querySelectorAll("[data-preset]").forEach(b=>b.addEventListener("click",()=>{
  const p=b.dataset.preset;
  if(p==="over1"){$("paperContract").value="over";$("paperBarrier").value=1;$("paperDuration").value=5;}
  if(p==="under8"){$("paperContract").value="under";$("paperBarrier").value=8;$("paperDuration").value=5;}
  if(p==="evenodd"){document.querySelector("#analysis-tool")?.scrollIntoView({behavior:"smooth"});toast("Review the latest digit distribution before testing.");return;}
  document.querySelector("#bot-builder")?.scrollIntoView({behavior:"smooth"});toast("Template loaded into the paper-test builder.");
 }));
 const brief=()=>{const market=$("selectedMarket")?.textContent||"selected market";const quote=$("latestQuote")?.textContent||"—";const stats=$("insightText")?.textContent||"Waiting for more ticks.";toast(market+" · "+quote+" · "+stats);};
 $("aiRefresh")?.addEventListener("click",brief);$("aiPro")?.addEventListener("click",()=>{document.querySelector("#analysis-tool")?.scrollIntoView({behavior:"smooth"});toast("Market analysis is based on recent public ticks, not prediction.");});
 $("floatingAI")?.addEventListener("click",brief);
 $("dockRun")?.addEventListener("click",()=>{document.querySelector("#bot-builder")?.scrollIntoView({behavior:"smooth"});toast("Configure a paper test in Bot Builder. Live execution is disabled.");});
})();
