# Event Loop & Task Scheduling

*Experiment 01*

## Concept

Node.js runs JavaScript on a **single thread**, meaning it can only execute one piece of code at a time. The application logic, I/O callbacks, timers, and promise handlers, all compete for the same thread. To handle these competing tasks, it uses an **event loop**, which checks the queue for tasks to execute.

There are different types of queues with different priorities:

### Microtasks (higher priority)

- `process.nextTick`
- Promises (`.then`, `await`)

These run **immediately after the current operation finishes**, before the event loop continues to the next phase.

Important nuance in Node.js:

- `process.nextTick` has higher priority than Promises. It runs in its own queue, before the Promise microtask queue.

### Macrotasks (lower priority)

- `setTimeout`
- `setImmediate`

These are scheduled in different **event loop phases**, which means their execution order is **not strictly guaranteed** and can vary depending on context (e.g., timers phase vs check phase).

### Key idea

Scheduling is immediate, but execution is deferred:

> Callbacks only run when the call stack is empty and the event loop can process their queue.

If the thread is busy (for example, running a blocking loop), **nothing else can execute**, regardless of priority.

---

## Hypothesis

Based on the event loop behavior, we expect:

- `process.nextTick` will execute **first**, because it has the highest priority
- Promise callbacks (`.then`) will execute **right after**
- `setImmediate` and `setTimeout(..., 0)` will execute **later**, as macrotasks

Additionally:

- The blocking loop will **delay all callbacks**, creating a clear release point where execution order and timing differences between async mechanisms become observable.
- Even high-priority tasks (like `process.nextTick`) will only run **after the blocking code finishes**

---

## Methodology

### 1. Measuring ordering

#### Experiment Script

To test the hypothesis, start with a minimal setup using console.log.

- Each async primitive (`setTimeout`, `setImmediate`, `process.nextTick`, `Promise`) schedules a callback.
- These callbacks are queued and only run after the current synchronous execution finishes.
- The `while` loop simulates a 100ms blocking task, delaying the event loop.
- This lets you observe when each callback runs relative to the end of the blocking work.

```ts
function runOneIteration(): void {
    let tBlockEnd = 0;

    // Register the callbacks from a fresh macrotask tick.
    // This avoids scheduling them from the middle of an `await` continuation (microtask flush).
    setImmediate(() => {
        setTimeout(() => console.log("setTimeout", performance.now() - tBlockEnd), 0);
        setImmediate(() => console.log("setImmediate", performance.now() - tBlockEnd));
        process.nextTick(() => console.log("nextTick", performance.now() - tBlockEnd));
        Promise.resolve().then(() => console.log("promise", performance.now() - tBlockEnd));

        const start = Date.now();
        while (Date.now() - start < 100) {
            /* simulate blocking work */
        }

        tBlockEnd = performance.now();
        console.log("end", tBlockEnd);
    });
}
```

You can run this locally with `pnpm run benchmark:event-loop-single`.

#### What this shows

- All callbacks are scheduled before the blocking loop
- None execute until after the loop finishes
- Confirms that execution is single-threaded and depends on the event loop being free

---

### 2. Core Concepts to build the final experiment

The goal is to move from a simple `console.log` experiment to something **reliable**.

A single execution is not sufficient, because results are affected by timing noise and event loop variability. To avoid this, we must run the experiment multiple times and aggregate the results.

This introduces two requirements:

1. Ensure each iteration only completes after **all async callbacks finish**
2. Collect and aggregate results across iterations to compute **stable averages**

---

#### 1) Controlling when an iteration finishes with Promises

Each iteration schedules multiple async callbacks (`setTimeout`, `setImmediate`, etc.), but JavaScript does not automatically tell us when they are all done.

So we wrap the iteration in a Promise:

```ts
new Promise((resolve) => {
  // experiment logic
});
```

This allows us to define:

> The iteration only finishes when we explicitly call `resolve`

---

#### 2) Tracking all callbacks with a "Pending" Counter

We know how many callbacks we scheduled (4), so we track them:

```ts
let pending = 4;
```

Each callback will:

- record its result
- decrement the counter

When all callbacks have executed:

```ts
if (pending === 0) {
  resolve(results);
}
```

This guarantees:

> We only finish after **every callback has run**

---

#### 3) Collecting results (`finish` function)

Instead of duplicating logic inside each callback, we centralize it in a helper function:

```ts
const finish = (label: Label) => {
  results[label] = performance.now() - tBlockEnd;
  pending--;

  if (pending === 0) {
    resolve(results);
  }
};
```

This function is responsible for:

- storing the delay in a structured object (`results`)
- updating the pending counter
- resolving the Promise when everything is complete

