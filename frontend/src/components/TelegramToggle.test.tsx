/**
 * TelegramToggle — one switch for outbound Telegram notifications.
 *
 * - Disabled (and labelled) when the backend has no bot credentials.
 * - Flips the global backend switch and reflects the server answer.
 * - Can be switched off again (and stays off) without a page reload.
 * - Re-syncs from the backend so the label never drifts.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/api/client", () => ({
  api: {
    getHealthIntegrations: vi.fn(),
    getTelegramStatus: vi.fn(),
    postNotifyTelegram: vi.fn(),
  },
}));

import { api } from "@/api/client";
import { TelegramToggle } from "./TelegramToggle";
import { useAppStore } from "@/state/store";

const getStatus = vi.mocked(api.getTelegramStatus);
const postSwitch = vi.mocked(api.postNotifyTelegram);

function status(configured: boolean, enabled: boolean) {
  return { configured, enabled, sends: 0, blocked: 0 };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ telegramEnabled: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TelegramToggle", () => {
  it("is disabled when the backend has no Telegram credentials", async () => {
    getStatus.mockResolvedValue(status(false, false));

    render(<TelegramToggle />);
    const button = await screen.findByTestId("telegram-toggle");

    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveTextContent(/NOT CONFIGURED/i);
  });

  it("turns Telegram on through the backend switch", async () => {
    getStatus.mockResolvedValue(status(true, false));
    postSwitch.mockResolvedValue(status(true, true));

    render(<TelegramToggle />);
    const button = await screen.findByTestId("telegram-toggle");

    await waitFor(() => expect(button).not.toBeDisabled());
    expect(button).toHaveAttribute("aria-checked", "false");

    fireEvent.click(button);

    await waitFor(() => expect(postSwitch).toHaveBeenCalledWith(true));
    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "true"));
  });

  it("turns Telegram off again without a reload", async () => {
    getStatus.mockResolvedValue(status(true, true));
    postSwitch.mockResolvedValue(status(true, false));

    render(<TelegramToggle />);
    const button = await screen.findByTestId("telegram-toggle");

    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "true"));
    fireEvent.click(button);

    await waitFor(() => expect(postSwitch).toHaveBeenCalledWith(false));
    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "false"));
    expect(button).toHaveTextContent(/TELEGRAM: OFF/i);
  });

  it("survives repeated on/off cycles", async () => {
    getStatus.mockResolvedValue(status(true, false));
    postSwitch
      .mockResolvedValueOnce(status(true, true))
      .mockResolvedValueOnce(status(true, false))
      .mockResolvedValueOnce(status(true, true))
      .mockResolvedValueOnce(status(true, false));

    render(<TelegramToggle />);
    const button = await screen.findByTestId("telegram-toggle");
    await waitFor(() => expect(button).not.toBeDisabled());

    // Every pair of clicks must end in the state the backend reports.
    for (const expected of ["true", "false", "true", "false"]) {
      await act(async () => {
        fireEvent.click(button);
      });
      await waitFor(() =>
        expect(button).toHaveAttribute("aria-checked", expected),
      );
    }
    expect(postSwitch.mock.calls.map((c) => c[0])).toEqual([
      true,
      false,
      true,
      false,
    ]);
  });

  it("re-syncs the label from the backend poll when changed elsewhere", async () => {
    getStatus.mockResolvedValue(status(true, true));
    render(<TelegramToggle pollMs={50} />);
    const button = await screen.findByTestId("telegram-toggle");
    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "true"));

    // Another tab (or a backend restart) flips it off; the next poll picks it up.
    getStatus.mockResolvedValue(status(true, false));
    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "false"));
  });

  it("rolls back when the backend rejects the switch", async () => {
    getStatus.mockResolvedValue(status(true, false));
    postSwitch.mockRejectedValue(new Error("HTTP 500"));

    render(<TelegramToggle />);
    const button = await screen.findByTestId("telegram-toggle");

    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);

    await waitFor(() => expect(button).toHaveAttribute("aria-checked", "false"));
    expect(button).toHaveTextContent(/⚠/);
  });
});
