# Admin cleanup plan

Proposal only. Nothing in this branch changes a page, a menu, an API, a cron job, or a deploy. Avraham can approve the shape below before any screen is removed.

The admin he uses is `admin.whitegloveitineraries.com`. The same screens also exist at `/admin` on the public host when `ADMIN_HOST_ONLY` is off. On the admin host the `/admin` prefix is stripped, so `admin.…/settings` is the same screen as `/admin/settings`.

Last-touched dates are the latest commit that edited that file, through 6 December 2026. A September color or header commit means the screen’s job has not been reworked since then.

## Why it feels like a mess

The left menu is still two products.

- **Itineraries** (the live work): Dashboard, Advertisements, and Settings. Settings hides about twenty screens, including the only place he records a booking.
- **Kosher Travel** (the closed site’s catalog): Needs review, Pages, and Directory. Directory hides about twenty more screens (kevarim, shuls, mikvaos, eruvin, borders, and so on).

On top of that, every screen also shows a search box, a “Kosher Travel site” button, a “View site” link, a breadcrumb, a recently-visited list, and a quick-add row (Add, Kever, Heritage town, Shomer, Business, Advert, Page). The header and the footer both repeat the Kosher Travel site link.

The travel-agent work is real and recent. Home and Itineraries & bookings were touched on 6 December 2026. Almost every Kosher catalog screen was last touched on 24 August or 3 September 2026, for a header or a color pass.

## What he actually does, and where it lives today

These are the decisions already made. This proposal only gives them a front door.

| Work | Today | Gap |
| --- | --- | --- |
| Per-agent logins, Avraham as owner | `/admin/team` grants an agent. `/api/admin/session` lets that agent open the admin as themselves. The shared password still opens every screen and is not tied to a name. | Keep both doors for now. The menu name becomes Agents. Avraham stays the unrestricted owner. |
| A simple client list | `/admin/accounts` lists customers, plans, and saved-itinerary counts. Support codes are a second screen. | Clients becomes that list. Plan selling stays off the front of it. |
| An order ledger | There is no ledger. Booking notes (hotel, transfers, deadlines, cancellation window) are text fields on a flight itinerary. A Duffel ticket lives in Duffel, on `/admin/duffel`. | Bookings becomes the ledger view of those same records. This proposal does not build it. |
| Itinerary emails to clients | A saved flight itinerary has a link, `/f/{shareId}`, and a “View / print” button. | That link stays. It sits under Itineraries. |
| Check-in and follow-up reminders | Three types: Flight check-in, Hotel check-in, Booking follow-up. They are stored in Upstash Redis and emailed from the Cloudflare cron that hits `/api/cron/flight-status` every 30 minutes (`runBookingReminders` in `lib/booking-reminder-store.ts`, mail through `lib/email.ts`). A scheduled reminder can be canceled on the itinerary. | Reminders stay. They show on Home and under Bookings. |
| Cancellations in the dashboard | He can cancel a reminder. He can type a cancellation window into the booking notes. He cannot void a Duffel ticket from a list, because there is no list of orders. | The future Bookings screen records a cancellation on the order. Calling Duffel to void a ticket is a later step, and it is not part of this approval. |

Purchases stay closed. Free tiers only. Plans, earnings, advertisements, and the travel-gear shelf come off the front of the menu. Their data stays.

## Proposed menu

Seven items. The Kosher catalog is the seventh, one door, because he asked to keep that archive inside the admin. It is not mixed into the daily work.

1. **Home** — upcoming departures, today’s reminders, recent bookings, alerts.
2. **Bookings** — the order ledger, Duffel, and reminders.
3. **Clients** — the client list and messages.
4. **Itineraries** — flight itineraries and the link emailed to the client.
5. **Agents** — who else can sign in. Avraham is the owner.
6. **Settings** — access, connections, passwords, and the money log. Everything else in Settings is one more click, not a sidebar of twenty.
7. **Archive** — the closed Kosher Travel catalog. Same URLs as today, reached from one screen instead of a second dashboard.

A section lists its own few links only while he is inside it. The other dashboard switch (Itineraries | Kosher Travel), the quick-add row, and the duplicate header buttons come off.

