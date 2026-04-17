import { mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { Worker } from "node:worker_threads";

// ─── Shared Configuration ────────────────────────────────────────────────────

const CPU_CORE_COUNT = cpus().length;

/**
 * The CPU-bound task: compute a naive prime sieve up to `limit`.
 * Deliberately unoptimized to be genuinely CPU-intensive.
 */
function primeSieve(limit: number): number {
  // Create an array of size [limit + 1] of Uint8 Numbers (0 to 255, but only 0 and 1 are used) filled with 1s (assume all numbers are prime at the beginning)
  const sieve = new Uint8Array(limit + 1).fill(1); 
  sieve[0] = 0; // 0 and 1 are not prime numbers
  sieve[1] = 0;

  for (let i = 2; i * i <= limit; i++) {
    if (sieve[i]) { // If the number is prime (1)
      for (let j = i * i; j <= limit; j += i) {
        sieve[j] = 0; // Mark all multiples of i as not prime
      }
    }
  }

  let count = 0; // Count the number of prime numbers
  for (let i = 2; i <= limit; i++) {
    if (sieve[i]) count++; // If the number is a prime number, increment the count
  }
  return count;
}

type WorkerDataCold = { mode: "cold"; sieveLimit: number }; 
type WorkerDataPool = { mode: "pool" };

type PoolRequest = { type: "run"; sieveLimit: number };
type PoolResponse = { type: "done" };

const WORKER_ENTRY = new URL("./cpu-bound-benchmark-worker.mts", import.meta.url);

function scalingWorkerCounts(): number[] {
  const cap = Math.min(CPU_CORE_COUNT, 8);
  const set = new Set<number>();
  for (let w = 1; w <= cap; w *= 2) set.add(w); // Add 1, 2, 4, 8, ... up to the cap
  set.add(cap); // Add the cap
  return Array.from(set).sort((a, b) => a - b); // Sort the set, not required given insertion pattern but good practice
}

// ─── Benchmark JSON Schema ────────────────────────────────────────────────────

interface ByInputSizeRow {
  limit: number;
  mainMs: number;
  workerMs: number;
  warmWorkerMs: number;
}

interface ScalingPoint {
  workerCount: number;
  wallMs: number;
}

interface CpuBoundResult {
  name: "cpu-bound";
  byInputSize: { runs: ByInputSizeRow[] };
  scaling: {
    sieveLimit: number;
    iterations: number;
    sequentialMainMs: number;
    points: ScalingPoint[];
  };
  meta: {
    nodeVersion: string;
    repeatsPerPoint: number;
    coldWorkerPattern: "spawn_per_run";
    scalingPoolPattern: "persistent_workers";
    cpuCores: number;
  };
}

// ─── Benchmark Helpers ────────────────────────────────────────────────────────

function mean(nums: number[]): number {
  if (!nums.length) return NaN;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function round4(n: number): number {
  return Number(n.toFixed(4));
}

function measureMainMs(sieveLimit: number, iterations = 1): number {
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) primeSieve(sieveLimit);
  return performance.now() - t0;
}

// Run a cold worker once to compute the prime sieve for a given limit
function runColdWorkerOnce(sieveLimit: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER_ENTRY, {
      workerData: { mode: "cold", sieveLimit } satisfies WorkerDataCold,
    });

    const done = (err?: unknown) => {
      w.removeAllListeners();
      void w.terminate().then(() => {
        if (err) reject(err instanceof Error ? err : new Error(String(err)));
        else resolve();
      });
    };

    w.once("message", () => done());
    w.once("error", (e) => done(e));
    w.once("exit", (code) => {
      if (code !== 0) done(new Error(`worker exited with code ${code}`));
    });
  });
}

