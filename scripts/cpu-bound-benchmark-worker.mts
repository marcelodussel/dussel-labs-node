import { parentPort, workerData } from "node:worker_threads";

/**
 * The CPU-bound task: compute a naive prime sieve up to `limit`.
 * Deliberately unoptimized to be genuinely CPU-intensive.
 */
function primeSieve(limit: number): number {
  const sieve = new Uint8Array(limit + 1).fill(1);
  sieve[0] = 0;
  sieve[1] = 0;

  for (let i = 2; i * i <= limit; i++) {
    if (sieve[i]) {
      for (let j = i * i; j <= limit; j += i) {
        sieve[j] = 0;
      }
    }
  }

  let count = 0;
  for (let i = 2; i <= limit; i++) {
    if (sieve[i]) count++;
  }
  return count;
}

type WorkerDataCold = { mode: "cold"; sieveLimit: number };
type WorkerDataPool = { mode: "pool" };
type WorkerData = WorkerDataCold | WorkerDataPool;

type PoolRequest = { type: "run"; sieveLimit: number };
type PoolResponse = { type: "done" };
type ColdResponse = { type: "done" };

const data = workerData as WorkerData;

if (data.mode === "cold") {
  primeSieve(data.sieveLimit);
  parentPort!.postMessage({ type: "done" } satisfies ColdResponse);
  process.exit(0);
}

// Persistent pool worker: run one job per message.
parentPort!.on("message", (msg: PoolRequest) => {
  if (!msg || msg.type !== "run") return;
  primeSieve(msg.sieveLimit);
  parentPort!.postMessage({ type: "done" } satisfies PoolResponse);
});

