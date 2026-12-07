"""Tests for fast behavior triage push notifications."""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

from frigate.comms.webpush import WebPushClient


def make_payload(
    *,
    severity: str = "alert",
    status: str = "success",
    needs_review: bool = True,
    detected: dict[str, bool] | None = None,
) -> dict:
    detected = detected or {"possible_fight": True}
    behaviors = {}

    for key in (
        "possible_fall",
        "possible_fight",
        "possible_climb",
        "possible_fare_evasion",
    ):
        behaviors[key] = {
            "detected": detected.get(key, False),
            "confidence": 0.7 if detected.get(key) else 0.1,
            "evidence": "Visible evidence.",
        }

    fast_triage = {
        "status": status,
        "source": "preview",
        "generated_at": 100.0,
        "elapsed_ms": 7000,
        "frames": 5,
        "needs_review": needs_review,
        "behaviors": behaviors,
        "summary": "Possible behavior, needs human review.",
        "reason": None,
    }
    data = {
        "objects": ["person"],
        "sub_labels": [],
        "audio": [],
        "zones": ["yard"],
        "fast_triage": fast_triage,
    }

    return {
        "type": "fast_triage",
        "before": {
            "id": "review1",
            "camera": "front_door",
            "severity": severity,
            "thumb_path": "/media/front_door/review1.webp",
            "data": {**data, "fast_triage": None},
        },
        "after": {
            "id": "review1",
            "camera": "front_door",
            "severity": severity,
            "thumb_path": "/media/front_door/review1.webp",
            "data": data,
        },
    }


def make_client(notify: bool = True) -> WebPushClient:
    client = WebPushClient.__new__(WebPushClient)
    client.config = SimpleNamespace(
        notifications=SimpleNamespace(email="user@example.com", cooldown=0),
        cameras={
            "front_door": SimpleNamespace(
                friendly_name="Front Door",
                notifications=SimpleNamespace(enabled=True, cooldown=0),
                zones={},
                review=SimpleNamespace(
                    genai=SimpleNamespace(
                        fast_triage=SimpleNamespace(notify=notify),
                    )
                ),
            )
        },
    )
    client.web_pushers = {"allowed": []}
    client.user_cameras = {"allowed": {"front_door"}}
    client.suspended_cameras = {"front_door": 0}
    client.last_camera_notification_time = {"front_door": float("-inf")}
    client.last_notification_time = float("-inf")
    client.fast_triage_notified = set()
    client.check_registrations = MagicMock()
    client.cleanup_registrations = MagicMock()
    client.send_push_notification = MagicMock()
    return client


class TestFastTriageNotifications(unittest.TestCase):
    def test_sends_possible_behavior_notification(self):
        client = make_client()

        client.send_alert(make_payload())

        client.send_push_notification.assert_called_once()
        kwargs = client.send_push_notification.call_args.kwargs
        self.assertEqual(kwargs["user"], "allowed")
        self.assertEqual(kwargs["title"], "Possible fight detected")
        self.assertIn("Possible behavior", kwargs["message"])
        self.assertIn("Review the footage", kwargs["message"])
        self.assertNotIn("confirmed", kwargs["message"].lower())
        self.assertEqual(kwargs["direct_url"], "/review?id=review1")
        self.assertEqual(kwargs["ttl"], 3600)
        self.assertIn("review1", client.fast_triage_notified)

    def test_multiple_behaviors_are_listed(self):
        client = make_client()

        client.send_alert(
            make_payload(detected={"possible_fall": True, "possible_fight": True})
        )

        kwargs = client.send_push_notification.call_args.kwargs
        self.assertEqual(kwargs["title"], "Possible fall and fight detected")

    def test_fare_evasion_only_title(self):
        client = make_client()

        client.send_alert(make_payload(detected={"possible_fare_evasion": True}))

        kwargs = client.send_push_notification.call_args.kwargs
        self.assertEqual(kwargs["title"], "Possible fare evasion detected")

    def test_fare_evasion_combines_with_other_behaviors(self):
        client = make_client()

        client.send_alert(
            make_payload(
                detected={
                    "possible_fall": True,
                    "possible_fare_evasion": True,
                }
            )
        )

        kwargs = client.send_push_notification.call_args.kwargs
        self.assertEqual(
            kwargs["title"],
            "Possible fall and fare evasion detected",
        )

    def test_requires_camera_notify_setting(self):
        client = make_client(notify=False)

        client.send_alert(make_payload())

        client.send_push_notification.assert_not_called()

    def test_requires_success_and_needs_review(self):
        client = make_client()

        client.send_alert(make_payload(status="timeout"))
        client.send_alert(make_payload(needs_review=False))

        client.send_push_notification.assert_not_called()

    def test_requires_alert_severity(self):
        client = make_client()

        client.send_alert(make_payload(severity="detection"))

        client.send_push_notification.assert_not_called()

    def test_duplicate_result_notifies_only_once(self):
        client = make_client()
        payload = make_payload()

        client.send_alert(payload)
        client.last_camera_notification_time["front_door"] = float("-inf")
        client.last_notification_time = float("-inf")
        client.send_alert(payload)

        self.assertEqual(client.send_push_notification.call_count, 1)


if __name__ == "__main__":
    unittest.main()
