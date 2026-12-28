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
            (selected / "unexpected.json").symlink_to(outside)
            with patch.dict("os.environ", {"CLAUDE_CONFIG_DIR": str(root / ".claude"),"CODEX_HOME": str(root / ".codex")}):
                out = root / "out"
                report = collect(root,out,imports=selected)
            self.assertEqual(report["analysés"], {"Claude (export)":1})
            self.assertNotIn("unselected", (out/"index-prive.json").read_text())
            self.assertNotIn("UNSELECTED_REF", (out/"extraits-video-prives.jsonl").read_text())
