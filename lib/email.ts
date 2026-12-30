import { recordEmailAttempt, emailLogAvailable, readEmailLog } from "@/lib/email-log";
import type { BlastBlock } from "@/lib/email-blast";
import { renderBlastHtml, renderBlastText } from "@/lib/email-template";
import { BRAND_DOMAIN, BRAND_NAME, type SiteBrand } from "@/lib/site-brand-core";

const RESEND_API_URL = "https://api.resend.com/emails";

const SITE_EMAIL_SENDER = "White Glove Itineraries <no-reply@whitegloveitineraries.com>";
const TEST_SENDER = "White Glove <onboarding@resend.dev>";

/**
 * The domain part of a sender, or "" when there is not one.
 * Handles both `Name <a@b.com>` and a bare address.
 */
export function senderDomain(sender: string): string {
  const match = /<([^<>\s]+)>|^([^\s<>]+)$/.exec(sender.trim());
  const address = (match?.[1] || match?.[2] || "").trim();
  return address.includes("@") ? address.split("@").pop()!.toLowerCase() : "";
}

/**
 * Whether the configured sender actually belongs to this brand, and what is
 * wrong when it does not. Null when everything is in order.
 *
 * THE FAILURE THIS CATCHES IS SILENT IN EVERY OTHER WAY. Somebody signs up on
 * one site and the code arrives from the other one's domain: the mail sends,
 * Resend answers 200, the delivery log shows a success, and the only person
 * who ever finds out is the customer reading the wrong company's name.
 *
 * A SUBDOMAIN COUNTS. Mail is very often sent from send.example.com with the
 * apex left to the real inbox, and that is the same business — so the test is
 * "is it the brand's domain or under it", not string equality, which would
 * raise a false alarm on a perfectly good setup. The dot matters: it is what
 * stops notwhitegloveitineraries.com passing as a subdomain.
 *
 * The test sender is not a mismatch either. It means nothing is configured at
 * all, which the admin panel already reports on its own line.
 */
export function senderMismatch(brand: SiteBrand, sender: string): string | null {
  if (!sender || sender === TEST_SENDER) return null;
  const from = senderDomain(sender);
  if (!from) return null;
  const want = BRAND_DOMAIN[brand];
  if (from === want || from.endsWith(`.${want}`)) return null;
  return `${BRAND_NAME[brand]} is sending from ${from}, which is not ${want}.`;
}

// Where notifications are delivered.
//
// Two inboxes, because they are two different jobs. Somebody writing in about a
// trip needs an answer; somebody correcting a shomer's number or sending in a
// kever is a queue of work to check against a source. Mixing them buries the
// corrections under the enquiries.
//
//   edit suggestions, submitted entries, business listings → edits@
//   contact-form messages                                  → contact@, per brand
//
// EDITS ARE ONE INBOX FOR THE WHOLE DEPLOYMENT — correcting a kever or a
// hechsher is a Kosher Travel content job regardless of which domain the
// report came in from, so OWNER_NOTIFICATION_EMAIL is not brand-split.
//
// CONTACT IS SPLIT, ON PURPOSE. The two brands are two companies, so someone
// writing in through whitegloveitineraries.com must land in that company's
// own inbox, never Kosher Travel's — CONTACT_NOTIFICATION_EMAIL overrides the
// kosher default and CONTACT_NOTIFICATION_EMAIL_ITINERARIES overrides the
// itineraries one; each is independent of the other.
const DEFAULT_EDITS_INBOX = "edits@whiteglovekoshertravel.com";
const DEFAULT_CONTACT_INBOX: Record<SiteBrand, string> = {
  kosher: "contact@whiteglovekoshertravel.com",
  itineraries: "contact@whitegloveitineraries.com",
};

function editsInbox() {
  return process.env.OWNER_NOTIFICATION_EMAIL?.trim() || DEFAULT_EDITS_INBOX;
}

function contactInbox(brand: SiteBrand) {
  const override = brand === "itineraries" ? process.env.CONTACT_NOTIFICATION_EMAIL_ITINERARIES : process.env.CONTACT_NOTIFICATION_EMAIL;
  return override?.trim() || DEFAULT_CONTACT_INBOX[brand];
}

const escapeHtml = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---- Delivery plumbing -------------------------------------------------

export type SendResult = {
  ok: boolean;
  status?: number;
  id?: string;
  error?: string;
  /** True when the failure is Resend refusing the sandbox sender. */
  sandboxRestricted?: boolean;
};

/** The last delivery failure, so the admin panel can show what actually broke. */
let lastFailure: (SendResult & { at: string; to: string }) | null = null;
export function lastEmailFailure() {
  return lastFailure;
}

