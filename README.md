# CYCLOPS — 3D face mask

Runs entirely in the browser. Video and masks never leave your device.

## Files
- index.html, app.js
- vendor/vision_bundle.mjs, vendor/wasm/   (MediaPipe runtime)
- vendor/three/                             (Three.js + GLTFLoader)
- vendor/face_landmarker.task               (MISSING: download it yourself)
  Get it from https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker
  and save it as vendor/face_landmarker.task

## Run
Camera needs localhost or HTTPS:
    python -m http.server 8000
Open http://localhost:8000

## Use
1. Start camera.
2. Upload a 3D mask (.glb or .gltf, max 25 MB). It is auto-centred and auto-scaled.
3. If it faces backward, click Flip front. Adjust Scale and Offset Y.
A jaw bone or a jawOpen morph target in the model makes the mouth move with your speech.

## CYCLOPS Studio (built-in)
Open http://localhost:8000/studio.html
- Scenes and sources: add a Camera + mask, Screen share, Image overlay, or Text source.
- Each source has a position preset (full, corners, or centre) and a size slider.
- Program output: 1280x720, 30 FPS. Record saves a WebM file to your Downloads.
- Mask: upload a .glb/.gltf in the 3D mask section.
- Untested. Virtual camera for Zoom/Teams still needs OBS Virtual Camera with the Program window.
