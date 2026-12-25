/* 지원사업 매칭 규칙 — 화면(index.html)·수집기(tools/collect.mjs)·시험(tools/test.mjs)이 함께 씀
 *
 *   MX.read(공고)            공고 글에서 지원 조건을 읽어 정리
 *   MX.judge(고객사, 공고)   { v:"ok"|"ask"|"no", why:[{k,v,t,q}], score, tags }
 *
 * 공고에 cond(K-Startup이 항목으로 준 지역·창업 기간·연령·대상)가 있으면 글과 함께 본다. 등록 기관이 대충 고른 값도 있어, 글과 항목이 어긋나면 "확인 필요".
 *
 * 원칙: 글에서 분명히 어긋날 때만 "안 맞음". 애매하거나 고객사 정보가 비어 있으면 "확인 필요"로 두고 근거 문장(q)을 보여 준다.
 */
(function (root, make) { const m = make(); if (typeof module === "object" && module.exports) module.exports = m; else root.MX = m; })
(typeof self !== "undefined" ? self : this, function () {
"use strict";

/* ---------- 지역 ---------- */
const SIDO = {
  서울: "종로구 중구 용산구 성동구 광진구 동대문구 중랑구 성북구 강북구 도봉구 노원구 은평구 서대문구 마포구 양천구 강서구 구로구 금천구 영등포구 동작구 관악구 서초구 강남구 송파구 강동구",
  부산: "중구 서구 동구 영도구 부산진구 동래구 남구 북구 해운대구 사하구 금정구 강서구 연제구 수영구 사상구 기장군",
  대구: "중구 동구 서구 남구 북구 수성구 달서구 달성군 군위군",
  인천: "중구 동구 미추홀구 연수구 남동구 부평구 계양구 서구 제물포구 영종구 검단구 강화군 옹진군",
  광주: "동구 서구 남구 북구 광산구",
  대전: "동구 중구 서구 유성구 대덕구",
  울산: "중구 남구 동구 북구 울주군",
  세종: "",
  경기: "수원시 성남시 의정부시 안양시 부천시 광명시 평택시 동두천시 안산시 고양시 과천시 구리시 남양주시 오산시 시흥시 군포시 의왕시 하남시 용인시 파주시 이천시 안성시 김포시 화성시 광주시 양주시 포천시 여주시 연천군 가평군 양평군",
  강원: "춘천시 원주시 강릉시 동해시 태백시 속초시 삼척시 홍천군 횡성군 영월군 평창군 정선군 철원군 화천군 양구군 인제군 고성군 양양군",
  충북: "청주시 충주시 제천시 보은군 옥천군 영동군 증평군 진천군 괴산군 음성군 단양군",
  충남: "천안시 공주시 보령시 아산시 서산시 논산시 계룡시 당진시 금산군 부여군 서천군 청양군 홍성군 예산군 태안군",
  전북: "전주시 군산시 익산시 정읍시 남원시 김제시 완주군 진안군 무주군 장수군 임실군 순창군 고창군 부안군",
  전남: "목포시 여수시 순천시 나주시 광양시 담양군 곡성군 구례군 고흥군 보성군 화순군 장흥군 강진군 해남군 영암군 무안군 함평군 영광군 장성군 완도군 진도군 신안군",
  경북: "포항시 경주시 김천시 안동시 구미시 영주시 영천시 상주시 문경시 경산시 의성군 청송군 영양군 영덕군 청도군 고령군 성주군 칠곡군 예천군 봉화군 울진군 울릉군",
  경남: "창원시 진주시 통영시 사천시 김해시 밀양시 거제시 양산시 의령군 함안군 창녕군 고성군 남해군 하동군 산청군 함양군 거창군 합천군",
  제주: "제주시 서귀포시"
};
const SGG = {}; for (const k in SIDO) SGG[k] = SIDO[k] ? SIDO[k].split(" ") : [];
const CAPITAL = ["서울", "인천", "경기"];
const FULL = { 서울특별시: "서울", 부산광역시: "부산", 대구광역시: "대구", 인천광역시: "인천", 광주광역시: "광주", 대전광역시: "대전", 울산광역시: "울산", 세종특별자치시: "세종",
  경기도: "경기", 강원특별자치도: "강원", 강원도: "강원", 충청북도: "충북", 충청남도: "충남", 전북특별자치도: "전북", 전라북도: "전북", 전라남도: "전남", 경상북도: "경북", 경상남도: "경남", 제주특별자치도: "제주", 제주도: "제주" };
const uniq = a => [...new Set(a)];

/* 글 속의 시도 이름 → ["경기", …].  '전남광주통합특별시'는 두 곳으로 */
function sidosIn(s) {
  const out = []; let t = " " + (s || "");
  if (/전남\s*광주|광주\s*전남/.test(t)) { out.push("전남", "광주"); t = t.replace(/전남\s*[ㆍ·]?\s*광주(통합특별시)?|광주\s*[ㆍ·]?\s*전남/g, " "); }
  for (const f in FULL) if (t.includes(f)) { out.push(FULL[f]); t = t.split(f).join(" "); }
  for (const k in SIDO) if (new RegExp("(^|[^가-힣])" + k + "(?![가-힣]*(대학|은행))(?=$|[^가-힣]|지역|권|시(?![장설제])|도(?![약입매로])|내|소재|테크노|형|신용|경제|창조|창업|상공|중소|투자|지식|스타트|수도|수출|관광|소상|기업|에)").test(t)
    && !(k === "광주" && /경기.{0,8}광주시|\[경기\]\s*광주/.test(s))) out.push(k);
  if (/대구\s*[ㆍ·,]?\s*경북|대경권/.test(s)) out.push("대구", "경북");
  if (/충청권/.test(s)) out.push("대전", "세종", "충북", "충남");
  if (/호남권/.test(s)) out.push("광주", "전남", "전북");
  if (/동남권|부울경/.test(s)) out.push("부산", "울산", "경남");
  if (/영남권/.test(s)) out.push("부산", "대구", "울산", "경북", "경남");
  if (/(^|[^비])수도권/.test(s) && !/비수도권|수도권\s*(진출|외|제외)/.test(s)) out.push(...CAPITAL);
  return uniq(out);
}
/* 시군구: 해당 시도 안에서만 찾음 */
function sggIn(s, sidos) {
  const out = [];
  for (const k of sidos) for (const g of SGG[k]) {
    const stem = g.slice(0, -1);
    const re = g.length > 2 ? new RegExp("(^|[^가-힣])" + g + "(?!장)|(^|[^가-힣])" + stem + "\\s*(관내|소재|지역(?!신)|에\\s*(소재|사업장|본사|주소))") : new RegExp("(^|[^가-힣])" + g + "(?![가-힣]*[시도군구])");
    if (re.test(s)) out.push(k + " " + g);
  }
  return uniq(out);
}
function regionOf(n) {
  const head = (n.title.match(/^\s*\[([^\]]{2,20})\]/) || [])[1] || "";
  let r = head ? sidosIn(head.replace(/[ㆍ·,/]/g, " ")) : [];
  if (!r.length) r = sidosIn(n.dept || "");
  if (!r.length && n.regions && n.regions.length) r = n.regions.slice();
  return uniq(r);
}

/* ---------- 지원 유형 (무엇을 도와주나) ---------- */
const NEEDS = {
  ip: ["특허·지재권", /특허|지식재산|상표|디자인\s*(출원|권|등록)|직무발명|발명품|IP(?![가-힣A-Za-z]*TV)\s*(디딤돌|나래|스타|투자|출원|바로|R)|\bIP\b|기술임치|영업비밀|기술보호/],
  fund: ["융자·보증", /융자|이차보전|이자\s*(지원|차액)|보증(료|서|\s*지원)|특례보증|육성자금|경영안정자금|운전자금|정책자금|대출/],
  biz: ["사업화 자금", /사업화(?!\s*컨설팅)|창업\s*지원금|창업패키지|사업화자금|스케일업|액셀러레이|TIPS|팁스|LIPS|립스|투자유치|IR\b|데모데이|크라우드펀딩|창업\s*프로그램/],
  rnd: ["R&D", /R&D|연구개발|기술개발|공동연구|기술혁신개발|산학연|실증/],
  proto: ["시제품·제작", /시제품|시작품|제품\s*제작|금형|디자인\s*개발|제품\s*디자인|목업|패키지\s*디자인|포장/],
  cert: ["인증·시험", /인증|시험\s*(분석|평가|검사)|시험ㆍ|성적서|규격|임상/],
  mkt: ["판로·마케팅", /판로|마케팅|홍보|온라인\s*(입점|플랫폼|판매)|라이브커머스|전시회|박람회|판매전|팝업|입점|공공조달|우선구매|유통/],
  exp: ["수출·해외", /수출|해외|글로벌|무역|바이어|통번역|물류비|관세/],
  hr: ["인력·채용", /채용|인력\s*(지원|양성|공급)|인턴|고용(?!보험료)|일자리|장려금|근로환경|재직자|기숙사|통근/],
  edu: ["교육·컨설팅", /교육|컨설팅|멘토링|자문|진단|아카데미|세미나|설명회/],
  space: ["공간·장비", /입주|사무공간|창업보육|임차료|임대|공용장비|장비\s*(활용|이용|지원)|공유오피스|물류창고/],
  dx: ["스마트·디지털", /스마트\s*(공장|제조|상점|팩토리)|디지털\s*전환|DX|AX\b|AI\s*(도입|활용|바우처|솔루션)|자동화|로봇\s*(도입|활용)|클라우드|정보화|ERP|MES|보안\s*솔루션/],
  cost: ["비용 덜기", /사회보험료|고용보험료|산재보험|카드수수료|전기요금|배달|공제|노란우산|에너지\s*(효율|절감|바우처)|환경\s*개선|시설\s*개선|안전/]
};

/* K-Startup의 지원 분야 → 지원 유형 */
const KIND = [[/시설|공간|보육/, "space"], [/사업화/, "biz"], [/멘토링|교육/, "edu"], [/글로벌|해외/, "exp"], [/판로/, "mkt"], [/인력/, "hr"], [/기술개발/, "rnd"], [/융자|보증/, "fund"]];

/* ---------- 업종·분야 ---------- */
const INDS = {
  mfg: ["제조", /제조(업|기업|업체|사|\s*중소|\s*분야|현장)?|공장\s*(등록|을|과|소재)|뿌리(산업|기업|기술)|소부장|소재ㆍ부품|금형|주조|용접/],
  it: ["IT·SW", /소프트웨어|\bSW\b|ICT|정보통신|\bIT\b|플랫폼\s*(기업|개발)|클라우드|사이버보안|정보보호|메타버스|블록체인|핀테크/],
  ai: ["AI·데이터", /(\bAI\b|인공지능)(?![^.,]{0,14}(활용|도입|적용|확산|전환|훈련|교육|상생|실습))|빅데이터|데이터\s*(기업|산업|분야)/],
  bio: ["바이오·의료", /바이오|의료(?!기관|법|인|비)|헬스케어|제약|신약|디지털\s*헬스|치과|의약/],
  beauty: ["화장품·뷰티", /화장품|뷰티|코스메틱/],
  food: ["식품·농업", /(?<!비)식품|농업(?!진흥원|기술)|농산물|농식품|푸드|축산|스마트팜|김치|장류|양조|전통주/],
  sea: ["해양·수산", /수산|해양|조선|선박|어업|항만/],
  env: ["환경·에너지", /환경\s*(산업|기업)|친환경|에너지(?!\s*(바우처|효율|절감))|탄소|수소|태양광|이차전지|배터리|원전|원자력|풍력|재활용|녹색/],
  mob: ["모빌리티", /자동차|모빌리티|전기차|미래차|철도|드론|UAM/],
  aero: ["방산·우주항공", /방산|방위산업|국방|우주|항공/],
  semi: ["반도체·전자", /반도체|디스플레이|전자부품|센서/],
  robot: ["로봇", /로봇(?![^.,]{0,10}(활용|도입))/],
  con: ["콘텐츠·관광", /콘텐츠|게임|웹툰|영상|관광|문화예술|공연(?!구)|영화|출판|캐릭터|MICE|음악/],
  build: ["건설·건축", /건설|건축|스마트시티|모듈러|인테리어/],
  tex: ["섬유·패션", /섬유|패션|의류|봉제|신발|가방|귀금속|주얼리/],
  life: ["생활용품·공예", /생활용품|소비재|공예|(?<!지)도자(기)?(?!본)|가구(?!원|당|별|수)|안경|반려동물|펫/],
  retail: ["도소매·음식·서비스", /전통시장|상점가|음식점|외식|도소매|숙박|미용|(?<!이)상인(회|연합|회원)?(?!정)|점포형/]
};

/* ---------- 자격(확인서·특성) ---------- */
const TRAITS = {
  women: ["여성기업", /여성\s*(기업|대표|예비|창업|소상공인|경영|CEO|친화.{0,6}대표)/],
  disabled: ["장애인기업", /장애인\s*(기업|예비|창업|대표)|중증장애인\s*생산/],
  youth: ["청년 대표(만 39세 이하)", /청년\s*(예비|창업|기업|소상공인|대표|CEO|사업자|상인|농업인)|(대표자|창업자|대표).{0,14}(만\s*)?(34|39)\s*세\s*이하|(18|19)세\s*(이상)?\s*[~∼-]?.{0,8}(34|39)세/],
  senior: ["중장년 대표(만 40세 이상)", /(중장년|시니어|신중년)\s*(예비|창업|기업|기술창업)|만?\s*(40|50)세\s*이상.{0,12}(예비|창업|대표)/],
  venture: ["벤처기업", /벤처\s*(기업)?\s*(확인|인증)|(^|[^소가-힣])(?<!중소[ㆍ·,\s]{1,3})벤처기업(?!부)/],
  inno: ["이노비즈", /이노비즈|기술혁신형\s*중소기업/],
  main: ["메인비즈", /메인비즈|경영혁신형\s*중소기업/],
  lab: ["기업부설연구소·전담부서", /부설\s*연구소|연구개발\s*전담부서|연구소\s*인정서/],
  social: ["사회적경제기업", /사회적\s*(기업|협동조합|경제)|마을기업|자활기업|협동조합|사회연대경제/],
  ipown: ["특허·상표 보유", /(특허|상표|지식재산권?|디자인권|실용신안)(권)?.{0,10}(보유|소유|출원\s*(중|완료)|등록된|등록을)/],
  exporter: ["수출 실적", /수출\s*(실적|액|유망|강소)|수출기업|직수출/],
  foreign: ["외국인투자기업", /외국인\s*투자\s*기업/],
  root: ["뿌리기업", /뿌리\s*기업/]
};

const SIZES = { pre: "예비창업자", micro: "소상공인", small: "소기업", mid: "중기업", large: "중견기업" };

/* ---------- 글 다루기 ---------- */
const flat = s => String(s || "").replace(/\s+/g, " ").trim();
function quote(s, i, len) {
  const a = Math.max(0, i - 26), b = Math.min(s.length, i + len + 30);
  return (a > 0 ? "…" : "") + s.slice(a, b).trim() + (b < s.length ? "…" : "");
}
function hit(re, s) { const m = s.match(re); return m ? { q: quote(s, m.index, m[0].length), i: m.index, m } : null; }
function split(summary) {
  const p = flat(summary).split("☞").map(x => x.trim());
  if (p.length < 2) {
    /* 소상공인24 공고: '□ 지원대상 : …  □ 지원내용 : …' */
    const t = flat(summary), sec = re => { const m = t.match(re); if (!m) return ""; const rest = t.slice(m.index + m[0].length), e = rest.search(/\s(□|■|○|●|◦|\d{1,2}\.\s|신청\s*기간|지원\s*(규모|내용)|사업\s*내용|접수\s*방법|문의)/); return rest.slice(0, e < 0 ? 300 : Math.min(e, 400)).replace(/^[\s:：-]+/, "").trim(); };
    return { intro: t, target: sec(/(지원|신청|모집|참여)\s*(대상|자격)\s*[:：-]/), give: sec(/(지원|사업)\s*내용\s*[:：-]/) };
  }
  return { intro: p[0], target: p[1] || "", give: p.slice(2).join(" ") };
}

/* 창업·업력 조건: [{min,max,q}] (년). max는 '이내·미만·이하', min은 '이상·초과' */
function ages(s) {
  const out = [], ex = "(창업|업력|설립|사업자\\s*등록|개업|사업\\s*개시)";
  const num = "(\\d{1,2})\\s*(년|개월)";
  const add = (m, min, max) => out.push({ min, max, q: quote(s, m.index, m[0].length) });
  const y = (n, u) => u === "개월" ? n / 12 : +n;
  /* '입주 후 3개월 이내 사업자등록' 같은 앞으로의 기한은 업력이 아님 */
  let t = s.replace(/(입주|입점|선정|협약|계약|개시일)[^.○●□※☞\n]{0,20}?\d+\s*개월\s*(이내|미만|이하)|사업자\s*등록[을를은이]?\s*\d+\s*개월\s*(이내|미만|이하)/g, m => "#".repeat(m.length));
  t = t.replace(new RegExp(ex + "[^.○●□※☞]{0,18}?" + num + "\\s*(초과|이상)\\s*[^0-9.]{0,6}" + num + "\\s*(이내|미만|이하)", "g"), (...a) => { add({ index: a[a.length - 2], 0: a[0] }, y(a[2], a[3]), y(a[5], a[6])); return "#".repeat(a[0].length); });
  t.replace(new RegExp(ex + "[^.○●□※☞]{0,18}?" + num + "\\s*(이내|미만|이하|이상|초과|경과)", "g"), (...a) => {
    if (/고용|채용|출산/.test(a[0])) return a[0];
    const v = y(a[2], a[3]); /이상|초과|경과/.test(a[4]) ? add({ index: a[a.length - 2], 0: a[0] }, v, null) : add({ index: a[a.length - 2], 0: a[0] }, null, v); return a[0]; });
  t.replace(new RegExp(num + "\\s*(이내|미만|이하)[^.0-9]{0,8}?(초기|신규)?\\s*(창업|스타트업)", "g"), (...a) => { if (!/#/.test(a[0]) && !out.some(o => o.max === y(a[1], a[2]))) add({ index: a[a.length - 2], 0: a[0] }, null, y(a[1], a[2])); return a[0]; });
  return out;
}
/* 상시근로자 수 조건 */
function staff(s) {
  const out = [], re = /(상시\s*(근로자|종업원|고용)|종업원|근로자\s*수?|피보험자\s*수?|직원)[^.○●□※☞]{0,16}?(\d{1,4})\s*(인|명)\s*(이상|초과|미만|이하)(\s*[~∼]?\s*(\d{1,4})\s*(인|명)\s*(미만|이하))?/g;
  let m; while ((m = re.exec(s))) {
    const o = { min: null, max: null, q: quote(s, m.index, m[0].length) };
    const v = +m[3]; if (/이상|초과/.test(m[5])) o.min = v; else o.max = /미만/.test(m[5]) ? v - 1 : v;
    if (m[7]) o.max = /미만/.test(m[9]) ? +m[7] - 1 : +m[7];
    out.push(o);
  }
  return out;
}
const WON = { 천만: 0.1, 백만: 0.01, 억: 1, 만: 0.0001 };
/* 매출 상한·하한 (억 원) */
function sales(s) {
  const out = [], re = /매출(액)?[^.○●□※☞]{0,20}?([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만)\s*원?\s*(이하|미만|이상|초과)/g;
  let m; while ((m = re.exec(s))) {
    if (/감소/.test(m[0]) || /^[^.]{0,14}제외/.test(s.slice(m.index + m[0].length))) continue;
    const v = parseFloat(m[2].replace(/,/g, "")) * WON[m[3]];
    out.push({ min: /이상|초과/.test(m[4]) ? v : null, max: /이하|미만/.test(m[4]) ? v : null, q: quote(s, m.index, m[0].length) });
  }
  return out;
}
/* 지원 금액 한 줄: '최대 5천만원' */
function money(s) {
  const m = s.match(/(최대|한도|최고|업체당|기업당|과제당|사별)\s*[^.○●□※☞]{0,14}?([\d,.]+\s*(천|백|십)?\s*(억|만)?\s*(\d+\s*천)?\s*만?\s*원)(\s*(이내|한도|이하))?/) || s.match(/()([\d,.]+\s*(천|백)?\s*(억|만)\s*원)\s*(이내|한도|까지)/);
  if (!m) return "";
  /* 천원·백만원 표기를 만·억으로 */
  const t = m[2].replace(/\s+/g, ""), x = t.match(/^([\d,.]+)(천|백|십)?(억|만)?(\d+천)?만?원$/); if (!x) return "";
  let v = parseFloat(x[1].replace(/,/g, "")) * ({ 천: 1e3, 백: 100, 십: 10 }[x[2]] || 1) * ({ 억: 1e8, 만: 1e4 }[x[3]] || 1);
  if (x[4]) v += parseFloat(x[4]) * 1e7;
  if (/백만원$/.test(t) && !x[3]) v = parseFloat(x[1].replace(/,/g, "")) * 1e6;
  if (!(v >= 1e4)) return "";
  const e = Math.floor(v / 1e8), w = Math.round((v % 1e8) / 1e4);
  return "최대 " + (e ? e.toLocaleString("ko-KR") + "억" + (w ? " " : "") : "") + (w ? w.toLocaleString("ko-KR") + "만" : "") + " 원";
}

/* ---------- 공고 읽기 ---------- */
const cache = new WeakMap();
function read(n) {
  let f = cache.get(n); if (f) return f;
  const p = split(n.summary), title = flat(n.title), T = p.target, body = T || p.intro;
  f = { target: T, give: p.give, thin: !T && p.intro.length < 60, body };
  /* 지역 */
  f.sido = regionOf(n);
  if (!f.sido.length) { const r = sidosIn(title.replace(/^\s*\[[^\]]*\]/, "").slice(0, 60)); if (r.length && r.length < 9) { f.sido = r; f.fromTitle = true; } }
  /* '무안 도자 소공인특화지원센터'처럼 시·군 이름만 앞세운 지역 센터 공고 */
  const local = /(특화지원센터|집적지구|상권활성화)/.test(title) || /^[^.]{0,30}(집적지|상권)\s*(내|인근|안)/.test(T);
  if (local && !f.sido.length) {
    const w = title.replace(/^\s*\[[^\]]*\]\s*/, "").split(/[\s·ㆍ,(]+/).slice(0, 3), at = [];
    for (const k in SGG) for (const g of SGG[k]) if (g.length > 2 && (w.includes(g) || w.includes(g.slice(0, -1)))) at.push(k + " " + g);
    if (at.length === 1) { f.sido = [at[0].split(" ")[0]]; f.center = at; f.fromTitle = true; }
  }
  const K = n.cond || null; f.cond = K;
  if (K && K.sido.length && !regionOf(n).length) { f.sido = uniq(K.sido.concat(/소재|거주|권역|관내|주소|(경인|대경|동남|호남|충청|수도)권/.test(T.slice(0, 300)) ? sidosIn(T.slice(0, 300).replace(/경인권/g, "경기 인천")) : [])); f.fromTitle = false; }
  /* 전국으로 표시됐지만 제목·대상에 시·군·구가 나오는 공고 */
  if (K && !K.sido.length && !f.sido.length) {
    const s = title.slice(0, 40) + " \n" + T.slice(0, 160), at = [];
    for (const k in SGG) for (const g of SGG[k]) if (g.length > 2 && (new RegExp("(^|[^가-힣])" + g + "(?!장)").test(s) || new RegExp("\\(" + g.slice(0, -1) + "\\)|(^|[^가-힣])" + g.slice(0, -1) + "\\s*(소재|관내)").test(s))) at.push(k + " " + g);
    if (at.length === 1) { f.sido = [at[0].split(" ")[0]]; f.cityOnly = at; f.sidoSoft = true; }
  }
  if (local && f.fromTitle) { f.near = true; f.fromTitle = false; }
  const outside = /(타\s*지역|타지역|관외|타\s*시도).{0,24}(가능|참여|신청|포함|기업도)|지역\s*(제한\s*없|무관)|소재지\s*(제한\s*없|무관)|전국\s*(소재|중소|기업|단위)/.exec(body);
  f.anywhere = outside ? quote(body, outside.index, outside[0].length) : "";
  if (f.fromTitle && /(특별시|광역시|특별자치[시도]|[남북]도|경기도)\s*(내\s*)?(소상공인|소공인|중소|기업)/.test(title)) f.fromTitle = false;
  if (!f.sido.length && !T) { const m = p.intro.match(/(.{2,9})\s*(도내|관내|시내|소재)\s/); const r = m ? sidosIn(m[0]) : []; if (r.length) f.sido = r; }
  if (f.fromTitle && T) { const r = sidosIn(T.slice(0, 300)); if (r.some(x => f.sido.includes(x))) f.fromTitle = !/소재|관내|둔|두고|위치|거주/.test(T); }
  if (/비수도권/.test(body) && /수도권/.test(body.replace(/비수도권/g, "")) && !regionOf(n).length) { f.sido = []; f.bothCap = true; }
  if (!f.sido.length && T && !f.bothCap) { const r = sidosIn(T.slice(0, 400)); if (r.length && r.length < 9 && /소재|관내|지역|도내|시내|사업장|본사|공장|거주|주소/.test(T)) { f.sido = r; f.sidoSoft = !/소재|관내|둔|두고|위치/.test(T); } }
  const nonCap = hit(/비수도권/, body); f.nonCap = nonCap && !f.bothCap && !/비수도권\s*(우대|가점|우선)/.test(body) ? nonCap.q : "";
  const afterTag = title.replace(/^\s*\[[^\]]*\]\s*/, "");
  f.abroad = (T.slice(0, 200).match(/(베트남|중국|인도네시아|인도|태국|일본|미국|필리핀|말레이시아|싱가포르|우즈베키스탄|캄보디아|몽골|해외)\s*현지\s*(\([^)]*\))?\s*(에\s*)?(소재|진출한|제조기업|기업|법인|공장)[^\n]{0,40}/) || [""])[0];
  f.sgg = f.sido.length ? sggIn(afterTag.slice(0, 14), f.sido) : [];
  if (!f.sgg.length && f.sido.length && T && !/도내|시\s*전역|전\s*시군/.test(T.slice(0, 160)))
    f.sgg = sggIn(T.slice(0, 260).replace(/[^가-힣 ]/g, " "), f.sido).filter(x => new RegExp(x.split(" ")[1].slice(0, -1) + "(시|군|구)?\\s*(관내|소재|에|내|지역|로|안|의|를|이|\\(|에서)").test(T));
  if (f.center) f.sgg = []; if (f.cityOnly) f.sgg = f.cityOnly;
  if (/^\s*[-○●□*]?\s*(서울특별시|[가-힣]{2}광역시|[가-힣]{2,4}특별자치[시도]|경기도|[가-힣]{3}도)\s*(내\s*)?(소상공인|소공인|중소기업|기업)/.test(T)) { f.sidoSoft = false; f.fromTitle = false; }
  const had = T.replace(/※[^\n]*/g, " ").match(/[^\n]{0,40}(지정된|지정받은|(^|[^미])선정된|추천받은|[^미]선정\s*기업(?![은에이의]))[^\n]{0,24}/);
  if (K && K.sido.length) { f.sidoSoft = false; f.fromTitle = false; }
  f.had = had && T.replace(/※[^\n]*/g, " ").indexOf(had[0]) < 220 ? had[0].trim() : "";
  f.regQ = (hit(/[^.○●□※☞-]{0,30}(소재|관내|도내|시내|구내|둔|거주)[^.○●□※☞-]{0,14}/, T) || {}).q || "";
  if (K && !f.regQ && K.sido.length) f.regQ = "K-Startup 표시: 지역 " + K.sido.join("·");
  /* 누구를 뽑는 공고인가 */
  const forFirms = /참여\s*기업|수혜\s*기업|지원\s*기업|희망\s*기업|신청\s*기업|소상공인\s*(모집|\d차)|소공인\s*모집/.test(title);
  const agency = hit(/(멘토|운영|교육|전문|위탁|수행|관리|평가|심화\s*교육)\s*기관[^,]{0,12}(모집|선정|등록|신청|공모)|운영사업자|수행사\s*(모집|선정)|용역|평가\s*위원|강사\s*모집|컨설턴트\s*모집|전문가\s*(모집|등록)|멘토\s*모집|위탁\s*운영/, title);
  const lead = hit(/주관\s*기관|공급\s*(기업|업체)|운영사(?!업)/, title);
  f.agency = agency && !forFirms ? agency.q : ""; f.lead = !f.agency && lead && !forFirms ? lead.q : "";
  const person = hit(/구직자|대학\s*\(?원?\)?생|교육생|수강생|취업|채용\s*공고|서포터즈|체험단|시민|근로자\s*모집|참여자\(멘티\)|인턴\s*모집/, title);
  f.person = person && !/기업/.test(title) ? person.q : "";
  /* 규모 */
  const S = {}, B = body;
  if (/소상공인|소공인|자영업/.test(B + (T ? "" : title))) S.micro = 1;
  if (/중소\s*[ㆍ·,/ ]?\s*(중견|벤처)?\s*(제조)?\s*(기업|업체|제조)|중소기업|기업체|벤처기업/.test(B)) S.sme = 1;
  if (/중견\s*기업|중소\s*[ㆍ·,/]\s*중견|중견ㆍ/.test(B)) S.large = 1;
  if (/예비\s*창업|창업\s*(예정자|희망자|을\s*희망|을\s*준비|준비)|창업예정|\(예비\)\s*창업|예비\s*\([^)]*\)?\s*창업/.test(B + " " + title)) S.pre = 1;
  if (/(^|[^가-힣])(기업|업체|법인|사업자|스타트업|사업장|창업기업|창업자)|제조(업체|기업)|수출기업|[가-힣](기업|업체)(?=[\s,ㆍ)(※-]|$)/.test(B)) S.firm = 1;
  f.size = S;
  f.microOnly = S.micro && !S.sme && !S.large && !/소기업|기업체/.test(B) ? (hit(/소상공인|소공인|자영업/, B) || hit(/소상공인|소공인/, title) || {}).q || "소상공인" : "";
  f.largeOnly = !S.sme && !S.micro && /대기업|중견/.test(B) && !/중소|스타트업|창업|제외|이전\s*기업/.test(B) ? (hit(/대기업|중견기업/, B) || {}).q || "" : "";
  f.noMicro = (hit(/(소상공인|소기업)[^.]{0,8}(제외|불가|지원\s*불가)/, B) || {}).q || "";
  f.preOnly = S.pre && !S.micro && !S.sme && !ages(B).length && !/기창업|창업\s*기업|창업기업|초기\s*창업|창업자(?!.{0,3}예정)|기업|스타트업|법인|업체/.test(B.replace(/예비\s*창업(자|기업)?/g, "").replace(/중소기업창업/g, "")) ? (hit(/예비\s*창업|창업/, B) || {}).q || "예비창업자" : "";
  f.age = ages(B + (T ? "" : " " + title)); f.staff = staff(B); f.sales = sales(B);
  f.ageAlt = f.age.length > 0 && B.split(/\s-\s|[①-⑩※]|\s\/\s/).filter(x => /중소기업|소상공인|기업\s*$/.test(x) && !/지원분야|중점|우대|자세한|기준|확인|제외|불가/.test(x) && !ages(x).length).length > 0;
  if (f.age.length && /\d+\s*년\s*(이내|이하|미만)?\s*(까지)?\s*인정|신산업.{0,16}10\s*년/.test(B)) f.ageAlt = true;
  f.staffAlt = /미만[^.]{0,16}(가능|참여)|우선\s*지원/.test(B);
  f.or = /또는|중\s*(하나|1개|한\s*가지|어느)|하나\s*이상|어느\s*하나/.test(B);
  /* 자격 */
  f.traits = {};
  for (const k in TRAITS) {
    const h = hit(TRAITS[k][1], B) || (T ? null : hit(TRAITS[k][1], title)); if (!h) continue;
    const near = B.slice(Math.max(0, h.i - 14), h.i + h.m[0].length + 26);
    const soft = /우대|가점|우선|포함|가능|등(?![록])|도\s*(참여|신청)|및|또는|,|ㆍ|\//.test(near.replace(h.m[0], " "));
    f.traits[k] = { q: h.q, soft: soft || f.or, title: TRAITS[k][1].test(title) };
  }
  f.startup = /창업|스타트업|초기\s*기업/.test(title + " " + T);
  if (K && K.young && !(f.traits.youth && !f.traits.youth.soft)) f.traits.youth = { q: "K-Startup 표시: 대표 연령 만 39세 이하", soft: false, title: false };
  if (K && K.old && !f.traits.senior) f.traits.senior = { q: "K-Startup 표시: 대표 연령 만 40세 이상", soft: false, title: false };
  /* 업종: 제목·지원대상에서 */
  f.ind = {};
  for (const k in INDS) { const a = INDS[k][1].test(title), h = T ? hit(INDS[k][1], T.slice(0, 500)) : null; if (a || h) {
    const tail = a ? title.slice(title.search(INDS[k][1])).slice(0, 26) : "";
    const list = h && /등/.test(T.slice(h.i, h.i + 60)) && Object.keys(INDS).filter(z => INDS[z][1].test(T.slice(0, 500))).length > 2;
    /* 지원 대상에 업종이 적혀 있으면 조건으로 보고, 제목에만 있으면 대상이 비었거나 '○○기업'일 때만 조건으로 봄 */
    f.ind[k] = { title: a, q: h ? h.q : flat(title), hard: h ? !list && !/전\s*(산업|분야|업종)|수요\s*기업|제한\s*없/.test(T) : !T || !/중소|중견|소상공인|기업|업체|사업자/.test(T) || /^[^\s]{0,8}\s?(기업|업체|분야\s*기업)/.test(tail) };
  } }
  if (f.ind.mfg && !f.ind.mfg.title && !/(제조업?체?|제조\s*(중소)?기업|공장)[^.]{0,24}(기업|업체|소재|영위|운영|등록|보유|둔|에\s*한|로\s*등록)|중소\s*제조/.test(T)) f.ind.mfg.weak = true;
  /* 지원 유형 */
  const G = title + " " + (n.field || n.cat || "") + " " + p.give + " " + (p.give ? "" : p.intro);
  f.needs = Object.keys(NEEDS).filter(k => NEEDS[k][1].test(G));
  f.main = Object.keys(NEEDS).filter(k => NEEDS[k][1].test(title));
  if (K) { const w = KIND.filter(x => x[0].test(K.kind || "")).map(x => x[1]); f.needs = uniq(f.needs.concat(w)); f.main = uniq(f.main.concat(w)); }
  f.money = money(p.give || p.intro);
  f.all = (title + " " + flat(n.summary) + " " + (n.dept || "") + " " + (n.org || n.agency || "") + " " + (n.field || n.cat || "") + " " + (n.tags || []).join(" ")).toLowerCase();
  cache.set(n, f); return f;
}

/* ---------- 판정 ---------- */
function years(c, day) {
  if (!c.founded) return null;
  const a = new Date(c.founded + "T00:00:00Z"), b = new Date(day + "T00:00:00Z");
  return (b - a) / 864e5 / 365.2425;
}
const fmtY = y => y < 1 ? Math.max(0, Math.floor(y * 12)) + "개월" : Math.floor(y) + "년";
const ro = s => { const j = (s.charCodeAt(s.length - 1) - 44032) % 28; return j > 0 && j !== 8 ? "으로" : "로"; };
function judge(c, n, day) {
  const f = read(n), K = f.cond, why = [], add = (k, v, t, q) => why.push({ k, v, t, q: q || "" });
  day = day || new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  const pre = c.size === "pre", traits = c.traits || [], inds = c.inds || [];
  const places = [c.region, ...(c.more || [])].filter(Boolean).map(s => { const [a, b] = s.split(" "); return { a, b: b || "" }; });

  /* 모집 대상 */
  if (f.agency) add("모집 대상", "no", "사업을 맡을 기관이나 전문가를 뽑는 공고", f.agency);
  else if (f.lead) add("모집 대상", "ask", "주관기관·공급기업을 뽑는 공고일 수 있음", f.lead);
  if (f.had && !f.agency && !f.lead) add("모집 대상", "ask", "이미 지정·선정된 곳만 받는지 확인", f.had);
  if (f.person) add("모집 대상", "ask", "개인을 모집하는 공고일 수 있음", f.person);
  else if (K && !K.firm && !pre) add("모집 대상", "ask", "기업이 아닌 개인·학교 대상으로 표시됨", "K-Startup 표시: 신청 대상에 기업 없음");

  /* 지역 */
  if (f.sido.length) {
    const q = f.regQ, name = f.sgg.length ? f.sgg.map(x => x.split(" ")[1] ? x : x).join(", ") : f.sido.join("·");
    if (!places.length) add("지역", "ask", name + " 공고 — 고객사 지역이 비어 있음", q);
    else {
      const same = places.filter(p => f.sido.includes(p.a));
      const fit = f.sgg.length ? same.filter(p => f.sgg.includes(p.a + " " + p.b)) : same;
      const open = f.sgg.length ? same.filter(p => !p.b && SGG[p.a].length) : [];
      const main = places[0], onlyBranch = l => l.length && !l.includes(main);
      if (f.near && fit.length) add("지역", "ask", (f.center ? f.center[0] : name) + " 지역 센터 — 집적지 안이나 가까운 곳인지 확인", q);
      else if (fit.length) add("지역", onlyBranch(fit) && /본사|본점|주\s*사무소/.test(f.body) && !/공장|지사|지점|연구소|사업장/.test(f.body) ? "ask" : "ok", name + (onlyBranch(fit) ? " (추가 사업장)" : ""), q);
      else if (open.length) add("지역", "ask", name + " 대상 — 고객사 시·군·구를 넣으면 판정할 수 있음", q);
      else if (f.anywhere) add("지역", "ask", name + " 공고지만 다른 지역도 될 수 있음", f.anywhere);
      else if (f.sidoSoft || f.fromTitle) add("지역", "ask", name + " 관련 공고 — 소재지 조건 확인", q);
      else if (/이전\)?\s*(예정|희망|기업|을|(이\s*)?가능)|기업\s*유치/.test(f.body)) add("지역", "ask", name + ro(name) + " 옮길 예정인 기업도 될 수 있음", q);
      else if (K && !K.sido.length) add("지역", "ask", name + " 관련 공고지만 K-Startup에는 전국으로 표시됨", q);
      else if (K && /공간/.test(K.kind) && same.length) add("지역", "ask", name + "에 입주하는 공고", q);
      else if (K && /공간/.test(K.kind)) add("지역", "no", name + "에 입주할 곳을 뽑는 공고 (고객사는 " + places.map(p => (p.a + " " + p.b).trim()).join(", ") + ")", q);
      else add("지역", "no", (f.center ? f.center[0] : name) + " 대상 (고객사는 " + places.map(p => (p.a + " " + p.b).trim()).join(", ") + ")", q);
    }
  } else if (f.nonCap && places.length) {
    if (places.some(p => !CAPITAL.includes(p.a))) add("지역", "ok", "비수도권", f.nonCap); else add("지역", "ask", "비수도권 조건이 있음", f.nonCap);
  } else if (f.abroad) add("지역", "ask", "해외 현지 사업장 대상인지 확인", f.abroad);
  else add("지역", "ok", "지역 제한이 적혀 있지 않음");

  /* 창업 여부와 업력 */
  const KQ = K ? "K-Startup 표시: 창업 기간 " + [K.pre ? "예비창업자" : "", K.years.length ? K.years.map(x => x + "년").join("·") + " 미만" : ""].filter(Boolean).join(", ") : "", top = K && K.years.length ? K.years[K.years.length - 1] : 0;
  /* 표시된 구간이 1년 미만부터가 아니면(예: 5년·7년 미만) 그 앞 구간은 대상이 아닐 수 있음 */
  const low = K && !K.pre && K.years.length > 1 && K.years[0] > 1 ? ({ 2: 1, 3: 2, 5: 3, 7: 5, 10: 7 })[K.years[0]] || 0 : 0;
  if (pre && K && (K.pre || top)) {
    if (K.pre && !f.size.pre && (f.size.sme || f.size.micro || f.size.large)) add("업력", "ask", "K-Startup에는 예비창업자도 되는 것으로 표시됨 — 공고문 확인", KQ);
    else if (K.pre) add("업력", "ok", "예비창업자 가능", KQ);
    else if (f.size.pre) add("업력", "ask", "예비창업자가 되는지 확인 — 글과 K-Startup 표시가 다름", KQ);
    else add("업력", "no", "창업한 기업 대상", KQ);
  } else if (pre) {
    if (f.size.pre) add("업력", "ok", "예비창업자 가능");
    else if (/개인(?!정보|서비스|사업자|위치|용)/.test(f.body)) add("업력", "ask", "개인도 되는지 확인", (hit(/개인(?!정보|서비스|사업자|위치|용)/, f.body) || {}).q);
    else if (f.size.firm || f.size.sme || f.size.micro || f.age.length) add("업력", "no", "사업자등록을 한 기업 대상", f.target.slice(0, 80));
    else add("업력", "ask", "예비창업자가 되는지 확인");
  } else if (f.preOnly && !top) add("업력", "no", "예비창업자만 대상", f.preOnly);
  else if (K && K.pre && !top) add("업력", f.age.length || f.size.sme || f.size.micro ? "ask" : "no", "예비창업자 대상", KQ);
  else if (K && top && !f.age.length) {
    const y = years(c, day);
    /* 창업 기간을 모두 고른 공고: 창업을 내세우지 않으면 업력을 따지지 않는 것으로 봄 */
    if (K.years.length > 5 && !f.startup) add("업력", "ok", "창업 기간을 따지지 않음", KQ);
    else if (y == null) { if (top < 10) add("업력", "ask", "창업 " + top + "년 미만 — 고객사 설립일이 비어 있음", KQ); }
    else if (y >= top) add("업력", top < 10 ? "no" : "ask", "창업 " + top + "년 미만" + (top < 10 ? "" : "까지 표시됨 — 그 이상도 되는지 확인") + " (현재 " + fmtY(y) + ")", KQ);
    else if (y < low) add("업력", "ask", "창업 " + low + "년이 지난 기업 대상일 수 있음 (현재 " + fmtY(y) + ")", KQ);
    else add("업력", "ok", "창업 " + top + "년 미만 (현재 " + fmtY(y) + ")", KQ);
  }
  else if (f.age.length) {
    const y = years(c, day);
    const say = a => (a.min != null ? (a.min < 1 ? a.min * 12 + "개월" : a.min + "년") + " 이상" : "") + (a.max != null ? (a.min != null ? " " : "") + (a.max < 1 ? a.max * 12 + "개월" : a.max + "년") + " 이내" : "");
    const txt = uniq(f.age.map(say)).join(" / ");
    if (y == null) add("업력", "ask", txt + " — 고객사 설립일이 비어 있음", f.age[0].q);
    else {
      const fit = f.age.filter(a => (a.min == null || y >= a.min) && (a.max == null || y < a.max));
      const over = top && y >= top && top < 10;
      if (fit.length && over) add("업력", "ask", txt + " (현재 " + fmtY(y) + ") — K-Startup 표시와 다름", KQ);
      else if (!fit.length && top && y < top && y >= low) add("업력", "ask", txt + " (현재 " + fmtY(y) + ") — K-Startup에는 창업 " + top + "년 미만까지로 표시됨", f.age[0].q);
      else if (fit.length) add("업력", fit.length === f.age.length || f.age.length === 1 ? "ok" : "ask", txt + " (현재 " + fmtY(y) + ")", fit[0].q);
      else add("업력", f.age.length > 1 || f.ageAlt || (f.or && f.size.firm && !f.size.pre) ? "ask" : "no", txt + " (현재 " + fmtY(y) + ")", f.age[0].q);
    }
  }

  /* 규모 */
  if (!pre && c.size) {
    if (f.microOnly) {
      if (c.size === "micro") add("규모", "ok", "소상공인", f.microOnly);
      else add("규모", "no", "소상공인 대상", f.microOnly);
    } else if (c.size === "micro" && f.noMicro) add("규모", "no", "소상공인 제외", f.noMicro);
    else if (c.size === "large") { if (f.size.large || f.largeOnly) add("규모", "ok", "중견기업 가능"); else if (f.size.sme || f.size.micro) add("규모", "no", "중소기업 대상"); }
    else if (f.largeOnly) add("규모", "no", "중견·대기업 대상", f.largeOnly);
    else if (f.size.sme) add("규모", "ok", "중소기업");
  } else if (!pre && f.microOnly) add("규모", "ask", "소상공인 대상 — 고객사 규모가 비어 있음", f.microOnly);

  /* 인원·매출 */
  if (!pre && f.staff.length && !(f.size.micro && f.staff.some(s => s.max === 4 || s.max === 9))) {
    const s = f.staff, say = a => (a.min != null ? a.min + "명 이상" : "") + (a.max != null ? (a.min != null ? " " : "") + a.max + "명 이하" : "");
    if (c.staff == null || c.staff === "") add("인원", "ask", s.map(say).join(" / ") + " — 고객사 인원이 비어 있음", s[0].q);
    else { const ok = s.filter(a => (a.min == null || c.staff >= a.min) && (a.max == null || c.staff <= a.max));
      add("인원", ok.length === s.length ? "ok" : ok.length || s.length > 1 || f.or || f.staffAlt ? "ask" : "no", s.map(say).join(" / ") + " (현재 " + c.staff + "명)", s[0].q); }
  }
  if (!pre && f.sales.length) {
    const s = f.sales, won = v => v >= 1 ? +v.toFixed(1) + "억 원" : Math.round(v * 1e4).toLocaleString() + "만 원", say = a => (a.min != null ? won(a.min) + " 이상" : "") + (a.max != null ? won(a.max) + " 이하" : "");
    if (c.sales == null || c.sales === "") add("매출", "ask", s.map(say).join(" / ") + " — 고객사 매출이 비어 있음", s[0].q);
    else { const ok = s.filter(a => (a.min == null || c.sales >= a.min) && (a.max == null || c.sales <= a.max));
      add("매출", ok.length === s.length ? "ok" : ok.length || s.length > 1 || f.or ? "ask" : "no", s.map(say).join(" / ") + " (현재 " + won(+c.sales) + ")", s[0].q); }
  }

  /* 자격 */
  for (const k in f.traits) {
    const t = f.traits[k], has = traits.includes(k), nm = TRAITS[k][0];
    if (has) add("자격", "ok", nm, t.q);
    else if (t.title && !t.soft && k !== "exporter" && k !== "ipown") add("자격", "no", nm + " 대상", t.q);
    else if (!t.soft && k !== "exporter") add("자격", "ask", nm + "인지 확인", t.q);
    else if (k === "exporter" && !t.soft) add("자격", "ask", "수출 실적 확인", t.q);
  }

  /* 업종 */
  const ik = Object.keys(f.ind).filter(k => !f.ind[k].weak);
  if (ik.length) {
    const mine = ik.filter(k => inds.includes(k)), names = ik.map(k => INDS[k][0]).join("·");
    if (!inds.length) add("업종", "ask", names + " 관련 — 고객사 업종이 비어 있음", f.ind[ik[0]].q);
    else if (mine.length) {
      const other = ik.filter(k => k !== "mfg" && !inds.includes(k) && f.ind[k].hard);
      if (mine.length === 1 && mine[0] === "mfg" && other.length) add("업종", f.ind[other[0]].title && !f.lead ? "no" : "ask", other.map(k => INDS[k][0]).join("·") + " 분야 제조", f.ind[other[0]].q);
      else if (f.ind.mfg && !f.ind.mfg.weak && !inds.includes("mfg")) add("업종", "ask", "제조 조건이 함께 있음", f.ind.mfg.q);
      else add("업종", "ok", mine.map(k => INDS[k][0]).join("·"), f.ind[mine[0]].q);
    } else {
      add("업종", ik.some(k => f.ind[k].hard) && !f.lead ? "no" : "ask", names + " 분야", f.ind[ik[0]].q);
    }
  }
  if (f.thin) add("지원 대상", "ask", "공고 요약에 지원 대상이 적혀 있지 않음");

  /* 제외어 */
  const bad = words(c.not).filter(w => f.all.replace(/\s/g, "").includes(w));
  if (bad.length) add("제외어", "no", "'" + bad.join("', '") + "'이 들어 있음");

  /* 관련도: 필요한 지원·키워드·업종 */
  const need = c.needs || [], mNeed = f.needs.filter(k => need.includes(k)), kw = words(c.keys).filter(w => f.all.replace(/\s/g, "").includes(w));
  let score = 0;
  for (const k of mNeed) score += f.main.includes(k) ? 3 : 1.5;
  score += kw.length * 4;
  if (inds.length && Object.keys(f.ind).some(k => inds.includes(k))) score += 1.5;
  if (f.sgg.length && why.some(w => w.k === "지역" && w.v === "ok")) score += 1; else if (f.sido.length && why.some(w => w.k === "지역" && w.v === "ok")) score += .7;
  if (Object.keys(f.traits).some(k => traits.includes(k))) score += 1.5;
  const v = why.some(w => w.v === "no") ? "no" : why.some(w => w.v === "ask") ? "ask" : "ok";
  return { v, why, score, needs: mNeed, keys: kw, wanted: !need.length || mNeed.length > 0 || kw.length > 0 };
}
const words = s => uniq(String(s || "").toLowerCase().split(/[,\n;]+/).map(x => x.replace(/\s+/g, "")).filter(x => x.length > 1));

return { SIDO: SGG, FULL, NEEDS, INDS, TRAITS, SIZES, read, judge, regionOf, sidosIn, sggIn, ages, staff, sales, money, split, years, fmtY };
});
