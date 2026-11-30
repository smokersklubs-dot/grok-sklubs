import { BOTS, STATES, FluidAvatar, renderStaticAvatar } from './fluid.js';

const $ = selector => document.querySelector(selector);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointer = window.matchMedia('(hover: none)');
const ui = { selected: BOTS[0].id, state: 'idle', intensity: 0.65, motion: true, theme: 'dark' };
const rosterInstances = [];
let mainAvatar;
let announcementTimer;

const ICONS = {
  idle: '<path d="M7 9v5m10-5v5"/>',
  curious: '<path d="M7 10v4m10-8v7"/>',
  focused: '<path d="M5 9h5m4 0h5M7 12v3m10-3v3"/>',
  joyful: '<path d="M4 14c1-5 5-5 7 0m2 0c1-5 5-5 7 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  moon: '<path d="M21 12.8A9 9 0 0 1 11.2 3 9 9 0 1 0 21 12.8Z"/>'
};
const STATUS_COPY = {
  idle: 'Une présence tranquille',
  curious: 'Un regard qui vous suit',
  focused: 'Toute son attention',
  joyful: 'Un peu de joie dans le mouvement'
};

const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const icon = (name, size = 16) => '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+ICONS[name]+'</svg>';
const selectedBot = () => BOTS.find(bot => bot.id === ui.selected);
const selectedState = () => STATES.find(state => state.id === ui.state) || STATES[0];
const motionEnabled = () => ui.motion && !reducedMotion.matches;

function setRadio(button, active) {
  button.setAttribute('aria-checked', String(active));
  button.tabIndex = active ? 0 : -1;
}

function announce(message) {
  window.clearTimeout(announcementTimer);
  $('#announcement').textContent = message;
  announcementTimer = window.setTimeout(() => { $('#announcement').textContent = ''; }, 2800);
}

function buildControls() {
  $('#bot-options').innerHTML = BOTS.map(bot =>
    '<button class="bot-choice" type="button" role="radio" aria-checked="false" tabindex="-1" data-bot-choice="'+bot.id+'" aria-label="Choisir '+escapeHTML(bot.name)+'">'+
      '<span class="choice-avatar" aria-hidden="true">'+renderStaticAvatar({ id: bot.id, state: 'idle', size: 46 })+'</span>'+
      '<span class="choice-name">'+escapeHTML(bot.name)+'</span>'+
    '</button>'
  ).join('');
  $('#mood-options').innerHTML = STATES.map(state =>
    '<button class="mood-button" type="button" role="radio" aria-checked="false" tabindex="-1" data-mood="'+state.id+'">'+icon(state.id)+'<span>'+escapeHTML(state.label)+'</span></button>'
  ).join('');
}

function renderControls() {
  const bot = selectedBot();
  const state = selectedState();
  $('#bot-name').textContent = bot.name;
  $('#bot-description').textContent = bot.description;
  $('#mood-description').textContent = state.description;
  $('#stage-status').textContent = STATUS_COPY[state.id];
  $('#export-svg').setAttribute('aria-label', 'Télécharger '+bot.name+' en SVG statique dans son expression actuelle');
  document.querySelectorAll('[data-bot-choice]').forEach(button => setRadio(button, button.dataset.botChoice === ui.selected));
  document.querySelectorAll('[data-mood]').forEach(button => setRadio(button, button.dataset.mood === ui.state));
  $('#intensity').value = Math.round(ui.intensity * 100);
  $('#intensity-value').textContent = Math.round(ui.intensity * 100)+' %';
  $('#motion-toggle').checked = motionEnabled();
  $('#motion-toggle').disabled = reducedMotion.matches;
  $('#motion-status').textContent = motionEnabled() ? 'En mouvement' : 'En pause';
  $('#motion-note').textContent = reducedMotion.matches ? 'Mouvement réduit selon le réglage de votre appareil.' : '';
  $('#replay').disabled = !motionEnabled();
  $('#replay').setAttribute('aria-label', 'Relancer le mouvement de '+bot.name);
  $('#touch-hint span').textContent = coarsePointer.matches ? 'Posez le doigt sur la forme, puis relâchez.' : 'Approchez le pointeur. Appuyez, puis relâchez.';
}

function updateMainAvatar() {
  mainAvatar.set({ id: ui.selected, state: ui.state, intensity: ui.intensity, motion: motionEnabled() });
}

