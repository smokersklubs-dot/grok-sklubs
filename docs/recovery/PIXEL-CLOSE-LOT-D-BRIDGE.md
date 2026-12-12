# FIN03 Pixel Close — Lot D first integration candidate

Parent: 69bc5153b67dc6f1be3b51286dd81e19ef2c71b0. The historical React presentation and CSS remain in place; no new design. The currently mounted screens and native navigation remain unchanged until the build, interaction tests and screenshot qualification succeed.

- Restore the historical read-only Applications and Knowledge endpoints under the existing authenticated Hono middleware, with the original account/agent scope and existing stores. No migrations, additional database, background indexing, Deep Scanner, collective memory or data export.
- Restore the capability API over account-scoped FIN03 facts; no server projection cache. The old Twilio/WhatsApp engine is absent and deliberately reported not delivered, without a dead settings button. Existing connectors remain unchanged. OAuth requested scopes are not presented as verified grants. Further qualification of actual connector access journal, grants, capabilities and 142-option delivery inventory is required.
- Filter knowledge file results to sources in the authenticated account's visible list. Only actual user messages before a note can serve as its provenance. Existing team note access checks remain authoritative.
- Map historical view types to FIN03 native views for compilation without mounting unfinished Missions/Creations/Agents/Atelier or redirecting the production navigation. Detailed routes and account-scoped client caching must be qualified before activation. Legacy telephony cannot be configured.
- Metro watches the canonical companion catalogue source rather than copying it. This targets the Android module resolution failure; mobile animation lifecycle failure remains to investigate.
- No local compilation, no screenshot qualification, no deployment, no main merge. CI is the next gate, not evidence of completion.


Réconciliation concurrente : le commit cb077217 conserve son implémentation Connaissances, son montage et son test d'intégration. Le présent lot ajoute Applications, projection et compatibilité sans écraser ces changements. Les interfaces originales restent non activées.
