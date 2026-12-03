(() => {
  "use strict";
  const fields = ["date","merchant","amount","approval"];
  const aliases = {
    date:["승인일자","승인일시","거래일자","거래일시","매출일자","사용일자","이용일자","이용일시","이용일","승인일","사용일","거래일","날짜","일자","date"],
    merchant:["가맹점명","이용가맹점","사용가맹점","가맹점","거래처명","거래처","상호명","상호","사용처","이용처","적요","merchant"],
    amount:["승인금액","이용금액","사용금액","거래금액","결제금액","원화금액","합계금액","매출금액","금액","amount"],
    approval:["카드승인번호","승인번호","승인no","승인코드","approval"]
  };
  const clean=v=>String(v??"").trim();
  const label=v=>clean(v).toLowerCase().replace(/[\s_()（）[\].₩-]/gu,"");
  function columnMap(row){
    const names=row.map(label),map={};
    for(const key of fields){
      let idx=names.findIndex(n=>aliases[key].includes(n));
      if(idx<0)idx=names.findIndex(n=>aliases[key].some(a=>n.startsWith(a)));
      map[key]=idx;
    }
    map.industry=names.findIndex(n=>["업종명","업종","가맹점업종명","가맹점업종","업종구분","industry"].includes(n));
    return map;
  }
  function headerIndex(rows){
    let best=0,score=0;
    rows.slice(0,100).forEach((r,i)=>{
      const n=Object.values(columnMap(r)).filter(k=>k>=0).length;
      if(n>score){best=i;score=n;}
    });return best;
  }
  function normalizeDate(v){
    const s=clean(v);
    const m=s.match(/^(20\d{2}|\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?:일|\b|$)/u) || s.match(/^(20\d{2})(\d{2})(\d{2})(?:\D|$)/u);
    if(!m)return "";
    const y=+m[1]+(m[1].length===2?2000:0),mo=+m[2],d=+m[3],t=new Date(y,mo-1,d);
    return t.getFullYear()===y&&t.getMonth()===mo-1&&t.getDate()===d?[y,String(mo).padStart(2,"0"),String(d).padStart(2,"0")].join("-"):"";
  }
  function amountValue(v){
    let s=clean(v).replace(/^(?:KRW|[₩￦])\s*/iu,"").replace(/\s*원$/u,"").trim();
    if(/^\([\d,]+\)$/.test(s))s="-"+s.slice(1,-1);
    if(s.includes(",")&&!/^[-+]?\d{1,3}(?:,\d{3})+(?:\.0{1,2})?$/.test(s))return null;
    s=s.replace(/,/g,"");
    return /^[-+]?\d+(?:\.0{1,2})?$/.test(s)&&Number.isSafeInteger(Number(s))?Number(s):null;
  }
  function readSheet(rows,header,map){
    const result=[];
    for(let i=header+1;i<rows.length;i++){
      const row=rows[i],r=Object.fromEntries(fields.map(k=>[k,clean(row[map[k]])]));
      if(!Object.values(r).some(Boolean)||Object.values(r).some(s=>/^(?:총\s*합계|합\s*계|소\s*계|총\s*계)(?:\s*[:(].*)?$/u.test(s)))continue;
      if(!r.date&&!r.amount&&!r.approval)continue;
      if(columnMap(row).date>=0&&columnMap(row).amount>=0)continue;
      result.push({...r,date:normalizeDate(r.date)||r.date,industry:clean(row[map.industry]),row:i+1});
    }
    return result;
  }
  function scanRows(text){
    const rows=[];let mapping=null;
    for(const [i,line] of text.split(/\r?\n/).entries()){
      const cells=line.trim().split(/\s{2,}|\s*[|│]\s*/u),header=columnMap(cells);
      if(header.date>=0&&header.merchant>=0&&header.amount>=0){mapping=header;continue;}
      if(mapping&&cells.length>Math.max(mapping.date,mapping.merchant,mapping.amount)&&normalizeDate(cells[mapping.date])){
        rows.push({row:i+1,date:normalizeDate(cells[mapping.date]),merchant:cells[mapping.merchant],amount:cells[mapping.amount],approval:cells[mapping.approval]||"",industry:clean(cells[mapping.industry])});continue;
      }
      const dm=line.match(/(?:20\d{2}|\d{2})\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}일?|20\d{6}/u);
      if(!dm||!normalizeDate(dm[0]))continue;
      let rest=line.replace(dm[0]," ").replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g," ").replace(/[|│]/g," ");
      const ap=rest.match(/(?:승인(?:번호)?\s*[:#]?\s*)?(\b\d{8,12}\b)/u);
      if(ap)rest=rest.replace(ap[0]," ");
      const amounts=[...rest.matchAll(/(?:₩\s*)?[-+]?\d+(?:,\d+)+(?:\s*원)?|[-+]?\d+\s*원|\b[-+]?\d+\b/gu)];
      const amount=amounts.find(m=>/[,원₩]/u.test(m[0]))||amounts.at(-1);
      if(amount)rest=rest.replace(amount[0]," ");
      rows.push({date:normalizeDate(dm[0]),merchant:rest.replace(/\s+/g," ").trim(),amount:amount?.[0]||"",approval:ap?.[1]||"",row:i+1});
    }
    return rows;
  }
  function validated(entry){
    const date=normalizeDate(entry.date),merchant=clean(entry.merchant),amount=amountValue(entry.amount);
    if(!date||!merchant||amount===null)return null;
    return {date,merchant,amount,approval:clean(entry.approval),industry:clean(entry.industry),row:entry.row};
  }
  function receiptValues(text){
    const values={date:new Set(),merchant:new Set(),amount:new Set(),approval:new Set()};
    for(const line of text.split(/\r?\n/)){
      const approval=line.match(/승\s*인\s*번\s*호\s*[:：#]?\s*([0-9-]{4,20})/u);
      if(approval)values.approval.add(approval[1]);
      const amount=line.match(/(?:승\s*인\s*금\s*액|결\s*제\s*금\s*액|합\s*계(?:\s*금\s*액)?)\s*[:：]?\s*((?:[₩￦]\s*)?[+(\-]?\d.*)$/u);
      if(amount){const value=amount[1].trim();values.amount.add(amountValue(value)??value);}
      const merchant=line.match(/(?:가\s*맹\s*점(?:\s*명)?|상\s*호(?:\s*명)?)(?:\s*[:：]\s*|\s+)(.+?)\s*$/u);
      if(merchant&&!/번호|대표자|주소/u.test(merchant[1]))values.merchant.add(merchant[1].trim());
      const date=line.match(/(?:20\d{2}|\d{2})\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,2}일?|20\d{6}/u);
      if(date&&normalizeDate(date[0]))values.date.add(normalizeDate(date[0]));
    }
    return Object.fromEntries(fields.map(k=>[k,[...values[k]]]));
  }
  function keys(entries,source,sheet){
    const counts=new Map();
    return entries.map(r=>{
      const base=r.approval?["승인",r.date,r.approval,r.amount]:["원본",source,sheet,r.row];
      const key=JSON.stringify(base),n=(counts.get(key)||0)+1;counts.set(key,n);
      return {...r,id:JSON.stringify([key,n])};
    });
  }
  const data={fields,columnMap,headerIndex,normalizeDate,amountValue,readSheet,scanRows,validated,keys,receiptValues};
  if(typeof module==="object"&&module.exports)module.exports=data;else window.CardLedger=data;
})();
