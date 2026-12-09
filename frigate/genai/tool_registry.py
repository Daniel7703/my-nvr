"""Registry for chat tools: schema, access level and implementation."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Literal


def get_tool_definitions(
    semantic_search_enabled: bool = False,
    attribute_classifications: list[dict[str, Any]] | None = None,
    embeddings_language: Literal["english", "multi"] = "multi",
) -> list[dict[str, Any]]:
    """
    Get OpenAI-compatible tool definitions for Frigate.

    Returns a list of tool definitions that can be used with OpenAI-compatible
    function calling APIs. When semantic search is enabled, the search_objects
    tool exposes an additional `semantic_query` parameter for descriptive
    queries (e.g. "person riding a lawn mower") and find_similar_objects is
    included. When attribute classification models are configured, an
    `attribute` parameter is exposed for filtering by their labels. When the
    embeddings model only understands English (JinaV1), the `semantic_query`
    description instructs the model to write the query in English.

    Descriptions here stay mechanical: which tool to reach for, and how the
    filters relate to each other, is stated once in the system prompt so the
    guidance is not paid for twice on every request.

    Each definition carries a Frigate-only `access` field ("read" or "write");
    write tools pause for user approval in the chat loop. Strip it with
    `strip_tool_access` before sending the list to a provider.
    """
    search_objects_properties: dict[str, Any] = {
        "camera": {
            "type": "string",
            "description": "Camera name to filter by (optional).",
        },
        "label": {
            "type": "string",
            "description": "Tracked object class to filter by.",
        },
        "sub_label": {
            "type": "string",
            "description": (
                "Name recognized in the detection: a person, delivery company, "
                "animal species or breed, or license plate."
            ),
        },
        "after": {
            "type": "string",
            "description": "Start time in ISO 8601 format (e.g., '2024-01-01T00:00:00Z').",
        },
        "before": {
            "type": "string",
            "description": "End time in ISO 8601 format (e.g., '2024-01-01T23:59:59Z').",
        },
        "zones": {
            "type": "array",
            "items": {"type": "string"},
            "description": "List of zone names to filter by.",
        },
        "limit": {
            "type": "integer",
            "description": "Maximum number of objects to return (default: 25).",
            "default": 25,
        },
    }

    if attribute_classifications:
        search_objects_properties["attribute"] = {
            "type": "string",
            "description": (
                "Attribute label produced by a configured classification model "
                "(case-sensitive)."
            ),
        }

    if semantic_search_enabled:
        search_objects_properties["semantic_query"] = {
            "type": "string",
            "description": (
                "Description of an appearance or activity, used to semantically "
                "narrow results."
                + (
                    " The configured embeddings model only understands English, so "
                    "always write this in English, translating the user's "
                    "description if they phrased it in another language."
                    if embeddings_language == "english"
                    else ""
                )
            ),
        }

    search_objects_description = (
        "Search the historical record of tracked detections. Use this ONLY for "
        "questions about the PAST, e.g. 'did anyone come by today?', 'when was the "
        "last car?'. For alerting on future events use start_camera_watch instead."
    )

    return [
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "search_objects",
                "description": search_objects_description,
                "parameters": {
                    "type": "object",
                    "properties": search_objects_properties,
                },
                "required": [],
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_categorized_object_names",
                "description": (
                    "Every name that can be attached as a sub_label, grouped by object "
                    "type: recognized faces, named license plates, classification "
                    "categories, and delivery logos. Takes no arguments and always "
                    "returns the complete map."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "find_similar_objects",
                "description": (
                    "Find tracked objects visually and semantically similar to a "
                    "specific past event. Requires semantic search to be enabled."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_id": {
                            "type": "string",
                            "description": "The id of the anchor event to find similar objects to.",
                        },
                        "after": {
                            "type": "string",
                            "description": "Start time in ISO 8601 format (e.g., '2024-01-01T00:00:00Z').",
                        },
                        "before": {
                            "type": "string",
                            "description": "End time in ISO 8601 format (e.g., '2024-01-01T23:59:59Z').",
                        },
                        "cameras": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Optional list of cameras to restrict to. Defaults to all.",
                        },
                        "labels": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Optional list of labels to restrict to. Defaults to the anchor event's label.",
                        },
                        "sub_labels": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Optional list of sub_labels (names) to restrict to.",
                        },
                        "zones": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Optional list of zones. An event matches if any of its zones overlap.",
                        },
                        "similarity_mode": {
                            "type": "string",
                            "enum": ["visual", "semantic", "fused"],
                            "description": "Which similarity signal(s) to use. 'fused' (default) combines visual and semantic.",
                            "default": "fused",
                        },
                        "min_score": {
                            "type": "number",
                            "description": "Drop matches with a similarity score below this threshold (0.0-1.0).",
                        },
                        "limit": {
                            "type": "integer",
                            "description": "Maximum number of matches to return (default: 10).",
                            "default": 10,
                        },
                    },
                    "required": ["event_id"],
                },
            },
        },
        {
            "type": "function",
            "access": "write",
            "function": {
                "name": "set_camera_state",
                "description": (
                    "Change a camera's feature state, e.g. turn detection on or off. "
                    "Only call this when the user explicitly asks to change a setting. "
                    "Requires admin privileges."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "camera": {
                            "type": "string",
                            "description": "Camera name to target, or '*' to target all cameras.",
                        },
                        "feature": {
                            "type": "string",
                            "enum": [
                                "detect",
                                "record",
                                "snapshots",
                                "audio",
                                "motion",
                                "enabled",
                                "birdseye",
                                "birdseye_modes",
                                "improve_contrast",
                                "ptz_autotracker",
                                "motion_contour_area",
                                "motion_threshold",
                                "notifications",
                                "audio_transcription",
                                "review_alerts",
                                "review_detections",
                                "object_descriptions",
                                "review_descriptions",
                                "profile",
                            ],
                            "description": (
                                "The feature to change. Most features accept ON or OFF. "
                                "birdseye_modes accepts CONTINUOUS, MOTION, ALL_OBJECTS, ALERTS, DETECTIONS, NONE, or a comma-separated combination. "
                                "motion_contour_area and motion_threshold accept a number. "
                                "profile accepts a profile name or 'none' to deactivate (requires camera='*')."
                            ),
                        },
                        "value": {
                            "type": "string",
                            "description": "The value to set, as accepted by the chosen feature.",
                        },
                    },
                    "required": ["camera", "feature", "value"],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_live_context",
                "description": (
                    "Current live image and detections (tracked objects, zones, "
                    "timestamps) for one camera. Use this for questions about what is "
                    "happening right now. Call it again for each additional camera."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "camera": {
                            "type": "string",
                            "description": (
                                "Exact name of a single camera. Wildcards (e.g. '*', "
                                "'all') and empty strings are not accepted."
                            ),
                        },
                    },
                    "required": ["camera"],
                },
            },
        },
        {
            "type": "function",
            "access": "write",
            "function": {
                "name": "start_camera_watch",
                "description": (
                    "Start a continuous watch job that monitors a camera and notifies "
                    "the user when a condition is met, e.g. 'tell me when guests "
                    "arrive'. Only one watch job can run at a time. Returns a job ID."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "camera": {
                            "type": "string",
                            "description": "Camera ID to monitor.",
                        },
                        "condition": {
                            "type": "string",
                            "description": (
                                "Natural-language description of the condition to watch for, "
                                "e.g. 'a person arrives at the front door'."
                            ),
                        },
                        "max_duration_minutes": {
                            "type": "integer",
                            "description": "Maximum time to watch before giving up (minutes, default 60).",
                            "default": 60,
                        },
                        "labels": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Object labels that should trigger a VLM check (e.g. ['person', 'car']). If omitted, any detection on the camera triggers a check.",
                        },
                        "zones": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Zone names to filter by. If specified, only detections in these zones trigger a VLM check.",
                        },
                    },
                    "required": ["camera", "condition"],
                },
            },
        },
        {
            "type": "function",
            "access": "write",
            "function": {
                "name": "stop_camera_watch",
                "description": "Cancel the currently running watch job.",
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_profile_status",
                "description": (
                    "Get the active profile and when each profile was last activated. "
                    "Call this before get_recap to derive the time window for requests "
                    "like 'what happened while I was away?'."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_recap",
                "description": (
                    "Get all activity (alerts and detections) for a time period, as a "
                    "chronological list with camera, objects, zones, and descriptions "
                    "when available. Summarize the results for the user."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "after": {
                            "type": "string",
                            "description": "Start of the time period in ISO 8601 format (e.g. '2025-03-15T08:00:00').",
                        },
                        "before": {
                            "type": "string",
                            "description": "End of the time period in ISO 8601 format (e.g. '2025-03-15T17:00:00').",
                        },
                        "cameras": {
                            "type": "string",
                            "description": "Comma-separated camera IDs to include, or 'all' for all cameras. Default is 'all'.",
                        },
                        "severity": {
                            "type": "string",
                            "enum": ["alert", "detection"],
                            "description": "Filter by severity level. Omit to include both alerts and detections.",
                        },
                    },
                    "required": ["after", "before"],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_export_cases",
                "description": (
                    "List the export cases (named groups of exported clips) with "
                    "their IDs, descriptions, and how many exports each holds. "
                    "Call this before create_export when the user wants a clip "
                    "added to an existing case."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {},
                    "required": [],
                },
            },
        },
        {
            "type": "function",
            "access": "write",
            "function": {
                "name": "create_export",
                "description": (
                    "Export a camera's recording for a time range to a "
                    "downloadable file, optionally attached to an existing export "
                    "case. Only call this when the user explicitly asks to export "
                    "or save a clip."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "camera": {
                            "type": "string",
                            "description": "Camera ID to export from.",
                        },
                        "start_time": {
                            "type": "string",
                            "description": "Start of the clip in ISO 8601 format (e.g. '2025-03-15T08:00:00').",
                        },
                        "end_time": {
                            "type": "string",
                            "description": "End of the clip in ISO 8601 format (e.g. '2025-03-15T08:05:00').",
                        },
                        "name": {
                            "type": "string",
                            "description": "Friendly name for the export (optional).",
                        },
                        "source": {
                            "type": "string",
                            "enum": ["recordings", "preview"],
                            "description": (
                                "'recordings' (default) exports full-quality footage; "
                                "'preview' builds a low-resolution timelapse."
                            ),
                            "default": "recordings",
                        },
                        "export_case_id": {
                            "type": "string",
                            "description": (
                                "ID of an existing export case to attach the export "
                                "to. Use get_export_cases to find it."
                            ),
                        },
                    },
                    "required": ["camera", "start_time", "end_time"],
                },
            },
        },
        {
            "type": "function",
            "access": "read",
            "function": {
                "name": "get_event_image",
                "description": (
                    "View the thumbnail or snapshot image of a specific tracked "
                    "object so you can describe what it shows. Use the event id "
                    "from search_objects, find_similar_objects, or an attached "
                    "event."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_id": {
                            "type": "string",
                            "description": "ID of the tracked object to view.",
                        },
                        "image": {
                            "type": "string",
                            "enum": ["thumbnail", "snapshot"],
                            "description": (
                                "'thumbnail' (default) is a small crop of the object; "
                                "'snapshot' is the full camera frame."
                            ),
                            "default": "thumbnail",
                        },
                    },
                    "required": ["event_id"],
                },
            },
        },
    ]


def get_write_tool_names(tools: list[dict[str, Any]]) -> set[str]:
    """Names of the tools whose `access` is "write" (they change state)."""
    return {tool["function"]["name"] for tool in tools if tool.get("access") == "write"}


def strip_tool_access(tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Drop the Frigate-only `access` field before handing tools to a provider."""
    return [{k: v for k, v in tool.items() if k != "access"} for tool in tools]


