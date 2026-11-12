#!/usr/bin/env node
/** Real RFC5389/RFC5766 Allocate, not a STUN binding/candidate/socket probe.
 * Requires checkout dev dependencies (tsx), Node 22. Never logs credentials.
 * TURN_URLS is a verifier-only alias; the API uses TURN_SERVER_URLS.
 */
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { Buffer } from "node:buffer";
import { createSocket } from "node:dgram";
import { connect as tcpConnect, isIP } from "node:net";
import { connect as tlsConnect } from "node:tls";
import { require as tsRequire } from "tsx/cjs/api";
import { pathToFileURL } from "node:url";
const COOKIE = 0x2112a442;
const TIMEOUT_MS = 4000;
const MAX_FRAME = 16384;
export class TurnProbeError extends Error {
  constructor(category) {
    super(category);
    this.name = "TurnProbeError";
  }
}
function attribute(type, value) {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  const out = Buffer.alloc(4 + Math.ceil(bytes.length / 4) * 4);
  out.writeUInt16BE(type, 0);
  out.writeUInt16BE(bytes.length, 2);
  bytes.copy(out, 4);
  return out;
}
function message(type, attributes, key) {
  const transaction = randomBytes(12);
  const body = Buffer.concat(attributes);
  const header = Buffer.alloc(20);
  header.writeUInt16BE(type, 0);
  header.writeUInt16BE(body.length + (key ? 24 : 0), 2);
  header.writeUInt32BE(COOKIE, 4);
  transaction.copy(header, 8);
  const preceding = Buffer.concat([header, body]);
  return key
    ? Buffer.concat([
        preceding,
        attribute(0x0008, createHmac("sha1", key).update(preceding).digest()),
      ])
    : preceding;
}
function parseMessage(bytes, request) {
  if (
    bytes.length < 20 ||
    bytes.readUInt32BE(4) !== COOKIE ||
    bytes.readUInt16BE(2) + 20 !== bytes.length ||
    !bytes.subarray(8, 20).equals(request.subarray(8, 20))
  )
    throw new TurnProbeError("MalformedResponse");
  const attributes = new Map();
  for (let offset = 20; offset < bytes.length; ) {
    if (offset + 4 > bytes.length)
      throw new TurnProbeError("MalformedResponse");
    const type = bytes.readUInt16BE(offset);
    const length = bytes.readUInt16BE(offset + 2);
    if (offset + 4 + length > bytes.length)
      throw new TurnProbeError("MalformedResponse");
    attributes.set(type, {
      value: bytes.subarray(offset + 4, offset + 4 + length),
      offset,
    });
    offset += 4 + Math.ceil(length / 4) * 4;
    if (offset > bytes.length) throw new TurnProbeError("MalformedResponse");
  }
  return { type: bytes.readUInt16BE(0), attributes, bytes };
}
function errorCode(reply) {
  const value = reply.attributes.get(0x0009)?.value;
  return value && value.length >= 4 ? value[2] * 100 + value[3] : 0;
}
function assertIntegrity(reply, key) {
  const integrity = reply.attributes.get(0x0008);
  if (!integrity || integrity.value.length !== 20)
    throw new TurnProbeError("MissingResponseIntegrity");
  const preceding = Buffer.from(reply.bytes.subarray(0, integrity.offset));
  preceding.writeUInt16BE(integrity.offset + 24 - 20, 2);
  const expected = createHmac("sha1", key).update(preceding).digest();
  if (!timingSafeEqual(expected, integrity.value))
    throw new TurnProbeError("InvalidResponseIntegrity");
}
function endpoint(url) {
  const matched =
    /^(turn|turns):(\[[^\]]+\]|[^:/?#@]+):(\d{1,5})(?:\?transport=(udp|tcp))?$/.exec(
      url,
    );
  if (!matched) throw new TurnProbeError("InvalidRelayUrl");
  const secure = matched[1] === "turns";
  const host = matched[2].replace(/^\[|\]$/g, "");
  const port = Number(matched[3]);
  const transport = matched[4] ?? (secure ? "tcp" : "udp");
  if (port < 1 || port > 65535 || (secure && transport === "udp"))
    throw new TurnProbeError("UnsupportedRelayTransport");
  return { host, port, secure, transport };
}
async function openTransport(target) {
  const udp = target.transport === "udp";
  const socket = udp
    ? createSocket(isIP(target.host) === 6 ? "udp6" : "udp4")
    : target.secure
      ? tlsConnect({
          host: target.host,
          port: target.port,
          servername: isIP(target.host) ? undefined : target.host,
          minVersion: "TLSv1.2",
          rejectUnauthorized: true,
        })
      : tcpConnect({ host: target.host, port: target.port });
  // Keep an error listener even between requests. Never surface raw socket errors.
  let failed = false;
  socket.on("error", () => {
    failed = true;
  });
  const close = () => (udp ? socket.close() : socket.destroy());
  try {
    await new Promise((resolve, reject) => {
      const event = udp
        ? "connect"
        : target.secure
          ? "secureConnect"
          : "connect";
      const timer = setTimeout(
        () => reject(new TurnProbeError("ConnectTimeout")),
        TIMEOUT_MS,
      );
      const finish = (error) => {
        clearTimeout(timer);
        socket.off(event, connected);
        socket.off("error", errored);
        if (error) reject(error);
        else resolve();
      };
      const connected = () => finish();
      const errored = () => finish(new TurnProbeError("ConnectionFailed"));
      socket.once(event, connected);
      socket.once("error", errored);
      if (udp) socket.connect(target.port, target.host);
    });
  } catch (error) {
    close();
    throw error;
  }
  return {
    close,
    async exchange(request) {
      if (failed) throw new TurnProbeError("ConnectionFailed");
      return new Promise((resolve, reject) => {
        let buffer = Buffer.alloc(0);
        let retries = 0;
        const timer = setTimeout(
          () => finish(new TurnProbeError("ResponseTimeout")),
          TIMEOUT_MS,
        );
        const retry = udp
          ? setInterval(() => {
              if (++retries < 3) socket.send(request);
            }, 800)
          : null;
        const event = udp ? "message" : "data";
        const finish = (error, reply) => {
          clearTimeout(timer);
          if (retry) clearInterval(retry);
          socket.off(event, received);
          socket.off("error", errored);
          if (error) reject(error);
          else resolve(reply);
        };
        const errored = () => finish(new TurnProbeError("ConnectionFailed"));
        const received = (chunk) => {
          try {
            buffer = udp ? chunk : Buffer.concat([buffer, chunk]);
            if (buffer.length > MAX_FRAME)
              throw new TurnProbeError("OversizedResponse");
            if (buffer.length < 20) return;
            const size = buffer.readUInt16BE(2) + 20;
            if (buffer.length < size) return;
            // UDP retry replies may refer to a previous transaction; ignore those.
            if (!buffer.subarray(8, 20).equals(request.subarray(8, 20))) {
              buffer = buffer.subarray(size);
              return;
            }
            finish(null, parseMessage(buffer.subarray(0, size), request));
          } catch (error) {
            finish(error);
          }
        };
        socket.on(event, received);
        socket.once("error", errored);
        if (udp) socket.send(request);
        else socket.write(request);
      });
    },
  };
}
/** Accepts the app's actual ICE-server object, so rehearsal tests the production minter. */
export async function verifyCredential(
  url,
  ice,
  { checkPrivatePeer = false } = {},
) {
  const target = endpoint(url);
  const connection = await openTransport(target);
  const requestedTransport = attribute(0x0019, Buffer.from([17, 0, 0, 0]));
  try {
    const challenge = await connection.exchange(
      message(0x0003, [requestedTransport]),
    );
    if (challenge.type !== 0x0113 || errorCode(challenge) !== 401)
      throw new TurnProbeError("ExpectedAuthenticationChallenge");
    const realm = challenge.attributes.get(0x0014)?.value;
    const nonce = challenge.attributes.get(0x0015)?.value;
    if (!realm?.length || !nonce?.length)
      throw new TurnProbeError("MissingChallenge");
    const auth = [
      attribute(0x0006, ice.username),
      attribute(0x0014, realm),
      attribute(0x0015, nonce),
    ];
    const key = createHash("md5")
      .update(`${ice.username}:${realm.toString("utf8")}:${ice.credential}`)
      .digest();
    const reply = await connection.exchange(
      message(0x0003, [requestedTransport, ...auth], key),
    );
    if (reply.type === 0x0113) {
      if ([401, 441].includes(errorCode(reply)))
        throw new TurnProbeError("AuthenticationRejected");
      throw new TurnProbeError("AllocationRejected");
    }
    if (reply.type !== 0x0103 || !reply.attributes.has(0x0016))
      throw new TurnProbeError("MissingRelayedAddress");
    assertIntegrity(reply, key);
    const relayed = reply.attributes.get(0x0016).value;
    if (relayed.length < 8 || ![1, 2].includes(relayed[1]))
      throw new TurnProbeError("MalformedRelayedAddress");
    const relayPort = relayed.readUInt16BE(2) ^ (COOKIE >>> 16);
    const lifetime = reply.attributes.get(0x000d)?.value;
    if (
      !relayPort ||
      !lifetime ||
      lifetime.length !== 4 ||
      !lifetime.readUInt32BE(0)
    )
      throw new TurnProbeError("InvalidAllocationLifetime");
    if (checkPrivatePeer) {
      // XOR-PEER-ADDRESS 10.0.0.1:9. No payload is ever sent to this target.
      const peer = Buffer.from([0, 1, 0, 0, 10, 0, 0, 1]);
      peer.writeUInt16BE(9 ^ (COOKIE >>> 16), 2);
      peer.writeUInt32BE((peer.readUInt32BE(4) ^ COOKIE) >>> 0, 4);
      const denied = await connection.exchange(
        message(0x0008, [attribute(0x0012, peer), ...auth], key),
      );
      if (denied.type !== 0x0118 || errorCode(denied) !== 403)
        throw new TurnProbeError("PrivatePeerNotDenied");
      assertIntegrity(denied, key);
    }
    // Explicit Refresh lifetime=0 releases quota/relay sockets, even over UDP.
    const released = await connection.exchange(
      message(0x0004, [attribute(0x000d, Buffer.alloc(4)), ...auth], key),
    );
    if (released.type !== 0x0104) throw new TurnProbeError("ReleaseFailed");
    assertIntegrity(released, key);
    return {
      transport: target.secure ? "tls" : target.transport,
      relayPort,
      privatePeerDenied: checkPrivatePeer,
    };
  } finally {
    connection.close();
  }
}
export async function runVerification(environment = process.env) {
  const { createTurnIceConfiguration, loadTurnConfiguration } = tsRequire(
    "../server/turn-config.ts",
    import.meta.url,
  );
  if (
    environment.TURN_URLS &&
    environment.TURN_SERVER_URLS &&
    environment.TURN_URLS !== environment.TURN_SERVER_URLS
  )
    throw new TurnProbeError("ConflictingRelayUrls");
  const config = loadTurnConfiguration({
    NODE_ENV: "production",
    TURN_SERVER_URLS: environment.TURN_URLS ?? environment.TURN_SERVER_URLS,
    TURN_SHARED_SECRET: environment.TURN_SHARED_SECRET,
  });
  const ice = createTurnIceConfiguration(1, config).iceServers[0];
  let failed = false;
  for (const [index, url] of ice.urls.entries()) {
    try {
      const result = await verifyCredential(url, ice);
      console.log(
        JSON.stringify({
          endpoint: index + 1,
          allocate: "PASS",
          transport: result.transport,
        }),
      );
    } catch (error) {
      failed = true;
      console.log(
        JSON.stringify({
          endpoint: index + 1,
          allocate: "FAIL",
          category:
            error instanceof TurnProbeError ? error.message : "ProbeFailed",
        }),
      );
    }
  }
  return failed ? 1 : 0;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = await runVerification();
  } catch {
    console.error(
      "TURN verification failed: invalid or unavailable server configuration",
    );
    process.exitCode = 1;
  }
}
