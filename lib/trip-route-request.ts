/**
 * The request shape the trip app's call, chat, packing and who handlers read.
 *
 * WHY (CPU, free plan 10 ms). These handlers are also run by the Worker before
 * Next (lib/light-trip-api.ts). Importing next/server there pulled Next's
 * server request/response classes into the light path. A plain Request with
 * the two things NextRequest adds (`cookies`, read from the Cookie header, and
 * `nextUrl`) is all they use, and Response.json answers exactly what
 * NextResponse.json answered. Next's own route calls pass a NextRequest, which
 * fits this shape.
 */
export type TripRouteRequest = Request & {
  cookies: { get(name: string): { value: string } | undefined; has?(name: string): boolean };
  nextUrl: URL;
};
