"""The prebuilt agent instances, built once for every test module that needs them.

Building the instances registers a process wide system operation and touches the
process wide runner, which must not happen twice in one process. What the
instances look like is recorded while they are alive and asserted afterwards.

A Frigate config root is faked next to the state of the harness, so a test can
tell a dedicated mount from a config root that holds the JWT secret and the
database.
"""

import asyncio
import tempfile
from pathlib import Path
from typing import Any

from chat_harness import agents as a
from chat_harness.config import GatewaySettings
from chat_harness.stub_model import build_stub_model
from openjiuwen.core.runner import Runner

CONFIG_ROOT_MARKERS = a.CONFIG_ROOT_MARKERS

_SEEN: dict[str, Any] = {}


def _rail_info(rail: Any) -> dict[str, Any]:
    """Return what one skill rail was built with."""
    workspace = getattr(rail, "workspace", None)
    operation = getattr(rail, "sys_operation", None)
    work_config = getattr(operation, "work_config", None) or getattr(
        operation, "_run_config", None
    )

    return {
        "type": type(rail).__name__,
        "skills_dir": list(getattr(rail, "skills_dir", []) or []),
        "include_tools": bool(getattr(rail, "include_tools", False)),
        "enabled_skills": sorted(getattr(rail, "enabled_skills", set()) or set()),
        "workspace": getattr(workspace, "root_path", None),
        "sys_operation": operation is not None,
        "sys_operation_id": getattr(operation, "id", None),
        "sys_operation_roots": list(getattr(work_config, "sandbox_root", []) or []),
    }


async def _read_one_skill(instance: Any, name: str) -> dict[str, Any]:
    """Read one skill through the rail the way a model would."""
    rail = instance.skill_rails[0]
    await rail.reload_skills()
    skill = next(item for item in rail.skills if item.name == name)
    skill_file = Path(skill.directory) / "SKILL.md"

    return {
        "description": skill.description,
        "front_matter": await rail._load_front_matter(skill_file),
        "body": await rail._read_skill_text(skill_file),
    }


def _write_skill(skills_dir: Path, name: str) -> None:
    """Write one skill into the mounted skills directory."""
    skill = skills_dir / name
    skill.mkdir(exist_ok=True)
    (skill / "SKILL.md").write_text(
        f"---\nname: {name}\ndescription: The {name} skill.\n---\n\n# {name}\n",
        encoding="utf-8",
    )


async def _try_skill_list(instance: Any, names: Any) -> dict[str, Any]:
    """Apply an allow list to an instance and return what the rail then sees."""
    instance.set_enabled_skills(names)
    outcomes: list[list[str]] = []

    for rail in instance.skill_rails:
        await rail.reload_skills()
        outcomes.append(sorted(skill.name for skill in rail.skills))

    return {
        "enabled": sorted(
            name for rail in instance.skill_rails for name in rail.enabled_skills
        ),
        "skills": outcomes,
    }


async def _assemble(root: Path) -> dict[str, Any]:
    """Build the instances, record what they look like and close them."""
    config_root = root / "config"
    config_root.mkdir()

    for marker in CONFIG_ROOT_MARKERS:
        (config_root / marker).write_text("", encoding="utf-8")

    # The skills are mounted from a dedicated directory, exactly as the README
    # documents it, and never from the config root itself.
    skills_dir = config_root / "chat_skills"
    checkpoint_dir = root / "checkpoints"

    settings = GatewaySettings(
        checkpoint_dir=str(checkpoint_dir),
        skills_dirs=(str(skills_dir),),
        stub_model=True,
    )
    instances = await a.build_instances(settings, build_stub_model())
    seen: dict[str, Any] = {
        "keys": sorted(instances),
        "instances": {},
        "config_root": str(config_root),
        "config_root_entries": sorted(entry.name for entry in config_root.iterdir()),
        "skills_dirs": [str(skills_dir)],
        "checkpoint_dir": str(checkpoint_dir),
        "workspace_root": str(checkpoint_dir / "workspace"),
        "state_entries": sorted(entry.name for entry in root.iterdir()),
    }

    for key, instance in instances.items():
        agent = instance.agent
        names = sorted(
            info.name for info in await agent.ability_manager.list_tool_info()
        )
        builder = getattr(agent, "system_prompt_builder", None)
        sections = getattr(builder, "get_all_sections", None)

        instance.set_system_prompt("You are Frigate.")
        with_prompt = sorted(sections()) if callable(sections) else []

        instance.set_system_prompt("")
        without_prompt = sorted(sections()) if callable(sections) else []

        seen["instances"][key] = {
            "agent": type(agent).__name__,
            "tools": names,
            "approval": type(instance.approval).__name__,
            "attached": instance.attached,
            "lock": type(instance.lock).__name__,
            "lock_free": not instance.lock.locked(),
            "card_id": agent.card.id,
            "model_setter": callable(getattr(agent, "set_llm", None)),
            "with_prompt": with_prompt,
            "without_prompt": without_prompt,
            "rails": [
                type(rail).__name__
                for rail in getattr(agent, "_registered_rails", []) or []
            ],
            "skill_rails": [_rail_info(rail) for rail in instance.skill_rails],
        }

    operation = Runner.resource_mgr.get_sys_operation(a.SYSOP_CARD_ID)
    work_config = getattr(operation, "work_config", None) or getattr(
        operation, "_run_config", None
    )
    seen["sandbox_root"] = list(getattr(work_config, "sandbox_root", []) or [])
    seen["restrict_to_sandbox"] = bool(
        getattr(work_config, "restrict_to_sandbox", False)
    )
    seen["workspace_dirs"] = sorted(
        entry.name for entry in (checkpoint_dir / "workspace").iterdir()
    )
    seen["skills_dir_entries"] = sorted(entry.name for entry in skills_dir.iterdir())

    # The skills are written after the mount assertions above were recorded, so
    # the allow list of a run can be tried without disturbing them.
    for name in ("alpha", "beta"):
        _write_skill(skills_dir, name)

    for key, instance in instances.items():
        seen["instances"][key]["skill_read"] = await _read_one_skill(instance, "alpha")

    outcomes: dict[str, dict[str, Any]] = {key: {} for key in instances}

    for key, instance in instances.items():
        outcomes[key]["only_alpha"] = await _try_skill_list(instance, ["alpha"])
        outcomes[key]["none"] = await _try_skill_list(instance, [])
        outcomes[key]["all"] = await _try_skill_list(instance, None)

    # The next run sees the skills as they are on disk now: one was added and
    # one was removed in between.
    _write_skill(skills_dir, "gamma")
    (skills_dir / "beta" / "SKILL.md").unlink()

    for key, instance in instances.items():
        outcomes[key]["after_change"] = await _try_skill_list(instance, None)
        seen["instances"][key]["skills"] = outcomes[key]

    for instance in instances.values():
        await instance.close()

    return seen


def seen() -> dict[str, Any]:
    """Return what the prebuilt instances look like, building them once."""
    if not _SEEN:
        with tempfile.TemporaryDirectory(prefix="harness-instances-") as tmp:
            _SEEN.update(asyncio.run(_assemble(Path(tmp))))

    return _SEEN
