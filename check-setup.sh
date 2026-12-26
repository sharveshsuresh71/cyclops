#!/usr/bin/env bash
# CYCLOPS setup check (macOS / Linux). Run from the CYCLOPS folder.
ok=1
for f in index.html app.js vendor/vision_bundle.mjs vendor/wasm vendor/three/build/three.module.js vendor/face_landmarker.task; do
  if [ -e "$f" ]; then echo "[OK]      $f"; else echo "[MISSING] $f"; ok=0; fi
done
if [ $ok -eq 0 ]; then echo; echo "Fix MISSING items. face_landmarker.task comes from the link in README.md."; else echo; echo "All files present. Start with: python3 -m http.server 8000"; fi