/** POST one email to Resend and report exactly what happened. Never throws. */
async function postResend(payload: Record<string, unknown>, to: string, kind = "email", sensitive = false, idempotencyKey?: string): Promise<SendResult> {
  const apiKey = (process.env.ITINERARIES_RESEND_API_KEY || process.env.RESEND_API_KEY);
  if (!apiKey) {
    const result: SendResult = { ok: false, error: "An Itineraries sending key is not set on the deployment, so no email can be sent." };
    lastFailure = { ...result, at: new Date().toISOString(), to };
    console.error("[email]", result.error);
    await recordEmailAttempt({ at: new Date().toISOString(), kind, to, ok: false, error: result.error });
    return result;
  }
  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) },
      ...(idempotencyKey ? { signal: AbortSignal.timeout(8000) } : {}),
      body: JSON.stringify({ ...payload, from: SITE_EMAIL_SENDER }),
    });
    const bodyText = await response.text().catch(() => "");
    // A 409 on a request that carried an Idempotency-Key means Resend already
    // accepted this same email (a retry or a concurrent request with the same
    // key). It counts as sent, so the caller never sends it again.
    if (response.status === 409 && idempotencyKey) {
      await recordEmailAttempt({ at: new Date().toISOString(), kind, to, ok: true, status: 409 });
      return { ok: true, status: 409 };
    }
    if (!response.ok) {
      // Resend rejects the sandbox sender for any recipient other than the
      // account owner — the most common reason owner mail never arrives.
      const sandboxRestricted =
        /own email address|testing emails|not verified|verify a domain/i.test(bodyText);
      const result: SendResult = {
        ok: false,
        status: response.status,
        error: (!sensitive && bodyText) || `Resend returned HTTP ${response.status}.`,
        sandboxRestricted,
      };
      lastFailure = { ...result, at: new Date().toISOString(), to };
      console.error("[email] send failed:", response.status, sensitive ? kind : bodyText);
      await recordEmailAttempt({ at: new Date().toISOString(), kind, to, ok: false, status: response.status, error: result.error, sandboxRestricted });
      return result;
    }
    let id: string | undefined;
    try {
      id = (JSON.parse(bodyText) as { id?: string }).id;
    } catch {
      /* body isn't JSON — fine */
    }
    await recordEmailAttempt({ at: new Date().toISOString(), kind, to, ok: true, status: response.status });
    return { ok: true, status: response.status, id };
  } catch (error) {
    const result: SendResult = { ok: false, error: error instanceof Error ? error.message : String(error) };
    lastFailure = { ...result, at: new Date().toISOString(), to };
    console.error("[email] send threw:", error);
    await recordEmailAttempt({ at: new Date().toISOString(), kind, to, ok: false, error: result.error });
    return result;
  }
}

/** Current delivery configuration, for the admin diagnostic panel. */
export async function emailConfigStatus() {
  const apiKeySet = Boolean((process.env.ITINERARIES_RESEND_API_KEY || process.env.RESEND_API_KEY));
  const edits = editsInbox();
  const contactKosher = contactInbox("kosher");
  const contactItineraries = contactInbox("itineraries");
  return {
    apiKeySet,
    from: SITE_EMAIL_SENDER,
    editsInbox: edits,
    contactInboxKosher: contactKosher,
    contactInboxItineraries: contactItineraries,
    /** True in the normal case: every queue stays apart from the others. */
    inboxesSplit: new Set([edits, contactKosher, contactItineraries]).size === 3,
    editsInboxFromEnv: Boolean(process.env.OWNER_NOTIFICATION_EMAIL?.trim()),
    contactInboxKosherFromEnv: Boolean(process.env.CONTACT_NOTIFICATION_EMAIL?.trim()),
    contactInboxItinerariesFromEnv: Boolean(process.env.CONTACT_NOTIFICATION_EMAIL_ITINERARIES?.trim()),
    lastFailure,
    /** Real sends from every route, not just this instance's tests. */
    log: await readEmailLog(),
    logAvailable: emailLogAvailable(),
  };
}

/** Send a test message to one of the owner inboxes and report the outcome. */
export async function sendTestEmail(which: "edits" | "contact-kosher" | "contact-itineraries"): Promise<SendResult & { to: string }> {
  const to = which === "edits" ? editsInbox() : contactInbox(which === "contact-itineraries" ? "itineraries" : "kosher");
  const when = new Date().toISOString();
  const result = await postResend(
    {
      to,
      subject: `White Glove test email (${which})`,
      html: `<p>This is a test from your White Glove admin dashboard.</p><p>If you are reading this, mail to <strong>${escapeHtml(to)}</strong> is working.</p><p style="color:#999;font-size:12px;">Sent ${escapeHtml(when)}</p>`,
      text: `Test from your White Glove admin dashboard. If you are reading this, mail to ${to} is working. Sent ${when}`,
    },
    to,
    "test",
  );
  return { ...result, to };
}

// ---- Messages ----------------------------------------------------------

export type SubmissionNotification = {
  kind: string; // e.g. "Edit suggestion", "Business listing"
  targetType?: string;
  targetId?: string;
  title?: string;
  name: string;
  email: string;
  issue?: string;
  currentInfo?: string;
  suggestedInfo?: string;
  source?: string;
};

function table(rows: Array<[string, string | undefined]>) {
  const visible = rows.filter(([, v]) => v && String(v).trim());
  const html =
    `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;">` +
    visible
      .map(
        ([k, v]) =>
          `<tr><td style="vertical-align:top;color:#1F5C3C;font-weight:bold;white-space:nowrap;">${escapeHtml(k)}</td>` +
          `<td style="vertical-align:top;color:#333;">${escapeHtml(String(v)).replace(/\n/g, "<br>")}</td></tr>`,
      )
      .join("") +
    `</table>`;
  return { html, text: visible.map(([k, v]) => `${k}: ${v}`).join("\n") };
}

/**
 * Emails the owner whenever a visitor submits something (edit suggestion,
 * business listing, new-entry request). Returns true if Resend accepted it.
 */
export async function sendSubmissionNotification(sub: SubmissionNotification): Promise<boolean> {
  const { html, text } = table([
    ["Type", sub.kind],
    ["About", sub.title],
    ["Page / target", sub.targetId ? `${sub.targetType ?? ""} — ${sub.targetId}` : sub.targetType],
    ["From", `${sub.name} <${sub.email}>`],
    ["Issue / request", sub.issue],
    ["Current info", sub.currentInfo],
    ["Suggested info", sub.suggestedInfo],
    ["Source", sub.source],
  ]);
  const to = editsInbox();
  const result = await postResend(
    {
      to,
      reply_to: sub.email,
      subject: `White Glove: new ${sub.kind}${sub.title ? ` — ${sub.title}` : ""}`,
      html: `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">New ${escapeHtml(sub.kind)} on White Glove</h2>${html}<p style="font-family:Arial,sans-serif;font-size:12px;color:#999;">Reply directly to this email to respond to ${escapeHtml(sub.name)}.</p>`,
      text,
    },
    to,
    `submission: ${sub.kind}`,
  );
  return result.ok;
}

