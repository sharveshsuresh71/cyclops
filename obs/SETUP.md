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

## Animaze + CYCLOPS (added)
Animaze runs its own webcam tracking and avatars, and CYCLOPS runs its own mask. This scene shows both in one frame.
1. Start Animaze and its avatar. Start CYCLOPS in its own Chrome or Edge window and turn on the camera.
2. In OBS, scene "CYCLOPS - Animaze": open Properties on "Animaze Window" and choose the Animaze window. Then set "CYCLOPS Browser Window" to the CYCLOPS window.
3. The CYCLOPS page sits in the bottom-right corner over the Animaze avatar. Drag or resize it in the scene.
4. Use this scene for Virtual Camera, or in Animaze pick its Virtual Camera output.
Note: both apps use your webcam, so pick the same camera in each, or run one of them on a second camera.