This gives us:

- **consistent data structure**
- **cleaner code**
- **single point of control**

---

#### 4) Running iterations sequentially with Async/Await

Each iteration returns a Promise, so we can use:

```ts
const delays = await runOneIteration();
```

This ensures:

- one iteration completes before the next starts
- no overlap between runs
- more consistent measurements

---

#### 5) Averaging multiple runs

And finally we:

1. Run the experiment multiple times (e.g., 50 iterations)
2. Sum the results for each task
3. Divide by the number of iterations

Example idea:

```ts
sums[label] += delays[label];
```

Then:

```ts
average = sums[label] / ITERATIONS;
```

This reduces noise and gives a more stable result.

---

### 3. Final Experiment Implementation

#### Single iteration

```ts
function runOneIteration(): Promise<Record<Label, number>> {
  return new Promise((resolve) => {
    let tBlockEnd = 0;
    const delays: Partial<Record<Label, number>> = {};
    let pending = 4;

    const finish = (label: Label) => {
      delays[label] = performance.now() - tBlockEnd;
      pending--;
      if (pending === 0) {
        resolve(delays as Record<Label, number>);
      }
    };

    // Ensure all four callbacks are registered from a fresh macrotask tick.
    setImmediate(() => {
      setTimeout(() => finish("setTimeout"), 0);
      setImmediate(() => finish("setImmediate"));
      process.nextTick(() => finish("nextTick"));
      Promise.resolve().then(() => finish("promise"));

      const start = Date.now();
      while (Date.now() - start < 100) {}

      tBlockEnd = performance.now();
    });
  });
}
```

#### Running multiple iterations

```ts
async function main(): Promise<void> {
  const WARMUP_ITERATIONS = 5;
  const sums: Record<Label, number> = {
    nextTick: 0,
    promise: 0,
    setImmediate: 0,
    setTimeout: 0,
  };

  // Warmup: discard a few runs so cold-start costs don't skew the mean.
  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    await runOneIteration();
  }

  for (let i = 0; i < ITERATIONS; i++) {
    const delays = await runOneIteration();
    for (const label of LABEL_ORDER) {
      sums[label] += delays[label];
    }
  }

  const runs: EventLoopRun[] = LABEL_ORDER.map((label) => ({
    label,
    delayMs: Number((sums[label] / ITERATIONS).toFixed(4)),
  }));
}
```

### 4. Expected Results

- `nextTick` → first
- `promise` → second
- `setImmediate` / `setTimeout` → later

---

## Running the experiment

Run locally:

```bash
pnpm run benchmark:event-loop
```

This will generate a result file at `results/event-loop.json`.

The output includes two parts:

- **`runs`**: averaged delay per task (used for the bar chart)
- **`series`**: per-iteration delay points used for the warmup + timed line graphs

---

## Analysis

- Tasks scheduled as microtasks execute immediately after the current operation completes
- Macrotasks depend on the event loop phase and system timing
- Blocking the loop introduces artificial latency across all async operations

> The event loop is highly sensitive to blocking code. Even small CPU delays impact the entire system.

---

## Explore the Code

These variations help you understand how the event loop behaves under different conditions. Each change isolates one variable so you can observe its impact.

### 1) Reduce the blocking time

Change:

```ts
while (Date.now() - start < 100)
```

to a smaller value (e.g., `10ms`, `1ms`).

**What to observe:**

- Delays shrink proportionally
- Ordering remains the same
- Variability may increase as timings get closer

### 2) Remove the blocking loop entirely

Delete the `while` loop.

**What to observe:**

- Delays become near-zero
- Ordering is still preserved
- Differences between mechanisms become harder to measure

### 3) Increase the number of iterations

Change:

```ts
const ITERATIONS = 50;
```

to a higher value (e.g., `200`).

**What to observe:**

- Averages stabilize
- Outliers have less impact
- Results become more consistent

### 4) Add more microtasks

Example:

```ts
Promise.resolve().then(() => finish("promise-1"));
Promise.resolve().then(() => finish("promise-2"));
```

**What to observe:**

- Microtasks execute before macrotasks
- They run in insertion order

### 5) Add nested scheduling

Example:

```ts
setTimeout(() => {
  Promise.resolve().then(() => finish("nested-promise"));
}, 0);
```

**What to observe:**

- Nested microtasks execute before the next macrotask
- Helps visualize event loop phase transitions

### 6) Replace busy loop with CPU work

Instead of a `while`, try:

```ts
for (let i = 0; i < 1e8; i++) {}
```

**What to observe:**

- Similar blocking effect
- Confirms CPU-bound work blocks the event loop