/**
 * Somebody has asked about a Gold or Business account.
 *
 * THE REQUEST USED TO ARRIVE IN SILENCE. It was written to the store and shown
 * on /admin/accounts, and nothing anywhere told the owner it had happened — so
 * the only way to find one was to open that page and look. Meanwhile the person
 * who asked was told "we have it, and we will be in touch", which is a promise
 * the site had no way to keep.
 *
 * Goes to the same inbox as the other things visitors send in, because it is
 * the same job: somebody is waiting on an answer from a person.
 *
 * NO CARD, NO SUBSCRIPTION, NOTHING CHARGED — and the email says so, so that
 * reading it at speed cannot leave the impression that money has moved.
 */
export type PlanRequestNotification = {
  /** What they sign in with — an email address or a phone number. */
  account: string;
  /** "Advisor Starter" or "Advisor Pro", already spelled for a person. */
  wanted: string;
  currentPlan: string;
  note?: string;
};

export async function sendPlanRequestNotification(request: PlanRequestNotification): Promise<boolean> {
  const { html, text } = table([
    ["Who", request.account],
    ["Asked about", request.wanted],
    ["On now", request.currentPlan],
    ["They wrote", request.note],
  ]);
  const to = editsInbox();
  const result = await postResend(
    {
      to,
      // Replying lands on them when it is an email address. A phone account has
      // no inbox, so no reply-to is set rather than one that bounces.
      ...(request.account.includes("@") ? { reply_to: request.account } : {}),
      subject: `White Glove: ${request.account} asked about ${request.wanted}`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">Somebody asked about ${escapeHtml(request.wanted)}</h2>${html}` +
        `<p style="font-family:Arial,sans-serif;font-size:13px;color:#555;">Nothing has been charged and no card was taken — this is a request for you to answer.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:13px;color:#555;">Grant or decline it under <strong>Admin &rarr; Visitor accounts</strong>.</p>`,
      text: `${text}\n\nNothing has been charged. Grant or decline under Admin > Visitor accounts.`,
    },
    to,
    `plan request: ${request.wanted}`,
  );
  return result.ok;
}

export async function sendVerificationEmail(email: string, code: string) {
  const result = await postResend(
    {
      to: email,
      subject: "Verify your White Glove Itineraries account",
      html: `<div lang="en" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6;color:#15204A"><h1 style="font-size:22px;">Welcome to White Glove Itineraries</h1><p>Enter this verification code on the sign-up screen:</p><p style="font-family:monospace;font-size:30px;font-weight:bold;letter-spacing:4px;">${escapeHtml(code)}</p><p>This code expires in 30 minutes.</p><p>Once verified, you can build or copy an itinerary and save it to your account.</p><p>If you did not request this code, you can ignore this email.</p></div>`,
      text: `Welcome to White Glove Itineraries.\n\nYour verification code is: ${code}\nThis code expires in 30 minutes.\n\nOnce verified, you can build or copy an itinerary and save it to your account.\nIf you did not request this code, you can ignore this email.`,
    },
    email,
    "verification code",
  );
  return result.ok;
}

export type ContactMessage = {
  name: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
  /** Which company's form this came in through — decides which contact@ it lands in. */
  siteBrand?: SiteBrand;
};

/**
 * Delivers a public contact-form message to that brand's own contact inbox.
 * Never throws.
 *
 * `siteBrand` decides the inbox, not just the wording — see contactInbox
 * above. Somebody writing in through whitegloveitineraries.com must never
 * land in Kosher Travel's mailbox; the two are separate companies.
 */
export async function sendContactMessage(msg: ContactMessage): Promise<boolean> {
  const { html, text } = table([
    ["From", `${msg.name} <${msg.email}>`],
    ["Phone", msg.phone],
    ["Subject", msg.subject],
    ["Message", msg.message],
  ]);
  const brand = msg.siteBrand ?? "kosher";
  const siteName = BRAND_NAME[brand];
  const to = contactInbox(brand);
  const result = await postResend(
    {
      to,
      reply_to: msg.email,
      subject: `${siteName} contact${msg.subject ? `: ${msg.subject}` : " form message"}`,
      html: `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">New message from the ${siteName} contact form</h2>${html}<p style="font-family:Arial,sans-serif;font-size:12px;color:#999;">Reply directly to this email to respond to ${escapeHtml(msg.name)}.</p>`,
      text,
    },
    to,
    "contact form",
  );
  return result.ok;
}

/**
 * Emails a person a link to an itinerary that was shared with them. Never
 * throws; returns true when Resend accepts it.
 */
