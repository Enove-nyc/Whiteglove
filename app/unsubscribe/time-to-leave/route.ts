import { optOutOfLeaveEmails, readLeaveUnsubscribeToken } from "@/lib/time-to-leave-unsubscribe";

/**
 * Unsubscribe from time-to-leave emails (PR #570 N1). The signed token in the
 * link names the address, so no sign-in is needed.
 * GET (the link in the email) turns them off and shows a confirmation page.
 * POST (RFC 8058 one-click, from the List-Unsubscribe-Post header) turns them
 * off and answers 200.
 */

type Lang = "en" | "es" | "he";

const COPY: Record<Lang, { title: string; done: string; invalid: string; failed: string; home: string }> = {
  en: {
    title: "Time-to-leave emails",
    done: "You will no longer get time-to-leave emails at this address.",
    invalid: "This unsubscribe link is not valid. Please use the link in the email.",
    failed: "We could not save your choice right now. Please try the link again later.",
    home: "Go to White Glove Itineraries",
  },
  es: {
    title: "Correos de hora de salida",
    done: "Ya no recibirás correos de hora de salida en esta dirección.",
    invalid: "Este enlace para cancelar la suscripción no es válido. Usa el enlace del correo.",
    failed: "No pudimos guardar tu elección en este momento. Intenta abrir el enlace más tarde.",
    home: "Ir a White Glove Itineraries",
  },
  he: {
    title: "הודעות על זמן היציאה",
    done: "לא יישלחו יותר הודעות על זמן היציאה לכתובת הזו.",
    invalid: "הקישור להסרה אינו תקין. יש להשתמש בקישור שבהודעה.",
    failed: "לא הצלחנו לשמור את הבחירה כרגע. כדאי לנסות את הקישור שוב מאוחר יותר.",
    home: "לאתר White Glove Itineraries",
  },
};

function langOf(url: URL): Lang {
  const lang = url.searchParams.get("lang");
  return lang === "es" || lang === "he" ? lang : "en";
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function page(lang: Lang, message: string, status: number): Response {
  const t = COPY[lang];
  const rtl = lang === "he";
  const html = `<!DOCTYPE html><html dir="${rtl ? "rtl" : "ltr"}" lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(t.title)}</title></head>` +
    `<body dir="${rtl ? "rtl" : "ltr"}" style="margin:0;font-family:Arial,sans-serif;background:#f7f5f0;color:#1F2E5C;">` +
    `<main dir="${rtl ? "rtl" : "ltr"}" style="max-width:520px;margin:48px auto;padding:28px;background:#fff;border-radius:12px;text-align:${rtl ? "right" : "left"};">` +
    `<h1 style="font-family:Georgia,serif;font-size:24px;margin:0 0 12px;">${esc(t.title)}</h1><p style="font-size:16px;line-height:1.5;margin:0 0 20px;">${esc(message)}</p>` +
    `<a href="/" style="color:#1F2E5C;">${esc(t.home).replace("White Glove Itineraries", `<span dir="ltr" style="unicode-bidi:isolate;">White Glove Itineraries</span>`)}</a></main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

async function handle(request: Request, wantsPage: boolean): Promise<Response> {
  const url = new URL(request.url);
  const lang = langOf(url);
  const email = readLeaveUnsubscribeToken(url.searchParams.get("token"));
  if (!email) return wantsPage ? page(lang, COPY[lang].invalid, 400) : new Response("invalid token", { status: 400 });
  const ok = await optOutOfLeaveEmails(email).catch(() => false);
  if (!ok) return wantsPage ? page(lang, COPY[lang].failed, 503) : new Response("not saved", { status: 503 });
  return wantsPage ? page(lang, COPY[lang].done, 200) : new Response(null, { status: 200 });
}

export async function GET(request: Request) {
  return handle(request, true);
}

export async function POST(request: Request) {
  return handle(request, false);
}
