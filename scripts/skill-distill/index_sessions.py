"""Build a private, source-linked method index from user-visible AI work. Python 3.10+."""
import argparse
import hashlib
import json
import os
import re
import sqlite3
import tempfile
from collections import Counter
from pathlib import Path

from video_evidence import editing_passages
from chat_exports import conversations

# Private excerpts are kept separately from labels, settings and local locators.
TOPICS = {
    "découpage et raccords": r"storyboard|découpage|shot list|shotlist|match cut|raccord|rough cut|animati(?:que|c)\b",
    "timeline et montage": r"timecode|timeline|multitrack|multipiste|séquen[cs]e vidéo|montage vidéo|video edit|premiere pro|davinci resolve|capcut|openmontage",
    "compositing et animation": r"compositing|rotoscop|keyframe|image.clé|motion graphics|remotion|after effects",
    "voix et mixage": r"voice.?over|voix.off|ducking|loudnorm|\bLUFS\b|mixage|dialogue track",
    "sous-titres": r"sous.titre|subtitl|captioning|\.srt\b|\.vtt\b",
    "étalonnage": r"étalonnage|color grad|rec\.?\s?709|vectorscope|waveform monitor|balance des blancs",
    "encodage et livraison": r"ffmpeg|ffprobe|libx26[45]|yuv420p|\bprores\b|export.{0,12}mp4",
    "contrôle du film": r"blackdetect|silencedetect|show_frames|synchronisation audio|audio.video sync|images? (?:du |de )?début.{0,30}milieu",
    "dessin et image": r"illustration|inpainting|détourage|retouche|texture pbr",
    "interfaces et accessibilité": r"accessibilité|accessibility|navigation clavier|design system",
    "tests et reproductibilité": r"test de régression|regression test|reproducib|reproductib|test d.intégration",
}
MATCH = [(label, re.compile(expr, re.I)) for label, expr in TOPICS.items()]
VIDEO = set(list(TOPICS)[:8])
MEDIA = re.compile(r"\b(?:[1-8]\d{2,3}\s?[x×]\s?[1-8]\d{2,3}|(?:23\.976|24|25|29\.97|30|50|59\.94|60|120)\s?(?:fps|i/s)|(?:44\.1|48|96)\s?kHz|(?:16:9|9:16|1:1|4:3)|yuv420p|libx264|prores|H\.?264|AAC)\b", re.I)


def jsonl_messages(path, source):
    with path.open("rb", buffering=1024 * 1024) as stream:
        for i, line in enumerate(stream, 1):
            # Skip binary attachments and tool output before decoding large records.
            if source == "Codex" and b'"response_item"' not in line[:160]:
                continue
            if source == "Codex" and b'"assistant"' not in line[:1000]:
                continue
            if source in ("Claude", "pi/omp") and b'"text"' not in line:
                continue
            try:
                row = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            if not isinstance(row, dict):
                continue
            if source == "Codex" and row.get("type") == "response_item":
                p = row.get("payload", {})
                if p.get("type") == "message" and p.get("role") == "assistant" and p.get("recipient") in (None, "all") and p.get("channel") in (None, "final", "commentary") and p.get("phase") in (None, "final_answer", "commentary"):
                    for part in p.get("content") or []:
                        if isinstance(part, dict) and part.get("type") in ("text", "output_text"):
                            yield i, part.get("text", "")
            elif ((source == "Claude" and row.get("type") == "assistant")
                  or (source == "pi/omp" and row.get("type") == "message")):
                m = row.get("message") or {}
                if row.get("isMeta") or row.get("isSidechain") or row.get("isCompactSummary") or m.get("role") != "assistant":
                    continue
                for part in m.get("content") or []:
                    if isinstance(part, dict) and part.get("type") == "text":
                        yield i, part.get("text", "")


def summarize(messages, observe=None):
    frequencies = Counter()
    evidence = []
    for location, message in messages:
        if not isinstance(message, str) or re.search(r'skill[- ]distill|index_sessions\.py', message, re.I):
            continue
        if observe:
            observe(location, message)
        found = [label for label, pattern in MATCH if pattern.search(message)]
        if found:
            frequencies.update(found)
            evidence.append({"repère": location, "thèmes": found,
                             "réglages_mentionnés": sorted({m.group().lower() for m in MEDIA.finditer(message)})
                             if VIDEO.intersection(found) else [],
                             "extraits": editing_passages(message, [p for t, p in MATCH if t in VIDEO and t in found])
                             if VIDEO.intersection(found) else []})
    return frequencies, evidence


