"""
Generate the app icons from the mascot artwork.

    python3 build/make-icons.py [Examples/VPNPersonalTunnel.png]

The full scene only reads at large sizes, so each size uses:
  - >= 128px: the whole scene, background removed, padded to a square
  - <= 96px:  just the shield + padlock from the middle of the scene

Outputs:
  build/icon.ico              Windows exe / installer / taskbar (one image per size)
  build/icon.png              1024px full scene (fallback for other targets)
  build/icons/NxN.png         Linux AppImage / deb icon set
  src/renderer/assets/app-mark.png   header badge (shield, 2x+ for HiDPI)

Requires Pillow (pip install pillow).
"""
import os
import sys
from collections import deque
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'Examples', 'VPNPersonalTunnel.png')

# Region of the source image around the shield (for the 1536x1024 artwork)
SHIELD_BOX = (620, 255, 830, 520)
FULL_MIN_SIZE = 128

ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
LINUX_SIZES = [16, 24, 32, 48, 64, 96, 128, 256, 512]


def pad_square(img, margin=1.0):
    side = int(max(img.size) * margin)
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.paste(img, ((side - img.width) // 2, (side - img.height) // 2), img)
    return canvas


def full_scene(src):
    """Whole picture with the near-white background made transparent."""
    img = src.copy()
    w, h = img.size
    for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        ImageDraw.floodfill(img, corner, (0, 0, 0, 0), thresh=40)
    return pad_square(img.crop(img.getchannel('A').getbbox()))


def shield(src):
    """Cut the shield out of the glowing data band behind it.

    The shield's dark outline is a barrier: flood the outside in from the
    crop edges, then keep only the region connected to the shield's center.
    """
    img = src.crop(SHIELD_BOX)
    w, h = img.size
    px = img.load()

    def is_outline(p):
        return (0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]) < 95

    def flood(starts, passable):
        seen = [[False] * h for _ in range(w)]
        queue = deque(starts)
        while queue:
            x, y = queue.popleft()
            if x < 0 or y < 0 or x >= w or y >= h or seen[x][y] or not passable(x, y):
                continue
            seen[x][y] = True
            queue.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
        return seen

    edges = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
    outside = flood(edges, lambda x, y: not is_outline(px[x, y]))
    inside = flood([(w // 2, h // 2)], lambda x, y: not outside[x][y])

    mask = Image.new('L', (w, h), 0)
    mp = mask.load()
    for x in range(w):
        for y in range(h):
            if inside[x][y]:
                mp[x, y] = 255
    mask = mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    img.putalpha(mask)
    return pad_square(img.crop(mask.point(lambda v: 255 if v > 20 else 0).getbbox()), margin=1.06)


def for_size(size, full, small):
    source = full if size >= FULL_MIN_SIZE else small
    return source.resize((size, size), Image.LANCZOS)


def main():
    src = Image.open(SOURCE).convert('RGBA')
    full = full_scene(src)
    small = shield(src)

    build = os.path.join(ROOT, 'build')
    os.makedirs(os.path.join(build, 'icons'), exist_ok=True)
    assets = os.path.join(ROOT, 'src', 'renderer', 'assets')
    os.makedirs(assets, exist_ok=True)

    images = [for_size(s, full, small) for s in ICO_SIZES]
    images[-1].save(os.path.join(build, 'icon.ico'), format='ICO',
                    sizes=[(s, s) for s in ICO_SIZES], append_images=images[:-1])

    full.resize((1024, 1024), Image.LANCZOS).save(os.path.join(build, 'icon.png'))

    for s in LINUX_SIZES:
        for_size(s, full, small).save(os.path.join(build, 'icons', f'{s}x{s}.png'))

    small.resize((96, 96), Image.LANCZOS).save(os.path.join(assets, 'app-mark.png'))
    print('Icons written to build/ and src/renderer/assets/')


if __name__ == '__main__':
    main()
