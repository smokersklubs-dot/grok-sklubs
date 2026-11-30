// @ts-check
'use strict';
/**
 * Windows and the clipboard of the user's computer, beyond what desktop.js does (sweep of agent-desktop, 1.10):
 * bring a window to the front by its id (the id window.list gives), move or resize a window, ask an app to close, and
 * read or write the clipboard. Sklubot's own code. Never through a shell: every value goes as an argument of a fixed
 * program, or on standard input (the clipboard text never appears in a process list).
 *
 * Documented APIs used:
 *  - Window ids: Electron desktopCapturer source ids "window:<native id>:0"
 *    (https://www.electronjs.org/docs/latest/api/desktop-capturer#desktopcapturergetsourcesoptions): on Windows the
 *    native id is the window handle (HWND), on Linux X11 the X window id, on macOS the CGWindowID.
 *  - Windows: user32 SetForegroundWindow (https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-setforegroundwindow),
 *    ShowWindow SW_RESTORE = 9 (…/nf-winuser-showwindow), MoveWindow (…/nf-winuser-movewindow), through PowerShell
 *    Add-Type; Process.CloseMainWindow (https://learn.microsoft.com/dotnet/api/system.diagnostics.process.closemainwindow),
 *    which asks the app to close as its own close button does (it may ask to save).
 *  - Linux X11: wmctrl -i -a <id> (activate), -i -r <id> -e 0,x,y,w,h (move/resize), -c <name> (close gracefully)
 *    (man wmctrl).
 *  - macOS: System Events "process" windows, `position` and `size` properties, `frontmost` (System Events dictionary);
 *    AppleScript `quit` sent to an application (AppleScript Language Guide, "quit"): the app may ask to save.
 *    The options go on standard input (accessibility.js MAC_STDIN). A window id is not mapped to a window on macOS: the
 *    window's title (given with the id by the server) is used, and the answer says so.
 *  - Clipboard: Electron clipboard.readText / writeText (https://www.electronjs.org/docs/latest/api/clipboard).
 */
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/** "window:1234:0" → 1234 (the native id), or null. @param {unknown} id */
function nativeId(id) {
  const m = /^window:(\d{1,20}):\d{1,6}$/.exec(String(id ?? ''));
  return m ? m[1] : null;
}

/** @param {string} file @param {string[]} args @param {string} [input] @returns {Promise<string>} */
function run(file, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout: 15_000, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
    if (child.stdin) child.stdin.end(input ?? '');
  });
}

const MAC_STDIN = `ObjC.import('Foundation');function readIn(){var d=$.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;return JSON.parse(ObjC.unwrap($.NSString.alloc.initWithDataEncoding(d,$.NSUTF8StringEncoding))||'{}')}`;
/** JXA: the first window whose title contains o.title (any app): brought to the front, or moved / resized. */
const MAC_WINDOW = `${MAC_STDIN}
function run(){var o=readIn();var se=Application('System Events');var ps=se.processes.whose({backgroundOnly:false})();var want=String(o.title||'').toLowerCase();
for(var i=0;i<ps.length;i++){var ws;try{ws=ps[i].windows()}catch(e){continue}for(var j=0;j<ws.length;j++){var n='';try{n=String(ws[j].name()||'')}catch(e){}
if(want&&n.toLowerCase().indexOf(want)>=0){if(o.op==='move'){if(o.x!==null)ws[j].position=[o.x,o.y];if(o.width!==null)ws[j].size=[o.width,o.height]}else{ps[i].frontmost=true;try{ws[j].actions.byName('AXRaise').perform()}catch(e){}}
return JSON.stringify({done:true,title:n,app:String(ps[i].name())})}}}return JSON.stringify({done:false})}`;
const MAC_QUIT = `${MAC_STDIN}
function run(){var o=readIn();Application(o.name).quit();return JSON.stringify({done:true})}`;
const WIN_USER32 = `Add-Type -Namespace Sk -Name W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c); [DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h, int x, int y, int w, int ht, bool r); [DllImport("user32.dll")] public static extern bool IsWindow(System.IntPtr h);'`;
const WIN_FOCUS = `${WIN_USER32};$o=[Console]::In.ReadToEnd()|ConvertFrom-Json;$h=[System.IntPtr][long]$o.id;if(-not [Sk.W]::IsWindow($h)){'{"done":false}';exit};[void][Sk.W]::ShowWindow($h,9);@{done=[Sk.W]::SetForegroundWindow($h)}|ConvertTo-Json -Compress`;
const WIN_MOVE = `${WIN_USER32};$o=[Console]::In.ReadToEnd()|ConvertFrom-Json;$h=[System.IntPtr][long]$o.id;if(-not [Sk.W]::IsWindow($h)){'{"done":false}';exit};@{done=[Sk.W]::MoveWindow($h,[int]$o.x,[int]$o.y,[int]$o.width,[int]$o.height,$true)}|ConvertTo-Json -Compress`;
const WIN_CLOSE = `$o=[Console]::In.ReadToEnd()|ConvertFrom-Json;$n=0;foreach($p in @(Get-Process -Name $o.name -ErrorAction SilentlyContinue|Where-Object{$_.MainWindowHandle -ne 0})){if($p.CloseMainWindow()){$n++}};@{done=($n -gt 0);count=$n}|ConvertTo-Json -Compress`;

