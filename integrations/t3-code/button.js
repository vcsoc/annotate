// Editable originals stay local. Only the marked, captioned PNG enters the draft.
const annotationDrafts = new Map();
async function annotationRecord(name, value) {
  if (!value && annotationDrafts.has(name)) return annotationDrafts.get(name);
  if (value) annotationDrafts.set(name, value);
  try {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("t3-annotation-drafts", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("items");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      const record = await new Promise((resolve, reject) => {
        const tx = db.transaction("items", value ? "readwrite" : "readonly");
        const store = tx.objectStore("items");
        const req = value ? store.put(value, name) : store.get(name);
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = () => reject(tx.error);
      });
      if (value) annotationDrafts.delete(name);
      return value || record;
    } finally { db.close(); }
  } catch { return annotationDrafts.get(name); }
}

async function annotationFile(item, name) {
  const img = new Image();
  img.src = "data:image/png;base64," + item.image;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(640, img.naturalWidth);
  const ctx = canvas.getContext("2d");
  const size = Math.max(18, Math.round(canvas.width / 65));
  const font = "500 " + size + "px system-ui";
  ctx.font = font;
  const lines = [];
  for (const [i, mark] of item.marks.entries()) {
    const text = (item.marks.length > 1 ? (i+1) + ". " : "") + mark.comment;
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(\s+)/)) {
        if (ctx.measureText(line + word).width > canvas.width - 48) {
          if (line) lines.push(line.trimEnd());
          line = "";
        }
        if (ctx.measureText(word).width <= canvas.width - 48) line += word;
        else for (const ch of word) {
          if (ctx.measureText(line + ch).width > canvas.width - 48) { lines.push(line); line = ""; }
          line += ch;
        }
      }
      lines.push(line);
    }
  }
  const step = Math.ceil(size * 1.4);
  canvas.height = img.naturalHeight + 32 + lines.length * step;
  ctx.fillStyle = "#141d2c";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, Math.floor((canvas.width - img.naturalWidth)/2), 0);
  ctx.font = font;
  ctx.fillStyle = "#f2f6ff";
  lines.forEach((line, i) => ctx.fillText(line, 24, img.naturalHeight + 16 + size + i*step));
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not render annotation");
  return new File([blob], name, {type:"image/png"});
}

