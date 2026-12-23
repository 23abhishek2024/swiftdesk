import { GoogleGenAI, ThinkingLevel, MediaResolution } from '@google/genai';
import { SYSTEM, userText } from './prompt.js';

export const isBusy = (err) => /\b503\b|UNAVAILABLE|overloaded/.test(err.message);

export class GeminiModel {
  constructor({ apiKey, model, mediaResolution = 'HIGH', extraPrompt = '', retries = 0 }) {
    if (!apiKey) throw new Error('GEMINI_API_KEY is missing. Copy .env.example to .env and add your key.');
    this.ai = new GoogleGenAI({ apiKey });
    this.name = model;
    this.system = extraPrompt ? `${SYSTEM}\n\n${extraPrompt}` : SYSTEM;
    this.retries = retries; // 0 in the benchmark, so a retry can never hide in the timings
    this.mediaResolution = MediaResolution[`MEDIA_RESOLUTION_${mediaResolution}`];
    if (!this.mediaResolution) throw new Error('MEDIA_RESOLUTION must be LOW, MEDIUM or HIGH');
  }

  // Opens the HTTPS connection early (for example when the user starts to
  // speak), so the real call does not pay for the handshake.
  async warmup() {
    await this.ai.models.get({ model: this.name });
  }

  // "503 busy" happens at peak times and usually clears quickly
  async open(request) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.ai.models.generateContentStream(request);
      } catch (err) {
        const aborted = request.config.abortSignal?.aborted;
        if (aborted || attempt >= this.retries || !isBusy(err)) throw err;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }

  async *stream(input, signal) {
    const res = await this.open({
      model: this.name,
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: input.frame.jpeg.toString('base64') } },
            { text: userText(input) },
          ],
        },
      ],
      config: {
        systemInstruction: this.system,
        thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        mediaResolution: this.mediaResolution,
        maxOutputTokens: 600,
        abortSignal: signal,
      },
    });
    let usage;
    for await (const chunk of res) {
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
      if (chunk.text) yield { text: chunk.text };
    }
    if (usage) {
      yield { usage: { input: usage.promptTokenCount ?? 0, output: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) } };
    }
  }
}
