// A fake model for testing the engine without a key. Its delays are invented,
// so numbers from a mock run must NEVER be reported as real benchmark results.
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    }, { once: true });
  });

export class MockModel {
  // plan(input) returns the list of commands a perfect model would give
  constructor({ plan, firstTokenMs = 700, chunkMs = 15 }) {
    this.name = 'mock';
    this.plan = plan;
    this.firstTokenMs = firstTokenMs;
    this.chunkMs = chunkMs;
  }

  async warmup() {}

  async *stream(input, signal) {
    let commands = await this.plan(input);
    if (input.single) commands = commands.slice(0, 1);
    await sleep(this.firstTokenMs, signal);
    const text = commands.map((c) => JSON.stringify(c)).join('\n');
    for (let i = 0; i < text.length; i += 12) {
      yield { text: text.slice(i, i + 12) };
      await sleep(this.chunkMs, signal);
    }
    yield { usage: { input: 0, output: 0 } };
  }
}