Home, in plain terms:

- **Upcoming departures.** The next trips, client, route, and whether check-in or a follow-up is still ahead.
- **Today’s reminders.** Flight check-in, hotel check-in, and follow-up emails due today, with a way to cancel one.
- **Recent bookings.** Bookings recorded on an itinerary, newest first. Duffel stays a button on Bookings, not a surprise charge from Home.
- **Alerts.** Unanswered messages, a reminder that failed to send, and a connection that is down. An empty day is one quiet line, not a wall of zeros.

The static mock is `docs/admin-cleanup-mockup/proposed-home.html`. It uses the site’s ivory canvas, warm white cards, navy `#1F2E5C`, and brass `#C6A15B`. The names on it are samples.

## Where every current route goes

| Current path | Proposed place |
| --- | --- |
| `/admin` | Home. Replace the launcher grid. |
| `/admin/login` | Keep. Sign-in, no menu. |
| `/admin/flight-itineraries` | Itineraries, and the booking notes on the same records under Bookings, until a real ledger page exists. One URL for now. |
| `/admin/duffel`, `/admin/duffel/review` | Bookings. Leave the files alone while PR #522 is open. |
| `/admin/accounts` | Clients. |
| `/admin/accounts/support` | Merge into the client row. |
| `/admin/messages` | Clients → Messages. |
| `/admin/team` | Agents. |
| `/admin/finances` | Settings → Money. It is his expense log, not a client order. |
| `/admin/settings` | Settings, shortened to the few cards he still opens. |
| `/admin/settings/passwords` | Settings. |
| `/admin/settings/website` | Settings. |
| `/admin/settings/connections` | Settings. Leave the file alone while PRs #522 and #523 are open. |
| `/admin/settings/security` | Settings. |
| `/admin/history` | Settings → Audit log. |
| `/admin/settings/words`, `/admin/settings/about` | Settings → Website text. Hide from the top list. |
| `/admin/settings/limits`, `/admin/settings/plans` | Hide. Purchases are closed. Do not delete them: plan keys are stored on live accounts. |
| `/admin/settings/growth`, `/admin/growth` | Hide. Two different “Growth” screens. Neither is daily work. |
| `/admin/settings/earnings`, `/admin/travel`, `/admin/settings/travel-gear` | Hide under Settings → Partners. The gear shelf stays off the rest of the site. |
| `/admin/settings/travel-essentials` | Remove later. It is only a redirect to earnings. |
| `/admin/settings/move-files` | Hide. One-time copy off the old hosts, 18 November 2026. |
| `/admin/settings/trello` | Archive. Editorial board for the closed catalog. |
| `/admin/advertisements` | Hide. Promotions for a site that is no longer public. |
| `/admin/kosher-travel` and every Directory / Pages screen below | Archive. Hide from the daily menu. Do not delete the Neon data. |
| `/admin/alerts` | Remove the links. There is no such page. Settings and Growth still point at it. |

Aliases on the admin host, keep until bookmarks die: `/users` → accounts, `/audit-log` → history, `/providers` → directory businesses.

## How a route is judged

- **Keep** — daily work, or a control that still protects the site.
- **Merge into X** — same job, reached from the parent instead of its own menu row.
- **Hide** — take it out of the menu. The URL and the data stay.
- **Remove** — the page is a redirect, or the link goes nowhere. Not done in this branch.

Area gates (`components/AreaGate.tsx`) are unchanged by this proposal. They are content, directory, advertisements, money, and access. A later menu change has to keep those gates. Hiding a link is not the lock.

## Inventory — live itineraries work

