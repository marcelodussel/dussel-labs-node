import { CodeBlock } from "@/components/lab/code-block";
import { CpuBoundResults } from "@/components/lab/cpu-bound-results";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { KeyInsight } from "@/components/lab/key-insight";

const codePrimeSieve = `function primeSieve(limit: number): number {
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
}`;

const codeMeasureMainMs = `function measureMainMs(sieveLimit: number, iterations = 1): number {
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) primeSieve(sieveLimit);
  return performance.now() - t0;
}`;

const codeRunColdWorkerOnce = `function runColdWorkerOnce(sieveLimit: number): Promise<void> {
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
      if (code !== 0) done(new Error(\`worker exited with code \${code}\`));
    });
  });
}`;

const codeMeasureWarmWorkerAvgMs = `async function measureWarmWorkerAvgMs(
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
}`;

const codeWarmupLoopSketch = `const WARMUP_COLD_RUNS = 2;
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
  // This happens inside measureWarmWorkerAvgMs
  const w = createPoolWorker();
  for (let i = 0; i < WARMUP_WARM_WORKER_RUNS; i++) {
    await runOneJobOnPoolWorker(w, limit);
  }
}`;

const codeScalingPoolWarmup = `const maxPoolSize = Math.min(CPU_CORE_COUNT, 8);
const warmPoolSize = Math.min(maxPoolSize, SCALING_ITERATIONS);
const workers = Array.from({ length: warmPoolSize }, () => createPoolWorker());
try {
  await Promise.all(workers.map((w) => runOneJobOnPoolWorker(w, SCALING_SIEVE_LIMIT)));
} finally {
  await Promise.all(workers.map((w) => w.terminate()));
}
if (WARMUP_SETTLE_MS > 0) {
  await new Promise((resolve) => setTimeout(resolve, WARMUP_SETTLE_MS));
}`;

const codeVarianceRepeats = `const REPEATS_PER_POINT = 3;

// Main thread average
const mainSamples: number[] = [];
for (let r = 0; r < REPEATS_PER_POINT; r++) mainSamples.push(measureMainMs(limit));
const mainAvg = mean(mainSamples);

// Cold worker average
const workerAvg = await measureColdWorkerAvgMs(limit, REPEATS_PER_POINT);

// Warm worker average
const warmWorkerAvg = await measureWarmWorkerAvgMs(limit, REPEATS_PER_POINT, WARMUP_WARM_WORKER_RUNS);`;

const codeMeasurePooledWallMs = `async function measurePooledWallMs(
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
}`;

const codeSequentialMainMs = `// Same function from the first part of the experiment (baseline is the same)
const sequentialMainMs = measureMainMs(SCALING_SIEVE_LIMIT, SCALING_ITERATIONS);`;

const codeScalingWorkerCounts = `function scalingWorkerCounts(): number[] {
  const cap = Math.min(CPU_CORE_COUNT, 8);
  const set = new Set<number>();
  for (let w = 1; w <= cap; w *= 2) set.add(w);
  set.add(cap);
  return Array.from(set).sort((a, b) => a - b);
}`;

const codeExploreRepeatsPerPoint = `const REPEATS_PER_POINT = 3;`;

const codeExploreWarmupColdRuns = `const WARMUP_COLD_RUNS = 10;`;

const codeExploreWarmupMainRuns = `const WARMUP_MAIN_RUNS = WARMUP_WARM_WORKER_RUNS;`;

const codeExploreScalingIterations = `const SCALING_ITERATIONS = 60;`;

const codeExploreLimits = `const LIMITS = [100_000, 800_000, 2_000_000, 5_000_000, 10_000_000] as const;`;

const codeExploreScalingSieveLimit = `const SCALING_SIEVE_LIMIT = 2_000_000;`;

const codeExploreMatMul = `function matMul(n: number): number {
  const a = new Float64Array(n * n).map(() => Math.random());
  const b = new Float64Array(n * n).map(() => Math.random());
  const c = new Float64Array(n * n);

  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++)
      for (let j = 0; j < n; j++)
        c[i * n + j] += a[i * n + k] * b[k * n + j];

  return c[0]; // prevent dead code elimination
}`;

const runCommand = `pnpm run benchmark:cpu-bound`;

