/* A charge owns the links. Unassigned approval files remain in the inbox. */
(() => {
  "use strict";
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
        if(deleted)row.deletedAt=Date.now();
        else delete row.deletedAt;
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
            charges.add({...entry,required:false,meetingId:"",legacyIds:[],sources:[source.id],origin:source.format,review:""});added++;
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
        const otherMeetings=documents.some(d=>d.date===date&&d.id!==docId)||charges.some(r=>!r.deletedAt&&r.required&&r.date===date&&r.id!==chargeId&&r.meetingId!==docId);
        return {photos,undated,otherMeetings};
      });
    }
    function status(row,docs,files){
      const meeting=docs.find(d=>d.id===row.meetingId);
      const legacy=(meeting?.receipts||[]).filter(f=>row.legacyIds?.includes(f.id));
      const receipts=[...new Map([...filesFor(row,files),...legacy].map(f=>[f.id,f])).values()];
      const hasMeeting=!!(meeting||row.minuteFile),missingFields=meeting?["date","topic","people","summary"].filter(k=>!meeting[k]?.trim()):[];
      const ready=hasMeeting&&!missingFields.length&&receipts.length>0;
      const revision=JSON.stringify([meeting?.id,meeting?.rev,row.minuteFile?.id,receipts.map(f=>f.id).sort()]);
      const stage=!row.required?"off":!ready?"missing":row.review===revision?"done":"ready";
      const message={off:"회의록 불필요",done:"대조 완료",ready:"대조 대기",missing:!hasMeeting&&!receipts.length?"회의록·영수증 필요":!hasMeeting?"회의록 필요":missingFields.length?"본문 보완 필요":"영수증 필요"}[stage];
      return {meeting,receipts,legacy,missingFields,stage,message,revision,ready};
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
        if(!row.required||!s.ready||s.revision!==expected)throw new Error("자료가 변경되었습니다. 최신 자료를 확인해 주세요.");
        row.review=expected;row.reviewedAt=Date.now();
      });
    }
    return {snapshot,change,setDeleted,ingest,filesFor,status,addFiles,assignFile,linkedAssets,registerMedia,mediaCounts,photosOn,review,request};
  };
})();
