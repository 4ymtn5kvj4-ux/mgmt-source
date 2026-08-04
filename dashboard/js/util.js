/* ============ Utility & State ============ */
const D = window.DASHBOARD_DATA;
const META = D.meta;
const ALL_MONTHS = D.meta.months;

/* 门店名称 / 品牌 / 区域 统一以「门店经营日历」最新快照为准（按门店代码匹配覆盖）。
   build_calendar.py 已按最新日期 Excel 覆盖 name/brand/zone，故看板侧以 CALENDAR_DATA.storeList 为权威，
   解决看板与经营日历品牌/区域/名称不一致（如 欢致/希顾 偏差）。 */
if (window.CALENDAR_DATA && Array.isArray(window.CALENDAR_DATA.storeList)) {
  const calMeta = {};
  window.CALENDAR_DATA.storeList.forEach(function (s) {
    if (s && s.code) calMeta[s.code] = s;
  });
  D.hotels.forEach(function (h) {
    const c = calMeta[h.id];
    if (c) {
      if (c.name)  h.name   = c.name;
      if (c.brand) h.brand  = c.brand;
      if (c.zone)  h.region = c.zone;   // 看板用 region 字段，经营日历用 zone 字段
    }
  });
}

const REGIONS = [...new Set(D.hotels.map(h => h.region))];
const BRANDS = [...new Set(D.hotels.map(h => h.brand))];

const state = {
  year: 2026,
  month: [],              // empty = 全部（多选 ym 数组）
  regions: [],           // empty = all
  brands: [],            // empty = all
  search: '',
  status: 'all',
  openMonths: [],        // 开业时间多选 ['YYYY-MM', ...]，空=全部
  page: 'home',
  sortKey: 'rev',
  sortDir: 'desc',
  seg: 'new',           // 'new' = 2026年开业新店 | 'old' = 2026年前存量店 | 'yoy' = 存量店同比分析
  noDrill: null,        // {dim:'region'|'brand', key} 新店与存量店页内下钻
  yoyDrill: null         // {dim:'region'|'brand', key} 同比分析页内下钻
};

/* ---- formatters ---- */
function fmt(n, dec = 0) {
  if (n == null || isNaN(n)) return '—';
  return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtMoney(n, dec = 0) { return '¥' + fmt(n, dec); }
function pct(n, dec = 1) { if (n == null || isNaN(n)) return '—'; return (n * 100).toFixed(dec) + '%'; }
/* 出租率允许 >100%：源表超售/加床口径下 occ 真实可超过 1（与经营日历一致），不再夹取上限；
   仅对 null/NaN/负数等异常值做下限保护，避免失真。 */
function safeOcc(v) { return (v == null || isNaN(v)) ? null : Math.max(0, v); }
function monthLabel(m) {
  const y = Math.floor(m / 100), mo = m % 100;
  const multi = ALL_MONTHS.some(x => Math.floor(x / 100) !== y);
  return multi ? (y + '年' + mo + '月') : (mo + '月');
}
function scopeMonthLabels() { return scopeMonths().map(monthLabel); }

/* ---- scope & filters ---- */
function scopeMonths() {
  const m = state.month;
  if (!Array.isArray(m) || m.length === 0) return ALL_MONTHS.slice();
  return m.map(v => +v).filter(v => v >= 202501 && v <= 202712);
}

function passFilter(h) {
  if (state.regions.length && !state.regions.includes(h.region)) return false;
  if (state.brands.length && !state.brands.includes(h.brand)) return false;
  if (state.status !== 'all' && h.status !== state.status) return false;
  if (state.openMonths && state.openMonths.length) {
    const open = h.open;
    if (!open) return false;             // 缺开业日期的店在筛选开启时排除
    const ym = open.slice(0, 7);
    if (state.openMonths.indexOf(ym) < 0) return false;
  }
  if (state.search) {
    const s = state.search.toLowerCase();
    if (!(h.name.toLowerCase().includes(s) || h.id.toLowerCase().includes(s))) return false;
  }
  // 排除空壳/筹备未开业门店（无房量数据，rooms 为 null/0）
  // 仅对当年及以后生效；历史年份（如2025）放宽，因部分老店有管理费但缺房量字段
  if (state.year >= 2026 && !(h.rooms != null && h.rooms > 0)) {
    // 例外：有管理费进度数据（预算或实收）的门店，即使 rooms 为空，仍应纳入首页
    // 管理费目标/达成计算，与「管理费收取追踪」页保持一致，避免目标被静默踢除。
    if (!(h.fpMgtTgt != null || h.fpMgtAct != null)) return false;
  }
  return true;
}
function filteredHotels() { return D.hotels.filter(passFilter); }

/* housekeeping: days per month (for room-night weighting) */
function daysIn(m) {
  const mo = m % 100;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] || 30;
}

