"""Private method review queue. Never promote raw model output to application instructions."""
import json
import re
import unicodedata
from collections import Counter, defaultdict
from video_evidence import SENSITIVE


def words(text):
    folded = unicodedata.normalize("NFKD", text.lower())
    plain = "".join(c for c in folded if not unicodedata.combining(c))
    return set(re.findall(r"[a-z0-9]{3,}", plain)) - {
        "les", "des", "aux", "une", "sur", "dans", "pour", "avec", "qui", "que", "par", "avant", "entre",
        "faire", "sans", "plus", "puis", "apres", "sous", "premier", "quoi", "comment", "vrai", "chaque",
    }


# Evidence of a technical or editorial decision is more useful than just a topic.
ACTION = re.compile(r"\b(?:verifi|vérifi|contrôl|test|compar|valid|mesur|corrig|découp|montag|ajust|export|remplac|calcul|décod|reprodu|confirm|régl|synchronis|sépar|recadr|fusionn|fix|check|measur|render|inspect|evaluat|transcod|trim|calibrat|diagnos)\w*", re.I)


class WorkIndex:
    def __init__(self, path):
        entries = json.loads(path.read_text(encoding="utf-8"))
        self.cards = {e["id"]: e for e in entries}
        self.by_word = defaultdict(set)
        self.sources = defaultdict(dict)
        for key, entry in self.cards.items():
            for word in words(entry["keywords"]):
                self.by_word[word].add(key)

    def candidates(self, message):
        if not (48 <= len(message) <= 24000) or SENSITIVE.search(message) or not ACTION.search(message):
            return []
        terms = words(message)
        hits = Counter(k for word in terms for k in self.by_word.get(word, ()))
        # Require two distinct cues for handbook headings or ambiguous vocabulary.
        return sorted(k for k, count in hits.items() if count >= 2 or (
            k.startswith("sklubot/") and count == 1 and
            any(len(w) >= 6 and len(self.by_word[w]) == 1 for w in words(self.cards[k]["keywords"]) & terms)
        ))

    def observe(self, ref, source, location, message):
        for key in self.candidates(message):
            self.sources[key].setdefault(ref, {"source": source, "id": ref, "repère": location})

    def save(self, output, atomic):
        # The report consists exclusively of approved text and local source pointers.
        lines = ["# Méthodes à vérifier sur ce poste", "",
                 "Un rapprochement par mots-clés ne prouve pas la réussite. Ouvrir la source, reproduire le résultat et tester la règle avant intégration.", ""]
        for key, card in sorted(self.cards.items()):
            examples = list(self.sources.get(key, {}).values())
            lines.extend(["## " + key, card["check"], f"{len(examples)} source(s) à examiner."])
            lines.extend(f"- {e['source']} · {e['id']} · repère {e['repère']}" for e in examples[:5])
            lines.append("")
        atomic(output / "reperes-methodes.md", "\n".join(lines))
        atomic(output / "reperes-methodes-prives.json", json.dumps(self.sources, ensure_ascii=False))
        return {"catalogue": len(self.cards), "méthodes_avec_indices": len(self.sources),
                "liens_à_vérifier": sum(map(len, self.sources.values()))}
