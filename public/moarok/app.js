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
    clearTimeout(toastTimer); $("toast").textContent=msg; $("toast").hidden=false;
    toastTimer=setTimeout(()=>{$("toast").hidden=true;},4500);
  }
  async function confirmChange(title, message, yes) {
    const dialog = $("confirmDialog");
    if (dialog.open) return false;
    $("dialogTitle").textContent=title; $("dialogText").textContent=message; $("confirmYes").textContent=yes;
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
    const conn=await db();
    return new Promise((resolve,reject)=>{
      const tx=conn.transaction(["documents","charges"],"readwrite"), store=tx.objectStore("documents"),charges=tx.objectStore("charges");
      let conflict=false;
      const check=store.get(record.id);
      check.onsuccess=()=>{
        if ((check.result?.rev || 0)!==record.rev) {conflict=true;tx.abort();return;}
        if (remove) {
          store.delete(record.id);
          const items=charges.index("meetingId").openCursor(record.id);
          items.onsuccess=()=>{const cur=items.result;if(cur){cur.update({...cur.value,meetingId:"",legacyIds:[],review:""});cur.continue();}};
        }else{
          store.put({...record,rev:record.rev+1,updated:Date.now()});
          if(chargeId){const r=charges.get(chargeId);r.onsuccess=()=>{
            if(!r.result||r.result.deletedAt||r.result.meetingId||r.result.minuteFile){conflict=true;tx.abort();return;}
            charges.put({...r.result,meetingId:record.id,legacyIds:record.receipts.map(f=>f.id),review:""});
          };}
        }
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(conflict ? new Error("다른 창에서 이 문서가 변경되었습니다. 보관함에서 최신 문서를 확인해 주세요.") : (tx.error || new Error("저장을 완료하지 못했습니다.")));
    });
  }
  const markDirty=()=>{dirty=true;setStatus();};
  const setStatus=()=>{$("saveStatus").textContent=dirty?"저장 전 변경 사항":doc.rev?"이 기기에 저장됨":"새 문서";};
  function dateLabel(value) {
    if (!value) return "";
    const [y,m,d]=value.split("-").map(Number);
    return y+"년 "+m+"월 "+d+"일";
  }
  function assetUrl(item) {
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
      if(!print&&item.blob?.type==="application/pdf"&&pageNum<=1){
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
    try{const assets=await dashboard.linkedAssets(id,pendingCharge?.id);if(doc.id===id&&turn===linkedVersion){linkedFiles=assets.receipts;linkedPhotos=assets.photos;linkedCharges=assets.charges;renderUploads();refreshPreview();}}
    catch(e){if(strict)throw e;notify("거래에 연결된 영수증을 불러오지 못했습니다. 다른 모아록 탭을 확인해 주세요.");}
  }
  function refreshPreview() {$("previewSheets").replaceChildren(renderPaper());}
  function switchTab(files) {
    $("tabBody").classList.toggle("active",!files);$("tabFiles").classList.toggle("active",files);
    $("tabBody").setAttribute("aria-pressed",String(!files));$("tabFiles").setAttribute("aria-pressed",String(files));
    $("bodyFields").hidden=files;$("fileFields").hidden=!files;
  }
  async function addFiles(part, files) {
    const target=doc, accepted=[], rejected=[];
    for (const file of files) {
      if(part.key==="receipts"){
        try{
          if(await EvidenceFiles.kind(file)==="pdf"){
            const parsed=await EvidenceFiles.approvalSlips(file);
            if(target!==doc)return;
            if(parsed.recognized){
              if(doc.rev||pendingCharge)await refreshLinked(true);
              const matches=linkedCharges.length?parsed.receipts.filter(f=>linkedCharges.some(row=>EvidenceFiles.matchesCharge(f,row))):parsed.receipts;
              if(!matches.length){rejected.push(file.name+" · 일치하는 전표 없음");continue;}
              const chosen=matches.length===1||linkedCharges.length?matches:await chooseSlips(matches);
              const present=new Set([...doc.receipts,...linkedFiles,...accepted].map(f=>f.id));
              accepted.push(...chosen.filter(f=>!present.has(f.id)));continue;
            }
          }
          accepted.push(await EvidenceFiles.attachment(file,notify));
        }catch(e){rejected.push(file.name);}
        continue;
      }
      let image, temporary;
      try {
        const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
        const isJpeg=bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
        const isPng=[137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b);
        const isWebp=String.fromCharCode(...bytes.slice(0,4))==="RIFF" && String.fromCharCode(...bytes.slice(8,12))==="WEBP";
        if (!isJpeg && !isPng && !isWebp) throw new Error();
        image=new Image();temporary=URL.createObjectURL(file);image.src=temporary;
        await image.decode();
        accepted.push({id:crypto.randomUUID(),name:file.name,blob:file});
      } catch {rejected.push(file.name);}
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
      pick.type="button";pick.append(icon("plus"),el("span","",part.title+" 추가"),el("small","",(isReceipt?"PDF, ":"")+"JPG, PNG, WebP · 끌어놓거나 선택"));
      input.type="file";input.accept=(isReceipt?"application/pdf,":"")+"image/jpeg,image/png,image/webp";input.multiple=true;input.hidden=true;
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
        if(isReceipt && f.blob?.type==="application/pdf"){const a=el("a","fileLink","PDF 열기");a.href=assetUrl(f);a.target="_blank";a.rel="noopener";row.append(a);}
        box.append(row);
      }
    }
  }
  function loadDoc(record) {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();doc={...emptyDoc(),...record};dirty=false;pendingCharge=null;linkedFiles=[];linkedPhotos=[];linkedCharges=[];linkedVersion++;photoVersion++;
    for (const key of fieldIds) $(key).value=doc[key] || "";
    setStatus();switchTab(false);renderAffiliations();renderTopics();renderUploads();refreshPreview();void matchPhotos();if(doc.rev)void refreshLinked();
  }
  function setView(next) {
    view=next; const edit=next==="editor",library=next==="library";
    $("editor").hidden=!edit;$("library").hidden=!library;$("evidence").hidden=next!=="evidence";$("save").hidden=!edit;$("newDoc").hidden=!library;
    $("mediaSetup").hidden=library;
    const title=edit?"회의록 작성":library?"회의록 보관함":"증빙 현황";
    document.title="모아록 · "+title;$("pageTitle").textContent=title;$("crumb").textContent=title;
    $("pageIntro").textContent=edit?(pendingCharge?"저장하면 "+pendingCharge.date+" "+pendingCharge.merchant+" 사용 건과 연결됩니다. 회의 일시는 실제 일시를 입력하세요.":"회의 내용을 정리하고, 사진과 영수증을 한 문서에 담으세요."):library?"이 브라우저에 저장한 회의록을 열어 확인하고 수정하세요.":"카드 사용 건별로 필요한 회의록과 승인 영수증을 대조하세요.";
    for(const [id,on] of [["navEdit",edit],["navLibrary",library],["navEvidence",next==="evidence"]]) {
      $(id).classList.toggle("selected",on);
      if(on) $(id).setAttribute("aria-current","page");else $(id).removeAttribute("aria-current");
    }
    if(next==="evidence")void dashboard.refresh();else dashboard.release();
    if(location.hash!=="#"+next)history.replaceState(null,"","#"+next);
    if(edit&&(doc.rev||pendingCharge))void refreshLinked();
    window.scrollTo(0,0);
  }
  async function allowReplace() {
    if(writing) return false;
    return !dirty || await confirmChange("현재 편집을 마칠까요?","저장 전 변경 사항을 지우고 다른 회의록을 엽니다.","변경 사항 지우기");
  }
  async function openRecord(id) {
    if(id===doc.id){setView("editor");return;}
    if(!await allowReplace())return;
    try{
      const record=await readDocument(id);
      if(!record){notify("이 문서가 보관함에서 제거되었습니다.");await refreshLibrary();return;}
      loadDoc(record);setView("editor");
    }catch{notify("문서를 열 수 없습니다. 브라우저의 저장 공간을 확인해 주세요.");}
  }
  function renderRecords() {
    const q=$("search").value.trim().toLocaleLowerCase();
    const filtered=savedRecords.filter(r=>(r.topic+" "+r.people).toLocaleLowerCase().includes(q));
    const host=$("records");host.replaceChildren();
    if(!filtered.length) {
      const msg=el("div","empty");msg.append(icon("folder"),el("h2","",q?"검색 결과가 없습니다":"아직 저장한 회의록이 없습니다"),el("p","",q?"다른 주제나 참석자 이름으로 검색해 보세요.":"작성 화면에서 회의록 저장을 누르면 여기에 표시됩니다."));
      host.append(msg);return;
    }
    for(const rec of filtered){
      const row=el("div","record"),emblem=el("span","recordIcon"),open=el("button","recordOpen"),del=el("button","smallbutton","삭제");
      emblem.append(icon("paper"));open.append(el("strong","",rec.topic || "제목 없는 회의록"),el("small","",[dateLabel(rec.date),rec.people,"별첨 "+rec.count+"장"].filter(Boolean).join(" · ")));
      open.onclick=()=>openRecord(rec.id);
      del.setAttribute("aria-label",(rec.topic||"제목 없는 회의록")+" 삭제");
      del.onclick=async()=>{
        if(!await confirmChange("회의록을 삭제할까요?",(rec.topic||"제목 없는 회의록")+" 문서와 별첨 자료를 이 브라우저에서 삭제합니다.","삭제"))return;
        try{await commit(rec,true);if(doc.id===rec.id)loadDoc(emptyDoc());await refreshLibrary();notify("회의록을 삭제했습니다.");}
        catch(err){notify(err.message);await refreshLibrary();}
      };
      row.append(emblem,open,del);host.append(row);
    }
  }
  async function refreshLibrary(){
    try{savedRecords=await listDocuments();renderRecords();}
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
  $("generate").onclick=async()=>{
    if(!doc.transcript.trim()){notify("녹취록이나 회의 메모를 먼저 입력해 주세요.");$("transcript").focus();return;}
    const result=Minutes.summarize(doc.transcript);
    if(!["topic","people","date","time","authorOrg","summary"].some(k=>result[k])){notify("정리할 수 있는 회의 내용이 없습니다.");return;}
    if(doc.summary && result.summary && doc.summary!==result.summary && !await confirmChange("주요내용을 다시 작성할까요?","현재 주요내용을 녹취에서 새로 정리한 초안으로 바꿉니다. 직접 입력한 기본 정보는 유지합니다.","다시 작성"))return;
    for(const key of ["topic","people","date","time","authorOrg","summary"]) {
      if(result[key] && (key==="summary" || !doc[key])) $(key).value=doc[key]=result[key];
    }
    const people=Minutes.names(doc.people);
    for(const entry of result.affiliations) if(people.includes(entry.name) && !orgFor(entry.name)){
      const prior=doc.affiliations.find(p=>p.name===entry.name);if(prior)prior.org=entry.org;else doc.affiliations.push(entry);
    }
    if(result.summary){doc.topics=[];doc.generatedTopics=[];renderTopics();}
    markDirty();switchTab(false);renderAffiliations();refreshPreview();void matchPhotos();notify("녹취 초안을 작성했습니다.");
  };
  $("save").onclick=async()=>{
    if(writing)return;
    if(!fieldIds.some(k=>doc[k].trim()) && !doc.photos.length && !doc.receipts.length){notify("저장할 회의 내용을 입력해 주세요.");return;}
    if(!dirty&&doc.rev){notify("현재 문서가 이미 저장되어 있습니다.");return;}
    writing=true;$("save").disabled=true;
    const target=doc,record=structuredClone(doc);
    record.affiliations=record.affiliations.filter(p=>Minutes.names(record.people).includes(p.name));
    // An edit during the write must still be marked unsaved.
    dirty=false;
    try{
      await commit(record,false,pendingCharge?.id);
      if(doc===target){doc.rev=record.rev+1;pendingCharge=null;setStatus();void refreshLinked();if(view==="editor")$("pageIntro").textContent="회의 내용을 정리하고, 사진과 영수증을 한 문서에 담으세요.";}
      notify(dirty?"이전 내용은 저장되었습니다. 새 변경 사항을 다시 저장해 주세요.":"이 브라우저의 보관함에 저장했습니다.");
      if(view==="library")await refreshLibrary();
      if(view==="evidence")await dashboard.refresh();
    }catch(err){
      if(doc===target){dirty=true;setStatus();}
      notify(err.name==="QuotaExceededError"?"저장 공간이 부족합니다. 이미지 용량을 줄여 다시 저장해 주세요.":err.name==="Error"?err.message:"저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.");
    }finally{writing=false;$("save").disabled=false;}
  };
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
  $("newDoc").onclick=async()=>{if(await allowReplace()){loadDoc(emptyDoc());setView("editor");$("transcript").focus();}};
  $("search").oninput=renderRecords;
  $("headerDate").textContent=new Intl.DateTimeFormat("ko-KR",{year:"numeric",month:"long",day:"numeric",weekday:"short"}).format(new Date());
  const dashboard=createEvidenceDashboard({db,el,icon,notify,openRecord,confirmChange,startMeeting:async row=>{
    if(!await allowReplace())return;
    loadDoc({...emptyDoc(),date:row.date});pendingCharge={id:row.id,date:row.date,merchant:row.merchant};setView("editor");void matchPhotos();$("topicChoices").querySelector("button").focus();
  }});
  MediaLibrary.setup({dashboard,notify,updated:async()=>{
    if(view==="evidence")await dashboard.refresh();
    if(view==="editor"){await matchPhotos();if(doc.rev||pendingCharge)await refreshLinked();}
  }});
  window.addEventListener("focus",()=>{if(view==="evidence")void dashboard.refresh();else if(view==="editor"&&(doc.rev||pendingCharge))void refreshLinked();});
  loadDoc(doc);
  function showHashView(){
    const next=location.hash.slice(1);
    if(["editor","library","evidence"].includes(next)&&view!==next){setView(next);if(next==="library")void refreshLibrary();}
  }
  window.addEventListener("hashchange",showHashView);showHashView();
})();