/* 2026年新开业门店判定：开业日期年份 == 2026。
   业务口径（投流ROI分析）：这些新店的【投流预算】不计入汇总，
   但其【实际投入】与【带来收入/产出】仍照常计入（预算基数排除，投产口径全量）。 */
function opened2026(h) { return ((h && h.open) || '').slice(0, 4) === '2026'; }

/* 参考日期：跟随月份筛选。
   取当前 scopeMonths() 中【最大的月份】，算到该月【月底】，但不晚于真实今天
   （避免把店龄算到未来）。
   例：筛选 1-6月 → 参考 = 2026-06-30；筛选仅 3月 → 2026-03-31；
       不选(全部, 最大=202607) → min(2026-07-31, 今天)。 */
function refDate() {
  const ms = scopeMonths();
  if (!ms.length) return new Date();
  const maxYM = Math.max.apply(null, ms);
  const y = Math.floor(maxYM / 100), mo = maxYM % 100;
  const end = new Date(y, mo, 0);   // day=0 → 上一月最后一天 = 本月末
  const today = new Date();
  return end > today ? today : end;
}

/* full years elapsed from an opening date (YYYY-MM-DD) to a reference date.
   默认 ref = refDate()（跟随月份筛选的参考日）；也可显式传入。
   Returns null if the date is missing/invalid. */
function yearsSince(openStr, ref) {
  if (!openStr) return null;
  const d = new Date(openStr);
  if (isNaN(d.getTime())) return null;
  const now = ref || refDate();
  let y = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) y--;
  return y;
}

/* 当前登录用户信息（deploy /board 入口由 server.js 注入 window.__USER__；本地 8080 未注入则视为管理员） */
const CURRENT_USER = (typeof window !== 'undefined' && window.__USER__) || null;
function isAdminUser() {
  if (!CURRENT_USER) return true;                       // 本地开发模式：无用户限制
  return !!CURRENT_USER.admin && CURRENT_USER.regions && CURRENT_USER.regions.indexOf('*') >= 0;
}
function userAllowedRegions() {
  if (!CURRENT_USER || !CURRENT_USER.regions) return [];
  return CURRENT_USER.regions.filter(function (r) { return r !== '*'; });
}
function isRegionRestricted() {
  return CURRENT_USER && CURRENT_USER.regions && CURRENT_USER.regions.indexOf('*') < 0 && CURRENT_USER.regions.length > 0;
}

/* aggregate one hotel over scoped months.
   OCC / ADR / RevPAR are aggregated by ROOM-NIGHTS (房量 × 天数), the hotel-industry
   standard — NOT by revenue (a high-ADR/large hotel must not dominate the average). */
