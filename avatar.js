// CYCLOPS avatar mode. Three kinds of model are supported:
//  - VRM (.vrm): full face, mouth and body via three-vrm + Kalidokit.
//  - Rigged GLB with a known skeleton: head, neck, spine and arms follow you (no mouth).
//  - Static GLB/GLTF with no skeleton: the whole model follows your head.
// Kalidokit (MIT) solves the landmarks; three-vrm (MIT) drives VRM avatars.
import { FilesetResolver, FaceLandmarker, PoseLandmarker } from './vendor/vision_bundle.mjs';
import * as THREE from './vendor/three/build/three.module.js';
import { GLTFLoader } from './vendor/three/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from './vendor/three-vrm.module.js';
import * as Kalidokit from './vendor/kalidokit.es.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), canvas = $('gl'), statusEl = $('status');
const startBtn = $('start'), fileInput = $('file');
const stage = $('stage'), bgMode = $('bgMode'), bgColor = $('bgColor');

// Background: a solid colour (the camera feed is hidden but still tracks you), or the camera image
function applyBg() {
  const solid = bgMode.value === 'color';
  video.style.visibility = solid ? 'hidden' : '';
  stage.style.background = solid ? bgColor.value : '#000';
}
bgMode.addEventListener('change', applyBg);
bgColor.addEventListener('input', applyBg);
applyBg();
function setStatus(msg) { statusEl.textContent = msg; }

// Renderer and scene
const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 50);
camera.position.set(0, 1.0, 4.2);
camera.lookAt(0, 0.9, 0);
scene.add(new THREE.AmbientLight(0xffffff, 0.9));
const key = new THREE.DirectionalLight(0xffffff, 1.2);
key.position.set(1, 1.5, 2);
scene.add(key);
const clock = new THREE.Clock();

// Avatar state
let vrm = null;                 // VRM avatar, if one is loaded
let rig = null;                 // { type: 'bones'|'rigid', bones, rest, root }
let faceLandmarker = null, poseLandmarker = null, stream = null, running = false;

// Kalidokit bone names -> bone names in the Spider-Man 2019 suit rig (Rigify-style)
const SUIT_BONES = {
  Neck: 'neck.x_013', Head: 'head.x_014', Spine: 'spine_01.x_010', Chest: 'spine_02.x_011',
  LeftUpperArm: 'arm_stretch.l_035', LeftLowerArm: 'forearm_stretch.l_036',
  RightUpperArm: 'arm_stretch.r_016', RightLowerArm: 'forearm_stretch.r_017',
};

function boneNode(name) {
  if (vrm) {
    const key = name.charAt(0).toLowerCase() + name.slice(1);   // "LeftUpperArm" -> "leftUpperArm"
    return vrm.humanoid?.getNormalizedBoneNode(key) ?? null;
  }
  if (rig?.type === 'bones') return rig.bones[name] ?? null;
  return null;
}

// Rotate a bone toward a Kalidokit rotation. For plain GLB bones, the rest pose is kept as the base.
function rigRotation(name, rot, dampener = 1, lerp = 0.3) {
  const node = boneNode(name);
  if (!node || !rot) return;
  const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot.x * dampener, rot.y * dampener, rot.z * dampener, 'XYZ'));
  const base = rig?.type === 'bones' && !vrm ? (rig.rest.get(node) ?? new THREE.Quaternion()) : new THREE.Quaternion();
  node.quaternion.slerp(base.clone().multiply(delta), lerp);
}

function setExpression(name, value) {
  vrm?.expressionManager?.setValue(name, Math.max(0, Math.min(1, value)));
}

function rigFace(f) {
  rigRotation('Neck', f.head, 0.7, 0.4);
  rigRotation('Head', f.head, 0.3, 0.4);
  // VRM only: blink and mouth shapes (Kalidokit eye openness: 1 = open; VRM blink: 1 = closed)
  setExpression('blinkLeft', 1 - (f.eye?.l ?? 1));
  setExpression('blinkRight', 1 - (f.eye?.r ?? 1));
  const m = f.mouth?.shape;
  if (m) {
    setExpression('aa', m.A ?? 0); setExpression('ee', m.E ?? 0); setExpression('ih', m.I ?? 0);
    setExpression('oh', m.O ?? 0); setExpression('ou', m.U ?? 0);
  }
}

function rigPose(p) {
  rigRotation('Spine', p.Spine, 0.45, 0.3);
  rigRotation('Chest', p.Spine, 0.25, 0.3);
  rigRotation('LeftUpperArm', p.LeftUpperArm, 1, 0.3);
  rigRotation('LeftLowerArm', p.LeftLowerArm, 1, 0.3);
  rigRotation('RightUpperArm', p.RightUpperArm, 1, 0.3);
  rigRotation('RightLowerArm', p.RightLowerArm, 1, 0.3);
  if (vrm) {
    rigRotation('Hips', p.Hips?.rotation, 0.7, 0.3);
  }
}

