(() => {
  "use strict";
  window.createStatementImport=({el,store,notify,refresh})=>{
    const $=id=>document.getElementById(id),L=CardLedger,F=EvidenceFiles;
    const labels=["거래일","가맹점","승인금액(원)","승인번호"],MAX_SCAN_PAGES=40;
    let active=null;
    function button(label,fn){const b=el("button","smallbutton",label);b.onclick=fn;return b;}
    function status(msg){$("importStatus").textContent=msg;}
    function close(){
      if(active?.saving)return;
      active?.abort.abort();for(const url of active?.urls||[])URL.revokeObjectURL(url);void active?.pdf?.destroy();
      active=null;$("importDialog").close();
    }
    function grid(s){
      if(active!==s)return;
      const host=s.grid;host.replaceChildren();
      const head=el("div","evTop");s.count=el("h3");s.verdict=el("p","importVerdict");s.verdict.setAttribute("aria-live","polite");head.append(s.count,button("거래 추가",()=>{
        s.rows.push({date:"",merchant:"",amount:"",approval:"",row:"manual-"+(++s.nextManual)});s.page=Math.floor((s.rows.length-1)/20);grid(s);
      }));host.append(head,s.verdict);
      const box=el("div","gridScroll"),table=el("table","importTable"),tr=el("tr");
      for(const name of ["행",...labels,""]){const th=el("th","",name);th.scope="col";tr.append(th);}const thead=el("thead");thead.append(tr);table.append(thead);
      const tbody=el("tbody");
      s.page=Math.max(0,Math.min(s.page,Math.ceil(s.rows.length/20)-1));
      s.rows.slice(s.page*20,s.page*20+20).forEach((r,j)=>{
        const row=el("tr"),idx=s.page*20+j,label=rowLabel(s,r,idx),head=el("th","rowNo",label);head.scope="row";row.append(head);
        L.fields.forEach((key,k)=>{
          const td=el("td"),inp=el("input");inp.setAttribute("aria-label",label+(/^\d+$/.test(label)?"행 ":" ")+labels[k]);
          // 금액은 천 단위 쉼표로 보여 준다(고칠 때는 쉼표가 있어도 그대로 읽는다).
          const money=()=>{const n=L.amountValue(r.amount);return n===null?r.amount??"":n.toLocaleString("ko-KR");};
          inp.value=key==="amount"?money():r[key]??"";
          if(invalid(r,key))inp.setAttribute("aria-invalid","true");
          inp.placeholder=["YYYY-MM-DD","가맹점","0","선택"][k];inp.oninput=()=>{r[key]=inp.value;inp.removeAttribute("aria-invalid");totals(s);};
          if(key==="amount")inp.onblur=()=>{inp.value=money();if(invalid(r,key))inp.setAttribute("aria-invalid","true");};
          td.append(inp);row.append(td);
        });
        const td=el("td");td.append(button("제외",()=>{s.rows.splice(idx,1);grid(s);}));row.append(td);tbody.append(row);
      });
      table.append(tbody);box.append(table);host.append(box);
      if(s.rows.length>20){const pager=el("div","pager");const prev=button("이전",()=>{s.page--;grid(s);}),next=button("다음",()=>{s.page++;grid(s);});prev.disabled=s.page===0;next.disabled=(s.page+1)*20>=s.rows.length;pager.append(prev,el("span","",(s.page+1)+" / "+Math.ceil(s.rows.length/20)),next);host.append(pager);}
      $("commitImport").disabled=!s.rows.length||s.busy||s.saving;totals(s);
    }
    // 원본 파일의 행 번호(엑셀·CSV), 직접 추가한 줄은 "추가", 그 밖에는 목록 순서.
    const rowLabel=(s,r,idx)=>String(r.row).startsWith("manual-")?"추가":s.sheets&&Number.isInteger(r.row)?String(r.row):String(idx+1);
    const invalid=(r,key)=>key==="amount"?L.amountValue(r.amount)===null:key==="date"?!L.normalizeDate(r.date):key==="merchant"?!String(r.merchant||"").trim():false;
    // 읽은 건수와 합계를 명세서의 합계와 맞춰 볼 수 있게 늘 보여 준다. 이미 등록된 거래는 등록할 때 그대로 두므로 미리 센다.
    function totals(s){
      const sum=s.rows.reduce((t,r)=>t+(L.amountValue(r.amount)??0),0),n=s.rows.length;
      const valid=s.rows.map(L.validated).filter(Boolean),bad=n-valid.length;
      const keyed=s.existing?L.keys(valid,s.id,s.sheets?.[s.sheet]?.name||"scan"):[],known=keyed.filter(r=>s.existing.has(r.id)).length;
      if(s.count)s.count.textContent=n?"거래 "+n+"건 · 합계 "+sum.toLocaleString("ko-KR")+"원":"확인할 거래 없음";
      if(s.verdict){
        s.verdict.replaceChildren();
        if(n){
          // 이미 등록된 거래가 섞여 있으면 실제로 새로 들어갈 건수를 보여 준다(같은 내역서를 다시 올려도 겹치지 않는다).
          s.verdict.append(el("span","ok",known?"새 거래 "+(valid.length-known)+"건":"등록 가능 "+valid.length+"건"));
          if(bad)s.verdict.append(el("span","bad","확인 필요 "+bad+"건"));
          if(known)s.verdict.append(el("span","known","이미 등록된 "+known+"건은 그대로 둠"));
        }
      }
      $("commitImport").textContent=!n?"확인한 거래 등록":known?"새 거래 "+(valid.length-known)+"건 등록":"확인한 거래 "+n+"건 등록";
    }
    function sheetControls(s,changeSheet=true){
      const sheet=s.sheets[s.sheet];if(changeSheet)s.header=L.headerIndex(sheet.rows);
      const row=sheet.rows[s.header]||[];s.map=L.columnMap(row);
      const form=s.controls;form.replaceChildren();
      function control(text,node){const lab=el("label","",text);lab.append(node);form.append(lab);}
      const sel=el("select");for(const [i,v] of s.sheets.entries())sel.add(new Option(v.name,i));sel.value=s.sheet;sel.onchange=()=>{s.sheet=+sel.value;sheetControls(s);};control("시트",sel);
      const h=el("input");h.type="number";h.min=1;h.max=sheet.rows.length;h.value=s.header+1;h.onchange=()=>{s.header=Math.min(sheet.rows.length-1,Math.max(0,(+h.value||1)-1));sheetControls(s,false);};control("제목 행",h);
      function remap(){
        s.rows=["date","amount","merchant"].every(k=>s.map[k]>=0)?L.readSheet(sheet.rows,s.header,s.map):[];
        s.page=0;grid(s);status(s.rows.length?"거래를 확인한 후 등록하세요.":"거래일·가맹점·승인금액 열을 선택하거나 거래를 직접 추가하세요.");
      }
      L.fields.forEach((key,k)=>{const col=el("select");col.add(new Option("선택 안 함",-1));Array.from(row,(x,i)=>col.add(new Option(x||String(i+1)+"열",i)));col.value=s.map[key];col.onchange=()=>{s.map[key]=+col.value;remap();};control(labels[k],col);});
      remap();
    }
    async function open(file){
      if(active)return;
      const s={file,urls:[],abort:new AbortController(),rows:[],page:0,nextManual:0,busy:true,saving:false,sheet:0,existing:null};active=s;
      // 이미 등록된 거래(승인번호·날짜·금액이 같으면 같은 거래)를 미리 알아 둔다.
      void store.snapshot().then(snap=>{if(active!==s)return;s.existing=new Set(snap.rows.map(r=>r.id));totals(s);}).catch(()=>{});
      $("importName").textContent=file.name;$("importDialog").showModal();$("commitImport").disabled=true;
      const root=$("importContents");root.replaceChildren();s.grid=el("div","importGrid");
      status("파일을 읽는 중입니다.");
      try{
        s.id=await F.digest(file);if(active!==s)return;
        if(/\.(xlsx?|csv|tsv)$/i.test(file.name)){
          s.sheets=await F.workbook(file);if(active!==s)return;
          if(!s.sheets.length)throw new Error("읽을 수 있는 시트가 없습니다.");
          s.controls=el("div","mapping");root.append(s.controls,s.grid);s.busy=false;sheetControls(s);return;
        }
        if(await F.kind(file)==="pdf"){
          // 하나카드 승인전표 PDF는 PDF에 든 글자를 바로 읽는다 — AI·문자 인식 없이 몇 초, 비용 없음.
          const opened=await F.openSlips(file,msg=>{if(active===s)status(msg);});
          if(active!==s){void opened?.pdf.destroy();return;}
          if(opened){s.pdf=opened.pdf;return showSlips(s,opened);}
          // 쪽이 아주 많은 스캔 PDF는 미리보기·AI 인식 모두 감당하기 어렵다(쪽마다 그리고 읽어야 한다).
          const count=await F.pdfPageCount(file);if(active!==s)return;
          if(count>MAX_SCAN_PAGES)throw new Error("PDF가 "+count+"쪽이라 한 번에 읽기 어렵습니다. 카드사 엑셀 내역서를 올리거나 "+MAX_SCAN_PAGES+"쪽 이하로 나눠 올려 주세요.");
        }
        const attached=await F.attachment(file,msg=>{if(active===s)status(msg);});if(active!==s)return;
        const pages=attached.pages||[attached],layout=el("div","scanReview"),original=el("section","scanOriginal");
        original.append(el("h3","","스캔 원본"));
        const img=el("img"),sel=el("select");sel.setAttribute("aria-label","스캔 원본 페이지");
        const urls=pages.map(p=>URL.createObjectURL(p.blob));s.urls.push(...urls);
        pages.forEach((p,i)=>sel.add(new Option((i+1)+" / "+pages.length+"쪽",i)));
        sel.onchange=()=>{img.src=urls[+sel.value];};img.src=urls[0];img.alt="카드 사용내역서 원본";original.append(sel,img);
        const full=el("a","fileLink","선택한 쪽 크게 보기");full.target="_blank";full.rel="noopener";full.href=urls[0];sel.addEventListener("change",()=>{full.href=urls[+sel.value];});original.append(full);
        const edit=el("section");layout.append(original,edit);root.append(layout);edit.append(s.grid);
        grid(s);status("스캔에서 거래를 읽고 있습니다.");
        try{
          const read=await F.readStatement(file,pages,msg=>{if(active===s)status(msg);},s.abort.signal);
          if(active!==s)return;
          const details=el("details"),pre=el("pre","ocrText",read.text||"인식한 글자가 없습니다.");
          const sum=el("summary","",read.source==="ai"?"AI가 읽은 내용 보기":"인식한 원문 보기"),ns="http://www.w3.org/2000/svg",chev=document.createElementNS(ns,"svg"),use=document.createElementNS(ns,"use");
          chev.setAttribute("class","sumChev");chev.setAttribute("aria-hidden","true");use.setAttribute("href","#i-chev");chev.append(use);sum.prepend(chev);
          details.append(sum,pre);edit.prepend(details);
          s.rows=[...read.rows,...s.rows];
          // 읽은 결과와 할 일은 표 바로 위에 크게 — 바닥글은 진행 상황만.
          const ai=read.source==="ai",callout=el("div","importResult"+(ai?"":" warn"));
          callout.append(el("strong","",ai?"AI가 거래 "+read.rows.length+"건을 읽었습니다":read.source==="none"?"AI 인식을 쓰지 못했습니다":"AI 인식을 쓰지 못해 이 기기에서 읽었습니다"),
            el("span","",(ai?"":"사유: "+(read.note||"연결 문제").replace(/[.。]\s*$/,"")+". 정확도가 낮을 수 있습니다. ")+
              (s.rows.length?"원본과 거래일·가맹점·금액을 대조하고 빠진 행을 추가하세요.":"날짜가 있는 거래 행을 찾지 못했습니다. 원본을 보며 거래를 추가하세요.")));
          if(!ai)callout.append(button("AI로 다시 읽기",()=>{const again=s.file;close();void open(again);}));
          edit.prepend(callout);
          status(s.rows.length?"대조를 마치면 등록하세요.":"");
        }catch(e){if(active===s)status("문자 인식을 완료하지 못했습니다. 원본을 보며 거래를 직접 추가할 수 있습니다.");}
        if(active===s){s.busy=false;grid(s);}
      }catch(e){if(active===s){status(/[가-힣]/.test(e?.message||"")?e.message:"파일을 읽지 못했습니다. 파일이 옮겨졌거나 지워졌다면 다시 골라 주세요.");s.busy=false;}}
    }
    // 승인전표 모드: 전표마다 거래 한 줄. 원본은 고른 쪽만 그때그때 그린다(509쪽이어도 첫 쪽만).
    function showSlips(s,{pdf,slips,skipped}){
      const layout=el("div","scanReview"),original=el("section","scanOriginal");
      original.append(el("h3","","승인전표 원본"));
      const img=el("img"),sel=el("select"),full=el("a","fileLink","선택한 쪽 크게 보기");
      sel.setAttribute("aria-label","승인전표 원본 쪽");img.alt="하나카드 승인전표 원본";full.target="_blank";full.rel="noopener";
      for(let n=1;n<=pdf.numPages;n++)sel.add(new Option(n+" / "+pdf.numPages+"쪽",n));
      let turn=0;
      const show=async n=>{const t=++turn;try{const url=await F.pageImageUrl(pdf,n);if(t!==turn||active!==s){URL.revokeObjectURL(url);return;}s.urls.push(url);img.src=url;full.href=url;}catch{}};
      sel.onchange=()=>void show(+sel.value);original.append(sel,img,full);void show(1);
      const edit=el("section");layout.append(original,edit);$("importContents").append(layout);edit.append(s.grid);
      const kept=slips.filter(x=>!x.cancelled),cancelled=slips.length-kept.length;
      s.slips=slips;s.keepSlips=true;
      s.rows=kept.map((x,i)=>({row:i+1,date:x.date,merchant:x.merchant,amount:x.amount.toLocaleString("ko-KR"),approval:x.approval,industry:x.industry}));
      const callout=el("div","importResult"),keep=el("label","slipKeep"),check=el("input");
      check.type="checkbox";check.checked=true;check.onchange=()=>{s.keepSlips=check.checked;};
      keep.append(check,document.createTextNode("승인전표를 거래별 카드승인 영수증으로도 저장 (등록할 때 이미지로 만듭니다)"));
      callout.append(el("strong","","하나카드 승인전표 "+slips.length+"장에서 거래 "+kept.length+"건을 읽었습니다"),
        el("span","","PDF에 든 글자를 그대로 읽어 AI는 쓰지 않았습니다."+(cancelled?" 취소된 승인 "+cancelled+"건은 거래에 넣지 않고 영수증으로만 둡니다.":"")+(skipped?" 읽지 못한 전표 "+skipped+"장은 원본을 보며 거래를 추가하세요.":"")),keep);
      edit.prepend(callout);
      s.busy=false;grid(s);status("거래를 확인한 뒤 등록하세요.");
    }
    $("commitImport").onclick=async()=>{
      const s=active;if(!s||s.busy||s.saving)return;
      const rows=s.rows.map(L.validated),invalid=rows.findIndex(r=>!r);
      if(invalid>=0){
        s.page=Math.floor(invalid/20);grid(s);
        const label=rowLabel(s,s.rows[invalid],invalid);
        status((label==="추가"?"직접 추가한 줄":label+"행")+"의 거래일, 가맹점, 원화 금액을 확인하거나 그 줄을 제외하세요.");
        s.grid.querySelector('[aria-invalid="true"]')?.focus();return;
      }
      s.saving=true;$("commitImport").disabled=true;$("closeImport").disabled=true;
      try{
        const result=await store.ingest({id:s.id,name:s.file.name,blob:s.file,format:s.sheets?"sheet":"scan"},L.keys(rows,s.id,s.sheets?.[s.sheet]?.name||"scan"));
        let slipNote="";
        if(s.slips&&s.keepSlips){
          // 전표 이미지를 만들어 50장씩 저장하고, 승인번호·날짜·금액이 같은 거래에 바로 잇는다.
          try{
            const receipts=await F.slipReceipts(s.pdf,s.slips,msg=>status(msg));let added=0,matched=0;
            for(let i=0;i<receipts.length;i+=50){
              const r=await store.registerMedia([],receipts.slice(i,i+50));added+=r.addedReceipts;matched+=r.matched;
              status("영수증 저장 중 · "+Math.min(i+50,receipts.length)+" / "+receipts.length+"장");
            }
            slipNote=" 승인전표 "+added+"장을 영수증으로 저장하고 거래 "+matched+"건에 연결했습니다.";
            window.dispatchEvent(new Event("moarok:media"));
          }catch(e){slipNote=" 승인전표 이미지는 저장하지 못했습니다("+(e.name==="QuotaExceededError"?"브라우저 저장 공간 부족":"오류")+"). 사진·영수증 자료 연결에서 PDF를 다시 올릴 수 있습니다.";}
        }
        // 가맹점 이름으로 증빙 대상을 먼저 추정해 둔다 — 몇 건을 사람이 골라야 하는지 바로 알린다.
        const guess=rows.map(r=>MoarokEvidence.classify(r).required),target=guess.filter(x=>x===true).length,unsure=guess.filter(x=>x===null).length;
        s.saving=false;close();await refresh();
        notify("새 거래 "+result.added+"건을 등록했습니다. 기존 거래 "+result.existing+"건은 유지했습니다."+(result.deleted?" 삭제 항목 "+result.deleted+"건은 제외했습니다.":"")
          +" 증빙 대상 추정 "+target+"건"+(unsure?" · 분류 필요 "+unsure+"건":"")+"."+slipNote);
      }catch(e){status("저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.");s.saving=false;grid(s);}
      finally{$("closeImport").disabled=false;}
    };
    $("closeImport").onclick=close;$("importDialog").oncancel=e=>{e.preventDefault();close();};
    // 잠그면 확인 중이던 내역도 화면에서 내린다(저장 중이면 끝난 뒤 닫힌다).
    window.addEventListener("moarok:locked",()=>{if(active&&!active.saving)close();});
    return open;
  };
})();
