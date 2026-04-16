import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ITERATIONS = 50;

const LABEL_ORDER = ["nextTick", "promise", "setImmediate", "setTimeout"] as const;
type Label = (typeof LABEL_ORDER)[number];

interface EventLoopRun {
  label: string;
  delayMs: number;
}

interface EventLoopResult {
  name: "event-loop";
  runs: EventLoopRun[];
  meta?: {
    nodeVersion?: string;
    iterations?: number;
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

    setTimeout(() => finish("setTimeout"), 0);
    setImmediate(() => finish("setImmediate"));
    process.nextTick(() => finish("nextTick"));
    Promise.resolve().then(() => finish("promise"));

    const start = Date.now();
    while (Date.now() - start < 100) {
      /* simulate blocking work */
    }
    tBlockEnd = performance.now();
  });
}

async function main(): Promise<void> {
  const sums: Record<Label, number> = {
    nextTick: 0,
    promise: 0,
    setImmediate: 0,
    setTimeout: 0,
  };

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

  const result: EventLoopResult = {
    name: "event-loop",
    runs,
    meta: {
      nodeVersion: process.version,
      iterations: ITERATIONS,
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
