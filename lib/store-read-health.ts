/**
 * Per-request note that a configured store read failed.
 *
 * Travel Essentials and the partner links it needs fall back to defaults when
 * the store errors, and those defaults hide the block. A page rendered that
 * way must not be kept and reused. The note is request-local.
 */
import { AsyncLocalStorage } from "node:async_hooks";

type Note = { failed: boolean };
const health = new AsyncLocalStorage<Note>();

export function noteStoreReadFailure(): void {
  const note = health.getStore();
  if (note) note.failed = true;
}

export function storeReadFailed(): boolean {
  return health.getStore()?.failed === true;
}

export function withStoreReadHealth<T>(run: () => Promise<T>): Promise<T> {
  return health.run({ failed: false }, run);
}
