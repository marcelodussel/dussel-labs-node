# Node.js Performance Lab

A practical, experiment-driven exploration of how Node.js behaves under real-world performance constraints.

Built to move beyond theory, this lab isolates core runtime behaviors (event loop, I/O, CPU parallelism) using controlled benchmarks, reproducible methodology and measurable results.

---

## Why this exists

I built this lab to help Node.js developers understand what actually happens under the hood when performance matters.

Most performance discussions stay at a superficial level:
- “Use async”
- “Avoid blocking the event loop”
- “Use workers for CPU tasks”

But the only way to actually understand the runtime is to experiment with it to answer deeper questions:

- When does async actually outperform sync?
- What is the real cost of Worker Threads?
- Why doesn’t parallelism always scale?
- How much does the event loop really impact execution timing?

All answers backed by measured experiments.

---

## Experiments

### 1. Event Loop & Task Scheduling

Understand how Node.js schedules work internally.

**What it covers:**
- Microtasks vs macrotasks
- `process.nextTick` vs Promises
- `setTimeout` vs `setImmediate`
- Impact of blocking code

**Key insight:**
> Execution priority doesn’t matter if the event loop is blocked.

---

### 2. Async vs Sync I/O

A realistic comparison between synchronous and asynchronous I/O.

**What it covers:**
- `readFileSync` vs `readFile`
- OS caching pitfalls in benchmarks
- HTTP-based simulation for real latency
- Controlled concurrency (worker pool)

**Key insight:**
> Async's win depends on whether overlapping I/O can hide the overhead.

---

### 3. CPU-bound Tasks & Worker Threads

How Node.js handles heavy computation.

**What it covers:**
- Main thread vs cold workers vs warm workers
- Worker spawn overhead (V8 isolate cost)
- IPC (inter-process communication) impact
- Scaling across multiple workers

**Key insight:**
> Worker Threads solve blocking, but not always improve performance.

---

## A note on benchmark reliability

A single run is rarely enough. OS scheduling, memory pressure from other processes, and V8's JIT reaching different optimization tiers between runs can all shift results meaningfully.

Run each benchmark at least three times. Trust the patterns that hold across runs.

The experiments are designed around this reality: warmup phases, averaged repeats, and symmetric conditions between the approaches being compared. The methodology section inside each experiment explains the choices.

---

## Getting started
 
**Prerequisites:**

- Node.js 24+
- `pnpm`
- Git

Clone the repository and install dependencies:

```bash
git clone https://github.com/marcelodussel/node-performance-lab
cd node-performance-lab
pnpm install
```
 
Run any benchmark:
 
```bash
pnpm run benchmark:event-loop
pnpm run benchmark:async-vs-sync
pnpm run benchmark:cpu-bound
```
 
Each command writes a JSON file to `results/`. Open the app, navigate to the corresponding experiment, and upload the file to plot your results.
 

---

## Core Principles Behind the Lab

- No misleading benchmarks  
  Avoids OS cache bias and unrealistic scenarios

- Reproducibility  
  Multiple iterations, averaging, and warmup phases

- Isolation of variables  
  Each experiment targets a single system behavior

- Production relevance  
  Patterns reflect real-world usage (bounded concurrency, worker pools)

---

## Project Structure

``` 
node-performance-lab/
│
├── scripts/
│   ├── event-loop-benchmark.ts
│   ├── async-vs-sync-benchmark.ts
│   └── cpu-bound-benchmark.ts
│
├── results/
│   ├── event-loop.json
│   ├── async-vs-sync.json
│   └── cpu-bound.json
│
└── README.md
```

---

## Outputs

Each experiment generates structured JSON files:

```
results/*.json
```

These are designed to be:
- Easy to visualize
- Comparable across runs
- Suitable for plotting and analysis

---

## What makes this different

Most Node.js performance examples:
- Are overly simplified
- Ignore system-level effects (OS cache, IPC, scheduling)
- Lead to incorrect conclusions

This lab:
- Reproduces real bottlenecks
- Shows where common advice breaks down
- Quantifies tradeoffs instead of assuming them

---

## Who this is for

- Backend engineers working with Node.js
- Developers building high-throughput systems
- Engineers exploring system design
- Anyone who wants data-driven intuition about performance

---

## Tech stack

| Layer | Tech |
|---|---|
| Runtime | Node.js 24 |
| Language | TypeScript 5 |
| Package manager | pnpm |
| Framework | Next.js 16 |
| UI | React 19 |
| Styling | Tailwind CSS 4 |
| Charts | Recharts |
| Script runner | `tsx` |
| Concurrency | Worker Threads (`node:worker_threads`) |
| I/O benchmarking | `node:fs`, `node:http`, native `fetch` |
| Timing | `performance.now()` |

---

## License

MIT