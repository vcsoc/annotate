"""Install a separate T3 Code + Annotate launcher for the current user."""
import argparse
import hashlib
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
import zipfile

digest = "95b89aa63ab319dca5c8179750d07d23b8fbc1ee0d5069101e7a40997e9269c4"
home = Path.home()
root = home / ".local/opt/t3-code-annotate"
desktop = Path(os.environ.get("XDG_DATA_HOME") or home / ".local/share") / "applications/t3-code-annotate.desktop"
marker = ".installed-by-annotate"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("appimage", nargs="?", type=Path)
parser.add_argument("--uninstall", action="store_true")
args = parser.parse_args()

if root.is_symlink() or (root.exists() and not (root / marker).is_file()):
    sys.exit(f"Refusing to replace an unmanaged directory: {root}")
if desktop.is_symlink() or (desktop.exists() and "X-Annotate-Managed=true" not in desktop.read_text().splitlines()):
    sys.exit(f"Refusing to replace an unmanaged launcher: {desktop}")
if args.uninstall:
    desktop.unlink(missing_ok=True)
    if root.exists():
        shutil.rmtree(root)
    sys.exit(0)
if platform.system() != "Linux" or platform.machine() != "x86_64":
    sys.exit("This installer requires Linux x86-64.")
if args.appimage:
    candidates = [args.appimage]
else:
    candidates = [Path(shutil.which("t3-code") or "/dev/null").resolve()]
    for folder in (home / ".local/opt/t3code/0.1.17", home / "Applications", home / "Downloads"):
        candidates.extend(folder.glob("[Tt]3*AppImage"))
for image in candidates:
    if image.is_file() and hashlib.sha256(image.read_bytes()).hexdigest() == digest:
        break
else:
    sys.exit("No matching T3 Code 0.1.17 Linux x86-64 AppImage. Pass its path as the first argument.")
root.parent.mkdir(parents=True, exist_ok=True)
desktop.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=root.parent) as tmp:
    stage = Path(tmp)
    with zipfile.ZipFile(sys.argv[0]) as bundle:
        for file in ("annotate", "annotate-selector", "geometry.mjs", "patch.py", "main.cjs", "button.js"):
            bundle.extract(file, stage)
    binary = stage / "annotate"
    binary.chmod(0o755)
    (stage / "annotate-selector").chmod(0o755)
    subprocess.run([binary, "--version"], check=True)
    local = stage / "T3.AppImage"
    shutil.copyfile(image, local)
    if hashlib.sha256(local.read_bytes()).hexdigest() != digest:
        sys.exit("AppImage changed during installation.")
    local.chmod(0o755)
    subprocess.run([local, "--appimage-extract"], cwd=stage, stdout=subprocess.DEVNULL, check=True)
    app = stage / "squashfs-root"
    subprocess.run([sys.executable, stage / "patch.py", app, binary], check=True)
    (app / "resources/app.asar.original").unlink()
    (app / marker).touch()
    launcher = stage / "launcher"
    launcher.write_text('#!/bin/sh\nexec "$(dirname "$0")/AppRun" "$@"\n')
    launcher.chmod(0o755)
    launcher.rename(app / "launch")
    entry = desktop.with_suffix(".desktop.new")
    with entry.open("x") as f:
        f.write(f"""[Desktop Entry]
Type=Application
Name=T3 Code + Annotate
Exec="{root}/launch" %U
Icon={root}/t3code.png
Categories=Development;
Terminal=false
X-Annotate-Managed=true
""")
    old = stage / "previous"
    try:
        if root.exists():
            root.rename(old)
        app.rename(root)
        entry.replace(desktop)
    except BaseException:
        if root.exists() and not app.exists():
            root.rename(app)
        if old.exists():
            old.rename(root)
        entry.unlink(missing_ok=True)
        raise
print("Fully quit T3 Code, then open T3 Code + Annotate from your app menu.")
