#!/usr/bin/env node
// Generates all 20 benchmark fixtures under tests/<NN-name>/.
// Size knobs are grouped in SIZES so heavy tests can be calibrated to ~30s on TS 5.8.3.

const path = require("path");
const { ensureCleanDir, writeFile, writeTsconfig, makeRng } = require("./lib");
const {
  interfaceBlock,
  genericChainAlias,
  discriminatedUnionVariant,
  overloadSet,
  templateLiteralUnion,
  mappedTypeChain,
} = require("./blocks");

const ROOT = path.join(__dirname, "..", "tests");

// ---- Size knobs ----
// Every "heavy*" knob was hand-tuned (not derived from a formula) by generating the
// fixture, timing a single run against TS 5.8.3, and adjusting: usually 3-5 rounds
// per fixture, since these patterns don't scale linearly and several early attempts
// either OOM'd (V8 heap capped at 7168MB: see runner.js RUN_ENV) or hit a compiler
// limit (see heavyRecursionFamilies below). If you're retuning for different
// hardware: pick ONE knob per fixture and adjust it in ~20% steps, re-timing each
// time: the ones marked "chains"/"files"/"families" scale roughly linearly with
// count; the ones involving nested depth (mapped-type chains, generic chains) do not.
const SIZES = {
  smallManyFiles: 60, // small fixtures aren't tuned to a time target - just "enough to be non-trivial, still <1s"
  smallJsxComponents: 40,
  smallDeclApiCount: 150,

  heavyManyFiles: 22000, // target: ~30s. Scales ~linearly with file count (182.7 MB/s, 09-heavy-many-files)
  heavyManyFilesLinesEach: 40,

  heavySingleFileRepeats: 600000, // repeated typed blocks in one file. target: ~30s (221.3 MB/s, 10-heavy-single-huge-file)

  heavyDeepGenericsChains: 3800, // number of independent generic-chain instantiations. target: ~30s (418.5 MB/s - one of the most memory-hungry patterns; see mega-fixture note below)
  heavyDeepGenericsDepth: 100,

  heavyRecursionFamilies: 1850, // independent recursive type families. target: ~30s (59.4 MB/s - cheap)
  heavyRecursionMaxDepth: 700, // per-family depth. Empirically found TS hits an internal instantiation
  // ceiling somewhere around depth ~2000-2800 for this specific recursive-tuple pattern (error TS2589) -
  // NOT a fixed documented limit, discovered by trial and error. 700 has comfortable margin below it.
  // Scaling this fixture up: prefer more families over more depth, to stay clear of that ceiling.

  heavyMappedInterfaceProps: 180,
  heavyMappedChains: 4500, // target: ~30s (528.0 MB/s - the most memory-hungry pattern in the whole suite)
  heavyMappedDepth: 28,

  heavyTemplateGroups: 4,
  heavyTemplateGroupSize: 17, // 17^4 = ~83k combinations per set - deliberately kept here; TS errors above
  // roughly 100k members in a single template-literal-type union, so scale via heavyTemplateSets instead
  // of groupSize/groups if you need more work.
  heavyTemplateSets: 190, // target: ~30s (242.8 MB/s)

  heavyUnionVariants: 500000, // target: ~30s (379.8 MB/s)
  heavyUnionExtraProps: 6,

  heavyDeclEmitApiCount: 87000, // target: ~30s (136.8 MB/s - emit-bound, not check-bound; see JSX/import-graph caveat in README)

  heavyJsxComponents: 6750, // target: ~30s, but this fixture's time is ~95% file-emit I/O, not
  // JSX checking (confirmed via --extendedDiagnostics) - see README's "Reading the numbers honestly"
  // before using this one's raw numbers as a "JSX type-checking speed" proxy.

  heavyImportGraphFiles: 7400, // target: ~30s (23.7 MB/s - the cheapest pattern in the suite besides project-references)
  heavyImportGraphFanout: 6,

  heavyOverloadFunctions: 21800, // target: ~30s (167.6 MB/s)
  heavyOverloadCountEach: 24,

  heavyProjectRefSubprojects: 6, // target: ~30s via `tsc -b` build mode (22.0 MB/s)
  heavyProjectRefFilesPerSub: 1070,

  // Mega tests (24, 25): ~60s capstone fixtures combining two dimensions each. Built
  // from the *memory-light* patterns only (many-files, conditional-recursion,
  // declaration-emit, import-graph all cost well under 200MB/s of compile time);
  // the type-checker-stress patterns (generics/unions/mapped-types) cost 380-530MB/s,
  // so a 60s version of any of those alone would need 14-16GB, more than this machine
  // has. See README's "Reading the numbers honestly" for the measured rates.
  megaAManyFiles: 11000,
  megaAManyFilesLinesEach: 40,
  megaARecursionFamilies: 2100,
  megaARecursionMaxDepth: 700,

  megaBDeclEmitApiCount: 79500,
  megaBImportGraphFiles: 5100,
  megaBImportGraphFanout: 6,
};

