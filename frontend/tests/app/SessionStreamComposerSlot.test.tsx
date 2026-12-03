/**
 * Fast feature 020 (config-bar-above-composer), DoD-10 — `SessionStream`'s host-supplied slot
 * above the composer, on its own (DEC-F020-2, DEC-F020-5).
 *
 * Expected behaviour comes from the plan's Interface intent and DoD-10 only: given slot content
 * (`aboveComposer`), a ready stream renders it exactly once, after the "Entry kind" switch and
 * before the "Composer" text area; with no slot content nothing extra is rendered and the
 * composer still follows the switch; while the stream's read is pending, or after it failed
 * ("Could not load the stream"), the slot content is not rendered. The stream never inspects the
 * content, so the slot here is an arbitrary marker element.
 *
 * Stubs key on the exact method + pathname, as in SessionStream.test.tsx.
 */
import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionStream } from "../../src/app/SessionStream";
import { AppProviders } from "../../src/shared/AppProviders";

// A failed load must not reach the real notification helper (SessionStream.test.tsx's pattern).
const notifyFailureSpy = vi.hoisted(() => vi.fn<(error: unknown) => void>());
vi.mock("../../src/shared/notifyFailure", () => ({ notifyFailure: notifyFailureSpy }));

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

// ---------------------------------------------------------------- the spec's names
const KIND_GROUP = "Entry kind";
const COMPOSER = "Composer";
const LOAD_FAILED_TEXT = "Could not load the stream";
const SLOT_TEST_ID = "host-slot";
const SLOT_TEXT = "Host-supplied slot content";

const LOADER = ".mantine-Loader-root";

// ---------------------------------------------------------------- fixtures
const SESSION_ID = "7250000000000000077";
const ENTRIES_PATH = `/api/sessions/${SESSION_ID}/entries`;
const ZONE_PATH = `/api/sessions/${SESSION_ID}/zone`;

afterEach(() => {
  notifyFailureSpy.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------- harness
function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function envelope(code: string, status: number): Response {
  return jsonResponse({ error: { code, message: `refused: ${code}`, detail: {} } }, status);
}

function requestUrl(input: RequestInfo | URL): URL {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return new URL(raw, "http://localhost");
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  return (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
}

type Answer = Response | Promise<Response> | undefined;

/** Stubs fetch by exact method + pathname; anything unrouted answers a 500 envelope. */
function stubFetch(route: (method: string, pathname: string) => Answer): void {
  const impl: FetchFn = async (input, init) => {
    const answer = route(requestMethod(input, init), requestUrl(input).pathname);
    return answer ?? envelope("unexpected", 500);
  };
  vi.stubGlobal("fetch", vi.fn(impl));
}

/** The stream's two reads answer empty, so it reaches ready with an empty record and zone. */
function serveEmptyStream(): void {
  stubFetch((method, pathname) => {
    if (method === "GET" && pathname === ENTRIES_PATH) return jsonResponse({ entries: [] }, 200);
    if (method === "GET" && pathname === ZONE_PATH) return jsonResponse({ messages: [] }, 200);
    return undefined;
  });
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function flush(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
  }
}

/** An arbitrary host node: the stream must place it without knowing what it is. */
function slotContent(): ReactNode {
  return <div data-testid={SLOT_TEST_ID}>{SLOT_TEXT}</div>;
}

function renderStream(aboveComposer?: ReactNode): void {
  render(
    <AppProviders>
      {aboveComposer === undefined ? (
        <SessionStream sessionId={SESSION_ID} />
      ) : (
        <SessionStream sessionId={SESSION_ID} aboveComposer={aboveComposer} />
      )}
    </AppProviders>,
  );
}

// ---------------------------------------------------------------- queries
function composer(): HTMLElement {
  return screen.getByRole("textbox", { name: COMPOSER });
}

function kindSwitch(): HTMLElement {
  return screen.getByRole("radiogroup", { name: KIND_GROUP });
}

function slots(): HTMLElement[] {
  return screen.queryAllByTestId(SLOT_TEST_ID);
}

/** True when `first` precedes `second` in document order. */
function precedes(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

// ---------------------------------------------------------------------------
describe("fast 020 — SessionStream's slot above the composer (DEC-F020-2, DEC-F020-5)", () => {
  /** DoD-10: a ready stream renders the slot content once, after the kind switch, before the composer. */
  it("ready with slot content: rendered exactly once, after the kind switch and before the composer text area — DoD-10", async () => {
    serveEmptyStream();
    renderStream(slotContent());
    await flush();

    const textbox = composer();
    const theSwitch = kindSwitch();
    expect(slots()).toHaveLength(1);
    expect(screen.getAllByText(SLOT_TEXT)).toHaveLength(1);
    const slot = slots()[0];

    expect(precedes(theSwitch, slot)).toBe(true);
    expect(precedes(slot, textbox)).toBe(true);
    // The slot sits beside the composer, not around or inside it.
    expect(slot.contains(textbox)).toBe(false);
    expect(textbox.contains(slot)).toBe(false);
    expect(slot.contains(theSwitch)).toBe(false);
  });

  /** DoD-10: with no slot content nothing extra is rendered and the composer follows the kind switch. */
  it("ready with no slot content: nothing extra is rendered and the composer still follows the kind switch — DoD-10", async () => {
    serveEmptyStream();
    renderStream();
    await flush();

    const textbox = composer();
    expect(slots()).toEqual([]);
    expect(screen.queryByText(SLOT_TEXT)).toBeNull();
    expect(precedes(kindSwitch(), textbox)).toBe(true);
  });

  /** DoD-10: while the stream's read is pending the slot content is absent; it appears once ready. */
  it("while the stream's read is pending the slot content is not rendered; once ready it is, once — DoD-10", async () => {
    const entriesGate = deferred<Response>();
    // Only the entries read is held, so the stream stays in its loading state.
    stubFetch((method, pathname) => {
      if (method === "GET" && pathname === ENTRIES_PATH) return entriesGate.promise;
      if (method === "GET" && pathname === ZONE_PATH) return jsonResponse({ messages: [] }, 200);
      return undefined;
    });
    renderStream(slotContent());
    await flush();

    expect(document.querySelectorAll(LOADER).length).toBeGreaterThan(0);
    expect(slots()).toEqual([]);
    expect(screen.queryByText(SLOT_TEXT)).toBeNull();

    entriesGate.resolve(jsonResponse({ entries: [] }, 200));
    await flush();

    expect(composer()).toBeInTheDocument();
    expect(slots()).toHaveLength(1);
  });

  /** DoD-10: after the stream's read failed the slot content is not rendered. */
  it("after the stream's read failed the slot content is not rendered — DoD-10", async () => {
    stubFetch((method, pathname) => {
      if (method === "GET" && pathname === ENTRIES_PATH) return envelope("internal_error", 500);
      if (method === "GET" && pathname === ZONE_PATH) return jsonResponse({ messages: [] }, 200);
      return undefined;
    });
    renderStream(slotContent());
    await flush();

    expect(screen.getByText(LOAD_FAILED_TEXT)).toBeInTheDocument();
    expect(slots()).toEqual([]);
    expect(screen.queryByText(SLOT_TEXT)).toBeNull();
  });
});
