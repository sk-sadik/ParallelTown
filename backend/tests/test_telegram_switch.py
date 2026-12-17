"""Telegram notification switch (runtime gate) tests.

Covers: env default, the dashboard endpoints, the guarantee that muting
Telegram never deadlocks the approval flow (the 90 s timer is still armed), and
the client-level enforcement that stops a send at the moment of the Bot API
request for repeated on -> off -> on -> off cycles.
"""

import asyncio

import httpx
from fastapi.testclient import TestClient

from app.main import app, get_clock
from app.notify import gate
from app.notify.telegram import TelegramClient
from app.approvals.service import ApprovalService
from app.agents.manager_flow import dispatch_briefing_telegram, raise_briefing
from app.agents.briefing import build_briefing
from tests.plan_fixtures import blackout_plan, heatwave_plan

client = TestClient(app)


class FakeTelegram:
    """Records sends; never touches the network."""

    def __init__(self):
        self.sent = []

    async def send_briefing(self, text, bid, need):
        self.sent.append((bid, need, text))


async def _noop_push(_msg):
    return None


async def _noop_execute(*_args, **_kwargs):
    return None


def _briefing(plan, bid="a1b2c3d4"):
    return build_briefing(
        plan,
        trigger={"kind": "forecast_breach", "text": "Heatwave", "source": "autonomous"},
        minutes_to_breach=6.0,
        outage_active=False,
        deadline_real_s=90,
        channels=["dashboard"],
        briefing_id=bid,
    )


# ----------------------------------------------------------------------
# 1. Default + env
# ----------------------------------------------------------------------
def test_switch_defaults_off_and_reads_env(monkeypatch):
    monkeypatch.delenv("AEGIS_TELEGRAM_ENABLED", raising=False)
    assert gate.reset_from_env() is False

    monkeypatch.setenv("AEGIS_TELEGRAM_ENABLED", "1")
    assert gate.reset_from_env() is True

    monkeypatch.setenv("AEGIS_TELEGRAM_ENABLED", "off")
    assert gate.reset_from_env() is False


# ----------------------------------------------------------------------
# 2. Endpoints
# ----------------------------------------------------------------------
def test_switch_endpoints_and_health_field():
    gate.set_telegram_enabled(False)
    gate.reset_stats()

    r = client.get("/notify/telegram")
    assert r.status_code == 200
    body = r.json()
    assert body["enabled"] is False
    assert "configured" in body
    assert body["sends"] == 0 and body["blocked"] == 0

    r = client.post("/notify/telegram", json={"enabled": True})
    assert r.status_code == 200
    assert r.json()["enabled"] is True
    tg_health = client.get("/health/integrations").json()["telegram"]
    assert tg_health["enabled"] is True
    assert "sends" in tg_health and "blocked" in tg_health

    r = client.post("/notify/telegram", json={"enabled": False})
    assert r.status_code == 200
    assert r.json()["enabled"] is False
    assert client.get("/health/integrations").json()["telegram"]["enabled"] is False


# ----------------------------------------------------------------------
# 3. Muted dispatch: no send, timer still armed
# ----------------------------------------------------------------------
def test_muted_dispatch_skips_send_and_arms_timer():
    async def go():
        gate.set_telegram_enabled(False)
        tg = FakeTelegram()
        svc = ApprovalService(_noop_execute)
        a = await svc.open("plan_E", "plan_C", False, 90.0, defer_timer=True)
        assert a.expires_at is None and a.timer_armed is False
        try:
            b = _briefing(heatwave_plan(), bid=a.briefing_id)
            res = await dispatch_briefing_telegram(
                a,
                b,
                approvals=svc,
                telegram=tg,
                push=_noop_push,
                source_name="autonomous",
                need=True,
            )
            assert tg.sent == []
            assert res["telegram_muted"] is True
            assert res["ok"] is False
            assert res["telegram_warning"] is None
            assert a.timer_armed is True
            assert a.expires_at is not None
        finally:
            if a.task is not None:
                a.task.cancel()

    asyncio.run(go())


# ----------------------------------------------------------------------
# 4. Muted deferred briefing: the timer arms immediately (no deadlock)
# ----------------------------------------------------------------------
def test_muted_deferred_briefing_arms_timer_without_sending():
    async def go():
        gate.set_telegram_enabled(False)
        tg = FakeTelegram()
        pushed = []

        async def push(msg):
            pushed.append(msg)

        svc = ApprovalService(_noop_execute)
        b = await raise_briefing(
            blackout_plan(),
            approvals=svc,
            telegram=tg,
            push=push,
            execute=_noop_execute,
            trigger={"kind": "event", "event_id": "blackout", "text": "Utility lost"},
            minutes_to_breach=0.0,
            outage_active=True,
            deadline_real_s=90.0,
            defer_telegram=True,
        )
        try:
            assert tg.sent == []
            assert b["telegram_muted"] is True
            assert b["telegram_deferred"] is False
            assert b["approval"]["channels"] == ["dashboard"]
            assert b["approval"]["status"] == "pending"
            assert b["approval"]["expires_at"] is not None
            assert pushed and pushed[0]["kind"] == "briefing"
        finally:
            a = svc.latest_pending()
            if a is not None and a.task is not None:
                a.task.cancel()

    asyncio.run(go())