function aggHotel(h) {
  const ms = scopeMonths();
  // ---- 管理费目标/达成 ----
  // 跨年份时必须从月度明细累加；同一年份内，若选了全年则用年度列（与源文件一致、避免±15k差异），
  // 否则按所选月份明细累加，使「集团经营总览」的月份筛选真正影响管理费目标/达成/完成率。
  const hasNon2026 = ms.some(m => Math.floor(m / 100) !== 2026);
  const yearMonths = ALL_MONTHS.filter(m => Math.floor(m / 100) === state.year);
  const isFullYear = !hasNon2026 && ms.length >= yearMonths.length;
  let target = (hasNon2026 || !isFullYear) ? 0 : (h.target || 0);
  let actual = (hasNon2026 || !isFullYear) ? 0 : (h.actual || 0);
  let rev = 0, tbud = 0, tspend = 0, tbrought = 0, tcompSpend = 0;
  let occW = 0, availW = 0, adrW = 0;   // room-nights sold / available / ADR-weighted
  const rooms = h.rooms || 0;
  // 2026年新开业门店：投流预算不计入（投入/产出仍计入）
  const skipBudget = opened2026(h);
  // opening month as YYYYMM (0 = unknown → count all months)
  const openYM = h.open ? parseInt(h.open.slice(0,7).replace(/-/g,'')) : 0;
  const openDay = h.open ? parseInt(h.open.slice(8,10)) : 1;
  ms.forEach(m => {
    const mm = h.monthly.find(x => x.m === m);
    if (!mm) {
      // 该月无月度记录（如7月部分酒店缺数据）→ 仅7月可用 fp 字段回退补充
      if (m === 202607 && h.fpMgtTgt) target += h.fpMgtTgt || 0;
      if (m === 202607 && h.fpMgtAct) actual += h.fpMgtAct || 0;
      if (m === 202607 && h.fpRevAct) rev += h.fpRevAct || 0;
      return;
    }
    // 非主年份模式 或 同一年份但未选全年：从月度明细累加目标/达成
    if (hasNon2026 || !isFullYear) {
      // 7月若月度目标/达成缺失，回退到管理费进度字段（与 monthlyTargetSums / 收取追踪页保持一致）
      target += (m === 202607)
        ? ((mm.target != null && mm.target > 0) ? mm.target : (h.fpMgtTgt || 0))
        : (mm.target || 0);
      actual += (m === 202607)
        ? ((mm.actual != null && mm.actual > 0) ? mm.actual : (h.fpMgtAct || 0))
        : (mm.actual || 0);
    }
    // 2026主年份模式：目标/达成已取年度列，不再从月度累加（避免±15,330差异）
    // 但7月若年度列不含7月数据，则用fp回退已在上面处理
    tbud += skipBudget ? 0 : (mm.tbudget || 0);   // 2026新店预算不计入
    tspend += mm.tspend || 0;                       // 实际投入照常计入（ROI表/ROI计算用全量）
    tbrought += mm.tbrought || 0;                   // 带来收入/产出照常计入
    tcompSpend += mm.tspend || 0;                       // 完成率分子：全量门店实际投入（含2026新店）
    // 营收：优先使用管理费进度表口径（与收取追踪页"实际营收"保持一致），
    // 否则用 PMS 经营口径。OCC/ADR/RevPAR 仍基于 PMS 经营数据房量加权。
    if (mm.rev != null) {
      rev += mm.rev;
    } else if (mm.op && mm.op.totalRev != null) {
      rev += mm.op.totalRev || 0;
    }

    // 实际经营数据（PMS 经营简报）优先：用其房量口径做房晚加权，
    // 使集团/区域/品牌 的 OCC/ADR/RevPAR 反映真实经营情况。
    if (mm.op && (mm.op.occ != null || mm.op.adr != null || mm.op.totalRev != null)) {
      const avail = mm.op.availRooms || 0;   // 可用房数（期间可用房晚）
      const sold = mm.op.occRooms || 0;      // 出租房数（期间已售房晚）
      if (avail > 0 && sold >= 0) {
        availW += avail;
        occW += sold;
        if (mm.op.adr != null) adrW += mm.op.adr * sold;
      }
    } else {
      const d = daysIn(m);
      // OCC/ADR/RevPAR only over months the hotel was actually open
      // (pre-opening months have occ=0 in source and must NOT add phantom room-nights)
      if (mm.m >= openYM && mm.occ != null && rooms > 0 && d > 0) {
        // opening month is prorated by actual days open; later months count full
        let availDays = d;
        if (mm.m === openYM) {
          availDays = d - openDay + 1;
          if (availDays < 0) availDays = 0;
        }
        const avail = rooms * availDays;   // available room-nights
        const sold = mm.occ * avail;       // occupied room-nights
        availW += avail;
        occW += sold;
        if (mm.adr != null) adrW += mm.adr * sold;
      }
    }
  });
  // 出租率允许 >100%：超售/加床口径下真实可超过 1（与经营日历一致），仅做下限保护。
  let occ = availW > 0 ? Math.max(0, occW / availW) : null;
  let adr = occW > 0 ? adrW / occW : null;
  let revpar = (occ != null && adr != null) ? occ * adr : null;
  let stayOcc = null, stayOccW = 0;
  // >>> 经营指标优先读「门店经营日历」口径（总营收/综合OCC/过夜OCC/综合ADR/综合RevPAR）；
  //     管理费字段(target/actual/rate/投流)保持原数据源不变 <<<
  const _cal = calendarAgg([h], ms);
  if (_cal && _cal.nDays > 0) {
    occ = _cal.occ; adr = _cal.adr; revpar = _cal.revpar; rev = _cal.rev;
    stayOcc = _cal.stayOcc; stayOccW = (_cal.stayOcc || 0) * _cal.availW;
  }
  const rate = target > 0 ? actual / target : null;
  const troi = tspend > 0 ? tbrought / tspend : null;
  // 投流完成率 = 全量门店实际投入(含2026新店) / 预算(排除2026新店预算)【半口径】
  const tcomp = tbud > 0 ? tcompSpend / tbud : null;
  return { target, actual, rate, rev, occ, adr, revpar, tbud, tspend, tbrought, tcompSpend, troi, tcomp,
           occW, availW, adrW, stayOcc, stayOccW };
}

