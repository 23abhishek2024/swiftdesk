// Reads the model's text stream and gives back each JSON command the moment
// its closing brace arrives. We do not wait for the full response.
//
// Small, fast models sometimes break the JSON, for example a missing quote:
//   {"a":"click","x":718,"y:457}
// Asking again costs seconds, so we repair what is clearly readable. If a
// command cannot be repaired, the ones after it are dropped too, because they
// may depend on it (typing without the click before it would go to the wrong place).
export class CommandParser {
  constructor() {
    this.reset();
    this.bad = 0; // commands we could not read
    this.repaired = 0;
    this.broken = false;
  }

  reset() {
    this.buf = '';
    this.open = false;
    this.inString = false;
    this.escaped = false;
  }

  feed(text) {
    const out = [];
    for (const ch of text) {
      if (this.broken) break;
      if (!this.open) {
        if (ch === '{') {
          this.open = true;
          this.buf = '{';
        }
        continue; // skip newlines, commas, ``` fences
      }
      // A real JSON string cannot contain a line break, and our commands are never
      // nested. Both cases mean that the current command is damaged.
      if (ch === '\n' && this.inString) {
        this.close(out);
        continue;
      }
      if (ch === '{' && !this.inString) {
        this.close(out);
        this.open = true;
        this.buf = '{';
        continue;
      }
      this.buf += ch;
      if (this.escaped) this.escaped = false;
      else if (this.inString && ch === '\\') this.escaped = true;
      else if (ch === '"') this.inString = !this.inString;
      else if (ch === '}' && !this.inString) this.close(out);
    }
    return out;
  }

  // Call when the stream has ended: the last command may be damaged too.
  end() {
    const out = [];
    if (this.open && !this.broken) this.close(out);
    return out;
  }

  close(out) {
    const text = this.buf;
    this.reset();
    if (/^\{\s*"?(commands|actions)"?\s*:\s*\[?\s*$/.test(text)) return; // a wrapper around the real commands
    try {
      out.push(JSON.parse(text));
      return;
    } catch {
      // try to repair below
    }
    const cmd = repair(text);
    if (cmd) {
      this.repaired++;
      out.push(cmd);
    } else {
      this.bad++;
      this.broken = true;
    }
  }
}

function repair(text) {
  const a = text.match(/"?\ba"?\s*:\s*"?(\w+)/)?.[1];
  if (['click', 'double_click', 'right_click'].includes(a)) {
    const both = text.match(/\bx"?\s*:\s*"?(\d+(?:\.\d+)?)"?\s*,\s*(?:"?y"?\s*:?\s*)?"?(\d+(?:\.\d+)?)/);
    return both ? { a, x: Number(both[1]), y: Number(both[2]) } : null;
  }
  if (a === 'type' || a === 'key') {
    const name = a === 'type' ? 'text' : 'keys';
    // Only when the value itself is complete. Half a text must never be typed.
    const value = text.match(new RegExp(`\\b${name}"?\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")\\s*}?\\s*$`))?.[1];
    try {
      return value ? { a, [name]: JSON.parse(value) } : null;
    } catch {
      return null;
    }
  }
  if (a === 'done' || a === 'wait') return { a };
  return null;
}
