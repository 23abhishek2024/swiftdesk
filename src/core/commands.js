// The only things the agent is allowed to do. Anything else is rejected.
const POINTER = ['click', 'double_click', 'right_click'];
const BLOCKED_KEYS = ['alt+f4', 'alt+ctrl+delete', 'l+win', 'delete+shift']; // parts in A-Z order
const ALIASES = { control: 'ctrl', meta: 'win', windows: 'win', super: 'win', cmd: 'win', return: 'enter', escape: 'esc', del: 'delete', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', spacebar: 'space' };

const inRange = (n) => typeof n === 'number' && n >= 0 && n <= 1000;

export const needsTarget = (cmd) => POINTER.includes(cmd.a) || cmd.a === 'scroll';
export const isPointer = (cmd) => POINTER.includes(cmd.a);
// Commands that end or pause the task instead of touching the screen
export const isControl = (cmd) => ['done', 'wait', 'ask'].includes(cmd.a);

export function normaliseKeys(keys) {
  return String(keys)
    .toLowerCase()
    .replace(/\s/g, '')
    .split('+')
    .map((k) => ALIASES[k] ?? k)
    .join('+');
}

export function isValid(cmd) {
  if (!cmd || typeof cmd.a !== 'string') return false;
  if (isControl(cmd)) return true;
  if (POINTER.includes(cmd.a)) return inRange(cmd.x) && inRange(cmd.y);
  if (cmd.a === 'scroll') return inRange(cmd.x) && inRange(cmd.y) && Number.isFinite(cmd.dy);
  if (cmd.a === 'type') return typeof cmd.text === 'string' && cmd.text.length > 0 && cmd.text.length <= 500;
  if (cmd.a === 'key') return typeof cmd.keys === 'string' && !BLOCKED_KEYS.includes(normaliseKeys(cmd.keys).split('+').sort().join('+'));
  if (cmd.a === 'open') return typeof cmd.app === 'string' && /^[\w .+-]{1,40}$/.test(cmd.app); // app name only, no paths
  return false;
}
