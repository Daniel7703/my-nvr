"""Tests for GenAI prompt builders."""

import unittest

from frigate.activity_contexts import ACTIVITY_CONTEXTS
from frigate.config.camera.review import ReviewResponseStyleEnum
from frigate.genai.prompts import (
    FAST_TRIAGE_BEHAVIORS,
    REVIEW_DESCRIPTION_FIELD_GUIDELINES,
    REVIEW_RESPONSE_STYLES,
    build_activity_prompt_polish_prompt,
    build_fast_behavior_triage_prompt,
    build_fast_behavior_triage_response_format,
    build_object_prompt_polish_prompt,
    build_review_description_prompt,
    build_review_description_response_format,
    build_review_summary_prompt,
    get_review_field_guidelines,
)


class TestReviewDescriptionResponseFormat(unittest.TestCase):
    def _schema(self, concerns: list[str]) -> dict:
        response_format = build_review_description_response_format(concerns)
        self.assertTrue(response_format["json_schema"]["strict"])
        return response_format["json_schema"]["schema"]

    def test_every_property_is_required_for_strict_mode(self):
        for concerns in ([], ["a person loitering near the gate"]):
            with self.subTest(concerns=concerns):
                schema = self._schema(concerns)
                self.assertEqual(set(schema["properties"]), set(schema["required"]))

    def test_time_is_never_requested(self):
        schema = self._schema(["a person loitering near the gate"])
        self.assertNotIn("time", schema["properties"])
        self.assertNotIn("time", schema["required"])

    def test_concerns_omitted_when_not_configured(self):
        schema = self._schema([])
        self.assertNotIn("other_concerns", schema["properties"])
        self.assertNotIn("other_concerns", schema["required"])

    def test_concerns_requested_as_plain_list_when_configured(self):
        schema = self._schema(["a person loitering near the gate"])
        concerns = schema["properties"]["other_concerns"]
        self.assertEqual(concerns["type"], "array")
        self.assertEqual(concerns["items"], {"type": "string"})
        self.assertNotIn("anyOf", concerns)
        self.assertNotIn("default", concerns)

    def test_schema_is_not_shared_between_calls(self):
        self._schema(["a person loitering near the gate"])
        self.assertNotIn("other_concerns", self._schema([])["properties"])


class TestReviewResponseStyle(unittest.TestCase):
    def _build_prompt(self, response_style: str = "default") -> str:
        review_data = {
            "camera": "Front Door",
            "start": "Monday, 09:30 AM",
            "duration": 25,
            "zones": [],
            "unified_objects": ["person"],
        }
        return build_review_description_prompt(
            review_data,
            [b"fake-image"],
            [],
            None,
            "activity context",
            response_style,
        )

    def test_default_style_leaves_prompt_unchanged(self):
        self.assertEqual(
            get_review_field_guidelines("default"),
            REVIEW_DESCRIPTION_FIELD_GUIDELINES,
        )
        self.assertEqual(self._build_prompt("default"), self._build_prompt())

    def test_unknown_style_leaves_prompt_unchanged(self):
        self.assertEqual(self._build_prompt("unknown"), self._build_prompt())

    def test_styles_replace_user_facing_field_guidance(self):
        default_prompt = self._build_prompt()
        for style, overrides in REVIEW_RESPONSE_STYLES.items():
            prompt = self._build_prompt(style)
            for field_name, guidance in overrides.items():
                self.assertIn(f"- `{field_name}`: {guidance}", prompt)
                self.assertNotIn(
                    REVIEW_DESCRIPTION_FIELD_GUIDELINES[field_name], prompt
                )
            # Everything outside the overridden guidance lines is unchanged
            self.assertEqual(
                [
                    line
                    for line in prompt.splitlines()
                    if not any(line.startswith(f"- `{f}`:") for f in overrides)
                ],
                [
                    line
                    for line in default_prompt.splitlines()
                    if not any(line.startswith(f"- `{f}`:") for f in overrides)
                ],
            )

    def test_styles_never_touch_reasoning_or_threat_fields(self):
        # observations is a reasoning scaffold and potential_threat_level is
        # scoring guidance; presets restyle only the user-facing fields.
        for overrides in REVIEW_RESPONSE_STYLES.values():
            self.assertTrue(
                set(overrides) <= {"scene", "title", "shortSummary"},
                f"unexpected override fields: {set(overrides)}",
            )

    def test_every_style_states_length_and_name_rules(self):
        # The schema caps these fields and grammar-constrained providers cut
        # text off at the cap, and models only reliably use names when each
        # field asks for them.
        for style in ["default", *REVIEW_RESPONSE_STYLES]:
            fields = get_review_field_guidelines(style)
            self.assertIn("no more than five sentences", fields["scene"])
            self.assertIn("one", fields["shortSummary"])
            self.assertIn("sentence", fields["shortSummary"])

            for field_name in ("scene", "title", "shortSummary"):
                self.assertIn("always use their name", fields[field_name])

    def test_config_enum_matches_style_presets(self):
        enum_styles = {e.value for e in ReviewResponseStyleEnum}
        self.assertEqual(enum_styles, {"default", *REVIEW_RESPONSE_STYLES})

    def test_enum_value_selects_preset(self):
        prompt = self._build_prompt(ReviewResponseStyleEnum.natural)
        self.assertIn(
            REVIEW_RESPONSE_STYLES["natural"]["shortSummary"],
            prompt,
        )


