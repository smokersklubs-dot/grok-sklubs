// Sklubot extension panel: talk to ONE bot (the active profile) through the Bot API
// (server/src/botapi.ts) — send a message, optionally with a screenshot of the current tab,
// then show the reply. Profiles are per-bot pairings (server address + the bot's own API key);
// switching profile switches bot. The key never leaves this browser except to that server.
const $ = (id) => document.getElementById(id);
const els = {
  profile: $("profile"), url: $("url"), key: $("key"), label: $("label"),
  who: $("who"), text: $("text"), capture: $("capture"), shot: $("shot"),
  seltext: $("seltext"), grabSelection: $("grabSelection"),
  send: $("send"), reply: $("reply"), error: $("error"),
};

let state = { profiles: [], active: -1, screenshot: null, selectedText: "" };

function showError(msg) {
  els.error.textContent = msg ?? "";
  els.error.hidden = !msg;
}
function showReply(text) {
  els.reply.textContent = text;
  els.reply.hidden = false;
}

async function loadState() {
  const stored = await chrome.storage.local.get({ profiles: [], active: -1 });
  state.profiles = Array.isArray(stored.profiles) ? stored.profiles : [];
  state.active = typeof stored.active === "number" ? stored.active : -1;
  const session = await chrome.storage.session.get({ pendingScreenshot: null });
  if (session.pendingScreenshot?.dataUrl) {
    state.screenshot = session.pendingScreenshot.dataUrl;
    els.shot.src = state.screenshot;
    els.shot.hidden = false;
    els.capture.checked = true;
    await chrome.storage.session.remove("pendingScreenshot");
  }
  renderProfiles();
  await refreshWho();
}

function renderProfiles() {
  els.profile.replaceChildren();
  state.profiles.forEach((p, i) => {
    const opt = document.createElement("option");
    opt.value = String(i);
    opt.textContent = p.label || p.url || `Profil ${i + 1}`;
    els.profile.append(opt);
  });
  if (!state.profiles.length) {
    const opt = document.createElement("option");
    opt.value = "-1";
    opt.textContent = "Aucun profil — enregistre-en un ci-dessous";
    els.profile.append(opt);
  }
  els.profile.value = String(state.active);
  const p = state.profiles[state.active];
  els.url.value = p?.url ?? "";
  els.key.value = p?.key ?? "";
  els.label.value = p?.label ?? "";
}

async function saveState() {
  await chrome.storage.local.set({ profiles: state.profiles, active: state.active });
}

function currentTarget() {
  const url = els.url.value.trim().replace(/\/+$/, "");
  const key = els.key.value.trim();
  if (!url) throw new Error("Indique l'adresse de ton serveur Sklubot.");
  if (!key.startsWith("sk_bot_")) throw new Error("Indique la clé API du bot (sk_bot_…).");
  return { url, key };
}

