import Link from "next/link";
import ContactMessages from "@/components/ContactMessages";
import { contactStoreAvailable, listContactMessages } from "@/lib/contact-store";
import { emailConfigStatus } from "@/lib/email";
import { PageHeader } from "@/components/ui/PageHeader";
import { listSupportMessages, SUPPORT_RETENTION_DAYS, type SupportMessage } from "@/lib/support-store";

export const dynamic = "force-dynamic";

/**
 * Everything anybody has written in from the website.
 *
 * There was no screen for this at all. A message was emailed and stored
 * nowhere, so the admin could not tell you whether anybody had written in this
 * month, and with no email service connected the answer was that nobody could.
 */
export default async function AdminMessagesPage() {
  const available = contactStoreAvailable();
  const [messages, email, support] = await Promise.all([
    available ? listContactMessages() : Promise.resolve([]),
    emailConfigStatus(),
    // Contact support from the app and /contact/support (POST /api/support).
    listSupportMessages(50).catch(() => null as SupportMessage[] | null),
  ]);
  // Read once on the server, so "6 days ago" is worked out in one place.
  const now = new Date().toISOString();

  return (
    <>
      <header>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <PageHeader eyebrow="White Glove admin" title="Messages" />
            <p className="mt-4 max-w-2xl text-sm leading-6 text-stone-600">
              What people write on the contact page, the trip inquiry and the flight booking request. They are kept
              here whether or not the email arrives, so nothing anybody writes is lost to a mail service being away.
            </p>
          </div>
          <Link
            href="/admin"
            className="border border-[var(--gold)] px-4 py-3 text-xs font-bold uppercase tracking-[0.12em] text-[var(--navy)]"
          >
            Dashboard
          </Link>
        </div>
      </header>

      <section className="mt-8">
        {!available ? (
          <div className="border border-[var(--gold-light)] bg-[#FAF8F3] p-8">
            <p className="text-sm leading-7 text-stone-600">
              The private store isn&apos;t connected, so messages are not being kept — each one is emailed and nothing
              more, and if the email fails the person is asked to try again.
            </p>
            <Link
              href="/admin/settings/connections"
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4"
            >
              Review connections →
            </Link>
          </div>
        ) : (
          <>
            {/* The queue is the backstop for the email, so it is worth saying
                on this screen when the email half is not working — otherwise
                somebody reads the list and assumes his inbox has them too. */}
            {!email.apiKeySet && (
              <div className="mb-6 border border-amber-200 bg-amber-50 p-5">
                <p className="text-sm leading-6 text-amber-950">
                  No email service is connected, so nothing below was sent to your inbox. Every message is still kept
                  here — this screen is the only place they are.
                </p>
              </div>
            )}
            <ContactMessages messages={messages} now={now} />
          </>
        )}
      </section>

      <section className="mt-12" aria-labelledby="support-heading">
        <h2 id="support-heading" className="font-[family-name:var(--font-display)] text-2xl text-[var(--navy)]">Contact support</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">
          From the app&apos;s Contact support and the website&apos;s support form. Each is kept {SUPPORT_RETENTION_DAYS} days, then deleted with its photo.
        </p>
        {support === null ? (
          <p className="mt-4 text-sm text-amber-900">Support messages couldn&apos;t be read just now.</p>
        ) : support.length === 0 ? (
          <p className="mt-4 text-sm text-stone-600">No support messages yet.</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {support.map((m) => (
              <li key={m.id} className="border border-[var(--gold-light)] bg-[#FAF8F3] p-4 text-sm">
                <p className="text-xs font-bold uppercase tracking-[0.12em] text-stone-600">
                  {m.type} · {m.via === "app" ? "App" : "Website"} · {new Date(m.at).toLocaleString("en-US", { timeZone: "America/New_York" })} ET
                </p>
                <p className="mt-2 whitespace-pre-wrap text-stone-800" dir="auto">{m.message}</p>
                <p className="mt-2 text-xs text-stone-500">
                  {m.account || m.traveler?.name || "Not signed in"}
                  {m.diagnostics ? ` · ${m.diagnostics.appVersion}${m.diagnostics.versionCode !== null ? ` (${m.diagnostics.versionCode})` : ""} · ${m.diagnostics.deviceModel} · ${m.diagnostics.osVersion}` : ""}
                  {m.photoMediaId ? (
                    <>
                      {" · "}
                      <a href={`/api/admin/support/photo?id=${m.id}`} target="_blank" rel="noreferrer" className="font-semibold text-[var(--navy)] underline">Photo</a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
