import { createHash } from "node:crypto";
import { html, raw } from "hono/html";

const script = () => {
  const panel = document.querySelector<HTMLElement>("main")!;
  const endpoint = panel.dataset.endpoint!;
  const status = document.querySelector<HTMLElement>("#status")!;
  const list = document.querySelector<HTMLElement>("#pending")!;
  const signIn = document.querySelector<HTMLAnchorElement>("#sign-in")!;
  const dialog = document.querySelector<HTMLDialogElement>("#confirmation")!;
  const preview = document.querySelector<HTMLElement>("#preview")!;
  const confirm = document.querySelector<HTMLButtonElement>("#confirm")!;
  const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
  const refresh = document.querySelector<HTMLButtonElement>("#refresh")!;
  const pagination = document.querySelector<HTMLElement>("#pagination")!;
  const previous = document.querySelector<HTMLButtonElement>("#previous")!;
  const next = document.querySelector<HTMLButtonElement>("#next")!;
  const pageNumber = document.querySelector<HTMLElement>("#page-number")!;
  let selected: { id: string; version: string } | null = null;
  let page = 1;

  async function crm(body?: object) {
    const url = new URL(endpoint);
    if (!body) url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(body ? 26000 : 16000),
    });
    signIn.hidden = response.status !== 401;
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401) throw new Error("Connecte-toi au CRM, puis actualise cette liste.");
      if (response.status === 403) throw new Error("Utilise ta session propriétaire du CRM pour accéder aux validations.");
      if (response.status === 409) throw new Error("Cette proposition a changé ou a déjà été traitée. Actualise la liste.");
      throw new Error("Le CRM est indisponible. Actualise la liste avant de réessayer.");
    }
    return data;
  }

  type Item = { id: string; version: string; title: string; client: string; summary: string; channel: string; requestType: string; createdAt: string; canApprove: boolean };

  function showItem(item: Item) {
    const card = document.createElement("article");
    const context = document.createElement("p");
    context.className = "context";
    const date = new Date(item.createdAt);
    context.textContent = [item.client || "Client non identifié", !Number.isNaN(date.getTime()) ? date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : ""].filter(Boolean).join(" · ");
    const title = document.createElement("h2");
    title.textContent = item.title;
    const summary = document.createElement("p");
    summary.className = "summary";
    summary.textContent = item.summary;
    const requestInfo = document.createElement("p");
    requestInfo.className = "context";
    requestInfo.textContent = [item.channel && "Canal " + item.channel, item.requestType && "Type " + item.requestType].filter(Boolean).join(" · ");
    card.append(context, title, summary, requestInfo);
    if (item.canApprove) {
      const button = document.createElement("button");
      button.textContent = "Valider la demande";
      button.addEventListener("click", () => {
        if (confirm.disabled) return;
        selected = { id: item.id, version: item.version };
        preview.textContent = item.client + " — " + item.summary;
        dialog.showModal();
      });
      card.append(button);
    } else {
      const note = document.createElement("p");
      note.className = "context";
      note.textContent = "Cette proposition demande une revue complète dans le CRM.";
      card.append(note);
    }
    return card;
  }

  async function load(notice = "") {
    refresh.disabled = true;
    pagination.hidden = true;
    list.replaceChildren();
    status.textContent = notice || "Chargement des demandes…";
    try {
      const data: { items: Item[]; total: number; page: number; pageCount: number } = await crm();
      page = data.page;
      for (const item of data.items) list.append(showItem(item));
      const count = data.total === 0 ? "Aucune demande client en attente." :
        data.total + (data.total === 1 ? " demande en attente." : " demandes en attente.");
      pagination.hidden = data.pageCount <= 1;
      pageNumber.textContent = "Page " + page + " sur " + data.pageCount;
      previous.disabled = page <= 1;
      next.disabled = page >= data.pageCount;
      status.textContent = notice ? notice + " " + count : count;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Le CRM est indisponible.";
      status.textContent = notice ? notice + " " + message : message;
    } finally {
      refresh.disabled = false;
    }
  }

  dialog.addEventListener("close", () => { selected = null; });
  cancel.addEventListener("click", () => dialog.close());
  refresh.addEventListener("click", () => void load());
  previous.addEventListener("click", () => { page -= 1; void load(); });
  next.addEventListener("click", () => { page += 1; void load(); });
  confirm.addEventListener("click", async () => {
    if (!selected || confirm.disabled) return;
    confirm.disabled = true;
    const decision = { ...selected, confirmed: true };
    dialog.close();
    refresh.disabled = true;
    pagination.hidden = true;
    for (const button of list.querySelectorAll("button")) button.disabled = true;
    status.textContent = "Validation en cours…";
    try {
      const result = await crm(decision);
      await load(result.status === "accepted" ? "Demande validée et créée dans le CRM." : "Application partielle. Vérifie la demande dans le CRM avant toute nouvelle validation.");
    } catch (error) {
      status.textContent = error instanceof Error && error.name !== "TimeoutError" && error.name !== "TypeError"
        ? error.message : "Validation non confirmée. Actualise la liste avant de réessayer.";
    } finally {
      confirm.disabled = false;
      refresh.disabled = false;
    }
  });
  void load();
};

