"""Patch a private, extracted copy of T3 Code 0.1.17 on Linux."""
import hashlib
import json
from pathlib import Path
import shutil
import struct
import sys

here = Path(__file__).parent
resources = Path(sys.argv[1]) / "resources"
archive = resources / "app.asar"
original = resources / "app.asar.original"
if not original.exists():
    shutil.copyfile(archive, original)
source = original.read_bytes()
start = 8 + struct.unpack_from("<I", source, 4)[0]
header = json.loads(source[16:16 + struct.unpack_from("<I", source, 12)[0]])
payload = bytearray(source[start:])


def edit(path, anchor, replacement):
    entry = header
    for part in path.split("/"):
        entry = entry["files"][part]
    offset = int(entry["offset"])
    code = payload[offset:offset + entry["size"]].decode()
    if code.count(anchor) != 1:
        raise ValueError("Unsupported T3 Code build: " + path)
    data = code.replace(anchor, replacement).encode()
    entry.update(offset=str(len(payload)), size=len(data))
    block = 4194304
    entry["integrity"] = dict(algorithm="SHA256", hash=hashlib.sha256(data).hexdigest(),
                              blockSize=block, blocks=[hashlib.sha256(data[i:i+block]).hexdigest()
                                                       for i in range(0, len(data), block)])
    payload.extend(data)


desktop = "apps/desktop/dist-electron/"
anchor = 'electron.contextBridge.exposeInMainWorld("desktopBridge", {'
edit(desktop + "preload.cjs", anchor, anchor + """
  annotateDraft: () => electron.ipcRenderer.invoke("annotate:draft"),
  cancelAnnotation: () => electron.ipcRenderer.invoke("annotate:cancel"),
""")
anchor = "return make$52(ipcMain, (event) => map$4(electronWindow.main, (main) => isSome(main) && main.value.webContents.id === event.sender.id && main.value.webContents.mainFrame === event.senderFrame));"
edit(desktop + "main.cjs", anchor, (here / "main.cjs").read_text() + """
  const ipc = """ + anchor[7:] + """
  for (const channel of ["annotate:draft", "annotate:cancel"]) {
    yield* ipc.handle({channel, handler: () => promise(() =>
      Promise.resolve(runAnnotation(channel === "annotate:cancel")))});
  }
  return ipc;
""")
anchor = '(0,$.jsx)(ek,{onOpenPicker:()=>yo.current?.click(),onPickFolder:_p?bp:void 0})'
edit("apps/server/dist/client/assets/ChatView-VAnpY6qP.js", anchor,
     '$.jsxs($.Fragment,{children:[' + anchor + ',$.jsx(AnnotateButton,{input:yo})]})')
# Insert at module scope, outside the React compiler's cached component.
edit("apps/server/dist/client/assets/ChatView-VAnpY6qP.js", 'function ek(e){',
     (here / "button.js").read_text().replace("/* DRAWING_HELPERS */",
         ((here / "geometry.mjs") if (here / "geometry.mjs").exists() else here.parents[1] / "ui/geometry.mjs").read_text().replace("export function ", "function ")) + '\nfunction ek(e){')
chat = "apps/server/dist/client/assets/ChatView-VAnpY6qP.js"
for original, image, save in [
    ("let e=g2(n,t.id,_,v);e&&g(e)", "t", "v"),
    ("let t=g2(r,e.id,o,s);t&&a(t)", "e", "s"),
    ("let t=g2(Sn,e,Dc,Ac)??g2((Xt??[]).flatMap(TM),e);t&&Xe(t)", "Sn.find(item=>item.id===e)", "Ac"),
]:
    edit(chat, original, f"editAnnotation({image},{save},()=>{{{original}}})")
raw = json.dumps(header, separators=(",", ":"), ensure_ascii=False).encode()
size = (len(raw) + 7) & ~3
tmp = archive.with_suffix(".new")
with tmp.open("wb") as out:
    out.write(struct.pack("<IIII", 4, size + 4, size, len(raw)))
    out.write(raw.ljust(size - 4, b"\0"))
    out.write(payload)
tmp.replace(archive)
shutil.copy2(Path(sys.argv[2]), resources / "annotate")
helper = Path(sys.argv[2]).with_name("annotate-selector")
if helper.exists():
    shutil.copy2(helper, resources / helper.name)
