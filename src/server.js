import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { ConcurrentAgent } from './core/agent.js';
import { Endpointer } from './core/endpointer.js';
import { HedgedModel } from './model/hedged.js';
import { GeminiModel } from './model/gemini.js';
import { DESKTOP_PROMPT } from './model/prompt.js';
import { loadConfig } from './config.js';

const FILES = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/screenWorker.js': ['screenWorker.js', 'text/javascript'],
};

export function startServer({ model, env, port = 4100, options = {} }) {
  const origin = `http://localhost:${port}`;
  const server = http.createServer(async (req, res) => {
    const file = FILES[req.url];
    if (!file) return res.writeHead(404).end();
    const body = await readFile(new URL(`../public/${file[0]}`, import.meta.url));
    res.writeHead(200, { 'content-type': `${file[1]}; charset=utf-8`, 'cache-control': 'no-store' }).end(body);
  });

  // This socket can move the mouse, so only our own page may connect. Without
  // the origin check, any website open in the browser could control the PC.
  const wss = new WebSocketServer({ server, maxPayload: 5e6, verifyClient: ({ req }) => req.headers.origin === origin });
  let session = null;

  wss.on('connection', (ws, req) => {
    ws.on('error', () => {}); // a broken connection also fires 'close', handled below
    if (req.url === '/screen') {
      ws.on('message', (data, isBinary) => isBinary && session?.onFrame(data));
      return;
    }
    session?.close();
    const mine = createSession(ws, { model, env, options });
    session = mine;
    ws.on('close', () => {
      mine.close();
      if (session === mine) session = null;
    });
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    // 127.0.0.1 and ::1 only: not reachable from the network
    server.listen(port, 'localhost', () => resolve({ origin, close: () => server.close() }));
  });
}

// Google's raw errors are long JSON texts
function explain(message) {
  if (/429|RESOURCE_EXHAUSTED/.test(message)) return 'Free Gemini limit reached. Wait a minute and try again.';
  if (/503|UNAVAILABLE/.test(message)) return 'Google server is busy. Please try again.';
  if (/API key|401|403/.test(message)) return 'Gemini did not accept the API key. Check the .env file.';
  return message.slice(0, 200);
}

function createSession(ws, { model, env, options }) {
  if (model instanceof HedgedModel) {
    model.onHedge = () => {
      stats.calls++;
      send('log', { text: 'Model is slow, sent a second request' });
    };
  }
  const send = (type, data = {}) => ws.readyState === 1 && ws.send(JSON.stringify({ type, ...data }));
  const agent = new ConcurrentAgent({ model, executor: env, options: { settleMaxMs: 900, reflex: true, ...options } });
  const stats = { frames: 0, calls: 0, cancelled: 0, stale: 0, tokens: 0 };
  let lastWordAt = 0;
  let measured = true;

  const endpointer = new Endpointer({
    onText: (text, final) => {
      if (!final) {
        // First words of a new instruction: open the connection to the model early
        if (measured) model.warmup().catch(() => {});
        lastWordAt = performance.now();
        measured = false;
      } else if (measured) {
        lastWordAt = performance.now(); // typed text has no partial words
        measured = false;
      }
      send('heard', { text, final });
      return agent.pushSpeech(text, final);
    },
  });

  agent.on('call_start', ({ speculative }) => {
    stats.calls++;
    send('log', { text: speculative ? 'Thinking early, before you finish speaking' : 'Thinking' });
  });
  agent.on('first_token', (ms) => send('log', { text: `Model answered in ${ms} ms` }));
  agent.on('reflex', () => send('log', { text: 'Simple command, no model needed' }));
  agent.on('call_cancelled', () => stats.cancelled++);
  agent.on('usage', (u) => (stats.tokens += u.input + u.output));
  agent.on('stale', () => {
    stats.stale++;
    send('log', { text: 'Screen changed under the target. Click skipped, looking again' });
  });
  agent.on('action', (cmd) => {
    if (!measured) {
      measured = true;
      send('latency', { ms: Math.round(performance.now() - lastWordAt) });
    }
    send('log', { text: `Action: ${JSON.stringify(cmd)}` });
  });
  agent.on('unreadable', (raw) => send('log', { text: `Could not read the reply: ${raw.slice(0, 200)}` }));
  agent.on('invalid', (cmd) => send('log', { text: `Blocked: ${JSON.stringify(cmd)}` }));
  agent.on('stopped', () => send('log', { text: 'Stopped' }));
  agent.on('finished', ({ status, say }) => {
    measured = true;
    send('finished', { status, say: status === 'failed' ? explain(say) : say });
  });

  agent.run().catch((err) => send('log', { text: `Error: ${err.message}` }));

  const halt = () => {
    endpointer.drop();
    measured = true;
    agent.pushSpeech('stop', true);
  };
  let inCorner = false;
  const watch = setInterval(async () => {
    const now = await env.inStopCorner().catch(() => false);
    if (now && !inCorner) halt();
    inCorner = now;
  }, 100);
  const statsTimer = setInterval(() => send('stats', { ...stats, dropped: agent.rawFrames.dropped, changed: agent.frames.seq }), 500);

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return; // ignore anything that is not our own message format
    }
    if (m.type === 'speech') endpointer.feed(m.id, String(m.text).slice(0, 500), Boolean(m.final));
    if (m.type === 'window') agent.ignoreArea = m.area;
    if (m.type === 'stop') halt();
  });

  return {
    onFrame(jpeg) {
      stats.frames++;
      agent.pushFrame(jpeg);
    },
    close() {
      clearInterval(watch);
      clearInterval(statsTimer);
      clearTimeout(endpointer.timer);
      agent.stop();
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const cfg = loadConfig();
    const { DesktopEnv } = await import('./env/desktop.js');
    const gemini = new GeminiModel({ ...cfg, extraPrompt: DESKTOP_PROMPT, retries: 2 });
    const model = new HedgedModel(gemini, { afterMs: cfg.hedgeAfterMs });
    const env = await new DesktopEnv().init();
    const { origin } = await startServer({ model, env, port: cfg.port });
    console.log(`SwiftDesk is running with ${cfg.model}: ${origin}`);
    console.log('Emergency stop: push the mouse into the top-left corner, or press Ctrl+C here.');
    if (process.platform === 'win32') {
      // A separate Chrome profile, because a Chrome that is already open ignores the
      // window size. It also keeps your normal tabs and logins out of this window.
      const flags = [`--app=${origin}`, `--user-data-dir=${join(tmpdir(), 'swiftdesk-chrome')}`, '--no-first-run', '--no-default-browser-check', '--window-size=420,720', `--window-position=${Math.round(env.width * 0.55)},20`];
      spawn('cmd', ['/c', 'start', '', 'chrome', ...flags], { stdio: 'ignore' }).on('error', () => {});
    }
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? 'SwiftDesk is already running in another terminal. Close that one first.' : err.message);
    process.exit(1);
  }
}
