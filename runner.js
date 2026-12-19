#!/usr/bin/env node
// Orchestrates the TypeScript 5.8.3 vs 6.0.3 vs 7.0.2 vs 7.1.2 compile-speed benchmark.
// For every test under tests/, for every configured TS version, runs the compiler
// `--runs` times (default 3) via scripts/run-one.js, which measures wall-clock time
// and peak memory of the child tsc process (pure Node.js + `tasklist`, no PowerShell;
// runs fine from a plain bash/VS Code terminal). Results are written to
// results/results.json and results/results.md.

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const ROOT = __dirname;
const TESTS_DIR = path.join(ROOT, "tests");
const RESULTS_DIR = path.join(ROOT, "results");

// ts5.8.3 runs via `node <bin/tsc>`. The 7.x releases ship a bin/tsc that is a thin Node.js dispatcher and
// execFileSync's a separate native (Go-compiled) binary to do the real work: spawning it that
// way means our process-memory tracker (which follows only the direct child) would measure the
// ~40MB dispatcher instead of the native compiler. So for 7.x we invoke the native exe
// directly, bypassing the dispatcher, to get a real timing *and* memory reading.
// Two 7.x releases are installed side by side, so npm nests one platform package under its
// alias. Look there first, then in the shared top-level slot.
function nativeExe(alias) {
  const ext = process.platform === "win32" ? ".exe" : "";
  const bin = `@typescript/typescript-${process.platform}-${process.arch}/lib/tsc${ext}`;
  const nested = `node_modules/${alias}/node_modules/${bin}`;
  return fs.existsSync(path.join(__dirname, nested)) ? nested : `node_modules/${bin}`;
}

const VERSIONS = [
  { id: "ts5.8.3", label: "TypeScript 5.8.3", exe: "node", tscArg: "node_modules/typescript-5/bin/tsc" },
  { id: "ts6.0.3", label: "TypeScript 6.0.3", exe: "node", tscArg: "node_modules/typescript-6/bin/tsc" },
  { id: "ts7.0.2", label: "TypeScript 7.0.2 (native)", exe: nativeExe("typescript-7"), tscArg: null },
  { id: "ts7.1.2", label: "TypeScript 7.1.2 (native)", exe: nativeExe("typescript-7-1"), tscArg: null },
];

function parseArgs() {
  const args = { runs: 5, only: null, versions: null, timeoutSeconds: 240, dryRun: false, jsonOnly: false, regenerateReport: false };
  for (const a of process.argv.slice(2)) {
    if (a.startsWith("--runs=")) args.runs = parseInt(a.slice(7), 10);
    else if (a.startsWith("--only=")) args.only = a.slice(7).split(",");
    else if (a.startsWith("--versions=")) args.versions = a.slice(11).split(",");
    else if (a.startsWith("--timeout=")) args.timeoutSeconds = parseInt(a.slice(10), 10);
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--json-only") args.jsonOnly = true;
    else if (a === "--regenerate-report") args.regenerateReport = true;
  }
  return args;
}

function listTests(only) {
  return fs
    .readdirSync(TESTS_DIR)
    .filter((d) => fs.statSync(path.join(TESTS_DIR, d)).isDirectory())
    .filter((d) => !only || only.some((o) => d.toLowerCase().includes(o.toLowerCase())))
    .sort();
}

function rmDirsMatching(baseDir, predicate) {
  const stack = [baseDir];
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
        if (predicate(e.name, full)) {
          fs.rmSync(full, { recursive: true, force: true });
        } else {
          stack.push(full);
        }
      } else if (e.name.endsWith(".tsbuildinfo")) {
        fs.rmSync(full, { force: true });
      }
    }
  }
}

function cleanOutputs(testDir) {
  rmDirsMatching(testDir, (name) => name === "dist");
}

// Classic tsc (5.8.3) runs on V8 and can hit the default old-space heap limit on the
// heaviest fixtures. Raise it for the child process only; the native tsc7 dispatcher
// is a thin launcher for a separate non-V8 binary, so this has no effect on it.
const RUN_ENV = { ...process.env, NODE_OPTIONS: "--max-old-space-size=7168" };