export default function CpuBoundPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in">
        <p className="font-mono text-xs text-primary uppercase tracking-widest mb-1">Experiment 03</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">CPU-bound Tasks & Worker Threads</h1>
      </div>

      <ExperimentSection title="Concept">
        <div className="space-y-4">
          <p>
            As we saw in the previous experiments, Node.js runs JavaScript on a single thread. This is rarely a problem
            for I/O-bound work, where the event loop spends most of its time waiting and can interleave tasks
            efficiently. But for CPU-bound work, such as cryptography, image processing, data parsing and complex
            computations, the story is different. A long-running calculation can block the event loop entirely until it
            finishes.
          </p>
          <p>
            Worker threads are Node.js&apos;s answer to this problem. Each worker runs in its own V8 isolate with its own
            event loop, allowing true parallel execution across CPU cores. Unlike child processes, workers share memory
            through <code className="font-mono text-primary text-sm">SharedArrayBuffer</code> and communicate via message
            passing, making them practical for splitting a single workload rather than just isolating independent ones.
          </p>
          <p>
            This experiment measures that tradeoff: how much of a CPU-bound task can be recovered by offloading it to
            worker threads, how that gain scales with the number of workers, and where the overhead of spinning up and
            coordinating workers starts to erode the benefit.
          </p>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Hypothesis">
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:gap-5">
            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h3 className="text-sm font-semibold text-foreground">Cold spawning</h3>
              <p className="mb-0">
                Spawning a new worker for every task will cost per spawn regardless of input size, because that overhead
                comes from creating a new V8 isolate. This means cold workers will be strictly slower than the main thread
                for any fast task, and only competitive for heavy workloads where compute time dwarfs spawn cost.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h3 className="text-sm font-semibold text-foreground">Warm workers</h3>
              <p className="mb-0">
                Persistent isolates should match main-thread performance closely, since they run the same JIT-compiled code
                in an equivalent V8 environment. Any gap
                between <code className="font-mono text-primary text-sm">warmWorkerMs</code> and{" "}
                <code className="font-mono text-primary text-sm">mainMs</code> reflects IPC round-trip cost rather than a
                compute difference. At small input sizes the warm worker may edge ahead slightly, as it has a dedicated
                event loop with no competition; at large input sizes IPC overhead and GC pressure inside the isolate should
                close or reverse that gap.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h3 className="text-sm font-semibold text-foreground">Scaling across multiple workers</h3>
              <p className="mb-0">
                Scaling across multiple workers should produce meaningful wall-time reductions up to the number of physical
                CPU cores, but with diminishing returns as worker count increases. Coordination overhead such as job
                dispatch, IPC, and OS scheduling grows with pool size, so the optimal worker count is expected to be well
                below the core count. Beyond the sweet spot, adding workers may cause a regression as the workload spills
                onto efficiency cores or scheduling contention increases.
              </p>
            </div>
          </div>

          <p className="text-sm text-muted-foreground">
            The crossover point where worker overhead is paid back by parallelism depends on how long each individual job
            takes.
          </p>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Methodology">
        <div className="space-y-6">
          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">1. The Workload</h3>
            <div className="space-y-4">
              <p>
                All measurements use a single CPU-bound task: a naive prime sieve (Sieve of Eratosthenes) computed up to a
                configurable upper limit. The sieve was chosen because it is pure computation with no I/O, no external
                dependencies, and fully deterministic output.
              </p>
              <CodeBlock code={codePrimeSieve} language="typescript" />
              <p>
                The implementation is deliberately unoptimized. It allocates a{" "}
                <code className="font-mono text-primary text-sm">Uint8Array</code> of size{" "}
                <code className="font-mono text-primary text-sm">limit + 1</code> on every call, iterates through it twice,
                and returns a prime count. This keeps the workload honest: V8 cannot optimize it away, and the cost scales
                predictably with input size.
              </p>
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">2. Measurement Approach</h3>
            <div className="space-y-4">
              <p>Each input size is measured three ways, producing three columns in the output:</p>
              <div className="grid grid-cols-1 gap-4 md:gap-5">
                <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-2 h-full">
                  <h4 className="text-sm font-semibold text-foreground">
                    <code className="font-mono text-primary text-sm">mainMs</code>
                  </h4>
                  <p className="mb-4">
                    The sieve runs <strong className="text-foreground">directly on the main thread</strong> with no
                    workers involved (default <code className="font-mono text-primary text-sm">iterations = 1</code> in{" "}
                    <code className="font-mono text-primary text-sm">measureMainMs</code>). This is the baseline: pure
                    compute cost in a warm V8 environment with no IPC or spawn overhead.
                  </p>
                  
                <CodeBlock code={codeMeasureMainMs} language="typescript" />
                </div>

                <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-2 h-full">
                  <h4 className="text-sm font-semibold text-foreground">
                    <code className="font-mono text-primary text-sm">workerMs</code>
                  </h4>
                  <p className="mb-4">
                    A <strong className="text-foreground">fresh worker is spawned for every single run</strong>. The timer
                    starts before <code className="font-mono text-primary text-sm">new Worker()</code> and stops after the
                    worker posts its result and is terminated. This <strong className="text-foreground">captures the full
                    cold cost</strong>: V8 isolate creation, script loading, JIT compilation from scratch, message passing,
                    and teardown.
                  </p>
                  <CodeBlock code={codeRunColdWorkerOnce} language="typescript" />
                </div>
                <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-2 h-full">
                  <h4 className="text-sm font-semibold text-foreground">
                    <code className="font-mono text-primary text-sm">warmWorkerMs</code>
                  </h4>
                  <p className="mb-4">
                    A <strong className="text-foreground">single persistent worker</strong> is created and kept alive for
                    the entire measurement. Before timing begins, a configurable number of throwaway jobs are sent to the
                    worker to let its V8 instance JIT-compile the function. The timer then wraps individual{" "}
                    <code className="font-mono text-primary text-sm">postMessage</code> → compute →{" "}
                    <code className="font-mono text-primary text-sm">postMessage</code> round-trips. This{" "}
                    <strong className="text-foreground">isolates compute cost inside a warm isolate, with spawn overhead
                    removed</strong>. Any remaining gap between <code className="font-mono text-primary text-sm">
                      warmWorkerMs
                    </code>{" "}
                    and <code className="font-mono text-primary text-sm">mainMs</code> reflects IPC round-trip latency, not
                    a compute difference.
                  </p>
                  <CodeBlock code={codeMeasureWarmWorkerAvgMs} language="typescript" />
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                The three columns are designed to answer three separate questions:{" "}
                <strong className="text-foreground">
                  how fast is the raw computation, what does cold spawning actually cost, and what does a warm worker cost
                  once spawn overhead is amortized.
                </strong>
              </p>
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">3. Warmup Strategy</h3>
            <div className="space-y-4">
              <p>
                Warmup is applied at different points in the run, and each pass warms something different. It is important
                to be precise about what.
              </p>
              <ul className="list-disc pl-5 space-y-3">
                <li>
                  <strong className="text-foreground">
                    Before <code className="font-mono text-primary text-sm">workerMs</code>:
                  </strong>
                  <br />
                  <span className="text-muted-foreground">
                    A configurable number of cold worker runs are discarded{" "}
                    <strong className="text-foreground">once, before the by-input-size loop</strong>, using the smallest
                    sieve <code className="font-mono text-primary text-sm">limit</code> (
                    <code className="font-mono text-primary text-sm">LIMITS[0]</code>) so throwaway work stays cheap while
                    still hitting the same worker entry path. These runs{" "}
                    <strong className="text-foreground">do not warm the next isolate</strong> (each cold worker is a new
                    V8 isolate); they cut noise from the OS page cache for the worker script and one-time loader overhead
                    in the parent.
                  </span>
                </li>
                <li>
                  <strong className="text-foreground">
                    Before <code className="font-mono text-primary text-sm">mainMs</code>:
                  </strong>
                  <br />
                  <span className="text-muted-foreground">
                    The same number of throwaway <code className="font-mono text-primary text-sm">primeSieve</code> calls
                    are made on the main thread before timing. This is{" "}
                    <strong className="text-foreground">symmetric with the warm worker&apos;s pre-run count</strong>,
                    ensuring both are compared after an equivalent number of JIT-compilation opportunities. Without this,{" "}
                    <code className="font-mono text-primary text-sm">mainMs</code> would measure a partially cold V8 state
                    against a fully warm worker.
                  </span>
                </li>
                <li>
                  <strong className="text-foreground">
                    Before <code className="font-mono text-primary text-sm">warmWorkerMs</code>:
                  </strong>
                  <br />
                  <span className="text-muted-foreground">
                    Throwaway jobs are sent to the persistent worker before the timer starts. These warm the worker&apos;s
                    V8 instance in the same spirit as the main-thread warmup above.
                  </span>
                </li>
              </ul>
                <CodeBlock code={codeWarmupLoopSketch} language="typescript" />
              <ul className="list-disc pl-5 space-y-3">
                <li>
                  <strong className="text-foreground">Before the scaling section:</strong>
                  <br />
                  <span className="text-muted-foreground">
                    A full pool at maximum size runs one job each before timing begins. This ensures all workers in the pool
                    have loaded the script and JIT-compiled the function before any wall-time measurement starts. A short
                    settle delay follows the global cold-worker warmup and again after this pool warmup to allow OS
                    scheduling pressure to subside.
                  </span>
                </li>
              </ul>
              <CodeBlock code={codeScalingPoolWarmup} language="typescript" />
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">4. Variance and Reliability</h3>
            <div className="space-y-4">
              <p>
                Each timed <strong className="text-foreground">measurement is repeated</strong> a configurable number of
                times and averaged. This smooths JIT compilation noise and minor OS scheduling variance on the main thread.
              </p>
              <CodeBlock code={codeVarianceRepeats} language="typescript" />
              <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3">
                <h4 className="text-sm font-semibold text-foreground">Warm workers</h4>
                <p className="mb-0">
                  <strong className="text-foreground">Warm worker measurements tend to have higher variance at large input sizes</strong> due to fluctuating IPC
                  round-trip latency (affected by increasing main-thread event loop pressure) and inconsistent GC pressure
                  from large <code className="font-mono text-primary text-sm">Uint8Array</code> allocations inside the
                  worker. As a result, the <strong className="text-foreground">minimum observed time, alongside the mean</strong>, provides a more reliable signal than the mean alone.
                </p>
              </div>
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">5. Scaling Section</h3>
            <div className="space-y-4">
              <p>
                The scaling measurement answers a different question: not what each pattern costs in isolation, but{" "}
                <strong className="text-foreground">how wall time changes as more workers are added</strong> to split a
                fixed total workload.
              </p>
              <p>
                A persistent worker pool is used throughout. A fixed number of iterations are distributed across the pool
                using a work-stealing loop:{" "}
                <strong className="text-foreground">
                  each worker pulls the next available job from a shared counter as soon as it finishes its current one
                </strong>
                . This avoids pre-partitioning the work unevenly and keeps all workers busy until the queue is exhausted.
                Wall time{" "}
                <strong className="text-foreground">ends when the last job completes</strong>;{" "}
                <code className="font-mono text-primary text-sm">worker.terminate()</code> runs afterward and is not
                counted, so the curve is not biased by shutdown cost that scales with pool size (and that a long-lived
                pool would amortize).
              </p>

              <CodeBlock code={codeMeasurePooledWallMs} language="typescript" />

              <p>
                The baseline is <code className="font-mono text-primary text-sm">sequentialMainMs</code>: the same total
                number of iterations run serially on the main thread in a single loop. This is the number that parallel
                execution is measured against.
              </p>
              <CodeBlock code={codeSequentialMainMs} language="typescript" />

              <p>
                Pool configurations tested follow a power-of-two progression up to the physical core count, capped at eight
                workers.
              </p>
              <CodeBlock code={codeScalingWorkerCounts} language="typescript" />

              <p className="text-sm text-muted-foreground">
                The scaling section deliberately uses a fixed, moderately heavy input size rather than sweeping across input
                sizes. This keeps the per-job duration constant so that changes in wall time reflect coordination overhead
                and parallelism.
              </p>
            </div>
          </div>
        </div>
      </ExperimentSection>

      <ExperimentSection title="Running the experiment">
        <p className="mb-3">Run locally:</p>
        <CodeBlock code={runCommand} language="bash" />
        <p className="mt-3">
          This writes <code className="font-mono text-primary text-xs">results/cpu-bound.json</code> with:
        </p>
        <ul className="list-disc pl-5 space-y-2 mt-3">
          <li>
            <code className="font-mono text-primary text-sm">byInputSize</code>, comparing main-thread time vs a{" "}
            <strong className="text-foreground">cold worker</strong> (spawn + compute + terminate) and a{" "}
            <strong className="text-foreground">warm worker</strong> (persistent isolate; message per job) for each sieve{" "}
            <code className="font-mono text-primary text-sm">limit</code>.
          </li>
          <li>
            <code className="font-mono text-primary text-sm">scaling</code>, a batch of identical CPU jobs on a{" "}
            <strong className="text-foreground">persistent worker pool</strong> at different pool sizes, plus sequential
            time on the main thread for the same total work.
          </li>
        </ul>
      </ExperimentSection>

      <CpuBoundResults />

      <KeyInsight>
        A single run is rarely enough to draw conclusions from, particularly for warm worker and scaling measurements.
        OS scheduling, memory pressure from other processes, and V8&apos;s JIT reaching different optimization tiers between
        runs can all shift results meaningfully. Run the benchmark at least three times and look for the pattern that
        holds across runs rather than treating any individual result as ground truth.
      </KeyInsight>

      <ExperimentSection title="Explore the Code">
        <div className="space-y-6">
          <p className="mb-3">
            The benchmark is designed to be modified. Each change below isolates a different variable and will shift the
            results in a measurable way. Run the benchmark before and after each change and compare the outputs.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5">
            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">1) Change repeats per point</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreRepeatsPerPoint} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">
                  Change <code className="font-mono text-primary text-sm">REPEATS_PER_POINT</code> from 3 to 1, then to 10.
                </strong>{" "}
                At 1 repeat every number is a single sample exposed to full OS and JIT noise. At 10 the mean has more
                samples to stabilize against.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Does <code className="font-mono text-primary text-sm">warmWorkerMs</code> variance shrink noticeably at
                  10 repeats compared to 3?
                </li>
                <li>
                  Does <code className="font-mono text-primary text-sm">mainMs</code> stay more stable than{" "}
                  <code className="font-mono text-primary text-sm">warmWorkerMs</code> across repeat counts, or do they
                  converge?
                </li>
                <li>At 1 repeat, which column is the noisiest?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">2) Cold worker warmup</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreWarmupColdRuns} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">
                  Set <code className="font-mono text-primary text-sm">WARMUP_COLD_RUNS</code> to 0, then to 30.
                </strong>{" "}
                At 0 the OS has not pre-cached the worker script before the first timed cold worker. At 30 the path has been exercised many times
                once, before the by-input-size loop.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Does <code className="font-mono text-primary text-sm">workerMs</code> change at small input sizes when
                  warmup is removed entirely?
                </li>
                <li>
                  Does increasing to 30 warmup runs reduce <code className="font-mono text-primary text-sm">workerMs</code>{" "}
                  or its variance across the table, or does it stay flat?
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">3) Remove symmetric main thread warmup</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreWarmupMainRuns} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">Remove the symmetric main thread warmup</strong> (
                <code className="font-mono text-primary text-sm">WARMUP_MAIN_RUNS</code>). This makes the comparison
                between <code className="font-mono text-primary text-sm">mainMs</code> and{" "}
                <code className="font-mono text-primary text-sm">warmWorkerMs</code> unfair in a controlled and measurable
                way.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Does <code className="font-mono text-primary text-sm">mainMs</code> increase at small input sizes where
                  JIT state matters most?
                </li>
                <li>
                  Does the crossover point where <code className="font-mono text-primary text-sm">warmWorkerMs</code> beats{" "}
                  <code className="font-mono text-primary text-sm">mainMs</code> shift?
                </li>
                <li>Is the effect larger at small limits or large ones?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">4) Scaling iterations</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreScalingIterations} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">
                  Change <code className="font-mono text-primary text-sm">SCALING_ITERATIONS</code> from 60 to 8.
                </strong>{" "}
                With only 8 iterations the pool has less work to distribute. Workers may finish their slice before the next
                job is ready, increasing idle time and reducing the benefit of parallelism.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Does the optimal worker count shift downward compared to the 60-iteration run?</li>
                <li>Does the 1-worker case get worse relative to sequential, or does it improve?</li>
                <li>At what pool size does wall time stop improving or start to regress?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">5) Input size ladder</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreLimits} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">
                  Change <code className="font-mono text-primary text-sm">LIMITS</code> to smaller input sizes.
                </strong>{" "}
                Swap the input size ladder to{" "}
                <code className="font-mono text-primary text-sm">
                  [10_000, 80_000, 200_000, 500_000, 1_000_000]
                </code>
                . Each job now finishes faster across the board, shifting the balance between compute time and overhead at
                every point in the curve.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>
                  Does <code className="font-mono text-primary text-sm">workerMs</code> remain in roughly the same range
                  even as the computation becomes lighter, indicating that spawn cost really dominates?
                </li>
                <li>
                  Does the gap between <code className="font-mono text-primary text-sm">mainMs</code> and{" "}
                  <code className="font-mono text-primary text-sm">warmWorkerMs</code> narrow or widen at smaller limits?
                </li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">6) Scaling sieve limit</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreScalingSieveLimit} language="typescript" />
              <p className="mb-2">
                <strong className="text-foreground">
                  Reduce <code className="font-mono text-primary text-sm">SCALING_SIEVE_LIMIT</code> from 2 000 000 to 200
                  000.
                </strong>{" "}
                Each job now finishes much faster, making IPC overhead proportionally larger relative to compute time.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Does the 1-worker case get closer to or further from the sequential baseline?</li>
                <li>At which worker count, if any, does wall time stop improving?</li>
                <li>Does the regression at high worker counts appear earlier, later, or not at all?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col md:col-span-2">
              <h4 className="text-sm font-semibold text-foreground">7) Challenge: Replace the prime sieve with matrix multiplication</h4>
              <p className="mb-2">
                Swap <code className="font-mono text-primary text-sm">primeSieve</code> for a naive matrix multiply over two{" "}
                <code className="font-mono text-primary text-sm">N × N</code> matrices of random floats. Unlike the sieve,
                a matrix multiply scales as O(N³) in compute and operates on data that can fit in cache for small{" "}
                <code className="font-mono text-primary text-sm">N</code>, making it a genuinely CPU-bound task rather than a
                memory-bandwidth-bound one. Replace all{" "}
                <code className="font-mono text-primary text-sm">primeSieve(sieveLimit)</code> calls with{" "}
                <code className="font-mono text-primary text-sm">matMul(n)</code> and adjust input sizes so a single call
                takes roughly the same wall time as the sieve did at your chosen limit (start around{" "}
                <code className="font-mono text-primary text-sm">n = 150</code>).
              </p>
              <CodeBlock code={codeExploreMatMul} language="typescript" />
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Does the scaling curve across worker counts look different from the sieve&apos;s near-flat curve?</li>
                <li>
                  At what pool size does wall time peak improvement, and is it closer to the physical core count than
                  before?
                </li>
                <li>
                  Does the warm worker vs main thread gap change? And if so, does it narrow or widen at large{" "}
                  <code className="font-mono text-primary text-sm">n</code>?
                </li>
              </ul>
            </div>
          </div>
        </div>
      </ExperimentSection>

      <ExperimentSection title="Final takeaways">
        <ul className="list-disc pl-5 space-y-3">
          <li>
            <strong className="text-foreground">Cold-spawning a worker per task is almost never the right pattern</strong>
            <br />
            The spawn floor observed reflects the fixed cost of creating a V8 isolate, and it applies to any workload. In
            practice this means that if you are reaching for <code className="font-mono text-primary text-sm">new Worker()</code>{" "}
            inside a request handler or a per-item processing loop, you are almost certainly making things slower. The
            correct pattern is a persistent worker pool created once at startup, kept alive, and fed jobs via message
            passing.
          </li>
          <li>
            <strong className="text-foreground">
              Worker threads are not a general solution to slowness, but a solution to event loop blockage
            </strong>
            <br />
            If a task takes 5ms on the main thread, offloading it to a warm worker will still cost at least that, plus IPC
            overhead. The motivation for using workers should not be raw speed but keeping the server responsive to other
            requests while a heavy computation runs in parallel.
          </li>
          <li>
            <strong className="text-foreground">
              Memory access patterns determine whether parallelism actually helps
            </strong>
            <br />
            The limited scaling here is not a Node.js limitation. It reflects the fact that the sieve traverses a large
            array on every call, saturating memory bandwidth before CPU. In real workloads, tasks that operate on large
            buffers sequentially will show the same ceiling. In contrast, tasks operating on smaller, cache-friendly data
            tend to scale closer to core count. Evaluate whether your workload is memory-bound before adding workers.
          </li>
          <li>
            <strong className="text-foreground">Measure before and after, on realistic workloads</strong>
            <br /> The weak scaling
            here is not obvious without measurement. Worker threads are often adopted based on intuition rather than data.
            Benchmark your actual task: compare main thread, warm worker, and pooled execution across worker counts. This
            reveals whether workers help, the optimal pool size, and whether the bottleneck is somewhere else entirely.
          </li>
        </ul>
      </ExperimentSection>
    </div>
  );
}
