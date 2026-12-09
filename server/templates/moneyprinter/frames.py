"""Draw the existing studio canvas in a disposable headless Chromium profile."""
import base64
import json
import os
import signal
import subprocess
import time
import urllib.request

import websocket


class StudioCanvas:
    def __init__(self, folder, javascript, story, width, height, media):
        self.request_id = 0
        self.socket = None
        self.browser = subprocess.Popen([
            "chromium", "--headless", "--no-sandbox", "--disable-dev-shm-usage",
            "--disable-background-networking", "--disable-gpu", "--remote-debugging-port=0",
            "--remote-allow-origins=*", "--user-data-dir=" + str(folder), "about:blank",
        ], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        try:
            # Chromium creates DevToolsActivePort before writing the port into it: wait for a complete first line.
            port_file, port = folder / "DevToolsActivePort", None
            for _ in range(160):
                lines = port_file.read_text().splitlines() if port_file.is_file() else []
                if lines and lines[0].isdigit():
                    port = int(lines[0])
                    break
                if self.browser.poll() is not None:
                    raise RuntimeError("Chromium failed to start")
                time.sleep(.1)
            if port is None:
                raise RuntimeError("Chromium did not open its debugging port")
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=8) as response:
                page = next(tab for tab in json.load(response) if tab["type"] == "page")
            self.socket = websocket.create_connection(page["webSocketDebuggerUrl"], suppress_origin=True, timeout=30)
            module = "data:text/javascript;base64," + base64.b64encode(javascript.encode()).decode()
            self.js("import(" + json.dumps(module) + ").then(m => { window.timeline = m })")
            self.js("window.story=" + json.dumps(story) + ";window.assets=new Map();" +
                    "window.canvas=document.createElement('canvas');canvas.width=" + str(width) +
                    ";canvas.height=" + str(height) + ";document.body.append(canvas)")
            for key, path in media.items():
                self.js("document.querySelector('input')?.remove();document.body.append(Object.assign(document.createElement('input'),{type:'file'}))")
                document = self.call("DOM.getDocument")["root"]["nodeId"]
                node = self.call("DOM.querySelector", nodeId=document, selector="input")["nodeId"]
                self.call("DOM.setFileInputFiles", nodeId=node, files=[str(path)])
                self.js("""(async key => {
                    const file = document.querySelector('input').files[0];
                    const isVideo = /\.(mp4|webm|mov)$/i.test(file.name);
                    const el = isVideo ? document.createElement('video') : new Image();
                    const ready = new Promise((resolve,reject) => {
                       el.addEventListener(isVideo ? 'loadeddata' : 'load',resolve,{once:true});
                       el.addEventListener('error',reject,{once:true});
                    });
                    el.src=URL.createObjectURL(file);
                    await ready; assets.set(key,el);
                })(""" + json.dumps(key) + ")")
        except BaseException:
            self.close()
            raise

    def call(self, method, **params):
        self.request_id += 1
        self.socket.send(json.dumps({"id": self.request_id, "method": method, "params": params}))
        while True:
            result = json.loads(self.socket.recv())
            if result.get("id") == self.request_id:
                if "error" in result:
                    raise RuntimeError("Chromium command failed: " + method)
                return result["result"]

    def js(self, expression):
        response = self.call("Runtime.evaluate", expression=expression, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in response:
            raise ValueError("The studio could not draw the project media")
        return response["result"].get("value")

    def frame(self, t, motion_frame=None):
        jpeg = self.js("""(async (t, motionPng) => {
            await Promise.all([...timeline.visualTimes(story,t)].map(async ([key,local]) => {
                const el=assets.get(key);
                if (!(el instanceof HTMLVideoElement)) return;
                const pos=Math.min(local,Math.max(0,el.duration-.04));
                if(Math.abs(pos-el.currentTime)>.005) {
                    const done=new Promise(resolve=>el.addEventListener('seeked',resolve,{once:true}));
                    el.currentTime=pos; await done;
                }
            }));
            let graphic;
            if (motionPng) {graphic = new Image();graphic.src = "data:image/png;base64,"+motionPng;await graphic.decode();}
            timeline.drawFrame(canvas,story,assets,t,graphic);
            return canvas.toDataURL('image/jpeg', .93).split(',')[1];
        })(""" + str(t) + "," + json.dumps(base64.b64encode(motion_frame.read_bytes()).decode() if motion_frame else None) + ")")
        return base64.b64decode(jpeg, validate=True)

    def close(self):
        if self.socket:
            self.socket.close()
        # Chromium's helper processes can outlive the browser process for a moment and keep writing into the profile
        # folder, which the caller deletes right after ("Directory not empty"): stop its whole process group, then wait
        # until none of them is left.
        self.signal_group(signal.SIGTERM)
        try:
            self.browser.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.signal_group(signal.SIGKILL)
            self.browser.wait()
        for _ in range(50):
            if not self.signal_group(0):
                return
            time.sleep(.1)
        self.signal_group(signal.SIGKILL)
        time.sleep(.2)

    def signal_group(self, number):
        try:
            os.killpg(self.browser.pid, number)
            return True
        except (ProcessLookupError, PermissionError):
            return False
