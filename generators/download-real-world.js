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

// Every source is pinned to a tag or an exact commit, never a branch. A branch can change
// its layout at any time (TypeORM moved to a monorepo and src/ disappeared), and new code
// would also change what gets timed. The commits are the ones behind the published results.
// The dirName values keep the old branch names because setup-real-world.js refers to them.
const ARCHIVES = [
  { name: "typescript", url: "https://codeload.github.com/microsoft/TypeScript/tar.gz/refs/tags/v5.8.3", dirName: "TypeScript-5.8.3" },
  { name: "rxjs", url: "https://codeload.github.com/ReactiveX/rxjs/tar.gz/refs/tags/7.8.2", dirName: "rxjs-7.8.2" },
  { name: "typeorm", url: "https://codeload.github.com/typeorm/typeorm/tar.gz/df07bf1ef46f62f72077699fe4cd2c03b2f666e4", dirName: "typeorm-master" },
  { name: "zod", url: "https://codeload.github.com/colinhacks/zod/tar.gz/870433f3a835c3c89f95cfdd5699470cab69c6d9", dirName: "zod-main" },
  { name: "date-fns", url: "https://codeload.github.com/date-fns/date-fns/tar.gz/a0a39220522ed1228445792c768ed887709aea5f", dirName: "date-fns-main" },
  { name: "excalidraw", url: "https://codeload.github.com/excalidraw/excalidraw/tar.gz/e160ff7ba0641fba729c528482de5277ffb19c58", dirName: "excalidraw-master" },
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
  fs.mkdirSync(path.join(cwd, dirName));
  // Pass relative paths, not absolute ones: Windows tar misparses a leading
  // "C:\..." drive letter as an SSH-style "host:path" remote archive spec.
  // The archive's top folder is named after the tag or commit, so drop it.
  execFileSync("tar", ["-xzf", archiveName, "-C", dirName, "--strip-components=1", ...TAR_EXCLUDES], { cwd, stdio: "inherit" });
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
