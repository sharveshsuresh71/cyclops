"""
GNM bridge: runs Google's GNM Prediction on your webcam and streams the
68 OpenXR face weights + head rotation to the CYCLOPS avatar page.

API used (verified from github.com/google/GNM, prediction/examples/run_gmr_on_image.py
and shape/conversion/openxr/openxr_conversion.py):
  LandmarkModel.from_remote / IterativeDetector / GMRModel.from_remote
  OpenXRConversion.from_remote / pca_to_openxr / output_expression_names

Setup on your PC (Python 3.12+; models download from Hugging Face on first run):
    git clone https://github.com/google/GNM.git
    cd GNM && pip install -e ".[predict,jax]"
    pip install websockets opencv-python
    python /path/to/cyclops/gnm-bridge/server.py

NOT YET RUN: the sandbox that wrote this cannot reach Hugging Face or a webcam.
The calls match the repo source; run it once and send me the first traceback if any.
"""
import asyncio
import json
import math
import sys
import time

import cv2
import numpy as np
import websockets

from gnm.prediction.models import catalog
from gnm.prediction.predictors import gmr
from gnm.prediction.predictors import landmarks
from gnm.prediction.predictors.core import camera
from gnm.prediction.predictors.detectors import iterative_detector
from gnm.shape import gnm_numpy
from gnm.shape.conversion.openxr import openxr_conversion

HOST = "localhost"
PORT = 8766
LANDMARK_PRESET = catalog.LandmarkModelPreset.VIT_LARGE
GMR_PRESET = catalog.GMRModelPreset.VIT_LARGE
VERSION = gnm_numpy.GNMMajorVersion.V4
VARIANT = gnm_numpy.GNMVariant.HEAD


class Predictor:
    def __init__(self):
        print("Loading GNM models (first run downloads from Hugging Face)...")
        self.landmark_model = landmarks.LandmarkModel.from_remote(
            version=VERSION, variant=VARIANT, preset=LANDMARK_PRESET)
        self.detector = iterative_detector.IterativeDetector(model=self.landmark_model)
        self.gmr_model = gmr.GMRModel.from_remote(
            version=VERSION, variant=VARIANT, preset=GMR_PRESET,
            signature="inference_with_camera_to_image")
        self.gnm = gnm_numpy.GNM.from_remote(version=VERSION, variant=VARIANT)
        self.converter = openxr_conversion.OpenXRConversion.from_remote(version=VERSION)
        self.names = list(self.converter.output_expression_names)
        joints = list(self.gnm.joint_names)
        self.left_eye = joints.index("left_eye")
        self.right_eye = joints.index("right_eye")
        # Head joint name is not confirmed in the source; find it or report the real list.
        self.head = next((i for i, n in enumerate(joints) if n == "head"), None)
        if self.head is None:
            print("No joint named 'head'. Available joints:", joints)
        print(f"Ready: {len(self.names)} OpenXR channels.")

    def predict(self, bgr):
        """Return {"blendshapes": {name: 0..1}, "pose": {"x","y","z"} radians} or None."""
        image = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        h, w = image.shape[:2]
        boxes = self.detector.predict_from_image(image)
        if not boxes:
            return None
        roi = self.gmr_model.roi_from_box(boxes[0])
        intrinsics = camera.PinholeIntrinsics.from_image_sizes([(w, h)])
        pred = self.gmr_model.predict_from_rois(
            [image], [roi], camera_to_image=intrinsics.crop([roi]))
        rot = pred.rotations[0]                                  # (J, 3) axis-angle
        openxr = self.converter.pca_to_openxr(
            pred.expression[0],
            left_eye_rotation=rot[self.left_eye],
            right_eye_rotation=rot[self.right_eye],
        )
        blendshapes = {n: float(np.clip(v, 0.0, 1.0)) for n, v in zip(self.names, openxr)}
        pose = {"x": 0.0, "y": 0.0, "z": 0.0}
        if self.head is not None:
            pose = rotvec_to_euler(rot[self.head])
        return {"blendshapes": blendshapes, "pose": pose}


def rotvec_to_euler(rv):
    """Axis-angle -> XYZ Euler (radians), the order the browser expects."""
    R, _ = cv2.Rodrigues(np.asarray(rv, dtype=np.float64))
    sy = math.sqrt(R[0, 0] ** 2 + R[1, 0] ** 2)
    if sy > 1e-6:
        x = math.atan2(R[2, 1], R[2, 2]); y = math.atan2(-R[2, 0], sy); z = math.atan2(R[1, 0], R[0, 0])
    else:
        x = math.atan2(-R[1, 2], R[1, 1]); y = math.atan2(-R[2, 0], sy); z = 0.0
    return {"x": float(x), "y": float(y), "z": float(z)}


async def stream(websocket, predictor):
    cap = cv2.VideoCapture(0)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                await asyncio.sleep(0.01)
                continue
            result = await asyncio.to_thread(predictor.predict, frame)
            if result:
                await websocket.send(json.dumps({"type": "face", "t": int(time.time() * 1000), **result}))
    except websockets.ConnectionClosed:
        pass
    finally:
        cap.release()


async def main():
    predictor = Predictor()
    async def handler(ws):
        await stream(ws, predictor)
    print(f"GNM bridge listening on ws://{HOST}:{PORT}")
    async with websockets.serve(handler, HOST, PORT):
        await asyncio.Future()


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
