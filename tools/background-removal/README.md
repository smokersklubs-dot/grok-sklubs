# Local portrait cutout (opt-in)

This isolated CPU adapter is a **portrait** matting engine, not a product/general-object removal tool. No network request, model download, user data upload, provider fee or API key occurs during inference. It is not yet a Canvix endpoint, browser module, or shipping UI feature. Ownership, access checks, cancellation, process timeouts and concurrency quotas remain mandatory for its future caller.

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
