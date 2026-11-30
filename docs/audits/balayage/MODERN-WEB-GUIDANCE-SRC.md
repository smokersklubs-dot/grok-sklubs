# Balayage ligne par ligne : AUDIT-MODERN-WEB-GUIDANCE-SRC (GoogleChrome/modern-web-guidance-src)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le dépôt source n'a pas été ouvert : tout vient de `AUDIT-MODERN-WEB-GUIDANCE-SRC.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu les 30 lignes PARTIEL, MANQUANT ou IDÉE des deux tableaux (15 familles de guides, 15 lignes « outil »), les 4 écarts du § 4, et les 8 lignes NON REPRIS. Soit **42 lignes : 15 FAIT, 15 PARTIEL, 4 MANQUE, 8 ÉCARTÉ**. Les 9 points du § 5 « À faire » sont couverts par ces lignes (le n° 7 était déjà noté FAIT dans l'audit, je l'ai revu : manifeste et notifications de l'appli web présents).

En clair : l'essentiel est là. Une compétence « Guides des composants web » (une vingtaine de guides condensés, CC BY 4.0 avec attribution) dit comment faire une fenêtre de dialogue, un menu, des onglets, un accordéon, une info-bulle, une notification, un carrousel, un menu de téléphone, un interrupteur, des formulaires et le mode sombre « en HTML natif d'abord, avec solution de repli » ; l'outil `guide_search` y trouve la bonne règle ; le contrôle automatique de `page_publish` vérifie viewport, mouvement réduit, focus, captures 390 et 1280 px, et les empreintes `integrity` des fichiers CDN. Ce qui manque : beaucoup de familles ne sont couvertes qu'en partie (transitions de vue, glisser-déposer, en-têtes collants, container queries, annonces `aria-live`, performance des scripts), aucune donnée de prise en charge par navigateur (Baseline), et deux règles du contrôle (`innerHTML` avec des données, `div` cliquable sans rôle).

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| T5, Écart n° 3, À faire n° 4 | Savoir si une fonction CSS marche sur l'iPhone d'un client | Fonctions récentes marquées « (récent) » avec repli, consigne « vérifie sur MDN avec web_fetch » (`server/skills-library/guides-composants-web/SKILL.fr.md`) ; `guide_search` dit si une règle est récente (`server/src/agent/guidesearch.ts`) | Aucune donnée de prise en charge intégrée (paquet `web-features` absent, grep « baseline » : rien) | oui | M |
| T7, À faire n° 3 | Contrôle du code à la publication d'une page | `server/src/pagecheck.ts` (viewport, mouvement réduit, focus, `transition: all`, `100vw`, couleurs, JSON-LD) ; `server/src/cdnintegrity.ts` (CDN sans empreinte) | Pas de règle « `innerHTML` rempli avec des données » ni « `div` cliquable sans rôle » | oui | S |
| G1 | Composants d'interface | 12 composants dans « Guides des composants web » (dialogue, panneau, menu, info-bulle, toast, menu latéral, accordéon, onglets, carrousel, tableau sur téléphone, bouton Copier, interrupteur) | Pas de squelette de chargement, barre de progression, fil d'Ariane, grille de données, visite guidée, table des matières, menu contextuel, barre d'outils | peu | S |
| G2 | Comportements (animations, gestes) | Blocage du défilement sous une fenêtre (guide « dialogue ») | Transitions de vue, glisser-déposer, animations d'entrée / sortie, défilement raconté : rien (grep : rien) | peu | S |
| G3 | Petits éléments (en-tête collant, progression de lecture) | Info-bulle, tableau sur téléphone, ancrage CSS pour un menu | En-têtes collants, indicateur de progression de lecture, en-tête qui rétrécit, puces personnalisées | peu | S |
| G5 | CSS moderne | `clamp()` dans « Pages soignées » et « Règles de mise en page » | Container queries, `:has()`, `@supports`, `@scope` : rien (grep : rien) | peu | S |
| G6 | Couleurs et typographie modernes | `oklch` (« Thèmes sans marque »), `light-dark()` (guide « mode sombre »), police de repli stable | `text-wrap: balance`, `contrast-color()`, dégradés de bordure : rien | peu | S |
| G7 | Annoncer une erreur aux lecteurs d'écran | Erreur reliée au champ par `aria-describedby`, texte à 200 % | Pas de consigne `aria-live` / `role="alert"` pour annoncer une erreur ou un contenu nouveau (grep : seulement « Présentations ») | oui | S |
| G8 | Pages rapides (scripts lourds) | Priorité des images et polices (guide « Thème et performance ») ; mesure Lighthouse (`page_audit`) | Découper les tâches longues, `scheduler.yield`, causes d'une réaction lente, prérendu de la page suivante : rien | peu | S |
| G18 | Fiches « quoi faire quand le navigateur ne sait pas » | Repli écrit à côté de chaque fonction « (récent) » dans le guide | Les 20 fiches par fonction ne sont pas reprises (ex. `accent-color`, `focusgroup`, interest invokers) | peu | S |
| G16, T23 | Pages utilisables par d'autres agents IA (WebMCP, formulaires « agentiques ») | « Utilisable par des agents » dans `skills-library/seo-visibilite-ia/` § 4 (vrais noms de boutons, contenu dans le HTML) | WebMCP et formulaires agentiques : rien (grep : rien) | peu | S |
| T1 | Règle « avant un composant interactif, lis le guide » | L'outil `guide_search` est toujours offert et sa description liste les composants (`guidesearch.ts` l.51) | La phrase n'est pas dans « Pages soignées » ; aucune compétence de page ne renvoie à `guide_search` (grep : rien) | peu | S |
| T17 | Indexer les morceaux avec leur titre et leur famille pour mieux les retrouver | `guide_search` cherche dans la famille, le titre et le texte de chaque entrée | Pas fait pour la recherche de mémoire et de compétences (non comparé) | non | S |
| G10 | Calendriers non grégoriens dans une page multilingue | — | Rien | non | S |
| G12 | Règles de confidentialité côté navigateur | Bac à sable des pages (pas de cookies ni de stockage, `server/src/pagefiles.ts`) | Pas de guide | peu | S |
| T16 | Lire plusieurs guides en un appel | `guide_search` (une requête), `guide_read` (un nom) | Plusieurs identifiants en un appel : non | non | S |
| T28 | Vocabulaire commun des auteurs de guides | — | Rien ; faible valeur | non | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| G9 Web Components, G17 wasm, T15 installation multi-agents, T30 extraction Vue/Svelte | A-FAIRE § 4 : « Public développeur » (la caméra et la position sont en plus bloquées par le bac à sable des pages) |
| T8 vérificateur Gemini | A-FAIRE § 4 : « Services payants ou tiers » (service à clé) |
| G15 IA intégrée à Chrome | Audit : propre à Chrome ; proche de la règle « Marques » / produit d'un tiers, pas de raison exacte au § 4 (voir Doutes) |
| T11 tableau de bord public, T13 message de mise à jour | Audit NON REPRIS ; propres à l'outil d'origine, sans objet chez Sklubot (pas de raison exacte au § 4) |