// Execute the runColdWorkerOnce function multiple times and return the average time taken
async function measureColdWorkerAvgMs(sieveLimit: number, repeats: number): Promise<number> {
  const samples: number[] = [];
  for (let r = 0; r < repeats; r++) {
    const t0 = performance.now();
    await runColdWorkerOnce(sieveLimit);
    samples.push(performance.now() - t0);
  }
  return mean(samples);
}

function createPoolWorker(): Worker {
  return new Worker(WORKER_ENTRY, { workerData: { mode: "pool" } satisfies WorkerDataPool });
}

// Run one job on a pool worker to compute the prime sieve for a given limit
function runOneJobOnPoolWorker(w: Worker, sieveLimit: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onMessage = (msg: PoolResponse) => {
      if (!msg || msg.type !== "done") return;
      w.removeListener("error", onError);
      resolve(); // Resolve the promise
    };
    const onError = (e: Error) => {
      w.removeListener("message", onMessage as (value: unknown) => void);
      reject(e); // Reject the promise
    };
    w.once("message", onMessage as (value: unknown) => void); // Listen for the message
    w.once("error", onError); // Listen for the error
    w.postMessage({ type: "run", sieveLimit } satisfies PoolRequest); // Post the message to the worker
  });
}

async function measureWarmWorkerAvgMs(
  sieveLimit: number,
  repeats: number,
  warmupRuns: number
): Promise<number> {
  const w = createPoolWorker();
  try {
    for (let i = 0; i < warmupRuns; i++) {
      await runOneJobOnPoolWorker(w, sieveLimit);
    }

    const samples: number[] = [];
    for (let r = 0; r < repeats; r++) {
      const t0 = performance.now();
      await runOneJobOnPoolWorker(w, sieveLimit);
      samples.push(performance.now() - t0);
    }
    return mean(samples);
  } finally {
    await w.terminate();
  }
}

