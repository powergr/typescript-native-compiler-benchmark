#!/usr/bin/env node
// Sets up the 3 "real world" benchmark fixtures from already-downloaded snapshot
// archives in .real-world-src/ (see README-real-world.md for provenance). These are
// real open-source TypeScript codebases, type-checked as-is (no emit) to stress the
// compilers on genuinely complex, non-synthetic code. Each fixture aggregates several
// real projects under namespaced subfolders (their own internal relative imports stay
// intact) because any single mid-size real project checks too fast on its own to be a
// meaningful "heavy" test - real-world code checks far faster per line than the
// adversarial synthetic patterns used in the other tests.
//
// This does NOT download anything itself - run the download step first (see repo docs).

const fs = require("fs");
const path = require("path");
const { ensureCleanDir, writeFile } = require("./lib");

const ROOT = path.join(__dirname, "..");
const STAGING = path.join(ROOT, ".real-world-src");
const TESTS_DIR = path.join(ROOT, "tests");

function copyDir(src, dest, excludeDirNames = []) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.isDirectory() && excludeDirNames.includes(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d, excludeDirNames);
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) fs.copyFileSync(s, d);
  }
}

function requireExists(p) {
  if (!fs.existsSync(p)) throw new Error(`missing ${p} - run the download step first`);
  return p;
}

// Ambient shim: resolve any third-party import we haven't installed (yargs, express,
// mocha, chai, ansis, debug, etc.) as `any` instead of erroring, so the benchmark
// measures real type-checking cost on each project's own code without needing every
// dependency installed.
const WILDCARD_SHIM = `declare module "*" {\n  const value: any;\n  export = value;\n}\n`;

function meta(dir, obj) {
  writeFile(dir, "meta.json", JSON.stringify(obj, null, 2));
}

// ---------------------------------------------------------------------
// 21: TypeScript's own compiler + language service + test infrastructure (v5.8.3)
function setupTypeScriptCompiler() {
  const dir = path.join(TESTS_DIR, "21-real-typescript-compiler");
  ensureCleanDir(dir);
  const tsRoot = path.join(STAGING, "TypeScript-5.8.3", "src");
  const parts = [
    "compiler",
    "services",
    "server",
    "tsserver",
    "typescript",
    "typingsInstaller",
    "typingsInstallerCore",
    "jsTyping",
    "deprecatedCompat",
    "watchGuard",
    "harness",
    "testRunner",
  ];
  for (const part of parts) {
    copyDir(requireExists(path.join(tsRoot, part)), path.join(dir, "src", part));
  }
  // diagnosticInformationMap.generated.ts is produced by TS's own build step (from
  // diagnosticMessages.json) and isn't part of the checked-in source. Stub it so the
  // real hand-written logic that references `Diagnostics.*` still type-checks in full,
  // without needing to replicate their build pipeline.
  writeFile(
    dir,
    "src/compiler/diagnosticInformationMap.generated.ts",
    `import { DiagnosticMessage } from "./types.js";\nexport declare const Diagnostics: Record<string, DiagnosticMessage>;\n`
  );
  writeFile(dir, "src/_shim.d.ts", WILDCARD_SHIM);
  // harness/testRunner use mocha's ambient test globals without importing them.
  writeFile(
    dir,
    "src/_mocha-globals.d.ts",
    `declare function describe(name: string, fn: () => void): void;\ndeclare function it(name: string, fn: () => void): void;\ndeclare function before(fn: () => void): void;\ndeclare function after(fn: () => void): void;\ndeclare function beforeEach(fn: () => void): void;\ndeclare function afterEach(fn: () => void): void;\n`
  );
  writeFile(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          lib: ["ESNext"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          types: ["node"],
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          rootDir: "src",
        },
        include: ["src/**/*.ts"],
      },
      null,
      2
    )
  );
  meta(dir, {
    label: "Real world: TypeScript compiler + services + test infra (v5.8.3)",
    category: "real-world",
    kind: "real-world",
    source: "https://github.com/microsoft/TypeScript (tag v5.8.3): src/{compiler,services,server,tsserver,typescript,typingsInstaller*,jsTyping,deprecatedCompat,watchGuard,harness,testRunner}",
  });
}

