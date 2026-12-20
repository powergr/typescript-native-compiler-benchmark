# TypeScript Compiler Speed Benchmark: 5.8.3 vs 6.0.3 vs 7.0.2 vs 7.1.2

A from-scratch benchmark comparing compile time and peak memory across four TypeScript
releases:

- **5.8.3**: classic compiler, TypeScript-written, runs on Node/V8
- **6.0.3**: the last classic release, runs on Node/V8
- **7.0.2**: the first **native** compiler, ported to Go, ships as a platform-specific binary
- **7.1.2**: the following native release

26 fixtures, 5 timed runs each, cold builds only (no incremental caching). 8 small
sanity-check fixtures, 12 heavy synthetic stress fixtures, 2 "mega" synthetic capstone
fixtures, and 4 "real-world" fixtures that type-check genuine, unmodified open-source
codebases: TypeScript's compiler, RxJS, Zod, TypeORM, date-fns and Excalidraw.

## Environment

All four versions were measured in one run on 19 December 2026:

|         |                               |
| ------- | ----------------------------- |
| CPU     | 13th Gen Intel Core i7-13620H |
| RAM     | 15.7 GB                       |
| Disk    | SSD                           |
| OS      | Windows 11 Home, build 26300  |
| Node.js | v24.22.0                      |

