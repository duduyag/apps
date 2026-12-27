"""Generates the app icons (implant on a blue rounded square) into public/."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'public')
BLUE = (15, 76, 129, 255)
WHITE = (255, 255, 255, 255)


def draw(size, maskable=False):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle([0, 0, size, size], fill=BLUE)
        pad = size * 0.2
    else:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=size * 0.22, fill=BLUE)
        pad = size * 0.12
    s = size - 2 * pad
    cx = size / 2
    # crown
    top = pad + s * 0.05
    d.rounded_rectangle([cx - s * 0.26, top, cx + s * 0.26, top + s * 0.24], radius=s * 0.08, fill=WHITE)
    # abutment
    d.rectangle([cx - s * 0.09, top + s * 0.24, cx + s * 0.09, top + s * 0.32], fill=WHITE)
    # threaded implant body
    body_top = top + s * 0.33
    body_h = s * 0.55
    threads = 6
    for i in range(threads):
        y0 = body_top + i * body_h / threads
        w = s * (0.2 - i * 0.012)
        d.polygon([(cx - w, y0), (cx + w, y0), (cx + w * 0.7, y0 + body_h / threads * 0.8), (cx - w * 0.7, y0 + body_h / threads * 0.8)], fill=WHITE)
    return img


draw(512).save(os.path.join(OUT, 'icon-512.png'))
draw(192).save(os.path.join(OUT, 'icon-192.png'))
draw(512, maskable=True).save(os.path.join(OUT, 'icon-512-maskable.png'))
apple = Image.new('RGBA', (180, 180), BLUE)
apple.alpha_composite(draw(180, maskable=True))
apple.convert('RGB').save(os.path.join(OUT, 'apple-touch-icon.png'))
print('icons written')
