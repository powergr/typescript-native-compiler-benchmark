// Shared helpers for generating TypeScript test fixtures.
const fs = require("fs");
const path = require("path");

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function writeFile(dir, relPath, content) {
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

function writeTsconfig(dir, compilerOptions, extra = {}) {
  const config = {
    compilerOptions: {
      target: "ES2022",
      module: "ES2022",
      moduleResolution: "bundler",
      strict: true,
      skipLibCheck: true,
      noEmit: false,
      outDir: "dist",
      rootDir: "src",
      // TS 5.8 loads every @types package by default, and TS 6+ loads none. Set it so
      // all compilers check the same files.
      types: [],
      ...compilerOptions,
    },
    include: ["src/**/*.ts", "src/**/*.tsx"],
    ...extra,
  };
  writeFile(dir, "tsconfig.json", JSON.stringify(config, null, 2));
}

// Deterministic pseudo-random generator so fixtures are reproducible.
function makeRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

module.exports = { ensureCleanDir, writeFile, writeTsconfig, makeRng };