ToolHandler = Callable[..., Any]


@dataclass(frozen=True)
class ToolSpec:
    """A chat tool schema entry paired with its access level."""

    name: str
    access: Literal["read", "write"]
    definition: dict[str, Any]

    @property
    def is_write(self) -> bool:
        """Whether the tool changes Frigate state."""
        return self.access == "write"


def build_tool_specs(
    semantic_search_enabled: bool = False,
    attribute_classifications: list[dict[str, Any]] | None = None,
    embeddings_language: Literal["english", "multi"] = "multi",
) -> list[ToolSpec]:
    """Build the registry entries for the chat tools.

    Args:
        semantic_search_enabled: Whether semantic search is available.
        attribute_classifications: Enabled attribute classification models.
        embeddings_language: Language expected by the embeddings model.

    Returns:
        One ToolSpec per chat tool, in prompt order.
    """
    return [
        ToolSpec(
            name=tool["function"]["name"],
            access=tool["access"],
            definition=tool,
        )
        for tool in get_tool_definitions(
            semantic_search_enabled=semantic_search_enabled,
            attribute_classifications=attribute_classifications,
            embeddings_language=embeddings_language,
        )
    ]


_IMPLEMENTATIONS: dict[str, ToolHandler] = {}


def register_tool_implementation(name: str, handler: ToolHandler) -> None:
    """Register the implementation for a chat tool.

    Args:
        name: Tool name as exposed in the schema.
        handler: Callable invoked with (request, arguments, allowed_cameras).

    Raises:
        ValueError: If the tool name is not part of the schema.
    """
    known = {spec.name for spec in build_tool_specs()}
    if name not in known:
        raise ValueError(f"Unknown chat tool: {name}")

    _IMPLEMENTATIONS[name] = handler


def get_tool_implementation(name: str) -> ToolHandler | None:
    """Return the registered implementation for a tool.

    Args:
        name: Tool name as exposed in the schema.

    Returns:
        The registered handler, or None when the tool has no implementation.
    """
    return _IMPLEMENTATIONS.get(name)


def get_tool_implementation_names() -> set[str]:
    """Return the names of all registered tool implementations."""
    return set(_IMPLEMENTATIONS)