---

## Final takeaways

The priority order reflects intent and system design:

- `process.nextTick`  
  → Critical internal adjustments that must happen immediately
- Promises (microtasks)  
  → Continuations of async logic that should run as soon as possible
- Macrotasks (`setImmediate`, `setTimeout`)  
  → General scheduling for future execution

- Use **Promises / async-await** for most async logic
- Use `setImmediate` or `setTimeout` to defer work
- Use `process.nextTick` carefully, only when you need strict ordering

Each tool exists for a specific reason, and understanding their priority helps avoid subtle bugs and performance issues.

------

# Async vs Sync I/O

*Experiment 02*

## Concept

Node.js exposes two paradigms for I/O: synchronous APIs (e.g. `readFileSync`) that block the event loop until the operation completes, and asynchronous APIs (e.g. `readFile`, `fetch`) that yield control back to the event loop while waiting, allowing other work to proceed concurrently.

In theory, **async I/O shines when operations can overlap**. The event loop dispatches multiple requests and collects results as they arrive, rather than waiting for each one in turn. **Sync I/O**, on the other hand, follows a single sequential path with no fan-out of concurrent completions, which can make it **faster when there's nothing to parallelize** or when the async alternative queues far more concurrent work than the runtime can absorb cheaply.

This experiment measures that tradeoff by reading different amounts of data under both paradigms, and observing how each approach behaves as the amount of data grows.

---

## Hypothesis

**Sync** will perform competitively at low file counts and in cache-dominated cases, where sequential execution avoids fan-out costs (thread-pool queuing, many allocations, promise completions) that buy little when real I/O latency is gone.

**Async** is expected to pull ahead as N scales, since concurrent requests can overlap I/O latency that the sequential approach must stack. However, the actual speedup is unlikely to approach the theoretical ceiling, considering that real-world factors will tax the async path in ways that are difficult to predict without running the experiment.

**The core question** is not simply which paradigm wins, but at what scale async concurrency becomes worth its overhead and how consistent that advantage is as load increases.

---

## Methodology

### 1. Naive Benchmark

To test the hypothesis, we start with a minimal setup comparing `readFileSync` (blocking) and `readFile` + `Promise.all` (non-blocking):

```ts
function measureSync(path: string, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) readFileSync(path);
  return performance.now() - t0;
}

async function measureAsync(path: string, n: number): Promise<number> {
  const t0 = performance.now();
  await Promise.all(Array.from({ length: n }, () => readFile(path)));
  return performance.now() - t0;
}
```

Two effects combine. **Reading the same path repeatedly keeps data in the OS page cache**, so disk latency largely disappears—there is little real I/O wait for async concurrency to overlap. Separately, `measureAsyncSameFile` fans out *N* concurrent `readFile` calls via `Promise.all`. Those operations run on libuv's fixed-size thread pool (default four workers): at large *N* (e.g. 1000), work queues up, threads contend, and you pay for *N* buffer allocations, *N* promise resolutions and microtasks, and often extra GC pressure—while sync runs *N* sequential reads with none of that fan-out. **The honest picture is not that sync "skips Promise scheduling" in the abstract; it is that async here pays thread-pool contention and allocation amplification that a hot-cache workload does not amortize, and that sync avoids entirely.**

We will keep this test in the final study, however. It serves as a useful baseline: by comparing its absolute values against the corrected benchmark, we can quantify exactly how much the cache inflates sync's advantage and ground the rest of the results in something concrete.

> **Key insight:** Naive “same file N times” benchmarks hit **OS caching** and, on the async side, **mass `Promise.all` fan-out against a small libuv pool**—both skew results toward sync.

### 2. Corrected Benchmark: HTTP Server

Reading **unique files instead of the same cached path seems like the natural fix**, but in practice it makes no difference. The OS page cache warms up fast enough that even distinct local file reads stop reflecting real I/O latency almost immediately. The actual solution combines both: **reading unique file regions and introducing a layer the OS cache cannot short-circuit.**

#### HTTP Server

We spin up a local HTTP server that serves fixed-size byte regions from a single backing file, replacing file reads with `fetch` calls against it:

```ts
const server = createServer((req, res) => {
  const match = /^\/range\/(\d+)$/.exec(new URL(req.url, "http://127.0.0.1").pathname);
  const regionIndex = Number.parseInt(match[1], 10);
  const start = regionIndex * readLen;
  createReadStream(filePath, { start, end: start + readLen - 1 }).pipe(res);
});
server.listen(0, "127.0.0.1");
```

Each request carries real network and server processing latency that accumulates meaningfully at scale — **exactly the condition where overlapping in-flight work should pay off**. The server runs locally to keep the experiment self-contained and reproducible, with no external dependencies.

