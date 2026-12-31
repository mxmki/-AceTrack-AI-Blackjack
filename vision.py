"""YOLO11 rank detection on local JPEGs, with a bounded, asynchronous second opinion."""
import ast
import io
import math
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

ORDER = "10 2 3 4 5 6 7 8 9 A J K Q blank".split()


def class_order(model, channels):
    labels = model.get_modelmeta().custom_metadata_map.get("names")
    if labels:
        items = ast.literal_eval(labels)
        if isinstance(items, dict):
            items = [items[i] if i in items else items[str(i)] for i in range(len(items))]
        names = [str(x).strip().upper().replace("BLANK", "blank") for x in items]
    else:
        names = ORDER[:channels - 4]
    if len(names) != channels - 4 or sorted(names) != sorted(ORDER[:len(names)]):
        raise ValueError("Expected the 13 ranks with an optional blank class. Check this ONNX export.")
    return names


def overlap(a, b):
    x, y, w, h = a
    X, Y, W, H = b
    area = max(0, min(x+w, X+W)-max(x, X))*max(0, min(y+h, Y+H)-max(y, Y))
    return area / max(w*h + W*H - area, 1e-9)


def prepare(image, w, h):
    iw, ih = image.size
    ratio = min(w/iw, h/ih)
    nw, nh = max(1, round(iw*ratio)), max(1, round(ih*ratio))
    dx, dy = (w-nw)//2, (h-nh)//2
    resized = image.resize((nw, nh), Image.Resampling.BILINEAR)
    canvas = Image.new("RGB", (w, h), (114, 114, 114))
    canvas.paste(resized, (dx, dy))
    value = np.asarray(canvas, dtype=np.float32).transpose((2, 0, 1))[None] / 255.0
    return np.ascontiguousarray(value), (dx, dy, nw, nh)


def decode(output, names, pad, image):
    n = len(names) + 4
    a = np.asarray(output)
    if a.ndim != 3 or a.shape[0] != 1:
        raise ValueError("Expected a single batched YOLO detection output.")
    a = a[0]
    if a.shape[0] == n:
        a = a.T
    if a.shape[1] != n:
        raise ValueError("Use raw YOLO11 detections exported without NMS.")
    scores = a[:, 4:]
    confidence = scores.max(axis=1)
    hits = np.flatnonzero((confidence >= .18) & (confidence <= 1) & np.isfinite(a).all(1))
    dx, dy, nw, nh = pad
    candidates = []
    for i in hits[np.argsort(-confidence[hits])[:300]]:
        rank = names[int(scores[i].argmax())]
        if rank == "blank":
            continue
        x, y, w, h = map(float, a[i, :4])
        l, t = max(0, (x-w/2-dx)/nw), max(0, (y-h/2-dy)/nh)
        r, b = min(1, (x+w/2-dx)/nw), min(1, (y+h/2-dy)/nh)
        rect = [l, t, r-l, b-t]
        if r-l < .003 or b-t < .005 or any(overlap(rect, d["b"]) > .63 for d in candidates):
            continue
        # Sample the same grid in each card patch, irrespective of screen resolution.
        patch = image.crop((l*image.width, t*image.height, r*image.width, b*image.height))
        if not patch.width or not patch.height:
            continue
        desc = patch.convert("L").resize((8, 8), Image.Resampling.BILINEAR)
        candidates.append(dict(r=rank, p=round(float(confidence[i]), 5), b=rect,
                               f=np.asarray(desc).ravel().tolist()))
        if len(candidates) == 64:
            break
    return candidates


