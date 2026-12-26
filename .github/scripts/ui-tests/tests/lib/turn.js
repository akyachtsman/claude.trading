/* ONE HOLDER AT A TIME, ACROSS WORKER PROCESSES (owner 2026-12-25: "sure, try it").
   takeTurn(name) resolves once this process holds the turn called `name`, with the function that gives it back. A second
   caller, in any process, waits until then. lib/desk.js uses it so the two WebKit projects (tablet, iphone) never run
   side by side: on a slow runner the tablet project outlasts both Chromium ones, the iPhone project then started beside
   it, and two WebKits on two cores stretched a 21-minute run past 30 and timed scenarios out.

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
