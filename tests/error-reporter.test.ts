import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentClientErrors,
  getRecentClientErrors,
  reportClientError,
  setClientErrorReporter,
} from "../lib/error-reporter";
import { logError, setServerErrorReporter } from "../server/log";

describe("pluggable client and server error reporters", () => {
  beforeEach(() => {
    clearRecentClientErrors();
    setClientErrorReporter(null);
    setServerErrorReporter(null);
  });

  it("records sanitized client error breadcrumbs and forwards to an installed reporter", () => {
    const sink = vi.fn();
    setClientErrorReporter(sink);

    const err = new TypeError("sensitive user token abc123");
    const report = reportClientError(err, {
      boundary: "app-shell",
      fatal: false,
    });

    expect(report).toMatchObject({
      errorName: "TypeError",
      boundary: "app-shell",
      fatal: false,
    });
    expect(JSON.stringify(report)).not.toContain("abc123");
    expect(getRecentClientErrors()).toHaveLength(1);
    expect(sink).toHaveBeenCalledWith(report, err);
  });

  it("forwards structured server error events to an installed server error reporter", () => {
    const serverSink = vi.fn();
    setServerErrorReporter(serverSink);
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    logError("auth.provider_failed", { status: 502 });
    expect(serverSink).toHaveBeenCalledWith("auth.provider_failed", {
      status: 502,
    });
    spy.mockRestore();
  });
});
