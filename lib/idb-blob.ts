/**
 * Blobs, stored in IndexedDB in a form every browser accepts.
 *
 * WebKit (Safari, every iPhone browser, and iOS web views) refuses to store a
 * Blob in IndexedDB in some storage modes: Private Browsing, ephemeral web view
 * data stores, and the automated WebKit used for testing. The put fails with
 * "UnknownError: Error preparing Blob/File data to be stored in object store",
 * the transaction errors, and the wallet then reports "This device could not
 * save the file." (BUG-026). An ArrayBuffer stores everywhere, including those
 * modes, so documents are written as their bytes plus their MIME type and are
 * turned back into a Blob on read.
 *
 * Reading still accepts a plain Blob, so documents saved by earlier releases on
 * browsers that did accept Blobs keep opening without a migration.
 */

export type StoredBytes = { wgBytes: 1; type: string; bytes: ArrayBuffer };

/** Read a Blob's bytes. `Blob.arrayBuffer()` is missing on Safari before 14. */
export async function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") return blob.arrayBuffer();
  return new Response(blob).arrayBuffer();
}

export async function toStoredBytes(blob: Blob): Promise<StoredBytes> {
  return { wgBytes: 1, type: blob.type || "application/octet-stream", bytes: await blobBytes(blob) };
}

export function isStoredBytes(value: unknown): value is StoredBytes {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as StoredBytes).wgBytes === 1 &&
      (value as StoredBytes).bytes instanceof ArrayBuffer,
  );
}

/** A Blob back from whatever was stored: new-style bytes or a legacy Blob. */
export function fromStored(value: unknown): Blob | null {
  if (isStoredBytes(value)) return new Blob([value.bytes], { type: value.type });
  if (typeof Blob !== "undefined" && value instanceof Blob) return value;
  return null;
}
