# Async vs Sync I/O

*Experiment 02*

## Concept

Node.js exposes two paradigms for I/O: synchronous APIs (e.g. `readFileSync`) that block the event loop until the operation completes, and asynchronous APIs (e.g. `readFile`, `fetch`) that yield control back to the event loop while waiting, allowing other work to proceed concurrently.

In theory, **async I/O shines when operations can overlap**. The event loop dispatches multiple requests and collects results as they arrive, rather than waiting for each one in turn. **Sync I/O**, on the other hand, is simpler and carries less scheduling overhead, which can make it **faster when there's nothing to parallelize**.

This experiment measures that tradeoff by reading different amounts of data under both paradigms, and observing how each approach behaves as the amount of data grows.

---

## Hypothesis

**Sync** will perform competitively at low file counts, where the simplicity of sequential execution and the absence of scheduling overhead work in its favor.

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

The problem with this approach is that **repeatedly reading the same file path allows the OS to cache the file in memory**, effectively removing disk latency from the equation. Since there is no real I/O wait to hide, async concurrency offers no advantage and **sync wins simply because it avoids Promise scheduling overhead entirely.**

We will keep this test in the final study, however. It serves as a useful baseline: by comparing its absolute values against the corrected benchmark, we can quantify exactly how much the cache inflates sync's advantage and ground the rest of the results in something concrete.

> **Key insight:** Naive “same file N times” benchmarks results in **OS caching** which can make sync look unrealistically good.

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

Each request carries real network and server processing latency that accumulates meaningfully at scale — **exactly the condition where async concurrency should have something to prove**. The server runs locally to keep the experiment self-contained and reproducible, with no external dependencies.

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

Without separate offsets, both paths would read the same regions, meaning not only would the async run benefit from pages already warmed by the sync run, but the sync run itself would benefit from its own previous points, as earlier file count measurements would warm the regions read by later ones.

Instead, **sync and async operate on completely independent slabs of the backing file**, and both advance their starting position after each file count point:

```ts
let syncOffset = UNIQUE_SYNC_RESERVED_REGIONS;
let asyncOffset = UNIQUE_REGIONS_PER_LEG;

for (const fileCount of FILE_COUNTS) {
  const syncMs = await measureSequentialHttp(rangeServer.baseUrl, syncOffset, fileCount);
  const asyncMs = await measureConcurrentHttp(rangeServer.baseUrl, asyncOffset, fileCount);
  syncOffset += fileCount;
  asyncOffset += fileCount;
}
```

This guarantees that for every file count point, both paths read regions that have never been touched before. This means no cross-contamination between sync and async, and no carry-over warmth from a previous point in the same leg.

### 3. Concurrency Design

With the HTTP server in place, the async path needs a concurrency strategy. **The simplest approach is to fire all N requests at once with** `Promise.all`, but this is unrealistic: It floods the server with connections, which causes back-pressure, resource exhaustion and in real world applications could cause timeouts.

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
- **`uniqueFiles`**, the corrected benchmark, fetching N distinct regions via the local HTTP range server.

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

Set it to `1` to make the async path fully sequential, removing all parallelism. Then increase it progressively to `3`, `10`, `50`, `100`.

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

- Where async starts paying off on the HTTP scenario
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

- Whether eliminating stream overhead changes async's performance in the `uniqueFiles` scenario
- Whether the effect is most visible in the `N=50–100` range where async struggles most

---

## Final takeaways

The practical takeaway for Node.js developers is that **async I/O is not a free performance upgrade**. It pays off reliably only when latency is real, the workload is large enough to amortize its overhead, and the bottleneck is genuinely in the I/O wait rather than in the runtime or the server handling the requests. For small workloads or cache-friendly reads, sync is simpler and faster.
