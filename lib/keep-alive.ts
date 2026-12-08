import { getCloudflareContext } from "@opennextjs/cloudflare";

/**
 * Keep background work alive after the response has gone out.
 *
 * A CLOUDFLARE WORKER CANCELS WHAT IT WAS NOT TOLD TO KEEP. Once a request's
 * response is sent, a promise that is neither awaited nor handed to
 * ctx.waitUntil can be dropped. `void sendContactMessage(...).catch(() => {})`
 * reads as "send it in the background", and on the old hosts it was; on the
 * Worker the send was cancelled before Resend ever got the POST, so
 * contact-form notifications stopped arriving after the Cloudflare move.
 *
 * ON THE WORKER: the work is started now and registered with ctx.waitUntil,
 * which keeps the invocation alive until it settles without holding back the
 * response. The visitor does not wait on an email service.
 *
 * OUTSIDE A WORKER (tests, `next dev` without OpenNext): there is no execution
 * context to register with, so the work is awaited. It still cannot fail the
 * request, because a rejection is swallowed here.
 *
 * The work itself should record its own outcome (lib/email writes every send
 * to white-glove:email-log); this only guarantees it gets the chance to run.
 */
type WaitUntilContext = { waitUntil?: (promise: Promise<unknown>) => void };

function workerWaitUntil(): ((promise: Promise<unknown>) => void) | null {
  try {
    const ctx = getCloudflareContext().ctx as WaitUntilContext | undefined;
    if (ctx && typeof ctx.waitUntil === "function") return ctx.waitUntil.bind(ctx);
  } catch {
    // Not inside a Worker invocation.
  }
  return null;
}

export async function keepAlive(work: Promise<unknown> | (() => Promise<unknown>)): Promise<void> {
  let started: Promise<unknown>;
  try {
    started = Promise.resolve(typeof work === "function" ? work() : work);
  } catch (error) {
    started = Promise.reject(error);
  }
  const guarded = started.catch((error) => {
    console.error("[keep-alive] background work failed:", error);
  });

  const waitUntil = workerWaitUntil();
  if (waitUntil) {
    try {
      waitUntil(guarded);
      return;
    } catch {
      // The context refused it; fall through and wait for the work instead.
    }
  }
  await guarded;
}
