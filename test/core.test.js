import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { LatestSlot } from '../src/core/latestSlot.js';
import { CommandParser } from '../src/core/commandParser.js';
import { HedgedModel } from '../src/model/hedged.js';
import { Intent } from '../src/core/intent.js';
import { isValid } from '../src/core/commands.js';
import { makeFrame, frameChanged, targetIsStale } from '../src/core/frame.js';
import { ConcurrentAgent } from '../src/core/agent.js';
import { percentile } from '../bench/report.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const image = (inner) =>
  sharp(Buffer.from(`<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg"><rect width="1280" height="720" fill="#fff"/>${inner}</svg>`)).jpeg({ quality: 70 }).toBuffer();
const button = (x, y) => `<rect x="${x}" y="${y}" width="120" height="40" fill="#2255cc"/>`;

test('slot keeps only the newest frame', async () => {
  const s = new LatestSlot();
  for (let i = 1; i <= 30; i++) s.put(i);
  assert.equal(await s.next(), 30);
  assert.equal(s.dropped, 29);
});

test('slot consumer waits for a new value', async () => {
  const s = new LatestSlot();
  setTimeout(() => s.put('a'), 10);
  assert.equal(await s.next(), 'a');
});

test('parser gives a command as soon as its brace closes', () => {
  const p = new CommandParser();
  assert.deepEqual(p.feed('```json\n{"a":"cli'), []);
  assert.deepEqual(p.feed('ck","x":1,"y":2}'), [{ a: 'click', x: 1, y: 2 }]);
  assert.deepEqual(p.feed('\n{"a":"type","text":"a } \\" {"}'), [{ a: 'type', text: 'a } " {' }]);
});

test('parser drops what follows a command it cannot read', () => {
  const p = new CommandParser();
  assert.deepEqual(p.feed('{"a":"key","keys":"tab"}{"a":"click","x":5}{"a":"type","text":"x"}{bad}{"a":"done"}').map((c) => c.a), ['key', 'click', 'type']);
  assert.equal(p.bad, 1);
  const q = new CommandParser();
  assert.deepEqual([...q.feed('{"a":"click","x":}\n{"a":"type","text":"secret"}'), ...q.end()], []);
});

test('parser repairs a missing quote and keeps the commands after it', () => {
  const all = (t) => {
    const p = new CommandParser();
    return [...p.feed(t), ...p.end()];
  };
  assert.deepEqual(all('{"a":"click","x":284,"y:164}\n{"a":"type","text":"VPN"}\n{"a":"done"}'), [{ a: 'click', x: 284, y: 164 }, { a: 'type', text: 'VPN' }, { a: 'done' }]);
  assert.deepEqual(all('{"a":"click","x":284,"y":164\n{"a":"done"}'), [{ a: 'click', x: 284, y: 164 }, { a: 'done' }]);
  assert.deepEqual(all('{"a":"click","x":284,164}'), [{ a: 'click', x: 284, y: 164 }]);
  assert.deepEqual(all('{"commands":[{"a":"click","x":1,"y":2},{"a":"done"}]}'), [{ a: 'click', x: 1, y: 2 }, { a: 'done' }]);
  assert.deepEqual(all('{"a":"type","text":"half a sent'), []);
});

test('parser accepts keys without quotes (seen from a real model)', () => {
  assert.deepEqual(new CommandParser().feed('{"a":"click","x":718,y:457}'), [{ a: 'click', x: 718, y: 457 }]);
  assert.deepEqual(new CommandParser().feed('{"a":"type",text:"b, y: 2"}'), [{ a: 'type', text: 'b, y: 2' }]);
  assert.deepEqual(new CommandParser().feed('{\n "a": "click",\n "x": 1,\n "y": 2\n}'), [{ a: 'click', x: 1, y: 2 }]);
});

// first-token delays per call; 'fail' = the call throws
function laneModel(delays) {
  const m = {
    calls: 0,
    aborted: 0,
    async *stream(input, signal) {
      const n = m.calls++;
      if (delays[n] === 'fail') throw new Error('503');
      await new Promise((resolve, reject) => {
        const onAbort = () => (clearTimeout(t), m.aborted++, reject(new Error('aborted')));
        const t = setTimeout(() => (signal.removeEventListener('abort', onAbort), resolve()), delays[n]);
        signal.addEventListener('abort', onAbort, { once: true });
      });
      yield { text: `call ${n}` };
      yield { text: ' end' };
    },
  };
  return m;
}
const read = async (stream) => {
  let s = '';
  for await (const c of stream) s += c.text;
  return s;
};

