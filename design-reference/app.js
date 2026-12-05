"use strict";
const icons={
  sparkles:'<path fill="url(#ai-gradient)" stroke="url(#ai-gradient)" stroke-width=".7" d="m10 3 1.9 5.8L18 11l-6.1 2.2L10 19l-2-5.8L2 11l6-2.2L10 3Zm9-2 .9 2.7L22.5 5l-2.6 1.2L19 9l-1-2.8L15.5 5 18 3.7 19 1Z"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m10 3-.6 2.1-2 .9-2-.9-2 3.4 1.6 1.4v2.2L3.4 14l2 3.4 2-.9 2 .9.6 2.1h4l.6-2.1 2-.9 2 .9 2-3.4-1.6-1.9V10l1.6-1.5-2-3.4-2 .9-2-.9L14 3Z"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  alert:'<path d="M10.3 4.4 2.8 18a1.6 1.6 0 0 0 1.4 2.4h15.6a1.6 1.6 0 0 0 1.4-2.4L13.7 4.4a2 2 0 0 0-3.4 0ZM12 9v4m0 3h.01"/>',
  file:'<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h6"/>',
  chat:'<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H4l1.7-3.2A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 11h6m-6 3h4"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  shield:'<path d="M12 22s7-3 7-10V5l-7-3-7 3v7c0 7 7 10 7 10Z"/><path d="m9 12 2 2 4-4"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v5m10-5v5M3 10h18"/>',
  check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  download:'<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  chevron:'<path d="m7 10 5 5 5-5"/>',
  upload:'<path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/>',
  search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  bank:'<path d="m3 9 9-5 9 5H3Zm2 10h14M7 11v6m5-6v6m5-6v6"/>'
};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+icons[name]+'</svg>';
const escapeHTML=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const periodKey="kino-selected-period-v1";
const samplePeriod="2026-11";
let period=samplePeriod;
try{
  const stored=localStorage.getItem(periodKey);
  if(/^(201[6-9]|202[0-9]|203[0-6])-(0[1-9]|1[0-2])$/.test(stored))period=stored;
}catch{}
function workspaceKey(){
  if(activeCompany!=="primary")return "kino-workspace-"+activeCompany+"-"+period;
  return period===samplePeriod?"kino-november-workspace-v2":"kino-workspace-v2-"+period;
}
const directoryKey="kino-company-directory-v1";
const activeKey="kino-active-company-v1";
const profiles={primary:{name:"Seng Hin Trading Sdn Bhd",contact:"Mr Tan"},meranti:{name:"Meranti Services Sdn Bhd",contact:"Ms Lim"},bayu:{name:"Bayu Retail Sdn Bhd",contact:"Ms Lee"}};
function companyIds(){return JSON.parse(localStorage.getItem(directoryKey)||"null")||Object.keys(profiles);}
let activeCompany=localStorage.getItem(activeKey)||"primary";
if(!companyIds().includes(activeCompany))activeCompany="primary";
function companyKey(id){return id==="primary"?"kino-company-setup-v1":"kino-company-profile-"+id;}
function readCompany(id=activeCompany){return {name:"",contact:"",email:"",phone:"",...profiles[id],...JSON.parse(localStorage.getItem(companyKey(id))||"null")};}
let company=readCompany();
let state;
function emptyMonth(){
  return {rows:[],docs:[],opening:0,closing:0,source:"",items:{},answers:{},log:[],approved:false,signed:false,sentRequests:[]};
}
function readMonth(){
  try{return JSON.parse(localStorage.getItem(workspaceKey()))||emptyMonth();}catch{return emptyMonth();}
}
state=readMonth();
const content=document.querySelector("#content");
const modal=document.querySelector("#modal");
const modalContent=document.querySelector("#modal-content");
const requestDrawer=document.querySelector("#request-drawer");
const drawerContent=document.querySelector("#drawer-content");
function closeRequestDrawer(){
  if(!requestDrawer.open)return;
  requestDrawer.close();
  drawerContent.replaceChildren();
  document.querySelector("#drawer-feedback").textContent="";
}
function dismissRequestDrawer(){
  preserveDraft();save();
  closeRequestDrawer();render();
  document.querySelector('[data-act="open-request"]')?.focus({preventScroll:true});
}
requestDrawer.addEventListener("cancel",event=>{event.preventDefault();dismissRequestDrawer();});
requestDrawer.addEventListener("click",event=>{
  if(event.target!==requestDrawer)return;
  const box=requestDrawer.getBoundingClientRect();
  if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dismissRequestDrawer();
});
const nav=document.querySelector("#nav");
const toast=document.querySelector("#toast");
let view="overview",filter="open",categoryFilter="all",search="",page=0,docFilter="all",docPage=0,toastTimer;
const pageSize=8;
const reviewMonths=Array.from({length:12},(_,index)=>new Date(2026,index,1).toLocaleString("en-GB",{month:"long"}));
function periodLabel(){
  return reviewMonths[Number(period.slice(5))-1]+" "+period.slice(0,4);
}
function changePeriod(next){
  closeRequestDrawer();
  period=next;state=readMonth();
  page=0;docPage=0;docFilter="all";filter="open";categoryFilter="all";search="";
  if(modal.open)modal.close();
  render();
}
function periodFilter(){
  const years=Array.from({length:21},(_,i)=>String(2016+i));
  return '<div class="period review-period">'+icon("calendar")
    +'<label>Month <select id="review-month">'+reviewMonths.map(m=>option(m,reviewMonths[Number(period.slice(5))-1])).join("")+'</select></label>'
    +'<label>Year <select id="review-year">'+years.map(y=>option(y,period.slice(0,4))).join("")+'</select></label></div>';
}
const routes={overview:["grid","Month-end review"],documents:["file","Documents"],request:["chat","Client request"],activity:["clock","Activity"],setup:["settings","Company setup"]};
const statuses={matched:["Matched","done"],missing:["Missing proof","missing"],partial:["Partly matched","missing"],notExpected:["No proof expected",""],assumed:["Assumed","assumed"],resolved:["Resolved","done"],dismissed:["Dismissed","done"]};
const btn=(text,action,opts={})=>'<button type="button" class="button '+(opts.className||"")+'" data-act="'+action+'"'+(opts.id?' data-id="'+escapeHTML(opts.id)+'"':"")+(opts.disabled?" disabled":"")+">"+(opts.icon?icon(opts.icon):"")+text+"</button>";
const tag=(text,cls="")=>'<span class="tag '+cls+'">'+escapeHTML(text)+"</span>";
const field=(label,html)=>'<label class="field">'+label+html+'</label>';
const option=(value,current)=>'<option'+(value===current?" selected":"")+'>'+escapeHTML(value)+'</option>';
const header=(title,subtitle,actions="")=>'<div class="page-head"><div>'+(view==="overview"?periodFilter():'<div class="period">'+icon("calendar")+periodLabel()+'</div>')+'<h1>'+title+'</h1><p class="subtitle">'+subtitle+'</p></div><div class="actions">'+actions+'</div></div>';

