import { existsSync } from 'node:fs';

export function loadConfig() {
  if (existsSync('.env')) process.loadEnvFile('.env');
  return {
    apiKey: process.env.GEMINI_API_KEY,
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    mediaResolution: (process.env.MEDIA_RESOLUTION || 'LOW').toUpperCase(),
    port: Number(process.env.PORT || 4100),
    hedgeAfterMs: Number(process.env.HEDGE_AFTER_MS || 1300),
    rpm: Number(process.env.RPM || 15),
  };
}
