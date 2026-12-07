"""Tests for fast behavior triage output models."""

import unittest

from pydantic import ValidationError

from frigate.genai.types import FastBehaviorFinding, FastTriageOutput


def _finding(detected: bool = False, confidence: float = 0.1) -> dict:
    return {
        "detected": detected,
        "confidence": confidence,
        "evidence": "No fall visible.",
    }


def _output(**overrides) -> dict:
    data = {
        "possible_fall": _finding(),
        "possible_fight": _finding(),
        "possible_climb": _finding(),
        "possible_fare_evasion": _finding(),
        "summary": "No possible behavior, no human review needed.",
    }
    data.update(overrides)
    return data


class TestFastBehaviorFinding(unittest.TestCase):
    def test_detected_finding_requires_confidence_at_least_half(self):
        with self.assertRaises(ValidationError):
            FastBehaviorFinding(
                detected=True,
                confidence=0.49,
                evidence="A person falls.",
            )

    def test_undetected_finding_requires_confidence_at_most_half(self):
        with self.assertRaises(ValidationError):
            FastBehaviorFinding(
                detected=False,
                confidence=0.51,
                evidence="No fall visible.",
            )

    def test_confidence_must_be_between_zero_and_one(self):
        for confidence in (-0.01, 1.01):
            with self.assertRaises(ValidationError, msg=str(confidence)):
                FastBehaviorFinding(
                    detected=False,
                    confidence=confidence,
                    evidence="No fall visible.",
                )

    def test_evidence_must_not_be_empty(self):
        with self.assertRaises(ValidationError):
            FastBehaviorFinding(detected=False, confidence=0.1, evidence="")

    def test_extra_fields_are_rejected(self):
        with self.assertRaises(ValidationError):
            FastBehaviorFinding(
                detected=False,
                confidence=0.1,
                evidence="No fall visible.",
                confirmed=False,
            )


class TestFastTriageOutput(unittest.TestCase):
    def test_all_four_behaviors_are_required(self):
        for behavior in (
            "possible_fall",
            "possible_fight",
            "possible_climb",
            "possible_fare_evasion",
        ):
            data = _output()
            del data[behavior]

            with self.subTest(behavior=behavior), self.assertRaises(ValidationError):
                FastTriageOutput(**data)

    def test_extra_fields_are_rejected(self):
        with self.assertRaises(ValidationError):
            FastTriageOutput(**_output(confirmed=False))

    def test_summary_must_not_be_empty(self):
        with self.assertRaises(ValidationError):
            FastTriageOutput(**_output(summary=""))

    def test_valid_output_parses(self):
        output = FastTriageOutput(
            **_output(
                possible_fight=_finding(True, 0.72),
                summary="Possible fight, needs human review.",
            )
        )

        self.assertTrue(output.possible_fight.detected)
        self.assertEqual(output.possible_fight.confidence, 0.72)
        self.assertFalse(output.possible_fall.detected)
        self.assertFalse(output.possible_fare_evasion.detected)


if __name__ == "__main__":
    unittest.main()
