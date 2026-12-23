// Runs the same tasks with the traditional loop and with our agent.
//   npm run bench                  real model
//   npm run bench -- --reps=5      more repetitions
//   npm run bench:mock             engine test with a fake model
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { ConcurrentAgent } from '../src/core/agent.js';
import { SequentialAgent } from '../src/core/baseline.js';
import { GeminiModel } from '../src/model/gemini.js';
import { HedgedModel } from '../src/model/hedged.js';
import { MockModel } from '../src/model/mock.js';
import { BrowserEnv, WIDTH, HEIGHT } from '../src/env/browser.js';
import { loadConfig } from '../src/config.js';
import { TASKS } from './tasks.js';
import { summarise, toMarkdown } from './report.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? true]));
const cfg = loadConfig();
const isMock = args.model === 'mock';
const reps = Number(args.reps ?? 3);
const tasks = args.task ? TASKS.filter((t) => args.task.split(',').includes(t.id)) : TASKS;
// Each mode adds one idea to the previous one, so we can see what each is worth.
//   sequential   traditional loop
//   concurrent   four loops, streaming, several commands per call, stale check
//   speculative  + start thinking before the user has finished
//   full         + second request when the first is slow
const MODES = ['sequential', 'concurrent', 'speculative', 'full'].filter((m) => !args.mode || m === args.mode);
const STAMP = new Date().toISOString();
const TIMEOUT = 25000;

// Speech is simulated so both agents hear exactly the same thing.
const WORD_MS = 250; // time per spoken word
const END_OF_SPEECH_MS = 700; // silence needed before an instruction counts as finished

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = new URL('./app.html', import.meta.url).href;
const env = await BrowserEnv.open(url, { headless: Boolean(args.headless) });
let current = null; // task the mock model is solving

async function mockPlan(input) {
  const s = await env.page.evaluate(() => window.state);
  const plan = current.plan(s, input.task);
  const steps = input.single && current.single ? current.single(s, input.history, plan) : plan;
  const out = [];
  for (const { sel, ...cmd } of steps) {
    if (sel) {
      const b = await env.page.locator(sel).boundingBox();
      cmd.x = Math.round(((b.x + b.width / 2) / WIDTH) * 1000);
      cmd.y = Math.round(((b.y + b.height / 2) / HEIGHT) * 1000);
    }
    out.push(cmd);
  }
  out.push({ a: 'done', say: 'ok' });
  return out;
}

const model = isMock ? new MockModel({ plan: mockPlan }) : new GeminiModel(cfg);
const callTimes = []; // for the free-tier limit

// Wait BETWEEN runs (never inside one) so rate limits do not affect timings.
async function respectRateLimit() {
  if (isMock) return;
  const reserve = Math.min(8, Math.ceil(cfg.rpm / 2));
  const recent = () => callTimes.filter((t) => performance.now() - t < 61000).length;
  if (recent() > cfg.rpm - reserve) process.stdout.write('  (waiting for rate limit)\n');
  while (recent() > cfg.rpm - reserve) await sleep(1000);
}

async function speak(agent, task, marks) {
  for (const part of task.say) {
    if (part.pauseMs) await sleep(part.pauseMs);
    const words = part.text.split(' ');
    for (let i = 1; i <= words.length; i++) {
      await sleep(WORD_MS);
      agent.pushSpeech(words.slice(0, i).join(' '), false);
    }
    marks.speechEnd = performance.now();
    marks.firstAction = 0; // only the final instruction counts
    // The end-of-speech timer runs on its own: the user may continue meanwhile.
    clearTimeout(marks.timer);
    marks.timer = setTimeout(() => {
      marks.committed = performance.now();
      agent.pushSpeech(part.text, true);
    }, END_OF_SPEECH_MS);
  }
  marks.spoken = true;
}

