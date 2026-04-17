import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const WARMUP_ITERATIONS = 10;
const ITERATIONS = 50;
const BLOCK_MS = 100;

const LABEL_ORDER = ["nextTick", "promise", "setImmediate", "setTimeout"] as const;
type Label = (typeof LABEL_ORDER)[number];

interface EventLoopRun {
  label: string;
  delayMs: number;
}

interface EventLoopResult {
  name: "event-loop";
  runs: EventLoopRun[];
  series: {
    iterationCount: number;
    warmupCount: number;
    labels: readonly Label[];
    points: Array<
      {
        iteration: number;
        phase: "warmup" | "timed";
      } & Record<Label, number>
    >;
  };
  meta?: {
    nodeVersion?: string;
    iterations?: number;
    warmupIterations?: number;
    blockMs?: number;
  };
}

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

    // Ensure all four callbacks are registered from a fresh macrotask tick,
    // not from the middle of an `await` continuation (microtask flush).
    setTimeout(() => {
      setTimeout(() => finish("setTimeout"), 0);
      setImmediate(() => finish("setImmediate"));
      process.nextTick(() => finish("nextTick"));
      Promise.resolve().then(() => finish("promise"));

      const start = performance.now();
      while (performance.now() - start < BLOCK_MS) {
        /* simulate blocking work */
      }
      tBlockEnd = performance.now();
    }, 0);
  });
}

async function main(): Promise<void> {
  const sums: Record<Label, number> = {
    nextTick: 0,
    promise: 0,
    setImmediate: 0,
    setTimeout: 0,
  };

  const points: Array<
    {
      iteration: number;
      phase: "warmup" | "timed";
    } & Record<Label, number>
  > = [];

  // Warmup: discard runs so cold-start costs don't pollute the mean.
  for (let i = 0; i < WARMUP_ITERATIONS; i++) {
    const delays = await runOneIteration();
    points.push({
      iteration: i + 1,
      phase: "warmup",
      ...delays,
    });
  }

  for (let i = 0; i < ITERATIONS; i++) {
    const delays = await runOneIteration();
    points.push({
      iteration: WARMUP_ITERATIONS + i + 1,
      phase: "timed",
      ...delays,
    });
    for (const label of LABEL_ORDER) {
      sums[label] += delays[label];
    }
  }

  const runs: EventLoopRun[] = LABEL_ORDER.map((label) => ({
    label,
    delayMs: Number((sums[label] / ITERATIONS).toFixed(4)),
  }));

  const result: EventLoopResult = {
    name: "event-loop",
    runs,
    series: {
      iterationCount: ITERATIONS,
      warmupCount: WARMUP_ITERATIONS,
      labels: LABEL_ORDER,
      points,
    },
    meta: {
      nodeVersion: process.version,
      iterations: ITERATIONS,
      warmupIterations: WARMUP_ITERATIONS,
      blockMs: BLOCK_MS,
    },
  };

  mkdirSync("results", { recursive: true });
  const outPath = join("results", "event-loop.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log(`Wrote ${outPath}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
