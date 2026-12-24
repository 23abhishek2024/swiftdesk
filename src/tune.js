// Which image detail is fastest and still accurate? The levels take turns, so a
// slow moment at Google affects all of them equally.
import sharp from 'sharp';
import { GeminiModel } from './model/gemini.js';
import { CommandParser } from './core/commandParser.js';
import { loadConfig } from './config.js';
import { makeFrame } from './core/frame.js';

const ROUNDS = 4;
const cfg = loadConfig();
const names = ['Overview', 'Reports', 'Backup', 'Restore', 'Network', 'Printers', 'Users', 'Updates'];
const box = (i) => ({ x: 900 + (i % 2) * 150, y: 60 + Math.floor(i / 2) * 44 });
const buttons = names.map((n, i) => {
  const { x, y } = box(i);
  return `<rect x="${x}" y="${y}" width="130" height="30" rx="4" fill="#fff" stroke="#888"/><text x="${x + 65}" y="${y + 20}" font-size="14" text-anchor="middle" font-family="Arial">${n}</text>`;
});
const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg"><rect width="1280" height="720" fill="#eee"/>${buttons.join('')}</svg>`;
const frame = await makeFrame(await sharp(Buffer.from(svg)).jpeg({ quality: 70 }).toBuffer());

const results = { HIGH: [], MEDIUM: [], LOW: [] };
const hits = { HIGH: 0, MEDIUM: 0, LOW: 0 };
for (let round = 0; round < ROUNDS; round++) {
  const target = (round * 3 + 1) % names.length;
  for (const level of Object.keys(results)) {
    try {
      const model = new GeminiModel({ ...cfg, mediaResolution: level });
      const t0 = performance.now();
      let first = 0;
      let text = '';
      for await (const c of model.stream({ task: `click ${names[target]}`, previous: '', history: [], frame, single: true })) {
        if (c.text && !first) first = performance.now() - t0;
        text += c.text ?? '';
      }
      const cmd = new CommandParser().feed(text)[0] ?? {};
      const { x, y } = box(target);
      const px = (cmd.x / 1000) * 1280;
      const py = (cmd.y / 1000) * 720;
      const hit = px >= x && px <= x + 130 && py >= y && py <= y + 30;
      if (hit) hits[level]++;
      results[level].push(first);
      console.log(`${level.padEnd(6)} ${first.toFixed(0).padStart(6)} ms  ${hit ? 'correct' : 'WRONG  '}  ${text.trim()}`);
    } catch (err) {
      console.log(`${level.padEnd(6)} error: ${err.message.slice(0, 120)}`);
    }
  }
}
console.log('');
for (const [level, times] of Object.entries(results)) {
  const sorted = times.sort((a, b) => a - b);
  const half = sorted.length / 2;
  const median = (sorted[Math.floor(half)] + sorted[Math.ceil(half) - 1]) / 2;
  if (sorted.length) console.log(`${level.padEnd(6)} fastest ${sorted[0].toFixed(0)} ms, median ${median.toFixed(0)} ms, slowest ${sorted.at(-1).toFixed(0)} ms, correct ${hits[level]}/${sorted.length}`);
}
