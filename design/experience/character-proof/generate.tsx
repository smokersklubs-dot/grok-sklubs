/**
 * Static SSR proof of the real Sklubot Character component.
 * Build with build.mjs. No application source is changed and no browser is used.
 * The tiny document collector captures the component's own generated CSS during module loading:
 * mouth-dot arrangements and Muse paths must come from the component, not from a redrawn copy.
 */
import { renderToStaticMarkup } from 'react-dom/server';
import type { ComponentType } from 'react';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CharacterProps, CharacterBot } from '../../../web/src/components/Character';

const sizes = [24, 40, 80] as const;
type Profile = { id: string; name: string; description: string; source: string; bot: CharacterBot };

const families: Profile[] = [
  { id: 'mascot', name: 'Mascotte', description: 'Galet · indigo · gros yeux', source: 'Profil de comparaison, valeurs par défaut du produit', bot: { name: 'Mascotte', shape: 'pebble', color: 'indigo', character: { type: 'mascot' } } },
  { id: 'dots', name: 'Points', description: 'Disque · teal · visage de points', source: 'Profil de comparaison de la famille Points', bot: { name: 'Points', shape: 'circle', color: 'teal', character: { type: 'dots' } } },
  { id: 'muse', name: 'Muse', description: 'Lumière · plum · halo', source: 'Profil de comparaison de la famille Muse', bot: { name: 'Muse', shape: 'circle', color: 'plum', character: { type: 'muse' } } },
];

// The three existing definitions are copied as configuration data, never as graphic markup.
// Their sources are shown on the page and recorded in the README.
const juno: Profile[] = [
  { id: 'signup', name: 'À l’inscription', description: 'Galet · indigo · gros yeux · aucun accessoire', source: 'server/src/routes.ts + DEFAULT_CHARACTER', bot: { name: 'Juno', shape: 'pebble', color: 'indigo' } },
  { id: 'promo', name: 'Dans la promotion', description: 'Cercle · indigo · yeux ronds · antenne · joues', source: 'marketing/promo/src/build/extract-characters.tsx', bot: { name: 'Juno', shape: 'circle', color: 'indigo', character: { eyes: 'round', accessory: 'antenna', cheeks: true } } },
  { id: 'fixture', name: 'Dans la galerie', description: 'Mochi · ember · gros yeux · casque · joues', source: 'web/src/dev/commandFixtures.ts — données fictives', bot: { name: 'Juno', shape: 'mochi', color: 'ember', character: { accessory: 'headset', cheeks: true } } },
];

