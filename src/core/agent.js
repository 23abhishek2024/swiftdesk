import { EventEmitter } from 'node:events';
import { LatestSlot } from './latestSlot.js';
import { Intent } from './intent.js';
import { CommandParser } from './commandParser.js';
import { makeFrame, frameChanged, targetIsStale } from './frame.js';
import { matchReflex } from './reflex.js';
import { isValid, isControl, isPointer } from './commands.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const DEFAULTS = {
  speculate: true, // start the model before the user has finished speaking
  speculateAfterMs: 450, // ...once the words have been stable for this long
  speculateMinWords: 3, // "open" alone is not worth a model call
  reflex: false, // run very simple commands locally, without the model
  settleQuietMs: 80, // after an action, screen must be quiet this long
  settleMaxMs: 500, // ...but never wait longer than this
  freshFrameMs: 120, // before a 2nd click, wait this long for an updated frame
  maxCalls: 10, // per task, so a confused model cannot burn credits forever
};

// Four loops run at the same time and only share small pieces of state:
//   observe -> latest frame     listen -> intent
//   infer   -> action queue     execute -> mouse / keyboard
export class ConcurrentAgent extends EventEmitter {
  constructor({ model, executor, options = {} }) {
    super();
    this.model = model;
    this.executor = executor;
    this.opt = { ...DEFAULTS, ...options };
    this.running = false;

    this.rawFrames = new LatestSlot(); // straight from the screen
    this.frames = new LatestSlot(); // only frames that really changed
    this.lastFrameAt = 0;
    this.ignoreArea = null; // our own status window

    this.intent = new Intent();
    this.queue = [];
    this.call = null; // the model call in progress
    this.executing = false;
    this.lastActionAt = 0;
    this.asked = ''; // our last question, so that a plain "yes" makes sense to the model
    this.resetTask('idle');
  }

  resetTask(status) {
    this.task = { status, history: [], calls: 0, frameSeqAtWait: 0, earlyFailed: false };
  }

  // ---- inputs ----
  pushFrame(jpeg) {
    this.rawFrames.put({ jpeg, ts: performance.now() });
  }

  pushSpeech(text, final = false) {
    const what = this.intent.update(text, final);
    if (what === 'stop') {
      this.cancelWork();
      this.resetTask('idle');
      this.emit('stopped');
    } else if (what === 'changed') {
      // User changed their mind: old model call and old actions are useless now.
      this.cancelWork();
      if (this.intent.continued) {
        // The user paused and then went on. Remember what is already done, so
        // "open notepad" ... "and type hello" does not open Notepad twice.
        Object.assign(this.task, { status: 'active', calls: 0, earlyFailed: false });
      } else {
        this.resetTask('active');
      }
      this.emit('intent', { version: this.intent.version, text });
    }
    if (this.intent.committed && what !== 'same') {
      this.emit('committed', { text: this.intent.text });
      this.runReflex();
    }
    return what;
  }

  // Queue a local command. If the instruction has more in it, the model is
  // called afterwards and sees this command under "Already done".
  findReflex() {
    const match = this.opt.reflex && matchReflex(this.intent.text);
    // After a pause the first step has already run, unless the user corrected it
    if (!match || (this.intent.continued && !match.corrected)) return null;
    return match;
  }

  runReflex() {
    const match = this.findReflex();
    if (!match) return;
    this.cancelWork();
    const call = { version: this.intent.version, frame: this.frames.peek(), frameSeq: this.frames.seq };
    this.queue.push({ cmd: match.command, call });
    if (match.complete) this.queue.push({ cmd: { a: 'done', say: '' }, call });
    this.emit('reflex', match.command);
  }

  cancelWork() {
    this.queue = [];
    if (this.call) {
      this.call.abort.abort();
      this.call = null;
      this.emit('call_cancelled');
    }
  }

  async run() {
    this.running = true;
    await Promise.all([this.observe(), this.infer(), this.execute()]);
  }

  stop() {
    this.running = false;
    this.cancelWork();
    this.rawFrames.put(null); // wake the observe loop so it can exit
  }

  // ---- loop 1: observe ----
  async observe() {
    while (this.running) {
      const raw = await this.rawFrames.next();
      if (!raw) continue;
      this.lastFrameAt = raw.ts;
      const frame = await makeFrame(raw.jpeg, raw.ts, this.ignoreArea);
      if (frameChanged(this.frames.peek(), frame)) this.frames.put(frame);
    }
  }

  // ---- loop 2 (listen) is pushSpeech(), called by the microphone ----

  // ---- loop 3: infer ----
  async infer() {
    while (this.running) {
      if (this.shouldInfer()) await this.runModelCall();
      else await sleep(10);
    }
  }

