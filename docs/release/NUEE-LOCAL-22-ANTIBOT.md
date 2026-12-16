# Tâche 22 — Anti-robots de l'inscription : qualification de l'existant

Base : `origin/main` au commit `63692c8` (16 décembre 2026). Aucune nouvelle fonctionnalité : relecture du code
existant et exécution des tests existants.

## Ce qui existe (code lu)

| Protection | Où | Quand elle s'applique |
| --- | --- | --- |
| Cloudflare Turnstile, vérifié côté serveur (Siteverify) ; une panne de Cloudflare refuse l'inscription (pas d'ouverture par défaut) | `server/src/publicsignup.ts` (`checkTurnstile`, `publicSignupGate`) | `OPEN_SIGNUP=1` **et** les deux clés `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` |
| Limites de débit : `SIGNUP_PER_IP` (5) et `SIGNUP_GLOBAL` (30) par quart d'heure | `publicsignup.ts` | `OPEN_SIGNUP=1`, formulaire et Google |
| 20 essais d'inscription par adresse IP | `routes.ts`, `googlelogin.ts` | toujours |
| Refus des adresses jetables | `publicsignup.ts` (`disposableEmail`) | `OPEN_SIGNUP=1` (désactivable avec `DISPOSABLE_EMAIL_BLOCK=0`) |
| Vérification d'adresse obligatoire ; un compte non confirmé est supprimé au bout de 5 h (Google et le lien par e-mail comptent comme déjà vérifiés) | `publicsignup.ts` | `OPEN_SIGNUP` ou `HOSTED_MODE`, sauf `EMAIL_VERIFICATION=0` |
| Widget Turnstile dans l'écran | `web/src/components/SignIn.tsx`, `AccountRecovery.tsx`, `Turnstile.tsx` ; CSP ouverte à Cloudflare seulement avec `OPEN_SIGNUP=1` **et** les clés (`server/src/index.ts`) | idem |
| Alerte de la Sentinelle « inscriptions ouvertes sans Turnstile » (niveau *info*) | `server/src/sentinel/detectors.ts`, `texts.ts` | `OPEN_SIGNUP=1` sans clés |

**Chemins qui créent un compte, tous vérifiés :**

| Chemin | Protections |
| --- | --- |
| Formulaire (`/auth/signup`) | limites, jetables, Turnstile |
| Lien par e-mail (`/auth/email-link`) | jetables, Turnstile, 10 essais par IP et 3 par adresse |
| Google | limites et jetables (Google fait sa propre vérification ; le widget ne peut pas s'afficher sur la page de Google) |

Sont exemptés : le tout premier compte (le propriétaire, protégé par le code d'installation) et, sur le formulaire et
Google seulement, les invitations. Sur le lien par e-mail, un serveur ouvert applique le contrôle des adresses jetables
et Turnstile à toutes les adresses, invitations comprises.

Hors création de compte, « mot de passe oublié » (`accountmail.ts`) est aussi protégé : 10 essais par IP, 3 par
adresse, et Turnstile si `OPEN_SIGNUP=1`.

**Limites observées, sans correction (stabilisation seulement) :**
- L'inscription par lien e-mail ne passe pas par `SIGNUP_PER_IP` ni `SIGNUP_GLOBAL` : le plafond global ne la couvre
  pas. Le risque est faible, car il faut recevoir l'e-mail pour créer le compte.
- Les compteurs de débit sont gardés en mémoire (`routes.ts`) : ils repartent à zéro à chaque redémarrage et ne sont
  pas partagés entre plusieurs processus.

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
   - Inscription refusée sans jeton : `curl` sans `turnstileToken`, avec une adresse et un mot de passe valides. La
     réponse doit contenir `"code":"turnstile"`. Un simple 400 ne suffit pas : d'autres erreurs donnent aussi 400.
   - L'alerte de la Sentinelle disparaît.
3. **Décision possible du propriétaire.** Passer l'alerte « sans Turnstile » de *info* à *avertissement* quand le
   serveur est ouvert au public. Ce n'est pas fait ici, car c'est un choix de produit.

Tant que les points 1 et 2 ne sont pas faits avec une preuve datée, la tâche 22 est « codée et testée hors ligne »,
pas « validée en réel ».
