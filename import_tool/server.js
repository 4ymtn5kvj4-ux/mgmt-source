// 本地数据接口服务 —— 管理费门店驾驶舱
// 能力：① 一键/定时全量刷新（fetcher 拉接口 → 9步管线 → 同步前端）
//       ② 对外数据 API（只读 JSON：概览/同比/分战区/分品牌/单店/投流/客源）
//       ③ 托管看板前端（/board），支持分钟级自动刷新
//       ④ 账号权限：登录会话 + 按战区服务端裁剪数据 + 网页管理后台
// 用法：node server.js
//   环境变量覆盖：MGMT_ROOT / MGMT_PORT / MGMT_PY_VENV / MGMT_PY_MGMT / MGMT_AUTOREFRESH(=false关闭) / MGMT_NOOPEN(=1不自动开浏览器)
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");

// 数据根目录：默认取本程序所在目录（云部署打包后 dashboard 在其子目录即可）；
// 若本目录没有 dashboard 子目录，回退到本地开发路径；可用 MGMT_ROOT 环境变量覆盖。
const ROOT = process.env.MGMT_ROOT
  || (fs.existsSync(path.join(__dirname, "dashboard")) ? __dirname : "C:/Users/宝哥/Desktop/管理费门店");
const PUBLIC = path.join(__dirname, "public");
const DASHBOARD = path.join(ROOT, "dashboard");
const DASH_JS = path.join(DASHBOARD, "js", "data.js");
const DASH_LATEST = path.join(DASHBOARD, "js", "data_latest.js");
const ACTIVITY_JS = path.join(DASHBOARD, "js", "activity.js");
const CALENDAR_JS = path.join(DASHBOARD, "js", "calendar_data.js");
const INDEX_HTML = path.join(DASHBOARD, "index.html");
const USERS_FILE = path.join(ROOT, "users.json");
const PORT = parseInt(process.env.PORT || process.env.MGMT_PORT || "8777", 10);

// 两个 Python 解释器：venv 含 pandas/numpy（build_data + fetcher 需要）；受管 3.13.12 含 openpyxl（其余脚本）
const PY_VENV = process.env.MGMT_PY_VENV || "C:/Users/宝哥/.workbuddy/binaries/python/envs/default/Scripts/python.exe";
const PY_MGMT = process.env.MGMT_PY_MGMT || "C:/Users/宝哥/.workbuddy/binaries/python/versions/3.13.12/python.exe";

const MANAGE_XLSX = path.join(ROOT, "管理费达成数据.xlsx");
const TOULIU_DIR = path.join(ROOT, "2026每月复盘（新战区）");
const OPS_DIR = path.join(ROOT, "月度经营");

// ============ 账号 / 会话 ============
const SESSIONS = {}; // token -> {username, ts}
function hashPw(salt, pw) { return crypto.createHash("sha256").update(salt + "::" + (pw || "")).digest("hex"); }
function loadUsers() {
  if (!fs.existsSync(USERS_FILE)) seedUsers();
  try { return JSON.parse(fs.readFileSync(USERS_FILE, "utf8")); }
  catch (e) { console.error("读取 users.json 失败：", e); return []; }
}
function saveUsers(list) { fs.writeFileSync(USERS_FILE, JSON.stringify(list, null, 2), "utf8"); }
function seedUsers() {
  const mk = (username, pw, regions, admin, note) => {
    const salt = crypto.randomBytes(8).toString("hex");
    return { username, salt, hash: hashPw(salt, pw), regions, admin, note };
  };
  const list = [
    mk("admin", "admin123", ["*"], true, "内置管理员（可见全部区域）"),
    mk("yuezhi", "yuezhi123", ["悦致区"], false, "演示账号：仅可见悦致区"),
    mk("caiwu", "tuyan111", ["*"], false, "财务账号（可见全部区域）")
  ];
  saveUsers(list);
  console.log("已初始化 users.json（admin/admin123，yuezhi/yuezhi123，caiwu/tuyan111）");
}
function findUser(name) { return loadUsers().find(u => u.username === name); }
function newToken() { return crypto.randomBytes(24).toString("hex"); }
function sessionUser(req) {
  const c = req.headers.cookie || "";
  const m = c.match(/(?:^|;\s*)mgmt_token=([^;]+)/);
  if (!m) return null;
  const s = SESSIONS[m[1]];
  if (!s) return null;
  return findUser(s.username) || null;
}
function publicUser(u) { return { username: u.username, regions: u.regions, admin: !!u.admin, note: u.note || "" }; }
const COOKIE_OPTS = "HttpOnly; Path=/; Max-Age=86400; SameSite=Lax";

