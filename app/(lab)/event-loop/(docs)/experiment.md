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

    setTimeout(() => finish("setTimeout"), 0);
    setImmediate(() => finish("setImmediate"));
    process.nextTick(() => finish("nextTick"));
    Promise.resolve().then(() => finish("promise"));

    const start = Date.now();
    while (Date.now() - start < 100) {}

    tBlockEnd = performance.now();
  });
}
```

#### Running multiple iterations

```ts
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