const pageCss = `
*{box-sizing:border-box}
html{scroll-behavior:auto}
body{margin:0;background:#f4f2ee;color:#1e2024;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:15px;line-height:1.5}
a{color:inherit;text-underline-offset:3px}
.proof-page{max-width:1440px;margin:0 auto;padding:52px 44px 40px}
.proof-header{display:grid;grid-template-columns:minmax(0,1fr) 280px;gap:42px;align-items:end;border-bottom:1px solid #cdc8bd;padding-bottom:28px;margin-bottom:34px}
.proof-kicker{font-size:11px;letter-spacing:.16em;text-transform:uppercase;font-weight:750;color:#8e4c2b;margin:0 0 10px}
h1{font-size:clamp(30px,3.2vw,46px);font-weight:650;line-height:1.08;letter-spacing:-.045em;margin:0 0 15px}
.proof-intro{max-width:760px;font-size:16px;line-height:1.55;color:#5a5f67;margin:0}
.proof-meta{border-left:2px solid #d9c3ad;padding-left:18px;font-size:12px;line-height:1.7;color:#5a5f67}
.proof-meta strong{display:block;color:#1e2024;font-size:13px;margin-bottom:3px}
.proof-nav{display:flex;flex-wrap:wrap;gap:8px 22px;font-size:12px;margin-top:15px}
.proof-section{margin-bottom:38px;scroll-margin-top:20px}
.proof-section-title{display:flex;align-items:baseline;gap:14px;margin:0 0 7px}
.proof-section-title span{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;color:#8a705c;font-size:12px}
h2{font-size:23px;line-height:1.2;letter-spacing:-.025em;font-weight:650;margin:0}
.proof-section-lead{margin:0 0 19px;color:#5a5f67;font-size:13px;max-width:1000px}
.proof-pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}
.proof-theme{border:1px solid var(--border);border-radius:18px;overflow:hidden;background:var(--surface);color:var(--text);font-family:var(--font);box-shadow:0 1px 2px rgba(20,20,20,.035)}
.proof-panel-header{display:flex;align-items:center;justify-content:space-between;padding:18px 20px 13px;gap:20px;background:var(--bg)}
.proof-panel-header h3{font-size:13px;font-weight:650;margin:0}
.proof-panel-header p{font-size:11px;margin:0;color:var(--text-3)}
.proof-table{width:100%;border-collapse:collapse;table-layout:fixed}
.proof-table col.profile{width:34%}
.proof-table col.sample{width:22%}
.proof-table thead th{text-align:center;font-size:11px;font-weight:650;color:var(--text-3);padding:10px 0;border-bottom:1px solid var(--border);background:var(--bg)}
.proof-table thead th:first-child{text-align:left;padding-left:20px}
.proof-table tbody tr+tr{border-top:1px solid var(--border)}
.proof-row-title{text-align:left;font-weight:500;vertical-align:middle;padding:20px 10px 20px 20px}
.proof-row-title strong{display:block;font-size:14px;font-weight:650;margin-bottom:5px}
.proof-row-title span{display:block;font-size:11px;line-height:1.5;color:var(--text-3)}
.proof-table td{padding:8px 0;vertical-align:middle}
.proof-glyph{height:112px;display:grid;place-items:center;isolation:isolate}
.proof-panel-note{margin:0;padding:13px 20px 15px;border-top:1px solid var(--border);font-size:11px;line-height:1.5;color:var(--text-3);background:var(--bg)}
.proof-juno .proof-row-title{padding-top:20px;padding-bottom:20px}
.proof-juno .proof-glyph{height:120px}
.proof-source-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}
.proof-source{padding:15px 16px;border:1px solid #e0d9cf;border-radius:12px;background:#faf8f4;min-width:0}
.proof-source strong{font-size:12px;display:block;margin-bottom:4px}
.proof-source code{font-size:10px;line-height:1.5;overflow-wrap:anywhere;color:#696d73;display:block}
.proof-method{display:grid;grid-template-columns:1fr 1fr;gap:26px;border-top:1px solid #cdc8bd;padding-top:23px}
.proof-method h2{font-size:15px;letter-spacing:0;margin:0 0 8px}
.proof-method p,.proof-method ul{margin:0;color:#5a5f67;font-size:12px;line-height:1.7}
.proof-method ul{padding-left:17px}
.proof-code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;overflow-wrap:anywhere}
.proof-footer{margin-top:25px;padding-top:14px;border-top:1px solid #e4e0d8;color:#696d73;font-size:10px;display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap}
/* Static proof: CSS poses remain, but every animation and transition is stopped. */
.proof-page .chr,.proof-page .chr *,.proof-page .chr::before{animation:none!important;transition:none!important}
@media(max-width:1000px){.proof-page{padding:30px 24px}.proof-header{grid-template-columns:1fr;gap:20px}.proof-meta{max-width:650px}.proof-pair{grid-template-columns:1fr}.proof-source-list{grid-template-columns:1fr}.proof-method{grid-template-columns:1fr}}
@media(max-width:480px){.proof-page{padding:24px 12px}h1{font-size:32px}.proof-panel-header{padding:16px 13px}.proof-row-title{padding-left:13px}.proof-row-title strong{font-size:12px}.proof-row-title span{font-size:10px}.proof-table thead th:first-child{padding-left:13px}.proof-table col.profile{width:32%}.proof-table col.sample{width:22.666%}.proof-glyph{height:105px}.proof-panel-header p{font-size:10px}}
@media print{body{background:white}.proof-page{max-width:none;padding:14mm 8mm}.proof-header{margin-bottom:20px}.proof-nav{display:none}.proof-section,.proof-theme,.proof-method{break-inside:avoid}.proof-pair{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.proof-theme{-webkit-print-color-adjust:exact;print-color-adjust:exact}.proof-row-title{padding-left:12px}.proof-glyph{height:105px}}
`;

