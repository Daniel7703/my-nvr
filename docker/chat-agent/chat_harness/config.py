"""Settings for the chat harness gateway, read from the environment."""

import os
from dataclasses import dataclass, field

DEFAULT_HOST = "0.0.0.0"
DEFAULT_PORT = 8000
DEFAULT_CHECKPOINT_DIR = "/var/lib/frigate-harness/checkpoints"
DEFAULT_SKILLS_DIR = "/var/lib/frigate-harness/skills"

# How many runs may exist at once. Runs are kept after they finish so their
# events can still be read, so this bounds memory, not concurrency.
DEFAULT_MAX_RUNS = 200


@dataclass(frozen=True)
class GatewaySettings:
    """Everything the gateway needs to start."""

    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    checkpoint_dir: str = DEFAULT_CHECKPOINT_DIR
    skills_dirs: tuple[str, ...] = (DEFAULT_SKILLS_DIR,)
    enabled_skills: tuple[str, ...] = ()
    model_base_url: str | None = None
    model_api_key: str | None = None
    model_name: str | None = None
    max_runs: int = DEFAULT_MAX_RUNS
    # Only the smoke script sets this: it swaps the model for a canned reply so
    # a run can be proven end to end without calling a provider.
    stub_model: bool = False
    extra: dict[str, str] = field(default_factory=dict)

    def describe_model(self) -> str:
        """Return a log-safe description of the configured model."""
        if self.stub_model:
            return "stub"
        return self.model_name or "unset"


def _split(value: str | None) -> tuple[str, ...]:
    """Split a comma separated environment value into a tuple."""
    if not value:
        return ()
    return tuple(part.strip() for part in value.split(",") if part.strip())


def load_settings(environ: dict[str, str] | None = None) -> GatewaySettings:
    """Build the settings from environment variables.

    Args:
        environ: The environment to read. Defaults to the process environment.

    Returns:
        The settings for this process.

    Raises:
        ValueError: If a value cannot be parsed.
    """
    env = os.environ if environ is None else environ
    port = int(env.get("FRIGATE_HARNESS_PORT", DEFAULT_PORT))
    max_runs = int(env.get("FRIGATE_HARNESS_MAX_RUNS", DEFAULT_MAX_RUNS))
    skills_dirs = _split(env.get("FRIGATE_HARNESS_SKILLS_DIRS"))

    return GatewaySettings(
        host=env.get("FRIGATE_HARNESS_HOST", DEFAULT_HOST),
        port=port,
        checkpoint_dir=env.get(
            "FRIGATE_HARNESS_CHECKPOINT_DIR", DEFAULT_CHECKPOINT_DIR
        ),
        skills_dirs=skills_dirs or (DEFAULT_SKILLS_DIR,),
        enabled_skills=_split(env.get("FRIGATE_HARNESS_ENABLED_SKILLS")),
        model_base_url=env.get("FRIGATE_HARNESS_MODEL_BASE_URL") or None,
        model_api_key=env.get("FRIGATE_HARNESS_MODEL_API_KEY") or None,
        model_name=env.get("FRIGATE_HARNESS_MODEL_NAME") or None,
        max_runs=max_runs,
        stub_model=env.get("FRIGATE_HARNESS_STUB_MODEL", "").lower()
        in ("1", "true", "yes"),
    )
