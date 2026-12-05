"use strict";

const money = value => new Intl.NumberFormat("en-MY", {minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
const dateLabel = date => new Date(date + "T00:00:00Z").toLocaleDateString("en-GB",{day:"numeric",month:"short",timeZone:"UTC"});
const types = ["Sales invoice","Delivery order","Supplier invoice","Receipt","Bill","Payment voucher","Quotation","Other"];
const categories = ["Sales","Purchases","Rent","Utilities","Wages","EPF and SOCSO","Transport","Repairs and maintenance","Professional fees","Bank charges","Platform fees","Petty cash","Drawings (personal)","Other"];
const safety = "We will never ask for passwords, OTPs, bank logins or payments.";
const fallback = "Ask for a supplier copy, a transfer record, a supplier statement or an internal payment voucher signed by a director.";
const cash = value => Math.round(value * 100);
const norm = value => value.toLowerCase().replace(/[^a-z0-9]/g,"");

function sampleData() {
  const planned = [
    [17,"Soon Lee Industrial",-1180,"Purchases"],[18,"Soon Lee Industrial",-1180,"Purchases"],
    [21,"Kwan Engineering",-6500,"Repairs and maintenance"],[22,"Ah Seng Hardware",-2400,"Purchases"],
    [24,"Marketplace payout",3812.4,"Sales"],[26,"ATM withdrawal",-450,"Petty cash"],
    [30,"CIMB monthly bank charges",-12,"Bank charges"],[5,"Maju Bolt Supply",-820,"Purchases"]
  ];
  const businesses = ["Teguh Fasteners","Kota Builders","Pudu Electrical","Taman Jaya Hardware","Murni Transport","Aman Property","Setia Tools","Wawasan Renovation","Sinar Trading","Hup Lee Supplies"];
  for (let i=0;i<30;i++) {
    const sale = i % 3 === 1;
    planned.push([1+i%29,businesses[i%businesses.length],(sale ? 1 : -1) * (410+((i*103)%1310)+i/10),sale ? "Sales" : "Purchases"]);
  }
  const rows = planned.map(([day,party,amount,category],i) => ({
    id:"t"+(i+1),date:"2026-11-"+String(day).padStart(2,"0"),party,amount,category,
    ref:["IBG","DuitNow","IBG","DuitNow","GIRO","ATM","FEE","IBG"][i] || (i%3===0 ? "Cheque" : "DuitNow")+" "+(1800+i),
    learned:i===7
  })).sort((a,b)=>a.date.localeCompare(b.date));
  const withdrawal = rows.find(row=>row.party==="ATM withdrawal");
  withdrawal.decision="assumed";
  withdrawal.note="Assumed petty cash based on the usual cash top-up pattern. No voucher was provided.";
  const opening = 28450;
  let balance = cash(opening);
  for (const row of rows) {
    balance += cash(row.amount);
    row.balance=balance/100;
  }
  const docs=[];
  function add(row,type,amount,extra={}) {
    const number = extra.number || (type==="Sales invoice" ? "SI" : type==="Payment voucher" ? "PV" : "DOC")+"-"+String(101+docs.length);
    docs.push({id:"d"+(docs.length+1),file:number+".pdf",number,type,party:row.party,date:row.date,amount,signed:true,confidence:"High",...extra});
  }
  for (const row of rows) {
    const i=Number(row.id.slice(1));
    if([2,4,6,7].includes(i)) continue;
    if(i===3) add(row,"Payment voucher",6500,{signed:false,number:"PV-0412"});
    else if(i===1) add(row,"Supplier invoice",1180);
    else if(i===5) {
      add(row,"Sales invoice",1800);
      add(row,"Sales invoice",2120);
    } else add(row,row.amount>0 ? "Sales invoice" : i%3===0 ? "Receipt" : i%3===1 ? "Payment voucher" : "Supplier invoice",Math.abs(row.amount));
  }
  const missing=rows.find(row=>row.id==="t4");
  add(missing,"Quotation",2400,{number:"QT-2400",aside:"A quotation shows a proposed purchase."});
  const recent=rows.filter(row=>row.amount>0).slice(0,5);
  for(const row of recent) add(row,"Delivery order",0);
  add(missing,"Other",0,{file:"Product-catalogue.pdf",aside:"Marketing material."});
  add(missing,"Other",0,{file:"Supplier-brochure.pdf",aside:"Marketing material."});
  add(missing,"Other",0,{file:"Price-list.pdf",aside:"A price list shows advertised prices."});
  add(missing,"Supplier invoice",0,{file:"Duplicate-invoice.pdf",aside:"Exact duplicate of a file already in the batch."});
  add(missing,"Receipt",91,{file:"October-receipt.jpg",date:"2026-10-03",aside:"October receipt for a purchase outside this review."});
  add(missing,"Other",0,{file:"Store-flyer.png",aside:"Marketing material."});
  add(missing,"Receipt",0,{file:"Blurry-receipt.jpg",confidence:"Needs attention"});
  return {rows,docs,opening,closing:balance/100,source:"CIMB statement · November 2026", log:[{time:"2026-12-01T01:12:00Z",event:"Loaded the November demo",detail:"Imported the reconciled statement and classified the synthetic document batch."}],items:{},answers:{},approved:false,signed:false};
}

function check(data) {
  const available=data.docs.filter(doc=>!doc.aside && doc.confidence!=="Needs attention" && !["Quotation","Other","Delivery order"].includes(doc.type));
  const deposits=data.rows.filter(row=>row.amount<0).map(row=>Math.abs(row.amount)).sort((a,b)=>a-b);
  const mid=Math.floor(deposits.length/2);
  const median=deposits.length % 2 ? deposits[mid] : (deposits[mid-1]+deposits[mid])/2;
  const used=new Set(data.rows.flatMap(row=>row.manual || []));
  return data.rows.map(row=>{
    const amount=cash(Math.abs(row.amount));
    const noProof=/bank charges|atm withdrawal/i.test(row.party);
    const flags=[];
    const eligible=available.filter(doc=>{
      const days=(Date.parse(row.date)-Date.parse(doc.date))/86400000;
      const party=norm(row.party), supplied=norm(doc.party);
      return supplied && (party.includes(supplied)||supplied.includes(party)) && days>=-3 && days<=60 && doc.amount>0;
    });
    const open=eligible.filter(doc=>!used.has(doc.id));
    let documents=[];
    if(row.manual) documents=data.docs.filter(doc=>row.manual.includes(doc.id)&&!doc.aside&&doc.confidence!=="Needs attention"&&!["Quotation","Other"].includes(doc.type));
    else if(!noProof) {
      const exact=open.find(doc=>Math.abs(cash(doc.amount)-amount)<=5);
      if(exact) documents=[exact];
      else if(open.length>1 && Math.abs(open.reduce((sum,doc)=>sum+cash(doc.amount),0)-amount)<=5) documents=open;
      else if(open.length && !eligible.some(doc=>Math.abs(cash(doc.amount)-amount)<=5)) documents=open.slice(0,5);
      documents.forEach(doc=>used.add(doc.id));
    }
    const total=documents.reduce((sum,doc)=>sum+cash(doc.amount),0);
    const status=noProof ? "notExpected" : !documents.length ? "missing" : Math.abs(total-amount)<=5 ? "matched" : "partial";
    const duplicates=data.rows.filter(other=>other.id!==row.id&&norm(other.party)===norm(row.party)&&cash(other.amount)===cash(row.amount)&&Math.abs(Date.parse(other.date)-Date.parse(row.date))<=3*86400000);
    if(duplicates.length && eligible.filter(doc=>Math.abs(cash(doc.amount)-amount)<=5).length===1) flags.push(["Possible duplicate","Same payee and amount as "+dateLabel(duplicates[0].date)+", with only one supporting invoice."]);
    if(documents.length&&Math.abs(total-amount)>100) flags.push(["Amount mismatch","Bank shows RM "+money(amount/100)+" and supporting documents total RM "+money(total/100)+". Difference RM "+money(Math.abs(amount-total)/100)+"."]);
    documents.filter(doc=>doc.type==="Payment voucher"&&!doc.signed).forEach(doc=>flags.push(["Unsigned voucher",doc.number+" has no approval signature."]));
    if(row.amount<-5000&&Math.abs(row.amount)>3*median) flags.push(["Unusually large","This payment is over three times the median payment of RM "+money(median)+"."]);
    const needs=status==="missing"||status==="partial"||flags.length>0||status==="notExpected"&&/ATM/i.test(row.party);
    return {...row,documents,status,flags,needs,open:needs&&!row.decision};
  });
}

function csvRows(text) {
  const records=[];
  let row=[],value="",quoted=false;
  for(let i=0;i<text.length;i++){
    const char=text[i];
    if(char==='"'){
      if(quoted&&text[i+1]==='"'){value+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted&&char===","){row.push(value);value="";}
    else if(!quoted&&(char==="\n"||char==="\r")){
      if(char==="\r"&&text[i+1]==="\n")i++;
      row.push(value);if(row.some(Boolean))records.push(row);
      row=[];value="";
    }else value+=char;
  }
  if(quoted) throw new Error("A quoted CSV field is incomplete.");
  row.push(value);if(row.some(Boolean))records.push(row);
  return records;
}
function parseStatement(text,period="2026-11") {
  const [header,...lines]=csvRows(text.replace(/^\uFEFF/,""));
  const expected=["date","description","reference","moneyout","moneyin","balance"];
  if(!header||header.length!==6||expected.some((key,i)=>norm(header[i])!==key)||!lines.length) throw new Error("Use the six columns shown in the statement template.");
  const number=value=>{
    const field=value.trim();
    if(!field) return 0;
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(field)) return NaN;
    return Number(field.replace(/,/g,""));
  };
  const rows=lines.map((line,i)=>{
    const [date,party,ref,out,income,closing]=line;
    const parsedDate=new Date(date+"T00:00:00Z");
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!date.startsWith(period+"-")||Number.isNaN(parsedDate.getTime())||parsedDate.toISOString().slice(0,10)!==date)throw new Error("Row "+(i+2)+" needs a valid date in "+period+". Check the selected review month.");
    if(line.length!==6||!party.trim()||!closing.trim()) throw new Error("Check date, description and balance on row "+(i+2)+".");
    const debit=number(out),credit=number(income),balance=number(closing);
    if(![debit,credit,balance].every(value=>Number.isSafeInteger(cash(value)))||debit<0||credit<0||Boolean(debit)===Boolean(credit)) throw new Error("Enter a valid balance and one debit or credit on row "+(i+2)+".");
    return {id:"import"+i,date,party,ref,amount:(cash(credit)-cash(debit))/100,balance,category:"Other"};
  });
  const opening=(cash(rows[0].balance)-cash(rows[0].amount))/100;
  let balance=cash(opening);
  rows.forEach((row,i)=>{
    balance+=cash(row.amount);
    if(!Number.isSafeInteger(balance)||balance!==cash(row.balance)) throw new Error("Running balance does not reconcile on row "+(i+2)+".");
  });
  return {rows,opening,closing:balance/100};
}

export { money, dateLabel, types, categories, safety, fallback, cash, sampleData, check, parseStatement };
