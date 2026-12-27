/**
 * Every outside thing this site is connected to, and what stops without it.
 *
 * There are two dozen environment variables behind this site and no screen
 * that said which were set. That is a bad way to run anything and a worse way
 * to go live: a missing key here does not throw, it makes one feature quietly
 * stop working. Nobody notices that flight-number lookup is dead until
 * somebody types LO282 and gets nothing back.
 *
 * SET IS NOT THE SAME AS WORKING, and this file never pretends otherwise. All
 * it can see is whether a variable has a value. Whether the key is valid, the
 * account is in credit, or the service is up is a different question, and one
 * only a real request can answer — which is what the test buttons beside this
 * are for. Saying "connected" from the presence of a string would be the exact
 * kind of false comfort a launch checklist must not give.
 *
 * WHAT BREAKS, NOT WHAT IS MISSING. "AERODATABOX_API_KEY is not set" tells
 * nobody anything. "A traveller typing a flight number gets nothing back" is
 * the same fact in a form somebody can decide about.
 *
 * THE VALUE IS NEVER READ HERE. Only whether it is empty. Nothing in this file
 * can leak a secret into a page, because nothing in it ever holds one.
 */

/** How much of the site goes with it. */
export type Weight =
  /** The site cannot do its job. */
  | "essential"
  /** A whole feature stops. The rest of the site is fine. */
  | "feature"
  /** Something gets worse, quietly. Nothing stops. */
  | "nicety";

export type Connection = {
  /** The variables that make this work. All of them are needed. */
  vars: string[];
  what: string;
  /** What a person loses. Written as the consequence, not as the cause. */
  without: string;
  weight: Weight;
  /** Where to go and get one, when it is not obvious. */
  where?: string;
};

/**
 * Every connection, in the order somebody setting the site up would want them.
 *
 * A variable the code reads and this list does not name is a connection nobody
 * can see. tests/connections.test.ts reads the source and fails on one, so a
 * new integration added later cannot be invisible.
 */
/**
 * Which brand a deployment serves, when it only ever serves one.
 *
 * Not a connection to anything — no key, no account, nobody to sign up with —
 * but it is read by the code and this file is where the owner looks to find
 * out what a variable is for, so leaving it out would make it invisible in
 * exactly the way the test on this list exists to prevent.
 */
export const DEPLOYMENT_SETTINGS: Connection[] = [
  {
    vars: ["NEXT_PUBLIC_SITE_BRAND"],
    what: "Which of the two sites this deployment is.",
    without:
      "The navigation renders as White Glove Kosher Travel and corrects itself in the browser a moment later, so a visitor on the itineraries domain sees the wrong name change in front of them — and anything reading the HTML, a search engine or a link preview, never sees it change at all. Set it to `itineraries` on the service serving whitegloveitineraries.com. The kosher deployment can leave it unset.",
    weight: "nicety",
    where: "Set it on the deployment itself — Railway → the service → Variables.",
  },
  {
    vars: ["NEXT_PUBLIC_ITINERARIES_PLAY_STORE_AVAILABLE"],
    what: "Show the Google Play link for White Glove Itineraries.",
    without: "Travelers can open their trips in the browser. The Google Play button appears once the listing is available.",
    weight: "nicety",
    where: "Set to 1 in the Cloudflare build settings once the Google Play listing is accessible to travelers.",
  },
  {
    vars: ["MEDIA_STORE", "NETLIFY_BLOBS_CONTEXT"],
    what: "Where uploaded photos, documents, voice notes and videos are kept on Netlify.",
    without:
      "Netlify sets NETLIFY_BLOBS_CONTEXT on its own, which turns its file store on. MEDIA_STORE=netlify-blobs turns it on explicitly. Without either, files fall back to a disk (none on Netlify) and then the shared Redis store.",
    weight: "nicety",
    where: "Set MEDIA_STORE on the site itself — Netlify → the site → Site configuration → Environment variables. NETLIFY_BLOBS_CONTEXT is Netlify's own.",
  },
  {
    vars: ["PLATFORM_FEE_BPS"],
    what: "White Glove's take rate on a trip payment, in basis points (10 = 0.1%).",
    without:
      "The default of a tenth of a percent is kept on every trip payment. Set this to change what White Glove keeps, in basis points — 25 for a quarter percent, 0 to take nothing — and no deploy is needed. Whatever it is, it comes off the advisor's payout, never added to what the traveler pays.",
    weight: "nicety",
    where: "Set it on the deployment itself — Railway → the service → Variables. A whole number of basis points.",
  },
];

