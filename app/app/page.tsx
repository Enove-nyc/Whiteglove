import { travelerCodesEnabled } from "@/lib/traveler-identity";
import { currentBrand } from "@/lib/site-brand";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { accountCookieName, getCurrentAccountSummary, getSharedItineraryByShareId, getSharedTraveler, getTrips, listTravelerInvites } from "@/lib/account-store";
import AppHomeView, { appHomeMetadata } from "@/components/page-views/AppHomeView";

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return appHomeMetadata(await currentBrand());
}

export default async function AppPage({ searchParams }: { searchParams: Promise<{ enter?: string; invitePage?: string }> }) {
  const params = await searchParams;
  const itineraries = (await currentBrand()) === "itineraries";
  const jar = await cookies();
  const account = await getCurrentAccountSummary(jar.get(accountCookieName())?.value);
  const rememberedRaw = jar.get("wg-app-path")?.value ?? "";
  const remembered = rememberedRaw.includes("/i/12345678/") ? "" : rememberedRaw;
  const match = /^\/(i|t)\/([A-Za-z0-9_-]+)\/app$/.exec(remembered);
  const rememberedTrip = match && (match[1] === "t"
    ? await getSharedTraveler(match[2], account?.email)
    : await getSharedItineraryByShareId(match[2], account?.email));
  if (params.enter !== "1" && rememberedTrip) redirect(remembered);
  const invitePage = /^(0|[1-9][0-9]{0,6})$/.test(params.invitePage ?? "") ? Number(params.invitePage) : 0;
  const {invites,hasMore} = account && itineraries ? await listTravelerInvites(account.email,invitePage) : {invites:[],hasMore:false};
  const trips = account ? await getTrips(account.email) : [];
  return <AppHomeView account={account} itineraries={itineraries} remembered={remembered} rememberedTrip={rememberedTrip} invitePage={invitePage} invites={invites} hasMore={hasMore} trips={trips} personalCodes={travelerCodesEnabled()} />;
}