export async function sendItineraryShareEmail(
  to: string,
  opts: { fromName: string; url: string; title: string; siteBrand?: SiteBrand },
): Promise<boolean> {
  const who = escapeHtml(opts.fromName || "A fellow traveler");
  const title = escapeHtml(opts.title || "their trip");
  const url = escapeHtml(opts.url);
  // Reachable from both brands — whoever shared the trip did it from one site
  // or the other, and this email must say that one, never the other.
  const siteName = BRAND_NAME[opts.siteBrand ?? "kosher"];
  const result = await postResend(
    {
      to,
      subject: `${opts.fromName || "A traveler"} shared "${opts.title}" with you`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${who} shared a trip with you</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;">You've been added to <strong>${title}</strong> on ${siteName}.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">View the itinerary →</a></p>` +
        `<p style="font-family:Arial,sans-serif;font-size:12px;color:#999;">Or open this link: ${url}</p>`,
      text: `${opts.fromName || "A fellow traveler"} shared "${opts.title}" with you on ${siteName}.\n\nView it here: ${opts.url}`,
    },
    to,
    "itinerary share",
  );
  return result.ok;
}

export async function sendTravelerDetailsRequest(to:string,url:string):Promise<boolean>{
  const result=await postResend({to,subject:"Trip details requested on White Glove",html:`<p>Your trip organizer requested your travel details. Sign in with your own email to complete them.</p><p><a href="${escapeHtml(url)}">Complete traveler details</a></p>`,text:`Your trip organizer requested your travel details. Sign in with your own email to complete them.
${url}`},to,"traveler details request",true);
  return result.ok;
}

export async function sendFamilyTripInvitation(to: string, url: string, fromName: string, newAccount: boolean): Promise<boolean> {
  const who = fromName || "Someone in your travel group";
  const action = newAccount ? "Set your password and join the trip" : "Open the trip";
  const detail = newAccount
    ? "Use this link within seven days to choose your password and join the trip."
    : "Sign in with the email address that received this invitation.";
  const result = await postResend({
    to,
    subject: "You’re invited to a family trip on White Glove",
    html: `<h1>You’re invited to a family trip</h1><p>${escapeHtml(who)} invited you to travel together on White Glove Itineraries.</p><p>${detail}</p><p><a style="display:inline-block;padding:14px;background:#102f35;color:#fff" href="${escapeHtml(url)}">${action}</a></p><p>If you weren’t expecting this invitation, you can ignore it.</p>`,
    text: `${who} invited you to a family trip on White Glove Itineraries.\n\n${detail}\n\n${action}\n${url}\n\nIf you weren’t expecting this invitation, you can ignore it.`,
  }, to, "family trip invitation", true);
  return result.ok;
}

/**
 * "So-and-so invited you to their agency."
 *
 * NOTHING ABOUT MONEY IS IN THIS EMAIL. The invited advisor is not the one
 * paying — the owner's card is — so there is nothing here to reassure them
 * about a charge, unlike sendPlanRequestNotification. What they need is who
 * asked and a link that says plainly what accepting does.
 */
export async function sendAgencyInviteEmail(
  to: string,
  opts: { ownerName: string; url: string; siteBrand?: SiteBrand },
): Promise<boolean> {
  const who = escapeHtml(opts.ownerName || "A colleague");
  const url = escapeHtml(opts.url);
  const siteName = BRAND_NAME[opts.siteBrand ?? "kosher"];
  const result = await postResend(
    {
      to,
      subject: `${opts.ownerName || "Somebody"} invited you to their agency on ${siteName}`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${who} invited you to their agency</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;">Accepting puts you on Advisor Pro, sharing ${who}&rsquo;s subscription and letterhead. Your own trips stay your own.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">See the invitation →</a></p>` +
        `<p style="font-family:Arial,sans-serif;font-size:12px;color:#999;">Or open this link: ${url}</p>`,
      text: `${opts.ownerName || "Somebody"} invited you to their agency on ${siteName}.\n\nAccepting puts you on Advisor Pro, sharing their subscription and letterhead. Your own trips stay your own.\n\nSee the invitation: ${opts.url}`,
    },
    to,
    "agency invite",
  );
  return result.ok;
}

/**
 * "Somebody left a note on your trip."
 *
 * WHY THIS EXISTS. Notes shipped with nothing to tell anybody about them: a
 * person could leave a question on a trip and the only way the owner would
 * find it was by happening to open the trip. That makes the whole thing a
 * suggestion box nobody empties.
 *
 * BEST EFFORT, ALWAYS. The note is saved before this is called and stays saved
 * whether or not it sends. Losing somebody's question because an email
 * provider was down would be the worst possible trade.
 *
 * The note's own words are in the email, because "you have a new note" makes
 * somebody open a page to find out something that would have fitted in the
 * sentence they just read.
 */
export async function sendTripNoteEmail(
  to: string,
  opts: { fromName: string; tripTitle: string; note: string; about?: string; url: string },
): Promise<boolean> {
  const who = escapeHtml(opts.fromName || "Somebody");
  const title = escapeHtml(opts.tripTitle || "your trip");
  const note = escapeHtml(opts.note);
  const url = escapeHtml(opts.url);
  const on = opts.about ? ` on ${escapeHtml(opts.about)}` : "";
  const result = await postResend(
    {
      to,
      subject: `${opts.fromName || "Somebody"} left a note on "${opts.tripTitle}"`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${who} left a note${on}</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;">On <strong>${title}</strong>:</p>` +
        `<blockquote style="font-family:Arial,sans-serif;font-size:14px;color:#333;border-left:4px solid #9FD4B0;margin:0;padding:8px 16px;">${note}</blockquote>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">Open the trip →</a></p>`,
      text: `${opts.fromName || "Somebody"} left a note${opts.about ? ` on ${opts.about}` : ""} on "${opts.tripTitle}":\n\n${opts.note}\n\nOpen the trip: ${opts.url}`,
    },
    to,
    "trip note",
  );
  return result.ok;
}

/**
 * The email that says somebody has CHANGED the trip, not merely written on it.
 *
 * A note is a message and can wait to be read. An edit is the plan itself
 * moving — a stop taken out, a morning rearranged — and the owner may be about
 * to print it, send it, or drive it. Until the editor role had a screen this
 * could not happen at all; the moment it could, the owner needed telling.
 *
 * WHAT CHANGED, NOT THAT SOMETHING DID. "Somebody edited your trip" makes a
 * person open a page to find out something that would have fitted in the
 * sentence they just read — the same rule the note email already follows by
 * quoting the note itself.
 */
