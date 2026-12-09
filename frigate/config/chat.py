"""Chat configuration, including the optional agent harness."""

from typing import Literal, Self

from pydantic import Field, model_validator

from .base import FrigateBaseModel

__all__ = ["ChatConfig", "ChatHarnessConfig", "ChatSkillsConfig"]


class ChatHarnessConfig(FrigateBaseModel):
    """Where the chat agent harness is and how runs are created on it."""

    enabled: bool = Field(
        default=False,
        title="Enable agent harness",
        description="Answer chat with the agent harness instead of the built-in tool loop. When the harness cannot serve a request, chat falls back to the built-in loop and says so.",
    )
    url: str = Field(
        default="",
        title="Harness URL",
        description="Base URL of the harness, for example http://chat-agent:8000.",
    )
    agent: Literal["react", "deep"] = Field(
        default="react",
        title="Agent",
        description="Which prebuilt agent answers chat requests. 'react' is the general purpose agent, 'deep' also plans its work in steps.",
    )
    mode: Literal["readonly", "full"] = Field(
        default="readonly",
        title="Permission mode",
        description="What a run may do. 'readonly' only offers read tools, 'full' also offers write tools, which still pause for approval.",
    )
    mcp_host: str = Field(
        default="0.0.0.0",
        title="MCP host",
        description="Address the MCP tool endpoint binds to. It must never be Frigate's internal port.",
    )
    mcp_port: int = Field(
        default=5002,
        ge=1,
        le=65535,
        title="MCP port",
        description="Port the MCP tool endpoint listens on. It must not be Frigate's internal port.",
    )
    mcp_url: str = Field(
        default="",
        title="MCP URL",
        description="Full URL the harness reaches the MCP tool endpoint at. Defaults to http://127.0.0.1:<mcp_port>/mcp.",
    )

    @model_validator(mode="after")
    def validate_urls(self) -> Self:
        """Reject an enabled harness that cannot be reached."""
        if not self.enabled:
            return self

        url = self.url.strip()

        if not url:
            raise ValueError("chat.harness.url is required when the harness is enabled")

        if not url.startswith(("http://", "https://")):
            raise ValueError("chat.harness.url must start with http:// or https://")

        mcp_url = self.mcp_url.strip()

        if mcp_url and not mcp_url.startswith(("http://", "https://")):
            raise ValueError("chat.harness.mcp_url must start with http:// or https://")

        return self


class ChatSkillsConfig(FrigateBaseModel):
    """Which of the installed agent skills a run may use."""

    enabled: list[str] = Field(
        default_factory=list,
        title="Enabled skills",
        description="Names of the skills a run may use. Empty allows every installed skill. A skill is a directory with a SKILL.md file, from the config directory's chat_skills folder or from the skills that ship with Frigate.",
    )


class ChatConfig(FrigateBaseModel):
    """Chat settings."""

    harness: ChatHarnessConfig = Field(
        default_factory=ChatHarnessConfig,
        title="Agent harness",
        description="Settings for the optional agent harness that plans and runs chat tools on its own.",
    )
    skills: ChatSkillsConfig = Field(
        default_factory=ChatSkillsConfig,
        title="Skills",
        description="Which agent skills a run may use.",
    )
