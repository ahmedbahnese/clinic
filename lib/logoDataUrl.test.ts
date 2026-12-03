import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BSCH_LOGO_PATH,
  isDataUrl,
  isLogoImageSrc,
  blobToDataUrl,
  fetchLogoDataUrl,
  getBschLogoDataUrl,
  resetBschLogoDataUrlCache,
  swapImagesToLogoDataUrl,
  restoreLogoImages,
  awaitSwappedImagesDecoded,
  type SwappableImage,
} from './logoDataUrl.ts';

// BSCH logo as a data URL (Ahmed 2026-12-04, real iPhone): the roster
// logo and the receipt logo both vanished on WebKit while showing in
// Chromium — Safari skips images in display:none subtrees and
// html-to-image silently drops a next/image optimizer URL it cannot
// re-fetch. A pre-fetched data URL needs no fetch at all, so neither
// failure mode can drop the logo. These tests pin the helper; the
// capture wiring is pinned in printRoster.test.ts (roster) and
// receiptPdfPrint.test.ts (receipt), and the logo's visibility is
// verified in the mock renders.

const DATA_URL = 'data:image/jpeg;base64,AAA';

function fakeImage(attrs: Record<string, string | null> = {}): SwappableImage & {
  attrs: Record<string, string | null>;
  decoded: boolean;
} {
  const store: Record<string, string | null> = { ...attrs };
  return {
    attrs: store,
    decoded: false,
    getAttribute(name: string) {
      return store[name] ?? null;
    },
    setAttribute(name: string, value: string) {
      store[name] = value;
    },
    removeAttribute(name: string) {
      delete store[name];
    },
    async decode() {
      this.decoded = true;
    },
  };
}

function fakeRoot(images: SwappableImage[]) {
  return { querySelectorAll: () => images };
}

test('LogoDataUrl 1: blobToDataUrl round-trips bytes with the blob mime type', async () => {
  const bytes = new TextEncoder().encode('hello-logo');
  const dataUrl = await blobToDataUrl(new Blob([bytes], { type: 'image/jpeg' }));
  assert.ok(dataUrl.startsWith('data:image/jpeg;base64,'), 'must be a jpeg data URL');
  assert.equal(
    Buffer.from(dataUrl.split(',')[1], 'base64').toString('utf8'),
    'hello-logo',
    'the base64 payload must decode back to the original bytes',
  );
  const noMime = await blobToDataUrl(new Blob([bytes]));
  assert.ok(noMime.startsWith('data:image/jpeg;base64,'), 'an untyped blob defaults to image/jpeg');
});

test('LogoDataUrl 2: isDataUrl / isLogoImageSrc classify every src form', () => {
  assert.equal(isDataUrl('data:image/jpeg;base64,AAA'), true, 'jpeg data URL');
  assert.equal(isDataUrl('data:image/png;base64,AAA'), true, 'png data URL');
  assert.equal(isDataUrl('/bsch-logo.jpg'), false, 'plain file URL is not a data URL');
  assert.equal(isDataUrl(null), false, 'null is not a data URL');
  assert.equal(isLogoImageSrc('/bsch-logo.jpg'), true, 'plain logo file is a logo src');
  assert.equal(
    isLogoImageSrc('/_next/image?url=%2Fbsch-logo.jpg&w=128&q=75'),
    true,
    'next/image optimizer URL for the logo is a logo src',
  );
  assert.equal(isLogoImageSrc('data:image/jpeg;base64,AAA'), false, 'a data URL is already fixed — never swapped');
  assert.equal(isLogoImageSrc('/logo-main.png'), false, 'the full lockup is not the roster/receipt logo');
  assert.equal(isLogoImageSrc('/other.png'), false, 'an unrelated image is never touched');
  assert.equal(isLogoImageSrc(null), false, 'a missing src is not a logo src');
});

test('LogoDataUrl 3: getBschLogoDataUrl fetches once and caches per page load', async () => {
  const originalFetch = globalThis.fetch;
  try {
    resetBschLogoDataUrlCache();
    let calls = 0;
    const bytes = new TextEncoder().encode('fake-jpeg-bytes');
    // @ts-expect-error minimal fetch stub for the test.
    globalThis.fetch = async (url: string, init?: unknown) => {
      calls += 1;
      assert.equal(url, BSCH_LOGO_PATH, 'must fetch the same-origin logo file');
      assert.equal((init as { cache?: string }).cache, 'force-cache', 'the logo is static — cache it');
      return { ok: true, status: 200, blob: async () => new Blob([bytes], { type: 'image/jpeg' }) };
    };
    const first = await getBschLogoDataUrl();
    const second = await getBschLogoDataUrl();
    assert.equal(calls, 1, 'the second call must reuse the cached promise, not re-fetch');
    assert.ok(first && first.startsWith('data:image/jpeg;base64,'), 'must return the logo as a data URL');
    assert.equal(first, second, 'both calls resolve to the same data URL');
    assert.equal(
      Buffer.from(first.split(',')[1], 'base64').toString('utf8'),
      'fake-jpeg-bytes',
      'the data URL must carry the fetched bytes',
    );
  } finally {
    globalThis.fetch = originalFetch;
    resetBschLogoDataUrlCache();
  }
});

