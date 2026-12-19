#!/usr/bin/env node
// Captures `tsc --extendedDiagnostics` output (phase-level time breakdown: parse/bind/
// check/emit/etc.) for one run per fixture per version. Separate from the timed
// benchmark runs in runner.js on purpose - --extendedDiagnostics itself adds overhead
// and this is for post-hoc "why is fixture X only 2x faster" analysis, not for the
// headline numbers. Not run as part of `npm run bench`; run it explicitly:
//
//   node scripts/capture-diagnostics.js [--only=<substr>[,<substr>...]]
//
// Output: results/diagnostics/<fixture>__<version>.txt (one file per fixture/version
// pair, raw stdout+stderr from the diagnostics run).

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const TESTS_DIR = path.join(ROOT, "tests");
const OUT_DIR = path.join(ROOT, "results", "diagnostics");

const EXT = process.platform === "win32" ? ".exe" : "";
const NATIVE_BIN = `@typescript/typescript-${process.platform}-${process.arch}/lib/tsc${EXT}`;

const VERSIONS = [
  { id: "ts5.8.3", exe: "node", tscArg: "node_modules/typescript-5/bin/tsc" },
  { id: "ts6.0.3", exe: "node", tscArg: "node_modules/typescript-6/bin/tsc" },
  { id: "ts7.0.2", exe: `node_modules/${NATIVE_BIN}`, tscArg: null },
  { id: "ts7.1.2", exe: `node_modules/typescript-7-1/node_modules/${NATIVE_BIN}`, tscArg: null },
];

const RUN_ENV = { ...process.env, NODE_OPTIONS: "--max-old-space-size=7168" };

function listTests(only) {
  return fs
    .readdirSync(TESTS_DIR)
    .filter((d) => fs.statSync(path.join(TESTS_DIR, d)).isDirectory())
    .filter((d) => !only || only.some((o) => d.toLowerCase().includes(o.toLowerCase())))
    .sort();
}

function cleanDist(testDir) {
  const stack = [testDir];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === "dist") fs.rmSync(full, { recursive: true, force: true });
        else stack.push(full);
      } else if (e.name.endsWith(".tsbuildinfo")) {
        fs.rmSync(full, { force: true });
      }
    }
  }
}

function main() {
  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const only = onlyArg ? onlyArg.slice(7).split(",") : null;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const testNames = listTests(only);

  for (const testName of testNames) {
    const testDir = path.join(TESTS_DIR, testName);
    const meta = JSON.parse(fs.readFileSync(path.join(testDir, "meta.json"), "utf8"));
    const relTsconfig = path.posix.join("tests", testName, "tsconfig.json");

    for (const version of VERSIONS) {
      cleanDist(testDir);
      const prefix = version.tscArg ? [version.tscArg] : [];
      const args = meta.buildMode
        ? [...prefix, "-b", relTsconfig, "--force", "--extendedDiagnostics"]
        : [...prefix, "-p", relTsconfig, "--extendedDiagnostics"];

      process.stdout.write(`${testName} :: ${version.id} ... `);
      const res = spawnSync(version.exe, args, { cwd: ROOT, encoding: "utf8", env: RUN_ENV, timeout: 240000 });
      const output = `$ ${version.exe} ${args.join(" ")}\n\n${res.stdout || ""}\n${res.stderr || ""}`;
      const outFile = path.join(OUT_DIR, `${testName}__${version.id}.txt`);
      fs.writeFileSync(outFile, output);
      console.log(`-> ${path.relative(ROOT, outFile)}`);
    }
  }

  cleanDist(TESTS_DIR);
  console.log(`\nDone. See results/diagnostics/`);
}

main();
