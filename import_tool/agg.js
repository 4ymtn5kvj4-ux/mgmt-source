// import_tool/agg.js — 看板数据对外聚合层
// 公式严格复用 _analyze.js（已与看板/PPT锚点 管理费完成率81.9% 对齐验证）
const fs = require('fs');
const path = require('path');

// 兼容两种布局：本地开发时 agg.js 在 import_tool/ 子目录；部署包中 agg.js 与 dashboard/ 同级
const ROOT = fs.existsSync(path.join(__dirname, 'dashboard')) ? __dirname : path.resolve(__dirname, '..');
const DATA_JS = path.join(ROOT, 'dashboard/js/data.js');
const ACT_JS = path.join(ROOT, 'dashboard/js/activity.js');

let _cache = null; // { D, ACT, loadedAt }

function load() {
  delete require.cache[require.resolve(DATA_JS)];
  try { delete require.cache[require.resolve(ACT_JS)]; } catch (e) {}
  global.window = {};
  require(DATA_JS);
  try { require(ACT_JS); } catch (e) {
    global.window.ACTIVITY_DATA = { stores: [], categories: [], activityNames: [], actCat: {}, regions: [] };
  }
  _cache = {
    D: global.window.DASHBOARD_DATA,
    ACT: global.window.ACTIVITY_DATA || { stores: [] },
    loadedAt: Date.now()
  };
  return _cache;
}

function data() { return _cache || load(); }
function reload() { return load(); }

// ---------- helpers ----------
function daysIn(ym) { const y = Math.floor(ym / 100), mo = ym % 100; return new Date(y, mo, 0).getDate(); }
function opened2026(h) { if (!h.open) return false; const y = parseInt(h.open.slice(0, 4)); return y === 2026; }
function openYear(h) { if (!h.open) return null; const y = parseInt(h.open.slice(0, 4)); return /^\d{4}$/.test('' + y) ? y : null; }
function monthsInYear(y) { return (data().D.meta.months || []).filter(m => Math.floor(m / 100) === y).sort((a, b) => a - b); }
function monthsRange(y, m1, m2) {
  const out = [];
  for (let m = m1; m <= m2; m++) out.push(y * 100 + m);
  return out;
}

// ---------- 单店按月聚合（核心，复刻 _analyze.js） ----------
function aggHotelMonths(h, months) {
  let target = 0, actual = 0, rev = 0, tbud = 0, tspend = 0, tbrought = 0, tcompSpend = 0;
  let occW = 0, availW = 0, adrW = 0;
  const rooms = h.rooms || 0;
  const skipBudget = opened2026(h);
  const openYM = h.open ? parseInt(h.open.slice(0, 7).replace(/-/g, '')) : 0;
  const openDay = h.open ? parseInt(h.open.slice(8, 10)) : 1;
  months.forEach(m => {
    const mm = h.monthly.find(x => x.m === m);
    if (!mm) return;
    target += mm.target || 0; actual += mm.actual || 0;
    tbud += skipBudget ? 0 : (mm.tbudget || 0);
    tspend += mm.tspend || 0;
    tbrought += mm.tbrought || 0;
    tcompSpend += skipBudget ? 0 : (mm.tspend || 0);
    if (mm.op && (mm.op.occ != null || mm.op.adr != null || mm.op.totalRev != null)) {
      rev += mm.op.totalRev || 0;
      const avail = mm.op.availRooms || 0, sold = mm.op.occRooms || 0;
      if (avail > 0 && sold >= 0) { availW += avail; occW += sold; if (mm.op.adr != null) adrW += mm.op.adr * sold; }
    } else {
      rev += mm.rev || 0;
      const d = daysIn(m);
      if (m >= openYM && mm.occ != null && rooms > 0 && d > 0) {
        let availDays = d;
        if (m === openYM) { availDays = d - openDay + 1; if (availDays < 0) availDays = 0; }
        const avail = rooms * availDays, sold = mm.occ * avail;
        availW += avail; occW += sold; if (mm.adr != null) adrW += mm.adr * sold;
      }
    }
  });
  const occ = availW > 0 ? Math.min(1, Math.max(0, occW / availW)) : null;
  const adr = occW > 0 ? adrW / occW : null;
  const revpar = (occ != null && adr != null) ? occ * adr : null;
  const rate = target > 0 ? actual / target : null;
  const troi = tspend > 0 ? tbrought / tspend : null;
  const tcomp = tbud > 0 ? tcompSpend / tbud : null;
  return { target, actual, rev, occW, availW, adrW, occ, adr, revpar, rate, tbud, tspend, tbrought, troi, tcomp, tcompSpend };
}