function save(message,detail) {
  if(message) state.log.unshift({time:new Date().toISOString(),event:message,detail:detail||""});
  try{localStorage.setItem(workspaceKey(),JSON.stringify(state));}catch{notify("Changes are available for this session only.");}
}
function notify(message){
  if(requestDrawer.open){document.querySelector("#drawer-feedback").textContent=message;return;}
  toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove("show"),3200);
}
function dialog(title,markup){
  modalContent.innerHTML='<div class="dialog-body"><div class="dialog-head"><h2 id="dialog-title">'+title+'</h2>'+btn("Close","close",{className:"close"})+'</div>'+markup+'</div>';
  if(!modal.open) modal.showModal();
}
function hashView(){
  return ({ "#client":"client", "#setup":"setup" })[location.hash]||"overview";
}
function go(next){
  closeRequestDrawer();
  if(!Object.hasOwn(routes,next)&&next!=="client")next="overview";
  view=next;page=0;search="";filter="open";categoryFilter="all";
  if(next==="client"||next==="setup"){
    if(location.hash!=="#"+next)history.pushState(null,"","#"+next);
  }
  else if(location.hash) history.replaceState(null,"",location.pathname+location.search);
  render();
}
function render(){
  if(requestDrawer.open){renderRequest(check(state),drawerContent);return;}
  document.querySelector("#company-label").textContent=company.name;
  document.querySelector("#company-initials").textContent=company.name.trim().split(/\s+/u).slice(0,2).map(word=>Array.from(word)[0]).join("").toUpperCase();
  const rows=check(state);
  const count=rows.filter(row=>row.open).length;
  document.querySelector("#breadcrumb").textContent=routes[view]?.[1]||"Client upload page";
  nav.innerHTML='<div class="nav-label">Workspace</div>'+Object.entries(routes).map(([id,[symbol,label]])=>'<button type="button" data-act="nav" data-id="'+id+'" class="nav-button"'+(view===id?' aria-current="page"':"")+'>'+icon(symbol)+label+'</button>').join("");
  if(view==="overview"){renderReview(rows,count);return;}
  if(view==="documents"){renderDocuments();return;}
  if(view==="request"){renderRequest(rows);return;}
  if(view==="client"){renderClient();return;}
  if(view==="setup"){renderSetup();return;}
  renderActivity();
}
const categoryHelp={
  matched:"The linked documents total the bank amount within RM0.05. A matched transaction can still have a flag.",
  missing:"Proof is missing or only partly covers the transaction, and a review decision is still needed.",
  flagged:"Kino found a possible issue, such as a duplicate payment or unsigned voucher, that still needs review.",
  assumed:"The accountant recorded an assumption to explain the transaction. For example, an RM450 ATM withdrawal treated as petty cash based on past top-ups."
};
function metricCard([id,symbol,count,label,tone]){
  return '<div class="metric-wrap"><button type="button" class="metric" data-act="category" data-id="'+id+'" aria-describedby="tip-'+id+'"><div class="metric-label"><span class="'+tone+'">'+icon(symbol)+'</span>'+label+'</div><strong>'+count+'</strong></button>'
    +'<button type="button" class="metric-help" data-act="help" aria-label="About '+label+'" aria-describedby="tip-'+id+'" aria-expanded="false">?</button><span class="metric-tip" id="tip-'+id+'" role="tooltip">'+categoryHelp[id]+'</span></div>';
}
function closeHelp(){
  document.querySelectorAll(".metric-wrap.show-tip").forEach(card=>{
    card.classList.remove("show-tip");card.querySelector(".metric-help").setAttribute("aria-expanded","false");
  });
}
document.addEventListener("keydown",event=>{
  if(event.key==="Escape"){
    closeHelp();
    document.querySelectorAll(".metric-wrap").forEach(card=>card.classList.add("hide-tip"));
  }
});
document.addEventListener("pointerover",event=>event.target.closest(".metric-wrap")?.classList.remove("hide-tip"));
document.addEventListener("focusin",event=>event.target.closest(".metric-wrap")?.classList.remove("hide-tip"));
function isFlagged(row){
  return row.status==="matched" && !row.decision && row.flags.length>0;
}
function intakeCover() {
  const month = reviewMonths[Number(period.slice(5)) - 1];
  const secondary = state.docs.length
    ? btn("Review documents", "nav", {id:"documents"})
    : period === samplePeriod ? btn("Try sample month", "sample") : "";
  return `<section class="file-cover" aria-labelledby="cover-title">
    <div class="cover-copy">
      <h2 id="cover-title">${month} <span>${period.slice(0, 4)}</span></h2>
      <p>Start with a bank statement in CSV or PDF format. Add invoices, receipts or vouchers to check each transaction against its proof.</p>
      <div class="actions">${uploadMenu("primary")}${secondary}</div>
    </div>
    <div class="file-art" aria-hidden="true">
      <div class="folder-back"></div><div class="statement-sheet"><i></i><b></b></div>
      <div class="receipt-sheet"><i></i></div><div class="folder-front"><span class="folder-seal">✳</span></div>
    </div>
    <div class="cover-footer">${icon("file")} 0 transactions <span>·</span> ${state.docs.length} supporting documents</div>
  </section>`;
}

function reviewControls(count) {
  return `<div class="filters ledger-filters">
    <div class="scope-group ledger-scope" role="group" aria-label="Show transactions">
      <button type="button" class="chip" data-act="filter" data-id="open">Needs attention <span class="attention-count">${count}</span></button>
      <button type="button" class="chip" data-act="filter" data-id="all">All transactions</button>
    </div>
    <label class="ledger-category"><span class="sr-only">Category</span><select id="review-category">
      <option value="all">All categories</option><option value="flagged">Flagged</option>
      <option value="missing">Missing proof</option><option value="purpose">Payment purpose</option>
    </select></label>
    <label class="search">${icon("search")}<input id="find" aria-label="Search transactions" placeholder="Search transactions" value="${escapeHTML(search)}"></label>
  </div>`;
}

