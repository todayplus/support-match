/* 페이지 읽기 워커 (선택) — 홈페이지·기사 주소를 외부 서비스 대신 내 Cloudflare 계정에서 읽고 싶을 때
 *
 * 1. dash.cloudflare.com → Workers & Pages → Create → Worker
 * 2. 이 파일 전체를 붙여넣고 Deploy
 * 3. 나온 주소(https://이름.계정.workers.dev)를 앱의 '설정·백업 → 주소 읽기 워커'에 넣기
 */
const ALLOW = ["https://todayplus.github.io"], MAX = 3 * 1024 * 1024;
export default {
  async fetch(req) {
    const o = req.headers.get("Origin") || "", cors = { "Access-Control-Allow-Origin": ALLOW.includes(o) ? o : ALLOW[0], "Vary": "Origin", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
    const say = (s, m) => new Response(m, { status: s, headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" } });
    if (req.method !== "GET") return say(405, "GET만 됩니다");
    if (!ALLOW.includes(o)) return say(403, "이 앱에서만 쓸 수 있습니다");
    let u; try { u = new URL(new URL(req.url).searchParams.get("url")); } catch { return say(400, "주소가 올바르지 않습니다"); }
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || !/\.[a-z가-힣-]{2,}$/i.test(u.hostname)) return say(400, "읽을 수 없는 주소입니다");
    try {
      const r = await fetch(u.href, { redirect: "follow", signal: AbortSignal.timeout(20000), headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml", "Accept-Language": "ko-KR,ko;q=0.9" } });
      const ct = r.headers.get("Content-Type") || ""; if (!r.ok) return say(502, "상대 누리집 응답 " + r.status); if (!/html|text\/plain/i.test(ct)) return say(415, "글로 된 페이지가 아닙니다");
      const b = new Uint8Array(await r.arrayBuffer()); if (b.length > MAX) return say(413, "페이지가 너무 큽니다");
      const cs = (ct.match(/charset=["']?([\w-]+)/i) || new TextDecoder("latin1").decode(b.slice(0, 2048)).match(/charset=["']?([\w-]+)/i) || [0, "utf-8"])[1];
      let t; try { t = new TextDecoder(cs).decode(b); } catch { t = new TextDecoder().decode(b); }
      return new Response(t, { headers: { ...cors, "Content-Type": "text/plain; charset=utf-8" } });
    } catch { return say(504, "상대 누리집이 답하지 않습니다"); }
  }
};
