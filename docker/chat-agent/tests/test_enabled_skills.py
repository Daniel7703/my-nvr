"""Tests for the skills a run may use.

Frigate resolves the skill names of a run, so the gateway only applies them.
A run that may use none must really see none, and the next run must see the
skills as they are on disk now.
"""

import unittest

from chat_harness import agents as a

from tests import support


class TestSkillAllowList(unittest.TestCase):
    """The allow list of a run narrows what the skill rail offers."""

    def test_every_instance_has_a_skill_rail(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                rails = seen["skill_rails"]
                self.assertEqual(len(rails), 1)
                self.assertEqual(rails[0]["type"], "SkillUseRail")
                self.assertFalse(rails[0]["include_tools"])
                self.assertEqual(rails[0]["skills_dir"], support.seen()["skills_dirs"])

    def test_both_agent_types_can_list_skills(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                self.assertIn("list_skill", seen["tools"])
                self.assertIn("skill_tool", seen["tools"])

    def test_a_readonly_instance_still_cannot_execute(self) -> None:
        for key, seen in support.seen()["instances"].items():
            if not key.endswith(":readonly"):
                continue

            with self.subTest(key=key):
                tools = set(seen["tools"])
                self.assertEqual(
                    tools & {"bash", "code", "write_file", "edit_file"}, set()
                )

    def test_a_named_skill_is_the_only_one_offered(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                outcome = seen["skills"]["only_alpha"]
                self.assertEqual(outcome["enabled"], ["alpha"])
                self.assertEqual(outcome["skills"], [["alpha"]])

    def test_a_run_without_skills_sees_none(self) -> None:
        # The rail reads an empty set as "every skill", so an empty allow list
        # has to become a name no directory can have.
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                outcome = seen["skills"]["none"]
                self.assertEqual(outcome["enabled"], [a.NO_SKILL])
                self.assertEqual(outcome["skills"], [[]])

    def test_the_allowed_skill_body_is_readable(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                read = seen["skill_read"]
                self.assertEqual(read["description"], "The alpha skill.")
                self.assertIn("# alpha", read["body"])

    def test_no_allow_list_offers_every_skill(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                outcome = seen["skills"]["all"]
                self.assertEqual(outcome["enabled"], [])
                self.assertEqual(outcome["skills"], [["alpha", "beta"]])

    def test_the_next_run_sees_the_skills_on_disk(self) -> None:
        # One skill was added and one was removed between the two runs.
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                outcome = seen["skills"]["after_change"]
                self.assertEqual(outcome["skills"], [["alpha", "gamma"]])


if __name__ == "__main__":
    unittest.main()