function editAnnotation(image, save, fallback) {
  if (!image || !save || !/^annotation-\d+-[a-f0-9-]{36}\.png$/i.test(image.name)) return fallback();
  (async () => {
    const saved = await annotationRecord(image.name);
    if (!saved) return fallback();
    const item = structuredClone(saved);
    if (!await reviewAnnotations([item])) return;
    const file = await annotationFile(item, image.name);
    const updated = await save(image.id, file);
    if (!updated) throw new Error("T3 could not replace this attachment.");
    await annotationRecord(updated.file?.name || image.name, item);
  })().catch(err => alert("Annotate: " + err.message));
}
async function reviewAnnotations(items) {
  /* DRAWING_HELPERS */
  const dialog = document.createElement("dialog");
  dialog.style.cssText = "margin:auto;width:min(920px,94vw);max-height:92vh;overflow:auto;border:1px solid #425065;border-radius:16px;background:#151c28;color:#eff5ff;padding:18px;box-shadow:0 18px 90px #0009";
  dialog.innerHTML = `<style>
    dialog[data-annotate]::backdrop{background:#070d18aa}
    dialog[data-annotate] :is(button,select,textarea){background:#253246;color:inherit;padding:7px 12px;border:1px solid #40516a;border-radius:8px;font:inherit}
    dialog[data-annotate] button:hover{background:#354963}
    dialog[data-annotate] .row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:8px 0}
    dialog[data-annotate] canvas{display:block;max-height:52vh;max-width:100%;margin:12px auto;cursor:crosshair;touch-action:none}
  </style>
  <div class="row"><strong style="margin-right:auto">Edit annotation</strong></div>
  <canvas></canvas>
  <div class="row"><select aria-label="Mark"></select><select aria-label="Redraw tool"><option value="freehand">Freehand</option><option value="rectangle">Area</option></select><span style="color:#afc4db">Drag on the image to redraw</span><button data-reset>Reset mark</button></div>
  <textarea aria-label="Annotation note" rows="3" maxlength="8000" style="width:100%;resize:vertical"></textarea>
  <div class="row"><button data-cancel style="margin-left:auto">Cancel</button><button data-attach style="background:#a2dbff;color:#102135">Save changes</button></div>`;
  dialog.dataset.annotate = "";
  const get = s => dialog.querySelector(s);
  const canvas = get("canvas"), ctx = canvas.getContext("2d"), note = get("textarea");
  const [picker, tool] = dialog.querySelectorAll("select");
  const originals = new Map();
  for (const item of items) {
    const img = new Image();
    img.src = "data:image/png;base64," + (item.base || item.image);
    await img.decode();
    originals.set(item, {img, marks:structuredClone(item.marks)});
  }
  let index = 0, active = 0, points = null;
  const current = () => items[index];
  const mark = () => current().marks[active];
  function paint() {
    const item = current();
    ctx.drawImage(originals.get(item).img, 0, 0);
    if (item.base) drawMarks(ctx, item.marks.map((m,i) =>
      i === active && points ? {...m, kind:tool.value, points} : m), canvas.width, canvas.height);
  }
  function show() {
    const item = current(), {img} = originals.get(item);
    points = null;
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    picker.replaceChildren(...item.marks.map((m,i) => new Option("Mark " + (i+1), i)));
    picker.selectedIndex = active;
    tool.value = mark().kind;
    tool.disabled = get("[data-reset]").disabled = !item.base;
    note.value = mark().comment;
    paint();
  }
  picker.onchange = () => { active = picker.selectedIndex; show(); };
  note.oninput = () => { mark().comment = note.value; };
  get("[data-reset]").onclick = () => {
    const original = originals.get(current()).marks[active];
    Object.assign(mark(), {points:original.points, kind:original.kind});
    show();
  };
  const point = e => normalizedPoint(e.clientX,e.clientY,canvas.getBoundingClientRect());
  canvas.onpointerdown = e => {
    if (!current().base || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    points = [point(e)];
  };
  canvas.onpointermove = e => {
    if (!points) return;
    if (tool.value === "rectangle") points[1] = point(e);
    else if (points.length < 999) points.push(point(e));
    paint();
  };
  canvas.onpointerup = e => {
    if (!points) return;
    if (tool.value === "rectangle") points[1] = point(e);
    else points.push(point(e));
    if (validSelection(points)) {
      Object.assign(mark(), {kind:tool.value, points});
      current().redrawn = true;
    }
    points = null; paint();
  };
  canvas.onpointercancel = () => { points = null; paint(); };
  get("[data-cancel]").onclick = () => dialog.close();
  get("[data-attach]").onclick = () => {
    for (const [i,item] of items.entries()) {
      const missing = item.marks.findIndex(m => !m.comment.trim());
      if (missing >= 0) { index = i; active = missing; show(); note.focus(); return; }
    }
    for (const [i,item] of items.entries()) {
      if (item.redrawn) {
        index = i; active = 0; show();
        item.image = canvas.toDataURL("image/png").split(",")[1];
      }
      item.text = item.source + "\n" + item.marks.map((m,n) => (n+1) + ". " + m.comment.trim()).join("\n");
    }
    dialog.close("attach");
  };
  document.body.append(dialog);
  try {
    show(); dialog.showModal();
    return await new Promise(resolve => { dialog.onclose = () => resolve(dialog.returnValue === "attach"); });
  } finally { dialog.remove(); }
}
function AnnotateButton({input}) {
  const [busy, setBusy] = Z.useState(false);
  const label = busy ? "Cancel annotation" : "Annotate";
  async function click() {
    const target = input.current;
    if (!target) return;
    try {
      if (busy) return await window.desktopBridge.cancelAnnotation();
      setBusy(true);
      const batches = await window.desktopBridge.annotateDraft();
      if (!batches) return;
      const items = batches.flatMap(b => b.items);

      if (!target.isConnected || input.current !== target) {
        alert("Draft changed. Your annotations are saved in " + batches[0].savedTo);
        return;
      }
      const transfer = new DataTransfer();
      for (const item of items) {
        const name = "annotation-" + item.index + "-" + crypto.randomUUID() + ".png";
        const file = await annotationFile(item, name);
        await annotationRecord(name, item);
        transfer.items.add(file);
      }
      if (!target.isConnected || input.current !== target) {
        alert("Draft changed. Your annotations are saved in " + batches[0].savedTo);
        return;
      }
      target.files = transfer.files;
      target.dispatchEvent(new Event("change", {bubbles:true}));
    } catch (err) {
      alert("Annotate: " + err.message);
    } finally {
      if (!busy) setBusy(false);
    }
  }
  return $.jsx(tc, {type:"button", variant:"ghost", size:"icon-sm", title:label,
    "aria-label":label, "aria-pressed":busy, onPointerDown:tk, onClick:click,
    children:$.jsx("svg", {viewBox:"0 0 24 24", width:16, height:16, fill:"none",
      stroke:"currentColor", strokeWidth:2, strokeLinecap:"round", strokeLinejoin:"round",
      children:$.jsx("path", {d:busy ? "M6 6l12 12M6 18L18 6" :
        "M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18 3a2.12 2.12 0 0 1 3 3L11 16l-4 1 1-4Z"})})});
}
