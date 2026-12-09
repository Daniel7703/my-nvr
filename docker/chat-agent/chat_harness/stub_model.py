"""A model client that answers from a script instead of calling a provider.

It exists so the smoke run and the tests can drive a full agent round without
a model key or network access. Nothing else may use it: a run that needs real
answers must be configured with a provider.
"""

from collections.abc import AsyncIterator
from typing import Any

from openjiuwen.core.foundation.llm.model import Model
from openjiuwen.core.foundation.llm.model_clients.base_model_client import (
    BaseModelClient,
)
from openjiuwen.core.foundation.llm.schema.config import (
    ModelClientConfig,
    ModelRequestConfig,
)
from openjiuwen.core.foundation.llm.schema.message import AssistantMessage
from openjiuwen.core.foundation.llm.schema.message_chunk import AssistantMessageChunk

STUB_PROVIDER = "frigate_stub"

STUB_REASONING = ("Checking ", "the harness. ")
STUB_ANSWER = ("The harness ", "is ready.")


class StubModelClient(BaseModelClient):
    """Answer every request with the same short reply."""

    __client_name__ = STUB_PROVIDER

    def _validate_config(self) -> None:
        # the base check wants a provider key and base url, a stub has neither
        return None

    async def invoke(self, messages: Any, **kwargs: Any) -> AssistantMessage:
        return AssistantMessage(
            role="assistant",
            content="".join(STUB_ANSWER),
            reasoning_content="".join(STUB_REASONING),
            finish_reason="stop",
        )

    async def stream(self, messages: Any, **kwargs: Any) -> AsyncIterator[Any]:
        for piece in STUB_REASONING:
            yield AssistantMessageChunk(
                role="assistant", reasoning_content=piece, finish_reason="null"
            )

        for piece in STUB_ANSWER:
            yield AssistantMessageChunk(
                role="assistant", content=piece, finish_reason="null"
            )

        yield AssistantMessageChunk(role="assistant", content="", finish_reason="stop")

    async def generate_image(self, messages: Any, **kwargs: Any) -> Any:
        raise NotImplementedError("the stub model cannot generate images")

    async def generate_speech(self, messages: Any, **kwargs: Any) -> Any:
        raise NotImplementedError("the stub model cannot generate speech")

    async def generate_video(self, messages: Any, **kwargs: Any) -> Any:
        raise NotImplementedError("the stub model cannot generate video")


def build_stub_model() -> Model:
    """Return a model that answers from the script above.

    Returns:
        The stub model, ready to hand to an agent.
    """
    return Model(
        ModelClientConfig(client_provider=STUB_PROVIDER),
        ModelRequestConfig(model_name="stub"),
    )
