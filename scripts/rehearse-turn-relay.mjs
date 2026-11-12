#!/usr/bin/env node
/** Opt-in disposable localhost coturn; no service enablement, no external credentials. */
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { once } from "node:events";
import { verifyCredential, TurnProbeError } from "./verify-turn-relay.mjs";
import { require as tsRequire } from "tsx/cjs/api";
const safeEnv = () => ({
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  LANG: "C.UTF-8",
  NODE_ENV: "test",
});
async function freePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  assert(![3000, 8081].includes(port));
  return port;
}
async function probe() {
  const {
    createTurnIceConfiguration,
    loadTurnConfiguration,
    TURN_CREDENTIAL_TTL_SECONDS,
  } = tsRequire("../server/turn-config.ts", import.meta.url);
  const configuration = loadTurnConfiguration(process.env);
  const accepted = createTurnIceConfiguration(42, configuration);
  assert.equal(TURN_CREDENTIAL_TTL_SECONDS, 600);
  assert.equal(accepted.iceServers[0].username.split(":")[1], "user-42");
  const wrong = createTurnIceConfiguration(42, {
    ...configuration,
    sharedSecret: randomBytes(32).toString("hex"),
  });
  const expired = createTurnIceConfiguration(
    42,
    configuration,
    Date.now() - 1200_000,
  );
  let cases = 0;
  for (const url of configuration.urls) {
    const result = await verifyCredential(url, accepted.iceServers[0], {
      checkPrivatePeer: true,
    });
    assert(result.relayPort >= 49160 && result.relayPort <= 49259);
    cases += 2; // Allocate plus actual CreatePermission rejection.
    for (const candidate of [wrong, expired]) {
      await assert.rejects(
        () => verifyCredential(url, candidate.iceServers[0]),
        (error) =>
          error instanceof TurnProbeError &&
          error.message === "AuthenticationRejected",
      );
      cases += 1;
    }
  }
  // Run the actual CLI separately, including TURN_URLS verifier alias.
  const environment = {
    ...safeEnv(),
    TURN_URLS: process.env.TURN_SERVER_URLS,
    TURN_SHARED_SECRET: process.env.TURN_SHARED_SECRET,
    NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
  };
  const output = execFileSync(
    process.execPath,
    ["scripts/verify-turn-relay.mjs"],
    { env: environment, encoding: "utf8", timeout: 30000 },
  );
  const rows = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, 3);
  assert(rows.every((row) => row.allocate === "PASS"));
  console.log(
    JSON.stringify({
      suite: "coturn-local",
      passed: true,
      cases: cases + rows.length,
      transports: ["udp", "tcp", "tls"],
      app_minter: true,
      wrong_secret_rejected: true,
      expired_rejected: true,
      private_peer_denied: true,
      verifier_cli: true,
      tls_certificate_verified: true,
    }),
  );
}
async function rehearse() {
  let root;
  let child;
  try {
    root = await mkdtemp(join(tmpdir(), "circles-coturn-local-"));
    const secret = randomBytes(48).toString("hex");
    const port = await freePort();
    let tlsPort = await freePort();
    while (tlsPort === port) tlsPort = await freePort();
    const cert = join(root, "cert.pem");
    const key = join(root, "key.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=127.0.0.1",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { env: safeEnv(), stdio: "ignore", timeout: 30000 },
    );
    const template = await readFile("operations/relay/turnserver.conf", "utf8");
    const rendered = template
      .replaceAll("__PUBLIC_IPV4__", "127.0.0.1")
      .replaceAll("__TURN_DNS_NAME__", "local.synthetic.invalid")
      .replaceAll("__TURN_SHARED_SECRET__", secret)
      .replace("listening-port=3478", `listening-port=${port}`)
      .replace("tls-listening-port=5349", `tls-listening-port=${tlsPort}`)
      .replace("/etc/coturn/tls/fullchain.pem", cert)
      .replace("/etc/coturn/tls/privkey.pem", key)
      .replace("/run/coturn/turnserver.pid", join(root, "turnserver.pid"));
    const config = join(root, "turnserver.conf");
    await writeFile(config, rendered, { mode: 0o600 });
    child = spawn("turnserver", ["-c", config], {
      env: safeEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let startup = "";
    const collect = (bytes) => {
      startup = (startup + String(bytes)).slice(-10000);
    };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    child.on("error", () => {});
    await new Promise((resolve) => setTimeout(resolve, 1200));
    assert(child.pid && child.exitCode === null, "Owned coturn did not start");
    assert(
      !/Bad configuration|unknown option|cannot find certificate|cannot find private key/i.test(
        startup,
      ),
      "Template configuration rejected",
    );
    const environment = {
      ...safeEnv(),
      CIRCLES_TURN_LOCAL_REHEARSAL: "1",
      TURN_SERVER_URLS: `turn:127.0.0.1:${port}?transport=udp,turn:127.0.0.1:${port}?transport=tcp,turns:127.0.0.1:${tlsPort}?transport=tcp`,
      TURN_SHARED_SECRET: secret,
      NODE_EXTRA_CA_CERTS: cert,
    };
    const worker = spawn(
      process.execPath,
      ["scripts/rehearse-turn-relay.mjs", "--probe"],
      { env: environment, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    worker.stdout.on("data", (bytes) => {
      output += String(bytes);
    });
    worker.stderr.on("data", (bytes) => {
      const category = String(bytes).match(
        /FAIL: disposable coturn rehearsal \[([A-Za-z]+)\]/,
      )?.[1];
      if (category) console.error(`Local probe category: ${category}`);
    });
    const timer = setTimeout(() => worker.kill("SIGKILL"), 90000);
    const [code] = await once(worker, "exit");
    clearTimeout(timer);
    assert.equal(code, 0, "Local credential/transport probe failed");
    process.stdout.write(output);
  } finally {
    if (child?.pid && child.exitCode === null) {
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await once(child, "exit");
      clearTimeout(timer);
    }
    if (root) await rm(root, { recursive: true, force: true });
    console.log(
      JSON.stringify({
        cleanup: "owned-coturn-stopped-and-temp-secrets-removed",
      }),
    );
  }
}
if (process.env.CIRCLES_TURN_LOCAL_REHEARSAL !== "1") {
  console.log(
    "SKIP: set CIRCLES_TURN_LOCAL_REHEARSAL=1 for disposable localhost coturn rehearsal",
  );
} else {
  try {
    if (process.argv.includes("--probe")) await probe();
    else await rehearse();
  } catch (error) {
    const category =
      error instanceof TurnProbeError
        ? error.message
        : error?.name === "AssertionError"
          ? "AssertionFailed"
          : "FixtureFailed";
    console.error(
      `FAIL: disposable coturn rehearsal [${category}]; no credentials logged`,
    );
    process.exitCode = 1;
  }
}