# ----------------------------------------------------------------------
# 5. Resend endpoint refuses while muted
# ----------------------------------------------------------------------
def test_resend_is_refused_while_muted():
    clock = get_clock("switch_resend")
    tg = FakeTelegram()
    previous_telegram = clock.telegram
    clock.telegram = tg
    gate.set_telegram_enabled(False)
    try:
        async def go():
            return await clock._approvals.open("plan_E", None, False, 90.0)

        a = asyncio.run(go())
        clock._briefings_by_id[a.briefing_id] = {"briefing_id": a.briefing_id}

        r = client.post(
            f"/approvals/{a.briefing_id}/resend_telegram",
            headers={"X-Session-Id": "switch_resend"},
        )
        assert r.status_code == 200
        body = r.json()
        assert body["ok"] is False
        assert body["muted"] is True
        assert tg.sent == []
    finally:
        clock.telegram = previous_telegram
        gate.set_telegram_enabled(True)


# ----------------------------------------------------------------------
# 6. Client-level enforcement: repeated ON -> OFF cycles
# ----------------------------------------------------------------------
def _recording_client(requests: list[httpx.Request]) -> TelegramClient:
    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            200, json={"ok": True, "result": {"message_id": len(requests)}}
        )

    return TelegramClient("T", "1", transport=httpx.MockTransport(handler))


def test_client_stops_sending_the_moment_the_switch_goes_off():
    """ON sends, OFF sends nothing, ON sends again, OFF again — at the client layer."""

    async def go():
        reqs: list[httpx.Request] = []
        tg = _recording_client(reqs)
        gate.reset_stats()

        gate.set_telegram_enabled(True)
        await tg.send_briefing("cycle 1", "b1", False, source="manual_event")
        assert len(reqs) == 1
        assert gate.stats()["sends"] == 1

        gate.set_telegram_enabled(False)
        await tg.send_briefing("cycle 2", "b2", False, source="manual_event")
        await tg.edit_briefing_status(1, "status update")  # edits are gated too
        assert len(reqs) == 1  # nothing left the client
        assert gate.stats()["sends"] == 1

        gate.set_telegram_enabled(True)
        await tg.send_briefing("cycle 3", "b3", False, source="manual_event")
        assert len(reqs) == 2
        assert gate.stats()["sends"] == 2

        gate.set_telegram_enabled(False)
        await tg.send_briefing("cycle 4", "b4", False, source="manual_event")
        await tg.send_text("cycle 4 text")
        assert len(reqs) == 2
        assert gate.stats()["sends"] == 2
        assert gate.stats()["blocked"] >= 2

    asyncio.run(go())


def test_switch_off_blocks_a_send_queued_while_on():
    """A caller already waiting on the rate limiter cannot send after the switch flips."""

    async def go():
        reqs: list[httpx.Request] = []
        tg = _recording_client(reqs)

        gate.set_telegram_enabled(True)
        # First send pins the rate limiter; the next one must wait ~1 s.
        await tg.send_briefing("queued 1", "q1", False, source="autonomous")
        task = asyncio.create_task(
            tg.send_briefing("queued 2", "q2", False, source="autonomous")
        )
        await asyncio.sleep(0.2)  # let it enter the rate-limit sleep
        gate.set_telegram_enabled(False)
        await task
        assert len(reqs) == 1  # re-checked after the sleep, nothing sent

    asyncio.run(go())


# ----------------------------------------------------------------------
# 8. Full briefing flow through the real client: ON -> OFF -> ON -> OFF
# ----------------------------------------------------------------------
def test_briefing_flow_stops_when_switched_off_and_resumes_when_on():
    async def go():
        reqs: list[httpx.Request] = []
        tg = _recording_client(reqs)
        trigger = {"kind": "forecast_breach", "text": "Heatwave", "source": "manual_event"}

        gate.set_telegram_enabled(True)
        b = await raise_briefing(
            heatwave_plan(), approvals=ApprovalService(_noop_execute), telegram=tg,
            push=_noop_push, execute=_noop_execute, trigger=trigger,
            minutes_to_breach=6.0, outage_active=False,
        )
        assert len(reqs) == 1 and b["telegram_muted"] is False

        gate.set_telegram_enabled(False)
        b = await raise_briefing(
            heatwave_plan(), approvals=ApprovalService(_noop_execute), telegram=tg,
            push=_noop_push, execute=_noop_execute, trigger=trigger,
            minutes_to_breach=6.0, outage_active=False,
        )
        assert len(reqs) == 1 and b["telegram_muted"] is True

        gate.set_telegram_enabled(True)
        b = await raise_briefing(
            heatwave_plan(), approvals=ApprovalService(_noop_execute), telegram=tg,
            push=_noop_push, execute=_noop_execute, trigger=trigger,
            minutes_to_breach=6.0, outage_active=False,
        )
        assert len(reqs) == 2 and b["telegram_muted"] is False

        gate.set_telegram_enabled(False)
        b = await raise_briefing(
            heatwave_plan(), approvals=ApprovalService(_noop_execute), telegram=tg,
            push=_noop_push, execute=_noop_execute, trigger=trigger,
            minutes_to_breach=6.0, outage_active=False,
        )
        assert len(reqs) == 2 and b["telegram_muted"] is True

    asyncio.run(go())

