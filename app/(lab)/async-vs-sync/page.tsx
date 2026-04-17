import { CodeBlock } from "@/components/lab/code-block";
import { AsyncVsSyncResults } from "@/components/lab/async-vs-sync-results";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { KeyInsight } from "@/components/lab/key-insight";

const codeNaiveBenchmark = `function measureSync(path: string, n: number): number {
  const t0 = performance.now();
  for (let i = 0; i < n; i++) readFileSync(path);
  return performance.now() - t0;
}

async function measureAsync(path: string, n: number): Promise<number> {
  const t0 = performance.now();
  await Promise.all(Array.from({ length: n }, () => readFile(path)));
  return performance.now() - t0;
}`;

const codeRangeServer = `const server = createServer((req, res) => {
  const match = /^\\/range\\/(\\d+)$/.exec(new URL(req.url, "http://127.0.0.1").pathname);
  const regionIndex = Number.parseInt(match[1], 10);
  const start = regionIndex * readLen;
  createReadStream(filePath, { start, end: start + readLen - 1 }).pipe(res);
});
server.listen(0, "127.0.0.1");`;

const codeUniqueWarmup = `const UNIQUE_WARMUP_REQUESTS = 20;

for (let i = 0; i < UNIQUE_WARMUP_REQUESTS; i++) {
  await fetchRangeBody(rangeServer.baseUrl, 0);
}`;

const codeUniqueFileRegions = `let sequentialOffset = UNIQUE_SYNC_RESERVED_REGIONS;
let concurrentOffset = UNIQUE_REGIONS_PER_LEG;

for (const fileCount of FILE_COUNTS) {
  const sequentialMs = await measureSequentialHttp(rangeServer.baseUrl, sequentialOffset, fileCount);
  const concurrentMs = await measureConcurrentHttp(rangeServer.baseUrl, concurrentOffset, fileCount);
  sequentialOffset += fileCount;
  concurrentOffset += fileCount;
}`;

const codeConcurrencyDesign = `const workers = Array.from({ length: concurrency }, async () => {
  while (true) {
    const i = next++;
    if (i >= n) return;
    await fetchRangeBody(baseUrl, i);
  }
});
await Promise.all(workers);`;

const codeExploreConcurrency = `const UNIQUE_HTTP_CONCURRENCY = 10;`;

const codeExploreFileCounts = `const FILE_COUNTS = [10, 40, 90, 180, 340, 680, 1000] as const;`;

const codeExploreFileBytes = `const ASYNC_VS_SYNC_FILE_BYTES = 2 ** 14; // 16 KiB`;

const codeExploreCachedRepeats = `const REPEATS_PER_POINT_CACHED = 20;`;

const codeExploreWarmupRequests = `const UNIQUE_WARMUP_REQUESTS = 20;`;

const codeExploreServerStrategyStream = `const stream = createReadStream(filePath, { start, end });`;

const runCommand = `pnpm run benchmark:async-vs-sync`;
const runBufferedCommand = `pnpm run benchmark:async-vs-sync-buffered`;

