import Link from "next/link";
import Footer from "@/components/Footer";
import LoginForm from "@/components/LoginForm";
import Navbar from "@/components/Navbar";
import { pageMetadata } from "@/lib/seo";

// Noindexed: a sign-in form is of no use in a search result, and having one
// rank for the brand name puts a login page where the homepage should be.
// Brand-aware: signing in on whitegloveitineraries.com must not read "Sign in
// to White Glove Kosher Travel" in the tab — the one line most likely to make
// somebody think the site itself had changed under them.
export const LOGIN_TITLE = {
  itineraries: "Sign in to White Glove Itineraries",
  kosher: "Sign in to White Glove Kosher Travel",
} as const;

export function loginMetadata(title: string) {
  return pageMetadata({
    title,
    description: "Sign in to keep your route, saved destinations and itineraries on every device.",
    path: "/login",
    noIndex: true,
  });
}

export type LoginViewProps = {
  itineraries: boolean;
  /** The traveler app's sign-in (headed back to /app or a trip): app chrome, no footer. */
  travelerLogin: boolean;
  /** Where the logo goes on the itineraries site. */
  appHome: string;
  phoneSignupAvailable: boolean;
  googleAvailable: boolean;
  next?: string;
  googleProblem?: string;
};

/**
 * The sign-in page. Rendered by app/login/page.tsx for each request, and by
 * its prerendered twins (app/static-variant/login/[variant]/page.tsx) for a
 * signed-out visitor with nothing in the address — the same markup.
 */
export default function LoginView({ itineraries, travelerLogin, appHome, phoneSignupAvailable, googleAvailable, next: back, googleProblem }: LoginViewProps) {
  return (
    <main className="flex min-h-screen flex-col bg-[var(--cream)]">
      {travelerLogin ? <header className="border-b border-slate-200 bg-white px-4 pt-[env(safe-area-inset-top)]"><div className="mx-auto flex min-h-16 max-w-lg items-center gap-3"><Link href="/app?enter=1" className="min-h-11 content-center text-sm font-semibold">‹ Trips</Link><span className="flex-1 text-center text-base font-bold">White Glove Itineraries</span><span className="w-14" /></div></header> : <Navbar minimal={itineraries} homeHref={itineraries ? appHome : undefined} />}
      {/*
        THE FORM COMES FIRST, and on a phone that is the whole point.
        Side by side on a wide screen the order does not matter — the pitch is
        on the left and the form is beside it, both in view. Stacked on a phone
        it mattered a great deal: the pitch is a headline, a paragraph and
        three more lines, so the first field of the actual sign-in sat 1150px
        down a 720px screen. Somebody arriving to sign in saw an advertisement
        for signing in and no way to do it, and had to scroll a screen and a
        half on faith to find out there was a form at all.

        So the form is first in the markup — which is the reading order, the
        tab order and the order a screen reader announces — and `lg:col-start`
        puts the pitch back on the left on a wide screen, where the two-column
        layout is unchanged.
      */}
      <section className={itineraries ? "mx-auto w-full max-w-md px-5 py-6 sm:py-12" : "mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[.9fr_1.1fr] lg:items-center"}>
        <div className={travelerLogin ? "rounded-2xl border border-slate-200 bg-white p-5" : "wg-card border border-[var(--gold-light)] bg-[#FAF8F3] p-6 sm:p-10 lg:col-start-2 lg:row-start-1"}>
          {/* White Glove Itineraries: just "Log in" and the form (owner, 22 November 2026: "the least wording possible"). */}
          {!itineraries && <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--gold-ink)]">Log in</p>}
          {!itineraries && <h1 id="login-title" className="mt-3 font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)] sm:text-4xl">Your personal travel book.</h1>}
          {!itineraries && <p className="mt-2 text-sm text-stone-600">Log in to your account to keep your trip together on every device.</p>}
          <LoginForm
            // This page is called log in. A returning visitor was landing on
            // the sign-up form and had to spot a tab to get to the one they
            // came for — and password recovery sits on that tab too, so it
            // was a screen further away than it looked. Creating an account
            // is one tap, and the eyebrow above still offers it.
            initialMode="login"
            pageHeading={itineraries}
            phoneSignupAvailable={phoneSignupAvailable}
            next={back}
            googleAvailable={googleAvailable}
            // Two ways this can come back: a short code for the things that go
            // wrong in the flow, and a sentence for the things worth saying in
            // full — above all "Google has not verified that address".
            googleProblem={googleProblem}
          />
        </div>
        {!itineraries && <div className="lg:col-start-1 lg:row-start-1">
          <p className="text-xs font-bold uppercase tracking-[0.24em] text-[var(--gold-ink)]">Your White Glove account</p>
          {/* h2, not a second h1. The page has one heading — the sign-in box's
              "Your personal travel book.", which the form is labeled by. This
              column is the pitch beside it; two h1s gave the page two titles
              and made a screen reader announce a second start of document. */}
          <h2 className="mt-5 font-[family-name:var(--font-display)] text-4xl leading-tight text-[var(--navy)] sm:text-5xl lg:text-6xl">Keep every journey in one place.</h2>
          {/* "Save kevarim" is the guide's promise, and this page is the front
              door of a general-travel product on the other domain. */}
          <p className="mt-7 max-w-xl text-lg leading-8 text-stone-600">
            {itineraries
              ? "Your itineraries, kept with your account and ready on every device."
              : "Save kevarim, keep your travel notes together, and return to a personalized itinerary whenever you are ready to plan."}
          </p>
          <div className="mt-10 space-y-4 border-t border-[var(--gold-light)] pt-7 text-stone-700">
            {itineraries ? (
              <>
                <p>Pick up a trip on your phone where you left it on your computer.</p>
                <p>Keep flights, hotels, plans and notes together, day by day.</p>
                <p>No account? You can still build an itinerary in this browser.</p>
              </>
            ) : (
              <>
                <p>Save destinations and map links.</p>
                <p>Keep hotel, driver, and food notes in one private place.</p>
                <p>Build a trip without starting from scratch each time.</p>
              </>
            )}
          </div>
        </div>}
      </section>
      {!travelerLogin && <Footer minimal={itineraries} />}
    </main>
  );
}
