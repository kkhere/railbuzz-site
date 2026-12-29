import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useRouterState: () => "/station-departures/",
}));

const { VisitBeacon, signs, watchUse } = await import("@/components/visit-beacon");

const sent: Record<string, unknown>[] = [];

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  sent.length = 0;
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: (_url: string, data: string) => {
      sent.push(JSON.parse(data) as Record<string, unknown>);
      return true;
    },
  });
  setVisibility("visible");
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, "webdriver", { configurable: true, get: () => false });
});

describe("watchUse", () => {
  it("counts the first tap, once", () => {
    const used = vi.fn();
    const stop = watchUse(used);
    window.dispatchEvent(new Event("pointerdown"));
    window.dispatchEvent(new Event("keydown"));
    expect(used).toHaveBeenCalledTimes(1);
    stop();
  });

  it("counts ten seconds on screen; time hidden does not count", () => {
    vi.useFakeTimers();
    const used = vi.fn();
    const stop = watchUse(used);
    vi.advanceTimersByTime(6_000);
    setVisibility("hidden");
    vi.advanceTimersByTime(60_000);
    expect(used).not.toHaveBeenCalled();
    setVisibility("visible");
    vi.advanceTimersByTime(3_900);
    expect(used).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(used).toHaveBeenCalledTimes(1);
    stop();
  });

  it("is not set off by a scroll, which the router makes itself", () => {
    const used = vi.fn();
    const stop = watchUse(used);
    window.dispatchEvent(new Event("scroll"));
    expect(used).not.toHaveBeenCalled();
    stop();
  });
});

describe("signs", () => {
  it("says when a program drives the browser, and when the page is hidden", () => {
    expect(signs() & 1).toBe(0);
    Object.defineProperty(navigator, "webdriver", { configurable: true, get: () => true });
    expect(signs() & 1).toBe(1);
    setVisibility("hidden");
    expect(signs() & 32).toBe(32);
  });
});

describe("VisitBeacon", () => {
  it("sends the view, then engaged once the page is used, with the new beacon's fields", () => {
    const { unmount } = render(<VisitBeacon />);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ k: "view", p: "/station-departures/", x: 2, h: 0 });
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(sent.map((s) => s["k"])).toEqual(["view", "engaged"]);
    unmount();
  });

  it("sends for a crawler too (the dashboard counts it apart, by name)", () => {
    Object.defineProperty(navigator, "webdriver", { configurable: true, get: () => true });
    const { unmount } = render(<VisitBeacon />);
    expect(sent[0]).toMatchObject({ k: "view", h: 1 });
    unmount();
  });

  it("a page the browser only prerenders sends nothing until it is shown", () => {
    Object.defineProperty(document, "prerendering", { configurable: true, get: () => true });
    const { unmount } = render(<VisitBeacon />);
    expect(sent).toHaveLength(0);
    Object.defineProperty(document, "prerendering", { configurable: true, get: () => false });
    act(() => {
      document.dispatchEvent(new Event("prerenderingchange"));
    });
    expect(sent.map((s) => s["k"])).toEqual(["view"]);
    unmount();
  });
});
