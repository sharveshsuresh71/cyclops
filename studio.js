// CYCLOPS Studio: scenes, preview and program, transitions, mic mixer, hotkeys, recording.
// Runs on this device. No OBS needed.
import { FilesetResolver, FaceLandmarker } from './vendor/vision_bundle.mjs';
import * as THREE from './vendor/three/build/three.module.js';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const program = $("program"), pctx = program.getContext("2d");
const preview = $("preview"), vctx = preview.getContext("2d");
const camVideo = $("camVideo"), camCanvas = $("camCanvas"), cctx = camCanvas.getContext("2d");
const maskGl = $("maskGl"), screenVideo = $("screenVideo");
const MAX_MASK = 25 * 1024 * 1024, HEAD_UNITS = 15;
const FACE_FLIP = new THREE.Matrix4().makeScale(1, -1, -1);
const setStatus = (m) => { statusEl.textContent = m; };

// ---------- Virtual camera bridge (see bridge/) ----------
let vcWs = null, vcLast = 0, vcBusy = false;
$("vcBtn").onclick = () => {
  if (vcWs) { vcWs.close(); return; }
  try {
    vcWs = new WebSocket("ws://127.0.0.1:8765");
    vcWs.binaryType = "arraybuffer";
    vcWs.onopen = () => { $("vcBtn").textContent = "Stop virtual camera"; setStatus("Sending program to virtual camera."); };
    vcWs.onclose = () => { vcWs = null; $("vcBtn").textContent = "Send to virtual camera"; setStatus("Virtual camera stopped."); };
    vcWs.onerror = () => setStatus("Bridge not running. Start bridge/virtual_cam_bridge.py first.");
  } catch { setStatus("Could not connect to the bridge."); }
};
function sendVirtualCamera(now) {
  if (!vcWs || vcWs.readyState !== 1 || vcBusy || now - vcLast < 33) return;
  vcBusy = true; vcLast = now;
  program.toBlob(b => {
    if (b && vcWs && vcWs.readyState === 1) vcWs.send(b);
    vcBusy = false;
  }, "image/jpeg", 0.85);
}

// ---------- Scenes and layers ----------
// previewScene is the scene you edit and see in the Preview pane.
// liveScene is what the Program output (and recording) shows.
let uid = 1;
const scenes = [];
let previewScene = 0, liveScene = 0, selected = null;
const PRESETS = {
  full:   { x: 0, y: 0, w: 1, h: 1 },
  br:     { x: 0.72, y: 0.66, w: 0.26, h: 0.26 },
  bl:     { x: 0.02, y: 0.66, w: 0.26, h: 0.26 },
  tr:     { x: 0.72, y: 0.04, w: 0.26, h: 0.26 },
  tl:     { x: 0.02, y: 0.04, w: 0.26, h: 0.26 },
  center: { x: 0.3, y: 0.2, w: 0.4, h: 0.4 },
};

function newScene(name) {
  scenes.push({ name: name || `Scene ${scenes.length + 1}`, layers: [] });
  renderScenes();
}
function scene() { return scenes[previewScene]; }
function addLayer(type, extra = {}) {
  const layer = { id: uid++, type, name: extra.name || type, visible: true, preset: "br", source: null, text: extra.text || "", ...extra };
  scene().layers.push(layer);
  selected = layer.id;
  renderScenes();
  return layer;
}
function selectedLayer() { return scene()?.layers.find(l => l.id === selected) || null; }

function renderScenes() {
  const sl = $("sceneList"); sl.innerHTML = "";
  scenes.forEach((s, i) => {
    const row = el("div", "item" + (i === previewScene ? " active" : ""));
    const label = s.name + (i === liveScene ? "  (live)" : "");
    row.append(el("span", "name", label));
    const b = el("button", null, "Preview");
    b.onclick = () => { previewScene = i; selected = null; renderScenes(); };
    row.append(b); sl.append(row);
  });
  const srcl = $("sourceList"); srcl.innerHTML = "";
  (scene()?.layers || []).slice().reverse().forEach(l => {
    const row = el("div", "item" + (l.id === selected ? " active" : ""));
    const vis = el("button", null, l.visible ? "👁" : "—");
    vis.onclick = (e) => { e.stopPropagation(); l.visible = !l.visible; renderScenes(); };
    row.append(vis, el("span", "name", l.name));
    row.onclick = () => { selected = l.id; renderScenes(); };
    srcl.append(row);
  });
  renderProps();
}

