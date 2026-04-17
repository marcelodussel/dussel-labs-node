import {
    closeSync,
    mkdirSync,
    openSync,
    readFileSync,
    readSync,
    rmSync,
    unlinkSync,
    writeFileSync,
  } from "node:fs";
  import { readFile } from "node:fs/promises";
  import { createServer } from "node:http";
  import { join } from "node:path";
  import { tmpdir } from "node:os";
  
  /** Same file counts as the lab chart for comparable curves. */
  const FILE_COUNTS = [10, 50, 100, 500, 1000] as const;
  //const FILE_COUNTS = [10, 100, 1000, 10000] as const;
  
  /**
   * Unique scenario layout: one backing file with contiguous fixed-size regions.
   * For each point, the sequential leg reads regions [sequentialOffset..+N) and the
   * concurrent leg reads regions [concurrentOffset..+N), where offsets advance by N each point.
   */
  const UNIQUE_SYNC_RESERVED_REGIONS = 1; /** Region 0 is reserved for warmup requests and excluded from timed sequential-leg reads. */
  const UNIQUE_WARMUP_REQUESTS = 20; /** Number of warmup requests to make before starting the timed runs. */
  const UNIQUE_REGIONS_PER_LEG =
    UNIQUE_SYNC_RESERVED_REGIONS + FILE_COUNTS.reduce((sum, n) => sum + n, 0); /** Regions per leg: warmup reserve + all file-count points (sequential or concurrent slab). */
  const UNIQUE_FILE_TOTAL = 2 * UNIQUE_REGIONS_PER_LEG; /** Total regions: sequential leg + concurrent leg. */
  
  /** Averages this many timed runs per file count for the cached same-file scenario. */
  const REPEATS_PER_POINT_CACHED = 3; /** Number of timed runs per file count for the cached same-file scenario. Avoids flucuations due to random noise. */
  
  const ASYNC_VS_SYNC_FILE_BYTES = 2 ** 14; /** 16 KiB (cached scenario + per-read length in unique scenario) */
  
  const UNIQUE_HTTP_CONCURRENCY = 50; /** Number of concurrent HTTP requests to make for the unique scenario. */
  
  interface AsyncVsSyncCachedRun {
    fileCount: number;
    syncMs: number;
    asyncMs: number;
  }

  interface AsyncVsSyncUniqueRun {
    fileCount: number;
    sequentialMs: number;
    concurrentMs: number;
  }
  
  interface AsyncVsSyncResult {
    name: "async-vs-sync";
    cachedSameFile: { runs: AsyncVsSyncCachedRun[] };
    uniqueFiles: { runs: AsyncVsSyncUniqueRun[] };
    meta: {
      nodeVersion: string;
      repeatsPerPointCached: number;
      repeatsPerPointUnique: number;
      fileSizeBytes: number;
      uniqueHttpConcurrency: number;
    };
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
  
  /**
   * Serves fixed-length byte ranges from `filePath` at GET /range/:regionIndex (region i starts at index×readLen).
   */
  function startRangeServer(
    filePath: string,
    readLen: number,
    maxRegionIndexExclusive: number,
  ): Promise<{ baseUrl: string; close: () => Promise<void> }> {
    return new Promise((resolve, reject) => {
      let fd: number;
      try {
        fd = openSync(filePath, "r");
      } catch (err) {
        reject(err);
        return;
      }
  
      const server = createServer((req, res) => {
        if (req.method !== "GET") {
          res.writeHead(405);
          res.end();
          return;
        }
        const url = new URL(req.url ?? "/", "http://127.0.0.1");
        const match = /^\/range\/(\d+)$/.exec(url.pathname);
        if (!match) {
          res.writeHead(404);
          res.end();
          return;
        }
        const regionIndex = Number.parseInt(match[1], 10);
        if (
          !Number.isFinite(regionIndex) ||
          regionIndex < 0 ||
          regionIndex >= maxRegionIndexExclusive
        ) {
          res.writeHead(400);
          res.end();
          return;
        }
        const start = regionIndex * readLen;
        try {
          const buffer = Buffer.allocUnsafe(readLen);
          const bytesRead = readSync(fd, buffer, 0, readLen, start);
          if (bytesRead !== readLen) {
            res.writeHead(500);
            res.end();
            return;
          }
          res.setHeader("Content-Length", String(readLen));
          res.end(buffer);
        } catch {
          if (!res.headersSent) {
            res.writeHead(500);
          }
          res.end();
        }
      });
  
      server.on("error", (err) => {
        try {
          closeSync(fd);
        } catch {
          /* ignore */
        }
        reject(err);
      });
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          try {
            closeSync(fd);
          } catch {
            /* ignore */
          }
          reject(new Error("invalid server address"));
          return;
        }
        const port = addr.port;
        const baseUrl = `http://127.0.0.1:${port}`;
        resolve({
          baseUrl,
          close: () =>
            new Promise<void>((res, rej) => {
              server.close((err) => {
                try {
                  closeSync(fd);
                } catch {
                  /* ignore */
                }
                if (err) {
                  rej(err);
                } else {
                  res();
                }
              });
            }),
        });
      });
    });
  }
  
  async function fetchRangeBody(
    baseUrl: string,
    regionIndex: number,
  ): Promise<void> {
    const res = await fetch(`${baseUrl}/range/${regionIndex}`);
    if (!res.ok) {
      throw new Error(`GET /range/${regionIndex} failed: ${res.status}`);
    }
    await res.arrayBuffer();
  }
  
  async function measureSequentialHttp(
    baseUrl: string,
    startRegionIndex: number,
    n: number,
  ): Promise<number> {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      await fetchRangeBody(baseUrl, startRegionIndex + i);
    }
    return performance.now() - t0;
  }
  
  async function measureConcurrentHttp(
    baseUrl: string,
    startRegionIndex: number,
    n: number,
  ): Promise<number> {
    const t0 = performance.now();
    const c = Math.min(Math.max(1, UNIQUE_HTTP_CONCURRENCY), n);
    let next = 0;
    const workers = Array.from({ length: c }, async () => {
      while (true) {
        const i = next++;
        if (i >= n) return;
        await fetchRangeBody(baseUrl, startRegionIndex + i);
      }
    });
    await Promise.all(workers);
    return performance.now() - t0;
  }
  
  async function main(): Promise<void> {
    // --- Cached same file (run first): one hot file, N reads of the same path ---
    const samePath = join(
      tmpdir(),
      `async-vs-sync-bench-${process.pid}-${Date.now()}.bin`,
    );
    writeFileSync(samePath, Buffer.alloc(ASYNC_VS_SYNC_FILE_BYTES, 0xab));
  
    const cachedRuns: AsyncVsSyncCachedRun[] = [];
  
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
          syncMs: Number((syncSum / REPEATS_PER_POINT_CACHED).toFixed(4)),
          asyncMs: Number((asyncSum / REPEATS_PER_POINT_CACHED).toFixed(4)),
        });
      }
    } finally {
      try {
        unlinkSync(samePath);
      } catch {
        /* ignore */
      }
    }
  
    // --- Unique regions via local HTTP: single pass to avoid cross-repeat cache warming ---
    const uniqueDir = join(
      tmpdir(),
      `async-vs-sync-unique-${process.pid}-${Date.now()}`,
    );
    mkdirSync(uniqueDir, { recursive: true });
    const regionsPath = join(uniqueDir, "regions.bin");
  
    writeFileSync(
      regionsPath,
      Buffer.alloc(UNIQUE_FILE_TOTAL * ASYNC_VS_SYNC_FILE_BYTES, 0xab),
    );
  
    const uniqueRuns: AsyncVsSyncUniqueRun[] = [];
    let rangeServer: { baseUrl: string; close: () => Promise<void> } | undefined;
    try {
      rangeServer = await startRangeServer(
        regionsPath,
        ASYNC_VS_SYNC_FILE_BYTES,
        UNIQUE_FILE_TOTAL,
      );
      for (let i = 0; i < UNIQUE_WARMUP_REQUESTS; i++) {
        await fetchRangeBody(rangeServer.baseUrl, 0);
      }
      let sequentialOffset = UNIQUE_SYNC_RESERVED_REGIONS;
      let concurrentOffset = UNIQUE_REGIONS_PER_LEG;
      for (const fileCount of FILE_COUNTS) {
        const sequentialMs = await measureSequentialHttp(
          rangeServer.baseUrl,
          sequentialOffset,
          fileCount,
        );
        const concurrentMs = await measureConcurrentHttp(
          rangeServer.baseUrl,
          concurrentOffset,
          fileCount,
        );
        sequentialOffset += fileCount;
        concurrentOffset += fileCount;
        uniqueRuns.push({
          fileCount,
          sequentialMs: Number(sequentialMs.toFixed(4)),
          concurrentMs: Number(concurrentMs.toFixed(4)),
        });
      }
    } finally {
      if (rangeServer) {
        try {
          await rangeServer.close();
        } catch {
          /* ignore */
        }
      }
      try {
        rmSync(uniqueDir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  
    const result: AsyncVsSyncResult = {
      name: "async-vs-sync",
      cachedSameFile: {
        runs: cachedRuns,
      },
      uniqueFiles: {
        runs: uniqueRuns,
      },
      meta: {
        nodeVersion: process.version,
        repeatsPerPointCached: REPEATS_PER_POINT_CACHED,
        repeatsPerPointUnique: 1,
        fileSizeBytes: ASYNC_VS_SYNC_FILE_BYTES,
        uniqueHttpConcurrency: UNIQUE_HTTP_CONCURRENCY,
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
  