/* 按年份聚合门店（抽屉内用：仅汇总指定年份的月度数据）
   months: 可选显式月份集合（YYYYMM 数组）。传入时只汇总该集合内属于该年的月份，
           用于同比页「按筛选月份区间对比去年同期」；不传则汇总整年。 */
function aggHotelByYear(h, year, months) {
  if (!h || !h.monthly || !Array.isArray(h.monthly)) return { target:0, actual:0, rate:null, rev:0, occ:null, adr:null, revpar:null, tbud:0, tspend:0, tbrought:0, tcompSpend:0, troi:null, tcomp:null };
  let ms;
  if (months && months.length) {
    // 同比按筛选月份区间：仅取属于该年的月份
    ms = months.filter(m => Math.floor(m / 100) === year);
  } else {
    const ymStart = year * 100 + 1;
    const ymEnd = year * 100 + 12;
    ms = h.monthly.filter(mm => mm.m >= ymStart && mm.m <= ymEnd).map(mm => mm.m);
  }
  let target = 0, actual = 0, rev = 0, tbud = 0, tspend = 0, tbrought = 0, tcompSpend = 0;
  let occW = 0, availW = 0, adrW = 0;
  const rooms = h.rooms || 0;
  const skipBudget = opened2026(h) && year >= 2026;
  const openYM = h.open ? parseInt(h.open.slice(0, 7).replace(/-/g, '')) : 0;
  const openDay = h.open ? parseInt(h.open.slice(8, 10)) : 1;
  ms.forEach(m => {
    const mm = h.monthly.find(x => x.m === m);
    if (!mm) return;
    target += mm.target || 0;
    actual += mm.actual || 0;
    tbud += skipBudget ? 0 : (mm.tbudget || 0);
    tspend += mm.tspend || 0;
    tbrought += mm.tbrought || 0;
    tcompSpend += mm.tspend || 0;                   // 完成率分子：全量门店实际投入（含2026新店）
    if (mm.op && (mm.op.occ != null || mm.op.adr != null || mm.op.totalRev != null)) {
      rev += mm.op.totalRev || 0;
      const avail = mm.op.availRooms || 0;
      const sold = mm.op.occRooms || 0;
      if (avail > 0 && sold >= 0) { availW += avail; occW += sold; if (mm.op.adr != null) adrW += mm.op.adr * sold; }
    } else {
      rev += mm.rev || 0;
      const d = daysIn(m);
      if (m >= openYM && mm.occ != null && rooms > 0 && d > 0) {
        let availDays = d;
        if (m === openYM) { availDays = d - openDay + 1; if (availDays < 0) availDays = 0; }
        const avail = rooms * availDays;
        const sold = mm.occ * avail;
        availW += avail; occW += sold;
        if (mm.adr != null) adrW += mm.adr * sold;
      }
    }
  });
  let occ = availW > 0 ? Math.max(0, occW / availW) : null;
  let adr = occW > 0 ? adrW / occW : null;
  let revpar = (occ != null && adr != null) ? occ * adr : null;
  let stayOcc = null, stayOccW = 0;
  // >>> 经营指标优先读「门店经营日历」口径；管理费字段保持原数据源 <<<
  const _cal = calendarAgg([h], ms);
  if (_cal && _cal.nDays > 0) {
    occ = _cal.occ; adr = _cal.adr; revpar = _cal.revpar; rev = _cal.rev;
    stayOcc = _cal.stayOcc; stayOccW = (_cal.stayOcc || 0) * _cal.availW;
  }
  const rate = target > 0 ? actual / target : null;
  const troi = tspend > 0 ? tbrought / tspend : null;
  const tcomp = tbud > 0 ? tcompSpend / tbud : null;
  return { target, actual, rate, rev, occ, adr, revpar, tbud, tspend, tbrought, tcompSpend, troi, tcomp,
           occW, availW, adrW, stayOcc, stayOccW };
}

