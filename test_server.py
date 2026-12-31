"""Use generated tensors and JPEGs only. No card weights or user footage in CI."""
from contextlib import contextmanager
import io
import json
import threading
import time
import unittest
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto
from PIL import Image
import launch
from server import make_server, Session
from vision import Vision, prepare, decode, fuse, ORDER


def fixture(directory, rank="6", score=.96):
    # Constant predictions test decode, aspect, confidence, blank filtering and NMS.
    predictions = np.zeros((1, 18, 100), np.float32)
    for n, (x, y, label, p) in enumerate([(320, 320, rank, score), (321, 320, rank, .52),
                                           (111, 290, "blank", .99), (220, 420, "A", .1)]):
        predictions[0, :4, n] = [x, y, 64, 64]
        predictions[0, 4+ORDER.index(label), n] = p
    node = helper.make_node("Constant", [], ["out"], value=numpy_helper.from_array(predictions))
    inp = helper.make_tensor_value_info("images", TensorProto.FLOAT, [1, 3, 640, 640])
    out = helper.make_tensor_value_info("out", TensorProto.FLOAT, list(predictions.shape))
    model = helper.make_model(helper.make_graph([node], "fixture", [inp], [out]),
                              opset_imports=[helper.make_opsetid("", 17)], ir_version=10)
    helper.set_model_props(model, {"names": str(dict(enumerate(ORDER)))})
    onnx.save(model, str(Path(directory) / "primary.onnx"))


def jpeg():
    out = io.BytesIO()
    Image.new("RGB", (800, 400), "white").save(out, "JPEG")
    return out.getvalue()


@contextmanager
def host(folder):
    fixture(folder)
    vision = Vision(folder, cpu=True)
    server = make_server(0, Session(folder), vision)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(3)
        vision.close()


class TestAce(unittest.TestCase):
    def test_inference(self):
        with TemporaryDirectory() as folder:
            fixture(folder)
            engine = Vision(folder, cpu=True)
            self.addCleanup(engine.close)
            out = engine.process(jpeg(), "a")["detections"]
            self.assertEqual(len(out), 1)
            self.assertEqual(out[0]["r"], "6")
            self.assertEqual(len(out[0]["f"]), 64)
            np.testing.assert_allclose(out[0]["b"], [.45, .4, .1, .2])
            self.assertEqual(engine.main.provider, "CPUExecutionProvider")

    def test_secondary(self):
        obs = dict(b=[0, 0, .3, .4], f=[20]*64, p=.85, r="A")
        agree = fuse([obs.copy()], [{**obs, "p": .94}])[0]
        self.assertGreater(agree["p"], .85)
        self.assertTrue(fuse([obs.copy()], [{**obs, "r": "K"}])[0]["conflict"])
        self.assertNotIn("secondary", fuse([obs.copy()], [{**obs, "f": [220]*64}])[0])

    def test_review_is_background(self):
        with TemporaryDirectory() as folder:
            fixture(folder, "3", .82)
            (Path(folder) / "secondary.onnx").write_bytes((Path(folder) / "primary.onnx").read_bytes())
            engine = Vision(folder, cpu=True)
            try:
                engine.process(jpeg(), "first")
                engine.task.result(timeout=5)
                out = engine.process(jpeg(), "second")["detections"]
                self.assertNotIn("secondary", out[0])
            finally:
                engine.close()

    def test_reject_bad_model_layout(self):
        with self.assertRaises(ValueError):
            decode(np.zeros((1, 20, 6)), ORDER, (0, 0, 10, 10), Image.new("RGB", (10, 10)))

    def test_private_host(self):
        with TemporaryDirectory() as folder, host(folder) as s:
            url = "http://" + s.address
            req = urllib.request.Request
            get = urllib.request.urlopen
            with get(url + "/status") as response:
                self.assertTrue(json.load(response)["ready"])
            for path in ["/models/primary.onnx", "/sessions/", "/../launch.py"]:
                with self.assertRaises(urllib.error.HTTPError) as cm:
                    get(url + path)
                self.assertEqual(cm.exception.code, 404)
            with self.assertRaises(urllib.error.HTTPError) as cm:
                get(req(url+"/frame", jpeg(), {"Origin": url}))
            self.assertEqual(cm.exception.code, 403)
            hdr = {"Origin": url, "X-Ace": s.token}
            with get(req(url+"/frame", jpeg(), hdr)) as response:
                self.assertEqual(json.load(response)["detections"][0]["r"], "6")
            with get(req(url+"/event", b'{"event":"hand_done"}', hdr)) as response:
                self.assertTrue(json.load(response)["ok"])
            self.assertEqual(json.loads(s.session.path.read_text().splitlines()[-1])["event"], "hand_done")

    def test_session_per_run(self):
        with TemporaryDirectory() as folder:
            self.assertNotEqual(Session(folder).path, Session(folder).path)

    def test_safe_import(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            with ZipFile(root / "models.zip", "w") as z:
                z.writestr("app/models/PT/CardRank/primary_latest_best4.pt", b"trusted example")
                z.writestr("../secondary_best3.pt", b"unexpected")
                z.writestr("unrelated.py", b"x")
            with patch.dict(launch.KNOWN, {launch.digest(b"trusted example"): "primary"}):
                launch.import_source(root / "models.zip", root)
            self.assertEqual((root / "primary.pt").read_bytes(), b"trusted example")
            self.assertFalse((root / "secondary.pt").exists())
            self.assertFalse((root / "unrelated.py").exists())


if __name__ == "__main__":
    unittest.main()