test('hedging: a fast answer sends no second request', async () => {
  const m = laneModel([10, 10]);
  assert.equal(await read(new HedgedModel(m, { afterMs: 80 }).stream({})), 'call 0 end');
  assert.equal(m.calls, 1);
});

test('hedging: second request rescues a slow or failing first one', async () => {
  const slow = laneModel([2000, 20]);
  const t0 = performance.now();
  assert.equal(await read(new HedgedModel(slow, { afterMs: 50 }).stream({})), 'call 1 end');
  assert.ok(performance.now() - t0 < 500);
  assert.equal(slow.aborted, 1);
  const secondFails = laneModel([150, 'fail']);
  assert.equal(await read(new HedgedModel(secondFails, { afterMs: 50 }).stream({})), 'call 0 end');
});

test('hedging: cancelling stops both requests', async () => {
  const m = laneModel([2000, 2000]);
  const abort = new AbortController();
  setTimeout(() => abort.abort(), 100);
  await assert.rejects(read(new HedgedModel(m, { afterMs: 30 }).stream({}, abort.signal)));
  assert.equal(m.aborted, 2);
});

test('intent version changes only when the words change', () => {
  const i = new Intent();
  assert.equal(i.update('open', false), 'changed');
  assert.equal(i.update('open chrome', false), 'changed');
  assert.equal(i.update('Open Chrome.', true), 'committed');
  assert.equal(i.version, 2);
  assert.equal(i.update('no open edge', true), 'changed');
  assert.equal(i.previous, 'open chrome');
  assert.equal(i.update('stop', false), 'stop');
});

test('unsafe or malformed commands are rejected', () => {
  assert.ok(isValid({ a: 'click', x: 10, y: 10 }));
  assert.ok(!isValid({ a: 'click', x: 5000, y: 10 }));
  assert.ok(!isValid({ a: 'key', keys: 'Alt + F4' }));
  assert.ok(!isValid({ a: 'run_shell', text: 'x' }));
  assert.ok(!isValid(undefined));
});

test('change detection ignores a text caret, sees a real change', async () => {
  const a = await makeFrame(await image(button(400, 300)));
  const caret = await makeFrame(await image(button(400, 300) + '<rect x="700" y="300" width="2" height="20" fill="#000"/>'));
  const moved = await makeFrame(await image(button(400, 360)));
  assert.equal(frameChanged(a, caret), false);
  assert.equal(frameChanged(a, moved), true);
});

test('stale check: moved target is stale, change far away is not', async () => {
  const seen = await makeFrame(await image(button(400, 300)));
  const moved = await makeFrame(await image(button(400, 360)));
  const far = await makeFrame(await image(button(400, 300) + button(1100, 20)));
  const [x, y] = [(460 / 1280) * 1000, (320 / 720) * 1000];
  assert.equal(targetIsStale(seen, moved, x, y), true);
  assert.equal(targetIsStale(seen, far, x, y), false);
});

test('changes inside our own status window are ignored', async () => {
  const area = { x: 1000 / 1280, y: 0, w: 280 / 1280, h: 1 };
  const a = await makeFrame(await image(button(400, 300)), 0, area);
  const b = await makeFrame(await image(button(400, 300) + button(1100, 300)), 0, area);
  assert.equal(frameChanged(a, b), false);
  assert.equal(targetIsStale(a, b, (460 / 1280) * 1000, (320 / 720) * 1000), false);
});

test('stale check: identical buttons, but the row label changed', async () => {
  const row = (label) => `<text x="270" y="325" font-size="16" font-family="Arial">${label}</text>` + button(1100, 300);
  const seen = await makeFrame(await image(row('Print Spooler')));
  const now = await makeFrame(await image(row('Windows Update')));
  assert.equal(targetIsStale(seen, now, (1160 / 1280) * 1000, (320 / 720) * 1000), true);
});