function renderProps() {
  const p = $("props"); p.innerHTML = "";
  const l = selectedLayer();
  if (!l) { p.append(el("p", "tip", "Select a source to edit its position.")); return; }
  const sel = el("select");
  Object.keys(PRESETS).forEach(k => {
    const o = el("option", null, k); o.value = k; if (k === l.preset) o.selected = true; sel.append(o);
  });
  sel.onchange = () => { l.preset = sel.value; };
  const size = el("input"); size.type = "range"; size.min = "0.1"; size.max = "1"; size.step = "0.01"; size.value = String(l.sizeOverride ?? PRESETS[l.preset].w);
  size.oninput = () => { l.sizeOverride = Number(size.value); };
  const name = el("input"); name.type = "text"; name.value = l.name;
  name.onchange = () => { l.name = name.value || l.type; renderScenes(); };
  const del = el("button", null, "Remove source");
  del.onclick = () => { scene().layers = scene().layers.filter(x => x.id !== l.id); selected = null; renderScenes(); };
  p.append(
    labelled("Name", name), labelled("Position", sel), labelled("Size", size),
    labelled("Visible", (() => { const c = el("input"); c.type = "checkbox"; c.checked = l.visible; c.onchange = () => { l.visible = c.checked; renderScenes(); }; return c; })()),
    del
  );
  if (l.type === "text") {
    const t = el("input"); t.type = "text"; t.value = l.text;
    t.oninput = () => { l.text = t.value; };
    p.append(labelled("Text", t));
  }
}

function labelled(text, input) {
  const w = el("label", "row"); w.append(text, input); return w;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// ---------- Preview, program, and transitions ----------
const snap = document.createElement("canvas");
snap.width = program.width; snap.height = program.height;
const snapCtx = snap.getContext("2d");
let trans = null;   // { start, dur } while a fade is running

function take() {
  if (previewScene === liveScene) { setStatus("That scene is already live."); return; }
  const mode = $("transMode").value;
  const ms = Math.max(0, Number($("transMs").value) || 0);
  if (mode === "fade" && ms > 0) {
    snapCtx.drawImage(program, 0, 0);          // freeze the old program frame
    trans = { start: performance.now(), dur: ms };
  } else {
    trans = null;
  }
  liveScene = previewScene;
  renderScenes();
  setStatus(`Live: ${scenes[liveScene].name}`);
}
$("take").onclick = take;

// ---------- Mic mixer ----------
let audioCtx = null, micStream = null, micSrc = null, micGain = null, micAnalyser = null, micDest = null;
let micMuted = false;
const meterBuf = new Float32Array(512);

async function enableMic() {
  if (micStream) return;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    audioCtx = audioCtx || new AudioContext();
    micSrc = audioCtx.createMediaStreamSource(micStream);
    micGain = audioCtx.createGain();
    micAnalyser = audioCtx.createAnalyser(); micAnalyser.fftSize = 512;
    micDest = audioCtx.createMediaStreamDestination();      // recording gets its audio here
    micSrc.connect(micGain); micGain.connect(micAnalyser); micGain.connect(micDest);
    applyMicGain();
    $("micBtn").textContent = "Mic on"; $("micBtn").disabled = true;
    setStatus("Microphone on.");
  } catch (err) {
    setStatus(err.name === "NotAllowedError" ? "Microphone permission denied." : "Could not open the microphone.");
  }
}
function applyMicGain() {
  if (micGain) micGain.gain.value = micMuted ? 0 : Number($("micGain").value);
  $("micMute").textContent = micMuted ? "Unmute (M)" : "Mute (M)";
}
function toggleMute() {
  if (!micGain) { setStatus("Turn the microphone on first."); return; }
  micMuted = !micMuted;
  applyMicGain();
  setStatus(micMuted ? "Microphone muted." : "Microphone live.");
}
$("micBtn").onclick = enableMic;
$("micMute").onclick = toggleMute;
$("micGain").oninput = applyMicGain;
function updateMeter() {
  if (!micAnalyser) return;
  micAnalyser.getFloatTimeDomainData(meterBuf);
  let sum = 0;
  for (let i = 0; i < meterBuf.length; i++) sum += meterBuf[i] * meterBuf[i];
  const rms = Math.sqrt(sum / meterBuf.length);
  $("meterBar").style.width = Math.min(100, rms * 300) + "%";
}