async function apiCall(pathName, init = {}) {
  const { url, key } = currentTarget();
  const res = await fetch(`${url}/api/v1${pathName}`, {
    ...init,
    headers: { authorization: `Bearer ${key}`, ...(init.body instanceof FormData ? {} : { "content-type": "application/json" }), ...(init.headers ?? {}) },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
  return json;
}

async function refreshWho() {
  els.who.hidden = true;
  if (state.active < 0) return;
  try {
    const info = await apiCall("/bot");
    els.who.textContent = `Bot : ${info.bot.name}${info.bot.paused ? " (en pause)" : ""}${info.bot.busy ? " (travaille…)" : ""}`;
    els.who.hidden = false;
  } catch {
    // Settings may be half-typed; the send button will surface the real error.
  }
}

async function captureTab() {
  return chrome.tabs.captureVisibleTab(chrome.windows.WINDOW_ID_CURRENT, { format: "png" });
}

async function send() {
  showError(null);
  els.reply.hidden = true;
  const text = els.text.value.trim();
  if (!text && !els.capture.checked && !state.selectedText) { showError("Écris un message, ou demande la capture de l'onglet."); return; }
  els.send.disabled = true;
  els.send.textContent = "Envoi…";
  try {
    const attachments = [];
    if (els.capture.checked) {
      const dataUrl = state.screenshot ?? (await captureTab());
      state.screenshot = dataUrl;
      els.shot.src = dataUrl;
      els.shot.hidden = false;
      const blob = await (await fetch(dataUrl)).blob();
      const form = new FormData();
      form.append("file", new File([blob], "capture-onglet.png", { type: "image/png" }));
      const up = await apiCall("/bot/attachments", { method: "POST", body: form });
      attachments.push({ path: up.attachment.path });
    }
    if (state.selectedText) {
      const form = new FormData();
      form.append("file", new File([state.selectedText], "texte-selectionne.txt", { type: "text/plain" }));
      const up = await apiCall("/bot/attachments", { method: "POST", body: form });
      attachments.push({ path: up.attachment.path });
    }
    const sent = await apiCall("/bot/messages", {
      method: "POST",
      body: JSON.stringify({ text: text || "(capture de l'onglet)", attachments: attachments.length ? attachments : undefined }),
    });
    els.text.value = "";
    state.selectedText = "";
    els.seltext.hidden = true;
    els.seltext.textContent = "";
    // Wait for the reply (the Bot API long-poll), a few rounds.
    let stateReply = null;
    for (let round = 0; round < 6; round++) {
      stateReply = await apiCall(`/bot/messages/${sent.seq}/wait?timeout=20`);
      if (stateReply.status !== "working") break;
      els.send.textContent = "Le bot travaille…";
    }
    if (stateReply.status === "done" && stateReply.reply) showReply(stateReply.reply);
    else if (stateReply.status === "needs_approval") showReply("Le bot attend ton accord dans Sklubot (sa réponse arrivera après).");
    else if (stateReply.status === "paused") showReply("Le bot est en pause.");
    else if (stateReply.status === "no_reply") showReply("Le bot a fini sans écrire — regarde la discussion dans Sklubot.");
    else showReply("Le bot travaille encore — sa réponse arrivera dans la discussion Sklubot.");
  } catch (e) {
    showError(String(e?.message ?? e));
  } finally {
    els.send.disabled = false;
    els.send.textContent = "Envoyer au bot";
  }
}

els.profile.addEventListener("change", async () => {
  state.active = Number(els.profile.value);
  await saveState();
  renderProfiles();
  await refreshWho();
});

$("save").addEventListener("click", async () => {
  showError(null);
  try {
    const { url, key } = currentTarget();
    const label = els.label.value.trim();
    const existing = state.profiles.findIndex((p) => p.key === key && p.url === url);
    const profile = { label, url, key };
    if (existing >= 0) state.profiles[existing] = profile;
    else state.profiles.push(profile);
    state.active = state.profiles.indexOf(profile);
    await saveState();
    renderProfiles();
    await refreshWho();
  } catch (e) {
    showError(String(e?.message ?? e));
  }
});

$("forget").addEventListener("click", async () => {
  if (state.active < 0) return;
  state.profiles.splice(state.active, 1);
  state.active = state.profiles.length ? 0 : -1;
  await saveState();
  renderProfiles();
  await refreshWho();
});

els.grabSelection.addEventListener("click", async () => {
  showError(null);
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("Aucun onglet actif.");
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (window.getSelection()?.toString() ?? "").slice(0, 20000),
    });
    const picked = String(injected?.result ?? "").trim();
    if (!picked) { showError("Sélectionne d'abord du texte dans la page, puis réessaie."); return; }
    state.selectedText = picked;
    els.seltext.textContent = picked;
    els.seltext.hidden = false;
  } catch (e) {
    showError("Texte sélectionné illisible sur cet onglet (page interne du navigateur ?).");
  }
});

els.send.addEventListener("click", () => void send());
els.capture.addEventListener("change", async () => {
  if (!els.capture.checked) return;
  try {
    state.screenshot = await captureTab();
    els.shot.src = state.screenshot;
    els.shot.hidden = false;
  } catch {
    els.capture.checked = false;
    showError("Capture refusée pour cet onglet (page interne du navigateur ?).");
  }
});

void loadState();