| Path | What it does | In the menu | Depends on | Last touched | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `/admin` | Home: customer counts, alerts, and a list of shortcuts. | Itineraries → Dashboard. | Upstash for accounts, messages, plan requests, and visit counts. Promotions in Redis. Each read can fail on its own. | 2026-12-06 — Add itinerary booking workspace and scheduled check-in emails | Keep as Home. Drop the shortcut grid. |
| `/admin/login` | Password or agent sign-in. | Not in the menu. The layout shows this instead of the shell. | Admin cookie (`lib/secure-access.ts`). | 2026-09-03 — New color system | Keep. |
| `/admin/flight-itineraries` | Save a flight itinerary, attach booking notes, and schedule check-in or follow-up email. | Settings → Itineraries & bookings. Also a home shortcut. | Upstash: flight itineraries and `white-glove:booking-reminders`. Public page `/f/{shareId}`. Emails sent by the flight-status cron. | 2026-12-06 — Add per-flight traveler, baggage and booking details | Keep. Show under Itineraries and Bookings. |
| `/admin/duffel` | Search and book flights through Duffel. Admin only. A booking here charges a card. | Settings → Duffel. | Duffel token. Does not run a search until he asks. Review continues at `/admin/duffel/review`. | 2026-09-03 — New color system. PR #522 adds a live/test banner on top of this. | Keep under Bookings. Do not edit those files in a cleanup. |
| `/admin/duffel/review` | Pay and issue the ticket for an offer chosen on the Duffel screen. | Not a menu row. The Duffel screen links here. | Duffel. Area gate: money. | 2026-08-12 — Keep Duffel search and booking in the admin only | Keep under Bookings. Same PR #522 warning. |
| `/admin/accounts` | Find a customer, set Regular or Pro, see how many itineraries they saved. | Settings → Customers. Home shortcut. | Upstash accounts. Invitations from this screen. PR #518 edits `lib/account-store.ts`. | 2026-11-29 — Simplify admin customer management | Keep as Clients. |
| `/admin/accounts/support` | Open a customer’s one-time support code and see the schedule only. | Settings → Itinerary support. Home shortcut. | The customer’s share code. No private files. | 2026-11-29 — Simplify admin customer management | Merge into the client row. |
| `/admin/messages` | Contact, trip, and flight-request messages, kept even when email fails. | Settings → Messages. | Upstash contact store. | 2026-09-03 — New color system | Merge into Clients → Messages. |
| `/admin/team` | Let someone into the closed site, or into the admin, and narrow what they can open. | Settings → Team. | Upstash admin roles. | 2026-08-24 — Standardize headers | Keep as Agents. |
| `/admin/finances` | Log his own expenses and totals. Not client invoices. | Settings → Finances. | Upstash expenses, plus receipt files. | 2026-08-24 — Standardize headers | Merge into Settings → Money. |
| `/admin/travel` | Which company supplies flights, hotels, and cars, and whether that supplier is off, in testing, or public. | Settings → Travel providers. | Provider config. The compare API spends live supplier calls. | 2026-09-03 — New color system | Hide under Settings → Partners. |
| `/admin/advertisements` | Banners, popups, and full-screen promotions. | Its own top-level item on the Itineraries side. | Upstash promotions. Public pages read the same store when a promotion is on. | 2026-08-24 — Standardize headers | Hide. Do not delete the store. |

## Inventory — Settings