function runOne(exe, argsList, timeoutSeconds) {
  const argsJson = JSON.stringify(argsList);
  const res = spawnSync(
    process.execPath, // node itself: no PowerShell involved
    [path.join(ROOT, "scripts", "run-one.js"), exe, argsJson, ROOT],
    { encoding: "utf8", timeout: timeoutSeconds * 1000, maxBuffer: 64 * 1024 * 1024, env: RUN_ENV }
  );
  if (res.error) {
    return { error: String(res.error) };
  }
  const out = (res.stdout || "").trim();
  const lastLine = out.split("\n").filter(Boolean).pop();
  try {
    return JSON.parse(lastLine);
  } catch {
    return { error: "failed to parse run-one.ps1 output", raw: out, stderr: res.stderr };
  }
}

function buildArgs(testName, meta, version) {
  const relTsconfig = path.posix.join("tests", testName, "tsconfig.json");
  const prefix = version.tscArg ? [version.tscArg] : [];
  if (meta.buildMode) {
    return [...prefix, "-b", relTsconfig, "--force"];
  }
  return [...prefix, "-p", relTsconfig];
}

function median(sorted) {
  const n = sorted.length;
  const mid = Math.floor(n / 2);
  return n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stats(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  const avg = sum / sorted.length;
  const variance = sorted.reduce((s, x) => s + (x - avg) ** 2, 0) / sorted.length;
  const stddev = Math.sqrt(variance);
  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg,
    median: median(sorted),
    stddev,
    // Coefficient of variation: stddev as a fraction of the mean. Unitless, so it's
    // comparable across fixtures with wildly different absolute times: a CV of 0.30
    // means "typically swings ~30% either way," regardless of whether the mean is
    // 0.5s or 60s. >0.15 or so is worth a second look before trusting the number.
    cv: avg > 0 ? stddev / avg : 0,
  };
}

// Real-world fixtures are foreign codebases we don't fully npm-install (missing
// devDependency types, workspace-only packages, etc.), so they're expected to report
// real type errors without that being a benchmark failure: the compiler still ran to
// completion and the timing/memory reading is valid. Classic tsc (5.8.3/6.0.3) exits 2
// for "compiled with diagnostics"; native 7.0.2 uses exit 1 for the same case, and 7.1.2 uses 2.
// A crash, timeout, or spawn error (handled separately via r.error) is the only real failure.
function isAcceptableRun(r, meta) {
  if (r.error) return false;
  if (r.exitCode === 0) return true;
  if (meta.kind === "real-world" && (r.exitCode === 1 || r.exitCode === 2)) return true;
  return false;
}

function fmtMs(ms) {
  return (ms / 1000).toFixed(2) + "s";
}
function fmtMb(bytes) {
  // 0 means the process exited before the first tasklist sample came back.
  return bytes ? (bytes / 1024 / 1024).toFixed(1) + " MB" : "not sampled";
}

// One-time diagnostic check (not part of the per-run measurement loop): warns if
// this folder isn't excluded from Windows Defender real-time scanning, which caused
// large, compiler-independent timing variance on emit-heavy fixtures in an earlier
// run of this benchmark (see README's "Reading the numbers honestly"). This is the
// one deliberate exception to "no PowerShell in this project" - there's no reliable
// non-PowerShell way to query Defender's exclusion list, and this runs once at
// startup, not on the hot path.
function checkDefenderExclusion() {
  if (process.platform !== "win32") return;
  try {
    const { spawnSync } = require("child_process");
    const res = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "(Get-MpPreference).ExclusionPath -join '|'"],
      { encoding: "utf8", timeout: 10000 }
    );
    if (res.error || res.status !== 0) return; // Defender/PowerShell unavailable - skip silently
    const out = (res.stdout || "").trim();
    if (/administrator/i.test(out)) {
      // Reading the exclusion list itself requires admin rights (unlike setting one,
      // which can be done via Windows Security's UI) - we genuinely can't tell either
      // way from here, so say that rather than falsely claiming "not excluded".
      console.log(
        "\nℹ Can't verify Windows Defender exclusions without an elevated (admin) shell.\n" +
          "  If you haven't already, consider excluding this folder from real-time scanning -\n" +
          "  see README's \"Reading the numbers honestly\" for why it matters for this benchmark.\n"
      );
      return;
    }
    const exclusions = out.split("|").filter(Boolean);
    const excluded = exclusions.some((p) => ROOT.toLowerCase().startsWith(p.toLowerCase()));
    if (!excluded) {
      console.log(
        "\n⚠ This folder does not appear to be excluded from Windows Defender real-time scanning.\n" +
          "  Fixtures that write many small output files can show large, compiler-independent\n" +
          "  timing swings as a result (see README's \"Reading the numbers honestly\"). Consider\n" +
          `  adding an exclusion for: ${ROOT}\n`
      );
    }
  } catch {
    // best-effort only
  }
}

