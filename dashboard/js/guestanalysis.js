/* =====================================================================
 * 客源分析模块（完整重构 · 2026-07-29）
 * 九大部分 + 集团→区域→品牌→门店 四级联动 + 同比/环比 + 钟点房独立
 *
 * 数据源：DASHBOARD_DATA.meta.guestSource.byMonth[ym].hotels[]
 *   hotel: { code,name,region,brand,province,city,avail,occ,rev,contr,share,gran }
 *   gran[渠道] = { occ(出租间夜), rev(综合房费收入), share(间夜占比), contr(收入贡献) }
 *   注：数据源仅有 间夜/过夜间夜/房费/占比/贡献 等，无订单数、分客源出租率/RevPAR、日粒度。
 *
 * 口径约定（用户 2026-07-29 决策）：
 *   - 贡献率(原出租率口径) = 渠道间夜 / 可用房(Σhotel.avail)
 *   - ADR = 房费 / 间夜 ；RevPAR(近似) = 房费 / 可用房
 *   - 订单数 / 客单价：数据源未提供，UI 标注「未提供」
 *   - 钟点房独立统计，不计入六大板块占比
 * ===================================================================== */
(function () {
  'use strict';
  var D = window.DASHBOARD_DATA;
  if (!D) { console.error('[guestanalysis] DASHBOARD_DATA 未加载'); return; }

  /* ---------- 颜色规范（九、颜色规范） ---------- */
  var COLOR = {
    'OTA': '#3b82f6', '抖音': '#a855f7', '商旅': '#06b6d4', '会员': '#22c55e',
    '企业会员': '#f97316', '散客': '#94a3b8', '钟点房': '#ef4444', '未归类': '#cbd5e1'
  };
  var CLOCK_COLOR = {
    '携程钟点房': '#3b82f6', '美团钟点房': '#f59e0b', '飞猪钟点房': '#a855f7',
    '官微钟点房': '#06b6d4', '散客钟点房': '#64748b'
  };
  var GROUP_ORDER = ['OTA', '抖音', '商旅', '会员', '企业会员', '散客'];

  /* ---------- 三级渠道树（三、渠道层级） ---------- */
  var CHANNEL_TREE = {
    'OTA': [
      { name: '携程', children: ['携程', '携程钟点房', '携程会员', '同程艺龙'] },
      { name: '美团', children: ['美团', '美团钟点房'] },
      { name: '飞猪', children: ['飞猪', '飞猪钟点房', '飞猪会员'] },
      { name: '其它OTA', children: ['京东', '支付宝出行', '小红书', '缤客', '安可达', '亿客行'] }
    ],
    '抖音': [{ name: '抖音', children: ['抖音直连', '抖音非直连'] }],
    '商旅': [{ name: '商旅', children: ['集团商旅'] }],
    '会员': [
      { name: '官微会员', children: ['官微会员'] },
      { name: '官微午夜房', children: ['官微午夜房'] },
      { name: '官微钟点房', children: ['官微钟点房'] },
      { name: '会员步入', children: ['会员步入'] }
    ],
    '企业会员': [
      { name: '官微企会', children: ['官微企会'] },
      { name: '企会步入', children: ['企会步入'] },
      { name: '其它', children: ['协议C', '协议固定价', '系列旅行团', '散订旅游团', '长包房'] }
    ],
    '散客': [
      { name: '散客', children: ['散客'] },
      { name: '散客钟点房', children: ['散客钟点房'] },
      { name: '其它', children: ['其他'] },
      { name: '免费房', children: ['免费房'] },
      { name: '线下午夜房', children: ['线下午夜房'] },
      { name: '订房中心', children: ['订房中心'] }
    ]
  };
  // 渠道 -> 板块
  var CH_TO_GRP = {};
  GROUP_ORDER.forEach(function (g) {
    CHANNEL_TREE[g].forEach(function (node) {
      node.children.forEach(function (c) { CH_TO_GRP[c] = g; });
    });
  });
  // 所有叶渠道（用于聚合兜底）
  var ALL_CHANNELS = {};
  Object.keys(CH_TO_GRP).forEach(function (c) { ALL_CHANNELS[c] = true; });
  var CLOCK_CHANNELS = ['携程钟点房', '美团钟点房', '飞猪钟点房', '官微钟点房', '散客钟点房'];
  var CLOCK_SET = {}; CLOCK_CHANNELS.forEach(function (c) { CLOCK_SET[c] = true; });
  var EXCLUDE_MAP = {
    douyin: ['抖音', '抖音直连', '抖音非直连'],
    free: ['免费房'],
    clock: CLOCK_CHANNELS
  };

  /* ---------- 工具 ---------- */
  function num(v) { var n = Number(v); if (!isFinite(n) || n < 0) return 0; return n; }
  function fmtInt(n) { return Math.round(num(n)).toLocaleString('zh-CN'); }
  function fmtMoney(n) { return '¥' + Math.round(num(n)).toLocaleString('zh-CN'); }
  function fmtPct(n, d) { d = d == null ? 1 : d; return (num(n) * 100).toFixed(d) + '%'; }
  function ymLabel(ym) { var y = Math.floor(ym / 100), m = ym % 100; return y + '年' + m + '月'; }
  function prevYm(ym) { var y = Math.floor(ym / 100), m = ym % 100; if (m > 1) return y * 100 + (m - 1); if (m === 1) return (y - 1) * 100 + 12; return null; }
  function yoyYm(ym) { var y = Math.floor(ym / 100); return y > 2000 ? (y - 1) * 100 + (ym % 100) : null; }
  function diffRate(cur, base) { if (!isFinite(base) || base <= 0) return null; return (cur - base) / base; }
  function rateStr(r) { if (r == null) return '—'; var s = (r >= 0 ? '+' : '') + (r * 100).toFixed(1) + '%'; return s; }
  function signedInt(n) { n = Math.round(Number(n) || 0); return (n >= 0 ? '+' : '-') + Math.abs(n).toLocaleString('zh-CN'); }
  function dateToYm(d) { // YYYY-MM-DD -> YYYYMM
    if (!d) return null;
    var s = String(d).slice(0, 7).replace('-', '');
    var n = Number(s); return n >= 200001 && n <= 210012 ? n : null;
  }
  function ymToDate(ym, day) { // YYYYMM -> YYYY-MM-DD
    day = day || 1; var y = Math.floor(ym / 100), m = ym % 100;
    return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
  }
  function lastDayOfMonth(ym) { // YYYYMM -> 最后一天 28/29/30/31
    var y = Math.floor(ym / 100), m = ym % 100;
    return new Date(y, m, 0).getDate();
  }
  function parseDay(v) { // YYYY-MM-DD -> DD
    if (!v) return null;
    var m = String(v).match(/\d{4}-\d{2}-(\d{2})/);
    return m ? +m[1] : null;
  }
  function safeDay(ym, day) { // 若 day 超过去年该月最大日，取最大日
    if (!day) return lastDayOfMonth(ym);
    return Math.min(day, lastDayOfMonth(ym));
  }

  /* ---------- 数据索引 ---------- */
  var BM = (D.meta && D.meta.guestSource && D.meta.guestSource.byMonth) || {};
  var YMS = Object.keys(BM).map(Number).sort(function (a, b) { return a - b; });
  // 从经营日历取最新数据日期，用于月份选择时自动显示当前已有数据的最新日期
  var CAL = (typeof window !== 'undefined' && window.CALENDAR_DATA) || {};
  var LATEST_DATA_DATE = (CAL.meta && CAL.meta.dateEnd) || null;
  var LATEST_DATA_YMD = LATEST_DATA_DATE ? LATEST_DATA_DATE.split('-').map(Number) : [0, 0, 0];
  function latestDayInMonth(ym) {
    var y = Math.floor(ym / 100), m = ym % 100;
    var last = lastDayOfMonth(ym);
    if (y === LATEST_DATA_YMD[0] && m === LATEST_DATA_YMD[1]) return Math.min(last, LATEST_DATA_YMD[2]);
    return last;
  }
  // 开业年份映射 code->open(YYYY 或 YYYY-MM)
  // D.hotels 中无 code，只有 name/open，故按 name 建立 name->open 映射，再按客源中的 code->name 反查
  var NAME_OPEN = {};
  (D.hotels || []).forEach(function (h) { if (h.name && h.open) NAME_OPEN[h.name] = String(h.open); });
  var OPEN_MAP = {};
  YMS.forEach(function (ym) {
    var blk = BM[String(ym)]; if (!blk) return;
    (blk.hotels || []).forEach(function (h) {
      if (h.code && h.name && NAME_OPEN[h.name] && !OPEN_MAP[h.code]) OPEN_MAP[h.code] = NAME_OPEN[h.name];
    });
  });

  /* ---------- 全局状态 ---------- */
  var lastYm = YMS.length ? YMS[YMS.length - 1] : 202607;
  var lastY = Math.floor(lastYm / 100), lastM = lastYm % 100;
  var S = {
    year: lastY, month: 0, // 0=全年
    dateStart: lastY * 100 + 1, dateEnd: lastY * 100 + lastM,
    dateEndDay: null,
    yoyStart: (lastY - 1) * 100 + 1, yoyEnd: (lastY - 1) * 100 + lastM,
    yoyStartDay: null, yoyEndDay: null,
    showYoyRange: true,
    yoyManual: false,
    openMonths: [],
    org: { regions: [], brands: [], hotel: '' },
    chSel: { group: '', channel: '' },
    trendMetric: 'rev', trendScope: 'group',
    trend: { showPrev: false, showYoyVal: false, showYoyRate: false },
    rankSort: 'rev',
    donut: { showAdr: false, showPrev: false, showYoyVal: false, showYoyRate: false },
    struct: {
      showOcc: true, showRev: true, showAdr: true, showShare: true, showContr: true,
      showPrev: false, showYoyVal: false, showYoyRate: false,
      exclude: { douyin: false, free: false, clock: false }
    }
  };

  /* ---------- 期（月份集合）推导 ---------- */
  function ymBetween(a, b) {
    if (a > b) { var t = a; a = b; b = t; }
    return YMS.filter(function (ym) { return ym >= a && ym <= b; });
  }
  function periodMonths(st) {
    st = st || S;
    // 优先使用日期区间（按月取整）
    if (st.dateStart && st.dateEnd) {
      var a = dateToYm(st.dateStart), b = dateToYm(st.dateEnd);
      if (a && b) return ymBetween(a, b);
    }
    if (st.month === 0) {
      return YMS.filter(function (ym) { return Math.floor(ym / 100) === st.year; });
    }
    var ym = st.year * 100 + st.month;
    return YMS.filter(function (x) { return x === ym; });
  }
  function ymAddMonths(ym, n) {
    var y = Math.floor(ym / 100), m = ym % 100;
    var total = (y * 12 + (m - 1)) + n;
    var ny = Math.floor(total / 12), nm = total % 12 + 1;
    return ny * 100 + nm;
  }
  // 趋势图维度：用户手动选择 group/region，顶部选了门店则强制 hotel
  function inferTrendScope() {
    if (S.org.hotel) return 'hotel';
    return S.trendScope || 'group';
  }
  function syncTrendScopeUI() {
    var el = document.getElementById('gaTrendScope');
    if (!el) return;
    var scope = inferTrendScope();
    el.value = scope;
    el.disabled = (scope === 'hotel');
  }
  function prevPeriod(st) {
    st = st || S; var cur = periodMonths(st); if (!cur.length) return [];
    if (cur.length === 1) {
      var pm = prevYm(cur[0]); if (pm == null) return [];
      return YMS.indexOf(pm) >= 0 ? [pm] : [];
    }
    // 环比 = 紧邻的前一个等长区间（整体前移 cur.length 个月）；避免 YTD(7月) 与整年(12月)错配导致荒谬比例
    var startCand = ymAddMonths(cur[0], -cur.length);
    var endCand = ymAddMonths(cur[cur.length - 1], -cur.length);
    return ymBetween(startCand, endCand);
  }
  function yoyPeriod(st) {
    st = st || S;
    if (st.showYoyRange && st.yoyStart && st.yoyEnd) {
      var a = dateToYm(st.yoyStart), b = dateToYm(st.yoyEnd);
      if (a && b) return ymBetween(a, b);
    }
    var cur = periodMonths(st); if (!cur.length) return [];
    return YMS.filter(function (ym) { return cur.indexOf(ym - 100) >= 0; });
  }
  function autoSyncYoy() {
    if (S.yoyManual) return;
    var cur = periodMonths();
    if (!cur.length) return;
    var dsVal = document.getElementById('gaDateStart').value;
    var deVal = document.getElementById('gaDateEnd').value;
    var startDay = parseDay(dsVal), endDay = parseDay(deVal);
    var yoy = cur.map(function (ym) { return ym - 100; }).filter(function (ym) { return YMS.indexOf(ym) >= 0; });
    if (yoy.length) {
      S.yoyStart = yoy[0];
      S.yoyEnd = yoy[yoy.length - 1];
      S.yoyStartDay = safeDay(S.yoyStart, startDay);
      S.yoyEndDay = safeDay(S.yoyEnd, endDay);
    }
  }

  /* ---------- 聚合 ---------- */
  // 取筛选范围内、期内各月的 hotels（已按组织/开业年份过滤）
  function scopeHotels(yms, extraOrg) {
    var org = extraOrg || S.org;
    var out = [];
    yms.forEach(function (ym) {
      var blk = BM[String(ym)]; if (!blk) return;
      (blk.hotels || []).forEach(function (h) {
        if (org.regions && org.regions.length && org.regions.indexOf(h.region) < 0) return;
        if (org.brands && org.brands.length && org.brands.indexOf(h.brand) < 0) return;
        if (org.hotel && h.code !== org.hotel) return;
        if (S.openMonths && S.openMonths.length > 0) {
          var op = OPEN_MAP[h.code] || '';
          var om = op.slice(0, 7); // YYYY-MM
          if (S.openMonths.indexOf(om) < 0) return;
        }
        out.push(h);
      });
    });
    return out;
  }
  // 聚合指标
  function agg(hotels) {
    var r = {
      occ: 0, rev: 0, avail: 0, overOcc: 0, hotelCount: hotels.length,
      byCh: {}, byGrp: {}, byRegion: {}, byBrand: {}, byHotel: {}
    };
    GROUP_ORDER.forEach(function (g) { r.byGrp[g] = { occ: 0, rev: 0, avail: 0 }; });
    hotels.forEach(function (h) {
      r.avail += num(h.avail);
      var gran = h.gran || {};
      Object.keys(gran).forEach(function (ch) {
        var v = gran[ch] || {};
        var o = num(v.occ), rv = num(v.rev), ov = num(v.overOcc);
        r.occ += o; r.rev += rv; r.overOcc += ov;
        if (!r.byCh[ch]) r.byCh[ch] = { occ: 0, rev: 0, overOcc: 0 };
        r.byCh[ch].occ += o; r.byCh[ch].rev += rv; r.byCh[ch].overOcc += ov;
        var g = CH_TO_GRP[ch];
        if (g) { r.byGrp[g].occ += o; r.byGrp[g].rev += rv; }
        else { if (!r.byGrp['未归类']) r.byGrp['未归类'] = { occ: 0, rev: 0, avail: 0 }; r.byGrp['未归类'].occ += o; r.byGrp['未归类'].rev += rv; }
      });
      // 维度聚合
      accDim(r.byRegion, h.region, h);
      accDim(r.byBrand, h.brand, h);
      accDim(r.byHotel, h.code, h);
    });
    // 贡献率口径：板块/渠道间夜 ÷ 总可用房
    Object.keys(r.byGrp).forEach(function (g) { r.byGrp[g].avail = r.avail; });
    Object.keys(r.byCh).forEach(function (ch) { r.byCh[ch].avail = r.avail; });
    // 区域/品牌/门店内部的渠道贡献率分母 = 该维度总可用房
    ['byRegion', 'byBrand', 'byHotel'].forEach(function (dimKey) {
      Object.keys(r[dimKey]).forEach(function (k) {
        var dim = r[dimKey][k];
        Object.keys(dim.byGrp).forEach(function (g) { dim.byGrp[g].avail = dim.avail; });
      });
    });
    return r;
  }
  function accDim(map, key, h) {
    if (!key) return;
    if (!map[key]) {
      var init = { occ: 0, rev: 0, avail: 0, name: h.name || h.code, region: h.region, brand: h.brand, byGrp: {} };
      GROUP_ORDER.forEach(function (g) { init.byGrp[g] = { occ: 0, rev: 0 }; });
      map[key] = init;
    }
    var m = map[key];
    var gran = h.gran || {};
    m.occ += num((h.gran && totalGranOcc(h.gran)) || 0);
    m.rev += num((h.gran && totalGranRev(h.gran)) || 0);
    m.avail += num(h.avail);
    Object.keys(gran).forEach(function (ch) {
      var v = gran[ch] || {};
      var o = num(v.occ), rv = num(v.rev);
      var g = CH_TO_GRP[ch];
      if (g) { m.byGrp[g].occ += o; m.byGrp[g].rev += rv; }
      else { if (!m.byGrp['未归类']) m.byGrp['未归类'] = { occ: 0, rev: 0 }; m.byGrp['未归类'].occ += o; m.byGrp['未归类'].rev += rv; }
    });
  }
  function totalGranOcc(gran) { var s = 0; Object.keys(gran).forEach(function (c) { s += num((gran[c] || {}).occ); }); return s; }
  function totalGranRev(gran) { var s = 0; Object.keys(gran).forEach(function (c) { s += num((gran[c] || {}).rev); }); return s; }

  /* ---------- 期指标计算（含同比/环比） ---------- */
  function periodStat(yms, org) {
    var hs = scopeHotels(yms, org);
    var a = agg(hs);
    return a;
  }
  function withCompare(yms) {
    var cur = periodStat(yms);
    var prevYms = prevPeriod(), yoyYms = yoyPeriod();
    var prev = prevYms.length ? periodStat(prevYms) : null;
    var yoy = yoyYms.length ? periodStat(yoyYms) : null;
    return { cur: cur, prev: prev, yoy: yoy };
  }
  // 按渠道集合过滤聚合对象（深拷贝），用于"数据剔除"
  function cloneAggFiltered(agg, excludeSet) {
    var r = {
      occ: 0, rev: 0, avail: num(agg.avail) || 0, overOcc: 0, hotelCount: agg.hotelCount || 0,
      byCh: {}, byGrp: {}, byRegion: agg.byRegion, byBrand: agg.byBrand, byHotel: agg.byHotel
    };
    GROUP_ORDER.forEach(function (g) { r.byGrp[g] = { occ: 0, rev: 0, avail: r.avail }; });
    Object.keys(agg.byCh || {}).forEach(function (ch) {
      if (excludeSet[ch]) return;
      var src = agg.byCh[ch];
      var o = num(src.occ), rv = num(src.rev);
      r.byCh[ch] = { occ: o, rev: rv, avail: r.avail };
      r.occ += o; r.rev += rv;
      var g = CH_TO_GRP[ch];
      if (g && r.byGrp[g]) { r.byGrp[g].occ += o; r.byGrp[g].rev += rv; }
    });
    return r;
  }
  function applyExcludeToSt(st) {
    var ex = S.struct.exclude;
    if (!ex.douyin && !ex.free && !ex.clock) return st;
    var excludeSet = {};
    if (ex.douyin) EXCLUDE_MAP.douyin.forEach(function (c) { excludeSet[c] = true; });
    if (ex.free) EXCLUDE_MAP.free.forEach(function (c) { excludeSet[c] = true; });
    if (ex.clock) EXCLUDE_MAP.clock.forEach(function (c) { excludeSet[c] = true; });
    return {
      cur: cloneAggFiltered(st.cur, excludeSet),
      prev: st.prev ? cloneAggFiltered(st.prev, excludeSet) : null,
      yoy: st.yoy ? cloneAggFiltered(st.yoy, excludeSet) : null
    };
  }

  /* ---------- 图表实例管理 ---------- */
  var charts = {};
  function ech(id, h) {
    if (typeof window.echarts === 'undefined') return null;
    if (charts[id]) { try { charts[id].dispose(); } catch (e) {} }
    var el = document.getElementById(id); if (!el) return null;
    el.style.height = (h || 360) + 'px';
    // 最高清晰度：强制至少 3 倍物理像素渲染，高分辨率屏幕可更高
    var dpr = Math.max(window.devicePixelRatio || 1, 3);
    charts[id] = window.echarts.init(el, null, { renderer: 'canvas', devicePixelRatio: dpr });
    return charts[id];
  }

  /* ---------- 1. KPI ---------- */
  function renderKpi(st) {
    var el = document.getElementById('gaKpi'); if (!el) return;
    var c = st.cur;
    function grpShare(g) { return c.occ ? c.byGrp[g].occ / c.occ : 0; }
    function contrRate(occ) { return c.avail ? occ / c.avail : 0; }
    var cards = [
      { t: '总收入', v: fmtMoney(c.rev) },
      { t: '总间夜', v: fmtInt(c.occ) },
      { t: 'ADR', v: fmtMoney(c.occ ? c.rev / c.occ : 0) },
      { t: 'RevPAR', v: fmtMoney(c.avail ? c.rev / c.avail : 0), s: '近似' },
      { t: '贡献率', v: fmtPct(contrRate(c.occ)), s: '间夜/可用房' },
      { t: 'OTA占比', v: fmtPct(grpShare('OTA')) },
      { t: '会员占比', v: fmtPct(grpShare('会员')) },
      { t: '企业会员占比', v: fmtPct(grpShare('企业会员')) },
      { t: '散客占比', v: fmtPct(grpShare('散客')) },
      { t: '抖音占比', v: fmtPct(grpShare('抖音')) }
    ];
    el.innerHTML = cards.map(function (x) {
      return '<div class="ga-kpi-card"><div class="ga-kpi-v">' + x.v + '</div><div class="ga-kpi-t">' + x.t + '</div>' + (x.s ? '<div class="ga-kpi-s">' + x.s + '</div>' : '') + '</div>';
    }).join('');
  }

  /* ---------- 2. 占比环形图 ---------- */
  function renderDonut(st) {
    var c = ech('chGaDonut'); if (!c) return;
    var cur = st.cur, yoy = st.yoy;
    function dimOf(obj, g) { return obj && obj.byGrp && obj.byGrp[g] ? obj.byGrp[g] : { occ: 0, rev: 0, avail: 0 }; }
    function calcAdr(dim) { return dim.occ ? dim.rev / dim.occ : 0; }
    function fmtRate(curV, baseV) { if (!baseV) return '—'; var r = diffRate(curV, baseV); return rateStr(r); }
    function makeItem(g, color) {
      var dim = cur.byGrp[g] || { occ: 0, rev: 0, avail: 0 };
      var yd = dimOf(yoy, g);
      return {
        name: g,
        value: Math.round(dim.occ),
        itemStyle: { color: color },
        adr: calcAdr(dim),
        yoyOcc: Math.round(yd.occ),
        yoyDiff: Math.round(dim.occ - yd.occ),
        yoyRateStr: fmtRate(dim.occ, yd.occ)
      };
    }
    var data = GROUP_ORDER.map(function (g) { return makeItem(g, COLOR[g]); }).filter(function (d) { return d.value > 0; });
    if (cur.byGrp['未归类'] && cur.byGrp['未归类'].occ > 0) data.push(makeItem('未归类', COLOR['未归类']));
    var showCompare = S.donut.showPrev || S.donut.showYoyVal || S.donut.showYoyRate;
    c.setOption({
      tooltip: { trigger: 'item', formatter: function (p) {
        var lines = [p.name, '间夜: ' + fmtInt(p.value) + ' (' + p.percent + '%)'];
        if (S.donut.showAdr) lines.push('ADR: ' + fmtMoney(p.data.adr));
        if (S.donut.showPrev) lines.push('同期间夜: ' + fmtInt(p.data.yoyOcc));
        if (S.donut.showYoyVal) lines.push('同比值: ' + signedInt(p.data.yoyDiff));
        if (S.donut.showYoyRate) lines.push('间夜同比率: ' + p.data.yoyRateStr);
        return lines.join('<br/>');
      }},
      legend: { bottom: 0 },
      series: [{
        type: 'pie', radius: ['40%', '68%'], center: ['50%', '44%'], avoidLabelOverlap: true,
        label: {
          formatter: function (p) {
            var lines = [p.name, p.percent + '%'];
            if (S.donut.showAdr) lines.push('ADR ' + fmtMoney(p.data.adr));
            return lines.join('\n');
          },
          fontSize: 11
        },
        data: data
      }]
    });
    c.off && c.off('click');
    c.on('click', function (p) {
      if (GROUP_ORDER.indexOf(p.name) >= 0) { S.chSel = { group: p.name, channel: '' }; renderAll(); }
      else { S.chSel = { group: '', channel: '' }; renderAll(); }
    });
    // 右侧数据对比表
    var side = document.getElementById('gaDonutSide');
    var tbl = document.getElementById('gaDonutTbl');
    if (side && tbl) {
      side.classList.toggle('hidden', !showCompare);
      if (showCompare) {
        var heads = ['板块', '本期'];
        if (S.donut.showPrev) heads.push('同期');
        if (S.donut.showYoyVal) heads.push('同比值');
        if (S.donut.showYoyRate) heads.push('同比率');
        var headHtml = '<tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr>';
        var rows = data.map(function (d) {
          var cells = [
            '<span class="ga-dot" style="background:' + (d.itemStyle && d.itemStyle.color || '#94a3b8') + '"></span>' + d.name,
            fmtInt(d.value)
          ];
          if (S.donut.showPrev) cells.push(fmtInt(d.yoyOcc));
          if (S.donut.showYoyVal) cells.push('<span class="ga-num ' + (d.yoyDiff >= 0 ? 'ga-up' : 'ga-down') + '">' + signedInt(d.yoyDiff) + '</span>');
          if (S.donut.showYoyRate) {
            var r = diffRate(d.value, d.yoyOcc);
            cells.push('<span class="ga-num ' + (r >= 0 ? 'ga-up' : 'ga-down') + '">' + rateStr(r) + '</span>');
          }
          return '<tr>' + cells.map(function (cell) { return '<td>' + cell + '</td>'; }).join('') + '</tr>';
        }).join('');
        tbl.innerHTML = '<table class="ga-tbl"><thead>' + headHtml + '</thead><tbody>' + rows + '</tbody></table>';
      }
    }
  }

  /* ---------- 3. 趋势图（分面小图） ---------- */
  function renderTrend(st) {
    var months = periodMonths();
    var scope = inferTrendScope();
    var isHotelChannels = scope === 'hotel';
    var hotelCode = isHotelChannels ? (S.org.hotel || Object.keys(st.cur.byHotel)[0] || '') : '';
    var regionKeys = Object.keys(st.cur.byRegion).sort();
    var brandKeys = Object.keys(st.cur.byBrand).sort();
    var isMultiRegion = scope === 'region' && regionKeys.length > 1;
    var isMultiBrand = scope === 'brand' && brandKeys.length > 1;
    var isChannelFacet = scope === 'group' || isHotelChannels || isMultiRegion || isMultiBrand;
    var n = (isChannelFacet ? GROUP_ORDER.length : scope === 'region' ? regionKeys.length : brandKeys.length);
    var rows = Math.ceil(n / 2);
    var c = ech('chGaTrend', rows * 260 + 80); if (!c) return;
    if (months.length < 2) {
      c.setOption({ title: { text: '请选择「区间」或「年度」以查看趋势', left: 'center', top: 'center', textStyle: { color: '#94a3b8', fontSize: 13 } }, xAxis: { show: false }, yAxis: { show: false }, series: [] });
      return;
    }
    var metric = S.trendMetric === 'revpar' ? 'share' : S.trendMetric;
    var showPrev = S.trend.showPrev, showYoyVal = S.trend.showYoyVal, showYoyRate = S.trend.showYoyRate;
    var seriesNames = [];
    if (scope === 'group' || isHotelChannels || isMultiRegion || isMultiBrand) seriesNames = GROUP_ORDER.slice();
    else if (scope === 'region') seriesNames = regionKeys;
    else seriesNames = brandKeys;

    function metricVal(dimObj, total) {
      var occ = dimObj.occ, rev = dimObj.rev, avail = dimObj.avail;
      if (metric === 'rev') return rev;
      if (metric === 'occ') return occ;
      if (metric === 'adr') return occ ? rev / occ : 0;
      if (metric === 'share') return total && total.occ ? occ / total.occ : 0;
      if (metric === 'contr') return avail ? occ / avail : 0;
      return occ;
    }
    function labelVal(v, m) {
      m = m || metric;
      if (!isFinite(v) || v == null) return '';
      if (m === 'rev') return v >= 10000 ? (v / 10000).toFixed(1) + '万' : Math.round(v) + '';
      if (m === 'occ') return Math.round(v) + '';
      if (m === 'adr') return Math.round(v) + '';
      if (m === 'share' || m === 'contr') return (v * 100).toFixed(1) + '%';
      return Math.round(v) + '';
    }
    function rateLabel(v) {
      if (!isFinite(v) || v == null) return '';
      return (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
    }
    function tooltipVal(v, isRate) {
      if (v == null || !isFinite(v)) return '—';
      if (isRate) return (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
      if (metric === 'rev') return v >= 10000 ? (v / 10000).toFixed(1) + '万' : Math.round(v).toLocaleString();
      if (metric === 'occ') return Math.round(v).toLocaleString();
      if (metric === 'adr') return Math.round(v).toLocaleString();
      if (metric === 'share' || metric === 'contr') return (v * 100).toFixed(1) + '%';
      return Math.round(v).toLocaleString();
    }
    var yName = ({ rev: '收入', adr: 'ADR', share: '渠道占比', occ: '间夜', contr: '贡献率' })[metric] || '';
    var palette = ['#3b82f6', '#a855f7', '#06b6d4', '#22c55e', '#f97316', '#94a3b8', '#ef4444', '#8b5cf6', '#14b8a6', '#f59e0b'];

    var curYear = S.year;
    var yoyYear = curYear - 1;
    var curName = '本期(' + curYear + ')';
    var yoyName = '同期(' + yoyYear + ')';

    function hexToRgba(hex, a) {
      hex = hex.replace('#', '');
      if (hex.length === 3) hex = hex.split('').map(function (c) { return c + c; }).join('');
      var r = parseInt(hex.slice(0, 2), 16);
      var g = parseInt(hex.slice(2, 4), 16);
      var b = parseInt(hex.slice(4, 6), 16);
      return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
    }

    // 分面布局：每行 2 个，图放大
    n = seriesNames.length;
    var cols = Math.min(2, n);
    rows = Math.ceil(n / cols);
    var padX = 4, padY = 6;
    var gapX = 3, gapY = 4;
    var cellW = (100 - padX * 2 - gapX * (cols - 1)) / cols;
    var cellH = (100 - padY * 2 - gapY * (rows - 1)) / rows;
    var grids = [], titles = [], xAxes = [], yAxes = [], series = [];
    var isRegionChannels = scope === 'region' && !isMultiRegion;
    var isBrandChannels = scope === 'brand' && !isMultiBrand;
    var channelNames = GROUP_ORDER.slice();
    seriesNames.forEach(function (name, i) {
      var col = i % cols, row = Math.floor(i / cols);
      var left = padX + col * (cellW + gapX);
      var top = padY + row * (cellH + gapY);
      var color = isChannelFacet ? (COLOR[name] || palette[i % palette.length]) : palette[i % palette.length];
      var displayName = name;
      grids.push({ left: left + '%', top: top + '%', width: cellW + '%', height: cellH + '%', containLabel: true });

      // 区域维度下每个分面展示多系列（各渠道），标题不再用单一颜色标记
      var titleColor = isRegionChannels ? '#64748b' : color;
      var titleText, titleRich;
      if (isRegionChannels) {
        titleText = '{name|' + displayName + '}' +
          (showPrev ? ' ' + curYear + ' / ' + yoyYear : ' ' + curYear) +
          (showYoyVal ? ' 同比' : '') +
          (showYoyRate ? ' 率' : '');
        titleRich = { name: { fontSize: 13, fontWeight: 'bold', color: titleColor, padding: [0, 6, 0, 0] } };
      } else {
        titleText = '{name|' + displayName + '}' +
          (showPrev ? ' {cur|●} ' + curYear + ' {yoy|●} ' + yoyYear : ' {cur|●} ' + curYear) +
          (showYoyVal ? ' {diff|◆} 同比' : '') +
          (showYoyRate ? ' {rate|▲} 率' : '');
        titleRich = {
          name: { fontSize: 13, fontWeight: 'bold', color: titleColor, padding: [0, 6, 0, 0] },
          cur: { fontSize: 12, color: titleColor },
          yoy: { fontSize: 12, color: hexToRgba(titleColor, 0.45) },
          diff: { fontSize: 10, color: '#b45309' },
          rate: { fontSize: 10, color: '#991b1b' }
        };
      }
      titles.push({
        text: titleText, left: left + '%', top: (top - 4) + '%',
        textStyle: { fontSize: 11, color: '#64748b', rich: titleRich }
      });
      xAxes.push({ gridIndex: i, type: 'category', data: months.map(ymLabel), axisLabel: { rotate: 40, fontSize: 10 }, axisTick: { show: false } });

      var leftAxisIndex = showYoyRate ? i * 2 : i;
      yAxes.push({ gridIndex: i, type: 'value', name: i === 0 ? yName : '', nameTextStyle: { fontSize: 10, padding: [0, 0, 0, -20] }, splitLine: { lineStyle: { type: 'dashed' } }, axisLabel: { fontSize: 10 } });
      if (showYoyRate) {
        yAxes.push({ gridIndex: i, type: 'value', name: i === 0 ? '同比率' : '', nameTextStyle: { fontSize: 10, padding: [0, -20, 0, 0] }, splitLine: { show: false }, axisLabel: { fontSize: 10, formatter: function (v) { return (v * 100).toFixed(0) + '%'; } }, position: 'right' });
      }

      // 子系列：单区域/单品牌维度下展示维度内各渠道；多区域/多品牌维度下展示各维度对比；集团/门店维度展示自身单一序列
      var subNames;
      if (isMultiRegion) subNames = regionKeys;
      else if (isMultiBrand) subNames = brandKeys;
      else if (isRegionChannels || isBrandChannels) subNames = channelNames;
      else subNames = [name];
      subNames.forEach(function (subName, subIdx) {
        var subColor;
        if (isMultiRegion || isMultiBrand) subColor = palette[subIdx % palette.length];
        else if (isRegionChannels || isBrandChannels) subColor = COLOR[subName] || palette[subIdx % palette.length];
        else subColor = color;

        var curData = [], prevData = [], yoyValData = [], yoyRateData = [];
        months.forEach(function (ym) {
          function getDim(y) {
            var a = periodStat([y]);
            if (scope === 'group') return a.byGrp[name];
            if (isMultiRegion) return a.byRegion[subName] ? a.byRegion[subName].byGrp[name] : null;
            if (isRegionChannels) return a.byRegion[name] ? a.byRegion[name].byGrp[subName] : null;
            if (isMultiBrand) return a.byBrand[subName] ? a.byBrand[subName].byGrp[name] : null;
            if (scope === 'hotel') return a.byHotel[hotelCode] ? a.byHotel[hotelCode].byGrp[name] : null;
            // 单品牌
            return a.byBrand[name] ? a.byBrand[name].byGrp[subName] : null;
          }
          function getTotal(y) {
            var a = periodStat([y]);
            if (scope === 'group') return a;
            if (isMultiRegion) return a.byRegion[subName];
            if (isRegionChannels) return a.byRegion[S.org.regions[0]];
            if (isMultiBrand) return a.byBrand[subName];
            if (scope === 'brand') return a.byBrand[S.org.brands[0]];
            if (scope === 'hotel') return a.byHotel[hotelCode];
            // 单品牌兜底
            return a.byBrand[name];
          }
          function getVal(dim, total) {
            if (!dim) return null;
            return +(metricVal(dim, total)).toFixed(4);
          }
          var curTotal = getTotal(ym);
          var curDim = getDim(ym);
          var cv = getVal(curDim, curTotal);
          curData.push(cv);
          var ymYoy = yoyYm(ym);
          var yoyDim = ((showPrev || showYoyVal || showYoyRate) && ymYoy && YMS.indexOf(ymYoy) >= 0) ? getDim(ymYoy) : null;
          var yoyTotal = yoyDim ? getTotal(ymYoy) : null;
          var yv = getVal(yoyDim, yoyTotal);
          prevData.push((showPrev && yv != null) ? yv : null);
          yoyValData.push((cv != null && yv != null) ? +(cv - yv).toFixed(4) : null);
          yoyRateData.push((yv != null && cv != null && yv > 0) ? +((cv - yv) / yv).toFixed(4) : null);
        });

        var hasCompare = showPrev || showYoyVal || showYoyRate;
        var curType = hasCompare ? 'bar' : 'line';
        var baseSeriesName = (scope === 'region' || scope === 'brand') ? subName : curName;
        var baseSeries = {
          name: baseSeriesName, type: curType, xAxisIndex: i, yAxisIndex: leftAxisIndex, data: curData,
          smooth: true, connectNulls: true, symbol: 'circle', symbolSize: 5,
          itemStyle: { color: subColor }, label: { show: true, position: 'top', distance: 3, fontSize: 9, color: subColor, fontWeight: 'bold', formatter: function (p) { return labelVal(p.value); } }
        };
        if (curType === 'line') baseSeries.lineStyle = { width: 2.5 };
        series.push(baseSeries);

        if (showPrev) {
          series.push({
            name: (scope === 'region' || scope === 'brand') ? subName + ' 同期' : yoyName, type: 'bar', xAxisIndex: i, yAxisIndex: leftAxisIndex, data: prevData,
            itemStyle: { color: subColor, opacity: 0.45 }, barGap: '0%',
            label: { show: true, position: 'top', distance: 3, fontSize: 9, color: '#64748b', formatter: function (p) { return labelVal(p.value); } }
          });
        }
        if (showYoyVal) {
          series.push({
            name: (scope === 'region' || scope === 'brand') ? subName + ' 同比值' : '同比值', type: 'line', xAxisIndex: i, yAxisIndex: leftAxisIndex, data: yoyValData,
            smooth: true, connectNulls: true, symbol: 'diamond', symbolSize: 7,
            lineStyle: { width: 3, type: 'dashed' }, itemStyle: { color: '#b45309' },
            label: { show: true, position: 'top', distance: 3, fontSize: 11, fontWeight: 'bold', color: '#b45309',
              textBorderColor: '#ffffff', textBorderWidth: 2, formatter: function (p) { return labelVal(p.value); } }
          });
        }
        if (showYoyRate) {
          series.push({
            name: (scope === 'region' || scope === 'brand') ? subName + ' 同比率' : '同比率', type: 'line', xAxisIndex: i, yAxisIndex: leftAxisIndex + 1, data: yoyRateData,
            smooth: true, connectNulls: true, symbol: 'triangle', symbolSize: 7,
            lineStyle: { width: 3, type: 'solid' }, itemStyle: { color: '#991b1b' },
            label: { show: true, position: 'top', distance: 3, fontSize: 11, fontWeight: 'bold', color: '#991b1b',
              textBorderColor: '#ffffff', textBorderWidth: 2, formatter: function (p) { return rateLabel(p.value); } }
          });
        }
      });
    });

    c.setOption({
      title: titles,
      tooltip: {
        trigger: 'axis',
        formatter: function (params) {
          var head = params[0].name;
          var lines = [head];
          params.forEach(function (p) {
            var isRate = p.seriesName === '同比率';
            lines.push('<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + (p.color || '#999') + ';margin-right:6px"></span>' + p.seriesName + ': ' + tooltipVal(p.value, isRate));
          });
          return lines.join('<br/>');
        }
      },
      grid: grids,
      xAxis: xAxes,
      yAxis: yAxes,
      series: series
    });
  }

  /* ---------- 4. 渠道排行 Top10 ---------- */
  function renderRank(st) {
    var c = ech('chGaRank'); if (!c) return;
    var cur = st.cur, sort = S.rankSort;
    var rows = Object.keys(cur.byCh).map(function (ch) {
      var o = cur.byCh[ch];
      var adr = o.occ ? o.rev / o.occ : 0;
      var revpar = cur.avail ? o.rev / cur.avail : 0;
      var contr = cur.avail ? o.occ / cur.avail : 0;
      var share = cur.occ ? o.occ / cur.occ : 0;
      return { ch: ch, occ: o.occ, rev: o.rev, adr: adr, revpar: revpar, contr: contr, share: share };
    });
    rows.sort(function (a, b) { return b[sort] - a[sort]; });
    rows = rows.slice(0, 10);
    var names = rows.map(function (r) { return r.ch; }).reverse();
    var vals = rows.map(function (r) {
      if (sort === 'rev') return Math.round(r.rev);
      if (sort === 'occ') return Math.round(r.occ);
      if (sort === 'adr') return +r.adr.toFixed(1);
      if (sort === 'revpar') return +r.revpar.toFixed(1);
      if (sort === 'contr') return +(r.contr * 100).toFixed(1);
      return +(r.share * 100).toFixed(1);
    }).reverse();
    var unit = ({ rev: '', occ: '', adr: '', revpar: '', contr: '%', share: '%' })[sort];
    c.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: function (ps) { return ps[0].name + ': ' + fmtInt(ps[0].value) + unit; } },
      grid: { left: 120, right: 40, top: 10, bottom: 20 },
      xAxis: { type: 'value' },
      yAxis: { type: 'category', data: names },
      series: [{ type: 'bar', data: vals, itemStyle: { color: '#3b82f6' }, label: { show: true, position: 'right' } }]
    });
  }

  /* ---------- 5. 区域分析 ---------- */
  function renderRegion(st) {
    var c = ech('chGaRegion'); if (!c) return;
    var cur = st.cur, br = cur.byRegion;
    var names = Object.keys(br).sort(function (a, b) { return br[b].rev - br[a].rev; });
    var vals = names.map(function (n) { return Math.round(br[n].rev); });
    c.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      grid: { left: 80, right: 40, top: 10, bottom: 20 },
      xAxis: { type: 'value' },
      yAxis: { type: 'category', data: names },
      series: [{ type: 'bar', data: vals, itemStyle: { color: '#0ea5e9' }, label: { show: true, position: 'right', formatter: function (p) { return fmtMoney(p.value); } } }]
    });
    // 表
    var tb = document.getElementById('tblGaRegion'); if (tb) {
      var head = '<tr><th>区域</th><th class="ga-num">收入</th><th class="ga-num">ADR</th><th class="ga-num">RevPAR</th><th class="ga-num">贡献率</th><th class="ga-num">OTA占比</th><th class="ga-num">会员占比</th></tr>';
      var body = names.map(function (n) {
        var d = br[n];
        var occ = d.occ, rev = d.rev, avail = d.avail;
        var ota = d.byGrp && d.byGrp['OTA'] ? d.byGrp['OTA'].occ / occ : 0;
        var mem = d.byGrp && d.byGrp['会员'] ? d.byGrp['会员'].occ / occ : 0;
        return '<tr><td>' + n + '</td><td class="ga-num">' + fmtMoney(rev) + '</td><td class="ga-num">' + fmtMoney(occ ? rev / occ : 0) + '</td><td class="ga-num">' + fmtMoney(avail ? rev / avail : 0) + '</td><td class="ga-num">' + fmtPct(avail ? occ / avail : 0) + '</td><td class="ga-num">' + fmtPct(ota) + '</td><td class="ga-num">' + fmtPct(mem) + '</td></tr>';
      }).join('');
      tb.innerHTML = '<table class="ga-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
    }
  }

  /* ---------- 6. 品牌矩阵 ---------- */
  function renderBrand(st) {
    var el = document.getElementById('tblGaBrand'); if (!el) return;
    var cur = st.cur, bb = cur.byBrand;
    var names = Object.keys(bb).sort(function (a, b) { return bb[b].rev - bb[a].rev; });
    function grpShareOf(g, dim) { return dim.occ && dim.byGrp && dim.byGrp[g] ? dim.byGrp[g].occ / dim.occ : 0; }
    var head = '<tr><th>品牌</th><th class="ga-num">收入</th><th class="ga-num">ADR</th><th class="ga-num">RevPAR</th><th class="ga-num">贡献率</th><th class="ga-num">OTA占比</th><th class="ga-num">会员占比</th><th class="ga-num">企业会员占比</th><th class="ga-num">散客占比</th></tr>';
    var body = names.map(function (n) {
      var d = bb[n]; var occ = d.occ, rev = d.rev, avail = d.avail;
      return '<tr><td>' + n + '</td><td class="ga-num">' + fmtMoney(rev) + '</td><td class="ga-num">' + fmtMoney(occ ? rev / occ : 0) + '</td><td class="ga-num">' + fmtMoney(avail ? rev / avail : 0) + '</td><td class="ga-num">' + fmtPct(avail ? occ / avail : 0) + '</td><td class="ga-num">' + fmtPct(grpShareOf('OTA', d)) + '</td><td class="ga-num">' + fmtPct(grpShareOf('会员', d)) + '</td><td class="ga-num">' + fmtPct(grpShareOf('企业会员', d)) + '</td><td class="ga-num">' + fmtPct(grpShareOf('散客', d)) + '</td></tr>';
    }).join('');
    el.innerHTML = '<table class="ga-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
  }

  /* ---------- 7. 门店明细 ---------- */
  function renderHotel(st) {
    var el = document.getElementById('tblGaHotel'); if (!el) return;
    var cur = st.cur, bh = cur.byHotel;
    var rows = Object.keys(bh).map(function (code) {
      var d = bh[code];
      var occ = d.occ, rev = d.rev, avail = d.avail;
      var grp = {}; GROUP_ORDER.forEach(function (g) { grp[g] = d.byGrp && d.byGrp[g] ? d.byGrp[g].occ / occ : 0; });
      return { code: code, d: d, occ: occ, rev: rev, avail: avail, grp: grp, adr: occ ? rev / occ : 0, revpar: avail ? rev / avail : 0, contr: avail ? occ / avail : 0 };
    });
    rows.sort(function (a, b) { return b.rev - a.rev; });
    var head = '<tr><th>区域</th><th>品牌</th><th>门店</th><th class="ga-num">收入</th><th class="ga-num">贡献率</th><th class="ga-num">ADR</th><th class="ga-num">RevPAR</th><th class="ga-num">OTA占比</th><th class="ga-num">会员占比</th><th class="ga-num">企业会员占比</th><th class="ga-num">散客占比</th></tr>';
    var body = rows.map(function (r) {
      return '<tr data-code="' + r.code + '" style="cursor:pointer"><td>' + (r.d.region || '') + '</td><td>' + (r.d.brand || '') + '</td><td>' + (r.d.name || r.code) + '</td>' +
        '<td class="ga-num">' + fmtMoney(r.rev) + '</td><td class="ga-num">' + fmtPct(r.contr) + '</td><td class="ga-num">' + fmtMoney(r.adr) + '</td><td class="ga-num">' + fmtMoney(r.revpar) + '</td>' +
        '<td class="ga-num">' + fmtPct(r.grp['OTA']) + '</td><td class="ga-num">' + fmtPct(r.grp['会员']) + '</td><td class="ga-num">' + fmtPct(r.grp['企业会员']) + '</td><td class="ga-num">' + fmtPct(r.grp['散客']) + '</td></tr>';
    }).join('');
    el.innerHTML = '<table class="ga-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
    el.onclick = function (ev) {
      var tr = ev.target.closest('tr'); if (!tr || !tr.getAttribute('data-code')) return;
      openHotelModal(tr.getAttribute('data-code'), st);
    };
  }
  function openHotelModal(code, st) {
    var months = periodMonths();
    var blk = months.map(function (ym) { return BM[String(ym)]; }).filter(Boolean);
    var hotels = [];
    blk.forEach(function (b) { (b.hotels || []).forEach(function (h) { if (h.code === code) hotels.push(h); }); });
    if (!hotels.length) return;
    // 聚合所选月份内的渠道数据（原逻辑只取最后一个月，导致多选月份时明细与趋势不一致）
    var meta = hotels[0];
    var gran = {};
    hotels.forEach(function (h) {
      Object.keys(h.gran || {}).forEach(function (ch) {
        var v = h.gran[ch] || {};
        var o = num(v.occ), rv = num(v.rev);
        if (o <= 0 && rv <= 0) return;
        if (!gran[ch]) gran[ch] = { occ: 0, rev: 0 };
        gran[ch].occ += o;
        gran[ch].rev += rv;
      });
    });
    var totalOcc = totalGranOcc(gran);
    Object.keys(gran).forEach(function (ch) { gran[ch].share = totalOcc ? gran[ch].occ / totalOcc : 0; });
    var body = document.getElementById('gaModalBody');
    var title = document.getElementById('gaModalTitle');
    var head = '<tr><th>板块</th><th>渠道</th><th class="ga-num">间夜</th><th class="ga-num">房费</th><th class="ga-num">间夜占比</th></tr>';
    var body2 = '';
    GROUP_ORDER.forEach(function (g) {
      CHANNEL_TREE[g].forEach(function (node) {
        node.children.forEach(function (ch) {
          var v = gran[ch] || {};
          var o = num(v.occ);
          if (o <= 0) return;
          body2 += '<tr><td>' + g + '</td><td>' + ch + '</td><td class="ga-num">' + fmtInt(o) + '</td><td class="ga-num">' + fmtMoney(v.rev) + '</td><td class="ga-num">' + fmtPct(totalOcc ? o / totalOcc : 0) + '</td></tr>';
        });
      });
    });
    title.textContent = (meta.name || code) + ' · 客源明细（' + months.map(ymLabel).join('~') + '）';
    body.innerHTML = '<table class="ga-tbl"><thead>' + head + '</thead><tbody>' + body2 + '</tbody></table>';
    var modal = document.getElementById('gaHotelModal');
    if (modal) modal.classList.remove('hidden');
  }

  /* ---------- 8. 钟点房独立 ---------- */
  function renderClock(st) {
    var cur = st.cur;
    var ck = document.getElementById('gaClockKpi');
    var totalClockOcc = 0, totalClockRev = 0;
    CLOCK_CHANNELS.forEach(function (ch) { totalClockOcc += cur.byCh[ch] ? cur.byCh[ch].occ : 0; totalClockRev += cur.byCh[ch] ? cur.byCh[ch].rev : 0; });
    if (ck) {
      ck.innerHTML = [
        { t: '钟点房总间夜', v: fmtInt(totalClockOcc) },
        { t: '钟点房总收入', v: fmtMoney(totalClockRev) },
        { t: '占总体间夜比', v: fmtPct(cur.occ ? totalClockOcc / cur.occ : 0), s: '独立口径' }
      ].map(function (x) { return '<div class="ga-kpi-card"><div class="ga-kpi-v">' + x.v + '</div><div class="ga-kpi-t">' + x.t + '</div>' + (x.s ? '<div class="ga-kpi-s">' + x.s + '</div>' : '') + '</div>'; }).join('');
    }
    var c1 = ech('chGaClockPie');
    if (c1) {
      var data = CLOCK_CHANNELS.map(function (ch) {
        return { name: ch, value: Math.round(cur.byCh[ch] ? cur.byCh[ch].occ : 0), itemStyle: { color: CLOCK_COLOR[ch] || COLOR['钟点房'] } };
      }).filter(function (d) { return d.value > 0; });
      c1.setOption({
        tooltip: { trigger: 'item' }, legend: { bottom: 0 },
        series: [{ type: 'pie', radius: ['40%', '68%'], label: { formatter: '{b}\n{d}%' }, data: data }]
      });
    }
    var c2 = ech('chGaClockTrend');
    if (c2) {
      var months = periodMonths();
      if (months.length < 2) { c2.setOption({ title: { text: '请选区间/年度', left: 'center', top: 'center', textStyle: { color: '#94a3b8', fontSize: 12 } }, xAxis: { show: false }, yAxis: { show: false }, series: [] }); }
      else {
        var series = CLOCK_CHANNELS.map(function (ch) {
          var data = months.map(function (ym) {
            var a = periodStat([ym]); return Math.round(a.byCh[ch] ? a.byCh[ch].occ : 0);
          });
          return { name: ch, type: 'bar', data: data, itemStyle: { color: CLOCK_COLOR[ch] || COLOR['钟点房'] } };
        });
        c2.setOption({
          tooltip: { trigger: 'axis' }, legend: { bottom: 0, type: 'scroll' },
          grid: { left: 50, right: 20, top: 20, bottom: 50 },
          xAxis: { type: 'category', data: months.map(ymLabel), axisLabel: { rotate: 45, fontSize: 10 } },
          yAxis: { type: 'value', name: '间夜' },
          series: series
        });
      }
    }
    var tb = document.getElementById('tblGaClock');
    if (tb) {
      var prev = st.prev, yoy = st.yoy;
      var head = '<tr><th>渠道</th><th class="ga-num">间夜</th><th class="ga-num">房费</th><th class="ga-num">间夜占比</th><th class="ga-num">环比</th><th class="ga-num">同比</th></tr>';
      var body = CLOCK_CHANNELS.map(function (ch) {
        var o = cur.byCh[ch] ? cur.byCh[ch].occ : 0, rv = cur.byCh[ch] ? cur.byCh[ch].rev : 0;
        var prevO = (prev && prev.byCh[ch]) ? prev.byCh[ch].occ : 0;
        var yoyO = (yoy && yoy.byCh[ch]) ? yoy.byCh[ch].occ : 0;
        var pr = diffRate(o, prevO), yr = diffRate(o, yoyO);
        return '<tr><td>' + ch + '</td><td class="ga-num">' + fmtInt(o) + '</td><td class="ga-num">' + fmtMoney(rv) + '</td><td class="ga-num">' + fmtPct(totalClockOcc ? o / totalClockOcc : 0) + '</td>' +
          '<td class="ga-num ' + (pr >= 0 ? 'ga-up' : 'ga-down') + '">' + rateStr(pr) + '</td>' +
          '<td class="ga-num ' + (yr >= 0 ? 'ga-up' : 'ga-down') + '">' + rateStr(yr) + '</td></tr>';
      }).join('');
      tb.innerHTML = '<table class="ga-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';
    }
  }

  /* ---------- 9. 渠道结构明细（树形表） ---------- */
  var STRUCTURE_EXPANDED = {};
  function buildStructureTree() {
    var tree = [];
    GROUP_ORDER.forEach(function (g) {
      var subNodes = (CHANNEL_TREE[g] || []).map(function (node) {
        // 子分组下只有一项时，直接提升为叶子行，避免同名父子重复及无意义下拉
        if (node.children && node.children.length === 1) {
          var ch = node.children[0];
          return { name: ch, level: 2, channel: ch, children: [] };
        }
        return {
          name: node.name,
          level: 2,
          children: (node.children || []).map(function (ch) {
            return { name: ch, level: 3, channel: ch, children: [] };
          })
        };
      });
      tree.push({ name: g, level: 1, group: g, children: subNodes });
    });
    return tree;
  }
  function pruneStructureTree(tree) {
    var ex = S.struct.exclude;
    if (!ex.douyin && !ex.free && !ex.clock) return tree;
    var excludeSet = {};
    if (ex.douyin) EXCLUDE_MAP.douyin.forEach(function (c) { excludeSet[c] = true; });
    if (ex.free) EXCLUDE_MAP.free.forEach(function (c) { excludeSet[c] = true; });
    if (ex.clock) EXCLUDE_MAP.clock.forEach(function (c) { excludeSet[c] = true; });
    return tree.map(function (grp) {
      var filteredChildren = grp.children.map(function (sub) {
        // 已压缩为叶子行的节点按 channel 直接剔除
        if (sub.channel) return excludeSet[sub.channel] ? null : sub;
        var filteredLeaves = (sub.children || []).filter(function (leaf) { return !excludeSet[leaf.channel]; });
        if (!filteredLeaves.length) return null;
        return { name: sub.name, level: sub.level, children: filteredLeaves };
      }).filter(Boolean);
      if (!filteredChildren.length) return null;
      return { name: grp.name, level: grp.level, group: grp.group, children: filteredChildren };
    }).filter(Boolean);
  }
  function sumNodeMetrics(node, st) {
    var cur = st.cur, prev = st.prev, yoy = st.yoy;
    if (node.channel) {
      var ch = node.channel;
      var o = cur.byCh[ch] ? cur.byCh[ch].occ : 0;
      var rv = cur.byCh[ch] ? cur.byCh[ch].rev : 0;
      var po = prev && prev.byCh[ch] ? prev.byCh[ch].occ : 0;
      var prv = prev && prev.byCh[ch] ? prev.byCh[ch].rev : 0;
      var yo = yoy && yoy.byCh[ch] ? yoy.byCh[ch].occ : 0;
      var yrv = yoy && yoy.byCh[ch] ? yoy.byCh[ch].rev : 0;
      node.occ = o; node.rev = rv; node.prevOcc = po; node.prevRev = prv; node.yoyOcc = yo; node.yoyRev = yrv;
    } else {
      node.occ = 0; node.rev = 0; node.prevOcc = 0; node.prevRev = 0; node.yoyOcc = 0; node.yoyRev = 0;
      node.children.forEach(function (c) {
        sumNodeMetrics(c, st);
        node.occ += c.occ; node.rev += c.rev;
        node.prevOcc += c.prevOcc; node.prevRev += c.prevRev;
        node.yoyOcc += c.yoyOcc; node.yoyRev += c.yoyRev;
      });
    }
  }
  function renderStructureTable(st) {
    var el = document.getElementById('tblGaStructure'); if (!el) return;
    var fst = applyExcludeToSt(st);
    var tree = buildStructureTree();
    tree = pruneStructureTree(tree);
    tree.forEach(function (n) { sumNodeMetrics(n, fst); });

    var cur = fst.cur || {}, prev = fst.prev, yoy = fst.yoy;
    var totalOcc = cur.occ || 0, totalRev = cur.rev || 0, totalAvail = cur.avail || 0;
    var prevOcc = prev ? (prev.occ || 0) : 0, prevRev = prev ? (prev.rev || 0) : 0, prevAvail = prev ? (prev.avail || 0) : 0;
    var yoyOcc = yoy ? (yoy.occ || 0) : 0, yoyRev = yoy ? (yoy.rev || 0) : 0, yoyAvail = yoy ? (yoy.avail || 0) : 0;

    var cfg = S.struct;
    var showPrev = cfg.showPrev, showYoyVal = cfg.showYoyVal, showYoyRate = cfg.showYoyRate;
    function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

    var METRICS = [
      { key: 'occ', label: '出租间夜', fmt: fmtInt, bg: 'ga-bg-occ', light: 'ga-bg-occ-light', sign: signedInt },
      { key: 'rev', label: '房费', fmt: fmtMoney, bg: 'ga-bg-rev', light: 'ga-bg-rev-light', sign: function (n) { n = Number(n) || 0; return (n >= 0 ? '+' : '-') + fmtMoney(Math.abs(n)); } },
      { key: 'adr', label: 'ADR', fmt: fmtMoney, bg: 'ga-bg-adr', light: 'ga-bg-adr-light', sign: function (n) { n = Number(n) || 0; return (n >= 0 ? '+' : '-') + fmtMoney(Math.abs(n)); } },
      { key: 'share', label: '间夜占比', fmt: fmtPct, bg: 'ga-bg-share', light: 'ga-bg-share-light', sign: function (n) { n = Number(n) || 0; return (n >= 0 ? '+' : '-') + (Math.abs(n) * 100).toFixed(1) + '%'; } },
      { key: 'contr', label: '贡献率', fmt: fmtPct, bg: 'ga-bg-contr', light: 'ga-bg-contr-light', sign: function (n) { n = Number(n) || 0; return (n >= 0 ? '+' : '-') + (Math.abs(n) * 100).toFixed(1) + '%'; } }
    ];

    // 表头：每个勾选指标后紧跟同期/同比值/同比率；同类指标使用同一底色
    var headCells = [{ label: '渠道', cls: '' }];
    METRICS.forEach(function (m) {
      if (!cfg['show' + cap(m.key)]) return;
      headCells.push({ label: m.label, cls: 'ga-num ' + m.bg });
      if (showPrev) headCells.push({ label: '同期' + m.label, cls: 'ga-num ' + m.bg });
      if (showYoyVal) headCells.push({ label: '同比值', cls: 'ga-num ' + m.bg });
      if (showYoyRate) headCells.push({ label: '同比率', cls: 'ga-num ' + m.bg });
    });
    var headHtml = '<tr>' + headCells.map(function (h) { return '<th class="' + h.cls + '">' + h.label + '</th>'; }).join('') + '</tr>';

    function rowClass(level) {
      if (level === 1) return 'ga-struct-main';
      if (level === 2) return 'ga-struct-sub';
      return 'ga-struct-leaf';
    }
    function yoyColorClass(diff) { return diff >= 0 ? 'ga-up' : 'ga-down'; }
    function yoyRateColorClass(rate) { return (rate != null && rate >= 0) ? 'ga-up' : 'ga-down'; }

    function metricCells(vals) {
      var cells = [];
      METRICS.forEach(function (m) {
        if (!cfg['show' + cap(m.key)]) return;
        var v = vals[m.key];
        var curV = v.cur, prevV = v.prev, yoyV = v.yoy;
        var diff = curV - yoyV;
        var rate = diffRate(curV, yoyV);
        cells.push('<td class="ga-num ' + m.bg + '">' + m.fmt(curV) + '</td>');
        // 2026-08-01 fix: “同期”列统一显示去年同期（yoy），与“同比值/同比率”口径一致
        // 比率类指标（ADR/占比/贡献率）若去年同期为0且本期>0，说明是新增拆分口径，显示“新增”更直观
        var isRatio = (m.key === 'adr' || m.key === 'share' || m.key === 'contr');
        var isNewSplit = isRatio && (!yoyV || yoyV === 0) && curV > 0;
        if (showPrev) cells.push('<td class="ga-num ' + m.bg + '">' + (isNewSplit ? '—' : m.fmt(yoyV)) + '</td>');
        if (showYoyVal) cells.push('<td class="ga-num ' + m.bg + ' ' + (isNewSplit ? '' : yoyColorClass(diff)) + '">' + (isNewSplit ? '新增' : m.sign(diff)) + '</td>');
        if (showYoyRate) cells.push('<td class="ga-num ' + m.bg + '">' + (isNewSplit ? '—' : rateStr(rate)) + '</td>');
      });
      return cells;
    }

    function valsForNode(node) {
      var adr = node.occ ? node.rev / node.occ : 0;
      var prevAdr = node.prevOcc ? node.prevRev / node.prevOcc : 0;
      var yoyAdr = node.yoyOcc ? node.yoyRev / node.yoyOcc : 0;
      return {
        occ: { cur: node.occ, prev: node.prevOcc, yoy: node.yoyOcc },
        rev: { cur: node.rev, prev: node.prevRev, yoy: node.yoyRev },
        adr: { cur: adr, prev: prevAdr, yoy: yoyAdr },
        share: { cur: totalOcc ? node.occ / totalOcc : 0, prev: prevOcc ? node.prevOcc / prevOcc : 0, yoy: yoyOcc ? node.yoyOcc / yoyOcc : 0 },
        contr: { cur: totalAvail ? node.occ / totalAvail : 0, prev: prevAvail ? node.prevOcc / prevAvail : 0, yoy: yoyAvail ? node.yoyOcc / yoyAvail : 0 }
      };
    }
    function valsForTotal() {
      var adr = totalOcc ? totalRev / totalOcc : 0;
      var prevAdr = prevOcc ? prevRev / prevOcc : 0;
      var yoyAdr = yoyOcc ? yoyRev / yoyOcc : 0;
      return {
        occ: { cur: totalOcc, prev: prevOcc, yoy: yoyOcc },
        rev: { cur: totalRev, prev: prevRev, yoy: yoyRev },
        adr: { cur: adr, prev: prevAdr, yoy: yoyAdr },
        share: { cur: totalOcc ? 1 : 0, prev: prevOcc ? 1 : 0, yoy: yoyOcc ? 1 : 0 },
        contr: { cur: totalAvail ? totalOcc / totalAvail : 0, prev: prevAvail ? prevOcc / prevAvail : 0, yoy: yoyAvail ? yoyOcc / yoyAvail : 0 }
      };
    }
    function valsForClock(o, po, yo, rv, prv, yrv, origOcc, origPo, origYo) {
      var adr = o ? rv / o : 0;
      var prevAdr = po ? prv / po : 0;
      var yoyAdr = yo ? yrv / yo : 0;
      return {
        occ: { cur: o, prev: po, yoy: yo },
        rev: { cur: rv, prev: prv, yoy: yrv },
        adr: { cur: adr, prev: prevAdr, yoy: yoyAdr },
        share: { cur: origOcc ? o / origOcc : 0, prev: origPo ? po / origPo : 0, yoy: origYo ? yo / origYo : 0 },
        contr: { cur: totalAvail ? o / totalAvail : 0, prev: prevAvail ? po / prevAvail : 0, yoy: yoyAvail ? yo / yoyAvail : 0 }
      };
    }

    function makeRow(node, path) {
      var expanded = !!STRUCTURE_EXPANDED[path];
      var hasChildren = node.children && node.children.length > 0;
      var indent = (node.level - 1) * 22;
      var arrow = hasChildren ? (expanded ? '▼' : '▶') : '<span style="visibility:hidden">▶</span>';
      var cells = ['<td><span class="ga-struct-arrow" style="margin-left:' + indent + 'px">' + arrow + '</span><span class="ga-struct-name">' + node.name + '</span></td>'];
      cells = cells.concat(metricCells(valsForNode(node)));
      return '<tr class="' + rowClass(node.level) + (hasChildren ? ' ga-struct-parent' : '') + '" data-path="' + path + '">' + cells.join('') + '</tr>';
    }
    function renderNode(node, parentPath) {
      var path = parentPath ? parentPath + '/' + node.name : node.name;
      var html = makeRow(node, path);
      if (STRUCTURE_EXPANDED[path] && node.children) {
        node.children.forEach(function (c) { html += renderNode(c, path); });
      }
      return html;
    }

    var totalRows = ['<tr class="ga-struct-total"><td><span class="ga-struct-arrow" style="visibility:hidden">▶</span><span class="ga-struct-name">集团合计</span></td>' + metricCells(valsForTotal()).join('') + '</tr>'];
    tree.forEach(function (n) { totalRows.push(renderNode(n, '')); });

    // 钟点房独立行
    if (!S.struct.exclude.clock) {
      var clockOcc = 0, clockRev = 0, clockPrevOcc = 0, clockPrevRev = 0, clockYoyOcc = 0, clockYoyRev = 0;
      CLOCK_CHANNELS.forEach(function (ch) {
        clockOcc += st.cur.byCh[ch] ? st.cur.byCh[ch].occ : 0;
        clockRev += st.cur.byCh[ch] ? st.cur.byCh[ch].rev : 0;
        if (st.prev && st.prev.byCh[ch]) { clockPrevOcc += st.prev.byCh[ch].occ; clockPrevRev += st.prev.byCh[ch].rev; }
        if (st.yoy && st.yoy.byCh[ch]) { clockYoyOcc += st.yoy.byCh[ch].occ; clockYoyRev += st.yoy.byCh[ch].rev; }
      });
      var origOcc = st.cur.occ || 0, origPrevOcc = st.prev ? st.prev.occ || 0 : 0, origYoyOcc = st.yoy ? st.yoy.occ || 0 : 0;
      var cvals = valsForClock(clockOcc, clockPrevOcc, clockYoyOcc, clockRev, clockPrevRev, clockYoyRev, origOcc, origPrevOcc, origYoyOcc);
      totalRows.push('<tr class="ga-struct-clock"><td><span class="ga-struct-arrow" style="visibility:hidden">▶</span><span class="ga-struct-name">钟点房（独立统计）</span></td>' + metricCells(cvals).join('') + '</tr>');
    }

    el.innerHTML = '<table class="ga-tbl ga-struct-tbl"><thead>' + headHtml + '</thead><tbody>' + totalRows.join('') + '</tbody></table>';
    if (!el._structBound) {
      el._structBound = true;
      el.addEventListener('click', function (ev) {
        var tr = ev.target.closest('tr.ga-struct-parent'); if (!tr) return;
        var path = tr.getAttribute('data-path'); if (!path) return;
        STRUCTURE_EXPANDED[path] = !STRUCTURE_EXPANDED[path];
        renderStructureTable(withCompare(periodMonths()));
      });
    }
  }

  /* ---------- 导出 CSV ---------- */
  function exportCsv(st) {
    var cur = st.cur, prev = st.prev, yoy = st.yoy;
    function row(a) { return a.map(function (x) { return '"' + String(x).replace(/"/g, '""') + '"'; }).join(','); }
    var lines = [];
    lines.push(row(['客源分析导出', periodMonths().map(ymLabel).join('~'), '区域:' + (S.org.regions.length ? S.org.regions.join('/') : '全部'), '品牌:' + (S.org.brands.length ? S.org.brands.join('/') : '全部'), '门店:' + (S.org.hotel || '全部')]));
    lines.push(row(['板块', '渠道', '间夜', '房费', '间夜占比%', 'ADR', '贡献率%', '环比%', '同比%']));
    GROUP_ORDER.forEach(function (g) {
      lines.push(row([g, '', Math.round(cur.byGrp[g].occ), Math.round(cur.byGrp[g].rev), cur.occ ? (cur.byGrp[g].occ / cur.occ * 100).toFixed(1) : '', cur.byGrp[g].occ ? (cur.byGrp[g].rev / cur.byGrp[g].occ).toFixed(1) : '', cur.avail ? (cur.byGrp[g].occ / cur.avail * 100).toFixed(1) : '', '', '']));
      CHANNEL_TREE[g].forEach(function (node) {
        node.children.forEach(function (ch) {
          var o = cur.byCh[ch] ? cur.byCh[ch].occ : 0; if (o <= 0) return;
          var rv = cur.byCh[ch] ? cur.byCh[ch].rev : 0;
          var po = (prev && prev.byCh[ch]) ? prev.byCh[ch].occ : 0;
          var yo = (yoy && yoy.byCh[ch]) ? yoy.byCh[ch].occ : 0;
          lines.push(row(['', ch, Math.round(o), Math.round(rv), cur.occ ? (o / cur.occ * 100).toFixed(1) : '', (o ? rv / o : 0).toFixed(1), cur.avail ? (o / cur.avail * 100).toFixed(1) : '', po ? (diffRate(o, po) * 100).toFixed(1) : '', yo ? (diffRate(o, yo) * 100).toFixed(1) : '']));
        });
      });
    });
    var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a'); a.href = url; a.download = '客源分析_' + periodMonths().join('-') + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ---------- 主渲染 ---------- */
  function renderAll() {
    syncTrendScopeUI();
    var yms = periodMonths();
    if (!yms.length) { var st0 = document.getElementById('gaStatus'); if (st0) st0.textContent = '当前日期筛选无数据'; return; }
    var st = withCompare(yms);
    // 客源下钻过滤：若选了板块/渠道，仅展示对应部分（影响占比口径）
    if (S.chSel.group || S.chSel.channel) {
      // 用副本：把 chSel 应用到 cur 的 byGrp/byCh（仅保留所选）
      applyChannelFilter(st.cur);
    }
    // 当前范围标签：集团整体 · 2026年全年
    var tag = document.getElementById('gaScopeTag');
    if (tag) {
      var orgPart = '集团整体';
      if (S.org.hotel) orgPart = S.org.hotel;
      else if (S.org.brands.length) orgPart = S.org.brands.length === 1 ? S.org.brands[0] : '品牌(' + S.org.brands.length + '项)';
      else if (S.org.regions.length) orgPart = S.org.regions.length === 1 ? S.org.regions[0] : '战区(' + S.org.regions.length + '项)';
      var months = periodMonths();
      var periodPart = '自定义区间';
      if (S.month === 0) periodPart = S.year + '年全年';
      else if (months.length === 1) periodPart = ymLabel(months[0]);
      else if (months.length > 0) periodPart = ymLabel(months[0]) + '~' + ymLabel(months[months.length - 1]);
      if (S.openMonths && S.openMonths.length > 0) {
        var om = S.openMonths.slice().sort();
        periodPart += ' · 开业' + (om.length <= 2 ? om.join('、') : om[0] + ' 等' + om.length + '个月');
      }
      tag.textContent = orgPart + ' · ' + periodPart;
    }
    var cr = document.getElementById('gaCrumbs');
    if (cr) {
      var b = ['集团'];
      if (S.org.regions.length) b.push('战区:' + (S.org.regions.length === 1 ? S.org.regions[0] : S.org.regions.length + '项'));
      if (S.org.brands.length) b.push('品牌:' + (S.org.brands.length === 1 ? S.org.brands[0] : S.org.brands.length + '项'));
      if (S.org.hotel) b.push(S.org.hotel);
      if (S.chSel.group) b.push('客源:' + (S.chSel.channel || S.chSel.group));
      cr.innerHTML = b.map(function (x, i) { return '<span class="ga-crumb' + (i === b.length - 1 ? ' active' : '') + '">' + x + '</span>'; }).join('<span class="ga-crumb-sep">›</span>');
    }
    renderKpi(st);
    renderDonut(st);
    renderTrend(st);
    renderClock(st);
    renderStructureTable(st);
  }
  // 客源过滤：仅保留所选板块/渠道的聚合（用于"点击板块下钻"联动）
  function applyChannelFilter(cur) {
    if (S.chSel.channel) {
      var keep = {}; keep[S.chSel.channel] = true;
      cur.byCh = filterKeys(cur.byCh, keep);
      var g = CH_TO_GRP[S.chSel.channel];
      cur.byGrp = filterKeys(cur.byGrp, { [g]: true });
      cur.occ = cur.byGrp[g] ? cur.byGrp[g].occ : 0;
      cur.rev = cur.byGrp[g] ? cur.byGrp[g].rev : 0;
    } else if (S.chSel.group) {
      var keepG = {}; keepG[S.chSel.group] = true;
      cur.byGrp = filterKeys(cur.byGrp, keepG);
      var chs = {};
      CHANNEL_TREE[S.chSel.group].forEach(function (n) { n.children.forEach(function (c) { chs[c] = true; }); });
      cur.byCh = filterKeys(cur.byCh, chs);
      cur.occ = cur.byGrp[S.chSel.group] ? cur.byGrp[S.chSel.group].occ : 0;
      cur.rev = cur.byGrp[S.chSel.group] ? cur.byGrp[S.chSel.group].rev : 0;
    }
  }
  function filterKeys(obj, keep) {
    var o = {}; Object.keys(obj).forEach(function (k) { if (keep[k]) o[k] = obj[k]; }); return o;
  }

  /* ---------- 初始化 ---------- */
  var _inited = false;
  function injectStyle() {
    if (document.getElementById('ga-style')) return;
    var s = document.createElement('style'); s.id = 'ga-style';
    s.textContent = [
      '.ga-filters{display:flex;flex-wrap:wrap;align-items:flex-end;gap:12px 14px;padding:12px 14px;background:#f8fafc;border:1px solid #eef2f7;border-radius:10px;margin-bottom:10px}',
      '.ga-fg{display:flex;flex-direction:column;gap:4px;min-width:92px}',
      '.ga-fg-wide{min-width:180px}',
      '.ga-fg-lab{font-size:12px;color:#64748b}',
      '.ga-status{color:#ef4444;font-size:13px;min-height:16px;margin-bottom:6px}',
      '.ga-crumbs{display:flex;flex-wrap:wrap;align-items:center;gap:2px;margin-bottom:12px;font-size:13px}',
      '.ga-crumb{color:#64748b}.ga-crumb.active{color:#1e293b;font-weight:600}.ga-crumb-sep{color:#cbd5e1;margin:0 4px}',
      '.ga-kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;margin-bottom:14px}',
      '.ga-kpi-card{background:#fff;border:1px solid #eef2f7;border-radius:10px;padding:14px 16px}',
      '.ga-kpi-v{font-size:20px;font-weight:700;color:#1e293b}',
      '.ga-kpi-t{font-size:13px;color:#64748b;margin-top:4px}',
      '.ga-kpi-s{font-size:11px;color:#94a3b8;margin-top:2px}',
      '.ga-charts{display:grid;grid-template-columns:1fr 1fr;gap:14px}',
      '@media(max-width:900px){.ga-charts{grid-template-columns:1fr}}',
      '.ga-tbl{width:100%;border-collapse:collapse;font-size:13px}',
      '.ga-tbl th,.ga-tbl td{border-bottom:1px solid #eef2f7;padding:7px 10px;text-align:left}',
      '.ga-tbl th{background:#f8fafc;color:#64748b;font-weight:600}',
      '.ga-num{text-align:right;font-variant-numeric:tabular-nums}',
      '.ga-up{color:#16a34a}.ga-down{color:#dc2626}',
      '.ga-modal{position:fixed;inset:0;background:rgba(15,23,42,.45);display:flex;align-items:center;justify-content:center;z-index:9999}',
      '.ga-modal.hidden{display:none}',
      '.ga-modal-box{background:#fff;border-radius:12px;max-width:680px;width:92%;max-height:82vh;overflow:auto}',
      '.ga-modal-h{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #eef2f7;font-weight:600}',
      '.ga-modal-x{border:none;background:none;font-size:18px;cursor:pointer;color:#64748b}',
      '.ga-modal-b{padding:14px 16px}',
      '.ga-cb-lab{font-size:12px;color:#475569;display:flex;align-items:center;gap:4px}',
      '.ga-search-wrap{position:relative;display:inline-block;width:260px}',
      '.ga-search-input{width:100%;padding-right:48px}',
      '.ga-search-arrow,.ga-search-clear{position:absolute;top:50%;transform:translateY(-50%);width:22px;height:22px;border:0;border-radius:4px;background:transparent;color:#64748b;font-size:13px;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer}',
      '.ga-search-arrow{right:4px}',
      '.ga-search-clear{right:24px;font-size:15px}',
      '.ga-search-arrow:hover,.ga-search-clear:hover{background:#f1f5f9;color:#334155}',
      '.ga-search-wrap:has(.ga-search-input:placeholder-shown) .ga-search-clear{display:none}',
      '.ga-search-list{position:absolute;top:100%;left:0;right:0;max-height:320px;overflow:auto;background:#fff;border:1px solid #e2e8f0;border-radius:6px;box-shadow:0 8px 20px rgba(15,23,42,.12);z-index:1000;margin-top:4px}',
      '.ga-search-list.hidden{display:none}',
      '.ga-search-item{padding:8px 10px;cursor:pointer;border-bottom:1px solid #f1f5f9;line-height:1.35}',
      '.ga-search-item:hover,.ga-search-item.active{background:#f0f9ff}',
      '.ga-search-item-t{font-size:13px;color:#1e293b}',
      '.ga-search-item-s{font-size:11px;color:#64748b;margin-top:1px}',
      '.ga-search-empty{padding:10px;color:#94a3b8;font-size:12px}',
      '.ga-date-range{display:flex;align-items:center;gap:6px}',
      '.ga-range-sep{color:#64748b;font-size:12px}',
      '.ga-date-range input[type="date"]{font-size:12px;padding:5px 8px}',
      '.ga-yoy-head{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '#gaYoyReset{font-size:11px;padding:2px 8px;height:auto;line-height:1.4}',
      '.ga-scope-bar{display:flex;align-items:center;gap:6px;margin-bottom:12px;padding:0 2px}',
      '.ga-scope-label{font-size:13px;color:#64748b}',
      '#gaYoyRangeWrap{opacity:.5;pointer-events:none;transition:opacity .15s}',
      '#gaYoyRangeWrap.active{opacity:1;pointer-events:auto}',
      '.ga-msel{display:inline-flex;align-items:center;justify-content:space-between;gap:6px;cursor:pointer}',
      '.ga-caret{font-size:10px;color:#64748b}',
      '.ga-multi-pop{position:absolute;top:100%;left:0;margin-top:4px;min-width:170px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 8px 24px rgba(15,23,42,.14);z-index:1200;padding:6px 0}',
      '.ga-multi-pop.hidden{display:none}',
      '.ga-multi-head{display:flex;justify-content:space-between;padding:4px 12px 6px;border-bottom:1px solid #f1f5f9;margin-bottom:4px}',
      '.ga-multi-head a{font-size:12px;color:#2563eb;cursor:pointer;text-decoration:none}',
      '.ga-multi-head a:hover{text-decoration:underline}',
      '.ga-multi-list{max-height:240px;overflow:auto}',
      '.ga-multi-item{display:flex;align-items:center;gap:6px;padding:5px 12px;font-size:13px;cursor:pointer;white-space:nowrap}',
      '.ga-multi-item:hover{background:#f0f9ff}',
      '.ga-multi-item input{margin:0}',
      '.ga-open-pop{position:absolute;top:100%;left:0;min-width:220px;max-height:360px;overflow:auto;background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 10px 24px rgba(15,23,42,.12);z-index:1000;margin-top:4px;padding:8px}',
      '.ga-open-pop.hidden{display:none}',
      '.ga-open-actions{display:flex;gap:6px;position:sticky;top:0;background:#fff;padding:2px 0 6px;margin-bottom:4px;border-bottom:1px solid #f1f5f9;z-index:2}',
      '.ga-open-actions button{flex:1;padding:5px 6px;border:1px solid #e2e8f0;border-radius:6px;background:#f8fafc;font-size:11.5px;color:#334155;cursor:pointer}',
      '.ga-open-actions button:hover{background:#f59e0b;color:#fff;border-color:#f59e0b}',
      '.ga-open-year{display:flex;align-items:center;gap:6px;padding:5px 8px;border-radius:6px;font-size:12px;font-weight:700;color:#0f172a;background:#f8fafc;margin-top:3px;cursor:pointer}',
      '.ga-open-year:hover{background:#fef3c7}',
      '.ga-open-year input{width:13px;height:13px;accent-color:#f59e0b}',
      '.ga-open-months{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:4px 2px 8px 22px}',
      '.ga-open-months label{display:flex;align-items:center;gap:4px;padding:3px 6px;border-radius:5px;font-size:11.5px;color:#334155;background:#fff;border:1px solid #e2e8f0;cursor:pointer}',
      '.ga-open-months label:hover{border-color:#f59e0b;background:#fffbeb}',
      '.ga-open-months label.checked{background:#fef3c7;border-color:#f59e0b}',
      '.ga-open-months label input{width:12px;height:12px;accent-color:#f59e0b}',
      '.ga-donut-body{display:flex;flex-direction:row;flex-wrap:nowrap;align-items:stretch;gap:12px}',
      '.ga-donut-chart{flex:1.5;min-width:0;order:0;display:flex;align-items:center;justify-content:center}',
      '.ga-donut-side{flex:1;min-width:220px;max-width:420px;order:1;background:#f8fafc;border:1px solid #eef2f7;border-radius:10px;padding:12px;display:flex;flex-direction:column;min-height:0}',
      '.ga-donut-side.hidden{display:none}',
      '.ga-donut-title{font-size:13px;font-weight:600;color:#334155;margin-bottom:8px}',
      '.ga-donut-tbl{overflow:auto;flex:1}',
      '.ga-donut-tbl .ga-tbl{font-size:12px;white-space:nowrap}',
      '.ga-donut-tbl .ga-tbl th,.ga-donut-tbl .ga-tbl td{padding:6px 10px}',
      '.ga-donut-tbl .ga-tbl td:first-child,.ga-donut-tbl .ga-tbl th:first-child{white-space:nowrap;min-width:70px}',
      '.ga-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;vertical-align:middle}',
      '.ga-struct-tbl .ga-struct-main{font-weight:600;background:#f8fafc}',
      '.ga-struct-tbl .ga-struct-sub{background:#fff;font-weight:500}',
      '.ga-struct-tbl .ga-struct-leaf{background:#fff;color:#475569}',
      '.ga-struct-tbl .ga-struct-total{font-weight:700;background:#eff6ff}',
      '.ga-struct-tbl .ga-struct-clock{font-weight:600;background:#fef2f2;color:#991b1b}',
      '.ga-struct-tbl .ga-struct-parent{cursor:pointer}',
      '.ga-struct-tbl .ga-struct-parent:hover{background:#f0f9ff}',
      '.ga-struct-tbl .ga-struct-arrow{display:inline-block;width:16px;text-align:center;color:#64748b;font-size:11px;margin-right:4px;user-select:none}',
      '.ga-struct-tbl .ga-struct-name{vertical-align:middle}'
    ].join('\n');
    document.head.appendChild(s);
  }
  function fillSelect(id, opts, sel) {
    var el = document.getElementById(id); if (!el) return;
    el.innerHTML = opts.map(function (o) { return '<option value="' + o.v + '">' + o.t + '</option>'; }).join('');
    if (sel != null) el.value = sel;
  }
  var _hotelOpts = [];
  function makeHotelOpt(h) {
    return { v: h.code, name: h.name || h.code, code: h.code, zone: h.region || '', t: h.name ? h.name + '(' + h.code + ')' : h.code };
  }
  function fillHotelSearch(opts, sel) {
    _hotelOpts = opts || [];
    var input = document.getElementById('gaOrgHotelInput');
    var list = document.getElementById('gaOrgHotelList');
    if (!input) return;
    var selected = opts.find(function (o) { return o.v === sel; }) || opts[0] || { v: '', t: '全部门店', name: '全部门店', code: '', zone: '' };
    input.value = selected.v ? selected.name : selected.t;
    input.dataset.value = selected.v;
    if (list) list.classList.add('hidden');
  }
  function renderHotelList(items, activeIdx) {
    var list = document.getElementById('gaOrgHotelList'); if (!list) return;
    if (!items.length) { list.innerHTML = '<div class="ga-search-empty">无匹配门店</div>'; list.classList.remove('hidden'); return; }
    list.innerHTML = items.map(function (o, i) {
      return '<div class="ga-search-item' + (i === activeIdx ? ' active' : '') + '" data-value="' + o.v + '">' +
        '<div class="ga-search-item-t">' + (o.name || o.t) + '</div>' +
        (o.v ? '<div class="ga-search-item-s">' + o.code + ' · ' + (o.zone || '—') + '</div>' : '') +
        '</div>';
    }).join('');
    list.classList.remove('hidden');
    list.querySelectorAll('.ga-search-item').forEach(function (el) {
      el.addEventListener('mousedown', function (e) {
        e.preventDefault();
        var opt = _hotelOpts.find(function (o) { return o.v === el.dataset.value; });
        selectHotel(el.dataset.value, opt ? opt.name : el.querySelector('.ga-search-item-t').textContent);
      });
    });
  }
  function selectHotel(value, text) {
    var input = document.getElementById('gaOrgHotelInput');
    if (input) { input.value = text || ''; input.dataset.value = value; }
    var list = document.getElementById('gaOrgHotelList'); if (list) list.classList.add('hidden');
    S.org.hotel = value || '';
    renderAll();
  }
  function clearHotel() {
    var input = document.getElementById('gaOrgHotelInput');
    var all = _hotelOpts.find(function (o) { return o.v === ''; });
    if (input) { input.value = all ? all.t : '全部门店'; input.dataset.value = ''; }
    S.org.hotel = ''; renderAll();
  }
  function filterHotelOpts(kw) {
    var all = _hotelOpts.find(function (o) { return o.v === ''; });
    var allText = all ? all.t : '全部门店';
    kw = kw.toLowerCase().trim();
    if (!kw || kw === allText.toLowerCase()) return _hotelOpts.slice(0, 50);
    return _hotelOpts.filter(function (o) {
      return (o.name && o.name.toLowerCase().indexOf(kw) >= 0) ||
        (o.code && o.code.toLowerCase().indexOf(kw) >= 0) ||
        (o.zone && o.zone.toLowerCase().indexOf(kw) >= 0) ||
        (o.t && o.t.toLowerCase().indexOf(kw) >= 0);
    });
  }
  function bindHotelSearch() {
    var input = document.getElementById('gaOrgHotelInput');
    var wrap = document.getElementById('gaOrgHotelWrap');
    var arrow = document.getElementById('gaOrgHotelArrow');
    var clearBtn = document.getElementById('gaOrgHotelClear');
    if (!input || !wrap) return;
    var idx = -1, filtered = [], listVisible = false;
    function showList() { filtered = filterHotelOpts(input.value); idx = -1; renderHotelList(filtered, idx); listVisible = true; }
    function hideList() { var list = document.getElementById('gaOrgHotelList'); if (list) list.classList.add('hidden'); listVisible = false; }
    input.addEventListener('focus', function () { showList(); });
    input.addEventListener('input', function () { showList(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (!listVisible) showList(); idx = Math.min(idx + 1, filtered.length - 1); renderHotelList(filtered, idx); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(idx - 1, -1); renderHotelList(filtered, idx); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (idx >= 0 && filtered[idx]) selectHotel(filtered[idx].v, filtered[idx].name);
        else { var first = filterHotelOpts(input.value)[0]; if (first) selectHotel(first.v, first.name); }
      }
      else if (e.key === 'Escape') { hideList(); }
    });
    input.addEventListener('blur', function () {
      setTimeout(function () {
        hideList();
        var cur = _hotelOpts.find(function (o) { return o.v === S.org.hotel; });
        if (cur && input.value !== cur.name) input.value = cur.name;
      }, 180);
    });
    if (arrow) arrow.addEventListener('mousedown', function (e) {
      e.preventDefault();
      if (listVisible) { hideList(); }
      else { input.focus(); filtered = _hotelOpts.slice(0, 50); idx = -1; renderHotelList(filtered, idx); listVisible = true; }
    });
    if (clearBtn) clearBtn.addEventListener('mousedown', function (e) { e.preventDefault(); clearHotel(); input.focus(); filtered = _hotelOpts.slice(0, 50); idx = -1; renderHotelList(filtered, idx); listVisible = true; });
    document.addEventListener('click', function (e) {
      if (!wrap.contains(e.target)) hideList();
    });
  }
  var _allRegions = [], _allBrands = [];
  function buildOrgSelects() {
    // 区域/品牌 全量（多选），酒店随当前区域/品牌过滤
    var regions = {}, brands = {}, hotelMap = {};
    YMS.forEach(function (ym) {
      var blk = BM[String(ym)]; if (!blk) return;
      (blk.hotels || []).forEach(function (h) {
        if (h.region) regions[h.region] = true;
        if (h.brand) brands[h.brand] = true;
        if (h.code) hotelMap[h.code] = h;
      });
    });
    _allRegions = Object.keys(regions).sort();
    _allBrands = Object.keys(brands).sort();
    var hOpts = [{ v: '', name: '全部门店', code: '', zone: '', t: '全部门店' }].concat(Object.values(hotelMap).sort(function (a, b) { return (a.name || a.code).localeCompare(b.name || b.code); }).map(makeHotelOpt));
    fillHotelSearch(hOpts, S.org.hotel);
    updateOrgBtnText();
  }
  function updateOrgBtnText() {
    var rb = document.getElementById('gaOrgRegionTxt');
    if (rb) rb.textContent = S.org.regions.length ? (S.org.regions.length === 1 ? S.org.regions[0] : '战区(' + S.org.regions.length + '项)') : '全部战区';
    var bb = document.getElementById('gaOrgBrandTxt');
    if (bb) bb.textContent = S.org.brands.length ? (S.org.brands.length === 1 ? S.org.brands[0] : '品牌(' + S.org.brands.length + '项)') : '全部品牌';
  }
  function renderMultiPop(popId, items, getArr) {
    var pop = document.getElementById(popId); if (!pop) return;
    pop.innerHTML = '';
    var head = document.createElement('div');
    head.className = 'ga-multi-head';
    head.innerHTML = '<a class="ga-multi-all" href="javascript:void(0)">全选</a><a class="ga-multi-clear" href="javascript:void(0)">清空</a>';
    pop.appendChild(head);
    var list = document.createElement('div');
    list.className = 'ga-multi-list';
    var arr = getArr();
    items.forEach(function (it) {
      var lab = document.createElement('label');
      lab.className = 'ga-multi-item';
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = arr.indexOf(it) >= 0;
      cb.addEventListener('change', function () {
        var a = getArr().slice();
        if (cb.checked) { if (a.indexOf(it) < 0) a.push(it); } else a = a.filter(function (x) { return x !== it; });
        setOrgArr(popId, a); updateOrgBtnText(); renderMultiPop(popId, items, getArr); refreshOrgDependent(); renderAll();
      });
      lab.appendChild(cb);
      var s = document.createElement('span'); s.textContent = ' ' + it;
      lab.appendChild(s);
      list.appendChild(lab);
    });
    pop.appendChild(list);
    var allA = head.querySelector('.ga-multi-all');
    var clrA = head.querySelector('.ga-multi-clear');
    if (allA) allA.addEventListener('click', function (e) { e.preventDefault(); setOrgArr(popId, items.slice()); updateOrgBtnText(); renderMultiPop(popId, items, getArr); refreshOrgDependent(); renderAll(); });
    if (clrA) clrA.addEventListener('click', function (e) { e.preventDefault(); setOrgArr(popId, []); updateOrgBtnText(); renderMultiPop(popId, items, getArr); refreshOrgDependent(); renderAll(); });
  }
  function setOrgArr(popId, a) {
    if (popId === 'popGaOrgRegion') S.org.regions = a;
    else if (popId === 'popGaOrgBrand') S.org.brands = a;
  }
  function setupMulti(id, items, getArr) {
    var btn = document.getElementById(id);
    var pop = document.getElementById('pop' + id.charAt(0).toUpperCase() + id.slice(1));
    if (!btn || !pop) return;
    renderMultiPop(pop.id, items, getArr);
    btn.addEventListener('click', function (e) { e.stopPropagation(); pop.classList.toggle('hidden'); });
    document.addEventListener('click', function (e) {
      if (!pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)) pop.classList.add('hidden');
    });
  }
  function refreshOrgDependent() {
    // 门店随当前战区/品牌过滤
    var regions = S.org.regions, brands = S.org.brands;
    var hotelMap = {};
    YMS.forEach(function (ym) {
      var blk = BM[String(ym)]; if (!blk) return;
      (blk.hotels || []).forEach(function (h) {
        if (regions.length && regions.indexOf(h.region) < 0) return;
        if (brands.length && brands.indexOf(h.brand) < 0) return;
        if (h.code) hotelMap[h.code] = h;
      });
    });
    var hOpts = [{ v: '', name: '全部门店', code: '', zone: '', t: '全部门店' }].concat(Object.values(hotelMap).sort(function (a, b) { return (a.name || a.code).localeCompare(b.name || b.code); }).map(makeHotelOpt));
    if (S.org.hotel && !hotelMap[S.org.hotel]) S.org.hotel = '';
    fillHotelSearch(hOpts, S.org.hotel);
  }
  function buildDateSelects() {
    var years = []; YMS.forEach(function (ym) { var y = Math.floor(ym / 100); if (years.indexOf(y) < 0) years.push(y); });
    fillSelect('gaYear', years.map(function (y) { return { v: y, t: y + '年' }; }), S.year);
    var months = [{ v: 0, t: '全年' }].concat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return { v: m, t: m + '月' }; }));
    fillSelect('gaMonth', months, S.month);
    syncDateInputs();
    autoSyncYoy(); // 初始化时让同比区间跟随时间区间（解决首次打开 yoy 结束日未跟随）
    syncYoyUI();
  }
  function syncDateInputs() {
    var ds = document.getElementById('gaDateStart'), de = document.getElementById('gaDateEnd');
    if (ds) ds.value = ymToDate(S.dateStart);
    if (de) {
      // 结束日默认取经营日历中该月最新有数据的日期；手动调整过则保留手动日
      var endDay = S.dateEndDay || latestDayInMonth(S.dateEnd);
      de.value = ymToDate(S.dateEnd, endDay);
    }
  }
  function syncYoyUI() {
    var cb = document.getElementById('gaShowYoyRange'), wrap = document.getElementById('gaYoyRangeWrap');
    var ys = document.getElementById('gaYoyStart'), ye = document.getElementById('gaYoyEnd');
    if (cb) cb.checked = S.showYoyRange;
    if (wrap) wrap.classList.toggle('active', !!S.showYoyRange);
    if (ys) ys.value = ymToDate(S.yoyStart, S.yoyStartDay || 1);
    if (ye) {
      var endDay = S.yoyEndDay || lastDayOfMonth(S.yoyEnd);
      ye.value = ymToDate(S.yoyEnd, endDay);
    }
    var rst = document.getElementById('gaYoyReset');
    if (rst) {
      rst.style.display = S.yoyManual ? '' : 'none';
      rst.textContent = S.yoyManual ? '↺ 恢复自动跟随' : '';
    }
  }
  function initOpenMonthControl() {
    var btn = document.getElementById('gaOpenMonth'), pop = document.getElementById('popGaOpenMonth'), txt = document.getElementById('gaOpenMonthTxt');
    if (!btn || !pop) return;
    var monthSet = {}, yearSet = {};
    Object.keys(OPEN_MAP).forEach(function (c) {
      var m = OPEN_MAP[c] ? OPEN_MAP[c].slice(0, 7) : '';
      if (/^\d{4}-\d{2}$/.test(m)) { monthSet[m] = true; yearSet[m.slice(0, 4)] = true; }
    });
    var years = Object.keys(yearSet).sort().reverse();
    if (years.length === 0) { btn.disabled = true; if (txt) txt.textContent = '无数据'; pop.innerHTML = '<div style="padding:10px;color:#94a3b8;font-size:12px">未找到开业时间</div>'; return; }

    function updateLabel() {
      var n = S.openMonths.length;
      if (txt) txt.textContent = n === 0 ? '全部' : (n <= 2 ? S.openMonths.slice().sort().join('、') : '已选 ' + n + ' 个月');
    }
    function syncUI() {
      var sel = {}; S.openMonths.forEach(function (m) { sel[m] = true; });
      years.forEach(function (y) {
        var yAll = true, yAny = false;
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + (m < 10 ? '0' + m : m);
          var has = !!monthSet[ym], checked = !!sel[ym];
          var cb = pop.querySelector('input[data-ym="' + ym + '"]');
          var lab = pop.querySelector('label[data-ym="' + ym + '"]');
          if (cb) cb.checked = checked;
          if (lab) lab.classList.toggle('checked', checked);
          if (has) { if (checked) yAny = true; else yAll = false; }
        }
        var ycb = pop.querySelector('input[data-year="' + y + '"]');
        if (ycb) { ycb.checked = yAny; ycb.indeterminate = yAny && !yAll; }
      });
      updateLabel();
    }
    pop.innerHTML = '<div class="ga-open-actions"><button data-act="all">全选</button><button data-act="clear">清空</button><button data-act="invert">反选</button></div>' +
      years.map(function (y) {
        var monthsHtml = '';
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + (m < 10 ? '0' + m : m);
          if (!monthSet[ym]) continue;
          monthsHtml += '<label data-ym="' + ym + '"><input type="checkbox" data-ym="' + ym + '" value="' + ym + '">' + m + '月</label>';
        }
        return '<div class="ga-open-year"><label><input type="checkbox" data-year="' + y + '" value="' + y + '">' + y + '年</label></div>' +
          '<div class="ga-open-months">' + monthsHtml + '</div>';
      }).join('');

    pop.querySelectorAll('input[data-year]').forEach(function (ycb) {
      ycb.addEventListener('change', function () {
        var y = ycb.value, add = ycb.checked;
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + (m < 10 ? '0' + m : m);
          if (!monthSet[ym]) continue;
          var idx = S.openMonths.indexOf(ym);
          if (add && idx < 0) S.openMonths.push(ym);
          else if (!add && idx >= 0) S.openMonths.splice(idx, 1);
        }
        syncUI(); renderAll();
      });
    });
    pop.querySelectorAll('input[data-ym]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var ym = cb.value, idx = S.openMonths.indexOf(ym);
        if (cb.checked && idx < 0) S.openMonths.push(ym);
        else if (!cb.checked && idx >= 0) S.openMonths.splice(idx, 1);
        syncUI(); renderAll();
      });
    });
    pop.querySelectorAll('.ga-open-actions button').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.dataset.act;
        if (act === 'all') {
          var existing = {}; S.openMonths.forEach(function (m) { existing[m] = true; });
          Object.keys(monthSet).forEach(function (m) { if (!existing[m]) S.openMonths.push(m); });
        } else if (act === 'clear') {
          S.openMonths = [];
        } else if (act === 'invert') {
          var allMonths = Object.keys(monthSet).sort();
          var selected = {}; S.openMonths.forEach(function (m) { selected[m] = true; });
          S.openMonths = allMonths.filter(function (m) { return !selected[m]; });
        }
        syncUI(); renderAll();
      });
    });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      pop.classList.toggle('hidden');
    });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    document.addEventListener('click', function () { pop.classList.add('hidden'); });
    updateLabel();
  }

  function init() {
    if (_inited) return; _inited = true;
    injectStyle();
    buildDateSelects();
    buildOrgSelects();
    initOpenMonthControl();

    bind('gaYear', function (v) {
      S.year = +v;
      var yMonths = YMS.filter(function (ym) { return Math.floor(ym / 100) === S.year; });
      if (S.month === 0) {
        S.dateStart = S.year * 100 + 1;
        S.dateEnd = yMonths.length ? yMonths[yMonths.length - 1] : S.year * 100 + 12;
      } else {
        S.dateStart = S.dateEnd = S.year * 100 + S.month;
      }
      S.dateEndDay = null;
      syncDateInputs(); autoSyncYoy(); syncYoyUI(); renderAll();
    });
    bind('gaMonth', function (v) {
      S.month = +v;
      if (S.month === 0) {
        var yMonths = YMS.filter(function (ym) { return Math.floor(ym / 100) === S.year; });
        S.dateStart = S.year * 100 + 1;
        S.dateEnd = yMonths.length ? yMonths[yMonths.length - 1] : S.year * 100 + 12;
      } else {
        S.dateStart = S.dateEnd = S.year * 100 + S.month;
      }
      S.dateEndDay = null;
      syncDateInputs(); autoSyncYoy(); syncYoyUI(); renderAll();
    });
    bind('gaDateStart', function (v) {
      var ym = dateToYm(v); if (!ym) return;
      S.dateStart = ym;
      if (S.dateEnd < ym) S.dateEnd = ym;
      syncYearMonthFromRange(); autoSyncYoy(); syncYoyUI(); renderAll();
    });
    bind('gaDateEnd', function (v) {
      var ym = dateToYm(v); if (!ym) return;
      S.dateEnd = ym;
      S.dateEndDay = parseDay(v);
      if (S.dateStart > ym) S.dateStart = ym;
      syncYearMonthFromRange(); autoSyncYoy(); syncYoyUI(); renderAll();
    });
    setupMulti('gaOrgRegion', _allRegions, function () { return S.org.regions; });
    setupMulti('gaOrgBrand', _allBrands, function () { return S.org.brands; });
    bindHotelSearch();
    bind('gaShowYoyRange', function (v) { S.showYoyRange = v; syncYoyUI(); renderAll(); }, 'checkbox');
    bind('gaYoyStart', function (v) { var ym = dateToYm(v); if (ym) { S.yoyStart = ym; S.yoyManual = true; S.yoyStartDay = safeDay(ym, parseDay(v)); if (S.yoyEnd < ym) { S.yoyEnd = ym; S.yoyEndDay = S.yoyStartDay; } syncYoyUI(); } renderAll(); });
    bind('gaYoyEnd', function (v) { var ym = dateToYm(v); if (ym) { S.yoyEnd = ym; S.yoyManual = true; S.yoyEndDay = safeDay(ym, parseDay(v)); if (S.yoyStart > ym) { S.yoyStart = ym; S.yoyStartDay = S.yoyEndDay; } syncYoyUI(); } renderAll(); });
    bind('gaTrendMetric', function (v) { S.trendMetric = v; renderTrend(withCompare(periodMonths())); }, 'sel');
    bind('gaTrendScope', function (v) {
      if (S.org.hotel) return; // 门店筛选时锁定为门店维度
      S.trendScope = v;
      renderTrend(withCompare(periodMonths()));
    }, 'sel');

    bind('gaTrendPrev', function (v) { S.trend.showPrev = v; renderTrend(withCompare(periodMonths())); }, 'checkbox');
    bind('gaTrendYoyVal', function (v) { S.trend.showYoyVal = v; renderTrend(withCompare(periodMonths())); }, 'checkbox');
    bind('gaTrendYoyRate', function (v) { S.trend.showYoyRate = v; renderTrend(withCompare(periodMonths())); }, 'checkbox');
    bind('gaDonutAdr', function (v) { S.donut.showAdr = v; renderDonut(withCompare(periodMonths())); }, 'checkbox');
    bind('gaDonutPrev', function (v) { S.donut.showPrev = v; renderDonut(withCompare(periodMonths())); }, 'checkbox');
    bind('gaDonutYoyVal', function (v) { S.donut.showYoyVal = v; renderDonut(withCompare(periodMonths())); }, 'checkbox');
    bind('gaDonutYoyRate', function (v) { S.donut.showYoyRate = v; renderDonut(withCompare(periodMonths())); }, 'checkbox');
    // 渠道结构明细表控制
    bind('gaStructShowOcc', function (v) { S.struct.showOcc = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructShowRev', function (v) { S.struct.showRev = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructShowAdr', function (v) { S.struct.showAdr = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructShowShare', function (v) { S.struct.showShare = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructShowContr', function (v) { S.struct.showContr = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructPrev', function (v) { S.struct.showPrev = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructYoyVal', function (v) { S.struct.showYoyVal = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructYoyRate', function (v) { S.struct.showYoyRate = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructExDouyin', function (v) { S.struct.exclude.douyin = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructExFree', function (v) { S.struct.exclude.free = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    bind('gaStructExClock', function (v) { S.struct.exclude.clock = v; renderStructureTable(withCompare(periodMonths())); }, 'checkbox');
    var ex = document.getElementById('gaExport'); if (ex) ex.addEventListener('click', function () { exportCsv(withCompare(periodMonths())); });
    var rst = document.getElementById('gaYoyReset');
    if (rst) rst.addEventListener('click', function () { S.yoyManual = false; S.yoyStartDay = null; S.yoyEndDay = null; autoSyncYoy(); syncYoyUI(); renderAll(); });
    var mc = document.getElementById('gaModalClose'); if (mc) mc.addEventListener('click', function () { var m = document.getElementById('gaHotelModal'); if (m) m.classList.add('hidden'); });
  }
  function syncYearMonthFromRange() {
    // 根据当前日期区间同步年份/月份下拉（取区间首尾月份）
    var ys = YMS.filter(function (ym) { return ym >= S.dateStart && ym <= S.dateEnd; });
    if (!ys.length) return;
    var first = ys[0], last = ys[ys.length - 1];
    var fy = Math.floor(first / 100), fm = first % 100, ly = Math.floor(last / 100), lm = last % 100;
    S.year = fy;
    if (fy === ly && fm === 1 && lm === 12) S.month = 0;
    else if (fy === ly && fm === lm) S.month = fm;
    else S.month = 0;
    var yEl = document.getElementById('gaYear'), mEl = document.getElementById('gaMonth');
    if (yEl) yEl.value = S.year;
    if (mEl) mEl.value = S.month;
  }
  function bind(id, fn, type) {
    var el = document.getElementById(id); if (!el) return;
    if (type === 'checkbox') el.addEventListener('change', function () { fn(el.checked); });
    else el.addEventListener('change', function () { fn(el.value); });
  }

  window.renderGuestAnalysisPage = function () { init(); renderAll(); };

  /* 向其它模块（门店AI分析、抽屉弹窗）暴露统一渠道归并口径 */
  window.GUEST_ANALYSIS = {
    CHANNEL_TREE: CHANNEL_TREE,
    CH_TO_GRP: CH_TO_GRP,
    GROUP_ORDER: GROUP_ORDER,
    COLOR: COLOR,
    CLOCK_CHANNELS: CLOCK_CHANNELS,
    CLOCK_SET: CLOCK_SET,
    groupOf: function (ch) { return CH_TO_GRP[ch] || '未归类'; }
  };
})();