| Path | What it does | In the menu | Depends on | Last touched | Recommendation |
| --- | --- | --- | --- | --- | --- |
| `/admin/settings` | A wall of cards for access, growth, money, and advanced tools. | Itineraries → Settings. | Visit stats and the site lock, when Redis is connected. | 2026-11-29 — Expand searchable itinerary templates | Keep the page. Cut it down to access, connections, passwords, and money. |
| `/admin/settings/website` | Open the public site, close it, or close selected paths. | Settings card and Settings child. | Redis site lock, and `/api/admin/site-lock`. | 2026-11-23 — Track public itinerary template copies | Keep under Settings. |
| `/admin/settings/passwords` | Change the admin code and the visitor code used when the site is closed. Also booking guest passes. | Settings card and child. | Password store, or the host env when the store is off. `/api/admin/password`, `/api/admin/booking-guest-pass`. | 2026-11-22 — Add booking password recovery and expiring guest passes | Keep under Settings. |
| `/admin/settings/connections` | Whether email, maps, and the assistant are configured. | Settings card and child. Home shortcut. | Reads env status. Buttons can send a test email, a Routes check, an AI check, or a Duffel search. | 2026-11-23 — Port the family trip companion. Also edited on open PRs #522 and #523. | Keep under Settings. Do not edit it in a cleanup until those PRs land. |
| `/admin/settings/security` | What the content-security policy blocked. | Settings card and child. | The CSP report log. | 2026-11-18 — Remove the authenticator-app second factor | Keep under Settings. |
| `/admin/history` | Edits from the last 30 days, and a way to put one back. | Settings card, labeled Audit log. | The edit history store. Filtered by area grant. | 2026-08-24 — Standardize headers | Keep under Settings. |
| `/admin/settings/words` | Headline, contact line, and footer. | Settings card and child. | Redis, when connected. | 2026-08-24 — Standardize headers | Hide under Settings → Website text. |
| `/admin/settings/about` | Optional About fields. Blank stays hidden. The page is finished empty. | Settings card and child. | Redis. | 2026-08-24 — Standardize headers | Hide under Website text. Do not treat empty fields as a task. |
| `/admin/settings/limits` | Two saved itineraries on Regular and Pro. | Settings card and child. | Redis plan limits. | 2026-11-29 — Simplify admin customer management | Hide. Purchases are closed. |
| `/admin/settings/plans` | Whether Pro is for sale, and on what terms. Amounts are not hardcoded. | Settings card and child. | Redis offering record. Must not be overwritten by a development flag. | 2026-11-29 — Simplify admin customer management | Hide. Do not delete. Live accounts store the plan key. |
| `/admin/settings/growth` | Itinerary traffic, templates, and customer activity. | Settings card. Easy to confuse with `/admin/growth`. | Redis analytics. | 2026-11-29 — Expand searchable itinerary templates | Hide. |
| `/admin/settings/earnings` | Partner searches, placements, and the old travel-essentials cards (insurance, eSIM, transfers, tours). | Settings card and child. | Redis partner config. | 2026-09-03 — New color system | Hide under Partners. |
| `/admin/settings/travel-gear` | The Amazon shelf: title, picture, and price typed by hand. | Settings card and child. | Redis. | 2026-09-03 — New color system | Hide. The shelf stays on its two public homes only. |
| `/admin/settings/travel-essentials` | Redirects to the earnings section. No form of its own. | Not in the menu, on purpose. Settings still has a card, pointed at the earnings anchor. | None. | 2026-08-11 — Add DiscoverCars, and put the whole of the money on one screen | Remove the redirect page later, after bookmarks are checked. |
| `/admin/settings/move-files` | One-time copy of uploads off the two old Railway disks into Blobs or R2. | Settings card and child. | `/api/admin/media-copy` and `/api/cron/media-list`. | 2026-11-18 — Prepare for Netlify | Hide. |
| `/admin/settings/trello` | Turn inbound pictures, listing requests, and reports into Trello cards. | Settings card and child. | Trello credentials in the host. Redis. | 2026-09-03 — New color system | Hide under Archive. |

`/admin/alerts` is linked from the Settings growth block and from `/admin/growth`. There is no `app/admin/alerts` page. Remove those two links when a cleanup is allowed to touch code.

## Inventory — Kosher Travel archive

These screens are the closed catalog. Public visitors do not get them. He still opens the whole old site from the admin header, at `/site` on the admin host (`lib/kosher-site-archive.ts`). That button can move onto the Archive screen. The data stays in Neon and in the built-in files. Recommendation for every row in this table is **Hide under Archive**, unless the row says otherwise.

The menu today: Kosher Travel dashboard, Needs review, Pages (with children), Directory (with children). Area gates are on each folder.

