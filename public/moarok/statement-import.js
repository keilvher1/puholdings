(() => {
  "use strict";
  window.createStatementImport=({el,store,notify,refresh})=>{
    const $=id=>document.getElementById(id),L=CardLedger,F=EvidenceFiles;
    const labels=["거래일","가맹점","승인금액(원)","승인번호"];
    let active=null;
    function button(label,fn){const b=el("button","smallbutton",label);b.onclick=fn;return b;}
    function status(msg){$("importStatus").textContent=msg;}
    function close(){
      if(active?.saving)return;
      active?.abort.abort();for(const url of active?.urls||[])URL.revokeObjectURL(url);
      active=null;$("importDialog").close();
    }
    function grid(s){
      if(active!==s)return;
      const host=s.grid;host.replaceChildren();
      const head=el("div","evTop");s.count=el("h3");head.append(s.count,button("거래 추가",()=>{
        s.rows.push({date:"",merchant:"",amount:"",approval:"",row:"manual-"+(++s.nextManual)});s.page=Math.floor((s.rows.length-1)/20);grid(s);
      }));host.append(head);
      const box=el("div","gridScroll"),table=el("table","importTable"),tr=el("tr");
      for(const name of [...labels,""])tr.append(el("th","",name));const thead=el("thead");thead.append(tr);table.append(thead);
      const tbody=el("tbody");
      s.page=Math.max(0,Math.min(s.page,Math.ceil(s.rows.length/20)-1));
      s.rows.slice(s.page*20,s.page*20+20).forEach((r,j)=>{
        const row=el("tr"),idx=s.page*20+j;
        L.fields.forEach((key,k)=>{
          const td=el("td"),inp=el("input");inp.value=r[key]??"";inp.setAttribute("aria-label",(idx+1)+"행 "+labels[k]);
          if((key==="amount"&&L.amountValue(r.amount)===null)||(key==="date"&&!L.normalizeDate(r.date))||(key==="merchant"&&!r.merchant.trim()))inp.setAttribute("aria-invalid","true");
          inp.placeholder=["YYYY-MM-DD","가맹점","0","선택"][k];inp.oninput=()=>{r[key]=inp.value;inp.removeAttribute("aria-invalid");if(key==="amount")totals(s);};
          td.append(inp);row.append(td);
        });
        const td=el("td");td.append(button("제외",()=>{s.rows.splice(idx,1);grid(s);}));row.append(td);tbody.append(row);
      });
      table.append(tbody);box.append(table);host.append(box);
      if(s.rows.length>20){const pager=el("div","pager");const prev=button("이전",()=>{s.page--;grid(s);}),next=button("다음",()=>{s.page++;grid(s);});prev.disabled=s.page===0;next.disabled=(s.page+1)*20>=s.rows.length;pager.append(prev,el("span","",(s.page+1)+" / "+Math.ceil(s.rows.length/20)),next);host.append(pager);}
      $("commitImport").disabled=!s.rows.length||s.busy||s.saving;totals(s);
    }
    // 읽은 건수와 합계를 명세서의 합계와 맞춰 볼 수 있게 늘 보여 준다.
    function totals(s){
      const sum=s.rows.reduce((t,r)=>t+(L.amountValue(r.amount)??0),0),n=s.rows.length;
      if(s.count)s.count.textContent="확인할 거래 "+n+"건"+(n?" · 합계 "+sum.toLocaleString("ko-KR")+"원":"");
      $("commitImport").textContent=n?"확인한 거래 "+n+"건 등록":"확인한 거래 등록";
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
      const s={file,urls:[],abort:new AbortController(),rows:[],page:0,nextManual:0,busy:true,saving:false,sheet:0};active=s;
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
          details.append(el("summary","",read.source==="ai"?"AI가 읽은 내용 보기":"인식한 원문 보기"),pre);edit.prepend(details);
          s.rows=[...read.rows,...s.rows];
          // 읽은 결과와 할 일은 표 바로 위에 크게 — 바닥글은 진행 상황만.
          const ai=read.source==="ai",callout=el("div","importResult"+(ai?"":" warn"));
          callout.append(el("strong","",ai?"AI가 거래 "+read.rows.length+"건을 읽었습니다":"AI 인식을 쓰지 못해 이 기기에서 읽었습니다"),
            el("span","",(ai?"":"사유: "+(read.note||"연결 문제").replace(/[.。]\s*$/,"")+". 정확도가 낮을 수 있습니다. ")+
              (s.rows.length?"원본과 거래일·가맹점·금액을 대조하고 빠진 행을 추가하세요.":"날짜가 있는 거래 행을 찾지 못했습니다. 원본을 보며 거래를 추가하세요.")));
          if(!ai)callout.append(button("AI로 다시 읽기",()=>{const again=s.file;close();void open(again);}));
          edit.prepend(callout);
          status(s.rows.length?"대조를 마치면 등록하세요.":"");
        }catch(e){if(active===s)status("문자 인식을 완료하지 못했습니다. 원본을 보며 거래를 직접 추가할 수 있습니다.");}
        if(active===s){s.busy=false;grid(s);}
      }catch(e){if(active===s){status(e.message||"파일을 읽을 수 없습니다.");s.busy=false;}}
    }
    $("commitImport").onclick=async()=>{
      const s=active;if(!s||s.busy||s.saving)return;
      const rows=s.rows.map(L.validated),invalid=rows.findIndex(r=>!r);
      if(invalid>=0){s.page=Math.floor(invalid/20);grid(s);status((invalid+1)+"행의 거래일, 가맹점, 원화 금액을 확인하거나 행을 제외하세요.");return;}
      s.saving=true;$("commitImport").disabled=true;$("closeImport").disabled=true;
      try{
        const result=await store.ingest({id:s.id,name:s.file.name,blob:s.file,format:s.sheets?"sheet":"scan"},L.keys(rows,s.id,s.sheets?.[s.sheet]?.name||"scan"));
        s.saving=false;close();await refresh();notify("새 거래 "+result.added+"건을 등록했습니다. 기존 거래 "+result.existing+"건은 유지했습니다."+(result.deleted?" 삭제 항목 "+result.deleted+"건은 제외했습니다.":""));
      }catch(e){status("저장하지 못했습니다. 브라우저 저장 공간을 확인해 주세요.");s.saving=false;grid(s);}
      finally{$("closeImport").disabled=false;}
    };
    $("closeImport").onclick=close;$("importDialog").oncancel=e=>{e.preventDefault();close();};
    return open;
  };
})();
