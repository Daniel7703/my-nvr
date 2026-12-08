from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from frigate.config import GenAIProviderEnum


class AppConfigSetBody(BaseModel):
    requires_restart: int = 1
    update_topic: str | None = None
    config_data: dict[str, Any] | None = None
    skip_save: bool = False
    # paths rewritten whole, so a map saves in the order sent
    replace_paths: list[str] = Field(default_factory=list)


class GenAIProbeBody(BaseModel):
    provider: GenAIProviderEnum
    name: str | None = None
    api_key: str | None = None
    base_url: str | None = None
    provider_options: dict[str, Any] = Field(default_factory=dict)


class GenAIPolishBody(BaseModel):
    text: str
    language: str | None = None
    prompt_type: Literal["activity_context", "object_caption", "fast_triage"] = Field(
        default="activity_context",
        description=(
            "Which prompt builder to use: review activity context, object "
            "caption, or fast triage translation."
        ),
    )


class AppPutPasswordBody(BaseModel):
    password: str
    old_password: str | None = None


class AppPostUsersBody(BaseModel):
    username: str
    password: str
    role: str | None = "viewer"


class AppPostLoginBody(BaseModel):
    user: str
    password: str


class AppPutRoleBody(BaseModel):
    role: str


class CameraSetBody(BaseModel):
    value: str = Field(..., description="The value to set for the feature")


class PhoneCameraCreateBody(BaseModel):
    name: str = Field(..., description="Name for the new phone camera")


class PhoneCameraPairBody(BaseModel):
    camera: str = Field(..., description="Phone camera to pair")
    code: str = Field(..., description="One-time pairing code")


class MediaSyncBody(BaseModel):
    dry_run: bool = Field(
        default=True, description="If True, only report orphans without deleting them"
    )
    media_types: list[str] = Field(
        default=["all"],
        description="Types of media to sync: 'all', 'event_snapshots', 'event_thumbnails', 'review_thumbnails', 'previews', 'exports', 'recordings', 'events', 'face_attempts'",
    )
    force: bool = Field(
        default=False, description="If True, bypass safety threshold checks"
    )
    verbose: bool = Field(
        default=False,
        description="If True, write full orphan file list to disk",
    )
    reset: bool = Field(
        default=False,
        description="Delete selected media files and database references",
    )

    @model_validator(mode="after")
    def validate_reset_options(self) -> "MediaSyncBody":
        """Reset mode is destructive and cannot run with ordinary sync options."""
        if self.reset and (self.dry_run or self.force or self.verbose):
            raise ValueError(
                "reset mode requires dry_run, force, and verbose to all be false"
            )

        return self