// 解析 data.js / activity.js（剥离前置注释、`window.X = ` 前缀与结尾 `;`）为对象
function parseDataFile(p) {
  let txt = fs.readFileSync(p, "utf8");
  txt = txt.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, "");      // 前置块注释
  txt = txt.replace(/^\s*\/\/[^\n]*\n/, "");             // 前置行注释
  txt = txt.replace(/^\s*window\.(DASHBOARD_DATA|ACTIVITY_DATA|CALENDAR_DATA)\s*=\s*/, "");
  txt = txt.replace(/;\s*$/, "");
  return JSON.parse(txt);
}
// 按授权战区裁剪数据（服务端隔离，浏览器拿不到其它区域）
function filterByRegions(D, regions) {
  if (!regions || regions.includes("*") || regions.length === 0) return D;
  const allowed = new Set(regions);
  const kept = (D.hotels || []).filter(h => allowed.has(h.region));
  const codes = new Set(kept.map(h => h.id));
  const out = JSON.parse(JSON.stringify(D));
  out.hotels = kept;
  if (out.meta) {
    if (Array.isArray(out.meta.regions)) out.meta.regions = out.meta.regions.filter(r => allowed.has(r));
    if (Array.isArray(out.meta.feeDetail)) out.meta.feeDetail = out.meta.feeDetail.filter(f => allowed.has(f.region) || (f.code && codes.has(f.code)));
    // feeProgress 是按门店 code 为 key 的管理费进度 map，需按授权门店过滤
    if (out.meta.feeProgress && typeof out.meta.feeProgress === "object") {
      const newFp = {};
      for (const code in out.meta.feeProgress) if (codes.has(code)) newFp[code] = out.meta.feeProgress[code];
      out.meta.feeProgress = newFp;
    }
    if (out.meta.guestSource && out.meta.guestSource.byMonth) {
      for (const ym in out.meta.guestSource.byMonth) {
        const bm = out.meta.guestSource.byMonth[ym];
        if (bm && Array.isArray(bm.hotels)) bm.hotels = bm.hotels.filter(g => allowed.has(g.region) || (g.code && codes.has(g.code)));
      }
    }
  }
  return out;
}

// 按授权战区裁剪经营日历数据，并重新聚合集团/品牌日序列
function aggregateSeries(listOfSeries) {
  if (!listOfSeries || listOfSeries.length === 0) return [];
  const n = listOfSeries[0].length;
  const out = [];
  for (let i = 0; i < n; i++) {
    let available = 0, occupied = 0, overnightOcc = 0, revenue = 0;
    listOfSeries.forEach(series => {
      const d = series[i];
      available += d.available || 0;
      occupied += d.occupied || 0;
      overnightOcc += (d.overnight || 0) * (d.available || 0);
      revenue += d.revenue || 0;
    });
    const comprehensive = available > 0 ? occupied / available : 0;
    const overnight = available > 0 ? overnightOcc / available : 0;
    const adr = occupied > 0 ? revenue / occupied : 0;
    const revpar = available > 0 ? revenue / available : 0;
    out.push({
      date: listOfSeries[0][i].date,
      dow: listOfSeries[0][i].dow,
      available, occupied, revenue,
      comprehensive, overnight, adr, revpar
    });
  }
  return out;
}
function filterCalendarByRegions(D, regions) {
  if (!regions || regions.includes("*") || regions.length === 0) return D;
  const allowed = new Set(regions);
  const out = JSON.parse(JSON.stringify(D));
  // 1) 只保留授权战区的门店
  out.storeList = (D.storeList || []).filter(s => allowed.has(s.zone));
  const allowedCodes = new Set(out.storeList.map(s => s.code));
  // 2) 过滤门店序列
  const newStores = {};
  allowedCodes.forEach(code => { if (D.stores[code]) newStores[code] = D.stores[code]; });
  out.stores = newStores;
  // 3) 过滤战区序列
  const newZones = {};
  regions.forEach(z => { if (D.zones[z]) newZones[z] = D.zones[z]; });
  out.zones = newZones;
  // 4) 按剩余门店重新聚合品牌/集团日序列
  if (allowedCodes.size > 0) {
    const storeSeries = Array.from(allowedCodes).map(c => D.stores[c]);
    const brandMap = {};
    out.storeList.forEach(s => {
      if (!brandMap[s.brand]) brandMap[s.brand] = [];
      brandMap[s.brand].push(D.stores[s.code]);
    });
    out.brands = {};
    Object.keys(brandMap).forEach(b => { out.brands[b] = aggregateSeries(brandMap[b]); });
    out.days = aggregateSeries(storeSeries);
    if (out.meta) {
      out.meta.brands = Object.keys(out.brands);
      out.meta.zones = regions.slice();
      out.meta.nStores = out.storeList.length;
    }
  } else {
    out.brands = {};
    out.zones = {};
    out.days = [];
    if (out.meta) { out.meta.brands = []; out.meta.zones = []; out.meta.nStores = 0; }
  }
  return out;
}

