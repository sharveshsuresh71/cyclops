# CYCLOPS OBS setup (Windows)

This scene collection is a starting point. OBS scene files are not fully documented, so check it after import.

## Import
1. Open OBS, then Scene Collection > Import, and pick CYCLOPS-Scenes.json. Name it CYCLOPS.
2. For each Window Capture source (CYCLOPS Browser Window, CYCLOPS Live Output), open Properties and choose the Chrome or Edge window showing CYCLOPS.
3. For Gameplay Screen, pick the monitor your game runs on.

## Scenes
- Mask Cam: the CYCLOPS page, full frame. Use this for face-cam-only streaming.
- Streamer: gameplay full screen with the masked face in the bottom-right corner. Turn on Streamer layout in CYCLOPS first.
- Gameplay Only: screen only.

## Virtual camera (Zoom, Teams, Discord)
1. OBS > Settings > Video: set 1280x720 at 30 FPS.
2. Scene: Mask Cam. Click Start Virtual Camera.
3. In Zoom or Teams, pick OBS Virtual Camera.

## Notes
- Video stays on your computer. OBS and CYCLOPS run locally.
- Keep CYCLOPS in its own browser window, not a tab you switch away from. A minimised window can stop updating.
