#!/usr/bin/env python3
"""Generate the iOS home-screen icon (apple-touch-icon) for the BSCH Clinics PWA.

Usage: python3 scripts/generate_apple_touch_icon.py [--source <path>]
Requires: Pillow (python3 -m pip install Pillow)

Source: the full hospital logo as sent by Ahmed himself on 2026-12-03
23:23 EET — ~/workspace/user/media_library/image/4CCB2E33-D008-4362-8C39-6D366A0D087F.png
(1254x1254 RGB: eagle + children + hands + heart + Arabic
«مستشفى الأطفال التخصصي بالبحيرة» + English «Beheira Specialized
Children's Hospital» + tagline «صحة .. أمل .. مستقبل أفضل لأطفالنا»).
It is NOT the same file as public/logo-main.png (a 330x330 low-res
version of the same artwork — different hash).

Contract (Ahmed's explicit instruction, 2026-12-03 23:25 EET):
«من غير بلاطة خضرا ولا حاجه هي الصورة فقط» — the icon is JUST the
image itself, nothing added. No green/teal tile, no white rounded card,
no added background, border or tile of any kind. The previous icon
(PR #26) was an emblem-only crop on a brand-teal tile with a white card;
Ahmed rejected it («عاوز الصورة دي هي اللي تظهر زي الاول كشكل
التطبيق») and asked for the full logo as the app icon, like before.
So this script does exactly one thing: resize Ahmed's image to
512x512 with Lanczos and save it as RGB. The image's own light
background stays exactly as it is.

iOS applies its own squircle mask when the icon is shown on the home
screen: the corners of the artwork (light sky / white clouds) are
clipped a little, while the eagle (top centre) and the tagline (bottom
centre) sit away from the corners and survive. No padding is added —
Ahmed wants the image itself.

Output: public/pwa/apple-touch-icon.png (512x512). It is declared in
app/layout.tsx and app/page.tsx generateMetadata() with sizes 512x512.
The PNG is binary: it cannot be pushed with the text-only GitHub
connector, so after running this script upload it via the GitHub web UI,
like the splash PNGs and the previous icon.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]

# Ahmed's full logo, as sent by him (see module docstring). Keep this
# path in sync with the report; --source overrides it for re-runs.
SOURCE_IMAGE = Path(
    '/home/hatch/workspace/user/media_library/image'
    '/4CCB2E33-D008-4362-8C39-6D366A0D087F.png'
)

ICON_SIZE = 512


def make_icon(source: Image.Image) -> Image.Image:
    """Resize the full logo to the icon size, nothing else.

    No crop (the emblem-only crop is exactly what Ahmed rejected), no
    tile, no card, no added background. The artwork is square already,
    so the resize is a plain aspect-preserving Lanczos downscale.
    """
    icon = source.convert('RGB').resize((ICON_SIZE, ICON_SIZE), Image.Resampling.LANCZOS)
    # RGB, no alpha: iOS renders transparent pixels as black.
    return icon


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=SOURCE_IMAGE,
                        help='Full hospital logo image (default: Ahmed\'s 1254x1254 file)')
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f'Artwork file not found: {args.source}')

    source = Image.open(args.source)
    icon = make_icon(source)
    out = ROOT / 'public' / 'pwa' / 'apple-touch-icon.png'
    icon.save(out, optimize=True)
    print(f'{out.relative_to(ROOT)}  {icon.size[0]}x{icon.size[1]}  mode={icon.mode}  {out.stat().st_size // 1024} KB')
    print('Review the icon at home-screen size before committing; upload the PNG via the GitHub web UI.')


if __name__ == '__main__':
    main()