| Path | What it does | In the menu | Depends on | Last touched |
| --- | --- | --- | --- | --- |
| `/admin/kosher-travel` | Front door of the archive: counts, quick add, and every archive link again. | Kosher side, and the dashboard switch. | Page list and the checklist. Counts of built-in content need no database. | 2026-11-19 — Split the admin into an Itineraries and a Kosher Travel dashboard |
| `/admin/imports/needs-review` | One unpublished listing candidate at a time. | Its own Kosher item, and again under Directory. | Neon import queue. A large queue is not counted on the dashboard, on purpose. | 2026-09-07 — Import review: one count, kosher food publishes here |
| `/admin/imports` | Bring source-backed candidates into the private queue. | Directory → Bulk imports. | Neon. | 2026-09-03 — New color system |
| `/admin/imports/[id]` | Edit and publish one candidate, including kosher food. | Not a menu row. The queue opens it. | Neon. Publishing can create a town page. | 2026-09-07 — Import review |
| `/admin/imports/trello` | Send editorial candidates to the Trello board. | Directory → Trello cards. | Trello. Export API. | 2026-08-24 — Standardize headers |
| `/admin/pages` | Edit site pages, then publish or save a draft. | Kosher → Pages. | Neon pages. | 2026-08-24 — Standardize headers |
| `/admin/reports` | Which empty pages people open, and which searches find nothing. | Pages → Reports. | Upstash analytics. No visitor names. | 2026-11-23 — Port the family trip companion |
| `/admin/growth` | Searches, empty results, and booking clicks for the old site. | Pages → Growth. Not the same screen as Settings → Itinerary growth. | Upstash. | 2026-09-03 — New color system |
| `/admin/updates` | Dated notices on a destination page. They expire on their own. | Pages → Current updates. | Neon / content store. | 2026-08-26 — Current updates: dated notices that expire |
| `/admin/seasons` | When Pesach and Sukkos prompts show. | Pages → Seasons. | Content store. | 2026-09-02 — Seasonal chips, photo import |
| `/admin/inventory` | Checklist of unfinished pages, with owner notes. | Pages → Checklist. | Checklist store. API `/api/admin/inventory`. | 2026-08-24 — Standardize headers |
| `/admin/data-health` | What listing fields are missing. | Pages → Data health. | Built-in content plus the database. | 2026-09-03 — New color system |
| `/admin/directory` | One list of cemeteries, towns, and businesses. | Kosher → Directory. | Built-in files, plus businesses from Neon when the database answers. | 2026-09-02 — Seasonal chips, photo import |
| `/admin/add` | Add a cemetery, a tzadik, or a page, and finish it later. | Directory → Add. Also quick-add. | Neon. | 2026-09-03 — New color system |
| `/admin/kevarim` | Who is buried where. | Directory → Tzaddikim. Quick-add “Kever”. | Neon and built-in kevarim. | 2026-08-24 — Standardize headers |
| `/admin/shomrim` | Phone numbers for getting into a cemetery. | Directory → Shomrim. Quick-add. | Neon. The content export includes these numbers. | 2026-08-24 — Standardize headers |
| `/admin/destinations` | Heritage towns that have kevarim. | Directory → Heritage towns. Quick-add. | Neon and built-in towns. | 2026-09-03 — New color system |
| `/admin/vacation-destinations` | Holiday destinations and the advice on them. | Directory → Vacation destinations. | Neon and built-in destinations. | 2026-09-03 — New color system |
| `/admin/directory/attractions` | Things to do already listed. | Directory child. | Directory store. | 2026-08-24 — Standardize headers |
| `/admin/directory/stays` | Places to stay already listed. | Directory child. | Directory store. | 2026-08-24 — Standardize headers |
| `/admin/directory/stays/[slug]/edit` | Edit one place to stay. | Not a menu row. The stays list opens it. | Directory store. | 2026-08-24 — Standardize headers |
| `/admin/kosher-apartments` | Sites and hosts that rent kosher apartments. | Directory child. | Directory store. | 2026-08-24 — Merge into the strategy branch |
| `/admin/directory/food` | Kosher food listings. | Directory child. | Directory store. Kashrus is confirmed on the import review screen. | 2026-08-24 — Standardize headers |
| `/admin/countries` | A placeholder. It says there is no country editor. The home count is derived from towns. | Directory → Countries. | None. It does not save. | 2026-09-03 — New color system. **Hide.** A stub, not a tool. |
| `/admin/airports` | Airports offered to flight search and the old planner. | Directory → Airports. | Built-in airport list, plus any he added. | 2026-08-24 — Standardize headers |
| `/admin/planner` | How the old planner decides a day is full. This is not the public itinerary planner. | Directory → Planner. | Planner assumption config. | 2026-08-24 — Standardize headers |
| `/admin/borders` | Border crossings, hours, and notes. | Directory → Borders. | Content store. | 2026-08-24 — Standardize headers |
| `/admin/hechsherim` | Who certifies a kosher place. A badge is saved only with a source. | Directory child. | Neon. | 2026-08-24 — Standardize headers |
| `/admin/mikvaos` | Mikvah listings. | Directory child. | Neon and built-in listings. | 2026-08-24 — Merge into the strategy branch |
| `/admin/eruvin` | Community eruvin for the old public page. | Directory child. | Content store. | 2026-08-24 — Merge into the strategy branch |
| `/admin/shuls` | Shuls that are not already part of a town write-up. | Directory child. | Content store. | 2026-08-24 — Merge into the strategy branch |
| `/admin/heritage-cemeteries` | Cemetery locator entries, many of them sourced from Nesiya Tova. | Directory child. | Content store. | 2026-08-24 — Standardize headers |
| `/admin/directory/businesses` | Operators, planners, and guides. | Directory → Businesses. Quick-add. Alias `/admin/providers`. | Neon providers. | 2026-09-03 — New color system |
| `/admin/directory-listings` | Drivers and agencies in the store. | Directory → Listings. Easy to confuse with Directory itself. | Neon. | 2026-08-24 — Standardize headers. **Merge into Businesses** inside Archive. |
| `/admin/recycle` | Put back something deleted in the last 30 days. | Directory → Deleted. | The recycle store, filtered by area. | 2026-08-24 — Standardize headers. **Keep inside Archive.** He still needs undo. |