function printDryRun(testNames, versions, runs) {
  console.log(`Planned matrix: ${testNames.length} fixtures x ${versions.length} versions x ${runs} runs`);
  console.log(`Versions: ${versions.map((v) => v.label).join(", ")}`);
  console.log(`Fixtures:`);
  for (const t of testNames) console.log(`  ${t}`);
  console.log(`\nTotal invocations: ${testNames.length * versions.length * runs}`);
}

function main() {
  const args = parseArgs();
  const versions = args.versions ? VERSIONS.filter((v) => args.versions.includes(v.id.replace(/^ts/, ""))) : VERSIONS;
  const testNames = listTests(args.only);

  if (args.dryRun) {
    printDryRun(testNames, versions, args.runs);
    return;
  }

  if (args.regenerateReport) {
    // Rebuilds results.md from the existing results.json without re-running anything -
    // for when only the report formatting changed (e.g. a header/label fix), not the data.
    const results = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, "results.json"), "utf8"));
    const savedVersions = Object.entries(results[0]?.versions || {}).map(([id, v]) => ({ id, label: v.label }));
    writeMarkdownReport(results, savedVersions.length ? savedVersions : versions);
    console.log(`Regenerated results/results.md from existing results/results.json`);
    return;
  }

  checkDefenderExclusion();

  fs.mkdirSync(RESULTS_DIR, { recursive: true });

  const results = [];
  const startAll = Date.now();
  let failedRuns = 0;

  for (const testName of testNames) {
    const testDir = path.join(TESTS_DIR, testName);
    const meta = JSON.parse(fs.readFileSync(path.join(testDir, "meta.json"), "utf8"));
    console.log(`\n=== ${testName} :: ${meta.label} [${meta.kind}] ===`);

    const testResult = { testName, meta, versions: {} };

    for (const version of versions) {
      const runsData = [];
      for (let i = 0; i < args.runs; i++) {
        cleanOutputs(testDir);
        const argsList = buildArgs(testName, meta, version);
        process.stdout.write(`  ${version.label} run ${i + 1}/${args.runs}... `);
        const t0 = Date.now();
        const r = runOne(version.exe, argsList, args.timeoutSeconds);
        if (r.error) {
          console.log(`ERROR: ${r.error}`);
          runsData.push({ error: r.error });
          failedRuns++;
          continue;
        }
        if (!isAcceptableRun(r, meta)) {
          console.log(`FAILED (exit ${r.exitCode}) in ${fmtMs(r.elapsedMs)}`);
          console.log(`    stderr: ${(r.stderrTail || "").slice(0, 400)}`);
          console.log(`    stdout: ${(r.stdoutTail || "").slice(0, 400)}`);
          runsData.push(r);
          failedRuns++;
          continue;
        }
        const note = r.exitCode === 0 ? "" : ` (completed with type errors, exit ${r.exitCode}: expected for real-world fixtures)`;
        console.log(`${fmtMs(r.elapsedMs)}, peak ${fmtMb(r.peakMemoryBytes)}${note}`);
        runsData.push(r);
      }
      testResult.versions[version.id] = { label: version.label, runs: runsData };
    }

    // cleanup after test
    cleanOutputs(testDir);
    results.push(testResult);

    // Save incrementally so partial progress isn't lost on a long run.
    fs.writeFileSync(path.join(RESULTS_DIR, "results.json"), JSON.stringify(results, null, 2));
    if (!args.jsonOnly) writeMarkdownReport(results, versions);
  }

  console.log(`\nTotal wall time: ${fmtMs(Date.now() - startAll)}`);
  console.log(
    args.jsonOnly
      ? `Results written to results/results.json`
      : `Results written to results/results.json and results/results.md`
  );

  // Without this the process exits 0 even when a compiler never started, and CI shows green.
  if (failedRuns > 0) {
    console.log(`${failedRuns} run(s) failed, see above.`);
    process.exitCode = 1;
  }
}

