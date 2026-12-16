/**
 * credential_health keeps a row per checked key or connection, and nothing removes it when that key or connection is
 * deleted. Counting such a row made Surveillance and Today show « 1 connexion à refaire » that the owner could not
 * find nor repair (audit 16/12). This SQL condition keeps only the rows whose key or connection still exists — the
 * same ones health.ts healthList() shows. No imports: sentinel/detectors.ts and today.ts use it inside their queries.
 */
export const LIVE_HEALTH_SQL = `(
  (credential_health.kind = 'vault' AND EXISTS (SELECT 1 FROM vault x WHERE x.id = credential_health.ref_id AND x.user_id = credential_health.user_id))
  OR (credential_health.kind = 'api' AND EXISTS (SELECT 1 FROM api_connectors x WHERE x.id = credential_health.ref_id AND x.user_id = credential_health.user_id AND x.status = 'active'))
  OR (credential_health.kind = 'native' AND EXISTS (SELECT 1 FROM native_accounts x WHERE x.id = credential_health.ref_id AND x.user_id = credential_health.user_id))
  OR (credential_health.kind = 'connector' AND EXISTS (SELECT 1 FROM connectors x WHERE x.id = credential_health.ref_id AND x.user_id = credential_health.user_id))
)`;
