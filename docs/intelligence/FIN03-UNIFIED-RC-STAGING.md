# FIN03 unified release integration — staging, NOT deployable
Frozen source heads (do not confuse with latest branches): CM07 #118 47406acc02988e1b9fd0a4876a4170ee2845fc20, agents #124 a3e7a371704a811bef88ed27b7fdeba0e60b1f43; common ancestor fc7d1cf02356236e1488b5e6a14ef831f8f960b8. Full nontruncated tree audit. Base tree is CM07/product-master to preserve existing studio and visual work. Imported 340 paths whose CM07 blob still equals the ancestor and whose agent blob changed; exact source blobs, no deletions or forced updates. Excluded 1 deployment/workflow/deleted paths. Explicitly chose native #124 migrations/index.ts for candidate V44 after matching all 32 common migration blobs; both creative DDL families are retained in the tree. This is a staged one-parent commit, NOT a completed merge, NOT a release candidate qualified for launch. Shared paths other than migrations/index.ts remain exactly CM07 until manual three-way reconciliation. Incompatible references, compile errors and partial functions are expected until reconciliation; do not boot or deploy from this branch. Existing UI work is carried over, no new visual design.

## Unresolved paths (32)
- .github/workflows/android.yml | ancestor=f5d0d613ecee0fca155b9d753bdf63a3845a12c4 | CM07=7e74e709384e5698fbec60d1c76a372d6c40a700 | agents=02e44b9374bd58e8778138219e96201e506e3742
- .github/workflows/ci.yml | ancestor=6814bd03fd4db724cf434a6be017b31e7174a462 | CM07=d809815baf8c998580431de46f57f5b216cf3ae4 | agents=7b0186ff486ce47dc9a47793e864076eab67ad3f
- CLAUDE.md | ancestor=absent | CM07=ce40b0292943723e22fc86552723c077c3c9ce1b | agents=c9bfc2f18533986ea99cabb67b92de0ee45dfa9b
- README.md | ancestor=b8d454339868194050e6f6b0f3752058af5cfab0 | CM07=b9d4fc4368637268bac863e6d4b0636a24f56d8f | agents=da6a0d8d3e52bc651f2ea4fb2ccdd817c55e4028
- docs/API.md | ancestor=6ffbfd1cad3c74a73f1ce1d3425df7bed9834848 | CM07=4e3481ecaecd0e937e7ac96f6faf58d7709692b5 | agents=7a831b88c4541fec32018a2bb3fdbe96589ca039
- package-lock.json | ancestor=325bf2adb48903283ff103c5bbfab8aed1ae3823 | CM07=689496d52efef02c2a33fc106c382c1c056b07e4 | agents=bddc36eeb847c61ac77e1223f4d7234439af8ce4
- server/src/agent/authorize.ts | ancestor=47bc7d3740078abcc5fbbc8f6cca935a52aa4bf0 | CM07=8314940394f2a7f028e60c3de61dd502279675ba | agents=931b2f80e0b2dcf7899a827142403ebe6af5d735
- server/src/agent/loop.ts | ancestor=96fcfdc3c7d05ecedd43ce65b76cdeb8e0e34c00 | CM07=078490da1201ca99e91fdd5b4912046b3d844c7c | agents=3de42c24f674f97599f8ae541258d9099576381c
- server/src/agent/tools.ts | ancestor=5163bb21c2c9b669a807bf547a951cef81392677 | CM07=2b9235d0006837922aac6044de92949e67fa84f4 | agents=fe13ba926689189ad91c2bf705bb33b69f7052a9
- server/src/convshareroutes.ts | ancestor=4b79b172ced2da006f02d02a874c2a320b65c57e | CM07=29586e656c4b35becf770d217dda838725bd373b | agents=b956d89fa56ba5274f1539cf392cf186affc489a
- server/src/i18n.ts | ancestor=c8890e81f25eeaef2f023cedf7d6f88d14661e13 | CM07=85df8725f7b80a221dfc67f84f605e666a61946c | agents=5a37012315adeb0c3eaac37a71d66faa5148c1ed
- server/src/llm/types.ts | ancestor=30988dd375d69ccb6cd7174db7fae2e47b01743a | CM07=f1c190547ec86285bd533076bce2d22013d87565 | agents=ddef32bd7ba3740324405665e045c3c6429b3396
- server/src/shared.ts | ancestor=c8b0393b539a07ce0b1f95852ab9995835c97a9a | CM07=a8092cc8cf98817c6dca5429ba2e10c1fce051e7 | agents=20947db94ac57f9bcee4b78113c11f9ed40c5ff3
- server/src/store.ts | ancestor=337ee40b84a8a6f63c202e7134a99e2f7f9f31c0 | CM07=1d619ea3ae5fcaada121408cec38eceedadf8199 | agents=6527b6cb061f5b1989eddad9c187f2bda086e05f
- server/src/usage.ts | ancestor=f8df764c1711cd72b7b4e3d29146adffc0200bc3 | CM07=a4879f5a842de51129835c6f19a81feb5863af78 | agents=9f957b85b5d8bd5340682c931816e35fca36d27e
- server/test/comfort-wave7.test.ts | ancestor=d35dcf63ace16aedb847025cf7b97cbb049f9f92 | CM07=6c07fcf9f8a930c7422212498d53b1a1e24a8a8d | agents=1d2ab61fd71fbf2c4938c9a3e2498ce2a307508e
- server/test/isolation.test.ts | ancestor=1a88ae645240ea0310671d44d0af8731a4b59e76 | CM07=05847191ecfc305822212c0caa3192b46725bda1 | agents=f8ca271ff29355eebb4985f7a939b5190d53b1db
- web/scripts/check-responsive.mjs | ancestor=6e7463358cbf4c2373090dad7d761df968d293e5 | CM07=06790fe065a8d9fa2f0182debe5c1de9582cecfe | agents=c28742e5abdaba70b3bb6e57cf95375955657d87
- web/src/components/AppSettings.tsx | ancestor=934d170f4426e0151d0b4f8c7dfc97ae3249513e | CM07=847b3a691ae684aab185ae69581ec82df903204d | agents=ec9e302818dc5e10e1a078c5a7a1fa1c87ec3cef
- web/src/components/Onboarding.tsx | ancestor=3346157138c228df44b5ccf375f9f0737120a208 | CM07=7563e10d75a39a8defe2b2fe45b3403410c8c036 | agents=03afd490955462d31bd133596d069c88ef32199e
- web/src/components/Sidebar.tsx | ancestor=bdf9238e0f84249632567e4f07f9ca1aa75790d1 | CM07=df89e9d3ced63bb863527119c28e9a6c86f41cb7 | agents=7980c7144072112043bac17ad2482b2eca282d5c
- web/src/components/Transcript.tsx | ancestor=1eb544756f15da8ad989e91f81057b2f86c9a011 | CM07=be2ad6808ecbe62dcaf9b6b969c2c19d09347b67 | agents=efe0e457e26018b1a691ad02f286d993a921a3ba
- web/src/dev/Gallery.tsx | ancestor=97a5bac80cba8774ca7fe59a9d5f8ec7b60d8642 | CM07=031bbe532b5cd7f3ec9c894ee2223f367e5f21b0 | agents=a3bbe5199c01acd356f28fcdc06e78bfa005931f
- web/src/i18n/de.ts | ancestor=bc4ace664d006ef8656d6c3cf571a5eac6087747 | CM07=26b0ad0ded82b5336112f211557e908ea7af8e33 | agents=c919b734393896cdd8213bfb78352c2938e48a77
- web/src/i18n/en.ts | ancestor=94138cbe4db191bb52e8eb597cad457860423bdd | CM07=21b5dbd52fb73bb0b1fa202a00ded67af9c5978a | agents=53736f48a03d984d77132f44c8844c0145f4bc6d
- web/src/i18n/es.ts | ancestor=61694189bc322b366a56f49f6f31b06eedabbf86 | CM07=0daa9db26049c7add7cdfa9e2111ed235f00b16e | agents=c064b1fa64a17c02c40989415f0545f90e9f80ef
- web/src/i18n/fr.ts | ancestor=9bb585161dcc8b9f3ae0990905c9145124d242a9 | CM07=cd36731e15d45128f16e50c202f122f9ea043676 | agents=cf5af7fdcf1cde2afe8061d2eea16176a71e0c4b
- web/src/i18n/it.ts | ancestor=bb6ded8cb4156410d9f0f5153299af78d7682c95 | CM07=c0260b18e12f2123b60f9502e73de3642bd89da3 | agents=85c35311a2f9f12407b32f94851d70850c132e69
- web/src/i18n/pt.ts | ancestor=02d81096c79a102fb6f9c28791f9020bcca96fda | CM07=e813a6712fd07cd58dfa381968113bd6fe7adc5f | agents=6bde3ff3b33f0d23739209d304b5dcd49abb866d
- web/src/i18n/zh.ts | ancestor=61b361314d2d84158348b185a57ec94ff18c887d | CM07=5fbd75603bc3374a672cabd19169acc3a391cf3b | agents=9a1c346a62b1d4beab0ee67d3a866a5d39433f49
- web/src/store.ts | ancestor=79d7e668c3bf2901ac171ad7ba250b8d57779e4d | CM07=6a61115f1bb4dbf4c18037cade3cc7e9db747848 | agents=069229bf2f950d24a657d3759414125c19e7d4ca
- web/src/styles/base.css | ancestor=8c863710ee948b45f18c5b8b1c230007b15046fb | CM07=556db20ec7f580d691f2f60bd9b3eecab415dace | agents=6647dca62933733bf9e0e3709ae736c102752e94

## Explicit candidate migration choice
- server/src/migrations/index.ts: native agent branch blob 7db1dcbd9fb087bc0ed947cc725479a70a91be21; 43/44 preserve creative data and native numbering; actual production DB uninspected, offline-copy fixtures and real restore still required. Resolve new parallel migration numbers against fresh heads.

## Deferred non-overlapping deployment paths
- deploy/docker-compose.qwen-test.coolify.yml

## Integration order
1. Reconcile native authorization, tool registrations, loop, store and shared types (preserve all security and tenant boundaries). 2. Reconcile package-lock and actual workspace manifests; npm ci, typecheck, migration tests on fixtures for both lineages, full build. 3. Preserve existing UI styles and i18n from both branches, qualify browser/mobile. 4. Bind the existing Guardian/Power Manager to general-agent authorization and real hardware, verify independent stop and failover. 5. Final review and exact-head CI before any release. No deploy, main merge, new dependency or spend. Existing feature branches untouched. Re-evaluate other active PRs before declaring a unique complete product.