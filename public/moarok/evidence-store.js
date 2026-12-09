/* A charge owns the links. Unassigned approval files remain in the inbox. */
(() => {
  "use strict";
  // 가맹점 이름·업종으로 비용 명목을 추정한다. 추정은 분류의 기본값일 뿐 — 사람이 정한 값이 늘 먼저다.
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
  // 회의비 증빙 대상인지: 사람이 정한 값 → 연결된 회의록·사진 → 가맹점으로 추정한 명목 순서. 모르면 null(분류 필요).
  // 예전 기록의 required:true는 사람이 체크한 것이고, required:false는 불러올 때 넣던 기본값이라 추정에 맡긴다.
  function classify(row){
    if(row.requiredSetBy==="user"||row.required===true)return {required:!!row.required,by:"user"};
    if(row.meetingId||row.minuteFile||row.meetingPhotos?.length)return {required:true,by:"link"};
    const guess=suggestExpense(row);
    if(guess.kind==="meeting")return {required:true,by:"guess",guess};
    if(guess.kind!=="unknown")return {required:false,by:"guess",guess};
    return {required:null,by:null,guess};
  }
  // 회의록 양식의 필수 항목: 일시·주제·작성자·참석자·주요내용(+사진은 거래 단위로 본다). AI 초안은 사람이 확인해야 끝난다.
  const FIELD_LABELS={date:"회의일",topic:"주제",author:"작성자 성함",people:"참석자",summary:"주요내용",confirm:"AI 초안 확인"};
  function missingIn(d){
    const out=["date","topic","author","people","summary"].filter(k=>!String(d[k]||"").trim());
    if(!out.includes("summary")&&window.Minutes?.templateOnly(d.summary))out.push("summary");
    if(d.aiDraft)out.push("confirm");
    return out;
  }
  const memberName=()=>window.MoarokSync?.member?.()||"";
  window.MoarokEvidence={suggestExpense,classify,FIELD_LABELS};
  window.createEvidenceStore = db => {
    const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    async function transaction(names,mode,work){
      const connection=await db(),tx=connection.transaction(names,mode),touched=[];
      const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||new Error("변경 사항이 저장되지 않았습니다."));});
      done.catch(()=>{});
      // 쓰기(put·add·delete)를 기록해 두었다가 끝나면 공유 공간으로 올린다.
      const open=name=>{
        const store=tx.objectStore(name);if(mode!=="readwrite")return store;
        return new Proxy(store,{get(target,prop){
          if(prop==="put"||prop==="add")return (value,key)=>{touched.push({store:name,id:value?.id??key});return target[prop](value,key);};
          if(prop==="delete")return key=>{touched.push({store:name,id:key});return target.delete(key);};
          const v=Reflect.get(target,prop);return typeof v==="function"?v.bind(target):v;
        }});
      };
      try{const data=await work(open);await done;if(touched.length)window.MoarokSync?.touched(touched);return data;}
      catch(e){try{tx.abort();}catch{}throw e;}
    }
    async function change(id,mutator){
      return transaction(["charges","documents","approvalFiles","statements"],"readwrite",async store=>{
        const row=await request(store("charges").get(id));if(!row||row.deletedAt)throw new Error("사용 중인 거래를 다시 선택해 주세요.");
        await mutator(row,store);store("charges").put(row);
      });
    }
    async function setDeleted(id,deleted){
      return transaction(["charges"],"readwrite",async store=>{
        const charges=store("charges"),row=await request(charges.get(id));
        if(!row)throw new Error("거래를 찾을 수 없습니다.");
        if(Boolean(row.deletedAt)===deleted)return;
        if(deleted){row.deletedAt=Date.now();row.deletedBy=memberName();}
        else{delete row.deletedAt;delete row.deletedBy;}
        charges.put(row);
      });
    }
    async function snapshot(){
      return transaction(["charges","documents","approvalFiles","statements"],"readonly",async store=>{
        const [rows,docs,files,sources]=await Promise.all(["charges","documents","approvalFiles","statements"].map(name=>request(store(name).getAll())));
        return {rows,docs,files,sources};
      });
    }
    async function ingest(source,entries){
      return transaction(["charges","statements","approvalFiles"],"readwrite",async store=>{
        const charges=store("charges");let added=0,deleted=0;
        store("statements").put(source);
        for(const entry of entries){
          const previous=await request(charges.get(entry.id));
          if(previous?.deletedAt){deleted++;continue;}
          if(previous){
            previous.sources=[...new Set([...previous.sources,source.id])];
            if(entry.industry)previous.industry=entry.industry;
            if(source.format==="sheet"&&previous.origin==="scan"){
              if(previous.merchant!==entry.merchant)previous.review="";
              previous.merchant=entry.merchant;previous.origin="sheet";
            }
            charges.put(previous);
          }else{
            charges.add({...entry,meetingId:"",legacyIds:[],sources:[source.id],origin:source.format,review:""});added++;
          }
        }
        await matchReceipts(store);
        return {added,existing:entries.length-added-deleted,deleted};
      });
    }
    const filesFor=(row,files)=>files.filter(f=>f.chargeId===row.id);
    const matchKey=r=>JSON.stringify([r.date,String(r.approval||"").trim(),Number(r.amount)]);
    async function matchReceipts(store){
      const charges=await request(store("charges").getAll()),files=await request(store("approvalFiles").getAll());
      const rows=new Map(),sources=new Map();
      for(const row of charges){
        if(!row.approval||row.deletedAt)continue;
        const key=matchKey(row);rows.set(key,rows.has(key)?null:row);
      }
      for(const file of files){
        if(!file.receiptMatch)continue;
        const key=matchKey(file.receiptMatch);sources.set(key,sources.has(key)?null:file);
      }
      let count=0;
      const byId=new Map(charges.map(row=>[row.id,row]));
      for(const file of files){
        if(!file.receiptMatch||file.manualAssignment||byId.get(file.chargeId)?.deletedAt)continue;
        const key=matchKey(file.receiptMatch),row=rows.get(key);
        const id=row&&sources.get(key)?.id===file.id?row.id:null;
        if(file.chargeId===id)continue;
        for(const changed of [byId.get(file.chargeId),byId.get(id)].filter(Boolean)){changed.review="";store("charges").put(changed);}
        file.chargeId=id;store("approvalFiles").put(file);if(id)count++;
      }
      return count;
    }
    async function registerMedia(photos,receipts){
      return transaction(["meetingPhotos","approvalFiles","charges"],"readwrite",async store=>{
        let addedPhotos=0,addedReceipts=0;
        for(const photo of photos){
          if(await request(store("meetingPhotos").getKey(photo.id))!==undefined)continue;
          store("meetingPhotos").add(photo);addedPhotos++;
        }
        for(const file of receipts){
          if(await request(store("approvalFiles").getKey(file.id))!==undefined)continue;
          store("approvalFiles").add(file);addedReceipts++;
        }
        const matched=await matchReceipts(store);return {addedPhotos,addedReceipts,matched};
      });
    }
    async function mediaCounts(){
      return transaction(["meetingPhotos","approvalFiles"],"readonly",async store=>({
        photos:await request(store("meetingPhotos").count()),receipts:await request(store("approvalFiles").count())
      }));
    }
    async function photosOn(date,docId,chargeId){
      return transaction(["meetingPhotos","documents","charges"],"readonly",async store=>{
        const index=store("meetingPhotos").index("date"),photos=await request(index.getAll(date)),undated=await request(index.getAll(""));
        if(!photos.length)return {photos,undated,otherMeetings:false};
        const documents=await request(store("documents").getAll()),charges=await request(store("charges").getAll());
        const explicit=r=>{const c=classify(r);return c.required===true&&c.by!=="guess";};
        const otherMeetings=documents.some(d=>d.date===date&&d.id!==docId&&!d.trashedAt)||charges.some(r=>!r.deletedAt&&explicit(r)&&r.date===date&&r.id!==chargeId&&r.meetingId!==docId);
        return {photos,undated,otherMeetings};
      });
    }
    function status(row,docs,files){
      const linked=docs.find(d=>d.id===row.meetingId),meeting=linked&&!linked.trashedAt?linked:null,trashed=linked?.trashedAt?linked:null;
      const legacy=(meeting?.receipts||[]).filter(f=>row.legacyIds?.includes(f.id));
      const receipts=[...new Map([...filesFor(row,files),...legacy].map(f=>[f.id,f])).values()];
      const photos=[...(meeting?.photos||[]),...(row.meetingPhotos||[])];
      const hasMeeting=!!(meeting||row.minuteFile),missingFields=meeting?missingIn(meeting):[];
      // 완성한 PDF를 붙인 경우는 그 안에 사진이 있다고 본다.
      const needPhoto=!!meeting&&!photos.length;
      const ready=hasMeeting&&!missingFields.length&&receipts.length>0&&!needPhoto;
      const revision=JSON.stringify([meeting?.id,meeting?.rev,row.minuteFile?.id,receipts.map(f=>f.id).sort()]);
      const cls=classify(row);
      // 사람이 대조를 마친 뒤 자료가 그대로면 기준이 바뀌어도 완료로 둔다.
      const reviewed=!!row.review&&row.review===revision&&hasMeeting&&receipts.length>0;
      const stage=cls.required===false?"off":cls.required===null?"unclassified":reviewed?"done":!ready?"missing":"ready";
      const gap=!hasMeeting?(trashed?"회의록 휴지통":"회의록 없음"):missingFields.length?"본문 보완":!receipts.length?"영수증 없음":needPhoto?"사진 없음":"";
      const message={off:"대상 아님",unclassified:"분류 필요",done:"대조 완료",ready:"대조 대기",missing:gap}[stage];
      return {meeting,trashed,receipts,photos,legacy,missingFields,needPhoto,stage,message,revision,ready,cls};
    }
    async function addFiles(files,chargeId=null){
      return transaction(["approvalFiles","charges"],"readwrite",async store=>{
        const row=chargeId?await request(store("charges").get(chargeId)):null;
        if(chargeId&&(!row||row.deletedAt))throw new Error("연결할 거래를 다시 선택해 주세요.");
        for(const file of files)store("approvalFiles").add({...file,chargeId});
        if(row){row.review="";store("charges").put(row);}
      });
    }
    async function assignFile(fileId,from,to){
      return transaction(["approvalFiles","charges"],"readwrite",async store=>{
        const file=await request(store("approvalFiles").get(fileId));
        if(!file||file.chargeId!==from)throw new Error("영수증 연결 상태가 바뀌었습니다. 다시 선택해 주세요.");
        for(const id of [from,to].filter(Boolean)){
          const row=await request(store("charges").get(id));if(!row||row.deletedAt)throw new Error("사용 건을 다시 선택해 주세요.");row.review="";store("charges").put(row);
        }
        file.chargeId=to;file.manualAssignment=true;store("approvalFiles").put(file);
      });
    }
    async function linkedAssets(docId,chargeId){
      return transaction(["charges","approvalFiles"],"readonly",async store=>{
        const rows=chargeId?[await request(store("charges").get(chargeId))].filter(r=>r&&!r.deletedAt):await request(store("charges").index("meetingId").getAll(docId));
        const sets=await Promise.all(rows.map(row=>request(store("approvalFiles").index("chargeId").getAll(row.id))));
        return {receipts:sets.flat().sort((a,b)=>a.name.localeCompare(b.name)),photos:rows.flatMap(r=>r.meetingPhotos||[]),
          charges:rows.map(({date,amount,approval,merchant})=>({date,amount,approval,merchant}))};
      });
    }
    async function review(id,expected){
      await change(id,async(row,store)=>{
        const meeting=row.meetingId?await request(store("documents").get(row.meetingId)):null;
        const files=await request(store("approvalFiles").index("chargeId").getAll(id));
        const s=status(row,meeting?[meeting]:[],files);
        if(s.cls.required!==true||!s.ready||s.revision!==expected)throw new Error("자료가 변경되었습니다. 최신 자료를 확인해 주세요.");
        row.review=expected;row.reviewedAt=Date.now();row.reviewedBy=memberName();
      });
    }
    // 증빙 대상 여부를 사람이 정한다(여러 건 한꺼번에도). value가 null이면 자동 분류로 되돌린다.
    async function classifyMany(ids,value){
      return transaction(["charges"],"readwrite",async store=>{
        const charges=store("charges");let changed=0;
        for(const id of ids){
          const row=await request(charges.get(id));if(!row||row.deletedAt)continue;
          if(value===null){delete row.required;delete row.requiredSetBy;delete row.classifiedBy;}
          else{row.required=value;row.requiredSetBy="user";row.classifiedBy=memberName();}
          row.review="";charges.put(row);changed++;
        }
        return changed;
      });
    }
    return {snapshot,change,setDeleted,ingest,filesFor,status,classify,classifyMany,suggestExpense,addFiles,assignFile,linkedAssets,registerMedia,mediaCounts,photosOn,review,request};
  };
})();
