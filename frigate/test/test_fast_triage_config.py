"""Tests for the fast behavior triage configuration."""

import unittest
from unittest.mock import patch

from pydantic import ValidationError

from frigate.config import FrigateConfig
from frigate.config.camera.review import FastTriageConfig
from frigate.util.builtin import deep_merge


class TestFastTriageConfig(unittest.TestCase):
    def test_defaults(self):
        config = FastTriageConfig()

        self.assertFalse(config.enabled)
        self.assertIsNone(config.enabled_in_config)
        self.assertEqual(config.required_zones, [])
        self.assertEqual(config.cooldown, 60)
        self.assertEqual(config.retry_interval, 60)
        self.assertEqual(config.max_attempts, 5)
        self.assertEqual(config.model_timeout, 10)
        self.assertEqual(config.total_budget, 16)
        self.assertFalse(config.notify)
        self.assertIsNone(config.prompt)

    def test_single_zone_string_is_normalized(self):
        config = FastTriageConfig(required_zones="yard")

        self.assertEqual(config.required_zones, ["yard"])

    def test_comma_separated_zones_are_normalized(self):
        config = FastTriageConfig(required_zones="yard, driveway")

        self.assertEqual(config.required_zones, ["yard", "driveway"])

    def test_zone_list_is_trimmed(self):
        config = FastTriageConfig(required_zones=[" yard ", "driveway"])

        self.assertEqual(config.required_zones, ["yard", "driveway"])

    def test_empty_zone_list_is_allowed(self):
        config = FastTriageConfig(required_zones=[])

        self.assertEqual(config.required_zones, [])

    def test_empty_zone_string_is_rejected(self):
        with self.assertRaises(ValidationError):
            FastTriageConfig(required_zones="  ")

    def test_empty_zone_in_list_is_rejected(self):
        with self.assertRaises(ValidationError):
            FastTriageConfig(required_zones=["yard", ""])

    def test_cooldown_bounds(self):
        self.assertEqual(FastTriageConfig(cooldown=0).cooldown, 0)
        self.assertEqual(FastTriageConfig(cooldown=3600).cooldown, 3600)

        for value in (-1, 3601):
            with self.assertRaises(ValidationError, msg=str(value)):
                FastTriageConfig(cooldown=value)

    def test_retry_interval_bounds(self):
        self.assertEqual(FastTriageConfig(retry_interval=10).retry_interval, 10)
        self.assertEqual(
            FastTriageConfig(retry_interval=3600).retry_interval,
            3600,
        )

        for value in (9, 3601):
            with self.assertRaises(ValidationError, msg=str(value)):
                FastTriageConfig(retry_interval=value)

    def test_max_attempts_bounds(self):
        self.assertEqual(FastTriageConfig(max_attempts=1).max_attempts, 1)
        self.assertEqual(FastTriageConfig(max_attempts=20).max_attempts, 20)

        for value in (0, 21):
            with self.assertRaises(ValidationError, msg=str(value)):
                FastTriageConfig(max_attempts=value)

    def test_model_timeout_bounds(self):
        self.assertEqual(
            FastTriageConfig(model_timeout=1).model_timeout,
            1,
        )
        self.assertEqual(
            FastTriageConfig(model_timeout=60, total_budget=120).model_timeout,
            60,
        )

        for value in (0, 61):
            with self.assertRaises(ValidationError, msg=str(value)):
                FastTriageConfig(model_timeout=value, total_budget=120)

    def test_total_budget_bounds(self):
        self.assertEqual(
            FastTriageConfig(model_timeout=1, total_budget=5).total_budget,
            5,
        )
        self.assertEqual(
            FastTriageConfig(total_budget=120).total_budget,
            120,
        )

        for value in (4, 121):
            with self.assertRaises(ValidationError, msg=str(value)):
                FastTriageConfig(total_budget=value)

    def test_total_budget_must_exceed_model_timeout(self):
        with self.assertRaises(ValidationError):
            FastTriageConfig(model_timeout=10, total_budget=10)

        with self.assertRaises(ValidationError):
            FastTriageConfig(model_timeout=10, total_budget=9)

        config = FastTriageConfig(model_timeout=10, total_budget=11)

        self.assertEqual(config.total_budget, 11)

    def test_prompt_is_trimmed(self):
        config = FastTriageConfig(
            prompt="  Report dangerous behaviors only.  \n",
        )

        self.assertEqual(config.prompt, "Report dangerous behaviors only.")

    def test_blank_prompt_is_normalized_to_none(self):
        for value in ("", "   ", "\n\t "):
            with self.subTest(value=value):
                self.assertIsNone(FastTriageConfig(prompt=value).prompt)

    def test_prompt_accepts_twenty_thousand_characters(self):
        prompt = "a" * 20000

        self.assertEqual(FastTriageConfig(prompt=prompt).prompt, prompt)

    def test_prompt_rejects_more_than_twenty_thousand_characters(self):
        with self.assertRaises(ValidationError):
            FastTriageConfig(prompt="a" * 20001)

    def test_old_config_without_new_fields_uses_defaults(self):
        config = FastTriageConfig(enabled=True)

        self.assertTrue(config.enabled)
        self.assertEqual(config.retry_interval, 60)
        self.assertEqual(config.max_attempts, 5)
        self.assertEqual(config.model_timeout, 10)
        self.assertEqual(config.total_budget, 16)
        self.assertIsNone(config.prompt)


