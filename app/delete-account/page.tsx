import { cookies } from "next/headers";
import Link from "next/link";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import DeleteAccountPanel from "@/components/DeleteAccountPanel";
import { accountCookieName, getCurrentAccountSummary } from "@/lib/account-store";
import { pageMetadata } from "@/lib/seo";
import { currentBrand } from "@/lib/site-brand";
import LocalizedDeleteAccount from "@/components/page-views/LocalizedDeleteAccount";
import { privacyLang } from "@/lib/privacy-lang";

// Who is signed in decides what this page offers, so it is rendered per request.
export const dynamic = "force-dynamic";

/** The address Google Play's data-deletion field points to. */
export async function generateMetadata() {
  // The app this page serves is White Glove Itineraries on either domain.
  const brand = await currentBrand();
  return pageMetadata({
    brand,
    title: "Delete your account and data — White Glove Itineraries",
    description: "How to delete your White Glove Itineraries account, trip messages, photos, voice notes and notification settings.",
    path: "/delete-account",
  });
}

const CONTACT = "contact@whitegloveitineraries.com";
const MAILTO = `mailto:${CONTACT}?subject=${encodeURIComponent("Delete my White Glove Itineraries account and data")}&body=${encodeURIComponent(
  "Please delete my White Glove Itineraries account and data.\n\nThe email I sign in with:\nThe trip(s), if I only used a trip code:\n",
)}`;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)]">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-stone-600">{children}</div>
    </section>
  );
}

export default async function DeleteAccountPage({ searchParams }: { searchParams?: Promise<{ lang?: string }> }) {
  const pageLang = privacyLang((await searchParams)?.lang);
  const account = await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value).catch(() => null);
  if (pageLang !== "en") return <LocalizedDeleteAccount lang={pageLang} signedInPanel={account ? <DeleteAccountPanel email={account.email} /> : undefined} />;
  return (
    <main className="min-h-screen bg-[var(--cream)]">
      <Navbar />
      <section className="wg-page-hero border-b border-[var(--gold-light)] px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-[0.26em] text-[var(--gold-ink)]">White Glove Itineraries</p>
          <h1 className="mt-5 font-[family-name:var(--font-display)] text-4xl leading-tight text-[var(--navy)] sm:text-5xl">Delete your account and data</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-stone-600">You can delete what we keep about you at any time. Nothing is deleted until you confirm.</p>
        </div>
      </section>
      <article className="mx-auto max-w-3xl px-5 py-12 sm:px-8">
        <Section title="In the app">
          <ol className="list-decimal space-y-2 pl-6">
            <li>Open the White Glove Itineraries app and go to <strong>Settings &rarr; Delete my data</strong>.</li>
            <li>Choose what to delete and review the list. Nothing is deleted yet.</li>
            <li>Type <strong>DELETE</strong> to confirm. This deletes what we store on our servers for you, as listed below.</li>
          </ol>
          <p><strong>Settings &rarr; Privacy &rarr; Clear my data</strong> is different: it only removes the trips, Wallet files and settings saved on that phone.</p>
        </Section>

        <Section title="What gets deleted">
          <ul className="list-disc space-y-2 pl-6">
            <li>Your sign-in account and everything saved in it: the trips you created, saved places and preferences.</li>
            <li>Messages you sent in trip conversations, and the photos and voice notes in them.</li>
            <li>Your notification settings and the push tokens for your phones.</li>
            <li>Your packing checklist ticks on your trips.</li>
            <li>The Wallet files kept on your account, or for your trip sign-in.</li>
            <li>Your sign-ins to trips. Personal codes and app sign-ins stop working.</li>
            <li>Messages you sent to support while signed in, and any photos attached to them.</li>
          </ul>
          <p>Messages other people wrote are not deleted. A trip&rsquo;s itinerary belongs to the person who planned it; ask them to remove you from it.</p>
        </Section>

        <Section title={account ? "Delete your account now" : "Delete your account"}>
          {account ? (
            <DeleteAccountPanel email={account.email} />
          ) : (
            <>
              <p>
                <Link href="/login?next=%2Fdelete-account" className="font-semibold text-[var(--navy)] underline decoration-[var(--gold)] decoration-2 underline-offset-4">Sign in</Link>{" "}
                to delete your account on this page. You&rsquo;ll see what will be deleted and confirm it first.
              </p>
              <p>No account, or can&rsquo;t sign in? Email us from the address you use with White Glove Itineraries. We&rsquo;ll confirm it&rsquo;s you before we delete anything.</p>
              <a href={MAILTO} className="inline-flex min-h-11 items-center rounded-full bg-[var(--navy)] px-6 font-semibold text-white">Email a deletion request</a>
              <p className="text-sm">Or write to <a href={`mailto:${CONTACT}`} className="font-semibold text-[var(--navy)] underline">{CONTACT}</a>.</p>
            </>
          )}
        </Section>

        <p className="mt-10 text-sm text-stone-500">
          See also our <Link href="/privacy#account-deletion" className="underline">privacy policy</Link>.
        </p>
      </article>
      <Footer />
    </main>
  );
}