## 3. Fait

- G4 formulaires (étiquettes, `type`, `autocomplete`, validation après coup `:user-invalid`, champs obligatoires, interrupteur, longue liste, Entrée et IME) → `skills-library/guides-composants-web/` § « Formulaires »
- G11 empreinte des fichiers CDN → `server/src/cdnintegrity.ts` (avertissement au bot), consigne dans `page_publish` (`agent/pagetools.ts` l.33) ; clés d'accès de l'appli → `server/src/passkeys.ts`
- G13 appli web installable → `web/public/manifest.webmanifest`, notifications `web/src/lib/push.ts`
- G14 préférences de l'utilisateur (mouvement réduit, texte agrandi) → `guides-composants-web` « Avant de remettre », `accessibilite-mesuree`, règle `motion` de `pagecheck.ts` l.111
- T2, Écart n° 4, À faire n° 2 recherche dans les guides → outil `guide_search` (`server/src/agent/guidesearch.ts`) ; test `server/test/page-qa-tools.test.ts`
- T3, À faire n° 9 longs textes découpés en parties annoncées → `server/src/skillfiles.ts` (voir Doutes pour `guide_read`)
- T6 « largement disponible sauf demande » → « Dans le doute, utilise la solution de repli seule » (`guides-composants-web`)
- T9 critères vérifiables avant de remettre → `guides-composants-web` § « Avant de remettre »
- T12, À faire n° 6 télémétrie → l'outil d'origine n'est pas installé dans l'image (`docker/desktop/Dockerfile` : rien), donc rien n'est envoyé
- T18, À faire n° 8 justification des permissions, politique de confidentialité, réponse à un refus → `skills-library/publier-une-appli/`, `mobile/store/permissions.json` et `mobile/scripts/store-check.mjs`
- T26 captures téléphone et ordinateur → `server/src/browser-devtools.ts` l.100 (390×844 et 1280×800) au contrôle de `page_publish`
- T29 index construit depuis le texte intégré, gardé en mémoire → `guidesearch.ts` `webGuideEntries` (cache)
- Écart n° 1 fenêtre de dialogue native → guide « Fenêtre de dialogue » + `guide_search`
- Écart n° 2, À faire n° 5 `integrity` exigée → `cdnintegrity.ts`, description de `page_publish`
- À faire n° 1 ~30 guides traduits → une vingtaine dans `guides-composants-web` (compté dans les lignes G1-G8 : en partie)

## 4. Doutes

- T3 : la découpe en parties est faite pour les compétences (`skillfiles.ts`) ; je n'ai pas vérifié que `guide_read` (`agent/guides.ts`) annonce une coupure sur un guide très long.
- G15, T11, T13 : écartés par l'audit, mais aucune raison du § 4 d'A-FAIRE ne leur correspond mot pour mot ; je les range en ÉCARTÉ parce qu'ils n'ont pas d'objet pour Sklubot.
- G4 : combobox, notation, curseur et arbre de la source ne sont pas repris ; compté FAIT parce que l'audit disait que seules les parties affichage / validation servent (le bac à sable interdit l'envoi de formulaires).
- Je n'ai pas le droit d'ouvrir la source : je ne peux pas dire si les règles condensées sont fidèles aux guides d'origine.
- Tests non relancés (consigne) : « FAIT » veut dire « code trouvé (et test quand il est cité) ».
