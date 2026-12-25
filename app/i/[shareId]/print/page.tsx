import { cookies } from "next/headers";
import PrintableItinerary from "@/components/PrintableItinerary";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkButton } from "@/components/ui/Button";
import { emptyItinerary } from "@/data/itinerary";
import { mayBrandOwnItinerary } from "@/lib/account-limits";
import { getPlan } from "@/lib/account-plan-store";
import { accountCookieName, readSessionEmail, getSharedItineraryByShareId } from "@/lib/account-store";
import { printBrandFor } from "@/lib/business-brand";
import { sharedDisplayName, viewerIsOwner, withoutTravelerContact } from "@/lib/public-share-identity";
import { readBrand } from "@/lib/business-brand-store";
import { burialsForSlugs } from "@/lib/kever-search";
import { readAssumptions } from "@/lib/planner-settings-store";
import { currentBrand } from "@/lib/site-brand";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import DocumentLang from "@/components/DocumentLang";
import { pageLang, SHARE_COPY } from "@/lib/page-lang";
import RememberLang from "@/components/RememberLang";

export const dynamic = "force-dynamic";

// Printing a trip somebody shared with you.
//
// The same document the owner gets — cover, header, one page per day — because
// the person handed the itinerary is usually the one who actually wants it on
// paper. It used to print whatever the web page looked like: navigation bar,
// footer, advertisement and all.
export default async function SharedItineraryPrintPage({ params, searchParams }: { params: Promise<{ shareId: string }>; searchParams?: Promise<{ lang?: string }> }) {
  const lang = pageLang((await searchParams)?.lang);
  const copy = SHARE_COPY[lang];
  const { shareId } = await params;
  // The public Lake Como sample (code 12345678) is not a stored share, so the
  // lookup below would say the trip is unavailable. Print the published sample.
  if (shareId === SAMPLE_TRIP_CODE) {
    const sample = { ...emptyItinerary(), ...SAMPLE_ITINERARY };
    return (
      <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>
      <RememberLang /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
      <PrintableItinerary
      lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
        itin={sample}
        burials={burialsForSlugs(sample.activities.map((a) => a.keverSlug ?? ""))}
        assume={await readAssumptions()}
        siteBrand={await currentBrand()}
      />
      </main>
    );
  }
  const viewerEmail = readSessionEmail((await cookies()).get(accountCookieName())?.value);
  const shared = await getSharedItineraryByShareId(shareId, viewerEmail);

  if (!shared) {
    return (
      <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"} className="mx-auto max-w-2xl px-5 py-20">
        <RememberLang /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
        <EmptyState
          title={copy.printUnavailable}
          description={copy.printUnavailableDetail}
          action={<LinkButton href="/">{copy.back}</LinkButton>}
        />
      </main>
    );
  }

  // Signed-out visitors and anyone but the owner never receive traveler emails or phones.
  const itin = viewerIsOwner(viewerEmail, shared.ownerEmail)
    ? { ...emptyItinerary(), ...shared.itinerary }
    : withoutTravelerContact({ ...emptyItinerary(), ...shared.itinerary });
  // Rendered on the server, so the burials are read straight from the data
  // rather than fetched the way the planner has to.
  const burials = burialsForSlugs(itin.activities.map((a) => a.keverSlug ?? ""));

  // THIS IS THE PAGE THE BRANDING IS ACTUALLY FOR. A Business account plans a
  // trip and sends the link to their client; the client opens it and prints it.
  // The document they hold has to be their agent's, not ours. The brand is the
  // trip OWNER's — the person who planned it — never the reader's, who may well
  // be on no plan at all.
  const owner = shared.ownerEmail || "";
  const [rawBrand, ownerPlan, assume] = await Promise.all([
    owner ? readBrand(owner) : Promise.resolve(null),
    owner ? getPlan(owner) : Promise.resolve(null),
    readAssumptions(),
  ]);
  const brand = owner && ownerPlan ? printBrandFor(rawBrand, mayBrandOwnItinerary(ownerPlan)) : null;

  return (
    <main lang={lang} dir={lang === "he" ? "rtl" : "ltr"}>
    <RememberLang /><DocumentLang lang={lang} dir={lang === "he" ? "rtl" : "ltr"} />
    <PrintableItinerary
      lang={lang} dir={lang === "he" ? "rtl" : "ltr"}
      itin={itin}
      burials={burials}
      // On a branded document "Prepared by <the business>" is already on the
      // cover, and a "Shared by" row saying the same name again reads as the
      // document not knowing who made it.
      sharedBy={brand ? undefined : sharedDisplayName(shared.ownerName)}
      assume={assume}
      brand={brand}
      preparedFor={shared.client}
      siteBrand={await currentBrand()}
    />
    </main>
  );
}
