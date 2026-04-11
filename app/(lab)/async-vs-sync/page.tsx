import { CodeBlock } from "@/components/lab/code-block";
import { AsyncVsSyncResults } from "@/components/lab/async-vs-sync-results";
import { ExperimentSection } from "@/components/lab/experiment-section";
import { KeyInsight } from "@/components/lab/key-insight";

const code = `const fs = require('fs');

// Same file, many times — often faster with sync once the OS cache is hot
for (let i = 0; i < 100; i++) {
  fs.readFileSync('/tmp/data.txt');
}

// Many files, one read each — async can overlap real I/O waits
const paths = [/* ... */];
await Promise.all(paths.map((p) => fs.promises.readFile(p)));`;

const runCommand = `pnpm run benchmark:async-vs-sync`;

export default function AsyncVsSyncPage() {
  return (
    <div className="space-y-8">
      <div className="animate-fade-in">
        <p className="font-mono text-xs text-primary uppercase tracking-widest mb-1">Experiment 02</p>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Async vs Sync I/O</h1>
      </div>

      <ExperimentSection title="Concept">
        <p>
          <strong className="text-foreground">readFileSync</strong> blocks the JavaScript thread on every call — work runs
          in order. <strong className="text-foreground">fs.promises.readFile</strong> schedules I/O with libuv and can run
          many reads concurrently. Whether async is faster depends on how much time is spent waiting on real I/O versus
          overhead: hot cached reads of one small file behave differently from many distinct files read once each.
        </p>
      </ExperimentSection>

      <ExperimentSection title="Hypothesis">
        <p>
          With <strong className="text-foreground">one cached file</strong> read many times, synchronous reads often win
          because there is little I/O wait to overlap and async adds scheduling and thread-pool cost. With{" "}
          <strong className="text-foreground">many unique files</strong> and one read per file, asynchronous reads often
          win because waits can overlap when the disk or OS actually has work to do.
        </p>
      </ExperimentSection>

      <ExperimentSection title="Code Example">
        <CodeBlock code={code} />
      </ExperimentSection>

      <ExperimentSection title="Running the experiment">
        <p className="mb-3">Run locally:</p>
        <CodeBlock code={runCommand} language="bash" />
        <p className="mt-3">
          This writes <code className="font-mono text-primary text-xs">results/async-vs-sync.json</code> with two
          scenarios: same-file cached repeats, and disjoint unique files (one read per file). Upload that file below to
          plot both curves.
        </p>
      </ExperimentSection>

      <AsyncVsSyncResults />

      <ExperimentSection title="Analysis">
        <p>
          The benchmark compares the same sync versus async APIs under two workloads. Re-reading one hot file measures
          mostly syscall and cache behavior; reading many different files measures overlapping read latency. Upload your
          JSON to see both charts on your machine — very fast storage can shrink the gap, but the qualitative comparison
          usually holds.
        </p>
      </ExperimentSection>

      <KeyInsight>
        Async I/O is for concurrency while work is in flight; it is not a universal speedup. When “I/O” is effectively free,
        sync can be simpler and faster. When many reads wait at once, async lets those waits overlap.
      </KeyInsight>
    </div>
  );
}
