/**
 * Content-addressed derivative naming — the image-processing cache.
 *
 * The trick is that the cache key and the published filename are the SAME
 * string. A derivative is named for a hash of everything that determines its
 * bytes:
 *
 *     original content + max dimension + quality + format + encoder version
 *
 * So "is this already processed?" is just "does that file exist?" — no cache
 * index to keep in sync, and nothing to invalidate. Change the policy and
 * the names change, so the new derivatives are simply absent and get built;
 * change it back and the old ones are hits again.
 *
 * It also makes the output immutable, which is what allows a one-year cache
 * header and makes serving from external storage safe: an old deploy keeps
 * referencing files that still exist.
 *
 * The encoder version is part of the key on purpose — upgrading sharp can
 * change the bytes it produces, and silently serving a mix of old and new
 * encodings is worse than reprocessing.
 *
 * Isomorphic: uses Web Crypto, so it runs in Bun, in a Worker, and in the
 * browser editor, all producing identical names.
 */

export interface DerivativeParams {
  maxDimension: number;
  quality: number;
  /** Output extension without the dot: "webp", "jpg", "png". */
  format: string;
  /** Encoder identity, e.g. "sharp@0.35.3". */
  encoder: string;
}

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/** SHA-256 of arbitrary bytes, hex. Stable across platforms and runs. */
export async function hashBytes(bytes: Uint8Array): Promise<string> {
  // Copy into a fresh buffer: subtle.digest rejects views over SharedArrayBuffer.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return hex(await crypto.subtle.digest("SHA-256", copy));
}

/**
 * Short, stable id for one (source, settings) pair. Truncated to 8 hex
 * characters: 4 billion values is ample for a site's asset set, and long
 * names hurt readability in content more than collisions threaten it here.
 */
export async function derivativeKey(
  sourceHash: string,
  params: DerivativeParams,
): Promise<string> {
  const material = [
    sourceHash,
    params.maxDimension,
    params.quality,
    params.format,
    params.encoder,
  ].join("|");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(material),
  );
  return hex(digest).slice(0, 8);
}

/**
 * Published name for a derivative: `2025/07/flyer.a1b2c3d4.webp`.
 *
 * The original stem is kept so a human can still recognise the file, and any
 * existing hash suffix is replaced rather than appended, so re-deriving an
 * already-derived name does not accumulate segments.
 */
export function derivativeName(
  originalPath: string,
  key: string,
  format: string,
): string {
  const slash = originalPath.lastIndexOf("/");
  const dir = slash === -1 ? "" : originalPath.slice(0, slash + 1);
  const file = originalPath.slice(slash + 1);

  const stem = file.replace(/\.[^.]+$/, "").replace(/\.[0-9a-f]{8}$/, "");

  return `${dir}${stem}.${key}.${format}`;
}

/** True if a name already carries a derivative key. */
export function isDerivativeName(path: string): boolean {
  return /\.[0-9a-f]{8}\.[^.]+$/.test(path);
}
