/* Extract a draft locally. Keep the transcript and quoted commitments intact. */
(() => {
  "use strict";
  const sample = [
    "일시: 2026년 12월 3일 오후 2시 30분",
    "주제: 겨울 워크숍 운영 준비",
    "작성자 소속: 운영기획팀",
    "참석자: 김민서(운영기획팀), 이지훈(교육팀), 박서연(협력기관)",
    "김민서: 지난 워크숍에서는 조별 실습 시간이 짧다는 의견이 많았습니다.",
    "박서연: 이번에는 조별 실습을 40분으로 늘리기로 했습니다.",
    "이지훈: 제가 금요일까지 실습 자료 초안을 공유하겠습니다.",
    "김민서: 장소 대관료는 견적을 받은 뒤 다음 회의에서 검토하겠습니다."
  ].join("\n");

  function names(value) {
    return [...new Set(value.split(/[,，、;；\n]+/u).map(v => v.trim()).filter(Boolean))];
  }
  const topics = [
    ["사업 추진 현황", "사업의 진행 상황과 다음 단계에서 점검할 사항을 논의함"],
    ["행사·교육 운영", "행사·교육의 진행 순서와 운영에 필요한 준비 사항을 검토함"],
    ["참여자 모집", "모집 대상과 안내 방법, 신청 접수 절차를 논의함"],
    ["홍보 계획", "홍보 대상과 채널별 안내 내용, 게시 일정을 검토함"],
    ["예산·집행", "예산 사용 계획과 집행에 필요한 증빙 자료를 검토함"],
    ["일정 조율", "예정된 업무의 순서와 일정 조율이 필요한 사항을 논의함"],
    ["역할 분담", "업무별 담당 범위와 협업이 필요한 사항을 논의함"],
    ["협력기관 협의", "협력기관과 함께 추진할 업무와 기관별 협조 사항을 논의함"],
    ["성과·후속 조치", "진행 결과를 바탕으로 보완할 점과 후속 과제를 검토함"]
  ];
  // 예전 토픽 칩이 넣던 상투 문장만으로 된 주요내용인지. 이런 본문은 증빙으로 쓸 내용이 없다.
  const templateLines = new Set(topics.map(t => t[1]));
  function templateOnly(value) {
    const lines = String(value || "").split(/\r?\n/u).map(l => l.replace(/^[•●○▪*\-\s]+/u, "").trim()).filter(Boolean);
    return lines.length > 0 && lines.every(l => templateLines.has(l));
  }
  function readPeople(value) {
    return names(value).map(label=>{
      const pair=label.match(/^(.+?)\s*[（(]([^()（）]+)[)）]$/u);
      return pair?{name:pair[1].trim(),org:pair[2].trim()}:{name:label,org:""};
    });
  }
  // Korean nominal endings depend on the final consonant of the preceding syllable.
  function nominal(stem, strippedEnding=0) {
    const last=stem.charCodeAt(stem.length-1),offset=last-0xac00;
    if(offset<0 || offset>11171) return stem;
    const final=offset%28;
    if(strippedEnding && final===strippedEnding) return stem.slice(0,-1)+String.fromCharCode(last-final+16);
    if(final===0 || final===8) return stem.slice(0,-1)+String.fromCharCode(last+(final===8?2:16));
    return stem+"음";
  }
  function reportEnding(raw) {
    let s=raw.trim().replace(/[.!。！]+$/u,"").trim();
    if(!s) return "";
    if(/[?？]$/u.test(s) || /(?:을까요|할까요|인가요|나요|습니까|인가|할까)$/u.test(s)) {
      return "“"+s.replace(/[?？]+$/u,"")+"?”라고 질문함";
    }
    if(/[”’"」』]$/u.test(s)) return s;
    if(/(?:하기로|기로)\s*(?:했습니다|하였습니다|했어요|했어|했다)$/u.test(s)) return s.replace(/(?:했습니다|하였습니다|했어요|했어|했다)$/u,"함");
    if(/것\s*같(?:습니다|아요|아|다)$/u.test(s)) return s.replace(/것\s*같(?:습니다|아요|아|다)$/u,"것으로 보임");
    if(/(?:해야|기)\s*(?:돼요|해요|합니다)$/u.test(s)) return s.replace(/(?:돼요|해요|합니다)$/u,"함");
    if(/해\s*주(?:십시오|세요|시기 바랍니다|면 좋겠습니다)$/u.test(s)) return s.replace(/해\s*주(?:십시오|세요|시기 바랍니다|면 좋겠습니다)$/u,"해 줄 것을 요청함");
    if(/거(?:예요|야)$/u.test(s)) return s.replace(/거(?:예요|야)$/u,"것임");
    if(/(?:이에요|이예요|예요|이야)$/u.test(s)) return s.replace(/(?:이에요|이예요|예요|이야)$/u,"임");
    if(/아니에요$/u.test(s)) return s.replace(/아니에요$/u,"아님");
    if(/(?:습니다|읍니다)$/u.test(s)) return nominal(s.slice(0,-3));
    if(/니다$/u.test(s) && (s.charCodeAt(s.length-3)-0xac00)%28===17) return nominal(s.slice(0,-2),17);
    if(/(?:할게요|할게)$/u.test(s)) return s.replace(/할게요?$/u,"할 예정임");
    if(/(?:을게요|울게요|낼게요|릴게요|볼게요|갈게요|올게요|줄게요|쓸게요|살게요|을게|낼게|릴게)$/u.test(s)) return s.replace(/게요?$/u," 예정임");
    const conversational=s.match(/^(.*[가-힣])(?:어요|아요|어|아)$/u);
    if(conversational && (conversational[1].charCodeAt(conversational[1].length-1)-0xac00)%28===20) return nominal(conversational[1]);
    if(/(?:했|됐|였|겠|았|었|졌|웠|찮|많|좋|맞|높|작|적|같|싶|있|없|늦|낮|짧|길|필요했)(?:어요|아요|어|아)$/u.test(s)) return nominal(s.replace(/(?:어요|아요|어|아)$/u,""));
    if(/(?:해요|하죠|해)$/u.test(s)) return s.replace(/(?:해요|하죠|해)$/u,"함");
    if(/(?:돼요|되죠|돼)$/u.test(s)) return s.replace(/(?:돼요|되죠|돼)$/u,"됨");
    if(/(?:하자|보자|가자|먹자|만나자|듣자|미루자|모이자|정리하자|합시다|봅시다)$/u.test(s)) return "“"+s+"”라는 제안이 있었음";
    if(/(?:한다|된다|간다|온다|본다|준다|쓴다)$/u.test(s)) return nominal(s.slice(0,-1),4);
    if(/는다$/u.test(s)) return nominal(s.slice(0,-2));
    if(/다$/u.test(s) && /[가-힣]다$/u.test(s)) {
      const stem=s.slice(0,-1),final=(stem.charCodeAt(stem.length-1)-0xac00)%28;
      return nominal(stem,final===4?4:0);
    }
    return s;
  }
  function bulletSummary(value) {
    const output=[];
    for(let line of value.split(/\r?\n/u)) {
      line=line.trim().replace(/^(?:[•●○▪*-]|\d+[.)])\s+/u,"");
      if(!line) continue;
      if(/^\[(?:논의|결정|후속 업무)\]$/u.test(line)) {
        if(output.length)output.push("");
        output.push(line);
        continue;
      }
      for (const sentence of line.split(/(?<=[.!?。！？])\s+(?=\S)/u)) {
        const result=reportEnding(sentence);
        if(result)output.push("• "+result);
      }
    }
    return output.join("\n");
  }
  function cleanTranscript(raw) {
    return raw.replace(/^\uFEFF/u, "").replace(/\r\n?/g, "\n")
      .replace(/^WEBVTT[^\n]*$/gm, "").replace(/^\d+\s*\n(?=\d{1,2}:\d{2})/gm, "")
      .replace(/^(?:\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->[^\n]*$/gm, "")
      .replace(/<v\s+([^>]+)>/g, "$1: ").replace(/<\/?v>/g, "")
      .replace(/^\s*\[?(?:\d{1,2}:)?\d{1,2}:\d{2}\]?\s+(?=\S)/gm, "");
  }
  function getDateTime(text) {
    const result = {};
    const day = text.match(/(20\d{2})\s*(?:년|[./-])\s*(\d{1,2})\s*(?:월|[./-])\s*(\d{1,2})(?:일)?/u);
    if (day) {
      const [y, m, d] = day.slice(1,4).map(Number);
      const dt = new Date(y, m-1, d);
      if (dt.getFullYear() === y && dt.getMonth() === m-1 && dt.getDate() === d) {
        result.date = [y, String(m).padStart(2,"0"), String(d).padStart(2,"0")].join("-");
      }
    }
    const clock = text.match(/(오전|오후)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시(?:\s*(\d{1,2})\s*분|\s*(반))?)/u);
    if (clock) {
      let hour = Number(clock[2]);
      const minute = Number(clock[3] ?? clock[4] ?? (clock[5] ? 30 : 0));
      if (clock[1] && (hour < 1 || hour > 12)) return result;
      if (clock[1]) hour = hour % 12 + (clock[1] === "오후" ? 12 : 0);
      if (hour < 24 && minute < 60) result.time = String(hour).padStart(2,"0") + ":" + String(minute).padStart(2,"0");
    }
    return result;
  }
  function category(s) {
    if (/[?？]$|할까|할까요|제안|어떨|미확정|아직|하지\s*않|하지\s*말|하지\s*못|확정되지|확정된\s*바|아닙|아니[다에]/u.test(s)) return "논의";
    if (/기로\s*(?:했|하였|합의|결정)|(?:확정|가결|채택|승인)(?:했|하였|됐|되었|함|합니다|되었습니다)|결정(?:했|하였|함|됐|되었)|의결/u.test(s)) return "결정";
    if (/(?:하겠습|드리겠습|보내겠습|겠습니다|할게요|올릴게요|보낼게요|부탁드립|해\s*주세요|예정입니다|맡겠습니다)/u.test(s)) return "후속 업무";
    return "논의";
  }
  function summarize(raw) {
    const result = {date:"",time:"",topic:"",people:"",authorOrg:"",affiliations:[],summary:""};
    const speakers = new Set(), seen = new Set(), statements = [];
    const explicit = /^(회의\s*일시|일시|회의\s*날짜|날짜|회의\s*시간|시간|회의\s*주제|주제|안건|제목|참석자(?:\s*명단)?|참석\s*인원|참여자|작성자\s*소속|소속|작성자)\s*[:：]\s*(.*)$/u;
    let speaker = "";
    for (let line of cleanTranscript(raw).split("\n").map(v => v.trim()).filter(Boolean)) {
      const meta = line.match(explicit);
      if (meta) {
        const key = meta[1], value = meta[2].trim();
        if (/일시|날짜|시간/u.test(key)) Object.assign(result, getDateTime(value));
        else if (/주제|안건|제목/u.test(key)) result.topic ||= value;
        else if (/소속/u.test(key)) result.authorOrg ||= value;
        else if (/참석|참여자/u.test(key)) {
          const entries=readPeople(value);
          result.people=names([result.people,...entries.map(p=>p.name)].join(",")).join(", ");
          result.affiliations.push(...entries.filter(p=>p.org));
        }
        speaker = "";
        continue;
      }
      line = line.replace(/^(?:주요\s*내용|회의\s*내용|녹취록)\s*[:：]\s*/u, "");
      const prefix = line.match(/^([\p{L}][\p{L}\d ._-]{0,25})\s*[:：]\s*(.*)$/u);
      let kind = "";
      if (prefix) {
        const label = prefix[1].trim();
        if (/^(결정(?:\s*사항)?|후속\s*업무|할\s*일|논의(?:\s*사항)?|메모|질문|답변)$/u.test(label)) {
          kind = label.startsWith("결정") ? "결정" : /후속|할\s*일/u.test(label) ? "후속 업무" : "논의";
          speaker = "";
        } else {
          speaker = label;
          speakers.add(label);
        }
        line = prefix[2];
      }
      for (let s of line.split(/(?<=[.!?。！？])\s+/u)) {
        s = s.replace(/^\s*[-•]\s*/u, "").trim();
        if (!s || seen.has(s) || /^(네|예|아|음|감사합니다|알겠습니다|안녕하세요)[.! ]*$/u.test(s)) continue;
        seen.add(s);
        const group = kind || category(s);
        statements.push({group,text:s,speaker,order:statements.length});
      }
    }
    result.people ||= [...speakers].join(", ");
    // Score longer discussions by shared terms. Always retain commitments and decisions.
    const tokens = s => [...new Set(s.match(/[가-힣A-Za-z0-9]{2,}/gu) || [])];
    const freq = new Map();
    const discussion = statements.filter(x => x.group === "논의");
    for (const x of discussion) for (const word of tokens(x.text)) freq.set(word,1+(freq.get(word)||0));
    const score = x => tokens(x.text).reduce((sum,w) => sum + (freq.get(w)||0),0) / Math.sqrt(1+x.text.length);
    const selected = new Set(discussion.length <= 5 ? discussion : [discussion[0], ...discussion.slice(1).sort((a,b)=>score(b)-score(a)||a.order-b.order).slice(0,4)]);
    result.summary = ["논의","결정","후속 업무"].map(group => {
      const lines = statements.filter(x=>x.group===group && (group!=="논의" || selected.has(x)));
      if (!lines.length) return "";
      return "["+group+"]\n"+lines.map(x=>"• "+(x.speaker ? x.speaker+" — " : "")+x.text).join("\n");
    }).filter(Boolean).join("\n\n");
    return result;
  }
  const api = {sample,names,summarize,bulletSummary,topics,templateOnly};
  if (typeof module === "object" && module.exports) module.exports = api;
  else window.Minutes = api;
})();
