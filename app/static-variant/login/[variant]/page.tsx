import LoginView, { LOGIN_TITLE, loginMetadata } from "@/components/page-views/LoginView";
import { LOGIN_VARIANTS, type LoginVariant } from "@/lib/static-variants";

// Prerendered twins of /login for a signed-out visitor with nothing in the
// address (lib/static-variants.ts): the page app/login/page.tsx renders with no
// ?next= and no Google answer, on the itineraries site. One per combination of
// this deployment's settings (Google offered, phone sign-up offered); the
// middleware picks the one that matches, so the form is the one it always was.
export const dynamicParams = false;

export function generateStaticParams() {
  return LOGIN_VARIANTS.map((variant) => ({ variant }));
}

export function generateMetadata() {
  return loginMetadata(LOGIN_TITLE.itineraries);
}

export default async function LoginVariantPage({ params }: { params: Promise<{ variant: LoginVariant }> }) {
  const { variant } = await params;
  return (
    <LoginView
      itineraries
      travelerLogin={false}
      appHome="/app"
      phoneSignupAvailable={variant.endsWith("-s1")}
      googleAvailable={variant.startsWith("g1-")}
    />
  );
}
