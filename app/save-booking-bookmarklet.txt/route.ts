export const dynamic = "force-dynamic";

/** Bookmarklet text whose host is the site that served this file, so a preview can be tested. */
export async function GET(request: Request) {
  const origin = new URL(request.url).origin;
  const body = "javascript:(function(){var t=(document.title||'')+'\\n'+location.href+'\\n'+((document.body&&document.body.innerText)||'').slice(0,1200);window.open('" + origin + "/save-booking#quickadd='+encodeURIComponent(t),'_blank');})();";
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}
