from __future__ import annotations

import asyncio
from pathlib import Path
import sys
import unittest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.event_bus import EventBusConfig, InternalEventBus  # noqa: E402
from app.saga_orchestrator import (  # noqa: E402
    SagaOrchestrator,
    SagaOrchestratorConfig,
    SagaStatus,
    SagaStepSpec,
    SagaWorkflowDefinition,
)


class ControlPlaneEventBusAndSagaTests(unittest.TestCase):
    def setUp(self) -> None:
        self.bus = InternalEventBus(
            EventBusConfig(
                max_history=200,
                max_retries=1,
                retry_backoff_ms=5,
                dedupe_ttl_sec=60,
            )
        )
        self.orchestrator = SagaOrchestrator(
            event_bus=self.bus,
            config=SagaOrchestratorConfig(default_timeout_sec=5.0, max_history=100),
        )

    def test_event_bus_hash_chain_idempotency_and_dlq_replay(self) -> None:
        delivered = []
        attempts = {"flaky": 0}

        async def healthy_handler(env):
            delivered.append(env.event_id)

        def flaky_handler(_env):
            attempts["flaky"] += 1
            if attempts["flaky"] <= 2:
                raise RuntimeError("Transient sink outage")

        self.bus.subscribe("RISK.*", healthy_handler, name="healthy_sub")
        self.bus.subscribe("RISK.*", flaky_handler, name="flaky_sub")

        env1 = asyncio.run(
            self.bus.publish(
                event_type="RISK.LIMIT_BREACH",
                domain="RISK_GUARDIAN",
                aggregate_type="RISK",
                aggregate_id="LIM-1",
                idempotency_key="idem-risk-1",
                payload={"drawdownPct": 4.2},
            )
        )
        # Duplicate suppressed with same idempotency_key
        env2 = asyncio.run(
            self.bus.publish(
                event_type="RISK.LIMIT_BREACH",
                domain="RISK_GUARDIAN",
                aggregate_type="RISK",
                aggregate_id="LIM-1",
                idempotency_key="idem-risk-1",
                payload={"drawdownPct": 4.2},
            )
        )
        self.assertEqual(env1.event_id, env2.event_id)
        self.assertEqual(len(delivered), 1)
        self.assertEqual(env1.failed_subscribers, ["flaky_sub"])
        self.assertTrue(self.bus.verify_hash_chain()["valid"])

        dlq_items = self.bus.list_dead_letters(unresolved_only=True)
        self.assertEqual(len(dlq_items), 1)

        replay = asyncio.run(self.bus.replay_dead_letter(dlq_items[0]["dlqId"]))
        self.assertTrue(replay["replayed"])
        self.assertEqual(len(self.bus.list_dead_letters(unresolved_only=True)), 0)

    def test_saga_order_execution_happy_path_and_idempotency(self) -> None:
        rec1 = asyncio.run(
            self.orchestrator.execute(
                "order_execution_pipeline",
                context={"symbol": "XAUUSD", "side": "BUY", "qty": 1.0},
                actor_id="OWNER (owner@atlas.local)",
                idempotency_key="saga-order-idem-1",
            )
        )
        rec2 = asyncio.run(
            self.orchestrator.execute(
                "order_execution_pipeline",
                context={"symbol": "XAUUSD", "side": "BUY", "qty": 1.0},
                actor_id="OWNER (owner@atlas.local)",
                idempotency_key="saga-order-idem-1",
            )
        )
        self.assertEqual(rec1.saga_id, rec2.saga_id)
        self.assertEqual(rec1.status, SagaStatus.COMPLETED.value)
        self.assertTrue(rec1.context.get("riskBudgetReserved"))
        self.assertTrue(all(step.status == "COMPLETED" for step in rec1.steps))
        self.assertEqual(self.orchestrator.get_status()["metrics"]["idempotentHitsTotal"], 1)

    def test_saga_reverse_compensation_on_failure_and_timeout(self) -> None:
        rec = asyncio.run(
            self.orchestrator.execute(
                "order_execution_pipeline",
                context={"symbol": "BTC/USDT", "simulateFailureAtStep": "RECORD_LEDGER_ENTRY"},
                actor_id="TRADER (trader@atlas.local)",
            )
        )
        self.assertEqual(rec.status, SagaStatus.COMPENSATED.value)
        self.assertEqual(rec.failed_step, "RECORD_LEDGER_ENTRY")
        self.assertTrue(rec.context.get("orderCanceled"))
        self.assertTrue(rec.context.get("riskAuthRevoked"))
        self.assertTrue(rec.context.get("riskReservationReleased"))
        self.assertEqual(rec.steps[4].status, "SKIPPED")

        # Verify timeout triggers compensation cleanly too
        comp_log = []

        async def fast_step(ctx):
            ctx["step1"] = True
            return {"ok": True}

        async def fast_comp(_ctx):
            comp_log.append("rolled_back_step1")

        async def slow_step(_ctx):
            await asyncio.sleep(0.3)
            return {"ok": True}

        self.orchestrator.register_workflow(
            SagaWorkflowDefinition(
                workflow_name="timeout_test_saga",
                description="Verifies step timeout triggers reverse compensation",
                steps=[
                    SagaStepSpec("STEP_1", "Fast step", fast_step, fast_comp),
                    SagaStepSpec("STEP_2", "Slow step", slow_step, None, timeout_sec=0.05),
                ],
            )
        )
        timed = asyncio.run(self.orchestrator.execute("timeout_test_saga"))
        self.assertEqual(timed.status, SagaStatus.COMPENSATED.value)
        self.assertEqual(comp_log, ["rolled_back_step1"])


if __name__ == "__main__":
    unittest.main()