/* 按年份聚合一组门店（同比分析用：对每店调用 aggHotelByYear 再求和）
   months: 透传给 aggHotelByYear，控制同比对比的月份区间。 */
function groupAggByYear(hotels, year, months) {
  let target = 0, actual = 0, rev = 0, occW = 0, availW = 0, adrW = 0, stayOccW = 0;
  let rateSum = 0, rateN = 0;
  hotels.forEach(h => {
    const a = aggHotelByYear(h, year, months);
    if (a.target != null && a.target > 0) { rateSum += a.rate || 0; rateN++; }
    target += a.target || 0; actual += a.actual || 0; rev += a.rev || 0;
    occW += a.occW || 0; availW += a.availW || 0; adrW += a.adrW || 0; stayOccW += a.stayOccW || 0;
  });
  const occ = availW > 0 ? Math.max(0, occW / availW) : null;
  const adr = occW > 0 ? adrW / occW : null;
  const revpar = (occ != null && adr != null) ? occ * adr : null;
  const rate = target > 0 ? actual / target : (rateN > 0 ? rateSum / rateN : null);
  return { target, actual, rate, rev, occ, adr, revpar, stayOcc: availW > 0 ? stayOccW / availW : null };
}

/* group aggregation — sum the raw room-night weights, then derive ratios */
function groupAgg(hotels) {
  let target = 0, actual = 0, rev = 0, tbud = 0, tspend = 0, tbrought = 0, tcompSpend = 0, occW = 0, availW = 0, adrW = 0, stayOccW = 0;
  hotels.forEach(h => {
    const a = aggHotel(h);
    target += a.target; actual += a.actual; rev += a.rev;
    tbud += a.tbud; tspend += a.tspend; tbrought += a.tbrought; tcompSpend += a.tcompSpend;
    occW += a.occW; availW += a.availW; adrW += a.adrW; stayOccW += a.stayOccW || 0;
  });
  const occ = availW > 0 ? Math.max(0, occW / availW) : null;
  const adr = occW > 0 ? adrW / occW : null;
  const revpar = (occ != null && adr != null) ? occ * adr : null;
  return {
    target, actual, rev, tbud, tspend, tbrought, tcompSpend,
    rate: target > 0 ? actual / target : null,
    occ, adr, revpar,
    stayOcc: availW > 0 ? stayOccW / availW : null,
    troi: tspend > 0 ? tbrought / tspend : null,
    // 完成率半口径：全量门店实际投入(含新店) / 预算(排除新店预算)
    tcomp: tbud > 0 ? tcompSpend / tbud : null
  };
}

/* ---------- 经营首页指标：从「门店经营日历」聚合（总营收/综合OCC/过夜OCC/综合ADR/综合RevPAR） ---------- */
/* 数据源 = CALENDAR_DATA.stores[code] 的每日快照；口径与 build_calendar 一致：
   OCC = Σoccupied / Σavailable；过夜OCC = Σovernight(房数) / Σavailable；
   ADR = Σrevenue / Σoccupied；RevPAR = Σrevenue / Σavailable；总营收 = Σrevenue。 */
