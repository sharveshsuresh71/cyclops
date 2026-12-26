// CYCLOPS: 3D face mask. Runs entirely on this device.
import { FilesetResolver, FaceLandmarker, ImageSegmenter } from './vendor/vision_bundle.mjs';
import * as THREE from './vendor/three/build/three.module.js';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';

const $ = (id) => document.getElementById(id);
const video = $("video"), glCanvas = $("gl"), statusEl = $("status");
const startBtn = $("start"), fileInput = $("file"), flipBtn = $("flip"), maskBtn = $("mask"), layoutBtn = $("layout");
const scaleInput = $("scale"), offXInput = $("offX"), offYInput = $("offY"), menuBtn = $("menuBtn"), nav = $("nav");
const outPanel = $("outPanel"), outCanvas = $("out");
const bgCanvas = $("bg"), bgMode = $("bgMode"), bgColor = $("bgColor");
const bgCtx = bgCanvas.getContext("2d");
const personCv = document.createElement("canvas"), personCtx = personCv.getContext("2d");
const maskCv = document.createElement("canvas"), maskCtx = maskCv.getContext("2d");

// Menu
menuBtn.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuBtn.setAttribute("aria-expanded", String(open));
});

const MAX_BYTES = 25 * 1024 * 1024;
const HEAD_UNITS = 15;
const FACE_MATRIX_FLIP = new THREE.Matrix4().makeScale(1, -1, -1);

// Three.js scene
const renderer = new THREE.WebGLRenderer({ canvas: glCanvas, alpha: true, antialias: true, premultipliedAlpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, 4 / 3, 0.1, 1000);
scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(0.5, 1, 1);
scene.add(sun);

const anchor = new THREE.Group();
const fit = new THREE.Group();
anchor.add(fit);
anchor.visible = false;
scene.add(anchor);

// Inset: masked (or raw) camera frame, used in the streamer layout
const insetCv = document.createElement("canvas");
const ictx = insetCv.getContext("2d");

// Screen-share composite
let screenStream = null, screenVideo = null, compositeCtx = null;

let landmarker = null, segmenter = null, segFailed = false, stream = null, running = false;
let model = null, jawBone = null, jawBaseRot = 0, morphJaw = null;
let userFlip = 0, maskOn = true, frameCount = 0;
let maskDims = null;                              // mask size in scene units, before fit scale
const smooth = { x: 0, y: 0, s: 1 };
let poseReady = false;

function setStatus(msg) { statusEl.textContent = msg; }

async function ensureLandmarker() {
  if (landmarker) return;
  setStatus("Loading face tracker…");
  const fileset = await FilesetResolver.forVisionTasks("./vendor/wasm");
  landmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: "./vendor/face_landmarker.task", delegate: "GPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
}

async function ensureSegmenter() {
  if (segmenter || segFailed) return;
  try {
    const fileset = await FilesetResolver.forVisionTasks("./vendor/wasm");
    segmenter = await ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: "./vendor/selfie_segmenter.tflite", delegate: "GPU" },
      runningMode: "VIDEO",
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
  } catch (err) {
    segFailed = true;
    console.warn("Background model not loaded:", err);
  }
}

// Background switch: camera or solid colour behind you
bgMode.addEventListener("change", async () => {
  if (bgMode.value === "color") {
    await ensureSegmenter();
    if (segFailed) { bgMode.value = "camera"; setStatus("Put selfie_segmenter.tflite in vendor/ to use a solid background."); return; }
  }
  applyBgMode();
});


function applyBgMode() {
  const color = bgMode.value === "color";
  video.style.opacity = color ? "0" : "";
  bgCanvas.style.display = color ? "" : "none";
}