class Detector:
    def __init__(self, path, cpu):
        self.lock = threading.Lock()
        opts = ort.SessionOptions()
        opts.enable_mem_pattern = False
        opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
        opts.intra_op_num_threads = 2 if cpu else 3
        opts.inter_op_num_threads = 1
        providers = ["CPUExecutionProvider"]
        if not cpu and "DmlExecutionProvider" in ort.get_available_providers():
            providers.insert(0, "DmlExecutionProvider")
        try:
            self.session = ort.InferenceSession(str(path), sess_options=opts, providers=providers)
        except Exception:
            if len(providers) == 1:
                raise
            print("DirectML initialization failed. Opening on CPU.")
            self.session = ort.InferenceSession(str(path), sess_options=opts, providers=providers[1:])
        self.provider = self.session.get_providers()[0]
        inp = self.session.get_inputs()[0]
        self.key = inp.name
        if inp.type != "tensor(float)" or len(inp.shape) != 4 or inp.shape[1] != 3:
            raise ValueError("Use a float32 RGB NCHW model.")
        self.h, self.w = [i if isinstance(i, int) else 640 for i in inp.shape[-2:]]
        if max(self.h, self.w) > 2048 or min(self.h, self.w) < 32:
            raise ValueError("Invalid model resolution.")
        dims = self.session.get_outputs()[0].shape
        ch = next((x for x in dims[1:] if x in (17, 18)), None)
        if len(dims) != 3 or ch is None:
            raise ValueError("Expected a raw YOLO11 rank model. Export with nms=False.")
        self.names = class_order(self.session, ch)

    def predict(self, image):
        tensor, pad = prepare(image, self.w, self.h)
        with self.lock:
            output = self.session.run(None, {self.key: tensor})[0]
        return decode(output, self.names, pad, image)


def fuse(primary, review):
    used = set()
    for a in primary:
        if a["p"] >= .92:
            continue
        choices = [(overlap(a["b"], b["b"]), i) for i, b in enumerate(review) if i not in used]
        score, index = max(choices, default=(0, -1))
        if score < .60:
            continue
        b = review[index]
        if b["p"] < .72 or math.dist(a["f"], b["f"]) / (8*255) > .125:
            continue
        used.add(index)
        a["secondary"] = dict(r=b["r"], p=b["p"])
        if a["r"] == b["r"]:
            a["p"] = round(min(.99, max(a["p"], (a["p"]+b["p"])/2+.025)), 5)
        elif b["p"] >= .82:
            a["conflict"] = True
    return primary


class Vision:
    def __init__(self, directory, cpu=False):
        primary = Path(directory) / "primary.onnx"
        secondary = Path(directory) / "secondary.onnx"
        self.main = Detector(primary, cpu)
        self.note = ""
        self.verify = None
        if secondary.is_file():
            try:
                self.verify = Detector(secondary, True)
            except Exception as exc:
                self.note = "Secondary unavailable: " + str(exc)[:200]
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.next_review = 0
        self.task = None
        self.mutex = threading.Lock()

    def status(self):
        return dict(ready=True, provider=self.main.provider, secondary=self.verify is not None, note=self.note)

    def process(self, payload, source):
        with self.mutex:
            start = time.monotonic()
            with Image.open(io.BytesIO(payload), formats=["JPEG"]) as frame:
                if max(frame.size) > 2400 or min(frame.size) < 16 or frame.width*frame.height > 3200000:
                    raise ValueError("Frame dimensions outside limits.")
                image = frame.convert("RGB")
            primary = self.main.predict(image)
            if self.task is not None and self.task.done():
                try:
                    review = self.task.result()
                    if source == self.review_source and time.monotonic()-self.review_at < .55:
                        fuse(primary, review)
                except Exception as exc:
                    self.note = "Secondary stopped: " + str(exc)[:160]
                    self.verify = None
                self.task = None
            if (self.verify and self.task is None and start >= self.next_review and
                    any(.33 <= d["p"] < .92 for d in primary)):
                self.review_at, self.review_source = time.monotonic(), source
                self.task = self.pool.submit(self.verify.predict, image)
                self.next_review = start + .22
            return dict(detections=primary, ms=round(1000*(time.monotonic()-start)), note=self.note)

    def close(self):
        self.pool.shutdown(wait=True, cancel_futures=True)
