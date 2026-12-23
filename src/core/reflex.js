// Some instructions are so clear that asking a model only adds delay. These run
// locally, the moment the user stops speaking. Everything else goes to the model.
//
// Rules are strict on purpose: known apps and whole-sentence matches only. If
// there is any doubt we return null and the model decides.
const APPS = {
  notepad: 'notepad', 'note pad': 'notepad', calculator: 'calculator', settings: 'settings', paint: 'paint',
  chrome: 'chrome', 'google chrome': 'chrome', edge: 'edge', 'file explorer': 'file explorer', 'task manager': 'task manager',
};
const SIMPLE = {
  'scroll down': { a: 'scroll', x: 500, y: 500, dy: 5 },
  'scroll up': { a: 'scroll', x: 500, y: 500, dy: -5 },
  'press enter': { a: 'key', keys: 'enter' },
  'press escape': { a: 'key', keys: 'esc' },
};

const clean = (s) => s.toLowerCase().replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim().replace(/^please /, '').replace(/ please$/, '');

// Returns { command, complete } or null.
// complete = false means: do this first, then let the model do the rest.
// corrected = true: "open calculator, no, open settings" -> only the last part counts.
export function matchReflex(text) {
  const parts = clean(text).split(/ ?\b(?:no wait|no no|no|actually|sorry)\b ?/);
  const match = matchSentence(parts.at(-1));
  return match && { ...match, corrected: parts.length > 1 };
}

function matchSentence(said) {
  if (SIMPLE[said]) return { command: SIMPLE[said], complete: true };
  const open = said.match(/^(?:open|launch|start) (?:the )?(.+?)(?: (?:and|then) (.+))?$/);
  const app = open && APPS[open[1].replace(/ app$/, '')];
  if (!app) return null;
  return { command: { a: 'open', app }, complete: !open[2] };
}
