"""Serve the gateway with uvicorn."""

import uvicorn

from chat_harness.config import load_settings
from chat_harness.gateway import create_app


def main() -> None:
    """Read the settings from the environment and serve the gateway."""
    settings = load_settings()
    uvicorn.run(
        create_app(settings=settings),
        host=settings.host,
        port=settings.port,
        log_level="info",
    )


if __name__ == "__main__":
    main()
