const $ = (id) => document.getElementById(id);
let ws;
let recognition;
let listening = false;
let session = 0; // makes utterance ids unique when recognition restarts

function log(text) {
  const li = document.createElement('li');
  li.textContent = text;
  $('log').prepend(li);
  if ($('log').children.length > 100) $('log').lastChild.remove();
}
const send = (msg) => ws?.readyState === 1 && ws.send(JSON.stringify(msg));

function connect() {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(`ws://${location.host}/control`);
    ws.onopen = () => {
      lastArea = '';
      reportWindow();
      resolve();
    };
    ws.onerror = () => reject(new Error('Cannot reach the SwiftDesk server. Is "npm start" still running?'));
    ws.onclose = () => end('Server disconnected');
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.type === 'heard') {
        $('heard').textContent = m.text;
        $('heard').className = m.final ? 'final' : '';
      }
      if (m.type === 'latency') $('latency').firstChild.textContent = `${m.ms} ms `;
      if (m.type === 'log') log(m.text);
      if (m.type === 'finished') log({ done: 'Done. ', ask: 'Question: ', failed: 'Failed. ' }[m.status] + (m.say || ''));
      if (m.type === 'stats') $('stats').textContent = `Frames ${m.frames}, dropped ${m.dropped}, changed ${m.changed} | Model calls ${m.calls}, cancelled ${m.cancelled} | Tokens ${m.tokens}`;
    };
  });
}

// Tell the server where this window is, so its own updates are ignored
let lastArea = '';
function reportWindow() {
  const s = window.screen;
  const area = document.hidden
    ? null
    : { x: screenX / s.width, y: screenY / s.height, w: outerWidth / s.width, h: outerHeight / s.height };
  const text = JSON.stringify(area);
  if (text === lastArea) return;
  lastArea = text;
  send({ type: 'window', area });
}
setInterval(reportWindow, 500);

async function shareScreen() {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'monitor', cursor: 'never', frameRate: { max: 30 }, width: { max: 1920 }, height: { max: 1200 } },
    audio: false,
    monitorTypeSurfaces: 'include',
  });
  const track = stream.getVideoTracks()[0];
  // Coordinates only match the real screen when the whole screen is shared
  if (track.getSettings().displaySurface !== 'monitor') {
    track.stop();
    throw new Error('Please choose "Entire screen", not a tab or a window.');
  }
  track.onended = () => end('Screen sharing ended');
  // A worker reads the frames, because Chrome slows down pages that are hidden
  // behind other windows. The buffer of 1 means old frames are never queued.
  const { readable } = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 });
  const worker = new Worker('/screenWorker.js');
  worker.postMessage({ readable, url: `ws://${location.host}/screen` }, [readable]);
  return { track, worker };
}

function listen() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return log('Voice needs Google Chrome. You can still type.');
  recognition = new Recognition();
  recognition.lang = 'en-IN';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.onresult = (e) => {
    // Newest utterance only. Chrome may split its partial text into pieces.
    let text = '';
    let final = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript;
      final = e.results[i].isFinal;
    }
    send({ type: 'speech', id: `${session}-${e.resultIndex}`, text: text.trim(), final });
  };
  recognition.onerror = (e) => {
    if (e.error === 'not-allowed') {
      listening = false;
      log('Microphone is blocked. Allow it in Chrome, or type instead.');
    } else if (e.error !== 'no-speech' && e.error !== 'aborted') log(`Voice error: ${e.error}`);
  };
  // Chrome ends recognition after some silence, so start it again
  recognition.onend = () => {
    session++;
    if (listening) setTimeout(() => listening && recognition.start(), 200);
  };
  listening = true;
  recognition.start();
}

let share;
function setActive(on) {
  $('start').disabled = on;
  for (const id of ['stop', 'text', 'send']) $(id).disabled = !on;
}
function end(reason) {
  if (!share && !listening) return;
  listening = false;
  recognition?.stop();
  share?.track.stop();
  share?.worker.terminate();
  share = null;
  ws?.close();
  setActive(false);
  log(reason);
}

$('start').onclick = async () => {
  try {
    share = await shareScreen();
    await connect();
    setActive(true);
    listen();
    log('Ready');
  } catch (err) {
    share?.track.stop();
    share?.worker.terminate();
    share = null;
    log(err.name === 'NotAllowedError' ? 'Screen sharing was cancelled.' : err.message);
  }
};
// Ends everything: the task, listening and screen sharing.
// (Saying "stop" only cancels the task, so you can give the next one.)
$('stop').onclick = () => {
  send({ type: 'stop' });
  end('Stopped. Click the green button to start again.');
};
let typed = 0;
$('form').onsubmit = (e) => {
  e.preventDefault();
  const text = $('text').value.trim();
  if (!text) return;
  send({ type: 'speech', id: `typed-${typed++}`, text, final: true });
  $('text').value = '';
};

// Chrome can ignore the size we start it with. Keep this window small and at the
// right edge, because everything behind it is hidden from the agent.
if (outerWidth > 520) {
  const height = Math.min(720, screen.availHeight);
  resizeTo(420, height);
  moveTo(screen.availWidth - 420, 0);
}