test('LogoDataUrl 4: a failed fetch returns null and does not pin the failure', async () => {
  const originalFetch = globalThis.fetch;
  try {
    resetBschLogoDataUrlCache();
    // @ts-expect-error minimal fetch stub for the test.
    globalThis.fetch = async () => ({ ok: false, status: 404, blob: async () => new Blob([]) });
    assert.equal(await getBschLogoDataUrl(), null, 'a 404 must resolve to null, not throw');
    // The failure clears the cache, so a later call retries instead of
    // pinning null for the rest of the page load.
    let calls = 0;
    // @ts-expect-error minimal fetch stub for the test.
    globalThis.fetch = async () => {
      calls += 1;
      return { ok: true, status: 200, blob: async () => new Blob(['x'], { type: 'image/jpeg' }) };
    };
    const retried = await getBschLogoDataUrl();
    assert.equal(calls, 1, 'the retry must actually re-fetch');
    assert.ok(retried && retried.startsWith('data:image/jpeg;base64,'), 'the retry must succeed');
    // fetchLogoDataUrl itself throws, so callers that need the error see it.
    resetBschLogoDataUrlCache();
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    await assert.rejects(() => fetchLogoDataUrl(), /network down/, 'fetchLogoDataUrl throws on a network error');
    assert.equal(await getBschLogoDataUrl(), null, 'the cached wrapper still resolves to null on error');
  } finally {
    globalThis.fetch = originalFetch;
    resetBschLogoDataUrlCache();
  }
});

test('LogoDataUrl 5: swap replaces logo srcs (plain + optimizer) and restores them', () => {
  const plain = fakeImage({ src: '/bsch-logo.jpg', srcset: '/bsch-logo.jpg 1x' });
  const optimizer = fakeImage({
    src: '/_next/image?url=%2Fbsch-logo.jpg&w=128&q=75',
    srcset: '/_next/image?url=%2Fbsch-logo.jpg&w=128&q=75 1x, /_next/image?url=%2Fbsch-logo.jpg&w=256&q=75 2x',
  });
  const alreadyFixed = fakeImage({ src: DATA_URL });
  const other = fakeImage({ src: '/other.png' });
  const records = swapImagesToLogoDataUrl(fakeRoot([plain, optimizer, alreadyFixed, other]), DATA_URL);

  assert.equal(records.length, 2, 'only the two logo images are swapped');
  assert.equal(plain.getAttribute('src'), DATA_URL, 'plain logo src becomes the data URL');
  assert.equal(optimizer.getAttribute('src'), DATA_URL, 'optimizer src becomes the data URL');
  assert.equal(plain.getAttribute('srcset'), null, 'srcset is dropped so nothing can pick an optimizer URL');
  assert.equal(optimizer.getAttribute('srcset'), null, 'optimizer srcset is dropped too');
  assert.equal(alreadyFixed.getAttribute('src'), DATA_URL, 'an already-fixed image is untouched');
  assert.equal(other.getAttribute('src'), '/other.png', 'an unrelated image is untouched');

  restoreLogoImages(records);
  assert.equal(plain.getAttribute('src'), '/bsch-logo.jpg', 'plain logo src is restored');
  assert.equal(plain.getAttribute('srcset'), '/bsch-logo.jpg 1x', 'plain logo srcset is restored');
  assert.equal(
    optimizer.getAttribute('src'),
    '/_next/image?url=%2Fbsch-logo.jpg&w=128&q=75',
    'optimizer src is restored',
  );
  assert.ok(
    (optimizer.getAttribute('srcset') || '').includes('w=256'),
    'optimizer srcset is restored',
  );
});

test('LogoDataUrl 6: decode wait resolves on decode and caps on a hanging decode', async () => {
  const ok = fakeImage({ src: '/bsch-logo.jpg' });
  const records = swapImagesToLogoDataUrl(fakeRoot([ok]), DATA_URL);
  await awaitSwappedImagesDecoded(records, 1000);
  assert.equal(ok.decoded, true, 'the swapped image must be decoded before capture');
  restoreLogoImages(records);

  const hanging: SwappableImage = {
    getAttribute: () => DATA_URL,
    setAttribute: () => {},
    removeAttribute: () => {},
    decode: () => new Promise(() => {}), // never resolves
  };
  const start = Date.now();
  await awaitSwappedImagesDecoded([{ img: hanging, src: '/bsch-logo.jpg', srcset: null }], 25);
  assert.ok(Date.now() - start < 1000, 'a hanging decode must be capped, never stall the capture');
  await awaitSwappedImagesDecoded([], 25);
});
