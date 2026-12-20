// node shot.mjs <outDir> <attacker> <defender> <seed> <t1,t2,...|video> [fps]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [, , out, a, d, seed, what, fps = '25', horse = 'charge'] = process.argv;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });
const ch = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9347', '--user-data-dir=' + out + '/prof', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
try {
  let u;
  for (let i = 0; i < 40 && !u; i++) { await wait(300); try { u = (await (await fetch('http://127.0.0.1:9347/json')).json()).find((x) => x.type === 'page').webSocketDebuggerUrl; } catch { /* not up yet */ } }
  const ws = new WebSocket(u);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const p = new Map();
  const errs = [];
  ws.onmessage = (m) => { const e = JSON.parse(m.data); if (e.method === 'Runtime.exceptionThrown') errs.push(e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text); p.get(e.id)?.(e.result); };
  const c = (method, params = {}) => new Promise((r) => { p.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await c('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;
  await c('Runtime.enable');
  await c('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: what === 'video' ? 1.5 : 2, mobile: true });
  await c('Page.navigate', { url: encodeURI('file:///' + import.meta.dirname.replaceAll('\\', '/') + '/dist/index.html') });
  for (let i = 0; i < 40 && !(await ev('!!window.lab && !document.getElementById("load")')); i++) await wait(250);
  const snap = async (n) => writeFileSync(`${out}/${n}.jpg`, Buffer.from((await c('Page.captureScreenshot', { format: 'jpeg', quality: 82 })).data, 'base64'));
  if (what !== 'video') { await wait(400); await snap('prep'); }
  console.log(await ev(`(()=>{const l=lab.play(${JSON.stringify(a)},${JSON.stringify(d)},${JSON.stringify(seed)},${JSON.stringify(horse)});return l.winner+' '+l.ms})()`));
  if (what === 'video') {
    for (let i = 0; i < 1500; i++) { if ((await ev(`lab.step(${1000 / +fps})`)) === 'end') break; await snap('f' + String(i).padStart(4, '0')); }
    await snap('zend');
  } else {
    for (const t of what.split(',')) { await ev(`lab.at(${t})`); await snap('t' + t.padStart(5, '0')); }
    await ev('document.getElementById("skip").click()'); await wait(300); await snap('zend');
    console.log('scroll', await ev('[document.documentElement.scrollWidth,innerWidth]+""'));
  }
  console.log('errors', errs.length, errs[0] ?? '');
} finally { ch.kill(); }
