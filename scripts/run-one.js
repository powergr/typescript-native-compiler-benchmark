#!/usr/bin/env node
// Runs a single tsc invocation, measuring wall-clock time and peak memory (bytes).
// Pure Node.js, cross-platform: no PowerShell. Node's child_process.spawn() returns
// the real OS PID (unlike Git Bash's $!, which is an MSYS-internal PID that Windows'
// `tasklist` can't look up), so this can poll the OS reliably for the child's memory.
//
// Usage: node run-one.js <exe> <argsJson> <workdir>
// Emits one line of JSON to stdout: {"elapsedMs":..,"peakMemoryBytes":..,"exitCode":..,"stderrTail":"..","stdoutTail":".."}

const { spawn, execFileSync } = require("child_process");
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

function readMemoryKB_windows(pid) {
  try {
    const out = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {
      encoding: "utf8",
      windowsHide: true,
    });
    const fields = out.match(/"([^"]*)"/g);
    if (!fields || fields.length < 5) return null;
    const memStr = fields[4].replace(/"/g, "").replace(/,/g, "").replace(/\s*K\s*$/i, "");
    const kb = parseInt(memStr, 10);
    return Number.isFinite(kb) ? kb : null;
  } catch {
    return null;
  }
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
const pollTimer = setInterval(() => {
  const kb = readMemoryKB(child.pid);
  if (kb !== null && kb > peakKB) peakKB = kb;
}, POLL_MS);
// Catch the first sample immediately too, in case the process is very short-lived.
{
  const kb = readMemoryKB(child.pid);
  if (kb !== null && kb > peakKB) peakKB = kb;
}

child.on("close", (exitCode) => {
  clearInterval(pollTimer);
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  const result = {
    elapsedMs,
    peakMemoryBytes: peakKB * 1024,
    exitCode: exitCode === null ? -1 : exitCode,
    stderrTail: tail(stderr, 15),
    stdoutTail: tail(stdout, 15),
  };
  console.log(JSON.stringify(result));
});

child.on("error", (err) => {
  clearInterval(pollTimer);
  console.log(JSON.stringify({ error: String(err) }));
});
