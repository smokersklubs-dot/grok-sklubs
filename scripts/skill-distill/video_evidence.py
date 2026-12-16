"""Select short video-editing passages from visible, local work for the owner's review."""
import re

SENSITIVE = re.compile(
    r"password|mot de passe|credential|bearer|secret|token|api[_ -]?key|authorization|cookie|"
    r"private key|identifiant|https?://\S+[?@]|[\w.+-]+@[\w.-]+\.\w+|(?:sk-|gh[pousr]_)[\w-]{8,}|"
    r"\b[A-Za-z0-9_/+=-]{40,}\b|<system|<analysis|<thinking", re.I)
LOCAL = re.compile(r"(?:[a-z]:[\\/]|/(?:home|Users|mnt|tmp)/)\S+", re.I)
LINK = re.compile(r"\[([^\]\n]{1,120})\]\([^\n)]*\)|https?://[^\s)]+", re.I)


def editing_passages(message, patterns):
    """These extracts stay in a private local file. They are reported statements, not qualified skills."""
    selected = []
    for line in message.splitlines():
        if not (24 <= len(line) <= 1800) or SENSITIVE.search(line) or chr(96) * 3 in line:
            continue
        for sentence in re.split(r"(?<=[.!?])\s+(?=[A-ZÀ-Ý])", line):
            if not (24 <= len(sentence) <= 550) or not any(p.search(sentence) for p in patterns):
                continue
            cleaned = LINK.sub(lambda m: m.group(1) or "[lien]", sentence)
            cleaned = LOCAL.sub("[fichier local]", cleaned).strip(" -*\t")
            if cleaned and cleaned not in selected:
                selected.append(cleaned)
            if len(selected) == 4:
                return selected
    return selected
