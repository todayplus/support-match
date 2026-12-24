/* 자료에서 글 꺼내기 — PDF·한글·워드·파워포인트·엑셀·HTML·사진·주소 (브라우저 전용)
 *
 *   RD.file(File, 알림)    { text, note }   파일은 브라우저 안에서만 읽음
 *   RD.url(주소, 알림, 워커) { text, note, title }   주소는 읽기 서비스(워커 또는 Jina Reader)를 거침
 */
(function () {
"use strict";
const LIB = new URL("lib/", document.baseURI).href, MAX = 60 * 1024 * 1024;
const js = {}, script = f => js[f] || (js[f] = new Promise((ok, no) => { const s = document.createElement("script"); s.src = LIB + f; s.onload = ok; s.onerror = () => { delete js[f]; no(new Error("읽기 도구를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요")); }; document.head.append(s); }));
const bad = m => { throw new Error(m); };
const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (u16(b, i) | u16(b, i + 2) << 16) >>> 0;

/* 글자 부호: UTF-8이 아니면 한국어 완성형으로 */
function decode(buf) {
  const b = new Uint8Array(buf); if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("euc-kr").decode(b); }
}
function html(s) {
  const d = new DOMParser().parseFromString(s, "text/html"), meta = [...d.querySelectorAll('meta[name="description"],meta[property="og:description"],meta[property="og:title"],meta[property="article:published_time"]')].map(m => m.content), title = d.title || "";
  d.querySelectorAll("script,style,noscript,svg,iframe,select,template").forEach(e => e.remove());
  d.querySelectorAll("img[alt]").forEach(e => e.replaceWith(" " + e.alt + " ")); d.querySelectorAll("br").forEach(e => e.replaceWith("\n"));
  d.querySelectorAll("td,th").forEach(e => e.append(" | ")); d.querySelectorAll("p,div,li,tr,h1,h2,h3,h4,h5,dt,dd,section,article,footer,header,table,ul,address").forEach(e => e.append("\n"));
  const links = [...d.querySelectorAll("a[href]")].map(a => ({ t: a.textContent.trim(), h: a.getAttribute("href") }));
  return { title, text: [title, ...new Set(meta), d.body ? d.body.textContent : ""].join("\n").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n"), links };
}

/* ---------- 사진 글자 읽기 ---------- */
let ocrW = null, tell = null;
async function ocr(src, say) {
  tell = say; await script("ocr/tesseract.min.js");
  if (!ocrW) ocrW = Tesseract.createWorker(["kor", "eng"], 1, { workerPath: LIB + "ocr/worker.min.js", corePath: LIB + "ocr/core.wasm.js", langPath: LIB + "ocr", workerBlobURL: false, logger: m => { if (tell) tell(m.status === "recognizing text" ? "글자 읽는 중 " + Math.round(m.progress * 100) + "%" : "글자 읽기 준비 중"); } }).catch(e => { ocrW = null; throw e; });
  const w = await ocrW, r = await w.recognize(src); return { text: r.data.text, conf: r.data.confidence };
}
async function image(blob, say) {
  let b; try { b = await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch { bad("열 수 없는 그림 형식입니다. JPG나 PNG로 바꿔 주세요"); }
  const big = Math.max(b.width, b.height), k = big < 1600 ? Math.min(3, 1900 / big) : big > 3600 ? 3600 / big : 1, c = document.createElement("canvas"); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = "high"; x.drawImage(b, 0, 0, c.width, c.height);
  const r = await ocr(c, say); return { text: r.text, note: r.conf < 60 ? "글자가 흐려 틀리게 읽은 곳이 있을 수 있습니다" : "사진에서 읽은 글자라 확인이 필요합니다" };
}

/* ---------- PDF ---------- */
async function pdf(buf, say) {
  const L = await import(LIB + "pdf.min.mjs"); L.GlobalWorkerOptions.workerSrc = LIB + "pdf.worker.min.mjs";
  let d; try { d = await L.getDocument({ data: buf, cMapUrl: LIB + "cmaps/", cMapPacked: true, isEvalSupported: false }).promise; } catch (e) { bad(/password/i.test(e.name + e.message) ? "비밀번호가 걸린 PDF입니다" : "PDF를 열지 못했습니다"); }
  const N = Math.min(d.numPages, 60), out = []; let shot = 0, skip = 0;
  for (let i = 1; i <= N; i++) {
    say("PDF " + i + "/" + N + "쪽"); const p = await d.getPage(i), items = (await p.getTextContent()).items.filter(x => x.str);
    /* 같은 높이의 조각을 한 줄로, 멀리 떨어진 조각은 칸으로 나눔 */
    const rows = []; for (const it of items) { const y = it.transform[5], x = it.transform[4], h = Math.abs(it.transform[3]) || 10; let r = rows.find(z => Math.abs(z.y - y) < h * .45); if (!r) rows.push(r = { y, h, c: [] }); r.c.push({ x, w: it.width, s: it.str }); }
    rows.sort((a, b) => b.y - a.y);
    const text = rows.map(r => { r.c.sort((a, b) => a.x - b.x); let s = "", end = null; for (const c of r.c) { const gap = end == null ? 0 : c.x - end; s += (gap > r.h * 1.8 ? " | " : gap > r.h * .16 ? " " : "") + c.s; end = c.x + c.w; } return s; }).join("\n");
    if (text.replace(/\s/g, "").length > 40) out.push(text);
    else if (shot < 12) { shot++; const v = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Math.min(3, 2400 / Math.max(v.width, v.height)) }), c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; await p.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise; out.push(text + "\n" + (await ocr(c, s => say(i + "/" + N + "쪽 " + s))).text); }
    else skip++;
    p.cleanup();
  }
  await d.destroy();
  return { text: out.join("\n\n"), note: [d.numPages > N ? "앞 " + N + "쪽만 읽었습니다" : "", shot ? "그림으로 된 " + shot + "쪽은 글자를 인식해 읽었으니 확인이 필요합니다" : "", skip ? "그림으로 된 " + skip + "쪽은 읽지 않았습니다" : ""].filter(Boolean).join(". ") };
}

/* ---------- 압축형 문서: hwpx · docx · pptx · xlsx ---------- */
const unx = s => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(x?)([0-9a-f]+);/gi, (m, h, n) => String.fromCodePoint(parseInt(n, h ? 16 : 10))).replace(/&amp;/g, "&");
const num = s => +(s.match(/(\d+)\.xml$/) || [0, 0])[1];
async function zip(buf, say) {
  await script("jszip.min.js"); let z; try { z = await JSZip.loadAsync(buf); } catch { bad("문서를 열지 못했습니다. 비밀번호가 걸렸거나 손상된 파일일 수 있습니다"); }
  const names = Object.keys(z.files), get = n => z.file(n).async("string"), pick = re => names.filter(n => re.test(n)).sort((a, b) => num(a) - num(b));
  const para = (x, p, tc, tr) => unx(x.replace(/<(?:\w+:)?(?:tab|br|lineBreak)\b[^>]*\/?>/g, " ").replace(new RegExp("</(?:\\w+:)?" + tc + ">", "g"), " | ").replace(new RegExp("</(?:\\w+:)?" + tr + ">", "g"), "\n").replace(new RegExp("</(?:\\w+:)?" + p + ">", "g"), "\n"));
  let l = pick(/^Contents\/section\d+\.xml$/i); if (l.length) { const r = []; for (const n of l) r.push(para((await get(n)).replace(/<hp:(?:secPr|ctrl)\b[\s\S]*?<\/hp:(?:secPr|ctrl)>/g, ""), "p", "tc", "tr")); return { text: r.join("\n") }; }
  if (z.file("word/document.xml")) { const r = []; for (const n of ["word/document.xml", ...pick(/^word\/(footer|header)\d*\.xml$/)]) r.push(para(await get(n), "p", "tc", "tr")); return { text: r.join("\n") }; }
  l = pick(/^ppt\/slides\/slide\d+\.xml$/); if (l.length) { const r = []; for (const n of l) r.push(para(await get(n), "p", "tc", "tr")); return { text: r.join("\n\n") }; }
  if (z.file("xl/workbook.xml")) {
    const ss = z.file("xl/sharedStrings.xml") ? [...(await get("xl/sharedStrings.xml")).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\/>/g)].map(m => unx((m[1] || "").replace(/<rPh[\s\S]*?<\/rPh>/g, ""))) : [], r = [];
    for (const n of pick(/^xl\/worksheets\/sheet\d+\.xml$/).slice(0, 12)) { const x = await get(n); for (const row of x.match(/<row\b[\s\S]*?<\/row>/g) || []) { const c = [...row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map(m => { const v = ((m[2] || "").match(/<v>([\s\S]*?)<\/v>/) || [])[1]; if (/t="inlineStr"/.test(m[1])) return unx(m[2] || ""); if (v == null) return ""; if (/t="s"/.test(m[1])) return ss[+v] || ""; const f = +v; return isFinite(f) && /e|\.\d{5}/i.test(v) ? String(Math.round(f * 1e4) / 1e4) : unx(v); }).filter(v => v !== ""); if (c.length) r.push(c.join(" | ")); if (r.length > 6000) break; } r.push(""); }
    return { text: r.join("\n") };
  }
  bad("읽을 수 있는 문서가 아닙니다");
}

