import { PUBLIC_PHOTO_CREDITS } from "@/data/public-photo-credits";

/**
 * The one place photograph credits live: the bottom of the Terms of Use, at
 * /terms#photo-credits. No public page shows a credit line any more (owner,
 * 8 December 2026), so every license's attribution terms are met here:
 * the creator's name, the title and a link to the original, the license
 * with a link to its text, and a note of what was changed.
 */
export default function PhotoCredits() {
  return (
    <section id="photo-credits" className="mt-10 scroll-mt-24 border-t border-[var(--gold-light)] pt-10">
      <h2 className="font-[family-name:var(--font-display)] text-3xl leading-tight text-[var(--navy)]">Photo credits</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-stone-600">
        <p>
          The photographs on this site are used under open licenses. Each one is credited below with its creator, a
          link to the original and a link to its license. We resized, cropped and converted them to WebP, and say so
          for each. A copy we adapted is shared under the same license as the original.
        </p>
        <ul className="grid gap-4 sm:grid-cols-2" style={{ listStyle: "none", margin: 0, paddingLeft: 0 }}>
          {PUBLIC_PHOTO_CREDITS.map((credit) => (
            <li key={credit.id} id={`photo-${credit.id}`} className="scroll-mt-28 break-words rounded-xl border border-[var(--gold-light)] bg-white p-4 text-sm leading-6" style={{ marginTop: 0 }}>
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-stone-500">{credit.where}</p>
              <a href={credit.sourcePage} target="_blank" rel="noreferrer" className="mt-1 block font-semibold text-[var(--navy)] underline underline-offset-2">{credit.title}</a>
              <p className="mt-1">By {credit.author}</p>
              <p>
                License:{" "}
                <a href={credit.licenseUrl} target="_blank" rel="noreferrer" className="text-[var(--gold-ink)] underline underline-offset-2">{credit.license}</a>
              </p>
              <p className="mt-1 text-xs text-stone-600">Changes: {credit.changes}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