## Menu chrome that is not its own page

| Piece | Where | Recommendation |
| --- | --- | --- |
| Itineraries / Kosher Travel switch | Top of the sidebar (`ADMIN_SIDES`). | Remove the switch. Archive is the seventh item. |
| Search | Header. Jumps to screens, and from three characters also searches accounts (`/api/admin/search`). | Keep a small search. It should find a client, a booking, or an itinerary first. |
| Quick add | Under the header, on every screen: Add, Kever, Heritage town, Shomer, Business, Advert, Page. | Remove from the daily shell. Add stays inside Archive. |
| Kosher Travel site | Header button and footer link. Opens `/site` on the admin host. | One link on the Archive screen. |
| View site | Header and footer. Public site origin. | One quiet link in Settings is enough. |
| Breadcrumbs and recently visited | `components/AdminTrail.tsx`. Recent list is in the browser only. | Keep a short breadcrumb. Drop the recent row once the menu is seven items. |
| Idle sign-out | Two hours, then `/api/admin/logout`. | Keep. |
| Area gates | Five areas, one layout per folder. | Keep. The new menu must not bypass them. |

## Admin host

`ADMIN_HOST` (production: the admin subdomain) makes every admin path on that host rewrite to `app/admin`. `ADMIN_HOST_ONLY=1` sends a public `/admin` URL to that host. A value that matches the public site is ignored, so a typo cannot turn the public site into the login. The segment list is `ADMIN_HOST_SEGMENTS` in `lib/admin-host.ts`. A cleanup that removes a folder has to update that list and `lib/admin-permissions.ts` together. This proposal does not.

Login on the admin host is `/login`. The canonical path is still `/admin/login`.

## Admin API routes

These are not in the menu. Pages and buttons call them. None of them should be deleted just because a menu row is hidden. The Duffel test route performs a live Duffel search. This audit did not call it.

