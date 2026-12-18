#!/usr/bin/env python3
"""
Banner del repositorio y vista previa social con capturas REALES de la app (las de mobile/test/android-shots.js):
    xvfb-run -a node mobile/test/android-shots.js <portadas> /tmp/shots
    python3 tools/make_banner.py /tmp/shots
Escribe docs/assets/banner.png (1600x640), docs/assets/social-preview.png (1280x640) y docs/assets/devices-preview.png.
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

SHOTS = sys.argv[1] if len(sys.argv) > 1 else '/tmp/shots'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'assets')
os.makedirs(OUT, exist_ok=True)
FONT = os.path.join(ROOT, 'src', 'renderer', 'assets', 'fonts')


def font(size, bold=False):
    for name in (['selawkb.ttf', 'selawksb.ttf'] if bold else ['selawk.ttf', 'selawksl.ttf']):
        p = os.path.join(FONT, name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf']:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def background(w, h):
    bg = Image.new('RGB', (w, h), '#070b07')
    glow = Image.new('RGB', (w, h), '#070b07')
    d = ImageDraw.Draw(glow)
    d.ellipse([int(w * 0.45), -int(h * 0.6), int(w * 1.25), int(h * 1.1)], fill='#1d4d12')
    d.ellipse([-int(w * 0.3), int(h * 0.5), int(w * 0.35), int(h * 1.6)], fill='#10260b')
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    return Image.blend(bg, glow, 0.9)


def device(shot, height, radius, bezel):
    """Captura dentro de un marco de dispositivo con esquinas redondeadas y sombra."""
    im = Image.open(shot).convert('RGB')
    w = int(im.width * height / im.height)
    im = im.resize((w, height), Image.LANCZOS)
    frame = Image.new('RGBA', (w + bezel * 2, height + bezel * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(frame)
    d.rounded_rectangle([0, 0, frame.width - 1, frame.height - 1], radius=radius + bezel, fill='#0c0f0c', outline='#3a4a36', width=2)
    mask = Image.new('L', im.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, height - 1], radius=radius, fill=255)
    frame.paste(im, (bezel, bezel), mask)
    shadow = Image.new('RGBA', (frame.width + 80, frame.height + 80), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([40, 50, frame.width + 40, frame.height + 50], radius=radius + bezel, fill=(0, 0, 0, 170))
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    shadow.alpha_composite(frame, (40, 40))
    return shadow


def compose(w, h, title_size, with_text=True):
    img = background(w, h).convert('RGBA')
    pc = device(os.path.join(SHOTS, '19-inicio-pc.png'), int(h * 0.62), 10, 10)
    tab = device(os.path.join(SHOTS, '15-tableta-800x1280-home.png'), int(h * 0.66), 18, 12)
    ph = device(os.path.join(SHOTS, '2-home.png'), int(h * 0.66), 26, 9)
    x0 = int(w * (0.36 if with_text else 0.04))
    img.alpha_composite(pc, (x0, int(h * 0.12)))
    img.alpha_composite(tab, (min(w - tab.width + 20, x0 + pc.width - int(tab.width * 0.55)), min(int(h * 0.2), h - tab.height + 30)))
    img.alpha_composite(ph, (min(w - ph.width + 10, x0 + pc.width - int(ph.width * 0.05)), h - ph.height + 20))
    if with_text:
        d = ImageDraw.Draw(img)
        logo = Image.open(os.path.join(ROOT, 'src', 'renderer', 'assets', 'icon.png')).convert('RGBA').resize((int(title_size * 1.5),) * 2, Image.LANCZOS)
        img.alpha_composite(logo, (int(w * 0.045), int(h * 0.2)))
        d.text((int(w * 0.045), int(h * 0.2) + logo.height + 18), '360 Companion', font=font(title_size, True), fill='#f3f7f2')
        d.text((int(w * 0.045), int(h * 0.2) + logo.height + 30 + title_size), 'Tu Xbox 360, conectada contigo.', font=font(int(title_size * 0.42)), fill='#9fe06a')
        d.text((int(w * 0.045), int(h * 0.2) + logo.height + 40 + int(title_size * 1.55)), 'Windows · Android · Tableta', font=font(int(title_size * 0.32)), fill='#a7b3a4')
    return img.convert('RGB')


compose(1600, 640, 64).save(os.path.join(OUT, 'banner.png'), optimize=False)
compose(1280, 640, 56).save(os.path.join(OUT, 'social-preview.png'), optimize=False)
compose(1400, 640, 56, with_text=False).save(os.path.join(OUT, 'devices-preview.png'), optimize=False)
print('banner, social-preview y devices-preview en', OUT)
