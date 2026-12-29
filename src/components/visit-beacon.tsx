import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { RAIL_API } from "@/lib/rail-api";

// Visit counts for the RailBuzz dashboard (admin app's /api/public/visit,
// migrations 084 and 130): one beacon per page shown, one when the page is
// used, and one per tap on a Google Play button with the button's name (the
// utm_medium playLink() gives it). Sent with sendBeacon as text/plain: no
// cookie, nothing stored in the browser, nothing read back. What is sent:
// the page, the referring site, a utm_source, the screen's width, whether
// the page was used (a tap, a key, or ten seconds on screen), and four yes-or-no
// signs a browser gives about itself (below). The privacy page says so
// ("Website visit counts").
//
// Crawlers and automated browsers send them too, since 130: the dashboard
// counts their pages apart, by name, and checks a crawler's name against its
// operator's addresses; they are never counted as visitors.

const VISIT_API = RAIL_API.replace(/\/rail$/, "/visit");

/** The beacon's version: 2 sends "engaged" and the signs. */
const BEACON = 2;

/** How long a page stays on screen before it counts as used without a tap. */
const ENGAGED_MS = 10_000;

/**
 * The browser's signs about itself, as bits (admin lib/public-visit.ts PAGE):
 * 1 it says a program drives it (navigator.webdriver); 8 it has no
 * languages; 16 its window has no size; 32 the page is hidden. None names
 * anyone; one alone never makes a visit automated.
 */
export function signs(): number {
  let h = 0;
  try {
    if (navigator.webdriver === true) h |= 1;
    if (!navigator.languages || navigator.languages.length === 0) h |= 8;
    if (window.innerWidth === 0 || window.innerHeight === 0 || window.outerWidth === 0) h |= 16;
    if (document.visibilityState === "hidden") h |= 32;
  } catch {
    // A sign that cannot be read is not given.
  }
  return h;
}

function send(body: Record<string, unknown>) {
  try {
    const data = JSON.stringify({ ...body, x: BEACON, h: signs() });
    if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(VISIT_API, data)) return;
    void fetch(VISIT_API, {
      method: "POST",
      body: data,
      keepalive: true,
      headers: { "Content-Type": "text/plain" },
    }).catch(() => {});
  } catch {
    // Counting is never worth an error on the page.
  }
}

/** The Play button's name from its link, "home_hero"; "other" when it has none. */
export function playButtonOf(href: string): string {
  try {
    const referrer = new URL(href).searchParams.get("referrer") ?? "";
    const medium = new URLSearchParams(referrer).get("utm_medium") ?? "";
    return medium.replace(/[^a-z0-9_]/g, "").slice(0, 60) || "other";
  } catch {
    return "other";
  }
}

/** Runs [then] once the page is really shown: a page the browser prerenders (and may never show) waits. */
function whenShown(then: () => void): () => void {
  const d = document as Document & { prerendering?: boolean };
  if (!d.prerendering) {
    then();
    return () => undefined;
  }
  const go = () => then();
  d.addEventListener("prerenderingchange", go, { once: true });
  return () => d.removeEventListener("prerenderingchange", go);
}

/**
 * Calls [onUsed] once: at the first tap, key or wheel on the page, or once it
 * has been on screen ENGAGED_MS in all (time hidden does not count). Not on
 * scroll: the router scrolls a page itself.
 */
export function watchUse(onUsed: () => void, ms = ENGAGED_MS): () => void {
  let done = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let shownSince = 0;
  let left = ms;
  const events = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
  const stop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const e of events) window.removeEventListener(e, used, true);
    document.removeEventListener("visibilitychange", onVisibility);
  };
  const used = () => {
    if (done) return;
    done = true;
    stop();
    onUsed();
  };
  const start = () => {
    if (done || timer !== null || document.visibilityState !== "visible") return;
    shownSince = Date.now();
    timer = setTimeout(used, left);
  };
  const pause = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    left = Math.max(0, left - (Date.now() - shownSince));
  };
  const onVisibility = () => (document.visibilityState === "visible" ? start() : pause());
  for (const e of events) window.addEventListener(e, used, { capture: true, passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  start();
  return () => {
    done = true;
    stop();
  };
}

export function VisitBeacon() {
  const path = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    let stopWatching: () => void = () => undefined;
    const stopWaiting = whenShown(() => {
      const utm = new URLSearchParams(window.location.search).get("utm_source");
      // The referrer only for its site (the server keeps no more): cut short, so a long one cannot push the beacon past its 512 bytes.
      send({
        k: "view",
        p: path,
        r: document.referrer.slice(0, 200),
        ...(utm ? { s: utm } : {}),
        w: window.screen.width,
      });
      stopWatching = watchUse(() => send({ k: "engaged", p: path, w: window.screen.width }));
    });
    return () => {
      stopWaiting();
      stopWatching();
    };
  }, [path]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.(
        "a[href]",
      ) as HTMLAnchorElement | null;
      if (!link || !link.href.startsWith("https://play.google.com/")) return;
      send({
        k: "play",
        p: window.location.pathname,
        l: playButtonOf(link.href),
        w: window.screen.width,
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}
