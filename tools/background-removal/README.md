# Local portrait cutout (opt-in)

This isolated CPU adapter is a **portrait** matting engine, not a product/general-object removal tool. No network request, model download, user data upload, provider fee or API key occurs during inference. It includes an authenticated server preview route; it is not yet a shipping UI feature. The editor must still verify the current session/project/layer/source before applying the preview.

## Model / third-party notices

- MODNet by ZHKKKe and authors: [upstream](https://github.com/ZHKKKe/MODNet#license) explicitly states Apache-2.0 for code, models and demos excluding GIF. [Conversion guide](https://github.com/ZHKKKe/MODNet/blob/master/onnx/README.md).
- Quantized converted model by Xenova: [Apache-2.0 model card](https://huggingface.co/Xenova/modnet/tree/fa2fa546052fba4c08921230a26cc69a333fca12); this is a third-party conversion, not the upstream author's original ONNX. Pinned file is [model_quantized.onnx](https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model_quantized.onnx), 6,632,188 bytes; SHA256 `92e49898c3e05a6d7a944fc67a8cb87c4aad754ffb6ebd949528c7d1105fee3a`. Model is not bundled or fetched automatically.
- If redistributing the checkpoint, preserve upstream attribution and Apache-2.0 license/NOTICE as applicable: https://www.apache.org/licenses/LICENSE-2.0. Independently review model-training dataset terms for your intended jurisdiction/use.
- Test fixture from [scikit-image astronaut docs](https://scikit-image.org/docs/stable/api/skimage.data.html#skimage.data.astronaut): NASA public-domain photo of Eileen Collins (test only, not endorsement). [Pinned download](https://raw.githubusercontent.com/scikit-image/scikit-image/v0.24.0/skimage/data/astronaut.png), SHA256 `88431cd9653ccd539741b555fb0a46b61558b301d4110412b5bc28b5e3ea6cb5`.

## Isolated environment and explicit activation

Use Python 3.12 and an isolated venv. Lockfile and dependency vulnerability review are required before server packaging. The recorded pilot used ONNX Runtime 1.23.2, NumPy 2.3.5, Pillow 13.0.0. Install the exact tested versions into a dedicated temporary environment only, or an independently approved environment:

```sh
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
# Obtain the pinned model once, verifying SHA256 (the runtime rechecks the bytes).
# Use the local model file; specify a new non-existing PNG destination.
OLLOBU_LOCAL_PORTRAIT_MATTING=1 python modnet.py --model /path/modnet.onnx --source /path/input.png --output /path/new-cutout.png
```

Failures exit nonzero without creating a partial output. Destination is never overwritten. PNG, JPEG, WEBP single-frame sources are accepted; displayed EXIF orientation is preserved, raw encoded orientation may be normalized. Existing alpha can only decrease. RGB of the decoded, oriented image is preserved (metadata is not copied). Output dimensions are unchanged. Output budget defaults to 4,490,000 bytes for the current Canvix data URI cap; callers must enforce the entire document budget and may pass a smaller limit. No implicit resize, flatten or fallback.

```sh
PINNED_MODNET=/path/modnet.onnx NASA_PORTRAIT=/path/astronaut.png python -m unittest -v
```

## Acceptance and integration boundary

Real CPU pilot (AMD EPYC 9V74 cloud host, 2 intra-op threads, CPUExecutionProvider, no GPU): 512×512 portrait loaded 0.097 s; five inferences 0.852/0.511/0.292/0.218/0.218 s; warm median 0.255 s, process peak RSS 410.75 MiB. 512×384 crop inferred at 672×512 in 0.416 s; output remains 512×384. Five runs equal, image RGB preserved, zero/half alpha respected, PNG roundtrip exact. Real six-test adapter suite passed, including disabled flag, missing/corrupt weights, invalid/animated input, existing destination, and output budget rejection. This is not a Contabo benchmark, an annotated quality benchmark or a mobile qualification. Visual inspection: hair/body isolated, most held helmet deleted. Do not market as universal removal.

Future Canvix integration must capture the authenticated account/project/page/layer/source revision, reject if locked, stale, deleted or switched; publish only one undoable layer update with geometry/z-order preserved. Return failure if output exceeds remaining doc budget. Always show a preview with undo. No silent replacement of existing image. Any object/product mode needs a separately qualified prompted semantic model (e.g. Apache-2.0 Meta SAM2.1 tiny); binary segmentation does not provide equivalent fine-hair alpha. Do not call any paid service as fallback.


## Authenticated server preview (Linux only)

The service stays unavailable until these administrator-owned absolute paths and flag are present. Model bytes are rehashed before use; they must never be supplied by a request. Run the server as an unprivileged user in a container with bounded aggregate memory/CPU, denied outbound network for this worker, and private temporary filesystem. Do not mount customer secrets in the worker. Use an audited Python venv; do not activate against production before qualification.

- `OLLOBU_LOCAL_PORTRAIT_MATTING=1`
- `OLLOBU_PORTRAIT_PYTHON=/absolute/path/to/venv/bin/python`
- `OLLOBU_PORTRAIT_SCRIPT=/absolute/path/to/tools/background-removal/modnet.py`
- `OLLOBU_PORTRAIT_MODEL=/absolute/path/to/modnet.onnx`

Worker environment is restricted, process count is one concurrent worker per server process, CPU cap 12 seconds, wall timeout 20 seconds, address space 2 GiB and output file 4.49 MB. On cancellation/timeout the server SIGKILLs the child, waits for close, deletes its account-scoped temporary directory, then releases worker capacity. These are local process caps, not proof of container egress isolation or cross-replica rate limiting.

- GET `/api/designs/portrait-cutout/status` gives `{configured,mode:"portrait"}` only to an authenticated user.
- POST `/api/designs/:id/portrait-cutout` accepts `{baseVersion,page,layerId,sourceHash}`: page zero-based; sourceHash is SHA256 hex of the exact UTF-8 data URI in the saved image layer. No URL, upload or executable input accepted. It loads only that account's saved design; rejects stale/locked/foreign/deleted sources; rechecks after inference. Response `{src,baseVersion,page,layerId,sourceHash,model}` is a PNG RGBA preview only. It never writes the design or publishes anything. Client must recheck preview identity, then apply one undoable update. 503 local model unavailable, 429 busy, 409 stale/cancelled, 404 unknown account design/layer, 400 invalid, 413 budget, 500 failed. Never call a paid fallback.

Seven server tests passed locally via actual Hono request handling, including three real CPU tests: worker result with concurrent refusal, route through actual child returning RGBA without mutating saved fixture, and cancellation cleanup/recovery. The route tests use a controlled in-memory owner store fixture, not the live DB; normal mount uses the existing owner-scoped getDesign. Optional real tests require local env vars above and `PORTRAIT_TEST_FIXTURE` pointing to the pinned NASA fixture. No remote device test or deployment performed.

## Separate product/object mode (SAM2.1 Hiera-Tiny, explicit point/box)

This is **prompted semantic selection**: the customer chooses a point or a box on the displayed image. It is not automatic universal product removal or fine-hair matting. The binary mask preserves existing alpha inside the selection; outside it is transparent. Use a box around the whole product by default, then positive/negative points for refinement, and preview before applying. Clicking an object's label can select only the label (real pilot 13.2% IoU against full-product reference); a click on the solid body qualified 99.9% in the simple synthetic fixture. Box-only second object achieved 99.19%; combined box/points 99.90% and 99.34%, zero wrong-object pixels in both. These are geometric synthetic tests, not photographic quality claims.

- [Meta SAM2 official code and checkpoints, Apache-2.0](https://github.com/facebookresearch/sam2#license). [SA-V dataset license](https://github.com/facebookresearch/sam2/blob/main/sav_dataset/README.md) (CC BY 4.0).
- [Converted ONNX model by cstr](https://huggingface.co/cstr/sam2.1-hiera-tiny-ONNX/tree/12bdf0f712731bd0b52ccbff807683ce49b726b9) Apache-2.0; this is a third-party conversion, not the original Meta checkpoint. Retain the applicable Apache-2.0 license/NOTICE/attribution for redistribution. [Model metadata](https://huggingface.co/cstr/sam2.1-hiera-tiny-ONNX/blob/12bdf0f712731bd0b52ccbff807683ce49b726b9/model.json).
- Exact pinned [encoder.onnx](https://huggingface.co/cstr/sam2.1-hiera-tiny-ONNX/resolve/12bdf0f712731bd0b52ccbff807683ce49b726b9/encoder.onnx), 109,473,919 bytes SHA256 `4fda6e68561e27808cedffa8689749a622bba5f11ba66f4ca4e3a8a9f6360db5`.
- Exact pinned [decoder.onnx](https://huggingface.co/cstr/sam2.1-hiera-tiny-ONNX/resolve/12bdf0f712731bd0b52ccbff807683ce49b726b9/decoder.onnx), 20,655,795 bytes SHA256 `0ae944e08e55814c19afa4d143ef07b1a3dbad2decd77c15ec3ab220b9f57247`.
- Real CPU cloud pilot, 2 intra-op threads: loaded in 2.68 s, encoder 2.78 s, repeated decoder on same embedding 0.06–0.074 s, peak process RSS 1,217 MiB. The present server worker deliberately starts fresh per request (no persistent embedding cache): actual route test took about 5.74s including setup. Not a Contabo/mobile benchmark.
- Opt in on Linux with `OLLOBU_LOCAL_OBJECT_CUTOUT=1`, absolute administrator files `OLLOBU_OBJECT_PYTHON`, `OLLOBU_OBJECT_SCRIPT` (sam2.py sibling to modnet.py), `OLLOBU_OBJECT_ENCODER`, `OLLOBU_OBJECT_DECODER`. Status checks presence and size; Python verifies exact hashes before parsing model weights. CPU 30 s, wall 45 s, address-space 4 GiB; global admission one worker shared with the portrait engine per server process. Same scratch/egress/cgroup requirements as portrait.
- GET `/api/designs/object-cutout/status` gives `{configured,mode:"object"}`.
- POST `/api/designs/:id/object-cutout` same saved identity as portrait plus `prompt:{box?:[x0,y0,x1,y1],points?:[{x,y,positive:boolean}]}` both normalized 0..1 relative to the displayed image, not its canvas transform. Require a positive point or a valid non-empty box, at most eight points, reject extras; response model `sam2.1-hiera-tiny-point-box-v1`. No project mutation, same owner/version/hash/locked revalidation, same result budget and no provider fallback.
- `PINNED_SAM_ENCODER=/path/encoder.onnx PINNED_SAM_DECODER=/path/decoder.onnx python -m unittest -v test_sam2.py` (fixture generated by test). Server real test additionally needs `OBJECT_TEST_FIXTURE` to a local 640×420 synthetic fixture generated by `test_sam2.fixture()`; set both model environments to verify shared admission.
- Combined test suite: 9 Python and 10 TypeScript tests with real weights and Hono in-memory owner-store fixture. Full app live DB and browser/device/production deployment still unqualified.
