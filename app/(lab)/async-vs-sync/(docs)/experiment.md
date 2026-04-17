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
const UNIQUE_HTTP_CONCURRENCY = 10;
```

Set it to `1` to make the concurrent leg fully sequential, removing all parallelism. Then try `3`, `8`, `50` to see how little the curve changes past ~8 — the effective ceiling here is set by libuv's default thread pool (4) and undici's per-origin socket cap (~6), so workers beyond that mostly queue.

**What to observe:**

- How little the speedup curve changes
- At what point adding more workers stops making any difference

### 2) Change the scale

Change:

```ts
const FILE_COUNTS = [10, 40, 90, 180, 340, 680, 1000] as const;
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

### 4) Remove warmup effects

Change:

```ts
const UNIQUE_WARMUP_REQUESTS = 20;
```

Set it to `0` to remove warmup entirely.

**What to observe:**

- Whether the `N=10` results become noticeably noisier or skewed compared to runs with warmup
- How much cold-start TCP and server initialization cost bleeds into the first measured requests

### 5) Stabilize the average

Change:

```ts
const REPEATS_PER_POINT_CACHED = 20;
```

Reduce it to `3` or `1` to see how much variance a single run carries against the 20-repeat baseline.

**What to observe:**

- At low repeat counts, you may see a mid-curve “fast window” where one `fileCount` is unusually fast. This is caused by V8’s TurboFan tier-up happening mid-measurement: once `readFile` and the `Promise.all` wrapper become hot, they get optimized, skewing that point downward. With higher repeat counts, the JIT stabilizes before timing begins, and the anomaly disappears.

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
