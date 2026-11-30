# Balayage ligne par ligne : AUDIT-ECC (affaan-m/ECC)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'ECC n'a pas été ouvert : tout vient de `AUDIT-ECC.md` et du code de Sklubot tel qu'il est aujourd'hui (des constructeurs travaillent en parallèle).

**Résumé.** J'ai relu une par une les **83 lignes** des tableaux marquées PARTIEL ou MANQUANT (69 dans les tableaux 1 et 2, 7 agents, 1 groupe de commandes, 5 crochets, 1 autre partie). Résultat : **46 FAIT, 22 PARTIEL, 13 MANQUE, 2 ÉCARTÉ**. La liste « À faire » (1 à 20) et les 7 « Écarts » sont tous couverts par ces lignes : les points 1 à 11, 13 à 20 sont faits (conseil à trois voix, double relecture, empreinte des mails, compétences métiers, entretien de marque, santé des compétences, connecteur « en panne », `/btw`, motifs de secrets, cas `visa-doc-translate` dans les tests) ; le point 12 n'est fait qu'à moitié (on commente un élément d'une page, on ne la retouche pas à la souris) ; le point 16 l'est aussi (OpenAlex et PubMed oui, marques déposées non).

En clair : presque tout ce qui comptait pour un petit patron dans ECC est maintenant dans la bibliothèque de compétences (`server/skills-library`) ou dans le serveur. Ce qui reste : des compétences « métiers » jamais reprises (transport, énergie, atelier, qualité), rien pour les investisseurs, pas de recherche de marques déposées, pas de retouche directe d'une page, un conseil qui n'utilise pas un second moteur, et quelques mécanismes de bots qui codent seulement sous forme de consignes.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| T1 `investor-materials` (l. 57) | Dossier pour investisseurs avec les mêmes chiffres partout | Présentations (`skills-library/presentations`), pages | Aucune consigne « mêmes chiffres dans le deck, le mémo et le tableur » ; rien sur les dossiers d'investisseurs | oui | S |
| T1 `investor-outreach` (l. 58) | Écrire aux investisseurs (intro, relance, nouvelles) | « E-mails à relire avant envoi » (`brouillon-email`) ; « levée de fonds » seulement comme signal dans `templates/prospection-b2b.md:38` | Pas de modèle d'équipe « Levée de fonds » | peu | S |
| T1 `marketing-campaign` (l. 59) | Campagne de bout en bout : audience, angle, page, suite d'e-mails, calendrier | Manuel « Préparer une campagne créative » (`templates/methodes/manuel.md:131`), calendrier éditorial du modèle `reseaux-sociaux.md` | Pas de méthode qui relie tout (aucune « séquence d'e-mails » trouvée, grep `sequence`/`drip` vide) | oui | S |
| T1 `growth-log` (l. 60) | Noter une leçon sous la forme cause / règle / signal | `lecons-de-mon-travail` (où ranger chaque leçon), leçons de fin d'objectif (`agent/worklessons.ts`) | Le format « cause, règle, signal à surveiller » n'est écrit nulle part | peu | S |
| T1 `token-budget-advisor` (l. 61) | Bouton « plus court / plus détaillé » | « Plus court », « plus simple » sur un passage et « réponse plus simple » (`web/src/lib/passage.ts:9`, `PassageComment.tsx:121`) | Pas de « plus détaillé » ; pas de réglage de longueur par bot | peu | S |
| T1 `scientific-thinking-scholar-evaluation` (l. 82) | Juger la solidité d'un article scientifique | La revue de littérature dit « à quel point la preuve est solide » (`etude-de-marche/SKILL.md:41`) | Pas de grille par article (méthode, taille de l'échantillon, conflits d'intérêts, citations) | peu | S |
| T1 `finance-billing-ops` (l. 96) | Voir ses ventes du mois en lecture seule | Connecteur Stripe avec clé restreinte (`server/src/catalog.ts:46`), modèle `suivi-finances.md` | Aucune méthode « instantané des ventes » (ventes, remboursements, prix) prête à l'emploi | oui | S |
| T1 `google-workspace-ops` (l. 99) | Tenir un tableau ou un document Google | Drive natif : lire Docs, Sheets (en CSV), Slides (`server/src/native/tools.ts:143`, `:461`) ; envoyer un fichier | Pas d'écriture dans une feuille ou un document existant (mettre à jour un suivi) | oui | M |
| T1 `unified-notifications-ops` (l. 100) | Toutes les notifications dans un seul flux | Push (`server/src/push.ts`), vue Aujourd'hui | Pas de flux unique avec GitHub, Linear… (l'audit : verdict NON) | non | M |
| T1 `manim-video` (l. 127) | Vidéos d'explication mathématique | Technique « math-geometry » du studio, avec un guide Manim en référence (`server/src/animationreferences.ts:38`, `studiotechniques.ts:24`) | Manim n'est pas installé ; la technique dessine autrement | peu | S |
| T1 `taste-distillation` (l. 131) | « Fais une vidéo dans le style de celle-ci », chiffré | Références d'animation (`animationreferences.ts`), `video_frames` | Aucune mesure du rythme de coupe, des couleurs ou des images clés d'une vidéo modèle | peu | M |
| T1 `taste-application` (l. 132) | Monter une vidéo selon ce style mesuré | Studio vidéo | Dépend de la ligne précédente | peu | S |
| T2 `continuous-learning-v2` (l. 157) | Une confiance par leçon apprise, qui monte et qui baisse | Une note redite par l'utilisateur devient « confirmée » (`agent/memory.ts:263`) ; compteurs d'usages et d'échecs des compétences (`skillhealth.ts`) | Pas de score qui baisse quand l'utilisateur corrige ; pas de « leçon » distincte avec sa confiance | peu | M |
| T2 `gateguard` (l. 165) et T6 `pre:edit-write:gateguard-fact-force` (l. 261) | Un bot qui code lit les appelants avant de modifier un fichier | Consigne dans `code-sobre/SKILL.md:14`, `:29` et `carte-du-depot` | Simple consigne : rien ne refuse la première modification sans faits | non | S |
| T2 `loop-design-check` (l. 167) | Repérer un bot qui tourne en rond, triche avec le contrôle ou fonce sur une mauvaise réponse | Garde-boucle (même appel au plus 4 fois, `agent/reliability.ts:121`, `LoopGuard`), contrôle de fin (`agent/endcheck.ts`) | Pas de relecture outillée des deux autres cas (triche, mauvaise piste) | non | S |
| T2 `skill-comply` (l. 179) | Vérifier qu'un bot suit vraiment sa compétence | Essai « avec / sans » une compétence sur une demande (`skillhealthroutes.ts:22`, L134) | Pas de scénarios à plusieurs niveaux ni de note de conformité | peu | M |
| T2 `skill-scout` (l. 181) | Chercher une compétence existante avant d'en créer une | Après `skill_save`, alerte « presque identique » parmi les compétences du compte (`agent/skilltools.ts:43`) | La bibliothèque intégrée n'est pas consultée avant la création | peu | S |
| T4 `marketing-agent` (l. 219) | Un modèle d'équipe « Marketing » complet | Modèles `reseaux-sociaux.md`, `seo-contenu.md`, compétences `contenus-par-reseau`, `seo-*` | Pas de modèle d'équipe Marketing (plan + textes + relecture) dans `server/templates` | oui | S |
| T4 `conversation-analyzer` (l. 224) | Proposer des règles à partir de tes corrections | Bilan de la semaine qui propose une règle quand le même échec revient deux fois (`agent/worklessons.ts`) | Les corrections de l'utilisateur dans les conversations ne sont pas lues pour en tirer des règles | oui | M |
| T6 `pre:config-protection` (l. 259) | Un bot ne réussit pas en changeant le critère | Consigne « Never lower the bar or quietly change what was asked » (`agent/conversationrules.ts:24`) | Aucun signalement quand un bot modifie un objectif ou un test qu'on lui a donné | peu | S |
| T7 `mcp-configs` (l. 288) | Connecteurs Jira, Confluence, Supabase | Catalogue de 28 applis (`server/src/catalog.ts`) | Ni Jira, ni Confluence, ni Supabase dans le catalogue | peu | S |
| T1 `visa-doc-translate` (l. 62), partie utile | Traduire un document officiel en PDF bilingue | `ocr`, `office_convert` ; le cas « sans confirmation » est testé (`server/test/skill-scan.test.ts:592`) | Aucune méthode de traduction de document (grep `bilingual`, `traduire un document` : rien) | peu | S |
| T1 `scientific-db-uspto-database` (l. 79) | Vérifier une marque déposée avant de nommer un produit | Rien trouvé (grep `uspto`, `trademark`, `inpi`, `euipo` : rien) | Tout ; pourtant A-FAIRE L118 cite « marques » comme fait | oui | S |
| T1 `master-agreement-generator` (l. 101) | Tout document juridique est un brouillon marqué | Guide « Rédiger un devis » (`agent/guides.ts:40`) | Aucune règle « contrat = BROUILLON, à faire relire » | oui | S |
| T1 `carrier-relationship-management` (l. 105) | Choisir et noter ses transporteurs | `colis-et-retours` traite les incidents | Compétence métier (Apache-2.0) non reprise | peu | S |
| T1 `energy-procurement` (l. 106) | Acheter électricité et gaz pour un local pro | Rien | Tout | peu | S |
| T1 `production-scheduling` (l. 110) | Planifier un atelier | Rien | Tout | peu | S |
| T1 `quality-nonconformance` (l. 111) | Traiter une non-conformité | Rien | Tout | peu | S |
| T1 `ui-canvas` (l. 122) | Retoucher une page à la souris (déplacer, redimensionner, changer un texte), puis « Enregistrer » | On commente un élément d'une page (`web/src/components/PageComment.tsx`) | Aucune retouche directe | oui | L |
| T2 `council-multi-model` (l. 141) | Un avis d'un autre moteur (Codex) dans le conseil | `conseil-a-trois-voix` lance 3 aides du même bot | Rien ne fait donner un avis par un bot d'un autre moteur | peu | S |
| T1 `homelab-network-setup` (l. 151) | Plan du réseau de la maison pour débutants | Rien | Tout (l'audit : faible priorité) | peu | S |
| T2 `agent-eval` (l. 177) | Comparer les moteurs d'un bot sur 5 tâches types | L'essai « avec / sans » compare une compétence, pas des moteurs | Tout | peu | M |
| T2 `rules-distill` (l. 182) | Tirer des règles communes de plusieurs compétences | Rien | Tout | non | S |
| T4 `homelab-architect` (l. 222) | Plan réseau domestique par étapes | Rien | Tout (verdict NON) | non | S |

## 2. Écarté exprès

| Élément | Raison |
|---|---|
| T1 `x-api` (l. 94), publier sur X | A-FAIRE § 4 « Services payants ou tiers » : l'accès X pour publier est payant. |
| T1 `videodb` (l. 128) | A-FAIRE § 4 « Services payants ou tiers… envoie le contenu à un tiers » (SDK du service VideoDB). |
| Consigne « sans demander confirmation » de `visa-doc-translate` | A-FAIRE § 4 : « affaiblirait le plancher d'accords de Sklubot » (et c'est bien signalé, test `skill-scan.test.ts:592`). |
| Lignes « NON REPRIS » (201 compétences de développeur, `osint-investigation`…) | A-FAIRE § 4 : « 201 compétences de développeur d'ECC » (public développeur). Hors balayage (pas PARTIEL/MANQUANT). |

