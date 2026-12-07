"""Facilitates communication between processes."""

import logging

from .zmq_proxy import Publisher, Subscriber

logger = logging.getLogger(__name__)


class ReviewDataPublisher(
    Publisher
):  # update when typing improvement is added Publisher[tuple[str, float]]
    """Publishes review item data."""

    topic_base = "review/"

    def __init__(self, topic: str) -> None:
        super().__init__(topic)

    def publish(self, payload: tuple[str, float], sub_topic: str = "") -> None:
        super().publish(payload, sub_topic)


class ReviewDataSubscriber(Subscriber):
    """Receives review item data."""

    topic_base = "review/"

    def __init__(self, topic: str) -> None:
        super().__init__(topic)


class FastTriageDataPublisher(Publisher):
    """Publishes fast behavior triage results to the review maintainer."""

    topic_base = "fast_triage/"

    def __init__(self) -> None:
        super().__init__()


class FastTriageDataSubscriber(Subscriber):
    """Receives fast behavior triage results."""

    topic_base = "fast_triage/"

    def __init__(self) -> None:
        super().__init__()
