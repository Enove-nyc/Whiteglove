import DisplayPrefsApply from "@/components/DisplayPrefsApply";
import type { Metadata, Viewport } from "next";
import { Playfair_Display } from "next/font/google";

const playfair = Playfair_Display({ subsets: ["latin"], weight: ["500", "600"], display: "swap", variable: "--font-playfair" });
import "./globals.css";
import SearchPalette from "@/components/SearchPalette";
import TravelAssistantPopup from "@/components/TravelAssistantPopup";
import SiteAssistant from "@/components/SiteAssistant";
import { DIRECTORY_SEARCH_IS_PUBLIC } from "@/lib/public-access";
import { BookingLinkProvider } from "@/components/BookingLinkProvider";
import { SignInGateProvider } from "@/components/SignInGate";
import IdleLogout from "@/components/IdleLogout";
import { readBookingLink } from "@/lib/booking-access-store";
import RequiredFields from "@/components/RequiredFields";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import AppShellFlag from "@/components/AppShellFlag";
import KosherSearchShell from "@/components/KosherSearchShell";
import SiteTracker from "@/components/SiteTracker";
import KeepPublicLang from "@/components/KeepPublicLang";
import DateLangApply from "@/components/DateLangApply";
import { googleConfig } from "@/lib/google-signin";
import { smsConfigured } from "@/lib/sms";
import { siteOrigin } from "@/lib/seo";

export const metadata: Metadata = {
  // Set once, here, so every page below can give its canonical URL and its
  // share image as a plain path and have them resolved to this deployment's
  // real address. See lib/seo.ts.
  metadataBase: siteOrigin(),
  // NEUTRAL ON PURPOSE, NOT UNFINISHED. One root layout serves both domains,
  // and it is a STATIC metadata export: reading the request's brand here would
  // make every one of the 841 prerendered pages render on demand, to fix a
  // string almost nobody sees — every real page sets its own title through
  // pageMetadata(), which is brand-aware. So the fallback is the name both
  // brands genuinely share, the same call lib/email.ts already makes for mail
  // that could belong to either. app/manifest.ts, which is what an installed
  // icon is actually labelled from, reads the brand properly.
  title: "White Glove",
  description: "Plan a trip, day by day, and hand it to the person taking it.",
  applicationName: "White Glove",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "White Glove" },
  icons: {
    // Every icon here is built from public/logo-mark.png — the logo artwork
    // itself — by scripts/build-icons.mjs. Nothing is drawn by hand any more.
    //
    // Five earlier goes at this. /icon-192.png was named here first, the one
    // file with a solid navy square baked in: the blue box. Removing it fell
    // back to the full logo, transparent but shrunk naively, so its hairlines
    // dissolved into a gold smudge that read as a gold background. Both
    // complaints were accurate descriptions of what was on screen. The third
    // was the compass rose alone: legible, but the rose is the MAP's mark —
    // the pin on every marker, the key in its legend — and the site does not
    // name itself with it. The fourth and fifth were a redrawing of the logo,
    // first in the wrong color and then in the right one. Legible, and still
    // not the mark.
    //
    // What makes the artwork itself work small is not redrawing it but two
    // steps that keep it: lifting the white out by solving for coverage rather
    // than keying it, so edges have a real alpha instead of a pale fringe; and
    // thickening the ink BEFORE shrinking, so a stroke has a pixel to land on.
    // scripts/build-icons.mjs says how, and why the tab icon is framed tighter
    // than the app icons.
    //
    // app/icon.png is the tab icon; the App Router links favicon.ico for us
    // and both come out of the same build.
    icon: [{ url: "/icon.png?v=gold-20261108", type: "image/png", sizes: "180x180" }],
    //
    // The navy background is right where it is used. An installed app icon
    // (app/manifest.ts) is drawn on the home screen with no page behind it, and
    // a transparent one there looks broken rather than elegant.
    //
    // The Apple touch icon MUST stay opaque: iOS does not honor transparency
    // in it, it composites the image onto black. A transparent logo would
    // become a navy logo on a black square, which is worse than what we have.
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

// Ensure mobile browsers use the device width (prevents a zoomed-out layout).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2A1E17",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Whether the self-service booking search is reachable by the public. Read
  // once here — cached, so it costs the prerendered pages nothing — and handed
  // to the client components that would otherwise have `/book` typed into them.
  const booking = await readBookingLink();
  const googleAvailable = Boolean(googleConfig({ GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET }));
  const phoneSignupAvailable = smsConfigured();
  return (
    <html
      lang="en"
      className={`h-full antialiased ${playfair.variable}`}
    >
      <body className="min-h-full flex flex-col">
        <DisplayPrefsApply />
        {/* First thing in the tab order, on every page. */}
        <a href="#main-content" className="wg-skip-link">Skip to content</a>
        {/* The "Before you travel" popup came off at the owner's word
            (20 November 2026). */}
        <SiteTracker />
        {/* Keeps ?lang=es or ?lang=he on links between public pages; does nothing without it. */}
        <KeepPublicLang />
        <DateLangApply />
        {/* The Travelpayouts verification snippet (emrldco.com) came off
            (WGI Website Tester G-01): its config request was refused by
            emrldco with a CORS error and "config is not valid" on every
            page, so it did nothing but load scripts and log errors.
            The hotel, Kayak and Travelpayouts
            widgets do not use it. */}
        <RequiredFields />
        <ServiceWorkerRegister />
        {/* Flags <html data-app-shell> when running inside the installed app so
            website-only chrome (the marketing footer) is hidden there. */}
        <AppShellFlag />
        {/* The kosher search app shell and the keyboard search both search the
            directory, which is the owner's alone now (lib/public-access.ts). */}
        {DIRECTORY_SEARCH_IS_PUBLIC && <KosherSearchShell />}
        <IdleLogout minutes={45} endpoint="/api/account/logout" requireAccount />
        {/* tabIndex -1 so the skip link can actually put the focus here.
            Without it the browser scrolls to the anchor and leaves the focus
            behind, and the next Tab starts at the header again.

            AND NO overflow-y HERE. A scroll container between a sticky header
            and the viewport is what the header sticks to, so it stuck to a box
            that never moves (measured on Itineraries: the header sat at -2,076
            after scrolling 2,500px; without it, at 0). */}
        <div id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
          <BookingLinkProvider value={booking}>
            <SignInGateProvider googleAvailable={googleAvailable} phoneSignupAvailable={phoneSignupAvailable}>
              <TravelAssistantPopup>{children}</TravelAssistantPopup>
            </SignInGateProvider>
          </BookingLinkProvider>
        </div>
        {/* ON EVERY PAGE, IN THE CORNER. Outside #main-content on purpose: it
            is not part of the page's own content and must not land in the
            middle of the tab order of whatever page somebody is reading. */}
        {/* It answers from the directory, which is the owner's alone now
            (lib/public-access.ts). So does the keyboard search below. */}
        {DIRECTORY_SEARCH_IS_PUBLIC && <SiteAssistant />}
        {DIRECTORY_SEARCH_IS_PUBLIC && <SearchPalette />}
        {/* VERCEL SPEED INSIGHTS WAS HERE, and it went when the site did.
            The component asks for /_vercel/speed-insights/script.js, which
            only exists on Vercel's edge — served from Railway it is a 404 on
            every page load of every visit, measuring nothing. Removed rather
            than left as a broken request in everybody's browser. The package
            stays in package.json; put the component back if the site ever
            returns to Vercel. */}
      </body>
    </html>
  );
}