// ---- the agent as a whole, with a scripted model ----
function scripted(replies, delay = 50) {
  const calls = [];
  return {
    calls,
    async *stream(input, signal) {
      const call = { task: input.task, aborted: false };
      calls.push(call);
      const reply = replies[Math.min(calls.length - 1, replies.length - 1)];
      for (const line of reply) {
        await sleep(delay);
        if (signal?.aborted) {
          call.aborted = true;
          throw new Error('aborted');
        }
        yield { text: JSON.stringify(line) + '\n' };
      }
    },
  };
}
async function setup(replies, options, delay) {
  const done = [];
  const model = scripted(replies, delay);
  const agent = new ConcurrentAgent({ model, executor: { run: async (c) => done.push({ ...c, at: performance.now() }) }, options });
  const loop = agent.run();
  agent.pushFrame(await image(button(400, 300)));
  await sleep(60);
  return { agent, model, done, end: async () => { agent.stop(); await loop; } };
}
const click = { a: 'click', x: 359, y: 444 };

test('first command runs before the model has finished its reply', async () => {
  const t = await setup([[click, { a: 'type', text: 'hi' }, { a: 'done' }]], {}, 100);
  let endOfReply = 0;
  t.agent.on('finished', () => (endOfReply = performance.now()));
  t.agent.pushSpeech('click it', true);
  await sleep(700);
  await t.end();
  assert.equal(t.done.length, 2);
  assert.ok(endOfReply - t.done[0].at > 100);
});

test('speculative commands wait until the user has finished speaking', async () => {
  const t = await setup([[click, { a: 'done' }]], { speculateAfterMs: 20 }, 10);
  t.agent.pushSpeech('click it now', false);
  await sleep(200);
  assert.equal(t.model.calls.length, 1);
  assert.equal(t.done.length, 0);
  t.agent.pushSpeech('click it now', true);
  await sleep(50);
  await t.end();
  assert.equal(t.done.length, 1);
  assert.equal(t.model.calls.length, 1); // the early call was reused
});

test('new words cancel the old call and its actions', async () => {
  const t = await setup([[click, { a: 'done' }], [{ a: 'type', text: 'new' }, { a: 'done' }]], {}, 100);
  t.agent.pushSpeech('open devices', true);
  await sleep(50);
  t.agent.pushSpeech('open tickets', true);
  await sleep(500);
  await t.end();
  assert.deepEqual(t.done.map((c) => c.a), ['type']);
});

test('click is skipped when the screen moved, then the model looks again', async () => {
  const t = await setup([[click, { a: 'done' }], [{ a: 'click', x: 359, y: 528 }, { a: 'done' }]], {}, 100);
  t.agent.pushSpeech('click it', true);
  t.agent.pushFrame(await image(button(400, 300)));
  await sleep(30);
  t.agent.pushFrame(await image(button(400, 360)));
  await sleep(600);
  await t.end();
  assert.deepEqual(t.done.map((c) => c.y), [528]);
});

test('idle agent makes no model calls even if the screen keeps changing', async () => {
  const t = await setup([[{ a: 'done' }]], {});
  for (let i = 0; i < 5; i++) {
    t.agent.pushFrame(await image(button(100 * i, 300)));
    await sleep(20);
  }
  await t.end();
  assert.equal(t.model.calls.length, 0);
});

test('"wait" sleeps until the screen changes', async () => {
  const t = await setup([[{ a: 'wait' }], [{ a: 'done' }]], {}, 10);
  t.agent.pushSpeech('wait for it', true);
  await sleep(300);
  assert.equal(t.model.calls.length, 1);
  t.agent.pushFrame(await image(button(800, 500)));
  await sleep(200);
  await t.end();
  assert.equal(t.model.calls.length, 2);
});

test('saying stop clears everything', async () => {
  const t = await setup([[click, { a: 'done' }]], {}, 100);
  t.agent.pushSpeech('click it', true);
  await sleep(40);
  t.agent.pushSpeech('stop', false);
  await sleep(300);
  await t.end();
  assert.equal(t.done.length, 0);
});

test('call limit stops a confused model', async () => {
  const t = await setup([[{ a: 'nonsense' }]], { maxCalls: 3 }, 5);
  let status = '';
  t.agent.on('finished', (f) => (status = f.status));
  t.agent.pushSpeech('do it', true);
  await sleep(400);
  await t.end();
  assert.equal(t.model.calls.length, 3);
  assert.equal(status, 'failed');
});

test('percentile', () => {
  assert.equal(percentile([5, 1, 3], 50), 3);
  assert.equal(percentile([], 50), null);
});
