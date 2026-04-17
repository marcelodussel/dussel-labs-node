import { CodeBlock } from "@/components/lab/code-block";
import { EventLoopResults } from "@/components/lab/event-loop-results";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { KeyInsight } from "@/components/lab/key-insight";

const codeExperimentScript = `function runOneIteration(): void {
    let tBlockEnd = 0;

    // Register the callbacks from a fresh macrotask tick.
    // This avoids scheduling them from the middle of an \`await\` continuation (microtask flush).
    setTimeout(() => {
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
    }, 0);
}`;

const codeRunOneIteration = `function runOneIteration(): Promise<Record<Label, number>> {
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

      const start = performance.now();
      while (performance.now() - start < 100) {}

      tBlockEnd = performance.now();
    }, 0);
  });
}`;

const codeMainIterations = `async function main(): Promise<void> {
  const WARMUP_ITERATIONS = 10;
  const sums: Record<Label, number> = {
    nextTick: 0,
    promise: 0,
    setImmediate: 0,
    setTimeout: 0,
  };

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
}`;

const codeCorePromiseWrap = `new Promise((resolve) => {
  // experiment logic
});`;

const codeCorePendingInit = `let pending = 4;`;

const codeCorePendingResolve = `if (pending === 0) {
  resolve(results);
}`;

const codeCoreFinish = `const finish = (label: Label) => {
  results[label] = performance.now() - tBlockEnd;
  pending--;

  if (pending === 0) {
    resolve(results);
  }
};`;

const codeCoreSequentialIterationsAndAverage = `const ITERATIONS = 50;
const LABEL_ORDER = ["nextTick", "promise", "setImmediate", "setTimeout"] as const;

for (let i = 0; i < ITERATIONS; i++) {
  const delays = await runOneIteration();

  for (const label of LABEL_ORDER) {
    sums[label] += delays[label];
  }
}

const average = sums[label] / ITERATIONS;`;

const codeCoreAwaitContinuation = `async function main() {
  const delays = await runOneIteration();
}`;

const codeMethodology5RunOneIterationFix = `function runOneIteration(): Promise<IterationResult> {
  return new Promise((resolve) => {
    setTimeout(() => {
      // schedule all four in a fresh tick
      process.nextTick(() => finish("nextTick"));
      Promise.resolve().then(() => finish("promise"));
      setImmediate(() => finish("setImmediate"));
      setTimeout(() => finish("setTimeout"), 0);

      const start = performance.now();
      while (performance.now() - start < BLOCK_MS) {}
      tBlockEnd = performance.now();
    }, 0);
  });
}`;

const codeExploreWhileBlock = `while (Date.now() - start < 100)`;

const codeExploreSchedulingWrapper = `setImmediate(() => {
  process.nextTick(() => finish("nextTick"));
  // ...
});`;

const codeExploreWarmup = `const WARMUP_ITERATIONS = 10;`;

const codeExploreMicrotasks = `Promise.resolve()
  .then(() => finish("promise-1"));
Promise.resolve()
  .then(() => finish("promise-2"));`;

const codeExploreNestedScheduling = `setTimeout(() => {
  Promise.resolve().then(() => finish("nested-promise"));
}, 0);`;

const codeExploreCpuLoop = `for (let i = 0; i < 1e8; i++) {}`;

const runCommand = `pnpm run benchmark:event-loop`;
const runSingleCommand = `pnpm run benchmark:event-loop-single`;