#### Warmup

Before the timed runs begin, the server receives a fixed number of warmup requests against region `0`:

```ts
const UNIQUE_WARMUP_REQUESTS = 20;

for (let i = 0; i < UNIQUE_WARMUP_REQUESTS; i++) {
  await fetchRangeBody(rangeServer.baseUrl, 0);
}
```

This ensures TCP connections and server internals are initialized before measurement starts, so the **first timed request doesn't pay a disproportionate cold-start cost** that would skew the N=10 results most.

#### Unique File Regions

Without separate offsets, both legs would read the same regions, meaning not only would the concurrent run benefit from pages already warmed by the sequential run, but the sequential run itself would benefit from its own previous points, as earlier file count measurements would warm the regions read by later ones.

Both timed legs use async `fetch`; the comparison is **sequential await-in-order versus bounded concurrency** over a latency-bearing transport, not blocking vs non-blocking I/O. The legs use **independent slabs of the backing file**, and both advance their starting position after each file count point:

```ts
let sequentialOffset = UNIQUE_SYNC_RESERVED_REGIONS;
let concurrentOffset = UNIQUE_REGIONS_PER_LEG;

for (const fileCount of FILE_COUNTS) {
  const sequentialMs = await measureSequentialHttp(rangeServer.baseUrl, sequentialOffset, fileCount);
  const concurrentMs = await measureConcurrentHttp(rangeServer.baseUrl, concurrentOffset, fileCount);
  sequentialOffset += fileCount;
  concurrentOffset += fileCount;
}
```

This guarantees that for every file count point, both legs read regions that have never been touched before. This means no cross-contamination between legs, and no carry-over warmth from a previous point in the same leg.

### 3. Concurrency Design

With the HTTP server in place, the concurrent leg needs a concurrency strategy. **The simplest approach is to fire all N requests at once with** `Promise.all`, but this is unrealistic: It floods the server with connections, which causes back-pressure, resource exhaustion and in real world applications could cause timeouts.

Instead, we use a bounded worker pool: **a fixed number of workers run concurrently**, each picking up the next request as soon as it finishes the previous one:

```ts
const workers = Array.from({ length: concurrency }, async () => {
  while (true) {
    const i = next++;
    if (i >= n) return;
    await fetchRangeBody(baseUrl, i);
  }
});
await Promise.all(workers);
```

This mirrors how async I/O is actually used in production: a controlled number of in-flight operations rather than an unbounded burst.

Note: the current benchmark uses a fixed worker count (see `UNIQUE_HTTP_CONCURRENCY` in `scripts/async-vs-sync-benchmark.ts`).

---

## Running the experiment

Run locally:

```bash
pnpm run benchmark:async-vs-sync
```

This writes `results/async-vs-sync.json` with two scenarios:

- **`cachedSameFile`**, the naive benchmark, reading the same file N times.
- **`uniqueFiles`**, HTTP range fetches over fresh regions each point — sequential vs concurrent scheduling (both async `fetch`).

Upload that file below to plot both curves.

> Small environment differences (CPU load, background processes, Node version, OS caching, TCP warmup) can move numbers around. Run the benchmark a few times and trust consistent trends over a single run.

---

## Explore the Code

The benchmark is designed to be tweaked. Each parameter below changes a meaningful variable in the experiment. Run the benchmark after each change and observe how the results shift.

### 1) Control parallelism

Change:

```ts
const UNIQUE_HTTP_CONCURRENCY = 50;
```

Set it to `1` to make the concurrent leg fully sequential, removing all parallelism. Then increase it progressively to `3`, `10`, `50`, `100`.

**What to observe:**

- How little the speedup curve changes across values
- At what point adding more workers stops making any difference

### 2) Change the scale

Change:

```ts
const FILE_COUNTS = [10, 50, 100, 500, 1000] as const;
```

Add smaller values like `1` and `5`, or push higher with `5000` and `10000`.

**What to observe:**

- Where concurrency starts paying off on the HTTP scenario
- Whether sync's dominance in the cached scenario holds at extreme scale

### 3) Change payload size

Change:

```ts
const ASYNC_VS_SYNC_FILE_BYTES = 2 ** 14; // 16 KiB
```

Try a much smaller value like `1024` (1 KiB) or a larger one like `2 ** 20` (1 MiB).

**What to observe:**

- Whether file size affects the crossover point between sync and async
- How the HTTP server throughput holds up when serving much larger payloads per request

### 4) Stabilize the average

Change:

```ts
const REPEATS_PER_POINT_CACHED = 3;
```

