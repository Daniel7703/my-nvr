"""Tests for what each prebuilt instance is allowed to do.

A readonly instance must not be able to run commands or code, and the state the
harness is handed must never be the Frigate config root, which holds the JWT
secret and the database.
"""

import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from chat_harness import agents as a
from chat_harness import config as cfg
from chat_harness.config import GatewaySettings
from chat_harness.stub_model import build_stub_model

from tests import support

# The tools that run commands, run code or change files.
EXECUTION_TOOLS = frozenset({"bash", "code", "write_file", "edit_file"})
# What a readonly instance may see: the file reader and the skill listing.
READONLY_TOOLS = frozenset({"read_file", "list_skill", "skill_tool"})
# The planning tools only come with the task loop of a full deep agent.
PLANNING_TOOLS = frozenset({"todo_create", "todo_get", "todo_list", "todo_modify"})

DOCKERFILE = Path(__file__).resolve().parents[1] / "Dockerfile"
HARNESS_STATE_DIR = "/var/lib/frigate-harness"


def _readonly_keys() -> list[str]:
    return [key for key in support.seen()["keys"] if key.endswith(":readonly")]


def _full_keys() -> list[str]:
    return [key for key in support.seen()["keys"] if key.endswith(":full")]


def _config_root(tmp: str) -> Path:
    """Create a Frigate config root holding its secret and its database."""
    root = Path(tmp) / "config"
    root.mkdir()

    for marker in support.CONFIG_ROOT_MARKERS:
        (root / marker).write_text("", encoding="utf-8")

    return root


class TestPermissionModes(unittest.TestCase):
    """Only a full instance may execute."""

    def test_a_readonly_instance_cannot_execute(self) -> None:
        for key in _readonly_keys():
            with self.subTest(key=key):
                tools = set(support.seen()["instances"][key]["tools"])
                self.assertEqual(tools & EXECUTION_TOOLS, set())
                self.assertLessEqual(tools, READONLY_TOOLS)
                self.assertIn("read_file", tools)

    def test_a_full_instance_may_execute(self) -> None:
        for key in _full_keys():
            with self.subTest(key=key):
                tools = set(support.seen()["instances"][key]["tools"])
                self.assertLessEqual(EXECUTION_TOOLS, tools)

    def test_planning_tools_belong_to_the_full_deep_agent(self) -> None:
        for key, seen in support.seen()["instances"].items():
            with self.subTest(key=key):
                tools = set(seen["tools"])
                self.assertEqual(
                    tools & PLANNING_TOOLS,
                    PLANNING_TOOLS if key == "deep:full" else set(),
                )

    def test_a_readonly_deep_agent_has_no_system_operation_rail(self) -> None:
        # the rail is what brings the shell, the code tool and the file writers.
        # A react agent keeps its rails in the process wide callback framework,
        # so for that agent the tool set is what proves the mode.
        for key, seen in support.seen()["instances"].items():
            if not key.startswith("deep"):
                continue

            with self.subTest(key=key):
                if key.endswith(":readonly"):
                    self.assertNotIn("SysOperationRail", seen["rails"])
                else:
                    self.assertIn("SysOperationRail", seen["rails"])

    def test_the_skill_rail_only_lists_skills(self) -> None:
        for key, seen in support.seen()["instances"].items():
            for rail in seen["skill_rails"]:
                with self.subTest(key=key):
                    self.assertFalse(rail["include_tools"])
                    self.assertEqual(rail["skills_dir"], support.seen()["skills_dirs"])

    def test_every_skill_rail_reads_through_its_own_mount(self) -> None:
        seen = support.seen()
        operation_ids: set[str] = set()

        for key, instance in seen["instances"].items():
            for rail in instance["skill_rails"]:
                with self.subTest(key=key):
                    self.assertTrue(rail["sys_operation"])
                    self.assertEqual(rail["sys_operation_roots"], seen["skills_dirs"])
                    self.assertNotEqual(rail["sys_operation_id"], a.SYSOP_CARD_ID)
                    operation_ids.add(rail["sys_operation_id"])

        # One dedicated reader per instance, never the shared workspace one.
        self.assertEqual(len(operation_ids), len(seen["instances"]))

    def test_every_instance_reads_real_skill_description_and_body(self) -> None:
        for key, instance in support.seen()["instances"].items():
            with self.subTest(key=key):
                read = instance["skill_read"]
                self.assertEqual(read["description"], "The alpha skill.")
                self.assertNotIn("Skill located in", read["description"])
                self.assertEqual(read["front_matter"]["name"], "alpha")
                self.assertTrue(read["body"].startswith("---\nname: alpha"))
                self.assertIn("# alpha", read["body"])

    def test_every_instance_can_take_the_run_model(self) -> None:
        for key, instance in support.seen()["instances"].items():
            with self.subTest(key=key):
                self.assertTrue(instance["model_setter"])

    def test_a_deep_model_setter_uses_the_inner_agent(self) -> None:
        class Inner:
            def __init__(self) -> None:
                self.model = None

            def set_llm(self, model: object) -> None:
                self.model = model

        inner = Inner()
        agent = SimpleNamespace(
            _react_agent=inner,
            _deep_config=SimpleNamespace(model="startup"),
        )

        a._bind_deep_model_setter(agent)
        agent.set_llm("run-model")

        self.assertEqual(inner.model, "run-model")
        self.assertEqual(agent._deep_config.model, "run-model")


