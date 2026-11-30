# Balayage ligne par ligne : AUDIT-CLAUDE-SEO (AgriciDaniel/claude-seo)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code de claude-seo n'a pas été ouvert : tout vient de `AUDIT-CLAUDE-SEO.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** L'audit est un paquet de compétences : ses compétences sont notées ADAPTER / IDÉE / NON, pas PARTIEL / MANQUANT. J'ai donc relu toutes les compétences ADAPTER et IDÉE (27 lignes, l'audit en compte 23 mais certaines lignes mélangent plusieurs dossiers), la ligne « 20 agents », les 22 mécanismes PARTIEL / MANQUANT / NON VÉRIFIÉ, les 5 écarts du § 4, et les lignes NON qui correspondent à un service payant. Soit **64 lignes relues : 35 FAIT, 11 PARTIEL, 9 MANQUE, 9 ÉCARTÉ**. Les 16 points du § 5 « À faire » sont couverts par ces lignes.

En clair : le gros du paquet SEO est dans Sklubot. Il y a **7 compétences SEO** dans la bibliothèque (méthode et audit, SEO local, contenu, données structurées et sitemap, visibilité dans les IA, boutiques et comparatifs, surveillance), toutes avec la licence MIT et la mention d'origine ; une **app « Search Console »** (tes vraies données Google, en lecture seule, plus PageSpeed et IndexNow avec ton accord) ; une option « balises » de `web_fetch` ; Lighthouse et axe dans l'ordinateur du bot ; l'étiquette « généré par IA » sur les images. **Surprise** : A-FAIRE (L117) dit que le modèle d'équipe `seo-contenu` est remplacé, mais il est **inchangé** : toujours les 2 bots Noé et Iris avec leurs petites compétences de 4-5 étapes, sans lien vers les 7 nouvelles compétences. Ce qui manque aussi : les 41 consignes FLOW, les sources gratuites (Common Crawl, Wayback, carte OpenStreetMap), un contrôle des en-têtes de sécurité, un contrôle plus fin du JSON-LD.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Comp. n° 3, ligne « 20 agents », À faire n° 7, Écart n° 3 | L'équipe toute prête « Référencement » utilise le nouveau savoir-faire | 7 compétences `server/skills-library/seo-*` ; modèle `server/templates/seo-contenu.md` | Le modèle n'a pas été remplacé (A-FAIRE L117 le dit pourtant FAIT) : toujours 2 bots, « Vérifier une page » en 5 étapes, routine « Bilan SEO » qui demande « pages qui montent / baissent » sans photo de référence ni renvoi à « Surveillance SEO » ou à l'app Search Console. Pas d'équipe à 4 bots (technique, contenu, local, veille) | oui | S |
| Comp. n° 23, À faire n° 12 | Les 41 consignes toutes prêtes de la méthode FLOW (trouver, s'appuyer, optimiser, gagner) | Les 4 étapes et la forme commune des consignes dans `seo-contenu/SKILL.fr.md` § 1, avec attribution CC BY 4.0 | Les 41 consignes elles-mêmes ne sont pas jointes (aucun fichier annexe dans le dossier) | peu | S |
| Comp. n° 6 | Cahier de rédaction | `seo-contenu` § 3 (apport d'information, plan, titres, liens) | Pas les 4 gabarits par type de page ni la version « améliorer une page existante » | peu | S |
| Comp. n° 8 | Plan SEO selon le métier | `seo-contenu` § 5 : un plan 12 mois en 4 phases, une routine mensuelle | Pas les 6 gabarits par métier (agence, boutique, local, éditeur, logiciel, générique) | peu | S |
| Comp. n° 17 | Liens qui pointent vers ton site | Règle « pas de note sans données » (`seo-methode-et-audit` « D'abord les règles ») ; connecteurs Ahrefs / Semrush payants | Aucune source gratuite citée (Common Crawl, outils webmaster) ; pas de compétence « liens » | peu | M |
| Comp. n° 16 | Partie gratuite des cartes (OpenStreetMap / Overpass sans clé) pour le SEO local | `seo-local` (fiche, NAP, avis, pages locales) | « API de cartes retirées » dans la notice ; rien sur Overpass (grep : rien) | peu | M |
| Comp. n° 27 | Formats d'image prêts (image de partage 1200×630, héros, produit) | `image_generate`, étiquette IA (`server/src/images.ts`) | Aucun préréglage de format SEO (grep 1200×630 : rien) | oui | S |
| Comp. n° 32 | Connecteur Matomo (statistiques auto-hébergées) | Amplitude, Mixpanel, Windsor, Supermetrics au catalogue | Pas de Matomo (grep : rien) | peu | M |
| M8 | Voir la différence entre la page brute et la page affichée par les scripts | Consigne « compare `curl` et le navigateur » (`seo-methode-et-audit` § 2 famille 8, `seo-visibilite-ia` § 4) | Aucun outil qui fait la comparaison ; le bot doit y penser | peu | M |
| M12 | En-têtes de sécurité du site (HSTS, CSP, frame-ancestors) | Famille « Sécurité » : HTTPS, redirection, contenu mixte (`seo-methode-et-audit` § 2) | HSTS, CSP, frame-ancestors, doublons d'en-têtes pas cités (grep : rien) | peu | S |
| M14, À faire n° 10 | Contrôle du JSON-LD à la publication d'une page | `server/src/pagecheck.ts` l.116 : bloc JSON invalide signalé ; types listés par `seotags.ts` ; types retirés listés dans `seo-donnees-structurees` | Le code ne vérifie ni `@context` ni les types retirés | peu | S |
| M16 | Mesurer la lisibilité et la densité d'un texte | Règles de qualité (`seo-contenu` § 4, `seo-methode-et-audit` § 4) | Aucune mesure (le bot pourrait la calculer en Python, rien ne le lui dit) | peu | S |
| M17 | Retirer les caractères invisibles d'un texte | `pagecheck.ts` l.119 les signale au `page_publish` ; la mémoire les retire (`agent/memorysave.ts`) ; consigne dans `seo-contenu` § 4 | Rien au `file_save` ; le `page_publish` signale mais ne nettoie pas | peu | S |
| M24 | Liens entrants gratuits (Common Crawl) | — | Rien (grep : rien) | peu | M |
| M26 | Historique d'un domaine (Wayback) et liste datée des mises à jour de Google | — | Rien (grep : rien) | peu | S |
| M27 | Risque « parasite SEO » (abus de réputation de site) | — | Pas dans les compétences | non | S |
| M28 | Champs retirés de la fiche Google Business Profile | `seo-local` § 2 | Pas de liste des champs retirés | peu | S |
| Écart n° 5 | Faire travailler plusieurs bots en parallèle sur un audit | Aides et salons existent | `seo-methode-et-audit` ne dit pas comment répartir (grep `helper_start`, « salon » : rien) | peu | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| n° 26 DataForSEO, M23 (Keyword Planner, Moz, DataForSEO), M18 Google NLP | A-FAIRE § 4 : « DataForSEO et autres API SEO payantes » (services payants ou tiers) |
| n° 28 PostHog, n° 29 Shopify « Crawler Access », M30 (UCP, marketplace, Shopify) | Audit « NON » : service ou secret de marchand, cas étroit ; A-FAIRE § 4 services tiers |
| n° 30 Ahrefs, n° 31 Firecrawl, n° 33 Profound / SE Ranking | A-FAIRE § 4 : payant ; doublon des connecteurs Ahrefs et de `web_fetch` |

## 3. Fait

- n° 1, 2, 4 méthode, audit, technique (9 familles, seuils Core Web Vitals, portes de qualité, plan par priorité) → `server/skills-library/seo-methode-et-audit/`
- n° 5, 7 contenu, groupes de sujets → `seo-contenu/`
- n° 9, 10, 11, 12, M13, M15 données structurées, sitemap, robots, images, hreflang → `seo-donnees-structurees/`
- n° 13, 14, M29 visibilité IA, site utilisable par des agents → `seo-visibilite-ia/`
- n° 15 SEO local → `seo-local/`
- n° 18, 20, 22 pages comparatives prudentes, intention de recherche, boutique → `seo-boutique-et-comparatifs/`
- n° 19 garde-fous pages en masse → `seo-methode-et-audit` § 4
- n° 21, M25 surveillance (photo, comparaison, routine) → `seo-surveillance/`
- n° 24, n° 25, M11, M22 Search Console (lecture), PageSpeed, IndexNow sous accord → `server/src/native/searchconsole.ts` ; test `server/test/native-searchconsole.test.ts`
- M4 écritures atomiques → `teamlock.ts`, `autobackup.ts`, `datalock.ts`, `stagedfile.ts` (voir Doutes)
- M5 test ReDoS → `server/test/security-lot1.test.ts` l.320
- M7, Écart n° 2 balises SEO → `server/src/seotags.ts`, option `tags` de `web_fetch` (`agent/tools.ts` l.239) ; test `server/test/page-qa-tools.test.ts`
- M10 (et M9) vue téléphone → `browser_screenshot` `phone: true` (`agent/tools-browserplus.ts` l.127), captures 390 / 1280 du contrôle de page (`browser-devtools.ts` l.100)
- M19 étiquette IPTC « généré par IA » → `server/src/aimedia.ts`, utilisée par `images.ts`, `imageedit.ts`, `mediajobs.ts`
- M20 Lighthouse et axe → outil `page_audit` (`server/src/pageaudit.ts`, test `page-audit.test.ts`)
- M39 cohérence du catalogue et des notices → `server/test/skills-library.test.ts`
- Écart n° 1, À faire n° 11 import GitHub qui signale et joint les fichiers cités → `server/src/skillsgithub.ts` `citedFiles` ; test `skills-library.test.ts`
- Écart n° 4 « pas de note sans données » → `seo-methode-et-audit`, `seo-visibilite-ia`
- M1 (note de l'audit) adresse résolue vérifiée à la connexion → `server/src/net.ts` (`guardedLookup` passé à la connexion, l.114)

## 4. Doutes

- M4 : je n'ai pas trouvé de « fichier de configuration » écrit par Sklubot au sens de claude-seo (les réglages sont dans la base). Les écritures de fichiers trouvées sont atomiques ; compté FAIT sans certitude.
- M39 : le test « pas de tiret cadratin » de la source n'existe pas chez Sklubot (les notices en contiennent exprès) ; compté FAIT pour la cohérence du catalogue, sans valeur pour le patron.
- n° 24 : CrUX sur 25 semaines, GA4 organique et les gabarits de rapport ne sont pas dans l'app Search Console ; compté FAIT car l'accès gratuit aux vraies données était le besoin.
- Le texte complet des compétences a été lu ; je n'ai pas vérifié qu'elles reprennent chaque seuil de la source (je n'ai pas le droit d'ouvrir la source).
- Tests non relancés (consigne) : « FAIT » veut dire « code trouvé (et test quand il est cité) ».
