import { afterEach, describe, expect, it, vi } from "vitest";

import { errorText, lookup } from "@/lib/rail-api";

afterEach(() => vi.unstubAllGlobals());

describe("lookup", () => {
  it("says how it was asked; a tap unless told", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ error: "tap_needed" }), { status: 429 });
    });
    expect(await lookup({ kind: "station", code: "BZA" }, "", "open")).toEqual({
      error: "tap_needed",
    });
    await lookup({ kind: "pnr", pnr: "1234567890" });
    expect(bodies).toEqual([
      { kind: "station", code: "BZA", website: "", how: "open" },
      { kind: "pnr", pnr: "1234567890", website: "", how: "tap" },
    ]);
  });

  it("the longest body it sends stays well inside the route's 256 bytes", () => {
    const body = JSON.stringify({
      kind: "between",
      from: "ABCDEFGH",
      to: "HGFEDCBA",
      nearby: true,
      website: "",
      how: "open",
    });
    expect(body.length).toBeLessThan(120);
  });

  it("has a sentence for tap_needed", () => {
    expect(errorText("tap_needed", "station boards")).toMatch(/tap the button/);
  });

  it("has a sentence for month_limit that does not say today, and points to the app", () => {
    const text = errorText("month_limit", "station boards");
    expect(text).toBe(
      "The website's station boards are paused for now. The RailBuzz app still has them.",
    );
    expect(text).not.toMatch(/today/);
  });
});
