/* 기업 자료 읽기 — 홈페이지·기사·재무자료의 글에서 고객사 조건을 찾아냄 (화면과 시험이 함께 씀)
 *
 *   IN.scan(글, {src, name, date})   [{k, v, q, c, y}]  k 항목 · v 값 · q 근거 문장 · c 확신(0~1) · y 기준 연도
 *   IN.merge([scan 결과 …])          { one:{항목:[후보…]}, many:{항목:[후보…]} }  후보 {v, c, y, from:[{src,q}]}
 *
 * 원칙: 읽은 값은 언제나 근거 문장과 함께 보여 주고, 넣을지는 사람이 고른다. 목표·예상치, 다른 회사 이야기로 보이는 값은 확신을 낮춘다.
 */
(function (root, make) { const node = typeof module === "object" && module.exports; const m = make(node ? require("./match.js") : root.MX); if (node) module.exports = m; else root.IN = m; })
(typeof self !== "undefined" ? self : this, function (MX) {
"use strict";
const uniq = a => [...new Set(a)];
/* 사업자등록증·표에서는 "업 태", "개 업 연 월 일"처럼 띄어 쓰므로 글자 사이 빈칸을 허용 */
const loose = s => s.split("|").map(w => [...w].join("[ ]*")).join("|");
const SEP = "[\\s:：|·\\-–=]*";

function norm(t) {
  return String(t || "").normalize("NFC").replace(/\r\n?/g, "\n").replace(/[\u00a0\u3000\t\u200b\ufeff]/g, " ")
    .replace(/!\[([^\]]*)\]\([^)\s]*\)/g, " $1 ").replace(/\[([^\]\n]*)\]\((?:[^()\s]|\([^)\s]*\))*(?:\s+"[^"]*")?\)/g, "$1")
    .replace(/\*\*|__|^#+\s*/gm, "").replace(/[∙•‧･]/g, "·").replace(/[（]/g, "(").replace(/[）]/g, ")").replace(/[，]/g, ",")
    .replace(/㈜/g, "(주)").replace(/^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*$/gm, "").replace(/[ ]{2,}/g, " ").replace(/\n[ ]+/g, "\n").replace(/\n{3,}/g, "\n\n");
}
/* 주민등록번호·법인등록번호·전화번호·메일은 근거 문장에 남기지 않음 */
const mask = s => s.replace(/\d{6}\s*-\s*[\d*]{7}/g, "******-*******").replace(/01\d[-. ]?\d{3,4}[-. ]?\d{4}/g, "휴대전화").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "메일");
function quote(t, i, len) {
  let a = Math.max(0, i - 34), b = Math.min(t.length, i + len + 34);
  const nl = t.lastIndexOf("\n", i - 1); if (nl >= a) a = nl + 1; const p = t.slice(a, i).search(/[^\n.]*$/), e = t.slice(i + len, b).search(/\n|다\./);
  if (p > 0 && i - a - p > 2) a += p; if (e >= 0) b = i + len + e + (t[i + len + e] === "\n" ? 0 : 2);
  return mask(t.slice(a, b)).replace(/[\s|]+/g, " ").trim();
}
const around = (t, i, before, after) => t.slice(Math.max(0, i - before), i + after);
const clause = (t, i, len, b, a) => { const x = t.slice(Math.max(0, i - b), i).split(/\n|다\.\s/).pop(), y = t.slice(i + len, i + len + a).split(/\n|다\.(?:\s|$)/)[0]; return x + t.slice(i, i + len) + y; };
const sentence = (t, i) => { const a = Math.max(t.lastIndexOf("\n", i - 1), t.lastIndexOf("다. ", i - 1) + 1), e = t.slice(i).search(/\n|다\.(\s|$)/); return t.slice(Math.max(0, a), e < 0 ? i + 160 : i + e + 2); };

/* ---------- 금액 → 억 원 ---------- */
const UNIT = { 조: 1e12, 천억: 1e11, 백억: 1e10, 십억: 1e9, 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3, "": 1 };
const AMT = "(?:\\d[\\d,]*(?:\\.\\d+)?\\s*(?:조|천억|백억|십억|억|천만|백만|만|천)\\s*(?:여\\s*)?){1,3}원?|\\d[\\d,]{6,}\\s*원";
function won(s) {
  let sum = 0; const re = /(\d[\d,]*(?:\.\d+)?)\s*(조|천억|백억|십억|억|천만|백만|만|천)?/g; let m;
  while ((m = re.exec(s))) sum += parseFloat(m[1].replace(/,/g, "")) * UNIT[m[2] || ""];
  return sum;
}
const eok = w => { const v = w / 1e8; return v >= 100 ? Math.round(v) : v >= 1 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100; };