function meta(dir, obj) {
  writeFile(dir, "meta.json", JSON.stringify(obj, null, 2));
}

// ---------------------------------------------------------------------
// 1. small-basic-types
function genSmallBasicTypes() {
  const dir = path.join(ROOT, "01-small-basic-types");
  ensureCleanDir(dir);
  const rng = makeRng(1);
  const lines = [];
  for (let i = 0; i < 15; i++) {
    lines.push(interfaceBlock(`Basic${i}`, 8, rng));
    lines.push(
      `export function useBasic${i}(x: Basic${i}): Basic${i} { return { ...x }; }`
    );
  }
  writeFile(dir, "src/index.ts", lines.join("\n\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: "Small: basic interfaces & functions", category: "type-checking", kind: "small" });
}

// 2. small-many-files
function genSmallManyFiles() {
  const dir = path.join(ROOT, "02-small-many-files");
  ensureCleanDir(dir);
  const n = SIZES.smallManyFiles;
  const indexExports = [];
  for (let i = 0; i < n; i++) {
    writeFile(
      dir,
      `src/mod${i}.ts`,
      `export interface Mod${i}Data { id: number; name: string; }\nexport function makeMod${i}(id: number): Mod${i}Data { return { id, name: "mod${i}" }; }\n`
    );
    indexExports.push(`export * from "./mod${i}";`);
  }
  writeFile(dir, "src/index.ts", indexExports.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: `Small: ${n} independent files`, category: "many-files", kind: "small" });
}

// 3. small-generics
function genSmallGenerics() {
  const dir = path.join(ROOT, "03-small-generics");
  ensureCleanDir(dir);
  const lines = [];
  for (let i = 0; i < 8; i++) {
    lines.push(genericChainAlias(`Chain${i}`, 10));
    lines.push(`export type Chain${i}Result = Chain${i}_9<{ n: number }>;`);
  }
  writeFile(dir, "src/index.ts", lines.join("\n\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: "Small: generic type chains", category: "type-checking", kind: "small" });
}

// 4. small-discriminated-union
function genSmallDiscriminatedUnion() {
  const dir = path.join(ROOT, "04-small-discriminated-union");
  ensureCleanDir(dir);
  const n = 120;
  const variants = Array.from({ length: n }, (_, i) => discriminatedUnionVariant(i, 3));
  const lines = [`export type SmallUnion =\n  | ${variants.join("\n  | ")};`];
  lines.push(`export function handle(u: SmallUnion): string {
  switch (u.kind) {`);
  for (let i = 0; i < n; i++) {
    lines.push(`    case "variant${i}": return u.extra0;`);
  }
  lines.push(`  }
}`);
  writeFile(dir, "src/index.ts", lines.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: `Small: discriminated union (${n} variants)`, category: "type-checking", kind: "small" });
}

// 5. small-jsx-components
function genSmallJsx() {
  const dir = path.join(ROOT, "05-small-jsx-components");
  ensureCleanDir(dir);
  writeFile(
    dir,
    "src/jsx.d.ts",
    `export {};\ndeclare global {\n  namespace JSX {\n    interface Element { [key: string]: unknown }\n    interface IntrinsicElements { [name: string]: any }\n  }\n}\n`
  );
  writeFile(
    dir,
    "src/h.ts",
    `export function h(tag: any, props: any, ...children: any[]): any { return { tag, props, children }; }\n`
  );
  const n = SIZES.smallJsxComponents;
  for (let i = 0; i < n; i++) {
    writeFile(
      dir,
      `src/Comp${i}.tsx`,
      `import { h } from "./h";\nexport interface Comp${i}Props { title: string; count: number; }\nexport function Comp${i}(props: Comp${i}Props) {\n  return <div className="c${i}"><span>{props.title}</span><span>{props.count}</span></div>;\n}\n`
    );
  }
  writeTsconfig(dir, { jsx: "react", jsxFactory: "h" });
  meta(dir, { label: `Small: ${n} JSX components`, category: "jsx", kind: "small" });
}

// 6. small-declaration-emit
function genSmallDeclEmit() {
  const dir = path.join(ROOT, "06-small-declaration-emit");
  ensureCleanDir(dir);
  const n = SIZES.smallDeclApiCount;
  const lines = [];
  for (let i = 0; i < n; i++) {
    lines.push(
      `export interface Api${i}Options { a: number; b: string; c?: boolean; }\nexport function api${i}(opts: Api${i}Options): Promise<Api${i}Options> { return Promise.resolve(opts); }`
    );
  }
  writeFile(dir, "src/index.ts", lines.join("\n") + "\n");
  writeTsconfig(dir, { declaration: true, declarationMap: true });
  meta(dir, { label: `Small: declaration emit (${n} exports)`, category: "declaration-emit", kind: "small" });
}

// 7. small-conditional-types
function genSmallConditionalTypes() {
  const dir = path.join(ROOT, "07-small-conditional-types");
  ensureCleanDir(dir);
  const lines = [`type IsString<T> = T extends string ? true : false;`];
  for (let i = 0; i < 200; i++) {
    lines.push(`type Check${i} = IsString<${i % 2 === 0 ? "string" : "number"}>;`);
  }
  writeFile(dir, "src/index.ts", lines.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: "Small: conditional types", category: "type-checking", kind: "small" });
}

// 8. small-strict-null-checks
function genSmallStrictNulls() {
  const dir = path.join(ROOT, "08-small-strict-null-checks");
  ensureCleanDir(dir);
  const lines = [];
  for (let i = 0; i < 150; i++) {
    lines.push(
      `export function narrow${i}(x: string | number | null | undefined): string {\n  if (x === null || x === undefined) return "empty";\n  if (typeof x === "number") return x.toFixed(2);\n  return x.trim();\n}`
    );
  }
  writeFile(dir, "src/index.ts", lines.join("\n\n") + "\n");
  writeTsconfig(dir, { strictNullChecks: true });
  meta(dir, { label: "Small: strict null narrowing", category: "type-checking", kind: "small" });
}

// ---------------------------------------------------------------------
// 9. heavy-many-files
function genHeavyManyFiles() {
  const dir = path.join(ROOT, "09-heavy-many-files");
  ensureCleanDir(dir);
  const n = SIZES.heavyManyFiles;
  const linesEach = SIZES.heavyManyFilesLinesEach;
  const indexExports = [];
  for (let i = 0; i < n; i++) {
    const body = [];
    for (let j = 0; j < linesEach; j++) {
      body.push(
        `export interface F${i}T${j} { id: number; name: string; meta: Record<string, unknown>; }`
      );
    }
    writeFile(dir, `src/file${i}.ts`, body.join("\n") + "\n");
    indexExports.push(`export * from "./file${i}";`);
  }
  writeFile(dir, "src/index.ts", indexExports.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: `Heavy: ${n} files program`, category: "many-files", kind: "heavy" });
}

