// LIVE-01 — prépare un compte de qualification fictif dans un DATA_DIR neuf (jamais production/préprod).
// Usage (depuis la racine du dépôt) :
//   DATA_DIR=<dossier neuf> DB_PATH=<dossier neuf>/qualification.db SESSION_SECRET=<aléatoire local> \
//   EVAL_MODEL_ID=anthropic/claude-haiku-5.5 node --import tsx docs/intelligence/evidence/live-01/setup-local-account.mjs
// La clé OpenRouter est lue dans l'environnement (OPENROUTER_API_KEY), scellée dans la base locale, jamais affichée.
// Sortie : uniquement les identifiants fictifs USER_ID / BOT_ID / MODEL_REF.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const dataDir = process.env.DATA_DIR, dbPath = process.env.DB_PATH, modelId = process.env.EVAL_MODEL_ID;
if (!dataDir || !dbPath || !process.env.SESSION_SECRET || !modelId) throw Error('DATA_DIR, DB_PATH, SESSION_SECRET et EVAL_MODEL_ID sont requis.');
if (existsSync(dbPath)) throw Error('La base existe déjà : utiliser un DATA_DIR neuf.');
const key = process.env.OPENROUTER_API_KEY?.trim();
if (!key) throw Error('OPENROUTER_API_KEY absente.');
// Le compte local n'utilise pas la clé serveur pour des modèles gratuits ni un autre fournisseur.
Object.assign(process.env, { OPENROUTER_API_KEY: '', HOSTED_MODE: '0', NO_SCHEDULER: '1', SHELL_ENABLED: '0',
  ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '', XAI_API_KEY: '', MONSERVICE_API_KEY: '', FALLBACK_MODEL: '', FALLBACK_MODELS: '' });

const { config } = await import('../../../../server/src/config.ts');
if (config.dbPath !== dbPath) throw Error('DB_PATH inattendu.');
const store = await import('../../../../server/src/store.ts');
const { apiProviders } = await import('../../../../server/src/apimodels.ts');
const user = store.users.create(`live01-${randomUUID()}@example.invalid`, 'Compte fictif LIVE-01', 'not-a-login-password', 'fr');
const provider = apiProviders.create(user.id, { name: 'OpenRouter (qualification LIVE-01)', baseUrl: 'https://openrouter.ai/api/v1',
  key, models: [{ id: modelId, name: modelId }], preset: 'openrouter', images: false });
const model = `${provider.id}:${modelId}`;
const bot = store.bots.create(user.id, { name: 'Bot d’évaluation LIVE-01', model, effort: 'low' });
console.log(JSON.stringify({ USER_ID: user.id, BOT_ID: bot.id, MODEL_REF: model }));
