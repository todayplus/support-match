#!/usr/bin/env node
/* 지원사업 공고 수집기 — GitHub Actions에서 하루 두 번 실행 →  data/notices.json
 *
 *  · 기업마당  진행 중 공고 전체(엑셀 1회) + 공고별 상세(사업개요·신청방법·문의처). 중진공 공고도 여기에 들어 있음.
 *              상세는 새 공고와 내용이 비어 있는 공고만 읽는다(첫 실행만 오래 걸림).
 *  · 소상공인24  소진공 누리집 '사업공고' 전 쪽 — 모두 sbiz24.kr 공고로 연결됨.
 *
 * 한 곳이 실패하면 그곳은 직전 데이터를 그대로 두고 sources.<곳>.error 에 까닭을 남긴다.
 * 수집 방식은 todayplus/semas-kosmes 의 수집기를 넓힌 것.
 */
import zlib from "node:zlib";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const OUT = new URL("../data/notices.json", import.meta.url);
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const BIZ = "https://www.bizinfo.go.kr", SEMAS = "https://www.semas.or.kr";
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

/* 두 곳에 함께 올라온 공고는 하나로 (기업마당 것을 남기고 소상공인24 주소를 덧붙임) */
export const titleKey = s => s.replace(/^\s*\[[^\]]*\]/, "").replace(/((변경|수정|추가|연장|재|모집|신청)\s*)*공고(문)?/g, "").replace(/[^가-힣a-zA-Z0-9]/g, "").toLowerCase();
export function merge(biz, semas) {
  const by = new Map(biz.map(d => [titleKey(d.title), d])), out = biz.slice();
  for (const s of semas) { const b = by.get(titleKey(s.title)); if (b && (!b.end || !s.end || b.end === s.end)) b.also = s.url; else out.push(s); }
  return out;
}

async function main() {
  const prev = (() => { try { return JSON.parse(fs.readFileSync(OUT, "utf8")); } catch { return { items: [], sources: {} }; } })();
  const prevMap = new Map(prev.items.map(d => [d.id, d])), sources = {}, got = {};
  for (const [key, label, fn] of [["biz", "기업마당", () => collectBiz(prevMap)], ["semas", "소상공인24", collectSemas]]) {
    const t0 = Date.now(), at = () => new Date().toISOString();
    try { const r = await fn(); got[key] = r.items; sources[key] = { ok: true, at: at(), count: r.items.length, ...(r.detail ? { detail: r.detail } : {}), ms: Date.now() - t0 }; }
    catch (e) {
      got[key] = prev.items.filter(d => d.src === label && (!d.end || d.end >= TODAY));
      const p = (prev.sources || {})[key] || {};
      sources[key] = { ok: false, at: at(), error: String(e.message || e), count: got[key].length, lastOk: p.ok ? p.at : p.lastOk || "" };
      console.error(label + " 수집 실패 — 직전 데이터 " + got[key].length + "건 유지:", e.message || e);
    }
    console.log(`${label}: ${got[key].length}건`);
  }
  const items = merge(got.biz, got.semas).map(d => ({ ...d, first: (prevMap.get(d.id) || {}).first || TODAY })).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!items.length || !Object.values(sources).some(s => s.ok)) { console.error("모두 실패 — 기존 파일을 그대로 둡니다"); process.exit(1); }
  fs.mkdirSync(new URL("../data/", import.meta.url), { recursive: true });
  /* 공고 하나를 한 줄로 — 저장소에는 바뀐 줄만 쌓임 */
  fs.writeFileSync(OUT, `{"updatedAt":${JSON.stringify(new Date().toISOString())},"count":${items.length},"sources":${JSON.stringify(sources)},"items":[\n${items.map(d => JSON.stringify(d)).join(",\n")}\n]}\n`);
  console.log("저장: " + items.length + "건");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
