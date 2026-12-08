/**
 * White Glove Kosher Travel has closed (owner, 18 November 2026; re-confirmed by
 * Avraham, 7 December 2026). This small Worker sits IN FRONT of the main
 * "whiteglove" Worker on whiteglovekoshertravel.com and www, as zone routes
 * (whiteglovekoshertravel.com/* and www.whiteglovekoshertravel.com/*). A zone
 * route runs before a Worker attached as a custom domain, so every path on
 * those two hostnames, static files included, gets this one notice.
 *
 * The page is CLOSURE_HTML from lib/kosher-closure.ts in Enove-nyc/Whiteglove,
 * unchanged. The app's own middleware carries the same notice as a second
 * layer.
 *
 * It never calls fetch(), so nothing here reaches the main site.
 */
const CLOSURE_HTML = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<meta name=\"robots\" content=\"noindex\">\n<title>White Glove Kosher Travel has closed</title>\n<style>\n  :root { color-scheme: light; }\n  * { box-sizing: border-box; }\n  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;\n    padding: 24px 16px; background: #F7F4EE; color: #102F35;\n    font-family: Georgia, \"Times New Roman\", serif; }\n  main { width: 100%; max-width: 560px; background: #FFFDFC; border: 1px solid #E4D7BC;\n    border-top: 4px solid #C6A15B; padding: 40px 32px; box-shadow: 0 12px 30px rgba(16,47,53,.08); }\n  .eyebrow { margin: 0 0 12px; font: 700 12px/1.4 system-ui, -apple-system, sans-serif;\n    letter-spacing: .2em; text-transform: uppercase; color: #8A6A2B; }\n  h1 { margin: 0 0 16px; font-size: 30px; line-height: 1.2; font-weight: 600; }\n  p { margin: 0 0 16px; font: 17px/1.6 system-ui, -apple-system, sans-serif; color: #2B4A50; }\n  .actions { margin-top: 28px; display: flex; flex-wrap: wrap; gap: 12px; }\n  a.button { display: inline-block; padding: 14px 22px; font: 600 16px/1 system-ui, -apple-system, sans-serif;\n    text-decoration: none; border-radius: 4px; }\n  a.primary { background: #193F46; color: #FFFDFC; }\n  a.primary:hover { background: #102F35; }\n  a.secondary { color: #193F46; border: 1px solid #193F46; }\n  @media (max-width: 480px) { main { padding: 32px 20px; } h1 { font-size: 26px; } a.button { width: 100%; text-align: center; } }\n</style>\n</head>\n<body>\n<main>\n  <p class=\"eyebrow\">White Glove Kosher Travel</p>\n  <h1>We have closed.</h1>\n  <p>Thank you for traveling with us.</p>\n  <p>If you planned a trip here, your itineraries are waiting on White Glove Itineraries. Sign in there with the same email and password you used on this site.</p>\n  <div class=\"actions\">\n    <a class=\"button primary\" href=\"https://www.whitegloveitineraries.com/login\">Sign in to White Glove Itineraries</a>\n    <a class=\"button secondary\" href=\"https://www.whitegloveitineraries.com\">Visit White Glove Itineraries</a>\n  </div>\n</main>\n</body>\n</html>";

const NOTICE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=300",
  "x-robots-tag": "noindex",
};

export default {
  async fetch(request) {
    const host = new URL(request.url).hostname.toLowerCase();
    // Other subdomains of the closed domain are retired (owner, 20 November 2026).
    if (host !== "whiteglovekoshertravel.com" && host !== "www.whiteglovekoshertravel.com") {
      return new Response("Not found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" },
      });
    }
    return new Response(request.method === "HEAD" ? null : CLOSURE_HTML, { status: 200, headers: NOTICE_HEADERS });
  },
};
