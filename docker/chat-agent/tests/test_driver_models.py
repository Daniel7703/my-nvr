"""Tests for the per-run model registry."""

import unittest
from types import SimpleNamespace
from unittest.mock import patch

from chat_harness import contract as c
from chat_harness.config import GatewaySettings
from chat_harness.driver import MODEL_CACHE_SIZE, OpenJiuwenDriver
from chat_harness.runs import RunError


def _model(name: str = "qwen", api_key: str = "run-secret") -> c.ModelConfig:
    return c.ModelConfig(
        base_url="http://llm:8000/v1",
        model=name,
        api_key=api_key,
    )


class TestRunModelRegistry(unittest.TestCase):
    def setUp(self) -> None:
        self.settings = GatewaySettings(
            model_base_url="http://env-llm:8000/v1",
            model_api_key="env-secret",
            model_name="env-model",
        )
        self.startup = object()
        self.driver = OpenJiuwenDriver({}, None, self.startup, self.settings)

    def test_no_override_keeps_the_startup_model(self):
        request = c.CreateRunRequest(run_id="r", conversation_id="c")

        self.assertIs(self.driver._model_for_request(request), self.startup)

    def test_runtime_alone_rebuilds_the_environment_model(self):
        built = object()

        with patch(
            "chat_harness.driver._init_openai_model", return_value=built
        ) as init:
            model = self.driver._model_for_request(
                c.CreateRunRequest(
                    run_id="r",
                    conversation_id="c",
                    runtime=c.RuntimeConfig(temperature=0.4),
                )
            )

        self.assertIs(model, built)
        init.assert_called_once_with(
            base_url="http://env-llm:8000/v1",
            model_name="env-model",
            api_key="env-secret",
            temperature=0.4,
            max_tokens=None,
            timeout_seconds=60.0,
            max_retries=2,
        )

    def test_an_explicit_runtime_max_tokens_is_forwarded(self):
        built = object()

        with patch(
            "chat_harness.driver._init_openai_model", return_value=built
        ) as init:
            model = self.driver._model_for_request(
                c.CreateRunRequest(
                    run_id="r",
                    conversation_id="c",
                    runtime=c.RuntimeConfig(max_tokens=4096),
                )
            )

        self.assertIs(model, built)
        init.assert_called_once_with(
            base_url="http://env-llm:8000/v1",
            model_name="env-model",
            api_key="env-secret",
            temperature=0.0,
            max_tokens=4096,
            timeout_seconds=60.0,
            max_retries=2,
        )

    def test_runtime_without_an_environment_model_is_rejected(self):
        driver = OpenJiuwenDriver({}, None, self.startup, GatewaySettings())

        with self.assertRaises(RunError) as caught:
            driver._model_for_request(
                c.CreateRunRequest(
                    run_id="r",
                    conversation_id="c",
                    runtime=c.RuntimeConfig(temperature=0.4),
                )
            )

        self.assertEqual(caught.exception.code, "model_not_configured")

    def test_the_same_config_reuses_the_built_model(self):
        built = object()

        with patch(
            "chat_harness.driver._init_openai_model", return_value=built
        ) as init:
            first = self.driver._build_request_model(_model(), None)
            second = self.driver._build_request_model(_model(), None)

        self.assertIs(first, built)
        self.assertIs(second, built)
        init.assert_called_once()

    def test_a_different_key_builds_a_different_model(self):
        with patch(
            "chat_harness.driver._init_openai_model",
            side_effect=[object(), object()],
        ) as init:
            self.driver._build_request_model(_model(api_key="one"), None)
            self.driver._build_request_model(_model(api_key="two"), None)

        self.assertEqual(init.call_count, 2)

    def test_the_cache_is_bounded(self):
        with patch(
            "chat_harness.driver._init_openai_model",
            side_effect=[object() for _ in range(MODEL_CACHE_SIZE + 1)],
        ):
            for index in range(MODEL_CACHE_SIZE + 1):
                self.driver._build_request_model(_model(name=f"m{index}"), None)

        self.assertEqual(len(self.driver._models), MODEL_CACHE_SIZE)

    def test_the_cache_key_never_contains_the_api_key(self):
        with patch("chat_harness.driver._init_openai_model", return_value=object()):
            self.driver._build_request_model(_model(api_key="super-secret"), None)

        keys = list(self.driver._models)
        self.assertTrue(keys)
        for key in keys:
            self.assertNotIn("super-secret", key)

    def test_a_build_failure_is_readable_and_not_cached(self):
        with patch(
            "chat_harness.driver._init_openai_model",
            side_effect=RuntimeError("bad key super-secret"),
        ):
            with self.assertRaises(RunError) as caught:
                self.driver._build_request_model(_model(), None)

        self.assertEqual(caught.exception.code, "model_invalid")
        self.assertNotIn("super-secret", caught.exception.message)
        self.assertEqual(self.driver._models, {})

    def test_a_probe_builds_without_starting_a_run(self):
        with patch(
            "chat_harness.driver._init_openai_model", return_value=object()
        ) as init:
            result = self.driver_probe(_model())

        self.assertTrue(result["success"])
        self.assertEqual(result["model"], "qwen")
        self.assertNotIn("run-secret", str(result))
        init.assert_called_once()
        self.assertEqual(self.driver._runs, {})

    def driver_probe(self, model: c.ModelConfig) -> dict:
        import asyncio

        return asyncio.run(self.driver.probe_model(model, None))


class TestApplyModel(unittest.TestCase):
    def _driver(self) -> OpenJiuwenDriver:
        return OpenJiuwenDriver(
            {}, None, object(), GatewaySettings(model_name="env-model")
        )

    def test_an_agent_without_set_llm_keeps_the_startup_model(self):
        driver = self._driver()
        instance = SimpleNamespace(key="react:readonly", agent=object())

        import asyncio

        asyncio.run(
            driver._apply_model(
                instance,
                c.CreateRunRequest(run_id="r", conversation_id="c"),
            )
        )

    def test_an_agent_without_set_llm_rejects_a_per_run_model(self):
        driver = self._driver()
        instance = SimpleNamespace(key="react:readonly", agent=object())

        import asyncio

        with self.assertRaises(RunError) as caught:
            asyncio.run(
                driver._apply_model(
                    instance,
                    c.CreateRunRequest(
                        run_id="r",
                        conversation_id="c",
                        model=_model(),
                    ),
                )
            )

        self.assertEqual(caught.exception.code, "model_unsupported")


if __name__ == "__main__":
    unittest.main()
