"""Capturas de la interfaz con la API falsa de tools/mock.js (sin Electron). Uso: python3 tools/shots.py <repo> <salida>"""
import pathlib, sys
from playwright.sync_api import sync_playwright

repo, out = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()
out.mkdir(parents=True, exist_ok=True)
index = repo / 'src' / 'renderer' / 'index.html'
mock = (repo / 'tools' / 'mock.js').read_text(encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1280, 'height': 820}, device_scale_factor=1)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    pg.add_init_script(mock)
    pg.goto(index.as_uri())
    pg.wait_for_timeout(1200)
    pg.screenshot(path=str(out / 'conectar.png'))
    pg.click('#connectBtn')
    pg.wait_for_timeout(500)
    for view in ['home', 'plugins', 'install', 'files', 'logs', 'backups', 'settings']:
        pg.click(f'.nav[data-view="{view}"]')
        pg.wait_for_timeout(700)
        if view == 'logs':
            pg.click('.log-item')
            pg.wait_for_timeout(400)
        if view == 'install':
            pg.click('.source:not([disabled])')
            pg.wait_for_timeout(200)
        pg.screenshot(path=str(out / f'{view}.png'))
    b.close()
    if errors:
        print('ERRORES EN LA PAGINA:'); [print(' ', e) for e in errors]; sys.exit(1)
print('capturas en', out)
