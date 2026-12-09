(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const sections = [
    {key:"photos",host:"photoInput",num:1,title:"회의 사진",icon:"image"},
    {key:"receipts",host:"receiptInput",num:2,title:"회의비 증빙 영수증",icon:"receipt"}
  ];
  const fieldIds = ["date","time","topic","people","summary","author","authorOrg","authorRole","transcript"];
  // 이 브라우저에서 마지막으로 저장한 작성자(소속·성함·직책)를 새 회의록에 미리 채운다. 없으면 들어올 때 적은 이름.
  const AUTHOR_KEY="moarok.author";
  function rememberedAuthor(){
    try{const a=JSON.parse(localStorage.getItem(AUTHOR_KEY)||"null");if(a&&a.author)return {author:String(a.author),authorOrg:String(a.authorOrg||""),authorRole:String(a.authorRole||"")};}catch{}
    return {author:window.MoarokSync?.member?.()||"",authorOrg:"",authorRole:""};
  }
  function rememberAuthor(record){
    if(!record.author.trim())return;
    try{localStorage.setItem(AUTHOR_KEY,JSON.stringify({author:record.author.trim(),authorOrg:record.authorOrg.trim(),authorRole:record.authorRole.trim()}));}catch{}
  }
  const emptyDoc = () => ({id:crypto.randomUUID(),rev:0,updated:0,date:"",time:"",topic:"",people:"",summary:"",author:"",authorOrg:"",authorRole:"",topics:[],affiliations:[],transcript:"",photos:[],receipts:[],...rememberedAuthor()});
  let doc = emptyDoc(), dirty = false, database, savedRecords = [], view = "editor", toastTimer, writing = false, remoteChange = null, libFilter = "all", stale = false;
  const member=()=>MoarokSync.member()||"";
  // 기록 시각: "12월 3일 14:02".
  const stamp=ms=>{if(!ms)return "";const d=new Date(ms);return (d.getMonth()+1)+"월 "+d.getDate()+"일 "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");};
  const urls = new Map();
  let linkedFiles=[],linkedPhotos=[],linkedCharges=[],pendingCharge=null,linkedVersion=0,photoVersion=0;

  function el(tag, cls, value) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (value !== undefined) node.textContent = value;
    return node;
  }
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns,"svg");
    const use = document.createElementNS(ns,"use");
    use.setAttribute("href","#i-"+name);
    svg.append(use); svg.setAttribute("aria-hidden","true");
    return svg;
  }
  function notify(msg,{action="",run=null}={}) {
    // 알림 상자는 늘 두고 글자만 바꾼다 — 화면 읽기 프로그램이 저장·오류 알림을 놓치지 않는다.
    // 되돌리기 같은 할 일이 붙으면 조금 더 오래 두고, 마우스를 올리거나 초점이 들어가 있는 동안은 닫지 않는다.
    clearTimeout(toastTimer); const toast=$("toast"); toast.replaceChildren(el("span","toastText",msg));toast.dataset.message=msg;
    if(action&&run){const b=el("button","toastAction",action);b.type="button";b.onclick=()=>{clearToast();void run();};toast.append(b);}
    toast.classList.add("show");toastTimer=setTimeout(clearToast,action?9000:4500);
  }
  function clearToast(){clearTimeout(toastTimer);const toast=$("toast");toast.classList.remove("show");toast.replaceChildren();delete toast.dataset.message;}
  {
    const toast=$("toast"),hold=()=>clearTimeout(toastTimer),later=()=>{if(toast.classList.contains("show")){clearTimeout(toastTimer);toastTimer=setTimeout(clearToast,4000);}};
    toast.addEventListener("pointerenter",hold);toast.addEventListener("focusin",hold);toast.addEventListener("pointerleave",later);toast.addEventListener("focusout",later);
  }
  function button(label,fn,cls="smallbutton"){const b=el("button",cls,label);b.type="button";b.onclick=fn;return b;}
  // 확인 대화상자 하나로 여러 선택지를 묻는다. 누른 버튼의 value를 돌려주고, 취소·Esc면 "".
  function ask({title,text,actions,cancel="취소"}){
    const dialog=$("confirmDialog");
    if(dialog.open)return Promise.resolve("");
    $("dialogTitle").textContent=title;$("dialogText").textContent=text;
    const bar=$("dialogActions"),no=el("button","button outline",cancel);no.value="cancel";no.autofocus=true;bar.replaceChildren(no);
    for(const a of actions){const b=el("button","button "+(a.kind||"primary"),a.label);b.value=a.value;if(a.id)b.id=a.id;bar.append(b);}
    dialog.returnValue="";
    return new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue==="cancel"?"":dialog.returnValue),{once:true});dialog.showModal();});
  }
  async function confirmChange(title, message, yes, {danger=false}={}) {
    return await ask({title,text:message,actions:[{value:"yes",label:yes,kind:danger?"danger":"primary",id:"confirmYes"}]})==="yes";
  }
  function openDatabase() {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open("moarok-minutes",3);
      req.onupgradeneeded=()=>{
        const conn=req.result;
        if(!conn.objectStoreNames.contains("documents"))conn.createObjectStore("documents",{keyPath:"id"}).createIndex("updated","updated");
        if(!conn.objectStoreNames.contains("charges"))conn.createObjectStore("charges",{keyPath:"id"}).createIndex("meetingId","meetingId");
        if(!conn.objectStoreNames.contains("approvalFiles"))conn.createObjectStore("approvalFiles",{keyPath:"id"}).createIndex("chargeId","chargeId");
        if(!conn.objectStoreNames.contains("statements"))conn.createObjectStore("statements",{keyPath:"id"});
        if(!conn.objectStoreNames.contains("meetingPhotos"))conn.createObjectStore("meetingPhotos",{keyPath:"id"}).createIndex("date","date");
      };
      req.onblocked=()=>notify("다른 모아록 탭을 닫거나 새로고침하면 저장소 업데이트가 이어집니다.");
      req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>db.close();resolve(db);};
      req.onerror=()=>reject(req.error);
    });
  }
  function db() {return database ||= openDatabase().catch(err=>{database=null;throw err;});}
  async function readDocument(id) {
    const conn=await db();
    return new Promise((resolve,reject)=>{
      const req=conn.transaction("documents").objectStore("documents").get(id);
      req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
    });
  }
  async function listDocuments() {
    const conn=await db();
    return new Promise((resolve,reject)=>{
      const list=[], transaction=conn.transaction(["documents","charges","approvalFiles"]);
      const chargeRows=transaction.objectStore("charges").getAll();
      const approvalFiles=transaction.objectStore("approvalFiles").getAll();
      const req=transaction.objectStore("documents").index("updated").openCursor(null,"prev");
      req.onsuccess=()=>{
        const cur=req.result;
        if (cur) {
          const {id,rev,date,topic,people,author,summary,updated,updatedBy,trashedAt,trashedBy,aiDraft,photos,receipts}=cur.value;
          list.push({id,rev,date,topic,people,author,summary,updated,updatedBy,trashedAt,trashedBy,aiDraft,linked:false,count:photos.length+receipts.reduce((n,f)=>n+(f.pages?.length||1),0)});
          cur.continue();
        }
      };
      transaction.oncomplete=()=>{
        const byId=new Map(list.map(d=>[d.id,d])),byCharge=new Map();
        for(const row of chargeRows.result){const d=byId.get(row.meetingId);if(d){d.count+=row.meetingPhotos?.length||0;if(!row.deletedAt)d.linked=true;byCharge.set(row.id,d);}}
        for(const f of approvalFiles.result){const d=byCharge.get(f.chargeId);if(d)d.count+=f.pages?.length||1;}
        resolve(list);
      }; transaction.onerror=()=>reject(transaction.error);
    });
  }
  class Conflict extends Error{constructor(kind,message){super(message);this.kind=kind;}}
  // 회의록 쓰기는 모두 여기를 거친다: save(저장) · trash(휴지통) · restore(되살리기) · purge(영구 삭제).
  // 그사이 다른 사람이 먼저 고쳤으면(rev가 다르면) Conflict("doc"), 거래에 다른 회의록이 먼저 붙었으면 Conflict("charge").
  async function commit(record, action="save", chargeId="") {
    const conn=await db(),touched=[{store:"documents",id:record.id}];
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction(["documents","charges"],"readwrite"), store=tx.objectStore("documents"),charges=tx.objectStore("charges");
      let conflict="";
      const check=store.get(record.id);
      check.onsuccess=()=>{
        const current=check.result;
        if ((current?.rev || 0)!==record.rev) {conflict="doc";tx.abort();return;}
        if (action==="purge") {
          store.delete(record.id);
          const items=charges.index("meetingId").openCursor(record.id);
          items.onsuccess=()=>{const cur=items.result;if(cur){touched.push({store:"charges",id:cur.value.id});cur.update({...cur.value,meetingId:"",legacyIds:[],review:""});cur.continue();}};
        }else if(action==="trash"||action==="restore"){
          if(!current){conflict="doc";tx.abort();return;}
          const next={...current,rev:current.rev+1};
          if(action==="trash"){next.trashedAt=Date.now();next.trashedBy=member();}else{delete next.trashedAt;delete next.trashedBy;}
          store.put(next);
        }else{
          store.put({...record,rev:record.rev+1,updated:Date.now(),updatedBy:member()});
          if(chargeId){const r=charges.get(chargeId);r.onsuccess=()=>{
            if(!r.result||r.result.deletedAt||r.result.meetingId||r.result.minuteFile){conflict="charge";tx.abort();return;}
            charges.put({...r.result,meetingId:record.id,legacyIds:record.receipts.map(f=>f.id),review:""});touched.push({store:"charges",id:chargeId});
          };}
        }
      };
      tx.oncomplete=()=>{MoarokSync.touched(touched);resolve();};
      tx.onabort=()=>reject(conflict==="doc"?new Conflict("doc","다른 사람(또는 다른 창)이 이 회의록을 먼저 고쳤습니다."):conflict==="charge"?new Conflict("charge","이 카드 사용 건에는 다른 회의록이 먼저 연결되었습니다."):(tx.error || new Error("저장을 완료하지 못했습니다.")));
    });
  }
  const markDirty=()=>{dirty=true;setStatus();};
  // 저장 상태: 고친 것이 있는지, 이 기기에만 있는지, 공유 공간까지 올라갔는지.
  function saveState(){
    if(dirty)return "저장 전 변경 사항";
    if(!doc.rev)return "아직 저장하지 않음";
    if(MoarokSync.isPending("documents",doc.id))return MoarokSync.offline()?"이 기기에 저장됨 · 연결되면 올립니다":"이 기기에 저장됨 · 올리는 중";
    return "공유 공간에 저장됨";
  }
  const setStatus=()=>{
    $("saveStatus").textContent=saveState();
    // 저장 버튼이 곧 저장 상태 표시다: 고친 것이 없으면 조용한 "저장됨"으로 바뀐다.
    const saved=!dirty&&!!doc.rev,button=$("save");
    button.classList.toggle("primary",!saved);button.classList.toggle("outline",saved);button.lastChild.textContent=saved?"저장됨":"회의록 저장";
    syncPane();
  };
  function dateLabel(value) {
    if (!value) return "";
    const [y,m,d]=value.split("-").map(Number);
    return y+"년 "+m+"월 "+d+"일";
  }
  function assetUrl(item) {
    // 다른 사람이 올린 파일은 공유 공간 주소로, 이 브라우저에 있는 파일은 Blob 주소로 연다.
    if (!(item.blob instanceof Blob)) return MoarokFiles.url(item);
    if (!urls.has(item.id)) urls.set(item.id,URL.createObjectURL(item.blob));
    return urls.get(item.id);
  }
  const orgFor=name=>doc.affiliations.find(p=>p.name===name)?.org || "";
  function renderAffiliations() {
    const host=$("affiliationFields"),people=Minutes.names(doc.people);
    host.replaceChildren();host.hidden=!people.length;
    for(const name of people) {
      const group=el("fieldset","attendeeRow");
      group.append(el("legend","",name));
      const fields=el("div","personFields");
      for(const [key,title] of [["org","소속(기관·부서)"],["role","직책"]]){
        const label=el("label","",title),input=el("input");
        input.setAttribute("aria-label",name+" "+title);
        input.value=doc.affiliations.find(p=>p.name===name)?.[key]||"";
        input.oninput=()=>{
          let entry=doc.affiliations.find(p=>p.name===name);
          if(!entry){entry={name};doc.affiliations.push(entry);}
          entry[key]=input.value;markDirty();refreshPreview();
        };
        label.append(input);fields.append(label);
      }
      group.append(fields);host.append(group);
    }
  }
  function renderRoster(print=false) {
    const table=el("table","participantTable"),head=table.createTHead().insertRow(),body=table.createTBody();
    table.setAttribute("aria-label","작성자 및 참석자 명단");
    for(const title of ["구분","소속(기관·부서)","성함","직책"])head.append(el("th","",title));
    function person(type,org,name,role){
      const tr=body.insertRow();
      for(const value of [type,org,name,role])tr.append(el("td",value||print?"":"placeholder",value||"미기재"));
    }
    person("작성자",doc.authorOrg,doc.author,doc.authorRole);
    for(const name of Minutes.names(doc.people)){
      const entry=doc.affiliations.find(p=>p.name===name)||{};
      person("참석자",entry.org,name,entry.role);
    }
    return table;
  }
  // 주요내용: [논의]·[결정]·[후속 업무] 표시는 소제목으로, 줄은 글머리표 목록으로 옮긴다.
  function renderSummary(text,print){
    const box=el("div","bodytext");
    if(!text){box.classList.add("placeholder");box.textContent=print?"미기재":"녹취를 AI로 정리하거나 회의 내용을 직접 입력하세요.";return box;}
    let list=null;
    for(const line of text.split("\n")){
      const head=line.match(/^\[(논의|결정|후속 업무)\]$/u);
      if(head){box.append(el("h4","",head[1]==="후속 업무"?"후속 업무":head[1]+" 사항"));list=null;continue;}
      if(!line.trim()){list=null;continue;}
      if(!list){list=el("ul");box.append(list);}
      list.append(el("li","",line.replace(/^•\s*/u,"")));
    }
    return box;
  }
  const won=v=>Number.isFinite(Number(v))&&v!==""&&v!==null?Number(v).toLocaleString("ko-KR")+"원":"";
  function renderPaper(print=false) {
    const pages=document.createDocumentFragment(), main=el("article","paper");
    const parts=sections.map(part=>({part,items:pagesFor(part)})),total=1+parts.reduce((n,p)=>n+p.items.length,0);
    const title=doc.topic.trim(),when=[dateLabel(doc.date),doc.time].filter(Boolean).join("  ");
    main.append(el("div","docline"),el("h2","","회의록"));
    if(doc.aiDraft)main.append(el("p","draftMark","초안 · 내용 확인 전"));
    const info=el("dl");
    // 이 회의록이 증빙하는 카드 사용 건(저장 전이면 연결될 건)을 1쪽에 함께 적는다.
    const spend=(pendingCharge?[pendingCharge]:linkedCharges).map(c=>[dateLabel(c.date),c.merchant,won(c.amount),c.approval&&"승인 "+c.approval].filter(Boolean).join(" · ")).join("\n");
    for (const [label,value] of [["일시",when],["주제",title],...(spend?[["집행 내역",spend]]:[])]) {
      info.append(el("dt","",label),el("dd",value?"":"placeholder",value || (print?"미기재":"입력 대기")));
    }
    main.append(info,renderRoster(print),el("h3","","주요내용"),renderSummary(Minutes.bulletSummary(doc.summary),print));
    const index=el("div","appendIndex");
    for (const {part,items} of parts) {
      const row=el("div","indexRow"),label=el("span");
      label.append(el("b","","별첨 "+part.num),document.createTextNode(part.title));
      row.append(label,el("span","",items.length+"장"));index.append(row);
    }
    main.append(index,el("p","pageNo","1 / "+total));pages.append(main);
    let n=1;
    for (const {part,items} of parts) items.forEach(({item,imageFile,pageNum},i)=>{
      const page=el("article","paper imageSheet"),head=el("div","runHead");
      head.append(el("span","","회의록 · "+(title||"제목 없음")),el("span","",when||"일시 미기재"));
      page.append(head,el("div","docline"),el("h2","attachmentTitle","별첨 "+part.num+" · "+part.title));
      const image=el("img");image.src=assetUrl(imageFile);image.alt=part.title+" "+(i+1);
      const caption=el("p","",(i+1)+" / "+items.length+"  ·  "+item.name+(pageNum?" · 원본 "+pageNum+"쪽":""));
      if(!print&&MoarokFiles.type(item)==="application/pdf"&&pageNum<=1){
        const open=el("a","appendPdf","PDF 열기");open.href=assetUrl(item);open.target="_blank";open.rel="noopener";caption.append(document.createTextNode(" · "),open);
      }
      page.append(image,caption,el("p","pageNo",(++n)+" / "+total));
      pages.append(page);
    });
    return pages;
  }
  function pagesFor(part){
    const files=filesForSection(part);
    return files.flatMap(item=>(item.pages||[item]).map((imageFile,i)=>({item,imageFile,pageNum:item.pages?i+1:0})));
  }
  function filesForSection(part){
    const local=doc[part.key],ids=new Set(local.map(f=>f.id));
    return [...local,...(part.key==="receipts"?linkedFiles:linkedPhotos).filter(f=>!ids.has(f.id))];
  }
  async function refreshLinked(strict=false){
    const id=doc.id,turn=++linkedVersion;
    try{const assets=await dashboard.linkedAssets(id,pendingCharge?.id);if(doc.id===id&&turn===linkedVersion){linkedFiles=assets.receipts;linkedPhotos=assets.photos;linkedCharges=assets.charges;renderUploads();refreshPreview();syncPane();}}
    catch(e){if(strict)throw e;notify("거래에 연결된 영수증을 불러오지 못했습니다. 다른 모아록 탭을 확인해 주세요.");}
  }
  function refreshPreview() {$("previewSheets").replaceChildren(renderPaper());}
  function switchTab(files) {
    for(const [id,on] of [["tabBody",!files],["tabFiles",files]]){const tab=$(id);tab.classList.toggle("active",on);tab.setAttribute("aria-selected",String(on));tab.tabIndex=on?0:-1;}
    $("bodyFields").hidden=files;$("fileFields").hidden=!files;
  }
  // 탭은 ←·→·Home·End로 옮겨 가며 바로 연다.
  document.querySelector('.tabs[role="tablist"]').addEventListener("keydown",e=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();const files=e.key==="End"||(e.key!=="Home"&&$("tabBody").getAttribute("aria-selected")==="true");
    switchTab(files);$(files?"tabFiles":"tabBody").focus();
  });
  // 모아록이 만든 한국어 안내만 덧붙인다(브라우저의 영어 오류문은 빼고 파일 이름만).
  const said=(e,fallback)=>/[가-힣]/.test(e?.message||"")?e.message:fallback;
  const reason=(file,e)=>file.name+(/[가-힣]/.test(e?.message||"")?" — "+e.message:"");
  async function addFiles(part, files) {
    const target=doc, accepted=[], rejected=[];
    for (const file of files) {
      if(part.key==="receipts"){
        try{
          if(await EvidenceFiles.kind(file)==="pdf"){
            if(doc.rev||pendingCharge)await refreshLinked(true);
            // 여러 장짜리 승인전표 PDF는 이 회의의 거래에 맞는 전표(연결된 거래가 없으면 고른 전표)만 이미지로 만든다.
            const asFile=x=>({receiptMatch:{date:x.date,approval:x.approval,amount:x.amount},readValues:{merchant:[x.merchant]},slip:x});
            const pick=async slips=>linkedCharges.length?slips.filter(x=>linkedCharges.some(row=>EvidenceFiles.matchesCharge(asFile(x),row)))
              :slips.length===1?slips:(await chooseSlips(slips.map(asFile))).map(f=>f.slip);
            const parsed=await EvidenceFiles.approvalSlips(file,notify,pick);
            if(target!==doc)return;
            if(parsed.recognized){
              if(!parsed.receipts.length){rejected.push(file.name+" · "+(linkedCharges.length?"일치하는 전표 없음":"고른 전표 없음"));continue;}
              const present=new Set([...doc.receipts,...linkedFiles,...accepted].map(f=>f.id));
              accepted.push(...parsed.receipts.filter(f=>!present.has(f.id)));continue;
            }
          }
          accepted.push(await EvidenceFiles.attachment(file,notify));
        }catch(e){rejected.push(reason(file,e));}
        continue;
      }
      let image, temporary;
      try {
        // JPG·PNG·WebP는 그대로, 아이폰 HEIC 등은 브라우저가 열 수 있으면 JPG로 바꿔 받는다.
        const photo=await EvidenceFiles.normalizeImage(file);
        image=new Image();temporary=URL.createObjectURL(photo);image.src=temporary;
        await image.decode();
        accepted.push({id:crypto.randomUUID(),name:photo.name,blob:photo});
      } catch(e) {rejected.push(reason(file,e));}
      finally {if(temporary) URL.revokeObjectURL(temporary);}
    }
    if(target!==doc) return;
    if(accepted.length) {doc[part.key].push(...accepted);markDirty();renderUploads();refreshPreview();}
    const added=accepted.length?part.title+" "+accepted.length+"장을 추가했습니다. ":"";
    if(added||rejected.length)notify(added+(rejected.length?"확인할 파일 · "+rejected.join(", "):""));
  }
  async function chooseSlips(files){
    const dialog=$("chooseSlips"),list=$("slipChoices");if(dialog.open)return [];
    list.replaceChildren();dialog.returnValue="";
    const selected=new Set();
    for(const f of files){const r=f.receiptMatch,label=el("label"),check=el("input");
      check.type="checkbox";check.onchange=()=>{if(check.checked)selected.add(f);else selected.delete(f);};
      label.append(check,document.createTextNode([r.date,f.readValues.merchant[0],r.amount.toLocaleString("ko-KR")+"원","승인 "+r.approval].filter(Boolean).join(" · ")));list.append(label);}
    return new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue==="add"?[...selected]:[]),{once:true});dialog.showModal();});
  }
  function renderUploads() {
    $("fileCount").textContent=sections.reduce((n,p)=>n+filesForSection(p).length,0);
    for (const part of sections) {
      const box=$(part.host),head=el("div","attachmentHead");
      head.append(icon(part.icon),el("h3","","별첨 "+part.num+" · "+part.title));
      const pick=el("button","uploadArea"),input=el("input");
      const isReceipt=part.key==="receipts";
      pick.type="button";pick.append(icon("plus"),el("span","",part.title+" 추가"),el("small","",(isReceipt?"PDF, ":"")+"JPG, PNG, WebP, HEIC · 끌어놓거나 선택"));
      input.type="file";input.accept=(isReceipt?"application/pdf,":"")+"image/jpeg,image/png,image/webp,.heic,.heif";input.multiple=true;input.hidden=true;
      input.onchange=()=>{if(input.files.length)void addFiles(part,Array.from(input.files));input.value="";};
      pick.onclick=()=>input.click();
      pick.ondragover=e=>{e.preventDefault();pick.classList.add("dragover");};
      pick.ondragleave=()=>pick.classList.remove("dragover");
      pick.ondrop=e=>{e.preventDefault();pick.classList.remove("dragover");if(e.dataTransfer.files.length)void addFiles(part,Array.from(e.dataTransfer.files));};
      box.replaceChildren(head,pick,input);
      for (const item of doc[part.key]) {
        const row=el("div","fileRow"),thumb=el("img"),remove=el("button","smallbutton","제거");
        thumb.src=assetUrl(item.pages?.[0]||item);thumb.alt="";
        remove.setAttribute("aria-label",item.name+" 제거");
        remove.onclick=()=>{
          if(item.libraryDate)doc.dismissedPhotos=[...new Set([...(doc.dismissedPhotos||[]),item.id])];
          doc[part.key]=doc[part.key].filter(f=>f.id!==item.id);
          URL.revokeObjectURL(urls.get(item.id));urls.delete(item.id);
          markDirty();renderUploads();refreshPreview();if(item.libraryDate)void matchPhotos();
        };
        row.append(thumb,el("span","",item.name),remove);box.append(row);
      }
      for(const f of filesForSection(part).slice(doc[part.key].length)){
        const row=el("div","fileRow"),thumb=el("img");thumb.src=assetUrl(f.pages?.[0]||f);thumb.alt="";
        row.append(thumb,el("span","",f.name+" · 증빙 현황에서 연결"));
        if(isReceipt && MoarokFiles.type(f)==="application/pdf"){const a=el("a","fileLink","PDF 열기");a.href=assetUrl(f);a.target="_blank";a.rel="noopener";row.append(a);}
        box.append(row);
      }
    }
  }
  function loadDoc(record) {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();doc={...emptyDoc(),...record};dirty=false;pendingCharge=null;linkedFiles=[];linkedPhotos=[];linkedCharges=[];linkedVersion++;photoVersion++;remoteChange=null;clearToast();
    for (const key of fieldIds) $(key).value=doc[key] || "";
    $("transcriptBox").open=!doc.rev;
    setStatus();switchTab(false);renderAffiliations();renderTopics();renderUploads();refreshPreview();renderNotice();void matchPhotos();if(doc.rev)void refreshLinked();
  }
  // 편집기 위 알림 줄: 다른 사람이 고친 내용, AI 초안 확인 — 알림 상자처럼 사라지지 않고 할 일을 붙여 둔다.
  function renderNotice(){
    const box=$("docNotice");box.replaceChildren();
    if(remoteChange){
      const line=el("div","notice warnNotice");line.append(el("p","",remoteChange.text));
      if(remoteChange.latest)line.append(button("최신본 보기",()=>void resolveConflict()));
      box.append(line);
    }
    if(doc.aiDraft){
      const line=el("div","notice draftNotice");
      line.append(el("p","",(doc.aiDraft==="local"?"기본 방식으로 만든 초안입니다":"AI가 만든 초안입니다")+". 녹취·메모와 대조해 고친 뒤 ‘내용 확인’을 누르세요. 확인 전에는 증빙 현황에서 ‘본문 보완’으로 남고, 인쇄본에 ‘초안’이 찍힙니다."));
      line.append(button("내용 확인",()=>{doc.aiDraft=false;markDirty();renderNotice();refreshPreview();notify("내용을 확인했습니다. 저장하면 확인한 회의록으로 남습니다.");$("save").focus();},"button primary"));
      box.append(line);
    }
    box.hidden=!box.childElementCount;
  }
  // ---- 회의록 패널: 보관함·증빙 현황에서는 화면을 옮기지 않고 목록 옆(휴대폰은 위로 덮는 시트)에서 회의록을 읽고 고친다.
  // 편집기(#editor)와 저장 버튼은 하나뿐이라 패널을 열 때 패널 안으로 옮기고, 닫을 때 제자리로 돌려놓는다.
  const editorHome=document.createComment("editor"),saveHome=document.createComment("save");
  $("editorView").before(editorHome);$("save").before(saveHome);
  const sheetQuery=matchMedia("(max-width: 899px)");
  let paneHost="",paneReturn=null,paneHistory=false,lastMode="preview",isolated=[];
  const editorShown=()=>view==="editor"||!!paneHost;
  const titleOf=()=>doc.topic.trim()||(doc.rev?"제목 없는 회의록":"새 회의록");
  function syncPane(){
    if(!paneHost)return;
    $("paneTitle").textContent=titleOf();
    $("paneMeta").textContent=[dateLabel(doc.date),doc.rev&&doc.updatedBy?doc.updatedBy+" 수정":"",saveState()].filter(Boolean).join(" · ");
    $("docPane").dataset.saved=doc.rev?"yes":"no";
    // 이 회의록이 어느 카드 사용 건의 증빙인지 — 저장 전이면 연결될 건, 저장 뒤면 연결된 건.
    const charge=pendingCharge||linkedCharges[0],box=$("paneCharge");
    box.hidden=!charge;
    if(charge){
      const amount=Number.isFinite(Number(charge.amount))&&charge.amount!==""?Number(charge.amount).toLocaleString("ko-KR")+"원":"";
      const more=!pendingCharge&&linkedCharges.length>1?" 외 "+(linkedCharges.length-1)+"건":"";
      box.replaceChildren(el("b","",pendingCharge?"저장하면 이 카드 사용 건과 연결":"연결된 카드 사용"),
        el("span","",[charge.merchant,dateLabel(charge.date),amount,charge.approval&&"승인 "+charge.approval].filter(Boolean).join(" · ")+more));
    }
    markRows();
  }
  // 보관함 목록에서 패널에 열린 줄을 표시하고, 저장 안 한 새 회의록은 맨 위 "작성 중" 줄로 보여 준다.
  const draftShown=()=>!doc.rev&&(dirty||paneHost==="library");
  function markRows(){
    if(view!=="library")return;
    if(draftShown()!==!!$("records").querySelector(".record.draft"))return renderRecords();
    const draftTitle=$("records").querySelector(".record.draft strong");if(draftTitle)draftTitle.textContent=titleOf();
    for(const row of $("records").querySelectorAll(".record")){
      const open=row.querySelector(".recordOpen"),on=paneHost==="library"&&(row.classList.contains("draft")||open.dataset.id===doc.id);
      row.classList.toggle("selected",on);row.classList.toggle("unsaved",on&&dirty);
      if(on)open.setAttribute("aria-current","true");else open.removeAttribute("aria-current");
    }
  }
  function setPaneMode(mode,remember=false){
    $("docPane").dataset.mode=mode;if(remember)lastMode=mode;
    $("paneEdit").setAttribute("aria-pressed",String(mode==="edit"));$("panePreview").setAttribute("aria-pressed",String(mode==="preview"));
  }
  // 휴대폰 시트는 대화상자처럼: 뒤 화면을 inert로 막고(키보드·화면 읽기 초점이 뒤로 새지 않게) 뒤로 가기로 닫힌다.
  function applySheet(){
    const pane=$("docPane"),sheet=!!paneHost&&sheetQuery.matches;
    for(const node of isolated)node.inert=false;isolated=[];
    if(sheet){pane.setAttribute("role","dialog");pane.setAttribute("aria-modal","true");}
    else{pane.removeAttribute("role");pane.removeAttribute("aria-modal");}
    for(let node=pane;sheet&&node.parentElement&&node!==document.body;node=node.parentElement){
      for(const other of node.parentElement.children){
        if(other!==node&&!other.inert&&!other.matches("dialog,#toast,script")){other.inert=true;isolated.push(other);}
      }
    }
    if(sheet&&!paneHistory){history.pushState({moarokPane:true},"",location.href);paneHistory=true;}
  }
  sheetQuery.addEventListener("change",applySheet);
  function openPane(host,mode,{focus=true}={}){
    const pane=$("docPane"),slot=$(host==="evidence"?"evidencePaneSlot":"libraryPaneSlot");
    if(pane.parentNode!==slot)slot.append(pane);
    if(!paneHost)paneReturn=document.activeElement;
    $("paneBody").append($("editorView"));$("paneActions").prepend($("save"));
    $("editorView").hidden=false;$("save").hidden=false;slot.hidden=false;pane.hidden=false;
    if(host==="evidence")$("chargeDetail").hidden=true;
    // 패널 안에서는 편집기의 소제목이 패널 제목(h2) 아래 단계가 된다.
    for(const heading of $("editorView").querySelectorAll("h2"))heading.setAttribute("aria-level","3");
    paneHost=host;pane.dataset.state="open";setPaneMode(mode==="auto"?(doc.rev?lastMode:"edit"):mode);syncPane();
    if(doc.rev||pendingCharge)void refreshLinked();
    applySheet();
    pane.scrollTop=0;
    if(pane.getBoundingClientRect().top<0)pane.scrollIntoView({block:"start"});
    if(focus)$("paneTitle").focus({preventScroll:true});
  }
  function closePane({restoreFocus=true,focusId=doc.id,fromHistory=false}={}){
    if(!paneHost)return;
    const host=paneHost,pane=$("docPane");paneHost="";
    applySheet();
    if(paneHistory){paneHistory=false;if(!fromHistory&&restoreFocus)history.back();}
    editorHome.after($("editorView"));saveHome.after($("save"));
    for(const heading of $("editorView").querySelectorAll("h2[aria-level]"))heading.removeAttribute("aria-level");
    $("editorView").hidden=view!=="editor";$("save").hidden=view!=="editor";
    if(host==="evidence"){pane.hidden=true;$("evidencePaneSlot").hidden=true;$("chargeDetail").hidden=false;}
    else pane.dataset.state="empty";
    if(view==="library")renderRecords();
    if(restoreFocus){
      // 닫은 회의록의 목록 줄로 초점을 돌려 키보드로 이어서 고를 수 있게 한다.
      const item=[...document.querySelectorAll("#records .recordOpen")].find(b=>b.dataset.id===focusId);
      (item||(paneReturn?.isConnected?paneReturn:null))?.focus({preventScroll:true});
    }
    paneReturn=null;
  }
  // 닫기·Esc·휴대폰 뒤로 가기·증빙 현황에서 다른 거래 고르기가 모두 여기를 거친다.
  // 닫으면 빈 새 회의록으로 돌아가 작성 화면에 방금 본 문서가 남지 않는다. 취소하면 false.
  async function dismissPane({fromHistory=false}={}){
    if(!paneHost)return true;
    const how=await settleUnsaved("close");if(!how)return false;
    const host=paneHost,focusId=doc.id;
    loadDoc(emptyDoc());closePane({focusId,fromHistory});afterSettle(how);
    if(host==="evidence"){await dashboard.refresh();document.querySelector(".chargeRow.chosen .chargePick")?.focus({preventScroll:true});}
    return true;
  }
  window.addEventListener("popstate",async()=>{
    if(!paneHistory)return;
    paneHistory=false;
    if(paneHost&&!await dismissPane({fromHistory:true})){history.pushState({moarokPane:true},"",location.href);paneHistory=true;}
  });
  function setView(next) {
    if(paneHost&&next!==view)closePane({restoreFocus:false});
    view=next; const edit=next==="editor",library=next==="library";
    $("editorView").hidden=!edit;$("libraryView").hidden=!library;$("evidenceView").hidden=next!=="evidence";$("save").hidden=!edit;
    // 증빙 현황 머리에는 기간 고르기와 '카드 사용내역서 불러오기'가 붙고, 설명 문단 대신 아래 요약 띠가 상황을 말한다.
    const evidence=next==="evidence";$("importStatement").hidden=!evidence;$("chargePeriod").hidden=!evidence;$("pageIntro").hidden=evidence;
    if(library&&!paneHost){
      const pane=$("docPane");$("libraryPaneSlot").append(pane);pane.hidden=false;pane.dataset.state="empty";
      // 작성 화면에서 쓰던 회의록(저장한 것이든 저장 전 새 문서든)은 보관함에 와도 옆에 그대로 열어 둔다.
      // 휴대폰은 시트가 목록을 덮어 버리므로 열지 않고, 목록 맨 위 '작성 중' 줄로 보여 준다.
      if((doc.rev||dirty)&&!sheetQuery.matches)openPane("library","auto",{focus:false});
    }
    const title=edit?"회의록 작성":library?"회의록 보관함":"증빙 현황";
    document.title="모아록 · "+title;$("pageTitle").textContent=title;
    $("pageIntro").textContent=edit?introText():library?"팀이 함께 쓰는 보관함입니다. 회의록을 열어 확인하고 고치세요. 지운 회의록은 휴지통에 모입니다.":"카드 사용 건마다 회의록·영수증·사진을 갖추고, 원본과 대조를 마치면 끝납니다. 증빙 대상인지는 가맹점 이름으로 먼저 추정해 둡니다.";
    for(const [id,on] of [["navEdit",edit],["navLibrary",library],["navEvidence",next==="evidence"]]) {
      $(id).classList.toggle("selected",on);
      if(on) $(id).setAttribute("aria-current","page");else $(id).removeAttribute("aria-current");
    }
    if(next==="evidence")void dashboard.refresh();else dashboard.release();
    if(location.hash!=="#"+next)history.replaceState(null,"","#"+next);
    if(edit&&(doc.rev||pendingCharge))void refreshLinked();
    window.scrollTo(0,0);
  }
  const introText=()=>pendingCharge?"저장하면 "+dateLabel(pendingCharge.date)+" "+pendingCharge.merchant+" 사용 건과 연결됩니다. 회의 일시는 실제 일시를 입력하세요.":doc.rev?"저장한 회의록 ‘"+titleOf()+"’을 고치고 있습니다. 새로 쓰려면 새 회의록을 누르세요.":"녹취를 정리하거나 직접 적고, 사진과 영수증을 한 문서에 담으세요.";
  // 고친 내용이 있으면 취소 · 변경 사항 지우기 · 저장하고 계속 중에 고르게 한다.
  // 결과: "clean"(고친 것 없음) · "saved" · "discarded" · false(취소 또는 저장 실패).
  async function settleUnsaved(kind){
    if(writing)return false;
    if(!dirty)return "clean";
    if($("confirmDialog").open)return false;
    const go={open:"저장하고 열기",new:"저장하고 새로 쓰기",charge:"저장하고 새로 쓰기",close:"저장하고 닫기",lock:"저장하고 잠그기",trash:"저장하고 옮기기"}[kind];
    const answer=await ask({title:"고친 내용을 저장할까요?",text:"‘"+titleOf()+"’에서 고친 내용이 아직 저장되지 않았습니다. 저장하지 않으면 고친 내용은 지워집니다.",
      actions:[{value:"yes",label:"변경 사항 지우기",kind:"danger",id:"confirmYes"},{value:"save",label:go,kind:"primary",id:"confirmSave"}]});
    if(answer==="save")return await saveDoc()?"saved":false;
    return answer==="yes"?"discarded":false;
  }
  const allowReplace=(kind="open")=>settleUnsaved(kind);
  // 저장하고 다른 문서로 넘어가면 새 문서를 여는 동안 지워진 저장 알림을 다시 보여 준다.
  const afterSettle=how=>{if(how==="saved"&&lastSaved)notify(lastSaved);};
  async function openRecord(id) {
    // 보관함·증빙 현황에서는 목록 옆 패널에서 연다. 작성 화면을 거치지 않는다.
    const host=view==="library"||view==="evidence"?view:"";
    if(id!==doc.id){
      const how=await allowReplace();if(!how)return;
      try{
        const record=await readDocument(id);
        if(!record){notify("이 문서가 보관함에서 제거되었습니다.");await refreshLibrary();return;}
        if(record.trashedAt){notify("휴지통에 있는 회의록입니다. 보관함의 휴지통에서 되살린 뒤 열 수 있습니다.");await refreshLibrary();return;}
        loadDoc(record);afterSettle(how);
      }catch{notify("문서를 열 수 없습니다. 브라우저의 저장 공간을 확인해 주세요.");return;}
    }
    if(!host){setView("editor");return;}
    openPane(host,"auto");
    if(host==="library")renderRecords();
  }
  const monthOf=d=>/^\d{4}-\d{2}/.test(d||"")?d.slice(0,4)+"년 "+(+d.slice(5,7))+"월":"날짜 미기재";
  function renderChips(){
    const host=$("libraryChips"),live=savedRecords.filter(r=>!r.trashedAt),trash=savedRecords.length-live.length;
    host.replaceChildren();
    for(const [key,label,n] of [["all","전체",live.length],["draft","확인 전 초안",live.filter(r=>r.aiDraft).length],["unlinked","거래 미연결",live.filter(r=>!r.linked).length],["trash","휴지통",trash]]){
      if(key!=="all"&&key!==libFilter&&!n)continue;
      const chip=button(label,()=>{libFilter=libFilter===key?"all":key;renderRecords();$("libraryChips").querySelector('[aria-pressed="true"]')?.focus();},"libChip");
      if(key==="trash")chip.prepend(icon("trash"));
      chip.append(el("span","chipCount",String(n)));chip.setAttribute("aria-pressed",String(libFilter===key));host.append(chip);
    }
  }
  function renderRecords() {
    renderChips();
    const q=$("search").value.trim().toLocaleLowerCase(),trashView=libFilter==="trash";
    const pool=savedRecords.filter(r=>trashView?!!r.trashedAt:!r.trashedAt&&(libFilter==="all"||(libFilter==="draft"?!!r.aiDraft:!r.linked)));
    const filtered=pool.filter(r=>[r.topic,r.people,r.author,r.summary,r.date,dateLabel(r.date)].join(" ").toLocaleLowerCase().includes(q));
    if(trashView)filtered.sort((a,b)=>(b.trashedAt||0)-(a.trashedAt||0));
    const host=$("records"),none=!savedRecords.some(r=>!r.trashedAt);host.replaceChildren();
    // 패널의 빈 안내는 목록과 같은 말을 한다: 저장한 회의록이 하나도 없을 때만 새 회의록 버튼을 보여 준다.
    $("paneEmptyTitle").textContent=none?"아직 회의록이 없습니다":"회의록을 고르세요";
    $("paneEmptyText").textContent=none?"새 회의록을 저장하면 왼쪽 목록에 쌓이고, 누르면 이 자리에서 바로 읽고 고칠 수 있습니다.":"왼쪽 목록에서 회의록을 누르면 이 자리에서 바로 읽고 고칠 수 있습니다.";
    $("paneNew").hidden=!none;
    host.closest(".libList").classList.toggle("allEmpty",none&&!savedRecords.length&&!draftShown());
    if(draftShown()&&!trashView){
      const row=el("div","record draft"+(paneHost==="library"?" selected":"")+(dirty?" unsaved":"")),emblem=el("span","recordIcon"),open=el("button","recordOpen");
      emblem.append(icon("edit"));open.append(el("strong","",titleOf()),el("small","","작성 중 · 아직 저장하지 않음"));
      if(paneHost==="library")open.setAttribute("aria-current","true");
      open.onclick=()=>openPane("library","edit");row.append(emblem,open);host.append(row);
    }
    if(!filtered.length) {
      const msg=el("div","empty"+(none&&!trashView&&libFilter==="all"?" emptyAll":""));
      msg.append(icon(trashView?"trash":"folder"),el("h2","",q?"검색 결과가 없습니다":trashView?"휴지통이 비어 있습니다":libFilter!=="all"?"해당하는 회의록이 없습니다":"아직 저장한 회의록이 없습니다"),
        el("p","",q?"다른 주제·참석자·내용으로 검색해 보세요.":trashView?"지운 회의록은 여기에 모였다가 되살리거나 영구 삭제할 수 있습니다.":libFilter!=="all"?"‘전체’를 눌러 모든 회의록을 보세요.":"새 회의록을 저장하면 여기에 표시됩니다."));
      host.append(msg);return;
    }
    let month="";
    for(const rec of filtered){
      const name=rec.topic||"제목 없는 회의록";
      if(!trashView&&monthOf(rec.date)!==month){month=monthOf(rec.date);host.append(el("h3","monthHead",month));}
      if(trashView){
        const row=el("div","record trashed"),emblem=el("span","recordIcon"),info=el("div","recordOpen");
        emblem.append(icon("trash"));
        info.append(el("strong","",name),el("small","",[dateLabel(rec.date),rec.people].filter(Boolean).join(" · ")),el("small","recordWho","삭제 "+[rec.trashedBy,stamp(rec.trashedAt)].filter(Boolean).join(" · ")));
        const restore=button("되살리기",async()=>{
          try{const cur=await readDocument(rec.id);if(cur?.trashedAt)await commit(cur,"restore");await refreshLibrary();notify("‘"+name+"’을 되살렸습니다. 보관함 목록에 다시 나옵니다.");}
          catch(err){notify(said(err,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));await refreshLibrary();}
        });
        const purge=button("영구 삭제",async()=>{
          if(!await confirmChange("영구 삭제할까요?","‘"+name+"’ 문서와 별첨 자료를 공유 보관함에서 지웁니다. 다른 사람에게도 사라지고 되돌릴 수 없습니다. 연결된 카드 사용 건은 ‘회의록 없음’으로 돌아갑니다.","영구 삭제",{danger:true}))return;
          try{const cur=await readDocument(rec.id);if(cur)await commit(cur,"purge");await refreshLibrary();notify("영구 삭제했습니다.");}
          catch(err){notify(said(err,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));await refreshLibrary();}
        },"smallbutton danger");
        restore.setAttribute("aria-label",name+" 되살리기");purge.setAttribute("aria-label",name+" 영구 삭제");
        row.append(emblem,info,restore,purge);host.append(row);continue;
      }
      const shown=paneHost==="library"&&rec.id===doc.id;
      const row=el("div","record"+(shown?" selected":"")+(shown&&dirty?" unsaved":"")),emblem=el("span","recordIcon"),open=el("button","recordOpen"),del=button("삭제",()=>void trashRecord(rec));
      open.dataset.id=rec.id;if(shown)open.setAttribute("aria-current","true");
      emblem.append(icon("paper"));
      open.append(el("strong","",name),el("small","",[dateLabel(rec.date),rec.people,rec.count?"별첨\u00a0"+rec.count+"장":""].filter(Boolean).join(" · ")));
      const tags=[rec.aiDraft&&"확인 전 초안",rec.updatedBy&&rec.updatedBy+" 수정 · "+stamp(rec.updated)].filter(Boolean);
      if(tags.length)open.append(el("small","recordWho",tags.join(" · ")));
      open.onclick=()=>openRecord(rec.id);
      del.setAttribute("aria-label",name+" 휴지통으로 옮기기");
      row.append(emblem,open,del);host.append(row);
    }
  }
  // 지우면 휴지통으로 — 되돌리기는 알림에서 바로, 나중에는 휴지통에서.
  async function trashRecord(rec){
    const name=rec.topic||"제목 없는 회의록";
    if(doc.id===rec.id&&dirty&&!await settleUnsaved("trash"))return;
    try{
      const cur=await readDocument(rec.id);if(!cur||cur.trashedAt){await refreshLibrary();return;}
      await commit(cur,"trash");
      if(doc.id===rec.id){loadDoc(emptyDoc());closePane({restoreFocus:false});}
      await refreshLibrary();$("search").focus({preventScroll:true});
      notify("‘"+name+"’을 휴지통으로 옮겼습니다.",{action:"되돌리기",run:async()=>{
        try{const back=await readDocument(rec.id);if(back?.trashedAt)await commit(back,"restore");await refreshLibrary();notify("‘"+name+"’을 되살렸습니다.");}
        catch(err){notify(said(err,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));}
      }});
    }catch(err){notify(said(err,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));await refreshLibrary();}
  }
  async function refreshLibrary(){
    try{
      const fresh=await listDocuments();
      // 회의 날짜가 최근인 것부터(날짜 없는 것은 맨 뒤), 같은 날이면 최근에 고친 것부터.
      fresh.sort((a,b)=>(a.date?0:1)-(b.date?0:1)||(b.date||"").localeCompare(a.date||"")||(b.updated||0)-(a.updated||0));
      savedRecords=fresh;renderRecords();
    }
    catch{$("records").replaceChildren(el("div","empty","보관함을 열 수 없습니다. 브라우저의 저장 공간 설정을 확인해 주세요."));}
  }
  function renderTopics(){
    const host=$("topicChoices");host.replaceChildren();
    for(const [label,line] of Minutes.topics){
      const selected=doc.topics.includes(label),chip=el("button","topicChip",label);
      chip.type="button";chip.setAttribute("aria-pressed",String(selected));
      chip.onclick=()=>{
        const previousTitle=doc.topics.join(" · ");
        doc.topics=selected?doc.topics.filter(t=>t!==label):[...doc.topics,label];
        if(!doc.topic.trim()||doc.topic===previousTitle)$("topic").value=doc.topic=doc.topics.join(" · ");
        // 예전 방식으로 주요내용에 넣었던 토픽 문장은 토픽을 끌 때 함께 뺀다.
        if(selected&&doc.generatedTopics?.includes(label)){
          const lines=doc.summary.split("\n"),pos=lines.lastIndexOf("• "+line);
          if(pos>=0){lines.splice(pos,1);$("summary").value=doc.summary=lines.join("\n").trim();}
          doc.generatedTopics=doc.generatedTopics.filter(t=>t!==label);
        }
        markDirty();renderTopics();refreshPreview();
        host.querySelectorAll("button")[Minutes.topics.findIndex(t=>t[0]===label)].focus();
      };host.append(chip);
    }
  }
  async function matchPhotos(){
    const target=doc,date=doc.date,version=++photoVersion,host=$("photoMatches");
    host.replaceChildren();
    const kept=doc.photos.filter(p=>!p.libraryDate||p.libraryDate===date);
    if(kept.length!==doc.photos.length){doc.photos=kept;markDirty();renderUploads();refreshPreview();}
    $("photoMatchNote").textContent="";
    if(!date)return;
    try{
      const {photos,undated,otherMeetings}=await dashboard.photosOn(date,doc.id,pendingCharge?.id);
      if(doc!==target||version!==photoVersion||(!photos.length&&!undated.length))return;
      const groups=new Map();
      for(const photo of photos){const key=photo.group||"회의 사진";if(!groups.has(key))groups.set(key,[]);groups.get(key).push(photo);}
      const addGroup=(list)=>{
        const ids=new Set(doc.photos.map(p=>p.id)),extra=list.filter(p=>!ids.has(p.id)&&!(doc.dismissedPhotos||[]).includes(p.id));
        if(!extra.length)return;
        doc.photos.push(...extra.map(p=>({...p,libraryDate:date})));markDirty();renderUploads();refreshPreview();
      };
      const auto=groups.size===1&&!otherMeetings&&photos.every(p=>p.autoEligible);
      if(auto)addGroup(photos);
      if(photos.length)host.append(el("h3","",date+" 사진"));
      for(const [name,list] of groups){
        const selected=list.every(p=>doc.photos.some(x=>x.id===p.id));
        const b=el("button","smallbutton",name+" · "+list.length+"장 "+(selected?"첨부됨":"선택"));
        b.type="button";b.disabled=selected;
        b.onclick=()=>{const ids=new Set(list.map(p=>p.id));doc.dismissedPhotos=(doc.dismissedPhotos||[]).filter(id=>!ids.has(id));addGroup(list);void matchPhotos();};
        const group=el("div","photoGroup"),img=el("img");img.alt=name+" 사진 미리보기";img.src=assetUrl(list[0]);group.append(img,b);host.append(group);
      }
      if(undated.length){
        const details=el("details"),summary=el("summary","","촬영일 미확인 사진 "+undated.length+"장"),chev=icon("chev");chev.setAttribute("class","sumChev");summary.prepend(chev);details.append(summary);host.append(details);
        details.ontoggle=()=>{
          if(!details.open||details.childElementCount>1)return;
          for(const photo of undated){
            const line=el("div","photoGroup"),img=el("img"),pick=el("button","smallbutton",photo.name+" 선택");
            img.src=assetUrl(photo);img.alt=photo.name;pick.type="button";pick.disabled=doc.photos.some(p=>p.id===photo.id);
            pick.onclick=()=>{doc.dismissedPhotos=(doc.dismissedPhotos||[]).filter(id=>id!==photo.id);addGroup([photo]);pick.disabled=true;};
            line.append(img,pick);details.append(line);
          }
        };
      }
      $("photoMatchNote").textContent=!photos.length?"":auto?"같은 날짜의 회의 사진을 별첨에서 확인하세요.":"같은 날짜의 사진이 있습니다. 별첨 자료에서 해당 회의 사진을 선택하세요.";
    }catch{if(doc===target&&version===photoVersion)$("photoMatchNote").textContent="사진 자료를 불러오지 못했습니다.";}
  }
  for (const key of fieldIds){
    $(key).addEventListener("input",()=>{doc[key]=$(key).value;markDirty();if(key==="people")renderAffiliations();if(key==="date")void matchPhotos();if(key!=="transcript")refreshPreview();});
  }
  $("tabBody").onclick=()=>switchTab(false);$("tabFiles").onclick=()=>switchTab(true);
  $("sample").onclick=async()=>{
    if(doc.transcript.trim() && !await confirmChange("예시 녹취를 불러올까요?","입력된 녹취 텍스트를 워크숍 예시로 바꿉니다.","예시 불러오기"))return;
    doc.transcript=Minutes.sample;$("transcript").value=doc.transcript;markDirty();$("generate").focus();
    notify("예시 녹취를 넣었습니다. ‘AI로 정리하기’를 눌러 보세요.");
  };
  $("importText").onclick=()=>$("textFile").click();
  $("textFile").onchange=async e=>{
    const file=e.target.files[0],target=doc;e.target.value="";if(!file)return;
    try{
      if(!/\.(txt|srt|vtt)$/i.test(file.name)){notify("TXT, SRT 또는 VTT 파일을 선택해 주세요.");return;}
      if(file.size>4*1024*1024){notify("4MB 이하의 녹취 텍스트를 선택해 주세요.");return;}
      const buf=await file.arrayBuffer();let content;
      try{content=new TextDecoder("utf-8",{fatal:true}).decode(buf);}catch{content=new TextDecoder("euc-kr",{fatal:true}).decode(buf);}
      if(!content.trim()||content.includes("\u0000")){notify("텍스트를 읽을 수 없습니다. UTF-8 텍스트 파일을 확인해 주세요.");return;}
      if(target!==doc || (doc.transcript.trim()&&!await confirmChange("파일을 불러올까요?","입력된 녹취 텍스트를 선택한 파일의 내용으로 바꿉니다.","불러오기")))return;
      $("transcript").value=doc.transcript=content;markDirty();notify("녹취 텍스트를 불러왔습니다.");
    }catch{notify("파일을 읽을 수 없습니다. UTF-8 텍스트 파일을 확인해 주세요.");}
  };
  // AI(Claude)가 녹취를 주제·일시·참석자·논의·결정·후속 업무로 나눈다. 결과는 기존 초안 형식([논의]·[결정]·[후속 업무])으로 맞춘다.
  async function aiMinutes(transcript){
    let res;
    try{res=await fetch("/api/moarok/minutes",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({transcript})});}
    catch{throw new Error("AI 서버에 연결하지 못했습니다.");}
    const r=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(r.error||"AI로 정리하지 못했습니다.");
    const due=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)?dateLabel(d):d;
    const sections=[
      ["논의",(r.discussion||[]).map(x=>(x.speaker?x.speaker+" — ":"")+x.text)],
      ["결정",(r.decisions||[]).map(x=>(x.speaker?x.speaker+" — ":"")+x.text)],
      ["후속 업무",(r.actions||[]).map(x=>(x.owner?x.owner+" — ":"")+x.task+(x.due?" (기한: "+due(x.due)+")":""))],
    ].filter(([,lines])=>lines.length);
    return {
      topic:r.topic||"",date:/^\d{4}-\d{2}-\d{2}$/.test(r.date||"")?r.date:"",time:/^\d{2}:\d{2}$/.test(r.time||"")?r.time:"",authorOrg:r.authorOrg||"",
      people:(r.people||[]).map(p=>p.name).filter(Boolean).join(", "),
      affiliations:(r.people||[]).filter(p=>p.name&&(p.org||p.role)).map(p=>({name:p.name,org:p.org||"",role:p.role||""})),
      summary:sections.map(([title,lines])=>"["+title+"]\n"+lines.map(x=>"• "+x).join("\n")).join("\n\n"),
    };
  }
  $("generate").onclick=async()=>{
    if(!doc.transcript.trim()){notify("녹취록이나 회의 메모를 먼저 입력해 주세요.");$("transcript").focus();return;}
    const button=$("generate"),label=button.lastChild.textContent,target=doc;
    button.disabled=true;button.lastChild.textContent="AI가 정리하는 중…";$("generateHint").textContent="녹취 길이에 따라 10~40초 걸립니다.";
    let result,how="ai";
    try{result=await aiMinutes(doc.transcript);}
    catch(e){how="local:"+e.message;result=Minutes.summarize(doc.transcript);}
    finally{button.disabled=false;button.lastChild.textContent=label;$("generateHint").textContent="AI(Claude)가 만든 내용은 초안입니다. 녹취와 대조하고 ‘내용 확인’을 누른 뒤 저장하세요.";}
    if(target!==doc)return;
    if(!["topic","people","date","time","authorOrg","summary"].some(k=>result[k])){notify("정리할 수 있는 회의 내용이 없습니다.");return;}
    if(doc.summary && result.summary && doc.summary!==result.summary && !await confirmChange("주요내용을 다시 작성할까요?","현재 주요내용을 녹취에서 새로 정리한 초안으로 바꿉니다. 직접 입력한 기본 정보는 유지합니다.","다시 작성"))return;
    for(const key of ["topic","people","date","time","authorOrg","summary"]) {
      if(result[key] && (key==="summary" || !doc[key])) $(key).value=doc[key]=result[key];
    }
    const people=Minutes.names(doc.people);
    for(const entry of result.affiliations) if(people.includes(entry.name) && !orgFor(entry.name)){
      const prior=doc.affiliations.find(p=>p.name===entry.name);
      if(prior){prior.org=entry.org;if(entry.role&&!prior.role)prior.role=entry.role;}else doc.affiliations.push(entry);
    }
    doc.aiDraft=how==="ai"?"ai":"local";
    markDirty();switchTab(false);renderAffiliations();refreshPreview();renderNotice();void matchPhotos();
    notify(how==="ai"?"AI가 회의록 초안을 만들었습니다. 녹취와 대조해 고친 뒤 ‘내용 확인’을 누르고 저장하세요.":"AI로 정리하지 못해 기본 방식으로 초안을 만들었습니다 — "+how.slice(6)+" 녹취와 꼭 대조해 주세요.");
  };
  let lastSaved="";
  async function saveDoc(){
    if(writing)return false;
    if(!["date","time","topic","people","summary","transcript"].some(k=>doc[k].trim()) && !doc.photos.length && !doc.receipts.length){notify("저장할 회의 내용을 입력해 주세요.");return false;}
    if(!dirty&&doc.rev){notify("현재 문서가 이미 저장되어 있습니다.");return true;}
    writing=true;$("save").disabled=true;let saved=false,conflict=false;
    const target=doc,record=structuredClone(doc),linking=pendingCharge;
    record.affiliations=record.affiliations.filter(p=>Minutes.names(record.people).includes(p.name));
    // An edit during the write must still be marked unsaved.
    dirty=false;
    try{
      let note="";
      try{await commit(record,"save",linking?.id);}
      catch(err){
        if(!(err instanceof Conflict&&err.kind==="charge"))throw err;
        await commit(record,"save","");note=" 이 카드 사용 건에는 다른 회의록이 먼저 연결되어 있어 연결하지 않았습니다.";
      }
      rememberAuthor(record);
      if(doc===target){doc.rev=record.rev+1;doc.updated=Date.now();doc.updatedBy=member();pendingCharge=null;remoteChange=null;setStatus();renderNotice();void refreshLinked();if(view==="editor")$("pageIntro").textContent=introText();}
      const name="‘"+(record.topic.trim()||"제목 없는 회의록")+"’";
      lastSaved=dirty?"이전 내용은 저장되었습니다. 새 변경 사항을 다시 저장해 주세요."
        :(linking&&!note?"저장하고 "+dateLabel(linking.date)+" "+linking.merchant+" 사용 건에 연결했습니다 · ":"이 기기에 저장했습니다 · ")+(MoarokSync.offline()?"연결되면 공유 공간에 올립니다":"공유 공간에 올리는 중")+note;
      notify(lastSaved);saved=true;
      // 공유 공간에 올라가면 알림을 바꾼다(그사이 다른 알림이 떴으면 그대로 둔다).
      const shown=lastSaved;
      void MoarokSync.whenShared("documents",record.id).then(()=>{if($("toast").dataset.message===shown){lastSaved="공유 공간에 올렸습니다 · "+name;notify(lastSaved);}if(doc.id===record.id)setStatus();});
      if(view==="library")await refreshLibrary();
      if(view==="evidence")await dashboard.refresh();
    }catch(err){
      if(doc===target){dirty=true;setStatus();}
      if(err instanceof Conflict&&err.kind==="doc"&&doc===target)conflict=true;
      else notify(err.name==="QuotaExceededError"?"저장 공간이 부족합니다. 이미지 용량을 줄여 다시 저장해 주세요.":err.name==="Error"?err.message:"저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.");
    }finally{writing=false;$("save").disabled=false;}
    return conflict?await resolveConflict():saved;
  }
  const plainText=d=>[["주제",d.topic],["일시",[d.date,d.time].filter(Boolean).join(" ")],["작성자",[d.authorOrg,d.author,d.authorRole].filter(Boolean).join(" ")],["참석자",d.people],["주요내용",d.summary]]
    .filter(([,v])=>v&&v.trim()).map(([k,v])=>k+": "+v).join("\n");
  // 다른 사람이 먼저 저장한 회의록을 고치고 있었을 때: 내 내용을 새 회의록으로 살리거나, 복사해 두고 최신본을 연다.
  async function resolveConflict(){
    const target=doc,latest=await readDocument(doc.id).catch(()=>null);
    if(target!==doc)return false;
    const gone=!latest||!!latest.trashedAt;
    const who=latest?.trashedAt?(latest.trashedBy||"다른 사람")+" 님이 휴지통으로 옮겼습니다"
      :latest?(latest.updatedBy?latest.updatedBy+" 님이":"다른 사람이")+(latest.updated?" "+stamp(latest.updated)+"에":"")+" 먼저 저장했습니다":"공유 보관함에서 지워졌습니다";
    const answer=await ask({title:"다른 사람이 먼저 고쳤습니다",text:"‘"+titleOf()+"’을 "+who+". 내가 고친 내용을 어떻게 할까요?",
      actions:[...(gone?[]:[{value:"copy",label:"내 내용 복사하고 최신본 열기",kind:"outline"}]),{value:"new",label:"새 회의록으로 저장",kind:"primary"}],cancel:"계속 고치기"});
    if(target!==doc)return false;
    if(answer==="new"){
      doc.id=crypto.randomUUID();doc.rev=0;doc.topic=(doc.topic.trim()||"제목 없는 회의록")+" (사본)";$("topic").value=doc.topic;
      remoteChange=null;linkedCharges=[];linkedFiles=[];linkedPhotos=[];dirty=true;renderNotice();setStatus();refreshPreview();
      return await saveDoc();
    }
    if(answer==="copy"){
      try{await navigator.clipboard.writeText(plainText(doc));}
      catch{notify("복사하지 못했습니다. 주요내용을 직접 복사해 둔 뒤 다시 ‘최신본 보기’를 눌러 주세요.");return false;}
      loadDoc(latest);
      notify("내가 고친 내용을 복사해 두었습니다. 최신본에서 필요한 곳에 붙여 넣으세요.");
      if(view==="library")await refreshLibrary();
    }
    return false;
  }
  $("save").onclick=()=>void saveDoc();
  function preparePrint() {$("printArea").replaceChildren(renderPaper(true));}
  $("print").onclick=async()=>{
    await matchPhotos();
    if(doc.rev||pendingCharge){try{await refreshLinked(true);}catch{notify("거래의 별첨 자료를 불러온 뒤 다시 인쇄해 주세요.");return;}}
    preparePrint();
    try{await Promise.all([...$("printArea").querySelectorAll("img")].map(img=>img.decode()));}
    catch{notify("별첨 이미지를 불러오지 못했습니다. 파일을 확인해 주세요.");return;}
    const previous=document.title;document.title=doc.topic.trim() || "회의록";
    window.print();document.title=previous;
  };
  window.addEventListener("beforeprint",()=>{if(MoarokSync.isUnlocked()&&!$("printArea").children.length)preparePrint();});
  window.addEventListener("afterprint",()=>$("printArea").replaceChildren());
  window.addEventListener("beforeunload",e=>{if(dirty||writing){e.preventDefault();e.returnValue="";}});
  $("navLibrary").onclick=async()=>{setView("library");await refreshLibrary();};
  $("navEdit").onclick=()=>setView("editor");
  $("navEvidence").onclick=()=>setView("evidence");
  $("newDoc").onclick=async()=>{
    const how=await allowReplace("new");if(!how)return;
    loadDoc(emptyDoc());afterSettle(how);
    if(view==="library"){openPane("library","edit");renderRecords();}else{setView("editor");$("transcript").focus();}
  };
  $("paneNew").onclick=()=>$("newDoc").click();
  $("paneEdit").onclick=()=>setPaneMode("edit",true);
  $("panePreview").onclick=()=>setPaneMode("preview",true);
  $("panePrint").onclick=()=>$("print").click();
  $("paneClose").onclick=()=>void dismissPane();
  $("save").title="회의록 저장 (⌘S · Ctrl+S)";
  document.addEventListener("keydown",e=>{
    if(document.querySelector("dialog[open]")||e.defaultPrevented||!MoarokSync.isUnlocked())return;
    if(e.key==="/"&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!document.activeElement?.matches("input,textarea,select,[contenteditable]")){
      const box=view==="library"?$("search"):view==="evidence"?$("chargeSearch"):null;
      if(box&&!box.closest("[inert]")){e.preventDefault();box.focus();box.select();return;}
    }
    if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s"&&editorShown()){e.preventDefault();$("save").click();return;}
    // Esc는 패널 안 버튼 등에 초점이 있을 때만 닫는다 — 글을 쓰던 칸에서 실수로 패널이 닫히지 않게.
    if(e.key==="Escape"&&paneHost&&$("docPane").contains(document.activeElement)&&!document.activeElement.matches("input,textarea,select")){e.preventDefault();void dismissPane();}
  });
  $("search").oninput=renderRecords;
  const dashboard=createEvidenceDashboard({db,el,icon,notify,openRecord,confirmChange,
    // 증빙 현황에서 패널이 열린 채 다른 거래·현황 칸을 고르면 패널을 먼저 닫는다(저장 안 한 내용은 확인).
    leavePane:()=>paneHost==="evidence"?dismissPane():Promise.resolve(true),paneOpen:()=>paneHost==="evidence",
    startMeeting:async row=>{
    const how=await allowReplace("charge");if(!how)return;
    loadDoc({...emptyDoc(),date:row.date});afterSettle(how);pendingCharge={id:row.id,date:row.date,merchant:row.merchant,amount:row.amount,approval:row.approval};
    if(view==="evidence")openPane("evidence","edit");else{setView("editor");$("transcript").focus();}
    void matchPhotos();
  }});
  MediaLibrary.setup({dashboard,notify,updated:async()=>{
    if(view==="evidence")await dashboard.refresh();
    if(editorShown()){await matchPhotos();if(doc.rev||pendingCharge)await refreshLinked();}
  }});
  // 다른 사람이 바꾼 자료(moarok:remote)나 같은 브라우저 다른 탭의 변경(moarok:elsewhere)이 들어오면 지금 화면만 새로 그린다.
  // 창에 초점이 돌아올 때마다 다시 그리지 않는다 — 보이지 않는 동안 바뀐 것이 있을 때만.
  async function refreshViews(){
    stale=false;
    if(view==="library")await refreshLibrary();
    if(view==="evidence")await dashboard.refresh();
    window.dispatchEvent(new Event("moarok:media"));
    if(editorShown()&&(doc.rev||pendingCharge))void refreshLinked();
  }
  // 열어 둔 회의록이 바뀌었으면: 고치는 중이 아니면 새 내용으로, 고치는 중이면 편집기 위에 알림 줄을 남긴다.
  async function openDocChanged(){
    const latest=await readDocument(doc.id).catch(()=>null);
    if(latest&&latest.rev===doc.rev)return;
    const who=latest?.updatedBy?latest.updatedBy+" 님이":"다른 사람이";
    if(dirty){
      remoteChange=!latest||latest.trashedAt
        ?{text:(latest?.trashedBy?latest.trashedBy+" 님이":"다른 사람이")+" 이 회의록을 "+(latest?"휴지통으로 옮겼습니다":"지웠습니다")+". 지금 고친 내용은 저장할 때 새 회의록으로 살릴 수 있습니다.",latest:false}
        :{text:who+(latest.updated?" "+stamp(latest.updated)+"에":"")+" 이 회의록을 저장했습니다. 지금 저장하면 내 내용을 어떻게 할지 묻습니다.",latest:true};
      renderNotice();
    }else if(!latest||latest.trashedAt){loadDoc(emptyDoc());closePane({restoreFocus:false});notify(latest?who+" 이 회의록을 휴지통으로 옮겼습니다.":"다른 사람이 이 회의록을 지웠습니다.");}
    else{loadDoc(latest);syncPane();notify(who+" 고친 내용을 불러왔습니다.");}
  }
  window.addEventListener("moarok:remote",async e=>{
    const ids=e.detail?.documents||[];
    await refreshViews();
    if(doc.rev&&ids.includes(doc.id))await openDocChanged();
  });
  window.addEventListener("moarok:elsewhere",async e=>{
    const ids=(e.detail?.changes||[]).filter(c=>c.store==="documents").map(c=>c.id);
    if(document.visibilityState!=="visible"){stale=true;return;}
    await refreshViews();
    if(doc.rev&&ids.includes(doc.id))await openDocChanged();
  });
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&stale&&MoarokSync.isUnlocked()){void refreshViews();if(doc.rev)void openDocChanged();}});
  MoarokSync.onStatus(()=>{
    // 올리기가 끝나면 저장 상태 글자를 "공유 공간에 저장됨"으로 바꾼다.
    if(!doc.rev||dirty)return;const text=saveState();
    if($("saveStatus").textContent!==text){$("saveStatus").textContent=text;syncPane();}
  });
  // ---- 잠금: 잠그기 전에 올리지 못한 변경을 알리고, 원하면 이 기기의 사본까지 지운다.
  $("lockWipe").addEventListener("change",()=>{const wipe=$("lockWipe").checked;$("lockConfirm").textContent=wipe?"자료 지우고 잠그기":"잠그기";$("lockConfirm").className="button "+(wipe?"danger":"primary");});
  $("lockNow").addEventListener("click",async()=>{
    const dialog=$("lockDialog");if(dialog.open||document.querySelector("dialog[open]"))return;
    const pending=MoarokSync.pending();
    $("lockDialogPending").hidden=!pending;
    $("lockDialogPending").textContent=pending?"아직 공유 공간에 올리지 못한 변경 "+pending.toLocaleString("ko-KR")+"건이 있습니다. 잠그기 전에 올려 보고, 못 올리면 이 기기에 두었다가 다시 들어올 때 올립니다.":"";
    $("lockWipe").checked=false;$("lockWipe").dispatchEvent(new Event("change"));
    dialog.returnValue="";dialog.showModal();
    const answer=await new Promise(resolve=>dialog.addEventListener("close",()=>resolve(dialog.returnValue),{once:true}));
    if(answer!=="lock")return;
    const wipe=$("lockWipe").checked;
    if(wipe){
      const how=await settleUnsaved("lock");if(!how)return;
      if(how==="discarded")loadDoc(emptyDoc());
      notify("올리지 못한 변경을 올린 뒤 이 기기의 자료를 지웁니다…");
    }
    try{await MoarokSync.lockNow({wipe});}catch(err){notify(said(err,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));}
  });
  function onLocked(){
    // 잠근 화면 뒤에 자료가 남지 않게: 열린 대화상자를 닫고 목록·미리보기·인쇄 영역·알림을 비운다(고치던 내용은 메모리에 둔다).
    for(const d of document.querySelectorAll("dialog[open]"))if(d.id!=="importDialog")d.close("cancel");
    clearToast();
    for(const id of ["printArea","records","chargeList","chargeDetail","receiptInbox","evidenceSummary","evidenceBuoys","chargeChips","bulkBar","previewSheets","photoMatches"])$(id).replaceChildren();
  }
  function redraw(){
    refreshPreview();renderUploads();renderNotice();void matchPhotos();
    void refreshViews();showHashView();
  }
  MoarokSync.start({db});
  loadDoc(doc);
  // 잠금을 풀기 전에는 보관함·증빙 자료를 그리지 않는다. 주소에 화면이 없으면 PC는 증빙 현황, 휴대폰은 회의록 작성으로 시작한다.
  function showHashView(initial=false){
    if(!MoarokSync.isUnlocked())return;
    const next=location.hash.slice(1),known=["editor","library","evidence"].includes(next);
    if(!known&&!initial)return;
    const target=known?next:sheetQuery.matches?"editor":"evidence";
    if(initial||view!==target){setView(target);if(target==="library")void refreshLibrary();}
  }
  window.addEventListener("hashchange",()=>showHashView());
  window.addEventListener("moarok:locked",onLocked);
  let started=false;
  const begin=()=>{if(started)return redraw();started=true;showHashView(true);};
  window.addEventListener("moarok:unlocked",()=>{begin();$("pageTitle").focus({preventScroll:true});});
  if(MoarokSync.isUnlocked())begin();
})();
