# Private companion animation vault: bucket-scoped read-only mode

Cloudflare's [Object Read only R2 API tokens](https://developers.cloudflare.com/r2/api/tokens/) can be limited to a bucket. They work with the [S3 API](https://developers.cloudflare.com/r2/api/s3/api/), **not the account REST API** ([troubleshooting](https://developers.cloudflare.com/r2/platform/troubleshooting/#object-level-api-tokens-fail-against-the-rest-api)). Do not grant account-wide Admin permissions just to serve companion animations.

The runtime supports dedicated server-only environment variables (use the secret manager; never commit values, expose them to the browser or paste them in chat):

- `COMPANIONS_R2_TRANSPORT=s3`
- `COMPANIONS_R2_S3_ACCOUNT_ID` — Ollobu's exact 32-hex Cloudflare account ID.
- `COMPANIONS_R2_S3_BUCKET` — exact private companion bucket in that account.
- `COMPANIONS_R2_S3_ACCESS_KEY_ID` and `COMPANIONS_R2_S3_SECRET_ACCESS_KEY` — the **S3 credentials** issued for Object Read only / specific bucket. The secret is a 64-hex value, not a raw REST bearer token.
- `COMPANIONS_R2_FLAT_PROOF_FILE` — optional private mode 0600 operator receipt. It must reference the **same account and bucket** and all the release's exact archive hashes/sizes/block hashes.

Explicit S3 mode, or populated dedicated S3 variables, disables legacy REST fallback. Incomplete/conflicting configuration serves bundled loops and still portraits only. Legacy REST mode remains available for existing authorized configurations when no S3 configuration is supplied. No credentials are sent to clients.

The runtime only signs GET with a single bounded Range, AWS SigV4 region `auto`, service `s3`, host `<ACCOUNT_ID>.r2.cloudflarestorage.com`, fixed bucket and restricted archive path. It rejects redirects, requires exact valid Range responses, accepts no full-object response in S3 runtime mode, and bounds stream bytes before buffering. Flat object keys are never guessed and each served block must match its operator receipt. Canonical catalogue keys still use the existing version-keyed archive model. The signer is tested against the [official AWS signed GET example](https://docs.aws.amazon.com/AmazonS3/latest/developerguide/sig-v4-header-based-auth.html), then synthetic Hono routes and malicious/malformed responses.

This change does **not** make a bucket public, upload or copy objects, create credentials, generate receipts, or prove that the configured bucket contains the archives. The operator proof script also supports the same S3 selection and credentials; after explicit scope/quota authorization, run `python3 scripts/companions/verify-fin03-flat-proof.py --verify-flat --receipt <private-directory>/receipt.json`. It reads exactly the pinned 40 full ZIPs (4,510,587,224 bytes), verifies each original whole SHA-256, computes its 4 MiB block hashes, and publishes only a complete new mode 0600 receipt in a private directory. No ZIP is written to disk, and no existing receipt is overwritten. Use a previously verified receipt only for its exact account/bucket. If a separate Cloudflare account is involved, verify the migration and generate a new private receipt in that account before enabling flat access. Actual object access, deployment, and physical-device rendering remain unqualified until performed with authorized scoped credentials.