async function startCamera() {
  startBtn.disabled = true;
  try {
    await ensureLandmarker();
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    glCanvas.width = video.videoWidth;
    glCanvas.height = video.videoHeight;
    insetCv.width = video.videoWidth;
    insetCv.height = video.videoHeight;
    bgCanvas.width = video.videoWidth;
    bgCanvas.height = video.videoHeight;
    personCv.width = video.videoWidth;
    personCv.height = video.videoHeight;
    applyBgMode();
    renderer.setSize(video.videoWidth, video.videoHeight, false);
    camera.aspect = video.videoWidth / video.videoHeight;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(video.videoHeight / (2 * video.videoWidth)));
    camera.updateProjectionMatrix();
    running = true;
    startBtn.textContent = "Camera on";
    setStatus(model ? "Running. Mask is on." : "Running. Upload a 3D mask file.");
    requestAnimationFrame(loop);
  } catch (err) {
    setStatus(err.name === "NotAllowedError" ? "Camera permission denied." : "Could not start: " + err.message);
    startBtn.disabled = false;
  }
}

function stop() {
  running = false;
  stream?.getTracks().forEach(t => t.stop());
  screenStream?.getTracks().forEach(t => t.stop());
  stream = null; screenStream = null;
}

// Mask on/off: when off, the raw camera shows and the 3D mask is hidden
maskBtn.addEventListener("click", () => {
  maskOn = !maskOn;
  maskBtn.textContent = maskOn ? "Mask: On" : "Mask: Off";
  maskBtn.setAttribute("aria-pressed", String(maskOn));
  glCanvas.style.display = maskOn ? "" : "none";
});

// Streamer layout: share your screen; the masked face goes in the corner
layoutBtn.addEventListener("click", async () => {
  if (screenStream) { stopLayout(); return; }
  if (!running) { setStatus("Start the camera first."); return; }
  try {
    screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
  } catch {
    setStatus("Screen share was cancelled or blocked.");
    return;
  }
  screenVideo = document.createElement("video");
  screenVideo.muted = true; screenVideo.playsInline = true;
  screenVideo.srcObject = screenStream;
  await screenVideo.play();
  const s = screenStream.getVideoTracks()[0].getSettings();
  outCanvas.width = s.width || 1280;
  outCanvas.height = s.height || 720;
  compositeCtx = outCanvas.getContext("2d");
  outPanel.hidden = false;
  layoutBtn.textContent = "Stop streamer layout";
  screenStream.getVideoTracks()[0].addEventListener("ended", stopLayout);
  setStatus("Streamer layout on. The output panel below is your combined view.");
});

function stopLayout() {
  screenStream?.getTracks().forEach(t => t.stop());
  screenStream = null; screenVideo = null; compositeCtx = null;
  outPanel.hidden = true;
  layoutBtn.textContent = "Streamer layout";
}

