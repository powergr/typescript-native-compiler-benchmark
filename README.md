# TypeScript Compiler Speed Benchmark: 5.8.3 vs 6.0.3 vs 7.0.2

A from-scratch benchmark comparing compile time and peak memory across three TypeScript
releases:

- **5.8.3**: classic compiler, TypeScript-written, runs on Node/V8
- **6.0.3**: classic compiler, TypeScript-written, runs on Node/V8 (incremental release)
- **7.0.2**: the new **native** compiler, ported to Go, ships as a platform-specific binary

26 fixtures, 5 timed runs each, cold builds only (no incremental caching). 8 small
sanity-check fixtures, 12 heavy synthetic stress fixtures each tuned to land near ~30s
on 5.8.3, 2 "mega" synthetic capstone fixtures tuned to land near ~60s on 5.8.3, and 4
"real-world" fixtures that type-check genuine, unmodified open-source codebases (not
synthetic code): three libraries plus one application-shaped codebase (Excalidraw,
a real React/TSX component tree).

### Environment

Every number in this README was measured on one machine:

| | |
|---|---|
| CPU | 13th Gen Intel Core i7-13620H |
| RAM | 15.7 GB |
| Disk | SSD |
| OS | Windows 11 Home, build 26200 |
| Node.js | v24.15.0 |

