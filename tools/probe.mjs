/* 일회용: K-Startup API 응답 모양 확인. 키는 출력하지 않음 */
import zlib from "node:zlib";
const raw = (process.env.DATA_GO_KR_KEY || "").trim(); console.log("키", raw ? "있음, 길이 " + raw.length + (/%[0-9A-F]{2}/i.test(raw) ? ", 인코딩형" : ", 디코딩형") : "없음"); if (!raw) process.exit(0);
const key = /%[0-9A-F]{2}/i.test(raw) ? decodeURIComponent(raw) : raw, hide = s => String(s).split(key).join("***").split(encodeURIComponent(key)).join("***").split(raw).join("***");
let use = "";
for (const [s, o] of [["02", "02"], ["02", "01"], ["01", "01"]]) {
  const u = `https://apis.data.go.kr/B552735/kisedKstartupService${s}/getAnnouncementInformation${o}`;
  try { const r = await fetch(u + "?" + new URLSearchParams({ serviceKey: key, page: 1, perPage: 2, returnType: "json" })), t = await r.text(); console.log(s, o, r.status, hide(t).slice(0, 300).replace(/\s+/g, " ")); if (!use && r.ok && /"data"/.test(t)) use = u; } catch (e) { console.log(s, o, "오류", hide(e.message)); }
}
if (use) {
  const all = []; for (let p = 1; p <= 12; p++) { const r = await fetch(use + "?" + new URLSearchParams({ serviceKey: key, page: p, perPage: 100, returnType: "json", "cond[rcrt_prgs_yn::EQ]": "Y" })), j = await r.json().catch(() => ({})); if (p === 1) console.log("전체", j.totalCount, "맞는 것", j.matchCount, "이번", (j.data || []).length); all.push(...(j.data || [])); if ((j.data || []).length < 100) break; }
  console.log("모음", all.length); const z = zlib.gzipSync(JSON.stringify(all)).toString("base64"); for (let i = 0; i < z.length; i += 4000) console.log("Z:" + z.slice(i, i + 4000));
}
