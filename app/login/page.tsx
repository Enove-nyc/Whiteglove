import { describeProblem, googleConfig } from "@/lib/google-signin";
import { smsConfigured } from "@/lib/sms";
import { currentBrand } from "@/lib/site-brand";
import LoginView, { loginMetadata } from "@/components/page-views/LoginView";

// Noindexed: a sign-in form is of no use in a search result, and having one
// rank for the brand name puts a login page where the homepage should be.
// Brand-aware: signing in on whitegloveitineraries.com must not read "Sign in
// to White Glove Kosher Travel" in the tab — the one line most likely to make
// somebody think the site itself had changed under them.
export async function generateMetadata() {
  const itineraries = (await currentBrand()) === "itineraries";
  return loginMetadata(itineraries ? "Sign in to White Glove Itineraries" : "Sign in to White Glove Kosher Travel");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; google?: string; googleSays?: string }> }) {
  const { next, google, googleSays } = await searchParams;
  // Only a path on this site. A full URL here would turn the sign-in page into
  // an open redirect somebody could point anywhere. And never back to the sign-in
  // pages themselves: once signed in, /login sends you to `next`, so next=/login
  // (which the header's sign-in control produces when you are already on /login)
  // would replace /login with /login and strand you there instead of at your
  // account.
  const backPath = next?.split("?")[0].replace(/\/+$/, "") || "";
  const back =
    next && next.startsWith("/") && !next.startsWith("//") && backPath !== "/login" && backPath !== "/access"
      ? next
      : undefined;
  // The itineraries app bounces an unauthenticated advisor here, so login is
  // part of the app's own flow — give it app chrome (no marketing dropdowns,
  // logo back into the app) so it isn't a one-tap exit to marketing. Kosher is
  // unaffected. The logo follows where they were headed.
  const itineraries = (await currentBrand()) === "itineraries";
  const travelerLogin = itineraries && (backPath.startsWith("/app") || /^\/(i|t)\/[^/]+\/app$/.test(backPath));
  const appHome = backPath.startsWith("/advisor") ? "/advisor" : "/app";
  return (
    <LoginView
      itineraries={itineraries}
      travelerLogin={travelerLogin}
      appHome={appHome}
      phoneSignupAvailable={smsConfigured()}
      next={back}
      googleAvailable={Boolean(googleConfig({ GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET }))}
      // Two ways this can come back: a short code for the things that go
      // wrong in the flow, and a sentence for the things worth saying in
      // full — above all "Google has not verified that address".
      googleProblem={googleSays?.slice(0, 300) || describeProblem(google) || undefined}
    />
  );
}
