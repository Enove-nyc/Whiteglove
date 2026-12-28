import { accountCookieName, accountKey, dataKey, readSessionEmail, redisPipeline } from "@/lib/account-core";
import { cookieReader } from "@/lib/light-trip-api";
import { identityKey } from "@/lib/identity";
import { ownerEmail } from "@/lib/admin-roles";
import { planOf } from "@/lib/account-plans";
import { mayUseTripTemplates } from "@/lib/account-limits";

/**
 * Signed-in GET /api/account/templates, answered by the Worker without starting Next.
 *
 * WHY. The Next route imports lib/account-store.ts, and a cold isolate that
 * starts Next spends hundreds of milliseconds of CPU. Workers Observability
 * recorded this GET at 616 ms CPU with outcome exceededCpu. This handler
 * returns the same JSON as app/api/account/templates/route.ts GET.
 *
 * POST stays on the Next route.
 */

type SavedTemplate = { id: string; name: string; itinerary: unknown; createdAt: string };
type AccountRecordLite = { plan?: string; agencyId?: string };
type AccountDataLite = { templates?: SavedTemplate[] };

function parse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

function templatesOf(raw: string | null | undefined): SavedTemplate[] {
  const parsed = parse<unknown>(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((t): t is SavedTemplate => Boolean(t && typeof t === "object" && (t as SavedTemplate).id));
}

export async function serveAccountTemplatesGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const sessionEmail = readSessionEmail(cookies.get(accountCookieName())?.value);
  if (!sessionEmail) return Response.json({ error: "Please log in first." }, { status: 401 });
  const email = sessionEmail.trim().toLowerCase();
  const loaded = await redisPipeline<string | null>([
    ["GET", accountKey(email)],
    ["GET", dataKey(email)],
  ]);
  const record = parse<AccountRecordLite>(loaded?.[0] ?? null);
  if (!record) return Response.json({ error: "Please log in first." }, { status: 401 });

  const owner = ownerEmail();
  const plan = owner && identityKey(email) === identityKey(owner) ? "pro" : planOf(record);
  if (!mayUseTripTemplates(plan)) return Response.json({ templates: [] });

  const agencyId = typeof record.agencyId === "string" && record.agencyId ? record.agencyId : "";
  const templateKey = agencyId
    ? "white-glove:trip-templates:agency:" + agencyId
    : "white-glove:trip-templates:" + identityKey(email);
  const stored = await redisPipeline<string | null>([["GET", templateKey]]);
  let templates = templatesOf(stored?.[0] ?? null);
  if (!templates.length) {
    const data = parse<AccountDataLite>(loaded?.[1] ?? null);
    const legacy = data?.templates?.filter((t) => t && t.id) ?? [];
    if (legacy.length) {
      const { writeTemplatesStore } = await import("@/lib/trip-templates-store");
      await writeTemplatesStore(email, legacy as never);
    }
    templates = legacy;
  }
  templates = templates.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json({ templates });
}
