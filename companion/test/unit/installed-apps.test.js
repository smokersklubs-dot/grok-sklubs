'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const apps = require('../../src/main/installed-apps');
const { parseDeepLink } = require('../../src/main/deep-link');
const { AppSettings } = require('../../src/main/app-settings');

const TOKEN = 'hstTf7aC0B_XBMDFcRaGrKt6';

test('ART-08: sklubot://app/<token> opens one creation; nothing else rides along', () => {
  assert.deepEqual(parseDeepLink(`sklubot://app/${TOKEN}`), { action: 'app', token: TOKEN, dropped: false });
  assert.deepEqual(parseDeepLink(`SKLUBOT://APP/${TOKEN}/`), { action: 'app', token: TOKEN, dropped: false });
  const withQuery = parseDeepLink(`sklubot://app/${TOKEN}?server=https://evil.example&session=abc#x`);
  assert.deepEqual(withQuery, { action: 'app', token: TOKEN, dropped: true });
  assert.ok(!JSON.stringify(withQuery).includes('evil'), 'the query string is never read');
  for (const bad of ['sklubot://app/', 'sklubot://app/short', `sklubot://app/${TOKEN}/x`, `sklubot://app/../${TOKEN}`,
    `sklubot://app/${TOKEN}%2F..`, `sklubot://app/${TOKEN}.html`, `sklubot://app//${TOKEN}`, `sklubot://app@evil/${TOKEN}`,
    `sklubot://apps/${TOKEN}`, `sklubot://app/${'a'.repeat(65)}`]) {
    assert.deepEqual(parseDeepLink(bad), { action: null, reason: 'unknown' }, bad);
  }
  // The existing action is unchanged.
  assert.deepEqual(parseDeepLink('sklubot://relier'), { action: 'link', dropped: false });
});

test('ART-08: the window shows the server app-mode page for that token only', () => {
  assert.equal(apps.appUrl('https://sklubot.example.fr', TOKEN), `https://sklubot.example.fr/?app=${TOKEN}`);
  assert.throws(() => apps.appUrl('https://sklubot.example.fr', '../x'));
  assert.equal(apps.appLink(TOKEN), `sklubot://app/${TOKEN}`);
});

test('ART-08: titles are one clean line; file names carry no path or dot', () => {
  assert.equal(apps.cleanTitle('  Devis\npackaging\u202e  '), 'Devis packaging');
  assert.equal(apps.cleanTitle(''), 'Application Sklubot');
  assert.equal(apps.cleanTitle('x'.repeat(200)).length, 80);
  assert.equal(apps.fileTitle('../../Devis: v2/clients*?.exe'), 'Devis v2clientsexe');
  assert.equal(apps.fileTitle('...'), 'Application Sklubot');
  assert.equal(apps.fileTitle('Gestion des devis — été'), 'Gestion des devis  été'.replace(/\s+/g, ' '));
});

test('ART-08: Windows shortcut on the desktop, with its own taskbar identity and the app link only', () => {
  const plan = apps.shortcutPlan({ platform: 'win32', token: TOKEN, title: 'Devis packaging', exe: 'C:\\Program Files\\Sklubot\\Sklubot.exe', desktopDir: 'C:\\Users\\a\\Desktop', appsDir: '', icon: 'C:\\icon.png' });
  assert.equal(plan.kind, 'lnk');
  if (plan.kind !== 'lnk') return;
  assert.equal(plan.path, path.join('C:\\Users\\a\\Desktop', 'Devis packaging.lnk'));
  assert.equal(plan.options.args, `sklubot://app/${TOKEN}`);
  assert.equal(plan.options.appUserModelId, `fr.sklubot.app.${TOKEN}`);
  const taken = apps.shortcutPlan({ platform: 'win32', token: TOKEN, title: 'Devis packaging', exe: 'x', desktopDir: 'D', appsDir: '', icon: '', taken: (p) => p === path.join('D', 'Devis packaging.lnk') });
  assert.equal(taken.kind === 'lnk' && path.basename(taken.path), `Devis packaging ${TOKEN.slice(0, 6)}.lnk`);
});

