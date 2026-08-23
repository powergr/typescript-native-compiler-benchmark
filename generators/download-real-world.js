#!/usr/bin/env node
// Downloads and extracts the real-world fixture source archives into .real-world-src/.
// Cross-platform: uses Node's built-in https (no curl dependency) and shells out to
// `tar` for extraction (present on Windows 10 1803+, macOS, and Linux by default).
// Read-only GitHub archive snapshots only - no git clone, nothing executed.
//
// Run this once before `npm run generate:real-world`. Safe to re-run - already
// up-to-date archives are skipped unless --force is passed.

const fs = require("fs");
const path = require("path");
const https = require("https");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const STAGING = path.join(ROOT, ".real-world-src");

const ARCHIVES = [
  { name: "typescript", url: "https://codeload.github.com/microsoft/TypeScript/tar.gz/refs/tags/v5.8.3", dirName: "TypeScript-5.8.3" },
  { name: "rxjs", url: "https://codeload.github.com/ReactiveX/rxjs/tar.gz/refs/tags/7.8.2", dirName: "rxjs-7.8.2" },
  { name: "typeorm", url: "https://codeload.github.com/typeorm/typeorm/tar.gz/refs/heads/master", dirName: "typeorm-master" },
  { name: "zod", url: "https://codeload.github.com/colinhacks/zod/tar.gz/refs/heads/main", dirName: "zod-main" },
  { name: "date-fns", url: "https://codeload.github.com/date-fns/date-fns/tar.gz/refs/heads/main", dirName: "date-fns-main" },
  { name: "excalidraw", url: "https://codeload.github.com/excalidraw/excalidraw/tar.gz/refs/heads/master", dirName: "excalidraw-master" },
];

function download(url, destPath) {
  return new Promise((resolve, reject) => {
    const doGet = (u, redirects) => {
      https
        .get(u, (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            if (redirects > 5) return reject(new Error(`too many redirects for ${url}`));
            return doGet(res.headers.location, redirects + 1);
          }
          if (res.statusCode !== 200) {
            return reject(new Error(`GET ${u} -> HTTP ${res.statusCode}`));
          }
          const file = fs.createWriteStream(destPath);
          res.pipe(file);
          file.on("finish", () => file.close(resolve));
          file.on("error", reject);
        })
        .on("error", reject);
    };
    doGet(url, 0);
  });
}

// tar's symlink handling can fail on Windows without admin/Developer Mode privileges
// for a couple of unrelated doc files in zod's archive. Harmless to skip everywhere.
const TAR_EXCLUDES = ["--exclude=.cursorrules", "--exclude=README.md"];

function extract(archiveName, dirName, cwd) {
  // Re-extracting over a previous extraction can fail with "File exists" if a symlink
  // now needs to become a directory (or vice versa) - tar's --overwrite doesn't cover
  // that type mismatch. Simplest reliable fix: always start from a clean slate.
  fs.rmSync(path.join(cwd, dirName), { recursive: true, force: true });
  // Pass a relative filename, not an absolute path: Windows tar misparses a leading
  // "C:\..." drive letter as an SSH-style "host:path" remote archive spec.
  execFileSync("tar", ["-xzf", archiveName, ...TAR_EXCLUDES], { cwd, stdio: "inherit" });
}

async function main() {
  const force = process.argv.includes("--force");
  fs.mkdirSync(STAGING, { recursive: true });

  for (const { name, url, dirName } of ARCHIVES) {
    const archivePath = path.join(STAGING, `${name}.tar.gz`);
    if (fs.existsSync(archivePath) && !force) {
      console.log(`skip ${name} (already downloaded, use --force to redownload)`);
    } else {
      console.log(`downloading ${name} from ${url} ...`);
      await download(url, archivePath);
      console.log(`  -> ${archivePath} (${(fs.statSync(archivePath).size / 1024 / 1024).toFixed(1)} MB)`);
    }
    console.log(`extracting ${name} ...`);
    extract(`${name}.tar.gz`, dirName, STAGING);
  }

  console.log("\nDone. Next: npm run generate:real-world");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
