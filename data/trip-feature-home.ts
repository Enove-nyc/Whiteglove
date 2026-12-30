/**
 * WHICH PRODUCT EACH PIECE OF TRIP MACHINERY BELONGS TO.
 *
 * This exists because the same mistake kept happening: work gets done in
 * whichever repository the session opened, and Itineraries — the product whose
 * entire job is building, organising and managing a trip — ends up behind on
 * its own features. Forwarding a confirmation by email was built here first.
 * So were the packing list, itinerary optimisation, itinerary translation,
 * offline documents and trip updates.
 *
 * A NOTE IN AGENTS.MD IS A PROMISE; THIS IS A FAILING TEST. Every file in this
 * repository whose name says it is about a trip has to appear below, in one of
 * three lists. Add a new one without deciding which, and
 * tests/trip-feature-home.test.ts fails and says so. The decision is cheap
 * while the file is being written and expensive months later, which is exactly
 * the shape of failure this prevents.
 *
 * The lists are a record of what was decided, not a schedule, and nothing here
 * is a task for the owner.
 */

/** On both deployments. Nothing owed. */
export const ON_BOTH: readonly string[] = [
  // Brought in by the merge of the two codebases (18 November 2026). There is
  // one codebase and one site now, so everything here is on the site it is for.
  "app/api/account/trip-activity/route.ts",
  "components/TripHistory.tsx",
  "data/trip-changes.ts",
  "lib/itineraries-discovery.ts",
  "lib/trip-timezone.ts",

  // One site now: these trip files live on the only deployment.
  "app/api/account/itinerary/publish-diff/route.ts",
  "app/api/ai/trip/route.ts",
  "app/api/native/v1/trips/[shareId]/export/route.ts",
  "app/api/native/v1/trips/[shareId]/route.ts",
  "app/api/trip-group/ai-link/route.ts",
  "app/api/trip-group/airport-lead/route.ts",
  "app/api/trip-group/attachment/route.ts",
  "app/api/trip-group/calls/route.ts",
  "app/api/trip-group/days/route.ts",
  "app/api/trip-group/media/route.ts",
  "app/api/trip-group/packing/route.ts",
  "app/api/trip-group/search/route.ts",
  "app/api/trip-group/sharing/route.ts",
  "app/api/trip-group/suggestions/route.ts",
  "app/api/trip-identity/claim/route.ts",
  "app/api/trip-identity/duplicates/route.ts",
  "app/api/trip-identity/forget/route.ts",
  "app/api/trip-identity/me/route.ts",
  "app/api/trip-identity/members/route.ts",
  "app/api/trip-identity/merge/route.ts",
  "app/api/trip-identity/merge/undo/route.ts",
  "app/api/trip-identity/who/route.ts",
  "app/itinerary/inbox/page.tsx",
  "app/static-variant/trip-app/[lang]/page.tsx",
  "app/static-variant/trip-app/page.tsx",
  "components/ItineraryTemplateExplorer.tsx",
  "components/TripBudget.tsx",
  "components/TripPictureEditor.tsx",
  "components/TripPlacesMap.tsx",
  "components/TripSharingPanel.tsx",
  "components/TripSuggestionReview.tsx",
  "components/companion/TripAppShellClient.tsx",
  "components/companion/TripCallButton.tsx",
  "components/companion/TripChatCallRow.tsx",
  "components/companion/TripChatMedia.tsx",
  "components/companion/TripParityBits.tsx",
  "components/companion/trip-lang.tsx",
  "components/identity/TripIdentityPanel.tsx",
  "components/page-views/ItinerariesHomeView.tsx",
  "data/itinerary-empty.ts",
  "data/trip-budget.ts",
  "lib/inbound-eml.ts",
  "lib/itineraries-site-map.ts",
  "lib/packing-checklist-store.ts",
  "lib/trip-app-cache.ts",
  "lib/trip-app-entry.ts",
  "lib/trip-app-light.ts",
  "lib/trip-calendar.ts",
  "lib/trip-call-route.ts",
  "lib/trip-call-sounds.ts",
  "lib/trip-call-store.ts",
  "lib/trip-chat-account-access.ts",
  "lib/trip-chat-call-entries-client.ts",
  "lib/trip-chat-call-entries.ts",
  "lib/trip-chat-call-entry.ts",
  "lib/trip-group-access.ts",
  "lib/trip-group-post.ts",
  "lib/trip-id-param.ts",
  "lib/trip-identity-web.ts",
  "lib/trip-mail-jobs.ts",
  "lib/trip-page-copy.ts",
  "lib/trip-parity-copy.ts",
  "lib/trip-parity-store.ts",
  "lib/trip-route-request.ts",
  "lib/trip-sharing.ts",
  "lib/trip-wallet-copy.ts",

  "lib/itinerary-save-queue.ts",

  // Traveler-owned companion shared by the two deployments.
  "app/api/trip-group/route.ts",
  "components/companion/TripCompanionCode.tsx",
  "components/companion/TripGroupChat.tsx",
  "lib/trip-group-identity.ts",
  "lib/trip-group-store.ts",
  "lib/trip-chat-channels.ts",
  "app/api/account/inbound/route.ts",
  "app/api/account/itinerary/collaborators/route.ts",
  "app/api/account/itinerary/comments/route.ts",
  "app/api/account/itinerary/favorites/route.ts",
  "app/api/account/itinerary/route.ts",
  "app/api/account/itinerary/send/route.ts",
  "app/api/account/itinerary/share/route.ts",
  "app/api/account/itinerary/shared/route.ts",
  "app/api/account/itinerary/votes/route.ts",
  "app/api/account/packing/route.ts",
  "app/api/account/smart-import/route.ts",
  "app/api/account/trips/route.ts",
  "app/api/cron/trip-alerts/route.ts",
  "app/api/cron/trip-mail/route.ts",
  "app/api/cron/trip-reminders/route.ts",
  "app/api/inbound/confirmation/route.ts",
  "app/api/itinerary/ai/route.ts",
  "app/api/itinerary/nearby/route.ts",
  "app/api/trip-file/[shareId]/route.ts",
  "app/command-center/page.tsx",
  "app/itinerary/page.tsx",
  "app/itinerary/print/layout.tsx",
  "app/itinerary/print/page.tsx",
  "app/packing/page.tsx",
  "components/CommandCenterNotify.tsx",
  "components/DayProgress.tsx",
  "components/ItinerariesHome.tsx",
  "components/ItineraryBuilder.tsx",
  "components/ItineraryFooter.tsx",
  "components/ItineraryOptimizationPanel.tsx",
  "components/ItineraryTranslationPanel.tsx",
  "components/OfflineDocuments.tsx",
  "components/PackingListPanel.tsx",
  "components/SmartImportPanel.tsx",
  "components/TripActivityFeed.tsx",
  "components/TripAdvisories.tsx",
  "components/TripComments.tsx",
  "components/TripContextBar.tsx",
  "components/TripDocuments.tsx",
  "components/TripProgressStrip.tsx",
  "components/TripSetupPanel.tsx",
  "components/TripStartFlow.tsx",
  "components/TripSwitcher.tsx",
  "components/TripUpdates.tsx",
  "components/companion/TripAppCode.tsx",
  "data/inbound-import.ts",
  "data/inbound-words.ts",
  "data/itinerary-optimization.ts",
  "data/itinerary-print.ts",
  "data/itinerary-translation.ts",
  "data/itinerary.ts",
  "data/packing-basics.ts",
  "data/packing-list.ts",
  "data/smart-import-files.ts",
  "data/smart-import.ts",
  "data/trip-activity.ts",
  "data/trip-addons.ts",
  "data/trip-alerts.ts",
  "data/trip-commission.ts",
  "data/trip-ideas.ts",
  "data/trip-parties.ts",
  "data/trip-payments.ts",
  "data/trip-pipeline.ts",
  "data/trip-reminders.ts",
  "lib/command-center-data.ts",
  "lib/command-center.ts",
  "lib/day-progress.ts",
  "lib/inbound-import-store.ts",
  "lib/itinerary-optimization-ai.ts",
  "lib/itinerary-translation-ai.ts",
  "lib/packing-ai.ts",
  "lib/smart-import-parse.ts",
  "lib/smart-import.ts",
  "lib/trip-advisories.ts",
  "lib/trip-alerts.ts",
  "lib/trip-bar.ts",
  "lib/trip-collaboration.ts",
  "lib/trip-comment-store.ts",
  "lib/trip-comments.ts",
  "lib/trip-documents.ts",
  "lib/trip-favorites-store.ts",
  "lib/trip-pass-store.ts",
  "lib/trip-pass.ts",
  "lib/trip-plan.ts",
  "lib/trip-progress.ts",
  "lib/trip-reminders.ts",
  "lib/trip-roles.ts",
  "lib/trip-setup.ts",
  "lib/trip-templates-store.ts",
  "lib/trip-templates.ts",
  "lib/trip-travel-days.ts",
  "lib/trip-updates-data.ts",
  "lib/trip-updates.ts",
  "lib/trip-votes-store.ts",
  "lib/trip-zmanim.ts",
];