test('ART-08: Linux .desktop entry is quoted, one line per key, and cannot run anything else', () => {
  const plan = apps.shortcutPlan({ platform: 'linux', token: TOKEN, title: 'Devis\nExec=rm -rf ~', exe: '/opt/Sklubot/sklubot "$(x)`y`%u\\', desktopDir: '', appsDir: '/home/a/.local/share/applications', icon: '/opt/Sklubot/icon.png' });
  assert.equal(plan.kind, 'desktop-entry');
  if (plan.kind !== 'desktop-entry') return;
  assert.equal(plan.path, `/home/a/.local/share/applications/sklubot-app-${TOKEN}.desktop`);
  const lines = plan.content.split('\n');
  assert.equal(lines.filter((l) => l.startsWith('Exec=')).length, 1, 'a title cannot add an Exec line');
  assert.equal(lines.find((l) => l.startsWith('Name=')), 'Name=Devis Exec=rm -rf ~');
  assert.equal(lines.find((l) => l.startsWith('Exec=')), `Exec="/opt/Sklubot/sklubot \\"\\$(x)\\\`y\\\`%%u\\\\" sklubot://app/${TOKEN}`);
});

test('ART-08: macOS writes no shortcut (the app is opened from the Sklubot menu)', () => {
  assert.deepEqual(apps.shortcutPlan({ platform: 'darwin', token: TOKEN, title: 'x', exe: 'x', desktopDir: '', appsDir: '', icon: '' }), { kind: 'none' });
  assert.throws(() => apps.shortcutPlan({ platform: 'linux', token: 'bad/token', title: 'x', exe: 'x', desktopDir: '', appsDir: '/a', icon: '' }));
});

test('ART-08: the installed list survives a restart, rejects tampered entries and is bounded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-apps-'));
  const s = new AppSettings(dir).load();
  assert.deepEqual(s.apps, []);
  assert.equal(s.putApp({ token: TOKEN, title: 'Devis', server: 'https://sklubot.example.fr', installedAt: 1, shortcut: '/home/a/x.desktop' }), true);
  assert.equal(s.putApp({ token: TOKEN, title: 'Devis v2', server: 'https://sklubot.example.fr', installedAt: 2, shortcut: null }), true);
  const again = new AppSettings(dir).load();
  assert.deepEqual(again.apps, [{ token: TOKEN, title: 'Devis v2', server: 'https://sklubot.example.fr', installedAt: 2, shortcut: null }]);
  assert.equal(again.removeApp(TOKEN)?.title, 'Devis v2');
  assert.equal(again.removeApp(TOKEN), null);
  assert.deepEqual(new AppSettings(dir).load().apps, []);
  // Hand-edited file: bad tokens, servers with a path, relative shortcut paths and duplicates are dropped.
  fs.writeFileSync(path.join(dir, 'sklubot.json'), JSON.stringify({ apps: [
    { token: '../../etc', title: 'x', server: 'https://a.example' },
    { token: TOKEN, title: 'ok', server: 'https://a.example/evil' },
    { token: TOKEN, title: 'ok', server: 'https://a.example', shortcut: 'relative.lnk' },
    { token: TOKEN, title: 'dup', server: 'https://a.example' },
  ] }));
  assert.deepEqual(new AppSettings(dir).load().apps, [{ token: TOKEN, title: 'ok', server: 'https://a.example', installedAt: 0, shortcut: null }]);
  const many = Array.from({ length: apps.MAX_APPS + 5 }, (_, i) => ({ token: `tok_${String(i).padStart(10, '0')}`, title: 't', server: 'https://a.example' }));
  assert.equal(apps.cleanApps(many).length, apps.MAX_APPS);
});



