"""Structured output types for GenAI fast behavior triage."""

from pydantic import BaseModel, ConfigDict, Field, model_validator


class FastBehaviorFinding(BaseModel):
    """A single possible behavior reported by fast triage."""

    model_config = ConfigDict(extra="forbid", protected_namespaces=())

    detected: bool = Field(
        description="Whether the behavior possibly occurred in the frames.",
    )
    confidence: float = Field(
        ge=0.0,
        le=1.0,
        description="Confidence that the behavior possibly occurred, from 0.0 to 1.0.",
    )
    evidence: str = Field(
        min_length=1,
        max_length=160,
        description="Short visible evidence for the finding.",
    )

    @model_validator(mode="after")
    def validate_confidence(self) -> "FastBehaviorFinding":
        if self.detected and self.confidence < 0.5:
            raise ValueError("detected findings must have confidence of at least 0.5")

        if not self.detected and self.confidence > 0.5:
            raise ValueError("undetected findings must have confidence of at most 0.5")

        return self


class FastTriageOutput(BaseModel):
    """The four possible behaviors fast triage evaluates."""

    model_config = ConfigDict(extra="forbid", protected_namespaces=())

    possible_fall: FastBehaviorFinding = Field(
        description="A person possibly falling down.",
    )
    possible_fight: FastBehaviorFinding = Field(
        description="Two or more people possibly fighting.",
    )
    possible_climb: FastBehaviorFinding = Field(
        description="A person possibly climbing over a fence or barrier.",
    )
    possible_fare_evasion: FastBehaviorFinding = Field(
        description="A person possibly passing a gate or fare area without paying or validating a ticket.",
    )
    summary: str = Field(
        min_length=1,
        max_length=200,
        description="One short sentence saying a possible behavior needs human review.",
    )