// 强制正确顺序的刷新管线（漏跑任一都会导致数据残缺）
// 2026-07-24: 改为统一 runner `run_pipeline.py`，由 Python 在同一进程内顺序执行
// 全部脚本。原因是 Node.js 在 Windows 无控制台父进程下反复 execFile Python
// 子进程，运行若干次后会进入坏状态，子进程返回 code=1 且无 stdout/stderr。
const PIPELINE = [
  { s: "fetcher.py", label: "前置：采集层拉取最新接口数据（失败不阻断）" },
  { s: "build_data.py", label: "解析管理费达成数据（含新增月份）" },
  { s: "build_fee_progress.py", label: "注入管理费收取进度（创建月度记录）" },
  { s: "build_ops.py", label: "合并实际经营数据（PMS 经营简报）" },
  { s: "merge_touliu.py", label: "合并真实投流复盘数据" },
  { s: "build_fee_detail.py", label: "重建门店管理费明细（保底目标）" },
  { s: "build_guest_source.py", label: "重建客源结构（当年 byMonth）" },
  { s: "build_guest_2025.py", label: "重建客源结构（2025 byMonth）" },
  { s: "build_2025.py", label: "导入 2025 全年历史数据（必须最后，恢复同比）" },
  { s: "build_activity.py", label: "重建营销活动参与数据" },
  { s: "build_calendar.py", label: "重建门店经营日历数据（calendar_data.js）" },
  { s: "sync_deploy.py", label: "自动同步看板（含经营日历）到线上 deploy 并 push" }
];

const agg = require("./agg.js");

