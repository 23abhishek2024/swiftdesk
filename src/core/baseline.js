import { EventEmitter } from 'node:events';
import { Intent } from './intent.js';
import { CommandParser } from './commandParser.js';
import { makeFrame } from './frame.js';
import { isValid, isControl } from './commands.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The traditional approach, used only for comparison:
//   screenshot -> send -> wait for the full reply -> one action -> repeat
// It uses the same model, prompt, image settings and settle rule as the new
// agent, so the difference we measure comes from the architecture alone.
export class SequentialAgent extends EventEmitter {
  constructor({ model, executor, screenshot, options = {} }) {
    super();
    this.model = model;
    this.executor = executor;
    this.screenshot = screenshot;
    this.opt = { settleQuietMs: 80, settleMaxMs: 500, maxCalls: 10, ...options };
    this.intent = new Intent();
    this.pending = [];
    this.running = false;
    this.lastFrameAt = 0;
    this.lastActionAt = 0;
  }

  pushFrame() {
    this.lastFrameAt = performance.now(); // only used for the settle rule
  }

  pushSpeech(text, final = false) {
    if (!final) return; // it cannot use partial words
    this.pending.push(text);
    this.emit('committed', { text });
  }

  stop() {
    this.running = false;
  }

  async run() {
    this.running = true;
    while (this.running) {
      if (this.pending.length === 0) {
        await sleep(5);
        continue;
      }
      this.intent.update(this.pending.shift(), true);
      await this.doTask();
    }
  }

  async doTask() {
    const history = [];
    for (let i = 0; i < this.opt.maxCalls && this.running; i++) {
      await this.settle();
      const frame = await makeFrame(await this.screenshot());
      this.emit('call_start', { speculative: false });
      let text = '';
      try {
        const input = { task: this.intent.text, previous: this.intent.previous, history, frame, single: true };
        for await (const chunk of this.model.stream(input, undefined)) {
          if (chunk.usage) this.emit('usage', chunk.usage);
          text += chunk.text ?? '';
        }
      } catch (err) {
        this.emit('model_error', err);
        this.emit('finished', { status: 'failed', say: err.message, pending: this.pending.length });
        return;
      }
      const parser = new CommandParser();
      const cmd = [...parser.feed(text), ...parser.end()][0];
      if (parser.repaired) this.emit('repaired', text);
      if (!cmd) this.emit('unreadable', text);
      if (!isValid(cmd)) {
        this.emit('invalid', cmd);
        history.push('(your last reply had no valid command)');
        continue;
      }
      if (cmd.a === 'wait') {
        await sleep(this.opt.settleMaxMs);
        continue;
      }
      if (isControl(cmd)) {
        this.emit('finished', { status: cmd.a, say: cmd.say ?? '', pending: this.pending.length });
        return;
      }
      this.emit('action', cmd);
      await this.executor.run(cmd);
      this.lastActionAt = performance.now();
      history.push(JSON.stringify(cmd));
    }
    this.emit('finished', { status: 'failed', say: 'Too many steps', pending: this.pending.length });
  }

  async settle() {
    while (this.lastActionAt) {
      const now = performance.now();
      if (now - this.lastActionAt > this.opt.settleMaxMs) return;
      if (this.lastFrameAt > this.lastActionAt && now - this.lastFrameAt > this.opt.settleQuietMs) return;
      await sleep(5);
    }
  }
}
