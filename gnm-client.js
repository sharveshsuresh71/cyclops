// GNM bridge client: receives face data from the local Python server (gnm-bridge/)
// over WebSocket. If the server is not running or data is stale, gnmFresh() returns
// false and the page falls back to MediaPipe + Kalidokit.
//
// Message format (JSON, one per frame):
//   { "type": "face", "t": <ms>,
//     "blendshapes": { "<openxr name>": 0..1, ... },   // 68 XR_ANDROID_face_tracking names
//     "pose": { "x": rad, "y": rad, "z": rad } }        // head rotation (XYZ Euler)
// Gaze comes from the EyesLook* blendshapes, so no separate gaze field is needed.

const URL_BRIDGE = 'ws://localhost:8766';
const STALE_MS = 250;

let socket = null;
let latest = null;      // last parsed message
let lastAt = 0;         // performance.now() when it arrived
let retryTimer = null;

function connect() {
  try {
    socket = new WebSocket(URL_BRIDGE);
    socket.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg && msg.type === 'face' && msg.blendshapes) {
          latest = msg;
          lastAt = performance.now();
        }
      } catch (_) { /* ignore malformed frames */ }
    };
    socket.onclose = () => scheduleRetry();
    socket.onerror = () => { try { socket.close(); } catch (_) {} };
  } catch (_) {
    scheduleRetry();
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, 2000);
}

export function gnmFresh() {
  return !!latest && performance.now() - lastAt < STALE_MS;
}

export function gnmData() {
  return gnmFresh() ? latest : null;
}

export function startGnmClient() {
  connect();
}