export async function sendTripEditedEmail(
  to: string,
  opts: { fromName: string; tripTitle: string; summary: string; url: string },
): Promise<boolean> {
  const who = escapeHtml(opts.fromName || "Somebody");
  const title = escapeHtml(opts.tripTitle || "your trip");
  const summary = escapeHtml(opts.summary);
  const url = escapeHtml(opts.url);
  const result = await postResend(
    {
      to,
      subject: `${opts.fromName || "Somebody"} changed "${opts.tripTitle}"`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${who} changed your trip</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;">On <strong>${title}</strong>: ${summary}.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:13px;color:#666;">You gave them permission to edit. Turn it back to “can view” on the trip’s sharing settings if you would rather they did not.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">See the trip →</a></p>`,
      text: `${opts.fromName || "Somebody"} changed "${opts.tripTitle}": ${opts.summary}.\n\nYou gave them permission to edit. Turn it back to "can view" on the trip's sharing settings if you would rather they did not.\n\nSee the trip: ${opts.url}`,
    },
    to,
    "trip edited",
  );
  return result.ok;
}

/**
 * The same news, to somebody who is not the owner.
 *
 * Worded differently on purpose. The owner's version says "you gave them
 * permission to edit" and offers to take it back, which is true for them and
 * nonsense to a fellow collaborator — they cannot change anybody's access and
 * telling them they can is worse than saying nothing.
 */
export async function sendTripChangedForCollaboratorEmail(
  to: string,
  opts: { fromName: string; tripTitle: string; summary: string; url: string },
): Promise<boolean> {
  const who = escapeHtml(opts.fromName || "Somebody");
  const title = escapeHtml(opts.tripTitle || "the trip");
  const summary = escapeHtml(opts.summary);
  const url = escapeHtml(opts.url);
  const result = await postResend(
    {
      to,
      subject: `${opts.fromName || "Somebody"} changed "${opts.tripTitle}"`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${who} changed a trip you are working on</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;">On <strong>${title}</strong>: ${summary}.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">See the trip →</a></p>`,
      text: `${opts.fromName || "Somebody"} changed "${opts.tripTitle}", a trip you are working on: ${opts.summary}.\n\nSee the trip: ${opts.url}`,
    },
    to,
    "trip changed",
  );
  return result.ok;
}

/**
 * The email that says a trip needs looking at before it leaves.
 *
 * WHY EMAIL AS WELL AS A NOTIFICATION. A push has to be turned on, on a
 * device, by somebody who thought to. Email reaches whoever has an account.
 * These are the two alerts that get worse the longer nobody notices — a stop
 * planned for Shabbos, loose ends as departure closes — so the channel that
 * needs no setup is the one that must not be missing.
 *
 * ONCE PER ALERT, NOT PER DAY. The caller records each alert's key before
 * sending, so nobody is emailed twice about the same Shabbos clash; see
 * app/api/cron/trip-alerts/route.ts.
 */
export async function sendTripAlertsEmail(
  to: string,
  opts: { tripTitle: string; leaving?: string; alerts: Array<{ headline: string; detail?: string }>; url: string },
): Promise<boolean> {
  const title = escapeHtml(opts.tripTitle || "your trip");
  const url = escapeHtml(opts.url);
  const when = opts.leaving ? ` — ${escapeHtml(opts.leaving)}` : "";
  const rows = opts.alerts
    .map(
      (alert) =>
        `<li style="margin-bottom:10px;"><strong>${escapeHtml(alert.headline)}</strong>` +
        (alert.detail ? `<br><span style="color:#555;">${escapeHtml(alert.detail)}</span>` : "") +
        `</li>`,
    )
    .join("");
  const result = await postResend(
    {
      to,
      subject:
        opts.alerts.length === 1
          ? `${opts.alerts[0].headline} — "${opts.tripTitle}"`
          : `${opts.alerts.length} things to look at before "${opts.tripTitle}"`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">Before you go</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;color:#333;"><strong>${title}</strong>${when}.</p>` +
        `<ul style="font-family:Arial,sans-serif;font-size:14px;color:#333;padding-left:18px;">${rows}</ul>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">Open your trip →</a></p>`,
      text:
        `Before you go — ${opts.tripTitle}${opts.leaving ? ` (${opts.leaving})` : ""}:\n\n` +
        opts.alerts.map((alert) => `• ${alert.headline}${alert.detail ? `\n  ${alert.detail}` : ""}`).join("\n") +
        `\n\nOpen your trip: ${opts.url}`,
    },
    to,
    "trip alerts",
  );
  return result.ok;
}

/**
 * The email that says something the site depends on has stopped working.
 *
 * Sent ON CHANGE — the night a thing breaks, and the night it comes back.
 * Never nightly: an email every evening saying everything is fine is one
 * somebody filters, and the night it says something else it is filtered too.
 */
export async function sendHealthChangeEmail(
  to: string,
  opts: { broke: Array<{ what: string; detail: string; without: string }>; fixed: string[]; url: string },
): Promise<boolean> {
  const url = escapeHtml(opts.url);
  const brokeRows = opts.broke
    .map(
      (item) =>
        `<li style="margin-bottom:10px;"><strong>${escapeHtml(item.what)} stopped working.</strong>` +
        `<br><span style="color:#555;">${escapeHtml(item.detail)}</span>` +
        `<br><span style="color:#555;">${escapeHtml(item.without)}</span></li>`,
    )
    .join("");
  const fixedRows = opts.fixed.map((what) => `<li>${escapeHtml(what)} is working again.</li>`).join("");
  const subject = opts.broke.length
    ? opts.broke.length === 1
      ? `${opts.broke[0].what} stopped working`
      : `${opts.broke.length} things stopped working`
    : "Back to normal";
  const result = await postResend(
    {
      to,
      subject,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${escapeHtml(subject)}</h2>` +
        (brokeRows ? `<ul style="font-family:Arial,sans-serif;font-size:14px;color:#333;padding-left:18px;">${brokeRows}</ul>` : "") +
        (fixedRows ? `<ul style="font-family:Arial,sans-serif;font-size:14px;color:#333;padding-left:18px;">${fixedRows}</ul>` : "") +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">Open the connections screen →</a></p>`,
      text:
        `${subject}\n\n` +
        opts.broke.map((item) => `• ${item.what} stopped working. ${item.detail} ${item.without}`).join("\n") +
        (opts.fixed.length ? `\n${opts.fixed.map((what) => `• ${what} is working again.`).join("\n")}` : "") +
        `\n\n${opts.url}`,
    },
    to,
    "health change",
  );
  return result.ok;
}

