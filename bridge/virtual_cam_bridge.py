"""CYCLOPS virtual camera bridge.

Receives JPEG frames from CYCLOPS Studio over a local WebSocket and sends them to
a virtual camera (OBS Virtual Camera) using pyvirtualcam. Zoom, Teams, and Discord
then see "OBS Virtual Camera" as a normal webcam.

Run:  python virtual_cam_bridge.py
Then open studio.html and click "Send to virtual camera".
"""
import asyncio
import os
import cv2
import numpy as np
import pyvirtualcam
import websockets

HOST, PORT = "127.0.0.1", 8765   # local only; nothing leaves this computer
# Which virtual camera driver to use. Leave unset to try OBS first, or set:
#   CYCLOPS_VCAM_BACKEND=unitycapture   Windows, no OBS needed (install Unity Capture)
#   CYCLOPS_VCAM_BACKEND=obs            Windows/macOS, needs OBS Virtual Camera
#   CYCLOPS_VCAM_BACKEND=v4l2loopback   Linux, needs v4l2loopback
BACKEND = os.environ.get("CYCLOPS_VCAM_BACKEND") or None
W, H, FPS = 1280, 720, 30


async def handle(ws):
    print("CYCLOPS Studio connected")
    try:
        with pyvirtualcam.Camera(width=W, height=H, fps=FPS, fmt=pyvirtualcam.PixelFormat.RGB, backend=BACKEND) as cam:
            print(f"Virtual camera ready: {cam.device}")
            async for msg in ws:
                if not isinstance(msg, (bytes, bytearray)):
                    continue
                img = cv2.imdecode(np.frombuffer(msg, np.uint8), cv2.IMREAD_COLOR)
                if img is None:
                    continue
                if img.shape[1] != W or img.shape[0] != H:
                    img = cv2.resize(img, (W, H))
                cam.send(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
                cam.sleep_until_next_frame()
    except Exception as e:
        print(f"Stopped: {e}")
        print("Make sure OBS Studio is installed, then start OBS once and click Start Virtual Camera.")
    finally:
        print("CYCLOPS Studio disconnected")


async def main():
    async with websockets.serve(handle, HOST, PORT, max_size=8 * 1024 * 1024):
        print(f"Bridge listening on ws://{HOST}:{PORT}")
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