// 10. heavy-single-huge-file
function genHeavySingleHugeFile() {
  const dir = path.join(ROOT, "10-heavy-single-huge-file");
  ensureCleanDir(dir);
  const n = SIZES.heavySingleFileRepeats;
  const lines = [];
  for (let i = 0; i < n; i++) {
    lines.push(
      `interface I${i} { id: number; label: string; }\nfunction f${i}(x: I${i}): string { return x.label + x.id; }`
    );
  }
  writeFile(dir, "src/index.ts", lines.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: `Heavy: single file, ${n} typed blocks`, category: "single-file", kind: "heavy" });
}

// 11. heavy-deep-generics
function genHeavyDeepGenerics() {
  const dir = path.join(ROOT, "11-heavy-deep-generics");
  ensureCleanDir(dir);
  const count = SIZES.heavyDeepGenericsChains;
  const depth = SIZES.heavyDeepGenericsDepth;
  const filesCount = 10;
  const perFile = Math.ceil(count / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [];
    for (let i = 0; i < perFile; i++) {
      const idx = f * perFile + i;
      if (idx >= count) break;
      lines.push(genericChainAlias(`GC${idx}`, depth));
      lines.push(`export type GC${idx}Result = GC${idx}_${depth - 1}<{ n: number; f: ${idx} }>;`);
    }
    writeFile(dir, `src/gen${f}.ts`, lines.join("\n\n") + "\n");
  }
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: ${count} generic chains x depth ${depth}`,
    category: "type-checking",
    kind: "heavy",
  });
}

// 12. heavy-conditional-recursion
function genHeavyConditionalRecursion() {
  const dir = path.join(ROOT, "12-heavy-conditional-recursion");
  ensureCleanDir(dir);
  const families = SIZES.heavyRecursionFamilies;
  const maxDepth = SIZES.heavyRecursionMaxDepth; // kept well under TS's ~2700 structural-depth ceiling for this pattern
  // Each "family" is a structurally distinct (differently-named) recursive tuple-counting type.
  // TS can't share instantiation work across families, so total cost scales with families * maxDepth^2,
  // while no single instantiation ever approaches the depth limit that trips TS2589.
  const sharedLines = [
    "// Bounded-recursive \"count down\" tuple types used to stress the checker's recursive instantiation.",
  ];
  for (let fam = 0; fam < families; fam++) {
    sharedLines.push(
      `export type CountDown${fam}<N extends number, Acc extends unknown[] = []> =\n  Acc["length"] extends N ? Acc : CountDown${fam}<N, [...Acc, unknown]>;`
    );
  }
  writeFile(dir, "src/shared.ts", sharedLines.join("\n\n") + "\n");

  const filesCount = 10;
  const perFile = Math.ceil(families / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [];
    const familyIdxs = [];
    for (let i = 0; i < perFile; i++) {
      const fam = f * perFile + i;
      if (fam >= families) break;
      familyIdxs.push(fam);
    }
    lines.push(`import type { ${familyIdxs.map((fam) => `CountDown${fam}`).join(", ")} } from "./shared";`);
    for (const fam of familyIdxs) {
      // One near-max-depth instantiation per family: this is what makes the family expensive;
      // extra shallower samples would just burn TS's global instantiation budget for little added cost.
      lines.push(`export type R${fam} = CountDown${fam}<${maxDepth}>["length"];`);
    }
    writeFile(dir, `src/rec${f}.ts`, lines.join("\n") + "\n");
  }
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: ${families} independent recursive type families (depth up to ${maxDepth})`,
    category: "type-checking",
    kind: "heavy",
  });
}