| Path | What it does | Last touched | Recommendation |
| --- | --- | --- | --- |
| `POST /api/admin/session` | Open the admin as a named agent, without the shared password. | 2026-11-18 — Remove the authenticator-app second factor | Keep. This is the per-agent login. |
| `POST /api/admin/logout` | End the admin session. | 2026-07-31 — The admin now knows who is in it | Keep. |
| `POST /api/admin/password` | Change an access code. | 2026-08-25 — Record who changed the locks | Keep. |
| `POST /api/admin/site-lock` | Open or close the public site. | 2026-08-25 — Record who changed the locks | Keep. |
| `POST /api/admin/locked-paths` | Close selected public paths. | 2026-07-28 — Admin portal redesign | Keep with website access. |
| `POST /api/admin/access-log` | Revoke every admin cookie, or clear the sign-in log. | 2026-08-25 — Record who changed the locks | Keep under Settings. |
| `GET/POST /api/admin/account-invitations` | Create and list invitation links. Public signup is invitation-only. | 2026-11-03 — Make accounts invitation-only | Keep with Clients. He copies the link himself. |
| `POST /api/admin/accounts` | Change a customer’s name, phone, or email. | 2026-07-28 — Admin portal redesign | Keep with Clients. |
| `POST /api/admin/booking-guest-pass` | Issue or revoke a short-lived booking guest pass. | 2026-11-22 — Booking password recovery and guest passes | Keep with Passwords. |
| `GET /api/admin/search` | The header search. | 2026-11-08 — Lighten site palette and improve admin search | Keep. Point it at clients and bookings. |
| `GET/POST /api/admin/email-test` | Report whether email is configured, or send a test to an owner inbox. | 2026-08-24 — Split the contact inbox per brand | Keep on Connections. Do not add a button that sends mail from Home. |
| `GET /api/admin/routing-test` | Live Google Routes check. | 2026-07-29 — The Maps key had an invisible character | Keep on Connections. It spends a Routes call. |
| `POST /api/admin/ai-test` | Tiny live call to confirm the assistant key. | 2026-07-28 — Admin portal redesign | Keep on Connections. |
| `GET /api/admin/duffel-test` | Live Duffel offer search to see if the token works. | 2026-11-04 — Focus the travel app | Keep on Connections. Do not run it from a cleanup. Overlaps Duffel work in #522. |
| `POST /api/admin/travel/compare` | Live supplier comparison. Admin only. | 2026-08-17 — Give RouteStack’s live flight search the time it takes | Hide with Travel providers. The route stays until that screen is actually removed. |
| `GET/POST/DELETE /api/admin/expenses` and `…/receipt` | The expense log and a receipt file. | 2026-07-28 — Admin portal redesign | Keep with Settings → Money. |
| `GET/POST /api/admin/content` | Read and save promotions, locations, and review decisions. | 2026-09-06 — Sent-in places: fill the fields in, and publish on Accept | Hide with advertisements and the archive. The route stays while those screens exist. |
| `GET/POST/DELETE /api/admin/directory` | Directory reads and writes. | 2026-08-13 — Cache map and listing pages | Archive. |
| `POST /api/admin/listing` | Save the everyday fields of one listing. | 2026-09-02 — Seasonal chips, photo import | Archive. |
| `GET/POST /api/admin/inventory` | The unfinished-pages checklist. | 2026-07-28 — Admin portal redesign | Archive. |
| `GET /api/admin/export` | Download the content corpus as one JSON file. Includes shomer phone numbers. | 2026-07-30 — Every quarter has a stay, and the first backup | Keep available from Archive. Do not put it on Home. |
| `POST /api/admin/db-setup` | Create tables and import built-in content. Needs `DATABASE_URL`. | 2026-08-16 — Pictures move from Redis onto the attached disk | Hide. One-time setup. Do not remove until he confirms he will not re-seed. |
| `POST /api/admin/media` | Upload a file into the media store. | 2026-08-16 — Pictures move from Redis onto the attached disk | Archive, for listing photos. |
| `POST /api/admin/media-copy` | Copy uploads off the old Railway hosts into Blobs or R2. | 2026-11-18 — Run on Cloudflare Workers too | Hide with Move uploaded files. |
| `GET /api/admin/imports/trello/export` | Offline Trello card payload. No credentials in the file. | 2026-08-11 — Add review queues | Archive. |

## Crons that the admin depends on

Not admin pages. Hiding a menu row must not stop these.