function renderRoster() {
  rosterInstances.splice(0).forEach(instance => instance.destroy());
  const start = BOTS.findIndex(bot => bot.id === ui.selected);
  const bots = [0, 1, 2].map(offset => BOTS[(start + offset) % BOTS.length]);
  $('#agent-list').innerHTML = bots.map((bot, index) =>
    '<div class="agent-row"><span class="agent-avatar" id="roster-avatar-'+index+'" aria-hidden="true"></span>'+
      '<span class="agent-copy"><strong class="agent-name">'+escapeHTML(bot.name)+'</strong><span class="agent-status">'+(index === 0 ? selectedState().label : (index === 1 ? 'Concentré' : 'Repos'))+'</span></span>'+
      '<span class="agent-state-dot" aria-hidden="true"></span></div>'
  ).join('');
  bots.forEach((bot, index) => rosterInstances.push(new FluidAvatar($('#roster-avatar-'+index), {
    id: bot.id,
    state: index === 0 ? ui.state : (index === 1 ? 'focused' : 'idle'),
    size: 32,
    interactive: false,
    decorative: true,
    motion: motionEnabled(),
    intensity: ui.intensity * 0.45
  })));
}

function selectBot(id) {
  if (!BOTS.some(bot => bot.id === id)) return;
  ui.selected = id;
  renderControls();
  updateMainAvatar();
  renderRoster();
}

function selectState(id) {
  if (!STATES.some(state => state.id === id)) return;
  ui.state = id;
  renderControls();
  updateMainAvatar();
  renderRoster();
}

function refreshMotion() {
  renderControls();
  updateMainAvatar();
  rosterInstances.forEach(instance => instance.set({ motion: motionEnabled(), intensity: ui.intensity * 0.45 }));
}

function toggleTheme() {
  ui.theme = ui.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = ui.theme;
  $('#theme-toggle').innerHTML = icon(ui.theme === 'dark' ? 'sun' : 'moon', 19);
  $('#theme-toggle').setAttribute('aria-label', ui.theme === 'dark' ? 'Activer le thème clair' : 'Activer le thème sombre');
  $('#theme-toggle').setAttribute('aria-pressed', String(ui.theme === 'light'));
}

function exportCurrentSVG() {
  const bot = selectedBot();
  const blob = new Blob([mainAvatar.toSVG()], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = bot.id+'-'+ui.state+'.svg';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
  announce('Image SVG statique de '+bot.name+' préparée.');
}

function radioKeyboard(container, selector, choose, columns) {
  container.addEventListener('keydown', event => {
    const buttons = [...container.querySelectorAll(selector)];
    const current = buttons.indexOf(event.target);
    if (current < 0) return;
    let next;
    if (event.key === 'ArrowRight') next = current + 1;
    else if (event.key === 'ArrowLeft') next = current - 1;
    else if (event.key === 'ArrowDown') next = current + columns;
    else if (event.key === 'ArrowUp') next = current - columns;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    else return;
    event.preventDefault();
    next = (next + buttons.length) % buttons.length;
    choose(buttons[next]);
    buttons[next].focus();
  });
}

buildControls();
$('#theme-toggle').innerHTML = icon('sun', 19);
mainAvatar = new FluidAvatar($('#hero-avatar'), { id: ui.selected, state: ui.state, size: 370, interactive: true, decorative: false, motion: motionEnabled(), intensity: ui.intensity });
renderControls();
renderRoster();

$('#bot-options').addEventListener('click', event => {
  const button = event.target.closest('[data-bot-choice]');
  if (button) selectBot(button.dataset.botChoice);
});
$('#mood-options').addEventListener('click', event => {
  const button = event.target.closest('[data-mood]');
  if (button) selectState(button.dataset.mood);
});
radioKeyboard($('#bot-options'), '[data-bot-choice]', button => selectBot(button.dataset.botChoice), 4);
radioKeyboard($('#mood-options'), '[data-mood]', button => selectState(button.dataset.mood), 2);
$('#intensity').addEventListener('input', event => {
  ui.intensity = Number(event.target.value) / 100;
  $('#intensity-value').textContent = Math.round(ui.intensity * 100)+' %';
  updateMainAvatar();
  rosterInstances.forEach(instance => instance.set({ intensity: ui.intensity * 0.45 }));
});
$('#motion-toggle').addEventListener('change', event => { ui.motion = event.target.checked; refreshMotion(); });
$('#replay').addEventListener('click', () => { if (motionEnabled()) mainAvatar.pulse(); });
$('#theme-toggle').addEventListener('click', toggleTheme);
$('#export-svg').addEventListener('click', exportCurrentSVG);
if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', refreshMotion);
else reducedMotion.addListener(refreshMotion);
if (coarsePointer.addEventListener) coarsePointer.addEventListener('change', renderControls);
else coarsePointer.addListener(renderControls);