// 13. heavy-mapped-types
function genHeavyMappedTypes() {
  const dir = path.join(ROOT, "13-heavy-mapped-types");
  ensureCleanDir(dir);
  const rng = makeRng(13);
  const props = SIZES.heavyMappedInterfaceProps;
  writeFile(dir, "src/base.ts", interfaceBlock("BigInterface", props, rng) + "\n");
  const chains = SIZES.heavyMappedChains;
  const depth = SIZES.heavyMappedDepth;
  const filesCount = 10;
  const perFile = Math.ceil(chains / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [`import type { BigInterface } from "./base";`];
    for (let i = 0; i < perFile; i++) {
      const idx = f * perFile + i;
      if (idx >= chains) break;
      lines.push(mappedTypeChain("BigInterface", `M${idx}`, depth));
      lines.push(`export type M${idx}Result = M${idx}_${depth - 1};`);
    }
    writeFile(dir, `src/mapped${f}.ts`, lines.join("\n\n") + "\n");
  }
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: ${chains} mapped-type chains x depth ${depth} over ${props}-prop interface`,
    category: "type-checking",
    kind: "heavy",
  });
}

// 14. heavy-template-literals
function genHeavyTemplateLiterals() {
  const dir = path.join(ROOT, "14-heavy-template-literals");
  ensureCleanDir(dir);
  const groups = SIZES.heavyTemplateGroups;
  const groupSize = SIZES.heavyTemplateGroupSize;
  const sets = SIZES.heavyTemplateSets;
  for (let s = 0; s < sets; s++) {
    const groupLists = Array.from({ length: groups }, (_, gi) =>
      Array.from({ length: groupSize }, (_, li) => `s${s}_${gi}_${li}`)
    );
    const lines = [templateLiteralUnion(`Tmpl${s}`, groupLists)];
    lines.push(`export function useTmpl${s}(x: Tmpl${s}): Tmpl${s} { return x; }`);
    writeFile(dir, `src/tmpl${s}.ts`, lines.join("\n\n") + "\n");
  }
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: template literal type combinatorics (${sets} sets, ${groupSize}^${groups} each)`,
    category: "type-checking",
    kind: "heavy",
  });
}

