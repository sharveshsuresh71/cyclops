# CYCLOPS virtual camera bridge

Sends the CYCLOPS Studio program output to a virtual camera so Zoom, Teams, and Discord can use it.

## One-time setup
1. Install OBS Studio (https://obsproject.com). You only need its virtual camera driver.
2. Open OBS once and click **Start Virtual Camera**, then **Stop Virtual Camera**. This registers the driver.
3. Install Python 3.10+ and run:
       pip install -r requirements.txt

## Each session
1. Start the bridge:  python virtual_cam_bridge.py
2. Serve CYCLOPS:      python -m http.server 8000   (from the CYCLOPS folder)
3. Open http://localhost:8000/studio.html, start the camera, and click **Send to virtual camera**.
4. In Zoom or Teams, pick **OBS Virtual Camera** as the camera.

## Notes
- The bridge only listens on 127.0.0.1. Frames never leave your computer.
- Windows and macOS are supported by pyvirtualcam with OBS. Linux needs v4l2loopback instead.
- Untested: this bridge was written without running it against a real OBS driver.
