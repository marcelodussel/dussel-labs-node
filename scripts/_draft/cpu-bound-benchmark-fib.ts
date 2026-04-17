import { cpus } from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

/** Same n values as the CPU-bound lab chart. */
const FIB_INPUTS = [30, 35, 38, 40, 42] as const;

const REPEATS_PER_POINT = 3;

/** Scaling: many identical CPU jobs; pool size varies (Concept: throughput vs coordination). */
const SCALING_FIB_N = 38;
const SCALING_TASK_COUNT = 8;

const COLD_WORKER_EVAL = `
const { parentPort, workerData } = require('worker_threads');
function fibonacci(nn) {
  if (nn <= 1) return nn;
  return fibonacci(nn - 1) + fibonacci(nn - 2);
}
parentPort.postMessage(fibonacci(workerData));
`;

const POOL_WORKER_EVAL = `
const { parentPort } = require('worker_threads');
function fibonacci(nn) {
  if (nn <= 1) return nn;
  return fibonacci(nn - 1) + fibonacci(nn - 2);
}
parentPort.on('message', (msg) => {
  parentPort.postMessage({ result: fibonacci(msg.n) });
});
`;

function fibonacci(n: number): number {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

function runColdWorkerFib(n: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const w = new Worker(COLD_WORKER_EVAL, { eval: true, workerData: n });
    const done = (err?: Error) => {
      w.removeAllListeners();
      void w.terminate().then(() => (err ? reject(err) : resolve()));
    };
    w.once("message", () => done());
    w.once("error", (e) => done(e instanceof Error ? e : new Error(String(e))));
    w.once("exit", (code) => {
      if (code !== 0) done(new Error(`worker exited with code ${code}`));
    });
  });
}

function measureMainMs(n: number): number {
  const t0 = performance.now();
  fibonacci(n);
  return performance.now() - t0;
}

async function measureWorkerColdAvgMs(n: number, repeats: number): Promise<number> {
  let sum = 0;
  for (let r = 0; r < repeats; r++) {
    const t0 = performance.now();
    await runColdWorkerFib(n);
    sum += performance.now() - t0;
  }
  return sum / repeats;
}

function createPoolWorker(): Worker {
  return new Worker(POOL_WORKER_EVAL, { eval: true });
}

function runOneFibOnPoolWorker(w: Worker, n: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onMessage = () => {
      w.removeListener("error", onError);
      resolve();
    };
    const onError = (e: Error) => {
      w.removeListener("message", onMessage);
      reject(e);
    };
    w.once("message", onMessage);
    w.once("error", onError);
    w.postMessage({ n });
  });
}

/**
 * Completes `taskCount` independent fib(n) jobs using at most `poolSize` concurrent workers.
 */
async function measurePooledWallMs(fibN: number, taskCount: number, poolSize: number): Promise<number> {
  const p = Math.min(poolSize, taskCount);
  const workers = Array.from({ length: p }, () => createPoolWorker());
  let next = 0;
  const t0 = performance.now();

  async function workerLoop(w: Worker): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= taskCount) return;
      await runOneFibOnPoolWorker(w, fibN);
    }
  }

  try {
    await Promise.all(workers.map((w) => workerLoop(w)));
    return performance.now() - t0;
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
}

function measureSequentialMainMs(fibN: number, taskCount: number): number {
  const t0 = performance.now();
  for (let i = 0; i < taskCount; i++) {
    fibonacci(fibN);
  }
  return performance.now() - t0;
}

function scalingWorkerCounts(): number[] {
  const cap = Math.min(cpus().length, 8);
  const set = new Set<number>();
  for (let w = 1; w <= cap; w *= 2) {
    set.add(w);
  }
  set.add(cap);
  return Array.from(set).sort((a, b) => a - b);
}

interface ByInputSizeRow {
  n: number;
  mainMs: number;
  workerMs: number;
}

interface ScalingPoint {
  workerCount: number;
  wallMs: number;
}

interface CpuBoundResult {
  name: "cpu-bound";
  byInputSize: { runs: ByInputSizeRow[] };
  scaling: {
    fibN: number;
    taskCount: number;
    sequentialMainMs: number;
    points: ScalingPoint[];
  };
  meta: {
    nodeVersion: string;
    repeatsPerPoint: number;
    coldWorkerPattern: "spawn_per_run";
    scalingPoolPattern: "persistent_workers";
  };
}

async function main(): Promise<void> {
  const byInputRuns: ByInputSizeRow[] = [];

  for (const n of FIB_INPUTS) {
    let mainSum = 0;
    for (let r = 0; r < REPEATS_PER_POINT; r++) {
      mainSum += measureMainMs(n);
    }
    const workerMs = await measureWorkerColdAvgMs(n, REPEATS_PER_POINT);
    byInputRuns.push({
      n,
      mainMs: Number((mainSum / REPEATS_PER_POINT).toFixed(4)),
      workerMs: Number(workerMs.toFixed(4)),
    });
  }

  const sequentialMainMs = measureSequentialMainMs(SCALING_FIB_N, SCALING_TASK_COUNT);
  const scalingPoints: ScalingPoint[] = [];
  for (const workerCount of scalingWorkerCounts()) {
    const wallMs = await measurePooledWallMs(
      SCALING_FIB_N,
      SCALING_TASK_COUNT,
      workerCount,
    );
    scalingPoints.push({
      workerCount,
      wallMs: Number(wallMs.toFixed(4)),
    });
  }

  const result: CpuBoundResult = {
    name: "cpu-bound",
    byInputSize: { runs: byInputRuns },
    scaling: {
      fibN: SCALING_FIB_N,
      taskCount: SCALING_TASK_COUNT,
      sequentialMainMs: Number(sequentialMainMs.toFixed(4)),
      points: scalingPoints,
    },
    meta: {
      nodeVersion: process.version,
      repeatsPerPoint: REPEATS_PER_POINT,
      coldWorkerPattern: "spawn_per_run",
      scalingPoolPattern: "persistent_workers",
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
