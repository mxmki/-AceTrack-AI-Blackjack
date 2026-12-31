"""Windows setup and launch. Keep the export environment separate from the player."""
import argparse
from contextlib import contextmanager
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import venv
from zipfile import ZipFile, BadZipFile

ROOT = Path(__file__).resolve().parent
MODELS = ROOT / "models"
RUNTIME = ROOT / "runtime"
# Known AceTrack rank model digests. Reject unverified pickle checkpoints.
KNOWN = {
    "70ad1b54ce957b533a2357cffa288f6c17531f1067e8048f311eb3ef8bba468f": "primary",
    "c6abb89bed415b462a2e65178bd88b114e10e6051c337a0358c7df91e342cdd8": "secondary",
}
ALIASES = {"best (4).pt", "primary_latest_best4.pt", "best (3).pt", "secondary_best3.pt",
           "primary.pt", "secondary.pt"}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def import_bytes(data, folder):
    role = KNOWN.get(digest(data))
    if not role:
        print("Skipped an unrecognized PT file. Use the original checkpoints or an ONNX export.")
        return None
    path = folder / (role + ".pt")
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as out:
            out.write(data)
        os.replace(out.name, path)
        print("Verified and imported", role)
    return role


def import_source(source, folder):
    source = Path(source)
    if source.is_dir():
        for pt in source.rglob("*.pt"):
            if pt.name.lower() in ALIASES:
                import_source(pt, folder)
    elif source.suffix.lower() == ".zip":
        with ZipFile(source) as archive:
            for item in archive.infolist():
                name = item.filename.replace("\\", "/").split("/")[-1].lower()
                if name in ALIASES and 0 < item.file_size < 80000000:
                    with archive.open(item) as file:
                        import_bytes(file.read(80000000), folder)
    elif source.suffix.lower() == ".pt" and source.stat().st_size < 80000000:
        import_bytes(source.read_bytes(), folder)


def discover(paths):
    if paths:
        for p in paths:
            import_source(p, MODELS)
    for folder in [MODELS, ROOT, ROOT.parent, Path.home() / "Downloads"]:
        if not folder.is_dir():
            continue
        if all((MODELS / (role + ".onnx")).exists() or (MODELS / (role + ".pt")).exists()
               for role in ("primary", "secondary")):
            break
        for name in sorted(ALIASES):
            f = folder / name
            if f.is_file():
                import_source(f, MODELS)
        for path in sorted(folder.glob("AceTrack_Fusion_5*OneClick*.zip"), reverse=True):
            try:
                import_source(path, MODELS)
            except (OSError, RuntimeError, BadZipFile) as exc:
                print("Cannot read", path.name, exc)
            if (MODELS / "primary.pt").exists() and (MODELS / "secondary.pt").exists():
                return


def environment(label, requirements):
    folder = RUNTIME / label
    python = folder / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    req = ROOT / requirements
    fingerprint = digest(req.read_bytes() + sys.version.encode())
    marker = folder / "installed.txt"
    if not python.exists():
        venv.EnvBuilder(with_pip=True).create(folder)
        marker.unlink(missing_ok=True)
    if not marker.exists() or marker.read_text().strip() != fingerprint:
        print("Installing", label, "packages. First setup needs internet and can take several minutes.", flush=True)
        subprocess.run([str(python), "-I", "-m", "pip", "install", "-r", str(req)], check=True)
        marker.write_text(fingerprint)
    return python


def prepare(paths, cpu):
    MODELS.mkdir(exist_ok=True)
    discover(paths)
    todo = []
    for role in ("primary", "secondary"):
        pt, onnx = MODELS / (role+".pt"), MODELS / (role+".onnx")
        if pt.is_file() and not onnx.is_file():
            expected = digest(pt.read_bytes())
            if KNOWN.get(expected) != role:
                print("Unverified", pt.name, "was not loaded.")
                continue
            todo.append((pt, expected))
    if todo:
        exporter = environment("export", "requirements-export.txt")
        for pt, expected in todo:
            print("Preparing", pt.name, "on CPU before opening the tracker.", flush=True)
            try:
                subprocess.run([str(exporter), "-I", str(ROOT / "export_rank.py"), str(pt),
                                expected], check=True)
            except subprocess.CalledProcessError:
                if pt.stem == "primary":
                    raise
                print("Verification model export failed. Continuing with the primary model.")
    if not (MODELS / "primary.onnx").exists():
        print("No primary detector. Keep the AceTrack Fusion 5.x ZIP in Downloads or drop it on START.bat.")
        return None
    if not cpu and os.name == "nt":
        try:
            return environment("directml", "requirements-dml.txt")
        except subprocess.CalledProcessError:
            print("DirectML installation failed. Trying the separate CPU environment.")
    return environment("cpu", "requirements-cpu.txt")


@contextmanager
def single_instance():
    RUNTIME.mkdir(exist_ok=True)
    with (RUNTIME / "running.lock").open("a+b") as file:
        if os.name == "nt":
            import msvcrt
            file.seek(0)
            try:
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            except OSError:
                raise SystemExit("AceTrack is already running. Use the existing tab at http://127.0.0.1:8766/")
        yield


def main():
    os.chdir(ROOT)
    parser = argparse.ArgumentParser()
    parser.add_argument("--cpu", action="store_true")
    parser.add_argument("--manual", action="store_true")
    parser.add_argument("sources", nargs="*", type=Path)
    args = parser.parse_args()
    with single_instance():
        python = None
        if not args.manual:
            try:
                python = prepare(args.sources, args.cpu)
            except (OSError, RuntimeError, subprocess.CalledProcessError, BadZipFile) as exc:
                print("Setup could not finish:", exc)
                print("Opening in manual mode. Retry with START_CPU.bat or inspect the messages above.")
        command = [str(python or sys.executable), str(ROOT / "server.py")]
        if not python:
            command.append("--manual")
        if args.cpu:
            command.append("--cpu")
        raise SystemExit(subprocess.call(command))


if __name__ == "__main__":
    main()
