import { duffelModeLabel, type DuffelModeLabel, type DuffelTokenView } from "@/lib/duffel-token";

const COPY: Record<DuffelModeLabel, { title: string; detail: string; className: string }> = {
  LIVE: {
    title: "LIVE",
    detail: "The token selected for this page is a live Duffel token. A booking can charge a real card and issue a real ticket.",
    className: "border-red-800 bg-red-50 text-red-950",
  },
  TEST: {
    title: "TEST",
    detail: "The token selected for this page is a Duffel test token. Fares are samples, and a booking does not charge a real card.",
    className: "border-amber-700 bg-amber-50 text-amber-950",
  },
  BLOCKED: {
    title: "BLOCKED",
    detail: "Test mode is on, but the test token variable holds a live token. No Duffel call is made.",
    className: "border-red-800 bg-red-100 text-red-950",
  },
  UNAVAILABLE: {
    title: "UNAVAILABLE",
    detail: "No usable Duffel token is selected for this page.",
    className: "border-stone-500 bg-stone-100 text-stone-900",
  },
};

/**
 * LIVE or TEST from the token actually selected for this request.
 * The component never receives the token.
 */
export default function DuffelModeBanner({ mode }: { mode: DuffelTokenView }) {
  const label = duffelModeLabel(mode);
  const copy = COPY[label];
  const detail = label === "UNAVAILABLE" && mode.testOnly
    ? "No test token is selected for this page. The live token is not used."
    : copy.detail;
  return (
    <div role="status" data-duffel-mode={label} className={`rounded-lg border-2 px-4 py-3 ${copy.className}`}>
      <p className="text-lg font-bold tracking-[0.18em]">{copy.title}</p>
      <p className="mt-1 text-sm leading-6">{detail}</p>
    </div>
  );
}
