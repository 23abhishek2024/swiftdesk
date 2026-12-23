// Tracks what the user wants. Every time the words change, the version number
// goes up. Model calls and actions carry the version they were made for, so
// anything belonging to an old version is easy to recognise and throw away.
const STOP = /^(stop|cancel|abort|stop it|never mind)[.!]?$/i;

const CONTINUE_MS = 3000; // a pause shorter than this can be the middle of a sentence

const clean = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

export class Intent {
  constructor() {
    this.version = 0;
    this.text = '';
    this.committed = false; // true once the user has finished speaking
    this.changedAt = 0;
    this.committedAt = 0;
    this.base = ''; // what we had accepted before the user went on speaking
    this.continued = false; // "open notepad" ... "open notepad and type hello"
    this.previous = ''; // last committed instruction, gives context to "no, the other one"
  }

  // Returns 'stop' | 'changed' | 'committed' | 'same'
  update(text, final, now = performance.now()) {
    if (!clean(text)) return 'same';
    if (STOP.test(text.trim()) || (this.committed && this.addedOnlyStop(text))) {
      if (this.committed) this.previous = this.text;
      this.version++;
      this.text = '';
      this.committed = false;
      this.continued = false;
      return 'stop';
    }
    const newWords = clean(text) !== clean(this.text);
    if (newWords || (this.committed && final)) {
      if (this.committed) {
        this.base = clean(this.text);
        this.continued = now - this.committedAt < CONTINUE_MS && this.extendsBase(text);
        if (!this.continued) this.previous = this.text;
      } else if (this.continued) {
        this.continued = this.extendsBase(text);
      }
      this.version++;
      this.text = text.trim();
      this.changedAt = now;
      this.committed = final;
      if (final) this.committedAt = now;
      return 'changed';
    }
    if (final && !this.committed) {
      this.committed = true;
      this.committedAt = now;
      return 'committed'; // same words: a speculative call for them is still valid
    }
    return 'same';
  }

  extendsBase(text) {
    return clean(text).startsWith(`${this.base} `);
  }

  // Chrome can add "stop" to the sentence before it: "open calculator stop"
  addedOnlyStop(text) {
    const old = clean(this.text);
    return clean(text).startsWith(`${old} `) && STOP.test(clean(text).slice(old.length + 1));
  }
}