// ---------- 分组聚合 ----------
function groupAgg(hotels, months) {
  let target = 0, actual = 0, rev = 0, occW = 0, availW = 0, adrW = 0, tbud = 0, tspend = 0, tbrought = 0, tcompSpend = 0;
  hotels.forEach(h => {
    const a = aggHotelMonths(h, months);
    target += a.target; actual += a.actual; rev += a.rev;
    occW += a.occW; availW += a.availW; adrW += a.adrW;
    tbud += a.tbud; tspend += a.tspend; tbrought += a.tbrought; tcompSpend += a.tcompSpend;
  });
  const occ = availW > 0 ? Math.min(1, Math.max(0, occW / availW)) : null;
  const adr = occW > 0 ? adrW / occW : null;
  const revpar = (occ != null && adr != null) ? occ * adr : null;
  return {
    target, actual, rev, occ, adr, revpar,
    rate: target > 0 ? actual / target : null,
    tbud, tspend, tbrought,
    troi: tspend > 0 ? tbrought / tspend : null,
    tcomp: tbud > 0 ? tcompSpend / tbud : null,
    n: hotels.length
  };
}

// ---------- 投流渠道聚合 ----------
function channelAgg(hotels, months) {
  const map = {};
  hotels.forEach(h => {
    const skip = opened2026(h);
    h.monthly.forEach(mm => {
      if (!months.includes(mm.m)) return;
      const ch = mm.tchannels || {};
      Object.keys(ch).forEach(name => {
        const c = ch[name];
        const t = map[name] || (map[name] = { budget: 0, spend: 0, output: 0, compSpend: 0 });
        t.budget += skip ? 0 : (c.budget || 0);
        t.spend += (c.spend || 0);
        t.output += (c.output || 0);
        t.compSpend += skip ? 0 : (c.spend || 0);
      });
    });
  });
  let ob = 0, os = 0, oo = 0, ocs = 0;
  Object.keys(map).forEach(c => { if (c === 'OTA') return; ob += map[c].budget || 0; os += map[c].spend || 0; oo += map[c].output || 0; ocs += map[c].compSpend || 0; });
  if (ob || os || oo) map['OTA'] = { budget: ob, spend: os, output: oo, compSpend: ocs };
  return Object.keys(map).map(name => {
    const t = map[name];
    return {
      channel: name, budget: t.budget, spend: t.spend, output: t.output,
      comp: t.budget > 0 ? t.compSpend / t.budget : null,
      roi: (t.spend > 0 && t.output > 0) ? t.output / t.spend : null
    };
  }).sort((a, b) => b.spend - a.spend);
}

// ---------- 客源结构聚合 ----------
function guestAgg(months) {
  const occ = {}, rev = {};
  months.forEach(ym => {
    const entry = data().D.meta.guestSource.byMonth['' + ym];
    if (!entry) return;
    (entry.hotels || []).forEach(h => {
      const g = h.gran || {};
      Object.keys(g).forEach(ch => {
        const v = g[ch];
        occ[ch] = (occ[ch] || 0) + (v.occ || 0);
        rev[ch] = (rev[ch] || 0) + (v.rev || 0);
      });
    });
  });
  const res = {};
  Object.keys(rev).forEach(ch => { res[ch] = { occ: occ[ch] || 0, rev: rev[ch] || 0 }; });
  // 计算占比
  let totOcc = 0, totRev = 0;
  Object.keys(res).forEach(ch => { totOcc += res[ch].occ; totRev += res[ch].rev; });
  Object.keys(res).forEach(ch => {
    res[ch].occShare = totOcc > 0 ? res[ch].occ / totOcc : null;
    res[ch].revShare = totRev > 0 ? res[ch].rev / totRev : null;
  });
  return { channels: res, totOcc, totRev };
}