// 15. heavy-discriminated-union-huge
function genHeavyDiscriminatedUnionHuge() {
  const dir = path.join(ROOT, "15-heavy-discriminated-union-huge");
  ensureCleanDir(dir);
  const n = SIZES.heavyUnionVariants;
  const chunks = 10;
  const perChunk = Math.ceil(n / chunks);
  const variantFileParts = [];
  for (let c = 0; c < chunks; c++) {
    const variants = [];
    for (let i = 0; i < perChunk; i++) {
      const idx = c * perChunk + i;
      if (idx >= n) break;
      variants.push(discriminatedUnionVariant(idx, SIZES.heavyUnionExtraProps));
    }
    const partName = `UnionPart${c}`;
    writeFile(dir, `src/part${c}.ts`, `export type ${partName} =\n  | ${variants.join("\n  | ")};\n`);
    variantFileParts.push(partName);
  }
  const lines = variantFileParts.map((p, i) => `import type { ${p} } from "./part${i}";`);
  lines.push(`export type HugeUnion = ${variantFileParts.join(" | ")};`);
  lines.push(`export function handleHuge(u: HugeUnion): number { return u.id; }`);
  writeFile(dir, "src/index.ts", lines.join("\n") + "\n");
  writeTsconfig(dir, {});
  meta(dir, { label: `Heavy: discriminated union, ${n} variants`, category: "type-checking", kind: "heavy" });
}

// 16. heavy-declaration-emit
function genHeavyDeclEmit() {
  const dir = path.join(ROOT, "16-heavy-declaration-emit");
  ensureCleanDir(dir);
  const n = SIZES.heavyDeclEmitApiCount;
  const filesCount = 10;
  const perFile = Math.ceil(n / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [];
    for (let i = 0; i < perFile; i++) {
      const idx = f * perFile + i;
      if (idx >= n) break;
      lines.push(
        `export interface Api${idx}Options { a: number; b: string; c?: boolean; d: Record<string, unknown>; e: string[]; }\nexport class Service${idx} {\n  constructor(private opts: Api${idx}Options) {}\n  run(input: Api${idx}Options): Promise<Api${idx}Options> { return Promise.resolve({ ...this.opts, ...input }); }\n}`
      );
    }
    writeFile(dir, `src/api${f}.ts`, lines.join("\n\n") + "\n");
  }
  writeTsconfig(dir, { declaration: true, declarationMap: true, sourceMap: true });
  meta(dir, {
    label: `Heavy: declaration emit, ${n} exported APIs`,
    category: "declaration-emit",
    kind: "heavy",
  });
}

