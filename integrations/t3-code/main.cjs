let annotationChild;
function runAnnotation(cancel) {
  const fs = require("node:fs"), path = require("node:path"), os = require("node:os");
  const binary = path.join(process.resourcesPath, "annotate");
  if (cancel) {
    if (annotationChild) require("node:child_process").execFile(binary, ["quit"], {env:annotationChild.env});
    return null;
  }
  if (annotationChild) throw new Error("An annotation is already in progress");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "t3-annotate-"));
  const env = {...process.env, ANNOTATE_T3_TOOLBAR:"1", ANNOTATE_T3_EDIT_DIR:dir,
    ANNOTATE_HOME:path.join(os.homedir(), ".annotate", "t3"), ANNOTATE_REGISTRY_DIR:path.join(dir, "sessions")};
  return new Promise((resolve, reject) => {
    const child = require("node:child_process").execFile(binary,
      ["wait", "--json", "--timeout", "86400", "--harness", "T3 Code"], {
        env, cwd: os.homedir(), maxBuffer: 64 * 1024 * 1024
      }, (error, stdout, stderr) => {
        annotationChild = null;
        try {
          if (error?.killed || error?.code === 2) return resolve(null);
          if (error) throw new Error(stderr || error.message);
          const batches = JSON.parse(stdout);
          for (const batch of batches) batch.items.forEach((item, i) => {
            const file = path.join(dir, i + ".base");
            if (fs.existsSync(file)) item.base = fs.readFileSync(file, "utf8");
          });
          const win = electron.BrowserWindow.getAllWindows().find(w => w.isVisible() && !w.isDestroyed());
          win?.focus();
          resolve(batches);
        } catch (err) { reject(err); }
        finally { fs.rmSync(dir, {recursive:true, force:true}); }
      });
    annotationChild = {child, env};
  });
}
