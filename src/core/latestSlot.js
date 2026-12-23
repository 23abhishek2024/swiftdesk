// Holds only ONE value: the newest. This is how we handle back pressure.
// If the producer is faster than the consumer, old values are overwritten
// (dropped) instead of piling up in a queue.
export class LatestSlot {
  constructor() {
    this.value = null;
    this.seq = 0; // increases on every put
    this.readSeq = 0; // last seq that somebody consumed
    this.dropped = 0;
    this.waiters = [];
  }

  put(value) {
    if (this.seq > this.readSeq) this.dropped++; // previous value was never read
    this.value = value;
    this.seq++;
    const waiters = this.waiters;
    this.waiters = [];
    for (const wake of waiters) wake();
  }

  // Read without waiting.
  peek() {
    return this.value;
  }

  // Wait until there is a value we have not consumed yet, then take the newest.
  async next() {
    while (this.seq === this.readSeq) {
      await new Promise((resolve) => this.waiters.push(resolve));
    }
    this.readSeq = this.seq;
    return this.value;
  }
}
