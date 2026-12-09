"""Turn tool-produced images into extra user messages.

An image can only travel in a user message, never in a tool result, and an MCP
harness drops image content in tool results anyway. Tools therefore mark an
image with two private keys, and every transport takes them out with the same
helper so the rule is not written twice.
"""

from typing import Any

IMAGE_URL_KEY = "_image_url"
IMAGE_TEXT_KEY = "_image_text"


def split_tool_image(result: Any) -> tuple[Any, dict[str, Any] | None]:
    """Take the image out of a tool result and return it as an extra user message.

    Args:
        result: What a tool returned. A result that carries no image is returned
            unchanged.

    Returns:
        The result without the image keys, and the extra user message that
        carries the image, or None when the result had no image.
    """
    if not isinstance(result, dict) or IMAGE_URL_KEY not in result:
        return result, None

    image_url = result.pop(IMAGE_URL_KEY)
    image_text = result.pop(IMAGE_TEXT_KEY, None) or (
        "Here is the current live image from camera "
        f"'{result.get('camera', 'unknown')}'."
    )

    return result, {
        "role": "user",
        "content": [
            {"type": "text", "text": image_text},
            {"type": "image_url", "image_url": {"url": image_url}},
        ],
    }
