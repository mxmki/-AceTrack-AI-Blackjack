"""Exercise the real export toolchain with an untrained local YOLO11 architecture.
No remote checkpoint, user file or captured image is used or uploaded.
"""
from pathlib import Path
import os
import subprocess
import sys
from tempfile import TemporaryDirectory

import launch


def generate(file):
    os.environ["YOLO_AUTOINSTALL"] = "false"
    import torch
    from ultralytics.nn.tasks import DetectionModel
    torch.set_num_threads(2)
    model = DetectionModel("yolo11n.yaml", nc=14, verbose=False)
    model.names = dict(enumerate("10 2 3 4 5 6 7 8 9 A J K Q blank".split()))
    model.args = {"task": "detect", "imgsz": 640}
    torch.save({"model": model.eval().cpu(), "train_args": model.args}, file)


def check():
    from vision import Vision, ORDER
    import io
    from PIL import Image
    with TemporaryDirectory() as name:
        folder = Path(name)
        launch.RUNTIME = folder / "runtime"
        launch.MODELS = folder / "models"
        launch.MODELS.mkdir()
        python = launch.environment("export", "requirements-export.txt")
        pt = launch.MODELS / "primary.pt"
        subprocess.run([str(python), str(Path(__file__).resolve()), str(pt)], check=True)
        subprocess.run([str(python), "-I", str(launch.ROOT / "export_rank.py"),
                        str(pt), launch.digest(pt.read_bytes())], check=True)
        processor = Vision(launch.MODELS, cpu=True)
        try:
            assert processor.main.names == ORDER
            jpeg = io.BytesIO()
            Image.new("RGB", (1280, 720), "black").save(jpeg, "JPEG")
            result = processor.process(jpeg.getvalue(), "setup-test")
            assert isinstance(result["detections"], list)
            print("PASS isolated YOLO11 PT to ONNX export, class order and CPU inference.")
        finally:
            processor.close()


if __name__ == "__main__":
    if len(sys.argv) > 1:
        generate(Path(sys.argv[1]))
    else:
        check()
