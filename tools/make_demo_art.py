"""Portadas originales de ejemplo para las capturas y la prueba E2E (juegos inventados, sin arte de nadie)."""
import json, math, os, sys
import cairocffi as cairo

GAMES = [
    ("D0000001", "Nebula Drift", (0.10, 0.18, 0.42), (0.36, 0.76, 0.12)),
    ("D0000002", "Iron Harbor", (0.30, 0.12, 0.08), (0.95, 0.55, 0.15)),
    ("D0000003", "Pixel Rally 2", (0.05, 0.25, 0.30), (0.20, 0.85, 0.80)),
    ("D0000004", "Echoes of Vale", (0.15, 0.08, 0.25), (0.75, 0.45, 0.95)),
    ("D0000005", "Frostline", (0.06, 0.16, 0.26), (0.55, 0.85, 1.00)),
    ("D0000006", "Sunset Circuit", (0.35, 0.10, 0.20), (1.00, 0.62, 0.30)),
    ("D0000007", "Deep Signal", (0.02, 0.10, 0.08), (0.36, 0.76, 0.12)),
    ("D0000008", "Kite Kingdom", (0.12, 0.22, 0.10), (0.98, 0.86, 0.30)),
]
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
names = {}
for i, (tid, title, c1, c2) in enumerate(GAMES):
    W, H = 300, 420
    s = cairo.ImageSurface(cairo.FORMAT_RGB24, W, H)
    c = cairo.Context(s)
    g = cairo.LinearGradient(0, 0, 0, H); g.add_color_stop_rgb(0, *c1); g.add_color_stop_rgb(1, *(x * 0.35 for x in c1))
    c.set_source(g); c.paint()
    # formas distintas por juego
    c.set_source_rgba(*c2, 0.85)
    if i % 3 == 0:
        for r in range(6):
            c.arc(W * 0.62, H * 0.38, 40 + r * 22, 0, 2 * math.pi); c.set_line_width(5); c.stroke()
    elif i % 3 == 1:
        c.move_to(0, H * 0.62); c.line_to(W * 0.5, H * 0.18); c.line_to(W, H * 0.62); c.close_path(); c.fill()
    else:
        for k in range(9):
            c.rectangle(20 + k * 30, H * 0.55 - k * 22, 22, k * 22 + 10); c.fill()
    c.set_source_rgba(0, 0, 0, 0.45); c.rectangle(0, H - 120, W, 120); c.fill()
    c.select_font_face("Sans", cairo.FONT_SLANT_NORMAL, cairo.FONT_WEIGHT_BOLD)
    c.set_font_size(30 if len(title) < 13 else 25)
    c.set_source_rgb(1, 1, 1); c.move_to(18, H - 62); c.show_text(title)
    c.set_font_size(13); c.set_source_rgba(*c2, 1); c.move_to(18, H - 34); c.show_text("XBOX 360  ·  EJEMPLO")
    s.write_to_png(os.path.join(out, f"{tid}_cover_hd.jpg"))  # PNG con el nombre que usa la cache; el tipo se detecta por la firma
    icon = cairo.ImageSurface(cairo.FORMAT_ARGB32, 64, 64); ic = cairo.Context(icon)
    ic.set_source_rgb(*c1); ic.paint(); ic.set_source_rgb(*c2); ic.arc(32, 32, 20, 0, 2 * math.pi); ic.fill()
    icon.write_to_png(os.path.join(out, f"{tid}_icon.png"))
    names[tid] = title
json.dump(names, open(os.path.join(out, "titulos.json"), "w"))
print("ok", len(GAMES))