function renderReview(rows,count){
  if(!rows.length){
    content.innerHTML=header("Month-end review",escapeHTML(company.name)+" · CIMB business account")
      +intakeCover();
    return;
  }
  const complete=rows.length-count;
  const percent=Math.round(complete/rows.length*100);
  const matched=rows.filter(r=>r.status==="matched").length;
  const missing=rows.filter(r=>["missing","partial"].includes(r.status)&&!r.decision).length;
  const flagged=rows.filter(isFlagged).length;
  const assumed=rows.filter(r=>r.decision==="assumed").length;
  const metrics=[["matched","check",matched,"Matched",""],["missing","file",missing,"Missing proof","amber"],["flagged","alert",flagged,"Flagged","rose"],["assumed","clock",assumed,"Assumed",""]];
  content.innerHTML=header("Month-end review",escapeHTML(company.name)+" · CIMB business account",
    uploadMenu()+btn("Export CSV","export",{icon:"download"})+btn(state.signed?"Signed off":"Sign off","sign",{icon:"check",className:"primary",disabled:count>0||state.signed}))
    +`<section class="month-summary" aria-label="Month summary">
      <div class="completion">
        <div class="completion-heading"><span>${state.signed?"Month signed off":"Month completeness"}</span><strong>${percent}%</strong></div>
        <div class="progress-track" role="progressbar" aria-label="Month completeness" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div>
        <small>${complete} of ${rows.length} clear</small>
      </div>
      <div class="metrics" role="group" aria-label="Transaction counts">${metrics.map(metricCard).join("")}</div>
    </section>
    <section class="panel review-panel"><div class="panel-head"><div><h2>Transaction review</h2><p>${escapeHTML(state.source)} · Balance reconciled</p></div>
      <div class="request-summary">${requestStatusMarkup()}${btn(Object.values(state.items).some(Boolean)||state.approved?"View client request":"Draft client request","open-request",{icon:"sparkles",disabled:!count&&!Object.values(state.items).some(Boolean)})}</div>
    </div>${reviewControls(count)}<div id="review-table"></div></section>`;
  updateTable(rows);
}
function updateTable(rows=check(state)){
  const scope=document.querySelector(".ledger-scope");
  scope.dataset.selected=filter;
  for(const button of scope.querySelectorAll("button")){
    button.setAttribute("aria-pressed", String(button.dataset.id===filter));
  }
  for(const metric of document.querySelectorAll(".metric")){
    metric.setAttribute("aria-pressed", String(metric.dataset.id===filter));
  }
  const category=document.querySelector("#review-category");
  category.parentElement.hidden=filter!=="open";
  category.value=categoryFilter;
  const filtered=rows.filter(r=>(filter!=="open"||r.open)&&({
    open:r.open,all:true,purpose:r.open&&r.status==="notExpected",matched:r.status==="matched",flagged:isFlagged(r),missing:["missing","partial"].includes(r.status)&&!r.decision,assumed:r.decision==="assumed"
  })[filter==="open"?categoryFilter:filter]&&(!search||(r.party+" "+r.ref+" "+r.amount+" "+r.flags.map(f=>f[0]).join(" ")).toLowerCase().includes(search.toLowerCase())));
  if(filter==="all")filtered.sort((a,b)=>Number(b.open)-Number(a.open)||a.date.localeCompare(b.date));
  const numPages=Math.max(1,Math.ceil(filtered.length/pageSize));
  page=Math.min(page,numPages-1);
  const shown=filtered.slice(page*pageSize,(page+1)*pageSize);
  let resultSummary=shown.length?"Showing "+(page*pageSize+1)+"–"+(page*pageSize+shown.length)+" of "+filtered.length:filtered.length+" transactions";
  if(filter==="all"){
    const outstanding=filtered.filter(row=>row.open).length;
    resultSummary+=" · "+outstanding+(outstanding===1?" needs":" need")+" attention"+(outstanding?" (shown first)":"");
  }
  document.querySelector("#review-table").innerHTML=(shown.length?'<div class="table-scroll"><table><thead><tr><th>Date</th><th>Transaction</th><th>Amount (RM)</th><th>Status</th><th>Review reason</th><th scope="col">Action</th></tr></thead><tbody>'+shown.map(r=>{
    const [label,cls]=statuses[r.decision||r.status];
    const reason=r.note||r.flags[0]?.[0]||(r.learned?"Matched from October’s answer":r.status==="missing"?"Supporting document needed":r.status==="notExpected"?"Bank statement record":r.documents.map(d=>d.number).join(", "));
    const sent=(state.sentRequests||[]).find(request=>Object.hasOwn(request.items,r.id));
    const sentLabel=sent?'<span class="ref">Request sent · '+escapeHTML(sent.channel)+'</span>':"";
    return '<tr data-row="'+escapeHTML(r.id)+'"><td>'+dateLabel(r.date)+'</td><td><strong>'+escapeHTML(r.party)+'</strong><span class="ref">'+escapeHTML(r.ref)+'</span></td><td class="amount '+(r.amount>0?"positive":"")+'">'+(r.amount>0?"+":"−")+money(Math.abs(r.amount))+'</td><td>'+tag(isFlagged(r)?"Flagged":label,isFlagged(r)?"flagged":cls)+'</td><td>'+escapeHTML(reason)+sentLabel+'</td><td><div class="row-actions"><button class="table-link" data-act="review" data-id="'+r.id+'" aria-label="Review '+escapeHTML(r.party)+' on '+dateLabel(r.date)+'">Review</button></div></td></tr>';
  }).join("")+'</tbody></table></div>':'<div class="empty">No transactions match this view.</div>')+'<div class="panel-foot"><span role="status">'+resultSummary+'</span>'+ (numPages>1?'<span class="actions">'+btn("Previous","prev",{disabled:page===0})+btn("Next","next",{disabled:page>=numPages-1})+'</span>':"")+'</div>';
}
function review(id){
  const row=check(state).find(r=>r.id===id);
  const locked=state.signed;
  const outcome=row.decision?"<p>Decision recorded. "+escapeHTML(row.note||"")+"</p>":"";
  const matches=state.docs.filter(d=>!d.aside&&d.confidence!=="Needs attention"&&!["Quotation","Other"].includes(d.type));
  dialog(escapeHTML(row.party),'<p>'+dateLabel(row.date)+' '+row.date.slice(0,4)+' · RM '+money(Math.abs(row.amount))+' '+(row.amount<0?"paid":"received")+' · '+escapeHTML(row.ref)+'</p>'+outcome+
    '<div class="notice"><strong>'+statuses[row.status][0]+'</strong><p>'+
    (row.documents.length ? row.documents.map(d=>escapeHTML(d.number+" · "+d.type+" · RM "+money(d.amount))).join("<br>") : row.status==="notExpected" ? "The bank statement records this transaction. The ATM purpose can be confirmed with the client." : "No eligible supporting document was found.")+(row.learned?"<br>Matched from October’s answer.":"")+'</p></div>'+
    row.flags.map(([label,why])=>'<div class="notice warn"><strong>'+escapeHTML(label)+'</strong><p>'+escapeHTML(why)+'</p></div>').join("")+
    (["missing","partial"].includes(row.status)?'<p class="detail-copy">'+fallback+'</p>':"")+
    (locked?"":'<form id="review-form" data-id="'+id+'" class="stack">'+field("Category",'<select name="category">'+categories.map(c=>option(c,row.category)).join("")+'</select>')+
    '<details><summary>Link supporting documents</summary>'+field("Select one or more documents",'<select name="links" multiple size="4">'+matches.map(d=>'<option value="'+d.id+'"'+(row.documents.some(x=>x.id===d.id)?" selected":"")+'>'+escapeHTML(d.number+" · "+d.party+" · RM "+money(d.amount))+'</option>').join("")+'</select>')+'<div class="actions spaced">'+btn("Save links","links",{id})+btn("Use automatic matching","auto",{id})+'</div></details>'+
    field("Review note or assumption",'<textarea name="note" placeholder="Record your reasoning">'+escapeHTML(row.note||"")+'</textarea>')+
    '<div class="actions">'+btn("Record assumption","decision",{id:"assumed"})+btn("Dismiss","decision",{id:"dismissed"})+btn("Resolve","decision",{id:"resolved",className:"primary"})+'</div></form>'));
}
function suggest(row){
  let ask="Please share the invoice or receipt for this payment.";
  if(/ATM/i.test(row.party))return "Could you confirm whether the RM "+money(Math.abs(row.amount))+" cash withdrawal on "+dateLabel(row.date)+" was for the shop, for personal use, or for something else?";
  else if(row.flags.some(f=>f[0]==="Possible duplicate"))ask=row.status==="missing"?"If this was a separate payment, please share its invoice or transfer record.":"Please confirm whether this payment and the other payment of the same amount were both intentional.";
  else if(row.flags.some(f=>f[0]==="Unsigned voucher"))ask="Please share the signed payment voucher and confirm what this payment covered.";
  else if(row.flags.some(f=>f[0]==="Amount mismatch"))ask="Please share the payout breakdown, including any fees deducted.";
  const direction=row.amount<0?"Payment to ":"Payment from ";
  return direction+row.party+" on "+dateLabel(row.date)+" (RM "+money(Math.abs(row.amount))+"). "+ask;
}
const clientMessageFooter="Please use your usual document upload page. "+safety;
function requestCategory(row){
  if(row.status==="missing")return "Missing proof";
  if(row.flags.length)return "Flagged transactions";
  if(row.status==="partial")return "Missing proof";
  return "Payment purpose";
}
function requestGroups(rows,items){
  const groups=new Map();
  for(const row of rows){
    if(!items[row.id]||(!state.approved&&!row.open))continue;
    const title=requestCategory(row);
    if(!groups.has(title))groups.set(title,[]);
    groups.get(title).push(row);
  }
  return groups;
}
function draft(rows){
  for(const row of rows.filter(r=>r.open)){
    if(!state.items[row.id])state.items[row.id]=suggest(row);
  }
}
function requestStatusMarkup(){
  const last=state.sentRequests?.[0];
  if(last&&state.approved&&state.sentCurrent)return tag("Sent via "+last.channel,"done");
  if(state.approved)return tag("Approved · Not sent","missing");
  if(Object.values(state.items).some(Boolean))return tag("Not sent","missing");
  return tag("Not drafted");
}
function publishedItems(){
  return state.approved?state.items:(state.sentRequests?.[0]?.items||{});
}
function sentTime(iso){
  return new Date(iso).toLocaleString("en-MY",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",timeZone:"Asia/Kuala_Lumpur"})+" MYT";
}
function requestHistory(){
  const history=state.sentRequests||[];
  if(!history.length)return "";
  return '<section class="panel box stack"><h2>Sent requests</h2>'+history.map(sent=>
    '<details><summary>'+escapeHTML(sent.channel+" · "+sentTime(sent.at))+'</summary><p class="sent-body">'+escapeHTML(sent.body)+'</p></details>'
  ).join("")+'</section>';
}
function requestGreeting(){
  return "Hi "+company.contact+", could you help with these "+periodLabel()+" transactions?";
}
function requestMessage(groups,items){
  const blocks=[requestGreeting()];
  for(const [title,rows] of groups){
    blocks.push(title+"\n"+rows.map(row=>"• "+items[row.id]).join("\n"));
  }
  return [...blocks,clientMessageFooter].join("\n\n");
}
function emailLink(body){
  const address=encodeURIComponent(company.email).replace(/%40/g,"@");
  return "mailto:"+address+"?subject="+encodeURIComponent(company.name+" — "+periodLabel()+" transaction queries")+"&body="+encodeURIComponent(body.replace(/\n/g,"\r\n"));
}
function requestSnapshot(form){
  const rows=check(state);
  const items={...state.items,...Object.fromEntries([...new FormData(form)].map(([id,text])=>[id,text.trim()]))};
  const groups=requestGroups(rows,items);
  const visible={};
  for(const entries of groups.values())for(const row of entries)visible[row.id]=items[row.id];
  return {items:visible,body:requestMessage(groups,visible)};
}
function deliveryControls(form){
  const snapshot=requestSnapshot(form);
  const email=form.querySelector("#request-email");
  if(email)email.href=emailLink(snapshot.body);
  document.querySelector("#request-status").innerHTML=requestStatusMarkup();
}
function renderRequest(rows,target=content){
  const groups=requestGroups(rows,state.items);
  const open=rows.filter(r=>r.open);
  const locked=state.approved||state.signed;
  const canGenerate=!locked&&open.some(row=>!state.items[row.id]);
  const hasPublished=Object.values(publishedItems()).some(Boolean);
  const blocks=[...groups].map(([title,entries])=>'<section class="request-group"><h3>'+escapeHTML(title)+'</h3>'+entries.map(row=>{
    const text=escapeHTML(state.items[row.id]);
    if(locked)return '<p>'+text+'</p>';
    const label=escapeHTML(row.party)+' · '+dateLabel(row.date);
    const id=escapeHTML(row.id);
    return `<div class="draft-item"><div class="draft-item-head"><label for="draft-item-${id}">${label}</label>
      <button type="button" class="draft-remove" data-act="remove-request" data-id="${id}" aria-label="Remove ${label} from request" title="Remove item">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
      </button></div><textarea id="draft-item-${id}" name="${id}" required>${text}</textarea></div>`;

  }).join("")+'</section>').join("");
  const clientPage=hasPublished?btn("Open client page","nav",{id:"client",icon:"chat"}):"";
  const contact=escapeHTML(company.name)+" · "+escapeHTML(company.contact);
  target.innerHTML=(target===drawerContent?'<div class="drawer-context"><p>'+contact+'</p>'+clientPage+'</div>':header("Client request",contact,clientPage))
    +'<div class="stack"><section class="panel box stack"><div class="request-heading"><h2>'+periodLabel()+' request</h2><span id="request-status">'+requestStatusMarkup()+'</span></div>'
    +(canGenerate?'<div>'+btn(groups.size?"Add outstanding items":"Draft from needs attention","generate",{icon:"sparkles"})+'</div>':"")
    +(!groups.size?'<p>'+(open.length?"Build a draft from the transactions that need a client response.":rows.length?"No open transactions need a client request.":"Upload a bank statement to start the month-end review.")+'</p>':
    '<form id="request-form" class="stack"><p>'+escapeHTML(requestGreeting())+'</p>'+blocks+'<p class="message-footer">'+escapeHTML(clientMessageFooter)+'</p><div class="actions">'
    +(!locked?'<button type="submit" class="button primary" value="save">Save draft</button>':"")
    +'<a class="button" id="request-email" data-act="email-request">Send via email</a><button type="button" class="button" disabled>Send via Whatsapp</button>'
    +(state.approved&&!state.signed?btn("Edit draft","reopen"):"")+'</div>'
    +'<div id="request-feedback" role="status"></div></form>')+'</section>'+requestHistory()+'</div>';
  const form=document.querySelector("#request-form");
  if(form)deliveryControls(form);
}
function prepareRequest(form){
  if(!form.reportValidity())return;
  for(const field of form.querySelectorAll("textarea[name]")){
    if(!field.value.trim()){field.setCustomValidity("Enter a request or remove this item.");field.reportValidity();return;}
  }
  const snapshot=requestSnapshot(form);
  if(!Object.keys(snapshot.items).length)return;
  if(!state.approved&&!state.signed)Object.assign(state.items,snapshot.items);
  if(state.pendingShare&&state.pendingShare.body!==snapshot.body)state.pendingShare=null;
  return snapshot;
}
function prepareShare(form,channel){
  const snapshot=prepareRequest(form);
  if(!snapshot)return;
  if(!(state.sentCurrent&&state.approved)){
    state.pendingShare={...snapshot,channel};
  }
  save();
  deliveryControls(form);
  return snapshot;
}
async function copyRequest(form){
  const snapshot=prepareShare(form,"WhatsApp");
  if(!snapshot)return;
  const feedback=form.querySelector("#request-feedback");
  try{
    await navigator.clipboard.writeText(snapshot.body);
    feedback.textContent="Copied. Paste the request into WhatsApp.";
  }catch{
    feedback.innerHTML='<label class="field">Select and copy the request<textarea readonly>'+escapeHTML(snapshot.body)+'</textarea></label>';
    feedback.querySelector("textarea").select();
  }
}
function renderClient(){
  const items=Object.entries(publishedItems()).filter(([,text])=>text);
  const answered=items.filter(([id])=>state.answers[id]).length;
  content.innerHTML='<div class="client">'+header(periodLabel()+" document request","A request from Mei, your accountant.",btn("Back to workspace","nav",{id:"request"}))
    +'<div class="notice"><strong>'+answered+' of '+items.length+' completed</strong><p>'+safety+'</p></div>'
    +(items.length?items.map(([id,text])=>'<section class="panel box"><h2>'+escapeHTML(state.rows.find(r=>r.id===id)?.party||"Requested item")+'</h2><p>'+escapeHTML(text)+'</p>'
    +(state.answers[id]?tag("Received","done")+' <span>'+escapeHTML(state.answers[id])+'</span>':'<div class="actions">'+["Shop","Personal","Other"].map(label=>btn(label,"answer",{id:id+"|"+label})).join("")+btn("Can’t find it?","explain",{id})+'</div><label class="upload spaced">Upload a photo or document<input type="file" data-client-file="'+id+'" accept="image/jpeg,image/png,application/pdf"></label>')+'</section>').join(""):'<section class="panel box"><p>There are no approved items to complete.</p></section>')+'</div>';
}
function renderDocuments(){
  const list=state.docs.filter(d=>docFilter==="all"||({aside:!!d.aside,attention:d.confidence==="Needs attention"&&!d.aside,ready:!d.aside&&d.confidence!=="Needs attention"})[docFilter]);
  docPage=Math.min(docPage,Math.max(0,Math.ceil(list.length/pageSize)-1));
  const shown=list.slice(docPage*pageSize,(docPage+1)*pageSize);
  content.innerHTML=header("Documents","Review the supporting files for "+periodLabel()+".",uploadMenu("primary"))
    +'<section class="panel"><div class="panel-head"><div><h2>Document batch</h2><p>'+state.docs.length+' files · '+state.docs.filter(d=>d.aside).length+' set aside</p></div></div><div class="filters">'+[["all","All files"],["ready","Classified"],["attention","Needs attention"],["aside","Set aside"]].map(([id,label])=>'<button class="chip" data-act="doc-filter" data-id="'+id+'" aria-pressed="'+(id===docFilter)+'">'+label+'</button>').join("")+'</div>'
    +(shown.length?'<div class="table-scroll"><table><thead><tr><th>File</th><th>Type</th><th>Party</th><th>Amount (RM)</th><th>Status</th><th></th></tr></thead><tbody>'+shown.map(d=>'<tr><td><strong>'+escapeHTML(d.file)+'</strong><span class="ref">'+escapeHTML(d.number)+'</span></td><td>'+escapeHTML(d.type)+'</td><td>'+escapeHTML(d.party||"—")+'</td><td>'+money(d.amount)+'</td><td>'+ (d.aside?tag("Set aside"):d.confidence==="Needs attention"?tag("Needs attention","missing"):tag("Classified","done"))+'</td><td><button class="table-link" data-act="doc" data-id="'+d.id+'">Open</button></td></tr>').join("")+'</tbody></table></div>':'<div class="empty">No files in this view.</div>')
    +'<div class="panel-foot"><span>'+list.length+' files</span><div class="actions">'+btn("Previous","doc-prev",{disabled:docPage===0})+btn("Next","doc-next",{disabled:(docPage+1)*pageSize>=list.length})+'</div></div></section>';
}
function documentDetail(id){
  const d=state.docs.find(doc=>doc.id===id);
  const locked=state.signed;
  dialog(escapeHTML(d.file),(fileStore.has(id)?'<button class="button" type="button" data-file="'+id+'">Download original</button>':"")+'<p>'+escapeHTML(d.aside|| (d.confidence==="Needs attention"?"Confirm the document fields before using this file as proof.":"Field confidence: "+d.confidence))+'</p>'
    +'<form id="doc-form" data-id="'+id+'" class="stack"><fieldset '+(locked?"disabled":"")+' class="fields"><legend>Document fields</legend>'+
    field("Type",'<select name="type">'+types.map(type=>option(type,d.type)).join("")+'</select>')+
    field("Date",'<input type="date" name="date" value="'+escapeHTML(d.date)+'" required>')+
    field("Amount (RM)",'<input type="number" min="0" step=".01" name="amount" value="'+d.amount+'" required>')+
    field("Party",'<input name="party" value="'+escapeHTML(d.party)+'" required>')+
    field("Document number",'<input name="number" value="'+escapeHTML(d.number)+'" required>')+
    '<label><input type="checkbox" name="signed" '+(d.signed?"checked":"")+'> Approval signature present</label></fieldset>'+
    (locked?"":'<div class="actions"><button class="button primary" type="submit">Save fields</button>'+btn(d.aside?"Restore file":"Set aside","doc-aside",{id})+'</div>')+'</form>');
}
function companyForm(profile=company,adding=false){
  const company=profile;
  const input=(name,value,attributes)=>'<input name="'+name+'" value="'+escapeHTML(value)+'" '+attributes+'>';
  return '<form id="'+(adding?"add-company-form":"company-form")+'" data-adding="'+adding+'" class="stack setup-form"><section class="panel box stack"><h2>Company details</h2>'
    +field("Company name",input("name",company.name,'autocomplete="organization" maxlength="120" required'))
    +'</section><section class="panel box stack"><h2>Contact person</h2>'
    +field("Full name",input("contact",company.contact,'autocomplete="name" maxlength="120" required'))
    +'<div class="fields">'+field("Email",input("email",company.email,'type="email" autocomplete="email" maxlength="254"'))
    +field("Phone number",input("phone",company.phone,'type="tel" autocomplete="tel" maxlength="40"'))
    +'</div></section><div class="actions"><button class="button primary" type="submit">Save details</button></div>'
    +'<p class="setup-note">Details are saved in this browser.</p></form>';
}
function renderSetup(){
  content.innerHTML=header("Company setup","Manage companies and their primary contacts.",btn("Add company","add-company",{className:"primary"}))
    +'<div class="setup-companies">'+companyIds().map(id=>{
      const profile=readCompany(id);
      return '<details class="panel box" '+(id===activeCompany?'open':'')+'><summary>'+escapeHTML(profile.name)+'<small>'+escapeHTML(profile.contact)+'</small></summary>'
        +(id===activeCompany?companyForm():btn("Switch to company","select-company",{id}))+'</details>';
    }).join("")+'</div>';
}
function renderActivity(){
  if(!state.rows.length&&!state.docs.length){
    content.innerHTML=header("Activity","Review workspace activity.")+'<section class="panel box"><p>Upload files to start the activity log.</p></section>';
    return;
  }
  const expected=[["Sales invoices","Weekly",state.docs.some(d=>d.type==="Sales invoice"&&!d.aside)],
    ["CIMB statement","By the 3rd",!!state.rows.length],
    ["Utility bills","By the 10th",state.docs.some(d=>d.type==="Bill"&&!d.aside)]];
  content.innerHTML=header("Activity","Review collection and changes for "+periodLabel()+".")+
    '<div class="stack"><section class="panel box"><h2>Collection schedule</h2><div class="table-scroll spaced"><table><thead><tr><th>Expected document</th><th>Frequency</th><th>Status</th></tr></thead><tbody>'+
    expected.map(([label,frequency,received])=>'<tr><td>'+label+'</td><td>'+frequency+'</td><td>'+tag(received?"Received":"Awaiting document",received?"done":"missing")+'</td></tr>').join("")+'</tbody></table></div>'+
    (!expected[2][2]?'<div class="notice spaced"><strong>Reminder draft</strong><p>Hi '+escapeHTML(company.contact)+', please upload the '+periodLabel()+' utility bills to your usual document upload page. '+safety+'</p></div>':"")+'</section>'+
    '<section class="panel box"><h2>Action log</h2>'+state.log.map(entry=>'<div class="spaced"><strong>'+escapeHTML(entry.event)+'</strong><small class="ref">'+new Date(entry.time).toLocaleString("en-MY",{timeZone:"Asia/Kuala_Lumpur"})+'</small><p>'+escapeHTML(entry.detail)+'</p></div>').join("")+'</section></div>';
}
function uploadMenu(tone=""){
  return '<div class="upload-menu"><button type="button" class="button '+tone+'" data-act="toggle-uploads" aria-expanded="false" aria-controls="upload-options"'+(state.signed?" disabled":"")+'>'+icon("upload")+'Upload files'+icon("chevron")+'</button>'
    +'<div id="upload-options" class="upload-options" role="group" aria-label="Upload file type" hidden>'
    +btn("Supporting files / proof","upload-proof",{icon:"file"})+btn("Bank statement","upload-statement",{icon:"bank"})+'</div></div>';
}
function closeUploadMenu(restoreFocus=false){
  const toggle=document.querySelector('[data-act="toggle-uploads"][aria-expanded="true"]');
  if(!toggle)return;
  toggle.setAttribute("aria-expanded","false");
  document.getElementById("upload-options").hidden=true;
  if(restoreFocus)toggle.focus();
}
document.addEventListener("focusin",event=>{
  if(!event.target.closest(".upload-menu"))closeUploadMenu();
});
document.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&event.target.closest(".upload-menu"))closeUploadMenu(true);
});
function uploads(kind){
  if(state.signed)return;
  const bank=kind==="statement";
  const label=bank?"Bank statement (CSV or PDF)":"Supporting documents (PDF, JPG or PNG)";
  const hint=bank?"Select the bank statement CSV or PDF for "+periodLabel()+".":"Add invoices, receipts or vouchers for "+periodLabel()+". You can select several files.";
  dialog(bank?"Upload bank statement":"Upload supporting files / proof",
    '<p>'+escapeHTML(hint)+'</p><label class="upload">'+label+'<input id="month-files" data-kind="'+kind+'" type="file" '+(bank?'accept=".csv,.pdf,text/csv,application/pdf"':'multiple accept=".pdf,.jpg,.jpeg,.png"')+'></label>'
    +(bank?'<p class="ref">Use a text-based PDF with date, description, debit, credit and running balance columns, or use the CSV template.</p>':'<p class="ref">Kino reads supported text PDFs. Photos and unclear fields are queued for confirmation in Documents.</p>')
    +(bank?'<div class="actions">'+btn("Statement template","template")+'</div>':"")
    +'<p id="upload-result" role="status"></p>');
}