function readJSON(req) {
  return new Promise((resolve, reject) => {
    let buf = "";
    req.on("data", c => { buf += c; if (buf.length > 50 * 1024 * 1024) req.destroy(); });
    req.on("end", () => { try { resolve(JSON.parse(buf)); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function runPyOnce(script, py, onLog, subsetArg) {
  const exe = py === "venv" ? PY_VENV : PY_MGMT;
  const fullScript = path.join(ROOT, script);
  const args = [fullScript, ROOT];
  if (subsetArg) args.push(subsetArg);
  return new Promise((resolve, reject) => {
    console.log("[runPy] " + exe + " " + fullScript + (subsetArg ? " [" + subsetArg + "]" : "") + " (cwd=" + ROOT + ")");
    // 2026-07-24: 使用 stdio:'ignore' + windowsHide，避免 Node↔Python 管道句柄泄漏
    // （这是刷新若干次后 execFile 间歇性 code=1 且无输出的根因）。脚本日志走文件 refresh.log。
    execFile(exe, args, {
      cwd: ROOT,
      maxBuffer: 80 * 1024 * 1024,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      windowsHide: true,
      stdio: "ignore"
    },       (err, stdout, stderr) => {
        console.log("[runPy done] " + script + " code=" + (err ? err.code : 0));
        // 读取脚本写出的日志文件
        const logFile = path.join(ROOT, "refresh.log");
        let fileLog = "";
        try { fileLog = fs.readFileSync(logFile, "utf8"); } catch (e) {}
        const lines = fileLog.split(/\r?\n/).filter(l => l.trim().length);
        lines.forEach(l => onLog(l));
        // 2026-07-25 修复：Windows 无控制台常驻服务下，execFile Python 子进程
        // 会间歇性返回 code=1 但 Python 实际已跑成功（日志含 STATUS=OK）。
        // 改以 refresh.log 的 STATUS 哨兵为准判定成功，吸收 spawn 层抖动；
        // 仅当日志明确 STATUS=FAILED 或日志为空（进程根本没跑起来）才视为真正失败。
        const statusLine = lines.find(l => l.includes("[runner] STATUS=")) || "";
        const status = (statusLine.match(/STATUS=(\w+)/) || [])[1] || "";
        const genuineFail = status === "FAILED" || (err && !status);
        if (!genuineFail) {
          if (err) console.log("[runPy] 吸收 spawn 抖动(code=" + err.code + ")，日志判定成功(" + status + ")");
          resolve(stdout || "");
        } else {
          console.log("[runPy error] " + script + " err=" + JSON.stringify(err) + " status=" + status);
          const detail = `code=${err ? err.code : "?"} signal=${err ? err.signal : "?"} status=${status}`;
          reject(new Error(detail));
        }
      });
  });
}

async function runPy(script, py, onLog, subsetArg) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await runPyOnce(script, py, onLog, subsetArg);
    } catch (e) {
      lastErr = e;
      onLog("⚠️ " + script + " 第 " + attempt + " 次执行失败，" + (attempt < 2 ? "1秒后重试…" : "放弃"));
      if (attempt < 2) await sleep(1000);
    }
  }
  throw lastErr;
}

async function runPipeline(onLog, subset) {
  onLog("▶ 启动统一管线 runner，顺序执行子集 [" + (subset || "all") + "] …");
  await runPy("run_pipeline.py", "venv", onLog, subset);
}

// 自动刷新浏览器缓存：把所有 ?20YYYYMMx 的 token 整体提到新版本
function incLetter(s) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let arr = s.split("").map(c => chars.indexOf(c));
  let i = arr.length - 1;
  while (i >= 0) { arr[i]++; if (arr[i] < 26) break; arr[i] = 0; i--; }
  if (i < 0) arr = [0].concat(arr);
  return arr.map(x => chars[x]).join("");
}
function bumpTokens() {
  if (!fs.existsSync(INDEX_HTML)) return null;
  let html = fs.readFileSync(INDEX_HTML, "utf8");
  let max = "";
  const re = /(\?20\d{6})([a-z]*)\b/g; let m;
  while ((m = re.exec(html))) { if (m[2].length > max.length || (m[2].length === max.length && m[2] > max)) max = m[2]; }
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const newTok = ymd + (max === "" ? "a" : incLetter(max));
  const out = html.replace(/\?20\d{6}[a-z]*/g, "?" + newTok);
  fs.writeFileSync(INDEX_HTML, out, "utf8");
  return newTok;
}

// ---------- 自动刷新配置 ----------
function loadAutoCfg() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, "sources.json"), "utf8"));
    return {
      intervalMin: Math.max(1, parseInt(c.refreshIntervalMinutes || 10, 10)),
      autoRefresh: (c.autoRefresh !== false) && (process.env.MGMT_AUTOREFRESH !== "false")
    };
  } catch (e) {
    return { intervalMin: 10, autoRefresh: process.env.MGMT_AUTOREFRESH !== "false" };
  }
}

let refreshing = false;
let lastRefreshTs = 0;

async function doRefresh() {
  if (refreshing) return { ok: false, logs: ["已在刷新中，跳过"], ts: Date.now() };
  refreshing = true;
  const logs = [];
  try {
    logs.push("🔄 开始全量刷新，统一 runner 按强制顺序执行 " + PIPELINE.length + " 个步骤…");
    await runPipeline(l => logs.push(l));
    const tok = bumpTokens();
    // 同步 data.js -> data_latest.js（前端 index.html 实际加载 data_latest.js）
    try {
      if (fs.existsSync(DASH_JS)) { fs.copyFileSync(DASH_JS, DASH_LATEST); logs.push("🔑 已同步 data.js → data_latest.js"); }
    } catch (e) { logs.push("⚠️ 同步 data_latest 失败: " + e); }
    agg.reload();
    const meta = agg.meta();
    logs.push("✅ 完成！数据已更新，月份范围：" + meta.months.join(", ") + " | 酒店数：" + meta.hotels);
    lastRefreshTs = Date.now();
    return { ok: true, logs, months: meta.months, token: tok, ts: lastRefreshTs };
  } catch (e) {
    logs.push("❌ 执行出错：" + (e.message || e));
    return { ok: false, logs, ts: Date.now() };
  } finally { refreshing = false; }
}

