function runOneIteration(): Promise<Record<string, number>> {
  return new Promise((resolve) => {
    let tBlockEnd = 0;
    const results: Record<string, number> = {};
    let pending = 4;

    const finish = (label: string) => {
      results[label] = performance.now() - tBlockEnd;
      pending--;
      if (pending === 0) {
        resolve(results);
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

async function runMultiple(): Promise<void> {

  const sums: Record<string, number> = {
    nextTick: 0,
    promise: 0,
    setImmediate: 0,
    setTimeout: 0,
  };
  for (let i = 0; i < 10; i++) {
    const result = await runOneIteration();
    //console.log(result);
    sums.nextTick += result.nextTick;
    sums.promise += result.promise;
    sums.setImmediate += result.setImmediate;
    sums.setTimeout += result.setTimeout;
  }

  console.log("promise avg:", sums.promise / 10);
  console.log("nextTick avg:", sums.nextTick / 10);
  console.log("setImmediate avg:", sums.setImmediate / 10);
  console.log("setTimeout avg:", sums.setTimeout / 10);
}

runMultiple();
