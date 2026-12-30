"""Build the standalone installer with a compiled Annotate executable."""
from pathlib import Path
import subprocess
import sys
import tempfile
import shlex
import zipfile

here = Path(__file__).parent
binary = Path(sys.argv[1])
help_text = subprocess.check_output([binary.resolve(), "--help"], text=True)
if "--no-open] [--json]" not in help_text:
    sys.exit("Build Annotate with wait --json first.")
with zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED) as out:
    out.write(binary, "annotate")
    with tempfile.TemporaryDirectory() as tmp:
        helper = Path(tmp) / "annotate-selector"
        flags = subprocess.check_output(["pkg-config", "--cflags", "--libs", "gtk-layer-shell-0", "gtk+-3.0"], text=True)
        subprocess.run(["cc", "-O2", here.parents[1] / "src-tauri/native/selector.c", "-o", helper,
                        "-lm", *shlex.split(flags)], check=True)
        out.write(helper, helper.name)
    out.write(here.parents[1] / "ui/geometry.mjs", "geometry.mjs")
    out.write(here / "install.py", "__main__.py")
    for name in ("main.cjs", "button.js", "patch.py"):
        out.write(here / name, name)