// ---------- 数据源子集刷新（只跑对应脚本，一键推送线上） ----------
const SUBSET_NAMES = {
  calendar: "经营日历", activity: "营销活动", touliu: "投流复盘",
  guest: "客源结构", mgmtdata: "管理费相关数据", mgmt: "管理费达成(全量重建)", all: "全量"
};

async function doRefreshSubset(subset) {
  if (refreshing) return { ok: false, logs: ["已在刷新中，跳过"], ts: Date.now() };
  refreshing = true;
  const logs = [];
  try {
    const label = SUBSET_NAMES[subset] || subset || "all";
    logs.push("🔄 子集刷新 [" + label + "]：只跑对应脚本并自动同步线上…");
    await runPipeline(l => logs.push(l), subset);
    const tok = bumpTokens();
    // 同步 data.js -> data_latest.js（前端 index.html 实际加载 data_latest.js；calendar/activity 子集 data.js 不变，此步幂等无副作用）
    try {
      if (fs.existsSync(DASH_JS)) { fs.copyFileSync(DASH_JS, DASH_LATEST); logs.push("🔑 已同步 data.js → data_latest.js"); }
    } catch (e) { logs.push("⚠️ 同步 data_latest 失败: " + e); }
    agg.reload();
    const meta = agg.meta();
    logs.push("✅ 完成！数据已更新，月份范围：" + meta.months.join(", ") + " | 酒店数：" + meta.hotels);
    lastRefreshTs = Date.now();
    return { ok: true, logs, months: meta.months, token: tok, ts: lastRefreshTs };
  } catch (e) {
    logs.push("❌ 执行出错：" + (e.message || e));
    return { ok: false, logs, ts: Date.now() };
  } finally { refreshing = false; }
}

