import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { Intent } from '../src/core/intent.js';
import { Endpointer } from '../src/core/endpointer.js';
import { isValid, normaliseKeys } from '../src/core/commands.js';
import { matchReflex } from '../src/core/reflex.js';
import { ConcurrentAgent } from '../src/core/agent.js';
import sharp from 'sharp';
import { startServer } from '../src/server.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('endpointer accepts an instruction after silence', async () => {
  const out = [];
  const e = new Endpointer({ silenceMs: 40, onText: (t, f) => out.push([t, f]) });
  e.feed(1, 'open', false);
  e.feed(1, 'open notepad', false);
  await sleep(80);
  assert.deepEqual(out, [['open', false], ['open notepad', false], ['open notepad', true]]);
});

test('a late, corrected copy of the same sentence is not run twice', async () => {
  const out = [];
  const e = new Endpointer({ silenceMs: 20, onText: (t, f) => out.push([t, f]) });
  e.feed(1, 'open note pad', false);
  await sleep(50);
  e.feed(1, 'Open Notepad.', true);
  assert.equal(out.filter(([, f]) => f).length, 1);
  e.feed(1, 'open note pad and type hello', true); // the user continued
  assert.equal(out.filter(([, f]) => f).length, 2);
});

test('the same words as a new utterance do run again', () => {
  const out = [];
  const e = new Endpointer({ onText: (t, f) => out.push(f) });
  e.feed(1, 'scroll down', true);
  e.feed(2, 'scroll down', true);
  assert.deepEqual(out, [true, true]);
});

test('key names are normalised and blocked in any order', () => {
  assert.equal(normaliseKeys('Control + Return'), 'ctrl+enter');
  assert.ok(!isValid({ a: 'key', keys: 'F4+Alt' }));
  assert.ok(!isValid({ a: 'key', keys: 'Windows+L' }));
  assert.ok(isValid({ a: 'open', app: 'notepad' }));
  assert.ok(!isValid({ a: 'open', app: 'C:\\x.exe & del' }));
});

test('other websites cannot connect to the control socket', async () => {
  const model = { warmup: async () => {}, async *stream() {} };
  const env = { run: async () => {}, inStopCorner: async () => false };
  const s = await startServer({ model, env, port: 4177 });
  const attempt = (origin) =>
    new Promise((resolve) => {
      const ws = new WebSocket('ws://localhost:4177/control', { origin });
      ws.on('open', () => (ws.close(), resolve('open')));
      ws.on('error', () => resolve('refused'));
    });
  assert.equal(await attempt('https://evil.example'), 'refused');
  assert.equal(await attempt('http://localhost:4177'), 'open');
  s.close();
});

test('reflex matches only clear, simple commands', () => {
  assert.deepEqual(matchReflex('Open Notepad.'), { command: { a: 'open', app: 'notepad' }, complete: true, corrected: false });
  assert.equal(matchReflex('open calculator no wait open settings').command.app, 'settings');
  assert.equal(matchReflex('open notepad and type hello').complete, false);
  assert.equal(matchReflex('open the network page'), null);
  assert.equal(matchReflex('open notepad settings'), null);
  assert.equal(matchReflex('do not open notepad'), null);
  assert.equal(matchReflex('scroll down').command.a, 'scroll');
});

test('reflex acts at once; the model only gets the rest', async () => {
  const seen = [];
  const model = { async *stream(input) { seen.push(input.history.join()); yield { text: '{"a":"type","text":"hi"}{"a":"done"}' }; } };
  const ran = [];
  const agent = new ConcurrentAgent({ model, executor: { run: async (c) => ran.push(c.a) }, options: { reflex: true } });
  const loop = agent.run();
  agent.pushFrame(await sharp({ create: { width: 64, height: 36, channels: 3, background: '#fff' } }).jpeg().toBuffer());
  await sleep(60);
  agent.pushSpeech('open notepad', true);
  await sleep(60);
  assert.deepEqual(ran, ['open']);
  assert.equal(seen.length, 0);
  agent.pushSpeech('open notepad and type hi', true);
  await sleep(900);
  agent.stop();
  await loop;
  assert.deepEqual(ran, ['open', 'type']); // went on after a pause: not opened twice
  assert.match(seen[0], /"open"/);
});

test('stop at the end of a running sentence stops, and is not run again', async () => {
  const intent = new Intent();
  const seen = [];
  const e = new Endpointer({ silenceMs: 20, onText: (t, f) => (seen.push([t, f]), intent.update(t, f)) });
  e.feed(1, 'open calculator', true);
  e.feed(1, 'open calculator stop', false);
  await sleep(50);
  e.feed(1, 'Open calculator stop.', true);
  assert.equal(intent.text, '');
  assert.equal(seen.length, 2);
});

test('if the early call fails, the model is asked again after speaking', async () => {
  let calls = 0;
  const model = {
    async *stream() {
      if (++calls === 1) throw new Error('503');
      yield { text: '{"a":"type","text":"hi"}{"a":"done"}' };
    },
  };
  const ran = [];
  const agent = new ConcurrentAgent({ model, executor: { run: async (c) => ran.push(c.a) }, options: { speculateAfterMs: 20 } });
  const loop = agent.run();
  agent.pushFrame(await sharp({ create: { width: 64, height: 36, channels: 3, background: '#fff' } }).jpeg().toBuffer());
  await sleep(60);
  agent.pushSpeech('type hi here', false);
  await sleep(100);
  assert.equal(calls, 1);
  agent.pushSpeech('type hi here', true);
  await sleep(100);
  agent.stop();
  await loop;
  assert.deepEqual(ran, ['type']);
});