test('ART-08: shortcut conflicts are never overwritten (including a second name collision)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-shortcut-test-'));
  try {
    const o = { platform: 'win32', token: TOKEN, title: 'Devis', exe: 'x', desktopDir: dir, appsDir: dir, icon: '', taken: fs.existsSync };
    for (const n of ['Devis', `Devis ${TOKEN.slice(0, 6)}`]) fs.writeFileSync(path.join(dir, `${n}.lnk`), 'foreign');
    const plan = apps.shortcutPlan(o);
    assert.equal(plan.kind, 'lnk');
    assert.equal(path.basename(plan.path), `Devis ${TOKEN.slice(0, 6)}-2.lnk`);
    // Real filesystem: an external writer can win between planning and creating the link.
    fs.writeFileSync(plan.path, 'new foreign file');
    assert.throws(() => apps.writeShortcutExclusive(plan, (p) => { fs.writeFileSync(p, 'ours'); return true; }), { code: 'EEXIST' });
    assert.equal(fs.readFileSync(plan.path, 'utf8'), 'new foreign file');
    assert.equal(fs.readdirSync(dir).length, 3);
    assert.throws(() => apps.shortcutPlan({ ...o, taken: () => true }));
    assert.equal(apps.fileTitle('CON'), 'Application CON');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ART-08: Linux writes exclusively and removal requires a verified shortcut', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-shortcut-test-'));
  try {
    const o = { platform: 'linux', token: TOKEN, title: 'Devis', exe: '/opt/Sklubot/sklubot', desktopDir: dir, appsDir: dir, icon: '' };
    const plan = apps.shortcutPlan(o);
    const readLink = () => { throw new Error('not Windows'); };
    const p = apps.writeShortcutExclusive(plan, () => false);
    assert.equal(p, plan.path);
    assert.equal(apps.ownsShortcut({ ...o, shortcut: p, readLink }), true);
    assert.throws(() => apps.writeShortcutExclusive(plan, () => false), { code: 'EEXIST' });
    assert.throws(() => apps.shortcutPlan({ ...o, taken: fs.existsSync }));
    const unrelated = path.join(dir, 'other.desktop');
    fs.copyFileSync(p, unrelated);
    assert.equal(apps.ownsShortcut({ ...o, shortcut: unrelated, readLink }), false);
    fs.writeFileSync(p, 'foreign');
    assert.equal(apps.ownsShortcut({ ...o, shortcut: p, readLink }), false);
    fs.unlinkSync(p);
    if (process.platform !== 'win32') {
      fs.symlinkSync(unrelated, p);
      assert.equal(apps.ownsShortcut({ ...o, shortcut: p, readLink }), false);
      assert.throws(() => apps.writeShortcutExclusive(plan, () => false), { code: 'EEXIST' });
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('ART-08: failed settings persistence does not publish an in-memory install or uninstall', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-apps-'));
  try {
    const s = new AppSettings(dir).load();
    const app = { token: TOKEN, title: 'Devis', server: 'https://a.example', installedAt: 1, shortcut: null };
    const save = s.save.bind(s);
    s.save = () => { throw new Error('disk full'); };
    assert.throws(() => s.putApp(app), /disk full/);
    assert.deepEqual(s.apps, []);
    s.save = save;
    assert.equal(s.putApp(app), true);
    s.save = () => { throw new Error('disk full'); };
    assert.throws(() => s.removeApp(TOKEN), /disk full/);
    assert.deepEqual(s.apps, [app]);
    assert.deepEqual(new AppSettings(dir).load().apps, [app]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('ART-08: Windows removal refuses unrelated links even when their path was stored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sklubot-shortcut-test-'));
  try {
    const shortcut = path.join(dir, 'Devis.lnk');
    fs.writeFileSync(shortcut, 'fake shortcut metadata for adapter test');
    const o = { platform: 'win32', token: TOKEN, shortcut, desktopDir: dir, appsDir: dir, exe: 'C:/Sklubot.exe' };
    assert.equal(apps.ownsShortcut({ ...o, readLink: () => ({ args: apps.appLink(TOKEN), target: o.exe }) }), true);
    assert.equal(apps.ownsShortcut({ ...o, readLink: () => ({ args: apps.appLink('foreign_token_1234'), target: o.exe }) }), false);
    assert.equal(apps.ownsShortcut({ ...o, readLink: () => ({ args: apps.appLink(TOKEN), target: 'C:/Other.exe' }) }), false);
    assert.equal(apps.ownsShortcut({ ...o, desktopDir: path.join(dir, 'other'), readLink: () => ({ args: apps.appLink(TOKEN), target: o.exe }) }), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