// ---------- Hotkeys ----------
document.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Leave typing and button focus alone, so Enter on a button doesn't also take
  if (e.target.closest?.("input, select, textarea, button")) return;
  if (/^[1-9]$/.test(e.key)) {
    const i = Number(e.key) - 1;
    if (scenes[i]) { previewScene = i; selected = null; renderScenes(); }
  } else if (e.key === "Enter") {
    take();
  } else if (e.key === "m" || e.key === "M") {
    toggleMute();
  }
});

// ---------- Sources ----------
$("addScene").onclick = () => newScene();
$("addCam").onclick = () => { ensureCam(); addLayer("cam", { name: "Camera + mask", preset: "br" }); };
$("addScreen").onclick = () => startScreen();
$("addImage").onclick = () => $("imgFile").click();
$("addText").onclick = () => addLayer("text", { name: "Text", text: "CYCLOPS", preset: "bl" });
$("imgFile").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const head = new Uint8Array(await f.slice(0, 12).arrayBuffer());
  const png = head[0] === 0x89 && head[1] === 0x50;
  const webp = head[0] === 0x52 && head[8] === 0x57;
  if (!png && !webp) { setStatus("Upload a PNG or WebP image."); return; }
  if (f.size > 5 * 1024 * 1024) { setStatus("Image must be 5 MB or smaller."); return; }
  const bmp = await createImageBitmap(f);
  addLayer("image", { name: f.name.slice(0, 24), image: bmp, preset: "full" });
  e.target.value = "";
};

async function startScreen() {
  try {
    if (!screenVideo.srcObject) {
      screenVideo.srcObject = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      await screenVideo.play();
    }
    addLayer("screen", { name: "Screen share", preset: "full" });
  } catch {
    setStatus("Screen share was cancelled or blocked.");
  }
}

// ---------- Camera, mask, and tracking ----------
let landmarker = null, camStream = null, camRunning = false;
let renderer = null, mscene = null, mcam = null, anchor = null, fit = null;
let model = null, jawBone = null, jawBaseRot = 0, morphJaw = null, userFlip = 0, maskOn = true;

async function ensureCam() {
  if (camRunning) return;
  startCam();
}

async function startCam() {
  try {
    setStatus("Loading face tracker…");
    if (!landmarker) {
      const fs = await FilesetResolver.forVisionTasks("./vendor/wasm");
      landmarker = await FaceLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: "./vendor/face_landmarker.task", delegate: "GPU" },
        runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
      });
    }
    camStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    camVideo.srcObject = camStream;
    await camVideo.play();
    camCanvas.width = maskGl.width = camVideo.videoWidth;
    camCanvas.height = maskGl.height = camVideo.videoHeight;
    setupMaskRenderer();
    camRunning = true;
    $("startCam").textContent = "Camera on";
    $("recBtn").disabled = false;
    setStatus("Camera on. Add the Camera + mask source to show it.");
  } catch (err) {
    setStatus(err.name === "NotAllowedError" ? "Camera permission denied." : "Could not start camera: " + err.message);
  }
}
$("startCam").onclick = startCam;