function sendJSON(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

// 静态托管 dashboard 资源（看板前端）—— 禁止直接读取数据文件，防泄露
const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2"
};
function serveDashboard(res, relPath) {
  // 阻断直接访问敏感数据文件
  if (/(?:^|\/)(data_latest\.js|data\.js|activity\.js|calendar_data\.js)$/.test(relPath)) { res.writeHead(403); return res.end("Forbidden"); }
  let p = path.join(DASHBOARD, relPath);
  if (relPath === "" || relPath === "/") p = INDEX_HTML;
  if (!p.startsWith(DASHBOARD)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.readFile(p, (e, d) => {
    if (e) { res.writeHead(404); return res.end("Not Found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(d);
  });
}
// 把看板首页的静态数据脚本替换为按权限裁剪的接口（仅 /board 生效，不改动原文件）
function serveBoard(res, u) {
  let html = fs.readFileSync(INDEX_HTML, "utf8");
  html = html.replace('src="js/data_latest.js"', 'src="/api/data"');
  html = html.replace('src="js/activity.js', 'src="/api/activity');
  html = html.replace('src="js/calendar_data.js"', 'src="/api/calendar"');
  // 注入当前用户信息，供前端判断区域账号权限（storeadv 等模块按此限制分析对象）
  const userScript = '<script>window.__USER__=' + JSON.stringify(publicUser(u)) + ';</script>';
  html = html.replace(/<head[^>]*>/i, m => m + '\n' + userScript);
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" });
  res.end(html);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, "http://localhost:" + PORT);
  console.log(new Date().toLocaleTimeString(), req.method, url.pathname);

  // ---------- 看板前端托管（实时模式入口，未登录跳登录） ----------
  if (req.method === "GET" && (url.pathname === "/board" || url.pathname === "/board/")) {
    const u = sessionUser(req);
    if (!u) { res.writeHead(302, { Location: "/login.html" }); return res.end(); }
    return serveBoard(res, u);
  }
  if (req.method === "GET" && (url.pathname.startsWith("/js/") || url.pathname.startsWith("/css/") || url.pathname.startsWith("/libs/"))) {
    return serveDashboard(res, url.pathname);
  }

  // ---------- 登录页 / 管理后台 ----------
  if (req.method === "GET" && url.pathname === "/login.html") {
    return fs.readFile(path.join(PUBLIC, "login.html"), (e, d) => {
      if (e) { res.writeHead(500); return res.end("无法读取登录页"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(d);
    });
  }
  if (req.method === "GET" && url.pathname === "/admin.html") {
    const u = sessionUser(req);
    if (!u) { res.writeHead(302, { Location: "/login.html" }); return res.end(); }
    if (!u.admin) { res.writeHead(403); return res.end("需要管理员权限"); }
    return fs.readFile(path.join(PUBLIC, "admin.html"), (e, d) => {
      if (e) { res.writeHead(500); return res.end("无法读取管理后台"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(d);
    });
  }

  // ---------- 根路径直接进看板（权限版入口） ----------
  if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
    return res.writeHead(302, { Location: "/board" }).end();
  }

  // ---------- 控制台页面 ----------
  if (req.method === "GET" && url.pathname === "/console.html") {
    return fs.readFile(path.join(PUBLIC, "console.html"), (e, d) => {
      if (e) { res.writeHead(500); return res.end("无法读取控制台页面"); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(d);
    });
  }
  if (req.method === "GET" && url.pathname === "/app.js") {
    return fs.readFile(path.join(PUBLIC, "app.js"), (e, d) => {
      if (e) { res.writeHead(500); return res.end(); }
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" }); res.end(d);
    });
  }

  // ---------- 健康检查 ----------
  if (req.method === "GET" && url.pathname === "/api/health") {
    return sendJSON(res, 200, { ok: true, ts: Date.now(), service: "管理费门店数据接口" });
  }

  // ============ 账号权限 API ============
  // 登录
  if (req.method === "POST" && url.pathname === "/api/login") {
    try {
      const b = await readJSON(req);
      const u = findUser(b.username);
      if (!u || u.hash !== hashPw(u.salt, b.password || "")) return sendJSON(res, 401, { error: "用户名或密码错误" });
      const tok = newToken();
      SESSIONS[tok] = { username: u.username, ts: Date.now() };
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": "mgmt_token=" + tok + "; " + COOKIE_OPTS });
      return res.end(JSON.stringify({ ok: true, user: { username: u.username, admin: !!u.admin, regions: u.regions } }));
    } catch (e) { return sendJSON(res, 400, { error: String(e) }); }
  }
  // 登出
  if (req.method === "POST" && url.pathname === "/api/logout") {
    const u = sessionUser(req);
    if (u) { for (const t in SESSIONS) if (SESSIONS[t].username === u.username) delete SESSIONS[t]; }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Set-Cookie": "mgmt_token=; " + COOKIE_OPTS + "; Max-Age=0" });
    return res.end(JSON.stringify({ ok: true }));
  }
  // 当前用户
  if (req.method === "GET" && url.pathname === "/api/me") {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    return sendJSON(res, 200, { username: u.username, admin: !!u.admin, regions: u.regions });
  }
  // 按权限裁剪后的看板数据（替换原 data_latest.js）
  if (req.method === "GET" && url.pathname === "/api/data") {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    try {
      const D = parseDataFile(DASH_JS);
      const D2 = filterByRegions(D, u.regions);
      const js = "window.DASHBOARD_DATA = " + JSON.stringify(D2) + ";";
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "private, no-store" });
      return res.end(js);
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }
  // 按权限裁剪后的活动数据（替换原 activity.js）
  if (req.method === "GET" && url.pathname === "/api/activity") {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    try {
      const A = parseDataFile(ACTIVITY_JS);
      let out = A;
      if (!u.regions.includes("*") && u.regions.length) {
        const allowed = new Set(u.regions);
        out = JSON.parse(JSON.stringify(A));
        if (out.stores) out.stores = out.stores.filter(s => allowed.has(s.region));
        if (out.detail) out.detail = out.detail.filter(s => allowed.has(s.region));
        if (Array.isArray(out.regions)) out.regions = out.regions.filter(r => allowed.has(r));
      }
      const js = "window.ACTIVITY_DATA = " + JSON.stringify(out) + ";";
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "private, no-store" });
      return res.end(js);
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }
  // 按权限裁剪后的经营日历数据（替换原 calendar_data.js）
  if (req.method === "GET" && url.pathname === "/api/calendar") {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    try {
      const C = parseDataFile(CALENDAR_JS);
      const C2 = filterCalendarByRegions(C, u.regions);
      const js = "window.CALENDAR_DATA = " + JSON.stringify(C2) + ";";
      res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "private, no-store" });
      return res.end(js);
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }
  // 用户列表（管理员）
  if (req.method === "GET" && url.pathname === "/api/users") {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    if (!u.admin) return sendJSON(res, 403, { error: "需要管理员权限" });
    return sendJSON(res, 200, { users: loadUsers().map(publicUser) });
  }
  // 创建用户（管理员）
  if (req.method === "POST" && url.pathname === "/api/users") {
    const u = sessionUser(req);
    if (!u || !u.admin) return sendJSON(res, 403, { error: "需要管理员权限" });
    try {
      const b = await readJSON(req);
      if (!b.username || !b.password) return sendJSON(res, 400, { error: "用户名与密码必填" });
      const list = loadUsers();
      if (list.find(x => x.username === b.username)) return sendJSON(res, 400, { error: "用户名已存在" });
      const salt = crypto.randomBytes(8).toString("hex");
      const rec = { username: b.username, salt, hash: hashPw(salt, b.password), regions: Array.isArray(b.regions) && b.regions.length ? b.regions : ["*"], admin: !!b.admin, note: b.note || "" };
      list.push(rec); saveUsers(list);
      return sendJSON(res, 200, { ok: true, user: publicUser(rec) });
    } catch (e) { return sendJSON(res, 400, { error: String(e) }); }
  }
  // 修改 / 删除用户（管理员；非管理员仅能改自己密码）
  if ((req.method === "PUT" || req.method === "DELETE") && url.pathname.startsWith("/api/users/")) {
    const u = sessionUser(req);
    if (!u) return sendJSON(res, 401, { error: "未登录" });
    const name = decodeURIComponent(url.pathname.split("/").pop());
    const list = loadUsers();
    const f = list.find(x => x.username === name);
    if (!f) return sendJSON(res, 404, { error: "用户不存在" });
    if (req.method === "DELETE") {
      if (!u.admin) return sendJSON(res, 403, { error: "需要管理员权限" });
      if (name === "admin") return sendJSON(res, 400, { error: "不能删除管理员" });
      saveUsers(list.filter(x => x.username !== name));
      for (const t in SESSIONS) if (SESSIONS[t].username === name) delete SESSIONS[t];
      return sendJSON(res, 200, { ok: true });
    }
    // PUT
    if (!u.admin && u.username !== name) return sendJSON(res, 403, { error: "无权限" });
    try {
      const b = await readJSON(req);
      if (u.admin && Array.isArray(b.regions) && b.regions.length) f.regions = b.regions;
      if (u.admin && typeof b.admin === "boolean") f.admin = b.admin;
      if (typeof b.note === "string") f.note = b.note;
      if (b.password) { f.salt = crypto.randomBytes(8).toString("hex"); f.hash = hashPw(f.salt, b.password); }
      saveUsers(list);
      return sendJSON(res, 200, { ok: true, user: publicUser(f) });
    } catch (e) { return sendJSON(res, 400, { error: String(e) }); }
  }

  // ---------- 数据版本（前端轮询用，data.js 修改时间） ----------
  if (req.method === "GET" && url.pathname === "/api/version") {
    let ver = 0;
    try { ver = fs.statSync(DASH_JS).mtimeMs; } catch (e) {}
    return sendJSON(res, 200, { version: ver, lastRefresh: lastRefreshTs, refreshing: refreshing });
  }

  // ---------- 数据状态 ----------
  if (req.method === "GET" && url.pathname === "/api/status") {
    try { agg.reload(); return sendJSON(res, 200, agg.meta()); }
    catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }

  // ---------- 上传文件（base64） ----------
  if (req.method === "POST" && url.pathname === "/api/upload") {
    try {
      const body = await readJSON(req);
      const buf = Buffer.from(body.data, "base64");
      let target;
      if (body.type === "manage") target = MANAGE_XLSX;
      else if (body.type === "touliu") {
        if (!fs.existsSync(TOULIU_DIR)) fs.mkdirSync(TOULIU_DIR, { recursive: true });
        target = path.join(TOULIU_DIR, path.basename(body.filename || "投流数据.xlsx"));
      } else if (body.type === "ops") {
        if (!fs.existsSync(OPS_DIR)) fs.mkdirSync(OPS_DIR, { recursive: true });
        target = path.join(OPS_DIR, path.basename(body.filename || "经营数据.xlsx"));
      } else return sendJSON(res, 400, { error: "未知类型" });
      fs.writeFileSync(target, buf);
      return sendJSON(res, 200, { ok: true, saved: target, bytes: buf.length });
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }

  // ---------- 一键全量刷新（fetcher 前置 + 完整管线 + 自动同步前端） ----------
  if (req.method === "POST" && (url.pathname === "/api/refresh" || url.pathname === "/api/run")) {
    const result = await doRefresh();
    return sendJSON(res, 200, result);
  }

  // ---------- 数据源子集刷新（按数据源单独刷新并推送） ----------
  if (req.method === "POST" && url.pathname === "/api/refresh-subset") {
    try {
      const body = await readJSON(req);
      const subset = (body && body.subset) || "all";
      const result = await doRefreshSubset(subset);
      return sendJSON(res, 200, result);
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }

  // ---------- 对外只读数据 API ----------
  if (req.method === "GET" && url.pathname.startsWith("/api/")) {
    try {
      agg.reload();
      const q = url.searchParams;
      const y = parseInt(q.get("y") || "2026", 10);
      const m1 = parseInt(q.get("m1") || "1", 10);
      const m2 = parseInt(q.get("m2") || "6", 10);
      let limit = parseInt(q.get("limit") || "0", 10);
      const ep = url.pathname.replace("/api/", "");
      let out;
      switch (ep) {
        case "overview": out = agg.overview(y, m1, m2); break;
        case "yoy": out = agg.yoy(y, m1, m2); break;
        case "region": out = agg.byRegion(y, m1, m2); break;
        case "brand": out = agg.byBrand(y, m1, m2); break;
        case "stores": out = agg.stores(y, m1, m2, limit); break;
        case "touliu": out = agg.touliu(y, m1, m2); break;
        case "guest": out = agg.guest(y, m1, m2); break;
        case "activity": out = agg.activitySummary(); break;
        case "anomalies": out = agg.anomalies(agg.monthsRange(y, m1, m2).filter(m => agg.data().D.meta.months.includes(m)), agg.monthsRange(y - 1, m1, m2).filter(m => agg.data().D.meta.months.includes(m))); break;
        default: return sendJSON(res, 404, { error: "未知端点 " + ep });
      }
      return sendJSON(res, 200, out);
    } catch (e) { return sendJSON(res, 500, { error: String(e) }); }
  }

  res.writeHead(404); res.end("Not Found");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("管理费门店数据接口服务已启动，监听 0.0.0.0:" + PORT);
  console.log("（云服务器请在安全组/防火墙放通该端口，公网用 http://<服务器公网IP>:" + PORT + " 访问）");
  console.log("  看板(需登录)：http://localhost:" + PORT + "/board");
  console.log("  登录页：http://localhost:" + PORT + "/login.html    管理后台(admin)：http://localhost:" + PORT + "/admin.html");
  console.log("  一键刷新：POST " + PORT + "/api/refresh    数据API：GET " + PORT + "/api/overview?y=2026&m1=1&m2=6");
  const cfg = loadAutoCfg();
  if (cfg.autoRefresh) {
    console.log("⏱ 自动刷新已启用，每 " + cfg.intervalMin + " 分钟一次");
    setTimeout(() => { doRefresh(); }, 8000);
    setInterval(() => { doRefresh(); }, cfg.intervalMin * 60000);
  } else {
    console.log("⏱ 自动刷新已关闭（设 autoRefresh=true 或 MGMT_AUTOREFRESH=1 开启）");
  }
  if (!process.env.MGMT_NOOPEN && process.platform === "win32") {
    const { spawn } = require("child_process");
    try { spawn("cmd", ["/c", "start", "", "http://localhost:" + PORT + "/console.html"], { detached: true, stdio: "ignore" }).unref(); }
    catch (e) { console.log("自动打开浏览器失败，请手动访问 http://localhost:" + PORT + "/console.html"); }
  }
});
