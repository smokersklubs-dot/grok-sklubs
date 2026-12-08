import { createBouleRenderer } from '../../../web/src/components/plush3d/boule-renderer.mjs';
import { COLORS } from '../../../web/src/components/plush/catalog.mjs';

const root = document.getElementById('sklubot-boule-preview');
const host = root.querySelector('[data-renderer]');
const status = root.querySelector('[data-status-message]');
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const names = { violet: 'Violet', mint: 'Menthe', sky: 'Bleu ciel', rose: 'Rose', cherry: 'Rouge cerise',
  orange: 'Orange mandarine', sun: 'Jaune soleil', emerald: 'Vert émeraude', turquoise: 'Turquoise',
  midnight: 'Bleu nuit', pearl: 'Blanc perle', charcoal: 'Noir charbon' };
const choices = { colorId: 'violet', state: 'idle', angle: 'front', level: .45, paused: false, reducedMotion: reduced.matches };
let instance = null, generation = 0, destroyed = false, beforeComparison = null;
const removers = [];
const listen = (target, type, callback) => {
  target.addEventListener(type, callback); removers.push(() => target.removeEventListener(type, callback));
};
function renderControls() {
  const comparing = beforeComparison !== null;
  for (const [attribute, selected] of [['color', choices.colorId], ['angle', choices.angle], ['state', choices.state]]) {
    for (const button of root.querySelectorAll(`[data-${attribute}]`)) {
      button.setAttribute('aria-pressed', String(button.dataset[attribute] === selected));
      button.disabled = comparing;
    }
  }
  root.dataset.comparing = String(comparing);
  root.querySelector('[data-reference-panel]').hidden = !comparing;
  root.querySelector('[data-reference-note]').hidden = !comparing;
  const compare = root.querySelector('[data-compare]');
  compare.setAttribute('aria-pressed', String(comparing));
  compare.textContent = comparing ? 'Fermer la comparaison' : 'Comparer à l’original';
  root.querySelector('[data-color-name]').textContent = names[choices.colorId];
  root.querySelector('[data-level-row]').hidden = choices.state !== 'speaking';
  root.querySelector('[data-level-value]').textContent = `${Math.round(choices.level * 100)} %`;
  const pause = root.querySelector('[data-pause]');
  pause.setAttribute('aria-pressed', String(choices.paused));
  pause.textContent = comparing ? 'Reprendre l’aperçu' : choices.paused ? 'Reprendre' : 'Mettre en pause';
  const motionOff = choices.paused || choices.reducedMotion;
  root.querySelector('[data-touch]').disabled = motionOff || root.dataset.status !== 'ready';
  root.querySelector('[data-hint]').textContent = comparing ? 'Observe la silhouette, les yeux et la fourrure dans les deux vues.'
    : choices.reducedMotion ? 'Mouvement réduit : les couleurs et les vues restent disponibles.'
    : choices.paused ? 'Mouvements en pause. Tu peux toujours changer de couleur ou de vue.'
      : 'Guide son regard avec le doigt ou la souris. Touche-le pour le faire réagir.';
  root.dataset.paused = String(motionOff); root.dataset.color = choices.colorId; root.dataset.angle = choices.angle;
}
function apply() {
  renderControls();
  instance?.update({ ...choices, level: choices.state === 'speaking' ? choices.level : 0 });
}
function closeComparison() {
  if (!beforeComparison) return;
  Object.assign(choices, beforeComparison, { reducedMotion: reduced.matches });
  beforeComparison = null;
}
function toggleComparison() {
  if (beforeComparison) {
    closeComparison();
    // Rebuild a restored paused state (e.g. sleeping), rather than freezing the neutral comparison pose.
    if (choices.paused) start(); else apply();
    return;
  }
  beforeComparison = { ...choices };
  Object.assign(choices, { colorId: 'violet', angle: 'front', state: 'idle', paused: true });
  // A fresh paused renderer guarantees a neutral pose, rather than freezing a previous blink or speech frame.
  start();
}
function setStatus(value) {
  root.dataset.status = value;
  status.textContent = value === 'ready' ? '' : value === 'loading' ? 'Préparation de Boule…'
    : 'La 3D ne peut pas démarrer dans cette fenêtre. Ouvre ce fichier dans un navigateur compatible WebGL.';
  root.querySelector('[data-retry]').hidden = value !== 'fallback';
  renderControls();
}
function start() {
  if (destroyed) return;
  instance?.dispose(); instance = null;
  const current = ++generation; setStatus('loading');
  try {
    instance = createBouleRenderer(host, { ...choices, level: choices.state === 'speaking' ? choices.level : 0,
      onReady: () => { if (!destroyed && current === generation) setStatus('ready'); },
      onError: () => { if (!destroyed && current === generation) setStatus('fallback'); },
    });
  } catch { setStatus('fallback'); }
}
for (const color of COLORS) {
  const button = document.createElement('button'); button.type = 'button'; button.dataset.color = color.id;
  button.className = 'preview-color'; button.setAttribute('aria-label', names[color.id]);
  const swatch = document.createElement('span'); swatch.className = 'preview-swatch'; swatch.style.backgroundColor = color.hex; swatch.setAttribute('aria-hidden', 'true');
  const label = document.createElement('span'); label.textContent = names[color.id];
  button.append(swatch, label); root.querySelector(`[data-family="${color.family}"]`).append(button);
}
listen(root, 'click', event => {
  const button = event.target.closest('button'); if (!button || !root.contains(button)) return;
  if (button.dataset.color) choices.colorId = button.dataset.color;
  else if (button.dataset.angle) choices.angle = button.dataset.angle;
  else if (button.dataset.state) choices.state = button.dataset.state;
  else if (button.hasAttribute('data-compare')) { toggleComparison(); return; }
  else if (button.hasAttribute('data-pause')) {
    if (beforeComparison) { closeComparison(); choices.paused = false; }
    else choices.paused = !choices.paused;
  }
  else if (button.hasAttribute('data-retry')) { start(); return; }
  else if (button.hasAttribute('data-touch')) { if (event.detail === 0) instance?.poke(); return; }
  else return;
  apply();
});
listen(root.querySelector('[data-level]'), 'input', event => { choices.level = Number(event.target.value); apply(); });
listen(reduced, 'change', () => { choices.reducedMotion = reduced.matches; apply(); });
// This local prototype exposes read-only counters for its reproducible browser checks.
root.getPreviewDiagnostics = () => instance?.getDiagnostics() ?? null;
listen(window, 'pagehide', () => { generation++; instance?.dispose(); });
listen(window, 'pageshow', event => { if (event.persisted) start(); });
const removalObserver = new MutationObserver(() => { if (!root.isConnected) destroy(); });
function destroy() {
  if (destroyed) return;
  destroyed = true; generation++; instance?.dispose(); instance = null;
  removalObserver.disconnect(); for (const remove of removers) remove(); delete root.getPreviewDiagnostics;
}
removalObserver.observe(document.documentElement, { childList: true, subtree: true });
start();
