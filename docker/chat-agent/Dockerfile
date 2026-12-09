# The chat agent sidecar: openjiuwen behind the Frigate harness contract.
#
# Build from this directory so the build context stays small:
#   docker build --tag frigate-chat-agent docker/chat-agent
FROM python:3.11-slim-bookworm AS builder

ENV PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build
COPY requirements.txt ./

# every dependency ships a wheel, so no compiler is needed here
RUN pip install --prefix=/install --no-compile -r requirements.txt


FROM python:3.11-slim-bookworm

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    FRIGATE_HARNESS_HOST=0.0.0.0 \
    FRIGATE_HARNESS_PORT=8000 \
    FRIGATE_HARNESS_CHECKPOINT_DIR=/var/lib/frigate-harness/checkpoints \
    FRIGATE_HARNESS_SKILLS_DIRS=/var/lib/frigate-harness/skills

COPY --from=builder /install /usr/local

WORKDIR /app
COPY chat_harness ./chat_harness

# The checkpoints and the skill directory are the only state, and both live on
# a volume so a paused run survives a restart of this container.
RUN mkdir -p /var/lib/frigate-harness/checkpoints /var/lib/frigate-harness/skills \
    && useradd --create-home --uid 10001 harness \
    && chown -R harness:harness /var/lib/frigate-harness /app

USER harness
VOLUME ["/var/lib/frigate-harness"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD python -c "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=4).status == 200 else 1)"

CMD ["python", "-m", "chat_harness.main"]