export async function sendBookingPasswordResetEmail(email: string, link: string) {
  const result = await postResend({
    to: email,
    subject: "Reset your White Glove booking password",
    html: `<p><a href="${escapeHtml(link)}">Reset booking password</a></p><p>This link expires in 30 minutes. If you did not request it, you can ignore this email.</p>`,
    text: `Reset your booking password: ${link}\n\nThis link expires in 30 minutes. If you did not request it, you can ignore this email.`,
  }, email, "booking password reset");
  return result.ok;
}

export async function sendPasswordResetEmail(email: string, code: string) {
  const result = await postResend(
    {
      to: email,
      subject: "Reset your White Glove password",
      html: `<p>Your password reset code is:</p><h2 style="letter-spacing:4px;">${escapeHtml(code)}</h2><p>This code expires in 30 minutes. If you did not request this, you can ignore this email.</p>`,
    },
    email,
    "password reset",
  );
  return result.ok;
}

/**
 * Money moved, or stopped moving.
 *
 * SAME REASON THE PLAN REQUEST GOT ONE. A subscription that starts and ends in
 * silence means the only way the owner learns he has a paying customer — or has
 * lost one — is by opening a screen and looking. Stripe emails him too, in
 * Stripe's words about a customer id; this says which account, on which plan,
 * in the words the rest of the site uses.
 */
export type SubscriptionNotification = {
  /** What they sign in with. */
  account: string;
  /** "One Trip", "Advisor Starter" or "Advisor Pro", already spelled for a person. */
  plan: string;
  event: "started" | "ended";
};

export async function sendSubscriptionNotification(note: SubscriptionNotification): Promise<boolean> {
  const started = note.event === "started";
  const { html, text } = table([
    ["Who", note.account],
    ["Plan", note.plan],
    ["What happened", started ? "Subscription started" : "Subscription ended — the account is back with no plan"],
  ]);
  const to = editsInbox();
  const result = await postResend(
    {
      to,
      ...(note.account.includes("@") ? { reply_to: note.account } : {}),
      subject: started
        ? `White Glove: ${note.account} is now on ${note.plan}`
        : `White Glove: ${note.account}'s ${note.plan} subscription ended`,
      html:
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">${started ? "New subscription" : "Subscription ended"}</h2>${html}` +
        `<p style="font-family:Arial,sans-serif;font-size:13px;color:#555;">Stripe handled the payment. The account was moved ${started ? "onto" : "off"} the plan automatically — there is nothing for you to do.</p>`,
      text: `${text}\n\nStripe handled the payment. The account was moved automatically.`,
    },
    to,
    `subscription ${note.event}`,
  );
  return result.ok;
}

/* ---- the blast ---------------------------------------------------------- */

/**
 * One message to one person on the alert list.
 *
 * THE UNSUBSCRIBE LINK IS NOT OPTIONAL AND IS NOT A PARAMETER. It is built here
 * from the token the signup already carries, and every message this function
 * sends has it in the body and in the `List-Unsubscribe` header. That header is
 * what Gmail and Outlook read to draw their own one-click unsubscribe, and mail
 * sent without it is treated as more likely to be spam — so leaving it out
 * hurts delivery to the people who DO want the mail, quite apart from being the
 * thing the law requires.
 *
 * ONE PERSON PER CALL, ON PURPOSE. Resend can take up to 50 recipients in one
 * request, but every one of them would then need the same unsubscribe link —
 * which is to say, the wrong one for 49 of them. The caller paces these.
 */
