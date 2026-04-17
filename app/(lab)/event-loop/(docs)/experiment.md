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

### Experiment Script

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

### What this shows

- All callbacks are scheduled before the blocking loop
- None execute until after the loop finishes
- Confirms that execution is single-threaded and depends on the event loop being free

---

### Core Concepts to build the final experiment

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

#### 4) Running iterations sequentially with Async/Await and averaging

The benchmark runs iterations sequentially by awaiting each Promise, and then computes an average from the sum.

```ts
const ITERATIONS = 50;
const LABEL_ORDER = ["nextTick", "promise", "setImmediate", "setTimeout"] as const;

for (let i = 0; i < ITERATIONS; i++) {
  const delays = await runOneIteration();

  for (const label of LABEL_ORDER) {
    sums[label] += delays[label];
  }
}

const average = sums[label] / ITERATIONS;
```

This ensures:

- one iteration completes before the next starts
- no overlap between runs
- averages reduce noise and produce more stable results

---

#### 5) Ensuring correct microtask ordering

The scheduling of all four callbacks must happen from a **fresh event loop tick**. If it doesn't, `process.nextTick` fires after Promise callbacks instead of before them.

Observe how runOneIteration is called:

```ts
async function main() {
  const delays = await runOneIteration();
}
```

Because of await, **the continuation of main runs inside the microtask queue**. That means the body of runOneIteration executes during an ongoing microtask flush. If you schedule both `Promise.then` and `process.nextTick` from within that context:

- `Promise.then` is appended to the **current microtask flush** and runs immediately
- `process.nextTick` is processed only **after the microtask queue is empty**, at the start of the next tick

Result: Promise appears to have higher priority than nextTick.

The fix is to register all four callbacks from a genuine synchronous tick. Wrapping the body of `runOneIteration` in a `setTimeout` achieves this:

```ts
function runOneIteration(): Promise<IterationResult> {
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
}
```

**Why `setTimeout` and not `setImmediate` as the wrapper?**

Both guarantee a fresh tick, but they sit in different event loop phases.

`setImmediate` runs in the **check phase**. Any new `setImmediate` registered from within a check-phase callback is queued for the *next* check phase, adding an extra loop iteration and inflating its measured delay.

`setTimeout(..., 0)` runs in the **timers phase**. A new `setTimeout` registered from the check phase is picked up in the next timers phase, which follows immediately after check in the same loop, without that extra delay.

Using `setTimeout` avoids introducing artificial latency and keeps the comparison fair.

---

### Final Experiment Implementation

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

    // Fresh macrotask tick — see methodology 5 (`scripts/event-loop-benchmark.ts` uses the same pattern).
    setTimeout(() => {
      setTimeout(() => finish("setTimeout"), 0);
      setImmediate(() => finish("setImmediate"));
      process.nextTick(() => finish("nextTick"));
      Promise.resolve().then(() => finish("promise"));

      const start = performance.now();
      while (performance.now() - start < 100) {}

      tBlockEnd = performance.now();
    }, 0);
  });
}
```

#### Running multiple iterations

```ts
async function main(): Promise<void> {
  const WARMUP_ITERATIONS = 10;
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

### Expected Results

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

### 2) Change the scheduling wrapper

Change:

```ts
setImmediate(() => {
  process.nextTick(() => finish("nextTick"));
  // ...
});
```

Remove the `setTimeout` wrapper. What happens? Then replace it with `setImmediate`.

**What to observe:**

- Does Promise run before nextTick?
- Does setImmediate appear artificially delayed?

### 3) Reduce the number of warmup iterations

Change:

```ts
const WARMUP_ITERATIONS = 10;
```

to a smaller value (e.g., `1`, `5`).

**What to observe:**

- Does the average change?
- What is a good value for warmup iterations?
- What is the minimum number to remove most cold-start effects?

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