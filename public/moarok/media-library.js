/* The import ZIP is read in the browser. Media entries are stored without ZIP compression
   so each photo or PDF can be sliced directly from the file. */
(() => {
  "use strict";
  const decoder=new TextDecoder("utf-8");
  async function openBundle(file){
    const tail=new DataView(await file.slice(-65557).arrayBuffer());
    let pos=tail.byteLength-22;
    for(;pos>=0&&tail.getUint32(pos,true)!==0x06054b50;pos--){}
    if(pos<0)throw new Error("모아록 자료 ZIP을 선택해 주세요.");
    const size=tail.getUint32(pos+12,true),offset=tail.getUint32(pos+16,true);
    if(size>16e6||offset+size>file.size)throw new Error("자료 ZIP의 목록을 읽을 수 없습니다.");
    const index=new DataView(await file.slice(offset,offset+size).arrayBuffer()),entries=new Map();
    for(let i=0;i<index.byteLength;){
      if(index.getUint32(i,true)!==0x02014b50)throw new Error("자료 ZIP이 손상되었습니다.");
      const length=index.getUint16(i+28,true),name=decoder.decode(new Uint8Array(index.buffer,i+46,length));
      entries.set(name,{pos:index.getUint32(i+42,true),size:index.getUint32(i+20,true),method:index.getUint16(i+10,true)});
      i+=46+length+index.getUint16(i+30,true)+index.getUint16(i+32,true);
    }
    async function blob(name,type){
      const e=entries.get(name);
      if(!e||e.method!==0)throw new Error("모아록에서 준비한 자료 ZIP을 선택해 주세요.");
      const local=new DataView(await file.slice(e.pos,e.pos+30).arrayBuffer());
      if(local.byteLength!==30||local.getUint32(0,true)!==0x04034b50)throw new Error("자료 파일을 읽을 수 없습니다.");
      const start=e.pos+30+local.getUint16(26,true)+local.getUint16(28,true);
      if(start+e.size>offset)throw new Error("자료 파일이 잘렸습니다.");
      return file.slice(start,start+e.size,type);
    }
    const manifestFile=await blob("moarok.json","application/json");
    if(manifestFile.size>8e6)throw new Error("자료 목록이 너무 큽니다.");
    const m=JSON.parse(await manifestFile.text());
    if(m.version!==1||!Array.isArray(m.photos)||!Array.isArray(m.receipts))throw new Error("지원하지 않는 모아록 자료 형식입니다.");
    const photos=[],receipts=[];
    for(const p of m.photos){
      photos.push({id:"photo:"+p.id,name:p.name,date:p.date,group:p.group,autoEligible:p.autoEligible===true,blob:await blob(p.image,"image/jpeg")});
    }
    for(const r of m.receipts){
      if(!CardLedger.normalizeDate(r.date)||!r.approval||!Number.isSafeInteger(r.amount))throw new Error("영수증의 거래 정보를 읽을 수 없습니다.");
      const id=r.card!==undefined?"slip-key:"+JSON.stringify([r.date,r.approval,r.amount,r.card]):"slip:"+r.id;
      receipts.push({id,name:r.name,blob:await blob(r.pdf,"application/pdf"),pages:[{id:id+":1",blob:await blob(r.image,"image/jpeg")}],
        chargeId:null,receiptMatch:{date:r.date,approval:r.approval,amount:r.amount},readValues:{date:[r.date],approval:[r.approval],amount:[r.amount],merchant:r.merchant?[r.merchant]:[]}});
    }
    return {photos,receipts};
  }
  function photoDate(name){
    const m=name.match(/(20\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?!\d)/);
    return m?CardLedger.normalizeDate(m.slice(1).join("-")):"";
  }
  async function localPhotos(files){
    const photos=[];let skipped=0;
    for(const file of files){
      const path=file.webkitRelativePath||file.name,date=photoDate(file.name)||photoDate(path);
      const type=await EvidenceFiles.kind(file);
      if(type!=="image"&&type!=="convertible"){skipped++;continue;}
      let image=file;
      if(type==="convertible"){try{image=await EvidenceFiles.normalizeImage(file);}catch{skipped++;continue;}}
      const folder=path.split("/").slice(0,-1).join(" / ");
      const stem=file.name.replace(/\.[^.]+$/,"").replace(/^.*?20\d{2}[-_. ]?\d{2}[-_. ]?\d{2}[_ .-]*/,"").replace(/[_ -]\d{1,3}$/,"");
      const group=[folder,stem||"회의 사진"].filter(Boolean).join(" · ");
      const id="photo:"+await EvidenceFiles.digest(file);
      photos.push({id,date,name:image.name,group,autoEligible:!/(스크린샷|screenshot|영수증|승인전표|포스터)/i.test(path),blob:image});
    }
    return {photos,receipts:[],skipped};
  }
  function setup({dashboard,notify,updated}){
    const $=id=>document.getElementById(id);
    const status=$("mediaStatus"),zip=$("mediaZip"),folder=$("mediaPhotoFolder"),pdfs=$("slipPdfs"),buttons=[$("importMedia"),$("importPhotoFolder"),$("importSlips")];
    async function counts(){const c=await dashboard.mediaCounts();$("mediaCount").textContent=c.photos||c.receipts?"사진 "+c.photos+"장 · 영수증 "+c.receipts+"건":"";}
    buttons[0].onclick=()=>zip.click();buttons[1].onclick=()=>folder.click();buttons[2].onclick=()=>pdfs.click();
    async function register(input,read){
      if(!input.files.length)return;
      const files=Array.from(input.files);input.value="";
      buttons.forEach(b=>b.disabled=true);status.textContent="자료를 읽어 거래와 대조하고 있습니다…";
      try{
        const data=await read(files),result=await dashboard.registerMedia(data.photos,data.receipts);
        status.textContent="사진 "+result.addedPhotos+"장과 영수증 "+result.addedReceipts+"건을 등록했습니다. 거래 "+result.matched+"건에 영수증을 연결했습니다."+
          (data.skipped?" 자동으로 읽을 수 없는 항목 "+data.skipped+"개는 건너뛰었습니다.":"");
        await counts();await updated();
      }catch(e){status.textContent=e.name==="QuotaExceededError"?"저장 공간이 부족합니다.":"자료를 등록하지 못했습니다."+(/[가-힣]/.test(e?.message||"")?" "+e.message:" 잠시 뒤 다시 시도해 주세요.");notify(status.textContent);}
      finally{buttons.forEach(b=>b.disabled=false);}
    }
    zip.onchange=()=>register(zip,([file])=>openBundle(file));folder.onchange=()=>register(folder,localPhotos);
    pdfs.onchange=()=>register(pdfs,async files=>{
      const out={photos:[],receipts:[],skipped:0};
      for(const [i,file] of files.entries()){
        status.textContent="승인전표 "+(i+1)+" / "+files.length+" — "+file.name;
        try{const rows=await EvidenceFiles.approvalSlips(file,msg=>{status.textContent="승인전표 "+(i+1)+" / "+files.length+" — "+file.name+" · "+msg;});out.receipts.push(...rows.receipts);out.skipped+=rows.skipped;}
        catch{out.skipped++;}
      }return out;
    });
    // 잠금을 풀기 전에는 저장소를 열지 않는다(이 기기 자료를 지운 뒤 빈 저장소가 다시 생기지 않게).
    const live=()=>window.MoarokSync?.isUnlocked?.()!==false;
    if(live())void counts().catch(()=>{});
    window.addEventListener("moarok:unlocked",()=>void counts().catch(()=>{}));
    window.addEventListener("moarok:locked",()=>{$("mediaCount").textContent="";status.textContent="";});
    // 다른 곳(카드 사용내역서 불러오기의 승인전표 저장 등)에서 자료가 늘면 개수를 다시 센다.
    window.addEventListener("moarok:media",()=>{if(live())void counts().catch(()=>{});});
  }
  window.MediaLibrary={setup};
})();
