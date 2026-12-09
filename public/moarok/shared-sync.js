/* 모아록 공유 공간.
   - 접속 비밀번호 잠금 화면(/api/moarok/auth, 30일짜리 HttpOnly 쿠키).
   - 동기화: 화면은 이 브라우저의 IndexedDB를 그대로 쓰고, 바뀐 기록만 /api/moarok/sync 와 주고받는다.
     파일(Blob)은 /api/moarok/files 로 올리고 기록에는 {$file:{pathname,size,type}}만 남긴다. 받은 파일은 /api/file 로 연다.
   - 같은 기록은 나중에 올린 쪽이 이긴다. 회의록은 저장할 때 rev가 바뀌었으면 화면이 막는다(다른 사람이 먼저 고친 경우). */
(() => {
  "use strict";
  const STORES=["documents","charges","approvalFiles","statements","meetingPhotos"];
  const KEY={outbox:"moarok.sync.outbox",cursor:"moarok.sync.cursor",files:"moarok.sync.files",migrated:"moarok.sync.migrated"};
  const FILE_LIMIT=3.9e6,BATCH_BYTES=1.5e6;
  const $=id=>document.getElementById(id);
  const read=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(k))??fallback;}catch{return fallback;}};
  const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch{}};
  const keyOf=c=>c.store+"\u0000"+c.id;
  const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  const done=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error||new Error("저장소 작업이 취소되었습니다."));});
  class SyncError extends Error{constructor(message,status){super(message);this.status=status;}}

  const outbox=new Map(read(KEY.outbox,[]).map(c=>[keyOf(c),c]));
  const uploaded=new Map(Object.entries(read(KEY.files,{})));
  const own=new Set(),listeners=new Set();
  let cursor=Number(read(KEY.cursor,0))||0,db=null,unlocked=false,pushing=null,pulling=null,timer=0,offline=false,lastError="";
  const saveOutbox=()=>write(KEY.outbox,[...outbox.values()]);

  // ---------- 파일 ----------
  const fileUrl=ref=>"/api/file?pathname="+encodeURIComponent(ref.pathname);
  const isRef=v=>!!v&&typeof v==="object"&&!(v instanceof Blob)&&"$file" in v;
  const fetched=new Map();
  window.MoarokFiles={
    // 다른 사람이 올린 파일(공유 공간)의 주소. 이 브라우저에 있는 파일(Blob)이면 빈 문자열 — 화면이 직접 주소를 만든다.
    url(item){const b=item?.blob;return isRef(b)&&b.$file?fileUrl(b.$file):"";},
    type(item){const b=item?.blob;return b instanceof Blob?b.type:isRef(b)&&b.$file?b.$file.type:"";},
    async blob(item){
      const b=item?.blob;if(b instanceof Blob)return b;
      if(!isRef(b)||!b.$file)throw new Error("공유 공간에서 파일을 찾을 수 없습니다.");
      const p=b.$file.pathname;
      if(!fetched.has(p))fetched.set(p,fetch(fileUrl(b.$file),{credentials:"same-origin"}).then(r=>{if(!r.ok)throw new Error("파일을 받지 못했습니다.");return r.blob();}).catch(e=>{fetched.delete(p);throw e;}));
      return fetched.get(p);
    },
  };

  async function api(url,init={}){
    let res;
    try{res=await fetch(url,{credentials:"same-origin",cache:"no-store",...init});}
    catch{throw new SyncError("공유 공간에 연결하지 못했습니다.",0);}
    if(res.status===401){lock("접속이 끝났거나 비밀번호가 바뀌었습니다. 비밀번호를 다시 입력해 주세요.");throw new SyncError("비밀번호가 필요합니다.",401);}
    return res;
  }
  async function sha256(blob){
    const d=await crypto.subtle.digest("SHA-256",await blob.arrayBuffer());
    return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");
  }
  const EXT={"application/pdf":"pdf","image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/gif":"gif"};
  function uploadName(blob){
    if(blob instanceof File&&blob.name)return blob.name;
    if(EXT[blob.type])return "file."+EXT[blob.type];
    if(/spreadsheetml/.test(blob.type))return "file.xlsx";
    if(/ms-excel/.test(blob.type))return "file.xls";
    if(/tab-separated/.test(blob.type))return "file.tsv";
    if(/csv|text\/plain/.test(blob.type))return "file.csv";
    return "file";
  }
  // 4MB가 넘는 사진은 공유용으로만 JPEG로 줄인다(이 브라우저의 원본은 그대로).
  async function shrink(blob){
    const bitmap=await createImageBitmap(blob);
    try{
      const scale=Math.min(1,3000/Math.max(bitmap.width,bitmap.height));
      for(const q of [.86,.75,.6]){
        const c=document.createElement("canvas");c.width=Math.round(bitmap.width*scale);c.height=Math.round(bitmap.height*scale);
        const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(bitmap,0,0,c.width,c.height);
        const out=await new Promise(r=>c.toBlob(r,"image/jpeg",q));c.width=c.height=0;
        if(out&&out.size<=FILE_LIMIT)return out;
      }
      return null;
    }finally{bitmap.close();}
  }
  async function upload(blob){
    let body=blob;
    if(body.size>FILE_LIMIT){
      body=/^image\//.test(blob.type)?await shrink(blob).catch(()=>null):null;
      if(!body)return {$file:null,$skipped:"too-large"};
    }
    const hash=await sha256(body);
    if(uploaded.has(hash))return {$file:uploaded.get(hash)};
    const form=new FormData();form.append("hash",hash);form.append("file",body,uploadName(blob));
    const res=await api("/api/moarok/files",{method:"POST",body:form});
    if(res.status===413||res.status===415)return {$file:null,$skipped:res.status===413?"too-large":"unsupported"};
    const ref=await res.json().catch(()=>({}));
    if(!res.ok)throw new SyncError(ref.error||"파일을 올리지 못했습니다.",res.status);
    uploaded.set(hash,ref);write(KEY.files,Object.fromEntries(uploaded));
    return {$file:ref};
  }
  async function toServer(value){
    if(value instanceof Blob)return upload(value);
    if(Array.isArray(value)){const out=[];for(const v of value)out.push(await toServer(v));return out;}
    if(value&&typeof value==="object"&&!isRef(value)){const out={};for(const [k,v] of Object.entries(value))out[k]=await toServer(v);return out;}
    return value;
  }
  // 받은 기록의 파일 자리에 이 브라우저가 이미 가진 파일이 있으면 그대로 둔다(다시 받지 않게).
  function merge(remote,local){
    if(isRef(remote))return local instanceof Blob?local:remote;
    if(Array.isArray(remote)){
      const list=Array.isArray(local)?local:[],byId=new Map(list.filter(x=>x&&typeof x==="object"&&x.id!=null).map(x=>[x.id,x]));
      return remote.map((r,i)=>merge(r,r&&typeof r==="object"&&r.id!=null&&byId.has(r.id)?byId.get(r.id):list[i]));
    }
    if(remote&&typeof remote==="object"){
      const out={};for(const [k,v] of Object.entries(remote))out[k]=merge(v,local&&typeof local==="object"?local[k]:undefined);return out;
    }
    return remote;
  }

  // ---------- 올리기·받기 ----------
  async function pool(items,limit,fn){
    const out=new Array(items.length);let next=0;
    await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(next<items.length){const i=next++;out[i]=await fn(items[i]);}}));
    return out;
  }
  async function send(changes){
    // 요청 하나가 너무 커지지 않게 나눠 보낸다(회의록 녹취가 길 수 있다).
    let chunk=[],size=0;
    const flush=async()=>{
      if(!chunk.length)return;
      const res=await api("/api/moarok/sync",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({changes:chunk})});
      const body=await res.json().catch(()=>({}));
      if(!res.ok)throw new SyncError(body.error||"공유 공간에 저장하지 못했습니다.",res.status);
      for(const s of body.saved||[])own.add(s.seq);
      chunk=[];size=0;
    };
    for(const c of changes){
      const n=JSON.stringify(c).length;
      if(chunk.length&&(size+n>BATCH_BYTES||chunk.length>=150))await flush();
      chunk.push(c);size+=n;
    }
    await flush();
  }
  async function push(){
    if(!unlocked||!db)return;
    if(pushing)return pushing;
    pushing=(async()=>{
      while(unlocked&&outbox.size){
        const batch=[...outbox.values()].slice(0,40),conn=await db();
        const changes=await pool(batch,4,async c=>{
          const tx=conn.transaction([c.store],"readonly"),record=await req(tx.objectStore(c.store).get(c.id));
          return record?{store:c.store,id:c.id,data:await toServer(record)}:{store:c.store,id:c.id,deleted:true};
        });
        await send(changes);
        for(const c of batch)if(outbox.get(keyOf(c))===c)outbox.delete(keyOf(c));
        saveOutbox();report();
      }
    })().finally(()=>{pushing=null;report();});
    return pushing;
  }
  async function apply(changes){
    const conn=await db(),tx=conn.transaction(STORES,"readwrite"),finished=done(tx);
    for(const c of changes){
      const store=tx.objectStore(c.store);
      if(c.deleted){store.delete(c.id);continue;}
      if(!c.data)continue;
      const local=await req(store.get(c.id));
      store.put(merge(c.data,local));
    }
    await finished;
  }
  async function pull(){
    if(!unlocked||!db)return;
    if(pulling)return pulling;
    pulling=(async()=>{
      const changedDocs=new Set();let changed=false;
      report();
      for(;;){
        const res=await api("/api/moarok/sync?since="+cursor+"&limit=500"),body=await res.json().catch(()=>({}));
        if(!res.ok)throw new SyncError(body.error||"공유 자료를 받지 못했습니다.",res.status);
        // 내가 올린 것이 돌아온 것과, 아직 못 올린 내 변경이 있는 기록은 건너뛴다(내 쪽이 더 새것).
        const incoming=(body.changes||[]).filter(c=>STORES.includes(c.store)&&!own.has(c.seq)&&!outbox.has(keyOf(c)));
        if(incoming.length){await apply(incoming);changed=true;for(const c of incoming)if(c.store==="documents")changedDocs.add(c.id);}
        for(const c of body.changes||[])own.delete(c.seq);
        cursor=Number(body.cursor)||cursor;write(KEY.cursor,cursor);
        if(!body.more)break;
      }
      if(changed)window.dispatchEvent(new CustomEvent("moarok:remote",{detail:{documents:[...changedDocs]}}));
    })().finally(()=>{pulling=null;report();});
    return pulling;
  }
  // 처음 공유 공간에 들어온 브라우저는 이미 가진 자료를 모두 올린다.
  async function migrate(){
    if(read(KEY.migrated,false))return;
    const conn=await db(),tx=conn.transaction(STORES,"readonly");
    for(const store of STORES){
      for(const id of await req(tx.objectStore(store).getAllKeys())){const c={store,id};outbox.set(keyOf(c),c);}
    }
    saveOutbox();write(KEY.migrated,true);
  }
  async function cycle(){
    clearTimeout(timer);
    if(!unlocked||!db)return;
    try{await push();await pull();offline=false;lastError="";}
    catch(e){if(e.status!==401){offline=e.status===0;lastError=/[가-힣]/.test(e?.message||"")?e.message:"공유 공간과 주고받지 못했습니다";console.warn("[moarok] 동기화",e);}}
    report();
    if(unlocked)timer=setTimeout(cycle,document.visibilityState==="visible"?15000:60000);
  }
  const channel=typeof BroadcastChannel==="function"?new BroadcastChannel("moarok"):null;
  function touched(list,{broadcast=true}={}){
    const entries=[];
    for(const c of list||[]){
      if(!STORES.includes(c.store)||c.id==null)continue;
      const entry={store:c.store,id:c.id};outbox.set(keyOf(entry),entry);entries.push(entry);
    }
    saveOutbox();report();
    // 같은 브라우저의 다른 모아록 탭에도 알린다 — 그 탭의 화면이 바뀐 자료를 다시 그리고, 올릴 목록을 함께 지킨다.
    if(broadcast&&entries.length)try{channel?.postMessage({touched:entries});}catch{}
    clearTimeout(timer);timer=setTimeout(cycle,1200);
  }
  if(channel)channel.onmessage=e=>{
    const list=e.data?.touched;if(!Array.isArray(list))return;
    touched(list,{broadcast:false});
    window.dispatchEvent(new CustomEvent("moarok:elsewhere",{detail:{changes:list}}));
  };
  // 특정 기록이 공유 공간에 올라갈 때까지 기다린다(저장 알림을 "올렸습니다"로 바꾸는 데 쓴다).
  function whenShared(store,id){
    const key=keyOf({store,id});
    if(!outbox.has(key))return Promise.resolve(true);
    return new Promise(resolve=>{const check=()=>{if(!outbox.has(key)){listeners.delete(check);resolve(true);}};listeners.add(check);});
  }

  // ---------- 상태 표시 ----------
  function report(){
    const text=!unlocked?"잠김":offline?"연결 안 됨 · 다시 연결되면 올립니다":outbox.size?"올리는 중 · "+outbox.size.toLocaleString("ko-KR")+"건 남음":pulling?"받는 중…":lastError?"확인 필요 · "+lastError:"모두 저장됨";
    const state=!unlocked?"locked":offline?"offline":outbox.size?"pending":pulling?"pulling":lastError?"error":"ok";
    const node=$("syncStatus");if(node){if(node.textContent!==text)node.textContent=text;node.dataset.state=state;}
    for(const fn of [...listeners])fn(text);
  }

  // ---------- 이름(이 브라우저) ----------
  const NAME_KEY="moarok.member";
  const member=()=>{try{return (localStorage.getItem(NAME_KEY)||"").trim();}catch{return "";}};
  function showMember(){const node=$("memberName");if(node)node.textContent=member()?member()+" 님으로 기록":"이름 미정";}

  // ---------- 잠금 화면 ----------
  // 잠그면 화면(.shell)을 통째로 숨기고 inert로 막는다. 인쇄 영역·알림도 비운다(app.js가 moarok:locked를 받아 목록을 지운다).
  const STEP={
    password:{title:"팀 비밀번호를 입력하세요",lead:"회의록·카드 사용내역·영수증을 팀이 함께 보는 공유 공간입니다. 한 번 들어오면 이 브라우저에서 30일 동안 열려 있습니다.",submit:"들어가기"},
    name:{title:"이름을 알려 주세요",lead:"여러 사람이 함께 쓰는 공간이라 누가 고치고 대조했는지 남깁니다. 처음 한 번만 묻습니다.",submit:"시작하기"},
    rename:{title:"기록할 이름 바꾸기",lead:"앞으로 고치거나 대조를 마치는 기록에 이 이름이 남습니다. 이미 남은 기록은 바뀌지 않습니다.",submit:"바꾸기"},
  };
  let step="password";
  function setError(message){
    $("lockError").textContent=message||"";
    const input=$(step==="password"?"lockPassword":"memberInput");
    if(message)input.setAttribute("aria-invalid","true");else input.removeAttribute("aria-invalid");
  }
  function setStep(next,lead){
    step=next;const s=STEP[next];
    $("lockTitle").textContent=s.title;$("lockLead").textContent=lead||s.lead;$("lockSubmit").textContent=s.submit;
    $("passwordStep").hidden=next!=="password";$("nameStep").hidden=next==="password";$("lockCancel").hidden=next!=="rename";
    if(next!=="password")$("memberInput").value=member();
    setError("");
  }
  function showLock(next,{lead="",error=""}={}){
    const html=document.documentElement;
    const shell=document.querySelector(".shell");if(shell)shell.inert=true;
    html.classList.add(next==="rename"?"renaming":"locked");
    $("printArea")?.replaceChildren();
    setStep(next,lead);setError(error);$("lockScreen").hidden=false;
    setTimeout(()=>$(next==="password"?"lockPassword":"memberInput")?.focus(),0);
  }
  function hideLock(){
    const html=document.documentElement;html.classList.remove("locked","renaming");
    const shell=document.querySelector(".shell");if(shell)shell.inert=false;
    $("lockScreen").hidden=true;$("lockPassword").value="";$("lockPassword").type="password";$("lockReveal").setAttribute("aria-pressed","false");$("lockReveal").textContent="보기";
  }
  function lock(lead){
    const was=unlocked;unlocked=false;clearTimeout(timer);report();
    showLock("password",{lead:lead||(was?"접속이 끝났습니다. 다시 들어가려면 비밀번호를 입력해 주세요.":"")});
    if(was)window.dispatchEvent(new Event("moarok:locked"));
  }
  let opened=false;
  function unlock(){
    unlocked=true;hideLock();report();showMember();
    if(db)void migrate().then(cycle);
    window.dispatchEvent(new CustomEvent("moarok:unlocked",{detail:{first:!opened}}));opened=true;
  }
  const enter=()=>member()?unlock():showLock("name");
  async function checkSession(){
    try{const r=await fetch("/api/moarok/auth",{credentials:"same-origin",cache:"no-store"});return (await r.json()).ok===true;}
    catch{return null;}
  }
  $("lockReveal").addEventListener("click",()=>{
    const input=$("lockPassword"),show=input.type==="password";
    input.type=show?"text":"password";$("lockReveal").setAttribute("aria-pressed",String(show));$("lockReveal").textContent=show?"숨기기":"보기";input.focus();
  });
  $("lockCancel").addEventListener("click",()=>hideLock());
  $("lockForm").addEventListener("submit",async e=>{
    e.preventDefault();
    if(step!=="password"){
      const name=$("memberInput").value.replace(/\s+/g," ").trim();
      if(!name){setError("이름을 입력해 주세요.");$("memberInput").focus();return;}
      try{localStorage.setItem(NAME_KEY,name);}catch{}
      if(step==="rename"){hideLock();showMember();$("changeName")?.focus();window.dispatchEvent(new Event("moarok:member"));return;}
      return unlock();
    }
    const input=$("lockPassword"),button=$("lockSubmit");
    if(!input.value){setError("비밀번호를 입력해 주세요.");input.focus();return;}
    button.disabled=true;setError("");
    try{
      const r=await fetch("/api/moarok/auth",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({password:input.value})});
      const body=await r.json().catch(()=>({}));
      if(!r.ok){setError(body.error||"들어가지 못했습니다.");input.select();return;}
      input.value="";enter();
    }catch{setError("서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.");}
    finally{button.disabled=false;}
  });
  $("changeName")?.addEventListener("click",()=>showLock("rename"));
  document.addEventListener("keydown",e=>{if(e.key==="Escape"&&step==="rename"&&!$("lockScreen").hidden){e.preventDefault();hideLock();$("changeName")?.focus();}});
  // 잠그기. wipe면 올리지 못한 변경을 먼저 올리고(실패하면 지우지 않는다) 이 기기의 사본(IndexedDB·동기화 기록·이름)을 지운다.
  async function lockNow({wipe=false}={}){
    if(wipe){
      if(unlocked)await push();
      if(outbox.size)throw new Error("올리지 못한 변경 "+outbox.size+"건이 있어 이 기기 자료를 지우지 않았습니다. 인터넷 연결을 확인한 뒤 다시 해 주세요.");
    }else if(unlocked&&outbox.size){try{await Promise.race([push(),new Promise(r=>setTimeout(r,4000))]);}catch{}}
    try{await fetch("/api/moarok/auth",{method:"DELETE",credentials:"same-origin"});}catch{}
    if(!wipe)return lock("잠갔습니다. 다시 들어가려면 비밀번호를 입력해 주세요.");
    unlocked=false;clearTimeout(timer);
    for(const k of [...Object.values(KEY),NAME_KEY,"moarok.author"])try{localStorage.removeItem(k);}catch{}
    await new Promise(resolve=>{const r=indexedDB.deleteDatabase("moarok-minutes");r.onsuccess=r.onerror=r.onblocked=()=>resolve();});
    try{sessionStorage.setItem("moarok.wiped","1");}catch{}
    location.reload();
  }
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&unlocked)void cycle();});
  window.addEventListener("online",()=>{if(unlocked)void cycle();});
  window.addEventListener("beforeunload",e=>{if(unlocked&&outbox.size){e.preventDefault();e.returnValue="";}});
  showMember();
  void checkSession().then(ok=>{
    document.documentElement.classList.remove("checking");
    let wiped=false;try{wiped=sessionStorage.getItem("moarok.wiped")==="1";sessionStorage.removeItem("moarok.wiped");}catch{}
    if(ok===true)enter();
    else showLock("password",{lead:wiped?"이 기기에 저장된 자료를 지우고 잠갔습니다.":"",error:ok===null?"서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.":""});
  });

  window.MoarokSync={
    start(options){db=options.db;if(unlocked)void migrate().then(cycle);},
    touched,
    onStatus(fn){listeners.add(fn);fn($("syncStatus")?.textContent||"");return ()=>listeners.delete(fn);},
    pending:()=>outbox.size,
    isPending:(store,id)=>outbox.has(keyOf({store,id})),
    whenShared,
    isUnlocked:()=>unlocked,
    offline:()=>offline,
    member,
    lockNow,
    now:()=>cycle(),
  };
})();