const quote=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
function downloadCSV(filename,rows){
  const body="\uFEFF"+rows.map(row=>row.map(value=>{
    const text=String(value??"");
    return quote(typeof value==="string"&&/^[=+\-@\t\r]/.test(text)?"'"+text:text);
  }).join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([body],{type:"text/csv;charset=utf-8"}));
  const link=document.createElement("a");link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportReview(){
  downloadCSV("kino-transactions-"+period+".csv",[
    ["Date","Description","Reference","Money out (RM)","Money in (RM)","Category","Document type","Document number","Status","Flags","Notes and assumptions"],
    ...check(state).map(r=>[r.date,r.party,r.ref,r.amount<0?Math.abs(r.amount):"",r.amount>0?r.amount:"",r.category,r.documents.map(d=>d.type).join("; "),r.documents.map(d=>d.number).join("; "),r.decision||statuses[r.status][0],r.flags.map(f=>f.join(": ")).join("; "),[r.note,state.answers[r.id]].filter(Boolean).join(" | ")])
  ]);
}
function reviewNote(id,decision){
  const form=document.querySelector("#review-form");
  const row=state.rows.find(r=>r.id===id);
  const note=form.elements.note.value.trim();
  if((decision==="assumed"||decision==="dismissed")&&!note){form.elements.note.focus();notify("Enter a note for this decision.");return;}
  if(decision==="resolved"&&!note&&!state.answers[id]&&check(state).find(r=>r.id===id).open){form.elements.note.focus();notify("Record what was verified or enter the resolution details.");return;}
  Object.assign(row,{decision,note,category:form.elements.category.value});
  save(statuses[decision][0],row.party+" · "+(note||"Accountant reviewed the available evidence."));
  modal.close();render();
  const updated=document.querySelector('#review-table tr[data-row="'+CSS.escape(id)+'"]');
  updated?.classList.add("decision-saved");
  const nextControl=updated?.querySelector(".table-link") || document.querySelector("#review-table .table-link") || document.querySelector(".ledger-scope [aria-pressed=true], .metric[aria-pressed=true]");
  nextControl?.focus({preventScroll:true});
  notify("Review decision saved.");
}
function answer(id,value,reviewAnswer=true){
  if(!publishedItems()[id]||!value.trim()||state.answers[id])return;
  const row=state.rows.find(r=>r.id===id);
  state.answers[id]=value;
  if(row&&reviewAnswer&&!state.signed&&/ATM/i.test(row.party)&&["Shop","Personal"].includes(value)){
    row.decision="resolved";row.category=value==="Shop"?"Petty cash":"Drawings (personal)";row.note="Purpose confirmed by client: "+value+".";
  }
  save("Client response received",(row?.party||"Request item")+" · "+value);
  modal.close();render();notify("Response received.");
}
function preserveDraft(){
  const form=document.querySelector("#request-form");
  if(form&&!state.approved&&!state.signed){
    for(const [id,text] of new FormData(form))state.items[id]=text.trim();
    if(state.pendingShare&&state.pendingShare.body!==requestSnapshot(form).body)state.pendingShare=null;
  }
}
document.addEventListener("click",event=>{
  const hit=event.target.closest("[data-act]");
  if(!event.target.closest(".upload-menu"))closeUploadMenu();
  if(!hit||hit.dataset.act!=="help")closeHelp();
  if(!hit)return;
  const {act,id}=hit.dataset;
  if(act==="nav"){preserveDraft();save();go(id);return;}
  if(act==="close"){modal.close();return;}
  if(act==="help"){
    const card=hit.closest(".metric-wrap"),opening=!card.classList.contains("show-tip");
    closeHelp();card.classList.toggle("show-tip",opening);card.classList.toggle("hide-tip",!opening);
    hit.setAttribute("aria-expanded",String(opening));return;
  }
  if(act==="category"){filter=id;categoryFilter="all";search="";document.querySelector("#find").value="";page=0;updateTable();return;}
  if(act==="filter"){if(filter!==id)categoryFilter="all";filter=id;page=0;updateTable();return;}
  if(act==="prev"||act==="next"){page+=act==="prev"?-1:1;updateTable();return;}
  if(act==="open-request"){
    if(!state.approved&&!state.signed&&!Object.values(state.items).some(Boolean)){
      draft(check(state));save("Request drafted","Grouped outstanding questions by category.");
    }
    renderRequest(check(state),drawerContent);
    requestDrawer.showModal();
    return;
  }
  if(act==="close-drawer"){dismissRequestDrawer();return;}
  if(act==="email-request"){
    const form=hit.closest("form");
    const snapshot=prepareShare(form,"Email");
    if(!snapshot){event.preventDefault();return;}
    hit.href=emailLink(snapshot.body);
    form.querySelector("#request-feedback").textContent="Review and send the message in your email app.";
    return;
  }
  if(act==="review"){review(id);return;}
  if(act==="doc"){documentDetail(id);return;}
  if(act==="doc-filter"){docFilter=id;docPage=0;render();return;}
  if(act==="doc-prev"||act==="doc-next"){docPage+=act==="doc-prev"?-1:1;render();return;}
  if(act==="privacy"){
    dialog("What the AI sees",'<p>This preview shows how the demo transaction is masked before model use.</p><pre>Account: •••• 4812\nContact: [PERSON]\nBusiness: Seng Hin Trading Sdn Bhd\nPayee: Ah Seng Hardware\nDate: 2026-11-22\nAmount: RM 2,400.00</pre><p class="detail-copy">This workspace runs the synthetic checks locally.</p>');return;
  }
  if(act==="toggle-uploads"){
    const open=hit.getAttribute("aria-expanded")!=="true";
    hit.setAttribute("aria-expanded",String(open));document.getElementById("upload-options").hidden=!open;return;
  }
  if(act==="upload-proof"||act==="upload-statement"){
    closeUploadMenu(true);uploads(act==="upload-proof"?"proof":"statement");return;
  }
  if(act==="template"&&period!==samplePeriod){
    downloadCSV("cimb-template-"+period+".csv",[["Date","Description","Reference","Money out","Money in","Balance"],[period+"-01","Example supplier","DEMO-001",100,"",900]]);return;
  }
  if(act==="template"){
    downloadCSV("cimb-demo-template.csv",[["Date","Description","Reference","Money out","Money in","Balance"],...sampleData().rows.map(r=>[r.date,r.party,r.ref,r.amount<0?-r.amount:"",r.amount>0?r.amount:"",r.balance])]);return;
  }
  if(act==="sample"&&period!==samplePeriod)return;
  if(act==="sample"&&!state.rows.length&&!state.docs.length){
    state=sampleData();save();modal.close();go("overview");return;
  }
  if(act==="sample"){
    dialog("Load sample month?",'<p>This replaces current transactions, documents and review decisions in this browser.</p><div class="actions">'+btn("Cancel","close")+btn("Load sample","confirm-sample",{className:"primary"})+'</div>');return;
  }
  if(act==="confirm-sample"){state=sampleData();save();modal.close();go("overview");notify("Sample month loaded.");return;}
  if(act==="export"){exportReview();notify("CSV exported.");return;}
  if(act==="sign"&&state.rows.length&&!state.signed&&!check(state).some(row=>row.open)){
    dialog("Sign off "+periodLabel()+"?",'<p>All exceptions have a recorded decision. Sign-off closes this month for review.</p>'+btn("Confirm sign-off","confirm-sign",{className:"primary"}));return;
  }
  if(act==="confirm-sign"&&state.rows.length&&!check(state).some(row=>row.open)){
    state.signed=true;save("Month signed off","Mei closed "+periodLabel()+".");modal.close();render();notify(periodLabel()+" signed off.");return;
  }
  if(act==="decision"&&!state.signed){reviewNote(document.querySelector("#review-form").dataset.id,id);return;}
  if((act==="links"||act==="auto")&&!state.signed){
    const row=state.rows.find(r=>r.id===id);
    if(act==="links")row.manual=[...document.querySelector("#review-form").elements.links.selectedOptions].map(o=>o.value);
    else delete row.manual;
    delete row.decision;delete row.note;
    save("Supporting links updated",row.party);render();review(id);return;
  }
  if(act==="doc-aside"&&!state.signed){
    const doc=state.docs.find(d=>d.id===id);
    if(doc.aside)delete doc.aside;else doc.aside="Set aside by the accountant.";
    save(doc.aside?"Document set aside":"Document restored",doc.file);modal.close();render();return;
  }
  if(act==="generate"&&!state.approved){
    preserveDraft();draft(check(state));save("Request drafted","Gathered open items into one client request.");render();return;
  }
  if(act==="reopen"&&!state.signed){state.approved=false;state.sentCurrent=false;state.pendingShare=null;save("Request reopened for editing");render();return;}
  if(act==="remove-request"&&!state.approved&&!state.signed){
    preserveDraft();state.items[id]="";state.pendingShare=null;save();render();return;
  }
  if(act==="answer"){const [target,value]=id.split("|");answer(target,value);return;}
  if(act==="explain"){
    dialog("Tell Mei what happened",'<form id="explain-form" data-id="'+id+'" class="stack">'+field("Your message",'<textarea name="explanation" required></textarea>')+'<button class="button primary" type="submit">Submit answer</button></form>');return;
  }
});
document.addEventListener("input",event=>{
  if(event.target.form?.id==="request-form"&&event.target.name){
    event.target.setCustomValidity("");deliveryControls(event.target.form);
    document.querySelector("#request-feedback").textContent="";
  }
  if(event.target.id==="find"){search=event.target.value;page=0;updateTable();}
});
document.addEventListener("submit",event=>{
  const form=event.target;
  event.preventDefault();
  if(form.id==="company-form"||form.id==="add-company-form"){
    const values=Object.fromEntries([...new FormData(form)].map(([field,value])=>[field,value.trim()]));
    if(!values.name||!values.contact){notify("Enter a company name and contact name.");form.elements[values.name?"contact":"name"].focus();return;}
    const adding=form.dataset.adding==="true";
    const id=adding?crypto.randomUUID():activeCompany;
    try{
      localStorage.setItem(companyKey(id),JSON.stringify(values));
      if(adding)localStorage.setItem(directoryKey,JSON.stringify([...companyIds(),id]));
    }
    catch{notify("This browser could not save your details.");return;}
    if(adding){modal.close();switchCompany(id);notify("Company added.");return;}
    company=values;
    render();
    document.querySelector("#company-form button").focus();
    notify("Company details saved.");
    return;
  }
  if(form.id==="request-form"){
    if(event.submitter?.value==="copy"){void copyRequest(form);return;}
    if(!state.approved&&!state.signed&&prepareRequest(form)){
      save("Request draft saved","Updated client questions.");render();notify("Draft saved.");
    }
    return;
  }
  if(form.id==="doc-form"&&!state.signed){
    const doc=state.docs.find(d=>d.id===form.dataset.id);
    const values=Object.fromEntries(new FormData(form));
    Object.assign(doc,{type:values.type,date:values.date,amount:Number(values.amount),party:values.party.trim(),number:values.number.trim(),signed:Boolean(values.signed),confidence:"Confirmed"});
    if(doc.type==="Quotation"||doc.type==="Other")doc.aside="This document type is not used as payment proof.";
    save("Document fields confirmed",doc.file+" · Transaction matching refreshed.");modal.close();render();notify("Document saved.");
  }
  if(form.id==="explain-form")answer(form.dataset.id,form.elements.explanation.value,false);
});

const companyFiles=new Map();
let fileStore=new Map();
function switchCompany(id){
  if(!companyIds().includes(id))return;
  preserveDraft();save();
  companyFiles.set(activeCompany,fileStore);
  activeCompany=id;localStorage.setItem(activeKey,id);company=readCompany();
  fileStore=companyFiles.get(id)||new Map();
  changePeriod(period);
}
const picker=document.querySelector("#company-picker");
const switcher=document.querySelector("#switch-company");
const query=document.querySelector("#company-query");
function drawCompanies(){
  const ids=companyIds().filter(id=>readCompany(id).name.toLowerCase().includes(query.value.trim().toLowerCase()));
  document.querySelector("#company-options").innerHTML=ids.map(id=>{
    const profile=readCompany(id);
    const initials=profile.name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
    return '<button type="button" class="company-choice" data-act="select-company" data-id="'+escapeHTML(id)+'" aria-pressed="'+(id===activeCompany)+'"><span class="monogram">'+escapeHTML(initials)+'</span><strong>'+escapeHTML(profile.name)+'</strong>'+(id===activeCompany?icon("check"):"")+'</button>';
  }).join("")||'<p>No companies found.</p>';
}
picker.addEventListener("beforetoggle",event=>{
  if(event.newState!=="open")return;
  const box=switcher.getBoundingClientRect();
  picker.style.left=Math.max(8,Math.min(box.right+8,innerWidth-Math.min(340,innerWidth-16)-8))+"px";
  picker.style.top=Math.max(8,Math.min(innerWidth<720?box.bottom+6:box.top,innerHeight-310))+"px";
  query.value="";drawCompanies();
});
picker.addEventListener("toggle",()=>{if(picker.matches(":popover-open"))query.focus();});
query.addEventListener("input",drawCompanies);
document.addEventListener("click",event=>{
  const hit=event.target.closest("[data-act]");
  if(!hit)return;
  if(picker.contains(hit))picker.hidePopover();
  if(hit.dataset.act==="select-company")switchCompany(hit.dataset.id);
  if(hit.dataset.act==="add-company")dialog("Add company",companyForm({},true));
});

document.addEventListener("change",async event=>{
  const input=event.target;
  if(input.id==="review-category"){
    categoryFilter=input.value;page=0;updateTable();document.getElementById(input.id).focus();return;
  }
  if(input.id==="review-month"||input.id==="review-year"){
    const next=input.id==="review-month"?period.slice(0,4)+"-"+String(reviewMonths.indexOf(input.value)+1).padStart(2,"0"):input.value+period.slice(4);
    try{localStorage.setItem(periodKey,next);}catch{}
    changePeriod(next);
    document.getElementById(input.id).focus();
    return;
  }
  if(input.dataset.clientFile&&input.files.length){
    const file=input.files[0];
    if(!file.size||!(/\.(pdf|jpe?g|png)$/i.test(file.name))){notify("Choose a readable PDF, JPG or PNG.");return;}
    fileStore.set("client-"+input.dataset.clientFile,file);
    answer(input.dataset.clientFile,"File received: "+file.name,false);return;
  }
  if(state.signed)return;
  const feedback=document.querySelector("#upload-result");
  if(input.id!=="month-files"||!input.files.length)return;
  const files=Array.from(input.files);
  input.disabled=true;
  try{
    const bank=input.dataset.kind==="statement";
    const statements=bank?files.filter(file=>/\.(csv|pdf)$/i.test(file.name)):[];
    const proofs=bank?[]:files.filter(file=>/\.(pdf|jpe?g|png)$/i.test(file.name));
    if(input.dataset.kind==="statement"&&(statements.length!==1||files.length!==1))throw Error("Select one bank statement in CSV or PDF format.");
    if(input.dataset.kind==="proof"&&proofs.length!==files.length)throw Error("Select PDF, JPG or PNG supporting documents.");
    if(state.docs.length+proofs.length>60)throw Error("This month supports up to 60 supporting documents.");
    feedback.classList.add("upload-loading");
    feedback.textContent=bank?"Reading bank statement…":"Reading document 1 of "+proofs.length+"…";
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(!modal.open||document.getElementById("month-files")!==input)return;
    let parsed=null;
    if(bank){
      const file=statements[0];
      parsed=/\.pdf$/i.test(file.name)?await readStatementPDF(file,period):parseStatement(await file.text(),period);
    }
    const batch=[];
    const known=new Set(state.docs.map(doc=>doc.hash).filter(Boolean));
    for(const [index,file] of proofs.entries()){
      feedback.textContent="Reading document "+(index+1)+" of "+proofs.length+"…";
      const bytes=await file.arrayBuffer();
      const digest=await crypto.subtle.digest("SHA-256",bytes);
      const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
      let fields={number:"",type:"Other",party:"",date:"",amount:0,signed:false,confidence:"Needs attention"};
      if(file.size&&known.has(hash))fields.aside="Exact duplicate of another uploaded file.";
      else if(file.size&&/\.pdf$/i.test(file.name)){
        try{fields=await readProofPDF(new Uint8Array(bytes));}catch{/* Keep unreadable PDFs available for manual review. */}
      }
      known.add(hash);
      batch.push({file,doc:{...fields,id:"upload-"+crypto.randomUUID(),file:file.name,hash}});
    }
    if(!modal.open||document.getElementById("month-files")!==input)return;
    const applyImport=()=>{
      if(state.signed||!modal.open)return;
      if(parsed)Object.assign(state,parsed,{source:statements[0].name,items:{},answers:{},approved:false,signed:false,sentRequests:[],sentCurrent:false,pendingShare:null});
      for(const {doc,file} of batch){state.docs.push(doc);fileStore.set(doc.id,file);}
      save("Month files uploaded",(parsed?parsed.rows.length+" bank transactions. ":"")+batch.length+" supporting documents added.");
      modal.close();go("overview");notify("Month files imported.");
    };
    if(parsed&&state.rows.length){
      dialog("Replace the current statement?",'<p>This replaces the existing transactions and clears their review decisions and client requests. The new statement has '+parsed.rows.length+' reconciled lines.</p><div class="actions">'+btn("Cancel","close")+'<button class="button primary" id="confirm-import">Replace statement</button></div>');
      document.querySelector("#confirm-import").addEventListener("click",applyImport,{once:true});
    }else applyImport();
  }catch(error){feedback.classList.remove("upload-loading");feedback.textContent=error.message;input.disabled=false;input.value="";}
});
document.addEventListener("click",event=>{
  const link=event.target.closest("[data-file]");
  if(!link)return;
  const file=fileStore.get(link.dataset.file);
  if(file){
    const url=URL.createObjectURL(file);
    const download=document.createElement("a");download.href=url;download.download=file.name;download.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
});
document.querySelectorAll("[data-icon]").forEach(el=>el.innerHTML=icon(el.dataset.icon));
window.addEventListener("hashchange",()=>go(hashView()));
window.addEventListener("storage",event=>{
  if(event.key===companyKey(activeCompany)){
    company=readCompany();
    if(!modal.open&&view!=="setup")render();
  }
  if(event.key===periodKey&&event.newValue&&event.newValue!==period&&/^(201[6-9]|202[0-9]|203[0-6])-(0[1-9]|1[0-2])$/.test(event.newValue)){
    changePeriod(event.newValue);return;
  }
  if(event.key===workspaceKey()&&event.newValue){
    state=JSON.parse(event.newValue);
    if(!modal.open)render();
  }
});
go(hashView());