class TestActivityContextPrompt(unittest.TestCase):
    def _build_prompt(self, activity_context_prompt: str) -> str:
        review_data = {
            "camera": "Front Door",
            "start": "Monday, 09:30 AM",
            "duration": 25,
            "zones": [],
            "unified_objects": ["person"],
        }
        return build_review_description_prompt(
            review_data,
            [b"fake-image"],
            [],
            None,
            activity_context_prompt,
        )

    def test_template_prompt_is_injected_verbatim(self):
        prompt = ACTIVITY_CONTEXTS["indoor_office"].prompt
        self.assertIn(prompt.strip(), self._build_prompt(prompt))

    def test_every_template_is_injected(self):
        for name, context in ACTIVITY_CONTEXTS.items():
            with self.subTest(context=name):
                self.assertIn(
                    context.prompt.strip(), self._build_prompt(context.prompt)
                )


class TestClassificationStateChanges(unittest.TestCase):
    def _build_prompt(self, **extra) -> str:
        review_data = {
            "camera": "Front Door",
            "start": "Monday, 09:30 AM",
            "duration": 25,
            "zones": [],
            "unified_objects": ["person"],
            **extra,
        }
        return build_review_description_prompt(
            review_data, [b"fake-image"], [], None, "activity context"
        )

    def test_no_changes_leaves_prompt_unchanged(self):
        self.assertEqual(
            self._build_prompt(classification_state_changes=[]),
            self._build_prompt(),
        )
        self.assertNotIn("## State Changes", self._build_prompt())

    def test_changes_are_listed_before_objects(self):
        change = "front gate changed from closed to open, 12s into the activity"
        prompt = self._build_prompt(classification_state_changes=[change])
        self.assertIn(f"\n- {change}\n\n## Objects in Scene", prompt)
        self.assertLess(
            prompt.index("## Sequence Details"), prompt.index("## State Changes")
        )

    def test_summary_describes_state_changes_only_when_present(self):
        event = {"title": "Person at door", "camera": "Front Door", "context": []}
        without = build_review_summary_prompt(0, 3600, [event], None)
        self.assertNotIn('"state_changes"', without)

        context_event = {
            **event,
            "context": [
                {"camera": "Driveway", "state_changes": ["gate changed from a to b"]}
            ],
        }
        with_changes = build_review_summary_prompt(0, 3600, [context_event], None)
        self.assertIn('- "state_changes"', with_changes)


class TestActivityPromptPolishPrompt(unittest.TestCase):
    def test_requires_markdown_structure(self):
        prompt = build_activity_prompt_polish_prompt("Chinese (Simplified)")
        self.assertIn("Markdown", prompt)
        self.assertIn("heading per threat level", prompt)

    def test_preserves_original_rules(self):
        prompt = build_activity_prompt_polish_prompt()
        self.assertIn("Keep every rule", prompt)
        self.assertIn("threat level", prompt)

    def test_states_the_requested_language(self):
        prompt = build_activity_prompt_polish_prompt("Chinese (Simplified)")
        self.assertIn("Chinese (Simplified)", prompt)

    def test_omits_the_language_sentence_when_unknown(self):
        prompt = build_activity_prompt_polish_prompt()
        self.assertNotIn("Write the rewritten prompt in", prompt)

    def test_does_not_embed_template_names(self):
        prompt = build_activity_prompt_polish_prompt("English")
        for name in ACTIVITY_CONTEXTS:
            with self.subTest(name=name):
                self.assertNotIn(name, prompt)