function calendarAgg(hs, ms) {
  const CD = window.CALENDAR_DATA;
  const stores = CD && CD.stores ? CD.stores : null;
  let availW = 0, occW = 0, stayW = 0, revW = 0, nDays = 0, nStores = 0;
  if (stores) {
    hs.forEach(function (h) {
      const arr = stores[h.id];
      if (!arr || !arr.length) return;
      nStores++;
      arr.forEach(function (d) {
        const ym = parseInt(String(d.date).slice(0, 7).replace('-', ''), 10);
        if (ms && ms.length && ms.indexOf(ym) < 0) return;
        const a = d.available || 0;
        const o = d.occupied || 0;
        availW += a;
        occW += o;
        // CALENDAR_DATA.stores 中 overnight 是「过夜出租率」比率（不是房数），需按可用房数加权
        stayW += (d.overnight || 0) * a;
        revW += d.revenue || 0;
        nDays++;
      });
    });
  }
  const occ = availW > 0 ? Math.max(0, occW / availW) : null;
  const stayOcc = availW > 0 ? Math.max(0, stayW / availW) : null;
  const adr = occW > 0 ? revW / occW : null;
  const revpar = availW > 0 ? revW / availW : null;
  return { rev: revW, occ: occ, stayOcc: stayOcc, adr: adr, revpar: revpar,
           nDays: nDays, nStores: nStores, availW: availW, occW: occW,
           dateEnd: CD && CD.meta ? CD.meta.dateEnd : '' };
}

/* 单门店单月指标：优先从「门店经营日历」取数据；无数据回退 PMS 口径。
   返回 { m, rev, avail, sold, occ, adr, revpar, stayOcc }，与 storeadv.js 的 monthMetrics 结构一致。 */
function calendarMonthMetrics(h, m) {
  const CD = window.CALENDAR_DATA;
  const arr = CD && CD.stores ? CD.stores[h.id] : null;
  if (arr && arr.length) {
    let a2 = 0, o2 = 0, r2 = 0, n2 = 0, stay2 = 0;
    for (let i = 0; i < arr.length; i++) {
      const d = arr[i];
      const ym = parseInt(String(d.date).slice(0, 7).replace('-', ''), 10);
      if (ym !== m) continue;
      const av = d.available || 0, oc = d.occupied || 0;
      a2 += av; o2 += oc; r2 += d.revenue || 0;
      stay2 += (d.overnight || 0) * av; n2++;
    }
    if (n2 > 0 && a2 > 0) {
      return { m: m, rev: r2, avail: a2, sold: o2, occ: o2 / a2, adr: o2 > 0 ? r2 / o2 : 0, revpar: r2 / a2, stayOcc: stay2 / a2 };
    }
  }
  // 回退原 PMS 口径
  const mm = (h.monthly || []).find(function (x) { return x.m === m; });
  if (!mm) return null;
  const rev = (mm.rev != null) ? mm.rev : ((mm.op && mm.op.totalRev) || 0);
  let avail = 0, sold = 0;
  if (mm.op && mm.op.availRooms != null && mm.op.occRooms != null) { avail = mm.op.availRooms; sold = mm.op.occRooms; }
  else if (mm.occ != null && (h.rooms || 0) > 0) { const rooms = h.rooms || 0; const d = daysIn(m); avail = rooms * d; sold = mm.occ * avail; }
  else return null;
  return { m: m, rev: rev, avail: avail, sold: sold, occ: avail ? sold / avail : 0, adr: sold ? rev / sold : 0, revpar: avail ? rev / avail : 0, stayOcc: null };
}

