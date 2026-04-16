function runOnce(): void {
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

runOnce();