| Caller | Route | What it does for him |
| --- | --- | --- |
| Cloudflare cron, every 30 minutes (`wrangler.jsonc`, `cloudflare-worker.ts`) | `/api/cron/flight-status` | Rechecks followed flights, and sends due booking reminder emails. |
| GitHub Actions `daily-notifications.yml`, 13:17 UTC | `/api/cron/trip-reminders` | Older advisor-to-client chat reminders (“you leave in 3 days”). Separate from the check-in emails. |
| Same workflow | `/api/cron/trip-alerts` | The traveler’s own trip alerts. |
| Same workflow | `/api/cron/health` | A daily health check. |
| Move-files screen | `/api/cron/media-list` | Lists files on an old host so the one-time copy can run. |

PR #518 rewrites the flight-status cron and the AeroDataBox budget. A bookings cleanup that changes when reminders send has to wait for that PR, or it will conflict.

## Open work this cleanup must not step on

Checked against the open pull requests on 7 December 2026. This branch does not edit any of their files.

| PR | What it actually changes | Admin overlap |
| --- | --- | --- |
| [#522](https://github.com/Enove-nyc/Whiteglove/pull/522) Duffel live vs test | `app/admin/duffel/*`, `app/private-booking/layout.tsx`, `lib/duffel-token.ts`, and (in that PR’s description) `app/admin/settings/connections/page.tsx` and `lib/connections.ts`. | **Bookings → Duffel**, and **Settings → Connections**. Leave both alone. |
| [#523](https://github.com/Enove-nyc/Whiteglove/pull/523) Duffel closed to the public, branch `polish/no-public-duffel` | Adds `lib/duffel-public.ts`. Edits `app/admin/settings/connections/page.tsx`, `lib/connections.ts`, private-booking pages, and `lib/duffel-guard.ts`. | **Connections** again. The public site staying off Duffel is already the rule this menu should describe. |
| [#518](https://github.com/Enove-nyc/Whiteglove/pull/518) AeroDataBox free quota | `app/api/cron/flight-status/route.ts`, `lib/aerodatabox.ts`, `lib/connections.ts`, `lib/account-store.ts`, flight-status helpers. | **Booking reminder emails** go out from that cron. **Connections** reads `lib/connections.ts`. **Clients** reads `lib/account-store.ts`. |
| [#511](https://github.com/Enove-nyc/Whiteglove/pull/511) Preview builds without a database | `open-next.config.ts`, `package.json`, `scripts/cloudflare-build.mjs`, and a test. It discusses Wrangler previews. It does not edit `wrangler.jsonc`, `cloudflare-worker.ts`, `middleware.ts`, or an admin page. | No admin route. |
| [#515](https://github.com/Enove-nyc/Whiteglove/pull/515) Paid upgrades later | `docs/paid-upgrades-later.md` only. #522 also touches that doc. | No admin route. Hiding Plans and Earnings agrees with it: nothing there is approved to sell. |

`middleware.ts`, `wrangler.jsonc`, `cloudflare-worker.ts`, and `lib/email.ts` are not in those five diffs. Reminder mail still goes through `lib/email.ts`. A later change to that mail, to the admin host rewrite, or to the 30-minute cron should look at those branches again before editing.

## What approval allows, later

Not in this branch.

1. Replace the sidebar with the seven items. Archive holds the Kosher list. Settings holds a short list.
2. Rebuild Home as the four blocks above.
3. Point Bookings and Itineraries at the flight-itinerary records that already exist. A separate ledger page comes after, using the same Redis records, not a new database.
4. Rename Customers to Clients and Team to Agents in the menu only.
5. Delete the `/admin/alerts` links, and later the travel-essentials redirect, once he says the menu is right.
6. Leave Duffel files, Connections, the flight-status cron, and `lib/account-store.ts` untouched until #522, #523, and #518 have merged or been closed.

Nothing is deleted, merged, or deployed by accepting this document. Accepting it only says the seven-item menu is the one to build next.

## How the pictures were made

The current screens were opened on a local dev server with a development-only admin cookie. No Duffel token, no Redis, and no database were configured, and no live Duffel, Routes, or email call was made. Empty stores are why Settings says “Needs the private store” and why Directory says the businesses on screen are the ones that ship with the site. The proposed home is the static file in `docs/admin-cleanup-mockup/`. It is not imported by the app. The names on it are samples.