class TestObjectPromptPolishPrompt(unittest.TestCase):
    def test_requires_markdown_structure(self):
        prompt = build_object_prompt_polish_prompt("Chinese (Simplified)")
        self.assertIn("Markdown", prompt)

    def test_preserves_the_original_intent_and_placeholders(self):
        prompt = build_object_prompt_polish_prompt()
        self.assertIn("Preserve the original intent", prompt)
        self.assertIn("placeholders", prompt)

    def test_states_the_requested_language(self):
        prompt = build_object_prompt_polish_prompt("Chinese (Simplified)")
        self.assertIn("Chinese (Simplified)", prompt)

    def test_omits_the_language_sentence_when_unknown(self):
        prompt = build_object_prompt_polish_prompt()
        self.assertNotIn("Write the rewritten prompt in", prompt)

    def test_does_not_reuse_activity_context_guidance(self):
        prompt = build_object_prompt_polish_prompt()
        self.assertNotIn("threat level", prompt)
        self.assertNotIn("activity context", prompt)


class TestFastBehaviorTriagePrompt(unittest.TestCase):
    def _prompt(self, preferred_language: str | None = None) -> str:
        return build_fast_behavior_triage_prompt(
            {
                "id": "review-id",
                "camera": "Front Door",
                "start_time": 1796367000.0,
                "data": {
                    "zones": ["yard"],
                    "person_count": 2,
                    "person_zones": ["yard"],
                },
            },
            [1796367001.0, 1796367002.5, 1796367004.0],
            preferred_language,
        )

    def test_names_all_four_behaviors(self):
        prompt = self._prompt()

        for behavior in FAST_TRIAGE_BEHAVIORS:
            self.assertIn(f"`{behavior}`", prompt)

    def test_explains_fare_evasion_boundaries(self):
        prompt = self._prompt()

        self.assertIn("fare-controlled area", prompt)
        self.assertIn("tailgating", prompt)
        self.assertIn("wide or accessible gate", prompt)
        self.assertIn("using another person's ticket", prompt)
        self.assertIn("without swiping, tapping, or paying", prompt)
        self.assertIn("set it to not detected", prompt)
        self.assertIn("still belongs to `possible_climb`", prompt)
        self.assertIn("intended to avoid paying", prompt)

    def test_states_chronological_frames_and_offsets(self):
        prompt = self._prompt()

        self.assertIn("chronological order", prompt)
        self.assertIn("Frame 1: 1.0 seconds after the review started", prompt)
        self.assertIn("Frame 2: 2.5 seconds after the review started", prompt)
        self.assertIn("Frame 3: 4.0 seconds after the review started", prompt)

    def test_requires_human_review_and_forbids_confirmation(self):
        prompt = self._prompt()

        self.assertIn("needs human review", prompt)
        self.assertIn("not state or imply that a behavior is confirmed", prompt)
        self.assertIn("do not identify any person", prompt)

    def test_detected_confidence_thresholds_are_explicit(self):
        prompt = self._prompt()

        self.assertIn("at least 0.5", prompt)
        self.assertIn("at most 0.5", prompt)

    def test_states_requested_language(self):
        prompt = self._prompt("Chinese (Simplified)")

        self.assertIn("Chinese (Simplified)", prompt)

    def test_omits_language_sentence_when_unknown(self):
        self.assertNotIn("Write the evidence and summary text in", self._prompt())


class TestFastBehaviorTriageResponseFormat(unittest.TestCase):
    def test_uses_strict_schema_for_the_triage_output(self):
        response_format = build_fast_behavior_triage_response_format()

        self.assertEqual(response_format["type"], "json_schema")
        self.assertTrue(response_format["json_schema"]["strict"])
        self.assertEqual(response_format["json_schema"]["name"], "fast_behavior_triage")

    def test_requires_all_four_behaviors(self):
        schema = build_fast_behavior_triage_response_format()["json_schema"]["schema"]

        self.assertEqual(
            set(schema["properties"]),
            {
                "possible_fall",
                "possible_fight",
                "possible_climb",
                "possible_fare_evasion",
                "summary",
            },
        )
        self.assertEqual(set(schema["properties"]), set(schema["required"]))


if __name__ == "__main__":
    unittest.main()
