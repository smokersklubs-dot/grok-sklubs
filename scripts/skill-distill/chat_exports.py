"""Recognize user-exported chat formats and yield their visible assistant messages."""
import json


def conversations(path):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    entries = data if isinstance(data, list) else [data]
    for i, chat in enumerate(entries):
        if not isinstance(chat, dict):
            continue
        if isinstance(chat.get("mapping"), dict):
            nodes = chat["mapping"]
            current = chat.get("current_node")
            branch, seen = [], set()
            while isinstance(current, str) and current in nodes and current not in seen:
                seen.add(current)
                node = nodes[current]
                branch.append(node.get("message") or {})
                current = node.get("parent")
            messages = []
            for m in reversed(branch):
                if ((m.get("author") or {}).get("role") != "assistant" or m.get("recipient", "all") != "all"
                        or m.get("channel") not in (None, "final") or (m.get("metadata") or {}).get("is_visually_hidden_from_conversation")):
                    continue
                content = m.get("content") or {}
                if content.get("content_type") in ("text", "multimodal_text"):
                    messages.extend((m.get("id"), p) for p in content.get("parts", []) if isinstance(p, str))
            yield "ChatGPT (export)", str(i), messages
        elif isinstance(chat.get("chat_messages"), list):
            messages = []
            for n, m in enumerate(chat["chat_messages"]):
                if m.get("sender") != "assistant":
                    continue
                parts = m.get("content") or []
                if parts:
                    messages.extend((n, p["text"]) for p in parts if isinstance(p, dict) and p.get("type") == "text" and isinstance(p.get("text"), str))
                elif isinstance(m.get("text"), str):
                    messages.append((n, m["text"]))
            yield "Claude (export)", str(i), messages
        elif isinstance(chat.get("messages"), list) and any(isinstance(m, dict) and m.get("type") == "gemini" for m in chat["messages"]):
            messages = []
            for n, m in enumerate(chat["messages"]):
                if not isinstance(m, dict) or m.get("type") != "gemini":
                    continue
                content = m.get("content")
                if isinstance(content, str):
                    messages.append((n, content))
                elif isinstance(content, list):
                    messages.extend((n, p["text"]) for p in content if isinstance(p, dict) and p.get("thought") is not True and isinstance(p.get("text"), str))
            yield "Gemini CLI", str(i), messages
