(() => {
  "use strict";
  window.createEvidenceDashboard=({db,el,icon,notify,openRecord,startMeeting,confirmChange,leavePane=async()=>true,paneOpen=()=>false})=>{
    // 화면에 보이는 오류 문구는 한국어만(우리 쪽 문구는 그대로, 브라우저 영어 문구는 대신 말한다)
    const said=(e,fallback)=>/[가-힣]/.test(e?.message||"")?e.message:fallback;
    const $=id=>document.getElementById(id),store=createEvidenceStore(db),F=EvidenceFiles,E=MoarokEvidence;
    let state={rows:[],docs:[],files:[],sources:[]},selected="",page=0,serial=0,revealDetail=false,lastVisible=[],filter="all",period="",periodKeys=null,jumpTo=null,shownDetail="",pageTo="",allMonths=[];
    const urls=new Map(),reading=new Set(),picked=new Set(),money=n=>Number(n).toLocaleString("ko-KR")+"원",listSize=15;
    const phone=matchMedia("(max-width: 899px)");
    // 날짜는 "12월 2일", 올해가 아니면 연도를 붙인다. 기록 시각은 "12월 3일 14:02".
    const dateText=iso=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso||"");if(!m)return iso||"";return (+m[1]!==new Date().getFullYear()?m[1]+"년 ":"")+(+m[2])+"월 "+(+m[3])+"일";};
    const stamp=ms=>{if(!ms)return "";const d=new Date(ms);return (d.getMonth()+1)+"월 "+d.getDate()+"일 "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");};
    // 부표 표지: 거래마다 회의록·본문·영수증·사진 네 자리에 ● 있음 ▲ 보완 ✕ 없음 – 대상 아님을 찍는다.
    // 목록·요약 띠·범례·상세 점검표가 모두 같은 모양 문법을 쓴다.
    const ITEMS=[["minutes","회의록"],["body","본문"],["receipts","영수증"],["photos","사진"]],MARK_TEXT={ok:"있음",part:"보완",miss:"없음",na:"대상 아님"};
    const lastMarks=new Map(),SVG="http://www.w3.org/2000/svg";
    function svgUse(href,cls){const svg=document.createElementNS(SVG,"svg"),use=document.createElementNS(SVG,"use");svg.setAttribute("aria-hidden","true");if(cls)svg.setAttribute("class",cls);use.setAttribute("href",href);svg.append(use);return svg;}
    function mark(stateName,label,key){
      const m=el("span","mark "+stateName);m.title=(label?label+" ":"")+MARK_TEXT[stateName];
      m.append(svgUse("#b-"+stateName),el("span","sr",MARK_TEXT[stateName]));
      // 바뀐 표지는 두 단계로 딱 끊어 바꾼다(✕가 ●가 되는 순간이 이 화면의 대표 장면이다).
      if(key){const prev=lastMarks.get(key);if(prev&&prev!==stateName)m.classList.add("flip");lastMarks.set(key,stateName);}
      return m;
    }
    function itemStatesRaw(r,st){
      const doc=st.meeting,pdf=!doc&&!!r.minuteFile;
      return {minutes:doc||pdf?"ok":"miss",body:doc?(st.missingFields.length?"part":"ok"):pdf?"ok":"miss",receipts:st.receipts.length?"ok":"miss",photos:st.photos.length||pdf?"ok":"miss"};
    }
    // 목록 줄의 표지: 대상 아님·삭제는 줄표, 분류 전에는 표지 대신 '분류하기'(null).
    function itemStates(r,st){
      if(r.deletedAt||st.cls?.required===false)return {minutes:"na",body:"na",receipts:"na",photos:"na"};
      if(st.cls?.required==null)return null;
      return itemStatesRaw(r,st);
    }
    const purpose=(r,st)=>{
      if(st.meeting)return st.meeting.topic||"제목 없는 회의록";
      if(r.minuteFile)return "회의록 PDF 연결";
      if(st.trashed)return "회의록이 휴지통에 있음";
      const g=store.suggestExpense(r);return g.kind!=="unknown"?g.label:"용도 미정";
    };
    const industryIndexes = new Map();
    async function recoverIndustries(snapshot) {
      const missing = snapshot.rows.filter(row => row.industry == null);
      if (!missing.length) return;
      const needed = new Set(missing.flatMap(row => row.sources));
      for (const source of snapshot.sources) {
        if (source.format !== "sheet" || !needed.has(source.id)) continue;
        if (!industryIndexes.has(source.id)) {
          industryIndexes.set(source.id, F.industryIndex(source).catch(() => new Map()));
        }
        const index = await industryIndexes.get(source.id);
        for (const row of missing) {
          if (row.industry || !row.sources.includes(source.id)) continue;
          const original = index.get(row.id);
          if (original && original.merchant === row.merchant && original.date === row.date && original.amount === row.amount) {
            row.industry = original.industry;
          }
        }
      }
    }
    const cacheUrl=item=>{
      if(!(item.blob instanceof Blob))return MoarokFiles.url(item);
      if(!urls.has(item.id))urls.set(item.id,URL.createObjectURL(item.blob));return urls.get(item.id);
    };
    function button(label,fn,cls="smallbutton"){const b=el("button",cls,label);b.type="button";b.onclick=fn;return b;}
    function fileInput(accept,multiple,fn){const input=el("input");input.type="file";input.accept=accept;input.multiple=multiple;input.hidden=true;
      input.onchange=()=>{const files=Array.from(input.files);input.value="";if(files.length)void run(()=>fn(files));};return input;}
    async function run(fn){
      try{await fn();}catch(e){notify(e.name==="QuotaExceededError"?"브라우저 저장 공간이 부족합니다. 용량을 확인해 주세요.":said(e,"작업을 마치지 못했습니다. 잠시 뒤 다시 시도해 주세요."));}
    }
    async function refresh(){
      const turn=++serial;
      try{const s=await store.snapshot();if(turn!==serial)return;await recoverIndustries(s);if(turn!==serial)return;state=s;render();}
      catch(e){if(turn===serial){$("chargeList").textContent="저장소를 열지 못했습니다. 다른 모아록 탭을 닫고 다시 열어 주세요.";console.warn("[moarok] 증빙 현황",e);}}
    }
    function release(){for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();}
    function download(item,label){
      const a=el("a","fileLink",label||item.name);a.href=cacheUrl(item);a.download=item.name;a.title=item.name;return a;
    }
    function preview(item){
      const details=el("details","filePreview"),summary=el("summary","",item.name);summary.prepend(svgUse("#i-chev","sumChev"));
      details.append(summary);details.ontoggle=()=>{
        if(!details.open||details.childElementCount>1)return;
        for(const p of item.pages||[item]){const img=el("img");img.alt=item.name;img.src=cacheUrl(p);details.append(img);}
        details.append(download(item,"원본 다운로드"));
      };return details;
    }
    function dropZone(node,onFiles,onId){
      node.ondragover=e=>{e.preventDefault();node.classList.add("dragover");};
      node.ondragleave=()=>node.classList.remove("dragover");
      node.ondrop=e=>{e.preventDefault();e.stopPropagation();node.classList.remove("dragover");
        const fs=Array.from(e.dataTransfer.files),id=e.dataTransfer.getData("application/x-moarok-receipt");
        if(fs.length)void run(()=>onFiles(fs));else if(id&&onId)void run(()=>onId(id));
      };
    }
    async function receive(files,id){
      const accepted=[],errors=[],slips=[];const row=state.rows.find(r=>r.id===id);
      for(const file of files){try{
        if(await F.kind(file)==="pdf"){
          // 거래 하나에 놓은 승인전표 PDF는 그 거래와 맞는 전표만 이미지로 만든다(509장짜리도 금방 끝난다).
          const pick=id?slips=>slips.filter(x=>F.matchesCharge({receiptMatch:{date:x.date,approval:x.approval,amount:x.amount}},row)):null;
          const parsed=await F.approvalSlips(file,notify,pick);
          if(parsed.recognized){
            const matches=id?parsed.receipts.filter(f=>F.matchesCharge(f,row)):parsed.receipts;
            if(!matches.length||(id&&matches.length!==1))errors.push(file.name+" · 연결할 전표를 하나로 확인할 수 없습니다.");
            else slips.push(...matches);
            continue;
          }
        }
        accepted.push(await F.attachment(file,notify));
      }catch(e){errors.push(file.name+" · "+said(e,"읽지 못했습니다"));}}
      if(slips.length){
        const result=await store.registerMedia([],slips);
        errors.push("승인전표 "+result.addedReceipts+"건 등록 · 거래 "+result.matched+"건 새로 연결");
      }
      if(accepted.length)await store.addFiles(accepted,id);await refresh();
      if(slips.length||accepted.length)window.dispatchEvent(new Event("moarok:media"));
      notify([accepted.length?accepted.length+"개 영수증을 "+(id?"거래에 연결했습니다.":"미배정 파일함에 넣었습니다."):"",...errors].filter(Boolean).join(" "));
    }
    async function saveChange(id,fn){await store.change(id,fn);await refresh();}
    function block(title){
      const node=el("section","detailBlock");node.append(el("h3","",title));return node;
    }
    const fileTypes=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif";
    function receiptComparison(file,row){
      const panel=el("section","comparison");
      if(!file.readValues){
        const busy=reading.has(file.id),read=button(busy?"영수증 읽는 중…":"AI로 영수증 읽어 대조",()=>run(async()=>{
          if(reading.has(file.id))return;
          reading.add(file.id);read.disabled=true;read.textContent="영수증 읽는 중…";
          try{
            const {values,source}=await F.readReceipt(file,(msg,info)=>{read.textContent=msg;if(info?.fallback)notify("AI 인식을 쓰지 못해 이 기기에서 읽고 있습니다. 시간이 걸리고 정확도가 낮으니, 끝나면 인식값을 영수증 원본과 꼭 대조해 주세요.");},new AbortController().signal);
            if(source!=="ai")notify("이 기기에서 영수증을 읽었습니다. 인식값을 영수증 원본과 꼭 대조해 주세요.");
            await store.change(row.id,async(r,stores)=>{
              const rec=await store.request(stores("approvalFiles").get(file.id));if(!rec||rec.chargeId!==row.id)throw new Error("영수증 연결이 변경되었습니다.");
              rec.readValues=values;rec.readSource=source;stores("approvalFiles").put(rec);
            });
          }finally{reading.delete(file.id);await refresh();}
        }));read.disabled=busy;read.title="영수증 이미지를 AI(Claude)가 읽도록 사이트 서버를 거쳐 보냅니다. 모아록 서버에는 남기지 않습니다.";panel.append(read);return panel;
      }
      const details=el("details");details.open=true;
      const via={ai:" · AI 인식",local:" · 기기 인식(정확도 낮음)"}[file.readSource]||"";
      const sum=el("summary","","내역서와 영수증 인식값 비교"+via);sum.prepend(svgUse("#i-chev","sumChev"));details.append(sum);
      const table=el("table","compareTable"),head=el("tr");["항목","내역서","영수증 인식값","결과"].forEach(h=>head.append(el("th","",h)));const body=el("tbody");body.append(head);
      for(const [key,label] of [["date","거래일"],["merchant","가맹점"],["amount","금액"],["approval","승인번호"]]){
        const values=file.readValues[key]||[],expected=row[key],format=v=>key==="amount"&&typeof v==="number"?money(v):String(v);
        const same=values.length===1&&String(values[0]).replace(/\s/g,"")===String(expected).replace(/\s/g,"");
        const unclear=values.length!==1||expected===""||(key==="amount"&&typeof values[0]!=="number");
        const tr=el("tr");for(const v of [label,expected===""?"미기재":format(expected),values.map(format).join(" / ")||"미인식",unclear?"확인 필요":same?"일치":"표기 차이"])tr.append(el("td","",v));body.append(tr);
      }
      const again=button("다시 읽기",()=>run(async()=>{
        await store.change(row.id,async(r,stores)=>{const rec=await store.request(stores("approvalFiles").get(file.id));if(rec){delete rec.readValues;delete rec.readSource;stores("approvalFiles").put(rec);}});
        await refresh();
      }));
      table.append(body);details.append(table,again);panel.append(details);return panel;
    }
    function renderInbox(){
      const host=$("receiptInbox");host.replaceChildren();
      const input=fileInput(fileTypes,true,files=>receive(files,null));host.append(input);$("addInbox").onclick=()=>input.click();
      const area=el("div","dropHint","카드승인 영수증 파일을 여기에 놓으세요.");host.append(area);dropZone(area,fs=>receive(fs,null));
      for(const f of state.files.filter(f=>!f.chargeId&&(!f.receiptMatch||f.manualAssignment))){
        const line=el("div","inboxItem");line.draggable=true;line.ondragstart=e=>{e.dataTransfer.setData("application/x-moarok-receipt",f.id);e.dataTransfer.effectAllowed="move";};
        line.append(icon("receipt"),preview(f));
        if(selected&&filter!=="deleted")line.append(button("선택 건에 연결",()=>run(async()=>{await store.assignFile(f.id,null,selected);await refresh();})));
        host.append(line);
      }
    }
    // 다시 그려도 키보드 초점이 같은 자리로 돌아오게: 목록·상세의 조작 요소에 자리 이름(data-key)을 붙인다.
    function focusKey(){
      const a=document.activeElement;if(!a||a===document.body||!$("evidenceView").contains(a))return null;
      return a.closest("[data-key]")?.dataset.key||null;
    }
    function keyControls(host,prefix){
      [...host.querySelectorAll("button,select,input:not([type=file]),summary,a[href]")].forEach((n,i)=>{if(!n.dataset.key)n.dataset.key=prefix+i;});
    }
    function restoreFocus(key){
      if(!key||document.activeElement&&document.activeElement!==document.body&&$("evidenceView").contains(document.activeElement))return;
      const node=document.querySelector('[data-key="'+CSS.escape(key)+'"]');
      if(node&&!node.disabled)node.focus({preventScroll:true});
      else (document.querySelector("#chargeList tr.chosen .chargePick")||$("chargeList").querySelector(".chargePick"))?.focus({preventScroll:true});
    }
    // 상세의 한 항목으로 간다. PC는 상세 칸 안에서만 움직여 표가 제자리에 있고, 휴대폰은 화면을 내린다.
    function reveal(target,opened=false){
      const host=$("chargeDetail"),behavior=matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";
      if(!phone.matches&&host.contains(target)){
        // 아래쪽 칸도 제목이 상세 칸 맨 위에 오게, 모자란 만큼 끝에 빈자리를 둔다(다른 거래를 열면 사라진다).
        const space=host.querySelector(".jumpSpace")||host.appendChild(el("div","jumpSpace"));space.style.height="0px";
        const top=target.getBoundingClientRect().top-host.getBoundingClientRect().top-host.clientTop+host.scrollTop-12;
        const lack=top+host.clientHeight-host.scrollHeight;if(lack>0)space.style.height=Math.ceil(lack)+"px";
        // 방금 연 거래는 그 항목에 바로 내려놓는다 — 상세 내용이 통째로 바뀌어 미끄러질 까닭이 없고, 표지를 이어 누르는 일이 잦다.
        // 보던 거래 안에서 옮길 때('바로 가기')만 미끄러지듯 내려가 같은 문서 안이라는 것을 보여 준다.
        host.scrollTo({top:Math.max(0,top),behavior:opened?"auto":behavior});
      }
      else target.scrollIntoView({block:"start",behavior});
      target.querySelector("button:not(:disabled),select,input:not([type=file])")?.focus({preventScroll:true});
    }
    function check(stateName,label,text,target,{key,sub,thumbs}={}){
      const ok=stateName==="ok",li=el("li",ok?"isDone":"isTodo"),body=el("span","checkText");
      body.append(el("b","",label),el("span","",text));if(sub)body.append(el("small","",sub));
      li.append(mark(stateName,label,key),body);
      if(thumbs?.length){const row=el("span","thumbs");for(const t of thumbs)row.append(t);li.append(row);}
      if(!ok&&target){
        const go=button("바로 가기",()=>reveal(target),"textbutton checkGo");
        go.setAttribute("aria-label",label+" 항목으로 가기");li.append(go);
      }
      return li;
    }
    function classifyControl(row,s){
      const box=el("div","classify"),group=el("div","segmented"),cls=s.cls;
      group.setAttribute("role","group");group.setAttribute("aria-label","회의비 증빙 대상 여부");
      for(const [value,label] of [[true,"증빙 대상"],[false,"대상 아님"]]){
        const b=button(label,()=>run(async()=>{
          await store.classifyMany([row.id],value);await refresh();
          // 거르기 조건에서 빠지면 다음 거래로 넘어간다 — 분류 필요 건을 하나씩 가려 나갈 때 같은 자리의 버튼을 이어 누르면 된다.
          notify("‘"+row.merchant+"’ 거래를 "+label+"으로 정했습니다."+(selected!==row.id?" 지금 목록 조건에서 빠져 다음 거래를 보여 줍니다.":""));
        }),"segment");
        b.setAttribute("aria-pressed",String(cls.required===value));group.append(b);
      }
      const how=cls.by==="user"?"직접 정함"+(row.classifiedBy?" · "+row.classifiedBy:""):cls.by==="link"?"회의록·사진이 연결되어 증빙 대상으로 봅니다":cls.by==="guess"?cls.guess.label+" — 가맹점 이름으로 추정했습니다":"가맹점 이름만으로는 알 수 없습니다. 골라 주세요.";
      const note=el("p","hint",how);
      box.append(el("span","classifyLabel","회의비 증빙"),group,note);
      if(cls.by==="user")note.append(document.createTextNode(" "),button("자동 분류로",()=>run(async()=>{await store.classifyMany([row.id],null);await refresh();}),"textbutton"));
      return box;
    }
    function detail(row){
      const host=$("chargeDetail");host.replaceChildren();
      if(!row){host.append(el("h2","","거래별 증빙"),el("p","hint",state.rows.length?"표에서 거래를 고르면 회의록·영수증·사진을 여기서 함께 확인합니다.":"카드 사용내역서를 불러오면 거래마다 빠진 증빙이 표지로 찍혀 나옵니다."));return;}
      host.setAttribute("aria-label",row.merchant+" 거래의 증빙");
      const back=button("목록으로",()=>{const p=document.querySelector("#chargeList tr.chosen .chargePick");p?.scrollIntoView({block:"center"});p?.focus({preventScroll:true});},"textbutton backToList");
      const metaLine=()=>{const m=el("p","txMeta");m.append(el("b","",money(row.amount)),document.createTextNode(" · "+(row.date||"날짜 미기재")+" · 승인 "+(row.approval||"미기재")));return m;};
      if(row.deletedAt){
        const heading=el("h2","",row.merchant);heading.tabIndex=-1;heading.id="chargeDetailTitle";
        host.append(back,heading,metaLine(),el("p","hint","목록에서 뺀 거래입니다"+(row.deletedBy?" ("+row.deletedBy+")":"")+". 복구하면 증빙 현황에 다시 나옵니다."));
        const restore=button("이 거래 복구",()=>run(async()=>{await store.setDeleted(row.id,false);filter="all";await refresh();notify("‘"+row.merchant+"’ 거래를 복구했습니다.");}),"button outline");restore.dataset.key="restore:"+row.id;host.append(restore);return;
      }
      const s=store.status(row,state.docs,state.files),title=el("div","evTop");
      const heading=el("h2","",row.merchant);heading.tabIndex=-1;heading.id="chargeDetailTitle";
      title.append(heading,el("span","evBadge "+s.stage,s.message));host.append(back,title,metaLine());
      const classify=classifyControl(row,s);classify.dataset.block="classify";host.append(classify);
      // 블록(회의록·영수증·사진·원본)을 먼저 만들고, 그 위에 갖춘 것·빠진 것 목록을 둔다.
      const meeting=block("회의록"),receipts=block("카드승인 영수증"),photos=block("회의 사진 · 별첨 1"),src=block("카드 사용내역서 원본");
      meeting.dataset.block="minutes";receipts.dataset.block="receipts";photos.dataset.block="photos";src.dataset.block="source";
      // 점검표 옆 작은 그림: 첫 영수증과 회의 사진 두 장까지.
      const thumb=(file,cls)=>{const page=file?.pages?.[0]||file;if(!page||!(/^image\//.test(page.type||"")||page.blob instanceof Blob&&/^image\//.test(page.blob.type)))return null;const img=el("img",cls);img.alt="";img.loading="lazy";img.src=cacheUrl(page);return img;};
      if(s.cls.required!==false){
        const sheet=block("증빙 갖춤"),list=el("ul","checklist"),items=itemStatesRaw(row,s),doc=s.meeting;
        const people=doc?.people?doc.people.split(/[,，、]/).map(x=>x.trim()).filter(Boolean).length:0;
        list.append(check(items.minutes,"회의록",doc?(doc.topic||"제목 없는 회의록"):row.minuteFile?"완성한 회의록 PDF":s.trashed?"연결한 회의록이 휴지통에 있습니다":"아직 없습니다",meeting,{key:"d:"+row.id+":minutes",sub:doc?[dateText(doc.date)+(doc.time?" "+doc.time:""),people?"참석 "+people+"명":""].filter(Boolean).join(" · "):""}));
        list.append(check(items.body,"본문",doc?(s.missingFields.length?"빠짐 · "+s.missingFields.map(k=>E.FIELD_LABELS[k]).join(", "):"일시·주제·작성자·참석자·주요내용"):row.minuteFile?"PDF에 포함":"회의록을 연결하면 확인합니다",meeting,{key:"d:"+row.id+":body"}));
        list.append(check(items.receipts,"영수증",s.receipts.length?"카드 영수증 "+s.receipts.length+"장":"아직 없습니다",receipts,{key:"d:"+row.id+":receipts",thumbs:[thumb(s.receipts[0],"thumb receipt")].filter(Boolean)}));
        list.append(check(items.photos,"사진",s.photos.length?"회의 사진 "+s.photos.length+"장":row.minuteFile&&!doc?"완성한 PDF에 포함":"아직 없습니다",photos,{key:"d:"+row.id+":photos",thumbs:s.photos.slice(0,2).map(f=>thumb(f,"thumb photo")).filter(Boolean)}));
        sheet.append(list);
        const review=el("div","reviewLine");
        if(s.stage==="done"){
          review.append(el("p","hint","대조 완료"+(row.reviewedBy?" · "+row.reviewedBy:"")+(row.reviewedAt?" · "+stamp(row.reviewedAt):"")));
          review.append(button("대조 완료 취소",()=>run(()=>saveChange(row.id,r=>{r.review="";})),"button outline"));
        }else{
          const verify=button("대조 완료로 표시",()=>run(async()=>{await store.review(row.id,s.revision);await refresh();notify("‘"+row.merchant+"’ 거래를 대조 완료로 표시했습니다.");}),"button primary wide");
          verify.prepend(icon("check"));verify.disabled=!s.ready||s.cls.required!==true;
          review.append(verify,el("p","hint",s.cls.required===null?"먼저 증빙 대상인지 골라 주세요.":s.ready?"영수증의 가맹점·일자·금액과 회의록 내용을 직접 대조한 뒤 누르세요.":"위에서 빠진 것을 갖추면 대조할 수 있습니다."));
        }
        if(doc&&(doc.updatedBy||doc.updated))review.append(el("p","quiet","회의록 수정 "+[doc.updatedBy,stamp(doc.updated)].filter(Boolean).join(" · ")));
        sheet.append(review);host.append(sheet);
      }else host.append(el("p","hint offNote","대상 아님으로 분류한 거래입니다. 회의록·영수증을 갖추지 않아도 됩니다."));
      // 회의록
      const docs=state.docs.filter(d=>!d.trashedAt);
      if(s.meeting){
        const info=el("div","linkedDoc");
        info.append(el("strong","",s.meeting.topic||"제목 없는 회의록"),el("span","",[dateText(s.meeting.date),s.meeting.author&&"작성 "+s.meeting.author].filter(Boolean).join(" · ")||"날짜 미기재"));
        meeting.append(info);
        if(s.meeting.date&&s.meeting.date!==row.date)meeting.append(el("p","warn","회의일 "+dateText(s.meeting.date)+"과 카드 사용일 "+dateText(row.date)+"이 다릅니다."));
      }else if(s.trashed)meeting.append(el("p","warn","연결한 회의록 ‘"+(s.trashed.topic||"제목 없는 회의록")+"’이 휴지통에 있습니다. 보관함의 휴지통에서 되살리면 다시 연결됩니다."));
      const finder=el("input"),select=el("select");
      finder.type="search";finder.placeholder="주제·참석자·날짜로 찾기";finder.setAttribute("aria-label","연결할 회의록 찾기");select.setAttribute("aria-label","연결할 회의록");
      const fill=()=>{
        const q=finder.value.trim().toLowerCase(),match=d=>!q||((d.topic||"")+" "+(d.people||"")+" "+(d.date||"")+" "+dateText(d.date)).toLowerCase().includes(q);
        select.replaceChildren(new Option(s.meeting?"다른 회의록으로 바꾸기":"보관함에서 고르기",""));
        const byDate=(a,b)=>(b.date||"").localeCompare(a.date||"")||b.updated-a.updated;
        const same=docs.filter(d=>d.date===row.date&&match(d)).sort(byDate),rest=docs.filter(d=>d.date!==row.date&&match(d)).sort(byDate);
        for(const [label,list] of [["같은 날 회의록",same],["다른 회의록",rest]]){
          if(!list.length)continue;const g=document.createElement("optgroup");g.label=label;
          for(const d of list)g.append(new Option((d.topic||"제목 없는 회의록")+" · "+(d.date||"날짜 미기재"),d.id));
          select.append(g);
        }
        select.value=[...select.options].some(o=>o.value===s.meeting?.id)?s.meeting.id:"";
      };
      fill();finder.oninput=fill;
      select.onchange=()=>run(async()=>{
        const id=select.value;if(!id||id===s.meeting?.id)return;
        if(row.minuteFile&&!await confirmChange("회의록을 바꿀까요?","붙여 둔 회의록 PDF 대신 고른 보관함 문서를 연결합니다.","바꾸기")){render();return;}
        await saveChange(row.id,async(r,stores)=>{
          const d=await store.request(stores("documents").get(id));
          if(!d||d.trashedAt)throw new Error("문서가 삭제되었습니다.");
          r.meetingId=id;r.legacyIds=[];r.minuteFile=null;r.review="";
        });
      });
      const picker=el("div","docPicker");picker.append(finder,select);meeting.append(picker);
      const actions=el("div","rowActions");
      if(s.meeting){
        actions.append(button("회의록 열기",()=>openRecord(s.meeting.id)));
        actions.append(button("연결 해제",()=>run(async()=>{
          if(!await confirmChange("회의록 연결을 풀까요?","‘"+(s.meeting.topic||"제목 없는 회의록")+"’과 이 거래의 연결만 풉니다. 회의록은 보관함에 그대로 남습니다.","연결 풀기"))return;
          await saveChange(row.id,r=>{r.meetingId="";r.legacyIds=[];r.review="";});
        })));
      }else if(row.minuteFile){
        meeting.append(preview(row.minuteFile));actions.append(button("연결 해제",()=>run(()=>saveChange(row.id,r=>{r.minuteFile=null;r.review="";}))));
      }else actions.append(button("이 건의 회의록 작성",()=>startMeeting(row),"button primary"));
      const external=fileInput(".pdf",false,async([file])=>{
        if(await F.kind(file)!=="pdf")throw new Error("완성한 회의록 PDF를 골라 주세요.");
        if((s.meeting||row.minuteFile)&&!await confirmChange("회의록을 바꿀까요?","이 거래에 연결된 회의록을 고른 PDF로 바꿉니다.","바꾸기"))return;
        const att=await F.attachment(file,notify);await saveChange(row.id,r=>{r.meetingId="";r.legacyIds=[];r.minuteFile=att;r.review="";});
      });
      actions.append(external,button("완성된 PDF 연결",()=>external.click()));meeting.append(actions);host.append(meeting);
      // 카드승인 영수증
      const input=fileInput(fileTypes,true,fs=>receive(fs,row.id)),zone=button("파일 또는 미배정 영수증을 여기에 놓으세요",()=>input.click(),"uploadArea evidenceDrop");
      zone.append(el("small","","PDF, JPG, PNG, WebP, HEIC · 눌러서 고르기"));receipts.append(input,zone);
      dropZone(zone,fs=>receive(fs,row.id),async id=>{await store.assignFile(id,null,row.id);await refresh();});
      for(const file of store.filesFor(row,state.files)){
        const wrap=el("div","inboxItem");wrap.append(preview(file),button("파일함으로",()=>run(async()=>{await store.assignFile(file.id,row.id,null);await refresh();})));receipts.append(wrap,receiptComparison(file,row));
      }
      if(s.meeting?.receipts.length){
        const group=el("fieldset","legacyReceipts");group.append(el("legend","","기존 별첨 2에서 이 건의 영수증 고르기"));
        for(const f of s.meeting.receipts){
          const lab=el("label"),check=el("input");check.type="checkbox";check.checked=row.legacyIds?.includes(f.id)||false;
          check.onchange=()=>run(()=>saveChange(row.id,r=>{r.legacyIds=[...new Set([...(r.legacyIds||[]).filter(x=>x!==f.id),...(check.checked?[f.id]:[])])];r.review="";}));lab.append(check,document.createTextNode(f.name));group.append(lab,preview(f));
        }receipts.append(group);
      }
      host.append(receipts);
      // 회의 사진
      const photoInput=fileInput("image/jpeg,image/png,image/webp,.heic,.heif",true,async files=>{
        const accepted=[];
        for(const f of files){const k=await F.kind(f);if(k!=="image"&&k!=="convertible")throw new Error("회의 사진은 JPG, PNG, WebP 또는 아이폰 HEIC 사진을 골라 주세요.");accepted.push(await F.attachment(f));}
        await saveChange(row.id,r=>{r.meetingPhotos=[...(r.meetingPhotos||[]),...accepted];});
      });
      photos.append(photoInput,button("회의 사진 추가",()=>photoInput.click()));
      if(s.meeting?.photos?.length)photos.append(el("p","hint","회의록에 붙은 사진 "+s.meeting.photos.length+"장이 함께 별첨됩니다."));
      for(const file of row.meetingPhotos||[]){
        const line=el("div","inboxItem");line.append(preview(file),button("제거",()=>run(()=>saveChange(row.id,r=>{r.meetingPhotos=r.meetingPhotos.filter(f=>f.id!==file.id);}))));
        photos.append(line);
      }
      host.append(photos);
      // 카드 사용내역서 원본
      const srcRow=el("div","sourceRow");
      for(const id of row.sources){const source=state.sources.find(x=>x.id===id);if(source)srcRow.append(download(source));}
      const attach=fileInput(fileTypes,false,async([file])=>{
        if(await F.kind(file)==="other")throw new Error("PDF 또는 이미지 원본을 골라 주세요.");
        const source={id:await F.digest(file),name:file.name,blob:file};
        await saveChange(row.id,(r,stores)=>{stores("statements").put(source);r.sources=[...new Set([...r.sources,source.id])];});notify("원본을 연결했습니다.");
      });
      srcRow.append(attach,button("스캔 원본 추가",()=>attach.click()));src.append(srcRow);host.append(src);
      const remove=button("이 거래를 목록에서 빼기",()=>run(async()=>{
        if(!await leavePane())return;
        await store.setDeleted(row.id,true);picked.delete(row.id);await refresh();
        notify("‘"+row.merchant+"’ "+dateText(row.date)+" 거래를 목록에서 뺐습니다.",{action:"되돌리기",run:async()=>{await store.setDeleted(row.id,false);await refresh();notify("거래를 되돌렸습니다.");}});
      }),"textbutton removeCharge");
      remove.dataset.key="del:"+row.id;host.append(remove);
    }
    const CHIPS=[["all","전체"],["missing","보완 필요"],["ready","대조 대기"],["done","대조 완료"],["unclassified","분류 필요"],["off","대상 아님"],["deleted","삭제한 거래"]];
    function syncSelectAll(){
      const box=$("chargeList").querySelector(".rowSelectAll");if(!box)return;
      const ids=lastVisible.filter(x=>!x.r.deletedAt).map(x=>x.r.id),on=ids.filter(id=>picked.has(id)).length;
      box.checked=!!ids.length&&on===ids.length;box.indeterminate=on>0&&on<ids.length;
    }
    function renderBulk(){
      const bar=$("bulkBar");
      bar.replaceChildren();syncSelectAll();
      if(filter==="deleted"||!picked.size){bar.hidden=true;return;}
      bar.hidden=false;
      bar.append(el("strong","bulkCount",picked.size.toLocaleString("ko-KR")+"건 고름"));
      const apply=(value,done)=>button(value===true?"증빙 대상으로":value===false?"대상 아님으로":"자동 분류로",()=>run(async()=>{
        const n=await store.classifyMany([...picked],value);picked.clear();await refresh();notify(n+"건을 "+done+".");
      }),"smallbutton");
      bar.append(apply(true,"증빙 대상으로 정했습니다"),apply(false,"대상 아님으로 정했습니다"),apply(null,"자동 분류로 되돌렸습니다"),
        button("고르기 해제",()=>{picked.clear();for(const c of $("chargeList").querySelectorAll(".rowSelect"))c.checked=false;renderBulk();$("chargeList").querySelector(".rowSelectAll")?.focus();},"textbutton"));
      keyControls(bar,"bulk:");
    }
    const monthLabel=m=>(+m.slice(0,4))+"년 "+(+m.slice(5,7))+"월";
    function renderPeriods(){
      const sel=$("chargePeriod"),months=[...new Set(state.rows.filter(r=>!r.deletedAt&&/^\d{4}-\d{2}/.test(r.date||"")).map(r=>r.date.slice(0,7)))].sort().reverse();
      if(period&&!months.includes(period))period="";
      allMonths=[...months].reverse();
      const key=months.join(",");
      if(key!==periodKeys){
        periodKeys=key;
        const first=months.at(-1),last=months[0];
        const range=!months.length?"":months.length===1?monthLabel(last):first.slice(0,4)===last.slice(0,4)?monthLabel(first)+"–"+(+last.slice(5,7))+"월":monthLabel(first)+" – "+monthLabel(last);
        sel.replaceChildren(new Option(range?"전체 기간 · "+range:"전체 기간",""),...months.map(m=>new Option(monthLabel(m),m)));
      }
      sel.value=period;sel.disabled=months.length<2&&!period;
    }
    // 띠: 요약 문장 + 열쇠(거래 수·범례) + 수심도(sounding.js) — 고른 기간의 증빙 대상 거래를 거래일 자리에 부표 하나씩 찍고,
    // 부표를 누르면 그 거래가 열린다. 거래가 수백 건이어도 자르지 않는다. 수심도 요소는 한 번 만들어 계속 쓴다
    // (다시 만들면 바뀐 부표만 자리 잡는 움직임과 키보드로 짚던 자리를 잃는다).
    let chart=null;
    function bandKey(){
      const buoys=$("evidenceBuoys");
      if(!chart){chart=createSoundingChart({onOpen:id=>void choose(id,null,true)});buoys.replaceChildren(el("div","buoyKey"),chart.root);}
      const key=buoys.querySelector(".buoyKey");key.replaceChildren();return key;
    }
    const monthEnd=m=>new Date(Date.UTC(+m.slice(0,4),+m.slice(5,7),0)).toISOString().slice(0,10);
    function legendList(items){
      const legend=el("ul","legend");
      for(const [k,label] of [["ok","있음"],["part","보완"],["miss","없음"],["na","대상 아님"]]){
        const li=el("li");li.append(svgUse("#b-"+k,"bm"),document.createTextNode(label));
        if(items&&k!=="na")li.append(" ",el("b","",items[k].toLocaleString("ko-KR")));legend.append(li);
      }
      return legend;
    }
    function renderBand(rowCount,counts,total,units){
      const sum=$("evidenceSummary"),key=bandKey();sum.replaceChildren();
      if(!rowCount){
        sum.append(state.rows.length?"고른 기간에 거래가 없습니다.":"카드 사용내역서를 불러오면 거래마다 회의록·본문·영수증·사진을 표지로 찍어, 빠진 증빙부터 보여 줍니다.");
        // 처음 온 사람도 표지를 바로 읽도록 범례는 거래가 없을 때도 둔다
        key.append(legendList(null));chart.hide();return;
      }
      const n=v=>v.toLocaleString("ko-KR"),part=(label,v,cls,unit="")=>{const item=el("span","item");item.append(label+" ",el("b",cls||"",n(v)),unit);return [item];};
      const dot=()=>el("span","sep","·");
      // 고른 기간의 증빙 대상을 모두 대조했으면 일감 목록 대신 끝났다고 한 줄로 말한다 — 부표가 모두 초록으로 켜진 순간(분류할 거래가 남으면 아직 아니다).
      if(counts.required&&counts.done===counts.required&&!counts.unclassified){
        const line=el("span","done");line.append(svgUse("#b-ok","doneMark"),el("b","",(period?monthLabel(period):"전체 기간")+" 증빙 대상 "+n(counts.required)+"건을 모두 대조했습니다."));
        sum.append(line,dot(),...part("합계",total,"","원"));
      }
      else sum.append(...part("증빙 대상",counts.required,"","건"),dot(),...part("대조 완료",counts.done,counts.done?"ok":""),dot(),...part("대조 대기",counts.ready),dot(),
        ...part("보완 필요",counts.missing,counts.missing?"miss":""),dot(),...part("분류 필요",counts.unclassified),dot(),...part("합계",total,"","원"));
      const first=period||allMonths[0],last=period||allMonths.at(-1);
      if(!units.length||!first){key.append(legendList(null));chart.hide();return;}
      // 범례 숫자는 거래 수다 — 네 칸이 모두 있으면 있음, 보완할 칸이 있으면 보완, 없는 칸이 하나라도 있으면 없음(수심도 부표와 같다).
      // 모두 더하면 요약 문장의 '증빙 대상 N건'이 되므로 거래 수를 따로 적지 않는다.
      const by={ok:0,part:0,miss:0};for(const u of units)by[u.state]++;
      key.append(legendList(by));
      chart.root.setAttribute("aria-label","거래일별 증빙: 증빙 대상 거래 "+n(units.length)+"건 — 네 칸이 모두 있는 거래 "+n(by.ok)+"건, 보완할 칸이 있는 거래 "+n(by.part)+"건, 없는 칸이 있는 거래 "+n(by.miss)+"건. 좌우 화살표로 날짜를, 위아래 화살표로 같은 날짜 묶음 안의 거래를 옮기고 Enter로 엽니다.");
      chart.update({units,start:first+"-01",end:monthEnd(last)});
    }
    function renderChips(counts){
      const host=$("chargeChips");host.replaceChildren();
      for(const [key,label] of CHIPS){
        const count=counts[key]||0;if(key==="deleted"&&!count&&filter!=="deleted")continue;
        const on=filter===key;
        const chip=button("",()=>run(async()=>{if(!await leavePane())return;filter=on&&key!=="all"?"all":key;page=0;picked.clear();render();}),"chip");
        chip.setAttribute("aria-pressed",String(on));chip.dataset.key="chip:"+key;chip.dataset.filter=key;
        chip.title=on&&key!=="all"?"다시 누르면 전체 거래를 봅니다":label+" 거래만 보기";
        chip.append(label+" ",el("b",key==="missing"&&count?"miss":key==="done"&&count?"ok":"",count.toLocaleString("ko-KR")));
        host.append(chip);
      }
    }
    async function choose(id,item=null,fromChart=false){
      if(id!==selected&&!await leavePane())return;
      // 수심도에서 고른 거래는 표에서도 보이게 그 쪽으로 넘긴다(칩·검색에 가려져 있으면 풀어 준다)
      selected=id;revealDetail=!item;jumpTo=item;pageTo=fromChart?id:"";render();
    }
    function chargeTable(visible,maxAmount,multiYear){
      const table=el("table","chargeTable"),head=el("thead"),hr=el("tr"),body=el("tbody");
      table.append(el("caption","sr","카드 사용 건 — 표지 ● 있음, ▲ 보완, ✕ 없음, – 대상 아님"));
      const th=(text,cls)=>{const h=el("th",cls||"",text);h.scope="col";return h;};
      const selHead=th("","selCol"),ids=visible.filter(x=>!x.r.deletedAt).map(x=>x.r.id);
      if(ids.length){
        const all=el("input");all.type="checkbox";all.className="rowSelectAll";all.dataset.key="bulk:all";all.setAttribute("aria-label","이 쪽 "+ids.length+"건 모두 고르기");
        all.onchange=()=>{for(const id of ids){if(all.checked)picked.add(id);else picked.delete(id);}for(const c of $("chargeList").querySelectorAll(".rowSelect"))c.checked=picked.has(c.dataset.id);renderBulk();};
        selHead.append(all);
      }else selHead.append(el("span","sr","고르기"));
      hr.append(selHead,th("거래일","date"),th("가맹점 · 회의 목적","nm"),th("금액(원)","num"),...ITEMS.map(([,l])=>th(l,"mkCol")),th("상태","state"));
      head.append(hr);table.append(head,body);
      for(const {r,st} of visible){
        const tr=el("tr",r.id===selected?"chosen":"");tr.dataset.id=r.id;
        const selCell=el("td","selCol");
        if(!r.deletedAt){
          const sel=el("input");sel.type="checkbox";sel.className="rowSelect";sel.dataset.id=r.id;sel.dataset.key="sel:"+r.id;sel.checked=picked.has(r.id);
          sel.setAttribute("aria-label",r.merchant+" "+dateText(r.date)+" "+money(r.amount)+" 고르기");
          sel.onchange=()=>{if(sel.checked)picked.add(r.id);else picked.delete(r.id);renderBulk();};
          selCell.append(sel);
        }
        const date=el("td","date",multiYear?(r.date||"").slice(2):(r.date||"").slice(5));date.title=dateText(r.date);
        const nm=el("td","nm"),pick=button("",()=>choose(r.id),"chargePick");
        pick.dataset.key="pick:"+r.id;pick.setAttribute("aria-controls","chargeDetail");
        if(r.id===selected)pick.setAttribute("aria-current","true");
        pick.append(el("b","",r.merchant),el("span","purpose",purpose(r,st)),el("span","sr",", "+dateText(r.date)+", "+money(r.amount)+", "+st.message));
        nm.append(pick);
        const amount=el("td","num",(Number(r.amount)||0).toLocaleString("ko-KR")),bar=el("i","amountBar");
        bar.style.setProperty("--w",String(Math.max(0,Math.min(1,(Number(r.amount)||0)/maxAmount))));amount.append(bar);
        tr.append(selCell,date,nm,amount);
        const marks=itemStates(r,st);
        if(marks)for(const [k,l] of ITEMS){const c=el("td","mk");c.dataset.item=k;c.append(mark(marks[k],l,r.id+":"+k));tr.append(c);}
        else{
          const c=el("td","classifyCell");c.colSpan=4;
          const b=button("분류하기",()=>choose(r.id,"classify"),"miniButton");b.dataset.key="cls:"+r.id;b.setAttribute("aria-label",r.merchant+" "+dateText(r.date)+" 거래를 증빙 대상인지 분류하기");
          c.append(b);tr.append(c);
        }
        const stateCell=el("td","state "+st.stage);stateCell.append(el("span","",st.message));
        if(r.id===selected&&!r.deletedAt)stateCell.append(svgUse("#i-chev","go"));
        tr.append(stateCell);
        // 줄 어디를 눌러도 그 거래를 연다. 표지 칸을 누르면 상세의 그 항목으로 바로 간다.
        tr.addEventListener("click",e=>{if(e.target.closest("button,input,a,label"))return;const cell=e.target.closest("td[data-item]");void choose(r.id,cell?cell.dataset.item:null);});
        body.append(tr);
      }
      return table;
    }
    function render(){
      const focus=focusKey();
      release();renderPeriods();
      const inPeriod=r=>!period||(r.date||"").startsWith(period);
      const counts={all:0,required:0,unclassified:0,missing:0,ready:0,done:0,off:0,deleted:0},units=[];let total=0;
      const rows=[];
      for(const r of state.rows){
        if(!inPeriod(r))continue;
        if(r.deletedAt){counts.deleted++;rows.push({r,st:{stage:"deleted",message:"삭제됨",cls:{}}});continue;}
        const st=store.status(r,state.docs,state.files);counts.all++;counts[st.stage]++;
        if(st.cls.required===true){
          counts.required++;total+=Number(r.amount)||0;
          // 수심도 부표 하나 = 거래 하나: 네 칸 중 가장 나쁜 표지(없음 > 보완 > 있음)
          const m=Object.values(itemStatesRaw(r,st));
          if(/^\d{4}-\d{2}-\d{2}/.test(r.date||""))units.push({id:r.id,date:r.date,state:m.includes("miss")?"miss":m.includes("part")?"part":"ok",text:dateText(r.date)+" "+r.merchant+" · "+money(r.amount)+" · "+st.message});
        }
        rows.push({r,st});
      }
      if(filter==="deleted"&&!counts.deleted)filter="all";
      const hay=x=>(x.r.merchant+" "+x.r.approval+" "+x.r.date+" "+dateText(x.r.date)+" "+x.r.amount).toLowerCase();
      const want=({r,st})=>filter==="deleted"?!!r.deletedAt:!r.deletedAt&&(filter==="all"||(filter==="required"?st.cls?.required===true:st.stage===filter));
      if(pageTo){const t=rows.find(x=>x.r.id===pageTo);if(t&&(!want(t)||!hay(t).includes($("chargeSearch").value.trim().toLowerCase()))){filter="all";$("chargeSearch").value="";}}
      renderBand(rows.length,counts,total,units);renderChips(counts);keyControls($("chargeChips"),"chip:");
      $("chargeDetail").closest(".evLayout").classList.toggle("noCharges",!state.rows.length);
      const query=$("chargeSearch").value.trim().toLowerCase();
      const matches=rows.filter(x=>want(x)&&hay(x).includes(query)).sort((a,b)=>b.r.date.localeCompare(a.r.date)||a.r.merchant.localeCompare(b.r.merchant));
      if(pageTo){const i=matches.findIndex(x=>x.r.id===pageTo);if(i>=0)page=Math.floor(i/listSize);pageTo="";}
      page=Math.max(0,Math.min(page,Math.ceil(matches.length/listSize)-1));
      const visible=matches.slice(page*listSize,(page+1)*listSize);lastVisible=visible;
      // 회의록 패널이 열려 있으면 그 패널의 거래를 계속 고른 상태로 둔다(검색·필터로 목록이 바뀌어도).
      if(!paneOpen()&&!visible.some(x=>x.r.id===selected))selected=visible[0]?.r.id||"";
      chart?.select(selected);
      const live=rows.filter(x=>!x.r.deletedAt),maxAmount=Math.max(1,...live.map(x=>Number(x.r.amount)||0));
      const multiYear=new Set(live.map(x=>(x.r.date||"").slice(0,4))).size>1;
      const list=$("chargeList");list.replaceChildren();
      if(!matches.length){
        const empty=el("div","empty");
        if(state.rows.length)empty.append(el("p","","조건에 맞는 거래가 없습니다."),button("전체 거래 보기",()=>{filter="all";period="";$("chargeSearch").value="";page=0;render();},"smallbutton"));
        else empty.append(el("p","","아직 불러온 거래가 없습니다. 카드사에서 받은 사용내역서(엑셀·CSV·PDF)나 하나카드 승인전표 PDF를 위의 ‘카드 사용내역서 불러오기’로 불러오세요."));
        list.append(empty);
      }else list.append(chargeTable(visible,maxAmount,multiYear));
      const pager=$("chargePager");pager.replaceChildren();
      if(matches.length>listSize){const back=button("이전",()=>{page--;render();}),next=button("다음",()=>{page++;render();});back.dataset.key="pager:back";next.dataset.key="pager:next";back.disabled=!page;next.disabled=(page+1)*listSize>=matches.length;pager.append(back,el("span","",(page+1)+" / "+Math.ceil(matches.length/listSize)+" 쪽 · "+matches.length.toLocaleString("ko-KR")+"건"),next);}
      renderBulk();
      detail(state.rows.find(r=>r.id===selected));keyControls($("chargeDetail"),"d:");
      // 다른 거래를 열면 상세를 맨 위부터 보여 준다(같은 거래를 다시 그릴 때는 읽던 자리를 지킨다).
      const opened=shownDetail!==selected;
      if(opened){$("chargeDetail").scrollTop=0;shownDetail=selected;}
      renderInbox();keyControls($("receiptInbox"),"i:");
      restoreFocus(focus);
      if(jumpTo&&selected){
        const target=$("chargeDetail").querySelector('[data-block="'+(jumpTo==="body"?"minutes":jumpTo)+'"]');
        if(target)reveal(target,opened);
      }
      // 휴대폰은 거래를 고르면 상세로 내려가 바로 읽게 한다.
      else if(revealDetail&&phone.matches&&selected){const h=$("chargeDetailTitle");h?.scrollIntoView({block:"start"});h?.focus({preventScroll:true});}
      revealDetail=false;jumpTo=null;
    }
    // 목록에서 ↑·↓·Home·End로 거래를 옮겨 다닌다.
    $("chargeList").addEventListener("keydown",e=>{
      if(!e.target.matches?.(".chargePick")||!["ArrowDown","ArrowUp","Home","End"].includes(e.key))return;
      const picks=[...$("chargeList").querySelectorAll(".chargePick")],i=picks.indexOf(e.target);
      const next=e.key==="Home"?picks[0]:e.key==="End"?picks.at(-1):picks[i+(e.key==="ArrowDown"?1:-1)];
      if(next){e.preventDefault();next.focus();}
    });
    const openImport=createStatementImport({el,store,notify,refresh});
    $("importStatement").onclick=()=>$("statementFile").click();
    $("statementFile").onchange=e=>{const file=e.target.files[0];e.target.value="";if(file)void openImport(file);};
    $("chargeSearch").oninput=()=>{page=0;picked.clear();render();};
    $("chargePeriod").onchange=()=>run(async()=>{if(!await leavePane()){$("chargePeriod").value=period;return;}period=$("chargePeriod").value;page=0;picked.clear();render();});
    return {refresh,release,linkedAssets:store.linkedAssets,registerMedia:store.registerMedia,mediaCounts:store.mediaCounts,photosOn:store.photosOn};
  };
})();
