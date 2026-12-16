#!/usr/bin/env python3
"""Strict offline visual receipt: compare six owner-approved PNGs to real screenshots.

Usage: python pixel_close.py --reference-dir REFS --candidate-dir SHOTS --output-dir REPORT
Requires Pillow. No resize, alignment, masks, or tolerance. A nonzero diff is not accepted.
The candidate directory must contain screenshots captured by a real app, not copies of REFS.
This tool checks pixels, not the provenance of screenshots or functional behaviour.
"""
import argparse
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageStat

REFERENCES = {
    '01-accueil.png': '8135f30de6748de1a8c42c3789bf9f663c49ce75cfd41d907cd5b84fa279cae5',
    '02-applications.png': 'a5b177904b8a57e64b06cc9c04ba0241722afc1bf72306c93ec1d70fba7226ce',
    '03-connaissances.png': 'fdd94ec87b8b9d4dec30a7563ddcdb3d5b7a1fbe4ee8ed90fa3c850e68f3dc49',
    '04-missions.png': '47d4d160c37c27bbb19a325ff7bb0cd2eac18fe9d34f3c37cc60e80e284fe904',
    '05-agents.png': '135f1b580b22bade352a3c54677775287e2cbef7f682288bdd9f6b91c5c2bb02',
    '06-atelier.png': '14860cff0c299d4171ef7fe622a232e0bc97af0d1dfe8493258a00514ef46e6b',
}
SIZE = (1320, 826)


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def open_png(path, size=SIZE):
    with Image.open(path) as image:
        if image.format != 'PNG' or image.size != tuple(size):
            raise ValueError(f'Expected PNG {tuple(size)}, got {image.format} {image.size}')
        rgba = image.convert('RGBA')
        if rgba.getchannel('A').getextrema() != (255, 255):
            raise ValueError('Screenshot must be opaque')
        return rgba.convert('RGB')


def compare(reference, candidate, out):
    raw = ImageChops.difference(reference, candidate)
    r, g, b = raw.split()
    maximum = ImageChops.lighter(ImageChops.lighter(r, g), b)
    histogram = maximum.histogram()
    changed = reference.width * reference.height - histogram[0]
    raw.save(out / 'diff-raw.png')
    maximum.point(lambda v: 255 if v else 0).save(out / 'diff-mask.png')
    Image.blend(reference, candidate, 0.5).save(out / 'overlay.png')
    return {
        'changed_pixels': changed,
        'total_pixels': reference.width * reference.height,
        'changed_percent': 100 * changed / (reference.width * reference.height),
        'mean_absolute_channel_error': sum(ImageStat.Stat(raw).mean) / 3,
        'max_channel_error': max(i for i, count in enumerate(histogram) if count),
        'difference_bbox': maximum.getbbox(),
        'status': 'identical_pixels' if changed == 0 else 'difference_review_required',
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--reference-dir', type=Path, required=True)
    p.add_argument('--candidate-dir', type=Path, required=True)
    p.add_argument('--output-dir', type=Path, required=True)
    p.add_argument('--commit', required=True, help='Actual candidate Git revision')
    p.add_argument('--manifest', type=Path, help='Reference manifest (Social Studio pack): per-reference SHA-256 and size '
                   'replace the six historical Pixel Close references. Same strict policy: no resize, masks or tolerance.')
    p.add_argument('--only', nargs='*', help='With --manifest: compare only these reference names (e.g. SS01.png)')
    args = p.parse_args()
    if args.reference_dir.resolve() == args.candidate_dir.resolve():
        p.error('reference and candidate directories must differ')
    for source in (args.reference_dir, args.candidate_dir):
        if args.output_dir.resolve().is_relative_to(source.resolve()):
            p.error('output must be outside source directories')
    args.output_dir.mkdir(parents=True, exist_ok=True)
    references = {name: (expected, SIZE) for name, expected in REFERENCES.items()}
    if args.manifest:
        # Social Studio pack (docs/product/social-studio-references/manifest.json): each reference carries its own size.
        entries = json.loads(args.manifest.read_text(encoding='utf-8'))
        references = {e['name']: (e['sha256'], (e['width'], e['height'])) for e in entries
                      if not args.only or e['name'] in args.only}
    records = []
    for name, (expected, size) in references.items():
        reference, candidate = args.reference_dir / name, args.candidate_dir / name
        out = args.output_dir / Path(name).stem
        out.mkdir(exist_ok=True)
        row = {'screen': name, 'expected_reference_sha256': expected, 'expected_size': list(size)}
        try:
            row['reference_sha256'] = sha256(reference)
            if row['reference_sha256'] != expected:
                raise ValueError('Reference hash mismatch: never replace owner baseline')
            row['candidate_sha256'] = sha256(candidate)
            row.update(compare(open_png(reference, size), open_png(candidate, size), out))
        except (OSError, ValueError) as exc:
            row.update(status='blocked', error=str(exc))
        records.append(row)
    success = all(row['status'] == 'identical_pixels' for row in records)
    report = {'commit': args.commit, 'reference_set': 'social-studio-manifest' if args.manifest else 'pixel-close-six', 'policy': 'strict_raw_no_masks_no_resize',
              'pixel_comparison_passed': success, 'functional_qualification': 'not_checked',
              'capture_provenance': 'not_checked', 'screens': records}
    (args.output_dir / 'report.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2))
    return 0 if success else 1


if __name__ == '__main__':
    raise SystemExit(main())
