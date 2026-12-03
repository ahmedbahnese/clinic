#!/usr/bin/env python3
"""Generate the iOS home-screen icon (apple-touch-icon) for the BSCH Clinics PWA.

Usage: python3 scripts/generate_apple_touch_icon.py [--source public/pwa/icon-512.png]
Requires: Pillow (python3 -m pip install Pillow)

Why a dedicated icon: iOS Safari's Share -> Add to Home Screen ignores the
web manifest for the home-screen icon and uses `apple-touch-icon` instead.
The file that used to be declared there, /logo-main.png, is the full
rectangular lockup (emblem + Arabic text + English text + tagline) at
330x330 with no sizes attribute: at home-screen size (~180px) the text is
illegible, the artwork is edge-to-edge, and the grey shadow band at its
bottom edge looks broken once iOS applies its squircle mask. Ahmed
reported the logo simply did not appear as a proper app icon.

Composition: solid brand-teal background (#087F78, the site theme_color),
centred white rounded card holding the emblem only (eagle + circle +
children + hands + heart + swoosh, no text). The emblem is cropped out of
the 512px lockup above the text block (text tops start around y=316; the
crop ends at y=308) and its near-white background is whitened to pure
white so no rectangle seam shows on the card. The output is flattened to
RGB: iOS renders transparent pixels as black, so the icon must have no
alpha channel at all.

Output: public/pwa/apple-touch-icon.png (180x180). It is declared in
app/layout.tsx metadata.icons.apple with sizes 180x180. The PNG is binary:
it cannot be pushed with the text-only GitHub connector, so after running
this script upload it via the GitHub web UI, like the splash PNGs.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]

# Brand teal: theme_color in app/manifest.ts and the site primary.
BRAND_BG = (8, 127, 120)
CARD_FILL = (255, 255, 255, 255)

ICON_SIZE = 180
# The emblem (no text) inside the 512px lockup: the Arabic text tops start
# around y=316, the green swoosh ends just above; cut at y=308.
EMBLEM_CROP = (0, 0, 512, 308)

CARD_SIDE = 154  # 13px brand margin on every side of the 180px canvas
CARD_RADIUS = 22
CARD_PADDING = 11  # emblem inset inside the card


def whiten_background(emblem: Image.Image) -> Image.Image:
    """Turn the lockup's near-white gradient wash into pure white.

    The source artwork sits on white with a faint light-blue wash at the
    corners; without this the wash would show as a rectangle seam on the
    white card. Only near-white, low-saturation pixels are touched, so
    skin tones and the saturated artwork are left alone.
    """
    px = emblem.load()
    width, height = emblem.size
    for y in range(height):
        for x in range(width):
            r, g, b, _a = px[x, y]
            if min(r, g, b) > 200 and max(r, g, b) - min(r, g, b) < 45:
                px[x, y] = (255, 255, 255, 255)
    return emblem


def make_icon(source: Image.Image) -> Image.Image:
    canvas = Image.new('RGBA', (ICON_SIZE, ICON_SIZE), BRAND_BG + (255,))

    left = (ICON_SIZE - CARD_SIDE) // 2
    top = (ICON_SIZE - CARD_SIDE) // 2
    shadow_offset = 3
    shadow_layer = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow_layer)
    shadow_draw.rounded_rectangle(
        [left, top + shadow_offset, left + CARD_SIDE, top + CARD_SIDE + shadow_offset],
        radius=CARD_RADIUS,
        fill=(0, 0, 0, 110),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(5))
    canvas.alpha_composite(shadow_layer)

    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle([left, top, left + CARD_SIDE, top + CARD_SIDE], radius=CARD_RADIUS, fill=CARD_FILL)

    emblem = source.convert('RGBA').crop(EMBLEM_CROP)
    emblem = whiten_background(emblem)
    inner = CARD_SIDE - CARD_PADDING * 2
    emblem = ImageOps.contain(emblem, (inner, inner), Image.Resampling.LANCZOS)
    ex = left + (CARD_SIDE - emblem.width) // 2
    ey = top + (CARD_SIDE - emblem.height) // 2
    canvas.alpha_composite(emblem, (ex, ey))
    # No alpha channel: iOS renders transparent pixels as black.
    return canvas.convert('RGB')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=ROOT / 'public' / 'pwa' / 'icon-512.png',
                        help='Square emblem artwork (default: public/pwa/icon-512.png)')
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f'Artwork file not found: {args.source}')

    source = Image.open(args.source)
    icon = make_icon(source)
    out = ROOT / 'public' / 'pwa' / 'apple-touch-icon.png'
    icon.save(out, optimize=True)
    print(f'{out.relative_to(ROOT)}  {icon.size[0]}x{icon.size[1]}  mode={icon.mode}  {out.stat().st_size // 1024} KB')
    print('Review the icon at 180x180 before committing; upload the PNG via the GitHub web UI.')


if __name__ == '__main__':
    main()
