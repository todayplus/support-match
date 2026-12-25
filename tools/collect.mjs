#!/usr/bin/env node
/* 지원사업 공고 수집기 — GitHub Actions에서 하루 두 번 실행 →  data/notices.json
 *
 *  · 기업마당  진행 중 공고 전체(엑셀 1회) + 공고별 상세(사업개요·신청방법·문의처). 중진공 공고도 여기에 들어 있음.
 *              상세는 새 공고와 내용이 비어 있는 공고만 읽는다(첫 실행만 오래 걸림).
 *  · 소상공인24  소진공 누리집 '사업공고' 전 쪽 — 모두 sbiz24.kr 공고로 연결됨.
 *
 *  · 중소벤처기업부  누리집 '사업공고'(최근 1년) 가운데 신청 중인 것. 위 두 곳에 이미 있으면 원문 주소만 이어 두고,
 *              없는 것만 새로 넣는다. 본문이 짧아 첨부 공고문(hwpx)에서 지원 대상을 읽음.
 *
 *  · K-Startup(창업진흥원)  공공데이터포털 API. 지역·창업 기간·대표 연령·신청 대상이 항목으로 나뉘어 와 cond 에 담는다.
 *              다른 곳에 이미 있는 공고면 새로 넣지 않고 cond 와 주소만 이어 둔다. 인증키는 저장소 비밀값 DATA_GO_KR_KEY.
 *
 * 한 곳이 실패하면 그곳은 직전 데이터를 그대로 두고 sources.<곳>.error 에 까닭을 남긴다.
 * 수집 방식은 todayplus/semas-kosmes 의 수집기를 넓힌 것.
 */
import zlib from "node:zlib";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const OUT = new URL("../data/notices.json", import.meta.url);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BIZ = "https://www.bizinfo.go.kr", SEMAS = "https://www.semas.or.kr", MSS = "https://www.mss.go.kr", SPEED = +(process.env.SPEED || 1);
const BUDGET_MS = +(process.env.BUDGET_MIN || 35) * 60e3;      // 상세 읽기에 쓰는 시간. 넘으면 나머지는 다음 실행에서
const GAP_MS = +(process.env.GAP_MS || 2500), REST_MS = +(process.env.REST_MS || 300e3);   // 상세 한 건마다 쉬는 시간, 막혔을 때 쉬는 시간
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- 공통 ---------- */
export const dec = s => String(s || "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#0*39;|&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
const txt = s => dec(String(s || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const bodyText = s => dec(String(s || "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " "))
  .replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s);
const ymd = s => { const d = String(s || "").replace(/\D/g, ""); return d.length >= 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : ""; };

async function get(url, { bin = false, wait = 30000, tries = 3 } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), wait);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { "User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9" } });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return bin ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) { last = e; if (i < tries) await sleep(1500 * i); }
    finally { clearTimeout(tm); }
  }
  const why = last.name === "AbortError" ? "응답 시간 초과" : [last.message, last.cause && (last.cause.code || last.cause.message)].filter(Boolean).join(" · ");
  throw new Error(url.replace(/\?.*$/, "") + " — " + why);
}