def atomic(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as f:
        f.write(content)
    os.replace(f.name, path)


def collect(home, output, imports=None, catalogue=None, *, scan_local=False, conversation_index=None):
    if catalogue:
        from work_index import WorkIndex
        work = WorkIndex(catalogue)
        locators = {}
    records, errors, counts = [], [], Counter()
    visited = set()

    def add(source, path, messages, session=""):
        key = (source, str(path.resolve()), session)
        if key in visited:
            return
        visited.add(key)
        ref = hashlib.sha256(json.dumps(key).encode()).hexdigest()[:16]
        if catalogue:
            locators[ref] = {"fichier": str(path), "session": session}
        try:
            freq, evidence = summarize(messages, (lambda n, m: work.observe(ref, source, n, m)) if catalogue else None)
        except (OSError, sqlite3.Error, ValueError) as err:
            errors.append({"source": source, "fichier": str(path), "erreur": type(err).__name__})
            return
        counts[source] += 1
        if evidence:
            records.append({"id": ref, "source": source, "fichier": str(path), "session": session,
                            "fréquences": dict(freq), "repères": evidence})

    selected_exports = {path for path in imports.rglob("*.json")
                        if path.is_file() and path.resolve().is_relative_to(imports.resolve())} if imports else set()
    if conversation_index is not None and (scan_local or len(selected_exports) != 1):
        raise ValueError("A conversation index requires exactly one selected JSON file and no local scan.")
    if scan_local:
        codex_root = Path(os.environ.get("CODEX_HOME") or home / ".codex")
        claude_root = Path(os.environ.get("CLAUDE_CONFIG_DIR") or home / ".claude")
        for source, folder, pattern in [
            ("Codex", codex_root / "sessions", "rollout-*.jsonl"),
            ("Codex", codex_root / "archived_sessions", "rollout-*.jsonl"),
            ("Claude", claude_root / "projects", "*.jsonl"),
            ("pi/omp", home / ".pi/agent/sessions", "*.jsonl"),
            ("pi/omp", home / ".omp/agent/sessions", "*.jsonl"),
        ]:
            for path in sorted(folder.rglob(pattern)):
                if "subagents" in path.relative_to(folder).parts:
                    continue
                add(source, path, jsonl_messages(path, source))
        # Antigravity's walkthrough is an authored deliverable. The internal conversation is not read.
        for flavor in ("antigravity", "antigravity-cli"):
            for path in sorted((home / ".gemini" / flavor / "brain").glob("*/walkthrough.md")):
                def paragraphs(path=path):
                    with path.open(encoding="utf-8", errors="replace") as f:
                        yield from enumerate(f, 1)
                add("Antigravity", path, paragraphs())
    exports = list((home / ".gemini/tmp").glob("*/chats/session-*.json")) if scan_local else []
    exports.extend(selected_exports)
    for path in sorted(set(exports)):
        try:
            recognized = False
            for source, session, messages in conversations(path, selected_only=path in selected_exports,
                                                               conversation_index=conversation_index if path in selected_exports else None):
                recognized = True
                add(source, path, messages, session)
            if not recognized:
                errors.append({"source": "Export", "fichier": str(path), "erreur": "format non reconnu"})
        except (OSError, ValueError, TypeError, AttributeError) as err:
            errors.append({"source": "Export", "fichier": str(path), "erreur": type(err).__name__})
    db = home / ".local/share/opencode/opencode.db"
    if scan_local and db.is_file():
        try:
            con = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
            try:
                for (session,) in con.execute("SELECT id FROM session ORDER BY id"):
                    messages = con.execute("""SELECT p.id, json_extract(p.data,'$.text') FROM part p
                        JOIN message m ON m.id=p.message_id AND p.session_id=m.session_id
                        WHERE p.session_id=? AND json_extract(m.data,'$.role')='assistant'
                        AND json_extract(p.data,'$.type')='text' ORDER BY p.time_created,p.id""", (session,))
                    add("OpenCode", db, messages, session)
            finally:
                con.close()
        except sqlite3.Error as err:
            errors.append({"source": "OpenCode", "fichier": str(db), "erreur": type(err).__name__})
    by_topic = Counter(label for record in records for label in record["fréquences"])
    video_records = [r for r in records if VIDEO.intersection(r["fréquences"])]
    report = {"analysés": dict(counts), "avec_repères": len(records), "vidéo": len(video_records),
              "vidéo_par_source": dict(Counter(r["source"] for r in video_records)),
              "sources_par_thème": dict(by_topic), "erreurs": errors}
    excerpts = []
    for r in records:
        for event in r["repères"]:
            for passage in event.pop("extraits"):
                excerpts.append({"id": r["id"], "source": r["source"], "repère": event["repère"], "extrait": passage})
    report["extraits_vidéo"] = len(excerpts)
    atomic(output / "extraits-video-prives.jsonl", "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in excerpts))
    atomic(output / "index-prive.json", json.dumps({"bilan": report, "sources": records}, ensure_ascii=False, indent=2))
    brief = ["# Repères pour la distillation vidéo", "",
             "Ces décomptes indiquent les sujets mentionnés. Vérifier le résultat original avant de retenir une méthode.", ""]
    for topic in TOPICS:
        if topic not in VIDEO or topic not in by_topic:
            continue
        examples = sorted((r for r in video_records if topic in r["fréquences"]),
                          key=lambda r: -r["fréquences"][topic])
        brief += [f"## {topic.capitalize()}", f"{by_topic[topic]} références. Exemples pour une revue locale :"]
        for rec in examples[:5]:
            event = next(e for e in rec["repères"] if topic in e["thèmes"])
            brief += [f"- {rec['source']} · {rec['id']} · repère {event['repère']}"]
        brief.append("")
    atomic(output / "reperes-video.md", "\n".join(brief))
    if catalogue:
        report["méthodes"] = work.save(output, atomic)
        selected = {ref for refs in work.sources.values() for ref in refs}
        atomic(output / "sources-methodes-privees.json",
               json.dumps({key: value for key, value in locators.items() if key in selected}, ensure_ascii=False))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--home", type=Path, default=Path.home())
    parser.add_argument("--out", type=Path, default=Path.home() / ".sklubot" / "skill-distill")
    parser.add_argument("--scan-local", action="store_true", help="Explicitly opt in to scanning local assistant session folders.")
    parser.add_argument("--imports", type=Path, help="Directory of selected ChatGPT, Claude or Gemini JSON exports.")
    parser.add_argument("--conversation-index", type=int, help="Zero-based conversation index within exactly one chosen JSON file; no local scan.")
    parser.add_argument("--export", metavar="ID", help="Prepare one indexed reference as an editable Markdown attachment.")
    parser.add_argument("--catalogue", type=Path, help="Local vocabulary exported by catalogue.mjs.")
    args = parser.parse_args()
    if args.imports and not args.imports.is_dir():
        parser.error("--imports must be a directory")
    if args.export:
        index = json.loads((args.out / "index-prive.json").read_text("utf-8"))
        record = next((r for r in index["sources"] if r["id"] == args.export), None)
        if record is None:
            parser.error("Unknown reference ID. See reperes-video.md.")
        lines = ["# Référence de montage à relire", "", f"Source : {record['source']} · {record['id']}", "",
                 "Extraits de travail rapportés par l’assistant. Joindre le rendu de référence pour vérifier le résultat.", ""]
        with (args.out / "extraits-video-prives.jsonl").open(encoding="utf-8") as f:
            for line in f:
                e = json.loads(line)
                if e["id"] == record["id"]:
                    lines.append(f"- [{e['repère']}] {e['extrait']}")
        target = args.out / f"reference-{record['id']}.md"
        atomic(target, "\n".join(lines))
        print(target)
    else:
        if not (args.imports or args.scan_local):
            parser.error("Choose --imports for selected exports, or explicitly opt in with --scan-local.")
        print(json.dumps(collect(args.home, args.out, args.imports, args.catalogue, scan_local=args.scan_local, conversation_index=args.conversation_index), ensure_ascii=True))