export async function sendBlastEmail(input: {
  to: string;
  subject: string;
  /** Optional reply inbox for this blast. */
  from?: string;
  /** The message, as blocks. A pre-blocks draft still renders through blocksOf. */
  blast: { blocks?: BlastBlock[]; body?: string; subject?: string };
  /** This deployment's address, so the crest and any picture can be absolute. */
  origin: string;
  unsubscribeUrl: string;
  /** Shown under the message, above the unsubscribe line. Why they are getting this. */
  becauseLine: string;
}): Promise<SendResult> {
  const render = {
    blast: input.blast,
    origin: input.origin,
    becauseLine: input.becauseLine,
    unsubscribeUrl: input.unsubscribeUrl,
  };
  const replyTo = input.from?.trim();
  return postResend(
    {
      to: input.to,
      subject: input.subject,
      ...(replyTo ? { reply_to: replyTo } : {}),
      headers: {
        // One-click unsubscribe, the way the mail clients want it offered.
        "List-Unsubscribe": `<${input.unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      html: renderBlastHtml(render),
      // Both parts, always. Some corporate clients show the text one, and a
      // message with no text part scores worse with spam filters.
      text: renderBlastText(render),
    },
    input.to,
    "blast",
  );
}

/**
 * A Business account sending a finished itinerary to the person it was planned
 * for.
 *
 * WHY THIS IS NOT THE COLLABORATOR INVITATION. That one adds somebody to a trip
 * so they can open it, comment on it and see it in their own account — it is an
 * invitation to work on something together. This is a delivery: an agent has
 * finished, and the client gets a link to read and print. Nobody is added to
 * anything, and the client needs no account.
 *
 * IT GOES OUT AS THE BUSINESS, NOT AS US. The subject and the body say the
 * business's name, because the client has never heard of White Glove and an
 * email from a stranger about their holiday is an email they delete. The From
 * address is still this site's — sending as somebody else's domain is what
 * every spam filter in the world exists to catch — and their own address is set
 * as the reply-to, so pressing reply reaches the person they think they are
 * talking to.
 */
export async function sendItineraryToClient(input: {
  to: string;
  /** The business's name, from their branding. */
  from: string;
  /** Where to reply. The account's own address. */
  replyTo?: string;
  tripTitle: string;
  /** Anything the agent wanted to say. Optional. */
  note?: string;
  url: string;
  /** Which site the agent's account is actually on. Defaults to kosher. */
  siteBrand?: SiteBrand;
}): Promise<SendResult> {
  const business = escapeHtml(input.from);
  const title = escapeHtml(input.tripTitle || "your trip");
  const url = escapeHtml(input.url);
  const note = input.note?.trim();
  // Like the printed document's own credit line (components/PrintableItinerary.tsx):
  // the business's own branding replaces everything except this, and this
  // names whichever site actually produced the document.
  const domain = BRAND_DOMAIN[input.siteBrand ?? "kosher"];
  return postResend(
    {
      to: input.to,
      ...(input.replyTo?.includes("@") ? { reply_to: input.replyTo } : {}),
      subject: `${input.from}: your itinerary for ${input.tripTitle || "your trip"}`,
      html:
        `<div style="max-width:560px;margin:0 auto;padding:8px 4px;">` +
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;margin:0 0 16px;">Your itinerary from ${business}</h2>` +
        (note
          ? `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#333;">${escapeHtml(note).replace(/\n/g, "<br>")}</p>`
          : "") +
        `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#333;">` +
        `<strong>${title}</strong> is ready. Open it to see every day, and print it or save it as a PDF to take with you.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">Open your itinerary →</a></p>` +
        `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#8a8a8a;margin-top:24px;">` +
        `Sent by ${business}. Reply to this email to reach them.<br>` +
        `Planned with ${domain}.</p></div>`,
      text:
        `Your itinerary from ${input.from}\n\n` +
        (note ? `${note}\n\n` : "") +
        `${input.tripTitle || "Your trip"} is ready. Open it to see every day, and print it or save it as a PDF:\n${input.url}\n\n` +
        `Sent by ${input.from}. Reply to this email to reach them.\nPlanned with ${domain}.`,
    },
    input.to,
    "itinerary to client",
  );
}

/**
 * Post-trip automation: a request for the trip rating (RATING_KINDS "trip",
 * see lib/experience-ratings.ts) — the same "How was White Glove?" form,
 * asking only how White Glove itself did during the trip, never how the
 * trip went. Sent by a planner's own action once a trip has ended, not by a
 * cron (this deployment has none — see lib/account-store.ts's flight-status
 * note); the pipeline flags a completed trip that hasn't had one yet, and
 * the planner sends it with one click.
 *
 * IT GOES OUT AS THE BUSINESS, the same reason sendItineraryToClient does —
 * the client has never heard of White Glove.
 */
export async function sendRatingRequestEmail(input: {
  to: string;
  from: string;
  replyTo?: string;
  tripTitle: string;
  url: string;
}): Promise<SendResult> {
  const business = escapeHtml(input.from);
  const title = escapeHtml(input.tripTitle || "your trip");
  const url = escapeHtml(input.url);
  return postResend(
    {
      to: input.to,
      ...(input.replyTo?.includes("@") ? { reply_to: input.replyTo } : {}),
      subject: `${input.from}: how did we do on ${input.tripTitle || "your trip"}?`,
      html:
        `<div style="max-width:560px;margin:0 auto;padding:8px 4px;">` +
        `<h2 style="font-family:Georgia,serif;color:#1F2E5C;margin:0 0 16px;">Welcome back!</h2>` +
        `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#333;">` +
        `Now that <strong>${title}</strong> is behind you, ${business} would appreciate a minute of your time — not about how the trip itself went, just how the planning and the information along the way held up.</p>` +
        `<p style="font-family:Arial,sans-serif;font-size:14px;"><a href="${url}" style="display:inline-block;background:#1F2E5C;color:#fff;text-decoration:none;padding:12px 20px;font-weight:bold;">Leave feedback →</a></p>` +
        `<p style="font-family:Arial,sans-serif;font-size:12px;line-height:1.6;color:#8a8a8a;margin-top:24px;">Sent by ${business}. Reply to this email to reach them.</p></div>`,
      text:
        `Welcome back!\n\n` +
        `Now that ${input.tripTitle || "your trip"} is behind you, ${input.from} would appreciate a minute of your time — not about how the trip itself went, just how the planning and the information along the way held up.\n\n${input.url}\n\n` +
        `Sent by ${input.from}. Reply to this email to reach them.`,
    },
    input.to,
    "rating request",
  );
}


// The receipt contains the confirmed itinerary and payment total, never card
// details, passport numbers or dates of birth.
export async function sendFlightBookingConfirmation(to: string, receipt: {
  reference: string; orderId: string; total: string; itinerary: string[]; names: string[]; manageUrl?: string;
}) {
  const lines = [
    "Your flight booking is confirmed.",
    "Booking reference: " + receipt.reference,
    "Order reference: " + receipt.orderId,
    "Travelers: " + receipt.names.join(", "),
    ...receipt.itinerary,
    "Total paid: " + receipt.total,
    "Airline fare rules and conditions of carriage apply. Your details are processed by Duffel and the airline.",
    "Use your airline booking reference and surname to manage the reservation or check in.",
    ...(receipt.manageUrl ? ["Manage my booking: " + receipt.manageUrl] : []),
    "For changes, refunds or booking support: contact@whitegloveitineraries.com",
  ];
  return postResend({to, reply_to: "contact@whitegloveitineraries.com", subject: "Flight confirmation " + receipt.reference, text: lines.join("\n"), html: '<div lang="en" style="font:16px Arial,sans-serif">' + lines.map(line => "<p>" + escapeHtml(line) + "</p>").join("") + "</div>"}, to, "flight-confirmation", true, "flight-confirmation/" + receipt.orderId);
}


export async function sendPendingFlightAlert(offerId: string, requestId: string | undefined, customerEmail: string) {
  const to = contactInbox("itineraries");
  const lines = ["A flight booking needs manual reconciliation. Do not retry until Duffel confirms the result.", "Offer: " + offerId, "Duffel request: " + (requestId ?? "Not returned"), "Customer contact: " + customerEmail];
  return postResend({ to, subject: "Flight booking needs reconciliation", text: lines.join("\n"), html: lines.map(line => "<p>" + escapeHtml(line) + "</p>").join("") }, to, "flight-pending", true, "flight-pending/" + offerId);
}

export async function sendDuffelEventAlert(eventId: string, eventType: string, reference?: string) {
  const to = contactInbox("itineraries");
  const lines = [
    "Duffel reported a booking update. Open Duffel to review the current reservation and follow up with the traveler as needed.",
    "Event: " + eventType,
    "Event reference: " + eventId,
    ...(reference ? ["Duffel reference: " + reference] : []),
  ];
  return postResend({ to, subject: "Duffel booking update", text: lines.join("\n"), html: lines.map(line => "<p>" + escapeHtml(line) + "</p>").join("") }, to, "duffel-booking-update", true, "duffel-event/" + eventId);
}

export function sendTripNoticeEmail(to: string, subject: string, text: string, idempotencyKey: string): Promise<SendResult> {
  const safe = escapeHtml(text);
  return postResend({
    to,
    subject: subject + " | White Glove Itineraries",
    html: `<p style="white-space:pre-wrap">${safe}</p><p><a href="https://www.whitegloveitineraries.com/itinerary">Open your itinerary</a></p>`,
    text: text + "\n\nOpen your itinerary: https://www.whitegloveitineraries.com/itinerary",
  }, to, "trip notice", false, idempotencyKey);
}

export function sendBookingReminderEmail(
  reminder: { id: string; kind: string; to: string; details: string },
  shareId: string,
): Promise<SendResult> {
  const title = reminder.kind;
  const url = `https://www.whitegloveitineraries.com/f/${encodeURIComponent(shareId)}`;
  return postResend({
    to: reminder.to,
    subject: `${title} | White Glove Itineraries`,
    html: `<h1>${escapeHtml(title)}</h1><p style="white-space:pre-wrap">${escapeHtml(reminder.details)}</p><p><a href="${url}">Open your flight itinerary</a></p>`,
    text: `${title}\n\n${reminder.details}\n\nOpen your flight itinerary: ${url}`,
  }, reminder.to, "booking reminder", true, `booking-reminder/${reminder.id}`);
}

/**
 * A contact-support message (POST /api/support) to the Itineraries contact
 * inbox, the photo attached when there is one. The base64 is the one the
 * sender posted, so nothing is re-encoded. Never throws; a failure is in
 * white-glove:email-log (postResend) and the message is still in the admin.
 */
export async function sendSupportMessage(msg: {
  id: string;
  type: string;
  message: string;
  locale: string;
  via: string;
  account?: string;
  travelerName?: string;
  diagnostics: { appVersion: string; versionCode: number | null; deviceModel: string; osVersion: string } | null;
  photoBase64?: string;
}): Promise<boolean> {
  const { html, text } = table([
    ["Type", msg.type],
    ["Message", msg.message],
    ["From", msg.account || msg.travelerName || "Not signed in"],
    ["Sent from", msg.via === "app" ? "the app" : "the website"],
    ["Language", msg.locale],
    ["App version", msg.diagnostics ? `${msg.diagnostics.appVersion}${msg.diagnostics.versionCode !== null ? ` (${msg.diagnostics.versionCode})` : ""}` : undefined],
    ["Device", msg.diagnostics?.deviceModel],
    ["OS", msg.diagnostics?.osVersion],
    ["Photo", msg.photoBase64 ? "Attached" : undefined],
    ["Reference", msg.id],
  ]);
  const to = contactInbox("itineraries");
  const result = await postResend(
    {
      to,
      ...(msg.account && msg.account.includes("@") ? { reply_to: msg.account } : {}),
      subject: `Support (${msg.type}): ${msg.message.replace(/\s+/g, " ").slice(0, 60)}`,
      html: `<h2 style="font-family:Georgia,serif;color:#1F2E5C;">Contact support</h2>${html}`,
      text,
      ...(msg.photoBase64 ? { attachments: [{ filename: "photo.jpg", content: msg.photoBase64 }] } : {}),
    },
    to,
    "support message",
    false,
    `support-${msg.id}`,
  );
  return result.ok;
}

/**
 * "Time to leave" reminder (lib/time-to-leave.ts). The idempotency key is the
 * reminder's own record key, so Resend delivers it at most once even if a run
 * is retried after Resend accepted it.
 */
export async function sendTimeToLeaveEmail(
  to: string,
  mail: { subject: string; html: string; text: string },
  idempotencyKey: string,
  unsubscribeUrl?: string,
): Promise<boolean> {
  const result = await postResend(
    {
      to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      ...(unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
    },
    to,
    "time to leave",
    true,
    idempotencyKey.slice(0, 250),
  );
  return result.ok;
}