/* ---------- 기업마당 ---------- */
/* 엑셀은 '스트리밍 ZIP'(로컬 헤더의 크기가 0) → 끝의 중앙 디렉터리에서 위치·크기를 읽는다 */
export function unzipEntry(buf, want) {
  let e = buf.length - 22;
  while (e > 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e <= 0) throw new Error("ZIP 형식이 아님");
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20);
    const fl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    if (buf.slice(p + 46, p + 46 + fl).toString("utf8") === want) {
      const s = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.slice(s, s + comp);
      return (method === 0 ? data : zlib.inflateRawSync(data)).toString("utf8");
    }
    p += 46 + fl + xl + cl;
  }
  throw new Error(want + " 없음");
}
export const sheetRows = xml => (xml.match(/<row\b[\s\S]*?<\/row>/g) || [])
  .map(r => [...r.matchAll(/<c\b[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g)].map(m => dec((m[1] || "").replace(/<[^>]+>/g, "")).trim()));
export function rowsToItems(rows) {
  const h = rows[0] || [];
  if (h[2] !== "사업수행기관" || h[4] !== "공고명") throw new Error("기업마당 엑셀 열 구성이 바뀜: " + h.join("/"));
  const out = [], seen = new Set();
  for (const r of rows.slice(1)) {
    const pid = ((r[8] || "").match(/pblancId=(PBLN_\d+)/) || [])[1]; if (!pid || seen.has(pid)) continue; seen.add(pid);
    out.push({ id: "B" + pid.replace(/^PBLN_0*/, ""), src: "기업마당", title: txt(r[4]), field: r[3] || "", dept: r[1] || "", org: r[2] || "",
      start: ymd(r[5]), end: ymd(r[6]), reg: ymd(r[7]), url: `${BIZ}/sii/siia/selectSIIA200Detail.do?pblancId=${pid}` });
  }
  return out;
}
export function parseBizDetail(html) {
  const block = label => { const m = html.match(new RegExp('<span class="s_title"[^>]*>\\s*' + label + '\\s*</span>\\s*<div class="txt"[^>]*>([\\s\\S]*?)</div>\\s*</li>')); return m ? m[1] : ""; };
  const seg = (html.match(/<div class="attached_file_list"[\s\S]*?<\/ul>/) || [""])[0];
  return { summary: clip(bodyText(block("사업개요")), 1800), method: clip(txt(block("사업신청 방법")), 300), contact: clip(txt(block("문의처")), 200),
    applyUrl: dec((block("사업신청 사이트").match(/href="(https?:[^"]+)"/) || [])[1] || ""),
    files: [...seg.matchAll(/class="file_name">([^<]+)</g)].map(m => dec(m[1]).trim()).slice(0, 6) };
}
const DET = ["summary", "method", "contact", "applyUrl", "files"];
async function collectBiz(prevMap) {
  const items = rowsToItems(sheetRows(unzipEntry(await get(`${BIZ}/sii/siia/selectSIIA200ExcelDownload.do?1=1&schEndAt=N`, { bin: true, wait: 90000 }), "xl/worksheets/sheet1.xml")));
  if (items.length < 50) throw new Error("공고가 " + items.length + "건뿐 — 화면 구조가 바뀌었을 수 있음");
  const need = [];
  for (const d of items) {
    const p = prevMap.get(d.id);
    /* 제목이나 기간이 바뀐 공고(정정·연장)는 상세도 다시 읽음 */
    if (p && p.summary && p.title === d.title && p.end === d.end) for (const k of DET) d[k] = p[k]; else { if (p) for (const k of DET) d[k] = p[k]; need.push(d); }
  }
  /* 새 공고부터. 기업마당은 짧은 시간에 많이 요청하면 연결을 끊으므로 한 건씩 천천히 읽고, 막히면 쉬었다가 한 번만 더 해 본다. 남은 것은 다음 차례에 이어 읽음 */
  need.sort((a, b) => (b.reg || "").localeCompare(a.reg || ""));
  const t0 = Date.now(); let done = 0, fail = 0, streak = 0, rest = 0, stop = "";
  for (let d; (d = need.shift());) {
    if (Date.now() - t0 > BUDGET_MS) { stop = "시간 한도"; need.push(d); break; }
    try { const x = parseBizDetail(await get(d.url, { tries: 1, wait: 20000 })); if (!x.summary && !x.contact) throw new Error("내용 없음"); Object.assign(d, x); done++; streak = 0; }
    catch (e) { fail++; if (fail < 6) console.warn("상세 실패", d.id, e.message); if (++streak >= 4) { need.push(d); if (rest++) { stop = "연결이 계속 막힘"; break; } console.warn("막힌 듯하여 5분 쉼"); await sleep(REST_MS); streak = 0; } }
    await sleep(GAP_MS);
  }
  console.log(`기업마당 상세: ${done}건 읽음, 실패 ${fail}, 남음 ${need.length}${stop ? " (" + stop + ")" : ""}`);
  for (const d of items) for (const k of DET) if (d[k] == null) d[k] = k === "files" ? [] : "";
  return { items, detail: { done, fail, left: need.length } };
}

/* ---------- 소상공인24 (소진공 사업공고) ---------- */
export function parseSemasPage(html) {
  const items = html.split(/<a\s+class="aconbox"/).slice(1).map(seg => {
    const e = seg.indexOf("</a>"), b = e >= 0 ? seg.slice(0, e) : seg, pick = re => txt((b.match(re) || [])[1]);
    const dm = pick(/class="date"[^>]*>([\s\S]*?)<\/div>/).match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})?/);
    return { href: dec((b.match(/href="([^"]*)"/) || [])[1] || ""), title: pick(/class="cut_text1"[^>]*>([\s\S]*?)<\/div>/),
      summary: pick(/class="text cut_text2"[^>]*>([\s\S]*?)<\/li>/), start: dm ? dm[1] : "", end: dm ? dm[2] || "" : "" };
  });
  return { items, pages: +((html.match(/\[\s*\d+\s*\/\s*(\d+)\s*페이지\s*\]/) || [])[1] || 0) };
}
async function collectSemas() {
  const url = p => `${SEMAS}/web/board/webBoardList.kmdc?bCd=2001&pNm=BOA0121&page=${p}`;
  const first = parseSemasPage(await get(url(1)));
  if (!first.items.length) throw new Error("1쪽에서 공고를 찾지 못함 — 화면 구조가 바뀌었을 수 있음");
  let raw = first.items;
  for (let p = 2; p <= first.pages; p++) { await sleep(250); raw = raw.concat(parseSemasPage(await get(url(p))).items); }
  const seen = new Set(), items = [];
  for (const r of raw) {
    const no = (r.href.match(/pbanc\/(\d+)/) || [])[1], id = no ? "S" + no : "S-" + Buffer.from(r.title).toString("base64url").slice(0, 24);
    if (!r.title || seen.has(id) || (r.end && r.end < TODAY)) continue; seen.add(id);
    items.push({ id, src: "소상공인24", title: r.title, field: "", dept: "", org: "소상공인시장진흥공단", start: r.start, end: r.end, reg: r.start,
      url: r.href || url(1), summary: clip(r.summary, 1200), method: "소상공인24(sbiz24.kr) 신청", contact: "", applyUrl: r.href || "", files: [] });
  }
  return { items };
}

