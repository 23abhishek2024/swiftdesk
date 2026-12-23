import { chromium } from 'playwright-core';
import { normaliseKeys } from '../core/commands.js';

export const WIDTH = 1280;
export const HEIGHT = 720;
const KEY_NAMES = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', win: 'Meta', enter: 'Enter', tab: 'Tab', esc: 'Escape', escape: 'Escape', backspace: 'Backspace', delete: 'Delete', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', space: 'Space' };

// A real Chrome window used as a safe, repeatable "screen" for the benchmark.
export class BrowserEnv {
  static async open(url, { headless = false } = {}) {
    const env = new BrowserEnv();
    const executablePath = process.env.CHROME_PATH || undefined;
    env.browser = await chromium.launch({ headless, executablePath, channel: executablePath ? undefined : 'chrome' });
    env.page = await env.browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    await env.page.goto(url);
    env.cdp = await env.page.context().newCDPSession(env.page);
    env.onFrame = () => {};
    // Chrome pushes a new frame whenever the page changes (live stream, no polling)
    env.cdp.on('Page.screencastFrame', ({ data, sessionId }) => {
      env.cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      env.onFrame(Buffer.from(data, 'base64'));
    });
    return env;
  }

  async startStream(onFrame) {
    this.onFrame = onFrame;
    await this.cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, maxWidth: WIDTH, maxHeight: HEIGHT });
  }

  async stopStream() {
    this.onFrame = () => {};
    await this.cdp.send('Page.stopScreencast');
  }

  screenshot() {
    return this.page.screenshot({ type: 'jpeg', quality: 70 });
  }

  async run(cmd) {
    const { mouse, keyboard } = this.page;
    const x = (cmd.x / 1000) * WIDTH;
    const y = (cmd.y / 1000) * HEIGHT;
    if (cmd.a === 'click') await mouse.click(x, y);
    if (cmd.a === 'double_click') await mouse.dblclick(x, y);
    if (cmd.a === 'right_click') await mouse.click(x, y, { button: 'right' });
    if (cmd.a === 'type') await keyboard.type(cmd.text);
    if (cmd.a === 'scroll') {
      await mouse.move(x, y);
      await mouse.wheel(0, cmd.dy * 100);
    }
    if (cmd.a === 'key') {
      const combo = normaliseKeys(cmd.keys).split('+').map((k) => KEY_NAMES[k] ?? k).join('+');
      await keyboard.press(combo);
    }
  }

  close() {
    return this.browser.close();
  }
}