/* ---------- 날짜 ---------- */
const DATE = "((?:19|20)\\d{2})\\s*(?:년|[.\\-/])?\\s*(?:(1[0-2]|0?[1-9])\\s*(?:월|[.\\-/]|(?=\\s|$|\\D))\\s*(?:(3[01]|[12]\\d|0?[1-9])(?!\\d)\\s*일?)?)?";
const iso = (y, m, d) => y + "-" + String(m || 1).padStart(2, "0") + "-" + String(d || 1).padStart(2, "0");

/* ---------- 지역 ---------- */
const FULL = MX.FULL, SGG = MX.SIDO;
const SIDO_RE = "(" + Object.keys(FULL).concat(Object.keys(SGG).map(k => k + "시?")).sort((a, b) => b.length - a.length).join("|") + ")";
const OWN = {}; for (const k in SGG) for (const g of SGG[k]) if (g.length > 2) OWN[g] = OWN[g] ? "x" : k;
const BRANCH = /(?:제\s*\d\s*)?공장|연구소|연구센터|지사|지점|영업소|물류|지부|캠퍼스|R&D\s*센터|사무소/g, MAIN = /본사|본점|본\s*사|주\s*소|소\s*재\s*지|사\s*업\s*장|위치/g;
const last = (re, s) => { let m, r = -1; re.lastIndex = 0; while ((m = re.exec(s))) r = m.index; return r; };
function places(t, add) {
  const seen = []; let m;
  const re = new RegExp("(^|[^가-힣])" + SIDO_RE + "(?=[^가-힣]|[가-힣]{1,4}[시군구]|에|의|내)", "g");
  const hit = (i, len, a, g, addr) => {
    let c0 = 0;
    const before = t.slice(Math.max(0, i - 48), i), cut = before.split("\n"), line = /[^\s|:·\-]/.test(cut[cut.length - 1]) || cut.length < 2 ? cut[cut.length - 1] : (cut.filter(x => /[^\s|]/.test(x)).pop() || ""), after = t.slice(i + len, i + len + 26);
    if (/세무서|관할|은행|발급기관/.test(before.slice(-46)) && !/본사|본점|사업장\s*소재지/.test(before.slice(-14))) return;
    if (/^\s*(특별시|광역시|도|시|군|구)?\s*(시?청|군청|구청|도지사|시장|군수|테크노파크|대학|경찰|신용보증|교육청|상공회의소|병원|경제진흥|창조경제|의회|세무서|지방|신보)/.test(after)) return;
    if (!addr && /^[^\n]{0,24}(선정|우수\s*기업|유망\s*기업|수상|표창|지정|인증|협약|박람회|전시|대회|공모)/.test(after)) c0 = .15;
    const b = last(BRANCH, line), h = last(MAIN, line); let c = c0 || (addr ? .7 : .3), more = false; if (c0) return void seen.push({ i, v: g ? a + " " + g : a, c, more, addr, q: quote(t, i, len + 6) });
    const tail = after.slice(0, 22);
    if (h >= 0 && h > b) c = addr ? .92 : .85; else if (b >= 0 && b > h && line.length - b < 26) { more = true; c = addr ? .8 : .6; }
    else if (/^[^.\n]{0,10}(에\s*)?(본사|본점|소재|위치|둥지|자리)/.test(tail)) c = .82;
    else if (/^[^.\n]{0,10}(에\s*)?(제\s*\d\s*)?(공장|연구소|지사)/.test(tail)) { more = true; c = .6; }
    seen.push({ i, v: g ? a + " " + g : a, c, more, addr, q: quote(t, i, len + 6) });
  };
  while ((m = re.exec(t))) {
    const i = m.index + m[1].length; let a = FULL[m[2]] || m[2].replace(/시$/, ""); const rest = t.slice(i + m[2].length, i + m[2].length + 16);
    if (!SGG[a]) continue;
    const g = (rest.match(/^[\s·>,]*([가-힣]{1,4}[시군구])(?![가-힣]*(청|장\s))/) || [])[1] || ""; let gg = SGG[a].includes(g) ? g : "";
    const full = t.slice(i, i + 60);
    if (a === "광주" && /경기도?\s*$/.test(t.slice(Math.max(0, i - 5), i))) { a = "경기"; gg = "광주시"; }
    hit(i, m[2].length + (gg ? rest.indexOf(gg) + gg.length : 0), a, gg, /(로|길)\s*\d|[동리가]\s*\d|\d번길|(읍|면)\s/.test(full.split("\n")[0]));
  }
  if (!seen.some(s => s.c >= .5)) {
    const r2 = /(^|[^가-힣])([가-힣]{2,4}[시군])(?=\s|에|의|$)/g;
    while ((m = r2.exec(t))) { const a = OWN[m[2]]; if (a && a !== "x") hit(m.index + m[1].length, m[2].length, a, m[2], /(로|길)\s*\d|[동리]\s*\d|(읍|면)\s/.test(t.slice(m.index, m.index + 60).split("\n")[0])); }
  }
  /* 본사 표시가 없는 주소가 여럿이면 처음 것을 본사로 */
  const main = seen.filter(s => !s.more).sort((a, b) => b.c - a.c || a.i - b.i)[0];
  for (const s of seen) {
    if (s.more || (main && s !== main && s.addr && s.v !== main.v && main.c >= .7 && s.c >= .7 && !seen.some(z => z.more && z.v === s.v))) { if (!main || s.v !== main.v) add("more", s.v, s.q, s.more ? s.c : .4); }
    if (!s.more) add("region", s.v, s.q, s.c);
  }
}

