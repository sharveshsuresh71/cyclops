// CYCLOPS <-> Open-LLM-VTuber link (phase 2, text + spoken replies).
// Talks to the OLV server's /client-ws endpoint. Messages used:
//   out: { type: "text-input", text }                     user message
//   in:  { type: "full-text", text }                      status / reply text
//   in:  { type: "audio", audio: <base64 WAV>, volumes, slice_length, display_text }
// Run the OLV server on this device first (default ws://localhost:12393/client-ws).

export function connectVtuber({ url = 'ws://localhost:12393/client-ws', onStatus, onText, onSpeak, onError } = {}) {
  let ws = null;
  let closedByUser = false;
  let retry = 0;

  function open() {
    ws = new WebSocket(url);
    ws.onopen = () => { retry = 0; onStatus?.('connected'); };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'full-text') onText?.(msg.text, 'status');
      else if (msg.type === 'audio') onSpeak?.(msg);
      else if (msg.type === 'control' && msg.text === 'start-mic') onStatus?.('ready');
    };
    ws.onerror = () => onError?.('Connection error. Is the Open-LLM-VTuber server running?');
    ws.onclose = () => {
      ws = null;
      if (closedByUser) return onStatus?.('disconnected');
      onStatus?.('reconnecting');
      const wait = Math.min(15000, 1000 * 2 ** retry++);
      setTimeout(() => { if (!closedByUser) open(); }, wait);
    };
  }

  open();

  return {
    sendText(text) {
      if (!ws || ws.readyState !== WebSocket.OPEN) { onError?.('Not connected to the voice server.'); return false; }
      ws.send(JSON.stringify({ type: 'text-input', text }));
      return true;
    },
    interrupt() {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'interrupt-signal' }));
    },
    close() { closedByUser = true; ws?.close(); },
  };
}

// Plays one "audio" message and reports the mouth openness each frame (0..1), read from the OLV volume slices.
export function playSpeech(msg, { onMouth, onEnd } = {}) {
  if (!msg.audio) { onEnd?.(); return null; }
  const bytes = Uint8Array.from(atob(msg.audio), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  const el = new Audio(url);
  const slice = (msg.slice_length || 20) / 1000;
  const vols = msg.volumes || [];
  let raf = 0;
  const tick = () => {
    const i = Math.min(vols.length - 1, Math.floor(el.currentTime / slice));
    const v = vols[i] ?? 0;
    onMouth?.(Math.max(0, Math.min(1, v * 3)));   // scale is tunable; OLV volumes are small
    raf = requestAnimationFrame(tick);
  };
  el.onplay = () => { raf = requestAnimationFrame(tick); };
  const finish = () => { cancelAnimationFrame(raf); onMouth?.(0); URL.revokeObjectURL(url); onEnd?.(); };
  el.onended = finish;
  el.onerror = finish;
  el.play().catch(finish);
  return el;
}