// ---------- 单店行（双年） ----------
function storeRows(monthsCur, monthsPrev) {
  const D = data().D;
  return D.hotels.map(h => {
    const a26 = aggHotelMonths(h, monthsCur), a25 = monthsPrev ? aggHotelMonths(h, monthsPrev) : null;
    return {
      code: h.id, name: h.name, region: h.region, brand: h.brand, open: h.open, openYear: openYear(h), rooms: h.rooms,
      target: a26.target, actual: a26.actual, rate: a26.rate,
      rev: a26.rev, occ: a26.occ, adr: a26.adr, revpar: a26.revpar,
      tbud: a26.tbud, tspend: a26.tspend, tbrought: a26.tbrought, troi: a26.troi, tcomp: a26.tcomp,
      prev: a25 ? { target: a25.target, actual: a25.actual, rate: a25.rate, rev: a25.rev, occ: a25.occ, adr: a25.adr } : null
    };
  });
}

// ---------- 异常检测 ----------
function anomalies(monthsCur, monthsPrev) {
  const rows = storeRows(monthsCur, monthsPrev);
  const feeDrop = rows.filter(r => r.prev && r.prev.target > 0 && r.prev.rate != null && r.rate != null && r.target > 0)
    .map(r => ({ ...r, delta: r.rate - r.prev.rate }))
    .filter(r => r.delta < -0.15).sort((a, b) => a.delta - b.delta);
  const lowOcc = rows.filter(r => r.occ != null && r.occ < 0.55).sort((a, b) => a.occ - b.occ);
  const lowRoi = rows.filter(r => r.tspend > 20000 && r.troi != null && r.troi < 2).sort((a, b) => a.troi - b.troi);
  const lowComp = rows.filter(r => r.tbud > 0 && r.tcomp != null && r.tcomp < 0.5).sort((a, b) => a.tcomp - b.tcomp);
  const flagged = {};
  const add = (r, flag) => { flagged[r.code] = flagged[r.code] || { code: r.code, name: r.name, region: r.region, flags: [] }; if (!flagged[r.code].flags.includes(flag)) flagged[r.code].flags.push(flag); };
  feeDrop.forEach(r => add(r, '管理费完成率下降>15pt'));
  lowOcc.forEach(r => add(r, 'OCC<55%'));
  lowRoi.forEach(r => add(r, '投流ROI<2'));
  lowComp.forEach(r => add(r, '投流完成率<50%'));
  const cross = Object.values(flagged).filter(x => x.flags.length >= 2).sort((a, b) => b.flags.length - a.flags.length);
  return {
    feeDrop: feeDrop.slice(0, 25), feeDropCount: feeDrop.length,
    lowOcc: lowOcc.slice(0, 25), lowOccCount: lowOcc.length,
    lowRoi: lowRoi.slice(0, 25), lowRoiCount: lowRoi.length,
    lowComp: lowComp.slice(0, 25), lowCompCount: lowComp.length,
    cross, crossCount: cross.length
  };
}

// ---------- 数字规整（避免超大JSON） ----------
function r4(o) { if (typeof o === 'number') return Math.round(o * 10000) / 10000; if (Array.isArray(o)) return o.map(r4); if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = r4(o[k]); return r; } return o; }
function r2(o) { if (typeof o === 'number') return Math.round(o * 100) / 100; if (Array.isArray(o)) return o.map(r2); if (o && typeof o === 'object') { const r = {}; for (const k in o) r[k] = r2(o[k]); return r; } return o; }

// ---------- 对外 API 友好封装 ----------
function overview(y, m1, m2) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const g = groupAgg(data().D.hotels, months);
  return r4({ year: y, months, ...g });
}