// Measure the time taken to compute the prime sieve for a given limit in milliseconds using a pool of workers
async function measurePooledWallMs(
  sieveLimit: number,
  iterations: number,
  poolSize: number // Number of workers
): Promise<number> {
  const p = Math.min(poolSize, iterations); // Avoid creating more workers than the number of iterations
  const workers = Array.from({ length: p }, () => createPoolWorker()); // Create the workers
  let next = 0;
  const t0 = performance.now();

  async function workerLoop(w: Worker): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= iterations) return;
      await runOneJobOnPoolWorker(w, sieveLimit); // Each available worker gets the next job in the queue
    }
  }

  try {
    await Promise.all(workers.map((w) => workerLoop(w))); // Parallelize the worker loop for each worker
    // Stop the clock before teardown: terminate() scales with pool size and is not part of "batch finished"
    return performance.now() - t0;
  } finally {
    await Promise.all(workers.map((w) => w.terminate())); // Terminate the workers
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const REPEATS_PER_POINT = 3; // Number of times to repeat the measurement for each input size
  //const LIMITS = [10_000, 80_000, 200_000, 500_000, 1_000_000] as const; // Input sizes to test
  const LIMITS = [100_000, 800_000, 2_000_000, 5_000_000, 10_000_000] as const; // Input sizes to heavier test
  // Warmup variables
  const WARMUP_COLD_RUNS = 10; // Cold spawns at WARMUP_LIMIT before any by-input-size timing (OS page cache + loader)
  const WARMUP_POOL_RUN = true; // Whether to run the warmup pool run
  const WARMUP_SETTLE_MS = 50; // Time to wait after the warmup to settle the system
  const WARMUP_WARM_WORKER_RUNS = 2; // Warmup runs inside a persistent worker before timing
  const WARMUP_MAIN_RUNS = WARMUP_WARM_WORKER_RUNS; // Symmetric warmup runs on main before timing

  // Scaling variables
  const SCALING_SIEVE_LIMIT = 2_000_000; // Input size to test for scaling
  const SCALING_ITERATIONS = 60; // Number of iterations to test for scaling

  const byInputRuns: ByInputSizeRow[] = [];

  // One-time warmup: OS page cache for the worker script and Node.js module loader overhead
  // are process-wide, so we only need to pay this cost once. Each cold worker is a fresh V8
  // isolate, so no JIT/heap state carries between iterations regardless — running this per
  // `limit` provided no additional benefit. Use the smallest limit to keep warmup cheap.
  const WARMUP_LIMIT = LIMITS[0];
  for (let i = 0; i < WARMUP_COLD_RUNS; i++) {
    await runColdWorkerOnce(WARMUP_LIMIT);
  }
  if (WARMUP_SETTLE_MS > 0) {
    await new Promise((resolve) => setTimeout(resolve, WARMUP_SETTLE_MS));
  }

  for (const limit of LIMITS) {
    // Main measurements
    const mainSamples: number[] = []; // Array to store the results for each input size
    for (let i = 0; i < WARMUP_MAIN_RUNS; i++) primeSieve(limit); // Warm the main thread symmetrically with the warm-worker pre-runs.
    for (let r = 0; r < REPEATS_PER_POINT; r++) mainSamples.push(measureMainMs(limit));
    const mainAvg = mean(mainSamples);

    // Cold worker measurements
    const workerAvg = await measureColdWorkerAvgMs(limit, REPEATS_PER_POINT);

    // Warm worker measurements (persistent isolate; no spawn/teardown per run)
    const warmWorkerAvg = await measureWarmWorkerAvgMs(limit, REPEATS_PER_POINT, WARMUP_WARM_WORKER_RUNS);

    byInputRuns.push({
      limit,
      mainMs: round4(mainAvg),
      workerMs: round4(workerAvg),
      warmWorkerMs: round4(warmWorkerAvg),
    });
  }

  // Warmup the pool worker if enabled
  if (WARMUP_POOL_RUN) {
    const maxPoolSize = Math.min(CPU_CORE_COUNT, 8); // Maximum number of workers to create
    const warmPoolSize = Math.min(maxPoolSize, SCALING_ITERATIONS); // Avoid creating more workers than the number of iterations
    const workers = Array.from({ length: warmPoolSize }, () => createPoolWorker()); // Create the workers
    try {
      await Promise.all(workers.map((w) => runOneJobOnPoolWorker(w, SCALING_SIEVE_LIMIT))); // Run one job on each worker
    } finally {
      await Promise.all(workers.map((w) => w.terminate())); // Terminate the workers
    }
    // Wait for the system to settle
    if (WARMUP_SETTLE_MS > 0) {
      await new Promise((resolve) => setTimeout(resolve, WARMUP_SETTLE_MS));
    }
  }

  // Execute the main function sequentially as a single thread for comparison
  const sequentialMainMs = measureMainMs(SCALING_SIEVE_LIMIT, SCALING_ITERATIONS);

  // Execute the main function in parallel using a pool of workers
  const points: ScalingPoint[] = []; // Array to store the results for each worker count
  for (const workerCount of scalingWorkerCounts()) {
    const wallMs = await measurePooledWallMs(SCALING_SIEVE_LIMIT, SCALING_ITERATIONS, workerCount);
    points.push({ workerCount, wallMs: round4(wallMs) });
  }

  const result: CpuBoundResult = {
    name: "cpu-bound",
    byInputSize: { runs: byInputRuns },
    scaling: {
      sieveLimit: SCALING_SIEVE_LIMIT,
      iterations: SCALING_ITERATIONS,
      sequentialMainMs: round4(sequentialMainMs),
      points,
    },
    meta: {
      nodeVersion: process.version,
      repeatsPerPoint: REPEATS_PER_POINT,
      coldWorkerPattern: "spawn_per_run",
      scalingPoolPattern: "persistent_workers",
      cpuCores: CPU_CORE_COUNT,
    },
  };

  mkdirSync("results", { recursive: true });
  const outPath = join("results", "cpu-bound.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log(`Wrote ${outPath}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
