// Decides when the user has finished speaking.
// Chrome gives us partial text quickly, but its "final" text can come late.
// If the words stay the same for `silenceMs`, we accept them without waiting.
const words = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean);

export class Endpointer {
  constructor({ onText, silenceMs = 700 }) {
    this.onText = onText; // (text, final), returns 'stop' if the user said stop
    this.silenceMs = silenceMs;
    this.id = null;
    this.text = '';
    this.accepted = false;
    this.timer = null;
  }

  // id: which utterance this text belongs to
  feed(id, text, final) {
    if (words(text).length === 0) return;
    if (id !== this.id) {
      this.id = id;
      this.text = '';
      this.accepted = false;
    }
    // Chrome often sends the same sentence again, slightly corrected, after we
    // have already accepted it. Running it twice would repeat the action, so
    // only a LONGER sentence counts as something new.
    if (this.accepted && words(text).length <= words(this.text).length) return;

    const same = words(text).join(' ') === words(this.text).join(' ');
    this.text = text;
    if (final) {
      this.accept();
    } else if (!same) {
      this.accepted = false;
      clearTimeout(this.timer);
      if (this.onText(text, false) === 'stop') {
        this.accepted = true; // do not run this sentence when Chrome sends it again
        return;
      }
      this.timer = setTimeout(() => this.accept(), this.silenceMs);
    }
  }

  // Stop button or mouse corner: forget what was being said
  drop() {
    clearTimeout(this.timer);
    this.accepted = true;
  }

  accept() {
    clearTimeout(this.timer);
    this.accepted = true;
    this.onText(this.text, true);
  }
}