/**
 * Here only, and correctly so. Each needs a reason, because "it is only here"
 * with no reason is indistinguishable from the drift this file exists to catch.
 */
export const KOSHER_ONLY: Record<string, string> = {
  "data/packing-gear-match.ts":
    "Links a packing line to the travel-gear shelf. The shelf is a settled decision of THIS product with exactly two homes, and a general planner hanging affiliate links off a packing list is what the owner turned down.",
  "lib/itineraries-handoff.ts":
    "The marketing link to the other product. One-directional by settled decision — porting it would have Itineraries pointing home at a kosher site.",
};

/**
 * BUILT HERE, OWED TO ITINERARIES — trip-management work sitting on the
 * discover-and-plan product because that is where the session happened to be.
 *
 * EMPTY, AND THAT IS THE POINT. It held seventeen files; they are all across
 * now. A name arriving here is an admission rather than a plan, and it should
 * be short-lived: the rule in AGENTS.md is that this kind of work is built in
 * the itineraries repository FIRST, so nothing should ever need to be listed
 * here again.
 */
export const OWED_TO_ITINERARIES: Record<string, string> = {};

/** Every trip-shaped file, accounted for exactly once. */
export function accountedFor(): Set<string> {
  return new Set([...ON_BOTH, ...Object.keys(KOSHER_ONLY), ...Object.keys(OWED_TO_ITINERARIES)]);
}

/**
 * The filenames this rule watches. Deliberately about the NAME rather than the
 * contents: a file called trip-something is trip machinery whatever is inside
 * it, and a rule that read contents would argue with itself.
 *
 * IT MISSED components/OfflineDocuments.tsx ON THE FIRST DAY, which is the
 * best argument for the pattern being written out here rather than assumed.
 * The rule listed "offline-documents" and the component is spelled
 * OfflineDocuments, so a whole feature sat outside the guard. Word boundaries
 * in these names are written and unwritten in the same repository, so each
 * one is matched with the separator optional.
 */
export const TRIP_FILE = new RegExp(
  "(^|/)(" +
    ["trip", "itinerar(y|ies)", "packing", "inbound", "smart[-]?import", "command[-]?center", "offline[-]?documents", "day[-]?progress"].join("|") +
    ")",
  "i",
);