export const CONNECTIONS: Connection[] = [
  {
    vars: ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    what: "The private store. Accounts, trips, notes, uploads, the admin's own settings.",
    without:
      "Nobody can make an account or save a trip, no picture can be uploaded, and every setting on these screens falls back to what is written in the code. A message written on the contact form is emailed and kept nowhere, so if the email does not go, the message is gone.",
    weight: "essential",
    where: "Upstash — a free Redis database.",
  },
  {
    vars: ["DATABASE_URL"],
    what: "The content database. Towns, kevarim, listings, shomer numbers.",
    without: "The admin cannot edit any destination, and the public pages show only what is built into the code.",
    weight: "essential",
    where: "Neon — a free Postgres database.",
  },
  {
    vars: ["ADMIN_PASSWORD"],
    what: "The shared password for the admin.",
    without: "Nobody can get into the admin except a named administrator signing in from their own account.",
    weight: "essential",
  },
  {
    vars: ["WGI_TRAVELER_CODES"],
    what: "Turns on personal traveler codes and app sign-in (set to 1): each traveler gets their own code, and the app gets its own sign-in tokens.",
    without:
      "Off: travelers open the trip and its chat exactly as before — the email invitation only — and the /api/native/v1/identity and /api/trip-identity routes answer 404.",
    weight: "feature",
  },
  {
    vars: ["WGI_IDENTITY_SECRET"],
    what: "What signs traveler sign-in tokens and protects personal codes at rest. Changing it signs every code and app sign-in out.",
    without:
      "The session secret (or the admin password) is used instead, so changing either of those also signs every traveler out of the app.",
    weight: "feature",
  },
  {
    vars: ["FIREBASE_SERVICE_ACCOUNT_JSON", "FCM_SERVICE_ACCOUNT_JSON"],
    what: "Push notifications to the Android app (new trip chat messages, trip updates) through Firebase Cloud Messaging.",
    without: "Nothing is pushed to phones. The app still shows new messages and updates when it is opened.",
    weight: "nicety",
    where: "Firebase console → Project settings → Service accounts → Generate new private key. Store the whole JSON file as a Workers secret, piped from the file. Never paste it anywhere.",
  },
  {
    vars: ["WHITE_GLOVE_SESSION_SECRET"],
    what: "What signs the session cookies.",
    without:
      "The admin password is used instead, which works — but changing that password then signs everybody out, including travellers who have nothing to do with the admin.",
    weight: "feature",
  },
  {
    vars: ["NEXT_PUBLIC_SITE_URL"],
    what: "This deployment's own address.",
    without:
      "Every page's canonical link and share image is relative, so a link posted to WhatsApp shows no picture and search engines may treat the preview deployments as copies of the site.",
    weight: "feature",
    where: "Set it to https://www.whiteglovekoshertravel.com — with the www, which is the address the bare domain redirects to.",
  },
  {
    vars: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ANDROID_CLIENT_ID"],
    what: "Signing in with Google.",
    without:
      "The Google button does not appear on the sign-in page, and everybody signs in by typing an email and a password as before. Nothing else changes and no account is affected.",
    weight: "nicety",
    where: "Google Cloud console, under APIs & Services → Credentials → OAuth client ID (Web application). The redirect URI must be exactly https://www.whiteglovekoshertravel.com/api/account/google/callback — with the www. Google matches it as text, so the version without the www is a different address to it and sign-in fails with redirect_uri_mismatch. Keeping both listed costs nothing and covers an older deployment.",
  },
  {
    vars: ["RESEND_API_KEY"],
    what: "Sending email.",
    without:
      "No verification code, no password reset, no share invitation, and nothing in your inbox when somebody writes in or leaves a note on a trip. Accounts still work; the emails simply never arrive. Messages sent from the website are still kept and counted on the dashboard — that half does not depend on this.",
    weight: "feature",
    where:
      "Resend sends site email from White Glove Itineraries <no-reply@whitegloveitineraries.com>. The domain must be verified for sending in Resend.",
  },
  {
    vars: ["ITINERARIES_RESEND_API_KEY"],
    what: "A separate Resend key for mail sent as White Glove Itineraries.",
    without: "Mail still sends with the main Resend key. Set this only when Itineraries mail should use its own key.",
    weight: "nicety",
    where: "Resend. Optional. When it is absent, the main Resend key is used.",
  },
  {
    vars: ["INBOUND_EMAIL_SECRET", "INBOUND_EMAIL_DOMAIN"],
    what: "Forwarding a booking confirmation in by email instead of pasting it.",
    without:
      "The forwarding address is never offered, and the webhook refuses everything rather than accepting anything — so nothing arrives and nothing can be posted to it by somebody who found the URL. Smart Import still reads a confirmation you paste, attach as a PDF, screenshot or photograph; forwarding is the third way in, not the only one.",
    weight: "feature",
    where:
      "Your mail provider's inbound-email settings — the signing secret it uses when it posts a parsed message to /api/inbound/confirmation. It also needs an MX record on the domain receiving the mail, which is a DNS change rather than a setting here. INBOUND_EMAIL_DOMAIN names that domain and is only needed when it is not the site's own: receiving takes over every address at whichever domain carries the record, so putting it on the bare site domain would take over your own mail — a subdomain leaves that alone. Left unset the address is built on the site domain. Until the secret is in place the address is simply not shown, which is better than printing one that goes nowhere.",
  },
  {
    vars: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
    what: "Taking a subscription or one-time payment for a paid plan.",
    without:
      "Paid plans can still be offered and granted — somebody asks, you answer, and you put them on the plan yourself. What cannot happen is a card being charged: Settings → Paid plans refuses to be switched to Stripe without both of these, so no subscribe button is ever drawn that would fail when pressed.",
    weight: "nicety",
    where:
      "Stripe. The secret key is under Developers → API keys. The webhook secret comes from adding an endpoint at /api/billing/webhook listening for checkout.session.completed, customer.subscription.updated and customer.subscription.deleted.",
  },
  {
    vars: ["STRIPE_PAYMENTS_WEBHOOK_SECRET", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"],
    what: "Confirming a traveler's trip payment actually went through, and showing them a real card form to pay with.",
    without:
      "A Business planner can still connect their own Stripe account and set up a trip's balance and split. What cannot happen is a traveler actually paying: the Pay button stays off until both of these are set, so nobody is ever shown a card form that would collect a card with no way to confirm the charge really succeeded.",
    weight: "nicety",
    where:
      "Stripe. The webhook secret is on the SAME platform account as STRIPE_SECRET_KEY above — a trip payment is a destination charge created with the platform's own key, sent to a planner's connected account. This needs its OWN webhook secret because it is its own endpoint: add one at /api/payments/webhook listening for payment_intent.succeeded and payment_intent.payment_failed. The publishable key is under Developers → API keys, next to the secret key — safe to expose in the browser, which is the only place it is ever used (Stripe Elements, the traveler's own card form).",
  },
  {
    vars: ["CRON_SECRET"],
    what: "Sending an advisor's own automatic client reminders — \"leaving soon\", \"a balance is due\" — on a trip that turned them on.",
    without:
      "Nothing is ever wrong on the trip itself: the reminder toggle in the trip switcher still saves. It simply never fires, because app/api/cron/trip-reminders refuses every request that cannot prove it is the scheduled run rather than somebody who found the address.",
    weight: "feature",
    where:
      "Any value of your own choosing, at least twenty random characters. It has to be set in TWO places with the SAME value: here on the server, and as a CRON_SECRET repository secret on GitHub (Settings → Secrets and variables → Actions), because the daily run is a GitHub Actions workflow — .github/workflows/trip-reminders.yml. Set in only one of the two and the run is refused every day, quietly.",
  },
  {
    vars: ["OWNER_NOTIFICATION_EMAIL", "CONTACT_NOTIFICATION_EMAIL", "CONTACT_NOTIFICATION_EMAIL_ITINERARIES", "OWNER_EMAIL"],
    what: "Where messages to you are sent.",
    without: "Contact messages and suggestions are still kept in the admin — messages on Settings → Messages, and counted on the dashboard — but nothing lands in your inbox.",
    weight: "feature",
  },
  {
    vars: ["NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY"],
    what: "The map, and the address boxes that finish what you type.",
    without: "The map does not draw, and every address has to be typed in full and correctly.",
    weight: "feature",
    where: "Google Cloud. This one is public by design — it is in the browser, and is restricted by domain rather than kept secret.",
  },
  {
    vars: ["NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID"],
    what: "Which kind of pin the map draws.",
    without:
      "The map and every pin on it still work. They are drawn with Google's older marker, which warns in a developer console and which Google will eventually stop supporting — so this is worth setting, and nothing breaks on the day it is not.",
    weight: "nicety",
    where: "Google Cloud → Map Management. Public by design, like the browser key: a Map ID names a style, not an account.",
  },
  {
    vars: ["GOOGLE_PLACES_API_KEY"],
    what: "The general hotel lookup in the itinerary builder — type a hotel's name anywhere in the world, get its address, phone and coordinates.",
    without:
      "Only the site's own researched lodging can be picked from a list; any other hotel has to be typed in by hand, with no address or coordinates filled in.",
    weight: "feature",
    where: "Google Cloud console, with the Places API (New) enabled. Server-side only — restrict it to that one API rather than by domain.",
  },
  {
    vars: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_MESSAGING_SERVICE_SID", "TWILIO_FROM_NUMBER"],
    what: "Text messages.",
    without: "Somebody who signed up with a phone number rather than an email cannot be sent a verification code, so they cannot finish signing up.",
    weight: "feature",
    where: "Twilio. Either the messaging service or the from-number is enough.",
  },
  {
    vars: ["DUFFEL_ACCESS_TOKEN"],
    what: "Admin-only Duffel search and ticketing at /admin/duffel. Not on the public site.",
    without: "The admin Duffel screen cannot search until a real token is added. Visitors are unaffected — they use partner links on /book.",
    weight: "nicety",
    where: "Duffel dashboard (duffel.com → Developers). A placeholder value is not a token.",
  },
  {
    vars: ["DUFFEL_TEST_ACCESS_TOKEN"],
    what: "Duffel test token for sample fares on a booking preview, and whenever test mode is selected.",
    without: "The live booking site keeps its own token. A preview cannot search or book, and it will not fall back to the live token.",
    weight: "nicety",
    where: "Duffel dashboard → Developers, the test token. Store it as a Cloudflare Workers secret. Never put a live token in this variable.",
  },
  {
    vars: ["DUFFEL_MODE"],
    what: "Selects Duffel test mode for this deployment when the value is test.",
    without: "The booking site and the admin Duffel screens keep using the main Duffel token. A preview still accepts only a test token.",
    weight: "nicety",
    where: "Set the value to test on a preview when every Duffel call on that deployment should use the test token. Leave it unset in production while real bookings should go through.",
  },
  {
    vars: ["DUFFEL_WEBHOOK_SECRET"],
    what: "Checks that a live Duffel booking event really came from Duffel before support is emailed.",
    without: "Live booking events are not accepted. Search and ticketing still work. Test events use the other secret.",
    weight: "nicety",
    where: "Duffel dashboard → Developers → Webhooks, the signing secret for the live webhook.",
  },
  {
    vars: ["DUFFEL_TEST_WEBHOOK_SECRET"],
    what: "Checks Duffel test-mode webhook deliveries. Those events are acknowledged and do not email support.",
    without: "Test-mode webhook pings are not checked. Live events use the live secret.",
    weight: "nicety",
    where: "Duffel dashboard → Developers → Webhooks, the signing secret for the test webhook. It must be different from the live secret.",
  },
  {
    vars: ["PRIVATE_BOOKING_PASSWORD", "PRIVATE_BOOKING_SIGNING_SECRET"],
    what: "The password on the private flight booking site, book.whitegloveitineraries.com, and the key that signs its sign-in cookie.",
    without: "The booking site stays locked for everybody: every page asks for the password and none is accepted. The signing key falls back to the site's own session key.",
    weight: "feature",
    where: "Cloudflare → Workers → whiteglove → Settings → Variables and Secrets, as secrets. The initial password needs at least 8 characters. The signing key needs at least 24 and must differ from the password. A password saved through the booking recovery link takes priority over the initial password.",
  },
  {
    vars: ["PRIVATE_BOOKING_PREVIEW_HOST", "PRIVATE_BOOKING_PREVIEW_GUEST_PASSES"],
    what: "A workers.dev preview address allowed to act as the booking site, for testing an undeployed version. The second one, set to true, lets that preview accept guest passes too (they need a preview-only Redis).",
    without: "Nothing on the live site. A preview version cannot be tested as the booking site, and cannot take guest passes.",
    weight: "nicety",
    where: "Set only on a preview, in the \"previews\" block of wrangler.jsonc. Never on production.",
  },
  {
    vars: ["PRIVATE_BOOKING_PUBLIC"],
    what: "Opens the booking hostname without the password when the value is true.",
    without: "The booking site stays behind the password. Only the booking hostname reads this, and any other value leaves the password in place.",
    weight: "nicety",
    where: "Cloudflare Workers. Set it only when the booking site should be open. Hotel checkout stays in test mode separately.",
  },
  {
    vars: ["PRIVATE_BOOKING_BUSINESS_ADDRESS"],
    what: "The business address shown on the private booking pages.",
    without: "The booking pages still name the company and the support email. They omit the street address until this is set.",
    weight: "nicety",
    where: "The verified business address, as plain text. It is shown to someone who has opened the booking site.",
  },
  {
    vars: ["WGI_DUFFEL_PUBLIC_BOOKING"],
    what: "Lets a booking host opened to everyone (PRIVATE_BOOKING_PUBLIC) use Duffel without a signed-in session. Off by default.",
    without: "Duffel on the booking host stays limited to an admin session, the owner's booking password, and guest-pass sessions (those are password-gated, so they are not public). A host opened to anyone with no session is refused. Public flight searches go to Kayak and Travelpayouts.",
    weight: "nicety",
    where: "Leave unset. Set to 1 in Cloudflare only when Avraham says Duffel public booking is going live.",
  },
  {
    vars: ["DUFFEL_ASSISTANT_LIVE"],
    what: "Turns on Duffel's Assistant on the booking confirmation page with a live token.",
    without: "With a live token the Assistant stays off; with a test token it is on.",
    weight: "nicety",
    where: "Set to 1 in Cloudflare only after Duffel has approved the account for production Assistant use.",
  },
  {
    vars: ["AERODATABOX_API_KEY"],
    what: "Live flight schedules — looking a flight up by its number.",
    without: "A traveller typing a flight number gets nothing back and has to enter the times by hand.",
    weight: "nicety",
    where: "AeroDataBox, through RapidAPI. The free tier is small, so a busy minute can hit its limit.",
  },
  {
    vars: ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY"],
    what: "Push notifications on a client's own trip — a flight delay, a cancellation, a gate change, sent straight to their phone.",
    without: "The Changes screen still shows every alert; nothing is pushed until they open the app to look.",
    weight: "nicety",
    where:
      "Generated once with the web-push package's own key generator, not fetched from a console — see lib/push-notify.ts. VAPID_PUBLIC_KEY and NEXT_PUBLIC_VAPID_PUBLIC_KEY are the same value; the public one is also needed under its NEXT_PUBLIC_ name because the browser reads that copy.",
  },
  {
    vars: ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"],
    what: "The assistant that answers a traveller's question in words.",
    without: "The assistant says it cannot answer and points at the search instead. Nothing else changes.",
    weight: "nicety",
    where:
      "Any one is enough, and more than one is better. They are tried in order — Gemini, then Anthropic, then OpenAI — and a provider is skipped when its key is absent. With only one set there is nothing to fall back to: Gemini answered one call in six for a while, returning 503 (overloaded), and the assistant was dark for the other five because it was the only key configured.",
  },
  {
    vars: ["KAYAK_AFFILIATE_PARAMS"],
    what: "Your affiliate key for the flight and car searches that open on Kayak.",
    without:
      "The searches still open and still work. They simply earn nothing, and the page looks exactly the same either way — which is why nobody would ever notice.",
    weight: "feature",
  },
  {
    vars: ["BOOKING_AFFILIATE_ID"],
    what: "Your affiliate ID for the hotel searches that open on Booking.com.",
    without: "The same: the search works, earns nothing, and looks identical.",
    weight: "feature",
  },
  {
    vars: ["TRAVELPAYOUTS_MARKER"],
    // Deep links still earn through a pasted tp.media redirect on Settings →
    // What the searches earn. The flight and car *widgets* on /book are
    // different: the official script carries shmarker, and that is how those
    // forms credit the account. Same number, two tools.
    what: "Your Travelpayouts marker — on the flight and car search forms on Search booking partners, and the account number for pasted earning links.",
    without:
      "The flight and car forms on /book do not load. Pasted earning links still work when they are set on Settings → What the searches earn.",
    weight: "feature",
  },
  {
    vars: ["STAY22_AID"],
    what: "Your Stay22 affiliate ID — tracked hotel links and Kayak flight and car searches.",
    without:
      "Hotel and Kayak flight and car searches still open. They earn when this ID is set here or saved on the earnings screen; without either, Kayak flights and cars only earn if a wrap is pasted there.",
    weight: "feature",
    where: "Stay22 hub — the same ID as the Stay22 ID field on Settings → Earnings. A saved ID on that screen wins when both are set.",
  },
  {
    vars: ["TRAVELPAYOUTS_TOKEN"],
    what: "Travelpayouts token for the Flight Search API (live Aviasales offers on /book) and the Data API.",
    without:
      "Flight search on /book still opens Aviasales and Kayak Compare. Live priced rows stay off until this token and the marker are both set and the Search API is approved.",
    weight: "feature",
    where: "Travelpayouts dashboard → API token. Separate from the marker.",
  },
  {
    vars: ["ROUTESTACK_API_KEY", "ROUTESTACK_API_SECRET", "ROUTESTACK_API_BASE"],
    what: "RouteStack — rental cars on Search booking partners, and hotels and flights for the comparison screen. Each is off until it is switched on under Settings → Travel providers.",
    without:
      "Rental car prices disappear from the Cars tab and nothing else changes. Hotels and flights carry on through the partners they already use.",
    weight: "feature",
    where:
      "routestack.ai → API credentials. Three values: the key, the secret (they are signed together — neither works alone) and the endpoint. The endpoint decides which world the prices come from: mcp.routestack.ai is the live market, evolvemcp.routestack.ai is the sandbox, and the providers screen says which one is in use.",
  },
  {
    vars: ["ROUTESTACK_MONTHLY_CALL_LIMIT"],
    what: "How many searches RouteStack's plan allows in a calendar month. The site counts them and stops asking once they are spent.",
    without: "Four hundred is assumed, which is their entry plan. Set this when the plan changes, and no deploy is needed.",
    weight: "nicety",
    where: "Whatever the RouteStack plan says. A number, nothing else.",
  },
  {
    vars: ["ADMIN_HOST"],
    what: "The hostname the admin answers on, so admin screens live at their own address rather than under /admin on the public site.",
    without: "The admin is still reachable at /admin on the main site, gated as always. Nothing becomes public either way.",
    weight: "nicety",
    where: "A subdomain pointed at this same deployment — set it in DNS first, then here.",
  },
  {
    vars: ["RAILWAY_GIT_COMMIT_SHA", "RAILWAY_GIT_COMMIT_MESSAGE", "RAILWAY_GIT_BRANCH"],
    what: "Which code this deployment is running. Shown on the status page to a signed-in admin, and to nobody else.",
    without:
      "The status page still answers the health check and still tells a visitor the site is available; it just cannot tell you whether the deploy you are waiting for has landed.",
    weight: "nicety",
    where: "Railway sets all three itself. Nothing to do — they are listed here so the page's silence is explainable if they ever go missing.",
  },
  {
    vars: ["MEDIA_DIR"],
    what: "Where uploaded pictures are kept on disk — adverts and portraits, which are larger than the store will take.",
    without:
      "Pictures fall back to the database with a smaller size limit. The default is the mounted volume, and it is only used where that volume actually exists.",
    weight: "nicety",
    where: "The mount path of this service's volume. On Railway that is set when the volume is attached.",
  },
  {
    vars: ["NOMINATIM_URL"],
    what: "The address-lookup service used when a place is added without coordinates.",
    without: "The public OpenStreetMap service is used, which is rate-limited and asks that heavy users run their own.",
    weight: "nicety",
    where: "Your own Nominatim instance, if you ever run one.",
  },
  {
    vars: [
      "TRELLO_API_KEY",
      "TRELLO_TOKEN",
      "TRELLO_BOARD_ID",
      "TRELLO_REVIEW_LIST_ID",
      "TRELLO_DONE_LIST_ID",
      "TRELLO_CANDIDATE_SYNC_ENABLED",
    ],
    what:
      "Where candidate listings go for review in Trello: the key and token that let this site write there, the board, the list they arrive in, the list they move to once handled, and the switch that turns the whole thing on.",
    without:
      "Candidates stay in the review queue on this site, which is a complete way to work through them. Nothing is sent anywhere.",
    weight: "nicety",
    where:
      "Trello → Power-Ups → API key for the first two; the board's URL for the board id; each list's own id from the board's export. The switch is the last thing to set, once the rest are right.",
  },
  {
    vars: ["STAY22_API_KEY"],
    what: "Stay22 Direct Travel API key — live places to stay and prices on Search booking partners.",
    without:
      "Where to stay still opens via the Stay22 ID on the earnings screen (or Booking.com). Live options on the page stay off until this is set.",
    weight: "feature",
    where: "hub.stay22.com → Settings → API. The AID on the earnings screen is separate and still required for tracked links.",
  },
  {
    vars: ["SITE_ACCESS_PASSWORD"],
    what: "The full code that gets somebody into the site while it is closed, and keeps them in.",
    without:
      "The admin password is used for both, so anybody you let in to look at the site is holding the key to the admin as well.",
    weight: "feature",
  },
  {
    vars: ["SITE_PREVIEW_PASSWORD"],
    what: "The one-off code for somebody you want to show the site to while it is closed.",
    without: "Only the full code gets anybody in while the site is locked, and that code lets them keep coming back.",
    weight: "nicety",
  },
  {
    vars: ["GOOGLE_ROUTES_URL"],
    what: "Where the traffic-aware driving times are asked for. Google's own address unless this says otherwise.",
    without: "Nothing. It exists so this path can be pointed at a stub during testing.",
    weight: "nicety",
  },
  {
    vars: ["OSRM_ROUTER_URL"],
    what: "The open router used when Google has no answer. The public one unless this points somewhere else.",
    without: "Nothing. Set it only to use a self-hosted router.",
    weight: "nicety",
  },
  {
    vars: ["TRIP_ARRANGEMENT"],
    what: 'Set to "1" to switch on arranging trips for people — taking the request and acting on it.',
    without:
      "The pages that offer it stay up and say it is coming soon, and the form does not send. That is the decision, not an accident: nobody should be able to ask for something there is nobody to do yet.",
    weight: "nicety",
  },
  {
    vars: ["DEFAULT_PHONE_COUNTRY"],
    what: "Which country a phone number typed without a code belongs to.",
    without: "It is read as American, so somebody in London typing their own number gets it stored wrong.",
    weight: "nicety",
  },
  {
    vars: ["GITHUB_ISSUE_TOKEN", "GITHUB_ISSUE_REPO"],
    what:
      "Files a reported site fault as an issue on the code repository, so it can be picked up and fixed. Only site faults — never a correction to a place, a hechsher or a phone number, which no repository can settle.",
    without:
      "A reported fault still reaches your inbox and still makes a Trello card. It simply does not open an issue as well.",
    weight: "nicety",
    where: "A GitHub fine-grained token with Issues: write on this repository, and the repo as owner/name.",
  },
  {
    vars: ["DIRECTORY_FEATURED_NOTE"],
    what: "The wording shown beside a featured listing in the directory.",
    without: "The built-in wording is used. Nothing breaks.",
    weight: "nicety",
  },
  {
    vars: ["SITE_LOCK_ENABLED"],
    what: "Closes the whole website to anybody without a code.",
    without: "The site is open, which is what you want once it is live.",
    weight: "nicety",
  },
];

/** Set means "has a value". It does NOT mean the key works. */
export type Reading = { connection: Connection; missing: string[]; ready: boolean };

/**
 * Which connections are configured, given a map of name to value.
 *
 * The values are read only for emptiness. `env` is passed in rather than read
 * here so this can be tested, and so the caller is the one that decides which
 * variables to look at — Next substitutes them by name, and a whole-object
 * read is not the same thing.
 */
export function readConnections(env: Record<string, string | undefined>): Reading[] {
  return CONNECTIONS.map((connection) => {
    const missing = connection.vars.filter((name) => !env[name]?.trim());
    return { connection, missing, ready: missing.length === 0 };
  });
}

/**
 * Some connections are happy with one of their variables rather than all.
 *
 * Twilio takes either a messaging service or a from-number; the assistant
 * takes either model. Saying "not set" because the other one is absent would
 * send somebody looking for a key they do not need.
 */
const ANY_ONE_OF: Record<string, string[][]> = {
  TWILIO_ACCOUNT_SID: [["TWILIO_MESSAGING_SERVICE_SID", "TWILIO_FROM_NUMBER"]],
  ANTHROPIC_API_KEY: [["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]],
  OPENAI_API_KEY: [["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]],
  // Either name of the Firebase service account works (FIREBASE_SERVICE_ACCOUNT_JSON is read first).
  FIREBASE_SERVICE_ACCOUNT_JSON: [["FIREBASE_SERVICE_ACCOUNT_JSON", "FCM_SERVICE_ACCOUNT_JSON"]],
  OWNER_NOTIFICATION_EMAIL: [["OWNER_NOTIFICATION_EMAIL", "CONTACT_NOTIFICATION_EMAIL", "CONTACT_NOTIFICATION_EMAIL_ITINERARIES", "OWNER_EMAIL"]],
};

/** The same reading, with the either-or connections judged properly. */
export function readConnectionsProperly(env: Record<string, string | undefined>): Reading[] {
  return readConnections(env).map((reading) => {
    const groups = ANY_ONE_OF[reading.connection.vars[0]];
    if (!groups) return reading;
    const missing = reading.missing.filter((name) => {
      const group = groups.find((g) => g.includes(name));
      // Not missing if anything else in its group is set.
      return !group?.some((other) => env[other]?.trim());
    });
    return { ...reading, missing, ready: missing.length === 0 };
  });
}

/**
 * What to say at the top: the things that would stop the site working.
 *
 * Counts only the essentials, because a launch checklist that says "6 things
 * are not set" when five of them are optional teaches somebody to ignore it.
 */
export function launchSummary(readings: Reading[]): string {
  const broken = readings.filter((r) => !r.ready && r.connection.weight === "essential");
  const features = readings.filter((r) => !r.ready && r.connection.weight === "feature");
  if (broken.length > 0) {
    return `${broken.length} thing${broken.length === 1 ? "" : "s"} the site cannot run without ${broken.length === 1 ? "is" : "are"} not set.`;
  }
  if (features.length > 0) {
    return `Everything essential is set. ${features.length} whole feature${features.length === 1 ? "" : "s"} would be off.`;
  }
  return "Everything is set. Whether each key actually works is a separate question — use the tests below.";
}

const ORDER: Record<Weight, number> = { essential: 0, feature: 1, nicety: 2 };

/** Worst first, and within that the ones that are not set. */
export function sortForReview(readings: Reading[]): Reading[] {
  return [...readings].sort(
    (a, b) =>
      ORDER[a.connection.weight] - ORDER[b.connection.weight] ||
      Number(a.ready) - Number(b.ready) ||
      a.connection.vars[0].localeCompare(b.connection.vars[0]),
  );
}

export const WEIGHT_LABELS: Record<Weight, string> = {
  essential: "The site needs this",
  feature: "A whole feature depends on it",
  nicety: "Optional",
};