const browserScript = "(" + script.toString() + ")();";
const scriptHash = createHash("sha256").update(browserScript).digest("base64");

export function crmApprovalsPage(origin: string) {
  const endpoint = new URL("/api/integrations/sklubot/approvals", origin).href;
  return {
    csp: "default-src 'none'; script-src 'sha256-" + scriptHash + "'; style-src 'unsafe-inline'; connect-src " + origin + "; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    body: html`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demandes CRM en attente · Sklubot</title>
<style>
:root{color-scheme:light dark}body{margin:0;font:1rem/1.5 system-ui,sans-serif;background:Canvas;color:CanvasText}
main{width:min(46rem,calc(100% - 2rem));margin:2rem auto 4rem}h1{font-size:clamp(1.7rem,5vw,2.4rem);line-height:1.15;margin:1.3rem 0 .5rem}h2{font-size:1.1rem;margin:.5rem 0}
a{color:LinkText}button{font:inherit;border:1px solid ButtonBorder;border-radius:.6rem;padding:.55rem .85rem;color:ButtonText;background:ButtonFace;cursor:pointer}button:disabled{opacity:.55;cursor:default}
article{border:1px solid GrayText;border-radius:.8rem;margin:1rem 0;padding:1rem}.context{font-size:.875rem;margin:0 0 .4rem}.summary{white-space:pre-wrap;overflow-wrap:anywhere}
.toolbar{display:flex;align-items:center;gap:1rem;flex-wrap:wrap;margin:1rem 0}dialog{border:1px solid GrayText;border-radius:.8rem;padding:1.25rem;width:min(34rem,calc(100% - 3.5rem))}dialog::backdrop{background:#0007}
[hidden]{display:none!important}
dialog menu{display:flex;gap:.6rem;flex-wrap:wrap;padding:0;justify-content:flex-end}button:focus-visible,a:focus-visible{outline:2px solid Highlight;outline-offset:3px}
</style></head><body>
<main data-endpoint="${endpoint}">
<a href="/">Retour à Sklubot</a>
<h1>Demandes CRM en attente</h1>
<p>La validation crée la demande client dans le CRM avec ta session propriétaire.</p>
<div class="toolbar"><button id="refresh" type="button">Actualiser</button>
<a id="sign-in" href="${origin}" target="_blank" rel="noopener noreferrer" hidden>Se connecter au CRM</a></div>
<p id="status" role="status" aria-live="polite">Chargement des demandes…</p>
<section id="pending" aria-label="Demandes en attente"></section>
<nav id="pagination" class="toolbar" aria-label="Pages de demandes" hidden><button type="button" id="previous">Précédente</button><span id="page-number"></span><button type="button" id="next">Suivante</button></nav>
<dialog id="confirmation" aria-labelledby="confirm-title">
<h2 id="confirm-title">Créer cette demande dans le CRM ?</h2><p id="preview" class="summary"></p>
<menu><button type="button" id="cancel" autofocus>Annuler</button><button type="button" id="confirm">Confirmer la validation</button></menu>
</dialog>
</main><script>${raw(browserScript)}</script></body></html>`,
  };
}