async function runOnce(task, mode) {
  current = task;
  await env.page.goto('about:blank');
  await env.page.goto(`${url}#${task.start}`);
  await sleep(300);
  await model.warmup();

  const options = { speculate: mode === 'speculative' || mode === 'full' };
  const onHedge = () => {
    r.calls++;
    r.hedges++;
    callTimes.push(performance.now());
  };
  const used = mode === 'full' ? new HedgedModel(model, { afterMs: cfg.hedgeAfterMs, onHedge }) : model;
  const agent =
    mode === 'sequential'
      ? new SequentialAgent({ model, executor: env, screenshot: () => env.screenshot() })
      : new ConcurrentAgent({ model: used, executor: env, options });

  const marks = { speechEnd: 0, firstAction: 0, committed: 0, spoken: false };
  const r = { task: task.id, mode, calls: 0, cancelled: 0, hedges: 0, stale: 0, actions: 0, inputTokens: 0, outputTokens: 0, error: '' };
  // What happened and when (ms after the last word), to explain failures later
  r.trace = [];
  const note = (what, detail) => r.trace.push([marks.speechEnd ? Math.round(performance.now() - marks.speechEnd) : 0, what, detail]);
  for (const e of ['call_start', 'first_token', 'action', 'stale', 'invalid', 'repaired', 'unreadable', 'call_cancelled', 'finished']) agent.on(e, (d) => note(e, d));
  let shifted = false;
  let finished = null;
  agent.on('call_start', () => {
    r.calls++;
    callTimes.push(performance.now());
    if (task.shiftAfterCallMs && !shifted) {
      shifted = true;
      setTimeout(() => env.page.evaluate(() => window.shift()).catch(() => {}), task.shiftAfterCallMs);
    }
  });
  agent.on('call_cancelled', () => r.cancelled++);
  agent.on('stale', () => r.stale++);
  agent.on('usage', (u) => {
    r.inputTokens += u.input;
    r.outputTokens += u.output;
  });
  agent.on('model_error', (e) => (r.error = e.message.slice(0, 200)));
  agent.on('action', () => {
    r.actions++;
    // Only actions for the final instruction count, not for one the user has taken back
    const isFinal = agent.intent.text === task.say.at(-1).text;
    if (marks.spoken && isFinal && !marks.firstAction) marks.firstAction = performance.now();
  });
  agent.on('finished', (f) => (finished = { ...f, at: performance.now() }));

  // Watch the page itself, so completion time does not depend on the model saying "done".
  let okAt = 0;
  let watching = true;
  const watcher = (async () => {
    while (watching) {
      const s = await env.page.evaluate(() => window.state).catch(() => null);
      if (marks.spoken && s && !okAt && task.ok(s)) okAt = performance.now();
      await sleep(15);
    }
  })();

  await env.startStream((jpeg) => agent.pushFrame(jpeg));
  const loop = agent.run();
  await sleep(200);
  await speak(agent, task, marks);

  const deadline = performance.now() + TIMEOUT;
  const over = () => finished && marks.committed > marks.speechEnd && finished.at > marks.committed && !finished.pending;
  while (performance.now() < deadline && !over()) await sleep(10);
  await sleep(150);
  watching = false;
  await watcher;
  agent.stop();
  await env.stopStream();
  await Promise.race([loop, sleep(3000)]);

  r.success = task.ok(await env.page.evaluate(() => window.state));
  const s = await env.page.evaluate(() => window.state);
  r.finalState = s;
  if (!r.success) {
    mkdirSync('results', { recursive: true });
    writeFileSync(`results/failed-${task.id}-${mode}.jpg`, await env.screenshot());
  }
  r.unwanted = task.unwanted?.(s) ?? 0; // clicks the user did not want
  r.firstActionMs = marks.firstAction ? Math.round(marks.firstAction - marks.speechEnd) : null;
  r.afterCommitMs = marks.firstAction ? Math.round(marks.firstAction - marks.committed) : null;
  r.taskMs = r.success && okAt ? Math.round(okAt - marks.speechEnd) : null;
  return r;
}

const results = [];
let repeated = 0;
try {
  for (let rep = 1; rep <= reps; rep++) {
    for (const task of tasks) {
      // Change the order each round so no mode always runs first
      const order = MODES.map((_, i) => MODES[(i + rep) % MODES.length]);
      for (const mode of order) {
        await respectRateLimit();
        let r = await runOnce(task, mode);
        // A busy server or a rate limit says nothing about either design, so repeat the run.
        for (let retry = 1; retry <= 4 && /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE/.test(r.error); retry++) {
          repeated++;
          const wait = /429|RESOURCE/.test(r.error) ? 65 : 15 * retry;
          console.log(`  ${/429|RESOURCE/.test(r.error) ? 'rate limit' : 'Google server busy'}, waiting ${wait} s and repeating this run`);
          await sleep(wait * 1000);
          r = await runOnce(task, mode);
        }
        results.push({ rep, ...r });
        mkdirSync('results', { recursive: true });
        writeFileSync('results/progress.json', JSON.stringify(results)); // nothing is lost if the run is stopped
        console.log(`${rep}  ${task.id.padEnd(12)} ${mode.padEnd(15)} first action ${String(r.firstActionMs ?? '-').padStart(5)} ms  task ${String(r.taskMs ?? '-').padStart(5)} ms  calls ${r.calls}  ${r.success ? 'OK' : 'FAILED'} ${r.error}`);
      }
    }
  }
} finally {
  await env.close();
}

const meta = { model: model.name, simulated: isMock, date: STAMP, reps, repeated, wordMs: WORD_MS, endOfSpeechMs: END_OF_SPEECH_MS, mediaResolution: isMock ? 'n/a' : cfg.mediaResolution, machine: `${process.platform}, ${cpus()[0]?.model ?? 'cpu'}, Node ${process.version}` };
mkdirSync('results', { recursive: true });
const name = isMock ? 'mock' : args.name || (args.task ? 'partial' : 'real');
writeFileSync(`results/${name}.json`, JSON.stringify({ meta, results }, null, 2));
const md = toMarkdown(meta, summarise(results), results);
writeFileSync(`results/${name}.md`, md);
console.log(`\n${md}\nSaved to results/${name}.md`);
process.exit(0);
