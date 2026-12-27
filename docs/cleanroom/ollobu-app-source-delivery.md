# Developer Studio — versioned source handoff

The Atelier Versions tab offers **Source ZIP** for an owner’s app creation consisting of library source files. The archive is a private source handoff, not an APK, IPA, desktop installer or proof that an app builds. It never publishes or changes the project.

The archive contains only files recorded in the chosen version, at their recorded SHA-256. A retained historic text copy can be used after the current file changes; missing history, unknown digest, binary or unsupported text, unsafe archive path, private-key-like filename, cross-platform filename collision, reserved manifest path or size limit refuses the entire package. It does not silently substitute newer content. Limits: 80 files, 1 MiB per text file, 8 MiB total. It is not a complete secret scanner; review code before sharing. Existing folder exports, page exports and desktop shortcuts keep their existing behavior.

`ollobu-delivery.json` identifies the saved version, exact archive paths, byte counts and SHA-256. Build, tests, signing and publication are explicitly `not-run`. Same version and retained files produce the same archive bytes on the same runtime. To recover a previous version, choose it from Versions and export again; if its sources are no longer retained, the server refuses rather than fabricating a package.

Actual native application build/sign requires a separately controlled build environment with SDKs, verified dependencies and signing credentials; installation, real device tests and publication remain separate authorized actions. No app-store deployment is implied by a source archive.
