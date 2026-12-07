(() => {
  "use strict";
  const expenseRules = [
    {
      kind: "travel", label: "여비 추정",
      match: /여기어때|야놀자|코레일|한국철도공사|에스알티|고속버스|시외버스|대한항공|아시아나항공|제주항공|진에어|호텔|모텔|게스트하우스|렌터카|렌트카|택시/,
    },
    {
      kind: "supplies", label: "소모품비 추정",
      match: /네이버파이[낸넨]셜|naverfinancial|네이버쇼핑|오피스디포|오피스넥스|알파문구|다이소|문구|사무용품|사무기기소모품|프린터토너/,
    },
    {
      kind: "meeting", label: "회의비 추정",
      match: /한동대(?:학교)?(?:소비자생활협동조합|복지회)|식당|음식점|구내식당|한식당|분식|국밥|국수|칼국수|초밥|갈비|삼겹살|김밥|도시락|스타벅스|투썸플레이스|이디야|빽다방|메가(?:엠지씨)?커피|버거킹|맥도날드|베이커리|커피|카페(?!24)/,
    },
  ];
  const unclearExpense = {kind: "unknown", label: "확인 필요", description: "가맹점명만으로 비용 명목을 구분하기 어렵습니다."};

  function suggestExpense({merchant, industry}) {
    const descriptor = String(merchant || "").normalize("NFKC").toLowerCase();
    if (/(?:^|[^a-z0-9])facebk\s*\*/.test(descriptor)) {
      return {kind: "advertising", label: "해외 홍보비", description: "페이스북·인스타그램 광고 결제"};
    }
    const name = descriptor.replace(/[^가-힣a-z0-9]/g, "");
    const sector = String(industry || "").normalize("NFKC").replace(/\s+/g,"");
    if (/(?:철도|열차|ktx|srt)(?:왕복|편도)?승차권/.test(name)) {
      return {kind: "travel", label: "여비", description: "철도승차권 결제"};
    }
    if (/(?:지에스|gs)25(?!\d)|쿠팡|coupang/.test(name)) {
      return {kind: "supplies", label: "소모품비", description: "가맹점별 지정 명목"};
    }
    if (/^(?:철도|철도승차권)$/.test(sector)) {
      return {kind: "travel", label: "여비", description: "카드 내역서 업종 · " + industry};
    }
    if (/^(?:일반음식점(?:업)?|(?:한식|중식|일식|서양식)전문점)$/.test(sector)) {
      return {kind: "meeting", label: "회의비 추정", description: "카드 내역서 업종 · " + industry};
    }
    const matches = expenseRules.filter(rule => rule.match.test(name));
    return matches.length === 1 ? matches[0] : unclearExpense;
  }

  window.createEvidenceDashboard=({db,el,icon,notify,openRecord,startMeeting,confirmChange,leavePane=async()=>true,paneOpen=()=>false})=>{
    const $=id=>document.getElementById(id),store=createEvidenceStore(db),F=EvidenceFiles;
    let state={rows:[],docs:[],files:[],sources:[]},selected="",page=0,serial=0;
    const urls=new Map(),reading=new Set(),money=n=>Number(n).toLocaleString("ko-KR")+"원",listSize=15;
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
      try{await fn();}catch(e){notify(e.name==="QuotaExceededError"?"브라우저 저장 공간이 부족합니다. 용량을 확인해 주세요.":e.message||"작업을 마치지 못했습니다.");}
    }
    async function refresh(){
      const turn=++serial;
      try{const s=await store.snapshot();if(turn!==serial)return;await recoverIndustries(s);if(turn!==serial)return;state=s;render();}
      catch(e){if(turn===serial){$("chargeList").textContent="저장소를 열지 못했습니다. 다른 모아록 탭을 닫고 다시 열어 주세요.";notify(e.message);}}
    }
    function release(){for(const url of urls.values())URL.revokeObjectURL(url);urls.clear();}
    function download(item,label){
      const a=el("a","fileLink",label||item.name);a.href=cacheUrl(item);a.download=item.name;a.title=item.name;return a;
    }
    function preview(item){
      const details=el("details","filePreview"),summary=el("summary","",item.name);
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
      }catch(e){errors.push(file.name+" · "+e.message);}}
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
            const {values,source}=await F.readReceipt(file,msg=>{read.textContent=msg;},new AbortController().signal);
            if(source!=="ai")notify("AI 인식을 쓰지 못해 이 기기에서 읽었습니다. 인식값을 영수증 원본과 꼭 대조해 주세요.");
            await store.change(row.id,async(r,stores)=>{
              const rec=await store.request(stores("approvalFiles").get(file.id));if(!rec||rec.chargeId!==row.id)throw new Error("영수증 연결이 변경되었습니다.");
              rec.readValues=values;rec.readSource=source;stores("approvalFiles").put(rec);
            });
          }finally{reading.delete(file.id);await refresh();}
        }));read.disabled=busy;read.title="영수증 이미지를 AI(Claude)가 읽도록 사이트 서버를 거쳐 보냅니다. 모아록 서버에는 남기지 않습니다.";panel.append(read);return panel;
      }
      const details=el("details");details.open=true;
      const via={ai:" · AI 인식",local:" · 기기 인식(정확도 낮음)"}[file.readSource]||"";
      details.append(el("summary","","내역서와 영수증 인식값 비교"+via));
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
        if(selected&&$("chargeFilter").value!=="deleted")line.append(button("선택 건에 연결",()=>run(async()=>{await store.assignFile(f.id,null,selected);await refresh();})));
        host.append(line);
      }
    }
    function detail(row){
      const host=$("chargeDetail");host.replaceChildren();
      if(!row){host.append(el("h2","","거래별 증빙"),el("p","hint","사용 건을 선택하면 회의록과 카드승인 영수증을 함께 확인할 수 있습니다."));return;}
      if(row.deletedAt){
        host.append(el("h2","",row.merchant),el("p","hint",row.date+" · "+money(row.amount)+" · 승인번호 "+(row.approval||"미기재")),el("p","hint","거래 행의 복구 버튼을 누르면 증빙 현황에 다시 표시됩니다."));return;
      }
      const s=store.status(row,state.docs,state.files),title=el("div","evTop");
      title.append(el("h2","",row.merchant),el("span","evBadge "+s.stage,s.message));host.append(title);
      const meta=el("div","txMeta");meta.append(el("strong","",money(row.amount)),el("span","",row.date),el("span","","승인번호 "+(row.approval||"미기재")));host.append(meta);
      const src=block("카드 사용내역서 원본");
      for(const id of row.sources){const source=state.sources.find(x=>x.id===id);if(source)src.append(download(source));}
      const attach=fileInput(fileTypes,false,async([file])=>{
        if(await F.kind(file)==="other")throw new Error("PDF 또는 이미지 원본을 선택해 주세요.");
        const source={id:await F.digest(file),name:file.name,blob:file};
        await saveChange(row.id,(r,stores)=>{stores("statements").put(source);r.sources=[...new Set([...r.sources,source.id])];});notify("원본을 연결했습니다.");
      });
      src.append(attach,button("스캔 원본 추가",()=>attach.click()));host.append(src);
      const meeting=block("회의록");
      const select=el("select");select.setAttribute("aria-label","연결할 회의록");select.add(new Option("보관함에서 선택",""));
      for(const d of [...state.docs].sort((a,b)=>b.updated-a.updated))select.add(new Option((d.topic||"제목 없는 회의록")+" · "+(d.date||"날짜 미기재"),d.id));
      select.value=s.meeting?.id||"";
      select.onchange=()=>run(async()=>{
        const id=select.value;
        if(id&&row.minuteFile&&!await confirmChange("회의록을 교체할까요?","첨부한 회의록 대신 선택한 보관함 문서를 연결합니다.","교체")){render();return;}
        await saveChange(row.id,async(r,stores)=>{
          if(id&&!await store.request(stores("documents").get(id)))throw new Error("문서가 삭제되었습니다.");
          r.meetingId=id;r.legacyIds=[];r.minuteFile=null;r.review="";
        });
      });
      meeting.append(select);
      const actions=el("div","rowActions");
      if(s.meeting){
        actions.append(button("연결 회의록 열기",()=>openRecord(s.meeting.id)));
        if(s.meeting.date&&s.meeting.date!==row.date)meeting.append(el("p","warn","회의일 "+s.meeting.date+"과 카드 사용일 "+row.date+"이 다릅니다."));
        if(s.missingFields.length){const fields={date:"회의일",topic:"주제",people:"참석자",summary:"주요내용"};meeting.append(el("p","warn","본문 보완 · "+s.missingFields.map(k=>fields[k]).join(", ")));}
      }else if(row.minuteFile){
        meeting.append(preview(row.minuteFile));actions.append(button("연결 해제",()=>run(()=>saveChange(row.id,r=>{r.minuteFile=null;r.review="";}))));
      }else actions.append(button("이 건의 회의록 작성",()=>startMeeting(row)));
      const external=fileInput(".pdf",false,async([file])=>{
        if(await F.kind(file)!=="pdf")throw new Error("완성한 회의록 PDF를 선택해 주세요.");
        if((row.meetingId||row.minuteFile)&&!await confirmChange("회의록을 교체할까요?","이 거래에 연결된 회의록을 선택한 PDF로 바꿉니다.","교체"))return;
        const att=await F.attachment(file,notify);await saveChange(row.id,r=>{r.meetingId="";r.legacyIds=[];r.minuteFile=att;r.review="";});
      });
      actions.append(external,button("완성된 PDF 연결",()=>external.click()));meeting.append(actions);host.append(meeting);
      const receipts=block("카드승인 영수증");
      const input=fileInput(fileTypes,true,fs=>receive(fs,row.id)),zone=button("파일 또는 미배정 영수증을 여기에 놓으세요",()=>input.click(),"uploadArea evidenceDrop");
      zone.append(el("small","","PDF, JPG, PNG, WebP, HEIC · 클릭해서 선택"));receipts.append(input,zone);
      dropZone(zone,fs=>receive(fs,row.id),async id=>{await store.assignFile(id,null,row.id);await refresh();});
      for(const file of store.filesFor(row,state.files)){
        const wrap=el("div","inboxItem");wrap.append(preview(file),button("파일함으로",()=>run(async()=>{await store.assignFile(file.id,row.id,null);await refresh();})));receipts.append(wrap,receiptComparison(file,row));
      }
      if(s.meeting?.receipts.length){
        const group=el("fieldset","legacyReceipts");group.append(el("legend","","기존 별첨 2에서 이 건의 영수증 선택"));
        for(const f of s.meeting.receipts){
          const lab=el("label"),check=el("input");check.type="checkbox";check.checked=row.legacyIds?.includes(f.id)||false;
          check.onchange=()=>run(()=>saveChange(row.id,r=>{r.legacyIds=[...new Set([...(r.legacyIds||[]).filter(x=>x!==f.id),...(check.checked?[f.id]:[])])];r.review="";}));lab.append(check,document.createTextNode(f.name));group.append(lab,preview(f));
        }receipts.append(group);
      }
      host.append(receipts);
      const photos=block("회의 사진 · 별첨 1");
      const photoInput=fileInput("image/jpeg,image/png,image/webp,.heic,.heif",true,async files=>{
        const accepted=[];
        for(const f of files){const k=await F.kind(f);if(k!=="image"&&k!=="convertible")throw new Error("회의 사진은 JPG, PNG, WebP 또는 아이폰 HEIC 사진을 선택하세요.");accepted.push(await F.attachment(f));}
        await saveChange(row.id,r=>{r.meetingPhotos=[...(r.meetingPhotos||[]),...accepted];});
      });
      photos.append(photoInput,button("회의 사진 추가",()=>photoInput.click()));
      for(const file of row.meetingPhotos||[]){
        const line=el("div","inboxItem");line.append(preview(file),button("제거",()=>run(()=>saveChange(row.id,r=>{r.meetingPhotos=r.meetingPhotos.filter(f=>f.id!==file.id);}))));
        photos.append(line);
      }
      host.append(photos);
      if(row.required){
        const review=block("증빙 대조");
        review.append(el("p","hint",s.stage==="done"?(row.reviewedAt?new Date(row.reviewedAt).toLocaleString("ko-KR")+"에 대조를 완료했습니다.":"현재 연결된 자료를 확인했습니다."):s.ready?"영수증의 가맹점·일자·금액과 회의록 내용을 직접 대조한 뒤 완료해 주세요.":"회의록 본문과 이 거래의 영수증을 갖추면 대조할 수 있습니다."));
        const verify=button(s.stage==="done"?"대조 완료 취소":"대조 완료로 표시",()=>run(async()=>{
          if(s.stage==="done")await saveChange(row.id,r=>{r.review="";});
          else{await store.review(row.id,s.revision);await refresh();}
        }),"button "+(s.stage==="done"?"outline":"primary"));verify.disabled=!s.ready;review.append(verify);host.append(review);
      }
    }
    function render(){
      release();const counts={required:0,missing:0,ready:0,done:0};
      const rows=state.rows.map(r=>{
        if(r.deletedAt)return {r,st:{stage:"deleted",message:"삭제됨"}};
        const st=store.status(r,state.docs,state.files);if(r.required){counts.required++;counts[st.stage]++;}return {r,st};
      });
      const metrics=$("evidenceCounts");metrics.replaceChildren();
      for(const [key,label] of [["required","회의록 필요"],["missing","자료 미비"],["ready","대조 대기"],["done","대조 완료"]]){
        const tile=button("",()=>run(async()=>{if(!await leavePane())return;$("chargeFilter").value=key;page=0;render();}),"evMetric "+key);tile.append(el("span","",label),el("strong","",String(counts[key])));metrics.append(tile);
      }
      const query=$("chargeSearch").value.trim().toLowerCase(),filter=$("chargeFilter").value;
      const matches=rows.filter(({r,st})=>Boolean(r.deletedAt)===(filter==="deleted")&&(filter==="all"||filter==="required"&&r.required||st.stage===filter)&&(r.merchant+" "+r.approval+" "+r.date).toLowerCase().includes(query)).sort((a,b)=>b.r.date.localeCompare(a.r.date)||a.r.merchant.localeCompare(b.r.merchant));
      page=Math.max(0,Math.min(page,Math.ceil(matches.length/listSize)-1));
      const visible=matches.slice(page*listSize,(page+1)*listSize);
      // 회의록 패널이 열려 있으면 그 패널의 거래를 계속 고른 상태로 둔다(검색·필터로 목록이 바뀌어도).
      if(!paneOpen()&&!visible.some(x=>x.r.id===selected))selected=visible[0]?.r.id||"";
      const list=$("chargeList");list.replaceChildren();
      if(!matches.length)list.append(el("p","empty",state.rows.length?"조건에 맞는 거래가 없습니다.":"카드 사용내역서를 불러오면 거래별로 회의록 필요 여부를 체크할 수 있습니다."));
      for(const {r,st} of visible){
        const line=el("div","chargeRow"+(r.id===selected?" chosen":"")),pick=button("",()=>run(async()=>{if(r.id!==selected&&!await leavePane())return;selected=r.id;render();}),"chargePick");
        const suggestion = suggestExpense(r);
        const merchantLine = el("span","chargeMerchant");
        const badge = el("small","expenseBadge "+suggestion.kind,suggestion.label);
        badge.title = suggestion.description || "가맹점명으로 추정한 비용 명목입니다.";
        merchantLine.append(el("strong","",r.merchant),badge);
        pick.append(merchantLine,el("span","",r.date+" · "+money(r.amount)),el("small","evBadge "+st.stage,st.message));
        line.append(pick);
        if(!r.deletedAt){
          const label=el("label","needsCheck"),check=el("input");check.type="checkbox";check.checked=r.required;
          check.setAttribute("aria-label",r.merchant+" 회의록 필요");check.onchange=()=>run(()=>saveChange(r.id,row=>{row.required=check.checked;row.review="";if(!paneOpen())selected=row.id;}));
          label.append(check,document.createTextNode("회의록 필요"));line.append(label);
        }
        const deleting=!r.deletedAt;
        const action=button(deleting?"×":"복구",()=>run(async()=>{
          if(r.id===selected&&!await leavePane())return;
          await store.setDeleted(r.id,deleting);await refresh();
          notify(deleting?"목록에서 삭제했습니다. ‘삭제 항목’에서 복구할 수 있습니다.":"전체 거래에 복구했습니다.");
        }),deleting?"removeCharge":"smallbutton");
        action.title=deleting?"목록에서 삭제":"전체 거래로 복구";
        action.setAttribute("aria-label",r.merchant+" "+r.date+" "+money(r.amount)+" "+action.title);
        line.append(action);list.append(line);
      }
      const pager=$("chargePager");pager.replaceChildren();
      if(matches.length>listSize){const back=button("이전",()=>{page--;render();}),next=button("다음",()=>{page++;render();});back.disabled=!page;next.disabled=(page+1)*listSize>=matches.length;pager.append(back,el("span","",(page+1)+" / "+Math.ceil(matches.length/listSize)),next);}
      detail(state.rows.find(r=>r.id===selected));renderInbox();
    }
    const openImport=createStatementImport({el,store,notify,refresh});
    $("importStatement").onclick=()=>$("statementFile").click();
    $("statementFile").onchange=e=>{const file=e.target.files[0];e.target.value="";if(file)void openImport(file);};
    $("chargeSearch").oninput=$("chargeFilter").onchange=()=>{page=0;render();};
    return {refresh,release,linkedAssets:store.linkedAssets,registerMedia:store.registerMedia,mediaCounts:store.mediaCounts,photosOn:store.photosOn};
  };
})();
