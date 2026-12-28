import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from index_sessions import collect


class LocalReferenceTest(unittest.TestCase):
    def test_only_visible_work_is_retained_and_repeatable(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            out = root / "private"
            codex = root / ".codex/sessions/rollout-one.jsonl"
            codex.parent.mkdir(parents=True)
            rows = []
            for typ, role, channel, message in [
                ("message", "assistant", "final", "Décoder la vidéo H.264 avec ffmpeg avant de valider la livraison."),
                ("message", "assistant", "analysis", "ffmpeg INTERNAL"),
                ("message", "developer", "final", "ffmpeg INJECTED"),
                ("reasoning", "assistant", "final", "ffmpeg PRIVATE"),
            ]:
                rows.append({"type": "response_item", "payload": {"type": typ, "role": role, "channel": channel,
                            "content": [{"type": "output_text", "text": message}]}})
            codex.write_text("\n".join(map(json.dumps, rows)) + "\n{partial", encoding="utf-8")
            claude = root / ".claude/projects/test/1.jsonl"
            claude.parent.mkdir(parents=True)
            claude.write_text(json.dumps({"type": "assistant", "message": {"role": "assistant", "content": [
                {"type": "thinking", "text": "ffmpeg INTERNAL"}, {"type": "text", "text": "Pour le mixage, vérifier la voix-off dans le film."},
                {"type": "text", "text": "ffmpeg bearer SUPERSECRET"}]}}), encoding="utf-8")
            db = root / ".local/share/opencode/opencode.db"
            db.parent.mkdir(parents=True)
            con = sqlite3.connect(db)
            con.executescript("create table session(id); create table message(id,session_id,data); create table part(id,message_id,session_id,time_created,data);")
            con.execute("insert into session values ('s')")
            con.execute("insert into message values ('m','s',?)", (json.dumps({"role":"assistant"}),))
            for typ in ("text","reasoning"):
                con.execute("insert into part values (?,'m','s',1,?)", (typ,json.dumps({"type":typ,"text": "Inspecter le cadrage et les sous-titres du film. " + typ})))
            con.commit()
            con.close()
            with patch.dict("os.environ", {"CODEX_HOME": str(root/".codex"), "CLAUDE_CONFIG_DIR": str(root/".claude")}):
                self.assertEqual(collect(root,out,scan_local=True), collect(root,out,scan_local=True))
            contents = (out / "extraits-video-prives.jsonl").read_text("utf-8")
            for hidden in ["INTERNAL","INJECTED","PRIVATE","SUPERSECRET","reasoning"]:
                self.assertNotIn(hidden,contents)
            self.assertEqual({e["source"] for e in map(json.loads,contents.splitlines())}, {"Codex","Claude","OpenCode"})

if __name__ == "__main__":
    unittest.main()
