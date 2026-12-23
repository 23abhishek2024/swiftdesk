// Is the key valid, and how fast are the models from this network?
import sharp from 'sharp';
import { GeminiModel, isBusy } from './model/gemini.js';
import { loadConfig } from './config.js';
import { makeFrame } from './core/frame.js';

const cfg = loadConfig();
const models = process.argv.includes('--all') ? [...new Set([cfg.model, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])] : [cfg.model];
const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg"><rect width="1280" height="720" fill="#eee"/>
<rect x="840" y="300" width="160" height="60" rx="8" fill="#1a56db"/><text x="920" y="338" font-size="24" fill="#fff" text-anchor="middle" font-family="Arial">Save</text></svg>`;
const frame = await makeFrame(await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer());

let working = 0;
for (const name of models) {
  console.log(`\n${name}`);
  try {
    const model = new GeminiModel({ ...cfg, model: name });
    await model.warmup();
    const times = [];
    for (let i = 1; i <= 5; i++) {
      const t0 = performance.now();
      let first = 0;
      let text = '';
      for await (const c of model.stream({ task: 'click Save', previous: '', history: [], frame, single: true })) {
        if (c.text && !first) first = performance.now() - t0;
        text += c.text ?? '';
      }
      times.push(first);
      console.log(`  try ${i}: first text ${first.toFixed(0)} ms, full reply ${(performance.now() - t0).toFixed(0)} ms -> ${text.trim()}`);
    }
    times.sort((a, b) => a - b);
    console.log(`  first text: fastest ${times[0].toFixed(0)} ms, middle ${times[2].toFixed(0)} ms, slowest ${times[4].toFixed(0)} ms (image detail ${cfg.mediaResolution})`);
    working++;
  } catch (err) {
    console.log(`  ${isBusy(err) ? 'Google server is busy (503). Try again in a few minutes.' : err.message}`);
  }
}
console.log('\nCorrect answer: a click near x=719, y=458.');
if (working === 0) process.exitCode = 1;
