from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
from threading import Thread
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(root)))
Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        for w,h in [(390,844),(1440,900)]:
            page=browser.new_page(viewport={'width':w,'height':h}); errors=[]; external=[]
            page.on('pageerror',lambda e: errors.append(str(e)))
            page.on('console',lambda m: errors.append(m.text) if m.type=='error' else None)
            page.on('request',lambda r: external.append(r.url) if not r.url.startswith(f'http://127.0.0.1:{server.server_port}/') else None)
            page.goto(f'http://127.0.0.1:{server.server_port}/');page.wait_for_selector('[data-layer="near"]');page.wait_for_function("[...document.images].every(i=>i.complete&&i.naturalWidth>0)")
            initial=None
            for progress in [0,.5,1]:
                page.evaluate('(p)=>scrollTo(0,(document.querySelector(".journey").offsetHeight-innerHeight)*p)',progress)
                page.wait_for_function('(p)=>Math.abs(+document.querySelector(".stage").dataset.progress-p)<.003',arg=progress)
                transforms=page.locator('.plane').evaluate_all('(els)=>els.map(e=>e.style.transform)')
                if progress==0: initial=transforms
                else: assert len(set(transforms))==3 and transforms!=initial
                assert page.evaluate('document.documentElement.scrollWidth===innerWidth')
                assert page.locator('h1').is_visible()
                page.screenshot(path=str(root/f'preview-{w}-{progress}.png'))
            page.evaluate('scrollTo(0,0)');page.keyboard.press('Tab');assert page.locator('.copy a').evaluate('e=>e===document.activeElement');page.keyboard.press('Enter');assert page.evaluate('location.hash')=='#details'
            page.emulate_media(reduced_motion='reduce');page.wait_for_function("[...document.querySelectorAll('.plane')].every(e=>e.style.transform==='translate(0%, 0%)')")
            assert not errors,errors;assert not external,external
            print(f'PASS {w}x{h}: three scroll states, local assets, keyboard, reduced motion, overflow and errors')
            page.close()
        browser.close()
finally: server.shutdown()