// 17. heavy-jsx-large
function genHeavyJsxLarge() {
  const dir = path.join(ROOT, "17-heavy-jsx-large");
  ensureCleanDir(dir);
  writeFile(
    dir,
    "src/jsx.d.ts",
    `export {};\ndeclare global {\n  namespace JSX {\n    interface Element { [key: string]: unknown }\n    interface IntrinsicElements { [name: string]: any }\n  }\n}\n`
  );
  writeFile(
    dir,
    "src/h.ts",
    `export function h(tag: any, props: any, ...children: any[]): any { return { tag, props, children }; }\n`
  );
  const n = SIZES.heavyJsxComponents;
  for (let i = 0; i < n; i++) {
    writeFile(
      dir,
      `src/Comp${i}.tsx`,
      `import { h } from "./h";\nexport interface Comp${i}Props<T = unknown> { title: string; count: number; data?: T; onSelect?: (item: T) => void; }\nexport function Comp${i}<T>(props: Comp${i}Props<T>) {\n  return <div className="c${i}"><header>{props.title}</header><section>{props.count}</section>{props.data ? <footer>{String(props.data)}</footer> : null}</div>;\n}\n`
    );
  }
  writeTsconfig(dir, { jsx: "react", jsxFactory: "h" });
  meta(dir, { label: `Heavy: ${n} generic JSX components`, category: "jsx", kind: "heavy" });
}