// A CV above this is worth a second look before trusting the number - flagged with ⚠
// in the report rather than hidden or auto-filtered (see README's stance on this).
const CV_WARN_THRESHOLD = 0.15;

function writeMarkdownReport(results, versions) {
  const baseline = versions[0]; // ts5.8.3: every "vs baseline" speedup column is relative to this
  const others = versions.slice(1);

  // Speedup columns: every non-baseline version vs the baseline, PLUS (when there are
  // 3+ versions) the last version vs the second: e.g. "7.0.2 vs 6.0.3", isolating
  // native's improvement over the newer classic release specifically, not just over
  // the older baseline. Generalizes to >3 versions by always comparing the last
  // version against its immediate predecessor, in addition to the baseline columns.
  const comparisons = others.map((v) => ({ target: v, against: baseline }));
  if (versions.length >= 3) {
    const last = versions[versions.length - 1];
    const prev = versions[versions.length - 2];
    comparisons.push({ target: last, against: prev });
  }

  const lines = [];
  lines.push(`# TypeScript ${versions.map((v) => v.label.replace("TypeScript ", "")).join(" vs ")}: Compile Speed Benchmark`);
  lines.push("");
  lines.push(`Generated: ${new Date().toISOString()}`);
  lines.push("");
  lines.push(
    `Time cells are **median** (min–max) over ${results[0] ? Object.values(results[0].versions)[0]?.runs.length ?? "N" : "N"} runs, not the mean: the mean is more sensitive to the occasional slow outlier run. ` +
      `"CV" is the highest run-to-run coefficient of variation across versions for that fixture; ⚠ marks CV > ${CV_WARN_THRESHOLD} (i.e. runs typically swung more than ${(CV_WARN_THRESHOLD * 100).toFixed(0)}% from the mean) so it's visible rather than hidden.`
  );
  lines.push("");
  lines.push(
    `| Test | Kind | ${versions.map((v) => `${v.label} median time`).join(" | ")} | ${versions
      .map((v) => `${v.label} peak mem`)
      .join(" | ")} | ${comparisons.map((c) => `${c.target.label} speedup vs ${c.against.label}`).join(" | ")} | CV |`
  );
  lines.push(
    `|---|---|${versions.map(() => "---").join("|")}|${versions.map(() => "---").join("|")}|${comparisons
      .map(() => "---")
      .join("|")}|---|`
  );

  for (const t of results) {
    const cells = [];
    const memCells = [];
    const medianTimes = {};
    let maxCv = 0;
    for (const v of versions) {
      const vd = t.versions[v.id];
      const okRuns = (vd?.runs || []).filter((r) => isAcceptableRun(r, t.meta));
      if (okRuns.length === 0) {
        cells.push("FAILED");
        memCells.push("-");
        continue;
      }
      const timeStats = stats(okRuns.map((r) => r.elapsedMs));
      const memStats = stats(okRuns.map((r) => r.peakMemoryBytes));
      medianTimes[v.id] = timeStats.median;
      maxCv = Math.max(maxCv, timeStats.cv);
      cells.push(`${fmtMs(timeStats.median)} (${fmtMs(timeStats.min)}–${fmtMs(timeStats.max)})`);
      memCells.push(fmtMb(memStats.max));
    }
    const speedupCells = comparisons.map((c) => {
      if (!medianTimes[c.against.id] || !medianTimes[c.target.id]) return "-";
      return (medianTimes[c.against.id] / medianTimes[c.target.id]).toFixed(2) + "x";
    });
    const cvCell = maxCv > CV_WARN_THRESHOLD ? `⚠ ${(maxCv * 100).toFixed(0)}%` : `${(maxCv * 100).toFixed(0)}%`;
    lines.push(
      `| ${t.testName}<br>${t.meta.label} | ${t.meta.kind} | ${cells.join(" | ")} | ${memCells.join(" | ")} | ${speedupCells.join(" | ")} | ${cvCell} |`
    );
  }

  fs.writeFileSync(path.join(RESULTS_DIR, "results.md"), lines.join("\n") + "\n");
}

main();
