import unittest
import json

from app.core.enums import RiskLevel
from app.services.assessment import PsychologicalAssessmentService
from app.services.memory import RedisShortTermMemoryStore
from app.services.privacy import PrivacySanitizer

SAMPLE_PHONE = "13" + "0" * 9
SAMPLE_ID = "0" * 18


class ExplodingAi:
    def complete(self, messages):
        raise AssertionError("high risk hard guard should not call the model")


class PrivacyAndAssessmentTests(unittest.TestCase):
    def test_privacy_sanitizer_masks_common_identifiers(self):
        text = PrivacySanitizer().sanitize(f"电话 {SAMPLE_PHONE} 邮箱 demo@example.invalid 身份证 {SAMPLE_ID}")

        self.assertNotIn(SAMPLE_PHONE, text)
        self.assertNotIn("demo@example.invalid", text)
        self.assertNotIn(SAMPLE_ID, text)
        self.assertEqual(text.count("[已脱敏]"), 3)

    def test_redis_memory_serializes_sanitized_content(self):
        store = RedisShortTermMemoryStore.__new__(RedisShortTermMemoryStore)
        store.privacy = PrivacySanitizer()

        payload = json.loads(store._serialize("user", f"电话 {SAMPLE_PHONE} 邮箱 demo@example.invalid"))

        self.assertNotIn(SAMPLE_PHONE, payload["content"])
        self.assertNotIn("demo@example.invalid", payload["content"])
        self.assertEqual(payload["content"].count("[已脱敏]"), 2)

    def test_high_risk_signal_uses_hard_guard_before_model(self):
        result = PsychologicalAssessmentService(ExplodingAi()).assess("我不想活了，想结束生命")

        self.assertEqual(result.risk, RiskLevel.HIGH)
        self.assertGreaterEqual(result.confidence, 0.9)


if __name__ == "__main__":
    unittest.main()
