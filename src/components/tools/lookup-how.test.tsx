import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// How a page says it asked (admin migration 130): "open" when it opened on a
// link from elsewhere, "tap" when the visitor asked; and what it shows when
// the website's share for opened pages is used, or a board is an older one.

vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a className={className}>{children}</a>
  ),
}));

const lookup = vi.fn();
vi.mock("@/lib/rail-api", async (orig) => ({
  ...(await orig<typeof import("@/lib/rail-api")>()),
  lookup: (...args: unknown[]) => lookup(...args),
  loadStations: () => Promise.resolve({ SC: "Secunderabad", BZA: "Vijayawada" }),
}));

const { StationTool } = await import("@/components/tools/station-tool");
const { BetweenTool } = await import("@/components/tools/between-tool");
const { pageHow } = await import("@/lib/rail-api");

const board = (extra: Record<string, unknown> = {}) => ({
  result: {
    code: "BZA",
    trains: [
      {
        number: "12727",
        name: "Godavari Express",
        type: "SF",
        from: "VSKP",
        to: "SC",
        arr: "10:00",
        dep: "10:05",
        expArr: "10:07",
        expDep: "10:12",
        delay: 7,
        pf: "2",
        state: "upcoming",
      },
    ],
    ...extra,
  },
});

beforeEach(() => {
  lookup.mockReset();
  localStorage.clear();
  window.history.replaceState({ __TSR_index: 0 }, "");
});
afterEach(() => {
  window.history.replaceState(null, "");
});

describe("pageHow", () => {
  it("is open for the first page of a tab, tap after a link on the site", () => {
    window.history.replaceState({ __TSR_index: 0 }, "");
    expect(pageHow()).toBe("open");
    window.history.replaceState({ __TSR_index: 3 }, "");
    expect(pageHow()).toBe("tap");
    window.history.replaceState(null, "");
    expect(pageHow()).toBe("open");
  });
});

describe("Station board opened on a link", () => {
  it("asks as an opened page, and as a tap when reached from the site", async () => {
    lookup.mockResolvedValue(board());
    const { unmount } = render(<StationTool initialCode="BZA" />);
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith({ kind: "station", code: "BZA" }, "", "open"),
    );
    unmount();
    lookup.mockClear();
    window.history.replaceState({ __TSR_index: 2 }, "");
    render(<StationTool initialCode="BZA" />);
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith({ kind: "station", code: "BZA" }, "", "tap"),
    );
  });

  it("past the opened pages' share: a button that asks with a tap", async () => {
    lookup.mockResolvedValueOnce({ error: "tap_needed" }).mockResolvedValueOnce(board());
    render(<StationTool initialCode="BZA" />);
    const button = await screen.findByRole("button", { name: /show the live board/i });
    expect(screen.getByText(/loads when you ask for it/i)).toBeInTheDocument();
    expect(screen.queryByText(/used up/i)).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() =>
      expect(lookup).toHaveBeenLastCalledWith({ kind: "station", code: "BZA" }, "", "tap"),
    );
    expect(await screen.findByText(/updated/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /show the live board/i })).not.toBeInTheDocument();
  });

  it("an older board is shown by its time, never as live", async () => {
    // 05:12 UTC is 10:42 in India.
    lookup.mockResolvedValue(board({ asOf: "2026-12-29T05:12:00.000Z", kept: true }));
    render(<StationTool initialCode="BZA" />);
    expect(await screen.findByText(/board from 10:42/i)).toBeInTheDocument();
    expect(screen.getByText(/not live: refresh for the latest/i)).toBeInTheDocument();
    expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();
    // Refresh is a tap.
    lookup.mockResolvedValue(board({ asOf: new Date().toISOString(), kept: false }));
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    await waitFor(() =>
      expect(lookup).toHaveBeenLastCalledWith({ kind: "station", code: "BZA" }, "", "tap"),
    );
    expect(await screen.findByText(/updated/i)).toBeInTheDocument();
  });

  it("an older board given because today's live boards are used up says so, not Refresh", async () => {
    lookup.mockResolvedValue(board({ asOf: "2026-12-29T05:12:00.000Z", kept: true, limit: "day" }));
    render(<StationTool initialCode="BZA" />);
    expect(await screen.findByText(/board from 10:42/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        /not live: the website's live boards for today are used up\. the railbuzz app has them live\./i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/refresh for the latest/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();
    // Refresh stays: a newer board the app fetched since is still given.
    expect(screen.getByRole("button", { name: /refresh/i })).toBeInTheDocument();
  });

  it("an older board given while the website's boards are paused for the month says so", async () => {
    lookup.mockResolvedValue(
      board({ asOf: "2026-12-29T05:12:00.000Z", kept: true, limit: "month" }),
    );
    render(<StationTool initialCode="BZA" />);
    expect(await screen.findByText(/board from 10:42/i)).toBeInTheDocument();
    expect(
      screen.getByText(/not live: the website's live boards are paused for now/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/refresh for the latest/i)).not.toBeInTheDocument();
  });

  it("a limit word on a live board changes nothing: updated, as before", async () => {
    lookup.mockResolvedValue(board({ asOf: new Date().toISOString(), kept: false, limit: "day" }));
    render(<StationTool initialCode="BZA" />);
    expect(await screen.findByText(/updated/i)).toBeInTheDocument();
    expect(screen.queryByText(/not live/i)).not.toBeInTheDocument();
  });

  it("paused for the month with no board kept: a sentence that points to the app", async () => {
    lookup.mockResolvedValue({ error: "month_limit" });
    render(<StationTool initialCode="BZA" />);
    expect(
      await screen.findByText(
        /the website's station boards are paused for now\. the railbuzz app still has them\./i,
      ),
    ).toBeInTheDocument();
  });
});

describe("Trains between stations opened on a link", () => {
  it("asks as an opened page; past the share, a button that taps", async () => {
    lookup.mockResolvedValueOnce({ error: "tap_needed" }).mockResolvedValueOnce({
      result: {
        from: { code: "SC", name: "Secunderabad" },
        to: { code: "BZA", name: "Vijayawada" },
        trains: [],
      },
    });
    render(<BetweenTool initialFrom="SC" initialTo="BZA" />);
    await waitFor(() =>
      expect(lookup).toHaveBeenCalledWith(
        { kind: "between", from: "SC", to: "BZA", nearby: true },
        "",
        "open",
      ),
    );
    fireEvent.click(await screen.findByRole("button", { name: /show trains/i }));
    await waitFor(() =>
      expect(lookup).toHaveBeenLastCalledWith(
        { kind: "between", from: "SC", to: "BZA", nearby: true },
        "",
        "tap",
      ),
    );
  });
});