// Load a 3D mask (.glb or .gltf)
async function loadMask(file) {
  if (!file) return;
  if (!/\.(glb|gltf)$/i.test(file.name)) { setStatus("Upload a 3D .glb or .gltf file."); return; }
  if (file.size > MAX_BYTES) { setStatus("3D file must be 25 MB or smaller."); return; }
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isGlb = head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46;
  const isJson = head[0] === 0x7b;
  if (!isGlb && !isJson) { setStatus("That file is not a valid glTF model."); return; }

  setStatus("Loading 3D mask…");
  const url = URL.createObjectURL(file);
  try {
    const gltf = await new GLTFLoader().loadAsync(url);
    installModel(gltf.scene);
  } catch {
    setStatus("Could not read that 3D model.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function installModel(root) {
  if (model) { fit.remove(model); disposeTree(model); model = null; }
  jawBone = null; morphJaw = null;

  let meshCount = 0;
  root.traverse(o => {
    if (o.isMesh) {
      meshCount++;
      o.material.side = THREE.DoubleSide;
      const dict = o.morphTargetDictionary;
      if (dict && !morphJaw) {
        const key = Object.keys(dict).find(k => /jaw.?open/i.test(k)) ?? Object.keys(dict).find(k => /jaw|mouth/i.test(k));
        if (key !== undefined) morphJaw = { mesh: o, index: dict[key] };
      }
    }
    if (o.isBone && !jawBone && /jaw|mandible/i.test(o.name)) jawBone = o;
  });
  if (!meshCount) { setStatus("No mesh found in that file."); return; }

  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  root.position.sub(center);
  root.scale.setScalar(HEAD_UNITS / maxDim);
  root.updateMatrixWorld(true);
  maskDims = size.clone().multiplyScalar(HEAD_UNITS / maxDim);   // size after normalising to HEAD_UNITS
  if (jawBone) jawBaseRot = jawBone.rotation.x;

  model = root;
  fit.add(root);
  applyManual();

  const jawInfo = morphJaw ? "jaw control found" : jawBone ? "jaw bone found" : "no jaw found, so the mouth stays still";
  setStatus(`Mask loaded: ${meshCount} mesh(es), ${jawInfo}. Use “Flip front” if it faces backward.`);
}

function disposeTree(obj) {
  obj.traverse(o => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    mats.forEach(m => { m?.map?.dispose(); m?.dispose(); });
  });
}

function applyManual() {
  fit.scale.setScalar(Number(scaleInput.value));
  fit.position.set(Number(offXInput.value) * HEAD_UNITS, Number(offYInput.value) * HEAD_UNITS, 0);
  fit.rotation.y = userFlip * Math.PI;
}

flipBtn.addEventListener("click", () => { userFlip ^= 1; applyManual(); });
scaleInput.addEventListener("input", applyManual);
offYInput.addEventListener("input", applyManual);
offXInput.addEventListener("input", applyManual);

// Draw the mirrored camera frame plus the mask into the inset canvas
function drawInset() {
  const w = insetCv.width, h = insetCv.height;
  ictx.save();
  ictx.setTransform(-1, 0, 0, 1, w, 0);
  ictx.drawImage(video, 0, 0, w, h);
  if (maskOn) ictx.drawImage(glCanvas, 0, 0, w, h);
  ictx.restore();
}

// Solid colour background: draw the person (from the segmentation mask) over a flat colour
function drawColorBackground() {
  const res = segmenter.segmentForVideo(video, performance.now());
  const conf = res.confidenceMasks?.[res.confidenceMasks.length > 1 ? 1 : 0];
  if (!conf) return;
  const mw = conf.width, mh = conf.height;
  const data = conf.getAsFloat32Array();
  if (maskCv.width !== mw || maskCv.height !== mh) { maskCv.width = mw; maskCv.height = mh; }
  const img = maskCtx.createImageData(mw, mh);
  for (let i = 0; i < data.length; i++) {
    img.data[i * 4] = 255; img.data[i * 4 + 1] = 255; img.data[i * 4 + 2] = 255;
    img.data[i * 4 + 3] = Math.round(data[i] * 255);
  }
  maskCtx.putImageData(img, 0, 0);
  const W = bgCanvas.width, H = bgCanvas.height;
  personCtx.globalCompositeOperation = "source-over";
  personCtx.drawImage(video, 0, 0, W, H);
  personCtx.globalCompositeOperation = "destination-in";
  personCtx.imageSmoothingEnabled = true;
  personCtx.filter = "blur(2px)";                  // soften the edge so it blends
  personCtx.drawImage(maskCv, 0, 0, W, H);
  personCtx.filter = "none";
  personCtx.globalCompositeOperation = "source-over";
  bgCtx.fillStyle = bgColor.value;
  bgCtx.fillRect(0, 0, W, H);
  bgCtx.drawImage(personCv, 0, 0, W, H);
}

// Streamer layout: screen full size, masked camera in the bottom-right corner
function drawComposite() {
  if (!compositeCtx || !screenVideo || screenVideo.readyState < 2) return;
  const W = outCanvas.width, H = outCanvas.height;
  compositeCtx.drawImage(screenVideo, 0, 0, W, H);
  const iw = Math.round(W * 0.26), ih = Math.round(iw * (insetCv.height / insetCv.width));
  const margin = Math.round(W * 0.02);
  const x = W - iw - margin, y = H - ih - margin, r = Math.round(iw * 0.08);
  compositeCtx.save();
  compositeCtx.beginPath();
  compositeCtx.roundRect(x, y, iw, ih, r);
  compositeCtx.clip();
  compositeCtx.drawImage(insetCv, x, y, iw, ih);
  compositeCtx.restore();
  compositeCtx.lineWidth = Math.max(2, W * 0.003);
  compositeCtx.strokeStyle = "rgba(143,102,255,0.8)";
  compositeCtx.beginPath();
  compositeCtx.roundRect(x, y, iw, ih, r);
  compositeCtx.stroke();
}

// Each frame: head pose from MediaPipe, jaw from blendshapes, then render
function loop() {
  if (!running) return;
  if (video.readyState >= 2 && landmarker) {
    const res = landmarker.detectForVideo(video, performance.now());
    const hasFace = res.faceLandmarks?.length > 0;
    const m = res.facialTransformationMatrixes?.[0]?.data;

    if (hasFace) {
      // Place the mask from landmarks: screen position and size come from the face,
      // so it can't end up behind the camera or far off-screen.
      const lm = res.faceLandmarks[0];
      const D = 40;                                    // distance of the mask from the camera
      const halfH = D * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const halfW = halfH * camera.aspect;
      const unitsPerPx = (2 * halfH) / video.videoHeight;
      // Face height (forehead to chin) and full face width, from all landmarks
      const vw = video.videoWidth, vh = video.videoHeight;
      const faceHpx = Math.hypot((lm[152].x - lm[10].x) * vw, (lm[152].y - lm[10].y) * vh);
      let minX = 1, maxX = 0;
      for (const p of lm) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; }
      const faceWpx = (maxX - minX) * vw;
      const faceHUnits = faceHpx * unitsPerPx;
      const faceWUnits = faceWpx * unitsPerPx;
      const cx = (lm[10].x + lm[152].x) / 2, cy = (lm[10].y + lm[152].y) / 2;   // head centre
      const tx = (cx * 2 - 1) * halfW, ty = (1 - cy * 2) * halfH;
      // Fit the mask's height to the face height with a 12% margin, so it covers the whole face
      const ts = maskDims && maskDims.y > 0
        ? Math.max(0.01, (faceHUnits * 1.12) / maskDims.y)
        : Math.max(0.01, (faceWUnits * 1.25) / (0.75 * HEAD_UNITS));
      if (!poseReady) { smooth.x = tx; smooth.y = ty; smooth.s = ts; poseReady = true; }
      const k = 0.4;                                  // smoothing: lower = steadier, higher = faster
      smooth.x += (tx - smooth.x) * k; smooth.y += (ty - smooth.y) * k; smooth.s += (ts - smooth.s) * k;
      anchor.position.set(smooth.x, smooth.y, -D);
      anchor.scale.setScalar(smooth.s);
      if (m) {
        const pose = new THREE.Matrix4().fromArray(m).premultiply(FACE_MATRIX_FLIP);
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
        pose.decompose(p, q, sc);
        anchor.quaternion.copy(q);                     // head tilt only; position comes from landmarks
      }
    }
    anchor.visible = hasFace && !!model && maskOn;
    if (!hasFace) poseReady = false;

    // Debug readout (every 15 frames): shows face detection and mask placement
    frameCount = (frameCount + 1) % 15;
    if (frameCount === 0 && model) {
      const z = anchor.position.z.toFixed(1);
      setStatus(`Face: ${hasFace ? "yes" : "NO"} | matrix: ${m ? "yes" : "no"} | mask z: ${z} | scale: ${anchor.scale.x.toFixed(2)} | visible: ${anchor.visible} | scale: ${fit.scale.x.toFixed(2)}`);
    }

    if (hasFace && model) {
      const jaw = res.faceBlendshapes?.[0]?.categories?.find(c => c.categoryName === "jawOpen")?.score ?? 0;
      if (morphJaw) morphJaw.mesh.morphTargetInfluences[morphJaw.index] = jaw;
      if (jawBone) jawBone.rotation.x = jawBaseRot - jaw * 0.35;
    }
    renderer.render(scene, camera);
    if (bgMode.value === "color" && segmenter) drawColorBackground();
    drawInset();
    drawComposite();
  }
  requestAnimationFrame(loop);
}

startBtn.addEventListener("click", startCamera);
fileInput.addEventListener("change", e => loadMask(e.target.files[0]));
window.addEventListener("pagehide", stop);