This is the single biggest caveat on everything below: see
[Is this an honest review?](#is-this-an-honest-review).

## TL;DR

These are geometric mean speedups, and higher is faster.

**These figures predate a fairness fix, so rerun before quoting them.** Only 5.8.3 was loading
`@types/node` in most fixtures, which made its speedup comparisons look better for the others.
On the small fixtures, the 6.0.3 lead almost disappears once that is switched off.

|                        | 6.0.3 vs 5.8.3 | 7.0.2 vs 5.8.3 | 7.1.2 vs 5.8.3 | 7.1.2 vs 7.0.2 |
| ---------------------- | -------------- | -------------- | -------------- | -------------- |
| **All 26 tests**       | 1.15x          | 5.40x          | **5.77x**      | 1.07x          |
| Small fixtures         | 1.50x          | 7.18x          | 7.67x          | 1.07x          |
| Heavy + mega synthetic | 1.03x          | 4.20x          | 4.06x          | 0.97x          |
| Real-world             | 0.98x          | 7.37x          | **11.13x**     | 1.51x          |

- On real-world code, 7.1.2 averages above 10x. Three of the four fixtures clear it.
- Peak memory on the 18 large fixtures: 7.0.2 used 0.83x of 5.8.3, and 7.1.2 used 0.56x.
- **One regression:** fixture 15, a 500,000-member union, takes 46.09s on 7.1.2 against 4.38s
  on 7.0.2.
- That one fixture explains the 0.97x for heavy and mega. Without it, 7.1.2 is about 1.16x
  faster than 7.0.2 there.
- The August 2026 run of this project reported 3.68x for 7.0.2. Read
  [Why the numbers moved](#why-the-numbers-moved) before comparing.

The August three-version results are kept in
[`results/results-3way-2026-08-20.md`](results/results-3way-2026-08-20.md).

## About Microsoft's "8-12x, ~10x average" claim

Microsoft has cited roughly **8x to 12x faster compiles** for the native compiler. This
project checks that with fixtures anyone can run, raw per-run timings in
[`results/results.json`](results/results.json), and the commands below.

- **Real-world fixtures:** 7.0.2 averages 7.37x and 7.1.2 averages 11.13x.
- **Heavy and mega synthetic fixtures:** both land near 4x, well short of the claim.
- **Small fixtures:** above 7x, but that is mostly Node/V8 startup cost.

So "~10x" is a fair description of real code on 7.1.2, and optimistic as a universal number.

## How to run

### Prerequisites

- Node.js >= 20 (tested on v24.22.0)
- A bash-compatible shell (e.g. Git Bash / the VS Code integrated terminal on
  Windows). Everything runs as plain `node ...` commands: no PowerShell required for
  the benchmark itself (see the one narrow exception in [Methodology](#methodology)).
  Timing/memory measurement (`scripts/run-one.js`) is cross-platform: Windows uses
  `tasklist`, Linux reads `/proc/<pid>/status` (`VmHWM`), macOS polls `ps -o rss=`. The
  Linux/macOS paths are implemented but **not yet verified on real Linux/macOS
  hardware**: this project has only actually been run on Windows so far. If you try
  it on Linux or macOS, please check `scripts/run-one.js`'s output looks sane
  (`node scripts/run-one.js node -p '["--version"]' .` should print JSON with a
  plausible `peakMemoryBytes`) and report back if something's off.
- `tar` on `PATH` (present by default on Windows 10 1803+, macOS, and Linux): used
  to extract the real-world fixtures' source archives.
- ~2 GB free disk (real-world source archives + generated synthetic fixtures)
- ~8 GB free RAM (the heaviest synthetic fixtures peak around 6-7.5 GB per compiler
  process)

### Quick start

```bash
npm run setup   # installs deps, downloads + extracts real-world source, generates all fixtures
npm run bench   # runs the full suite: 26 fixtures x 4 versions x 5 runs (~100 min)
```

`npm run setup` runs the four steps below (install, download, generate synthetic,
generate real-world) in sequence. The rest of this section explains each one
individually, for when you only want to redo part of it.

### 1. Install the four TypeScript versions

```bash
npm install
```

This installs `typescript@5.8.3`, `typescript@6.0.3`, `typescript@7.0.2`, and
`typescript@7.1.2` as separate aliased packages (`typescript-5`, `typescript-6`,
`typescript-7`, `typescript-7-1` in `node_modules/`), plus `@types/node`.

### 2. Generate the 22 synthetic fixtures

```bash
npm run generate
```

Runs `generators/generate-all.js`, which (re)writes all `tests/01-*` through
`tests/20-*` fixtures plus the two ~60s "mega" fixtures (`tests/24-*`, `tests/25-*`)
from scratch. Size knobs for every fixture live in the `SIZES` object at the top of
that file (with rationale comments for each) if you want to retune them for a
different machine.

### 3. Set up the 4 real-world fixtures

These type-check genuine open-source source, not generated code, so they need to be
downloaded first: as plain read-only archive snapshots from `codeload.github.com`, no
`git clone`, nothing executed:

```bash
node generators/download-real-world.js   # cross-platform: Node's https + `tar`, no curl needed
npm run generate:real-world
```

The downloader is idempotent (skips archives already present; pass `--force` to
redownload) and fetches TypeScript's own compiler source (tag v5.8.3), RxJS (7.8.2),
Zod, TypeORM, date-fns, and Excalidraw. The last four are pinned to the commits of
20 August 2026, so everyone times the same code. `npm run generate:real-world` then runs
`generators/setup-real-world.js`, which copies the relevant `src/` (and `test/`)
subfolders out of each archive into `tests/21-*` through `tests/23-*` and `tests/26-*`,
adds a handful of small ambient-type shims (see
[Real-world fixture notes](#real-world-fixture-notes) below), and writes each
fixture's `tsconfig.json`.

### 4. Run the benchmark

```bash
npm run bench
```

Runs `runner.js` with defaults: all fixtures, all 4 TypeScript versions, **5 runs
each** (up from 3 in an earlier version of this project: see
[Statistical notes](#statistical-notes)), 240s timeout per run. Results are written
incrementally (after each fixture) to [`results/results.json`](results/results.json)
(full raw data: every run's elapsed time, peak memory, exit code) and
[`results/results.md`](results/results.md) (a summary table with median, min-max, and
a coefficient-of-variation column).

Useful flags:

```bash
node runner.js --only=heavy              # substring-match test folder names
node runner.js --only=21-real            # just one real-world fixture
node runner.js --versions=5.8.3,7.0.2    # just 5.8.3 and 7.0.2
node runner.js --runs=1                  # quick single-pass sanity check
node runner.js --timeout=300             # per-run timeout in seconds (default 240)
node runner.js --dry-run                 # print the planned test/version/run matrix and exit
node runner.js --json-only               # skip writing results.md, for downstream tooling
node runner.js --regenerate-report       # rebuild results.md from the existing results.json, no re-run
```

Runs using `--only`, `--versions` or fewer than 5 runs write to `results/results-partial.json`
and `.md`. The published results stay untouched.

A full default run (26 fixtures × 4 versions × 5 runs) took about **100 minutes** on the
machine above. `npm run
bench:quick` runs everything once instead of 5 times, for a faster (but noisier)
sanity check. `npm run bench:dry-run` just prints the planned matrix without running
anything.

At startup, `runner.js` also does a one-time check (Windows only) for whether this
folder is excluded from Windows Defender's real-time scanning, and warns if it isn't
or can't be verified: see [Methodology](#methodology) for why that matters.

### 5. Clean up build artifacts

```bash
npm run clean
```

Removes any leftover `dist/` output directories and `.tsbuildinfo` files under
`tests/` (the runner already does this before/after every run: this is just for
manual cleanup).

### 6. (Optional) Capture phase-level diagnostics for the interesting fixtures

```bash
npm run diagnostics -- --only=17-heavy,18-heavy   # or omit --only for every fixture
```

Runs `tsc --extendedDiagnostics` once per fixture per version and saves the raw
phase-level breakdown (parse/bind/check/emit time, memory, instantiation counts) to
`results/diagnostics/<fixture>__<version>.txt`. This is how fixture 17 was found to be
about 95% file-emit I/O rather than JSX checking.
Deliberately kept separate from the timed benchmark runs: `--extendedDiagnostics`
adds its own overhead, so it's not something you want mixed into the headline numbers.

## Test suite

| #     | Fixture                          | Category                                                                                                   | Notes                                                                                                                     |
| ----- | -------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 01-08 | Small fixtures                   | basic types, many files, generics, unions, JSX, declaration emit, conditional types, strict-null narrowing | Sub-second; mostly measures startup overhead                                                                              |
| 09    | `heavy-many-files`               | many-files                                                                                                 | 22,000 generated files                                                                                                    |
| 10    | `heavy-single-huge-file`         | single-file                                                                                                | 600,000 typed blocks in one file                                                                                          |
| 11    | `heavy-deep-generics`            | type-checking                                                                                              | 3,800 generic chains × depth 100                                                                                          |
| 12    | `heavy-conditional-recursion`    | type-checking                                                                                              | 1,850 independent bounded-recursive type families                                                                         |
| 13    | `heavy-mapped-types`             | type-checking                                                                                              | 4,500 mapped-type chains × depth 28                                                                                       |
| 14    | `heavy-template-literals`        | type-checking                                                                                              | Template literal type combinatorics                                                                                       |
| 15    | `heavy-discriminated-union-huge` | type-checking                                                                                              | 500,000-variant discriminated union                                                                                       |
| 16    | `heavy-declaration-emit`         | declaration-emit                                                                                           | 87,000 exported APIs, `.d.ts` generation                                                                                  |
| 17    | `heavy-jsx-large`                | jsx                                                                                                        | 6,750 generic JSX components                                                                                              |
| 18    | `heavy-import-graph`             | many-files                                                                                                 | 7,400 files, dense import graph                                                                                           |
| 19    | `heavy-function-overloads`       | type-checking                                                                                              | 21,800 functions × 24 overloads each                                                                                      |
| 20    | `heavy-project-references`       | project-references                                                                                         | 6 subprojects × 1,070 files, `tsc -b` build mode                                                                          |
| 21    | `real-typescript-compiler`       | real-world                                                                                                 | TypeScript's own compiler + services + test infra (tag v5.8.3)                                                            |
| 22    | `real-reactive-and-validation`   | real-world                                                                                                 | RxJS 7.8.2 + Zod (unmodified source)                                                                                      |
| 23    | `real-backend-and-utilities`     | real-world                                                                                                 | TypeORM (src + test suite) + date-fns (unmodified source)                                                                 |
| 24    | `mega-files-and-recursion`       | mega                                                                                                       | 11,000 files + 2,100 recursive type families: combined capstone, ~60s                                                     |
| 25    | `mega-declemit-and-imports`      | mega                                                                                                       | 79,500-API declaration emit + 5,100-file import graph: combined capstone, ~60s                                            |
| 26    | `real-application-excalidraw`    | real-world                                                                                                 | Excalidraw (unmodified source): application-shaped, not a library: real React/TSX component tree, hooks, canvas app logic |

Heavy synthetic fixture sizes were hand-tuned (not derived from a formula) to land
near ~30s under 5.8.3 on this machine (~60s for the two mega fixtures); they'll run
faster or slower on different hardware. See the `SIZES` object in
`generators/generate-all.js` to retune.

**Why only 2 patterns per mega fixture, not more:** the type-checker-stress patterns
(deep generics, unions, mapped types) cost 380-530 MB of peak memory per second of
compile time: a genuine 60s version of any one of them alone would need 14-16 GB, more
than most machines have. The mega fixtures instead combine two of the _memory-light_
patterns each (file-count/module-resolution and bounded recursion cost 20-140 MB/s),
which is what actually made a safe ~60s fixture possible on a 16 GB machine. The measured
rates are in the `SIZES` comments in `generators/generate-all.js`.

## Statistical notes

An earlier version of this project defaulted to 3 runs per fixture and reported the
mean. During calibration of the mega fixtures, single-run measurements of the exact
same fixture size were observed to swing 70-95s: a reminder that 3 samples isn't much
to trust a precise number from, especially for the longer-running fixtures. Changes
made in response:

- **Default runs is now 5**, not 3.
- **The reported time is the median, not the mean.** The mean gets pulled around by
  the occasional slow outlier run in a way the median resists: with only 5 samples
  this matters more than it would with, say, 50.
- **A coefficient-of-variation (CV) column is in the results table.** CV is `stddev /
mean`, expressed as a percentage - unitless, so a fixture that normally runs 0.5s and
  one that normally runs 60s are comparable on the same "how noisy is this" scale. Rows
  with CV above 15% get a ⚠ marker. This project does not auto-filter outliers or
  discard runs - if a fixture is noisy, the CV column says so, and you can decide how
  much to trust that row's number yourself, rather than a script quietly deciding for
  you.

## Full results

Times are the **median** of 5 runs. Memory is the **highest** peak working set across those
runs, and "n/a" means the process exited before a sample landed. "CV" is the worst
run-to-run coefficient of variation across the four versions, with ⚠ above 15%.

| Test                              | Kind       | 5.8.3  | 6.0.3  | 7.0.2  | 7.1.2  | 5.8.3 mem | 6.0.3 mem | 7.0.2 mem | 7.1.2 mem | 7.0.2 vs 5.8.3 | 7.1.2 vs 5.8.3 | 7.1.2 vs 7.0.2 | CV    |
| --------------------------------- | ---------- | ------ | ------ | ------ | ------ | --------- | --------- | --------- | --------- | -------------- | -------------- | -------------- | ----- |
| 01-small-basic-types              | small      | 0.42s  | 0.27s  | 0.06s  | 0.05s  | 182 MB    | 121 MB    | n/a       | n/a       | 7.32x          | 7.72x          | 1.05x          | 8%    |
| 02-small-many-files               | small      | 0.45s  | 0.31s  | 0.07s  | 0.07s  | 193 MB    | 120 MB    | n/a       | n/a       | 6.19x          | 6.86x          | 1.11x          | 3%    |
| 03-small-generics                 | small      | 0.42s  | 0.28s  | 0.06s  | 0.05s  | 180 MB    | 121 MB    | n/a       | n/a       | 7.33x          | 7.88x          | 1.08x          | 3%    |
| 04-small-discriminated-union      | small      | 0.42s  | 0.28s  | 0.06s  | 0.05s  | 179 MB    | 128 MB    | n/a       | n/a       | 7.48x          | 7.98x          | 1.07x          | 2%    |
| 05-small-jsx-components           | small      | 0.48s  | 0.33s  | 0.07s  | 0.06s  | 225 MB    | 154 MB    | n/a       | n/a       | 7.30x          | 7.84x          | 1.07x          | 2%    |
| 06-small-declaration-emit         | small      | 0.47s  | 0.33s  | 0.06s  | 0.06s  | 204 MB    | 138 MB    | n/a       | n/a       | 7.52x          | 7.91x          | 1.05x          | 2%    |
| 07-small-conditional-types        | small      | 0.40s  | 0.25s  | 0.06s  | 0.05s  | 192 MB    | 122 MB    | n/a       | n/a       | 7.07x          | 7.68x          | 1.09x          | 2%    |
| 08-small-strict-null-checks       | small      | 0.44s  | 0.30s  | 0.06s  | 0.06s  | 193 MB    | 132 MB    | n/a       | n/a       | 7.37x          | 7.59x          | 1.03x          | 5%    |
| 09-heavy-many-files               | heavy      | 34.13s | 34.48s | 10.32s | 8.18s  | 5939 MB   | 5688 MB   | 5871 MB   | 3851 MB   | 3.31x          | 4.17x          | 1.26x          | 9%    |
| 10-heavy-single-huge-file         | heavy      | 42.74s | 33.84s | 13.38s | 11.03s | 5904 MB   | 5867 MB   | 4831 MB   | 3720 MB   | 3.19x          | 3.87x          | 1.21x          | ⚠ 23% |
| 11-heavy-deep-generics            | heavy      | 25.09s | 25.04s | 4.96s  | 3.56s  | 5394 MB   | 5506 MB   | 4533 MB   | 3080 MB   | 5.06x          | 7.05x          | 1.39x          | 4%    |
| 12-heavy-conditional-recursion    | heavy      | 44.33s | 45.34s | 8.17s  | 8.18s  | 1762 MB   | 1562 MB   | 1789 MB   | 701 MB    | 5.43x          | 5.42x          | 1.00x          | 6%    |
| 13-heavy-mapped-types             | heavy      | 22.74s | 21.58s | 9.98s  | 6.48s  | 7292 MB   | 7310 MB   | 7453 MB   | 6161 MB   | 2.28x          | 3.51x          | 1.54x          | 6%    |
| 14-heavy-template-literals        | heavy      | 28.71s | 29.72s | 10.22s | 7.20s  | 5719 MB   | 5675 MB   | 5505 MB   | 4928 MB   | 2.81x          | 3.98x          | 1.42x          | 4%    |
| 15-heavy-discriminated-union-huge | heavy      | 12.57s | 12.33s | 4.38s  | 46.09s | 3944 MB   | 3899 MB   | 2883 MB   | 2356 MB   | 2.87x          | 0.27x          | 0.10x          | 3%    |
| 16-heavy-declaration-emit         | heavy      | 34.14s | 31.80s | 3.96s  | 3.80s  | 3604 MB   | 3724 MB   | 3621 MB   | 2614 MB   | 8.61x          | 8.97x          | 1.04x          | 4%    |
| 17-heavy-jsx-large                | heavy      | 8.39s  | 8.08s  | 1.89s  | 1.84s  | 938 MB    | 894 MB    | 578 MB    | 461 MB    | 4.43x          | 4.56x          | 1.03x          | 10%   |
| 18-heavy-import-graph             | heavy      | 7.72s  | 6.84s  | 2.11s  | 2.03s  | 807 MB    | 775 MB    | 557 MB    | 441 MB    | 3.66x          | 3.81x          | 1.04x          | 10%   |
| 19-heavy-function-overloads       | heavy      | 30.73s | 28.86s | 3.88s  | 3.06s  | 6035 MB   | 5966 MB   | 4624 MB   | 3475 MB   | 7.93x          | 10.05x         | 1.27x          | 3%    |
| 20-heavy-project-references       | heavy      | 10.15s | 9.57s  | 3.29s  | 3.32s  | 743 MB    | 577 MB    | 307 MB    | 251 MB    | 3.08x          | 3.06x          | 0.99x          | 9%    |
| 21-real-typescript-compiler       | real-world | 13.09s | 12.05s | 1.71s  | 1.18s  | 1030 MB   | 1044 MB   | 788 MB    | 518 MB    | 7.67x          | 11.08x         | 1.45x          | 10%   |
| 22-real-reactive-and-validation   | real-world | 8.09s  | 10.26s | 1.64s  | 0.88s  | 1025 MB   | 1041 MB   | 930 MB    | 455 MB    | 4.95x          | 9.21x          | 1.86x          | 15%   |
| 23-real-backend-and-utilities     | real-world | 13.83s | 13.50s | 1.67s  | 1.20s  | 1002 MB   | 1035 MB   | 785 MB    | 499 MB    | 8.28x          | 11.52x         | 1.39x          | 7%    |
| 24-mega-files-and-recursion       | heavy      | 65.26s | 81.79s | 15.87s | 15.34s | 5060 MB   | 5036 MB   | 6313 MB   | 2996 MB   | 4.11x          | 4.25x          | 1.03x          | 11%   |
| 25-mega-declemit-and-imports      | heavy      | 51.00s | 48.24s | 7.24s  | 7.43s  | 3462 MB   | 3534 MB   | 4012 MB   | 2822 MB   | 7.04x          | 6.86x          | 0.97x          | 8%    |
| 26-real-application-excalidraw    | real-world | 8.20s  | 7.80s  | 0.88s  | 0.63s  | 641 MB    | 601 MB    | 465 MB    | 267 MB    | 9.37x          | 13.05x         | 1.39x          | 9%    |

## Reading the numbers honestly

### Fixture 15: the union regression in 7.1.2

With `--noEmit`, check time went from 2.89s (7.0.2) to 39.17s (7.1.2). Generated unions of
the same shape show the gap growing with size (single runs, check time only):

| Union members | 7.0.2 | 7.1.2  |
| ------------- | ----- | ------ |
| 50,000        | 0.38s | 0.58s  |
| 100,000       | 0.58s | 1.83s  |
| 200,000       | 2.26s | 6.70s  |
| 400,000       | 5.93s | 26.00s |

The cause is not known.

### Same work in both native versions

Synthetic fixtures report zero errors on 7.0.2 and 7.1.2. Real-world fixtures report identical
error counts (187, 1063, 6416, 1506). One Excalidraw error changed from TS2589 to TS5114.
Planted type mistakes in copies of fixtures 12, 13 and 24 were caught by both.

### Why the numbers moved

| 7.0.2 vs 5.8.3 | August 2026 | December 2026 |
| -------------- | ----------- | ------------- |
| All 26         | 3.68x       | 5.40x         |
| Small          | 3.31x       | 7.18x         |
| Heavy + mega   | 3.37x       | 4.20x         |
| Real-world     | 6.13x       | 7.37x         |

- **A bug in the timer.** The Windows memory reader called `tasklist` synchronously, about 120ms per
  call, which blocked Node. Fast runs could not be timed below that. Small native fixtures read
  about 0.14s in August and about 0.06s now. The reader is asynchronous now.
- **The classic compiler ran slower on several heavy fixtures.** On heavy and mega, 5.8.3 took
  1.22x as long as in August, while 7.0.2 averaged about the same. Fixture 10 took 26s in
  August, 42s in this run and 34s in a later single rerun. The cause is not known. Node and
  Windows were both updated in between.
- **Cross-check:** dividing August's 5.8.3 times by today's native times gives 4.91x (7.0.2)
  and 5.24x (7.1.2), or 7.25x and 10.95x on real-world code.

Compare versions within one run, not across runs.

### Other things to keep in mind

- **Small-fixture speedups are mostly process startup**, not type-checking.
- **Emit-heavy fixtures need an antivirus exclusion.** Without one, Windows Defender scanning
  new output files added large, compiler-independent delays.
- **Exit codes now differ.** With type errors, 7.0.2 exited 1 and 7.1.2 exits 2.

## Is this an honest review?

Mostly yes, with real limits.

**What earns it some trust:**

- Raw per-run data, the fixtures and the commands are all here.
- Five bugs in this project's own setup were found and are described here: a memory reading
  taken from the launcher instead of the native binary, a `baseUrl` trap that produced a bogus
  ~60x, a Defender measurement artifact, a faulty check for the Defender exclusion, and the
  timer bug above.
- The stress fixtures show a _smaller_ native advantage than real code, and one shows a
  regression. The suite does not only produce flattering results.

**What limits how far to trust it:**

- **One machine, one OS.** Linux and macOS code paths exist but have not been verified on real
  hardware. The same machine also behaved differently in August and December.
- **Only cold builds count.** Nothing here measures incremental builds, watch mode or editor
  responsiveness.
- **Four real-world fixtures**, chosen by the author. That is a convenience sample.
- **5 runs per fixture** is a modest sample. Fixture 10 is noisy on both native versions.
- **The stress patterns reflect one person's idea** of what strains a type checker.

## Methodology

- Every fixture ran **5 times per compiler**; `dist/` output and `.tsbuildinfo` files
  were deleted before every single run, so every run is a cold full build, never an
  incremental no-op.
- This project's folder is **excluded from Windows Defender's real-time scanning**.
  Without that exclusion, fixtures that write many small output files show large,
  compiler-independent run-to-run variance: see [Reading the numbers honestly](#reading-the-numbers-honestly).
  If you clone this repo elsewhere and don't add the same exclusion, expect noisier
  numbers on the emit-heavy fixtures (09, 16-18, 24, 25) specifically. `runner.js` now
  does a one-time best-effort check for this at startup and warns if the folder isn't
  excluded (or if it can't tell: reading Defender's exclusion list itself requires an
  elevated shell, which the benchmark deliberately doesn't require).
- Peak memory is polled, about every 120ms on Windows because each `tasklist` call takes that
  long, and every 40ms elsewhere. The readings come on Windows from `tasklist`'s reported working
  set for the compiler process's real PID (`child_process.spawn().pid`, not Git Bash's
  `$!`: the latter is an MSYS-internal PID that `tasklist` can't look up); on Linux,
  from `/proc/<pid>/status`'s `VmHWM` (the kernel already tracks this as a true
  lifetime peak, no polling-derived max needed); on macOS, from polling `ps -o rss=`
  the same way as Windows. No PowerShell is used anywhere in the timed benchmark path;
  the one exception is the Defender-exclusion check above, which runs once at startup,
  not per-run, and only on Windows. See `scripts/run-one.js`.
- TypeScript 7's own `bin/tsc` is a thin Node.js dispatcher that `execFileSync`s a
  separate native (Go-compiled) binary. Measuring that dispatcher process would only
  show ~40MB of Node.js overhead, not the real compiler: this benchmark invokes the
  platform's native binary directly (for example
  `node_modules/@typescript/typescript-win32-x64/lib/tsc.exe` on Windows) instead, so both time and memory reflect the actual compiler.
- Classic tsc's V8 heap limit was raised to 7168MB (`NODE_OPTIONS=--max-old-space-size=7168`)
  for the heaviest fixtures, which otherwise crashed with out-of-memory errors before
  completing. This doesn't help 5.8.3/6.0.3's speed: it only lets them finish instead
  of crashing.
- The real-world fixtures are genuine open-source source trees, type-checked as-is.
  They aren't fully `npm install`ed (no attempt to resolve every third-party
  dependency's own types), so real type errors from missing dependency types are
  expected there and don't invalidate the timing: the compiler still runs to
  completion either way. `runner.js` treats a real-world fixture that completes with
  diagnostics (classic tsc exit code 2, 7.0.2 exit code 1, 7.1.2 exit code 2) as a valid, successful
  timing run. It must have printed diagnostics and no panic, so a crash, hang or timeout
  still counts as a real failure.

### Real-world fixture notes

- **TypeScript compiler**: `diagnosticInformationMap.generated.ts` is normally produced
  by TypeScript's own build step (from `diagnosticMessages.json`) and isn't checked
  into source: it's stubbed out so the ~190k lines of real hand-written logic that
  reference `Diagnostics.*` still type-check in full. `harness`/`testRunner` use
  mocha's ambient test globals (`describe`, `it`, ...) without importing them, so
  those are declared as ambient globals too.
- **RxJS + Zod**: `rxjs`'s `master` branch turned out to be an in-progress rewrite
  depending on an unpublished experimental `Observable` polyfill package, so this
  fixture uses the last stable `7.8.2` tag instead. Zod's own test suite imports
  itself by package subpath (`zod`, `zod/v3`, ...) the way a real workspace-linked
  project would: those are mapped back to the local copy of Zod's own source via
  `paths` in the fixture's `tsconfig.json`. **`baseUrl` is not used**: it's deprecated
  in TS 6 and removed in TS 7, and using it (even with the `ignoreDeprecations` escape
  hatch TS 6 suggests, which TS 5.8.3 doesn't even recognize as a valid option) silently
  breaks path resolution differently across the three versions tested at the time. `./`-prefixed relative
  `paths` values with no `baseUrl` work identically across 5.8.3/6.0.3/7.0.2/7.1.2.
- **TypeORM + date-fns**: any third-party import we haven't installed (test runners,
  optional DB drivers, CLI tooling like `yargs`) resolves through a
  `declare module "*" { const value: any; export = value; }` ambient shim. The shim only
  goes so far. Named imports such as `expect` and `describe` still report errors, and so do
  `should` assertions that nothing sets up. Fixture 23 reports 6,416 errors on every version,
  so it is not how a healthy project type-checks.
- **Excalidraw** (added to cover application-shaped code, not just libraries: see
  [Is this an honest review?](#is-this-an-honest-review)): copies the `common`,
  `element`, `math`, `utils`, `laser-pointer`, `fractional-indexing`, and `excalidraw`
  packages, mapping their `@excalidraw/*` internal workspace imports back to the local
  copies via `paths` (mirroring the mapping Excalidraw's own
  `packages/tsconfig.base.json` already ships). `jsx: "react-jsx"` (the automatic
  runtime) resolves JSX element types through a global `JSX` namespace rather than a
  regular module import, so, unlike everything else in this fixture, it isn't
  covered by the wildcard module shim and needs its own small ambient declaration
  (`src/_jsx-and-test-globals.d.ts`, which also covers vitest's test globals).

### Mega fixture calibration note

While sizing the two ~60s mega fixtures (24, 25), a single-run timing check of fixture
24 got _slower_ (74.5s → 94.7s) after its size was _reduced_ by ~20%: the opposite of
what changing the size should do. A follow-up standalone rerun at the same (reduced)
size came back at 70.2s: a third data point in a 70-95s band for what should be one
fixed size. That's normal-for-this-machine run-to-run variance, not a real effect of
the size change: the same kind of noise documented above, just below the threshold
where it seemed worth a full second investigation. The August results table's median-of-5
figures for fixture 24 (53.86s / 53.74s / 14.87s) are what actually matters: notably
still ~20-30% lower than any of the single-run calibration samples above, which is
itself a useful illustration of why single-run timing checks aren't reliable enough to
draw conclusions from alone, a good reminder for reading any of the numbers in this
README.

## Repo structure

```text
generators/
  generate-all.js         # builds the 22 synthetic fixtures (tests/01-20 + 24-25)
  download-real-world.js  # cross-platform: downloads + extracts the real-world source archives
  setup-real-world.js     # builds the 4 real-world fixtures (tests/21-23 + 26) from .real-world-src/
  blocks.js, lib.js       # shared codegen helpers
runner.js                  # orchestrates the timed benchmark, writes results/
scripts/
  run-one.js               # times + memory-profiles a single tsc invocation (cross-platform)
  capture-diagnostics.js   # captures --extendedDiagnostics per fixture/version, separate from timed runs
  clean.js                 # removes dist/ and .tsbuildinfo under tests/
tests/                      # generated fixtures (regenerate, don't hand-edit)
results/
  results.json              # full raw data (every run)
  results.md                 # summary table
  diagnostics/                # optional --extendedDiagnostics captures (see capture-diagnostics.js)
.real-world-src/            # downloaded archives + extracted source for real-world fixtures
.github/workflows/          # CI smoke test on Windows, Linux and macOS
```