function Panel({ Character, profiles, theme, mode }: { Character: ComponentType<CharacterProps>; profiles: Profile[]; theme: 'light' | 'dark'; mode: 'families' | 'juno' }) {
  return <article className={`proof-theme ${mode === 'juno' ? 'proof-juno' : ''}`} data-theme={theme} aria-label={`${mode === 'juno' ? 'Variantes de Juno' : 'Trois familles'}, thème ${theme === 'light' ? 'clair' : 'sombre'}`}>
    <header className="proof-panel-header"><h3>{theme === 'light' ? 'Thème clair' : 'Thème sombre'}</h3><p>Au repos · dimensions CSS réelles</p></header>
    <table className="proof-table">
      <colgroup><col className="profile" />{sizes.map(size => <col key={size} className="sample" />)}</colgroup>
      <thead><tr><th scope="col">{mode === 'juno' ? 'Définition existante' : 'Famille'}</th>{sizes.map(size => <th scope="col" key={size}>{size} px</th>)}</tr></thead>
      <tbody>{profiles.map(profile => <tr key={profile.id} data-profile={profile.id}>
        <th scope="row" className="proof-row-title"><strong>{profile.name}</strong><span>{profile.description}</span></th>
        {sizes.map(size => <td key={size} data-size={size}><div className="proof-glyph"><Character bot={profile.bot} size={size} state="idle" label={null} interactive={false} /></div></td>)}
      </tr>)}</tbody>
    </table>
    <p className="proof-panel-note">{mode === 'juno' ? 'Même nom, trois apparences présentes dans le dépôt. Ces variantes sont montrées comme des références à harmoniser.' : 'Aucune mise à l’échelle des SVG après rendu. Les différences de détail proviennent du composant et de ses seuils de taille.'}</p>
  </article>;
}

function Proof({ Character, revision, componentHash }: { Character: ComponentType<CharacterProps>; revision: string; componentHash: string }) {
  return <main className="proof-page">
    <header className="proof-header">
      <div><p className="proof-kicker">Sklubot · étude des personnages</p><h1>Personnages, tailles et identité</h1><p className="proof-intro">Une planche de comparaison issue du composant réel de l’application. Trois familles aux tailles 24, 40 et 80 px, puis les définitions existantes de Juno.</p><nav className="proof-nav" aria-label="Sections"><a href="#familles">Les trois familles</a><a href="#juno">Les variantes de Juno</a><a href="#methode">Source et méthode</a></nav></div>
      <div className="proof-meta"><strong>Référence statique non approuvée</strong>État : au repos<br />Rendu : SVG produit par React SSR<br />Animation, voix et interaction : non évaluées</div>
    </header>
    <section id="familles" className="proof-section"><div className="proof-section-title"><span>01</span><h2>Les trois familles</h2></div><p className="proof-section-lead">Mascotte, Points et Muse conservent leurs géométries, leurs matières et leurs couleurs de produit. Les jetons clair et sombre sont ceux de l’application.</p><div className="proof-pair">{(['light','dark'] as const).map(theme => <Panel key={theme} Character={Character} profiles={families} theme={theme} mode="families" />)}</div></section>
    <section id="juno" className="proof-section"><div className="proof-section-title"><span>02</span><h2>Juno change d’apparence selon le support</h2></div><p className="proof-section-lead">Configurations de l’inscription, de la promotion et de la galerie de démonstration. Les trois sont rendues ici dans le même état pour isoler les différences d’identité.</p><div className="proof-pair">{(['light','dark'] as const).map(theme => <Panel key={theme} Character={Character} profiles={juno} theme={theme} mode="juno" />)}</div><div className="proof-source-list">{juno.map(profile => <div className="proof-source" key={profile.id}><strong>{profile.name}</strong><code>{profile.source}</code></div>)}</div></section>
    <section id="methode" className="proof-method"><div><h2>Composant et styles d’origine</h2><p><span className="proof-code">web/src/components/Character.tsx</span><br />Les SVG sont produits par <span className="proof-code">renderToStaticMarkup</span>. Les styles de personnage, les règles CSS générées par le composant et les jetons du produit sont intégrés dans ce fichier. Les sélecteurs de thème sont simplement limités à chaque panneau pour montrer clair et sombre ensemble.</p></div><div><h2>Lecture de cette planche</h2><ul><li>Les tailles affichées sont 24, 40 et 80 pixels CSS, sans agrandissement artificiel.</li><li>Les animations et transitions sont figées. Aucun effet JavaScript ni appel audio n’est lancé dans la page.</li><li>La planche permet de comparer les formes et les détails. Elle ne valide pas l’animation, l’accessibilité complète ni le rendu sur tous les appareils.</li><li>Une identité de référence reste à choisir pour Juno. Les données de la galerie sont fictives.</li></ul></div></section>
    <footer className="proof-footer"><span>Base du dépôt : {revision} · composant SHA-256 : {componentHash.slice(0,16)}</span><span>Généré à partir du code Sklubot · aucune image raster ajoutée</span></footer>
  </main>;
}

