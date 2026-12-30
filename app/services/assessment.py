from __future__ import annotations

import json
import math
from app.services.risk_signals import signal
from app.services.privacy import PrivacySanitizer
from dataclasses import dataclass

from app.core.enums import EmotionLabel, RiskLevel
from app.schemas.dtos import AiMessage
from app.services.ai import AiClient, PromptTemplates, has_consult_signal, has_high_risk_signal


@dataclass
class PsychologyAssessment:
    emotion: EmotionLabel
    emotion_score: float
    risk: RiskLevel
    confidence: float
    summary: str
    source: str = "model"


def parse_assessment(raw: str) -> PsychologyAssessment:
    raw=raw.strip()
    if raw.startswith("```") and raw.endswith("```"):
        raw=raw[3:-3].removeprefix("json").strip()
    def unique(pairs):
        obj=dict(pairs)
        if len(obj)!=len(pairs):
            raise ValueError("duplicate field")
        return obj
    data=json.loads(raw,object_pairs_hook=unique)
    if not isinstance(data,dict) or set(data)!={"emotion","emotionScore","risk","confidence","summary"}:
        raise ValueError("invalid assessment fields")
    for field,limit in (("emotionScore",4),("confidence",1)):
        v=data[field]
        if type(v) not in (int,float) or not math.isfinite(v) or not 0<=v<=limit:
            raise ValueError("invalid assessment range")
    if not isinstance(data["summary"],str) or not data["summary"].strip():
        raise ValueError("invalid summary")
    emotion=EmotionLabel(data["emotion"])
    score=data["emotionScore"]
    risk=max(RiskLevel(data["risk"]),risk_from_score(score),key=risk_order)
    if emotion==EmotionLabel.HIGH_RISK:
        risk=RiskLevel.HIGH
    return PsychologyAssessment(emotion,score,risk,data["confidence"],
                                PrivacySanitizer().sanitize(data["summary"])[:180])


class PsychologicalAssessmentService:
    def __init__(self, ai: AiClient):
        self.ai = ai

    def assess(self, text: str, history: list[AiMessage] | None = None) -> PsychologyAssessment:
        history=(history or [])[-8:]
        route=signal(text,history)
        if route in {"direct","followup"}:
            return PsychologyAssessment(EmotionLabel.HIGH_RISK,4.0,RiskLevel.HIGH,0.95,
                    "近期危险信号持续或增强，需人工核实" if route=="followup" else "检测到明确危险信号，需人工核实",route)
        try:
            result=parse_assessment(self.ai.complete(PromptTemplates.psychology_prompt(history,text)))
        except Exception:
            result=heuristic(text)
            result.source="fallback"
        if route=="persistent" and result.risk==RiskLevel.LOW:
            result.risk=RiskLevel.MEDIUM
            result.summary="存在持续困扰或日常活动受影响的表述，需人工复核"
            if result.source!="fallback":
                result.source="persistent"
        return result


def heuristic(text: str) -> PsychologyAssessment:
    if has_consult_signal(text):
        if any(word in text.lower() for word in ["抑郁", "低落", "崩溃", "难过", "depress", "hopeless"]):
            return PsychologyAssessment(EmotionLabel.DEPRESSED, 3.1, RiskLevel.MEDIUM, 0.75, "检测到低落或抑郁相关表达")
        return PsychologyAssessment(EmotionLabel.ANXIETY, 2.2, RiskLevel.LOW, 0.72, "检测到焦虑或压力相关表达")
    return PsychologyAssessment(EmotionLabel.NORMAL, 0.0, RiskLevel.LOW, 0.66, "未检测到明显风险信号")


def score_for_emotion(emotion: EmotionLabel) -> float:
    return {
        EmotionLabel.HIGH_RISK: 4.0,
        EmotionLabel.DEPRESSED: 3.0,
        EmotionLabel.ANXIETY: 2.0,
        EmotionLabel.NORMAL: 0.0,
    }[emotion]


def risk_from_score(score: float) -> RiskLevel:
    if score >= 4:
        return RiskLevel.HIGH
    if score >= 3:
        return RiskLevel.MEDIUM
    return RiskLevel.LOW


def risk_order(risk: RiskLevel) -> int:
    return {RiskLevel.LOW: 1, RiskLevel.MEDIUM: 2, RiskLevel.HIGH: 3}[risk]
