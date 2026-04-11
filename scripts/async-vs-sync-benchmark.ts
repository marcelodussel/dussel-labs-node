import { mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

/** Same file counts as the lab chart for comparable curves. */
const FILE_COUNTS = [10, 50, 100, 500, 1000] as const;

/**
 * Disjoint index ranges so each point measures a fresh slice (no cross-point page-cache carryover).
 * Total files: 10+50+100+500+1000 = 1660.
 */
const UNIQUE_SLICES: { fileCount: number; start: number }[] = [
  { fileCount: 10, start: 0 },
  { fileCount: 50, start: 10 },
  { fileCount: 100, start: 60 },
  { fileCount: 500, start: 160 },
  { fileCount: 1000, start: 660 },
];

const UNIQUE_FILE_TOTAL = UNIQUE_SLICES.reduce((acc, s) => Math.max(acc, s.start + s.fileCount), 0);

/** Averages this many timed runs per file count for the cached same-file scenario. */
const REPEATS_PER_POINT_CACHED = 3;

/** One timed pass per point: repeating would hot-cache unique files and hide async overlap. */
const REPEATS_PER_POINT_UNIQUE = 1;

/** Payload size for temp files (bytes). Override with ASYNC_VS_SYNC_FILE_BYTES. */
const FILE_SIZE_BYTES = (() => {
  const raw = process.env.ASYNC_VS_SYNC_FILE_BYTES;
  if (raw === undefined || raw === "") return 8192;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 8192;
})();

interface AsyncVsSyncRun {
  fileCount: number;
  syncMs: number;
  asyncMs: number;
}

interface ScenarioBlock {
  description: string;
  runs: AsyncVsSyncRun[];
}

interface AsyncVsSyncResult {
  name: "async-vs-sync";
  cachedSameFile: ScenarioBlock;
  uniqueFiles: ScenarioBlock;
  meta: {
    nodeVersion: string;
    repeatsPerPointCached: number;
    repeatsPerPointUnique: number;
    fileSizeBytes: number;
  };
}

function roundMs(ms: number): number {
  return Number(ms.toFixed(4));
}

function measureSyncSameFile(path: string, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    readFileSync(path);
  }
  return performance.now() - t0;
}

async function measureAsyncSameFile(path: string, n: number): Promise<number> {
  const t0 = performance.now();
  await Promise.all(Array.from({ length: n }, () => readFile(path)));
  return performance.now() - t0;
}

function measureSyncUniquePaths(paths: string[], start: number, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    readFileSync(paths[start + i]!);
  }
  return performance.now() - t0;
}

async function measureAsyncUniquePaths(paths: string[], start: number, n: number): Promise<number> {
  const t0 = performance.now();
  const slice = paths.slice(start, start + n);
  await Promise.all(slice.map((p) => readFile(p)));
  return performance.now() - t0;
}

async function main(): Promise<void> {
  const bufBase = Buffer.alloc(FILE_SIZE_BYTES, 0xab);

  // --- Cached same file (run first): one hot file, N reads of the same path ---
  const samePath = join(tmpdir(), `async-vs-sync-bench-${process.pid}-${Date.now()}.bin`);
  writeFileSync(samePath, bufBase);

  const cachedRuns: AsyncVsSyncRun[] = [];

  try {
    readFileSync(samePath);
    await readFile(samePath);

    for (const fileCount of FILE_COUNTS) {
      let syncSum = 0;
      let asyncSum = 0;
      for (let r = 0; r < REPEATS_PER_POINT_CACHED; r++) {
        syncSum += measureSyncSameFile(samePath, fileCount);
        asyncSum += await measureAsyncSameFile(samePath, fileCount);
      }
      cachedRuns.push({
        fileCount,
        syncMs: roundMs(syncSum / REPEATS_PER_POINT_CACHED),
        asyncMs: roundMs(asyncSum / REPEATS_PER_POINT_CACHED),
      });
    }
  } finally {
    try {
      unlinkSync(samePath);
    } catch {
      /* ignore */
    }
  }

  // --- Unique files: N distinct paths, one read each ---
  const uniqueDir = join(tmpdir(), `async-vs-sync-unique-${process.pid}-${Date.now()}`);
  mkdirSync(uniqueDir, { recursive: true });

  const uniquePaths: string[] = [];
  for (let i = 0; i < UNIQUE_FILE_TOTAL; i++) {
    const p = join(uniqueDir, `f-${i}.bin`);
    const buf = Buffer.alloc(FILE_SIZE_BYTES, 0xab);
    buf[0] = i & 0xff;
    buf[1] = (i >> 8) & 0xff;
    writeFileSync(p, buf);
    uniquePaths.push(p);
  }

  const uniqueRuns: AsyncVsSyncRun[] = [];

  try {
    for (const { fileCount, start } of UNIQUE_SLICES) {
      let syncSum = 0;
      let asyncSum = 0;
      for (let r = 0; r < REPEATS_PER_POINT_UNIQUE; r++) {
        syncSum += measureSyncUniquePaths(uniquePaths, start, fileCount);
        asyncSum += await measureAsyncUniquePaths(uniquePaths, start, fileCount);
      }
      uniqueRuns.push({
        fileCount,
        syncMs: roundMs(syncSum / REPEATS_PER_POINT_UNIQUE),
        asyncMs: roundMs(asyncSum / REPEATS_PER_POINT_UNIQUE),
      });
    }
  } finally {
    try {
      rmSync(uniqueDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  const result: AsyncVsSyncResult = {
    name: "async-vs-sync",
    cachedSameFile: {
      description: "One file in the OS page cache; N reads of the same path (sync sequential vs async concurrent).",
      runs: cachedRuns,
    },
    uniqueFiles: {
      description: "N unique files; exactly one read per file (sync sequential vs async concurrent).",
      runs: uniqueRuns,
    },
    meta: {
      nodeVersion: process.version,
      repeatsPerPointCached: REPEATS_PER_POINT_CACHED,
      repeatsPerPointUnique: REPEATS_PER_POINT_UNIQUE,
      fileSizeBytes: FILE_SIZE_BYTES,
    },
  };

  mkdirSync("results", { recursive: true });
  const outPath = join("results", "async-vs-sync.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log(`Wrote ${outPath}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