function setupMaskRenderer() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ canvas: maskGl, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  mscene = new THREE.Scene();
  mcam = new THREE.PerspectiveCamera(42, camVideo.videoWidth / camVideo.videoHeight, 0.1, 1000);
  mcam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(camVideo.videoHeight / (2 * camVideo.videoWidth)));
  mcam.updateProjectionMatrix();
  mscene.add(new THREE.AmbientLight(0xffffff, 1.0));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0); sun.position.set(0.5, 1, 1); mscene.add(sun);
  anchor = new THREE.Group(); fit = new THREE.Group(); anchor.add(fit); anchor.visible = false; mscene.add(anchor);
  renderer.setSize(camVideo.videoWidth, camVideo.videoHeight, false);
}

$("maskFile").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (!/\.(glb|gltf)$/i.test(f.name) || f.size > MAX_MASK) { setStatus("Upload a .glb or .gltf file, 25 MB or smaller."); return; }
  const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
  if (!(head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) && head[0] !== 0x7b) {
    setStatus("That file is not a valid glTF model."); return;
  }
  const url = URL.createObjectURL(f);
  try {
    const g = await new GLTFLoader().loadAsync(url);
    installMask(g.scene);
  } catch { setStatus("Could not read that 3D model."); }
  finally { URL.revokeObjectURL(url); }
};

function installMask(root) {
  if (!fit) setupMaskRenderer();
  if (model) { fit.remove(model); model = null; }
  jawBone = null; morphJaw = null;
  let meshes = 0;
  root.traverse(o => {
    if (o.isMesh) {
      meshes++;
      o.material.side = THREE.DoubleSide;
      const d = o.morphTargetDictionary;
      if (d && !morphJaw) {
        const k = Object.keys(d).find(x => /jaw.?open/i.test(x)) ?? Object.keys(d).find(x => /jaw|mouth/i.test(x));
        if (k !== undefined) morphJaw = { mesh: o, index: d[k] };
      }
    }
    if (o.isBone && !jawBone && /jaw|mandible/i.test(o.name)) jawBone = o;
  });
  if (!meshes) { setStatus("No mesh found in that file."); return; }
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  root.position.sub(center);
  root.scale.setScalar(HEAD_UNITS / (Math.max(size.x, size.y, size.z) || 1));
  root.updateMatrixWorld(true);
  if (jawBone) jawBaseRot = jawBone.rotation.x;
  model = root; fit.add(root);
  applyFit();
  const jaw = morphJaw ? "jaw control found" : jawBone ? "jaw bone found" : "no jaw found";
  setStatus(`Mask loaded: ${meshes} mesh(es), ${jaw}.`);
}

function applyFit() {
  if (!fit) return;
  fit.scale.setScalar(Number($("maskScale").value));
  fit.position.set(0, Number($("maskOffY").value) * HEAD_UNITS, 0);
  fit.rotation.y = userFlip * Math.PI;
}
$("maskScale").oninput = applyFit;
$("maskOffY").oninput = applyFit;
$("flipMask").onclick = () => { userFlip ^= 1; applyFit(); };

// Update the camera source (mirrored frame plus mask) each frame
function updateCamera(now) {
  if (!camRunning || camVideo.readyState < 2) return;
  let hasFace = false;
  if (landmarker) {
    const res = landmarker.detectForVideo(camVideo, now);
    hasFace = res.faceLandmarks?.length > 0;
    const m = res.facialTransformationMatrixes?.[0]?.data;
    if (hasFace && m && anchor) {
      const pose = new THREE.Matrix4().fromArray(m).premultiply(FACE_FLIP);
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      pose.decompose(p, q, s);
      anchor.position.copy(p); anchor.quaternion.copy(q);
    }
    if (hasFace && model) {
      const jaw = res.faceBlendshapes?.[0]?.categories?.find(c => c.categoryName === "jawOpen")?.score ?? 0;
      if (morphJaw) morphJaw.mesh.morphTargetInfluences[morphJaw.index] = jaw;
      if (jawBone) jawBone.rotation.x = jawBaseRot - jaw * 0.35;
    }
    if (anchor) anchor.visible = hasFace && !!model && maskOn;
    if (renderer && mscene) renderer.render(mscene, mcam);
  }
  const w = camCanvas.width, h = camCanvas.height;
  cctx.save(); cctx.setTransform(-1, 0, 0, 1, w, 0);
  cctx.drawImage(camVideo, 0, 0, w, h);
  if (maskOn && renderer) cctx.drawImage(maskGl, 0, 0, w, h);
  cctx.restore();
}

