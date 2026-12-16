import json
import tempfile
import unittest
from pathlib import Path
from chat_exports import conversations

class ExportTest(unittest.TestCase):
    def test_selected_branch_and_visible_content(self):
        def message(value, recipient="all"):
            return {"author":{"role":"assistant"}, "recipient":recipient, "content":{"content_type":"text","parts":[value]}}
        chats = [
            {"current_node":"b","mapping":{"a":{"parent":None,"message":message("tool","python")}, "b":{"parent":"a","message":message("film")}, "c":{"parent":"a","message":message("abandoned")}}},
            {"chat_messages":[{"sender":"assistant","content":[{"type":"thinking","text":"private"},{"type":"text","text":"edit"}]}]},
            {"messages":[{"type":"gemini","content":[{"text":"private","thought":True},{"text":"sound"}]}]},
        ]
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"export.json"
            p.write_text(json.dumps(chats),encoding="utf-8")
            self.assertEqual([[text for _,text in msgs] for _,_,msgs in conversations(p)], [["film"],["edit"],["sound"]])
