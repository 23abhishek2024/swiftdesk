// Hedged requests: model speed varies a lot (we measured 1 s to 5 s for the same
// request). If the first call has not answered after `afterMs`, send a second
// identical one and use whichever answers first. The slower one is cancelled.
// Cost: some extra calls. Gain: much shorter worst-case waits, same model.
export class HedgedModel {
  constructor(model, { afterMs = 1300, onHedge = () => {} } = {}) {
    this.model = model;
    this.name = model.name;
    this.afterMs = afterMs;
    this.onHedge = onHedge;
  }

  warmup() {
    return this.model.warmup();
  }

  async *stream(input, signal) {
    const lanes = [];
    const start = () => {
      const abort = new AbortController();
      const lane = { abort, chunks: this.model.stream(input, signal ? AbortSignal.any([signal, abort.signal]) : abort.signal) };
      lane.first = lane.chunks.next().then((result) => ({ lane, result }), (error) => ({ lane, error }));
      lanes.push(lane);
    };

    let timer;
    let winner = null;
    try {
      start();
      const late = new Promise((resolve) => (timer = setTimeout(() => resolve('late'), this.afterMs)));
      let answer = await Promise.race([lanes[0].first, late]);
      if (answer === 'late' && !signal?.aborted) {
        this.onHedge();
        start();
        answer = await Promise.race(lanes.map((l) => l.first));
        // If one of the two failed, the other can still save the call
        if (answer.error) answer = await lanes.find((l) => l !== answer.lane).first;
      }
      if (answer === 'late') answer = await lanes[0].first;
      if (answer.error) throw answer.error;

      winner = answer.lane;
      for (const lane of lanes) if (lane !== winner) lane.abort.abort();
      if (answer.result.done) return;
      yield answer.result.value;
      yield* winner.chunks;
    } finally {
      clearTimeout(timer);
      for (const lane of lanes) lane.abort.abort();
    }
  }
}
