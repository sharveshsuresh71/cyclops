// CYCLOPS character mode: a LivLiv, VRM or PNGTuber character (player library, vendored in vendor/livliv/)
// that follows your face through the webcam. Camera images stay on this device.
import { Player } from './vendor/livliv/index.js';
import { startFaceTracking } from './vendor/livliv/tracking.js';

const $ = (id) => document.getElementById(id);
const canvas = $('character'), statusEl = $('status');
const fileInput = $('file'), trackBtn = $('track'), recalBtn = $('recal'), stage = $('stage');

const player = new Player(canvas, { idle: true, followPointer: 'canvas' });
let tracker = null;

function setStatus(msg) { statusEl.textContent = msg; }

function resizeCanvas() {
  const r = stage.getBoundingClientRect();
  canvas.style.width = r.width + 'px';
  canvas.style.height = r.height + 'px';
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

fileInput.addEventListener('change', async () => {
  const files = fileInput.files;
  if (!files || files.length === 0) return;
  setStatus('Loading character…');
  try {
    // A single .livliv file, or model.json plus its images (a folder chosen from disk)
    const picked = files.length === 1 && /\.livliv$/i.test(files[0].name) ? files[0] : files;
    await player.load(picked);
    trackBtn.disabled = false;
    setStatus('Character loaded. Start face tracking to move it with your face.');
  } catch (err) {
    console.error(err);
    setStatus('Could not load that character: ' + (err?.message ?? err));
  }
});

trackBtn.addEventListener('click', async () => {
  if (tracker) {
    tracker.stop();
    tracker = null;
    trackBtn.textContent = 'Start face tracking';
    recalBtn.disabled = true;
    setStatus('Tracking stopped. The character is back to its idle motion.');
    return;
  }
  trackBtn.disabled = true;
  setStatus('Starting camera and face model (first time downloads about 8 MB)…');
  try {
    tracker = await startFaceTracking(player, {
      remember: 'cyclops-character',
      onProgress: (step) => setStatus('Starting… ' + (typeof step === 'string' ? step : '')),
    });
    if (tracker.video) {
      tracker.video.className = 'cam';
      tracker.video.playsInline = true;
      stage.appendChild(tracker.video);
    }
    trackBtn.textContent = 'Stop face tracking';
    trackBtn.disabled = false;
    recalBtn.disabled = false;
    setStatus('Face tracking on. Face the camera and press Calibrate to set your resting pose.');
  } catch (err) {
    console.error(err);
    tracker = null;
    trackBtn.disabled = false;
    setStatus('Face tracking failed: ' + (err?.message ?? err) + '. Check that the camera is allowed.');
  }
});

recalBtn.addEventListener('click', () => { tracker?.calibrate(); setStatus('Calibrated.'); });

// ---- Phase 2: talk to Open-LLM-VTuber (text in, spoken reply out) ----
import { connectVtuber, playSpeech } from './vtuber-link.js';

const vtStatus = $('vt-status'), log = $('log'), chatForm = $('chatForm'), chatText = $('chatText'), sendBtn = $('send');
let currentAudio = null;

function addLine(who, text) {
  const p = document.createElement('p');
  if (who === 'me') p.className = 'me';
  p.textContent = (who === 'me' ? 'You: ' : '') + text;
  log.appendChild(p);
  log.scrollTop = log.scrollHeight;
}

const link = connectVtuber({
  onStatus: (s) => {
    vtStatus.textContent = 'Voice server: ' + s;
    sendBtn.disabled = s !== 'connected' && s !== 'ready';
  },
  onText: (text) => { if (text && text !== 'Thinking...') addLine('ai', text); },
  onSpeak: (msg) => {
    if (msg.display_text?.text) addLine('ai', msg.display_text.text);
    currentAudio?.pause();
    currentAudio = playSpeech(msg, { onMouth: (m) => { player.params.mouthOpen = m; } });
  },
  onError: (e) => setStatus(e),
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatText.value.trim();
  if (!text) return;
  if (link.sendText(text)) {
    addLine('me', text);
    chatText.value = '';
  }
});
