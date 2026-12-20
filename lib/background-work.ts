import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Work that runs after the answer (ring pushes, call-over pushes, chat
 * pushes). Inside Next, Next's after() hands it to the request's waitUntil.
 * The Worker also answers the call and chat routes itself, before Next
 * (lib/light-trip-api.ts); there it runs the handler inside
 * runWithBackground(), and the work goes to that request's ctx.waitUntil.
 */
const store = new AsyncLocalStorage<(promise: Promise<unknown>) => void>();

export function runWithBackground<T>(waitUntil: (promise: Promise<unknown>) => void, run: () => Promise<T>): Promise<T> {
  return store.run(waitUntil, run);
}

/** The Worker's waitUntil for this request, or null inside Next. */
export function backgroundWaitUntil(): ((promise: Promise<unknown>) => void) | null {
  return store.getStore() ?? null;
}
