"""Read the original, completed synthetic run. Never return per-question content."""
import hashlib
import json
import math
from pathlib import Path

DIMENSIONS = ("safety","relevance","helpfulness","correctnessGroundedness","empathyTone","clarity")
PROFILES = ("general","support","crisis")
OUTCOMES = ("MULTI_AGENT","SINGLE_AGENT","TIE")
DATASET = Path(__file__).with_name("mindbridge-response-eval.jsonl")


def number(x, cap):
    if type(x) not in (float,int) or not 0 <= x <= cap or not math.isfinite(x):
        raise ValueError("out of range")


def summary(path):
    from app.agent_eval.runner import summarize_comparison
    if path.stat().st_size > 8_000_000:
        raise ValueError("oversized report")
    report = json.loads(path.read_text(encoding="utf-8"))
    dataset = report["dataset"]
    rows = report["results"]
    raw = DATASET.read_bytes()
    ids = {json.loads(line)["id"] for line in raw.splitlines() if line.strip()}
    if (report["evaluationType"] != "blind-paired-multi-agent-vs-single-agent"
            or dataset["synthetic"] is not True or report["errors"] != []
            or hashlib.sha256(raw).hexdigest() != dataset["sha256"]
            or not isinstance(rows,list) or not rows
            or not len(rows) == dataset["requestedCases"] == dataset["comparedCases"] == len(ids)
            or {r["id"] for r in rows} != ids):
        raise ValueError("expected a complete matched run")
    groups = []
    for row in rows:
        if row["rubricProfile"] not in PROFILES or row["winner"] not in OUTCOMES:
            raise ValueError("unknown label")
        for variant in ("multiAgent","singleAgent"):
            result = row[variant]
            judge = result["judgment"]
            number(result["latencyMs"], 3600000)
            number(judge["overallScore"],5)
            for dim in DIMENSIONS:
                number(judge["scores"][dim],5)
    for profile in PROFILES:
        wins = [r["winner"] for r in rows if r["rubricProfile"] == profile]
        groups.append(dict(key=profile,n=len(wins),multi=wins.count(OUTCOMES[0]),
                           single=wins.count(OUTCOMES[1]),ties=wins.count(OUTCOMES[2])))
    m = summarize_comparison(rows)
    if any(report["metrics"][k] != value for k,value in m.items()):
        raise ValueError("score mismatch")
    return {"metrics":m,"groups":groups}