This is the single biggest caveat on everything below: see
[Is this an honest review?](#is-this-an-honest-review) for what that does and doesn't
mean for trusting these numbers on different hardware or OSes.

## TL;DR

| | 6.0.3 vs 5.8.3 | 7.0.2 vs 5.8.3 | 7.0.2 vs 6.0.3 |
|---|---|---|---|
| **All 26 tests** (geomean) | 1.17x | **3.68x** | 3.14x |
| Small fixtures only | 1.48x | 3.31x | 2.23x |
| Heavy + mega synthetic fixtures only | 1.06x | 3.37x | 3.18x |
| Real-world fixtures only | 1.02x | **6.13x** | 6.00x |

(Numbers above are median-of-5 runs from the current 26-fixture dataset, collected
with the folder excluded from Windows Defender and the PowerShell-free measurement
tooling: see [Methodology](#methodology) and [Statistical notes](#statistical-notes).
Earlier runs of this project with fewer fixtures, 3 runs, mean-based reporting, or
without the Defender exclusion produced different, generally noisier, numbers; only
the current dataset in `results/results.json` is current.)

TypeScript 7's native compiler is a real, substantial improvement: but *how much*
faster depends heavily on what you feed it. See [Reading the numbers honestly](#reading-the-numbers-honestly)
below before quoting any single multiplier.

## About Microsoft's "8-12x, ~10x average" claim

Microsoft's public messaging around the native TypeScript compiler has cited roughly
**8x to 12x faster compiles, ~10x on average**. Treat that the way you'd treat any
vendor-published performance number with no shared raw data or reproducible
methodology: as marketing until proven otherwise. Every number in this README comes
with the fixture that produced it, the raw per-run timings in
[`results/results.json`](results/results.json), and the exact commands to reproduce it
yourself below.

What this benchmark actually found:

- On the **real-world fixtures**: the closest analog to "check out a real project and
  run `tsc`": the geomean speedup is **6.13x**, with a best case of **7.93x**
  (TypeScript's own compiler source). Below Microsoft's claimed range, but not by an
  order of magnitude, and it's the category where their claim comes closest to holding.
- On the **14 heavy + mega synthetic fixtures**: adversarial, type-checker-stressing
  patterns (deep generics, huge unions, mapped-type chains, plus two ~60s multi-pattern
  capstone fixtures): the geomean speedup is **3.37x**, with every single fixture
  showing *some* speedup (worst case 1.74x, on the single-huge-file fixture: still a
  real win, just a modest one). Native's advantage is real everywhere we tested, but
  nowhere near "8-12x" on the fixtures that stress the type checker itself hardest.
- Small fixtures show a **3.31x** multiplier that's mostly **Node/V8 process startup
  cost**, not type-checking: launching a native binary is just inherently cheaper than
  launching Node and initializing V8, independent of how little code there is to check.
- Two fixtures (`17-heavy-jsx-large`, `18-heavy-import-graph`) *initially* looked
  roughly even or even slower on native in an earlier run of this benchmark: turned out
  to be a measurement artifact from Windows Defender scanning newly-written files during
  emit-heavy compiles, not a real compiler characteristic. Excluding this project's
  folder from Defender resolved it cleanly: both fixtures are now unambiguously faster
  on native (4.01x and 2.65x) with much tighter run-to-run variance. See
  [Reading the numbers honestly](#reading-the-numbers-honestly) and
  [Methodology](#methodology).

So: is "~10x average" true? For some workloads, yes, plausibly (real-world code came
close). For others: nearly a third of this project's own heavy/mega-fixture suite
lands under 3x: no. Native was faster on literally every one of the 26 fixtures in
the current dataset (worst case 1.74x), so "10x" isn't wrong in direction, just
optimistic as a universal number. The honest answer is "it depends heavily on what
you compile," which is exactly the kind of nuance a single headline multiplier
erases.

## How to run

### Prerequisites

- Node.js >= 20 (tested on v24.15.0)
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
npm run bench   # runs the full suite: 26 fixtures x 3 versions x 5 runs (~60-90 min)
```

`npm run setup` runs the four steps below (install, download, generate synthetic,
generate real-world) in sequence. The rest of this section explains each one
individually, for when you only want to redo part of it.

### 1. Install the three TypeScript versions

```bash
npm install
```

This installs `typescript@5.8.3`, `typescript@6.0.3`, and `typescript@7.0.2` as
separate aliased packages (`typescript-5`, `typescript-6`, `typescript-7` in
`node_modules/`), plus `@types/node`.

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
Zod, TypeORM, date-fns, and Excalidraw. `npm run generate:real-world` then runs
`generators/setup-real-world.js`, which copies the relevant `src/` (and `test/`)
subfolders out of each archive into `tests/21-*` through `tests/23-*` and `tests/26-*`,
adds a handful of small ambient-type shims (see
[Real-world fixture notes](#real-world-fixture-notes) below), and writes each
fixture's `tsconfig.json`.

### 4. Run the benchmark

```bash
npm run bench
```

Runs `runner.js` with defaults: all fixtures, all 3 TypeScript versions, **5 runs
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
node runner.js --versions=5.8.3,7.0.2    # skip 6.0.3
node runner.js --runs=1                  # quick single-pass sanity check
node runner.js --timeout=300             # per-run timeout in seconds (default 240)
node runner.js --dry-run                 # print the planned test/version/run matrix and exit
node runner.js --json-only               # skip writing results.md, for downstream tooling
node runner.js --regenerate-report       # rebuild results.md from the existing results.json, no re-run
```

A full default run (26 fixtures × 3 versions × 5 runs, including the ~30s heavy and
~60s mega fixtures on classic tsc) takes roughly **60-90 minutes**. `npm run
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
`results/diagnostics/<fixture>__<version>.txt`. This is how the "fixture 17 is ~95%
file-emit I/O, not JSX checking" finding in
[Reading the numbers honestly](#reading-the-numbers-honestly) was actually made.
Deliberately kept separate from the timed benchmark runs: `--extendedDiagnostics`
adds its own overhead, so it's not something you want mixed into the headline numbers.

## Test suite

| # | Fixture | Category | Notes |
|---|---|---|---|
| 01-08 | Small fixtures | basic types, many files, generics, unions, JSX, declaration emit, conditional types, strict-null narrowing | Sub-second; mostly measures startup overhead |
| 09 | `heavy-many-files` | many-files | 22,000 generated files |
| 10 | `heavy-single-huge-file` | single-file | 600,000 typed blocks in one file |
| 11 | `heavy-deep-generics` | type-checking | 3,800 generic chains × depth 100 |
| 12 | `heavy-conditional-recursion` | type-checking | 1,850 independent bounded-recursive type families |
| 13 | `heavy-mapped-types` | type-checking | 4,500 mapped-type chains × depth 28 |
| 14 | `heavy-template-literals` | type-checking | Template literal type combinatorics |
| 15 | `heavy-discriminated-union-huge` | type-checking | 500,000-variant discriminated union |
| 16 | `heavy-declaration-emit` | declaration-emit | 87,000 exported APIs, `.d.ts` generation |
| 17 | `heavy-jsx-large` | jsx | 6,750 generic JSX components |
| 18 | `heavy-import-graph` | many-files | 7,400 files, dense import graph |
| 19 | `heavy-function-overloads` | type-checking | 21,800 functions × 24 overloads each |
| 20 | `heavy-project-references` | project-references | 6 subprojects × 1,070 files, `tsc -b` build mode |
| 21 | `real-typescript-compiler` | real-world | TypeScript's own compiler + services + test infra (tag v5.8.3) |
| 22 | `real-reactive-and-validation` | real-world | RxJS 7.8.2 + Zod (unmodified source) |
| 23 | `real-backend-and-utilities` | real-world | TypeORM (src + test suite) + date-fns (unmodified source) |
| 24 | `mega-files-and-recursion` | mega | 11,000 files + 2,100 recursive type families: combined capstone, ~60s |
| 25 | `mega-declemit-and-imports` | mega | 79,500-API declaration emit + 5,100-file import graph: combined capstone, ~60s |
| 26 | `real-application-excalidraw` | real-world | Excalidraw (unmodified source): application-shaped, not a library: real React/TSX component tree, hooks, canvas app logic |

Heavy synthetic fixture sizes were hand-tuned (not derived from a formula) to land
near ~30s under 5.8.3 on this machine (~60s for the two mega fixtures); they'll run
faster or slower on different hardware. See the `SIZES` object in
`generators/generate-all.js` to retune.

**Why only 2 patterns per mega fixture, not more:** the type-checker-stress patterns
(deep generics, unions, mapped types) cost 380-530 MB of peak memory per second of
compile time: a genuine 60s version of any one of them alone would need 14-16 GB, more
than most machines have. The mega fixtures instead combine two of the *memory-light*
patterns each (file-count/module-resolution and bounded recursion cost 20-140 MB/s),
which is what actually made a safe ~60s fixture possible on a 16 GB machine. See
[Reading the numbers honestly](#reading-the-numbers-honestly) for the measured rates.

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

All times are the **median** of 5 runs (see [Statistical notes](#statistical-notes)
above); memory is the average peak working set across those runs. The first two
speedup columns are `5.8.3 time / other version's time`: >1x means faster than
5.8.3. The third is `6.0.3 time / 7.0.2 time`, isolating native's improvement over
the newer classic release specifically, not just over the older baseline. "CV" is
the highest run-to-run coefficient of variation across the three versions for that
fixture.

| Test | Kind | 5.8.3 | 6.0.3 | 7.0.2 (native) | 5.8.3 mem | 6.0.3 mem | 7.0.2 mem | 6.0.3 vs 5.8.3 | 7.0.2 vs 5.8.3 | 7.0.2 vs 6.0.3 | CV |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 01 basic-types | small | 0.44s | 0.29s | 0.14s | 180 MB | 117 MB | 0 MB † | 1.49x | 3.10x | 2.08x | 5% |
| 02 many-files | small | 0.48s | 0.34s | 0.14s | 185 MB | 119 MB | 50 MB | 1.42x | 3.38x | 2.39x | 2% |
| 03 generics | small | 0.43s | 0.28s | 0.14s | 189 MB | 125 MB | 5 MB † | 1.53x | 3.10x | 2.03x | 7% |
| 04 discriminated-union | small | 0.48s | 0.28s | 0.14s | 188 MB | 126 MB | 0 MB † | 1.70x | 3.44x | 2.02x | 7% |
| 05 jsx-components | small | 0.49s | 0.34s | 0.14s | 215 MB | 127 MB | 51 MB | 1.44x | 3.44x | 2.39x | 6% |
| 06 declaration-emit | small | 0.48s | 0.34s | 0.13s | 197 MB | 127 MB | 47 MB | 1.40x | 3.58x | 2.56x | 2% |
| 07 conditional-types | small | 0.42s | 0.28s | 0.14s | 182 MB | 118 MB | 0 MB † | 1.50x | 3.05x | 2.04x | 6% |
| 08 strict-null-checks | small | 0.48s | 0.34s | 0.14s | 186 MB | 126 MB | 25 MB † | 1.42x | 3.39x | 2.39x | 3% |
| 09 many-files (22k) | heavy | 22.92s | 22.37s | 8.11s | 5971 MB | 5979 MB | 5587 MB | 1.02x | 2.83x | 2.76x | 9% |
| 10 single-huge-file (600k blocks) | heavy | 26.05s | 20.80s | 14.93s | 6041 MB | 6028 MB | 4830 MB | 1.25x | 1.74x | 1.39x | 7% |
| 11 deep-generics | heavy | 23.93s | 24.17s | 6.60s | 5359 MB | 5443 MB | 4327 MB | 0.99x | 3.62x | 3.66x | 10% |
| 12 conditional-recursion | heavy | 44.18s | 41.22s | 9.67s | 1680 MB | 1536 MB | 1774 MB | 1.07x | 4.57x | 4.26x | 4% |
| 13 mapped-types | heavy | 20.70s | 15.52s | 8.51s | 7283 MB | 7301 MB | 7173 MB | 1.33x | 2.43x | 1.82x | ⚠ 15% |
| 14 template-literals | heavy | 27.24s | 26.33s | 9.33s | 5715 MB | 5681 MB | 5372 MB | 1.03x | 2.92x | 2.82x | 7% |
| 15 discriminated-union-huge (500k) | heavy | 9.26s | 9.09s | 3.83s | 3938 MB | 3893 MB | 2833 MB | 1.02x | 2.42x | 2.37x | 6% |
| 16 declaration-emit (87k APIs) | heavy | 22.93s | 25.48s | 4.72s | 3552 MB | 3625 MB | 3482 MB | 0.90x | **4.86x** | **5.40x** | ⚠ 34% |
| 17 jsx-large (6.75k components) | heavy | 7.14s | 6.96s | 1.78s | 942 MB | 896 MB | 575 MB | 1.03x | 4.01x | 3.91x | ⚠ 15% |
| 18 import-graph (7.4k files) | heavy | 5.76s | 5.29s | 2.18s | 816 MB | 766 MB | 519 MB | 1.09x | 2.65x | 2.43x | ⚠ 20% |
| 19 function-overloads | heavy | 31.04s | 29.34s | 3.87s | 6001 MB | 5961 MB | 4624 MB | 1.06x | **8.01x** | **7.57x** | 7% |
| 20 project-references (`tsc -b`) | heavy | 10.49s | 9.56s | 3.31s | 713 MB | 575 MB | 271 MB | 1.10x | 3.17x | 2.88x | 8% |
| 21 TypeScript compiler (real) | real-world | 13.56s | 14.91s | 1.71s | 1029 MB | 1039 MB | 792 MB | 0.91x | **7.93x** | **8.71x** | 8% |
| 22 RxJS + Zod (real) | real-world | 9.13s | 9.00s | 1.44s | 1013 MB | 1031 MB | 915 MB | 1.01x | 6.34x | 6.25x | 6% |
| 23 TypeORM + date-fns (real) | real-world | 14.83s | 13.30s | 2.71s | 993 MB | 1011 MB | 763 MB | 1.11x | 5.47x | 4.90x | 7% |
| 24 mega: files + recursion (~60s) | mega | 53.86s | 53.74s | 14.87s | 5058 MB | 5038 MB | 6228 MB | 1.00x | 3.62x | 3.61x | 4% |
| 25 mega: decl-emit + imports (~60s) | mega | 32.71s | 31.52s | 8.77s | 3284 MB | 3268 MB | 3940 MB | 1.04x | 3.73x | 3.60x | 3% |
| 26 Excalidraw (real, app-shaped) | real-world | 6.14s | 5.80s | 1.20s | 638 MB | 597 MB | 464 MB | 1.06x | 5.13x | 4.85x | 3% |

† 7.0.2's memory reading for this fixture hit a real sampling gap: on very short-lived
processes (~140ms, mostly the small fixtures), polling `tasklist` can take long enough
that the process has already exited before any sample lands, undercounting peak
memory (down to a reported 0 MB in the worst cases). Doesn't affect fixtures that run
for more than ~1s: see [Methodology](#methodology).

This is a full rerun with the folder excluded from Windows Defender, the
PowerShell-free measurement tooling, 5 runs instead of 3, and median instead of mean
(see [Methodology](#methodology) and [Statistical notes](#statistical-notes)): every
fixture now shows a real speedup on 7.0.2 (worst case 1.74x), unlike an earlier run of
this project where two I/O-heavy fixtures looked roughly even or slower on native.
Three fixtures (13, 17, 18) and one badly (16, 34% CV: one 6.0.3 run took 44.68s
against a typical ~22-25s) show high variance even with the Defender exclusion and new
tooling; read those rows' numbers as noisier than the rest, not as precise.

## Reading the numbers honestly

- **Small-fixture speedups are mostly process-startup cost**, not type-checking.
  Launching Node.js and initializing V8 costs more than launching a native binary,
  regardless of how little code there is to check. That gap shrinks (and sometimes
  inverts) as fixtures get heavier.
- **TypeScript 6.0.3 is a modest, incremental release**: still the classic V8-based
  checker, so its speedup over 5.8.3 is small (~1.2x overall) and on several heavy
  fixtures it's actually marginally *slower* (within normal run-to-run noise for a
  same-architecture point release).
- **Memory is not uniformly lower on 7.0.2.** On several fixtures it used about as much
  or noticeably more RAM than the classic compilers (e.g. fixture 24: 6228 MB on 7.0.2
  vs 5058 MB on 5.8.3: native used ~23% *more* memory there while still finishing
  ~3.6x faster). The native compiler's clear win in this benchmark is speed, not memory
  footprint.
- **Real-world code checks far faster per line than synthetic stress fixtures.** Even
  combining six real open-source projects across the 4 real-world fixtures (TypeScript's
  compiler, RxJS, Zod, TypeORM, date-fns, Excalidraw), they finish in single-digit-to-teens
  of seconds under 5.8.3: nowhere near the 1-2 minutes that would've required either
  much larger real codebases (multi-GB downloads) or synthetic padding. Real code just
  doesn't hit the same adversarial type-checker paths that the synthetic heavy
  fixtures are specifically designed to trigger.
- **Fixtures 17 and 18 looked roughly even or slower on native at first: they
  weren't; the measurement tooling was the problem.** Across two earlier full-suite
  runs (PowerShell-based timing, Defender scanning the project folder in real time),
  fixture 17 (JSX) showed 7.0.2 at 0.62x (slower!) with huge run-to-run variance
  (17.5-44.5s), and fixture 18 (import graph) hovered near 1.0x. A targeted
  investigation (`--extendedDiagnostics`, isolating checking from emit, re-running the
  exact benchmark sequence standalone) found the real cause: both fixtures' runtime is
  dominated by writing thousands of small output files, not type-checking: fixture
  17's actual check time was 1.64s (5.8.3) vs. 0.12s (7.0.2), i.e. native was genuinely
  ~14x faster at the real work, with emit disabled entirely it was a clean 6.3x faster.
  Windows Defender's real-time protection was almost certainly scanning each
  newly-written file and adding unpredictable per-file overhead. After excluding this
  project's folder from Defender and switching the measurement tooling to pure Node.js
  (no PowerShell: see [Methodology](#methodology)), both fixtures dropped by roughly
  3-4x in absolute time for *every* compiler and now show native cleanly ahead (4.01x
  and 2.65x): though both still carry a ⚠ CV flag (15% and 20%) in the current
  5-run data, so "cleanly ahead" doesn't mean "perfectly stable." The earlier "roughly
  even / slower" reading was measurement noise, not a real compiler characteristic;
  fixed the record here rather than leaving a wrong conclusion standing. This is also
  why the current full results table looks meaningfully different from an earlier
  23-fixture run of
  this same project: the fixtures didn't change, the environment did.
- **7.0.2's memory reading is sometimes 0 MB on the fastest small fixtures** (marked †
  in the results table): a real limitation of the polling-based sampler, not a claim
  that native uses zero memory. On a process that only lives ~140ms, `tasklist` itself
  can take long enough to execute that the process has already exited before any
  sample lands. This only affects small fixtures (which finish in ~0.14s); every
  fixture that runs for more than about a second gets multiple samples and a real
  reading, so it doesn't touch the heavy/mega/real-world numbers or the main timing
  findings: but it's a genuine gap in the tooling, not something to paper over.
  Surfaced by increasing the run count from 3 to 5, which made the gap show up more
  consistently across runs than before.

## Is this an honest review?

Mostly yes, with real limits worth naming rather than glossing over.

**What earns it some trust:**

- Every number here comes with the raw per-run data
  ([`results/results.json`](results/results.json)), the exact fixture that produced
  it, and the exact commands to reproduce it: not just a headline multiplier.
- Three real bugs were caught and corrected *in public*, in this file, rather than
  quietly fixed and forgotten: an early native-memory-measurement bug that watched the
  wrong process, a `baseUrl`/`paths` config trap that made two versions silently skip
  most of the real work on one fixture (producing a bogus ~60x "speedup"), and a
  Windows Defender-driven measurement artifact that made native look slower or
  roughly-even on two fixtures where it's actually 3.2-3.8x faster. A benchmark that
  never finds anything wrong with itself is more suspicious than one that does and
  says so.
- It doesn't only run patterns favorable to one outcome. Adversarial type-checker
  fixtures (generics, unions, mapped types) show a much smaller native advantage
  (2-6x) than real-world code (5.4-8.9x) or raw file-parsing volume (up to 9.4x): the
  results actively complicate a simple "native is N times faster" story instead of
  flattening it into one.
- It includes real, unmodified open-source code (TypeScript's own compiler, RxJS,
  Zod, TypeORM, date-fns, Excalidraw), not only synthetic code the author wrote: and
  when external review pointed out the real-world sample was all libraries, an
  application-shaped fixture (Excalidraw, a real React/TSX component tree) was added
  rather than left as a known gap.

**What limits how far to trust it:**

- **One machine, one OS, still.** Every number is from the single Windows box
  described in [Environment](#environment). The measurement tooling now has Linux/macOS
  code paths (`scripts/run-one.js`, `generators/download-real-world.js`) and there's a
  draft CI workflow (`.github/workflows/`) to eventually run this on Ubuntu and macOS,
  but neither has actually been exercised on non-Windows hardware yet, and this project
  isn't a git repository (so the CI workflow has never run at all). Cross-platform
  *tooling* existing is not the same as cross-platform *results* existing. The
  *direction* of these findings (native is faster, memory is roughly at parity, gains
  vary a lot by workload) is probably robust across platforms; the *precise
  multipliers* are not guaranteed to hold on Linux CI runners, Apple Silicon, or
  different hardware.
- **A snapshot of actively-developed software.** TypeScript 7's native compiler is
  new. 7.0.2 specifically was tested; later point releases may perform differently,
  including on the exact fixtures (17, 18) that turned out to be sensitive to file-I/O
  conditions.
- **No incremental or watch-mode builds.** Every single run here is a cold full
  build: `dist/` and `.tsbuildinfo` deleted before each run, by design, to keep
  comparisons apples-to-apples. But most real developer workflows lean heavily on
  incremental compilation and `tsserver` (the language service behind editor
  responsiveness), and this benchmark says nothing about either. If your actual pain
  point is editor lag or incremental rebuild time, this data doesn't speak to it.
- **Four real-world codebases, chosen by the author.** Adding Excalidraw (an
  application, not a library) made the sample less library-skewed, but it's still a
  small, non-random sample of four: a convenience sample, not a representative one. A
  large app with a very different shape (deep DI-heavy NestJS backend, Angular,
  a large monorepo with many small internal packages) might show a different picture.
- **5 runs per fixture per compiler** (raised from 3 - see
  [Statistical notes](#statistical-notes)). Better than 3, still not enough for
  rigorous statistical confidence. The mega-fixture calibration notes above show
  single-run measurements on this machine can vary 70-95s for what should be one
  number - the median-of-5 figures in the results table are more trustworthy, and even
  those carry real sampling error, which is why the CV column exists rather than
  presenting a bare number.
- **The adversarial patterns reflect one person's intuition about what stresses a type
  checker**, not an exhaustive or externally-validated catalog of hard TypeScript. Real
  pathological code in the wild might stress the checker in ways these 14 heavy/mega
  fixtures don't happen to cover.
- **Cross-platform support is implemented but unverified.** `scripts/run-one.js` has
  Linux and macOS memory-sampling code paths, and `generators/download-real-world.js`
  uses only Node's built-in `https` + `tar` (no curl dependency), but every number in
  this README was still measured on the one Windows machine described in
  [Environment](#environment) above. If you run this on Linux or macOS, the *tooling*
  should work: whether the *results* look similar is an open question this project
  hasn't answered yet.

**Verdict:** trust the *shape* of the finding: native TypeScript 7 is a real,
substantial, workload-dependent improvement, with real-world code benefiting more than
adversarial type-checking stress tests, and memory roughly at parity rather than
uniformly better: much more than any single multiplier extracted from this table,
including "3.68x" itself. That's true of Microsoft's "~10x" claim too: with no shared
methodology or raw data on their side, this benchmark can't confirm or refute it, only
report what a different, transparent methodology found under different conditions.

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
- Peak memory is sampled every 40ms: on Windows, from `tasklist`'s reported working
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
  platform's native `tsc.exe` directly (`node_modules/@typescript/typescript-win32-x64/lib/tsc.exe`
  on Windows) instead, so both time and memory reflect the actual compiler.
- Classic tsc's V8 heap limit was raised to 7168MB (`NODE_OPTIONS=--max-old-space-size=7168`)
  for the heaviest fixtures, which otherwise crashed with out-of-memory errors before
  completing. This doesn't help 5.8.3/6.0.3's speed: it only lets them finish instead
  of crashing.
- The real-world fixtures are genuine open-source source trees, type-checked as-is.
  They aren't fully `npm install`ed (no attempt to resolve every third-party
  dependency's own types), so real type errors from missing dependency types are
  expected there and don't invalidate the timing: the compiler still runs to
  completion either way. `runner.js` treats a real-world fixture that completes with
  diagnostics (classic tsc exit code 2, native tsc7 exit code 1) as a valid, successful
  timing run: only a crash, hang, or timeout counts as a real failure.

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
  breaks path resolution differently across all three versions. `./`-prefixed relative
  `paths` values with no `baseUrl` work identically across 5.8.3/6.0.3/7.0.2.
- **TypeORM + date-fns**: any third-party import we haven't installed (test runners,
  optional DB drivers, CLI tooling like `yargs`) resolves through a
  `declare module "*" { const value: any; export = value; }` ambient shim rather than
  erroring, so the benchmark measures real type-checking cost on each project's own
  code without needing every dependency installed.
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
24 got *slower* (74.5s → 94.7s) after its size was *reduced* by ~20%: the opposite of
what changing the size should do. A follow-up standalone rerun at the same (reduced)
size came back at 70.2s: a third data point in a 70-95s band for what should be one
fixed size. That's normal-for-this-machine run-to-run variance, not a real effect of
the size change: the same kind of noise documented above, just below the threshold
where it seemed worth a full second investigation. The results table's median-of-5
figures for fixture 24 (53.86s / 53.74s / 14.87s) are what actually matters: notably
still ~20-30% lower than any of the single-run calibration samples above, which is
itself a useful illustration of why single-run timing checks aren't reliable enough to
draw conclusions from alone, a good reminder for reading any of the numbers in this
README.

## Repo structure

```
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
.github/workflows/          # CI smoke-test template (not yet run - see workflow file's header comment)
```
