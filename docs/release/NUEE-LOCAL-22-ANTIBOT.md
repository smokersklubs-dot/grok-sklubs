# Tâche 22 — Anti-robots de l'inscription : qualification de l'existant

Base : `origin/main` au commit `63692c8` (16 décembre 2026). Aucune nouvelle fonctionnalité : relecture du code
existant et exécution des tests existants.

## Ce qui existe (code lu)

| Protection | Où | Quand elle s'applique |
| --- | --- | --- |
| Cloudflare Turnstile, vérifié côté serveur (Siteverify) ; une panne de Cloudflare refuse l'inscription (pas d'ouverture par défaut) | `server/src/publicsignup.ts` (`checkTurnstile`, `publicSignupGate`) | `OPEN_SIGNUP=1` **et** les deux clés `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` |
| Limites de débit : `SIGNUP_PER_IP` (5) et `SIGNUP_GLOBAL` (30) par quart d'heure, plus 20 essais par adresse IP | `publicsignup.ts`, `routes.ts` | `OPEN_SIGNUP=1` |
| Refus des adresses jetables | `publicsignup.ts` (`disposableEmail`) | `OPEN_SIGNUP=1` (désactivable avec `DISPOSABLE_EMAIL_BLOCK=0`) |
| Vérification d'adresse obligatoire ; un compte non confirmé est supprimé au bout de 5 h | `publicsignup.ts` | `OPEN_SIGNUP` ou `HOSTED_MODE` |
| Widget Turnstile dans l'écran | `web/src/components/SignIn.tsx`, `AccountRecovery.tsx`, `Turnstile.tsx` ; CSP ouverte à Cloudflare seulement si les clés existent (`server/src/index.ts`) | idem |
| Alerte de la Sentinelle « inscriptions ouvertes sans Turnstile » (niveau *info*) | `server/src/sentinel/detectors.ts`, `texts.ts` | `OPEN_SIGNUP=1` sans clés |

**Chemins qui créent un compte, tous vérifiés :**

| Chemin | Protections |
| --- | --- |
| Formulaire (`/auth/signup`) | limites, jetables, Turnstile |
| Lien par e-mail (`/auth/email-link`) | jetables, Turnstile, 10 essais par IP et 3 par adresse |
| Mot de passe oublié | Turnstile |
| Google | limites et jetables (Google fait sa propre vérification ; le widget ne peut pas s'afficher sur la page de Google) |

Sont exemptés : le tout premier compte (le propriétaire, protégé par le code d'installation) et les invitations.

## Tests exécutés

```
cd server && npx tsx --test --test-timeout=120000 test/public-signup.test.ts test/public-signup-off.test.ts
# tests 13 · pass 13 · fail 0 · skipped 0
```

Ils couvrent les cas suivants :
- jeton absent, refusé, d'un autre site ;
- Cloudflare injoignable (refus) ;
- adresses jetables ;
- les deux limites de débit ;
- le lien par e-mail et le mot de passe oublié (refus sans rien envoyer) ;
- le serveur fermé (`OPEN_SIGNUP=0`), qui se comporte comme avant.

Ce sont des tests hors ligne avec un faux Siteverify : **aucun appel réel à Cloudflare n'a été fait.**

## Ce qui reste (hors code)

1. **Action du propriétaire.** Dans le tableau de bord Cloudflare, créer un widget Turnstile pour le domaine de la
   préprod puis de la production. Ensuite, saisir **soi-même** `SKLUBOT_TURNSTILE_SITE_KEY` et
   `SKLUBOT_TURNSTILE_SECRET_KEY` dans les variables Coolify (`docker-compose.coolify.yml` les transmet déjà). Ne jamais
   coller ces clés dans un chat.
2. **Essai réel en préprod, avec une adresse de test.**
   - Inscription réussie avec le widget.
   - Inscription refusée sans jeton (`curl` sans `turnstileToken` : 400).
   - L'alerte de la Sentinelle disparaît.
3. **Décision possible du propriétaire.** Passer l'alerte « sans Turnstile » de *info* à *avertissement* quand le
   serveur est ouvert au public. Ce n'est pas fait ici, car c'est un choix de produit.

Tant que les points 1 et 2 ne sont pas faits avec une preuve datée, la tâche 22 est « codée et testée hors ligne »,
pas « validée en réel ».