/** @param {string} out */
const parse = (out) => { try { return JSON.parse(String(out).trim() || '{}'); } catch { return {}; } };
/** @param {string} cmd */
function which(cmd) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const p = path.join(dir, cmd);
    try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
  }
  return null;
}
const unsupported = (/** @type {string} */ m) => Object.assign(new Error(m), { code: 'unsupported' });

/**
 * @param {{ clipboard?: { readText(): string | Promise<string>, writeText(t: string): unknown } }} electron
 * @param {{ platform?: string, run?: typeof run, which?: typeof which }} [o] tests replace the platform and the runner
 */
function createWindowExtraCaps(electron, o = {}) {
  const platform = o.platform || process.platform;
  const exec = o.run || run;
  const has = o.which || which;
  const needWmctrl = () => { if (!has('wmctrl')) throw unsupported('this needs wmctrl on Linux (X11)'); };
  return {
    /** @param {{ id: string|null, title: string }} a */
    async focusWindowById(a) {
      const nid = nativeId(a.id);
      if (platform === 'win32' && nid) return { focused: parse(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_FOCUS], JSON.stringify({ id: nid }))).done === true, by: 'id' };
      if (platform === 'linux' && nid) { needWmctrl(); try { await exec('wmctrl', ['-i', '-a', nid]); return { focused: true, by: 'id' }; } catch { return { focused: false, by: 'id' }; } }
      if (platform === 'darwin') { const r = parse(await exec('osascript', ['-l', 'JavaScript', '-e', MAC_WINDOW], JSON.stringify({ op: 'focus', title: a.title }))); return { focused: r.done === true, by: 'title', note: 'macOS: found by its title' }; }
      throw unsupported('no window id');
    },
    /** @param {{ id: string|null, title: string, x: number|null, y: number|null, width: number|null, height: number|null }} a */
    async moveWindow(a) {
      const nid = nativeId(a.id);
      if (platform === 'win32') {
        if (!nid || a.x === null || a.width === null) throw Object.assign(new Error('on Windows give the window id, x, y, width and height'), { code: 'invalid_args' });
        return { moved: parse(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_MOVE], JSON.stringify({ id: nid, x: a.x, y: a.y, width: a.width, height: a.height }))).done === true };
      }
      if (platform === 'linux') {
        needWmctrl();
        // -e gravity,x,y,w,h: -1 keeps that value (man wmctrl).
        const e = `0,${a.x ?? -1},${a.y ?? -1},${a.width ?? -1},${a.height ?? -1}`;
        await exec('wmctrl', nid ? ['-i', '-r', nid, '-e', e] : ['-r', a.title, '-e', e]);
        return { moved: true };
      }
      if (platform === 'darwin') return { moved: parse(await exec('osascript', ['-l', 'JavaScript', '-e', MAC_WINDOW], JSON.stringify({ op: 'move', title: a.title, x: a.x, y: a.y, width: a.width, height: a.height }))).done === true, note: 'macOS: found by its title' };
      throw unsupported('not on this system');
    },
    /** Asks an app to close, as its own close button or Quit does (it may ask to save). @param {{ name: string }} a */
    async closeApp(a) {
      if (platform === 'darwin') { await exec('osascript', ['-l', 'JavaScript', '-e', MAC_QUIT], JSON.stringify({ name: a.name })); return { asked: true }; }
      if (platform === 'win32') { const r = parse(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WIN_CLOSE], JSON.stringify({ name: a.name }))); return { asked: r.done === true, windows: Number(r.count) || 0 }; }
      needWmctrl();
      try { await exec('wmctrl', ['-c', a.name]); return { asked: true }; } catch { return { asked: false }; }
    },
    async clipboardRead() {
      if (!electron.clipboard) throw unsupported('no clipboard');
      const text = String((await electron.clipboard.readText()) ?? '');
      return { text: text.slice(0, 20_000), length: text.length, truncated: text.length > 20_000 };
    },
    /** @param {{ text: string }} a */
    async clipboardWrite(a) {
      if (!electron.clipboard) throw unsupported('no clipboard');
      await electron.clipboard.writeText(a.text);
      return { written: a.text.length };
    },
  };
}

module.exports = { createWindowExtraCaps, nativeId, MAC_WINDOW, MAC_QUIT, WIN_FOCUS, WIN_MOVE, WIN_CLOSE };
