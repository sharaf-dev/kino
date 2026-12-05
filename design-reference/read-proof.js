import { types, parseStatement } from "./data.js";

export async function readProofPDF(bytes){
  const pdfjs=await import("./vendor/pdfjs/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdfjs/pdf.worker.min.mjs",document.baseURI).href;
  const loading=pdfjs.getDocument({data:bytes,isEvalSupported:false,useSystemFonts:true});
  try{
    const pdf=await loading.promise;
    const lines=[];
    for(let page=1;page<=Math.min(pdf.numPages,4);page++){
      const content=await (await pdf.getPage(page)).getTextContent();
      let line="";
      for(const part of content.items){
        if(!("str" in part))continue;
        line+=(line?" ":"")+part.str;
        if(part.hasEOL){if(line.trim())lines.push(line.trim());line="";}
      }
      if(line.trim())lines.push(line.trim());
    }
    const lookup=(pattern)=>lines.map(line=>line.match(pattern)).find(Boolean)?.[1]?.trim()||"";
    const type=types.find(type=>lines.some(line=>line.toLowerCase()===type.toLowerCase()))||"Other";
    const number=lookup(/^(?:document number|invoice (?:no\.?|number)|receipt (?:no\.?|number)|voucher (?:no\.?|number))\s*[:#]\s*(.+)$/i);
    const date=lookup(/^(?:document |invoice )?date\s*:\s*(\d{4}-\d\d-\d\d)$/i);
    const party=lookup(/^(?:party|counterparty|supplier|payee|customer)\s*:\s*(.+)$/i);
    const rawAmount=lookup(/^(?:grand total|total(?: amount)?)\s*:\s*(?:RM|MYR)\s*([\d,]+(?:\.\d{2})?)$/i);
    const amount=Number(rawAmount.replaceAll(",",""));
    const signature=lookup(/^approval signature\s*:\s*(signed|missing|unsigned)$/i).toLowerCase();
    const complete=number&&date&&party&&rawAmount&&type!=="Other"&&(type!=="Payment voucher"||signature);
    return {number,date,party,amount,type,signed:signature==="signed",confidence:complete?"High":"Needs attention",
      ...(type==="Quotation"?{aside:"A quotation shows a proposed purchase."}:{})};
  }finally{await loading.destroy();}
}

export async function readStatementPDF(file,period,quote){
  const pdfjs=await import("./vendor/pdfjs/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdfjs/pdf.worker.min.mjs",document.baseURI).href;
  const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
  const records=[["Date","Description","Reference","Money out","Money in","Balance"]];
  const unsupported="This PDF needs a readable transaction table with date, description, debit, credit and balance columns. Try the CSV template.";
  const headings=[/^((transaction|posting|txn) )?date$/i,/^(description|particulars|details|transaction details|transaction description)$/i,/^(ref(erence)?( no\.?)?)$/i,/^(money out|debits?|withdrawals?)$/i,/^(money in|credits?|deposits?)$/i,/^(running |closing )?balance$/i];
  try{
    const doc=await task.promise;
    let columns;
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      const {items}=await page.getTextContent();
      const lines=[];
      for(const item of items.filter(i=>i.str?.trim()).sort((a,b)=>b.transform[5]-a.transform[5])){
        const y=item.transform[5];
        if(!lines.length||Math.abs(lines.at(-1).y-y)>2)lines.push({y,parts:[]});
        lines.at(-1).parts.push(item);
      }
      if(!lines.length)throw Error("This PDF page has no readable text. Upload a text-based statement or CSV.");
      for(const {parts} of lines){
        parts.sort((a,b)=>a.transform[4]-b.transform[4]);
        const labels=parts.map(part=>part.str.trim().replace(/\s*\((RM|MYR)\)$/i,""));
        const header=headings.map(pattern=>labels.findIndex(label=>pattern.test(label)));
        if([0,1,3,4,5].every(i=>header[i]>=0)){
          columns=header.map(i=>i<0?null:parts[i].transform[4]);
          continue;
        }
        const date=labels[0].match(/^(?:(\d{4}-\d\d-\d\d)|(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2}))$/);
        if(!date){
          if(columns&&/\d[\d,]*\.\d{2}\b/.test(labels.join(" "))&&!/\b(balance|total|summary|brought forward|carried forward)\b/i.test(labels.join(" ")))throw Error(unsupported);
          continue;
        }
        if(!columns)throw Error(unsupported);
        const cells=Array(6).fill("");
        cells[0]=date[1]||((date[4].length===2?"20":"")+date[4]+"-"+date[3].padStart(2,"0")+"-"+date[2].padStart(2,"0"));
        for(const part of parts.slice(1)){
          const x=part.transform[4]+part.width/2;
          const order=columns.map((start,i)=>({start,i})).filter(c=>c.start!==null&&c.start<=x+2).sort((a,b)=>b.start-a.start);
          const col=order[0]?.i;
          if(!col)throw Error(unsupported);
          cells[col]=(cells[col]+" "+part.str.trim()).trim();
        }
        if(/^(opening balance|balance brought forward|balance b\/f|closing balance)$/i.test(cells[1])&&!cells[3]&&!cells[4])continue;
        for(const i of [3,4,5])cells[i]=cells[i].replace(/^(RM|MYR)\s*/i,"").replace(/^[-–]$/,"");
        records.push(cells);
      }
    }
    if(records.length===1)throw Error(unsupported);
    return parseStatement(records.map(row=>row.map(quote).join(",")).join("\n"),period);
  }catch(error){
    if(error.name==="PasswordException")throw Error("Upload an unlocked copy of the PDF or use CSV.");
    throw error;
  }finally{await task.destroy();}
}