  // The model costs money, so call it only when there is something to decide.
  shouldInfer() {
    const { task, intent, opt } = this;
    const now = performance.now();
    if (!this.frames.peek()) return false;
    // "wait" means the model asked to be woken when the screen changes
    if (task.status === 'waiting' && this.frames.seq > task.frameSeqAtWait) task.status = 'active';
    if (task.status !== 'active') return false;
    if (this.queue.length > 0 || this.executing) return false;
    if (!intent.committed) {
      if (this.findReflex()) return false; // no model needed for the first step
      const stable = now - intent.changedAt >= opt.speculateAfterMs;
      const enough = intent.text.split(/\s+/).length >= opt.speculateMinWords;
      return opt.speculate && stable && enough && task.calls === 0 && !task.earlyFailed;
    }
    return this.screenSettled(now);
  }

  screenSettled(now) {
    if (!this.lastActionAt) return true;
    if (now - this.lastActionAt > this.opt.settleMaxMs) return true;
    return this.lastFrameAt > this.lastActionAt && now - this.lastFrameAt > this.opt.settleQuietMs;
  }

  async runModelCall() {
    const { task, intent } = this;
    if (task.calls >= this.opt.maxCalls) {
      this.finish('failed', 'Too many steps');
      return;
    }
    task.calls++;
    const frame = this.frames.peek();
    const call = { version: intent.version, frame, frameSeq: this.frames.seq, abort: new AbortController() };
    this.call = call;
    this.emit('call_start', { speculative: !intent.committed });

    const parser = new CommandParser();
    const startedAt = performance.now();
    let answered = false;
    let count = 0;
    let raw = '';
    const add = (commands) => {
      count += commands.length;
      for (const cmd of commands) this.queue.push({ cmd, call }); // the execute loop can start right now
    };
    try {
      const stream = this.model.stream(
        { task: intent.text, previous: intent.previous + (this.asked ? ` (you asked: ${this.asked})` : ''), history: task.history, frame, single: false },
        call.abort.signal,
      );
      for await (const chunk of stream) {
        if (this.call !== call) return; // cancelled while streaming
        if (chunk.text && !answered) {
          answered = true;
          this.emit('first_token', Math.round(performance.now() - startedAt));
        }
        if (chunk.usage) this.emit('usage', chunk.usage);
        raw += chunk.text ?? '';
        add(parser.feed(chunk.text ?? ''));
      }
      if (this.call !== call) return;
      add(parser.end());
      if (parser.repaired) this.emit('repaired', raw);
      if (parser.bad || count === 0) this.emit('unreadable', raw);
      if (count === 0) task.history.push('(your last reply had no valid command)');
    } catch (err) {
      if (this.call !== call) return; // our own abort, not an error
      this.queue = [];
      this.emit('model_error', err);
      if (!intent.committed) {
        // Only the early call failed. Try again normally once the user has finished.
        task.calls = 0;
        task.earlyFailed = true;
        return;
      }
      this.finish('failed', err.message);
    } finally {
      if (this.call === call) this.call = null;
    }
  }

  // ---- loop 4: execute ----
  async execute() {
    while (this.running) {
      // Commands from a speculative call wait here until the user finishes speaking.
      if (this.queue.length === 0 || !this.intent.committed) {
        await sleep(5);
        continue;
      }
      this.executing = true;
      const item = this.queue.shift();
      try {
        await this.runCommand(item);
      } catch (err) {
        this.queue = [];
        this.finish('failed', `Action failed: ${err.message}`);
      }
      this.executing = false;
    }
  }

  async runCommand({ cmd, call }) {
    if (call.version !== this.intent.version) return; // made for an old instruction
    const { task } = this;

    if (!isValid(cmd)) {
      this.emit('invalid', cmd);
      task.history.push(`(rejected invalid command ${JSON.stringify(cmd)})`);
      return;
    }
    if (isControl(cmd)) {
      if (cmd.a === 'done') this.finish('done', cmd.say ?? '');
      if (cmd.a === 'ask') this.finish('ask', cmd.say ?? '');
      if (cmd.a === 'wait') {
        task.status = 'waiting';
        task.frameSeqAtWait = call.frameSeq;
      }
      return;
    }

    if (isPointer(cmd)) {
      await this.waitForFreshFrame();
      if (call.version !== this.intent.version) return; // user may have spoken meanwhile
      if (targetIsStale(call.frame, this.frames.peek(), cmd.x, cmd.y)) {
        // The screen under the target changed. Drop this command and the ones
        // after it (they depend on it) and let the model look again.
        this.cancelWork();
        task.history.push(`(skipped ${JSON.stringify(cmd)}: the screen changed there, look again)`);
        this.emit('stale', cmd);
        return;
      }
    }

    this.lastActionAt = performance.now();
    this.emit('action', cmd);
    await this.executor.run(cmd);
    this.lastActionAt = performance.now();
    task.history.push(JSON.stringify(cmd));
  }

  // If our own last action has just changed the screen, give the new frame a
  // moment to arrive. Otherwise the stale check would compare with an old frame.
  async waitForFreshFrame() {
    if (!this.lastActionAt) return;
    while (this.lastFrameAt < this.lastActionAt && performance.now() - this.lastActionAt < this.opt.freshFrameMs) {
      await sleep(5);
    }
  }

  finish(status, say) {
    this.task.status = status;
    this.asked = status === 'ask' ? say : '';
    this.queue = [];
    this.emit('finished', { status, say });
  }
}
