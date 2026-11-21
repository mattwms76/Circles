import { describe, expect, it } from "vitest";
import { canonicalManagedStorageKey } from "../server/voiceTranscription";

// Moved out of tests/runtime-security.test.ts together with server/_core/voiceTranscription.ts.
describe("canonicalManagedStorageKey (archived)", () => {
  it("accepts canonical managed-storage paths but rejects URL, traversal, and malformed input", () => {
    expect(canonicalManagedStorageKey("/manus-storage/audio/abc.webm")).toBe(
      "audio/abc.webm",
    );
    expect(canonicalManagedStorageKey("audio/abc.webm")).toBe("audio/abc.webm");
    for (const value of [
      "https://127.0.0.1/private.wav",
      "/manus-storage/../private.wav",
      "audio//double-slash.wav",
      "audio/file.wav?query=1",
    ]) {
      expect(canonicalManagedStorageKey(value)).toBeNull();
    }
  });
});
