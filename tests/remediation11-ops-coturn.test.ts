import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  path.join(process.cwd(), "operations/coturn/install-coturn.sh"),
  "utf8",
);
function extractFunction(name: string) {
  const start = source.indexOf(`${name}() {`);
  const end = source.indexOf("\n}\n", start);
  if (start < 0 || end < 0) throw new Error("Missing real installer function");
  return source.slice(start, end + 2);
}
function bash(body: string, args: string[] = []) {
  return execFileSync(
    "/usr/bin/env",
    [
      "-i",
      "PATH=/usr/bin:/bin",
      `HOME=${process.env.HOME}`,
      `TMPDIR=${process.env.TMPDIR}`,
      `XDG_CACHE_HOME=${process.env.XDG_CACHE_HOME}`,
      "LC_ALL=C",
      "/bin/bash",
      "-c",
      body,
      "fixture",
      ...args,
    ],
    { encoding: "utf8", timeout: 5_000, maxBuffer: 64 * 1024 },
  );
}
const maxName = [
  "a".repeat(63),
  "b".repeat(63),
  "c".repeat(63),
  "d".repeat(61),
].join(".");
const valid = [
  "relay.example.test",
  "turn.example.com",
  "a.b",
  "A1.b-2",
  "a-b.example",
  `${"a".repeat(63)}.test`,
  maxName,
];
const invalid = [
  "",
  "localhost",
  ".a.b",
  "a.b.",
  "a..b",
  "-a.b",
  "a-.b",
  "a._b",
  "*.test",
  "https://a.b",
  "a b.test",
  "a\nb.test",
  "é.example",
  `${"a".repeat(64)}.test`,
  `${maxName}e`,
];

describe("OPS-01 real Bash ERE DNS contract", () => {
  it.each(valid)("accepts valid DNS labels and boundaries: %s", (name) => {
    expect(
      bash(`set -euo pipefail\n${extractFunction("is_fqdn")}\nis_fqdn "$1"`, [
        name,
      ]),
    ).toBe("");
  });
  it.each(invalid)("rejects invalid DNS syntax or lengths: %s", (name) => {
    expect(
      bash(
        `set -euo pipefail\n${extractFunction("is_fqdn")}\nif is_fqdn "$1"; then exit 9; fi\nprintf rejected`,
        [name],
      ),
    ).toBe("rejected");
  });
  it("reaches the real successful preflight exit boundary with only external prerequisites stubbed", () => {
    // Do NOT source/invoke the installer. Extract only its preflight block, which
    // exits before provisioning. TLS/ownership/DNS are synthetic prerequisites,
    // not claims of real certificates, root ownership or provider readiness.
    const start = source.indexOf('[[ -n "$PUBLIC_IP" ]]');
    const end = source.indexOf("\n# Explicit installation path.", start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);
    expect(block).not.toContain("apt-get");
    const body = [
      "set -euo pipefail",
      extractFunction("die"),
      extractFunction("is_public_ipv4"),
      extractFunction("is_fqdn"),
      extractFunction("valid_port"),
      "PUBLIC_IP=8.8.8.8; DNS_NAME=a-b.example.test; SECRET_FILE=/synthetic/secret; TLS_CERT=/synthetic/cert; TLS_KEY=/synthetic/key",
      "RELAY_MIN_PORT=49160; RELAY_MAX_PORT=49200; mode=preflight",
      "validate_tls_pair() { printf 'synthetic-tls\\n'; }",
      "validate_secret_file() { printf 'synthetic-secret-ownership\\n'; }",
      "validate_dns_mapping() { printf 'synthetic-dns-mapping\\n'; }",
      block,
      "exit 99", // The unchanged real preflight must exit 0 before this.
    ].join("\n");
    const output = bash(body);
    expect(output).toBe(
      "synthetic-tls\nsynthetic-secret-ownership\nsynthetic-dns-mapping\ncoturn preflight passed; no host, daemon, firewall, DNS, certificate, or application-runtime change was made.\n",
    );
  });
});
