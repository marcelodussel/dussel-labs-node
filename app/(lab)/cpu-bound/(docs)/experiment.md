# CPU-bound Tasks & Worker Threads

*Experiment 03*

## Concept

As we saw in the previous experiments, Node.js runs JavaScript on a single thread. This is rarely a problem for I/O-bound work, where the event loop spends most of its time waiting and can interleave tasks efficiently. But for CPU-bound work, such as cryptography, image processing, data parsing and complex computations, the story is different. A long-running calculation can block the event loop entirely until it finishes.
Worker threads are Node.js's answer to this problem. Each worker runs in its own V8 isolate with its own event loop, allowing true parallel execution across CPU cores. Unlike child processes, workers share memory through `SharedArrayBuffer` and communicate via message passing, making them practical for splitting a single workload rather than just isolating independent ones.
This experiment measures that tradeoff: how much of a CPU-bound task can be recovered by offloading it to worker threads, how that gain scales with the number of workers, and where the overhead of spinning up and coordinating workers starts to erode the benefit.

---

## Hypothesis

### Cold spawning

Spawning a new worker for every task will cost per spawn regardless of input size, because that overhead comes from creating a new V8 isolate. This means cold workers will be strictly slower than the main thread for any fast task, and only competitive for heavy workloads where compute time dwarfs spawn cost.

### Warm workers

Persistent isolates should match main-thread performance closely, since they run the same JIT-compiled code in an equivalent V8 environment. Any gap between `warmWorkerMs` and `mainMs` reflects IPC round-trip cost rather than a compute difference. At small input sizes the warm worker may edge ahead slightly, as it has a dedicated event loop with no competition; at large input sizes IPC overhead and GC pressure inside the isolate should close or reverse that gap.

### Scaling across multiple workers

Scaling across multiple workers should produce meaningful wall-time reductions up to the number of physical CPU cores, but with diminishing returns as worker count increases. Coordination overhead such as job dispatch, IPC, and OS scheduling grows with pool size, so the optimal worker count is expected to be well below the core count. Beyond the sweet spot, adding workers may cause a regression as the workload spills onto efficiency cores or scheduling contention increases.

The crossover point where worker overhead is paid back by parallelism depends on how long each individual job takes.

## Methodology

### 1. The Workload

All measurements use a single CPU-bound task: a naive prime sieve (Sieve of Eratosthenes) computed up to a configurable upper limit. The sieve was chosen because it is pure computation with no I/O, no external dependencies, and fully deterministic output.

```ts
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
```

The implementation is deliberately unoptimized. It allocates a `Uint8Array` of size `limit + 1` on every call, iterates through it twice, and returns a prime count. This keeps the workload honest: V8 cannot optimize it away, and the cost scales predictably with input size.

---

### 2. Measurement Approach

Each input size is measured three ways, producing three columns in the output:

**`mainMs`** — the sieve runs **directly on the main thread** with no workers involved. This is the baseline: pure compute cost in a warm V8 environment with no IPC or spawn overhead.
```ts
function measureMainMs(sieveLimit: number, iterations = 1): number {
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) primeSieve(sieveLimit);
  return performance.now() - t0;
}
```

**`workerMs`** — a **fresh worker is spawned for every single run**. The timer starts before `new Worker()` and stops after the worker posts its result and is terminated. This **captures the full cold cost**: V8 isolate creation, script loading, JIT compilation from scratch, message passing, and teardown.
```ts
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
```

**`warmWorkerMs`** — a **single persistent worker is created and kept alive for the entire measurement**. Before timing begins, a configurable number of throwaway jobs are sent to the worker to let its V8 instance JIT-compile the function. The timer then wraps individual `postMessage` → compute → `postMessage` round-trips. This **isolates compute cost inside a warm isolate, with spawn overhead removed**. Any remaining gap between `warmWorkerMs` and `mainMs` reflects IPC round-trip latency, not a compute difference.
```ts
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
```

The three columns are designed to answer three separate questions: **how fast is the raw computation, what does cold spawning actually cost, and what does a warm worker cost once spawn overhead is amortized.**

---

### 3. Warmup Strategy

Warmup is applied at different points in the run, and each pass warms something different. It is important to be precise about what.

