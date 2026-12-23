export function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

const nums = (rows, key) => rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined);
const avg = (rows, key) => (rows.length ? rows.reduce((s, r) => s + r[key], 0) / rows.length : 0);

function stats(rows) {
  return {
    runs: rows.length,
    success: rows.filter((r) => r.success).length,
    firstP50: percentile(nums(rows, 'firstActionMs'), 50),
    firstP95: percentile(nums(rows, 'firstActionMs'), 95),
    commitP50: percentile(nums(rows, 'afterCommitMs'), 50),
    taskP50: percentile(nums(rows, 'taskMs'), 50),
    calls: avg(rows, 'calls'),
    tokens: avg(rows, 'inputTokens'),
    unwanted: rows.reduce((s, r) => s + r.unwanted, 0),
    stale: rows.reduce((s, r) => s + r.stale, 0),
  };
}

export function summarise(results) {
  const modes = [...new Set(results.map((r) => r.mode))];
  const tasks = [...new Set(results.map((r) => r.task))];
  return {
    overall: modes.map((mode) => ({ mode, ...stats(results.filter((r) => r.mode === mode)) })),
    byTask: tasks.flatMap((task) => modes.map((mode) => ({ task, mode, ...stats(results.filter((r) => r.task === task && r.mode === mode)) }))),
  };
}

const ms = (v) => (v === null ? '-' : `${v} ms`);

export function toMarkdown(meta, { overall, byTask }) {
  const lines = [];
  if (meta.simulated) lines.push('> **SIMULATED: fake model with invented delays. Only proves the engine works. Do not submit these numbers.**', '');
  lines.push(
    `Model: ${meta.model} | Image detail: ${meta.mediaResolution} | Repetitions: ${meta.reps} | ${meta.date}`,
    `Machine: ${meta.machine}`,
    `Speech is simulated: ${meta.wordMs} ms per word, instruction accepted after ${meta.endOfSpeechMs} ms of silence.`,
    'Times start at the last spoken word, so they include that silence. "After accept" starts when the instruction is accepted.',
    '',
    '| Mode | Success | First action p50 | First action p95 | After accept p50 | Task p50 | Model calls | Input tokens | Unwanted actions |',
    '|---|---|---|---|---|---|---|---|---|',
    ...overall.map((o) => `| ${o.mode} | ${o.success}/${o.runs} | ${ms(o.firstP50)} | ${ms(o.firstP95)} | ${ms(o.commitP50)} | ${ms(o.taskP50)} | ${o.calls.toFixed(1)} | ${o.tokens.toFixed(0)} | ${o.unwanted} |`),
    '',
    '| Task | Mode | Success | First action p50 | Task p50 | Model calls | Stale clicks stopped |',
    '|---|---|---|---|---|---|---|',
    ...byTask.map((o) => `| ${o.task} | ${o.mode} | ${o.success}/${o.runs} | ${ms(o.firstP50)} | ${ms(o.taskP50)} | ${o.calls.toFixed(1)} | ${o.stale} |`),
    '',
    `Task time counts successful runs only. Runs repeated because of a busy server or rate limit: ${meta.repeated}.`,
  );
  return lines.join('\n');
}
