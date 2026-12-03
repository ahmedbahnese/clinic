/**
 * BSCH logo as a DATA URL — the WebKit-proof way to get the logo into
 * captures and print documents.
 *
 * WHY THIS EXISTS (2026-12-04, Ahmed's real iPhone)
 * -------------------------------------------------
 * The roster header logo and the receipt header logo both went missing on
 * Ahmed's iPhone even though the live chunk references /bsch-logo.jpg and
 * the file returns 200 — while the same outputs showed the logo in
 * Chromium. Two separate mechanisms drop it on WebKit:
 *
 * 1. The roster sheet is `hidden` on screen, and Safari does not reliably
 *    load images inside `display:none` subtrees — the `priority` + eager +
 *    `waitForSheetImages` fix (PR #31) only waits for a load event that
 *    may never fire. A data-URL `<img>` needs no network fetch at all, so
 *    there is nothing for the hidden subtree to skip.
 * 2. The receipt uses `next/image`, so the rendered `<img>` points at a
 *    Next.js optimizer URL (`/_next/image?url=%2Fbsch-logo.jpg&w=...`).
 *    html-to-image (v1.11.13) re-fetches every non-data: image URL while
 *    embedding it into its SVG foreignObject clone — and on fetch failure
 *    it SILENTLY replaces the src with an empty string
 *    (`o = i.imagePlaceholder || ""`, "Failed to fetch resource: ...").
 *    The DOM `<img>` is `complete` the whole time, so the `waitFor…Images`
 *    guards cannot see the failure. A data-URL src is never re-fetched:
 *    html-to-image skips it (`/^(data:)/`) and inlines it verbatim, and an
 *    SVG-as-image in WebKit may only contain self-contained resources
 *    anyway.
 *
 * The logo file is 19,633 B → ~26 KB base64: trivial to embed. The data
 * URL is fetched ONCE per page load and cached (same-origin
 * `/bsch-logo.jpg`, never a patient-data fetch). Every consumer falls back
 * to the plain `/bsch-logo.jpg` URL when the fetch fails, so a failed
 * fetch degrades to the old behaviour instead of breaking the output.
 * The data URL is used ONLY as an image src inside captures/print
 * documents — never as a download href (WebKit ignores `download` for
 * data: URLs; delivery still uses blob URLs / the share sheet).
 */

/** Same-origin path of the circular BSCH logo (public/bsch-logo.jpg). */
export const BSCH_LOGO_PATH = '/bsch-logo.jpg';

/** A data: URL that carries image bytes (jpeg/png/gif/webp). */
export function isDataUrl(src: string | null | undefined): boolean {
  return typeof src === 'string' && src.startsWith('data:image/');
}

/**
 * An `<img>` src that points at the BSCH logo through any of its forms:
 * the plain file (`/bsch-logo.jpg`) or a Next.js optimizer URL for it
 * (`/_next/image?url=%2Fbsch-logo.jpg&…`). A data URL is already the
 * fixed form and is never "a logo src to swap".
 */
export function isLogoImageSrc(src: string | null | undefined): boolean {
  if (!src || isDataUrl(src)) return false;
  return src.includes('bsch-logo') || src.includes('/_next/image');
}

/**
 * Blob → `data:<mime>;base64,…` via `arrayBuffer` + `btoa` (no FileReader,
 * so it runs in Node tests too). Chunked so a large buffer never blows
 * the argument-list limit.
 */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  const mime = blob.type || 'image/jpeg';
  return `data:${mime};base64,${btoa(binary)}`;
}

/** Fetches /bsch-logo.jpg once and returns it as a data URL. Throws on any failure. */
export async function fetchLogoDataUrl(): Promise<string> {
  const response = await fetch(BSCH_LOGO_PATH, { cache: 'force-cache' });
  if (!response.ok) {
    throw new Error(`تعذر تحميل شعار المستشفى (${response.status}).`);
  }
  const dataUrl = await blobToDataUrl(await response.blob());
  if (!isDataUrl(dataUrl)) {
    throw new Error('تعذر تحميل شعار المستشفى.');
  }
  return dataUrl;
}

let cachedLogoPromise: Promise<string | null> | null = null;

/**
 * The cached logo data URL, or `null` when it cannot be loaded (no fetch
 * available, non-2xx, bad bytes). The promise is cached per page load so
 * the 19 KB file is fetched once; a failure clears the cache so a later
 * call can retry instead of pinning the failure.
 */
export function getBschLogoDataUrl(): Promise<string | null> {
  if (!cachedLogoPromise) {
    cachedLogoPromise = (async () => {
      try {
        if (typeof fetch !== 'function') return null;
        return await fetchLogoDataUrl();
      } catch {
        cachedLogoPromise = null;
        return null;
      }
    })();
  }
  return cachedLogoPromise;
}

/** Test hook — drops the cached promise so the next call re-fetches. */
export function resetBschLogoDataUrlCache(): void {
  cachedLogoPromise = null;
}

/**
 * Minimal structural type for the swap helpers: a real HTMLImageElement
 * satisfies it, and so does a hand-rolled fake in Node tests.
 */
export interface SwappableImage {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  decode?: () => Promise<void>;
  complete?: boolean;
}

export interface ImageQueryable {
  querySelectorAll(selector: string): ArrayLike<SwappableImage>;
}

export interface LogoSwapRecord {
  img: SwappableImage;
  src: string | null;
  srcset: string | null;
}

/**
 * Swaps every logo `<img>` under `root` to the data URL and drops its
 * `srcset` (otherwise the browser / html-to-image may pick an optimizer
 * URL from the srcset instead). Returns the records needed to restore
 * the originals — pass them to `restoreLogoImages`, always in a `finally`.
 * Images that already carry a data URL, and non-logo images, are untouched.
 */
export function swapImagesToLogoDataUrl(
  root: ImageQueryable,
  dataUrl: string,
): LogoSwapRecord[] {
  const records: LogoSwapRecord[] = [];
  const images = Array.from(root.querySelectorAll('img'));
  for (const img of images) {
    const src = img.getAttribute('src');
    if (!isLogoImageSrc(src)) continue;
    records.push({ img, src, srcset: img.getAttribute('srcset') });
    img.setAttribute('src', dataUrl);
    img.removeAttribute('srcset');
  }
  return records;
}

/** Restores the original `src` / `srcset` of every swapped image. */
export function restoreLogoImages(records: LogoSwapRecord[]): void {
  for (const { img, src, srcset } of records) {
    if (src === null) img.removeAttribute('src');
    else img.setAttribute('src', src);
    if (srcset === null) img.removeAttribute('srcset');
    else img.setAttribute('srcset', srcset);
  }
}

/**
 * Waits until the swapped logo images have decoded (or the cap expires).
 * Best-effort: a data-URL image decodes without network, but a hanging
 * decode must never stall a capture — the capture proceeds either way.
 */
export async function awaitSwappedImagesDecoded(
  records: LogoSwapRecord[],
  timeoutMs = 3000,
): Promise<void> {
  if (records.length === 0) return;
  const decodes = records.map(async ({ img }) => {
    try {
      if (typeof img.decode === 'function') await img.decode();
    } catch {
      // A failed decode still counts as "done" — capture proceeds.
    }
  });
  await Promise.race([
    Promise.allSettled(decodes),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}