// Trackers
async function ensureTrackers() {
  if (faceLandmarker) return;
  setStatus('Loading trackers…');
  const fileset = await FilesetResolver.forVisionTasks('./vendor/wasm');
  faceLandmarker = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: './vendor/face_landmarker.task', delegate: 'GPU' },
    runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
  });
  try {
    poseLandmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: './vendor/pose_landmarker_lite.task', delegate: 'GPU' },
      runningMode: 'VIDEO', numPoses: 1,
    });
  } catch (err) {
    poseLandmarker = null;
    console.warn('Pose model not loaded; body will not move.', err);
  }
}

// Remove the current avatar from the scene
function clearAvatar() {
  if (vrm) { scene.remove(vrm.scene); VRMUtils.deepDispose(vrm.scene); vrm = null; }
  if (rig?.root) { scene.remove(rig.root); }
  rig = null;
}

// Scale a model to about 1.7 units tall and stand it on the floor, in front of the camera
function fitToStage(root) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const h = size.y || 1;
  const s = 1.7 / h;
  root.scale.setScalar(s);
  const b2 = new THREE.Box3().setFromObject(root);
  root.position.y -= b2.min.y;
  root.updateMatrixWorld(true);
}

// Load a .vrm, a rigged .glb, or a static .glb/.gltf
async function loadAvatar(file) {
  if (!file) return;
  if (!/\.(vrm|glb|gltf)$/i.test(file.name)) { setStatus('Upload a .vrm, .glb, or .gltf file.'); return; }
  setStatus('Loading model…');
  const url = URL.createObjectURL(file);
  try {
    if (/\.vrm$/i.test(file.name)) {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.loadAsync(url);
      const loaded = gltf.userData.vrm;
      if (!loaded) { setStatus('That file is not a VRM avatar.'); return; }
      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.removeUnnecessaryJoints(gltf.scene);
      if (loaded.meta?.metaVersion === '0') VRMUtils.rotateVRM0(loaded);
      clearAvatar();
      vrm = loaded;
      scene.add(vrm.scene);
      setStatus('VRM loaded. Start the camera.');
      return;
    }

    const gltf = await new GLTFLoader().loadAsync(url);
    const root = gltf.scene;
    root.traverse((o) => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
    // Find the skeleton bones we know how to drive
    const found = {};
    const rest = new Map();
    // The loader strips dots from node names (e.g. "neck.x_013" -> "neckx_013"), so compare sanitised names
    const clean = (n) => (n || '').replace(/[\[\].:\/\s]/g, '');
    root.traverse((o) => {
      for (const [kName, bName] of Object.entries(SUIT_BONES)) {
        if (!found[kName] && clean(o.name) === clean(bName)) { found[kName] = o; rest.set(o, o.quaternion.clone()); }
      }
    });
    clearAvatar();
    fitToStage(root);
    scene.add(root);
    if (Object.keys(found).length >= 4) {
      rig = { type: 'bones', bones: found, rest, root };
      setStatus(`Rigged model loaded (${Object.keys(found).length} bones). Start the camera: the head, spine and arms follow you. The mouth does not move on this model.`);
    } else {
      rig = { type: 'rigid', root };
      setStatus('Static model loaded: the whole model follows your head. It has no skeleton, so no body or mouth movement.');
    }
  } catch (err) {
    console.error(err);
    setStatus('Could not read that model.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Camera
async function startCamera() {
  startBtn.disabled = true;
  try {
    await ensureTrackers();
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    renderer.setSize(video.videoWidth, video.videoHeight, false);
    camera.aspect = video.videoWidth / video.videoHeight;
    camera.updateProjectionMatrix();
    running = true;
    startBtn.textContent = 'Camera on';
    setStatus(vrm || rig ? 'Running. Move your head to test.' : 'Running. Upload a model to see it.');
    requestAnimationFrame(loop);
  } catch (err) {
    setStatus(err.name === 'NotAllowedError' ? 'Camera permission denied.' : 'Could not start: ' + err.message);
    startBtn.disabled = false;
  }
}

function loop() {
  if (!running) return;
  const now = performance.now();
  if ((vrm || rig) && faceLandmarker && video.readyState >= 2) {
    const faceLm = faceLandmarker.detectForVideo(video, now).faceLandmarks?.[0];
    if (faceLm) {
      const f = Kalidokit.Face.solve(faceLm, { runtime: 'mediapipe', video });
      if (f) {
        if (rig?.type === 'rigid') {
          const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(f.head.x * 0.7, f.head.y * 0.7, f.head.z * 0.7, 'XYZ'));
          rig.root.quaternion.slerp(q, 0.4);
        } else {
          rigFace(f);
        }
      }
    }
    if (poseLandmarker && rig?.type !== 'rigid') {
      const poseRes = poseLandmarker.detectForVideo(video, now);
      const world = poseRes.worldLandmarks?.[0], img = poseRes.landmarks?.[0];
      if (world && img) {
        const p = Kalidokit.Pose.solve(world, img, { runtime: 'mediapipe', video });
        if (p) rigPose(p);
      }
    }
  }
  if (vrm) vrm.update(clock.getDelta());
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

startBtn.addEventListener('click', startCamera);
fileInput.addEventListener('change', (e) => loadAvatar(e.target.files[0]));
window.addEventListener('pagehide', () => { running = false; stream?.getTracks().forEach((t) => t.stop()); });