/* ---------- 한글 5.0 (.hwp) ---------- */
async function inflate(b) {
  const ds = new DecompressionStream("deflate-raw"), w = ds.writable.getWriter(); w.write(b).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader(), a = []; let n = 0; try { for (;;) { const { done, value } = await r.read(); if (done) break; a.push(value); n += value.length; if (n > 80e6) break; } } catch { /* 끝에 붙은 남는 바이트는 무시 */ }
  const o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o;
}
async function ole(buf) {
  await script("cfb.min.js"); let c; try { c = CFB.read(new Uint8Array(buf), { type: "array" }); } catch { bad("문서를 열지 못했습니다"); }
  const f = n => { const e = CFB.find(c, n); return e && e.content ? Uint8Array.from(e.content) : null; }, h = f("FileHeader");
  if (!h || !String.fromCharCode(...h.slice(0, 17)).startsWith("HWP Document File")) bad(f("WordDocument") ? "옛 워드 형식(.doc)입니다. PDF나 docx로 저장해 다시 넣어 주세요" : f("Workbook") || f("Book") ? "옛 엑셀 형식(.xls)입니다. xlsx로 저장해 다시 넣어 주세요" : "읽을 수 있는 문서가 아닙니다");
  const flag = u32(h, 36); if (flag & 2) bad("비밀번호가 걸린 한글 문서입니다");
  const out = [];
  if (!(flag & 4)) for (let s = 0; s < 200; s++) {
    let b = f("/BodyText/Section" + s) || f("Root Entry/BodyText/Section" + s); if (!b) break; if (flag & 1) b = await inflate(b);
    for (let i = 0; i + 4 <= b.length;) {
      const head = u32(b, i), tag = head & 1023; let size = head >>> 20; i += 4; if (size === 4095) { size = u32(b, i); i += 4; }
      if (tag === 67) { let t = ""; for (let j = i; j + 1 < i + size;) { const ch = u16(b, j); if (ch > 31) { t += String.fromCharCode(ch); j += 2; } else if (ch === 0 || ch === 10 || ch === 13 || ch >= 24) { t += ch === 10 ? "\n" : ch >= 30 ? " " : ""; j += 2; } else { if (ch === 9) t += " "; j += 16; } } if (t.trim()) out.push(t); }
      i += size;
    }
  }
  if (!out.length) { const p = f("PrvText"); if (p) return { text: new TextDecoder("utf-16le").decode(p), note: "배포용 문서라 앞부분만 읽었습니다" }; }
  return { text: out.join("\n") };
}

