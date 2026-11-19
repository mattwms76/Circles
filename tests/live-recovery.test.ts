import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createA26LiveMediaState,
  isA26LiveParticipantReady,
  transitionA26LiveMediaState,
} from "../lib/live-media-state";
import { shouldPreserveLiveParticipantReadiness } from "../lib/live-media-recovery";
import { terminateLiveTransportForError } from "../components/live-media-terminal";
import { liveServerSource } from "./helpers/live-source";

const webAdapterSource = readFileSync(
  new URL("../components/live-media.web.tsx", import.meta.url),
  "utf8",
);
const nativeAdapterSource = readFileSync(
  new URL("../components/live-media.native.tsx", import.meta.url),
  "utf8",
);
const liveRouterSource = liveServerSource();

function viewerRestartSource(source: string): string {
  const start = source.indexOf("const restartViewer = async");
  const end = source.indexOf("const handleSignal", start);
  if (start < 0 || end < 0) {
    throw new Error("Expected viewer restart implementation was not found.");
  }
  return source.slice(start, end);
}

function handlerSource(startMarker: string, endMarker: string): string {
  const start = liveRouterSource.indexOf(startMarker);
  const end = liveRouterSource.indexOf(endMarker, start);
  if (start < 0 || end < 0) {
    throw new Error(`Expected live handler ${startMarker} was not found.`);
  }
  return liveRouterSource.slice(start, end);
}

describe("PARITY27-LIVE generation and recoverable signaling", () => {
  it("admits a replacement viewer generation before accepting its first ready track", () => {
    let state = transitionA26LiveMediaState(createA26LiveMediaState(), {
      phase: "admitted",
      generation: 7,
    });
    state = transitionA26LiveMediaState(state, {
      phase: "ready",
      generation: 7,
    });
    state = transitionA26LiveMediaState(state, {
      phase: "joining",
      generation: 7,
    });
    state = transitionA26LiveMediaState(state, {
      phase: "admitted",
      generation: 8,
    });

    expect(
      transitionA26LiveMediaState(state, {
        phase: "ready",
        generation: 7,
      }),
    ).toBe(state);

    state = transitionA26LiveMediaState(state, {
      phase: "ready",
      generation: 8,
    });
    expect(state).toEqual({ phase: "ready", generation: 8, error: null });
    expect(isA26LiveParticipantReady(state)).toBe(true);

    for (const source of [webAdapterSource, nativeAdapterSource]) {
      const restart = viewerRestartSource(source);
      expect(
        restart.indexOf("generation = session.generation;"),
      ).toBeGreaterThan(-1);
      expect(restart.indexOf('emitMediaPhase("admitted");')).toBeGreaterThan(
        restart.indexOf("generation = session.generation;"),
      );
      expect(restart.indexOf('emitMediaPhase("admitted");')).toBeLessThan(
        restart.indexOf("await applyRelayCredentials(session.ice, false);"),
      );
    }
  });

  it("keeps an established participant ready for recoverable signaling warnings but keeps explicit denial terminal", () => {
    expect(
      shouldPreserveLiveParticipantReadiness({
        host: false,
        hostMediaReady: false,
        viewerMediaReady: true,
      }),
    ).toBe(true);
    expect(
      shouldPreserveLiveParticipantReadiness({
        host: false,
        hostMediaReady: false,
        viewerMediaReady: false,
      }),
    ).toBe(false);
    expect(
      shouldPreserveLiveParticipantReadiness({
        host: true,
        hostMediaReady: true,
        viewerMediaReady: false,
      }),
    ).toBe(true);

    for (const source of [webAdapterSource, nativeAdapterSource]) {
      expect(source).toContain("shouldPreserveLiveParticipantReadiness");
      expect(source).toContain(
        "if (terminateLiveTransportForError(error, terminate)) return;",
      );
    }

    let terminalMessage: string | null = null;
    expect(
      terminateLiveTransportForError(
        { data: { code: "FORBIDDEN" } },
        (state) => {
          terminalMessage = state.message;
        },
      ),
    ).toBe(true);
    expect(terminalMessage).toBe(
      "Your access to this live moment has been revoked.",
    );
  });
});

describe("PARITY27-LIVE parent-circle admission boundary", () => {
  it("locks the parent circle and rereads role before live lease or stream work", () => {
    const accessHelper = handlerSource(
      "async function lockLiveCircleAccess",
      "function assertCurrentLiveHostRole",
    );
    expect(accessHelper).toContain(".from(circles)");
    expect(accessHelper).toContain('.for("update")');
    expect(accessHelper).toContain(".from(memberships)");

    const create = handlerSource(
      "export async function handleLiveCreate(",
      "export async function handleLiveEnd(",
    );
    expect(create.indexOf("lockLiveCircleAccess")).toBeLessThan(
      create.indexOf("lockActiveHostLease"),
    );

    for (const [start, end] of [
      [
        "async function endHostStreamAtomically",
        "async function renewHostLeaseAtomically",
      ],
      [
        "async function renewHostLeaseAtomically",
        "async function getActiveViewerGenerationInTransaction",
      ],
    ] as const) {
      const helper = handlerSource(start, end);
      expect(helper.indexOf("lockLiveCircleAccess")).toBeLessThan(
        helper.indexOf("lockActiveHostLease"),
      );
    }

    for (const [start, end] of [
      [
        "export async function handleLiveHeartbeat(",
        "export async function handleLiveJoin(",
      ],
      [
        "export async function handleLiveJoin(",
        "export async function handleLiveRelay(",
      ],
      [
        "export async function handleLiveRelay(",
        "export async function handleLiveLeave(",
      ],
      [
        "export async function handleLiveLeave(",
        "export async function handleLiveSignals(",
      ],
      [
        "export async function handleLiveSignals(",
        "export async function handleLiveSignal(",
      ],
      [
        "export async function handleLiveChat(",
        "export async function handleLiveSendChat(",
      ],
      [
        "export async function handleLiveSendChat(",
        "export async function handleLiveReact(",
      ],
    ] as const) {
      const handler = handlerSource(start, end);
      expect(handler.indexOf("lockLiveCircleAccess")).toBeGreaterThan(-1);
      expect(handler.indexOf("lockLiveCircleAccess")).toBeLessThan(
        handler.indexOf("lockLiveStream"),
      );
      expect(handler).toContain("assertLockedLiveStreamCircle");
    }

    const signal = handlerSource(
      "export async function handleLiveSignal(",
      "export async function handleLiveChat(",
    );
    expect(signal).toContain("const senderCircleAccess");
    expect(signal).toContain("const recipientCircleAccess");
    expect(signal.indexOf("lockLiveCircleAccess")).toBeLessThan(
      signal.indexOf("lockLiveStream"),
    );
  });
});