class TestFastTriageConfigInheritance(unittest.TestCase):
    def setUp(self):
        labelmap_patcher = patch(
            "frigate.detectors.detector_config.load_labels",
            return_value={0: "person"},
        )
        labelmap_patcher.start()
        self.addCleanup(labelmap_patcher.stop)

        self.minimal = {
            "mqtt": {"host": "mqtt"},
            "cameras": {
                "back": {
                    "ffmpeg": {
                        "inputs": [
                            {"path": "rtsp://10.0.0.1:554/video", "roles": ["detect"]}
                        ]
                    },
                    "detect": {"height": 1080, "width": 1920, "fps": 5},
                }
            },
        }

    def test_camera_inherits_global_defaults(self):
        config = FrigateConfig(**self.minimal)
        fast_triage = config.cameras["back"].review.genai.fast_triage

        self.assertFalse(fast_triage.enabled)
        self.assertEqual(fast_triage.required_zones, [])
        self.assertEqual(fast_triage.cooldown, 60)
        self.assertEqual(fast_triage.retry_interval, 60)
        self.assertEqual(fast_triage.max_attempts, 5)
        self.assertEqual(fast_triage.model_timeout, 10)
        self.assertEqual(fast_triage.total_budget, 16)
        self.assertFalse(fast_triage.notify)
        self.assertFalse(fast_triage.enabled_in_config)
        self.assertIsNone(fast_triage.prompt)

    def test_global_values_propagate_and_camera_overrides(self):
        config = deep_merge(
            self.minimal,
            {
                "review": {
                    "genai": {
                        "fast_triage": {
                            "enabled": True,
                            "required_zones": ["yard"],
                            "cooldown": 120,
                            "retry_interval": 90,
                            "max_attempts": 8,
                            "model_timeout": 12,
                            "total_budget": 20,
                            "notify": True,
                            "prompt": "Global prompt: $camera",
                        }
                    }
                },
                "cameras": {
                    "back": {
                        "review": {
                            "genai": {
                                "fast_triage": {
                                    "required_zones": ["driveway"],
                                    "cooldown": 30,
                                    "retry_interval": 45,
                                    "max_attempts": 2,
                                    "model_timeout": 11,
                                    "total_budget": 18,
                                    "prompt": "Camera prompt: $camera",
                                }
                            }
                        }
                    }
                },
            },
        )
        fast_triage = FrigateConfig(**config).cameras["back"].review.genai.fast_triage

        self.assertTrue(fast_triage.enabled)
        self.assertTrue(fast_triage.enabled_in_config)
        self.assertEqual(fast_triage.required_zones, ["driveway"])
        self.assertEqual(fast_triage.cooldown, 30)
        self.assertEqual(fast_triage.retry_interval, 45)
        self.assertEqual(fast_triage.max_attempts, 2)
        self.assertEqual(fast_triage.model_timeout, 11)
        self.assertEqual(fast_triage.total_budget, 18)
        self.assertTrue(fast_triage.notify)
        self.assertEqual(fast_triage.prompt, "Camera prompt: $camera")


if __name__ == "__main__":
    unittest.main()
