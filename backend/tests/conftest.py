"""Shared pytest setup.

The Telegram notification switch defaults to OFF in production
(``AEGIS_TELEGRAM_ENABLED`` unset).  Most tests exercise the notify/approval
pipeline with explicit fake Telegram clients and expect them to be called, so
the switch is turned ON for the duration of each test.  Tests for the switch
itself override it explicitly.
"""

import pytest

from app.notify import gate


@pytest.fixture(autouse=True)
def _telegram_switch_enabled_for_tests():
    previous = gate.telegram_enabled()
    gate.set_telegram_enabled(True)
    yield
    gate.set_telegram_enabled(previous)
