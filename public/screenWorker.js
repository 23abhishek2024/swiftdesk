// Turns the live screen video into small JPEGs and streams them to the server.
const MAX_WIDTH = 1280;

onmessage = async ({ data: { readable, url } }) => {
  const ws = new WebSocket(url);
  await new Promise((resolve) => (ws.onopen = resolve));
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d', { alpha: false });
  const reader = readable.getReader();
  while (true) {
    const { value: frame, done } = await reader.read();
    if (done || ws.readyState !== 1) {
      frame?.close();
      break;
    }
    const scale = Math.min(1, MAX_WIDTH / frame.displayWidth);
    const w = Math.round(frame.displayWidth * scale);
    const h = Math.round(frame.displayHeight * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(frame, 0, 0, w, h);
    frame.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
    if (ws.bufferedAmount < 500000) ws.send(await blob.arrayBuffer());
  }
};