// ---------- Drawing scenes ----------
function layerRect(l, srcW, srcH, W, H) {
  const base = l.sizeOverride ? { ...PRESETS[l.preset], w: l.sizeOverride, h: l.sizeOverride } : PRESETS[l.preset];
  const boxW = base.w * W, boxH = base.h * H;
  if (!srcW || !srcH) return { x: base.x * W, y: base.y * H, w: boxW, h: boxH };
  const s = Math.min(boxW / srcW, boxH / srcH);
  const w = srcW * s, h = srcH * s;
  return { x: base.x * W + (boxW - w) / 2, y: base.y * H + (boxH - h) / 2, w, h };
}

function drawScene(ctx, s, W, H) {
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  for (const l of s?.layers || []) {
    if (!l.visible) continue;
    if (l.type === "text") {
      const r = layerRect(l, 0, 0, W, H);
      ctx.fillStyle = "#fff"; ctx.font = `700 ${Math.round(H * 0.07)}px Figtree, sans-serif`;
      ctx.textBaseline = "top"; ctx.fillText(l.text, r.x, r.y);
      continue;
    }
    let src = null, sw = 0, sh = 0;
    if (l.type === "cam" && camRunning) { src = camCanvas; sw = camCanvas.width; sh = camCanvas.height; }
    else if (l.type === "screen" && screenVideo.readyState >= 2) { src = screenVideo; sw = screenVideo.videoWidth; sh = screenVideo.videoHeight; }
    else if (l.type === "image" && l.image) { src = l.image; sw = l.image.width; sh = l.image.height; }
    if (!src) continue;
    const r = layerRect(l, sw, sh, W, H);
    ctx.drawImage(src, r.x, r.y, r.w, r.h);
  }
}

function drawFrame(now) {
  drawScene(vctx, scenes[previewScene], preview.width, preview.height);
  drawScene(pctx, scenes[liveScene], program.width, program.height);
  if (trans) {
    const t = (now - trans.start) / trans.dur;
    if (t >= 1) trans = null;
    else {
      pctx.save(); pctx.globalAlpha = 1 - t;     // fade the frozen old frame out over the new scene
      pctx.drawImage(snap, 0, 0); pctx.restore();
    }
  }
}

function frame(now) {
  updateCamera(now);
  drawFrame(now);
  updateMeter();
  sendVirtualCamera(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- Recording (program video plus mic audio) ----------
let recorder = null, chunks = [];
$("recBtn").onclick = async () => {
  if (recorder) { recorder.stop(); return; }
  if (!micDest) await enableMic();            // ask for the mic now so the recording has sound
  const stream = program.captureStream(30);
  if (micDest) micDest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
  chunks = [];
  const withAudio = !!micDest && MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus");
  recorder = new MediaRecorder(stream, { mimeType: withAudio ? "video/webm;codecs=vp8,opus" : "video/webm;codecs=vp8" });
  recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
    const a = el("a"); a.href = url; a.download = `cyclops-${Date.now()}.webm`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    recorder = null;
    $("recBtn").textContent = "Record"; $("recBtn").className = "rec";
    setStatus("Recording saved to your Downloads.");
  };
  recorder.start(1000);
  $("recBtn").textContent = "Stop recording";
  setStatus(withAudio ? "Recording the program output with mic audio…" : "Recording the program output without mic audio (mic permission was not given).");
};

// Start with one scene, live and in preview
newScene("Main");
renderScenes();
