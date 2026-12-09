"""Runtime skills for the chat agent: discovery, validation and filtering.

A skill is a directory that holds a `SKILL.md` file whose front matter names it
and says when to use it. Frigate owns the format. The agent harness mounts a
dedicated skills directory and reads the same layout, but Frigate is what
validates a skill and decides which skills a run may see.

The scan mirrors the layout rules of the harness so both sides see the same
skill names: a directory that holds a `SKILL.md` is a skill and everything
below it is private to that skill, dot directories and build output are
skipped, and the first root that provides a name wins.
"""

import logging
import os
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from ruamel.yaml import YAML
from ruamel.yaml.error import YAMLError

from frigate.const import CONFIG_DIR

logger = logging.getLogger(__name__)

SKILL_FILENAME = "SKILL.md"
FRONT_MATTER_FENCE = "---"

# Directories that never hold a skill. Mirrors the scan of the harness.
SKIP_DIRS = frozenset({"output", "temp", "assets", "node_modules"})

SkillSource = Literal["builtin", "user"]


class SkillError(Exception):
    """A skill directory that does not follow the format."""


@dataclass(frozen=True)
class SkillRoot:
    """A directory that is scanned for skills.

    Attributes:
        path: The directory to scan.
        source: Whether the directory ships with Frigate or belongs to the user.
    """

    path: Path
    source: SkillSource


@dataclass(frozen=True)
class Skill:
    """One validated skill.

    Attributes:
        name: The skill name, which is the name of its directory.
        description: What the skill is for, from the front matter.
        path: The `SKILL.md` file of the skill.
        root: The root the skill was found in.
        source: Whether the skill ships with Frigate or belongs to the user.
    """

    name: str
    description: str
    path: Path
    root: Path
    source: SkillSource


@dataclass(frozen=True)
class SkillProblem:
    """A directory that could not be loaded as a skill.

    Attributes:
        path: The directory that was skipped.
        reason: Why it was skipped, for the log and for the user.
    """

    path: Path
    reason: str


@dataclass
class SkillSet:
    """What a scan found.

    Attributes:
        skills: The validated skills, in the order they were found.
        problems: The directories that were skipped, and why.
    """

    skills: list[Skill] = field(default_factory=list)
    problems: list[SkillProblem] = field(default_factory=list)

    def names(self) -> list[str]:
        """Return the names of the validated skills.

        Returns:
            The skill names, in the order they were found.
        """
        return [skill.name for skill in self.skills]


def builtin_skills_dir() -> Path:
    """Return the skills directory that ships with Frigate.

    Returns:
        The `skills` directory at the root of the repository.
    """
    return Path(__file__).resolve().parents[2] / "skills"


def user_skills_dir() -> Path:
    """Return the dedicated skills directory of the config directory.

    Returns:
        The `chat_skills` directory inside the config directory. It is a
        dedicated directory on purpose: the config root itself holds the JWT
        secret and the database and is never handed to the agent.
    """
    return Path(CONFIG_DIR) / "chat_skills"


def default_roots() -> tuple[SkillRoot, ...]:
    """Return the roots to scan, highest priority first.

    Returns:
        The user root followed by the root that ships with Frigate, so a user
        skill shadows a built-in skill of the same name.
    """
    return (
        SkillRoot(user_skills_dir(), "user"),
        SkillRoot(builtin_skills_dir(), "builtin"),
    )


def _inside(root: Path, path: Path) -> bool:
    """Return whether a path stays inside a root, following symlinks."""
    try:
        resolved_root = root.resolve()
        resolved_path = path.resolve()
    except OSError:
        return False

    return resolved_path == resolved_root or resolved_root in resolved_path.parents


def skill_dir(root: Path, name: str) -> Path:
    """Return the directory of a named skill inside a root.

    Args:
        root: The skills root the name has to stay inside.
        name: The skill name, which is a single directory name.

    Returns:
        The directory that holds the skill.

    Raises:
        SkillError: If the name is not a plain directory name, or if it
            resolves outside the root.
    """
    if (
        not name
        or name in {".", ".."}
        or name.startswith(".")
        or "/" in name
        or "\\" in name
        or os.path.isabs(name)
    ):
        raise SkillError(f"{name!r} is not a skill name")

    directory = root / name

    if not _inside(root, directory):
        raise SkillError(f"The skill {name} resolves outside {root}")

    return directory


