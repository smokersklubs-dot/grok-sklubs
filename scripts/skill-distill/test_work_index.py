import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from index_sessions import collect


class MethodReviewTest(unittest.TestCase):
    def test_only_local_pointers_not_content_or_hidden_steps(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", {"CODEX_HOME": "", "CLAUDE_CONFIG_DIR": ""}):
            root = Path(tmp)
            out = root / "reports"
            catalogue = root / "catalogue.json"
            catalogue.write_text(json.dumps([
                {"id": "sklubot/tableur", "keywords": "tableur doublons", "check": "Vérifier la clé."},
                {"id": "guide/recette", "keywords": "mesurer la performance", "check": "Chronométrer."},
            ]), encoding="utf-8")
            source = root / ".claude/projects/example.jsonl"
            source.parent.mkdir(parents=True)
            source.write_text(json.dumps({"type": "assistant", "message": {"role": "assistant", "content": [
                {"type": "text", "text": "Test effectué sur le tableur. Vérifier les doublons avant de fusionner le dossier PRIVATE_REF."},
                {"type": "text", "text": "Mesurer la performance sur les données avec mot de passe puis vérifier."},
                {"type": "thinking", "text": "Mesurer la performance et tester ceci sans jamais le conserver."},
            ]}}), encoding="utf-8")
            report = collect(root, out, catalogue=catalogue, scan_local=True)
            self.assertEqual(report["méthodes"], {"catalogue": 2, "méthodes_avec_indices": 1, "liens_à_vérifier": 1})
            matches = json.loads((out / "reperes-methodes-prives.json").read_text("utf-8"))
            self.assertEqual(set(matches), {"sklubot/tableur"})
            self.assertEqual(matches["sklubot/tableur"].popitem()[1]["repère"], 1)
            for path in out.iterdir():
                self.assertNotIn("PRIVATE_REF", path.read_text("utf-8"))
