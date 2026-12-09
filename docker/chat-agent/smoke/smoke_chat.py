"""Smoke test: the gateway reports ready and finishes one tool-less round.

Run it against a gateway that is already up:

    python smoke/smoke_chat.py --url http://127.0.0.1:8000

Or let the script start one itself. With a real model:

    FRIGATE_HARNESS_MODEL_API_KEY=... \\
    FRIGATE_HARNESS_MODEL_BASE_URL=https://api.deepseek.com \\
    FRIGATE_HARNESS_MODEL_NAME=deepseek-chat \\
    python smoke/smoke_chat.py --spawn

Or with the scripted model, which needs no key and no network:

    python smoke/smoke_chat.py --spawn --stub

The script exits non-zero when the health check is not ready, when the run does
not reach a terminal event, or when the answer is empty.
"""

import argparse
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from typing import Any

HEALTH_PATH = "/healthz"
RUNS_PATH = "/v1/runs"

PROMPT = "Reply with one short sentence saying the harness is ready."


class SmokeError(RuntimeError):
    """A smoke check that did not hold."""


def request_json(
    url: str, body: dict[str, Any] | None = None, *, timeout: float = 30.0
) -> tuple[int, dict[str, Any]]:
    """Send a JSON request and return the status and decoded body.

    Args:
        url: The absolute URL to call.
        body: The JSON body, or None for a GET.
        timeout: How long to wait for the response, in seconds.

    Returns:
        The HTTP status and the decoded JSON body.

    Raises:
        SmokeError: If the response cannot be read or is not JSON.
    """
    data = json.dumps(body).encode() if body is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    request = urllib.request.Request(url, data=data, headers=headers)

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status = response.status
            payload = response.read()
    except urllib.error.HTTPError as err:
        status = err.code
        payload = err.read()
    except (urllib.error.URLError, TimeoutError) as err:
        raise SmokeError(f"{url} could not be reached: {err}") from err

    try:
        return status, json.loads(payload or b"{}")
    except json.JSONDecodeError as err:
        raise SmokeError(f"{url} did not answer with JSON: {payload!r}") from err


def wait_until_ready(base_url: str, *, timeout: float = 120.0) -> dict[str, Any]:
    """Wait for the health check to report ready.

    Args:
        base_url: The gateway base URL.
        timeout: How long to wait, in seconds.

    Returns:
        The health body of the first ready answer.

    Raises:
        SmokeError: If the gateway never reports ready.
    """
    deadline = time.monotonic() + timeout
    reason = "no answer yet"

    while time.monotonic() < deadline:
        try:
            status, body = request_json(f"{base_url}{HEALTH_PATH}", timeout=5.0)
        except SmokeError as err:
            reason = str(err)
        else:
            if status == 200 and body.get("status") == "ready":
                return body

            reason = f"{status} {body.get('reason') or body.get('status')}"

        time.sleep(0.5)

    raise SmokeError(f"the gateway never became ready: {reason}")


def read_events(base_url: str, run_id: str, *, timeout: float = 300.0) -> list[dict]:
    """Read the whole event stream of a run.

    Args:
        base_url: The gateway base URL.
        run_id: The run to read.
        timeout: How long to wait for each part of the stream, in seconds.

    Returns:
        Every event of the stream, in order.

    Raises:
        SmokeError: If the stream cannot be read or holds a line that is not JSON.
    """
    url = f"{base_url}{RUNS_PATH}/{run_id}/events?after=0"
    events: list[dict] = []

    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            for raw in response:
                line = raw.decode().strip()
                if not line:
                    continue

                try:
                    events.append(json.loads(line))
                except json.JSONDecodeError as err:
                    raise SmokeError(f"event line is not JSON: {line!r}") from err
    except urllib.error.HTTPError as err:
        raise SmokeError(f"the event stream failed with {err.code}") from err
    except (urllib.error.URLError, TimeoutError) as err:
        raise SmokeError(f"the event stream stopped: {err}") from err

    return events


