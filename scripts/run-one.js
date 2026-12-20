#!/usr/bin/env node
// Runs a single tsc invocation, measuring wall-clock time and peak memory (bytes).
// Pure Node.js, cross-platform: no PowerShell. Node's child_process.spawn() returns
// the real OS PID (unlike Git Bash's $!, which is an MSYS-internal PID that Windows'
// `tasklist` can't look up), so this can poll the OS reliably for the child's memory.
//
// Usage: node run-one.js <exe> <argsJson> <workdir>
// Emits one line of JSON to stdout: {"elapsedMs":..,"peakMemoryBytes":..,"exitCode":..,"stderrTail":"..","stdoutTail":".."}

const { spawn, execFile, execFileSync } = require("child_process");
const fs = require("fs");

const [, , exe, argsJson, workdir] = process.argv;
if (!exe || !argsJson || !workdir) {
  console.error("Usage: node run-one.js <exe> <argsJson> <workdir>");
  process.exit(2);
}
const args = JSON.parse(argsJson);

const POLL_MS = 40;

// --- Platform-specific peak-memory readers. Each returns KB or null (process gone /
// transient read failure). All poll repeatedly and track the max, since none of these
// three OSes expose a single "peak RSS so far" syscall we can call from Node directly. ---

// Asynchronous on purpose. A tasklist call takes ~120ms, and a synchronous one blocks the
// event loop for all of it: the child's "close" event can't fire, so short runs get timed
// at the speed of tasklist instead of the compiler's, and its output pipes aren't drained.
function readMemoryKB_windows(pid) {
  return new Promise((resolve) => {
    execFile(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { encoding: "utf8", windowsHide: true },
      (err, out) => {
        if (err) return resolve(null);
        const fields = out.match(/"([^"]*)"/g);
        if (!fields || fields.length < 5) return resolve(null);
        // Keep digits only: the thousands separator depends on the Windows locale.
        const memStr = fields[4].replace(/\D/g, "");
        const kb = parseInt(memStr, 10);
        resolve(Number.isFinite(kb) ? kb : null);
      }
    );
  });
}

function readMemoryKB_linux(pid) {
  // VmHWM = "high water mark" = peak resident set size the kernel has tracked for this
  // process's whole lifetime, so on Linux we don't even need to poll for the max
  // ourselves - the kernel already remembers it. We still poll periodically so a
  // very short-lived process is caught before /proc/<pid> disappears.
  try {
    const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
    const m = status.match(/^VmHWM:\s*(\d+)\s*kB/m);
    return m ? parseInt(m[1], 10) : null;
  } catch {
    return null;
  }
}

function readMemoryKB_macos(pid) {
  // macOS has no /proc and no cheap peak-RSS syscall exposed to a polling script, so
  // (like Windows) we sample current RSS repeatedly and track the max ourselves.
  try {
    const out = execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" });
    const kb = parseInt(out.trim(), 10);
    return Number.isFinite(kb) ? kb : null;
  } catch {
    return null;
  }
}

const readMemoryKB =
  process.platform === "win32" ? readMemoryKB_windows : process.platform === "linux" ? readMemoryKB_linux : readMemoryKB_macos;

function tail(str, n) {
  return str.split("\n").filter(Boolean).slice(-n).join("\n");
}

const start = process.hrtime.bigint();
const child = spawn(exe, args, { cwd: workdir, windowsHide: true });

let stdout = "";
let stderr = "";
child.stdout.on("data", (d) => (stdout += d));
child.stderr.on("data", (d) => (stderr += d));

let peakKB = 0;
let pending = null; // one sample in flight at a time
function sample() {
  if (pending) return;
  pending = Promise.resolve(readMemoryKB(child.pid)).then((kb) => {
    if (kb !== null && kb > peakKB) peakKB = kb;
    pending = null;
  });
}
const pollTimer = setInterval(sample, POLL_MS);
// Catch the first sample immediately too, in case the process is very short-lived.
sample();

child.on("close", async (exitCode) => {
  // Stop the clock first, then let the last memory sample finish.
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  clearInterval(pollTimer);
  await pending;
  const result = {
    elapsedMs,
    peakMemoryBytes: peakKB * 1024,
    exitCode: exitCode === null ? -1 : exitCode,
    // Checked on the full output, since a panic's first line rarely survives the tail.
    hasDiagnostics: /error TS\d+/.test(stdout),
    crashed: /^(panic:|fatal error:)/m.test(stderr),
    stderrTail: tail(stderr, 15),
    stdoutTail: tail(stdout, 15),
  };
  console.log(JSON.stringify(result));
});

child.on("error", (err) => {
  clearInterval(pollTimer);
  console.log(JSON.stringify({ error: String(err) }));
});