// ---------------------------------------------------------------------
// 22: RxJS (reactive) + Zod (schema/generic-inference-heavy validation)
function setupReactiveAndValidation() {
  const dir = path.join(TESTS_DIR, "22-real-reactive-and-validation");
  ensureCleanDir(dir);
  copyDir(requireExists(path.join(STAGING, "rxjs-7.8.2", "src")), path.join(dir, "src", "rxjs"));
  // benchmarks/ scripts import the published "zod" package by name (self-referential,
  // not present locally) plus an external benchmarking library - not real library source.
  copyDir(
    requireExists(path.join(STAGING, "zod-main", "packages", "zod", "src")),
    path.join(dir, "src", "zod"),
    ["benchmarks"]
  );
  writeFile(dir, "src/_shim.d.ts", WILDCARD_SHIM);
  // zod's own test suite imports these named exports from vitest, which we don't install.
  writeFile(
    dir,
    "src/_vitest-shim.d.ts",
    `declare module "vitest" {\n  export const expect: any;\n  export const expectTypeOf: any;\n  export const test: any;\n  export const it: any;\n  export const describe: any;\n  export const vi: any;\n  export const beforeEach: any;\n  export const afterEach: any;\n}\n`
  );
  writeFile(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          lib: ["ESNext", "DOM"],
          module: "NodeNext",
          moduleResolution: "NodeNext",
          types: [], // TS 5.8 would otherwise load @types/node, which TS 6+ does not
          esModuleInterop: true,
          strict: true,
          skipLibCheck: true,
          noEmit: true,
          rootDir: "src",
          // No baseUrl: TS 7 removed it entirely, and TS 5.8.3 doesn't understand the
          // "ignoreDeprecations" escape hatch TS 6 suggests for it. "./"-prefixed relative
          // paths values work identically (baseUrl-free) across all 3 versions.
          //
          // zod's own test suite imports itself by package subpath (workspace linking,
          // not present here) - map those back to the local copy of its own source.
          paths: {
            zod: ["./src/zod/index.ts"],
            "zod/v3": ["./src/zod/v3/index.ts"],
            "zod/v4": ["./src/zod/v4/index.ts"],
            "zod/v4-mini": ["./src/zod/v4-mini/index.ts"],
            "zod/mini": ["./src/zod/mini/index.ts"],
            "zod/locales": ["./src/zod/locales/index.ts"],
          },
        },
        include: ["src/**/*.ts"],
      },
      null,
      2
    )
  );
  meta(dir, {
    label: "Real world: RxJS + Zod (reactive & schema-validation libraries)",
    category: "real-world",
    kind: "real-world",
    source: "https://github.com/ReactiveX/rxjs (tag 7.8.2, src) + https://github.com/colinhacks/zod (commit 870433f, packages/zod/src)",
  });
}

// ---------------------------------------------------------------------
// 23: TypeORM (decorator/ORM-heavy backend, incl. its own test suite) + date-fns (utility library)
function setupBackendAndUtilities() {
  const dir = path.join(TESTS_DIR, "23-real-backend-and-utilities");
  ensureCleanDir(dir);
  copyDir(requireExists(path.join(STAGING, "typeorm-master", "src")), path.join(dir, "src", "typeorm", "src"));
  copyDir(requireExists(path.join(STAGING, "typeorm-master", "test")), path.join(dir, "src", "typeorm", "test"));
  copyDir(requireExists(path.join(STAGING, "date-fns-main", "pkgs", "core", "src")), path.join(dir, "src", "date-fns"));
  writeFile(dir, "src/_shim.d.ts", WILDCARD_SHIM);
  // typeorm's own test suite uses mocha's ambient test globals without importing them.
  writeFile(
    dir,
    "src/_mocha-globals.d.ts",
    `declare function describe(name: string, fn: () => void): void;\ndeclare function it(name: string, fn: () => void): void;\ndeclare function before(fn: () => void): void;\ndeclare function after(fn: () => void): void;\ndeclare function beforeEach(fn: () => void): void;\ndeclare function afterEach(fn: () => void): void;\n`
  );
  writeFile(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          lib: ["ES2022"],
          module: "ES2022",
          moduleResolution: "bundler",
          types: ["node"],
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          allowSyntheticDefaultImports: true,
          allowImportingTsExtensions: true,
          resolveJsonModule: true,
          strict: true,
          strictFunctionTypes: false,
          strictPropertyInitialization: false,
          skipLibCheck: true,
          noEmit: true,
          rootDir: "src",
        },
        include: ["src/**/*.ts"],
      },
      null,
      2
    )
  );
  meta(dir, {
    label: "Real world: TypeORM (src + test suite) + date-fns (backend/ORM & utility libraries)",
    category: "real-world",
    kind: "real-world",
    source: "https://github.com/typeorm/typeorm (commit df07bf1, src + test) + https://github.com/date-fns/date-fns (commit a0a3922, pkgs/core/src)",
  });
}

