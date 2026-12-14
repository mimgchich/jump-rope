"""Fetch the versioned Google Pose Landmarker Full bundle once."""
from hashlib import md5
from importlib.metadata import distribution
from pathlib import Path
from shutil import copyfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
MODEL = ROOT / "models" / "pose_landmarker_full.task"
URL = ("https://storage.googleapis.com/mediapipe-models/pose_landmarker/"
       "pose_landmarker_full/float16/1/pose_landmarker_full.task")
ETAG = "83879689d373d143be094c972355e48e"


def valid(data):
    return md5(data, usedforsecurity=False).hexdigest() == ETAG


def install():
    MODEL.parent.mkdir(exist_ok=True)
    license_path = MODEL.parent / "LICENSE.txt"
    if not license_path.exists():
        sdk = distribution("mediapipe")
        license_file = next(f for f in sdk.files if str(f).endswith(".dist-info/licenses/LICENSE"))
        copyfile(sdk.locate_file(license_file), license_path)
    if MODEL.exists() and valid(MODEL.read_bytes()):
        return
    print("Downloading MediaPipe Pose Landmarker Full ...")
    with urlopen(URL, timeout=60) as response:
        data = response.read()
    if not valid(data):
        raise RuntimeError("Invalid model checksum. Please retry.")
    temp = MODEL.with_suffix(".part")
    temp.write_bytes(data)
    temp.replace(MODEL)


if __name__ == "__main__":
    install()
    print("Model OK:", MODEL)
