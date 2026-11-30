/**
 * More of the bot's own browser (sweep of agent-browser and chrome-devtools-mcp, "Ce qui manque encore"): the Python
 * part, run by the browser helper (browser-cdp.ts) on the bot's Linux computer. Sklubot's own code. Every result that
 * can be large (a picture, a PDF) is written into the bot's files (/root/files, its library) and only its path comes
 * back, so the helper's answer stays small.
 *
 * CDP methods used, as documented at https://chromedevtools.github.io/devtools-protocol/tot/ :
 *  - Page.captureScreenshot with `clip` and `captureBeyondViewport` (…/tot/Page/#method-captureScreenshot) and
 *    Page.getLayoutMetrics (cssContentSize, cssVisualViewport; …/#method-getLayoutMetrics): the whole page, or one
 *    element (DOM.getBoxModel border quad, in the viewport, plus the visual viewport's pageX / pageY);
 *  - Page.printToPDF (…/tot/Page/#method-printToPDF): printBackground, preferCSSPageSize;
 *  - Storage.getCookies (…/tot/Storage/#method-getCookies), Network.deleteCookies (…/tot/Network/#method-deleteCookies),
 *    Storage.clearDataForOrigin (…/tot/Storage/#method-clearDataForOrigin): one site's cookies and stored data only;
 *  - Emulation.setEmulatedMedia `features` prefers-color-scheme (…/tot/Emulation/#method-setEmulatedMedia),
 *    Emulation.setDeviceMetricsOverride / clearDeviceMetricsOverride, Emulation.setTouchEmulationEnabled: dark mode and
 *    a phone-sized screen for one look, reset right after (an override also ends with the helper's session);
 *  - Input.dispatchMouseEvent mouseWheel (deltaX / deltaY), a press with button "right", and a press-move-release
 *    drag (…/tot/Input/#method-dispatchMouseEvent);
 *  - Browser.grantPermissions clipboardReadWrite / clipboardSanitizedWrite (…/tot/Browser/#method-grantPermissions),
 *    Emulation.setFocusEmulationEnabled, Runtime.evaluate with userGesture and awaitPromise: the clipboard of the bot's
 *    computer through the page (navigator.clipboard, a secure page: https or localhost).
 */
