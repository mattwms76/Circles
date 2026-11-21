import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const rootRequire = createRequire(`${process.cwd()}/package.json`);

function requireFromPackage(fromPackage: string) {
  let directory = dirname(rootRequire.resolve(fromPackage));
  while (!existsSync(join(directory, "package.json"))) {
    const parent = dirname(directory);
    if (parent === directory) {
      throw new Error(`Could not locate package root for ${fromPackage}`);
    }
    directory = parent;
  }
  return createRequire(join(directory, "package.json"));
}

function packageVersion(fromPackage: string, packageName: string): string {
  const parentRequire = requireFromPackage(fromPackage);
  return parentRequire(`${packageName}/package.json`).version as string;
}

function atLeast(version: string, floor: [number, number, number]): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  const parts = match.slice(1).map(Number);
  return (
    parts[0] > floor[0] ||
    (parts[0] === floor[0] && parts[1] > floor[1]) ||
    (parts[0] === floor[0] && parts[1] === floor[1] && parts[2] >= floor[2])
  );
}

describe("dependency security resolutions", () => {
  it("keeps the distinct ws major lines at their supported patched floors", () => {
    expect(packageVersion("@expo/cli", "ws")).toBe("8.21.0");
    expect(packageVersion("react-native", "ws")).toBe("7.5.11");
  });

  it("keeps the installed framework and native module versions unchanged", () => {
    for (const [name, version] of Object.entries({
      expo: "57.0.33",
      react: "19.2.3",
      "react-native": "0.86.3",
      "expo-constants": "57.0.24",
      "@expo/metro-runtime": "57.0.18",
    })) {
      expect(rootRequire(`${name}/package.json`).version).toBe(version);
    }
    expect(packageVersion("expo", "@expo/cli")).toBe("57.0.34");
    expect(packageVersion("@expo/cli", "@expo/router-server")).toBe("57.0.15");
    const cliDirectory = dirname(rootRequire.resolve("@expo/cli/package.json"));
    const cliManifest = JSON.parse(
      readFileSync(join(cliDirectory, "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(cliManifest.dependencies ?? {})).not.toContain("zod");
  });

  it("executes patched glob 14 sync/async discovery through the installed Expo consumers", async () => {
    for (const parent of [
      "@expo/cli",
      "@expo/config",
      "@expo/config-plugins",
      "@expo/metro-config",
      "@expo/fingerprint",
    ]) {
      const consumerRequire = requireFromPackage(parent);
      const glob = consumerRequire("glob") as {
        glob(pattern: string, options: { cwd: string }): Promise<string[]>;
        globSync(pattern: string, options: { cwd: string }): string[];
      };
      const version = packageVersion(parent, "glob");
      expect(version).toMatch(/^14\./);
      expect(atLeast(version, [14, 0, 2])).toBe(true);
      expect(
        glob.globSync("tests/dependency-security.test.{ts,js}", {
          cwd: process.cwd(),
        }),
      ).toEqual(["tests/dependency-security.test.ts"]);
      await expect(
        glob.glob("tests/dependency-security.test.{ts,js}", {
          cwd: process.cwd(),
        }),
      ).resolves.toEqual(["tests/dependency-security.test.ts"]);
    }
  });

  it("uses minimatch 11 through Fingerprint ignore semantics and the TypeScript ESLint default-project consumer", () => {
    for (const parent of [
      "@expo/fingerprint",
      "@typescript-eslint/typescript-estree",
    ]) {
      expect(packageVersion(parent, "minimatch")).toBe("11.0.2");
    }
    const fingerprintRequire = requireFromPackage("@expo/fingerprint");
    const paths = fingerprintRequire("./build/utils/Path.js") as {
      isIgnoredPath(file: string, patterns: string[]): boolean;
    };
    expect(paths.isIgnoredPath("app/.hidden.ts", ["app/**/*.ts"])).toBe(true);
    expect(
      paths.isIgnoredPath("app/keep.ts", ["app/**/*.ts", "!app/keep.ts"]),
    ).toBe(false);
    const parser = rootRequire("@typescript-eslint/parser") as {
      parseForESLint(
        source: string,
        options: object,
      ): { services: { program: unknown } };
    };
    const parsed = parser.parseForESLint(
      "export const dependencyFixture: number = 1;",
      {
        filePath: "dependency-default-project.ts",
        tsconfigRootDir: process.cwd(),
        projectService: { allowDefaultProject: ["dependency-*.ts"] },
      },
    );
    expect(parsed.services.program).toBeDefined();
  }, 30_000);

  it("removes the unused deprecated loader while Drizzle still loads TypeScript and generates/checks offline PostgreSQL artifacts", () => {
    const drizzleRequire = requireFromPackage("drizzle-kit");
    for (const removed of [
      "@esbuild-kit/esm-loader",
      "@esbuild-kit/core-utils",
    ]) {
      expect(() => drizzleRequire.resolve(removed)).toThrow();
    }
    const artifactRoot = join(process.cwd(), "artifacts");
    mkdirSync(artifactRoot, { recursive: true });
    const fixture = mkdtempSync(join(artifactRoot, "dependency-drizzle-"));
    try {
      const schema = join(fixture, "schema.ts");
      const output = join(fixture, "generated");
      const config = join(fixture, "drizzle.config.ts");
      writeFileSync(
        schema,
        'import { pgTable, integer } from "drizzle-orm/pg-core";\nexport const synthetic = pgTable("dependency_synthetic", { id: integer("id").primaryKey() });\n',
      );
      writeFileSync(
        config,
        `import { defineConfig } from "drizzle-kit";\nexport default defineConfig({ dialect: "postgresql", schema: ${JSON.stringify(schema)}, out: ${JSON.stringify(relative(process.cwd(), output))} });\n`,
      );
      const cli = join(dirname(rootRequire.resolve("drizzle-kit")), "bin.cjs");
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        CI: "1",
        NODE_ENV: "test",
      };
      const generate = execFileSync(
        process.execPath,
        [cli, "generate", `--config=${config}`],
        { cwd: process.cwd(), env, encoding: "utf8", timeout: 30_000 },
      );
      expect(generate).toContain("1 tables");
      const journal = JSON.parse(
        readFileSync(join(output, "meta", "_journal.json"), "utf8"),
      ) as { entries: { tag: string }[] };
      expect(journal.entries).toHaveLength(1);
      expect(
        readFileSync(join(output, `${journal.entries[0].tag}.sql`), "utf8"),
      ).toContain('CREATE TABLE "dependency_synthetic"');
      expect(
        execFileSync(process.execPath, [cli, "check", `--config=${config}`], {
          cwd: process.cwd(),
          env,
          encoding: "utf8",
          timeout: 30_000,
        }),
      ).toContain("Everything's fine");
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  }, 65_000);

  it("loads patched uuid 13 through the Node 22 CommonJS Expo and xcode consumers", () => {
    for (const consumer of ["@expo/ngrok", "xcode"]) {
      const consumerRequire = requireFromPackage(consumer);
      const uuid = consumerRequire("uuid") as {
        v4(): string;
        validate(value: string): boolean;
      };
      const value = uuid.v4();
      expect(packageVersion(consumer, "uuid")).toBe("13.0.1");
      expect(uuid.validate(value)).toBe(true);
    }

    expect(() => rootRequire("@expo/ngrok")).not.toThrow();
    expect(() => rootRequire("xcode")).not.toThrow();
  });

  it("uses selector-parser 7 in the NativeWind stylesheet build consumers", async () => {
    const postcss = rootRequire("postcss") as any;
    const nestedRequire = requireFromPackage("postcss-nested");
    const nested = nestedRequire("postcss-nested") as () => unknown;
    const nestedResult = await postcss([nested()]).process(
      ".parent { & .child, &:hover { color: red; } }",
      { from: undefined },
    );
    expect(packageVersion("postcss-nested", "postcss-selector-parser")).toBe(
      "7.1.6",
    );
    expect(packageVersion("tailwindcss", "postcss-selector-parser")).toBe(
      "7.1.6",
    );
    expect(nestedResult.css).toContain(".parent .child");

    const tailwindcss = rootRequire("tailwindcss") as (
      config: object,
    ) => unknown;
    const nativewindPreset = rootRequire("nativewind/preset");
    const build = await postcss([
      tailwindcss({
        content: [{ raw: '<View className="p-2" />', extension: "tsx" }],
        presets: [nativewindPreset],
      }),
    ]).process("@tailwind utilities;", { from: undefined });
    expect(build.css).toContain(".p-2");
  });

  it("keeps the unsupported decode parent on its known malformed-URL behavior", () => {
    const queryString = rootRequire("query-string") as {
      parse(value: string): Record<string, string>;
    };
    expect(packageVersion("query-string", "decode-uri-component")).toBe(
      "0.2.2",
    );
    expect(queryString.parse("url=%E0%A4%A&ok=yes")).toEqual({
      ok: "yes",
      url: "%E0%A4%A",
    });
  });

  it("uses the supported Expo plist and signing-toolchain backports", () => {
    expect(packageVersion("@expo/plist", "@xmldom/xmldom")).toBe("0.8.15");
    expect(packageVersion("@expo/cli", "node-forge")).toBe("1.4.3");
    expect(
      packageVersion("@expo/code-signing-certificates", "node-forge"),
    ).toBe("1.4.3");
    expect(
      atLeast(rootRequire("mysql2/package.json").version, [3, 23, 1]),
    ).toBe(true);
  });

  it("round-trips a synthetic plist and handles malformed synthetic input deterministically", () => {
    const plist = rootRequire("@expo/plist").default as {
      build(value: Record<string, unknown>): string;
      parse(value: string): unknown;
    };
    const xml = plist.build({ enabled: true, label: "synthetic" });
    expect(plist.parse(xml)).toEqual({ enabled: true, label: "synthetic" });
    expect(
      plist.parse(
        "<plist><dict><key>label</key><string>unterminated</dict></plist>",
      ),
    ).toEqual({ label: "" });
  });

  it("uses ephemeral synthetic certificates and rejects a corrupted signature", () => {
    const expoCliRequire = createRequire(
      rootRequire.resolve("@expo/cli/package.json"),
    );
    const forge = expoCliRequire("node-forge") as any;
    // This short key exists only in memory for a consumer compatibility check.
    const keyPair = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
    const certificate = forge.pki.createCertificate();
    certificate.publicKey = keyPair.publicKey;
    certificate.serialNumber = "01";
    certificate.validity.notBefore = new Date(0);
    certificate.validity.notAfter = new Date(86_400_000);
    certificate.setSubject([
      { name: "commonName", value: "synthetic.invalid" },
    ]);
    certificate.setIssuer(certificate.subject.attributes);
    certificate.sign(keyPair.privateKey, forge.md.sha256.create());

    const pem = forge.pki.certificateToPem(certificate);
    const parsed = forge.pki.certificateFromPem(pem);
    expect(parsed.verify(parsed)).toBe(true);

    const corrupted = forge.pki.certificateFromPem(pem);
    const signature = corrupted.signature;
    corrupted.signature = `${signature.slice(0, -1)}${
      signature.endsWith("A") ? "B" : "A"
    }`;
    let accepted = false;
    try {
      accepted = corrupted.verify(corrupted) === true;
    } catch {
      accepted = false;
    }
    expect(accepted).toBe(false);
  });
});