def parse_front_matter(text: str) -> dict[str, Any]:
    """Parse the YAML front matter of a skill file.

    Args:
        text: The whole content of a `SKILL.md` file.

    Returns:
        The front matter mapping.

    Raises:
        SkillError: If the file has no front matter, if it is never closed, if
            it is not valid YAML, or if it is not a mapping.
    """
    lines = text.splitlines()

    if not lines or lines[0].strip() != FRONT_MATTER_FENCE:
        raise SkillError(f"the file must start with {FRONT_MATTER_FENCE}")

    end: int | None = None

    for index, line in enumerate(lines[1:], start=1):
        if line.strip() == FRONT_MATTER_FENCE:
            end = index
            break

    if end is None:
        raise SkillError(f"the front matter is never closed with {FRONT_MATTER_FENCE}")

    try:
        loaded = YAML(typ="safe").load("\n".join(lines[1:end]))
    except YAMLError as err:
        raise SkillError(f"the front matter is not valid YAML: {err}") from err

    if not isinstance(loaded, dict):
        raise SkillError("the front matter must be a mapping")

    return loaded


def _required_text(front_matter: dict[str, Any], key: str, path: Path) -> str:
    """Return a front matter field that has to be non-empty text.

    Args:
        front_matter: The parsed front matter.
        key: The field to read.
        path: The file the front matter came from, for the message.

    Returns:
        The stripped value of the field.

    Raises:
        SkillError: If the field is missing or is not non-empty text.
    """
    value = front_matter.get(key)

    if not isinstance(value, str) or not value.strip():
        raise SkillError(f"{path} has no {key} in its front matter")

    return value.strip()


def load_skill(directory: Path, *, root: Path, source: SkillSource) -> Skill:
    """Read and validate one skill directory.

    Args:
        directory: The directory that holds the `SKILL.md` file.
        root: The root the directory was found in.
        source: Whether the root ships with Frigate or belongs to the user.

    Returns:
        The validated skill. Its name is the name of the directory: the name in
        the front matter only has to be there.

    Raises:
        SkillError: If the file is missing, unreadable, or does not follow the
            format.
    """
    path = directory / SKILL_FILENAME

    if not path.is_file():
        raise SkillError(f"{directory} has no {SKILL_FILENAME}")

    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as err:
        raise SkillError(f"{path} could not be read: {err}") from err

    front_matter = parse_front_matter(text)
    _required_text(front_matter, "name", path)
    description = _required_text(front_matter, "description", path)

    return Skill(
        name=directory.name,
        description=description,
        path=path,
        root=root,
        source=source,
    )


def _scan(root: Path) -> tuple[list[Path], list[SkillProblem]]:
    """Return the skill directories of a root, in scan order.

    Args:
        root: The directory to scan.

    Returns:
        The directories that hold a `SKILL.md` file, and the directories that
        were skipped because they resolve outside the root.
    """
    found: list[Path] = []
    problems: list[SkillProblem] = []
    visited: set[Path] = set()

    def walk(directory: Path) -> None:
        try:
            resolved = directory.resolve()
        except OSError:
            return

        if resolved in visited:
            return

        visited.add(resolved)

        if (directory / SKILL_FILENAME).is_file():
            found.append(directory)
            # Everything below a skill belongs to that skill.
            return

        try:
            children = sorted(entry for entry in directory.iterdir() if entry.is_dir())
        except OSError:
            return

        for child in children:
            if child.name.startswith(".") or child.name in SKIP_DIRS:
                continue

            if not _inside(root, child):
                problems.append(
                    SkillProblem(child, "the directory resolves outside its root")
                )
                continue

            walk(child)

    if root.is_dir():
        walk(root)

    return found, problems


def discover_skills(
    roots: Sequence[SkillRoot] | None = None,
    *,
    enabled: Sequence[str] | None = None,
) -> SkillSet:
    """Scan the skill roots and return the skills a run may use.

    Nothing is cached: a skill that was added or removed is picked up by the
    next scan, which is the next run.

    Args:
        roots: The roots to scan, highest priority first. Defaults to
            `default_roots`.
        enabled: The skill names to keep. None or an empty sequence keeps every
            skill that was found.

    Returns:
        The validated skills and the directories that were skipped. A skill
        that does not follow the format is skipped with a problem instead of
        breaking the whole scan, so one bad file cannot take chat down.
    """
    if roots is None:
        roots = default_roots()

    result = SkillSet()
    wanted = set(enabled or ())
    taken: set[str] = set()

    for root in roots:
        directories, problems = _scan(root.path)
        result.problems.extend(problems)

        for directory in directories:
            name = directory.name

            if name in taken:
                logger.debug(
                    "The skill %s in %s is already provided, skipping it",
                    name,
                    directory,
                )
                continue

            # The first root that provides a name owns it, even when the skill
            # turns out to be broken: a later root must not silently replace it.
            taken.add(name)

            try:
                skill = load_skill(directory, root=root.path, source=root.source)
            except SkillError as err:
                result.problems.append(SkillProblem(directory, str(err)))
                logger.warning("Skipping the skill in %s: %s", directory, err)
                continue

            if wanted and skill.name not in wanted:
                continue

            result.skills.append(skill)

    return result