// 18. heavy-import-graph
function genHeavyImportGraph() {
  const dir = path.join(ROOT, "18-heavy-import-graph");
  ensureCleanDir(dir);
  const n = SIZES.heavyImportGraphFiles;
  const fanout = SIZES.heavyImportGraphFanout;
  const lookback = 200; // bound import depth: only import earlier files within this window
  const rng = makeRng(18);
  for (let i = 0; i < n; i++) {
    const targets = new Set();
    const windowStart = Math.max(0, i - lookback);
    for (let k = 0; k < fanout && i > windowStart; k++) {
      const target = windowStart + Math.floor(rng() * (i - windowStart));
      if (target !== i) targets.add(target);
    }
    const imports = [];
    const usages = [];
    for (const target of targets) {
      imports.push(`import { thing${target} } from "./node${target}";`);
      usages.push(`thing${target}()`);
    }
    const content = `${imports.join("\n")}\nexport interface Data${i} { id: number; refs: number[]; }\nexport function thing${i}(): Data${i} {\n  ${usages.length ? usages.join(";\n  ") + ";" : ""}\n  return { id: ${i}, refs: [${imports.length}] };\n}\n`;
    writeFile(dir, `src/node${i}.ts`, content);
  }
  writeFile(dir, "src/index.ts", `export * from "./node0";\n`);
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: import graph, ${n} files x fanout ${fanout}`,
    category: "many-files",
    kind: "heavy",
  });
}

// 19. heavy-function-overloads
function genHeavyFunctionOverloads() {
  const dir = path.join(ROOT, "19-heavy-function-overloads");
  ensureCleanDir(dir);
  const fnCount = SIZES.heavyOverloadFunctions;
  const overloadsEach = SIZES.heavyOverloadCountEach;
  const filesCount = 10;
  const perFile = Math.ceil(fnCount / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [];
    for (let i = 0; i < perFile; i++) {
      const idx = f * perFile + i;
      if (idx >= fnCount) break;
      lines.push(overloadSet(`fn${idx}`, overloadsEach));
    }
    writeFile(dir, `src/overloads${f}.ts`, lines.join("\n\n") + "\n");
  }
  writeTsconfig(dir, {});
  meta(dir, {
    label: `Heavy: ${fnCount} functions x ${overloadsEach} overloads`,
    category: "type-checking",
    kind: "heavy",
  });
}

// 20. heavy-project-references (uses `tsc -b`)
function genHeavyProjectReferences() {
  const dir = path.join(ROOT, "20-heavy-project-references");
  ensureCleanDir(dir);
  const subCount = SIZES.heavyProjectRefSubprojects;
  const filesPerSub = SIZES.heavyProjectRefFilesPerSub;

  const refs = [];
  for (let s = 0; s < subCount; s++) {
    const subDir = `packages/pkg${s}`;
    const exportsList = [];
    for (let i = 0; i < filesPerSub; i++) {
      writeFile(
        dir,
        `${subDir}/src/mod${i}.ts`,
        `export interface Pkg${s}Mod${i} { id: number; label: string; }\nexport function make${i}(id: number): Pkg${s}Mod${i} { return { id, label: "pkg${s}-${i}" }; }\n`
      );
      exportsList.push(`export * from "./mod${i}";`);
    }
    writeFile(dir, `${subDir}/src/index.ts`, exportsList.join("\n") + "\n");
    const deps = s > 0 ? [{ path: `../pkg${s - 1}` }] : [];
    if (s > 0) {
      writeFile(
        dir,
        `${subDir}/src/index.ts`,
        `import * as prev from "../../pkg${s - 1}/src/index";\nexport const dep${s} = prev;\n` +
          exportsList.join("\n") +
          "\n"
      );
    }
    writeFile(
      dir,
      `${subDir}/tsconfig.json`,
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "ES2022",
            moduleResolution: "bundler",
            strict: true,
            skipLibCheck: true,
            composite: true,
            declaration: true,
            outDir: "dist",
            rootDir: "src",
          },
          include: ["src/**/*.ts"],
          references: deps,
        },
        null,
        2
      )
    );
    refs.push({ path: `./${subDir}` });
  }
  writeFile(
    dir,
    "tsconfig.json",
    JSON.stringify(
      {
        files: [],
        references: refs,
      },
      null,
      2
    )
  );
  meta(dir, {
    label: `Heavy: project references, ${subCount} subprojects x ${filesPerSub} files`,
    category: "project-references",
    kind: "heavy",
    buildMode: true,
  });
}

// ---------------------------------------------------------------------
// 24. mega-files-and-recursion (~60s capstone: many-files + conditional-recursion)
function genMegaFilesAndRecursion() {
  const dir = path.join(ROOT, "24-mega-files-and-recursion");
  ensureCleanDir(dir);

  // -- many-files component --
  const n = SIZES.megaAManyFiles;
  const linesEach = SIZES.megaAManyFilesLinesEach;
  const filesIndexExports = [];
  for (let i = 0; i < n; i++) {
    const body = [];
    for (let j = 0; j < linesEach; j++) {
      body.push(`export interface F${i}T${j} { id: number; name: string; meta: Record<string, unknown>; }`);
    }
    writeFile(dir, `src/many-files/file${i}.ts`, body.join("\n") + "\n");
    filesIndexExports.push(`export * from "./file${i}";`);
  }
  writeFile(dir, "src/many-files/index.ts", filesIndexExports.join("\n") + "\n");

  // -- conditional-recursion component --
  const families = SIZES.megaARecursionFamilies;
  const maxDepth = SIZES.megaARecursionMaxDepth;
  const sharedLines = [
    "// Bounded-recursive \"count down\" tuple types used to stress the checker's recursive instantiation.",
  ];
  for (let fam = 0; fam < families; fam++) {
    sharedLines.push(
      `export type CountDown${fam}<N extends number, Acc extends unknown[] = []> =\n  Acc["length"] extends N ? Acc : CountDown${fam}<N, [...Acc, unknown]>;`
    );
  }
  writeFile(dir, "src/recursion/shared.ts", sharedLines.join("\n\n") + "\n");
  const filesCount = 10;
  const perFile = Math.ceil(families / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const familyIdxs = [];
    for (let i = 0; i < perFile; i++) {
      const fam = f * perFile + i;
      if (fam >= families) break;
      familyIdxs.push(fam);
    }
    const lines = [`import type { ${familyIdxs.map((fam) => `CountDown${fam}`).join(", ")} } from "./shared";`];
    for (const fam of familyIdxs) {
      lines.push(`export type R${fam} = CountDown${fam}<${maxDepth}>["length"];`);
    }
    writeFile(dir, `src/recursion/rec${f}.ts`, lines.join("\n") + "\n");
  }

  writeTsconfig(dir, {});
  meta(dir, {
    label: `Mega: ${n} files (${linesEach} interfaces each) + ${families} recursive type families (depth ${maxDepth})`,
    category: "mega",
    kind: "heavy",
  });
}

// 25. mega-declemit-and-imports (~60s capstone: declaration emit + import graph)
function genMegaDeclEmitAndImports() {
  const dir = path.join(ROOT, "25-mega-declemit-and-imports");
  ensureCleanDir(dir);

  // -- declaration-emit component --
  const apiCount = SIZES.megaBDeclEmitApiCount;
  const filesCount = 10;
  const perFile = Math.ceil(apiCount / filesCount);
  for (let f = 0; f < filesCount; f++) {
    const lines = [];
    for (let i = 0; i < perFile; i++) {
      const idx = f * perFile + i;
      if (idx >= apiCount) break;
      lines.push(
        `export interface Api${idx}Options { a: number; b: string; c?: boolean; d: Record<string, unknown>; e: string[]; }\nexport class Service${idx} {\n  constructor(private opts: Api${idx}Options) {}\n  run(input: Api${idx}Options): Promise<Api${idx}Options> { return Promise.resolve({ ...this.opts, ...input }); }\n}`
      );
    }
    writeFile(dir, `src/decl-emit/api${f}.ts`, lines.join("\n\n") + "\n");
  }

  // -- import-graph component --
  const n = SIZES.megaBImportGraphFiles;
  const fanout = SIZES.megaBImportGraphFanout;
  const lookback = 200;
  const rng = makeRng(25);
  for (let i = 0; i < n; i++) {
    const targets = new Set();
    const windowStart = Math.max(0, i - lookback);
    for (let k = 0; k < fanout && i > windowStart; k++) {
      const target = windowStart + Math.floor(rng() * (i - windowStart));
      if (target !== i) targets.add(target);
    }
    const imports = [];
    const usages = [];
    for (const target of targets) {
      imports.push(`import { thing${target} } from "./node${target}";`);
      usages.push(`thing${target}()`);
    }
    const content = `${imports.join("\n")}\nexport interface Data${i} { id: number; refs: number[]; }\nexport function thing${i}(): Data${i} {\n  ${usages.length ? usages.join(";\n  ") + ";" : ""}\n  return { id: ${i}, refs: [${imports.length}] };\n}\n`;
    writeFile(dir, `src/import-graph/node${i}.ts`, content);
  }
  writeFile(dir, "src/import-graph/index.ts", `export * from "./node0";\n`);

  writeTsconfig(dir, { declaration: true, declarationMap: true, sourceMap: true });
  meta(dir, {
    label: `Mega: declaration emit (${apiCount} APIs) + import graph (${n} files x fanout ${fanout})`,
    category: "mega",
    kind: "heavy",
  });
}

const GENERATORS = [
  genSmallBasicTypes,
  genSmallManyFiles,
  genSmallGenerics,
  genSmallDiscriminatedUnion,
  genSmallJsx,
  genSmallDeclEmit,
  genSmallConditionalTypes,
  genSmallStrictNulls,
  genHeavyManyFiles,
  genHeavySingleHugeFile,
  genHeavyDeepGenerics,
  genHeavyConditionalRecursion,
  genHeavyMappedTypes,
  genHeavyTemplateLiterals,
  genHeavyDiscriminatedUnionHuge,
  genHeavyDeclEmit,
  genHeavyJsxLarge,
  genHeavyImportGraph,
  genHeavyFunctionOverloads,
  genHeavyProjectReferences,
  genMegaFilesAndRecursion,
  genMegaDeclEmitAndImports,
];

function main() {
  const only = process.argv[2] ? process.argv.slice(2) : null;
  for (const gen of GENERATORS) {
    if (only && !only.some((o) => gen.name.toLowerCase().includes(o.toLowerCase()))) continue;
    const start = Date.now();
    gen();
    console.log(`generated ${gen.name} in ${Date.now() - start}ms`);
  }
}

main();
