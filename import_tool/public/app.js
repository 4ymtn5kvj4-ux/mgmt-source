// 导入网页前端交互
const $ = id => document.getElementById(id);
let manageFile = null;
let touliuFiles = [];
let opsFiles = [];

function fmtSize(b) { return (b / 1024).toFixed(0) + " KB"; }

// 拖拽高亮
function bindDrop(zoneId, inputId, onPick) {
  const zone = $(zoneId), input = $(inputId);
  zone.addEventListener("dragover", e => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", e => { e.preventDefault(); zone.classList.remove("over"); onPick(e.dataTransfer.files); });
  input.addEventListener("change", () => onPick(input.files));
}

bindDrop("dropManage", "fileManage", files => {
  if (files && files[0]) { manageFile = files[0]; $("filesManage").innerHTML = `<div>✓ ${manageFile.name}（${fmtSize(manageFile.size)}）</div>`; refreshRun(); }
});
bindDrop("dropTouliu", "fileTouliu", files => {
  if (files && files.length) {
    touliuFiles = Array.from(files);
    $("filesTouliu").innerHTML = touliuFiles.map(f => `<div>✓ ${f.name}（${fmtSize(f.size)}）</div>`).join("");
    refreshRun();
  }
});
bindDrop("dropOps", "fileOps", files => {
  if (files && files.length) {
    opsFiles = Array.from(files);
    $("filesOps").innerHTML = opsFiles.map(f => `<div>✓ ${f.name}（${fmtSize(f.size)}）</div>`).join("");
    refreshRun();
  }
});

function refreshRun() { $("btnRun").disabled = !(manageFile || touliuFiles.length || opsFiles.length); }

function b64(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res((r.result.split(",")[1]));
    r.onerror = rej; r.readAsDataURL(file);
  });
}

async function uploadOne(type, file) {
  const data = await b64(file);
  const r = await fetch("/api/upload", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, filename: file.name, data })
  });
  return r.json();
}

function log(msg, cls) {
  const el = $("log");
  const line = document.createElement("div");
  if (cls) line.className = cls;
  line.textContent = msg;
  el.appendChild(line); el.scrollTop = el.scrollHeight;
}

$("btnRun").addEventListener("click", async () => {
  if (!manageFile && !touliuFiles.length && !opsFiles.length) return;
  $("btnRun").disabled = true; $("btnRun").textContent = "导入中…";
  $("log").innerHTML = "";
  try {
    if (manageFile) {
      log("① 上传管理费达成数据…");
      let r = await uploadOne("manage", manageFile);
      if (!r.ok) throw new Error("管理费文件上传失败：" + (r.error || ""));
      log("  ✓ 已保存：" + r.saved, "ok");
    } else {
      log("① 未选择管理费数据，将保留现有管理费达成数据");
    }

    if (touliuFiles.length) {
      log(`② 上传 ${touliuFiles.length} 个投流复盘文件…`);
      for (const f of touliuFiles) {
        r = await uploadOne("touliu", f);
        if (!r.ok) throw new Error("投流文件 " + f.name + " 上传失败");
      }
      log("  ✓ 投流文件已全部保存", "ok");
    } else {
      log("② 未选择投流文件，将保留现有投流数据");
    }

    if (opsFiles.length) {
      log(`③ 上传 ${opsFiles.length} 个实际经营数据文件…`);
      for (const f of opsFiles) {
        r = await uploadOne("ops", f);
        if (!r.ok) throw new Error("经营数据文件 " + f.name + " 上传失败");
      }
      log("  ✓ 实际经营数据文件已保存", "ok");
    } else {
      log("③ 未选择实际经营数据，将保留现有经营数据");
    }

    log("④ 重新生成看板数据（请稍候，约几秒）…");
    const resp = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hasManage: !!manageFile, hasTouliu: !!touliuFiles.length, hasOps: !!opsFiles.length })
    });
    const out = await resp.json();
    (out.logs || []).forEach(l => log(l, out.ok ? null : "err"));
    if (out.ok) {
      log("🎉 全部完成！请回到看板页面按 F5 刷新。", "ok");
      loadStatus();
    } else {
      log("生成过程出现错误，请检查上面的日志。", "err");
    }
  } catch (e) {
    log("❌ 错误：" + e.message, "err");
  } finally {
    $("btnRun").disabled = false; $("btnRun").textContent = "导入并生成看板数据";
  }
});

async function loadStatus() {
  try {
    const r = await fetch("/api/status"); const d = await r.json();
    $("stMonths").innerHTML = "月份范围：<b>" + (d.months || []).join("、") + "</b>";
    $("stCount").textContent = "酒店数：" + (d.hotels || "—") + " ｜ 来源：" + (d.touliuSource || "—");
  } catch (e) { $("stMonths").textContent = "月份范围：读取失败"; }
}
loadStatus();