Increase it to `10` or `20` to get more stable averages, or reduce it to `1` to see how much variance a single run carries.

**What to observe:**

- Whether the cached same-file results stabilize across repeats
- How much the averaged values shift from the 3-repeat baseline

### 5) Remove warmup effects

Change:

```ts
const UNIQUE_WARMUP_REQUESTS = 20;
```

Set it to `0` to remove warmup entirely.

**What to observe:**

- Whether the `N=10` results become noticeably noisier or skewed compared to runs with warmup
- How much cold-start TCP and server initialization cost bleeds into the first measured requests

### 6) Reduce server overhead

In `startRangeServer`, replace streaming with a buffered response.

Change:

```ts
const stream = createReadStream(filePath, { start, end });
```

Tip: the buffered version is already implemented. Run:

```bash
pnpm run benchmark:async-vs-sync-buffered
```

**What to observe:**

- Whether eliminating stream overhead changes the concurrent leg in the `uniqueFiles` scenario
- Whether the effect is most visible in the `N=50–100` range where the concurrent leg struggles most

---

## Final takeaways

The practical takeaway for Node.js developers is that **async I/O is not a free performance upgrade**. It pays off reliably only when latency is real, the workload is large enough to amortize its overhead, and the bottleneck is genuinely in the I/O wait rather than in the runtime or the server handling the requests. For small workloads or cache-friendly reads, sync is simpler and faster.

------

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

Warmup is applied before each measurement phase, but each pass warms something different and it is important to be precise about what.

- **Before `workerMs`:** A configurable number of cold worker runs are discarded before timing begins. These **do not warm the next isolate**, just reduce first-run noise. The warmup lets the OS pre-cache the worker script and allows the libuv thread pool to stabilize, but each measured run still spawns a fresh V8 instance that starts cold.

- **Before `mainMs`:** The same number of throwaway `primeSieve` calls are made on the main thread before timing. This is **symmetric with the warm worker's pre-run count**, ensuring both are compared after an equivalent number of JIT-compilation opportunities. Without this, `mainMs` would be measuring a partially cold V8 state against a fully warm worker.

- **Before `warmWorkerMs`:** Throwaway jobs are sent to the persistent worker before the timer starts. These warm the worker's V8 instance in the same spirit as the main-thread warmup above.

```ts
const WARMUP_COLD_RUNS = 2;
const WARMUP_WARM_WORKER_RUNS = 2;
const WARMUP_MAIN_RUNS = WARMUP_WARM_WORKER_RUNS;

for (const limit of LIMITS) {
  // workerMs: Stabilize OS caching and libuv thread pool
  for (let i = 0; i < WARMUP_COLD_RUNS; i++) {
    await runColdWorkerOnce(limit);
  }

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

- **Before the scaling section:** A **full pool at maximum size runs one job each** before timing begins. This ensures all workers in the pool have loaded the script and JIT-compiled the function before any wall-time measurement starts. A short settle delay follows each warmup phase to allow OS scheduling pressure to subside.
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
const WARMUP_COLD_RUNS = 2;
```

**Set `WARMUP_COLD_RUNS` to 0, then to 10.** At 0 the OS has not pre-cached the worker script before the first timed run. At 10 the path has been exercised many more times before timing begins.

**What to observe:**
- Does `workerMs` change at small input sizes when warmup is removed entirely?
- Does increasing to 10 warmup runs reduce `workerMs` or its variance, or does it stay flat?
- At which input size, if any, does the warmup have the most visible effect?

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
const LIMITS = [200_000, 500_000, 1_500_000, 4_000_000, 10_000_000] as const;
```

**Change `LIMITS` to smaller input sizes.** Swap the input size ladder to `[100_000, 250_000, 500_000, 1_750_000, 1_000_000]`. Each job now finishes faster across the board, shifting the balance between compute time and overhead at every point in the curve.

**What to observe:**
- Does `workerMs` remain in roughly the same range even as the computation becomes lighter, indicating that spawn cost really dominates?
- Does the gap between `mainMs` and `warmWorkerMs` narrow or widen at smaller limits?

### 6) Scaling sieve limit

Change:

```ts
const SCALING_SIEVE_LIMIT = 4_000_000;
```

**Reduce `SCALING_SIEVE_LIMIT` from 4 000 000 to 200 000.** Each job now finishes much faster, making IPC overhead proportionally larger relative to compute time.

**What to observe:**
- Does the 1-worker case get closer to or further from the sequential baseline?
- At which worker count, if any, does wall time stop improving?
- Does the regression at high worker counts appear earlier, later, or not at all?

### 7) Challenge: replace the prime sieve with matrix multiplication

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