- **Before `workerMs`:** A configurable number of cold worker runs are discarded **before the by-input-size loop**, using the **smallest** sieve `limit` (`LIMITS[0]`). That keeps the throwaway work cheap while still exercising the same worker entry path. These runs **do not warm the next isolate** (each cold worker is a new V8 isolate); they reduce first-run noise from the OS page cache for the worker script and one-time Node.js module loader overhead in the parent.

- **Before `mainMs`:** The same number of throwaway `primeSieve` calls are made on the main thread before timing. This is **symmetric with the warm worker's pre-run count**, ensuring both are compared after an equivalent number of JIT-compilation opportunities. Without this, `mainMs` would be measuring a partially cold V8 state against a fully warm worker.

- **Before `warmWorkerMs`:** Throwaway jobs are sent to the persistent worker before the timer starts. These warm the worker's V8 instance in the same spirit as the main-thread warmup above.

```ts
const WARMUP_COLD_RUNS = 10;
const WARMUP_WARM_WORKER_RUNS = 2;
const WARMUP_MAIN_RUNS = WARMUP_WARM_WORKER_RUNS;

const WARMUP_LIMIT = LIMITS[0];
for (let i = 0; i < WARMUP_COLD_RUNS; i++) {
  await runColdWorkerOnce(WARMUP_LIMIT);
}
if (WARMUP_SETTLE_MS > 0) {
  await new Promise((resolve) => setTimeout(resolve, WARMUP_SETTLE_MS));
}

for (const limit of LIMITS) {
  // mainMs: Symmetric main thread warmup.
  // Matches the warm worker's pre-run count
  for (let i = 0; i < WARMUP_MAIN_RUNS; i++) primeSieve(limit);

  // warmWorkerMs: Code here only to show the symmetry.
  // This happens inside "measureWarmWorkerAvgMs" function
  const w = createPoolWorker();
  for (let i = 0; i < WARMUP_WARM_WORKER_RUNS; i++) {
    await runOneJobOnPoolWorker(w, sieveLimit);
  }
}
```

- **Before the scaling section:** A **full pool at maximum size runs one job each** before timing begins. This ensures all workers in the pool have loaded the script and JIT-compiled the function before any wall-time measurement starts. A short settle delay follows the global cold-worker warmup and again after this pool warmup to allow OS scheduling pressure to subside.
```ts
const maxPoolSize = Math.min(CPU_CORE_COUNT, 8);
const warmPoolSize = Math.min(maxPoolSize, SCALING_ITERATIONS);
const workers = Array.from({ length: warmPoolSize }, () => createPoolWorker());
try {
  await Promise.all(workers.map((w) => runOneJobOnPoolWorker(w, SCALING_SIEVE_LIMIT)));
} finally {
  await Promise.all(workers.map((w) => w.terminate()));
}
if (WARMUP_SETTLE_MS > 0) {
  await new Promise((resolve) => setTimeout(resolve, WARMUP_SETTLE_MS));
}
```

---

### 4. Variance and Reliability

Each timed **measurement is repeated** a configurable number of times and averaged. This smooths JIT compilation noise and minor OS scheduling variance on the main thread.

```ts
const REPEATS_PER_POINT = 3;

// Main thread average
const mainSamples: number[] = [];
for (let r = 0; r < REPEATS_PER_POINT; r++) mainSamples.push(measureMainMs(limit));
const mainAvg = mean(mainSamples);

// Cold worker average
const workerAvg = await measureColdWorkerAvgMs(limit, REPEATS_PER_POINT);

// Warm worker average
const warmWorkerAvg = await measureWarmWorkerAvgMs(limit, REPEATS_PER_POINT, WARMUP_WARM_WORKER_RUNS);
```

Warm worker measurements tend to have higher variance at large input sizes due to fluctuating IPC round-trip latency (affected by increasing main-thread event loop pressure) and inconsistent GC pressure from large Uint8Array allocations inside the worker. As a result, the minimum observed time, alongside the mean, provides a more reliable signal than the mean alone.

---

### 5. Scaling Section

The scaling measurement answers a different question: not what each pattern costs in isolation, but **how wall time changes as more workers are added** to split a fixed total workload.

A persistent worker pool is used throughout. A fixed number of iterations are distributed across the pool using a work-stealing loop: **each worker pulls the next available job from a shared counter as soon as it finishes its current one**. This avoids pre-partitioning the work unevenly and keeps all workers busy until the queue is exhausted. Wall time **ends when the last job completes**; `worker.terminate()` runs afterward and is not counted, so the curve is not biased by shutdown cost that scales with pool size (and that a long-lived pool would amortize).