export default function AsyncVsSyncPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in">
        <p className="font-mono text-xs text-primary uppercase tracking-widest mb-1">Experiment 02</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Async vs Sync I/O</h1>
      </div>

      <ExperimentSection title="Concept">
        <div className="space-y-4">
          <p>
            Node.js exposes two paradigms for I/O: synchronous APIs (e.g.{" "}
            <code className="font-mono text-primary text-sm">readFileSync</code>) that block the event loop until the
            operation completes, and asynchronous APIs (e.g.{" "}
            <code className="font-mono text-primary text-sm">readFile</code>,{" "}
            <code className="font-mono text-primary text-sm">fetch</code>) that yield control back to the event loop while
            waiting, allowing other work to proceed concurrently.
          </p>
          <p>
            In theory, <strong className="text-foreground">async I/O shines when operations can overlap</strong>.
            The event loop dispatches multiple requests and collects results as they arrive, rather than waiting for each one in turn.
            <strong className="text-foreground">Sync I/O</strong>, on the other hand, follows a single sequential path with no fan-out of
            concurrent completions, which can make it <strong className="text-foreground">faster when there&apos;s nothing to parallelize</strong>{" "}
            or when the async alternative queues far more concurrent work than the runtime can absorb cheaply.
          </p>
          <p>
            This experiment measures that tradeoff by reading different amounts of data under both paradigms, and observing how
            each approach behaves as the amount of data grows.
          </p>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Hypothesis">
        <div className="space-y-4">
          <p>
            <strong className="text-foreground">Sync</strong> will perform competitively at low file counts and in
            cache-dominated cases, where sequential execution avoids fan-out costs (thread-pool queuing, many allocations,
            promise completions) that buy little when real I/O latency is gone.
          </p>
          <p>
            <strong className="text-foreground">Async</strong> is expected to pull ahead as N scales, since concurrent
            requests can overlap I/O latency that the sequential approach must stack. However, the actual speedup is
            unlikely to approach the theoretical ceiling, considering that real-world factors will tax the async path in ways
            that are difficult to predict without running the experiment.
          </p>
          <p>
            <strong className="text-foreground">The core question</strong> is not simply which paradigm wins, but at what
            scale async concurrency becomes worth its overhead and how consistent that advantage is as load increases.
          </p>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Methodology">
        <div className="space-y-6">
          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">1. Naive Benchmark</h3>
            <p className="mb-3">
              To test the hypothesis, we start with a minimal setup comparing{" "}
              <code className="font-mono text-primary text-sm">readFileSync</code> (blocking) and{" "}
              <code className="font-mono text-primary text-sm">readFile</code> +{" "}
              <code className="font-mono text-primary text-sm">Promise.all</code> (non-blocking):
            </p>
            <CodeBlock code={codeNaiveBenchmark} language="typescript" />
            <div className="my-4 space-y-3">
              <p>
                The problem with this approach is that <strong className="text-foreground">repeatedly reading the same
                file path allows the OS to cache the file in memory</strong>, effectively removing disk latency from
                the equation. Since there is no real I/O wait to hide, async concurrency offers no advantage and{" "}
                <strong className="text-foreground">sync wins simply because it avoids Promise scheduling overhead entirely.</strong>
              </p>
              <p>
                In addition to that, as the file count grows, the <strong className="text-foreground">libuv’s fixed-size thread
                pool</strong> (default: 4 workers) becomes a bottleneck. <code className="font-mono text-primary text-sm">Promise.all</code> fans out many <code className="font-mono text-primary text-sm">readFile</code> calls, causing
                queued work, thread contention, and N buffer allocations, N promise resolutions and increased GC pressure.
              </p>
              <p>
                In a hot-cache scenario, these costs are not amortized by real I/O latency. The async path adds overhead
                without meaningful concurrency gains, while sync performs simple sequential reads with none of that fan-out. 
                <strong className="text-foreground">The key point is that async introduces contention and allocation 
                overhead that only pays off when real latency exists</strong>.
              </p>
            </div>
            <KeyInsight>
              Naive “same file N times” benchmarks hit <strong className="text-foreground">OS caching</strong> and, on the async side,{" "}
              <strong className="text-foreground">mass Promise.all fan-out against a small libuv pool</strong>, both skew results toward sync.
            </KeyInsight>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">
              2. Corrected Benchmark: HTTP Server
            </h3>
            <div className="space-y-4">
              <p>
                Reading <strong className="text-foreground">unique files instead of the same cached path seems like the natural fix</strong>, but in practice it
                makes no difference. The OS page cache warms up fast enough that even distinct local file reads stop reflecting
                real I/O latency almost immediately. The actual solution combines both: <strong className="text-foreground">reading unique file regions{" "}
                  and introducing a layer the OS cache cannot short-circuit.</strong>
              </p>

              <div className="space-y-3">
                <h4 className="text-base font-semibold text-foreground tracking-tight">HTTP Server</h4>
                <p>
                  We spin up a local HTTP server that serves fixed-size byte regions from a single backing file, replacing
                  file reads with <code className="font-mono text-primary text-sm">fetch</code> calls against it:
                </p>
                <CodeBlock code={codeRangeServer} language="typescript" />
                <p>
                  Each request carries real network and server processing latency that accumulates meaningfully at
                  scale, <strong className="text-foreground">exactly the condition where overlapping in-flight work should pay off</strong>. The server runs
                  locally to keep the experiment self-contained and reproducible, with no external dependencies.
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="text-base font-semibold text-foreground tracking-tight">Warmup</h4>
                <p>
                  Before the timed runs begin, the server receives a fixed number of warmup requests against region{" "}
                  <code className="font-mono text-primary text-sm">0</code>:
                </p>
                <CodeBlock code={codeUniqueWarmup} language="typescript" />
                <p>
                  This ensures TCP connections and server internals are initialized before measurement starts, so the <strong className="text-foreground">first
                    timed request doesn&apos;t pay a disproportionate cold-start cost </strong> that would skew the N=10 results most.
                </p>
              </div>

              <div className="space-y-3">
                <h4 className="text-base font-semibold text-foreground tracking-tight">Unique File Regions</h4>
                <p>
                  Without separate offsets, both legs would read the same regions, meaning not only would the concurrent
                  run benefit from pages already warmed by the sequential run, but the sequential run itself would benefit
                  from its own previous points, as earlier file count measurements would warm the regions read by later
                  ones.
                </p>
                <p>
                  Both timed legs use async <code className="font-mono text-primary text-sm">fetch</code>; the comparison
                  is <strong className="text-foreground">sequential await-in-order versus bounded concurrency</strong> over
                  a latency-bearing transport, not blocking vs non-blocking I/O. The legs use{" "}
                  <strong className="text-foreground">independent slabs of the backing file</strong>, and both advance their
                  starting position after each file count point:
                </p>
                <CodeBlock code={codeUniqueFileRegions} language="typescript" />
                <p>
                  This guarantees that for every file count point, both legs read regions that have never been touched before.
                  This means no cross-contamination between legs, and no carry-over warmth from a previous point in the same
                  leg.
                </p>
              </div>
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">3. Concurrency Design</h3>
            <div className="space-y-3">
              <p>
                With the HTTP server in place, the concurrent leg needs a concurrency strategy. <strong className="text-foreground">The simplest approach is to
                  fire all N requests at once with </strong>{" "}
                <code className="font-mono text-primary text-sm">Promise.all</code>, but this is unrealistic: It
                floods the server with connections, which causes back-pressure, resource exhaustion and in real world applications could cause timeouts.
              </p>
              <p>
                Instead, we use a bounded worker pool: <strong className="text-foreground">a fixed number of workers run concurrently</strong>, each picking up the
                next request as soon as it finishes the previous one:
              </p>
              <CodeBlock code={codeConcurrencyDesign} language="typescript" />
              <p>
                This mirrors how async I/O is actually used in production: a controlled number of in-flight operations
                rather than an unbounded burst.
              </p>
              <p className="text-sm text-muted-foreground">
                Note: the current benchmark uses a fixed worker count (see{" "}
                <code className="font-mono text-primary text-xs">UNIQUE_HTTP_CONCURRENCY</code> in{" "}
                <code className="font-mono text-primary text-xs">scripts/async-vs-sync-benchmark.ts</code>).
              </p>
            </div>
          </div>
        </div>
      </ExperimentSection>

      <ExperimentSection title="Running the experiment">
        <p className="mb-3">Run locally:</p>
        <CodeBlock code={runCommand} language="bash" />
        <p className="mt-3">
          This writes <code className="font-mono text-primary text-xs">results/async-vs-sync.json</code> with two scenarios:
        </p>
        <ul className="list-disc pl-5 space-y-2 mt-3">
          <li>
            <code className="font-mono text-primary text-sm">cachedSameFile</code>, the naive benchmark, reading the same
            file N times.
          </li>
          <li>
            <code className="font-mono text-primary text-sm">uniqueFiles</code>, HTTP range fetches over fresh regions
            each point — sequential vs concurrent scheduling (both async <code className="font-mono text-primary text-sm">fetch</code>).
          </li>
        </ul>
        <p className="mt-3">Upload that file below to plot both curves.</p>
      </ExperimentSection>

      <AsyncVsSyncResults />

      <KeyInsight>
        Small environment differences (CPU load, background processes, Node version, OS
        caching, TCP warmup) can move numbers around. Run the benchmark a few times and trust consistent trends over a
        single run.
      </KeyInsight>

      <ExperimentSection title="Explore the Code">
        <div className="space-y-6">
          <p className="mb-3">
            The benchmark is designed to be tweaked. Each parameter below changes a meaningful variable in the experiment.
            Run the benchmark after each change and observe how the results shift.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5">
            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">1) Control parallelism</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreConcurrency} language="typescript" />
              <p className="mb-2">
                Set it to <code className="font-mono text-primary text-sm">1</code> to make the concurrent leg fully sequential,
                removing all parallelism. Then try{" "}
                <code className="font-mono text-primary text-sm">3</code>,{" "}
                <code className="font-mono text-primary text-sm">8</code>, and{" "}
                <code className="font-mono text-primary text-sm">50</code>.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-3">
                <li>How little the speedup curve changes</li>
                <li>
                  At what point adding more workers stops making any difference
                </li>
              </ul>
              <p className="text-sm text-muted-foreground">
              <strong className="text-sm text-foreground font-semibold">Tip: </strong>libuv&apos;s default thread pool is set to{" "}
              <code className="font-mono text-primary text-sm">4</code>{" "}workers and undici&apos;s per-origin socket cap is 
              set to <code className="font-mono text-primary text-sm">6</code>.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">2) Change the scale</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreFileCounts} language="typescript" />
              <p className="mb-2">
                Add smaller values like <code className="font-mono text-primary text-sm">1</code> and{" "}
                <code className="font-mono text-primary text-sm">5</code>, or push higher with{" "}
                <code className="font-mono text-primary text-sm">5000</code> and{" "}
                <code className="font-mono text-primary text-sm">10000</code>.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Where concurrency starts paying off on the HTTP scenario</li>
                <li>Whether sync&apos;s dominance in the cached scenario holds at extreme scale</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">3) Change payload size</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreFileBytes} language="typescript" />
              <p className="mb-2">
                Try a much smaller value like <code className="font-mono text-primary text-sm">1024</code> (1 KiB) or a
                larger one like <code className="font-mono text-primary text-sm">2 ** 20</code> (1 MiB).
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Whether file size affects the crossover point between sync and async</li>
                <li>How the HTTP server throughput holds up when serving much larger payloads per request</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">4) Remove warmup effects</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreWarmupRequests} language="typescript" />
              <p className="mb-2">
                Set it to <code className="font-mono text-primary text-sm">0</code> to remove warmup entirely.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Whether the <code className="font-mono text-primary text-sm">N=10</code> results become noticeably noisier
                  or skewed compared to runs with warmup
                </li>
                <li>
                  How much cold-start TCP and server initialization cost bleeds into the first measured requests
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">5) Stabilize the average</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreCachedRepeats} language="typescript" />
              <p className="mb-2">
                Reduce it to <code className="font-mono text-primary text-sm">3</code> or{" "}
                <code className="font-mono text-primary text-sm">1</code> to see how much variance a single run carries
                against the 20-repeat baseline.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  At low repeat counts, look for a &ldquo;fast window&rdquo; mid-curve where one{" "}
                  <code className="font-mono text-primary text-sm">fileCount</code> is disproportionately fast. That&apos;s
                  V8&apos;s <strong className="text-foreground">TurboFan tier-up</strong> landing mid-measurement: once the{" "}
                  <code className="font-mono text-primary text-sm">readFile</code> mapper and{" "}
                  <code className="font-mono text-primary text-sm">Promise.all</code> wrapper get hot enough, they&apos;re
                  recompiled to optimized code, and whichever point spans that transition reports an artificially low time.
                  Higher repeat counts let the JIT stabilize before timing starts, and the anomaly melts into the curve.
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">6) Reduce server overhead</h4>
              <p className="mb-2">
                In <code className="font-mono text-primary text-sm">startRangeServer</code>, replace streaming with a buffered
                response.
              </p>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreServerStrategyStream} language="typescript" />
              <p className="text-sm text-muted-foreground">
                Tip: the buffered version is already implemented. Run{" "}
                <code className="font-mono text-primary text-xs">{runBufferedCommand}</code>.
              </p>
              <p className="font-semibold text-foreground mb-2 mt-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Whether eliminating stream overhead changes the concurrent leg in the{" "}
                  <code className="font-mono text-primary text-sm">uniqueFiles</code> scenario
                </li>
                <li>
                  Whether the effect is most visible in the{" "}
                  <code className="font-mono text-primary text-sm">N=50–100</code> range where the concurrent leg struggles most
                </li>
              </ul>
            </div>
          </div>
        </div>
      </ExperimentSection>

      <ExperimentSection title="Final takeaway">
        <p>
          The practical takeaway for Node.js developers is that <strong className="text-foreground">async I/O is not a free performance upgrade</strong>.
          It pays off reliably only when latency is real, the workload is large enough to amortize its overhead,
          and the bottleneck is genuinely in the I/O wait rather than in the runtime or the server handling the requests.
          For small workloads or cache-friendly reads, sync is simpler and faster.
        </p>
      </ExperimentSection>
    </div>
  );
}
