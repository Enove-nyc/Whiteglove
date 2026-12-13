# kosher-closed Worker (Cloudflare, live since 7 December 2026)

Serves the one "We have closed." notice on whiteglovekoshertravel.com and
www.whiteglovekoshertravel.com, every path. `worker.js` is the source that is
deployed as the Worker `kosher-closed` on the whiteglove account
(7333b21bc0d3c378fd9c3d253844ba2b). Its page is `CLOSURE_HTML` from
`lib/kosher-closure.ts`, unchanged.

How it is wired (whiteglovekoshertravel.com zone ce349b1400c82e1770fc2e15af60b554):
- Zone route `whiteglovekoshertravel.com/*` → `kosher-closed` (route id cb5128bcb2704a77ab02b7f6fad6d689)
- Zone route `www.whiteglovekoshertravel.com/*` → `kosher-closed` (route id 3fa0b73c78fa4f55931b6ad4f4d10554)
- The `whiteglove` Worker keeps both hostnames as custom domains; a zone route runs
  in front of a custom domain, so the main site is never reached on them.
- The zone redirect rule "apex to www" (ruleset b04b701773744c67a39c8040e3cca091,
  rule 68f48ea47115484692a90ae53bdc6a34) is disabled, so the apex shows the notice
  itself instead of redirecting to www.
- workers.dev is off for `kosher-closed`.

Why a separate Worker: commit 5a8312b7 (1 December 2026) removed the closure from
the app's middleware, and every deploy of the main Worker since then served the
full kosher site. This layer does not depend on app deploys. The middleware
closure is restored as the second layer.

Undo (only if Avraham reopens the kosher site): delete the two zone routes.
