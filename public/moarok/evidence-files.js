(() => {
  "use strict";
  const local=path=>new URL(path,location.origin+"/moarok/").href;
  const scripts=new Map();
  function script(path){
    if(!scripts.has(path))scripts.set(path,new Promise((resolve,reject)=>{
      const tag=document.createElement("script");tag.src=local(path);tag.onload=resolve;
      tag.onerror=()=>{scripts.delete(path);reject(new Error("파일 처리 모듈을 불러오지 못했습니다."));};document.head.append(tag);
    }));return scripts.get(path);
  }
  const digest=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",await blob.arrayBuffer())),b=>b.toString(16).padStart(2,"0")).join("");
  async function kind(file){
    const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer()),s=String.fromCharCode(...bytes);
    if(s.startsWith("%PDF-"))return "pdf";
    if((bytes[0]===255&&bytes[1]===216)||s.startsWith("\x89PNG\r\n\x1a\n")||(s.startsWith("RIFF")&&s.endsWith("WEBP")))return "image";
    // 아이폰 HEIC·AVIF·GIF·BMP·TIFF — 브라우저가 열 수 있으면 JPEG로 바꿔 받는다.
    if(s.slice(4,8)==="ftyp"&&/^(heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif|avis)$/.test(s.slice(8,12)))return "convertible";
    if(s.startsWith("GIF8")||s.startsWith("BM")||s.startsWith("II*\0")||s.startsWith("MM\0*"))return "convertible";
    return "other";
  }
  async function bitmapOf(blob){
    try{return await createImageBitmap(blob);}catch{}
    const url=URL.createObjectURL(blob);
    try{const image=new Image();image.src=url;await image.decode();return await createImageBitmap(image);}
    finally{URL.revokeObjectURL(url);}
  }
  // EXIF 방향을 반영해 흰 바탕 JPEG로 다시 그린다. maxPixels는 Claude가 줄이지 않고 읽는 최대 해상도(3.75MP) 안쪽.
  async function toJpeg(blob,{maxEdge=2576,maxPixels=3.6e6,quality=.86,limit=3.6e6}={}){
    const bitmap=await bitmapOf(blob);
    try{
      const scale=Math.min(1,maxEdge/Math.max(bitmap.width,bitmap.height),Math.sqrt(maxPixels/(bitmap.width*bitmap.height)));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      const g=canvas.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,canvas.width,canvas.height);g.drawImage(bitmap,0,0,canvas.width,canvas.height);
      let out=null;
      for(const q of [quality,.75,.6]){out=await new Promise(r=>canvas.toBlob(r,"image/jpeg",q));if(out&&out.size<=limit)break;}
      canvas.width=canvas.height=0;
      if(!out)throw new Error("이미지를 준비하지 못했습니다.");
      return out;
    }finally{bitmap.close();}
  }
  async function normalizeImage(file){
    const type=await kind(file);
    if(type==="image")return file;
    if(type!=="convertible")throw new Error("PDF, JPG, PNG, WebP 또는 아이폰 HEIC 사진을 선택해 주세요.");
    try{
      const jpg=await toJpeg(file,{maxEdge:4096,maxPixels:16e6,quality:.9,limit:12e6});
      return new File([jpg],file.name.replace(/\.[^./]+$/,"")+".jpg",{type:"image/jpeg",lastModified:file.lastModified});
    }catch{throw new Error("이 브라우저에서 열 수 없는 사진 형식입니다. 사진을 JPG로 저장하거나 Safari에서 다시 올려 주세요.");}
  }
  async function openPdf(file){
    const base=local("vendor/pdf/"),lib=await import(base+"pdf.min.mjs");
    lib.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.mjs";
    const job=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),cMapUrl:base+"cmaps/",cMapPacked:true,standardFontDataUrl:base+"standard_fonts/",wasmUrl:base+"wasm/",iccUrl:base+"iccs/",isEvalSupported:false,useSystemFonts:true});
    try{return await job.promise;}catch(e){await job.destroy();throw new Error(e.name==="PasswordException"?"암호가 없는 PDF로 저장한 뒤 다시 선택해 주세요.":"PDF 파일을 열 수 없습니다.");}
  }
  async function imagePage(page){
    const normal=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(3,2400/Math.max(normal.width,normal.height))});
    const canvas=document.createElement("canvas");canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    try{
      await page.render({canvasContext:canvas.getContext("2d"),viewport,background:"white"}).promise;
      return await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("PDF 페이지를 읽을 수 없습니다.")),"image/png"));
    }finally{canvas.width=0;canvas.height=0;page.cleanup();}
  }
  async function attachment(file,progress=()=>{}){
    let type=await kind(file);const id=crypto.randomUUID();
    if(type==="convertible"){progress(file.name+" · JPG로 바꾸는 중");file=await normalizeImage(file);type="image";}
    if(type==="image"){
      const url=URL.createObjectURL(file);
      try{const image=new Image();image.src=url;await image.decode();}finally{URL.revokeObjectURL(url);}
      return {id,name:file.name,blob:file};
    }
    if(type!=="pdf")throw new Error("PDF, JPG, PNG, WebP 또는 아이폰 HEIC 사진을 선택해 주세요.");
    const pdf=await openPdf(file),pages=[];
    try{
      for(let i=1;i<=pdf.numPages;i++){
        progress("PDF "+i+" / "+pdf.numPages+"쪽 준비 중");
        pages.push({id:crypto.randomUUID(),blob:await imagePage(await pdf.getPage(i))});
      }
    }finally{await pdf.destroy();}
    return {id,name:file.name,blob:file,pages};
  }
  function receiptPdf(image,width,height,paperWidth,paperHeight){
    // Store the cropped JPEG as one PDF page so other slips cannot be extracted from it.
    const parts=[],offsets=[0];let length=0;
    function put(part){parts.push(part);length+=typeof part==="string"?part.length:part.size;}
    function object(num,parts){offsets[num]=length;put(num+" 0 obj\n");for(const part of parts)put(part);put("\nendobj\n");}
    const w=paperWidth.toFixed(2),h=paperHeight.toFixed(2);
    put("%PDF-1.4\n");
    object(1,["<< /Type /Catalog /Pages 2 0 R >>"]);
    object(2,["<< /Type /Pages /Count 1 /Kids [3 0 R] >>"]);
    object(3,["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>"]);
    object(4,["<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode /Length "+image.size+" >>\nstream\n",image,"\nendstream"]);
    const stream="q "+w+" 0 0 "+h+" 0 0 cm /Im Do Q\n";
    object(5,["<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream"]);
    const start=length;put("xref\n0 6\n0000000000 65535 f \n");
    for(const offset of offsets.slice(1))put(String(offset).padStart(10,"0")+" 00000 n \n");
    put("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n");
    return new Blob(parts,{type:"application/pdf"});
  }
  async function approvalSlips(file){
    const pdf=await openPdf(file),receipts=[];let skipped=0,recognized=false;
    try{
      for(let pn=1;pn<=pdf.numPages;pn++){
        const page=await pdf.getPage(pn),v=page.getViewport({scale:1});
        const words=(await page.getTextContent()).items.filter(i=>i.str?.trim()).map(i=>{
          const [x,y]=v.convertToViewportPoint(i.transform[4],i.transform[5]);
          return {text:i.str.trim(),x,y,width:i.width,height:i.height};
        });
        const hana=words.some(w=>w.text.includes("하나카드"));
        const titles=hana?words.filter(w=>w.text==="승인전표"||w.text==="하나카드 승인전표"):[];
        if(!titles.length){skipped++;continue;}
        recognized=true;
        const bitmap=await createImageBitmap(await imagePage(page));
        try{
          for(const title of titles){
            const w=v.width/2,left=title.x<w?0:w,top=Math.max(0,title.y-title.height-15);
            const next=titles.filter(t=>t.y>title.y+80).map(t=>t.y-t.height-15);
            const bottom=next.length?Math.min(...next):Math.min(v.height,top+382);
            const items=words.filter(i=>i.x>=left&&i.x<left+w&&i.y>=top&&i.y<bottom);
            function value(label,tolerance=5){
              const keys=items.filter(i=>i.text===label);if(keys.length!==1)return "";
              const key=keys[0];return items.filter(i=>i.x>key.x+key.width+3&&Math.abs(i.y-key.y)<=tolerance).map(i=>i.text).join(" ").trim();
            }
            const approval=value("승인번호"),date=CardLedger.normalizeDate(value("거래일시").slice(0,10)),amount=CardLedger.amountValue(value("승인금액")),merchant=value("가맹점명",10);
            if(!/^\d{4,16}$/.test(approval)||!date||amount===null){skipped++;continue;}
            const id="slip-key:"+JSON.stringify([date,approval,amount,value("카드번호")]);
            const crop=document.createElement("canvas"),scale=bitmap.width/v.width;
            crop.width=Math.round(w*scale);crop.height=Math.round((bottom-top)*scale);
            crop.getContext("2d").drawImage(bitmap,left*scale,top*scale,w*scale,(bottom-top)*scale,0,0,crop.width,crop.height);
            const image=await new Promise(resolve=>crop.toBlob(resolve,"image/jpeg",.9));
            if(!image)throw new Error("승인전표 이미지를 만들지 못했습니다.");
            receipts.push({id,name:date+" 승인전표 "+approval+".pdf",blob:receiptPdf(image,crop.width,crop.height,w,bottom-top),
              pages:[{id:id+":1",blob:image}],chargeId:null,receiptMatch:{date,approval,amount},readValues:{date:[date],approval:[approval],amount:[amount],merchant:merchant?[merchant]:[]}});
            crop.width=crop.height=0;
          }
        }finally{bitmap.close();}
      }
    }finally{await pdf.destroy();}
    return {receipts,skipped,recognized};
  }
  function matchesCharge(file,row){
    const r=file.receiptMatch;return !!(r&&row?.approval&&r.date===row.date&&r.approval===String(row.approval).trim()&&r.amount===Number(row.amount));
  }
  async function workbook(file){
    await script("vendor/xlsx.full.min.js");
    const bytes=await file.arrayBuffer();let book;
    if(/\.(csv|tsv)$/i.test(file.name)){
      let str;
      const lead=new Uint8Array(bytes,0,Math.min(2,bytes.byteLength));
      if(lead[0]===255&&lead[1]===254)str=new TextDecoder("utf-16le").decode(bytes);
      else{try{str=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{str=new TextDecoder("euc-kr").decode(bytes);}}
      book=XLSX.read(str,{type:"string",raw:true});
    }else book=XLSX.read(bytes,{type:"array",cellDates:true,dateNF:"yyyy-mm-dd"});
    return book.SheetNames.map(name=>({name,rows:XLSX.utils.sheet_to_json(book.Sheets[name],{header:1,raw:false,defval:"",blankrows:true,dateNF:"yyyy-mm-dd"}).map((r,i)=>{
      // Normalize date cells regardless of issuer-specific Excel display format.
      return r.map((v,c)=>{const ref=XLSX.utils.decode_range(book.Sheets[name]["!ref"]||"A1").s,cell=book.Sheets[name][XLSX.utils.encode_cell({r:i+ref.r,c:c+ref.c})];
        if(cell?.t==="d"&&cell.v instanceof Date&&!isNaN(cell.v)){const d=cell.v;return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");}return String(v??"");});
    })}));
  }
  async function industryIndex(source) {
    const index = new Map();
    const file = new File([source.blob], source.name);
    for (const sheet of await workbook(file)) {
      const header = CardLedger.headerIndex(sheet.rows);
      const map = CardLedger.columnMap(sheet.rows[header] || []);
      if (map.industry < 0 || map.date < 0 || map.merchant < 0 || map.amount < 0) continue;
      const entries = CardLedger.readSheet(sheet.rows, header, map).map(CardLedger.validated).filter(Boolean);
      for (const entry of CardLedger.keys(entries, source.id, sheet.name)) {
        if (!entry.industry) continue;
        if (index.has(entry.id) && index.get(entry.id)?.industry !== entry.industry) index.set(entry.id, null);
        else if (!index.has(entry.id)) index.set(entry.id, entry);
      }
    }
    return index;
  }
  async function recognize(pages,progress,signal){
    await script("vendor/ocr/tesseract.min.js");
    signal.throwIfAborted();
    const base=local("vendor/ocr/");let page=1,terminated=false;
    const worker=await Tesseract.createWorker("kor",1,{workerPath:base+"worker.min.js",workerBlobURL:false,corePath:base+"tesseract-core-lstm.js",langPath:base,gzip:false,logger:m=>progress(page+" / "+pages.length+"쪽 · "+(m.status==="recognizing text"?Math.round(m.progress*100)+"%":"문자 인식 준비 중"))});
    const stop=()=>{if(!terminated){terminated=true;void worker.terminate();}};
    signal.addEventListener("abort",stop,{once:true});
    const output=[];
    try{
      await worker.setParameters({tessedit_pageseg_mode:"6",preserve_interword_spaces:"1"});
      for(const item of pages){signal.throwIfAborted();const result=await worker.recognize(item.blob);output.push(result.data.text);page++;}
    }finally{signal.removeEventListener("abort",stop);stop();}
    return output.join("\n");
  }
  // ---- AI 문자 인식: 사이트 서버(/api/moarok/ocr)가 Claude로 읽는다. 연결·한도 문제면 위의 기기 안 인식으로 이어 간다. ----
  const AI_URL=new URL("/api/moarok/ocr",location.origin).href,AI_LIMIT=3.6e6;
  class AiUnavailable extends Error{}
  async function aiRequest(mode,blobs,{hint="",signal}={}){
    const form=new FormData();form.append("mode",mode);if(hint)form.append("hint",hint);
    blobs.forEach((b,i)=>form.append("file",b,b.type==="application/pdf"?"document.pdf":"page-"+(i+1)+".jpg"));
    let res;
    try{res=await fetch(AI_URL,{method:"POST",body:form,signal,credentials:"same-origin"});}
    catch(e){if(e.name==="AbortError")throw e;throw new AiUnavailable("AI 인식 서버에 연결하지 못했습니다.");}
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new AiUnavailable(data.error||"AI 인식을 사용할 수 없습니다.");
    return data;
  }
  async function pool(items,limit,fn){
    let next=0;const run=async()=>{while(next<items.length){const i=next++;await fn(items[i],i);}};
    await Promise.all(Array.from({length:Math.min(limit,items.length)},run));
  }
  const won=v=>{const n=CardLedger.amountValue(v);return n===null?String(v||""):n.toLocaleString("ko-KR");};
  async function aiStatement(file,pages,progress,signal){
    // 원본 PDF가 작으면 통째로 보낸다 — 글자 층과 앞뒤 쪽(명세서 기간)을 함께 읽어 더 정확하다.
    if(file&&file.size<=AI_LIMIT&&await kind(file)==="pdf"){
      progress("AI가 카드 사용내역을 읽는 중");
      const r=await aiRequest("statement",[file],{signal});return {rows:r.rows||[],period:r.period||""};
    }
    const images=[];
    for(const [i,p] of pages.entries()){signal?.throwIfAborted();progress("AI에 보낼 이미지 준비 · "+(i+1)+" / "+pages.length+"쪽");images.push(await toJpeg(p.blob));}
    // 첫 쪽에서 명세서 기간을 읽고, 나머지 쪽은 그 기간을 알려 주며 세 쪽씩 함께 읽는다.
    progress("AI가 카드 사용내역을 읽는 중 · 1 / "+images.length+"쪽");
    const first=await aiRequest("statement",[images[0]],{signal}),found=[first.rows||[]];let done=1;
    await pool(images.slice(1),3,async(img,i)=>{
      const r=await aiRequest("statement",[img],{hint:first.period||"",signal});found[i+1]=r.rows||[];
      progress("AI가 카드 사용내역을 읽는 중 · "+(++done)+" / "+images.length+"쪽");
    });
    return {rows:found.flat(),period:first.period||""};
  }
  async function readStatement(file,pages,progress,signal){
    try{
      const r=await aiStatement(file,pages,progress,signal);
      const rows=r.rows.map((x,i)=>({row:i+1,date:CardLedger.normalizeDate(x.date)||x.date,merchant:x.merchant,amount:won(x.amount),approval:x.approval,industry:x.industry}));
      const text=[r.period&&"명세서 기간 · "+r.period,"거래일 | 가맹점 | 금액 | 승인번호 | 업종",
        ...rows.map(x=>[x.date,x.merchant,x.amount,x.approval||"-",x.industry||"-"].join(" | "))].filter(Boolean).join("\n");
      return {rows,text,source:"ai"};
    }catch(e){
      if(e.name==="AbortError")throw e;
      progress((e instanceof AiUnavailable?e.message+" ":"")+"이 기기에서 글자를 읽습니다. 시간이 조금 걸립니다.");
      const text=await recognize(pages,progress,signal);
      return {rows:CardLedger.scanRows(text),text,source:"local",note:e.message};
    }
  }
  async function readReceipt(item,progress,signal){
    const pages=(item.pages||[item]).slice(0,4);
    try{
      progress("AI가 영수증을 읽는 중");
      const images=[];for(const p of pages)images.push(await toJpeg(p.blob));
      const v=(await aiRequest("receipt",images,{signal})).values||{},amount=CardLedger.amountValue(v.amount);
      return {source:"ai",values:{date:[CardLedger.normalizeDate(v.date)].filter(Boolean),merchant:[v.merchant].filter(Boolean),
        amount:amount===null?[v.amount].filter(Boolean):[amount],approval:[v.approval].filter(Boolean)}};
    }catch(e){
      if(e.name==="AbortError")throw e;
      progress("이 기기에서 영수증을 읽는 중");
      return {source:"local",values:CardLedger.receiptValues(await recognize(pages,progress,signal))};
    }
  }
  window.EvidenceFiles={attachment,kind,digest,workbook,industryIndex,recognize,approvalSlips,matchesCharge,normalizeImage,readStatement,readReceipt};
})();
