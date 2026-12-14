// Opens the live site in WebKit as an iPhone and prints errors and what rendered.
const { webkit, devices } = require('playwright');
(async () => {
  const b = await webkit.launch();
  const ctx = await b.newContext({ ...devices['iPhone 14'] });
  const p = await ctx.newPage();
  p.on('console', m => console.log('CONSOLE', m.type(), m.text()));
  p.on('pageerror', e => console.log('PAGEERROR', e.message, e.stack));
  p.on('requestfailed', r => console.log('REQFAIL', r.url(), r.failure()?.errorText));
  p.on('response', r => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
  const t0 = Date.now();
  await p.goto(process.argv[2], { waitUntil: 'load', timeout: 60000 });
  console.log('load ms', Date.now() - t0);
  await p.waitForTimeout(6000);
  const txt = (await p.textContent('#root')) || '';
  console.log('ROOT TEXT', txt.length, txt.slice(0, 200));
  await p.screenshot({ path: 'shot.png' });
  await b.close();
})();