/* monthly actual sums across a hotel set (for 环比 & trend) */
function monthlyActualSums(hotels) {
  const map = {};
  ALL_MONTHS.forEach(m => map[m] = 0);
  hotels.forEach(h => {
    h.monthly.forEach(mm => {
      // 1-6月 strict monthly；7月为空才回退 fp
      const val = (mm.m === 202607)
        ? ((mm.actual != null && mm.actual > 0) ? mm.actual : (h.fpMgtAct || 0))
        : (mm.actual || 0);
      if (val) map[mm.m] += val;
    });
  });
  return map;
}
function monthlyTargetSums(hotels) {
  const map = {};
  ALL_MONTHS.forEach(m => map[m] = 0);
  hotels.forEach(h => {
    h.monthly.forEach(mm => {
      const val = (mm.m === 202607)
        ? ((mm.target != null && mm.target > 0) ? mm.target : (h.fpMgtTgt || 0))
        : (mm.target || 0);
      if (val) map[mm.m] += val;
    });
  });
  return map;
}

/* aggregate by a dimension */
function aggBy(hotels, dim) {
  const groups = {};
  hotels.forEach(h => {
    const key = h[dim];
    if (!groups[key]) groups[key] = [];
    groups[key].push(h);
  });
  return Object.keys(groups).map(k => {
    const hs = groups[k];
    const a = groupAgg(hs);
    return { key: k, count: hs.length, ...a };
  });
}

/* rate pill class */
function rateClass(r) {
  if (r == null) return 'rate-bad';
  if (r >= 1) return 'rate-good';
  if (r >= 0.8) return 'rate-mid';
  return 'rate-bad';
}
function ratePill(r) {
  return '<span class="rate-pill ' + rateClass(r) + '">' + pct(r) + '</span>';
}

/* aggregate 投流 by channel over the currently scoped months.
   Reads each hotel-month's per-channel detail (mm.tchannels).
   roi is null when there is no recorded output (e.g. a channel with spend but no GMV in source). */
function channelAgg(hotels) {
  const ms = scopeMonths();
  const map = {};
  hotels.forEach(h => {
    const skipBudget = opened2026(h);   // 2026新店：渠道预算不计入（投入/产出仍计入）
    h.monthly.forEach(mm => {
      if (!ms.includes(mm.m)) return;
      const ch = mm.tchannels || {};
      Object.keys(ch).forEach(name => {
        if (name === 'OTA') return; // OTA 是派生汇总，不作为原子渠道参与聚合
        const c = ch[name];
        const t = map[name] || (map[name] = { budget: 0, spend: 0, output: 0, compSpend: 0 });
        t.budget += skipBudget ? 0 : (c.budget || 0);
        t.spend += (c.spend || 0);
        t.output += (c.output || 0);
        t.compSpend += (c.spend || 0); // 完成率分子：全量门店实际投入（含2026新店）
      });
    });
  });
  // OTA = 全部原子渠道（投流各渠道）的合计（派生，避免重复计算）
  let ob = 0, os = 0, oo = 0, ocs = 0;
  Object.keys(map).forEach(c => { if (c === 'OTA') return; ob += map[c].budget || 0; os += map[c].spend || 0; oo += map[c].output || 0; ocs += map[c].compSpend || 0; });
  if (ob || os || oo) map['OTA'] = { budget: ob, spend: os, output: oo, compSpend: ocs };
  const rows = Object.keys(map).map(name => {
    const t = map[name];
    return {
      channel: name,
      budget: t.budget,
      spend: t.spend,
      output: t.output,
      comp: t.budget > 0 ? (t.compSpend || 0) / t.budget : null, // 完成率半口径：分子全量、分母排除新店预算
      roi: (t.spend > 0 && t.output > 0) ? t.output / t.spend : null
    };
  });
  rows.sort((a, b) => b.spend - a.spend);
  return rows;
}

/* export helpers */
function exportExcelSheets(sheets, filename) {
  const wb = XLSX.utils.book_new();
  sheets.forEach(s => {
    const wsData = [s.headers.map(h => h.label)];
    s.rows.forEach(r => wsData.push(s.headers.map(h => r[h.key])));
    const ws = XLSX.utils.aoa_to_sheet(wsData);
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  });
  XLSX.writeFile(wb, filename);
}
function exportExcel(headers, rows, filename) {
  exportExcelSheets([{ name: '数据', headers, rows }], filename);
}
