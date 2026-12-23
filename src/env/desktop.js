import nut from '@nut-tree-fork/nut-js';
import { normaliseKeys } from '../core/commands.js';

const { mouse, keyboard, clipboard, screen, Button, Key, Point } = nut;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The library adds delays by default (good for demos, bad for latency)
mouse.config.autoDelayMs = 0;
keyboard.config.autoDelayMs = 12; // at 2 ms Windows Notepad lost letters ("from" became "fom")

const KEYS = {
  ctrl: Key.LeftControl, alt: Key.LeftAlt, shift: Key.LeftShift, win: Key.LeftWin,
  enter: Key.Return, esc: Key.Escape, tab: Key.Tab, space: Key.Space, backspace: Key.Backspace, delete: Key.Delete,
  up: Key.Up, down: Key.Down, left: Key.Left, right: Key.Right, home: Key.Home, end: Key.End, pageup: Key.PageUp, pagedown: Key.PageDown,
};

function toKey(name) {
  if (KEYS[name] !== undefined) return KEYS[name];
  if (/^[a-z]$/.test(name)) return Key[name.toUpperCase()];
  if (/^\d$/.test(name)) return Key[`Num${name}`];
  if (/^f([1-9]|1[0-2])$/.test(name)) return Key[name.toUpperCase()];
  throw new Error(`Unknown key "${name}"`);
}

// Real mouse and keyboard
export class DesktopEnv {
  async init() {
    this.width = await screen.width();
    this.height = await screen.height();
    return this;
  }

  async press(...keys) {
    await keyboard.pressKey(...keys);
    await keyboard.releaseKey(...keys);
  }

  // Pasting is instant and never loses letters. The user's copied text is put back after.
  async enterText(text) {
    let before = '';
    try {
      before = await clipboard.getContent();
    } catch {
      // clipboard was empty or held something that is not text
    }
    try {
      await clipboard.setContent(text);
    } catch {
      await keyboard.type(text);
      return;
    }
    await this.press(Key.LeftControl, Key.V);
    await sleep(150); // the app must read the clipboard before we restore it
    if (before) await clipboard.setContent(before).catch(() => {});
  }

  async run(cmd) {
    if (cmd.x !== undefined) {
      const x = Math.min(this.width - 1, Math.round((cmd.x / 1000) * this.width));
      const y = Math.min(this.height - 1, Math.round((cmd.y / 1000) * this.height));
      await mouse.setPosition(new Point(x, y));
      await sleep(15); // some apps ignore a click that comes with the move
    }
    if (cmd.a === 'click') await mouse.click(Button.LEFT);
    if (cmd.a === 'double_click') await mouse.doubleClick(Button.LEFT);
    if (cmd.a === 'right_click') await mouse.click(Button.RIGHT);
    if (cmd.a === 'scroll') {
      const amount = Math.round(Math.abs(cmd.dy) * 120);
      if (cmd.dy > 0) await mouse.scrollDown(amount);
      else await mouse.scrollUp(amount);
    }
    if (cmd.a === 'type') await this.enterText(cmd.text);
    if (cmd.a === 'key') await this.press(...normaliseKeys(cmd.keys).split('+').map(toKey));
    if (cmd.a === 'open') {
      // One command instead of three model steps: Start menu, name, Enter
      await this.press(Key.LeftWin);
      await sleep(350);
      await keyboard.type(cmd.app);
      await sleep(450);
      await this.press(Key.Return);
    }
  }

  // Emergency stop: push the mouse into the top-left corner of the screen.
  async inStopCorner() {
    const p = await mouse.getPosition();
    return p.x <= 2 && p.y <= 2;
  }
}
