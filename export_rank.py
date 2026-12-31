"""Isolated, CPU-only export of a known local checkpoint."""
import hashlib
import os
from pathlib import Path
import sys
import tempfile


def main():
    os.environ["YOLO_AUTOINSTALL"] = "false"
    source = Path(sys.argv[1]).resolve()
    dest = source.with_suffix(".onnx")
    if dest.exists():
        return
    data = source.read_bytes()
    if hashlib.sha256(data).hexdigest() != sys.argv[2]:
        raise ValueError("The checkpoint changed before export.")
    from ultralytics import YOLO
    import onnx
    with tempfile.TemporaryDirectory(dir=source.parent) as scratch:
        local = Path(scratch) / source.name
        local.write_bytes(data)
        model = YOLO(str(local), task="detect")
        result = Path(model.export(format="onnx", device="cpu", imgsz=640, batch=1,
                                   opset=17, half=False, dynamic=False, nms=False, simplify=False))
        onnx.checker.check_model(str(result))
        os.replace(result, dest)
        print("Saved", dest.name)


if __name__ == "__main__":
    main()
