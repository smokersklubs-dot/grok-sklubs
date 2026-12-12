# FIN03 — qualification Pixel Close (strict, non-runtime)
Owner acceptance: FINAL-PIXEL-CLOSE-OWNER-ACCEPTANCE.md. Six unique screens, original reference SHA-256 values fixed in the tool; duplicated Knowledge screenshot deliberately excluded.
Run from repo root:
```sh
python3 scripts/pixel_close.py --reference-dir /path/to/owner-png --candidate-dir /path/to/real-browser-captures --output-dir /path/to/receipt --commit "$(git rev-parse HEAD)"
```
Python >=3.9 and Pillow required; no new application runtime dependencies. Capture provenance, real route, viewport 1320x826 raster, deterministic authorized fixture data, font versions, browser version, time and animation state must be recorded separately. No screenshots of the owner reference rendered as the candidate. Missing files, invalid dimensions, modified baseline, and nonzero raw pixel differences block the comparator. Document rendering differences separately and require owner acceptance if strict identity cannot be attained; never alter baseline or hide differences. Every screenshot must also pass interaction and permission testing; a zero-diff is not a functional certification.

Self-test in local isolated container: exact reference copy (algorithm only) returned 0; one changed pixel returned 1 and counted exactly one; missing candidate returned 1; tampered reference returned 1. Four synthetic checks passed. No actual app screenshots available, no pixel qualification of app performed.

Status: source PNGs remain in the owner's conversation archive; container DNS prevented direct Git access and connector did not expose raw PNG bytes. Import exact owner PNGs via a Git-capable environment; verify the hashes before comparison. Do not fetch approximate or re-encoded copies. No change to production, main or release gates.
