"""Global runtime switch for outbound Telegram notifications.

One process-wide flag, controlled from the dashboard, gates every Telegram send
(autonomous briefings, manual events, re-briefs, status edits and resends).  The
simulation, planner, guardrail and dashboard approval flow keep working exactly
as before when the switch is off — only the outbound Telegram calls are skipped.

The flag is checked in two places:

* by the business logic (``manager_flow`` / ``clock_loop`` / endpoints), so a
  muted run never even builds a send, and
* by :class:`app.notify.telegram.TelegramClient` itself, immediately before the
  Bot API request.  That second check is what makes the switch authoritative:
  even a caller that decided to send moments earlier, or a task waking up after
  a rate-limit sleep, cannot put a message on the wire once the switch is off.

Starts from ``AEGIS_TELEGRAM_ENABLED`` (default OFF) so a freshly deployed
instance never messages the manager until a human turns it on.  Missing bot
credentials always mean "cannot send", whatever the switch says.
"""

from __future__ import annotations

import os

_TRUTHY = {"1", "true", "yes", "on", "enabled"}


def _env_default() -> bool:
    """Read the boot default from the environment (missing -> False)."""
    return os.environ.get("AEGIS_TELEGRAM_ENABLED", "0").strip().lower() in _TRUTHY


# Switch state is a plain module global: one backend process, one switch.
_enabled: bool = _env_default()

# Small audit counters, exposed without secrets on /notify/telegram and
# /health/integrations so an operator can watch messages stop when they
# switch notifications off.
_sends: int = 0          # Bot API sendMessage calls that actually went out
_blocked: int = 0        # sends suppressed by the switch


def telegram_enabled() -> bool:
    """True when the operator has switched Telegram notifications on."""
    return _enabled


def set_telegram_enabled(enabled: bool) -> bool:
    """Flip the global switch and return the effective value."""
    global _enabled
    _enabled = bool(enabled)
    return _enabled


def reset_from_env() -> bool:
    """Re-read the env default (tests / tooling). Returns the effective value."""
    global _enabled
    _enabled = _env_default()
    return _enabled


def note_send() -> None:
    """Record one outbound notification that actually reached the Bot API."""
    global _sends
    _sends += 1


def note_blocked() -> None:
    """Record one outbound notification suppressed by the switch."""
    global _blocked
    _blocked += 1


def stats() -> dict[str, int]:
    """Non-secret audit counters for the switch endpoints."""
    return {"sends": _sends, "blocked": _blocked}


def reset_stats() -> None:
    """Clear the audit counters (tests)."""
    global _sends, _blocked
    _sends = 0
    _blocked = 0
