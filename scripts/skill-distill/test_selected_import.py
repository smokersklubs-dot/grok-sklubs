import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from index_sessions import collect

class SelectedImportTest(unittest.TestCase):
    def test_selected_import_never_discovers_unselected_sessions(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            selected = root / "selected"
            selected.mkdir()
            (selected / "export.json").write_text(json.dumps({"chat_messages":[{"sender":"assistant","content":[{"type":"text","text":"Vérifier le cadrage en montage vidéo avant de livrer le MP4."}]}]}), encoding="utf-8")
            hidden = root / ".claude/projects/unselected.jsonl"
            hidden.parent.mkdir(parents=True)
            hidden.write_text(json.dumps({"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Vérifier ffmpeg UNSELECTED_REF."}]}}),encoding="utf-8")
            outside = root / "outside.json"
            outside.write_text((selected / "export.json").read_text(), encoding="utf-8")
            try:
                (selected / "unexpected.json").symlink_to(outside)
            except OSError:
                # Windows without symlink privileges still exercises strict selection.
                pass
            with patch.dict("os.environ", {"CLAUDE_CONFIG_DIR": str(root / ".claude"),"CODEX_HOME": str(root / ".codex")}):
                out = root / "out"
                report = collect(root,out,imports=selected)
            self.assertEqual(report["analysés"], {"Claude (export)":1})
            self.assertNotIn("unselected", (out/"index-prive.json").read_text())
            self.assertNotIn("UNSELECTED_REF", (out/"extraits-video-prives.jsonl").read_text())

    def test_multi_conversation_export_requires_explicit_selection(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            selected = root / "selected"
            selected.mkdir()
            def chat(marker):
                return {"chat_messages":[{"sender":"assistant","content":[{"type":"text","text":"Vérifier le montage vidéo avec ffmpeg " + marker + "."}]}]}
            (selected / "export.json").write_text(json.dumps([chat("SELECTED_A"),chat("NOT_SELECTED_B")]),encoding="utf-8")
            out = root / "out"
            report = collect(root,out,imports=selected)
            self.assertEqual(report["analysés"], {})
            self.assertIn("conversation", str(report["erreurs"]).lower())
            report = collect(root,out,imports=selected,conversation_index=0)
            self.assertEqual(report["analysés"], {"Claude (export)":1})
            excerpts = (out / "extraits-video-prives.jsonl").read_text()
            self.assertIn("SELECTED_A", excerpts)
            self.assertNotIn("NOT_SELECTED_B", excerpts)
            # Reject the conflicting options before any local discovery.
            with patch("index_sessions.jsonl_messages", side_effect=AssertionError("unexpected local scan")):
                hidden = root / ".claude/projects/unselected.jsonl"
                hidden.parent.mkdir(parents=True)
                hidden.write_text("{}",encoding="utf-8")
                with patch.dict("os.environ", {"CLAUDE_CONFIG_DIR": str(root/".claude"),"CODEX_HOME": str(root/".codex")}):
                    with self.assertRaises(ValueError):
                        collect(root,out,imports=selected,conversation_index=0,scan_local=True)
