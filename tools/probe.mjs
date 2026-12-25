/* 임시 점검: 기업마당 공고 조회 API가 같은 키로 되는지. 끝나면 지움 */
const raw = (process.env.DATA_GO_KR_KEY || "").trim(), key = /%[0-9A-F]{2}/i.test(raw) ? decodeURIComponent(raw) : raw;
const hide = s => [raw, key, encodeURIComponent(key)].reduce((t, k) => k ? t.split(k).join("(키)") : t, s);
for (const p of ["pblancBsnsService", "getPblancBsnsService", "pblancBsnsService/getPblancBsnsService", ""]) {
  for (let i = 0; i < 4; i++) try {
    const r = await fetch("https://apis.data.go.kr/1421000/bizinfo" + (p && "/" + p) + "?" + new URLSearchParams({ serviceKey: key, dataType: "json", pageNo: 1, numOfRows: 2 }), { signal: AbortSignal.timeout(20000) });
    console.log("==", p || "(기본)", r.status, hide(await r.text()).slice(0, 2500)); break;
  } catch (e) { console.log("==", p, "오류", e.name, e.cause && e.cause.code); await new Promise(s => setTimeout(s, 8000)); }
}
