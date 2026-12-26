/* ONE HOLDER AT A TIME, ACROSS WORKER PROCESSES (owner 2026-12-25: "sure, try it").
   takeTurn(name) resolves once this process holds the turn called `name`, with the function that gives it back. A second
   caller, in any process, waits until then. lib/desk.js uses it so the two WebKit projects (tablet, iphone) never run
   side by side: on a slow runner the tablet project outlasts both Chromium ones, and the iPhone project then started
   beside it. A WebKit scenario beside another WebKit takes up to twice as long (measured 2026-12-25, PR #421), there on
   a runner that is already slow, which is where scenarios ran out of time.

   What it does not do is shorten a run. Measured on PR #435: the iPhone project waited for the tablet one, no scenario
   overlapped, and the run took 34 minutes against 24 for the run before it, because that runner was slower (every
   WebKit scenario 1.3 to 1.4 times as long, each project 17 minutes alone, against 12). The turn costs the minutes the
   two would have overlapped (3.6 in that run) and nothing on a runner where the tablet project ends first.

   The turn is a listening socket in Linux's abstract namespace: taking it is one atomic bind, and the kernel frees it
   the moment its process ends, however it ends, so a crashed worker can never leave a turn held. There is no such
   namespace off Linux, so there the turn is free to everyone at once (a hand run on a laptop; CI is Linux). */
import net from 'node:net';

export function takeTurn(name, { pollMs = 250, platform = process.platform } = {}) {
  if (platform !== 'linux') return Promise.resolve(async () => {});
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const held = net.createServer();
      held.once('error', (e) => { if (e.code === 'EADDRINUSE') setTimeout(attempt, pollMs); else reject(e); });
      held.listen(`\0${name}`, () => {
        held.unref();   /* a held turn must not keep its process alive */
        resolve(() => new Promise((done) => held.close(() => done())));
      });
    };
    attempt();
  });
}
