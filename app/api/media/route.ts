import { NextRequest, NextResponse } from "next/server";
import { mayReadScopedMedia } from "@/lib/chat-media-access";
import { getMediaFile } from "@/lib/media";

export const dynamic = "force-dynamic";

const PRIVATE = "private, no-store";

function refuse(status: 400 | 401 | 403 | 404, error: string) {
  return NextResponse.json({ error }, { status, headers: { "cache-control": PRIVATE, vary: "Authorization, Cookie" } });
}

// Serves stored media by id.
//
// PUBLIC FILES (adverts, email pictures, profile photos, and chat files
// stored before 2.0.3) are served to anyone with the id, cached hard — the id
// is minted from the platform CSPRNG, unguessable by construction.
//
// CHAT FILES stored since 2.0.3 carry their conversation (MediaScope) and are
// served only to a member of it: ?share=<the trip's share id> plus the
// account cookie, the app's Bearer token or a personal-code door cookie
// (lib/chat-media-access.ts). 401 nothing identifies the caller · 403 not a
// member · 404 gone. Always Cache-Control: private, no-store, so no browser,
// edge or OpenNext cache keeps a copy (and lib/edge-page-cache.ts never
// stores anything under /api/ in the first place).
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return refuse(400, "Missing id.");
  const media = await getMediaFile(id);
  if (!media) return refuse(404, "Not found.");
  if (media.scope) {
    const verdict = await mayReadScopedMedia(request, media.scope, request.nextUrl.searchParams.get("share"));
    if (verdict === 401) return refuse(401, "Sign in again.");
    if (verdict === 403) return refuse(403, "This isn't available to you.");
  }
  const buffer = media.bytes;
  const contentType = media.contentType || "application/octet-stream";
  // Public media is immutable per id, so it can be cached hard; chat media never.
  const cacheControl = media.scope ? PRIVATE : "public, max-age=31536000, immutable";

  // Byte-range support. iOS Safari will not play a <video>/<audio> element
  // unless the server answers a Range request with 206 and a Content-Range;
  // seeking anywhere needs it too. Advertising Accept-Ranges lets the browser
  // ask. A picture or a PDF never sends a Range, so it just gets the 200 below.
  const range = request.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (match && (match[1] !== "" || match[2] !== "")) {
    const total = buffer.length;
    // "bytes=start-" (open end) and "bytes=-suffix" (last N bytes) are both valid.
    const start = match[1] === "" ? total - Number(match[2]) : Number(match[1]);
    let end = match[1] === "" ? total - 1 : match[2] === "" ? total - 1 : Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start < 0 || start >= total) {
      // Unsatisfiable — tell the client the real size so it can retry.
      return new NextResponse(null, {
        status: 416,
        headers: { "content-range": `bytes */${total}`, "accept-ranges": "bytes", "cache-control": cacheControl },
      });
    }
    if (end >= total) end = total - 1;
    const slice = buffer.subarray(start, end + 1);
    return new NextResponse(slice as Uint8Array<ArrayBuffer>, {
      status: 206,
      headers: {
        "content-type": contentType,
        "content-range": `bytes ${start}-${end}/${total}`,
        "content-length": String(slice.length),
        "accept-ranges": "bytes",
        "cache-control": cacheControl,
        // Serve exactly the stored type, never a browser's guess — so a file
        // whose type ever slipped past upload cannot be sniffed into HTML and
        // run on this origin. Shown inline (chat photos, PDFs), not downloaded.
        "x-content-type-options": "nosniff",
        "content-disposition": "inline",
        ...(media.scope ? { vary: "Authorization, Cookie" } : {}),
      },
    });
  }

  return new NextResponse(buffer as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": contentType,
      "content-length": String(buffer.length),
      "accept-ranges": "bytes",
      "cache-control": cacheControl,
      // See above: pin the stored type and refuse content sniffing.
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      ...(media.scope ? { vary: "Authorization, Cookie" } : {}),
    },
  });
}