```ts
async function measurePooledWallMs(
  sieveLimit: number,
  iterations: number,
  poolSize: number
): Promise<number> {
  const p = Math.min(poolSize, iterations);
  const workers = Array.from({ length: p }, () => createPoolWorker());

  let next = 0;
  const t0 = performance.now();

  async function workerLoop(w: Worker): Promise<void> {
    while (true) {
      const i = next++;
      if (i >= iterations) return;
      await runOneJobOnPoolWorker(w, sieveLimit);
    }
  }

  try {
    await Promise.all(workers.map((w) => workerLoop(w)));
    return performance.now() - t0;
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
}

const points: ScalingPoint[] = [];
for (const workerCount of scalingWorkerCounts()) {
  const wallMs = await measurePooledWallMs(SCALING_SIEVE_LIMIT, SCALING_ITERATIONS, workerCount);
  points.push({ workerCount, wallMs: round4(wallMs) });
}
```

The baseline is `sequentialMainMs`: the same total number of iterations run serially on the main thread in a single loop. This is the number that parallel execution is measured against. 

```ts
//Same function from the first part of the experiment (baseline is the same)
const sequentialMainMs = measureMainMs(SCALING_SIEVE_LIMIT, SCALING_ITERATIONS);
```

Pool configurations tested follow a power-of-two progression up to the physical core count, capped at eight workers.
```ts
function scalingWorkerCounts(): number[] {
  const cap = Math.min(CPU_CORE_COUNT, 8);
  const set = new Set<number>();
  for (let w = 1; w <= cap; w *= 2) set.add(w);
  set.add(cap);
  return Array.from(set).sort((a, b) => a - b);
}
```

The scaling section deliberately uses a fixed, moderately heavy input size rather than sweeping across input sizes. This keeps the per-job duration constant so that changes in wall time reflect coordination overhead and parallelism.

---

## Running the experiment

Run locally:

```bash
pnpm run benchmark:cpu-bound
```

This writes `results/cpu-bound.json` with:

- `byInputSize`, comparing main-thread time vs a cold worker (spawn + compute + terminate) and a warm worker (persistent isolate; message per job) for each sieve `limit`.
- `scaling`, a batch of identical CPU jobs on a persistent worker pool at different pool sizes, plus sequential time on the main thread for the same total work.

Upload that file below to plot both graphs.

> **Tip:** A single run is rarely enough to draw conclusions from, particularly for warm worker and scaling measurements. OS scheduling, memory pressure from other processes, and V8's JIT reaching different optimization tiers between runs can all shift results meaningfully. Run the benchmark at least three times and look for the pattern that holds across runs rather than treating any individual result as ground truth.

---

## Explore the Code

The benchmark is designed to be modified. Each change below isolates a different variable and will shift the results in a measurable way. Run the benchmark before and after each change and compare the outputs.

### 1) Change repeats per point

Change:

```ts
const REPEATS_PER_POINT = 3;
```

**Change `REPEATS_PER_POINT` from 3 to 1, then to 10.** At 1 repeat every number is a single sample exposed to full OS and JIT noise. At 10 the mean has more samples to stabilize against.

**What to observe:**
- Does `warmWorkerMs` variance shrink noticeably at 10 repeats compared to 3?
- Does `mainMs` stay more stable than `warmWorkerMs` across repeat counts, or do they converge?
- At 1 repeat, which column is the noisiest?

### 2) Cold worker warmup

Change:

```ts
const WARMUP_COLD_RUNS = 10;
```

**Set `WARMUP_COLD_RUNS` to 0, then to 30.** At 0 the OS has not pre-cached the worker script before the first timed cold worker at **any** input size. At 30 the path has been exercised many times once, before the by-input-size loop.

**What to observe:**
- Does `workerMs` change at small input sizes when warmup is removed entirely?
- Does increasing to 30 warmup runs reduce `workerMs` or its variance across the table, or does it stay flat?

### 3) Remove symmetric main thread warmup

Change:

```ts
const WARMUP_MAIN_RUNS = WARMUP_WARM_WORKER_RUNS;
```

Remove the symmetric main thread warmup (`WARMUP_MAIN_RUNS`). This makes the comparison between `mainMs` and `warmWorkerMs` unfair in a controlled and measurable way.

