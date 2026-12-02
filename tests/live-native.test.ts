import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  serializeLiveSessionDescription,
  withLiveOfferEpoch,
} from "../lib/live-ice";
import { signalPayloadIsValid } from "../server/live-router";

const nativeSource = readFileSync(
  new URL("../components/live-media.native.tsx", import.meta.url),
  "utf8",
);
const sourceFile = ts.createSourceFile(
  "live-media.native.tsx",
  nativeSource,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let guardSource = "";
sourceFile.forEachChild((node) => {
  if (ts.isFunctionDeclaration(node) && node.name?.text === "isNativeWebRTC") {
    guardSource = node.getText(sourceFile);
  }
});
if (!guardSource) throw new Error("Native module guard was not found.");
const guard = vm.runInNewContext(
  ts.transpileModule(`${guardSource}\nisNativeWebRTC;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText,
) as (value: unknown) => boolean;

const require = createRequire(import.meta.url);
const nativePackageRoot = new URL(
  "../node_modules/@livekit/react-native-webrtc/",
  import.meta.url,
);
const Description = require(
  new URL("lib/commonjs/RTCSessionDescription.js", nativePackageRoot).pathname,
).default as new (input: { type: "offer" | "answer"; sdp: string }) => object;
const validModule = {
  RTCPeerConnection: function Peer() {},
  RTCIceCandidate: function Candidate() {},
  RTCSessionDescription: function Description() {},
  RTCView: "RTCVideoView",
  mediaDevices: { getUserMedia: async () => ({}) },
};

describe("LIVE-01 pinned native host-component export", () => {
  it("accepts the pinned RTCVideoView representation and callable component contract", () => {
    expect(
      JSON.parse(
        readFileSync(new URL("package.json", nativePackageRoot), "utf8"),
      ).version,
    ).toBe("150.2.0");
    expect(
      JSON.parse(
        readFileSync(
          new URL("../node_modules/react-native/package.json", import.meta.url),
          "utf8",
        ),
      ).version,
    ).toBe("0.88.1");
    expect(
      readFileSync(new URL("src/RTCView.ts", nativePackageRoot), "utf8"),
    ).toContain(
      "requireNativeComponent<RTCVideoViewProps>('LKRNRTCVideoView')",
    );
    expect(guard(validModule)).toBe(true);
    expect(guard({ ...validModule, RTCView: "LKRNRTCVideoView" })).toBe(true);
    expect(
      guard({ ...validModule, RTCView: function LinkedHostComponent() {} }),
    ).toBe(true);
  });

  it("rejects missing APIs, arbitrary strings, and non-renderable view objects", () => {
    for (const value of [null, undefined, false, 1, "RTCVideoView", {}]) {
      expect(guard(value)).toBe(false);
    }
    for (const RTCView of [
      null,
      undefined,
      "",
      "arbitraryView",
      {},
      [],
      17,
      true,
    ]) {
      expect(guard({ ...validModule, RTCView })).toBe(false);
    }
    for (const key of [
      "RTCPeerConnection",
      "RTCIceCandidate",
      "RTCSessionDescription",
      "mediaDevices",
    ]) {
      expect(guard({ ...validModule, [key]: null })).toBe(false);
    }
    expect(
      guard({ ...validModule, mediaDevices: { getUserMedia: true } }),
    ).toBe(false);
  });

  it("retains the Expo Go return before dynamic loading and host-component rendering", () => {
    expect(nativeSource).toContain('Constants.appOwnership === "expo"');
    expect(nativeSource).toContain(
      'Constants.executionEnvironment === "storeClient"',
    );
    const expoGuard = nativeSource.indexOf("if (expoGoMessage)");
    const nativeImport = nativeSource.indexOf(
      'await import("@livekit/react-native-webrtc")',
    );
    expect(expoGuard).toBeGreaterThan(-1);
    expect(nativeSource.indexOf("return;", expoGuard)).toBeLessThan(
      nativeImport,
    );
    expect(nativeSource).toContain("<RTCView");
  });
});

describe("LIVE-02 public SDP wire serialization", () => {
  it.each(["offer", "answer"] as const)(
    "serializes pinned class %s getters for initial and restart epochs",
    (type) => {
      const description = new Description({
        type,
        sdp: "v=0\r\nsynthetic-sdp",
      });
      expect(Object.keys(description)).toEqual(["_sdp", "_type"]);
      for (const epoch of [1, 2, 12]) {
        const payload = JSON.stringify(
          withLiveOfferEpoch(
            serializeLiveSessionDescription(description),
            epoch,
          ),
        );
        expect(JSON.parse(payload)).toEqual({
          type,
          sdp: "v=0\r\nsynthetic-sdp",
          liveOfferEpoch: epoch,
        });
        expect(signalPayloadIsValid(type, payload)).toBe(true);
        expect(payload).not.toContain("_sdp");
        expect(payload).not.toContain("_type");
      }
      expect(
        signalPayloadIsValid(
          type,
          JSON.stringify(serializeLiveSessionDescription(description)),
        ),
      ).toBe(true);
    },
  );

  it("reads getter-backed browser-shaped fields without invoking arbitrary toJSON or copying private data", () => {
    let calls = 0;
    const description = Object.create({
      get type() {
        return "offer";
      },
      get sdp() {
        return "synthetic-sdp";
      },
      toJSON() {
        calls++;
        return { type: "answer", sdp: "untrusted" };
      },
    });
    description.privateState = "must-not-leak";
    expect(serializeLiveSessionDescription(description)).toEqual({
      type: "offer",
      sdp: "synthetic-sdp",
    });
    expect(calls).toBe(0);
    expect(description.privateState).toBe("must-not-leak");
  });

  it("rejects invalid public descriptions rather than transmitting private or malformed fields", () => {
    for (const description of [
      null,
      [],
      "sdp",
      {},
      { _type: "offer", _sdp: "private" },
      { type: "rollback", sdp: "x" },
      { type: "offer", sdp: null },
      { type: "answer", sdp: "" },
    ]) {
      expect(() => serializeLiveSessionDescription(description)).toThrow(
        "Invalid session description",
      );
    }
  });

  it("does not change the separate ICE envelope contract and wires all native/web SDP callers to normalization", () => {
    expect(withLiveOfferEpoch({ candidate: "ice", sdpMid: "0" }, 3)).toEqual({
      candidate: "ice",
      sdpMid: "0",
      liveOfferEpoch: 3,
    });
    // Both transports now route SDP through the one shared session module, so
    // every caller is normalized in a single place: the host offer plus the two
    // tagged/untagged answer branches.
    const sessionSource = readFileSync(
      new URL("../components/live-media-session.ts", import.meta.url),
      "utf8",
    );
    expect(
      sessionSource.match(
        /serializeLiveSessionDescription\(\s*peer\.connection\.localDescription\s*,?\s*\)/g,
      ),
    ).toHaveLength(3);
  });
});