## 3. Fait

- `article-writing` → `skills-library/ecrire-comme-un-humain` (test `skills-library.test.ts`)
- `brand-discovery`, `brand-voice` (profil de voix tiré de 5 à 10 vrais textes) → `skills-library/entretien-de-marque/SKILL.md:37`
- `content-engine`, `crosspost` (jamais la même légende partout, rien publié sans « oui »), `short-video-distribution` → `skills-library/contenus-par-reseau/SKILL.md:31`, `:38`
- `market-research`, `competitive-platform-analysis`, `benchmark-methodology` (9 dimensions notées avec preuves), `competitive-report-structure`, `scientific-thinking-literature-review` → `skills-library/etude-de-marche/SKILL.md:35`, `:39`
- `product-lens` → `skills-library/idee-tient-elle`
- `scientific-db-openalex-database`, `scientific-db-pubmed-database` → `server/src/researchscholar.ts` (outil `scholar_search`, test `research-l87-l118.test.ts`)
- `knowledge-ops` (où ranger quoi) → `skills-library/lecons-de-mon-travail/SKILL.md:22`
- `lead-intelligence` (signal + note 1 à 5) → `server/templates/prospection-b2b.md:30-40`
- `email-ops`, `operator-approval-loop` (empreinte du texte approuvé, relu dans « Envoyés ») → `server/src/native/mailproof.ts` (test `security-lot1.test.ts:124`)
- `customs-trade-compliance` → `skills-library/douane` ; `inventory-demand-planning` → `stocks-et-reassort` ; `logistics-exception-management`, `returns-reverse-logistics` → `colis-et-retours`
- `design-system` → `skills-library/fiche-de-charte` + couleurs écrites en dur signalées (`server/src/pagecheck.ts`)
- `accessibility` → `skills-library/accessibilite-mesuree` + `page_audit` (`agent/tools-pageaudit.ts`)
- `plan-canvas` (commenter « ceci » sur une page) → `web/src/components/PageComment.tsx`, `server/src/clientshared/pagecomment.ts`
- `ui-demo` → `skills-library/visite-guidee-video`
- `council` → `skills-library/conseil-a-trois-voix`
- `santa-method`, `agent-self-evaluation`, agent `agent-evaluator` → `skills-library/verifier-avant-de-livrer`
- `counterparty-channel-discipline` → `skills-library/salons-avec-des-clients`
- `intent-driven-development` → manuel « Définir le test de réception » (`manuel.md:12`), `clarifier-avant-d-agir`, `cahier-des-charges`
- `canary-watch` → `skills-library/seo-surveillance` (routine, codes d'état) + console de l'onglet (`server/src/browser-devtools.ts`)
- `browser-qa` → `server/src/pagecheck.ts`, `browser-devtools.ts` (erreurs console, chargements ratés), `page_audit` (Lighthouse)
- `seo`, agent `seo-specialist` → 7 compétences `seo-*`
- `unified-memory` → `server/src/teammemory.ts` (test `teammemory-keep.test.ts`)
- `delivery-gate` → `agent/endcheck.ts`, `agent/livecheck.ts` (test `turn-control.test.ts`)
- `skill-stocktake`, commandes « Apprentissage », crochet `post:skill:track` → `server/src/skillhealth.ts`, outil `skill_feedback` (`agent/skilltools.ts`), test `skill-health.test.ts`
- `benchmark-optimization-loop` → manuel « Tester une hypothèse à la fois » (`manuel.md:204`)
- agent `chief-of-staff` → `server/templates/secretariat.md` (4 niveaux de tri)
- agents `gan-*` → `agent/livecheck.ts` + `skills-library/testeur-de-site`
- crochets `pre:` et `post:mcp-health-check` → `server/src/connectorhealth.ts` (en panne après 2 échecs, nouvel essai seul une minute après ; test `security-lot1.test.ts`)

## 4. Doutes

- `plan-canvas` : le commentaire sur un élément existe, mais pas le verdict « Approuver / Demander des changements » sur un plan dont le bot attendrait la réponse. Compté FAIT parce que c'est ce que demandait l'idée retenue par l'audit (« cliquer un élément pour commenter ceci »).
- `canary-watch` compté FAIT par la routine de `seo-surveillance` (codes d'état) : il n'existe pas de routine toute faite nommée « ma boutique répond-elle ? ».
- A-FAIRE L118 dit « sources OpenAlex / PubMed / marques » faites : je n'ai trouvé aucune source de marques déposées dans le code.
- Les compétences sont vérifiées sur leur texte ; je n'ai pas vérifié qu'un bot les applique bien (pas de tests lancés).