const SURNAME = /^(남궁|황보|제갈|선우|사공|서문|독고|[김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육맹제모탁국어은편용예경봉부태목형피감빈동호범좌팽승])/;

/* ---------- 자격 ---------- */
const TRAIT = {
  venture: [/벤처\s*기업\s*(확인|인증|등록|지정|선정)|벤처\s*(확인|인증)/g, /벤처기업(?!부|협회|인|센터|투자)/g],
  inno: [/이노비즈\s*(기업)?\s*(인증|선정|확인|획득|A)|기술혁신형\s*중소기업|INNO-?BIZ/gi, /이노비즈(?!\s*협회)/g],
  main: [/메인비즈\s*(기업)?\s*(인증|선정|확인|획득)|경영혁신형\s*중소기업|MAIN-?BIZ/gi, /메인비즈(?!\s*협회)/g],
  lab: [/(기업)?\s*부설\s*연구소|연구개발\s*전담\s*부서/g],
  ipown: [/특허\s*(제\s*\d|등록|\d+\s*(여\s*)?건|보유|취득|획득)|특허증|등록\s*특허|상표\s*등록|디자인\s*등록|특허(권)?(를|을)?\s*(다수\s*)?(보유|등록|취득|획득)/g, /특허(를|을)?\s*출원|출원\s*(\d+\s*건|완료)/g],
  exporter: [/수출\s*(실적|의\s*탑|탑|유망|강소|액)|\d+\s*(여\s*)?개국(에|으로)?.{0,8}수출|수출.{0,10}\d+\s*(만|백만|천만)?\s*(불|달러)|\d+\s*(만|백만|천만)\s*(불|달러).{0,8}수출/g, /수출\s*(중|하고|기업)/g],
  women: [/여성\s*기업/g], disabled: [/장애인\s*기업/g], social: [/(예비)?\s*사회적\s*기업|마을\s*기업|협동조합/g], foreign: [/외국인\s*투자\s*기업/g], root: [/뿌리\s*기업/g]
};
const IND2 = { semi: /전자\s*(제품|부품|기기|장비)|전기[·,]\s*전자|계측/, it: /앱\s*개발|웹\s*개발|솔루션\s*(개발|기업)|응용\s*소프트웨어|시스템\s*통합/, mfg: /제조|생산/, retail: /도매|소매|음식|미용업|숙박/, build: /건설업|공사업/, bio: /의료기기/ };

