#!/usr/bin/env python3
"""Generate iOS launch (splash) screens for the BSCH Clinics PWA.

Usage: python3 scripts/generate_splash_screens.py [--source public/pwa/icon-512.png]
Requires: Pillow (python3 -m pip install Pillow)

iOS ignores the web manifest for its launch screen and shows a blank
canvas while the web view boots (black on a dark-mode device) unless
`apple-touch-startup-image` links are present. This script renders one
splash PNG per iPhone screen size, in a light and a dark variant, so the
installed app and Safari open on a branded screen instead of black.

Composition (both themes): solid brand background, centred white
rounded card holding the hospital emblem. The emblem artwork itself
sits on an opaque white square, so the card keeps it legible on the
dark background too.

Sizes must stay in sync with the table in lib/pwaLaunch.ts, which
declares the same screens (pixel size, CSS device size, pixel ratio)
for the <link rel="apple-touch-startup-image"> tags in app/layout.tsx.
"""
from __future__ import annotations

import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]

LIGHT_BG = (246, 249, 251)  # --page-bg (light theme)
DARK_BG = (12, 23, 23)  # --page-bg (dark theme, #0C1717)
CARD_FILL = (255, 255, 255, 255)

# (pixel width, pixel height) for every iPhone portrait screen in use,
# iPhone 5s/SE 1st gen through iPhone 16 Pro Max.
SIZES = [
    (1290, 2796),
    (1179, 2556),
    (1284, 2778),
    (1170, 2532),
    (1125, 2436),
    (1242, 2688),
    (828, 1792),
    (750, 1334),
    (640, 1136),
]


def rounded_card(canvas: Image.Image, side: int, radius: int, shadow_alpha: int) -> None:
    """Draw a soft shadow + white rounded card centred on the canvas."""
    width, height = canvas.size
    left = (width - side) // 2
    top = (height - side) // 2
    shadow_offset = max(2, side // 60)
    blur = max(4, side // 25)

    shadow_layer = Image.new('RGBA', canvas.size, (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow_layer)
    shadow_draw.rounded_rectangle(
        [left, top + shadow_offset, left + side, top + side + shadow_offset],
        radius=radius,
        fill=(0, 0, 0, shadow_alpha),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(shadow_layer)

    draw = ImageDraw.Draw(canvas)
    draw.rounded_rectangle([left, top, left + side, top + side], radius=radius, fill=CARD_FILL)


def make_splash(source: Image.Image, width: int, height: int, background: tuple) -> Image.Image:
    canvas = Image.new('RGBA', (width, height), background + (255,))
    side = int(width * 0.58)
    radius = int(side * 0.12)
    shadow_alpha = 45 if background == LIGHT_BG else 140
    rounded_card(canvas, side, radius, shadow_alpha)

    padding = int(side * 0.07)
    icon_size = side - padding * 2
    icon = ImageOps.contain(source.convert('RGBA'), (icon_size, icon_size), Image.Resampling.LANCZOS)
    left = (width - icon.width) // 2
    top = (height - icon.height) // 2
    canvas.alpha_composite(icon, (left, top))
    return canvas.convert('RGB')


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=ROOT / 'public' / 'pwa' / 'icon-512.png',
                        help='Square emblem artwork (default: public/pwa/icon-512.png)')
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f'Artwork file not found: {args.source}')

    source = Image.open(args.source)
    out_dir = ROOT / 'public' / 'pwa' / 'splash'
    out_dir.mkdir(parents=True, exist_ok=True)

    for width, height in SIZES:
        for theme, background in (('light', LIGHT_BG), ('dark', DARK_BG)):
            splash = make_splash(source, width, height, background)
            path = out_dir / f'splash-{width}x{height}-{theme}.png'
            splash.save(path, optimize=True)
            print(f'{path.relative_to(ROOT)}  {splash.size[0]}x{splash.size[1]}  {path.stat().st_size // 1024} KB')
    print('Updated iOS launch screens. Review one light + one dark image before committing.')


if __name__ == '__main__':
    main()