class TestMountedState(unittest.TestCase):
    """The sidecar is handed dedicated directories, never the config root."""

    def test_the_skills_directory_is_not_the_config_root(self) -> None:
        seen = support.seen()
        config_root = Path(seen["config_root"])

        for skills_dir in seen["skills_dirs"]:
            with self.subTest(skills_dir=skills_dir):
                path = Path(skills_dir)
                # a dedicated directory is neither the config root itself nor a
                # directory that contains it
                self.assertNotEqual(path, config_root)
                self.assertFalse(config_root.is_relative_to(path))

                for marker in support.CONFIG_ROOT_MARKERS:
                    self.assertFalse((path / marker).exists())

    def test_the_workspace_stays_inside_the_checkpoint_directory(self) -> None:
        seen = support.seen()
        workspace_root = Path(seen["workspace_root"])

        self.assertEqual(seen["sandbox_root"], [str(workspace_root)])
        self.assertTrue(seen["restrict_to_sandbox"])
        self.assertTrue(workspace_root.is_relative_to(Path(seen["checkpoint_dir"])))
        self.assertFalse(workspace_root.is_relative_to(Path(seen["config_root"])))

        for key, instance in seen["instances"].items():
            for rail in instance["skill_rails"]:
                workspace = rail["workspace"]

                if workspace is None:
                    # A react agent is given no workspace of its own.
                    self.assertTrue(key.startswith("react"))
                    continue

                with self.subTest(key=key):
                    self.assertTrue(Path(workspace).is_relative_to(workspace_root))

    def test_every_instance_works_in_its_own_directory(self) -> None:
        self.assertEqual(
            support.seen()["workspace_dirs"],
            sorted(key.replace(":", "-") for key in support.seen()["keys"]),
        )

    def test_nothing_is_written_into_the_config_root(self) -> None:
        seen = support.seen()

        # the config root is only the parent of the dedicated skills mount
        self.assertEqual(
            seen["config_root_entries"],
            sorted([*support.CONFIG_ROOT_MARKERS, "chat_skills"]),
        )
        self.assertEqual(seen["state_entries"], ["checkpoints", "config"])
        self.assertEqual(seen["skills_dir_entries"], [])

    def test_the_image_only_mounts_the_harness_state(self) -> None:
        dockerfile = DOCKERFILE.read_text(encoding="utf-8")

        self.assertNotIn("/config", dockerfile)

        for line in dockerfile.splitlines():
            if line.startswith("VOLUME"):
                with self.subTest(line=line):
                    self.assertIn(HARNESS_STATE_DIR, line)

        for default in (cfg.DEFAULT_CHECKPOINT_DIR, cfg.DEFAULT_SKILLS_DIR):
            with self.subTest(default=default):
                self.assertTrue(default.startswith(f"{HARNESS_STATE_DIR}/"))


class TestConfigRootIsRefused(unittest.TestCase):
    """A config root is refused, so a mistake cannot expose secrets."""

    def _build(self, **kwargs) -> None:
        asyncio.run(
            a.build_instances(
                GatewaySettings(stub_model=True, **kwargs), build_stub_model()
            )
        )

    def test_a_marker_makes_a_directory_a_config_root(self) -> None:
        with tempfile.TemporaryDirectory(prefix="harness-config-") as tmp:
            for marker in support.CONFIG_ROOT_MARKERS:
                with self.subTest(marker=marker):
                    # one directory per marker: the guard names the first one
                    root = Path(tmp) / marker.strip(".")
                    root.mkdir()
                    (root / marker).write_text("", encoding="utf-8")

                    with self.assertRaises(RuntimeError) as caught:
                        a._refuse_config_root(str(root), "skills directory")

                    self.assertIn(marker, str(caught.exception))

    def test_a_dedicated_directory_is_accepted(self) -> None:
        with tempfile.TemporaryDirectory(prefix="harness-config-") as tmp:
            root = _config_root(tmp)

            # a dedicated directory next to the secret and the database is the
            # mount the README documents
            self.assertIsNone(
                a._refuse_config_root(str(root / "chat_skills"), "skills directory")
            )

    def test_the_config_root_is_refused_as_a_skills_directory(self) -> None:
        with tempfile.TemporaryDirectory(prefix="harness-config-") as tmp:
            root = _config_root(tmp)

            with self.assertRaises(RuntimeError) as caught:
                self._build(
                    checkpoint_dir=str(Path(tmp) / "checkpoints"),
                    skills_dirs=(str(root),),
                )

            self.assertIn("Frigate config root", str(caught.exception))

    def test_the_config_root_is_refused_as_the_checkpoint_directory(self) -> None:
        with tempfile.TemporaryDirectory(prefix="harness-config-") as tmp:
            root = _config_root(tmp)

            with self.assertRaises(RuntimeError) as caught:
                self._build(
                    checkpoint_dir=str(root),
                    skills_dirs=(str(Path(tmp) / "skills"),),
                )

            self.assertIn("Frigate config root", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