**What to observe:**
- Does `mainMs` increase at small input sizes where JIT state matters most?
- Does the crossover point where `warmWorkerMs` beats `mainMs` shift?
- Is the effect larger at small limits or large ones?

### 4) Scaling iterations

Change:

```ts
const SCALING_ITERATIONS = 60;
```

**Change `SCALING_ITERATIONS` from 60 to 8.** With only 8 iterations the pool has less work to distribute. Workers may finish their slice before the next job is ready, increasing idle time and reducing the benefit of parallelism.

**What to observe:**
- Does the optimal worker count shift downward compared to the 60-iteration run?
- Does the 1-worker case get worse relative to sequential, or does it improve?
- At what pool size does wall time stop improving or start to regress?

### 5) Input size ladder

Change:

```ts
const LIMITS = [100_000, 800_000, 2_000_000, 5_000_000, 10_000_000] as const;
```

**Change `LIMITS` to smaller input sizes.** Swap the input size ladder to `[10_000, 80_000, 200_000, 500_000, 1_000_000]`. Each job now finishes faster across the board, shifting the balance between compute time and overhead at every point in the curve.

**What to observe:**
- Does `workerMs` remain in roughly the same range even as the computation becomes lighter, indicating that spawn cost really dominates?
- Does the gap between `mainMs` and `warmWorkerMs` narrow or widen at smaller limits?

### 6) Scaling sieve limit

Change:

```ts
const SCALING_SIEVE_LIMIT = 2_000_000;
```

**Reduce `SCALING_SIEVE_LIMIT` from 2 000 000 to 200 000.** Each job now finishes much faster, making IPC overhead proportionally larger relative to compute time.

**What to observe:**
- Does the 1-worker case get closer to or further from the sequential baseline?
- At which worker count, if any, does wall time stop improving?
- Does the regression at high worker counts appear earlier, later, or not at all?

### 7) Challenge: Replace the prime sieve with matrix multiplication

Swap `primeSieve` for a naive matrix multiply over two `N × N` matrices of random floats. Unlike the sieve, a matrix multiply scales as O(N³) in compute and operates on data that can fit in cache for small `N`, making it a genuinely CPU-bound task rather than a memory-bandwidth-bound one. Replace all `primeSieve(sieveLimit)` calls with `matMul(n)` and adjust input sizes so a single call takes roughly the same wall time as the sieve did at your chosen limit (start around `n = 150`).

```ts
function matMul(n: number): number {
  const a = new Float64Array(n * n).map(() => Math.random());
  const b = new Float64Array(n * n).map(() => Math.random());
  const c = new Float64Array(n * n);

  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++)
      for (let j = 0; j < n; j++)
        c[i * n + j] += a[i * n + k] * b[k * n + j];

  return c[0]; // prevent dead code elimination
}
```

**What to observe:**
- Does the scaling curve across worker counts look different from the sieve's near-flat curve?
- At what pool size does wall time peak improvement, and is it closer to the physical core count than before?
- Does the warm worker vs main thread gap change? And if so, does it narrow or widen at large `n`?
---

## Final takeaways

**Cold-spawning a worker per task is almost never the right pattern.** The spawn floor observed reflects the fixed cost of creating a V8 isolate, and it applies to any workload. In practice this means that if you are reaching for `new Worker()` inside a request handler or a per-item processing loop, you are almost certainly making things slower. The correct pattern is a persistent worker pool created once at startup, kept alive, and fed jobs via message passing.

**Worker threads are not a general solution to slowness, but a solution to event loop blockage.** If a task takes 5ms on the main thread, offloading it to a warm worker will still cost at least that, plus IPC overhead. The motivation for using workers should not be raw speed but keeping the server responsive to other requests while a heavy computation runs in parallel.

**Memory access patterns determine whether parallelism actually helps.** The limited scaling here is not a Node.js limitation. It reflects the fact that the sieve traverses a large array on every call, saturating memory bandwidth before CPU. In real workloads, tasks that operate on large buffers sequentially will show the same ceiling. In contrast, tasks operating on smaller, cache-friendly data tend to scale closer to core count. Evaluate whether your workload is memory-bound before adding workers.

**Measure before and after, on realistic workloads.** The weak scaling here is not obvious without measurement. Worker threads are often adopted based on intuition rather than data. Benchmark your actual task: compare main thread, warm worker, and pooled execution across worker counts. This reveals whether workers help, the optimal pool size, and whether the bottleneck is somewhere else entirely.