async function main() {
  const root = process.argv[2];
  const output = process.argv[3];
  if (!root || !output) throw new Error('Utiliser build.mjs pour générer la planche.');
  const collected: string[] = [];
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const collector = {
    documentElement: { lang: 'fr', setAttribute() {} },
    getElementById() { return null; },
    createElement(tag: string) { if (tag !== 'style') throw new Error(`Élément inattendu pendant la collecte CSS : ${tag}`); return { id: '', textContent: '' }; },
    head: { appendChild(element: { id: string; textContent: string }) { if (element.id !== 'chr-generated') throw new Error(`Style inattendu : ${element.id}`); collected.push(element.textContent); } },
    visibilityState: 'hidden',
  };
  Object.defineProperty(globalThis, 'document', { value: collector, configurable: true });
  let Character: ComponentType<CharacterProps>;
  try {
    Character = (await import('../../../web/src/components/Character')).Character;
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
  }
  const generatedCss = collected.join('\n');
  if (!generatedCss.includes('.chr.type-dots.st-idle .dt-m0{--x:-13;') || !generatedCss.includes('@keyframes chr-mu-flow')) throw new Error('CSS dynamique du composant incomplet ; ne pas produire une approximation.');
  const read = (path: string) => readFileSync(join(root,path),'utf8');
  const componentSource = read('web/src/components/Character.tsx');
  const componentHash = createHash('sha256').update(componentSource).digest('hex');
  const tokens = read('web/src/styles/tokens.css').replaceAll(':root[data-theme="dark"]', '.proof-theme[data-theme="dark"]').replaceAll(':root', '.proof-theme');
  const characters = read('web/src/styles/character.css').replaceAll(':root[data-theme="dark"]', '.proof-theme[data-theme="dark"]');
  const avatarBase = read('web/src/styles/base.css').split('\n').filter(line => /^\.avatar(?:\s|[.-])/.test(line)).join('\n');
  if (!avatarBase.includes('.avatar {') || !avatarBase.includes('.avatar svg')) throw new Error('Styles de base de l’avatar introuvables.');
  const revision = execFileSync('git',['rev-parse','--short=12','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  const markup = renderToStaticMarkup(<Proof Character={Character!} revision={revision} componentHash={componentHash} />, { identifierPrefix: 'sklubot-proof-' });
  const css = [`/* Jetons du produit, limités aux panneaux. */\n${tokens}`,`/* Base avatar : extraite de base.css. */\n${avatarBase}`,`/* Styles du vrai composant. */\n${characters}`,`/* CSS généré par Character.tsx, collecté sans navigateur. */\n${generatedCss}`,`/* Présentation de la planche et immobilisation explicite. */\n${pageCss}`].join('\n\n');
  const html = `<!doctype html>\n<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><meta name="description" content="Planche statique des vrais personnages Sklubot, aux tailles 24, 40 et 80 px, en clair et sombre."><title>Sklubot — planche des personnages</title><style>\n${css}\n</style></head><body>${markup}</body></html>\n`;
  writeFileSync(output,html,'utf8');
  console.log(JSON.stringify({output,profiles:families.length+juno.length,characters:36,sizes,themes:['light','dark'],state:'idle',generatedCssCollected:true,componentHash,bytes:Buffer.byteLength(html)}));
}
main().catch(error => { console.error(error); process.exitCode=1; });