/* ---------- 중소벤처기업부 사업공고 ---------- */
export function parseMssList(html) {
  const items = html.split(/<tr\b[^>]*onclick="doBbsFView\(/).slice(1).map(x => {
    const seg = x.slice(0, x.indexOf("</tr>") >= 0 ? x.indexOf("</tr>") : x.length).replace(/<td class="mobile">[\s\S]*$/, ""), dl = {};
    for (const m of seg.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) dl[txt(m[1]).replace(/\s*:$/, "")] = txt(m[2]);
    const t = (dl["신청기간"] || "").match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})?/), reg = (seg.match(/<td>\s*(\d{4})\.(\d{2})\.(\d{2})\s*<\/td>/) || []).slice(1).join("-");
    return { no: (x.match(/^'310',\s*'(\d+)'/) || [])[1] || "", title: txt((seg.match(/class="pc-detail"[^>]*>([\s\S]*?)<\/a>/) || [])[1]), team: dl["담당부서"] || "", num: dl["공고번호"] || "", start: t ? t[1] : "", end: t ? t[2] || "" : "", reg };
  });
  return { items: items.filter(d => d.no && d.title), pages: +((html.match(/현재 페이지[\s\S]{0,80}?\d+\s*(?:<[^>]+>\s*)*\/\s*(?:<[^>]+>\s*)*(\d+)/) || [])[1] || 0) };
}
export function parseMssView(html) {
  const body = dec((html.match(/<textarea id="editContents"[^>]*>([\s\S]*?)<\/textarea>/) || [])[1] || "");
  const files = [...html.matchAll(/<span class="name">([\s\S]*?)<\/span>[\s\S]*?href="(\/common\/board\/Download\.do\?[^"]+)"/g)].map(m => ({ name: txt(m[1].replace(/<em>[\s\S]*?<\/em>/g, "")), url: MSS + dec(m[2]) }));
  const more = { middot: "·", rarr: "→", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•", sim: "~", times: "×" };
  const b = bodyText(body.replace(/<(style|script)[\s\S]*?<\/\1>/g, "")).replace(/&(\w+);/g, (m, k) => more[k] || " ").replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
  return { body: b, files };
}
/* 공고문(hwpx)에서 '지원 대상'과 '지원 내용' 부분만 꺼냄. 못 찾으면 빈 값 */
export function hwpxText(buf) {
  let t = ""; for (let i = 0; i < 6; i++) { let x; try { x = unzipEntry(buf, `Contents/section${i}.xml`); } catch { break; } t += dec(x.replace(/<hp:(?:secPr|ctrl)\b[\s\S]*?<\/hp:(?:secPr|ctrl)>/g, "").replace(/<\/hp:p>/g, "\n").replace(/<[^>]+>/g, "")) + "\n"; if (t.length > 60000) break; }
  return t.replace(/[ \t\u00a0]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n");
}
export function sections(t) {
  const L = t.split("\n").map(x => x.trim()).filter(Boolean), bare = x => x.replace(/^[\s\d.ⅠⅡⅢⅣⅤⅥ가-하)(□■○●◦▷▶◆◇❍ㅇ\-–·*]{0,8}?(?=[가-힣])/, "").replace(/^[□■○●◦▷▶◆◇❍ㅇ\-–·*\s]+/, "").replace(/[\s()（）:：]/g, "");
  const HEAD = /^[(（]?(지원|신청|모집|참여|선정|사업)?(대상|자격|요건)(및(신청|지원)?(자격|요건|대상|규모|조건))?(기업)?[)）]?/, GIVE = /^[(（]?(지원|사업)(내용|사항)/, STOP = /^[(（]?(지원|사업)?(대상|내용|규모|조건|절차|기간|방법|예산|일정|사항|제외)|^신청(기간|방법|제외|서류)|^(제외|추진|평가|선정|접수|문의|제출|유의|기타|협약|추진체계|사업개요)/;
  const take = (re, max) => { for (let i = 0; i < L.length; i++) { const b = bare(L[i]); const m = b.match(re); if (!m || /제외|목차|·{4}|…{2}/.test(L[i]) || L[i].length > 260) continue; const out = [], rest = L[i].replace(/^.{0,30}?(대상|자격|요건|내용|규모|사항|조건)[)）]?\s*[:：]?\s*/, ""); if (rest.length > 6 && b.length > m[0].length + 4) out.push(rest);
      for (let k = i + 1; k < L.length && out.join(" ").length < max && out.length < 14; k++) { const c = bare(L[k]); if ((STOP.test(c) || GIVE.test(c) && re === HEAD) && (L[k].length < 60 || /^[^가-힣]{0,6}[가-힣 ]{2,10}\s*[:：]/.test(L[k])) || HEAD.test(c) && L[k].length < 24) { if (out.length) break; continue; } if (/^<|^\[?(표|그림|붙임|별첨)|^\d+$/.test(L[k])) continue; out.push(L[k]); }
      const s = clip(out.join("\n"), max); if (s.replace(/\s/g, "").length > (re === HEAD ? 13 : 8) && /[가-힣]{3}/.test(s)) return s; } return ""; };
  return { target: take(HEAD, 520), give: take(GIVE, 420) };
}
/* 목록에 신청 기간이 없으면 본문·공고문에서 찾음: '신청기간 : 2026년 12월 2일(수) ~ 23일(수)' */
export function period(t) {
  const D = "(20\\d\\d)\\s*[년.\\-]\\s*(\\d{1,2})\\s*[월.\\-]\\s*(\\d{1,2})", E = "(?:(20\\d\\d)\\s*[년.\\-]\\s*)?(?:(\\d{1,2})\\s*[월.\\-]\\s*)?(\\d{1,2})\\s*(?:일|\\.|\\(|$)";
  const all = [...t.replace(/['‘’](\d\d)\s*[.년]/g, "20$1.").matchAll(new RegExp("(신청|접수|모집)[^\\n~]{0,14}(?:기간|일정)[^\\d~]{0,14}" + D + "[^~\\n]{0,24}~\\s*" + E, "g"))].map(m => {
    const z = v => String(v).padStart(2, "0"), y = m[5] || (m[6] && +m[6] < +m[3] ? +m[2] + 1 : m[2]); return { start: `${m[2]}-${z(m[3])}-${z(m[4])}`, end: `${y}-${z(m[6] || m[3])}-${z(m[7])}` }; }).filter(x => x.end >= x.start && !isNaN(Date.parse(x.end)));
  return all.sort((a, b) => a.end < b.end ? 1 : -1)[0] || null;
}
/* 같은 사업을 고쳐 올린 글은 제목에서 수정·변경 같은 말을 떼고 비교 */
const mssKey = t => titleKey(t.replace(/\(\s*(변경|수정|연장|재공고|추가)[^)]*\)/g, "").replace(/(20\d\d)\s*년도/g, "$1년").replace(/공고\s*\((변경|수정|연장|추가)\)/g, "공고")).replace(/(시행|신규과제|참여기업|신규)?(변경|수정|모집|신청)*$/, "");
const numOf = s => (String(s || "").replace(/\s/g, "").match(/(20\d\d)[-–—‐−](\d{1,4})/) || []).slice(1).map(Number).join("-");
const grams = s => { const g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
const alike = (a, b) => { const x = grams(a), y = grams(b); let n = 0; for (const g of x) if (y.has(g)) n++; return 2 * n / (x.size + y.size || 1); };
/* 기업마당·소상공인24에 이미 있는 공고 찾기: 제목 → 공고번호 → 비슷한 제목(연도·차수·마감이 어긋나지 않을 때) */
export function findSame(d, list) {
  const k = mssKey(d.title), no = numOf(d.num), nums = t => (t.match(/20\d\d|\d+차|[상하]반기/g) || []).join(), ends = x => !d.end || !x.end || d.end === x.end;
  const mine = list.filter(x => /중소벤처기업부/.test(x.dept) || x.src === "소상공인24");
  return list.find(x => !/^\s*\[/.test(x.title) && mssKey(x.title) === k && ends(x))
    || (no && mine.find(x => (x.files || []).concat(x.summary || "").some(f => /공고/.test(f) && [...String(f).replace(/\s/g, "").matchAll(/제?(20\d\d)[-–—‐−](\d{1,4})호/g)].some(m => +m[1] + "-" + +m[2] === no)) && alike(mssKey(x.title), k) > .4))
    || mine.map(x => [alike(mssKey(x.title), k), x]).filter(([v, x]) => v >= (d.end && d.end === x.end ? .72 : .84) && nums(x.title) === nums(d.title) && ends(x)).sort((a, b) => b[0] - a[0]).map(v => v[1])[0];
}
async function collectMss(prevMap, others) {
  const url = p => `${MSS}/site/smba/ex/bbs/List.do?cbIdx=310&pageIndex=${p}`, old = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), late = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const raw = [], ids = new Set();
  for (let p = 1; p <= 45; p++) {
    const { items } = parseMssList(await get(url(p))), fresh = items.filter(x => !ids.has(x.no)); if (p === 1 && !items.length) throw new Error("1쪽에서 공고를 찾지 못함 — 화면 구조가 바뀌었을 수 있음");
    if (!fresh.length) break; fresh.forEach(x => ids.add(x.no)); raw.push(...fresh); if (fresh.every(x => x.reg && x.reg < old)) break; await sleep(800 * SPEED);
  }
  /* 최신 글이 먼저 옴. 고쳐 올린 글에 신청 기간이 없으면 앞서 올린 글의 기간을 물려받음 */
  const by = new Map(); for (const d of raw) { const k = mssKey(d.title), a = by.get(k); if (!a) by.set(k, d); else if (!a.end && d.end && a.reg >= d.reg) { a.start = a.start || d.start; a.end = d.end; } }
  const live = [...by.values()].filter(d => (d.end ? d.end >= TODAY : d.reg >= late) && !/선정\s*(결과|기업\s*공고)|결과\s*(공고|안내|발표)|취소\s*공고|행정예고|입법예고/.test(d.title));
  const items = [], same = []; let read = 0, fail = 0, dup = 0, over = 0;
  for (const d of live) {
    const link = `${MSS}/site/smba/ex/bbs/View.do?cbIdx=310&bcIdx=${d.no}`, was = others.filter(x => (prevMap.get(x.id) || {}).mss === link); if (was.length) { was.forEach(x => same.push([x.id, link])); dup++; continue; }
    const b = findSame(d, others); if (b) { dup++; same.push([b.id, link]); console.log("  겹침", d.title, "=", b.title); continue; }
    const it = { id: "M" + d.no, src: "중소벤처기업부", title: d.title, field: "", dept: "중소벤처기업부", org: d.team, start: d.start, end: d.end, reg: d.reg, url: link, summary: "", method: "", contact: "", applyUrl: "", files: [] }, p = prevMap.get(it.id);
    if (p && p.summary && p.title === it.title) { for (const k of DET) it[k] = p[k]; if (!it.end) { it.start = p.start; it.end = p.end; } if (it.end && it.end < TODAY) continue; }
    else try {
      await sleep(1500 * SPEED); const v = parseMssView(await get(link)); read++; it.files = v.files.map(f => f.name).slice(0, 6); it.summary = clip(v.body, 900);
      /* 여러 부처가 함께 낸 통합공고는 본문에 적힌 공고 이름으로 한 번 더 찾음 */
      const inner = v.body.split("\n").filter(x => /공고$/.test(x) && x.length > 14 && x.length < 80).map(x => findSame({ title: x, num: "", end: d.end }, others)).filter(Boolean); if (inner.length) { dup++; new Set(inner).forEach(x => { same.push([x.id, link]); console.log("  겹침(본문)", d.title, "=", x.title); }); continue; }
      let doc = "";
      const f = v.files.filter(f => /\.hwpx$/i.test(f.name) && !/서식|양식|별첨|신청서|FAQ|질의/.test(f.name)).sort((a, b) => /공고/.test(b.name) - /공고/.test(a.name))[0];
      if (f && !/☞/.test(it.summary)) try { await sleep(800 * SPEED); doc = hwpxText(await get(f.url, { bin: true, tries: 2 })); const x = sections(doc); if (x.target) it.summary = clip([it.summary, "☞ " + x.target, x.give ? "☞ " + x.give : "", "※ 첨부된 공고문에서 읽은 내용입니다"].filter(Boolean).join("\n\n"), 2000); } catch (e) { console.warn("  공고문 읽기 실패", d.title, e.message); }
      if (!it.end) { const w = period(v.body) || period(doc); if (w) { it.start = w.start; it.end = w.end; } if (it.end && it.end < TODAY) { over++; console.log("  마감 지남", d.title, it.end); continue; } }
    } catch (e) { fail++; console.warn("  상세 실패", d.title, e.message); }
    items.push(it); console.log("  새로 추가", it.id, it.title, "|", (it.summary.split("☞")[1] || "대상 못 읽음").trim().replace(/\s+/g, " ").slice(0, 160));
  }
  console.log(`중기부: 목록 ${raw.length}건, 신청 중 ${live.length}건, 이미 있던 것 ${dup}건, 마감 지난 것 ${over}건, 상세 ${read}건 읽음`);
  return { items, same, detail: { seen: live.length - over, same: dup, fail } };
}

/* ---------- K-Startup (공공데이터포털 15125364) ---------- */
const KS = "https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02";
const plain = s => { const t = bodyText(dec(String(s || "").replace(/\r/g, ""))); return /^.{0,24}(공고문?|홈페이지|첨부\s*파일)\s*(을|를)?\s*(참고|참조)\S*$/.test(t) ? "" : t; };
/* 항목값 → 판정에 쓸 조건. years 는 표시된 창업 기간(년 미만) 목록 */
export function ksCond(x) {
  const has = (k, w) => String(x[k] || "").includes(w), years = [...String(x.biz_enyy || "").matchAll(/(\d+)\s*년\s*미만/g)].map(m => +m[1]).sort((a, b) => a - b), r = String(x.supt_regin || "").trim();
  const sido = /전국/.test(r) || !r ? [] : r.replace(/전남\s*광주/g, "전남,광주").split(/[,·ㆍ\s]+/).filter(Boolean);
  const c = { sido, pre: has("biz_enyy", "예비창업자"), years, firm: has("aply_trgt", "일반기업") || has("aply_trgt", "1인 창조기업"), kind: dec(dec(x.supt_biz_clsfc || "")) };
  if (x.biz_trgt_age && !has("biz_trgt_age", "만 40세 이상")) c.young = 1; else if (x.biz_trgt_age && !has("biz_trgt_age", "만 39세 이하")) c.old = 1;
  return c;
}
export function parseKs(x) {
  const http = u => { u = dec(String(u || "")).trim(); return /^https?:\/\/\S+$/i.test(u) ? u : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(u) && !u.includes("@") ? "https://" + u : ""; }, line = s => txt(dec(s || ""));
  const T = plain(x.aply_trgt_ctnt), G = plain(x.support_ctnt), how = [["온라인", x.aply_mthd_onli_rcpt_istc], ["이메일", x.aply_mthd_eml_rcpt_istc], ["방문", x.aply_mthd_vst_rcpt_istc], ["우편", x.aply_mthd_pssr_rcpt_istc], ["팩스", x.aply_mthd_fax_rcpt_istc], ["", x.aply_mthd_etc_istc]].map(([k, v]) => line(v) && (k ? k + " 접수(" + line(v) + ")" : line(v))).filter(Boolean).join(", ");
  return { id: "K" + x.pbanc_sn, src: "K-Startup", title: line(x.biz_pbanc_nm), field: dec(dec(x.supt_biz_clsfc || "")), dept: x.sprv_inst === "민간" ? "민간" : "", org: line(x.pbanc_ntrp_nm), start: ymd(x.pbanc_rcpt_bgng_dt), end: ymd(x.pbanc_rcpt_end_dt), reg: ymd(x.pbanc_rcpt_bgng_dt),
    url: http(x.detl_pg_url), summary: [clip(plain(x.pbanc_ctnt), 700), T ? "☞ " + clip(T, 900) : "", T && G ? "☞ " + clip(G, 700) : ""].filter(Boolean).join("\n\n"), method: clip(how, 300), contact: [line(x.biz_prch_dprt_nm), line(x.prch_cnpl_no)].filter(Boolean).join(" "), applyUrl: http(x.biz_gdnc_url), files: [], cond: ksCond(x) };
}
/* 다른 곳에 올라온 같은 공고: 제목이 같거나, 마감이 같고 제목이 아주 비슷할 때 */
export function findKs(d, list) {
  const k = mssKey(d.title), nums = t => (t.match(/20\d\d|\d+\s*[차기회]|[상하]반기/g) || []).join().replace(/\s/g, ""), ends = x => !d.end || !x.end || d.end === x.end;
  /* 운영기관이나 지역마다 따로 내는 공고(예: [○○센터] 청년일자리도약장려금)는 제목이 같아도 다른 공고 */
  const tag = (/^\s*\[([^\]]+)\]/.exec(d.title) || [])[1], sido = (d.cond || {}).sido || [];
  if (sido.length) list = list.filter(x => { const s = [x.title, x.dept, x.org, x.summary].join(" "); return tag ? s.includes(tag) : !/^\s*\[[^\]]+\]/.test(x.title) || sido.some(r => x.title.includes(r)); });
  return list.find(x => mssKey(x.title) === k && k.length > 7 && ends(x)) || list.filter(x => x.end && x.end === d.end && nums(x.title) === nums(d.title)).map(x => [alike(mssKey(x.title), k), x]).filter(v => v[0] >= .78).sort((a, b) => b[0] - a[0]).map(v => v[1])[0];
}
async function collectKs(others) {
  const raw = (process.env.DATA_GO_KR_KEY || "").trim(); if (!raw) throw new Error("인증키가 없음 — 저장소 비밀값 DATA_GO_KR_KEY 를 확인");
  const key = /%[0-9A-F]{2}/i.test(raw) ? decodeURIComponent(raw) : raw, all = new Map();
  for (let p = 1; p <= 20; p++) {
    const t = await get(KS + "?" + new URLSearchParams({ serviceKey: key, page: p, perPage: 100, returnType: "json", "cond[rcrt_prgs_yn::EQ]": "Y" })); let j; try { j = JSON.parse(t); } catch { throw new Error("응답 형식이 다름"); }
    if (!Array.isArray(j.data)) throw new Error("응답에 공고가 없음" + (/"errMsg"\s*:\s*"([A-Z_ ]+)"/.exec(t) || ["", ""])[1].replace(/^/, " ")); j.data.forEach(x => all.set(x.pbanc_sn, x)); if (j.data.length < 100) break; await sleep(300);
  }
  if (all.size < 10) throw new Error("공고가 " + all.size + "건뿐 — 응답이 바뀌었을 수 있음");
  const live = [...all.values()].map(parseKs).filter(d => d.title && d.url && (!d.end || d.end >= TODAY)), items = [], same = [];
  for (const d of live) { const b = findKs(d, others); if (b) { same.push([b.id, { ks: d.url, cond: d.cond }]); console.log("  겹침", d.title, "=", b.title); } else items.push(d); }
  console.log(`K-Startup: 받은 것 ${all.size}건, 신청 중 ${live.length}건, 이미 있던 것 ${same.length}건`);
  return { items, same, detail: { seen: live.length, same: same.length } };
}

/* 여러 곳에 함께 올라온 공고는 하나로 (기업마당 것을 남기고 소상공인24·중기부 주소를 덧붙임) */
export const titleKey = s => s.replace(/^\s*\[[^\]]*\]/, "").replace(/((변경|수정|추가|연장|재|모집|신청)\s*)*공고(문)?/g, "").replace(/[^가-힣a-zA-Z0-9]/g, "").toLowerCase();
export function merge(biz, semas) {
  const by = new Map(biz.map(d => [titleKey(d.title), d])), out = biz.slice();
  for (const s of semas) { const b = by.get(titleKey(s.title)); if (b && (!b.end || !s.end || b.end === s.end)) b.also = s.url; else out.push(s); }
  return out;
}

async function main() {
  const prev = (() => { try { return JSON.parse(fs.readFileSync(OUT, "utf8")); } catch { return { items: [], sources: {} }; } })();
  const prevMap = new Map(prev.items.map(d => [d.id, d])), sources = {}, got = {}, same = {};
  /* RETRY=1: 바로 앞에서 실패한 곳만 다시 받음 (GitHub이 배정한 컴퓨터에 따라 정부 누리집에 연결되지 않을 때가 있음) */
  const again = process.env.RETRY ? Object.keys(prev.sources || {}).filter(k => prev.sources[k].ok === false) : null;
  if (again && !again.length) return console.log("다시 받을 곳 없음"); if (again) console.log("다시 받는 곳:", again.join(", "));
  for (const [key, label, fn] of [["biz", "기업마당", () => collectBiz(prevMap)], ["semas", "소상공인24", collectSemas], ["mss", "중소벤처기업부", () => collectMss(prevMap, merge(got.biz, got.semas))], ["ks", "K-Startup", () => collectKs(merge(got.biz, got.semas).concat(got.mss))]]) {
    const t0 = Date.now(), at = () => new Date().toISOString();
    if (again && !again.includes(key)) { got[key] = prev.items.filter(d => d.src === label); sources[key] = prev.sources[key]; continue; }
    try { const r = await fn(); got[key] = r.items; if (r.same) same[key] = r.same; sources[key] = { ok: true, at: at(), count: r.items.length, ...(r.detail ? { detail: r.detail } : {}), ms: Date.now() - t0 }; }
    catch (e) {
      got[key] = prev.items.filter(d => d.src === label && (!d.end || d.end >= TODAY));
      const p = (prev.sources || {})[key] || {};
      sources[key] = { ok: false, at: at(), error: String(e.message || e), count: got[key].length, lastOk: p.ok ? p.at : p.lastOk || "" };
      console.error(label + " 수집 실패 — 직전 데이터 " + got[key].length + "건 유지:", e.message || e);
    }
    console.log(`${label}: ${got[key].length}건`);
  }
  const mss = new Map(same.mss || prev.items.filter(d => d.mss).map(d => [d.id, d.mss]));   // 이번에 중기부를 못 읽었으면 지난번에 이어 둔 주소를 씀
  const ks = new Map(same.ks || prev.items.filter(d => d.ks).map(d => [d.id, { ks: d.ks, cond: d.cond }]));
  const items = merge(got.biz, got.semas).concat(got.mss, got.ks).map(d => { if (d.src === "K-Startup") return d; const { mss, ks, cond, ...o } = d; return o; }).map(d => ({ ...d, ...(ks.get(d.id) || {}), ...(mss.has(d.id) ? { mss: mss.get(d.id) } : {}), first: (prevMap.get(d.id) || {}).first || TODAY })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!items.length || !Object.values(sources).some(s => s.ok)) { console.error("모두 실패 — 기존 파일을 그대로 둡니다"); process.exit(1); }
  fs.mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
  /* 공고 하나를 한 줄로 — 저장소에는 바뀐 줄만 쌓임 */
  fs.writeFileSync(OUT, `{"updatedAt":${JSON.stringify(new Date().toISOString())},"count":${items.length},"sources":${JSON.stringify(sources)},"items":[\n${items.map(d => JSON.stringify(d)).join(",\n")}\n]}\n`);
  console.log("저장: " + items.length + "건");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