async function file(f, say) {
  say = say || (() => {}); if (f.size > MAX) bad("60MB보다 큰 파일은 읽을 수 없습니다"); if (!f.size) bad("빈 파일입니다");
  const buf = await f.arrayBuffer(), b = new Uint8Array(buf.slice(0, 1024)), at = s => [...s].every((c, i) => b[i] === c.charCodeAt(0)), ext = (f.name.match(/\.(\w+)$/) || [])[1] || ""; let r;
  if (new TextDecoder("latin1").decode(b).includes("%PDF-")) r = await pdf(buf, say);
  else if (at("PK")) r = await zip(buf, say);
  else if (b[0] === 0xd0 && b[1] === 0xcf) r = await ole(buf);
  else if (/^image\//.test(f.type) || /^(jpe?g|png|webp|gif|bmp|heic|avif)$/i.test(ext)) r = await image(f, say);
  else { const s = decode(buf); if (/\u0000/.test(s.slice(0, 2000))) bad("읽을 수 있는 형식이 아닙니다"); r = /<(html|body|table|div|p|!doctype)\b/i.test(s.slice(0, 20000)) ? html(s) : { text: s.replace(/","|",|,"/g, " | ") }; }
  if (r.text.replace(/\s/g, "").length < 15) bad("글자를 찾지 못했습니다");
  return { text: r.text, note: r.note || "", title: r.title || "" };
}

/* ---------- 주소 ---------- */
const ABOUT = /회사\s*(소개|개요|정보)|기업\s*(소개|정보|개요)|인사말|연혁|오시는|찾아오|인증|특허|about|company|history|greeting|certif|contact|location|overview|intro/i;
async function grab(u, worker) {
  const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 50000);
  try {
    const r = await fetch(worker ? worker.replace(/\/+$/, "") + "/?url=" + encodeURIComponent(u) : "https://r.jina.ai/" + u, { signal: ac.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error(r.status === 429 ? "잠시 뒤 다시 해 주세요. 1분에 읽을 수 있는 횟수를 넘었습니다" : "페이지를 받지 못했습니다 (" + r.status + ")");
    const s = await r.text(); if (worker) { const h = html(s); return h; }
    const w = s.match(/^Warning: Target URL returned error (\d+)/m); if (w) throw new Error("그 누리집이 읽기를 막았습니다 (" + w[1] + ")");
    return { title: (s.match(/^Title: (.+)$/m) || [])[1] || "", text: s.replace(/^(URL Source|Markdown Content|Published Time|Title):[ ]?/gm, (m, k) => k === "Published Time" ? "입력 " : k === "URL Source" ? "\u0000" : "").replace(/^\u0000.*$/gm, ""), links: [...s.matchAll(/\[([^\]\n]{0,60})\]\((https?:[^)\s]+)/g)].map(m => ({ t: m[1], h: m[2] })) };
  } catch (e) { throw e.name === "AbortError" ? new Error("50초 안에 답이 없었습니다") : e instanceof TypeError ? new Error("읽기 서비스에 연결하지 못했습니다") : e; } finally { clearTimeout(tm); }
}
async function url(s, say, worker) {
  say = say || (() => {}); s = s.trim(); if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u; try { u = new URL(s); } catch { bad("주소가 올바르지 않습니다"); }
  if (!/\./.test(u.hostname) || /^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname) || u.username) bad("읽을 수 있는 주소가 아닙니다");
  say("페이지 읽는 중"); const a = await grab(u.href, worker), out = [a.text], home = u.pathname === "/" || /^\/(index|main|home|kr|ko)\b[^/]*\/?$/i.test(u.pathname); let miss = 0;
  if (home) {
    const host = h => h.replace(/^(www|m)\./, ""), seen = new Set([u.href.replace(/[#?].*/, "").replace(/\/$/, "")]), l = [];
    for (const x of a.links) { let v; try { v = new URL(x.h, u.href); } catch { continue; } const key = v.href.replace(/#.*/, "").replace(/\/$/, ""); if (host(v.hostname) !== host(u.hostname) || seen.has(key) || /\.(jpe?g|png|gif|zip|mp4|svg|webp)$/i.test(v.pathname) || !(ABOUT.test(x.t) || ABOUT.test(v.pathname))) continue; seen.add(key); l.push({ u: key, t: x.t }); }
    const rank = x => /개요|소개|about|overview|company/i.test(x.t + x.u) ? 0 : /연혁|history/i.test(x.t + x.u) ? 1 : /인증|특허|certif/i.test(x.t + x.u) ? 2 : 3, four = l.sort((x, y) => rank(x) - rank(y)).slice(0, 5); let n = 0;
    if (four.length) { say("회사소개 " + four.length + "쪽 읽는 중"); (await Promise.allSettled(four.map(x => grab(x.u, worker)))).forEach(r => { if (r.status === "fulfilled") { n++; out.push(r.value.text); } else miss++; }); }
    const all = out.join(""), ko = (all.match(/[가-힣]/g) || []).length, en = !ko || ko < (all.match(/[A-Za-z]/g) || []).length * .06;
    return { text: out.join("\n\n"), title: a.title, home, note: (en ? "외국어 화면으로 열렸습니다. 한국어 화면의 주소를 넣어 보세요. " : "") + "첫 화면" + (n ? "과 안쪽 " + n + "쪽을 읽었습니다" : "만 읽었습니다") + (miss ? ". " + miss + "쪽은 읽지 못했습니다" : "") };
  }
  if (a.text.replace(/\s/g, "").length < 60) bad("글자를 찾지 못했습니다");
  return { text: a.text, title: a.title, home, note: "" };
}
window.RD = { file, url, html };
})();
