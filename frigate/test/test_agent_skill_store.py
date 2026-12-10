"""Tests for creating, updating and deleting chat agent skills."""

import os
import stat
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from frigate.genai.agent_skill_store import (
    SKILL_BODY_MAX_BYTES,
    build_skill_document,
    create_skill,
    delete_skill,
    log_skill_action,
    update_skill,
)
from frigate.genai.agent_skills import SKILL_FILENAME, parse_front_matter


class TestSkillValidation(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.user_root = Path(self.temp_dir.name) / "chat_skills"
        self.builtin_root = Path(self.temp_dir.name) / "skills"
        self.builtin_root.mkdir()

    def test_create_writes_generated_front_matter(self):
        mutation = create_skill(
            "driveway-watch",
            " Watch the driveway: cars and people. ",
            " Look at the image.\nThen answer. ",
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )

        self.assertEqual(mutation.name, "driveway-watch")
        skill_file = self.user_root / "driveway-watch" / SKILL_FILENAME
        text = skill_file.read_text()
        self.assertTrue(text.startswith("---\n"))
        self.assertTrue(text.endswith("Look at the image.\nThen answer.\n"))
        self.assertIn("description:", text)
        self.assertIn("Watch the driveway: cars and people.", text)
        self.assertEqual(
            parse_front_matter(text)["name"],
            "driveway-watch",
        )
        self.assertEqual(
            stat.S_IMODE(skill_file.stat().st_mode),
            0o644,
        )

    def test_invalid_names_are_rejected(self):
        for name in (
            "",
            ".hidden",
            "../escape",
            "two words",
            "slash/name",
            "back\\slash",
            "a" * 65,
        ):
            with self.subTest(name=name):
                with self.assertRaisesRegex(Exception, "name"):
                    create_skill(
                        name,
                        "description",
                        "body",
                        user_root=self.user_root,
                        builtin_root=self.builtin_root,
                    )

        self.assertFalse(self.user_root.exists())

    def test_description_is_required_and_bounded(self):
        for description in ("", "   ", "x" * 501):
            with self.subTest(description=description[:10]):
                with self.assertRaisesRegex(Exception, "description"):
                    create_skill(
                        "valid",
                        description,
                        "body",
                        user_root=self.user_root,
                        builtin_root=self.builtin_root,
                    )

    def test_body_is_required_bounded_and_rejects_nul(self):
        for body in ("", "   ", "x" * (SKILL_BODY_MAX_BYTES + 1), "a\x00b"):
            with self.subTest(body=body[:10]):
                with self.assertRaisesRegex(Exception, "body"):
                    create_skill(
                        "valid",
                        "description",
                        body,
                        user_root=self.user_root,
                        builtin_root=self.builtin_root,
                    )

    def test_document_size_limit_is_enforced(self):
        with self.assertRaisesRegex(Exception, "at most 131072 bytes"):
            build_skill_document("valid", "description", "x" * 140000)


class TestSkillFiles(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        root = Path(self.temp_dir.name)
        self.user_root = root / "chat_skills"
        self.builtin_root = root / "skills"
        self.builtin_root.mkdir()

    def _create(self, name="alpha", body="Original body."):
        return create_skill(
            name,
            "Original description.",
            body,
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )

    def test_replace_failure_keeps_the_original(self):
        self._create()
        skill_file = self.user_root / "alpha" / SKILL_FILENAME
        original = skill_file.read_text()

        with patch(
            "frigate.genai.agent_skill_store.os.replace",
            side_effect=OSError("disk full"),
        ):
            with self.assertRaisesRegex(Exception, "Could not write"):
                update_skill(
                    "alpha",
                    body="Replacement body.",
                    user_root=self.user_root,
                    builtin_root=self.builtin_root,
                )

        self.assertEqual(skill_file.read_text(), original)
        self.assertEqual(
            [entry.name for entry in skill_file.parent.iterdir()],
            [SKILL_FILENAME],
        )

    def test_create_failure_leaves_no_directory_or_temp_file(self):
        with patch(
            "frigate.genai.agent_skill_store.os.replace",
            side_effect=OSError("disk full"),
        ):
            with self.assertRaisesRegex(Exception, "Could not write"):
                self._create()

        self.assertFalse((self.user_root / "alpha").exists())
        self.assertFalse(
            list(self.user_root.glob("alpha/.SKILL.md.tmp-*"))
            if self.user_root.exists()
            else []
        )

    def test_create_conflicts_with_both_roots(self):
        self._create("user-skill")
        builtin_skill = self.builtin_root / "builtin-skill"
        builtin_skill.mkdir()
        (builtin_skill / SKILL_FILENAME).write_text(
            "---\nname: builtin-skill\ndescription: Ships with Frigate\n---\n\nBody\n"
        )

        for name in ("user-skill", "builtin-skill"):
            with self.subTest(name=name):
                with self.assertRaisesRegex(Exception, "already exists"):
                    self._create(name)

    def test_update_preserves_unprovided_fields(self):
        self._create()

        update_skill(
            "alpha",
            description="New description.",
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )

        text = (self.user_root / "alpha" / SKILL_FILENAME).read_text()
        self.assertIn("description: New description.", text)
        self.assertIn("Original body.", text)

        update_skill(
            "alpha",
            body="New body.",
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )
        text = (self.user_root / "alpha" / SKILL_FILENAME).read_text()
        self.assertIn("description: New description.", text)
        self.assertTrue(text.endswith("New body.\n"))

    def test_update_requires_a_field(self):
        self._create()

        with self.assertRaisesRegex(Exception, "description or body"):
            update_skill(
                "alpha",
                user_root=self.user_root,
                builtin_root=self.builtin_root,
            )

    def test_update_rejects_missing_and_builtin_only_skills(self):
        with self.assertRaisesRegex(Exception, "No user skill"):
            update_skill(
                "missing",
                body="Body.",
                user_root=self.user_root,
                builtin_root=self.builtin_root,
            )

        builtin_skill = self.builtin_root / "builtin"
        builtin_skill.mkdir()
        (builtin_skill / SKILL_FILENAME).write_text(
            "---\nname: builtin\ndescription: Builtin\n---\n\nBody\n"
        )

        with self.assertRaisesRegex(Exception, "ships with the application"):
            update_skill(
                "builtin",
                body="Body.",
                user_root=self.user_root,
                builtin_root=self.builtin_root,
            )

        self.assertTrue((builtin_skill / SKILL_FILENAME).is_file())

    def test_delete_removes_the_skill_and_is_idempotent(self):
        self._create()
        mutation = delete_skill(
            "alpha",
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )

        self.assertEqual(mutation.action, "delete")
        self.assertFalse((self.user_root / "alpha").exists())

        delete_skill(
            "alpha",
            user_root=self.user_root,
            builtin_root=self.builtin_root,
        )
        self.assertFalse((self.user_root / "alpha").exists())

    def test_delete_rejects_builtin_only(self):
        builtin_skill = self.builtin_root / "builtin"
        builtin_skill.mkdir()
        (builtin_skill / SKILL_FILENAME).write_text(
            "---\nname: builtin\ndescription: Builtin\n---\n\nBody\n"
        )

        with self.assertRaisesRegex(Exception, "ships with the application"):
            delete_skill(
                "builtin",
                user_root=self.user_root,
                builtin_root=self.builtin_root,
            )

        self.assertTrue((builtin_skill / SKILL_FILENAME).is_file())

    def test_delete_rejects_extra_files(self):
        self._create()
        extra = self.user_root / "alpha" / "notes.txt"
        extra.write_text("keep me")

        with self.assertRaisesRegex(Exception, "notes.txt"):
            delete_skill(
                "alpha",
                user_root=self.user_root,
                builtin_root=self.builtin_root,
            )

        self.assertTrue((self.user_root / "alpha" / SKILL_FILENAME).is_file())
        self.assertTrue(extra.is_file())

    def test_delete_failure_keeps_the_directory(self):
        self._create()
        skill_file = self.user_root / "alpha" / SKILL_FILENAME

        with patch.object(Path, "unlink", side_effect=OSError("busy")):
            with self.assertRaisesRegex(Exception, "Could not delete"):
                delete_skill(
                    "alpha",
                    user_root=self.user_root,
                    builtin_root=self.builtin_root,
                )

        self.assertTrue(skill_file.is_file())
        self.assertEqual(os.path.basename(skill_file.parent), "alpha")


class TestSkillAudit(unittest.TestCase):
    def test_success_log_has_fields_and_no_content(self):
        with self.assertLogs(
            "frigate.genai.agent_skill_store", level="INFO"
        ) as captured:
            log_skill_action(
                "create",
                operator="alice",
                name="alpha",
                success=True,
                body_bytes=123,
            )

        output = "\n".join(captured.output)
        self.assertIn("operator=alice", output)
        self.assertIn("action=create", output)
        self.assertIn("name=alpha", output)
        self.assertIn("result=success", output)
        self.assertIn("body_bytes=123", output)

    def test_failure_log_has_reason_and_no_content(self):
        with self.assertLogs(
            "frigate.genai.agent_skill_store", level="WARNING"
        ) as captured:
            log_skill_action(
                "delete",
                operator="alice",
                name="alpha",
                success=False,
                reason="extra files",
            )

        output = "\n".join(captured.output)
        self.assertIn("operator=alice", output)
        self.assertIn("action=delete", output)
        self.assertIn("name=alpha", output)
        self.assertIn("result=failure", output)
        self.assertIn("reason=extra files", output)


if __name__ == "__main__":
    unittest.main()