// ---------------------------------------------------------------------
// 26: Excalidraw (application-shaped: real React/TSX component tree + hooks,
// not a library) - added per external review feedback that the first 3 real-world
// fixtures were all libraries, underrepresenting "huge component tree + many JSX
// files" application code.
function setupApplicationShaped() {
  const dir = path.join(TESTS_DIR, "26-real-application-excalidraw");
  ensureCleanDir(dir);
  const pkgRoot = path.join(STAGING, "excalidraw-master", "packages");
  const packages = ["common", "element", "math", "utils", "laser-pointer", "fractional-indexing", "excalidraw"];
  for (const pkg of packages) {
    copyDir(requireExists(path.join(pkgRoot, pkg)), path.join(dir, "src", pkg), ["tests", "examples"]);
  }
  writeFile(dir, "src/_shim.d.ts", WILDCARD_SHIM);
  // react-jsx (automatic runtime) resolves JSX element types via a global JSX
  // namespace, not a regular module import, so the wildcard shim above doesn't cover
  // it - needs its own ambient declaration. Test files also use vitest's globals.
  writeFile(
    dir,
    "src/_jsx-and-test-globals.d.ts",
    `export {};\ndeclare global {\n  namespace JSX {\n    interface Element { [key: string]: unknown }\n    interface IntrinsicElements { [name: string]: any }\n  }\n  function describe(name: string, fn: () => void): void;\n  function it(name: string, fn: () => void): void;\n  const expect: any;\n  const vi: any;\n  function beforeAll(fn: () => void): void;\n  function afterAll(fn: () => void): void;\n  function beforeEach(fn: () => void): void;\n  function afterEach(fn: () => void): void;\n}\n`
  );
  writeFile(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        compilerOptions: {
          target: "ESNext",
          lib: ["ESNext", "DOM"],
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
          types: [], // TS 5.8 would otherwise load @types/node, which TS 6+ does not
          strict: true,
          skipLibCheck: true,
          allowSyntheticDefaultImports: true,
          resolveJsonModule: true,
          noEmit: true,
          rootDir: "src",
          // Mirrors excalidraw's own packages/tsconfig.base.json paths mapping for its
          // internal @excalidraw/* workspace packages (which we've copied locally above);
          // everything else (third-party deps) falls through to the wildcard shim.
          paths: {
            "@excalidraw/common": ["./src/common/src/index.ts"],
            "@excalidraw/common/*": ["./src/common/src/*"],
            "@excalidraw/element": ["./src/element/src/index.ts"],
            "@excalidraw/element/*": ["./src/element/src/*"],
            "@excalidraw/excalidraw": ["./src/excalidraw/index.tsx"],
            "@excalidraw/excalidraw/*": ["./src/excalidraw/*"],
            "@excalidraw/laser-pointer": ["./src/laser-pointer/src/index.ts"],
            "@excalidraw/laser-pointer/*": ["./src/laser-pointer/src/*"],
            "@excalidraw/math": ["./src/math/src/index.ts"],
            "@excalidraw/math/*": ["./src/math/src/*"],
            "@excalidraw/utils": ["./src/utils/src/index.ts"],
            "@excalidraw/utils/*": ["./src/utils/src/*"],
            "@excalidraw/fractional-indexing": ["./src/fractional-indexing/src/index.ts"],
            "@excalidraw/fractional-indexing/*": ["./src/fractional-indexing/src/*"],
          },
        },
        include: ["src/**/*.ts", "src/**/*.tsx"],
      },
      null,
      2
    )
  );
  meta(dir, {
    label: "Real world: Excalidraw (application-shaped React/TSX component tree)",
    category: "real-world",
    kind: "real-world",
    source: "https://github.com/excalidraw/excalidraw (commit e160ff7, packages/{common,element,math,utils,laser-pointer,fractional-indexing,excalidraw})",
  });
}

function main() {
  setupTypeScriptCompiler();
  console.log("set up 21-real-typescript-compiler");
  setupReactiveAndValidation();
  console.log("set up 22-real-reactive-and-validation");
  setupBackendAndUtilities();
  console.log("set up 23-real-backend-and-utilities");
  setupApplicationShaped();
  console.log("set up 26-real-application-excalidraw");
}

main();