export default function EventLoopPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in">
        <p className="font-mono text-xs text-primary uppercase tracking-widest mb-1">Experiment 01</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Event Loop & Task Scheduling</h1>
      </div>

      <ExperimentSection title="Concept">
        <div className="space-y-4">
          <p>
            Node.js runs JavaScript on a <strong className="text-foreground">single thread</strong>, meaning it can only
            execute one piece of code at a time. The application logic, I/O callbacks, timers, and promise handlers, all compete for the same thread. 
            To handle these competing tasks, it uses an  <strong className="text-foreground">event loop</strong>, which checks the queue for tasks to execute.
          </p>
          <p>There are different types of queues with different priorities:</p>
          <div className="rounded-lg border border-border bg-card p-4 space-y-3">
            <h3 className="text-base font-semibold text-foreground tracking-tight">Microtasks (higher priority)</h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <code className="font-mono text-primary text-sm">process.nextTick</code>
              </li>
              <li>
                Promises (<code className="font-mono text-primary text-sm">.then</code>,{" "}
                <code className="font-mono text-primary text-sm">await</code>)
              </li>
            </ul>
            <p className="mb-0">
              These run <strong className="text-foreground">immediately after the current operation finishes</strong>, before
              the event loop continues to the next phase.
            </p>
          </div>
          <p className="text-sm italic text-muted-foreground ml-4">
            Important nuance in Node.js: <br /> <code className="font-mono text-primary text-xs">process.nextTick</code> has
            higher priority than Promises. It runs in its own queue, before the Promise microtask queue.
          </p>

          <div className="rounded-lg border border-border bg-card p-4 space-y-3 mb-6">
            <h3 className="text-base font-semibold text-foreground tracking-tight">Macrotasks (lower priority)</h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <code className="font-mono text-primary text-sm">setTimeout</code>
              </li>
              <li>
                <code className="font-mono text-primary text-sm">setImmediate</code>
              </li>
            </ul>
            <p className="mb-0">
              These are scheduled in different <strong className="text-foreground">event loop phases</strong>, which means their
              execution order is <strong className="text-foreground">not strictly guaranteed</strong> and can vary depending on
              context (e.g., timers phase vs check phase).
            </p>
          </div>

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">Key idea</h3>
            <p className="mb-2">Scheduling is immediate, but execution is deferred:</p>
            <blockquote className="border-l-2 border-primary pl-4 py-1 my-2 text-foreground/90 italic">
              Callbacks only run when the call stack is empty and the event loop can process their queue.
            </blockquote>
            <p>
              If the thread is busy (for example, running a blocking loop),{" "}
              <strong className="text-foreground">nothing else can execute</strong>, regardless of priority.
            </p>
          </div>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Hypothesis">
        <div className="space-y-4">
          <p>Based on the event loop behavior, we expect:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              <code className="font-mono text-primary text-sm">process.nextTick</code> will execute{" "}
              <strong className="text-foreground">first</strong>, because it has the highest priority
            </li>
            <li>
              Promise callbacks (<code className="font-mono text-primary text-sm">.then</code>) will execute{" "}
              <strong className="text-foreground">right after</strong>
            </li>
            <li>
              <code className="font-mono text-primary text-sm">setImmediate</code> and{" "}
              <code className="font-mono text-primary text-sm">setTimeout(..., 0)</code> will execute{" "}
              <strong className="text-foreground">later</strong>, as macrotasks
            </li>
          </ul>
          <p>Additionally:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              The blocking loop will <strong className="text-foreground">delay all callbacks</strong>,
              creating a clear release point where execution order and timing differences between async mechanisms become observable.
            </li>
            <li>
              Even high-priority tasks (like <code className="font-mono text-primary text-sm">process.nextTick</code>) will only
              run <strong className="text-foreground">after the blocking code finishes</strong>
            </li>
          </ul>
        </div>
      </ExperimentSection>

      <hr className="border-border" />

      <ExperimentSection title="Methodology">
        <div className="space-y-6">
          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">Experiment Script</h3>
            <p className="mb-3">To test the hypothesis, start with a minimal setup using console.log.</p>
            <ul className="list-disc pl-5 space-y-2 mb-3">
              <li>
                Each async primitive (<code className="font-mono text-primary text-sm">setTimeout</code>,{" "}
                <code className="font-mono text-primary text-sm">setImmediate</code>,{" "}
                <code className="font-mono text-primary text-sm">process.nextTick</code>,{" "}
                <code className="font-mono text-primary text-sm">Promise</code>) schedules a callback.
              </li>
              <li>
                These callbacks are queued and only run after the current synchronous
                execution finishes.
              </li>
              <li>
                The <code className="font-mono text-primary text-sm">while</code> loop simulates a 100ms blocking task,
                delaying the event loop.
              </li>
              <li>This lets you observe when each callback runs relative to the end of the blocking work.</li>
            </ul>
            <CodeBlock code={codeExperimentScript} language="typescript" className="mb-3" />
            <KeyInsight>
              You can run this locally with <code className="font-mono text-primary text-sm">{runSingleCommand}</code>.
            </KeyInsight>
          </div>

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">What this shows</h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>All callbacks are scheduled before the blocking loop</li>
              <li>None execute until after the loop finishes</li>
              <li>Confirms that execution is single-threaded and depends on the event loop being free</li>
            </ul>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-lg font-semibold text-foreground tracking-tight mb-2">
              Core Concepts to build the final experiment
            </h3>
            <p className="mb-3">
              The goal is to move from a simple{" "}
              <code className="font-mono text-primary text-sm">console.log</code> experiment to something{" "}
              <strong className="text-foreground">reliable</strong>.
            </p>
            <p className="mb-3">
              A single execution is not sufficient, because results are affected by timing noise and event loop
              variability. To avoid this, we must run the experiment multiple times and aggregate the results.
            </p>
            <p className="mb-2">This introduces two requirements:</p>
            <ol className="list-decimal pl-5 space-y-2 mb-6">
              <li>
                Ensure each iteration only completes after{" "}
                <strong className="text-foreground">all async callbacks finish</strong>
              </li>
              <li>
                Collect and aggregate results across iterations to compute{" "}
                <strong className="text-foreground">stable averages</strong>
              </li>
            </ol>

            <hr className="border-border my-6" />

            <div className="space-y-6">
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">
                  1) Controlling when an iteration finishes with Promises
                </h4>
                <p className="mb-3">
                  Each iteration schedules multiple async callbacks (
                  <code className="font-mono text-primary text-sm">setTimeout</code>,{" "}
                  <code className="font-mono text-primary text-sm">setImmediate</code>, etc.), but JavaScript does not
                  automatically tell us when they are all done.
                </p>
                <p className="mb-3">So we wrap the iteration in a Promise:</p>
                <CodeBlock code={codeCorePromiseWrap} language="typescript" />
                <p className="mt-3 mb-2">This allows us to define:</p>
                <blockquote className="border-l-2 border-primary pl-4 py-1 my-2 text-foreground/90 italic">
                  The iteration only finishes when we explicitly call <code className="font-mono text-primary text-sm">
                    resolve
                  </code>
                </blockquote>
              </div>

              <hr className="border-border" />

              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">2) Tracking all callbacks with a &quot;Pending&quot; Counter</h4>
                <p className="mb-3">We know how many callbacks we scheduled (4), so we track them:</p>
                <CodeBlock code={codeCorePendingInit} language="typescript" />
                <p className="mt-3 mb-2">Each callback will:</p>
                <ul className="list-disc pl-5 space-y-2 mb-3">
                  <li>record its result</li>
                  <li>decrement the counter</li>
                </ul>
                <p className="mb-3">When all callbacks have executed:</p>
                <CodeBlock code={codeCorePendingResolve} language="typescript" />
                <p className="mt-3 mb-2">This guarantees:</p>
                <blockquote className="border-l-2 border-primary pl-4 py-1 my-2 text-foreground/90 italic">
                  We only finish after <strong className="text-foreground not-italic">every callback has run</strong>
                </blockquote>
              </div>

              <hr className="border-border" />

              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">3) Collecting results ( <code className="font-mono text-primary text-sm">finish</code> function )</h4>
                <p className="mb-3">
                  Instead of duplicating logic inside each callback, we centralize it in a helper function:
                </p>
                <CodeBlock code={codeCoreFinish} language="typescript" />
                <p className="mt-3 mb-2">This function is responsible for:</p>
                <ul className="list-disc pl-5 space-y-2 mb-3">
                  <li>
                    Storing the delay in a structured object (<code className="font-mono text-primary text-sm">results</code>)
                  </li>
                  <li>Updating the pending counter</li>
                  <li>Resolving the Promise when everything is complete</li>
                </ul>
                <p className="mb-2">This gives us:</p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>
                    <strong className="text-foreground">consistent data structure</strong>
                  </li>
                  <li>
                    <strong className="text-foreground">cleaner code</strong>
                  </li>
                  <li>
                    <strong className="text-foreground">single point of control</strong>
                  </li>
                </ul>
              </div>

              <hr className="border-border" />

              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">
                  4) Running iterations sequentially with Async/Await and averaging
                </h4>
                <p className="mb-3">
                  The benchmark runs iterations sequentially by awaiting each Promise, and then computes an average from
                  the sum.
                </p>
                <CodeBlock code={codeCoreSequentialIterationsAndAverage} language="typescript" />
                <p className="mt-3 mb-2">This ensures:</p>
                <ul className="list-disc pl-5 space-y-2">
                  <li>One iteration completes before the next starts</li>
                  <li>No overlap between runs</li>
                  <li>Averages reduce noise and produce more stable results</li>
                </ul>
              </div>

              <hr className="border-border" />

              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">
                  5) Ensuring correct microtask ordering
                </h4>
                <p className="mb-3">
                  The scheduling of all four callbacks must happen from a{" "}
                  <strong className="text-foreground">fresh event loop tick</strong>. If it doesn&apos;t,{" "}
                  <code className="font-mono text-primary text-sm">process.nextTick</code> fires after Promise callbacks
                  instead of before them.
                </p>
                <p className="mb-3">
                  Observe how <code className="font-mono text-primary text-sm">runOneIteration</code> is called:
                </p>
                <CodeBlock code={codeCoreAwaitContinuation} language="typescript" />
                <p className="mt-3 mb-2">
                  Because of <code className="font-mono text-primary text-sm">await</code>,{" "}
                  <strong className="text-foreground">the continuation of main runs inside the microtask queue</strong>
                  . That means the body of <code className="font-mono text-primary text-sm">runOneIteration</code>{" "}
                  executes during an ongoing microtask flush. If you schedule both{" "}
                  <code className="font-mono text-primary text-sm">Promise.then</code> and{" "}
                  <code className="font-mono text-primary text-sm">process.nextTick</code> from within that context:
                </p>
                <ul className="list-disc pl-5 space-y-2 mb-3">
                  <li>
                    <code className="font-mono text-primary text-sm">Promise.then</code> is appended to the{" "}
                    <strong className="text-foreground">current microtask flush</strong> and runs immediately
                  </li>
                  <li>
                    <code className="font-mono text-primary text-sm">process.nextTick</code> is processed only{" "}
                    <strong className="text-foreground">after the microtask queue is empty</strong>, at the start of the
                    next tick
                  </li>
                </ul>
                <p className="mb-3">
                  Result: Promise appears to have higher priority than{" "}
                  <code className="font-mono text-primary text-sm">nextTick</code>.
                </p>
                <p className="mb-3">
                  The fix is to register all four callbacks from a genuine synchronous tick.
                  Wrapping the body of <code className="font-mono text-primary text-sm">runOneIteration</code> in a{" "}
                  <code className="font-mono text-primary text-sm">setTimeout</code> achieves this:
                </p>
                <CodeBlock code={codeMethodology5RunOneIterationFix} language="typescript" />
                <p className="mt-6 mb-2 font-semibold text-foreground">
                  Why <code className="font-mono text-primary text-sm">setTimeout</code> and not{" "}
                  <code className="font-mono text-primary text-sm">setImmediate</code> as the wrapper?
                </p>
                <p className="mb-3">
                  Both guarantee a fresh tick, but they sit in different event loop phases.
                </p>
                <p className="mb-3">
                  <code className="font-mono text-primary text-sm">setImmediate</code> runs in the{" "}
                  <strong className="text-foreground">check phase</strong>. Any new{" "}
                  <code className="font-mono text-primary text-sm">setImmediate</code> registered from within a
                  check-phase callback is queued for the <em>next</em> check phase, adding an extra loop iteration and
                  inflating its measured delay.
                </p>
                <p className="mb-3">
                  <code className="font-mono text-primary text-sm">setTimeout(..., 0)</code> runs in the{" "}
                  <strong className="text-foreground">timers phase</strong>. A new{" "}
                  <code className="font-mono text-primary text-sm">setTimeout</code> registered from the check phase is
                  picked up in the next timers phase, which follows immediately after check in the same loop, without that
                  extra delay.
                </p>
                <p className="mb-0">
                  Using <code className="font-mono text-primary text-sm">setTimeout</code> avoids introducing artificial
                  latency and keeps the comparison fair.
                </p>
              </div>
            </div>
          </div>

          <hr className="border-border" />

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">Final Experiment Implementation</h3>
            <div className="space-y-4 mt-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">Single iteration</h4>
                <CodeBlock code={codeRunOneIteration} language="typescript" />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-foreground mb-2">Running multiple iterations</h4>
                <CodeBlock code={codeMainIterations} language="typescript" />
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-base font-semibold text-foreground tracking-tight mb-2">Expected Results</h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <code className="font-mono text-primary text-sm">nextTick</code> → first
              </li>
              <li>
                <code className="font-mono text-primary text-sm">promise</code> → second
              </li>
              <li>
                <code className="font-mono text-primary text-sm">setImmediate</code> /{" "}
                <code className="font-mono text-primary text-sm">setTimeout</code> → later
              </li>
            </ul>
          </div>
        </div>
      </ExperimentSection>

      <ExperimentSection title="Running the experiment">
        <p className="mb-3">Run locally:</p>
        <CodeBlock code={runCommand} language="bash" />
        <p className="mt-3 mb-3">
          This will generate a result file at{" "}
          <code className="font-mono text-primary text-xs">results/event-loop.json</code>.
        </p>
        <p className="mb-2">The output includes two parts:</p>
        <ul className="list-disc pl-5 space-y-2">
          <li>
            <strong className="text-foreground">Runs</strong>: averaged delay
            per task (used for the bar chart)
          </li>
          <li>
            <strong className="text-foreground">Series</strong>: per-iteration
            delay points used for the warmup + timed line graphs
          </li>
        </ul>
      </ExperimentSection>

      <EventLoopResults />

      <ExperimentSection title="Analysis">
        <ul className="list-disc pl-5 space-y-2 mb-4">
          <li>Tasks scheduled as microtasks execute immediately after the current operation completes</li>
          <li>Macrotasks depend on the event loop phase and system timing</li>
          <li>Blocking the loop introduces artificial latency across all async operations</li>
        </ul>

        <KeyInsight>
          The event loop is highly sensitive to blocking code. Even small CPU delays impact the entire system.
        </KeyInsight>
      </ExperimentSection>

      <ExperimentSection title="Explore the Code">
        <div className="space-y-6">
          <p className="mb-3">
            These variations help you understand how the event loop behaves under different conditions. Each change
            isolates one variable so you can observe its impact.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-5">
            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">1) Reduce the blocking time</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreWhileBlock} language="typescript" />
              <p className="mb-2">
                to a smaller value (e.g., <code className="font-mono text-primary text-sm">10ms</code>,{" "}
                <code className="font-mono text-primary text-sm">1ms</code>).
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Delays shrink proportionally</li>
                <li>Ordering remains the same</li>
                <li>Variability may increase as timings get closer</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">2) Change the scheduling wrapper</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreSchedulingWrapper} language="typescript" />
              <p className="mb-2">
                Remove the <code className="font-mono text-primary text-sm">setTimeout</code> wrapper. What happens? Then
                replace it with <code className="font-mono text-primary text-sm">setImmediate</code>.
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Does Promise run before nextTick?</li>
                <li>Does setImmediate appear artificially delayed?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">3) Reduce the number of warmup iterations</h4>
              <p className="mb-2">Change:</p>
              <CodeBlock code={codeExploreWarmup} language="typescript" />
              <p className="mb-2">
                to a smaller value (e.g., <code className="font-mono text-primary text-sm">1</code>,{" "}
                <code className="font-mono text-primary text-sm">5</code>).
              </p>
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Does the average change?</li>
                <li>What is a good value for warmup iterations?</li>
                <li>What is the minimum number to remove most cold-start effects?</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">4) Add more microtasks</h4>
              <p className="mb-2">Example:</p>
              <CodeBlock code={codeExploreMicrotasks} language="typescript" />
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Microtasks execute before macrotasks</li>
                <li>They run in insertion order</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">5) Add nested scheduling</h4>
              <p className="mb-2">Example:</p>
              <CodeBlock code={codeExploreNestedScheduling} language="typescript" />
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Nested microtasks execute before the next macrotask</li>
                <li>Helps visualize event loop phase transitions</li>
              </ul>
            </div>

            <div className="rounded-lg border border-border bg-card p-4 md:p-5 space-y-3 h-full flex flex-col">
              <h4 className="text-sm font-semibold text-foreground">6) Replace busy loop with CPU work</h4>
              <p className="mb-2">
                Instead of a <code className="font-mono text-primary text-sm">while</code>, try:
              </p>
              <CodeBlock code={codeExploreCpuLoop} language="typescript" />
              <p className="font-semibold text-foreground mb-2">What to observe:</p>
              <ul className="list-disc pl-5 space-y-2 mb-0">
                <li>Similar blocking effect</li>
                <li>Confirms CPU-bound work blocks the event loop</li>
              </ul>
            </div>
          </div>

        </div>
      </ExperimentSection>

      <ExperimentSection title="Final takeaways">
        <div className="space-y-4">
          <p className="mb-3">The priority order reflects intent and system design:</p>
          <div className="rounded-lg border border-border bg-card p-4 space-y-4">
            <div className="space-y-1">
              <code className="font-mono text-primary text-sm">process.nextTick</code>
              <p className="text-sm pl-0 mb-0">
                <span className="text-muted-foreground" aria-hidden>
                  →{" "}
                </span>
                Critical internal adjustments that must happen immediately
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-sm text-foreground">Promises (microtasks)</span>
              <p className="text-sm pl-0 mb-0">
                <span className="text-muted-foreground" aria-hidden>
                  →{" "}
                </span>
                Continuations of async logic that should run as soon as possible
              </p>
            </div>
            <div className="space-y-1">
              <span className="text-sm text-foreground">
                Macrotasks (<code className="font-mono text-primary text-sm">setImmediate</code>,{" "}
                <code className="font-mono text-primary text-sm">setTimeout</code>)
              </span>
              <p className="text-sm pl-0 mb-0">
                <span className="text-muted-foreground" aria-hidden>
                  →{" "}
                </span>
                General scheduling for future execution
              </p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed mb-3">
            Each tool exists for a specific reason, and understanding their priority helps avoid subtle bugs and
            performance issues.
          </p>
          <ul className="list-disc pl-5 space-y-3">
            <li>
              Use <strong className="text-foreground">Promises / async-await</strong> for most async logic
            </li>
            <li>
              Use <code className="font-mono text-primary text-sm">setImmediate</code> or{" "}
              <code className="font-mono text-primary text-sm">setTimeout</code> to defer work
            </li>
            <li>
              Use <code className="font-mono text-primary text-sm">process.nextTick</code> carefully, only when you
              need strict ordering
            </li>
          </ul>
        </div>
      </ExperimentSection>

    </div>
  );
}
