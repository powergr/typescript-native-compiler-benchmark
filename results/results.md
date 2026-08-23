# TypeScript 5.8.3 vs 6.0.3 vs 7.0.2 (native): Compile Speed Benchmark

Generated: 2026-08-20T12:47:33.662Z

Time cells are **median** (min–max) over 5 runs, not the mean: the mean is more sensitive to the occasional slow outlier run. "CV" is the highest run-to-run coefficient of variation across versions for that fixture; ⚠ marks CV > 0.15 (i.e. runs typically swung more than 15% from the mean) so it's visible rather than hidden.

| Test | Kind | TypeScript 5.8.3 median time | TypeScript 6.0.3 median time | TypeScript 7.0.2 (native) median time | TypeScript 5.8.3 peak mem | TypeScript 6.0.3 peak mem | TypeScript 7.0.2 (native) peak mem | TypeScript 6.0.3 speedup vs TypeScript 5.8.3 | TypeScript 7.0.2 (native) speedup vs TypeScript 5.8.3 | TypeScript 7.0.2 (native) speedup vs TypeScript 6.0.3 | CV |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 01-small-basic-types<br>Small: basic interfaces & functions | small | 0.44s (0.42s–0.49s) | 0.29s (0.29s–0.30s) | 0.14s (0.14s–0.15s) | 188.9 MB | 117.8 MB | 0.0 MB | 1.49x | 3.10x | 2.08x | 5% |
| 02-small-many-files<br>Small: 60 independent files | small | 0.48s (0.47s–0.50s) | 0.34s (0.33s–0.35s) | 0.14s (0.14s–0.15s) | 191.5 MB | 120.9 MB | 52.0 MB | 1.42x | 3.38x | 2.39x | 2% |
| 03-small-generics<br>Small: generic type chains | small | 0.43s (0.42s–0.49s) | 0.28s (0.28s–0.29s) | 0.14s (0.13s–0.14s) | 190.0 MB | 127.5 MB | 23.6 MB | 1.53x | 3.10x | 2.03x | 7% |
| 04-small-discriminated-union<br>Small: discriminated union (120 variants) | small | 0.48s (0.42s–0.48s) | 0.28s (0.28s–0.30s) | 0.14s (0.14s–0.15s) | 189.3 MB | 127.1 MB | 0.0 MB | 1.70x | 3.44x | 2.02x | 7% |
| 05-small-jsx-components<br>Small: 40 JSX components | small | 0.49s (0.47s–0.54s) | 0.34s (0.34s–0.34s) | 0.14s (0.13s–0.14s) | 220.1 MB | 149.2 MB | 51.5 MB | 1.44x | 3.44x | 2.39x | 6% |
| 06-small-declaration-emit<br>Small: declaration emit (150 exports) | small | 0.48s (0.48s–0.49s) | 0.34s (0.34s–0.35s) | 0.13s (0.13s–0.14s) | 207.3 MB | 129.4 MB | 48.7 MB | 1.40x | 3.58x | 2.56x | 2% |
| 07-small-conditional-types<br>Small: conditional types | small | 0.42s (0.42s–0.48s) | 0.28s (0.27s–0.29s) | 0.14s (0.14s–0.14s) | 184.7 MB | 118.7 MB | 0.0 MB | 1.50x | 3.05x | 2.04x | 6% |
| 08-small-strict-null-checks<br>Small: strict null narrowing | small | 0.48s (0.47s–0.48s) | 0.34s (0.33s–0.35s) | 0.14s (0.14s–0.15s) | 186.3 MB | 127.1 MB | 46.6 MB | 1.42x | 3.39x | 2.39x | 3% |
| 09-heavy-many-files<br>Heavy: 22000 files program | heavy | 22.92s (21.58s–27.21s) | 22.37s (21.94s–22.94s) | 8.11s (7.94s–8.46s) | 6045.2 MB | 6018.6 MB | 5856.0 MB | 1.02x | 2.83x | 2.76x | 9% |
| 10-heavy-single-huge-file<br>Heavy: single file, 600000 typed blocks | heavy | 26.05s (24.72s–26.63s) | 20.80s (20.49s–21.49s) | 14.93s (14.40s–17.20s) | 6143.1 MB | 6095.6 MB | 4845.7 MB | 1.25x | 1.74x | 1.39x | 7% |
| 11-heavy-deep-generics<br>Heavy: 3800 generic chains x depth 100 | heavy | 23.93s (19.34s–24.45s) | 24.17s (23.29s–26.32s) | 6.60s (5.89s–7.79s) | 5379.6 MB | 5463.1 MB | 4350.8 MB | 0.99x | 3.62x | 3.66x | 10% |
| 12-heavy-conditional-recursion<br>Heavy: 1850 independent recursive type families (depth up to 700) | heavy | 44.18s (42.46s–44.54s) | 41.22s (40.43s–45.34s) | 9.67s (9.19s–9.97s) | 1707.7 MB | 1553.8 MB | 1781.4 MB | 1.07x | 4.57x | 4.26x | 4% |
| 13-heavy-mapped-types<br>Heavy: 4500 mapped-type chains x depth 28 over 180-prop interface | heavy | 20.70s (18.67s–23.99s) | 15.52s (15.49s–21.72s) | 8.51s (8.23s–9.61s) | 7295.2 MB | 7315.3 MB | 7448.7 MB | 1.33x | 2.43x | 1.82x | 15% |
| 14-heavy-template-literals<br>Heavy: template literal type combinatorics (190 sets, 17^4 each) | heavy | 27.24s (25.54s–30.57s) | 26.33s (22.31s–27.64s) | 9.33s (9.12s–9.54s) | 5718.7 MB | 5686.2 MB | 5599.8 MB | 1.03x | 2.92x | 2.82x | 7% |
| 15-heavy-discriminated-union-huge<br>Heavy: discriminated union, 500000 variants | heavy | 9.26s (8.88s–10.54s) | 9.09s (8.77s–9.73s) | 3.83s (3.68s–4.02s) | 3944.5 MB | 3915.6 MB | 2907.5 MB | 1.02x | 2.42x | 2.37x | 6% |
| 16-heavy-declaration-emit<br>Heavy: declaration emit, 87000 exported APIs | heavy | 22.93s (21.92s–23.32s) | 25.48s (20.07s–44.68s) | 4.72s (4.10s–4.98s) | 3603.6 MB | 3718.3 MB | 3678.2 MB | 0.90x | 4.86x | 5.40x | ⚠ 34% |
| 17-heavy-jsx-large<br>Heavy: 6750 generic JSX components | heavy | 7.14s (7.09s–10.06s) | 6.96s (6.72s–7.30s) | 1.78s (1.73s–1.81s) | 944.6 MB | 902.0 MB | 577.9 MB | 1.03x | 4.01x | 3.91x | 15% |
| 18-heavy-import-graph<br>Heavy: import graph, 7400 files x fanout 6 | heavy | 5.76s (5.31s–8.85s) | 5.29s (5.07s–5.49s) | 2.18s (2.14s–2.33s) | 817.2 MB | 766.8 MB | 554.4 MB | 1.09x | 2.65x | 2.43x | ⚠ 20% |
| 19-heavy-function-overloads<br>Heavy: 21800 functions x 24 overloads | heavy | 31.04s (29.14s–35.73s) | 29.34s (28.67s–31.39s) | 3.87s (3.66s–4.08s) | 6043.4 MB | 5965.4 MB | 4641.6 MB | 1.06x | 8.01x | 7.57x | 7% |
| 20-heavy-project-references<br>Heavy: project references, 6 subprojects x 1070 files | heavy | 10.49s (9.60s–12.10s) | 9.56s (9.36s–10.00s) | 3.31s (3.29s–3.46s) | 718.6 MB | 577.5 MB | 282.5 MB | 1.10x | 3.17x | 2.88x | 8% |
| 21-real-typescript-compiler<br>Real world: TypeScript compiler + services + test infra (v5.8.3) | real-world | 13.56s (11.27s–14.23s) | 14.91s (14.35s–15.09s) | 1.71s (1.60s–1.75s) | 1029.8 MB | 1041.9 MB | 809.0 MB | 0.91x | 7.93x | 8.71x | 8% |
| 22-real-reactive-and-validation<br>Real world: RxJS + Zod (reactive & schema-validation libraries) | real-world | 9.13s (8.64s–9.56s) | 9.00s (7.84s–9.08s) | 1.44s (1.37s–1.52s) | 1015.8 MB | 1039.4 MB | 939.0 MB | 1.01x | 6.34x | 6.25x | 6% |
| 23-real-backend-and-utilities<br>Real world: TypeORM (src + test suite) + date-fns (backend/ORM & utility libraries) | real-world | 14.83s (14.36s–15.74s) | 13.30s (11.54s–14.39s) | 2.71s (2.61s–2.81s) | 996.2 MB | 1012.9 MB | 786.9 MB | 1.11x | 5.47x | 4.90x | 7% |
| 24-mega-files-and-recursion<br>Mega: 11000 files (40 interfaces each) + 2100 recursive type families (depth 700) | heavy | 53.86s (50.90s–56.43s) | 53.74s (53.40s–58.24s) | 14.87s (14.63s–15.59s) | 5063.0 MB | 5049.1 MB | 6238.2 MB | 1.00x | 3.62x | 3.61x | 4% |
| 25-mega-declemit-and-imports<br>Mega: declaration emit (79500 APIs) + import graph (5100 files x fanout 6) | heavy | 32.71s (32.14s–34.57s) | 31.52s (31.19s–31.97s) | 8.77s (8.71s–9.20s) | 3314.8 MB | 3332.1 MB | 3973.2 MB | 1.04x | 3.73x | 3.60x | 3% |
| 26-real-application-excalidraw<br>Real world: Excalidraw (application-shaped React/TSX component tree) | real-world | 6.14s (5.79s–6.39s) | 5.80s (5.57s–6.15s) | 1.20s (1.15s–1.26s) | 643.3 MB | 599.8 MB | 469.3 MB | 1.06x | 5.13x | 4.85x | 3% |