export const BROWSER_EXTRA_PY = String.raw`
# ── More of the browser (browser-extra.ts) ───────────────────────────────────────────────────────────────────────
import base64 as _b64

def files_path(rel):
    path = os.path.realpath(os.path.join("/root/files", str(rel or "").lstrip("/")))
    if not path.startswith("/root/files/"):
        out({"error": "that path is outside your files"})
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path

def write_b64(rel, data):
    path = files_path(rel)
    raw = _b64.b64decode(data or "")
    with open(path, "wb") as f:
        f.write(raw)
    return path, len(raw)

DARK = [{"name": "prefers-color-scheme", "value": "dark"}]

def emulate(t, req):
    """Dark mode and / or a phone-sized screen for this one look (reset in the caller's finally)."""
    on = False
    if req.get("dark"):
        t.call("Emulation.setEmulatedMedia", features=DARK)
        on = True
    if req.get("phone"):
        t.call("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
        try:
            t.call("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
        except Fail:
            pass
        on = True
    if on:
        try:
            smart(t, cap=3.0, quiet=0.3)
        except Fail:
            pass
    return on

def unemulate(t):
    for method, params in (("Emulation.setEmulatedMedia", {"features": []}), ("Emulation.clearDeviceMetricsOverride", {}), ("Emulation.setTouchEmulationEnabled", {"enabled": False})):
        try:
            t.call(method, **params)
        except Exception:
            pass

def op_capture(req):
    """A picture of the tab in front: the whole page ("page"), one element ("element", by reference), or what shows
    ("view"); optionally in dark mode and / or phone size. Written to req["path"] in the bot's files."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    mode = req.get("mode") or "view"
    params = {"format": "png"}
    try:
        emulate(t, req)
        if mode == "element":
            same_page(req, info)
            found = check_node(req, True)
            if "why" in found:
                out({"stale": found["why"]})
            try:
                call("DOM.scrollIntoViewIfNeeded", backendNodeId=found["backend"])
            except Fail:
                pass
            q = call("DOM.getBoxModel", backendNodeId=found["backend"])["model"]["border"]
            vv = call("Page.getLayoutMetrics").get("cssVisualViewport") or {}
            xs, ys = q[0::2], q[1::2]
            x, y = min(xs) + float(vv.get("pageX", 0)), min(ys) + float(vv.get("pageY", 0))
            w, h = max(1.0, max(xs) - min(xs)), max(1.0, max(ys) - min(ys))
            params.update(captureBeyondViewport=True, clip={"x": x, "y": y, "width": min(w, 4000), "height": min(h, 8000), "scale": 1})
        elif mode == "page":
            m = call("Page.getLayoutMetrics")
            cs = m.get("cssContentSize") or m.get("contentSize") or {}
            w, h = float(cs.get("width") or 1280), float(cs.get("height") or 800)
            params.update(captureBeyondViewport=True, clip={"x": 0, "y": 0, "width": min(w, 4000), "height": min(h, 16000), "scale": 1})
            req["cut"] = h > 16000
        shot = t.call("Page.captureScreenshot", _wait=40, **params)
    finally:
        unemulate(t)
    path, size = write_b64(req.get("path"), shot.get("data", ""))
    u, title = here(t)
    clip = params.get("clip") or {}
    out({"ok": True, "path": path, "bytes": size, "url": u, "title": title, "width": round(clip.get("width", 0)), "height": round(clip.get("height", 0)), "cut": bool(req.get("cut"))})

def op_pdf(req):
    """The page in front saved as a PDF into the bot's files."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    r = t.call("Page.printToPDF", _wait=60, printBackground=True, preferCSSPageSize=True)
    path, size = write_b64(req.get("path"), r.get("data", ""))
    u, title = here(t)
    out({"ok": True, "path": path, "bytes": size, "url": u, "title": title})

def op_page_state(req):
    """What a saved version keeps of the page in front: its text, its controls (role and name) and a picture."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    s = snapshot(300, info)
    text = t.value("document.body ? document.body.innerText.slice(0, 200000) : ''", wait=10) or ""
    shot = t.call("Page.captureScreenshot", _wait=30, format="png")
    path, size = write_b64(req.get("path"), shot.get("data", ""))
    out({"ok": True, "url": s.get("url", ""), "title": s.get("title", ""), "text": text, "controls": [[e.get("role", ""), e.get("name", "")] for e in s.get("elements", [])], "shot": path})

def op_signout(req):
    """One site's cookies (the site and its subdomains) and its stored data, deleted; nothing of the other sites."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    site = str(req.get("site") or "").lower().lstrip(".")
    if not site or "/" in site or ":" in site:
        out({"error": "give the site as a name, e.g. example.com"})
    gone = 0
    for ck in (t.call("Storage.getCookies").get("cookies") or []):
        d = str(ck.get("domain") or "").lower().lstrip(".")
        if d == site or d.endswith("." + site):
            try:
                t.call("Network.deleteCookies", name=ck.get("name", ""), domain=ck.get("domain", ""), path=ck.get("path", "/"))
                gone += 1
            except Fail:
                pass
    cleared = []
    hosts = set([site, "www." + site])
    for p in all_pages() or []:
        h = (urllib.parse.urlsplit(p.get("url", "")).hostname or "").lower()
        if h == site or h.endswith("." + site):
            hosts.add(h)
    for h in sorted(hosts)[:20]:
        for scheme in ("https", "http"):
            try:
                t.call("Storage.clearDataForOrigin", origin="%s://%s" % (scheme, h), storageTypes="local_storage,indexeddb,cache_storage,service_workers,websql,file_systems")
                cleared.append("%s://%s" % (scheme, h))
            except Fail:
                pass
    out({"ok": True, "cookies": gone, "origins": len(cleared), "site": site})

def op_clipboard(req):
    """The clipboard of the bot's computer, through the page in front (navigator.clipboard needs a secure page)."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    u, _ = here(t)
    parts = urllib.parse.urlsplit(u)
    if parts.scheme not in ("https", "http") or (parts.scheme == "http" and parts.hostname not in ("localhost", "127.0.0.1")):
        out({"error": "the clipboard works through a web page: open an https page first (any site), then try again"})
    origin = "%s://%s" % (parts.scheme, parts.netloc)
    try:
        call("Browser.grantPermissions", origin=origin, permissions=["clipboardReadWrite", "clipboardSanitizedWrite"])
    except Fail:
        pass
    try:
        call("Emulation.setFocusEmulationEnabled", enabled=True)
    except Fail:
        pass
    if req.get("write") is not None:
        expr = "navigator.clipboard.writeText(%s).then(() => 'ok')" % json.dumps(str(req.get("write"))[:20000])
    else:
        expr = "navigator.clipboard.readText()"
    r = t.call("Runtime.evaluate", _wait=10, expression=expr, awaitPromise=True, userGesture=True, returnByValue=True)
    if r.get("exceptionDetails"):
        out({"error": "the browser refused the clipboard (%s)" % str(((r.get("exceptionDetails") or {}).get("exception") or {}).get("description", "?"))[:160]})
    v = (r.get("result") or {}).get("value")
    out({"ok": True, "text": None if req.get("write") is not None else str(v or "")[:20000]})

# How far the element and the boxes around it are scrolled (the wheel scrolls the nearest one that can).
SCROLLED = "function () { let s = 0; for (let e = this; e; e = e.parentElement) s += Math.abs(e.scrollLeft) * 100003 + e.scrollTop; return s; }"

def op_el(req):
    """By reference: scroll inside / at an element (also sideways), right-click it, or drag it onto another element (or
    by dx / dy). Checked like any element action (same tab, same document, still there, not covered)."""
    t, info, ctx = front()
    need(t, ctx)
    T[0] = t
    same_page(req, info)
    if req.get("frameTarget"):
        out({"error": "that control is inside a frame of another site: use screen_scroll / screen_drag on it"})
    found = check_node(req, True)
    if "why" in found:
        out({"stale": found["why"]})
    backend = found["backend"]
    base = {"moved": found["moved"]} if found.get("moved") else {}
    what = req.get("action")
    t.call("Network.enable", _wait=4)
    try:
        call("DOM.scrollIntoViewIfNeeded", backendNodeId=backend)
    except Fail:
        pass
    x, y, _, _ = center(backend)
    if what == "scroll":
        n = max(1, min(20, int(req.get("amount") or 3)))
        d = str(req.get("direction") or "down")
        dx = (-1 if d == "left" else 1 if d == "right" else 0) * 100 * n
        dy = (-1 if d == "up" else 1 if d == "down" else 0) * 100 * n
        before = t.value("[scrollX, scrollY]") or [0, 0]
        inner = on(backend, SCROLLED) or 0
        call("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        call("Input.dispatchMouseEvent", type="mouseWheel", x=x, y=y, deltaX=dx, deltaY=dy)
        time.sleep(0.35)
        moved = (t.value("[scrollX, scrollY]") or [0, 0]) != before or (on(backend, SCROLLED) or 0) != inner
        finish(dict(base, ok=True, scrolled=bool(moved), waited=smart(t, cap=2.0, quiet=0.2)), req)
    if what == "rightclick":
        h = hit_test(backend, x, y)
        if not h.get("ok"):
            out({"covered": h.get("by") or "?"})
        call("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        call("Input.dispatchMouseEvent", _wait=10, type="mousePressed", x=x, y=y, button="right", buttons=2, clickCount=1)
        call("Input.dispatchMouseEvent", _wait=10, type="mouseReleased", x=x, y=y, button="right", buttons=0, clickCount=1)
        finish(dict(base, ok=True, waited=smart(t, cap=2.0, quiet=0.2)), req)
    if what == "drag":
        h = hit_test(backend, x, y)
        if not h.get("ok"):
            out({"covered": h.get("by") or "?"})
        if req.get("to"):
            dest = check_node(req["to"], True)
            if "why" in dest:
                out({"stale": "the place to drop onto: " + dest["why"]})
            tx, ty, _, _ = center(dest["backend"])
        else:
            tx, ty = x + float(req.get("dx") or 0), y + float(req.get("dy") or 0)
        call("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
        call("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", buttons=1, clickCount=1)
        for i in range(1, 11):
            call("Input.dispatchMouseEvent", type="mouseMoved", x=x + (tx - x) * i / 10.0, y=y + (ty - y) * i / 10.0, button="left", buttons=1)
            time.sleep(0.02)
        call("Input.dispatchMouseEvent", _wait=10, type="mouseReleased", x=tx, y=ty, button="left", buttons=0, clickCount=1)
        finish(dict(base, ok=True, waited=smart(t, cap=3.0, quiet=0.3)), req)
    out({"error": "unknown action"})

EXTRA_OPS = {"capture": op_capture, "pdf": op_pdf, "page_state": op_page_state, "signout": op_signout, "clipboard": op_clipboard, "el": op_el}
`;