function yoy(y, m1, m2) {
  const cur = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const prev = monthsRange(y - 1, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const D = data().D;
  const regions = [], brands = [];
  const regSet = {}, brSet = {};
  D.hotels.forEach(h => { if (h.region) regSet[h.region] = 1; if (h.brand) brSet[h.brand] = 1; });
  Object.keys(regSet).forEach(r => {
    const hs = D.hotels.filter(h => h.region === r);
    regions.push({ region: r, n: hs.length, cur: groupAgg(hs, cur), prev: groupAgg(hs, prev) });
  });
  Object.keys(brSet).forEach(b => {
    const hs = D.hotels.filter(h => h.brand === b);
    brands.push({ brand: b, n: hs.length, cur: groupAgg(hs, cur), prev: groupAgg(hs, prev) });
  });
  regions.sort((a, b) => b.cur.actual - a.cur.actual);
  brands.sort((a, b) => b.cur.actual - a.cur.actual);
  return r4({ year: y, months: cur, prevMonths: prev, group: { cur: groupAgg(D.hotels, cur), prev: groupAgg(D.hotels, prev) }, regions, brands });
}

function byRegion(y, m1, m2) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const prev = monthsRange(y - 1, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const D = data().D; const regSet = {};
  D.hotels.forEach(h => { if (h.region) regSet[h.region] = 1; });
  const out = Object.keys(regSet).map(r => {
    const hs = D.hotels.filter(h => h.region === r);
    return { region: r, n: hs.length, cur: groupAgg(hs, months), prev: groupAgg(hs, prev) };
  });
  out.sort((a, b) => b.cur.actual - a.cur.actual);
  return r4({ year: y, months, regions: out });
}

function byBrand(y, m1, m2) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const prev = monthsRange(y - 1, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const D = data().D; const brSet = {};
  D.hotels.forEach(h => { if (h.brand) brSet[h.brand] = 1; });
  const out = Object.keys(brSet).map(b => {
    const hs = D.hotels.filter(h => h.brand === b);
    return { brand: b, n: hs.length, cur: groupAgg(hs, months), prev: groupAgg(hs, prev) };
  });
  out.sort((a, b) => b.cur.actual - a.cur.actual);
  return r4({ year: y, months, brands: out });
}

function stores(y, m1, m2, limit) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const prev = monthsRange(y - 1, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  let rows = storeRows(months, prev);
  if (limit && limit > 0) rows = rows.slice(0, limit);
  return r4({ year: y, months, count: rows.length, stores: rows });
}

function touliu(y, m1, m2) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  return r4({ year: y, months, channels: channelAgg(data().D.hotels, months) });
}

function guest(y, m1, m2) {
  const months = monthsRange(y, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  const prev = monthsRange(y - 1, m1, m2).filter(m => (data().D.meta.months || []).includes(m));
  return r4({ year: y, months, cur: guestAgg(months), prev: guestAgg(prev) });
}

function activitySummary() {
  const ACT = data().ACT;
  const cats = ['group', 'ota', 'ctrip', 'meituan', 'fliggy', 'member', 'douyin'];
  const byCat = {};
  cats.forEach(c => {
    let t = 0, j = 0;
    (ACT.stores || []).forEach(s => { const p = s.p && s.p[c]; if (p) { t += p.t || 0; j += p.j || 0; } });
    byCat[c] = { t, j, rate: t > 0 ? j / t : null };
  });
  return r4({ source: ACT.source, generated: ACT.generated, stores: (ACT.stores || []).length, byCat });
}

function meta() {
  const D = data().D;
  return {
    months: D.meta.months,
    hotels: D.hotels.length,
    source: D.meta.source,
    touliuSource: D.meta.touliuSource,
    loadedAt: _cache ? _cache.loadedAt : null
  };
}

module.exports = {
  load, data, reload, monthsInYear, monthsRange,
  aggHotelMonths, groupAgg, channelAgg, guestAgg, storeRows, anomalies,
  overview, yoy, byRegion, byBrand, stores, touliu, guest, activitySummary, meta, r2, r4
};
