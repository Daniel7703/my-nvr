"""Tests for the fast behavior triage client entry point."""

import json
import unittest
from unittest.mock import MagicMock

from frigate.genai import GenAIClient


class _FakeClient(GenAIClient):
    def __init__(self, response: str | None):
        self.response = response
        self.send = MagicMock(return_value=response)

    def _send(self, *args, **kwargs) -> str | None:
        return self.send(*args, **kwargs)


def _review_data() -> dict:
    return {
        "id": "review-id",
        "camera": "front",
        "start_time": 1796367000.0,
        "data": {"zones": ["yard"], "person_count": 1},
    }


def _valid_response() -> str:
    return json.dumps(
        {
            "possible_fall": {
                "detected": False,
                "confidence": 0.1,
                "evidence": "No fall visible.",
            },
            "possible_fight": {
                "detected": True,
                "confidence": 0.72,
                "evidence": "Two people make repeated fast contact.",
            },
            "possible_climb": {
                "detected": False,
                "confidence": 0.05,
                "evidence": "No fence interaction visible.",
            },
            "possible_fare_evasion": {
                "detected": False,
                "confidence": 0.05,
                "evidence": "No fare gate visible.",
            },
            "summary": "Possible fight, needs human review.",
        }
    )


class TestFastBehaviorTriageClient(unittest.TestCase):
    def test_returns_parsed_output(self):
        client = _FakeClient(_valid_response())

        result = client.generate_fast_behavior_triage(
            _review_data(),
            [b"a", b"b"],
            [1796367001.0, 1796367002.0],
        )

        self.assertIsNotNone(result)
        self.assertTrue(result.possible_fight.detected)
        self.assertEqual(result.possible_fight.confidence, 0.72)
        self.assertFalse(result.possible_fare_evasion.detected)

    def test_forwards_timeout_and_frame_times_to_prompt(self):
        client = _FakeClient(_valid_response())

        client.generate_fast_behavior_triage(
            _review_data(),
            [b"a"],
            [1796367001.0],
            preferred_language="Chinese (Simplified)",
            timeout=3.5,
        )

        args, kwargs = client.send.call_args
        self.assertEqual(kwargs["timeout"], 3.5)
        self.assertIn("Chinese (Simplified)", args[0])
        self.assertIn("Frame 1: 1.0 seconds", args[0])

    def test_strips_markdown_code_fences(self):
        client = _FakeClient(f"```json\n{_valid_response()}\n```")

        result = client.generate_fast_behavior_triage(
            _review_data(),
            [b"a"],
            [1796367001.0],
        )

        self.assertIsNotNone(result)

    def test_empty_response_returns_none(self):
        client = _FakeClient(None)

        self.assertIsNone(
            client.generate_fast_behavior_triage(
                _review_data(),
                [b"a"],
                [1796367001.0],
            )
        )

    def test_invalid_json_returns_none(self):
        client = _FakeClient("not json")

        self.assertIsNone(
            client.generate_fast_behavior_triage(
                _review_data(),
                [b"a"],
                [1796367001.0],
            )
        )

    def test_schema_mismatch_returns_none(self):
        client = _FakeClient(_valid_response().replace('"possible_fall"', '"fall"'))

        self.assertIsNone(
            client.generate_fast_behavior_triage(
                _review_data(),
                [b"a"],
                [1796367001.0],
            )
        )

    def test_no_images_returns_none_without_calling_the_model(self):
        client = _FakeClient(_valid_response())

        self.assertIsNone(
            client.generate_fast_behavior_triage(
                _review_data(),
                [],
                [],
            )
        )
        client.send.assert_not_called()


if __name__ == "__main__":
    unittest.main()