def run_round(base_url: str, run_id: str) -> dict[str, Any]:
    """Start one tool-less run and return what it produced.

    Args:
        base_url: The gateway base URL.
        run_id: The run id to use.

    Returns:
        The answer text, the block kinds that were produced and the terminal
        event.

    Raises:
        SmokeError: If the run cannot be created or does not complete.
    """
    status, body = request_json(
        f"{base_url}{RUNS_PATH}",
        {
            "run_id": run_id,
            "conversation_id": "smoke-conversation",
            "agent": "react",
            "mode": "readonly",
            "messages": [{"role": "user", "content": PROMPT}],
        },
    )

    if status != 201:
        raise SmokeError(f"the run was not created: {status} {body}")

    events = read_events(base_url, run_id)

    if not events or events[-1].get("type") != "run.terminal":
        raise SmokeError(f"the run did not reach a terminal event: {events[-1:]}")

    terminal = events[-1]
    if terminal.get("status") != "completed":
        raise SmokeError(f"the run ended as {terminal}")

    answer = "".join(
        event.get("delta", "")
        for event in events
        if event.get("type") == "content.delta"
    )
    kinds = [
        event.get("kind") for event in events if event.get("type") == "block.start"
    ]

    if not answer.strip():
        raise SmokeError("the run completed without an answer")

    return {"answer": answer, "kinds": kinds, "terminal": terminal}


def free_port() -> int:
    """Return a port nothing is listening on right now."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def spawn_gateway(
    stub: bool,
) -> tuple[subprocess.Popen, str, tempfile.TemporaryDirectory]:
    """Start a gateway process for the smoke run.

    Args:
        stub: Whether to answer from the scripted model.

    Returns:
        The process, its base URL and the directory holding its checkpoints.
    """
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    port = free_port()
    checkpoints = tempfile.TemporaryDirectory(prefix="frigate-harness-smoke-")
    env = dict(os.environ)
    env.update(
        {
            "PYTHONPATH": root + os.pathsep + env.get("PYTHONPATH", ""),
            "FRIGATE_HARNESS_HOST": "127.0.0.1",
            "FRIGATE_HARNESS_PORT": str(port),
            "FRIGATE_HARNESS_CHECKPOINT_DIR": checkpoints.name,
            "FRIGATE_HARNESS_SKILLS_DIRS": os.path.join(checkpoints.name, "skills"),
        }
    )

    if stub:
        env["FRIGATE_HARNESS_STUB_MODEL"] = "1"
    else:
        env.pop("FRIGATE_HARNESS_STUB_MODEL", None)

    process = subprocess.Popen(
        [sys.executable, "-m", "chat_harness.main"],
        cwd=root,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.STDOUT,
    )

    return process, f"http://127.0.0.1:{port}", checkpoints


def main() -> int:
    """Run the smoke checks and return the process exit code."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--url",
        default=os.environ.get("FRIGATE_HARNESS_URL", "http://127.0.0.1:8000"),
        help="base URL of a gateway that is already running",
    )
    parser.add_argument(
        "--spawn", action="store_true", help="start a gateway for this run"
    )
    parser.add_argument(
        "--stub",
        action="store_true",
        help="with --spawn, answer from the scripted model",
    )
    parser.add_argument("--timeout", type=float, default=120.0, help="startup timeout")
    args = parser.parse_args()

    process = None
    checkpoints = None
    base_url = args.url.rstrip("/")

    try:
        if args.spawn:
            process, base_url, checkpoints = spawn_gateway(args.stub)

        health = wait_until_ready(base_url, timeout=args.timeout)
        print(
            f"health: ready, model={health.get('model')}, "
            f"instances={health.get('instances')}"
        )

        result = run_round(base_url, "smoke-run")
        print(f"answer: {result['answer'].strip()}")
        print(f"blocks: {result['kinds']}")
        print(f"terminal: {result['terminal']['status']}")
    except SmokeError as err:
        print(f"smoke failed: {err}", file=sys.stderr)
        return 1
    finally:
        if process is not None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()

        if checkpoints is not None:
            checkpoints.cleanup()

    print("smoke passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
