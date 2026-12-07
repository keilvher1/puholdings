(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const sections = [
    {key:"photos",host:"photoInput",num:1,title:"회의 사진",icon:"image"},
    {key:"receipts",host:"receiptInput",num:2,title:"회의비 증빙 영수증",icon:"receipt"}
  ];
  const fieldIds = ["date","time","topic","people","summary","author","authorOrg","authorRole","transcript"];
  const emptyDoc = () => ({id:crypto.randomUUID(),rev:0,updated:0,date:"",time:"",topic:"",people:"",summary:"",author:"",authorOrg:"",authorRole:"",topics:[],affiliations:[],transcript:"",photos:[],receipts:[]});
  let doc = emptyDoc(), dirty = false, database, savedRecords = [], view = "editor", toastTimer, writing = false;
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
  function notify(msg) {
    // 알림 상자는 늘 두고 글자만 바꾼다 — 화면 읽기 프로그램이 저장·오류 알림을 놓치지 않는다.
    clearTimeout(toastTimer); const toast=$("toast"); toast.textContent=msg; toast.classList.add("show");
    toastTimer=setTimeout(clearToast,4500);
  }
  function clearToast(){clearTimeout(toastTimer);$("toast").classList.remove("show");$("toast").textContent="";}
  async function confirmChange(title, message, yes, {danger=false}={}) {
    const dialog = $("confirmDialog");
    if (dialog.open) return false;
    $("dialogTitle").textContent=title; $("dialogText").textContent=message; $("confirmYes").textContent=yes;
    $("confirmYes").className="button "+(danger?"danger":"primary");$("confirmSave").hidden=true;
    dialog.returnValue="";
    return new Promise(resolve=>{
      dialog.addEventListener("close",()=>resolve(dialog.returnValue==="yes"),{once:true});
      dialog.showModal();
    });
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
          const {id,rev,date,topic,people,photos,receipts}=cur.value;
          list.push({id,rev,date,topic,people,count:photos.length+receipts.reduce((n,f)=>n+(f.pages?.length||1),0)});
          cur.continue();
        }
      };
      transaction.oncomplete=()=>{
        const byId=new Map(list.map(d=>[d.id,d])),byCharge=new Map();
        for(const row of chargeRows.result){const d=byId.get(row.meetingId);if(d){d.count+=row.meetingPhotos?.length||0;byCharge.set(row.id,d);}}
        for(const f of approvalFiles.result){const d=byCharge.get(f.chargeId);if(d)d.count+=f.pages?.length||1;}
        resolve(list);
      }; transaction.onerror=()=>reject(transaction.error);
    });
  }
  async function commit(record, remove=false, chargeId="") {
    const conn=await db(),touched=[{store:"documents",id:record.id}];
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction(["documents","charges"],"readwrite"), store=tx.objectStore("documents"),charges=tx.objectStore("charges");
      let conflict=false;
      const check=store.get(record.id);
      check.onsuccess=()=>{
        if ((check.result?.rev || 0)!==record.rev) {conflict=true;tx.abort();return;}
        if (remove) {
          store.delete(record.id);
          const items=charges.index("meetingId").openCursor(record.id);
          items.onsuccess=()=>{const cur=items.result;if(cur){touched.push({store:"charges",id:cur.value.id});cur.update({...cur.value,meetingId:"",legacyIds:[],review:""});cur.continue();}};
        }else{
          store.put({...record,rev:record.rev+1,updated:Date.now()});
          if(chargeId){const r=charges.get(chargeId);r.onsuccess=()=>{
            if(!r.result||r.result.deletedAt||r.result.meetingId||r.result.minuteFile){conflict=true;tx.abort();return;}
            charges.put({...r.result,meetingId:record.id,legacyIds:record.receipts.map(f=>f.id),review:""});touched.push({store:"charges",id:chargeId});
          };}
        }
      };
      tx.oncomplete=()=>{MoarokSync.touched(touched);resolve();};
      tx.onabort=()=>reject(conflict ? new Error("다른 사람(또는 다른 창)이 이 회의록을 먼저 고쳤습니다. 보관함에서 최신 내용을 확인해 주세요.") : (tx.error || new Error("저장을 완료하지 못했습니다.")));
    });
  }
  const markDirty=()=>{dirty=true;setStatus();};
  const setStatus=()=>{
    $("saveStatus").textContent=dirty?"저장 전 변경 사항":doc.rev?"저장됨":"아직 저장하지 않음";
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
      for(const [key,title] of [["org","소속부서"],["role","직책"]]){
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
  function renderRoster() {
    const table=el("table","participantTable"),head=table.createTHead().insertRow(),body=table.createTBody();
    table.setAttribute("aria-label","작성자 및 참석자 명단");
    for(const title of ["구분","소속부서","성함","직책"])head.append(el("th","",title));
    function person(type,org,name,role){
      const tr=body.insertRow();
      for(const value of [type,org,name,role])tr.append(el("td","",value||"—"));
    }
    person("작성자",doc.authorOrg,doc.author,doc.authorRole);
    for(const name of Minutes.names(doc.people)){
      const entry=doc.affiliations.find(p=>p.name===name)||{};
      person("참석자",entry.org,name,entry.role);
    }
    return table;
  }
  function renderPaper(print=false) {
    const pages=document.createDocumentFragment(), main=el("article","paper");
    main.append(el("div","docline"),el("h2","","회의록"));
    const info=el("dl");
    for (const [label,value] of [["일시",[dateLabel(doc.date),doc.time].filter(Boolean).join("  ")],["주제",doc.topic]]) {
      info.append(el("dt","",label),el("dd",value?"":"placeholder",value || (print?"미기재":"입력 대기")));
    }
    const formal=Minutes.bulletSummary(doc.summary);
    main.append(info,renderRoster(),el("h3","","주요내용"),el("p","bodytext"+(formal?"":" placeholder"),formal || (print?"미기재":"토픽을 선택하거나 회의 내용을 입력하세요.")));
    const index=el("div","appendIndex");
    for (const part of sections) {
      const row=el("div","indexRow"),title=el("span");
      title.append(el("b","","별첨 "+part.num),document.createTextNode(part.title));
      row.append(title,el("span","",pagesFor(part).length+"장"));index.append(row);
    }
    main.append(index);pages.append(main);
    for (const part of sections) {const items=pagesFor(part);items.forEach(({item,imageFile,pageNum},n)=>{
      const page=el("article","paper imageSheet");
      page.append(el("div","docline"),el("h2","attachmentTitle","별첨 "+part.num+" · "+part.title));
      const image=el("img");image.src=assetUrl(imageFile);image.alt=part.title+" "+(n+1);
      const caption=el("p","",(n+1)+" / "+items.length+"  ·  "+item.name+(pageNum?" · 원본 "+pageNum+"쪽":""));
      if(!print&&MoarokFiles.type(item)==="application/pdf"&&pageNum<=1){
        const open=el("a","appendPdf","PDF 열기");open.href=assetUrl(item);open.target="_blank";open.rel="noopener";caption.append(document.createTextNode(" · "),open);
      }
      page.append(image,caption);
      pages.append(page);
    });}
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
    $("tabBody").classList.toggle("active",!files);$("tabFiles").classList.toggle("active",files);
    $("tabBody").setAttribute("aria-pressed",String(!files));$("tabFiles").setAttribute("aria-pressed",String(files));
    $("bodyFields").hidden=files;$("fileFields").hidden=!files;
  }
  // 모아록이 만든 한국어 안내만 덧붙인다(브라우저의 영어 오류문은 빼고 파일 이름만).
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
    urls.clear();doc={...emptyDoc(),...record};dirty=false;pendingCharge=null;linkedFiles=[];linkedPhotos=[];linkedCharges=[];linkedVersion++;photoVersion++;clearToast();
    for (const key of fieldIds) $(key).value=doc[key] || "";
    setStatus();switchTab(false);renderAffiliations();renderTopics();renderUploads();refreshPreview();void matchPhotos();if(doc.rev)void refreshLinked();
  }
  // ---- 회의록 패널: 보관함·증빙 현황에서는 화면을 옮기지 않고 목록 옆(휴대폰은 위로 덮는 시트)에서 회의록을 읽고 고친다.
  // 편집기(#editor)와 저장 버튼은 하나뿐이라 패널을 열 때 패널 안으로 옮기고, 닫을 때 제자리로 돌려놓는다.
  const editorHome=document.createComment("editor"),saveHome=document.createComment("save");
  $("editor").before(editorHome);$("save").before(saveHome);
  const sheetQuery=matchMedia("(max-width: 899px)");
  let paneHost="",paneReturn=null,paneHistory=false,lastMode="preview",isolated=[];
  const editorShown=()=>view==="editor"||!!paneHost;
  const titleOf=()=>doc.topic.trim()||(doc.rev?"제목 없는 회의록":"새 회의록");
  function syncPane(){
    if(!paneHost)return;
    $("paneTitle").textContent=titleOf();
    $("paneMeta").textContent=[dateLabel(doc.date),dirty?"저장 전 변경 사항":doc.rev?"저장됨":"아직 저장하지 않음"].filter(Boolean).join(" · ");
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
    $("paneBody").append($("editor"));$("paneActions").prepend($("save"));
    $("editor").hidden=false;$("save").hidden=false;slot.hidden=false;pane.hidden=false;
    if(host==="evidence")$("chargeDetail").hidden=true;
    // 패널 안에서는 편집기의 소제목이 패널 제목(h2) 아래 단계가 된다.
    for(const heading of $("editor").querySelectorAll("h2"))heading.setAttribute("aria-level","3");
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
    editorHome.after($("editor"));saveHome.after($("save"));
    for(const heading of $("editor").querySelectorAll("h2[aria-level]"))heading.removeAttribute("aria-level");
    $("editor").hidden=view!=="editor";$("save").hidden=view!=="editor";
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
    $("editor").hidden=!edit;$("library").hidden=!library;$("evidence").hidden=next!=="evidence";$("save").hidden=!edit;$("newDoc").hidden=next==="evidence";
    if(library&&!paneHost){
      const pane=$("docPane");$("libraryPaneSlot").append(pane);pane.hidden=false;pane.dataset.state="empty";
      // 작성 화면에서 쓰던 회의록(저장한 것이든 저장 전 새 문서든)은 보관함에 와도 옆에 그대로 열어 둔다.
      if(doc.rev||dirty)openPane("library","auto",{focus:false});
    }
    $("mediaSetup").hidden=library;
    const title=edit?"회의록 작성":library?"회의록 보관함":"증빙 현황";
    document.title="모아록 · "+title;$("pageTitle").textContent=title;$("crumb").textContent=title;
    $("pageIntro").textContent=edit?(pendingCharge?"저장하면 "+dateLabel(pendingCharge.date)+" "+pendingCharge.merchant+" 사용 건과 연결됩니다. 회의 일시는 실제 일시를 입력하세요.":doc.rev?"저장한 회의록 ‘"+titleOf()+"’을 고치고 있습니다. 새로 쓰려면 새 회의록을 누르세요.":"회의 내용을 정리하고, 사진과 영수증을 한 문서에 담으세요."):library?"팀이 함께 쓰는 보관함입니다. 회의록을 열어 확인하고 고치세요.":"카드 사용 건별로 필요한 회의록과 승인 영수증을 대조하세요.";
    for(const [id,on] of [["navEdit",edit],["navLibrary",library],["navEvidence",next==="evidence"]]) {
      $(id).classList.toggle("selected",on);
      if(on) $(id).setAttribute("aria-current","page");else $(id).removeAttribute("aria-current");
    }
    if(next==="evidence")void dashboard.refresh();else dashboard.release();
    if(location.hash!=="#"+next)history.replaceState(null,"","#"+next);
    if(edit&&(doc.rev||pendingCharge))void refreshLinked();
    window.scrollTo(0,0);
  }
  // 고친 내용이 있으면 취소 · 변경 사항 지우기 · 저장하고 계속 중에 고르게 한다.
  // 결과: "clean"(고친 것 없음) · "saved" · "discarded" · false(취소 또는 저장 실패).
  async function settleUnsaved(kind){
    if(writing)return false;
    if(!dirty)return "clean";
    const dialog=$("confirmDialog");if(dialog.open)return false;
    const go={open:"저장하고 열기",new:"저장하고 새로 쓰기",charge:"저장하고 새로 쓰기",close:"저장하고 닫기"}[kind];
    $("dialogTitle").textContent="고친 내용을 저장할까요?";
    $("dialogText").textContent="‘"+titleOf()+"’에서 고친 내용이 아직 저장되지 않았습니다. 저장하지 않으면 고친 내용은 지워집니다.";
    $("confirmYes").textContent="변경 사항 지우기";$("confirmYes").className="button danger";
    $("confirmSave").textContent=go;$("confirmSave").hidden=false;dialog.returnValue="";
    const answer=await new Promise(resolve=>{dialog.addEventListener("close",()=>resolve(dialog.returnValue),{once:true});dialog.showModal();});
    $("confirmSave").hidden=true;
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
        loadDoc(record);afterSettle(how);
      }catch{notify("문서를 열 수 없습니다. 브라우저의 저장 공간을 확인해 주세요.");return;}
    }
    if(!host){setView("editor");return;}
    openPane(host,"auto");
    if(host==="library")renderRecords();
  }
  function renderRecords() {
    const q=$("search").value.trim().toLocaleLowerCase();
    const filtered=savedRecords.filter(r=>(r.topic+" "+r.people).toLocaleLowerCase().includes(q));
    const host=$("records"),none=!savedRecords.length;host.replaceChildren();
    // 패널의 빈 안내는 목록과 같은 말을 한다: 저장한 회의록이 하나도 없을 때만 새 회의록 버튼을 보여 준다.
    $("paneEmptyTitle").textContent=none?"아직 회의록이 없습니다":"회의록을 고르세요";
    $("paneEmptyText").textContent=none?"새 회의록을 저장하면 왼쪽 목록에 쌓이고, 누르면 이 자리에서 바로 읽고 고칠 수 있습니다.":"왼쪽 목록에서 회의록을 누르면 이 자리에서 바로 읽고 고칠 수 있습니다.";
    $("paneNew").hidden=!none;
    if(draftShown()){
      const row=el("div","record draft"+(paneHost==="library"?" selected":"")+(dirty?" unsaved":"")),emblem=el("span","recordIcon"),open=el("button","recordOpen");
      emblem.append(icon("edit"));open.append(el("strong","",titleOf()),el("small","","작성 중 · 아직 저장하지 않음"));
      if(paneHost==="library")open.setAttribute("aria-current","true");
      open.onclick=()=>openPane("library","edit");row.append(emblem,open);host.append(row);
    }
    if(!filtered.length) {
      const msg=el("div","empty"+(none?" emptyAll":""));msg.append(icon("folder"),el("h2","",q?"검색 결과가 없습니다":"아직 저장한 회의록이 없습니다"),el("p","",q?"다른 주제나 참석자 이름으로 검색해 보세요.":"새 회의록을 저장하면 여기에 표시됩니다."));
      host.append(msg);return;
    }
    for(const rec of filtered){
      const shown=paneHost==="library"&&rec.id===doc.id;
      const row=el("div","record"+(shown?" selected":"")+(shown&&dirty?" unsaved":"")),emblem=el("span","recordIcon"),open=el("button","recordOpen"),del=el("button","smallbutton","삭제");
      open.dataset.id=rec.id;if(shown)open.setAttribute("aria-current","true");
      emblem.append(icon("paper"));open.append(el("strong","",rec.topic || "제목 없는 회의록"),el("small","",[dateLabel(rec.date),rec.people,rec.count?"별첨\u00a0"+rec.count+"장":""].filter(Boolean).join(" · ")));
      open.onclick=()=>openRecord(rec.id);
      del.setAttribute("aria-label",(rec.topic||"제목 없는 회의록")+" 삭제");
      del.onclick=async()=>{
        if(!await confirmChange("회의록을 삭제할까요?",(rec.topic||"제목 없는 회의록")+" 문서와 별첨 자료를 공유 보관함에서 지웁니다. 다른 사람에게도 사라집니다.","삭제",{danger:true}))return;
        try{await commit(rec,true);if(doc.id===rec.id){loadDoc(emptyDoc());closePane({restoreFocus:false});}await refreshLibrary();notify("회의록을 삭제했습니다.");}
        catch(err){notify(err.message);await refreshLibrary();}
      };
      row.append(emblem,open,del);host.append(row);
    }
  }
  async function refreshLibrary(){
    try{
      const fresh=await listDocuments();
      // 패널이 열린 동안에는 저장해도 줄이 맨 위로 튀지 않게 이전 순서를 지킨다(새 문서만 맨 위). 다음 방문 때 최신순으로.
      if(paneHost==="library"&&savedRecords.length){
        const order=new Map(savedRecords.map((r,i)=>[r.id,i]));
        fresh.sort((a,b)=>(order.get(a.id)??-1)-(order.get(b.id)??-1));
      }
      savedRecords=fresh;renderRecords();
    }
    catch{$("records").replaceChildren(el("div","empty","보관함을 열 수 없습니다. 브라우저의 저장 공간 설정을 확인해 주세요."));}
  }
  function renderTopics(){
    const host=$("topicChoices");host.replaceChildren();
    for(const [label,line] of Minutes.topics){
      const selected=doc.topics.includes(label),button=el("button","topicChip",label);
      button.type="button";button.setAttribute("aria-pressed",String(selected));
      button.onclick=()=>{
        const previousTitle=doc.topics.join(" · ");
        doc.topics=selected?doc.topics.filter(t=>t!==label):[...doc.topics,label];
        if(!doc.topic.trim()||doc.topic===previousTitle)$("topic").value=doc.topic=doc.topics.join(" · ");
        const lines=doc.summary.split("\n");
        if(selected){const pos=lines.lastIndexOf("• "+line);if(pos>=0 && doc.generatedTopics?.includes(label))lines.splice(pos,1);}
        else if(!lines.some(text=>text.replace(/^[•\s]+/,"")===line)){
          lines.push("• "+line);
          doc.generatedTopics=[...(doc.generatedTopics||[]),label];
        }
        if(selected)doc.generatedTopics=(doc.generatedTopics||[]).filter(t=>t!==label);
        $("summary").value=doc.summary=lines.join("\n").trim();markDirty();renderTopics();refreshPreview();
        host.querySelectorAll("button")[Minutes.topics.findIndex(t=>t[0]===label)].focus();
      };host.append(button);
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
        const details=el("details"),summary=el("summary","","촬영일 미확인 사진 "+undated.length+"장");details.append(summary);host.append(details);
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
    notify("예시 녹취를 넣었습니다. 초안 만들기를 눌러 보세요.");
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
    finally{button.disabled=false;button.lastChild.textContent=label;$("generateHint").textContent="AI(Claude)가 녹취를 읽고 주제·일시·참석자·논의·결정·후속 업무로 나눕니다. 정리한 내용은 초안이니 확인한 뒤 저장하세요.";}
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
    if(result.summary){doc.topics=[];doc.generatedTopics=[];renderTopics();}
    markDirty();switchTab(false);renderAffiliations();refreshPreview();void matchPhotos();
    notify(how==="ai"?"AI가 회의록을 정리했습니다. 내용을 확인한 뒤 저장하세요.":"AI로 정리하지 못해 기본 방식으로 초안을 만들었습니다 — "+how.slice(6));
  };
  let lastSaved="";
  async function saveDoc(){
    if(writing)return false;
    if(!fieldIds.some(k=>doc[k].trim()) && !doc.photos.length && !doc.receipts.length){notify("저장할 회의 내용을 입력해 주세요.");return false;}
    if(!dirty&&doc.rev){notify("현재 문서가 이미 저장되어 있습니다.");return true;}
    writing=true;$("save").disabled=true;let saved=false;
    const target=doc,record=structuredClone(doc),linking=pendingCharge;
    record.affiliations=record.affiliations.filter(p=>Minutes.names(record.people).includes(p.name));
    // An edit during the write must still be marked unsaved.
    dirty=false;
    try{
      await commit(record,false,pendingCharge?.id);
      if(doc===target){doc.rev=record.rev+1;pendingCharge=null;setStatus();void refreshLinked();if(view==="editor")$("pageIntro").textContent="회의 내용을 정리하고, 사진과 영수증을 한 문서에 담으세요.";}
      lastSaved=dirty?"이전 내용은 저장되었습니다. 새 변경 사항을 다시 저장해 주세요.":linking?"저장하고 "+dateLabel(linking.date)+" "+linking.merchant+" 사용 건에 연결했습니다.":"공유 보관함에 저장했습니다 · ‘"+(record.topic.trim()||"제목 없는 회의록")+"’";
      notify(lastSaved);saved=true;
      if(view==="library")await refreshLibrary();
      if(view==="evidence")await dashboard.refresh();
    }catch(err){
      if(doc===target){dirty=true;setStatus();}
      notify(err.name==="QuotaExceededError"?"저장 공간이 부족합니다. 이미지 용량을 줄여 다시 저장해 주세요.":err.name==="Error"?err.message:"저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.");
    }finally{writing=false;$("save").disabled=false;}
    return saved;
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
  window.addEventListener("beforeprint",()=>{if(!$("printArea").children.length)preparePrint();});
  window.addEventListener("afterprint",()=>$("printArea").replaceChildren());
  window.addEventListener("beforeunload",e=>{if(dirty||writing){e.preventDefault();e.returnValue="";}});
  $("navLibrary").onclick=async()=>{setView("library");await refreshLibrary();};
  $("navEdit").onclick=()=>setView("editor");
  $("navEvidence").onclick=()=>setView("evidence");
  $("newDoc").onclick=async()=>{
    const how=await allowReplace("new");if(!how)return;
    loadDoc(emptyDoc());afterSettle(how);
    if(view==="library"){openPane("library","edit");renderRecords();}else{setView("editor");$("date").focus();}
  };
  $("paneNew").onclick=()=>$("newDoc").click();
  $("paneEdit").onclick=()=>setPaneMode("edit",true);
  $("panePreview").onclick=()=>setPaneMode("preview",true);
  $("panePrint").onclick=()=>$("print").click();
  $("paneClose").onclick=()=>void dismissPane();
  $("save").title="회의록 저장 (⌘S · Ctrl+S)";
  document.addEventListener("keydown",e=>{
    if(document.querySelector("dialog[open]")||e.defaultPrevented)return;
    if((e.metaKey||e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==="s"&&editorShown()){e.preventDefault();$("save").click();return;}
    // Esc는 패널 안 버튼 등에 초점이 있을 때만 닫는다 — 글을 쓰던 칸에서 실수로 패널이 닫히지 않게.
    if(e.key==="Escape"&&paneHost&&$("docPane").contains(document.activeElement)&&!document.activeElement.matches("input,textarea,select")){e.preventDefault();void dismissPane();}
  });
  $("search").oninput=renderRecords;
  $("headerDate").textContent=new Intl.DateTimeFormat("ko-KR",{year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(new Date());
  const dashboard=createEvidenceDashboard({db,el,icon,notify,openRecord,confirmChange,
    // 증빙 현황에서 패널이 열린 채 다른 거래·현황 칸을 고르면 패널을 먼저 닫는다(저장 안 한 내용은 확인).
    leavePane:()=>paneHost==="evidence"?dismissPane():Promise.resolve(true),paneOpen:()=>paneHost==="evidence",
    startMeeting:async row=>{
    const how=await allowReplace("charge");if(!how)return;
    loadDoc({...emptyDoc(),date:row.date});afterSettle(how);pendingCharge={id:row.id,date:row.date,merchant:row.merchant,amount:row.amount,approval:row.approval};
    if(view==="evidence")openPane("evidence","edit");else{setView("editor");$("topicChoices").querySelector("button").focus();}
    void matchPhotos();
  }});
  MediaLibrary.setup({dashboard,notify,updated:async()=>{
    if(view==="evidence")await dashboard.refresh();
    if(editorShown()){await matchPhotos();if(doc.rev||pendingCharge)await refreshLinked();}
  }});
  window.addEventListener("focus",()=>{if(view==="evidence")void dashboard.refresh();if(editorShown()&&(doc.rev||pendingCharge))void refreshLinked();});
  // 다른 사람이 바꾼 자료가 들어오면 지금 화면을 새로 그린다. 열어 둔 회의록이 바뀌었으면 고치는 중이 아닐 때만 새 내용으로.
  window.addEventListener("moarok:remote",async e=>{
    const ids=e.detail?.documents||[];
    if(view==="library")await refreshLibrary();
    if(view==="evidence")await dashboard.refresh();
    window.dispatchEvent(new Event("moarok:media"));
    if(doc.rev&&ids.includes(doc.id)){
      const latest=await readDocument(doc.id).catch(()=>null);
      if(dirty)notify("다른 사람이 이 회의록을 고쳤습니다. 저장하기 전에 보관함에서 최신 내용을 확인해 주세요.");
      else if(!latest){loadDoc(emptyDoc());closePane({restoreFocus:false});notify("다른 사람이 이 회의록을 지웠습니다.");}
      else if(latest.rev!==doc.rev){loadDoc(latest);notify("다른 사람이 고친 내용을 불러왔습니다.");}
    }else if(editorShown()&&(doc.rev||pendingCharge))void refreshLinked();
  });
  MoarokSync.start({db});
  loadDoc(doc);
  function showHashView(){
    const next=location.hash.slice(1);
    if(["editor","library","evidence"].includes(next)&&view!==next){setView(next);if(next==="library")void refreshLibrary();}
  }
  window.addEventListener("hashchange",showHashView);showHashView();
})();
