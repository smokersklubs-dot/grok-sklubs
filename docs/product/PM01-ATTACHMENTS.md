# PM01.5-B — Attachment Center (2026-12-08)

## Existing baseline
web/src/lib/attachplus.ts, Composer.tsx, SpendSkillsFiles.tsx, LibraryFiles.tsx, OfficeView.tsx, server/src/uploadparts.ts, uploadlimits.ts, uploads.ts, attachmentpreviews.ts. Native upload sessions, 8 MB parts, 1 GB file ceiling, 10 attachments/message; structured Office preview, HEIC conversion and archive handling. Limits are code constants, not measured production capacity. Server authorization and quotas must remain authoritative.

## GitHub First references
| Repository | Reference SHA | Declared license | Decision |
|---|---|---|---|
| [Uppy](https://github.com/transloadit/uppy) | e5af57c84c3bc4da3d314332394e35a227dba9b2 | MIT | candidate for local upload UX only |
| [Tus JS](https://github.com/tus/tus-js-client) | 283c7331c036c47dbc1c65f2642663d5c6fdf286 | MIT | requires compatible server protocol; compare native first |
| [PDF.js](https://github.com/mozilla/pdf.js) | 51d7195ee66193b090d849d5a3cfb5741cf153ec | Apache-2.0 | isolated PDF viewer experiment |
| [Mammoth](https://github.com/mwilliamson/mammoth.js) | 46b90953765e0bbd64be32b07f167ca83464aa41 | BSD-2-Clause | compare native extraction; sanitize any generated HTML |
| [ExcelJS](https://github.com/exceljs/exceljs) | 5bed18b45e824f409b08456b59b87430ded023ab | MIT | only if native spreadsheet features insufficient; maintenance review (last push 2025-01-21) |
| [Pandoc](https://github.com/jgm/pandoc) | 4377782a9fa61321e8a6ba87dbb75073e01bf3e7 | GPL-2.0 | defer pending distribution and sandbox review |

Metadata only, not package approval. Pin reviewed release and lockfile, inspect advisories and per-package license/NOTICE before importing. No external storage, Companion cloud service, remote plugins or automatic network transfers.

## Implemented
faa17220d8daa430cfb172e3d6324c53c25bf852: LibraryFiles uses existing OFFICE_FILE and OfficeView for modern Word, Excel and PowerPoint formats, including macro-bearing extensions without executing macros. Key preview by bot/path. No dependency added.

## Claude/Codex next operations
1. Run existing web/server tests, typecheck and browser CI. Verify Word, Excel and PowerPoint preview from chat and library, failure, switching files, multiple sheets, mobile 390px, dark/light and keyboard. Fixtures synthetic only; no SKLUBS data.
2. Investigate stale asynchronous text/version requests and unsaved edits in FileViewer; protect close, navigation and restore; compare file identity and version before applying asynchronous results. Do not remove version checks.
3. Preview fetch currently reads whole bodies before truncating text and PDF blob creation; design bounded/abortable reads and object URL cleanup, verify server size checks and download fallback. PDF.js experiment must isolate worker and untrusted document content, prohibit remote requests, respect permissions. No new parser in production before tests.
4. Test native upload interruption, repeated parts, lost final response, offset conflict, expiry, cancellation, reload and file reselection. Compare byte identity and receipt, quota, account separation, concurrency, disk reservation and cleanup. Avoid inventing a tus-compatible endpoint; require explicit protocol contract and migration decision.
5. Uppy experiment using only selected local components and an authorized native upload adapter if warranted; preserve individual progress, retry and cancellation semantics, server quotas. Test folder paths without traversal, symlinks, archive bombs, executable/macro payloads, MIME mismatch and cross-account access. Do not execute uploaded documents or scripts.
6. Keep existing library, versioning and download semantics. No production/main merge or additional costs. 3D office excluded.

Status: native Office preview reuse committed, research references recorded; no external dependency installed, no live upload or browser test performed by this intervention. PM01.5-C Rich Responses can proceed after recording outstanding qualification.