function scan(raw, o) {
  o = o || {}; const t = norm(raw), out = [], today = (o.day || new Date(Date.now() + 9 * 36e5).toISOString()).slice(0, 10), Y = +today.slice(0, 4);
  const core = s => String(s || "").replace(/\(주\)|주식회사|\(유\)|유한회사|㈜|\s/g, "");
  const nm = core(o.name), tt = nm && t.replace(/\s/g, "").includes(nm) ? nm : "";
  const names = []; if (tt) { const re = new RegExp([...tt].map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s*"), "g"); let m; while ((m = re.exec(t)) && names.length < 400) names.push(m.index); }
  const add = (k, v, q, c, y) => { if (v !== "" && v != null) out.push({ k, v, q, c, ...(y ? { y } : {}) }); };
  /* 문장 속 값은 회사 이름이 가까이 있는지 봄 — 기사 한 편에 여러 회사가 나올 때를 대비 */
  const near = i => names.length && /한편|경쟁사|경쟁\s*업체|다른\s*[가-힣 ]{0,8}(업체|기업|회사)|업계|시장\s*규모/.test(sentence(t, i).replace(new RegExp("^[\\s\\S]*" + tt), "")) && !names.some(p => sentence(t, i).includes(t.slice(p, p + tt.length))) ? .4 : !names.length || names.some(p => p < i + 90 && p > i - 320) ? 1 : .5;
  const each = (re, f) => { let m, n = 0; re.lastIndex = 0; while ((m = re.exec(t)) && n++ < 300) { f(m); if (!m[0].length) re.lastIndex++; } };
  const label = (names, val, f, gap) => each(new RegExp("(?:" + loose(names) + ")" + (gap || "(?:\\s*\\([^)\\n]{0,24}\\))?\\s*(?:은|는|이|가)?") + SEP + "(?:" + val + ")", "g"), f);

  { const co = new Set(); each(/\(주\)\s?([가-힣A-Za-z0-9&]{2,14}?)(?=[은는이가의를을\s\]).,]|$)|([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,13})\(주\)(?![가-힣])/gm, m => co.add(core(m[1] || m[2]))); out.multi = co.size >= 3; }
  /* 자료 날짜 */
  let dy = +(o.date || "").slice(0, 4) || 0;
  if (!dy) { const m = t.slice(0, 2500).match(/(20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}/); dy = m && +m[1] <= Y && +m[1] >= Y - 15 ? +m[1] : Y; }

  /* 이름·대표자 */
  label("법인명|상호명|상호|회사명|기업명|업체명", "([^\\n|:]{2,40})", m => {
    const v = m[1].replace(/^\s*\([^)]*\)\s*[:：]?/, "").split(/\s{2,}|대표|사업자|설립|전화|주소|업종|업태|[,;/]|\d{3}-/)[0].replace(/주식회사|\(주\)|유한회사/g, " ").replace(/\s+/g, " ").trim();
    if (/^[가-힣A-Za-z0-9&.\- ]{2,24}$/.test(v) && !/^(및|은|는|을|의|변경|등록|정보|소개|검색)/.test(v)) add("name", v, quote(t, m.index, m[0].length), .85);
  });
  { const cnt = {}; each(/([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,15})\(주\)(?![가-힣])|(?:\(주\)|주식회사)\s?([가-힣A-Za-z0-9&]{2,16})|([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,15})\s(?:\(주\)|주식회사)(?!\s?[가-힣A-Za-z])/g, m => { const w = m[1] || m[2] || m[3], v = w.replace(/(은|는|이|가|의|를|을|와|과|에서|에|로)$/, x => w.length > 3 ? "" : x); if (/(사옥|공장|연구소|지점|지사)$/.test(v) || /^(및|주식|회사|의|는|copyright|all|ⓒ|tel|fax|\d+)$/i.test(v) || !/[가-힣]|[A-Za-z]{2}/.test(v)) return; (cnt[v] = cnt[v] || { n: 0, i: m.index, l: m[0].length }).n++; });
    Object.entries(cnt).sort((a, b) => b[1].n - a[1].n).slice(0, 2).forEach(([v, x], i) => add("name", v, quote(t, x.i, x.l), i ? .35 : Math.min(.7, .5 + x.n * .05))); }
  const person = v => /^[가-힣]{2,4}$/.test(v) && SURNAME.test(v) && !/(은|는|을|를|의|이다|으로|적인|하는|하고|에서|이사|회사|기업|제품|대표|소개|인사말|전화|주소|정보|현황|성명)$/.test(v);
  const boss = (v, m, c) => { if (person(v)) add("who", v + " 대표", quote(t, m.index, m[0].length), c); };
  label("대표자명|대표자|대표이사", "([가-힣]{2,4})(?![가-힣])", m => boss(m[1], m, .75), "(?:\\s*\\([^)\\n]{0,10}\\))?");
  each(/대\s*표\s*[:：|]\s*([가-힣]{2,4})(?![가-힣])/g, m => boss(m[1], m, .75));
  each(/(?<![가-힣])([가-힣]{2,4})\s*(?:\((\d{2})\))?\s*(?:대표이사|대표)\s*(?:\((\d{2})\))?(?![가-힣]*(적|제품|상품|번호|브랜드))/g, m => { if (!person(m[1])) return; boss(m[1], m, .55 * near(m.index)); const age = m[2] || m[3]; if (age) add("traits", +age <= 39 ? "youth" : "senior", quote(t, m.index, m[0].length), .6 * near(m.index)); });
  each(/(?<![가-힣])([가-힣]{2,4})\s+(?:\(주\)|주식회사)?\s?([가-힣A-Za-z][가-힣A-Za-z0-9&]{1,15})\s+대표(?=[\s"“”'’|,.(]|$)/g, m => { if (!person(m[1]) || /^(신임|공동|각자|현|전|창업|회사|부|총괄|영업|기술|및)$/.test(m[2])) return; boss(m[1], m, .66 * near(m.index)); if (m.index < 1500) add("name", m[2], quote(t, m.index, m[0].length), .66); });

  places(t, add);

  /* 설립일 */
  const NOTCO = /공장|연구소|연구센터|지사|지점|(중국|미국|베트남|일본|인도|해외|현지|유럽|독일|태국|싱가포르|상해|북미).{0,8}법인|자회사|합작|재단|노조|협회|지부|센터|사무소|대리점|학교|대학/;
  const born = (m, a, c) => { const y = +m[a], mo = +m[a + 1] || 0, d = +m[a + 2] || 0; if (y < 1945 || iso(y, mo, d) > today) return; add("founded", iso(y, mo, d), quote(t, m.index, m[0].length) + (mo ? "" : " (연도만 확인)"), c * (mo ? 1 : .92)); };
  label("개업연월일|개업년월일|개업일자|개업일|회사성립연월일|법인설립일|설립연월일|설립년월일|설립일자|설립일|설립연도|설립년도|설립년월|창립일|창업일", DATE, m => { if (!NOTCO.test(around(t, m.index, 12, 0))) born(m, 1, /개업|성립/.test(m[0]) ? .95 : .9); });
  each(new RegExp("(?:^|\\n|\\|)[ ]*(?:설\\s*립|창\\s*립)" + SEP + DATE, "g"), m => born(m, 1, .85));
  each(new RegExp(DATE + "(?:에|부터)?([^\\n.\\d]{0,22}?)(설립|창업(?!도약|지원|패키지|기업|보육|선도|투자|주|자|진흥|교육|경진|대회|아이|초기|중심|사관|\\s*(?:도약|지원|패키지|기업|교육|경진))|창립|문을 연|문을 열|출범|개업)", "g"), m => { if (NOTCO.test(m[4]) || /자본금|증자|목표|예정/.test(m[4]) || /^\s*(예정|목표|할|자본)/.test(t.slice(m.index + m[0].length))) return; born(m, 1, .8 * near(m.index)); });
  each(/(?:since|est(?:ablished|\.)?|founded)\s*(?:in)?\s*((?:19|20)\d{2})/gi, m => born(Object.assign([m[0], m[1]], { index: m.index }), 1, .5));
  each(/(?:설립|창업|창립|업력)\s*(\d{1,2})\s*년\s*(?:차|째|을 맞|된)/g, m => { const y = dy - +m[1] + (/차|째/.test(m[0]) ? 1 : 0); add("founded", iso(y), quote(t, m.index, m[0].length) + " (햇수로 계산)", .42 * near(m.index)); });

  /* 인원 */
  const men = (m, v, c) => { v = +String(v).replace(/,/g, ""); if (v > 0 && v < 100000) add("staff", v, quote(t, m.index, m[0].length), c); };
  label("임직원수|직원수|사원수|종업원수|상시근로자수|상시근로자|근로자수|고용인원|총인원|종사자수|재직인원|인원현황", "(?:총|약|현재)?\\s*(\\d[\\d,]*)\\s*(?:여\\s*)?(?:명|인)", m => men(m, m[1], .9));
  each(/(?:임직원|직원|사원|근로자|인력)(?:은|이|들은|들이|만|\s*규모는|\s*수는)?\s*(?:모두|총|약|현재|기준)?\s*(\d[\d,]*)\s*여?\s*명/g, m => { const s = clause(t, m.index, m[0].length, 12, 14); men(m, m[1], (/참석|참여|봉사|채용|뽑|충원|신규|목표|교육|수료|파견|추가|늘릴|확대할|까지/.test(s) ? .25 : .7) * near(m.index)); });
  each(/(\d[\d,]*)\s*여?\s*명의?\s*(?:임직원|직원)/g, m => { const s = clause(t, m.index, m[0].length, 12, 14); men(m, m[1], (/참석|참여|봉사|채용|신규|목표|교육/.test(s) ? .25 : .65) * near(m.index)); });

  /* 매출 */
  const S0 = "매\\s*출(?!원가|\\s*원가|총이익|\\s*총이익|채권|세금|처|이익|할인|비중|구성|\\s*성장률|액?\\s*증가율|\\s*대비)\\s*(?:액|고)?";
  const sale = (i, len, w, y, c) => { const v = eok(w); if (v > 0 && v < 1e6 && !(y > Y)) add("sales", v, quote(t, i, len), c, y || 0); };
  const yearAt = (i, seg) => { const s = t.slice(Math.max(0, i - 44), i).split("\n").pop() + seg, m = [...s.matchAll(/(20\d{2})\s*(?:년(?!\s*(?:에\s*)?(?:설립|창업|창립))|\)|\s*$)|(지난\s*해|작년|전년도)(?!\s*(?:보다|대비|같은))|(올해|금년)/g)].pop(); return !m ? 0 : m[1] ? +m[1] : m[2] ? dy - 1 : dy; };
  const doubt = (i, len, seg) => { const s = seg + t.slice(i + len, i + len + 22).split(/\n|매출|,|고\s/)[0], b = t.slice(Math.max(0, i - 16), i); return /목표|전망|예상|계획|기대|가이던스|추정|예정|넘어설|달성할|올릴/.test(s) ? .2 : /누적|상반기|하반기|분기|월\s*$|해외\s*$|수출\s*$|가맹점|매장|업계|시장|그룹|모회사|계열/.test(b) || /누적|분기|상반기/.test(seg) ? .3 : 1; };
  each(new RegExp(S0 + "((?:(?!영업이익|순이익|자본금|투자|계약|\\n\\n)[\\s\\S]){0,60}?|\\s{1,8})(" + AMT + ")(?!\\s*(?:달러|불|대\\s*기업))", "g"), m => {
    if (!m[2] || /%/.test(m[2])) return; const i = m.index, y = yearAt(i, m[0].slice(0, m[0].length - m[2].length));
    sale(i, m[0].length, won(m[2]), y, (y ? .85 : .72) * doubt(i, m[0].length, m[1]) * (/\n/.test(m[1]) ? 1 : near(i)));
    /* "2023년 6.6억에서 2024년 3.7억, 2025년에는 3.3억" 처럼 해마다 적은 문장 */
    const s = t.slice(i, i + 220).split(/영업이익|순이익|\n\n|다\.\s/)[0]; let k; const r = new RegExp("(20\\d{2})\\s*년?[^\\d\\n]{0,6}?(" + AMT + ")", "g");
    while ((k = r.exec(s))) sale(i + k.index, k[0].length, won(k[2]), +k[1], .85 * doubt(i + k.index, k[0].length, "") * near(i));
  });
  each(new RegExp("(" + AMT + ")(?:대|가량|규모)?(?:의|을|를)?\\s*(?:연\\s*)?매출", "g"), m => { const i = m.index, y = yearAt(i, ""); if (/매출\s*(목표)/.test(t.slice(i, i + m[0].length + 4))) return; sale(i, m[0].length, won(m[1]), y, (y ? .8 : .68) * doubt(i, m[0].length, "") * near(i)); });
  /* 재무제표 표: 단위와 연도 줄을 위쪽에서 찾음 */
  each(/(?:^|\n|\|)[\s|]*(?:[ⅠI1]\s*[.\s]\s*)?(?:매\s*출\s*액|매\s*출|수익\s*\(\s*매출액\s*\)|영업\s*수익)\s*(?:\((?:주석?|단위)[^)]*\))?[\s|:]+((?:\(?-?\d[\d,]*(?:\.\d+)?\)?%?(?![\d]*\s*(?:억|만|천|백|조|원|년))[\s|]+){1,8})/g, m => {
    const up = t.slice(Math.max(0, m.index - 2500), m.index), u = [...(up + m[0]).matchAll(/단\s*위\s*[:：]?\s*(백만\s*원|천\s*원|억\s*원|만\s*원|원)/g)].pop();
    const nums = m[1].split(/[\s|]+/).filter(x => /\d/.test(x) && !/%/.test(x)).map(x => +x.replace(/[^\d.]/g, "")).filter(x => x > 0 && !(x >= 1990 && x <= Y + 1)); if (!nums.length) return;
    let mul = u ? { 백: 1e6, 천: 1e3, 억: 1e8, 만: 1e4, 원: 1 }[u[1][0]] : nums[0] >= 1e8 ? 1 : 0, c = u ? .93 : .6; if (!mul) return;
    const head = up.slice(-700), ys = []; let k; const r = /(20\d{2})(?!\d)/g; const all = []; while ((k = r.exec(head))) all.push({ y: +k[1], i: k.index });
    for (let i = all.length - 1; i >= 0 && ys.length < nums.length; i--) { if (ys.length && all[i + 1].i - all[i].i > 60) break; if (!ys.includes(all[i].y)) ys.unshift(all[i].y); }
    if (ys.length === nums.length) nums.forEach((n, i) => sale(m.index, m[0].length, n * mul, ys[i], c));
    else sale(m.index, Math.min(60, m[0].length), nums[0] * mul, ys.length === 1 ? ys[0] : 0, c * .75);
  });

  /* 규모 */
  label("기업규모|기업구분|기업형태|기업유형|기업분류", "[^\\n]{0,10}?(소상공인|(?<!중)소기업|중기업|중견기업)", m => add("size", { 소상공인: "micro", 소기업: "small", 중기업: "mid", 중견기업: "large" }[m[1]], quote(t, m.index, m[0].length), .9));
  each(/중\s*[·.]?\s*소기업[^\n]{0,10}확\s*인\s*서[\s\S]{0,400}?(소기업\s*\(\s*소상공인\s*\)|소상공인|소기업|중기업)/g, m => add("size", /소상공인/.test(m[1]) ? "micro" : m[1] === "소기업" ? "small" : "mid", quote(t, m.index + m[0].length - m[1].length, m[1].length), .95));

  /* 업종 */
  const tag = {}; label("업태|업종명|업종|종목|주요제품|주생산품|생산품목|주요사업|사업분야|사업내용|산업분류|산업", "([^\\n]{2,90})", m => {
    for (const k in MX.INDS) if (MX.INDS[k][1].test(m[1]) || (IND2[k] && IND2[k].test(m[1]))) tag[k] = tag[k] || quote(t, m.index, Math.min(m[0].length, 60));
    if (/종\s*목|제\s*품|품\s*목/.test(m[0].slice(0, 8))) m[1].split(/[,/·;|]|\s및\s/).map(s => s.replace(/\(.*$|등$|제조업?$/g, "").trim()).filter(s => /^[가-힣A-Za-z0-9 ]{2,14}$/.test(s) && !/^(업|외|및)/.test(s)).slice(0, 5).forEach(s => add("keys", s, quote(t, m.index, Math.min(m[0].length, 60)), .5));
  });
  for (const k in tag) add("inds", k, tag[k], .85);
  const size = Math.max(1, t.length / 3000), cnt = [];
  for (const k in MX.INDS) { if (tag[k]) continue; const re = new RegExp(MX.INDS[k][1].source + (k === "mfg" ? "|제조|양산|생산\\s*(라인|시설|설비)" : ""), "g" + MX.INDS[k][1].flags.replace("g", "")); let m, n = 0, f = null; while ((m = re.exec(t)) && n < 200) { if (!m[0].length) { re.lastIndex++; continue; } if (out.multi && names.length && near(m.index) < 1) continue; n++; if (!f) f = m; } if (n >= 3 && n / size >= 1.2) cnt.push({ k, n, f }); }
  cnt.sort((a, b) => b.n - a.n).slice(0, 3).forEach(x => add("inds", x.k, quote(t, x.f.index, x.f[0].length) + " (비슷한 말 " + x.n + "번)", out.multi && !names.length ? .4 : x.n >= 6 ? .62 : .5));

  /* 자격 */
  for (const k in TRAIT) TRAIT[k].forEach((re, lv) => each(re, m => {
    const s = clause(t, m.index, m[0].length, 16, 20);
    if (/협회|지원\s*(대상|사업|금)|우대|모집|육성\s*사업|가점|특허청장|유사\s*기업/.test(s)) return;
    add("traits", k, quote(t, m.index, m[0].length), (/예정|추진|계획|목표|준비|앞두/.test(s) ? .25 : lv ? .5 : .82) * (names.length && (lv || out.multi) ? near(m.index) : out.multi && !names.length ? .55 : 1));
  }));

  /* 앞으로의 계획 → 필요한 지원 */
  each(/[^\n]{12,170}?(추진|계획|예정|준비\s*중|나설|나선다|확대할|검토\s*중|방침)[^\n]{0,24}/g, m => { if (!near(m.index) || near(m.index) < 1) return; for (const k in MX.NEEDS) if (MX.NEEDS[k][1].test(m[0].slice(-110))) add("needs", k, quote(t, m.index + Math.max(0, m[0].length - 90), 90), .4); });
  if (/해외\s*(시장)?\s*진출.{0,20}(추진|계획|예정|준비|나선)/.test(t)) add("needs", "exp", quote(t, t.search(/해외\s*(시장)?\s*진출.{0,20}(추진|계획|예정|준비|나선)/), 30), .4);
  return out;
}

/* Claude 등에 정리를 맡긴 답(JSON)도 받아들임 */
const ASK = `첨부하거나 붙여 넣은 자료에서 기업 정보를 찾아 아래 형식의 JSON 하나로만 답해 주세요. 자료에 없는 항목은 빼고, 추측하지 마세요.
{"name":"회사 이름","who":"담당자나 대표자 이름과 직함","region":"본사 시도와 시군구 (예: 경기 안산시)","more":["다른 사업장 시도와 시군구"],"founded":"설립일 YYYY-MM-DD","staff":직원 수,"sales":최근 연 매출(억 원 단위 숫자),"salesYear":매출 연도,"size":"${Object.values(MX.SIZES).join("|")}","inds":[업종],"traits":[자격],"keys":["주요 제품이나 기술 낱말"],"why":{"항목 이름":"근거가 된 자료의 문장"}}
업종은 다음에서만 고르세요: ${Object.values(MX.INDS).map(v => v[0]).join(", ")}
자격은 다음에서만 고르세요: ${Object.values(MX.TRAITS).map(v => v[0]).join(", ")}`;
function fromJSON(s) {
  const a = s.indexOf("{"), b = s.lastIndexOf("}"); if (a < 0 || b < a) return null; let j; try { j = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  if (!["name", "region", "founded", "staff", "sales", "inds", "traits"].some(k => k in j)) return null;
  const out = [], w = j.why && typeof j.why === "object" ? j.why : {}, add = (k, v, y) => { if (v !== "" && v != null) out.push({ k, v, c: .9, q: typeof w[k] === "string" ? mask(w[k]).slice(0, 160) : "", ...(y ? { y } : {}) }); };
  const code = (obj, v) => Object.keys(obj).find(k => k === v || (Array.isArray(obj[k]) ? obj[k][0] : obj[k]) === v), list = v => Array.isArray(v) ? v : v ? [v] : [], str = v => typeof v === "string" ? v.trim().slice(0, 60) : "";
  const pl = v => { const r = []; places("본사 " + str(v), (k, x) => k === "region" && r.push(x)); return r[0] || ""; };
  add("name", str(j.name).replace(/주식회사|\(주\)|㈜/g, "").trim()); add("who", str(j.who)); add("region", pl(j.region)); list(j.more).forEach(v => add("more", pl(v)));
  if (/^(19|20)\d{2}(-\d{2}(-\d{2})?)?$/.test(j.founded)) add("founded", (j.founded + "-01-01").slice(0, 10));
  const num = v => +String(v).replace(/[^\d.]/g, ""); if (num(j.staff) > 0) add("staff", num(j.staff)); if (num(j.sales) > 0) add("sales", num(j.sales), num(j.salesYear) || 0);
  add("size", code(MX.SIZES, j.size)); list(j.inds).forEach(v => add("inds", code(MX.INDS, v))); list(j.traits).forEach(v => add("traits", code(MX.TRAITS, v))); list(j.keys).map(str).filter(Boolean).slice(0, 8).forEach(v => add("keys", v));
  return out;
}

/* ---------- 여러 자료 합치기 ---------- */
const ONE = ["name", "who", "size", "region", "founded", "staff", "sales"], MANY = ["more", "inds", "traits", "needs", "keys"];
function merge(docs) {
  const one = {}, many = {};
  for (const k of [...ONE, ...MANY]) {
    const by = new Map();
    for (const d of docs) for (const f of d.facts) if (f.k === k) {
      const id = k === "sales" ? f.v + "/" + (f.y || 0) : String(f.v); let x = by.get(id); if (!x) by.set(id, x = { v: f.v, c: 0, y: f.y || 0, from: [] });
      const s = x.from.find(z => z.src === d.src); if (!s) x.from.push({ src: d.src, q: f.q, c: f.c }); else if (f.c > s.c) Object.assign(s, { q: f.q, c: f.c });
      x.c = Math.max(x.c, f.c);
    }
    let l = [...by.values()]; l.forEach(x => { x.from.sort((a, b) => b.c - a.c); x.c = Math.min(.99, x.c + (x.from.length - 1) * .06); });
    if (k === "region") { /* "경기"와 "경기 안산시"가 함께 있으면 자세한 쪽으로 */ l = l.filter(x => x.v.includes(" ") || !l.some(z => z.v.startsWith(x.v + " ") && z.c >= .5)); }
    if (k === "region" && l.some(x => x.c >= .7)) l = l.filter(x => x.c >= .5);
    if (k === "founded") { const full = l.filter(x => !/연도만|햇수로/.test(x.from[0].q)); l = l.filter(x => full.includes(x) || !full.some(z => z.v.slice(0, 4) === x.v.slice(0, 4))); }
    l.sort((a, b) => k === "sales" ? (b.c >= .5) - (a.c >= .5) || (b.y || 0) - (a.y || 0) || b.c - a.c : b.c - a.c);
    (ONE.includes(k) ? one : many)[k] = ONE.includes(k) ? l.filter((x, i) => !i || x.c >= .2).slice(0, 4) : l.filter(x => x.c >= (k === "needs" ? .4 : .24)).slice(0, 10);
  }
  if (one.region[0]) many.more = many.more.filter(x => x.v !== one.region[0].v);
  if (!one.size.length) { const e = guess(one, many); if (e) one.size.push(e); }
  return { one, many };
}
/* 확인서가 없으면 인원·매출로 규모를 어림. 경계에 걸리면 내지 않음 */
function guess(one, many) {
  const staff = one.staff[0] && one.staff[0].c >= .5 ? one.staff[0].v : 0, sales = one.sales[0] && one.sales[0].c >= .5 ? one.sales[0].v : 0, mfg = many.inds.some(x => (x.v === "mfg" || x.v === "build") && x.c >= .5);
  const say = (v, q) => ({ v, c: .4, y: 0, guess: true, from: [{ src: "어림", q, c: .4 }] });
  if (!staff && !sales) return null;
  const s = [staff ? "직원 " + staff + "명" : "", sales ? "매출 " + sales + "억 원" : ""].filter(Boolean).join(", ") + "으로 어림";
  if (staff && staff < (mfg ? 10 : 5) && (!sales || sales <= 10)) return say("micro", s);
  if (sales && sales <= (mfg ? 80 : 10)) return say("small", s);
  if (sales >= 150 && sales < 400) return say("mid", s);
  return null;
}
return { scan, merge, norm, won, eok, fromJSON, ASK, ONE, MANY };
});
