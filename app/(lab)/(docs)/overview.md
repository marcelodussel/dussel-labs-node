# Node.js Performance Lab

Node.js runs JavaScript on a single thread — yet it handles thousands of concurrent connections, heavy CPU work, and mixed I/O loads every day. How? That's what this lab is for.

Each experiment isolates one mechanic of the runtime: how it schedules work, how it reads data, and how it escapes its own single-threaded limit. You run the benchmarks locally, upload the results, and the lab plots what actually happened — not what the documentation says should happen.

No theory without numbers.

---

## Experiments

### 01 — Event Loop & Task Scheduling

The event loop is Node's heartbeat. Every callback, promise resolution, and timer flows through it — but not in the order you might expect.

This experiment makes the scheduling queue visible. You schedule `setTimeout`, `setImmediate`, `process.nextTick`, and a Promise callback at the same moment, then block the thread for 100ms. When the block lifts, you measure exactly when each callback fires and by how much.

**What you'll learn**

- Why `process.nextTick` always beats Promises, and Promises always beat macrotasks
- What "the call stack must be empty" actually means in practice
- How a single blocking loop can freeze every pending callback, regardless of priority

**Key concepts:** microtask queue · macrotask phases · call stack · blocking vs. yielding

[View experiment →]

---

### 02 — Async vs Sync I/O

`readFileSync` is simple. `readFile` with `Promise.all` is concurrent. Conventional wisdom says async wins — but the reality is more interesting.

This experiment runs both approaches across a sweep of file counts, first against a naively cached file (where the OS short-circuits everything), then against a local HTTP server with real network latency that async concurrency can actually hide.

**What you'll learn**

- Why "same file N times" benchmarks make sync look unrealistically fast
- At what scale async concurrency starts to pay for its own overhead
- How a bounded worker pool differs from firing all requests at once — and why it matters

**Key concepts:** OS page cache · event loop throughput · concurrency vs. parallelism · back-pressure

[View experiment →]

---

### 03 — CPU-Bound Tasks & Worker Threads

CPU-heavy work — prime sieves, matrix multiplication, image processing — blocks the event loop. While the main thread computes, nothing else runs: no responses, no timers, no I/O callbacks.

Worker threads give each heavy job its own V8 isolate and its own thread. But spawning a worker has a fixed cost, and parallelism has a ceiling. This experiment measures both.

**What you'll learn**

- Why cold-spawning a worker per task is almost always the wrong pattern
- Where the crossover point is: when warm workers finally outperform the main thread
- How memory-bandwidth saturation caps scaling before CPU does — even with more cores

**Key concepts:** V8 isolate · IPC overhead · worker pool · memory-bound vs. CPU-bound · Amdahl's law

[View experiment →]

---

## How it works

Each experiment ships with a benchmark script you run locally:

```bash
pnpm run benchmark:event-loop
pnpm run benchmark:async-vs-sync
pnpm run benchmark:cpu-bound
```

The script writes a JSON result file. Upload it to the experiment page and the lab renders your numbers — execution order, throughput curves, scaling charts — so you can see exactly what your machine did.

The code is also designed to be modified. Every experiment includes a set of guided variations: change one constant, re-run, compare. The goal is not to read conclusions but to reach them yourself.

---

### (Tip)

This lab does not benchmark Node.js against other runtimes. Results vary due to system load, OS scheduling, JIT state, and memory pressure. Run benchmarks multiple times, rely on consistent trends, and treat individual results as data points to draw conclusions from patterns.