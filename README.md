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

## Character mode (LivLiv player)
Open http://localhost:8000/character.html
- Load a LivLiv character: a `.livliv` file, or a `model.json` folder with its images.
- Start face tracking to move the character with your face (MediaPipe, on this device). Press Calibrate to set your resting pose.
- Vendored from @livliv-dev/player 0.7.5 (Apache-2.0) in vendor/livliv/, licence and NOTICE included.
- The face model (about 8 MB) downloads from jsDelivr and Google storage the first time.

## Voice chat with Open-LLM-VTuber (phase 2)
1. Run the Open-LLM-VTuber server on this device (default port 12393) with your LLM and TTS keys in its config.
2. Open http://localhost:8000/character.html. The voice server status shows "connected".
3. Type a message. The reply appears in the chat and is spoken, with the character's mouth moving to the audio.
- Microphone input is not in this version yet.
