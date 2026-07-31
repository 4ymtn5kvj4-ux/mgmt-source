/* ============ 客源结构分析（按年月库 · 自选本期/环比/同比 + 下钻 + 钟点房 + 区域结构） ============ */
(function () {
  'use strict';
  const D = window.DASHBOARD_DATA;
  const DIM_KEY = { region: 'region', brand: 'brand', province: 'province', city: 'city' };
  const DIM_NAME = { region: '区域', brand: '品牌', province: '省份', city: '城市' };
  // 显示组顺序
  // 显示组顺序：OTA → 抖音 → 商旅 → 会员 → 企业会员 → 散客
  const GROUP_ORDER = ['OTA', '抖音', '商旅', '会员', '企业会员', '散客'];
  const GROUP_COLOR = { 'OTA': '#3b82f6', '抖音': '#22c55e', '商旅': '#a855f7', '会员': '#eab308', '企业会员': '#f97316', '散客': '#06b6d4' };
  // 明细渠道 → 显示分组（与上传解析端保持一致；自包含，避免依赖外部全局）
  const GUEST_GROUPS = {
    'OTA': ['携程', '携程钟点房', '携程会员', '同程艺龙', '美团', '美团钟点房', '飞猪', '飞猪会员', '飞猪钟点房', '京东', '支付宝出行', '小红书', '缤客', '安可达', '亿客行'],
    '抖音': ['抖音直连', '抖音非直连'],
    '商旅': ['集团商旅'],
    '会员': ['官微会员', '官微午夜房', '官微钟点房', '会员步入'],
    '企业会员': ['官微企会', '企会步入', '协议C', '协议固定价', '系列旅行团', '散订旅游团', '长包房'],
    '散客': ['散客', '散客钟点房', '其他', '免费房', '线下午夜房', '订房中心'],
  };
  const GUEST_CLOCK = ['携程钟点房', '美团钟点房', '飞猪钟点房', '官微钟点房', '散客钟点房'];

  // ── 工具函数 ──
  function hexRgba(hex, a) {
    var r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    return 'rgba('+r+','+g+','+b+','+a+')';
  }

  // 渠道明细行定义 —— 双列布局（渠道组 + 明细），支持 rowspan 分组
  // type: 'sum'=组合计(OTA合计/会员合计/散客合计), 'single'=无子项独立组(抖音/企业会员/商旅),
  //       'item'=组内子项(rowspan), 'clockSum'=底部钟点房合计
  const CHANNEL_ROWS = [
    // ── OTA 组 ──
    { key:'otaSum',     label:'OTA合计',       type:'sum',    grpKey:'OTA' },
    { key:'ctrip',      label:'携程',          type:'item',   grp:'OTA',  grpIdx:0, sub:['携程','携程会员','同程艺龙'] },
    { key:'ctripClk',   label:'携程钟点',      type:'item',   grp:'OTA',  grpIdx:1, sub:['携程钟点房'] },
    { key:'fliggy',     label:'飞猪',          type:'item',   grp:'OTA',  grpIdx:2, sub:['飞猪','飞猪会员'] },
    { key:'fliggyClk',  label:'飞猪钟点',      type:'item',   grp:'OTA',  grpIdx:3, sub:['飞猪钟点房'] },
    { key:'meituan',    label:'美团',          type:'item',   grp:'OTA',  grpIdx:4, sub:['美团'] },
    { key:'meituanClk', label:'美团钟点',      type:'item',   grp:'OTA',  grpIdx:5, sub:['美团钟点房'] },
    { key:'otherOta',   label:'其它OTA',       type:'item',   grp:'OTA',  grpIdx:6, sub:['京东','支付宝出行','小红书','缤客','安可达','亿客行'] },
    // ── 独立渠道（无子项）──
    { key:'douyin',     label:'抖音',          type:'single', gk:'抖音' },
    { key:'biz',        label:'商旅',          type:'single', gk:'商旅' },
    // ── 会员组 ──
    { key:'memSum',     label:'会员合计',      type:'sum',    grpKey:'会员' },
    { key:'wmMem',      label:'官微会员',      type:'item',   grp:'会员', grpIdx:0, sub:['官微会员'] },
    { key:'memWalkin',  label:'会员步入',      type:'item',   grp:'会员', grpIdx:1, sub:['会员步入'] },
    { key:'memClk',     label:'会员钟点',      type:'item',   grp:'会员', grpIdx:2, sub:['官微钟点房','官微午夜房'] },
    // ── 独立渠道 ──
    { key:'entMem',     label:'企业会员',      type:'single', gk:'企业会员' },
    // ── 散客组 ──
    { key:'walkSum',    label:'散客合计',      type:'sum',    grpKey:'散客' },
    { key:'walk',       label:'散客',          type:'item',   grp:'散客', grpIdx:0, sub:['散客','其他','免费房','线下午夜房','订房中心'] },
    { key:'walkClk',    label:'散客钟点',      type:'item',   grp:'散客', grpIdx:1, sub:['散客钟点房'] },
    // ── 底部合计 ──
    { key:'clockTot',   label:'钟点房（合计）', type:'clockSum' },
  ];

  // 预计算：每组 item 行数 → 用于 rowspan
  function buildGrpSpan() {
    var m = {};
    CHANNEL_ROWS.forEach(function(r) {
      if (r.type === 'item') { if (!m[r.grp]) m[r.grp] = 0; m[r.grp]++; }
    });
    return m;
  }
  var _GRP_SPAN = null;
  function grpSpan(grpName) { if (!_GRP_SPAN) _GRP_SPAN = buildGrpSpan(); return _GRP_SPAN[grpName] || 1; }
  function isGrpFirst(r) { return r.type === 'item' && r.grpIdx === 0; }

  const gstate = {
    filters: { regions: [], brands: [], hotel: '', age: 'all' },
    // 对比维度开关：用户可控制是否展示环比/同比
    showMom: true,   // 显示环比（本期 vs 上期）
    showYoy: true,   // 显示同比（本期 vs 同期）
    showPrevRaw: false,  // 显示上期原始值（默认隐藏）
    showYoyRaw: false,   // 显示同期原始值（默认隐藏）
    showMetrics: { occ: true, rev: true, adr: true, contr: true, share: true },  // 指标列显隐
    drillValMode: false,  // 单店下钻：false=增长率(默认), true=增长值
    channelValMode: false,  // 渠道明细表：false=增长率(默认), true=增长值
    trendMetric: 'occ',     // 月度趋势图当前指标：occ/adr/share/contr
    trendLabelMode: 'yoyRate',  // 趋势图数据标签：yoyRate(同比率)/yoyVal(同比值)/curVal(本期值)/none
    trendYear: 2026,        // 趋势图展示年份（默认2026），只显示该年月份，同比=该年vs上一年
  };
  const charts = {};
  // 区域下钻状态：level=0(区域总览) / 1(区域下门店列表) / 2(单店渠道明细)
  var _drill = { level: 0, region: null, hotelCode: null };

  function chart(id) {
    var el = document.getElementById(id);
    if (!el) { console.warn('[guestsrc] chart container #' + id + ' not found'); return null; }
    if (charts[id]) { try { charts[id].dispose(); } catch(e){} }
    charts[id] = echarts.init(el);
    return charts[id];
  }

  function resizeAllCharts() { Object.keys(charts).forEach(function(k) { if (charts[k]) charts[k].resize(); }); }

  /* ---------- 数据访问（按年月库 byMonth + 选择 sel，三区间均为 ym 数组） ---------- */
  function GSroot() { return D.meta.guestSource || {}; }
  function getByMonth() { const g = GSroot(); return (g.byMonth && typeof g.byMonth === 'object') ? g.byMonth : {}; }
  function ymList() { return Object.keys(getByMonth()).map(k => +k).sort((a, b) => a - b); }
  // sel 三槽均为 ym 数组（多选区间）
  function getSel() {
    const g = GSroot();
    if (!g.sel) g.sel = { cur: [], prev: [], yoy: [] };
    ['cur', 'prev', 'yoy'].forEach(s => { if (typeof g.sel[s] === 'string') g.sel[s] = g.sel[s] ? [g.sel[s]] : []; if (!Array.isArray(g.sel[s])) g.sel[s] = []; });
    return g.sel;
  }
  // 返回该槽所有已选周期的数组（无则 []）
  function getPeriods(slot) {
    const arr = getSel()[slot] || [];
    return arr.map(String).map(ym => getByMonth()[ym] || null).filter(Boolean);
  }
  function ymLabel(ym) { const p = getByMonth()[String(ym)]; return p ? (p.label || ym) : ym; }
  // 多 ym → 紧凑标签，如 "全年(1-6月)" / "1月、3月、5月"
  function ymListLabel(arr) {
    const list = (arr || []).map(Number).filter(y => getByMonth()[String(y)]).sort((a, b) => a - b);
    if (!list.length) return '请选择月份';
    const ms = list.map(y => y % 100).sort((a, b) => a - b);
    // 单个月
    if (ms.length === 1) return ms[0] + '月';
    // 检查是否连续（同一年内）
    let contig = true;
    for (let i = 1; i < ms.length; i++) { if (ms[i] !== ms[i - 1] + 1) { contig = false; break; } }
    if (contig && ms.length <= 12) return '全年(' + ms[0] + '-' + ms[ms.length - 1] + '月)';
    // 稀疏：列出
    return ms.map(m => m + '月').join('、');
  }
  function prevMonthYm(ym) { let y = Math.floor(ym / 100), m = ym % 100; m--; if (m < 1) { m = 12; y--; } return y * 100 + m; }

  // 多月份时，同一门店会在各月各出现一次，需按 code 合并去重
  // 深拷贝 gran 内层对象，避免合并时污染原始 byMonth 数据（否则重复渲染会累加各月数值）
  function cloneGran(gran) {
    if (!gran) return {};
    const out = {};
    Object.keys(gran).forEach(function (cn) {
      var gv = gran[cn] || {};
      out[cn] = { occ: gv.occ || 0, rev: gv.rev || 0, share: gv.share || 0, contr: gv.contr || 0 };
    });
    return out;
  }
  function mergeHotelsByCode(list) {
    if (list.length <= 1) return list;
    const map = {};
    list.forEach(h => {
      const k = h.code || h.name;
      if (!k) return;
      if (!map[k]) {
        map[k] = { ...h, gran: cloneGran(h.gran) };
      } else {
        const base = map[k];
        ['avail','occ','rev','contr','share'].forEach(f => {
          base[f] = (base[f] || 0) + (h[f] || 0);
        });
        if (h.gran) {
          Object.keys(h.gran).forEach(cn => {
            const gv = h.gran[cn];
            if (!base.gran[cn]) { base.gran[cn] = { occ: 0, rev: 0, share: 0, contr: 0 }; }
            base.gran[cn].occ = (base.gran[cn].occ || 0) + (gv.occ || 0);
            base.gran[cn].rev = (base.gran[cn].rev || 0) + (gv.rev || 0);
            base.gran[cn].share = (base.gran[cn].share || 0) + (gv.share || 0);
            base.gran[cn].contr = (base.gran[cn].contr || 0) + (gv.contr || 0);
          });
        }
      }
    });
    return Object.values(map);
  }

  // 拼接该槽所有已选月份的酒店（多区间汇总），再按区域/品牌筛选
  function scopeHotels(slot) {
    let out = [];
    getPeriods(slot).forEach(p => { out = out.concat(p.hotels || []); });
    out = mergeHotelsByCode(out);
    var f = gstate.filters;
    if (f.regions && f.regions.length) out = out.filter(h => f.regions.includes(h.region));
    if (f.brands && f.brands.length) out = out.filter(h => f.brands.includes(h.brand));
    if (f.age && f.age !== 'all') out = out.filter(h => hotelAgeBucket(h) === f.age);
    if (f.hotel && f.hotel.trim()) {
      var q = f.hotel.trim().toLowerCase();
      out = out.filter(h =>
        (h.name || '').toLowerCase().indexOf(q) >= 0 ||
        (h.code || '').toLowerCase().indexOf(q) >= 0
      );
    }
    return out;
  }
  // 根据酒店开业日期计算年限区间（跟随月份筛选的参考日，与 util.yearsSince 一致）
  function hotelAgeBucket(h) {
    // 客源数据中的酒店无 open 字段，需从主数据 D.hotels 按代码查找
    var openDate = h.open;
    if (!openDate && h.code && D && D.hotels) {
      var master = D.hotels.find(function(m){ return m.code === h.code || m.id === h.code; });
      if (master) openDate = master.open;
    }
    var years = yearsSince(openDate);   // 默认 = refDate()：当前筛选月份最大月月底
    if (years == null) return '5+';     // 无开业日期归入5年以上
    if (years <= 2) return '0-2';
    if (years <= 4) return '3-4';
    return '5+';
  }
  // 完整周期酒店（不受筛选影响，用于区域结构总览）
  function fullHotels(slot) {
    let out = [];
    getPeriods(slot).forEach(p => { out = out.concat(p.hotels || []); });
    return mergeHotelsByCode(out);
  }

  /* ---------- 首次进入设默认区间（仅在无有效选择时才覆盖） ---------- */
  function ensureDefaults() {
    if (_skipEnsureDefaults) return;  // 年份切换中跳过
    const sel = getSel();
    const list = ymList();
    if (!list.length) return;
    const latest = list[list.length - 1];
    // 仅在以下情况设默认值：
    //   ① 本期完全为空；或
    //   ② 选中的月份在 byMonth 中已不存在(数据被替换/清理)；或
    //   ③ 本期为单月且不是最新月（自动升级到最新）。
    // 多选区间视为用户的明确选择，不强制重置。
    const isSingleMonth = sel.cur.length === 1;
    const hasInvalid = !sel.cur.every(y => getByMonth()[String(y)]);
    const needReset = !sel.cur.length || hasInvalid ||
      (isSingleMonth && (+sel.cur[0] !== latest));
    if (needReset) {
      sel.cur = [String(latest)];
      const pm = prevMonthYm(latest);
      sel.prev = getByMonth()[String(pm)] ? [String(pm)] : [];
      const yy = latest - 100;
      sel.yoy = getByMonth()[String(yy)] ? [String(yy)] : [];
    }
  }

  /* ---------- 聚合 ---------- */
  function aggHotels(hotels) {
    const total = { occ: 0, rev: 0, avail: 0 };
    const groups = {};
    // 子渠道级别聚合：每个明细渠道独立汇总（供 CHANNEL_ROWS item 类型使用）
    const granMap = {};
    GROUP_ORDER.forEach(g => { groups[g] = { occ: 0, rev: 0 }; GUEST_GROUPS[g].forEach(cn => { granMap[cn] = { occ: 0, rev: 0 }; }); });
    hotels.forEach(h => {
      total.occ += h.occ || 0;
      total.rev += h.rev || 0;
      total.avail += h.avail || 0;
      GROUP_ORDER.forEach(g => {
        GUEST_GROUPS[g].forEach(cn => {
          const gv = h.gran[cn];
          if (gv) {
            groups[g].occ += gv.occ || 0; groups[g].rev += gv.rev || 0;
            if (granMap[cn]) { granMap[cn].occ += gv.occ || 0; granMap[cn].rev += gv.rev || 0; }
          }
        });
      });
    });
    GROUP_ORDER.forEach(g => {
      const o = groups[g].occ, r = groups[g].rev;
      groups[g].adr = o > 0 ? r / o : 0;
      groups[g].share = total.occ > 0 ? o / total.occ : 0;
      groups[g].contr = total.avail > 0 ? o / total.avail : 0;
    });
    total.adr = total.occ > 0 ? total.rev / total.occ : 0;
    // 出租率物理上 ≤100%；个别客源记录 occ>avail（反推可用房量略低于总出租间夜）属录入/反推误差，夹取避免 >100%
    total.contr = total.avail > 0 ? Math.min(1, Math.max(0, total.occ / total.avail)) : 0;
    return { total, groups, granMap };
  }
  function aggClock(hotels) {
    const total = { occ: 0, rev: 0 };
    const gran = {};
    GUEST_CLOCK.forEach(c => gran[c] = { occ: 0, rev: 0 });
    hotels.forEach(h => {
      GUEST_CLOCK.forEach(c => {
        const gv = h.gran[c];
        if (gv) { gran[c].occ += gv.occ || 0; gran[c].rev += gv.rev || 0; total.occ += gv.occ || 0; total.rev += gv.rev || 0; }
      });
    });
    GUEST_CLOCK.forEach(c => { gran[c].adr = gran[c].occ > 0 ? gran[c].rev / gran[c].occ : 0; });
    total.adr = total.occ > 0 ? total.rev / total.occ : 0;
    return { total, gran };
  }
  // 按维度值分组聚合：{ key: agg }
  function aggByDim(hotels, dimKey) {
    const map = {};
    hotels.forEach(h => { const k = (h[dimKey] || '未知'); (map[k] = map[k] || []).push(h); });
    const out = {};
    Object.keys(map).forEach(k => { out[k] = aggHotels(map[k]); out[k]._n = map[k].length; });
    return out;
  }

  /* ---------- 格式化 ---------- */
  function fmtInt(n) { return (n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 0 }); }
  function fmtMoney(n) {
    if (n == null) return '-';
    if (Math.abs(n) >= 1e8) return '¥' + (n / 1e8).toFixed(2) + '亿';
    if (Math.abs(n) >= 1e4) return '¥' + (n / 1e4).toFixed(1) + '万';
    return '¥' + Math.round(n).toLocaleString('zh-CN');
  }
  function fmtPct(x) { return (x * 100).toFixed(1) + '%'; }
  function arrow(d) { return d >= 0 ? '▲' : '▼'; }
  function cls(d) { return d >= 0 ? 'up' : 'down'; }
  function deltaHtml(cur, base, isMoney) {
    if (base == null || cur == null || base === 0) return '<span class="muted">—</span>';
    const d = cur - base;
    const rate = d / base;
    const valStr = isMoney ? fmtMoney(Math.abs(d)) : fmtInt(Math.abs(d));
    return `<span class="${cls(d)}">${arrow(d)} ${fmtPct(Math.abs(rate))} <small>(${valStr})</small></span>`;
  }
  function deltaVal(cur, base, isMoney) {
    if (base == null || cur == null || base === 0) return '<span class="muted">—</span>';
    const d = cur - base;
    const valStr = isMoney ? fmtMoney(Math.abs(d)) : fmtInt(Math.abs(d));
    return `<span class="${cls(d)}">${arrow(d)} ${valStr}</span>`;
  }
  function deltaRate(cur, base) {
    if (base == null || cur == null || base === 0) return '<span class="muted">—</span>';
    const d = cur - base;
    return `<span class="${cls(d)}">${arrow(d)} ${fmtPct(Math.abs(d / base))}</span>`;
  }
  // 占比变化（百分点，不显示 pp 后缀）
  function deltaPP(cur, base) {
    if (base == null || cur == null) return '<span class="muted">—</span>';
    const d = (cur - base) * 100;
    if (Math.abs(d) < 0.05) return '<span class="muted">±0.0</span>';
    return `<span class="${cls(d)}">${arrow(d)} ${Math.abs(d).toFixed(1)}</span>`;
  }

  /* ---------- 选择器（年份下拉 + 月份多选勾选） ---------- */
  // 槽位映射：slot → {yearSelId, monContainerId}
  const SLOT_MAP = {
    cur:  { year: 'gsCurYear', mon: 'gsCurMon' },
    prev: { year: 'gsPrevYear', mon: 'gsPrevMon' },
    yoy:  { year: 'gsYoyYear', mon: 'gsYoyMon' }
  };

  // 标记：是否需要重建选择器 DOM（年份切换 / 首次加载 = true；纯勾选 = false）
  var _needsRebuild = true;
  // 标记：年份切换中跳过 ensureDefaults 自动重置（避免切年后清空月份被默认值覆盖）
  var _skipEnsureDefaults = false;

  // 从 byMonth 提取可用年份数组（降序）
  function getYears() {
    const list = ymList();
    const set = new Set(list.map(y => Math.floor(y / 100)));
    return Array.from(set).sort((a, b) => b - a);
  }
  // 某年有哪些月份数据
  function monthsInYear(year) {
    const start = year * 100;
    return ymList().filter(y => y >= start && y < start + 100).map(y => y % 100);
  }

  // 读某槽当前已选月份值数组（从 data-val 属性）
  function multival(monId) {
    const el = document.getElementById(monId);
    if (!el) return [];
    return (el.getAttribute('data-val') || '').split(',').filter(Boolean).map(Number);
  }
  // 写某槽已选月份并刷新按钮文字
  function multiset(monId, vals) {
    const el = document.getElementById(monId);
    if (!el) return;
    el.setAttribute('data-val', vals.map(String).join(','));
    refreshMultiBtn(monId);
  }
  // 刷新按钮显示文字
  function refreshMultiBtn(monId) {
    const el = document.getElementById(monId);
    if (!el) return;
    const vals = multival(monId);
    const btn = document.getElementById(monId + 'Btn');
    if (!btn) return;
    btn.textContent = vals.length ? msLabel(vals) : '请选择月份';
    btn.classList.toggle('ph', !vals.length);
  }
  // 月份列表 → 简短标签：连续 → "全年(1-6月)"，稀疏 → "1月、3月"
  function msLabel(ms) {
    if (!ms.length) return '';
    ms = ms.slice().sort((a, b) => a - b);
    if (ms.length === 1) return ms[0] + '月';
    let contig = true;
    for (let i = 1; i < ms.length; i++) { if (ms[i] !== ms[i - 1] + 1) { contig = false; break; } }
    if (contig && ms.length <= 12) return '全年(' + ms[0] + '-' + ms[ms.length - 1] + '月)';
    return ms.map(m => m + '月').join('、');
  }

  // ════════════════════════════════════════
  //  核心：DOM 只在 _needsRebuild=true 时重建
  //  勾选操作只读状态 + 轻量刷新图表
  // ════════════════════════════════════════

  // 构建/重建某槽的月份勾选面板（仅该年份下的可用月份）
  function buildMonthOptions(slot) {
    const map = SLOT_MAP[slot];
    const dd = document.getElementById(map.mon + 'DD');
    if (!dd) return;
    const yearEl = document.getElementById(map.year);
    const year = yearEl ? +yearEl.value : 0;
    const months = monthsInYear(year);
    if (!months.length) {
      dd.innerHTML = '<div style="padding:10px 12px;color:#94a3b8;font-size:12px">该年暂无数据</div>';
      return;
    }
    const items = months.map(m =>
      `<label class="gs-mopt"><input type="checkbox" value="${m}"/> ${m}月</label>`
    ).join('');
    dd.innerHTML =
      `<div class="gs-mopt gs-mall gs-head">` +
        `<label class="gs-all"><input type="checkbox" data-all="1"/> 全选</label>` +
        `<span class="gs-clear" data-clear="1">清空</span>` +
      `</div>` +
      items;
    // 仅绑定 change（点击 label 文本也会触发 input 的 change，无需额外 click 监听；避免重复执行）
    dd.querySelectorAll('input[type=checkbox]').forEach(inp => {
      inp.addEventListener('change', function (e) {
        handleCheckboxAction(slot, e.target);
      });
    });
    // 绑定「清空」按钮
    var clearEl = dd.querySelector('[data-clear]');
    if (clearEl) {
      clearEl.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        handleClearAction(slot);
      });
    }
  }

  // 处理勾选操作：收集值 → 更新全选 → 同步 sel → 仅刷新图表（不重建 DOM）
  function handleCheckboxAction(slot, src) {
    var map = SLOT_MAP[slot];
    var dd = document.getElementById(map.mon + 'DD');
    if (!dd) return;
    var allChk = dd.querySelector('input[data-all]');
    var chks = Array.from(dd.querySelectorAll('input[type=checkbox][value]'));

    // 仅当「全选」框本身被操作时才驱动所有月份；单月勾选不反向影响其它月份
    // （旧逻辑：每次都按 allChk.checked 强制覆盖所有月份，导致单月无法增删、全选态下无法取消单月）
    if (allChk && src === allChk) {
      chks.forEach(function (c) { c.checked = allChk.checked; });
    }

    var vals = chks.filter(function (c) { return c.checked; }).map(function (c) { return +c.value; });
    multiset(map.mon, vals);
    // 同步全选框状态（所有月份都勾上 → 全选框勾上；否则取消）
    if (allChk) allChk.checked = chks.length > 0 && vals.length === chks.length;
    // 写入 sel 并轻量刷新（_needsRebuild=false 阻止 populateSelectors 重建下拉）
    syncSlotFromUI(slot);
    try {
      _needsRebuild = false;
      _skipEnsureDefaults = true;
      applyAll();
    } finally {
      _needsRebuild = true;
      _skipEnsureDefaults = false;
    }
  }

  // 清空某槽：取消全选 + 清空所有月份勾选
  function handleClearAction(slot) {
    var map = SLOT_MAP[slot];
    var dd = document.getElementById(map.mon + 'DD');
    if (!dd) return;
    var allChk = dd.querySelector('input[data-all]');
    var chks = Array.from(dd.querySelectorAll('input[type=checkbox][value]'));
    chks.forEach(function (c) { c.checked = false; });
    if (allChk) allChk.checked = false;
    multiset(map.mon, []);
    syncSlotFromUI(slot);
    try {
      _needsRebuild = false;
      _skipEnsureDefaults = true;
      applyAll();
    } finally {
      _needsRebuild = true;
      _skipEnsureDefaults = false;
    }
  }

  // 年份切换 → 重建该年月份面板 + 清空选择
  // 用 _needsRebuild=false 包住 applyAll，避免 populateSelectors 把年份下拉重置回首年
  function onYearChange(slot) {
    buildMonthOptions(slot);
    var map = SLOT_MAP[slot];
    multiset(map.mon, []);
    syncSlotFromUI(slot);
    try {
      _needsRebuild = false;
      _skipEnsureDefaults = true;
      applyAll();
    } finally {
      _needsRebuild = true;
      _skipEnsureDefaults = false;
    }
  }

  // 从 UI 读取某槽写入 sel 对象
  function syncSlotFromUI(slot) {
    var sel = getSel();
    var map = SLOT_MAP[slot];
    var yearEl = document.getElementById(map.year);
    var vals = multival(map.mon);
    var year = yearEl ? +yearEl.value : 0;
    sel[slot] = vals.filter(function (v) { return v >= 1 && v <= 12; }).map(function (m) { return String(year * 100 + m); });
  }

  // 所有槽位从 UI → sel → save + render
  function applyAll() {
    // 优先使用经营日历式聚焦月份；若该下拉存在，则自动推导环比/同比
    if (document.getElementById(FOCUS_MONTH_ID)) {
      syncFocusFromUI();
    } else {
      ['cur','prev','yoy'].forEach(syncSlotFromUI);
    }
    if (window.DM) window.DM.save();
    renderAll();
  }

  // 展开/收起月份下拉
  function toggleMonth(monId) {
    var dd = document.getElementById(monId + 'DD');
    if (!dd) return;
    var wasOpen = dd.classList.contains('open');
    Object.values(SLOT_MAP).forEach(function (m) {
      var d = document.getElementById(m.mon + 'DD');
      if (d && m.mon !== monId) d.classList.remove('open');
    });
    dd.classList.toggle('open', !wasOpen);
  }

  // 初始化所有选择器（仅在 _needsRebuild=true 时重建 DOM）
  function populateSelectors() {
    if (!_needsRebuild) return;  // ← 关键：勾选时跳过 DOM 重建
    // 经营日历式聚焦月份下拉
    populateFocusMonth();
    // 旧版年份/月份多选容器已移除，以下逻辑保留做兼容（元素不存在则静默跳过）
    var years = getYears();
    var sel = getSel();
    ['cur','prev','yoy'].forEach(function (slot) {
      var map = SLOT_MAP[slot];
      var yrEl = document.getElementById(map.year);
      if (!yrEl) return;
      yrEl.innerHTML = years.map(function (y) { return '<option value="' + y + '">' + y + '</option>'; }).join('');
      var arr = sel[slot] || [];
      if (arr.length) {
        var targetYear = Math.floor(+arr[0] / 100);
        yrEl.value = years.includes(targetYear) ? String(targetYear) : String(years[0]);
      } else {
        yrEl.value = years.length ? String(years[0]) : '';
      }
      buildMonthOptions(slot);
      var curYear = +yrEl.value;
      var monVals = arr.map(Number).filter(function (ym) { return Math.floor(ym / 100) === curYear; }).map(function (ym) { return ym % 100; });
      multiset(map.mon, monVals);
      setCheckboxes(map.mon, monVals);
    });
    updateDerivedLabels();
    // 重建筛选面板（区域/品牌选项来自数据）
    buildFilterUI();
  }
  // ═══════════════════════════════════════════════════════════════
  //  经营日历式「聚焦月份」单维下拉：本期月份一变，环比/同比自动推导
  // ═══════════════════════════════════════════════════════════════
  const FOCUS_MONTH_ID = 'gsFocusMonth';
  const PREV_LABEL_ID = 'gsPrevMonthLabel';
  const YOY_LABEL_ID = 'gsYoyMonthLabel';

  function formatYmLabel(ym) {
    const y = Math.floor(ym / 100), m = ym % 100;
    return y + '年' + m + '月';
  }
  function populateFocusMonth() {
    const el = document.getElementById(FOCUS_MONTH_ID);
    if (!el) return;
    const list = ymList();
    el.innerHTML = list.map(function (ym) {
      return '<option value="' + ym + '">' + formatYmLabel(ym) + '</option>';
    }).join('');
    // 默认选中本期，否则最新月
    const sel = getSel();
    let cur = (sel.cur && sel.cur.length) ? +sel.cur[0] : (list.length ? list[list.length - 1] : 0);
    if (list.indexOf(cur) < 0) cur = list.length ? list[list.length - 1] : 0;
    el.value = String(cur);
    el.onchange = function () {
      syncFocusFromUI();
      applyAll();
    };
  }
  function syncFocusFromUI() {
    const el = document.getElementById(FOCUS_MONTH_ID);
    if (!el) return;
    const curYm = +el.value || 0;
    const sel = getSel();
    if (!curYm) { sel.cur = []; sel.prev = []; sel.yoy = []; return; }
    sel.cur = [String(curYm)];
    const pm = prevMonthYm(curYm);
    sel.prev = getByMonth()[String(pm)] ? [String(pm)] : [];
    const yy = curYm - 100;
    sel.yoy = getByMonth()[String(yy)] ? [String(yy)] : [];
    updateDerivedLabels();
  }
  function updateDerivedLabels() {
    const sel = getSel();
    const pl = document.getElementById(PREV_LABEL_ID);
    const yl = document.getElementById(YOY_LABEL_ID);
    if (pl) pl.textContent = sel.prev && sel.prev.length ? formatYmLabel(+sel.prev[0]) : '—';
    if (yl) yl.textContent = sel.yoy && sel.yoy.length ? formatYmLabel(+sel.yoy[0]) : '—';
  }

  // 批量设置 checkbox 勾选状态
  function setCheckboxes(monId, vals) {
    var dd = document.getElementById(monId + 'DD');
    if (!dd) return;
    var set = new Set(vals || []);
    dd.querySelectorAll('input[type=checkbox][value]').forEach(function (c) {
      c.checked = set.has(+c.value);
    });
    var allChk = dd.querySelector('input[data-all]');
    if (allChk) {
      var valChks = dd.querySelectorAll('input[type=checkbox][value]');
      allChk.checked = valChks.length > 0 && vals && vals.length === valChks.length;
    }
  }

  /* ---------- 周期状态 ---------- */
  function renderPeriodStatus() {
    const el = document.getElementById('gsPeriodStatus');
    if (!el) return;
    const sel = getSel();
    const sm = gstate.showMom, sy = gstate.showYoy;
    const chip = (name, arr) => `<span class="gs-chip${arr.length ? ' on' : ''}">${name}：${ymListLabel(arr)}</span>`;
    const n = ymList().length;
    let html = chip('本期', sel.cur);
    if (sm) html += chip('环比', sel.prev);
    if (sy) html += chip('同比', sel.yoy);
    html += `<span class="gs-chip">数据库：${n} 个月</span>`;
    el.innerHTML = html;
  }

  function renderBreadcrumb() {
    const el = document.getElementById('gsBreadcrumb');
    if (!el) return;
    var f = gstate.filters;
    var parts = [];
    if (f.regions && f.regions.length) parts.push('区域：' + f.regions.join('、'));
    if (f.brands && f.brands.length) parts.push('品牌：' + f.brands.join('、'));
    el.innerHTML = parts.length
      ? '<span class="gs-chip on">已筛选：' + parts.join(' ｜ ') + '</span>'
      : '<span class="gs-chip">全部门店</span>';
  }

  /* ---------- KPI ---------- */
  function renderKpi(aggCur, aggPrev, aggYoy) {
    const el = document.getElementById('gsKpi');
    if (!el) return;
    const c = aggCur.total, pv = aggPrev ? aggPrev.total : null, yv = aggYoy ? aggYoy.total : null;
    const sm = gstate.showMom, sy = gstate.showYoy;
    // 构建对比副行：根据开关动态拼接环比/同比
    const cmpSub = function(curVal, prevVal, yoyVal, isMoney) {
      var s = '';
      if (sm && prevVal != null) s += '环比 ' + deltaHtml(curVal, prevVal, isMoney);
      if (sy && yoyVal != null) { if (s) s += ' ｜ '; s += '同比 ' + deltaHtml(curVal, yoyVal, isMoney); }
      return s || '';
    };
    const card = (k, v, sub) => `<div class="kpi-card"><div class="kv">${v}</div><div class="kl">${k}</div>${sub ? '<div class="ks">' + sub + '</div>' : ''}</div>`;
    let html = '';
    html += card('总出租间夜', fmtInt(c.occ), cmpSub(c.occ, pv ? pv.occ : null, yv ? yv.occ : null, false));
    html += card('综合房费收入', fmtMoney(c.rev), cmpSub(c.rev, pv ? pv.rev : null, yv ? yv.rev : null, true));
    html += card('整体ADR', '¥' + (c.adr || 0).toFixed(1), cmpSub(c.adr, pv ? pv.adr : null, yv ? yv.adr : null, false));
    html += card('覆盖门店', scopeHotels('cur').length + ' 家');
    el.innerHTML = html;
  }

    /* ---------- 渠道明细：按 CHANNEL_ROWS 聚合单行数据（双列布局版） ---------- */
  function channelRowData(aggGroups, row, totalAvail, granMap) {
    // sum 类型：聚合其 grpKey 下所有 item 行
    if (row.type === 'sum') {
      var so = 0, sr = 0;
      CHANNEL_ROWS.forEach(function(ir) {
        if (ir.type === 'item' && ir.grp === row.grpKey) {
          var sd = channelRowData(aggGroups, ir, totalAvail, granMap);
          so += sd.occ; sr += sd.rev;
        }
      });
      var sa = so > 0 ? sr / so : 0;
      var aOcc = 0; GROUP_ORDER.forEach(function(g) { aOcc += (aggGroups[g]||{}).occ || 0; });
      return { occ: so, rev: sr, adr: sa, share: aOcc > 0 ? so / aOcc : 0, contr: totalAvail > 0 ? so / totalAvail : 0 };
    }
    // single 类型：取整个 GUEST_GROUPS 组
    if (row.type === 'single') {
      var g = aggGroups[row.gk] || { occ: 0, rev: 0, adr: 0, share: 0, contr: 0 };
      return { occ: g.occ || 0, rev: g.rev || 0, adr: g.adr || 0, share: g.share || 0, contr: g.contr || 0 };
    }
    // clockSum 类型：仅聚合 GUEST_CLOCK 钟点房渠道（用 granMap 取子渠道值）
    if (row.type === 'clockSum') {
      var co = 0, cr = 0;
      GUEST_CLOCK.forEach(function(cc) {
        if (granMap && granMap[cc]) { co += granMap[cc].occ || 0; cr += granMap[cc].rev || 0; }
      });
      var ca = co > 0 ? cr / co : 0;
      var cAllOcc = 0; GROUP_ORDER.forEach(function(g) { cAllOcc += (aggGroups[g]||{}).occ || 0; });
      return { occ: co, rev: cr, adr: ca, share: cAllOcc > 0 ? co / cAllOcc : 0, contr: totalAvail > 0 ? co / totalAvail : 0 };
    }
    // item 类型：从 granMap 按子渠道名精确取值（修复：不再取整组 aggGroups）
    if (row.type === 'item' && row.sub) {
      let io = 0, ir = 0;
      row.sub.forEach(function (cn) {
        if (granMap && granMap[cn]) { io += granMap[cn].occ || 0; ir += granMap[cn].rev || 0; }
      });
      var iAllOcc = 0; GROUP_ORDER.forEach(function(g) { iAllOcc += (aggGroups[g]||{}).occ || 0; });
      return { occ: io, rev: ir, adr: io > 0 ? ir / io : 0, share: iAllOcc > 0 ? io / iAllOcc : 0, contr: totalAvail > 0 ? io / totalAvail : 0 };
    }
    return { occ: 0, rev: 0, adr: 0, share: 0, contr: 0 };
  }

  function channelTotal(agg) { return agg ? agg.total : { occ: 0, rev: 0, adr: 0, contr: 0 }; }

  /* ---------- 列定义：5个指标维度，各有底色 class（cls 为指标键，渲染时拼 gc- 前缀）---------- */
  const VAL_COLS = [
    { cls: 'occ',   base: '出租间夜', mom: '环比', yoy: '同比' },
    { cls: 'rev',   base: '房费',     mom: '环比', yoy: '同比' },
    { cls: 'adr',   base: 'ADR',      mom: '环比', yoy: '同比' },
    { cls: 'contr', base: '渠道贡献', mom: '环比', yoy: '同比' },
    { cls: 'share', base: '渠道占比', mom: '环比', yoy: '同比' },
  ];
  const RATE_COLS = [
    { cls: 'occ',   base: '出租间夜', mom: '环比', yoy: '同比' },
    { cls: 'rev',   base: '房费',     mom: '环比', yoy: '同比' },
    { cls: 'adr',   base: 'ADR',      mom: '环比', yoy: '同比' },
    { cls: 'contr', base: '渠道贡献', mom: '环比', yoy: '同比' },
    { cls: 'share', base: '渠道占比', mom: '环比', yoy: '同比' },
  ];

  /* ---------- 双列名称辅助 ---------- */
  function hdrNameCols() { return '<th>渠道</th><th>明细</th>'; }
  function nameCells(row) {
    // 判断是否需要整行数据加粗
    var BOLD_KEYS = ['otaSum','douyin','memSum','entMem','biz','walkSum'];
    var isBold = BOLD_KEYS.indexOf(row.key) >= 0;
    var boldCls = isBold ? ' tbl-bold-row' : '';
    if (row.type === 'sum' || row.type === 'clockSum') {
      var cls = row.type === 'clockSum' ? 'tbl-clock-sum' : 'tbl-grp-sum';
      return '<td colspan="2" class="' + cls + boldCls + '">' + row.label + '</td>';
    }
    if (row.type === 'single') {
      return '<td colspan="2" class="tbl-single' + boldCls + '">' + row.label + '</td>';
    }
    if (row.type === 'item') {
      if (isGrpFirst(row)) {
        return '<td rowspan="' + grpSpan(row.grp) + '" class="tbl-grp-name">' + row.grp + '</td>' + '<td class="tbl-item-name' + boldCls + '">' + row.label + '</td>';
      }
      return '<td class="tbl-item-name' + boldCls + '">' + row.label + '</td>';
    }
    return '<td colspan="2"' + (boldCls ? ' class="' + boldCls + '"' : '') + '>' + row.label + '</td>';
  }

  // 行是否需要加粗（供 tr 使用）
  function isBoldRow(row) {
    return ['otaSum','douyin','memSum','entMem','biz','walkSum'].indexOf(row.key) >= 0;
  }

  /* ---------- 指标单元格生成器（双表共用） ---------- */
  function metricCells(cur, pg, yg, cols, sm, sy, valMode) {
    var h = '', spr = gstate.showPrevRaw, syr = gstate.showYoyRaw;
    cols.forEach(function (col) {
      var key = col.cls;
      // 指标筛选：未勾选则跳过该指标的所有列
      if (!gstate.showMetrics[key]) return;
      var baseCls = 'gc-' + key;
      if (key === 'rev') h += '<td class="num ' + baseCls + '">' + fmtMoney(cur.rev) + '</td>';
      else if (key === 'adr') h += '<td class="num ' + baseCls + '">¥' + (cur.adr || 0).toFixed(1) + '</td>';
      else if (key === 'occ') h += '<td class="num ' + baseCls + '">' + fmtInt(cur.occ) + '</td>';
      else if (key === 'contr') h += '<td class="num ' + baseCls + '">' + fmtPct(cur.contr) + '</td>';
      else if (key === 'share') h += '<td class="num ' + baseCls + '">' + fmtPct(cur.share) + '</td>';

      var val = cur[key], pval = pg ? pg[key] : null, yval = yg ? yg[key] : null;

      // 上期原始值（默认隐藏，勾选后展示）
      if (spr) {
        var prc = baseCls + '-prev';
        if (pg) {
          if (key === 'rev') h += '<td class="num ' + prc + ' muted">' + fmtMoney(pg.rev) + '</td>';
          else if (key === 'adr') h += '<td class="num ' + prc + ' muted">¥' + ((pg.adr || 0).toFixed(1)) + '</td>';
          else if (key === 'occ') h += '<td class="num ' + prc + ' muted">' + fmtInt(pg.occ) + '</td>';
          else if (key === 'contr' || key === 'share') h += '<td class="num ' + prc + ' muted">' + fmtPct(pg[key]) + '</td>';
        } else {
          h += '<td class="num ' + prc + '"><span class="muted">—</span></td>';
        }
      }

      // 同期原始值（默认隐藏，勾选后展示）
      if (syr) {
        var yrc = baseCls + '-yoyraw';
        if (yg) {
          if (key === 'rev') h += '<td class="num ' + yrc + ' muted">' + fmtMoney(yg.rev) + '</td>';
          else if (key === 'adr') h += '<td class="num ' + yrc + ' muted">¥' + ((yg.adr || 0).toFixed(1)) + '</td>';
          else if (key === 'occ') h += '<td class="num ' + yrc + ' muted">' + fmtInt(yg.occ) + '</td>';
          else if (key === 'contr' || key === 'share') h += '<td class="num ' + yrc + ' muted">' + fmtPct(yg[key]) + '</td>';
        } else {
          h += '<td class="num ' + yrc + '"><span class="muted">—</span></td>';
        }
      }

      if (sm) {
        var mc = baseCls + '-mom';
        if (key === 'share' || key === 'contr') {
          // 比例型指标(占比/贡献)：增长值表(valMode=true)=绝对pp差；增长率表(valMode=false)=相对变化率
          if (pg && pg[key] != null && pg[key] !== 0) {
            h += '<td class="num ' + mc + '">' + (valMode
              ? deltaPP(cur[key], pg[key])
              : '<span class="' + cls((cur[key] - pg[key])) + '">' + arrow(cur[key] - pg[key]) + ' ' + fmtPct(Math.abs((cur[key] - pg[key]) / pg[key])) + '</span>') + '</td>';
          } else {
            h += '<td class="num ' + mc + '"><span class="muted">—</span></td>';
          }
        } else
          h += '<td class="num ' + mc + '">' + (pg ? (valMode ? deltaVal(val, pval, key === 'rev') : deltaRate(val, pval)) : '<span class="muted">—</span>') + '</td>';
      }
      if (sy) {
        var yc = baseCls + '-yoy';
        if (key === 'share' || key === 'contr') {
          // 同上：增长值表=pp差；增长率表=相对变化率
          if (yg && yg[key] != null && yg[key] !== 0) {
            h += '<td class="num ' + yc + '">' + (valMode
              ? deltaPP(cur[key], yg[key])
              : '<span class="' + cls((cur[key] - yg[key])) + '">' + arrow(cur[key] - yg[key]) + ' ' + fmtPct(Math.abs((cur[key] - yg[key]) / yg[key])) + '</span>') + '</td>';
          } else {
            h += '<td class="num ' + yc + '"><span class="muted">—</span></td>';
          }
        } else
          h += '<td class="num ' + yc + '">' + (yg ? (valMode ? deltaVal(val, yval, key === 'rev') : deltaRate(val, yval)) : '<span class="muted">—</span>') + '</td>';
      }
    });
    return h;
  }

  /* ---------- 渠道明细表①：增长值（差值）—— 渲染到 tbl-guest-main ---------- */
  function renderChannelValueTable(aggCur, aggPrev, aggYoy) {
    var el = document.getElementById('tbl-guest-main'); if (!el) return;
    var pv = aggPrev, yv = aggYoy, sm = gstate.showMom, sy = gstate.showYoy, tAvail = aggCur.total.avail || 0, granMap = aggCur.granMap || {};
    var spr = gstate.showPrevRaw, syr = gstate.showYoyRaw;
    // 表头：按 showMetrics 过滤
    var hcols = hdrNameCols();
    VAL_COLS.forEach(function(col) {
      if (!gstate.showMetrics[col.cls]) return;
      hcols += '<th class="num gc-' + col.cls + '">' + col.base + '</th>';
      if (spr) hcols += '<th class="num gc-' + col.cls + '-prev muted">上期</th>';
      if (syr) hcols += '<th class="num gc-' + col.cls + '-yoyraw muted">同期</th>';
      if (sm) hcols += '<th class="num gc-' + col.cls + '-mom">' + col.mom + '</th>';
      if (sy) hcols += '<th class="num gc-' + col.cls + '-yoy">' + col.yoy + '</th>';
    });
    // 集团合计（置顶）
    var ct = channelTotal(aggCur), pt = channelTotal(pv), yt = channelTotal(yv);
    var totData = { occ: ct.occ, rev: ct.rev, adr: ct.adr, contr: ct.contr, share: 1 };
    var totPd = pt ? { occ: pt.occ, rev: pt.rev, adr: pt.adr, contr: pt.contr, share: 1 } : null;
    var totYd = yt ? { occ: yt.occ, rev: yt.rev, adr: yt.adr, contr: yt.contr, share: 1 } : null;
    var body = '<tr class="tbl-grand-sum"><td colspan="2"><b>集团合计</b></td>' + metricCells(totData, totPd, totYd, VAL_COLS, sm, sy, true) + '</tr>';
    // 渠道明细行
    CHANNEL_ROWS.forEach(function(row) {
      var cd = channelRowData(aggCur.groups, row, tAvail, granMap);
      var pd = pv ? channelRowData(pv.groups, row, pv.total.avail || 0, pv.granMap) : null;
      var yd = yv ? channelRowData(yv.groups, row, yv.total.avail || 0, yv.granMap) : null;
      var bCls = isBoldRow(row) ? ' tbl-bold-row' : '';
      body += '<tr' + (bCls ? ' class="' + bCls.trim() + '"' : '') + '>' + nameCells(row) + metricCells(cd, pd, yd, VAL_COLS, sm, sy, true) + '</tr>';
    });
    el.innerHTML = '<table class="tbl compact-tbl"><thead><tr>' + hcols + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  /* ---------- 渠道明细表②：增长率（%）—— 渲染到 tbl-guest-main ---------- */
  function renderChannelRateTable(aggCur, aggPrev, aggYoy) {
    var el = document.getElementById('tbl-guest-main'); if (!el) return;
    var pv = aggPrev, yv = aggYoy, sm = gstate.showMom, sy = gstate.showYoy, tAvail = aggCur.total.avail || 0, granMap = aggCur.granMap || {};
    var spr = gstate.showPrevRaw, syr = gstate.showYoyRaw;
    // 表头：按 showMetrics 过滤
    var hcols = hdrNameCols();
    RATE_COLS.forEach(function(col) {
      if (!gstate.showMetrics[col.cls]) return;
      hcols += '<th class="num gc-' + col.cls + '">' + col.base + '</th>';
      if (spr) hcols += '<th class="num gc-' + col.cls + '-prev muted">上期</th>';
      if (syr) hcols += '<th class="num gc-' + col.cls + '-yoyraw muted">同期</th>';
      if (sm) hcols += '<th class="num gc-' + col.cls + '-mom">' + col.mom + '</th>';
      if (sy) hcols += '<th class="num gc-' + col.cls + '-yoy">' + col.yoy + '</th>';
    });
    // 集团合计（置顶）
    var ct = channelTotal(aggCur), pt = channelTotal(pv), yt = channelTotal(yv);
    var totData = { occ: ct.occ, rev: ct.rev, adr: ct.adr, contr: ct.contr, share: 1 };
    var totPd = pt ? { occ: pt.occ, rev: pt.rev, adr: pt.adr, contr: pt.contr, share: 1 } : null;
    var totYd = yt ? { occ: yt.occ, rev: yt.rev, adr: yt.adr, contr: yt.contr, share: 1 } : null;
    var body = '<tr class="tbl-grand-sum"><td colspan="2"><b>集团合计</b></td>' + metricCells(totData, totPd, totYd, RATE_COLS, sm, sy, false) + '</tr>';
    // 渠道明细行
    CHANNEL_ROWS.forEach(function(row) {
      var cd = channelRowData(aggCur.groups, row, tAvail, granMap);
      var pd = pv ? channelRowData(pv.groups, row, pv.total.avail || 0, pv.granMap) : null;
      var yd = yv ? channelRowData(yv.groups, row, yv.total.avail || 0, yv.granMap) : null;
      var bCls = isBoldRow(row) ? ' tbl-bold-row' : '';
      body += '<tr' + (bCls ? ' class="' + bCls.trim() + '"' : '') + '>' + nameCells(row) + metricCells(cd, pd, yd, RATE_COLS, sm, sy, false) + '</tr>';
    });
    el.innerHTML = '<table class="tbl compact-tbl"><thead><tr>' + hcols + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  // 兼容入口
  // 渠道明细表入口（含筛选状态提示 + 增长值/增长率切换）
  function renderChannelTable(aggCur, aggPrev, aggYoy) {
    // 渲染筛选状态：让用户明确看到当前数据范围
    var fsEl = document.getElementById('gsChFilterStatus');
    if (fsEl) {
      var f = gstate.filters;
      var hotels = scopeHotels('cur');
      var total = fullHotels('cur').length;
      var parts = [];
      parts.push('<b>' + hotels.length + ' 家</b>门店');
      if (hotels.length < total) parts.push('<span class="muted">（全量 ' + total + ' 家）</span>');
      if (f.regions && f.regions.length) parts.push('<span class="gs-ch-f-tag">区域：' + f.regions.join('、') + '</span>');
      if (f.brands && f.brands.length) parts.push('<span class="gs-ch-f-tag">品牌：' + f.brands.join('、') + '</span>');
      fsEl.innerHTML = parts.join('');
    }

    // 更新标题
    var titleEl = document.getElementById('gsChTblTitle');
    if (titleEl) titleEl.textContent = gstate.channelValMode ? '① 增长值（差值）' : '② 增长率（%）';

    // 只渲染一张表（根据 channelValMode）
    if (gstate.channelValMode) renderChannelValueTable(aggCur, aggPrev, aggYoy);
    else renderChannelRateTable(aggCur, aggPrev, aggYoy);

    // 绑定切换开关
    var vmChk = document.getElementById('gsChannelValMode');
    if (vmChk) vmChk.checked = gstate.channelValMode;
  }

  /* ---------- 钟点房独立表 ---------- */
  function renderClockTable(clock) {
    const el = document.getElementById('tbl-guest-clock');
    if (!el) return;
    const head = `<tr><th style="min-width:100px">钟点房渠道</th><th class="num" style="min-width:80px">出租间夜</th><th class="num" style="min-width:90px">房费</th><th class="num" style="min-width:70px">ADR</th><th class="num" style="min-width:70px">占比</th></tr>`;
    const tot = clock.total.occ || 1;
    const body = GUEST_CLOCK.map(c => {
      const g = clock.gran[c];
      const pct = +(g.occ / tot * 100).toFixed(1);
      return `<tr>
        <td>${c}</td>
        <td class="num" style="font-weight:600">${fmtInt(g.occ)}</td>
        <td class="num">${fmtMoney(g.rev)}</td>
        <td class="num">¥${(g.adr || 0).toFixed(1)}</td>
        <td class="num"><b>${pct}%</b></td></tr>`;
    }).join('');
    const sumRow = `<tr class="tbl-grand-sum">
      <td><b>钟点房合计</b></td>
      <td class="num" style="font-weight:800">${fmtInt(clock.total.occ)}</td>
      <td class="num">${fmtMoney(clock.total.rev)}</td>
      <td class="num"><b>¥${(clock.total.adr || 0).toFixed(1)}</b></td>
      <td class="num"><b>100%</b></td></tr>`;
    el.innerHTML = `<table class="tbl compact-tbl gs-region-tbl"><thead>${head}</thead><tbody>${body}${sumRow}</tbody></table>`;
  }

  /* ---------- 各区域客源结构变化（三级下钻：区域→门店→单店渠道） ---------- */
  function renderRegionStructure() {
    const title = document.getElementById('gsRegionTitle');
    const el = document.getElementById('tbl-guest-region');
    if (!el) return;

    if (_drill.level === 0) {
      renderRegionOverview(title, el);
    } else if (_drill.level === 1) {
      renderRegionHotels(title, el);
    } else if (_drill.level === 2) {
      renderHotelDetail(title, el);
    }

    // 更新面包屑
    updateDrillBreadcrumb();
  }

  // Level 0：区域总览（堆叠图 + 区域表）
  function renderRegionOverview(title, el) {
    if (title) title.textContent = '各区域客源结构变化 · 渠道占比与出租间夜';

    // 恢复图表容器显示
    var chartEl = document.getElementById('ch-guestRegion');
    if (chartEl) chartEl.style.display = '';
    const dimKey = 'region';
    // 使用 scopeHotels 应用所有筛选条件（开业年限/区域/品牌/酒店搜索），过滤掉无区域名称的酒店
    const curHotels = scopeHotels('cur').filter(h => h.region && h.region.trim());
    const prevHotels = getPeriods('prev').length ? scopeHotels('prev').filter(h => h.region && h.region.trim()) : [];
    const yoyHotels = getPeriods('yoy').length ? scopeHotels('yoy').filter(h => h.region && h.region.trim()) : [];
    const curMap = aggByDim(curHotels, dimKey);
    const prevMap = prevHotels.length ? aggByDim(prevHotels, dimKey) : null;
    const yoyMap = yoyHotels.length ? aggByDim(yoyHotels, dimKey) : null;

    // 排序：按本期出租间夜降序
    const keys = Object.keys(curMap).sort((a, b) => curMap[b].total.occ - curMap[a].total.occ);

    // 图表：各区域渠道占比（100% 堆叠）—— 点击柱子下钻到该区域门店列表
    // 数据安全：share 理论上 ∈ [0,1]，夹取到 [0,100] 防止异常数据导致堆叠溢出
    const c = chart('ch-guestRegion');
    // 预诊断：检查 share 值合理性
    keys.forEach(function(k) {
      var cm = curMap[k];
      if (!cm || !cm.groups) return;
      GROUP_ORDER.forEach(function(g) {
        var s = (cm.groups[g] && cm.groups[g].share) || 0;
        if (s > 1.05 || s < -0.01) {
          console.warn('[guestsrc] 区域堆叠图异常: 区域=' + k + ' 渠道=' + g + ' share=' + s.toFixed(4) +
            ' (应∈[0,1]) occ=' + (cm.groups[g].occ||0) + ' totalOcc=' + (cm.total&&cm.total.occ));
        }
      });
    });
    const series = GROUP_ORDER.map(g => ({
      name: g, type: 'bar', stack: 'total', emphasis: { focus: 'series' },
      itemStyle: { color: GROUP_COLOR[g] },
      label: {
        show: true, position: 'inside', fontSize: 10, color: '#fff', fontWeight: 600,
        formatter: function(p) { return p.value >= 5 ? p.value + '%' : ''; }
      },
      data: keys.map(function(k) {
        var raw = (curMap[k].groups[g] && curMap[k].groups[g].share) || 0;
        return +Math.max(0, Math.min(1, raw) * 100).toFixed(1);  // 夹取 [0,100]
      })
    }));
    c.setOption({
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: function(params) {
          if (!params || !params.length) return '';
          var k = params[0].axisValue;
          var h = '<div style="font-weight:700;margin-bottom:6px">' + k + '</div><table style="font-size:12px">';
          var totalShare = 0;
          params.forEach(function(p) {
            var raw = (curMap[k].groups[p.seriesName] && curMap[k].groups[p.seriesName].share) || 0;
            var safeVal = Math.max(0, Math.min(1, raw)) * 100;
            totalShare += safeVal;
            h += '<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:' + (GROUP_COLOR[p.seriesName]||'#ccc') + ';margin-right:4px"></span>' + p.seriesName + '</td>';
            h += '<td style="text-align:right;font-weight:600;padding-left:16px">' + safeVal.toFixed(1) + '%</td></tr>';
          });
          h += '<tr style="border-top:1px solid #e2e8f0"><td>合计</td><td style="text-align:right;font-weight:700;padding-left:16px">' + totalShare.toFixed(1) + '%</td></tr></table>';
          return h;
        }
      },
      legend: { top: 0, textStyle: { color: '#334155' } },
      grid: { left: 60, right: 20, top: 34, bottom: keys.length > 8 ? 70 : 40 },
      xAxis: { type: 'category', data: keys, axisLine:{lineStyle:{color:'rgba(15,23,42,.25)'}}, axisTick:{lineStyle:{color:'rgba(15,23,42,.25)'}}, axisLabel: { color: '#1e293b', interval: 0, rotate: keys.length > 8 ? 30 : 0, fontSize: 12, fontWeight: 600 } },
      yAxis: { type: 'value', max: 100, axisLabel: { color: '#334155', fontSize: 12, fontWeight: 600, formatter: '{value}%' }, nameTextStyle:{color:'#334155',fontWeight:600}, splitLine:{lineStyle:{type:'dashed',color:'rgba(15,23,42,.12)'} } },
      series
    }, true);

    // 点击事件 → 下钻到该区域门店列表
    c.off('click'); c.on('click', function (params) {
      if (params.componentType === 'series' && params.name && keys.includes(params.name)) {
        _drill.level = 1; _drill.region = params.name; _drill.hotelCode = null;
        renderRegionStructure();
      }
    });

    // 表：区域 | 门店 | 出租间夜 | [环比] [同比] | 各组占比
    const sm = gstate.showMom, sy = gstate.showYoy;
    let hcols = '<th style="min-width:70px">区域</th><th class="num" style="min-width:40px">门店</th><th class="num" style="min-width:80px">出租间夜</th>';
    if (sm) hcols += '<th class="num" style="min-width:55px">环比</th>';
    if (sy) hcols += '<th class="num" style="min-width:55px">同比</th>';
    hcols += GROUP_ORDER.map(g => `<th class="num" style="color:${GROUP_COLOR[g]};font-weight:700;min-width:60px">${g}</th>`).join('');
    const head = '<tr>' + hcols + '</tr>';

    const body = keys.map(k => {
      const a = curMap[k], pa = prevMap ? prevMap[k] : null, ya = yoyMap ? yoyMap[k] : null;
      const shareCells = GROUP_ORDER.map(g => {
        const base = (sm && pa) ? pa.groups[g].share : null;
        const val = +(a.groups[g].share * 100).toFixed(1);
        const deltaHtml = base != null ? ` <span class="gs-delta-sm">${deltaPP(a.groups[g].share, base)}</span>` : '';
        return `<td class="num" style="background:${hexRgba(GROUP_COLOR[g],0.06)};cursor:pointer" data-drill-region="${k}"><b>${val}%</b>${deltaHtml}</td>`;
      }).join('');
      var html = `<tr><td style="cursor:pointer;font-weight:700;color:#2563eb;text-decoration:underline" data-drill-region="${k}">${k}</td><td class="num">${a._n}</td><td class="num" style="font-weight:600">${fmtInt(a.total.occ)}</td>`;
      if (sm) html += '<td class="num">' + (pa ? deltaRate(a.total.occ, pa.total.occ) : '<span class="muted">—</span>') + '</td>';
      if (sy) html += '<td class="num">' + (ya ? deltaRate(a.total.occ, ya.total.occ) : '<span class="muted">—</span>') + '</td>';
      return html + shareCells + '</tr>';
    }).join('');

    // 合计行
    const totalOcc = keys.reduce((s,k) => s + curMap[k].total.occ, 0);
    const totalN = keys.reduce((s,k) => s + curMap[k]._n, 0);
    const totalPrevOcc = prevMap ? keys.reduce((s,k) => s + (prevMap[k] && prevMap[k].total ? prevMap[k].total.occ : 0), 0) : 0;
    const totalYoyOcc = yoyMap ? keys.reduce((s,k) => s + (yoyMap[k] && yoyMap[k].total ? yoyMap[k].total.occ : 0), 0) : 0;
    const sumShareCells = GROUP_ORDER.map(g => {
      const sumShare = keys.reduce((s,k) => s + curMap[k].groups[g].share * curMap[k].total.occ, 0) / (totalOcc || 1);
      return `<td class="num tbl-grand-sum" style="background:${hexRgba(GROUP_COLOR[g],0.08)}"><b>${(sumShare*100).toFixed(1)}%</b></td>`;
    }).join('');
    let sumRow = `<tr class="tbl-grand-sum"><td><b>合计</b></td><td class="num">${totalN}</td><td class="num" style="font-weight:800">${fmtInt(totalOcc)}</td>`;
    if (sm) sumRow += '<td class="num">' + (totalPrevOcc > 0 ? deltaRate(totalOcc, totalPrevOcc) : '<span class="muted">—</span>') + '</td>';
    if (sy) sumRow += '<td class="num">' + (totalYoyOcc > 0 ? deltaRate(totalOcc, totalYoyOcc) : '<span class="muted">—</span>') + '</td>';
    sumRow += sumShareCells + '</tr>';

    el.innerHTML = `<table class="tbl compact-tbl gs-region-tbl"><thead>${head}</thead><tbody>${body}${sumRow}</tbody></table>`
      + `<div class="muted" style="padding:8px 2px;font-size:12px;line-height:1.5">
         <span style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#dbeafe;margin-right:4px"></span>点击区域名或图表柱子可下钻查看该区域各门店渠道数据。
         渠道列底色对应分组颜色，小字为环比占比变化(pp)。环比/同比为出租间增长率。</div>`;

    // 绑定表行点击事件
    el.querySelectorAll('[data-drill-region]').forEach(td => {
      td.style.cursor = 'pointer';
      td.addEventListener('click', function () {
        _drill.level = 1; _drill.region = this.getAttribute('data-drill-region'); _drill.hotelCode = null;
        renderRegionStructure();
      });
    });
  }

  // Level 1：某区域下的门店列表（含渠道数据）
  function renderRegionHotels(title, el) {
    var regionName = _drill.region || '';
    if (title) title.textContent = regionName + ' — 各门店渠道结构';
    // 使用 scopeHotels 应用所有筛选（开业年限/品牌/酒店搜索），再按区域过滤
    var regionHotels = scopeHotels('cur').filter(function(h) { return h.region === regionName; });
    // 按出租间夜排序
    regionHotels.sort(function(a, b) { return (b.occ || 0) - (a.occ || 0); });

    // 隐藏图表容器，释放空间
    var chartEl = document.getElementById('ch-guestRegion');
    if (chartEl) chartEl.style.display = 'none';

    // 醒目的返回导航栏
    var navBar = '<div class="gs-drill-nav">'
      + '<button class="btn btn-sm primary" id="gsDrillBack1" style="margin-right:12px">◀ 返回区域总览</button>'
      + '<span class="gs-breadcrumb gs-breadcrumb-inline">'
        + '<span class="gs-bc-cur">' + regionName + '</span>'
        + ' <span class="gs-bc-sep">›</span> '
        + '<span>门店列表（' + regionHotels.length + '家）</span>'
      + '</span></div>';

    var sm = gstate.showMom, sy = gstate.showYoy;
    var hcols = '<th style="width:26%">门店</th><th class="num" style="width:11%">出租间夜</th><th class="num" style="width:11%">房费</th><th class="num" style="width:9%">ADR</th>';
    hcols += GROUP_ORDER.map(g => `<th class="num" style="color:${GROUP_COLOR[g]};font-weight:700;width:${Math.floor(44/GROUP_ORDER.length)}%">${g}<br><span style="font-weight:400;font-size:11px;color:#64748b">占比</span></th>`).join('');
    var head = '<tr>' + hcols + '</tr>';

    // 合计行 — 放在最上面（占比口径：渠道间夜 ÷ 总出租间夜）
    var totOcc = regionHotels.reduce(function(s,h){return s+(h.occ||0)},0);
    var totRev = regionHotels.reduce(function(s,h){return s+(h.rev||0)},0);
    var totAdr = totOcc>0?totRev/totOcc:0;
    var sumRow = `<tr class="tbl-grand-sum"><td><b>📊 合计（${regionHotels.length}家）</b></td><td class="num" style="font-weight:800">${fmtInt(totOcc)}</td><td class="num">${fmtMoney(totRev)}</td><td class="num"><b>${totAdr>0?'¥'+totAdr.toFixed(1):'—'}</b></td>`;
    GROUP_ORDER.forEach(function(g) {
      var gOcc = 0;
      regionHotels.forEach(function(h) {
        GUEST_GROUPS[g].forEach(function(ch) {
          var gv = h.gran ? h.gran[ch] : null;
          if (gv) gOcc += gv.occ || 0;
        });
      });
      var gShare = totOcc > 0 ? gOcc / totOcc : 0;   // 占比 = 渠道间夜合计 ÷ 总出租间夜
      sumRow += `<td class="num tbl-grand-sum" style="background:${hexRgba(GROUP_COLOR[g],0.08)}"><b>${(gShare*100).toFixed(1)}%</b></td>`;
    });
    sumRow += '</tr>';

    var body = regionHotels.map(function(h) {
      var hOcc = h.occ || 0;   // 该店总出租间夜
      var shareCells = GROUP_ORDER.map(function(g) {
        // 汇总该分组所有子渠道的出租间夜（与合计行一致）
        var gOcc = 0;
        GUEST_GROUPS[g].forEach(function(ch) {
          var gv = h.gran ? h.gran[ch] : null;
          if (gv) gOcc += gv.occ || 0;
        });
        var shareVal = hOcc > 0 ? gOcc / hOcc : 0;   // 占比 = 渠道组间夜 ÷ 酒店总出租间夜
        return `<td class="num" style="background:${hexRgba(GROUP_COLOR[g],0.05)};cursor:pointer" data-drill-hotel="${h.code}">
          <b>${(shareVal*100).toFixed(1)}%</b></td>`;
      }).join('');
      var adrVal = (h.occ && h.occ > 0) ? (h.rev / h.occ) : 0;
      var rowHtml = `<tr>
        <td style="cursor:pointer;color:#2563eb;font-weight:500;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" data-drill-hotel="${h.code}" title="${(h.name||'')}">${h.name || ''}</td>
        <td class="num" style="font-weight:600">${fmtInt(h.occ || 0)}</td>
        <td class="num">${fmtMoney(h.rev || 0)}</td>
        <td class="num">${adrVal > 0 ? ('¥'+adrVal.toFixed(1)) : '—'}</td>`;
      rowHtml += shareCells;
      rowHtml += '</tr>';
      return rowHtml;
    }).join('');

    // 合计行已在上方定义，放在 tbody 最前
    el.innerHTML = navBar
      + '<table class="tbl gs-region-tbl gs-drill-detail-tbl"><thead>' + head + '</thead><tbody>' + sumRow + body + '</tbody></table>'
      + `<div class="muted" style="padding:8px 2px;font-size:12px;line-height:1.5">点击门店名称或渠道占比可下钻查看该门店详细渠道明细。</div>`;

    // 绑定返回按钮
    var backBtn = document.getElementById('gsDrillBack1');
    if (backBtn) backBtn.onclick = function () { _drill.level = 0; _drill.region = null; _drill.hotelCode = null; renderRegionStructure(); };

    // 绑定点击事件 → 下钻到单店
    el.querySelectorAll('[data-drill-hotel]').forEach(function(td) {
      td.addEventListener('click', function () {
        _drill.level = 2; _drill.hotelCode = this.getAttribute('data-drill-hotel');
        renderRegionStructure();
      });
    });
  }

  // Level 2：单店渠道明细（完整渠道粒度，一屏展示，指标筛选+底色+分组缩进）
  function renderHotelDetail(title, el) {
    var hotelCode = _drill.hotelCode || '';
    var targetHotel = null;
    getPeriods('cur').forEach(function(p) {
      if (!targetHotel) targetHotel = (p.hotels || []).find(function(h) { return h.code === hotelCode; });
    });
    if (!targetHotel) {
      el.innerHTML = '<div class="muted" style="padding:12px">未找到酒店数据（代码：' + hotelCode + '）</div>';
      chart('ch-guestRegion').setOption({ title:{text:'无数据',left:'center',textStyle:{color:'#94a3b8'}},series:[] },true);
      return;
    }
    if (title) title.textContent = (targetHotel.name || '') + ' — 单店渠道明细';

    // 隐藏图表容器 + 钟点房独立视图（释放空间）
    var chartEl = document.getElementById('ch-guestRegion');
    if (chartEl) chartEl.style.display = 'none';
    var clockEl = document.getElementById('tbl-guest-clock');
    if (clockEl) clockEl.style.display = 'none';

    var h = targetHotel, avail = h.avail || 0, tOcc = h.occ || 0;

    // 查找上期/同期同店数据
    var prevHotel = null, yoyHotel = null;
    getPeriods('prev').forEach(function(p) { if (!prevHotel) prevHotel = (p.hotels||[]).find(function(x){return x.code===hotelCode;}); });
    getPeriods('yoy').forEach(function(p) { if (!yoyHotel) yoyHotel = (p.hotels||[]).find(function(x){return x.code===hotelCode;}); });
    var pAvail=prevHotel?(prevHotel.avail||0):0, pOcc=prevHotel?(prevHotel.occ||0):0;
    var yAvail=yoyHotel?(yoyHotel.avail||0):0, yOcc=yoyHotel?(yoyHotel.occ||0):0;

    var sm=gstate.showMom, sy=gstate.showYoy, valMode=gstate.drillValMode;

    // 导航栏（紧凑）
    var vmLabel=valMode?'增长值':'增长率(%)', vmToggle=valMode?'切换为增长率':'切换为增长值';
    var navHtml='<div class="gs-drill-nav" style="flex-wrap:wrap;gap:6px;padding:7px 10px;margin-bottom:6px"'
      +'><button class="btn btn-sm primary" id="gsDrillBack2" style="padding:5px 14px;font-size:12px">◀ 返回区域门店</button>'
      +'<span class="gs-breadcrumb gs-breadcrumb-inline" style="font-size:12px"'
        +'><span class="gs-bc-link" id="gsBcToRegion2">'+(_drill.region||'')+'</span>'
        +' <span class="gs-bc-sep">›</span> '
        +'<span class="gs-bc-cur">'+(targetHotel.name||'')+'</span></span>'
      +'<span style="margin-left:auto;display:flex;align-items:center;gap:6px;font-size:11.5px;color:#475569"'
        +'><b style="color:#1e293b">口径：</b><span id="gsDrillVmLabel">'+vmLabel+'</span>'
        +'<label style="margin:0;font-size:11.5px"><input type="checkbox" id="gsDrillValMode"'+(valMode?' checked':'')+'> '+vmToggle+'</label></span></div>';

    // 指标筛选行 - 列顺序：出租间夜 -> 房费 -> ADR -> 渠道贡献(contr) -> 渠道占比(share)
    var METRIC_DEFS=[
      {key:'occ',label:'出租间夜'},{key:'rev',label:'房费'},
      {key:'adr',label:'ADR'},{key:'contr',label:'渠道贡献'},{key:'share',label:'渠道占比'}
    ];
    var filterHtml='<div style="display:flex;align-items:center;gap:8px;margin-bottom:5px;padding:4px 0;font-size:11.5px;border-bottom:1px solid #e2e8f0;flex-wrap:wrap"'
      +'><span style="font-weight:600;color:#334155">指标筜选：</span>';
    METRIC_DEFS.forEach(function(m){
      filterHtml+='<label style="margin-right:10px;cursor:pointer"><input type="checkbox" id="gsDmMetric_'+m.key+'"'
        +(gstate.showMetrics[m.key]?' checked':'')+'> '+m.label+'</label>';
    });
    filterHtml+='</div>';

    var activeMetrics=METRIC_DEFS.filter(function(m){return gstate.showMetrics[m.key];});
    if(!activeMetrics.length) activeMetrics=[{key:'occ',label:'出租间夜'}];

    // 表头 —— 双列布局：渠道 | 明细 | 指标...
    var hcols='<th style="width:70px;min-width:60px">渠道</th><th style="width:80px;min-width:70px">明细</th>';
    activeMetrics.forEach(function(m){
      hcols+='<th class="num gc-'+m.key+'">'+m.label+'</th>';
      if(sm) hcols+='<th class="num gc-'+m.key+'-mom" style="font-size:10px;color:#64748b">环比</th>';
      if(sy) hcols+='<th class="num gc-'+m.key+'-yoy" style="font-size:10px;color:#64748b">同比</th>';
    });

    // 环比/同比单元格生成器
    function momYoy(cv,pv,yv,mKey,isPct){
      var html='', bc='gc-'+mKey;
      // 底色映射：inline style 双保险
      var GC_BG={occ:'#eff6ff',rev:'#f0fdf4',adr:'#fefce8',contr:'#fdf2f8',share:'#faf5ff'};
      var bg=GC_BG[mKey]||'transparent';
      if(sm){
        if(pv!=null&&(isPct?pv!==0:true)){
          if(valMode){html+='<td class="num '+bc+'-mom" style="background:'+bg+'">'+(isPct?deltaPP(cv,pv):deltaVal(cv,pv,false))+'</td>';}
          else{
            html+='<td class="num '+bc+'-mom" style="background:'+bg+'">';
            if(isPct){var d=cv-pv,r=pv!==0?Math.abs(d/pv):0;html+='<span class="'+cls(d)+'">'+arrow(d)+' '+fmtPct(r)+'</span>';}
            else html+=deltaRate(cv,pv);
            html+='</td>';
          }
        } else { html+='<td class="num muted '+bc+'-mom" style="background:'+bg+'"><span class="muted">—</span></td>'; }
      }
      if(sy){
        if(yv!=null&&(isPct?yv!==0:true)){
          if(valMode){html+='<td class="num '+bc+'-yoy" style="background:'+bg+'">'+(isPct?deltaPP(cv,yv):deltaVal(cv,yv,false))+'</td>';}
          else{
            html+='<td class="num '+bc+'-yoy" style="background:'+bg+'">';
            if(isPct){var d2=cv-yv,r2=yv!==0?Math.abs(d2/yv):0;html+='<span class="'+cls(d2)+'">'+arrow(d2)+' '+fmtPct(r2)+'</span>';}
            else html+=deltaRate(cv,yv);
            html+='</td>';
          }
        } else { html+='<td class="num muted '+bc+'-yoy" style="background:'+bg+'"><span class="muted">—</span></td>'; }
      }
      return html;
    }
    var fmtMap={ occ:function(v){return v!=null?fmtInt(v):'—'}, rev:function(v){return v!=null?fmtMoney(v):'—'},
      adr:function(v){return v>0?'¥'+v.toFixed(1):'—'}, share:function(v){return v>=0?fmtPct(v):'—'}, contr:function(v){return v>=0?fmtPct(v):'—'} };

    // 底色映射（统一）
    var GC_BG={occ:'#eff6ff',rev:'#f0fdf4',adr:'#fefce8',contr:'#fdf2f8',share:'#faf5ff'};

    // ═══════════════ ① 集团合计行（最顶部，参考截图2） ═══════════════
    var gtOcc=tOcc, gtRev=h.rev||0, gtAdr=gtOcc>0?gtRev/gtOcc:0;
    var gtContr=avail>0?gtOcc/avail:0, gtShare=1.0;
    var ptOcc=pOcc, ptRev=prevHotel?(prevHotel.rev||0):0, ptAdr=ptOcc>0?ptRev/ptOcc:0;
    var ytOcc=yOcc, ytRev=yoyHotel?(yoyHotel.rev||0):0, ytAdr=ytOcc>0?ytRev/ytOcc:0;
    var gtMap={occ:gtOcc,rev:gtRev,adr:gtAdr,contr:gtContr,share:gtShare};
    var ptMap={occ:ptOcc,rev:ptRev,adr:ptAdr,contr:pAvail>0?ptOcc/pAvail:0,share:1.0};
    var ytMap={occ:ytOcc,rev:ytRev,adr:ytAdr,contr:yAvail>0?ytOcc/yAvail:0,share:1.0};
    var gtCells='';
    activeMetrics.forEach(function(m){
      var cv=gtMap[m.key], pv=ptMap[m.key], yv=ytMap[m.key];
      var bg=GC_BG[m.key]||'transparent';
      gtCells+='<td class="num tbl-bold-row gc-'+m.key+'" style="background:'+bg+';font-weight:800">'+fmtMap[m.key](cv)+'</td>';
      gtCells+=momYoy(cv,pv,yv,m.key,(m.key==='share'||m.key==='contr'));
    });
    var body='<tr class="tbl-bold-row"><td colspan="2" class="gs-dm-grp-hd" style="font-weight:800;color:#1e293b">门店合计</td>'+gtCells+'</tr>';

    // 数据行（渠道+明细双列布局，参考截图1）
    CHANNEL_ROWS.forEach(function(row){
      var rd=channelRowDataByHotel(h,row,avail,tOcc); if(!rd) return;
      var isBold=isBoldRow(row);
      // 双列名称：渠道列 + 明细列（对齐渠道结构明细格式）
      var nameCell='';
      if(row.type==='sum') nameCell='<td colspan="2" class="gs-dm-grp-hd">'+row.label+'</td>';
      else if(row.type==='clockSum') nameCell='<td colspan="2" class="gs-dm-clock">'+row.label+'</td>';
      else if(row.type==='single') nameCell='<td colspan="2" class="gs-dm-single">'+row.label+'</td>';
      else if(row.type==='item'){
        if(isGrpFirst(row)) nameCell='<td rowspan="'+grpSpan(row.grp)+'" class="gs-dm-grp-hd">'+row.grp+'</td><td class="gs-dm-sub">'+row.label+'</td>';
        else nameCell='<td class="gs-dm-sub">'+row.label+'</td>';
      }
      else nameCell='<td colspan="2">'+row.label+'</td>';

      var prd=prevHotel?channelRowDataByHotel(prevHotel,row,pAvail,pOcc):null;
      var yrd=yoyHotel?channelRowDataByHotel(yoyHotel,row,yAvail,yOcc):null;
      var cells='';
      activeMetrics.forEach(function(m){
        var cv=rd[m.key], pv=prd?prd[m.key]:null, yv=yrd?yrd[m.key]:null;
        var bg=GC_BG[m.key]||'transparent';
        cells+='<td class="num'+(isBold?' tbl-bold-row':'')+' gc-'+m.key+'" style="background:'+bg+'">'+fmtMap[m.key](cv)+'</td>';
        cells+=momYoy(cv,pv,yv,m.key,(m.key==='share'||m.key==='contr'));
      });
      body+='<tr'+(isBold?' class="tbl-bold-row"':'')+'>'+nameCell+cells+'</tr>';
    });

    // 底部元信息（单行紧凑）
    var metaHtml='<div style="font-size:10.5px;color:#64748b;padding:3px 2px;display:flex;gap:12px;flex-wrap:wrap;border-top:1px solid #e2e8f0;margin-top:2px"'
      +'>区域：<b style="color:#334155">'+(h.region||'')+'</b> | 品牌：<b style="color:#334155">'+(h.brand||'')+'</b>'
      +' | 可用房量：<b>'+fmtInt(avail)+'</b> | 出租间夜：<b>'+fmtInt(tOcc)+'</b>'
      +' | 房费：<b>'+fmtMoney(h.rev||0)+'</b> | ADR：<b>'+(tOcc>0?('¥'+(h.rev/tOcc).toFixed(1)):'—')+'</b></div>';

    el.innerHTML=navHtml+filterHtml
      +'<table class="tbl gs-drill-detail-tbl"><thead><tr>'+hcols+'</tr></thead><tbody>'+body+'</tbody></table>'
      +metaHtml;

    // 事件绑定
    var backBtn=document.getElementById('gsDrillBack2');
    if(backBtn) backBtn.onclick=function(){_drill.level=1;_drill.hotelCode=null;renderRegionStructure();};
    var toRegionLink=document.getElementById('gsBcToRegion2');
    if(toRegionLink) toRegionLink.onclick=function(){_drill.level=1;_drill.hotelCode=null;renderRegionStructure();};
    var vmChk=document.getElementById('gsDrillValMode');
    if(vmChk) vmChk.addEventListener('change',function(){gstate.drillValMode=this.checked;renderRegionStructure();});
    METRIC_DEFS.forEach(function(md){
      var cb=document.getElementById('gsDmMetric_'+md.key);
      if(cb) cb.addEventListener('change',function(){gstate.showMetrics[md.key]=this.checked;renderRegionStructure();});
    });
  }

  // 辅助：按酒店+CHANNEL_ROWS定义取渠道数据（复用channelRowData逻辑但针对单店）
  // 口径与 aggHotels 一致：占比=渠道间夜/总出租间夜；贡献率=渠道间夜/可用房量
  function channelRowDataByHotel(hotel, row, tAvail, tOcc) {
    var gran = hotel.gran || {};
    if (row.type === 'clockSum') {
      var tot = { occ: 0, rev: 0 };
      GUEST_CLOCK.forEach(function(c) { var g = gran[c]; if (g) { tot.occ += g.occ || 0; tot.rev += g.rev || 0; } });
      tot.adr = tot.occ > 0 ? tot.rev / tot.occ : 0;
      tot.share = tOcc > 0 ? tot.occ / tOcc : 0;       // 占比 = ÷总出租间夜
      tot.contr = tAvail > 0 ? tot.occ / tAvail : 0;     // 贡献率 = ÷可用房量
      return tot;
    }
    if (row.type === 'sum') {
      var subs = GUEST_GROUPS[row.grpKey] || [];
      var st = { occ: 0, rev: 0 };
      subs.forEach(function(s) { var g = gran[s]; if (g) { st.occ += g.occ || 0; st.rev += g.rev || 0; } });
      st.adr = st.occ > 0 ? st.rev / st.occ : 0;
      st.share = tOcc > 0 ? st.occ / tOcc : 0;         // 占比
      st.contr = tAvail > 0 ? st.occ / tAvail : 0;     // 贡献率
      return st;
    }
    if (row.type === 'single') {
      var sg = gran[row.gk];
      if (!sg) return { occ: 0, rev: 0, adr: 0, share: 0, contr: 0 };
      var o = sg.occ || 0, r = sg.rev || 0;
      return { occ: o, rev: r, adr: o > 0 ? r/o : 0, share: tOcc > 0 ? o/tOcc : 0, contr: tAvail > 0 ? o/tAvail : 0 };
    }
    if (row.type === 'item' && row.sub) {
      var it = { occ: 0, rev: 0 };
      row.sub.forEach(function(s) { var g = gran[s]; if (g) { it.occ += g.occ || 0; it.rev += g.rev || 0; } });
      it.adr = it.occ > 0 ? it.rev / it.occ : 0;
      it.share = tOcc > 0 ? it.occ / tOcc : 0;          // 占比
      it.contr = tAvail > 0 ? it.occ / tAvail : 0;      // 贡献率
      return it;
    }
    return null;
  }

  // 下钻面包屑导航
  function updateDrillBreadcrumb() {
    var bc = document.getElementById('gsBreadcrumb');
    if (!bc) return;
    if (_drill.level === 0) { bc.innerHTML = ''; return; }
    var html = '<span class="gs-bc-item gs-bc-back" id="gsBcBack">◀ 返回总览</span>';
    if (_drill.level === 1) {
      html += ' <span class="gs-bc-sep">›</span> <span class="gs-bc-cur">' + (_drill.region || '') + ' — 门店列表</span>';
    } else if (_drill.level === 2) {
      html += ' <span class="gs-bc-sep">›</span> <span class="gs-bc-link" id="gsBcToRegion">' + (_drill.region || '') + '</span>';
      html += ' <span class="gs-bc-sep">›</span> <span class="gs-bc-cur">单店明细</span>';
    }
    bc.innerHTML = html;

    // 绑定返回事件
    var backBtn = document.getElementById('gsBcBack');
    if (backBtn) backBtn.onclick = function () {
      if (_drill.level === 2) { _drill.level = 1; _drill.hotelCode = null; }
      else { _drill.level = 0; _drill.region = null; _drill.hotelCode = null; }
      renderRegionStructure();
    };
    var toRegionLink = document.getElementById('gsBcToRegion');
    if (toRegionLink) toRegionLink.onclick = function () {
      _drill.level = 1; _drill.hotelCode = null;
      renderRegionStructure();
    };
  }

  /* ---------- 筛选后酒店明细表 ---------- */
  function renderDrillTable() {
    const el = document.getElementById('tbl-drill');
    const title = document.getElementById('gsDrillTitle');
    if (!el) return;
    const hotels = scopeHotels('cur');
    if (!hotels.length) { el.innerHTML = '<div class="muted" style="padding:12px">暂无匹配酒店</div>'; if (title) title.textContent = '门店明细'; return; }
    var f = gstate.filters;
    var hasFilter = (f.regions && f.regions.length) || (f.brands && f.brands.length);
    if (title) title.textContent = hasFilter ? '筛选结果 · 门店明细（' + hotels.length + '家）' : '全部门店 · 门店明细（' + hotels.length + '家）';
    const head = '<tr><th style="min-width:220px">酒店</th><th class="mono" style="min-width:90px">代码</th><th style="min-width:60px">区域</th><th style="min-width:60px">品牌</th><th class="num" style="min-width:80px">出租间夜</th><th class="num" style="min-width:100px">房费</th><th class="num" style="min-width:70px">ADR</th></tr>';
    const body = hotels.slice().sort(function (a, b) { return (b.occ || 0) - (a.occ || 0); }).map(function (h) {
      return '<tr>' +
        '<td>' + (h.name || '').replace(/</g, '&lt;') + '</td>' +
        '<td class="mono" style="font-size:11.5px;color:#64748b">' + h.code + '</td>' +
        '<td style="color:#475569">' + (h.region || '') + '</td>' +
        '<td style="color:#475569">' + (h.brand || '') + '</td>' +
        '<td class="num" style="font-weight:600">' + fmtInt(h.occ) + '</td>' +
        '<td class="num">' + fmtMoney(h.rev) + '</td>' +
        '<td class="num">' + ((h.adr && h.adr > 0) ? ('¥'+h.adr.toFixed(1)) : '—') + '</td></tr>';
    }).join('');
    // 合计行
    const tOcc = hotels.reduce((s,h)=>s+(h.occ||0),0);
    const tRev = hotels.reduce((s,h)=>s+(h.rev||0),0);
    const tAdr = tOcc>0 ? tRev/tOcc : 0;
    const sumRow = `<tr class="tbl-grand-sum">
      <td><b>合计（${hotels.length}家）</b></td>
      <td></td><td></td><td></td>
      <td class="num" style="font-weight:800">${fmtInt(tOcc)}</td>
      <td class="num">${fmtMoney(tRev)}</td>
      <td class="num"><b>${tAdr>0?'¥'+tAdr.toFixed(1):'—'}</b></td></tr>`;
    el.innerHTML = `<table class="tbl compact-tbl"><thead>${head}</thead><tbody>${body}${sumRow}</tbody></table>`;
  }

  /* ---------- 月度趋势分析图（多指标 + 渠道筛选） ---------- */
  function getTrendChannels() {
    var ch = [];
    GROUP_ORDER.forEach(function(g) {
      var cb = document.getElementById('gsTrendCh_' + g);
      if (cb && cb.checked) ch.push(g);
    });
    return ch.length ? ch : GROUP_ORDER.slice(); // 全不选时显示全部
  }
  function getTrendMetric() {
    var sel = document.getElementById('gsTrendMetric');
    return (sel && sel.value) || gstate.trendMetric;
  }
  // 指标格式化：根据 metric 类型返回合适的 formatter 和单位
  function trendFmtVal(metric, val) {
    if (metric === 'occ') return fmtInt(val);
    if (metric === 'adr') return val.toFixed(0);
    // share/contr 是 0-1 比例，显示为 %（注意同比值=百分点差，此处统一带 % 与左轴单位一致）
    return (val * 100).toFixed(1) + '%';
  }
  function trendAxisFormatter(metric) {
    if (metric === 'occ') return function(v){return fmtInt(v)};
    if (metric === 'adr') return function(v){return v.toFixed(0)+'元'};
    // share/contr 是 0-1 比例，轴刻度须与柱标签/tooltip 一致 ×100 显示为 %（修复轴比柱小 100 倍的问题）
    return function(v){return (v*100).toFixed(1)+'%'};
  }

  function renderTrendChart() {
    try {
      var c = chart('ch-guestDim');
      if (!c) return;

      // ── 尺寸守卫：若容器尚未布局（display:none→block 切换、0 尺寸 init），延迟重试，避免双 grid 图空白 ──
      var el = document.getElementById('ch-guestDim');
      if (el && (el.clientWidth < 10 || el.clientHeight < 10)) {
        window.__trendRetry = (window.__trendRetry || 0) + 1;
        if (window.__trendRetry <= 8) { setTimeout(renderTrendChart, 120); }
        return;
      }
      window.__trendRetry = 0;

      var metric = getTrendMetric();
      gstate.trendMetric = metric;
      var labelMode = gstate.trendLabelMode || 'yoyRate';
      var showChs = getTrendChannels();
      var byMonth = getByMonth();
      // 趋势图 x 轴固定展示「趋势图年份(trendYear)」的全部可用月份，不随「月份多选框(cur)」变化；
      // 但区域/品牌/年限/门店名等其他筛选仍经 metricAgg(gstate.filters) 生效。
      var curYear = gstate.trendYear;
      var allYm = Object.keys(byMonth).map(Number).filter(function (ym) { return Math.floor(ym / 100) === curYear; }).sort(function (a, b) { return a - b; });
      var prevYear = curYear - 1;
      function prevYmOf(ym) { return (Math.floor(ym / 100) - 1) * 100 + (ym % 100); }

      if (!allYm.length) {
        c.setOption({ title: { text: '暂无数据（' + gstate.trendYear + '年无客源数据）', left: 'center', top: 'center', textStyle:{color:'#94a3b8',fontSize:13} }, xAxis:{show:false}, yAxis:{show:false}, series:[] }, true);
        return;
      }

      // 取某月指标值（按当前筛选聚合）
      function metricAgg(ym) {
        var period = byMonth[String(ym)];
        if (!period || !period.hotels || !period.hotels.length) return null;
        var hotels = period.hotels.slice();
        var f = gstate.filters;
        if (f.regions && f.regions.length) hotels = hotels.filter(function(h){ return f.regions.includes(h.region); });
        if (f.brands && f.brands.length) hotels = hotels.filter(function(h){ return f.brands.includes(h.brand); });
        if (f.age && f.age !== 'all') hotels = hotels.filter(function(h){ return hotelAgeBucket(h) === f.age; });
        if (f.hotel && f.hotel.trim()) {
          var q = f.hotel.trim().toLowerCase();
          hotels = hotels.filter(function(h){
            return (h.name||'').toLowerCase().indexOf(q)>=0 || (h.code||'').toLowerCase().indexOf(q)>=0;
          });
        }
        return aggHotels(hotels);
      }
      function chVal(ag, g) {
        if (!ag) return 0;
        var gd = ag.groups[g] || {};
        switch(metric) {
          case 'occ': return gd.occ || 0;
          case 'adr': return gd.adr || 0;
          case 'share': return gd.share || 0;
          case 'contr': return gd.contr || 0;
          default: return gd.occ || 0;
        }
      }

      var curAggs = [], yoyAggs = [];
      // 合理性基准：单月总 occ 不应超过 50万（约 200家店 × 2500间夜/店的宽松上限）
      var OCC_SANITY_UPPER = 500000;
      var anomalies = [];
      allYm.forEach(function(ym) {
        var ca = metricAgg(ym);
        // 防御：如果聚合结果明显异常（如 localStorage 覆盖导致的数据污染），
        // 尝试用原始 byMonth 数据重新快速校验
        if (ca && ca.total && ca.total.occ > OCC_SANITY_UPPER) {
          var rawPeriod = byMonth[String(ym)];
          var rawOcc = 0, rawN = (rawPeriod && rawPeriod.hotels) ? rawPeriod.hotels.length : 0;
          if (rawPeriod && rawPeriod.hotels) {
            rawPeriod.hotels.forEach(function(h){ rawOcc += (h.occ || 0); });
          }
          anomalies.push({ ym: ym, occ: Math.round(ca.total.occ), rawOcc: Math.round(rawOcc), nHotels: rawN,
            ratio: rawOcc > 0 ? (ca.total.occ / rawOcc).toFixed(1) : '∞' });
          console.warn('[trend] ⚠️ 数据异常 ' + ym + ': aggOcc=' + Math.round(ca.total.occ) + ' vs rawOcc=' + Math.round(rawOcc) + ' (×' + (rawOcc > 0 ? (ca.total.occ / rawOcc).toFixed(1) : '∞') + ') — 可能是 localStorage 覆盖导致');
        }
        curAggs.push(ca);
        yoyAggs.push(metricAgg(prevYmOf(ym)));
      });

      var xLabels = allYm.map(function(ym){ return (ym % 100) + '月'; });

      // ========== 单区域组合图：柱（本期+同期）+ 同比率折线 ==========
      var series = [];
      var yoyRateSeriesIdx = [];

      // ---- 柱状图：本期数值（实色渠道色） ----
      // 单渠道 occ 上限：不应超过 30万（全量 total 上限 50 万的 60%）
      var CH_OCC_CAP = 300000;
      showChs.forEach(function(g) {
        var color = GROUP_COLOR[g] || '#94a3b8';
        var curData = allYm.map(function(ym, i) {
          var v = curAggs[i] ? chVal(curAggs[i], g) : null;
          // 数据防御：夹取明显异常的值（可能是 localStorage 覆盖导致的数据污染）
          if (v != null && v > CH_OCC_CAP) {
            console.warn('[trend] ⚠️ 渠道值异常夹取: ' + ym + ' ' + g + '=' + v.toLocaleString() + ' > ' + CH_OCC_CAP);
            v = null; // 异常值不渲染，避免图表被拉畸
          }
          return v;
        });
        series.push({
          name: g + '(' + curYear + ')',
          type: 'bar',
          data: curData,
          barMaxWidth: showChs.length <= 3 ? 28 : (showChs.length <= 5 ? 18 : 12),
          itemStyle: { color: color, borderRadius: [2,2,0,0] },
          label: {
            show: true,
            position: 'top', fontSize: 10, fontWeight: 'bold', color: color,
            textBorderColor: '#ffffff', textBorderWidth: 2,
            formatter: function(p){
              if(p.value==null||p.value===0) return '';
              return trendFmtVal(metric,p.value);
            }
          },
          z: 5
        });
      });

      // ---- 柱状图：同期数值（浅色+边框） ----
      showChs.forEach(function(g) {
        var color = GROUP_COLOR[g] || '#94a3b8';
        var lightColor = hexRgba(color, 0.22);
        var prevData = allYm.map(function(ym, i) { return yoyAggs[i] ? chVal(yoyAggs[i], g) : null; });
        series.push({
          name: g + '(' + prevYear + ')',
          type: 'bar',
          data: prevData,
          barMaxWidth: showChs.length <= 3 ? 28 : (showChs.length <= 5 ? 18 : 12),
          itemStyle: { color: lightColor, borderColor: color, borderWidth: 1, borderRadius: [2,2,0,0] },
          label: {
            show: true,
            position: 'top', fontSize: 10, fontWeight: 'bold', color: color,
            textBorderColor: '#ffffff', textBorderWidth: 2,
            formatter: function(p){
              if(p.value==null||p.value===0) return '';
              return trendFmtVal(metric,p.value);
            }
          },
          z: 3
        });
      });

      // ---- 同比率折线（右轴%，单系列+逐点着色：涨红/跌绿，保证线条连续不因正负切换而断裂）----
      if (labelMode === 'yoyRate') {
      showChs.forEach(function(g) {
        var rateData = allYm.map(function(ym, i) {
          var cv = curAggs[i] ? chVal(curAggs[i], g) : null;
          var yv = yoyAggs[i] ? chVal(yoyAggs[i], g) : null;
          if (cv == null || yv == null || yv === 0) return null;
          return parseFloat(((cv - yv) / yv * 100).toFixed(1));
        });
        series.push({
          name: g + '(同比率)',
          type: 'line', yAxisIndex: 1,
          data: rateData,
          smooth: false,
          symbol: 'circle', symbolSize: 7,
          connectNulls: true,
          lineStyle: { width: 3.5 },
          // 涨红/跌绿：逐点根据数值符号决定颜色
          itemStyle: {
            color: function(params) {
              var v = params.value;
              if (v == null) return '#94a3b8';
              return v >= 0 ? '#dc2626' : '#16a34a';
            }
          },
          label: {
            show: true,
            position: function(params) {
              var v = params.value;
              return (v == null) ? '' : (v >= 0 ? 'top' : 'bottom');
            },
            fontSize: 11, fontWeight: 'bold',
            formatter: function(p) {
              if (p.value == null) return '';
              return (p.value >= 0 ? '+' : '') + p.value + '%';
            },
            color: function(params) {
              var v = params.value;
              if (v == null) return '#94a3b8';
              return v >= 0 ? '#dc2626' : '#16a34a';
            }
          },
          z: 15
        });
      });
      }

      // ---- 同比值折线（右轴，渠道色虚线） ----
      if (labelMode === 'yoyVal') {
      showChs.forEach(function(g) {
        var color = GROUP_COLOR[g] || '#94a3b8';
        var valData = allYm.map(function(ym, i) {
          var cv = curAggs[i] ? chVal(curAggs[i], g) : null;
          var yv = yoyAggs[i] ? chVal(yoyAggs[i], g) : null;
          if (cv == null || yv == null) return null;
          return Math.round((cv - yv) * 100) / 100;
        });
        series.push({
          name: g + '(同比值)',
          type: 'line', yAxisIndex: 1,
          data: valData,
          smooth: false,
          symbol: 'circle', symbolSize: 7,
          lineStyle: { width: 2.8, color: color, type: 'dashed' },
          itemStyle: { color: color },
          label: {
            show: labelMode === 'yoyVal',
            position: function(p){ return p.value >= 0 ? 'top' : 'bottom'; }, fontSize: 10, color: color,
            formatter: function(p) { return p.value==null ? '' : trendFmtVal(metric, p.value); }
          },
          z: 12, connectNulls: false
        });
      });
      }

      // ── 诊断徽标（setOption 前写入，确保渲染失败也能暴露数据层状态）──
      try {
        var diag = document.getElementById('trendDiag');
        if (diag) {
          var hasOv = !!(window.DASHBOARD_DATA && window.DASHBOARD_DATA.__overrideApplied);
          var nonNullSeries = series.filter(function(s){ return (s.data||[]).some(function(v){ return v!==null && v!==undefined; }); }).length;
          var totalHotels = allYm.reduce(function(acc, ym){ var p = byMonth[String(ym)]; return acc + (p && p.hotels ? p.hotels.length : 0); }, 0);
          var sz = (el ? (el.clientWidth + 'x' + el.clientHeight) : '?');
          // 输出首月 OTA 实际值用于对比验证
          var firstOta = curAggs[0] ? chVal(curAggs[0], 'OTA') : null;
          var firstOtaYoy = yoyAggs[0] ? chVal(yoyAggs[0], 'OTA') : null;
          // 每月 occ 总量（用于与 data.js 原始数据对比）
          var occDetail = allYm.map(function(ym, i) {
            return ym%100 + '月=' + (curAggs[i] ? Math.round(curAggs[i].total.occ).toLocaleString() : '—');
          }).join(' ');
          var diagText = '诊断: 年' + curYear + ' 月' + allYm.length + ' 酒店' + totalHotels + ' series' + series.length + '(非空' + nonNullSeries + ') 容器' + sz + (hasOv ? ' [本地覆盖⚠️]' : '') + ' | 首月OTA=' + (firstOta != null ? Math.round(firstOta).toLocaleString() : '—') + ' 同期=' + (firstOtaYoy != null ? Math.round(firstOtaYoy).toLocaleString() : '—');
          // 异常告警
          if (anomalies.length) {
            diagText += ' | ⚠️值异常: ' + anomalies.map(function(a){ return a.ym+'月 occ='+a.occ.toLocaleString()+'(原始'+a.nHotels+'家)'; }).join('; ');
            diag.style.color = '#dc2626';
          } else {
            diag.style.color = (nonNullSeries > 0 && allYm.length > 0) ? '#16a34a' : '#dc2626';
          }
          diag.textContent = diagText;
          // 详细每月数据输出到控制台
          console.log('[trend] ===== 每月occ明细: ' + occDetail + ' =====');
        }
      } catch(e2) {}
      // 控制台完整日志（便于定位异常）
      console.log('[trend] metric='+metric+' curSel=['+allYm.join(',')+']');
      if (anomalies.length) {
        console.error('[trend] ⚠️ 检测到异常月份（occ>' + OCC_SANITY_UPPER + '）:', anomalies);
        // 输出原始 byMonth 数据供对比
        anomalies.forEach(function(a) {
          var raw = byMonth[String(a.ym)];
          if (raw && raw.hotels) {
            var rawOcc = 0, rawN = raw.hotels.length;
            raw.hotels.forEach(function(h) { rawOcc += h.occ || 0; });
            console.log('[trend]   ' + a.ym + ' 原始byMonth: ' + rawN + '家 occ=' + Math.round(rawOcc).toLocaleString() + ' → 聚合后 occ=' + a.occ.toLocaleString() + ' (倍率=' + (a.occ / rawOcc).toFixed(2) + 'x)');
          }
        });
      }
      allYm.forEach(function(ym, i){
        var ca=curAggs[i], ya=yoyAggs[i];
        console.log('[trend] '+ym%100+'月: occTotal='+(ca?Math.round(ca.total.occ):'—')+' OTA='+(ca?Math.round(chVal(ca,'OTA')):'—')+' yoyOcc='+(ya?Math.round(ya.total.occ):'—')+' yoyOTA='+(ya?Math.round(chVal(ya,'OTA')):'—'));
      });

      c.setOption({
        tooltip: {
          trigger: 'axis', axisPointer: { type: 'cross' },
          formatter: function(params) {
            if (!params || !params.length) return '';
            var s = '<div style="font-weight:600;margin-bottom:4px">' + params[0].axisValue + '</div>';
            var byCh = {};
            params.forEach(function(p) {
              var nm = p.seriesName.replace(/\(\d{4}\)/,'').replace(/\(同比率\)/,'');
              if (!byCh[nm]) byCh[nm] = {cur:null,yoy:null,rate:null,val:null};
              if (/\(同比率\)/.test(p.seriesName) && p.value != null) byCh[nm].rate = p.value;
              else if (/\(同比值\)/.test(p.seriesName) && p.value != null) byCh[nm].val = p.value;
              else if (new RegExp('\\('+prevYear+'\\)').test(p.seriesName)) byCh[nm].yoy = p.value;
              else byCh[nm].cur = p.value;
            });
            Object.keys(byCh).forEach(function(nm) {
              var o=byCh[nm];
              s += '<div style="margin:3px 0;padding:3px 0;border-top:1px dashed #eee"><b>'+nm+'</b>';
              if(o.rate!=null) { var rc=o.rate>=0?'#dc2626':'#16a34a'; s+='<div style="display:flex;justify-content:space-between;gap:14px"><span>同比率</span><strong style="color:'+rc+';font-size:13px">'+(o.rate>=0?'+':'')+o.rate.toFixed(1)+'%</strong></div>'; }
              if(o.val!=null) { s+='<div style="display:flex;justify-content:space-between;gap:14px"><span>同比值</span><strong>'+(o.val>=0?'+':'')+trendFmtVal(metric,o.val)+'</strong></div>'; }
              s+='<div style="display:flex;justify-content:space-between;gap:14px"><span>'+curYear+'年</span><strong>'+(o.cur!=null?trendFmtVal(metric,o.cur):'-')+'</strong></div>';
              s+='<div style="display:flex;justify-content:space-between;gap:14px"><span>'+prevYear+'年</span><strong style="color:#94a3b8">'+(o.yoy!=null?trendFmtVal(metric,o.yoy):'-')+'</strong></div>';
              s+='</div>';
            });
            return s;
          }
        },
        legend: {
          top: 4, type: 'scroll', textStyle: { color:'#334155', fontSize:10 },
          itemWidth:14, itemHeight:8, itemGap:10,
          data: series.map(function(s){return s.name;}), selectedMode:true
        },
        grid: { left:68, right:62, top:44, bottom:42 },
        xAxis: { type:'category', data:xLabels, axisLabel:{show:true,color:'#1e293b',fontSize:12,fontWeight:600,interval:0}, axisTick:{alignWithLabel:true,lineStyle:{color:'rgba(15,23,42,.25)'}}, axisLine:{lineStyle:{color:'rgba(15,23,42,.25)'} } },
        yAxis: [
          { type:'value', position:'left', nameTextStyle:{fontSize:11,color:'#334155',fontWeight:600}, axisLabel:{color:'#334155',fontSize:12,formatter:trendAxisFormatter(metric)}, splitLine:{lineStyle:{type:'dashed',color:'rgba(15,23,42,.12)'} } },
          { type:'value', position:'right',
            name: labelMode === 'yoyRate' ? '同比率' : '同比值',
            show: labelMode !== 'none',
            nameTextStyle:{fontSize:10, color: labelMode === 'yoyRate' ? '#ef4444' : '#475569'},
            axisLabel:{
              color: labelMode === 'yoyRate' ? '#ef4444' : '#475569', fontSize:11,
              formatter: labelMode === 'yoyRate'
                ? function(v){ return v + '%' }
                : trendAxisFormatter(metric)
            },
            splitLine:{show:false},
            min: function(v){ return Math.floor((v.min||0)/20)*20-5; },
            max: function(v){ return Math.ceil((v.max||0)/20)*20+5; }
          }
        ],
        series: series
      }, true);
      setTimeout(function(){c.resize()},80);
    } catch(e) { console.error('[guestsrc] renderTrendChart error:', e); }
  }



  /* ---------- （兼容别名） ---------- */
  function renderCompareChart(/* 兼容旧调用签名 */) { return renderTrendChart(); }

  /* ---------- 汇总渲染 ---------- */
  function renderAll() {
    try {
      ensureDefaults();
      populateSelectors();
      renderPeriodStatus();
      renderBreadcrumb();
      const list = ymList();
      if (!list.length) {
        ['gsKpi', 'tbl-guest-main', 'tbl-guest-region'].forEach(id => { const e = document.getElementById(id); if (e) e.innerHTML = '<div class="muted" style="padding:12px">暂无数据，请在「数据管理」页上传客源结构（按年·月）</div>'; });
        ['ch-guestDim', 'ch-guestRegion'].forEach(id => { const c = chart(id); if(c) c.setOption({ title: { text: '暂无数据', left: 'center', top: 'center', textStyle: { color: '#94a3b8', fontSize: 13 } }, xAxis: { show: false }, yAxis: { show: false }, series: [] }, true); });
        const tag = document.getElementById('guestScopeTag'); if (tag) tag.textContent = '';
        return;
      }
      const aggCur = aggHotels(scopeHotels('cur'));
      const aggPrev = getPeriods('prev').length ? aggHotels(scopeHotels('prev')) : null;
      const aggYoy = getPeriods('yoy').length ? aggHotels(scopeHotels('yoy')) : null;

      // 各模块独立 try/catch，任一报错不阻断后续渲染
      try { renderKpi(aggCur, aggPrev, aggYoy); } catch(e) { console.error('[guestsrc] renderKpi error:', e); }
      try { renderChannelTable(aggCur, aggPrev, aggYoy); } catch(e) { console.error('[guestsrc] renderChannelTable error:', e); }
      try { renderRegionStructure(); } catch(e) { console.error('[guestsrc] renderRegionStructure error:', e); }

      const tAvail = aggCur.total.avail || 1;
      // 图表渲染（核心，确保一定执行）
      try { renderTrendChart(); } catch(e) { console.error('[guestsrc] renderTrendChart error:', e); }

      // 延迟 resize 确保容器尺寸已就绪
      setTimeout(function(){resizeAllCharts()}, 100);
      const tag = document.getElementById('guestScopeTag');
      if (tag) {
        const sel = getSel();
        const sm = gstate.showMom, sy = gstate.showYoy;
        let s = '本期：' + ymListLabel(sel.cur);
        if (sm && sel.prev.length) s += ' ｜ 环比 vs ' + ymListLabel(sel.prev);
        if (sy && sel.yoy.length) s += ' ｜ 同比 vs ' + ymListLabel(sel.yoy);
        tag.textContent = s;
      }
    } catch(e) {
      console.error('[guestsrc] renderAll fatal error:', e);
    }
  }

  /* ---------- 导出 ---------- */
  function exportExcel() {
    const list = ymList();
    if (!list.length) { alert('暂无可导出的数据'); return; }
    const aggCur = aggHotels(scopeHotels('cur'));
    const aggPrev = getPeriods('prev').length ? aggHotels(scopeHotels('prev')) : null;
    const aggYoy = getPeriods('yoy').length ? aggHotels(scopeHotels('yoy')) : null;
    const sel = getSel();
    // 渠道明细（双列布局：渠道+明细 + 5指标×3列）
    const tAvail = aggCur.total.avail || 0;
    const granMap = aggCur.granMap || {};
    const chHead = ['渠道', '明细'];
    VAL_COLS.forEach(function(col) {
      chHead.push(col.base);
      if (gstate.showMom) chHead.push(col.mom);
      if (gstate.showYoy) chHead.push(col.yoy);
    });
    const chRows = [];
    CHANNEL_ROWS.forEach(function(row) {
      var x = channelRowData(aggCur.groups, row, tAvail, granMap);
      var px = aggPrev ? channelRowData(aggPrev.groups, row, aggPrev.total.avail || 0, aggPrev.granMap) : null;
      var yx = aggYoy ? channelRowData(yv.groups, row, yv.total.avail || 0, yv.granMap) : null;
      var grpLabel = '', subLabel = '';
      if (row.type === 'sum' || row.type === 'clockSum') { grpLabel = ''; subLabel = row.label; }
      else if (row.type === 'single') { grpLabel = row.label; subLabel = ''; }
      else if (row.type === 'item') { grpLabel = isGrpFirst(row) ? row.grp : ''; subLabel = row.label; }
      else { grpLabel = row.label; subLabel = ''; }
      var r = [grpLabel, subLabel];
      r.push(x.occ);
      if (gstate.showMom) r.push(px ? (x.occ - px.occ) : '');
      if (gstate.showYoy) r.push(yx ? (x.occ - yx.occ) : '');
      r.push(Math.round(x.rev));
      if (gstate.showMom) r.push(px ? Math.round(x.rev - px.rev) : '');
      if (gstate.showYoy) r.push(yx ? Math.round(x.rev - yx.rev) : '');
      r.push(+(x.adr || 0).toFixed(1));
      if (gstate.showMom) r.push(px ? +(x.adr - px.adr).toFixed(1) : '');
      if (gstate.showYoy) r.push(yx ? +(x.adr - yx.adr).toFixed(1) : '');
      r.push(fmtPct(x.contr));
      if (gstate.showMom) r.push(px && px.contr != null ? +((x.contr - px.contr)*100).toFixed(2) + '%' : '');
      if (gstate.showYoy) r.push(yx && yx.contr != null ? +((x.contr - yx.contr)*100).toFixed(2) + '%' : '');
      r.push(fmtPct(x.share));
      if (gstate.showMom) r.push(px && px.share != null ? +((x.share - px.share)*100).toFixed(2) + 'pp' : '');
      if (gstate.showYoy) r.push(yx && yx.share != null ? +((x.share - yx.share)*100).toFixed(2) + 'pp' : '');
      chRows.push(r);
    });
    chRows.push(['', '合计', aggCur.total.occ, Math.round(aggCur.total.rev), +(aggCur.total.adr || 0).toFixed(1), fmtPct(aggCur.total.contr), '100%']);    // 钟点房
    const ck = aggClock(scopeHotels('cur'));
    const ckRows = GUEST_CLOCK.map(c => [c, ck.gran[c].occ, Math.round(ck.gran[c].rev), +(ck.gran[c].adr || 0).toFixed(1), fmtPct(ck.gran[c].occ / (ck.total.occ || 1))]);
    ckRows.push(['钟点房合计', ck.total.occ, Math.round(ck.total.rev), +(ck.total.adr || 0).toFixed(1), '100%']);
    // 各区域结构（应用筛选条件）
    const dimKey = 'region';
    const curHotels = scopeHotels('cur').filter(h => h.region && h.region.trim());
    const prevHotels = getPeriods('prev').length ? scopeHotels('prev').filter(h => h.region && h.region.trim()) : [];
    const curMap = aggByDim(curHotels, dimKey);
    const prevMap = prevHotels.length ? aggByDim(prevHotels, dimKey) : null;
    const rgHead = ['区域', '门店数', '出租间夜', '环比增长率'].concat(GROUP_ORDER.map(g => g + '占比'));
    const rgKeys = Object.keys(curMap).sort((a, b) => curMap[b].total.occ - curMap[a].total.occ);
    const rgRows = rgKeys.map(k => {
      var a = curMap[k], pa = prevMap ? prevMap[k] : null;
      return [k, a._n, a.total.occ, pa ? fmtPct((a.total.occ - pa.total.occ) / pa.total.occ) : ''].concat(GROUP_ORDER.map(function (g) { return fmtPct(a.groups[g].share); }));
    });
    // 门店明细（按筛选条件）
    var drillRows = [];
    var fHotels = scopeHotels('cur');
    fHotels.forEach(function (h) {
      drillRows.push([h.name || '', h.code || '', h.region || '', h.brand || '', h.occ || 0, Math.round(h.rev || 0), +(h.adr || 0).toFixed(1)]);
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([chHead, ...chRows]), '渠道结构明细');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['钟点房渠道', '出租间夜', '房费', 'ADR', '占钟点房比'], ...ckRows]), '钟点房');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([rgHead, ...rgRows]), '各区域结构');
    const dHead = ['酒店', '代码', '区域', '品牌', '出租间夜', '房费', 'ADR'];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([dHead, ...drillRows]), '门店明细');
    XLSX.writeFile(wb, `客源结构_${sel.cur.length ? ymListLabel(sel.cur) : '导出'}.xlsx`);
  }

  /* ---------- 绑定 ---------- */
  var bound = false;
  function bind() {
    if (bound) return;
    bound = true;

    // 年份下拉 → 切换年时重建月份选项
    ['cur', 'prev', 'yoy'].forEach(slot => {
      const map = SLOT_MAP[slot];
      const yrEl = document.getElementById(map.year);
      if (!yrEl) return;
      yrEl.onchange = () => onYearChange(slot);

      // 月份按钮 → 展开/收起
      const btn = document.getElementById(map.mon + 'Btn');
      if (btn) btn.onclick = (e) => { e.stopPropagation(); toggleMonth(map.mon); };

      // 月份面板 → 阻止冒泡（避免触发 document 的关闭处理）
      const dd = document.getElementById(map.mon + 'DD');
      if (dd) dd.addEventListener('click', function (e) { e.stopPropagation(); });
      // checkbox 事件在 buildMonthOptions 中直接绑定到每个 input
    });

    // 点击外部收起所有月份下拉 + 筛选下拉
    document.addEventListener('click', () => {
      Object.values(SLOT_MAP).forEach(m => {
        const d = document.getElementById(m.mon + 'DD');
        if (d) d.classList.remove('open');
      });
      ['gsFilterRegionDD', 'gsFilterBrandDD'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.remove('open');
      });
    });

    // ═══════════════ 筛选器（区域 + 品牌）绑定 ═══════════════
    buildFilterUI();

    // 对比维度开关（环比 / 同比）
    var momChk = document.getElementById('gsShowMom');
    var yoyChk = document.getElementById('gsShowYoy');
    if (momChk) momChk.addEventListener('change', function () {
      gstate.showMom = this.checked;
      try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
    });
    if (yoyChk) yoyChk.addEventListener('change', function () {
      gstate.showYoy = this.checked;
      try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
    });

    // 上期/同期原始值展示开关（默认隐藏）
    var prevRawChk = document.getElementById('gsShowPrevRaw');
    var yoyRawChk = document.getElementById('gsShowYoyRaw');
    if (prevRawChk) prevRawChk.addEventListener('change', function () {
      gstate.showPrevRaw = this.checked;
      applyAll();
    });
    if (yoyRawChk) yoyRawChk.addEventListener('change', function () {
      gstate.showYoyRaw = this.checked;
      applyAll();
    });

    // 门店搜索（防抖 300ms）
    var hotelInput = document.getElementById('gsHotelSearch');
    var _hotelTimer = null;
    if (hotelInput) hotelInput.addEventListener('input', function () {
      clearTimeout(_hotelTimer);
      _hotelTimer = setTimeout(function () {
        gstate.filters.hotel = hotelInput.value || '';
        try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
      }, 300);
    });

    // 开业年限筛选
    var ageSel = document.getElementById('gsFilterAge');
    if (ageSel) ageSel.addEventListener('change', function () {
      gstate.filters.age = ageSel.value || 'all';
      try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
    });

    document.getElementById('gsExport').onclick = exportExcel;

    // 渠道明细表：增长值/增长率切换
    var chVmChk = document.getElementById('gsChannelValMode');
    if (chVmChk) chVmChk.addEventListener('change', function () {
      gstate.channelValMode = this.checked;
      try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
    });

    // 指标筛选按钮（5个指标显隐）
    var METRIC_KEYS = ['occ','rev','adr','contr','share'];
    METRIC_KEYS.forEach(function(k) {
      var cb = document.getElementById('gsMetric_' + k);
      if (cb) cb.addEventListener('change', function () {
        gstate.showMetrics[k] = this.checked;
        try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
      });
    });

    // 月度趋势分析图：指标切换 + 渠道筛选
    var trendMetricSel = document.getElementById('gsTrendMetric');
    if (trendMetricSel) {
      trendMetricSel.addEventListener('change', function() { gstate.trendMetric = this.value; renderTrendChart(); });
      // 初始化 gstate
      gstate.trendMetric = trendMetricSel.value || 'occ';
    }
    var trendLabelSel = document.getElementById('gsTrendLabel');
    if (trendLabelSel) {
      trendLabelSel.addEventListener('change', function() { gstate.trendLabelMode = this.value; renderTrendChart(); });
      gstate.trendLabelMode = trendLabelSel.value || 'yoyRate';
    }
    // 年度筛选
    var trendYearSel = document.getElementById('gsTrendYear');
    if (trendYearSel) {
      trendYearSel.addEventListener('change', function() {
        var y = +this.value;
        gstate.trendYear = y;
        // 联动：把「本期」选择切到该年全部可用月份，使趋势图随年份下拉同步变化
        var yearEl = document.getElementById(SLOT_MAP.cur.year);
        if (yearEl) yearEl.value = String(y);
        buildMonthOptions('cur');
        var dd = document.getElementById(SLOT_MAP.cur.mon + 'DD');
        if (dd) dd.querySelectorAll('input[type=checkbox][value]').forEach(function(c){ c.checked = true; });
        multiset(SLOT_MAP.cur.mon, monthsInYear(y));
        syncSlotFromUI('cur');
        try { _needsRebuild = false; applyAll(); } finally { _needsRebuild = true; }
      });
      gstate.trendYear = +(trendYearSel.value || '2026');
    }
    GROUP_ORDER.forEach(function(g) {
      var cb = document.getElementById('gsTrendCh_' + g);
      if (cb) cb.addEventListener('change', function() { renderTrendChart(); });
    });
  }

  /* ---------- 筛选器 UI：构建区域/品牌多选下拉 ---------- */
  var FILTER_IDS = { region: 'gsFilterRegion', brand: 'gsFilterBrand' };

  // 从本期数据提取唯一区域/品牌列表
  function getFilterOptions(key) {
    const set = new Set();
    fullHotels('cur').forEach(h => {
      var v = h[key];
      if (v && v !== '未知') set.add(v);
    });
    return Array.from(set).sort(function (a, b) { return a.localeCompare(b, 'zh'); });
  }
  // 读筛选值（从 data-val）
  function filterVal(id) {
    const el = document.getElementById(id);
    if (!el) return [];
    return (el.getAttribute('data-val') || '').split(',').filter(Boolean);
  }
  // 写筛选值并刷新按钮文字
  function filterSet(id, vals) {
    const el = document.getElementById(id);
    if (!el) return;
    el.setAttribute('data-val', vals.join(','));
    const btn = document.getElementById(id + 'Btn');
    if (btn) btn.textContent = vals.length ? ('已选 ' + vals.length + ' 项') : '全部';
  }

  // 构建某筛选项的勾选面板
  function buildFilterPanel(key) {
    var fid = FILTER_IDS[key];
    var dd = document.getElementById(fid + 'DD');
    if (!dd) return;
    var options = getFilterOptions(key);
    if (!options.length) {
      dd.innerHTML = '<div style="padding:10px;color:#94a3b8;font-size:12px">无数据</div>';
      return;
    }
    var items = options.map(function (v) {
      return '<label class="gs-mopt"><input type="checkbox" value="' + v.replace(/"/g, '&quot;') + '" data-fkey="' + key + '"/> ' + v + '</label>';
    }).join('');
    dd.innerHTML =
      '<div class="gs-mopt gs-mall gs-head">' +
        '<label class="gs-all"><input type="checkbox" data-all="1" data-fkey="' + key + '"/> 全选</label>' +
        '<span class="gs-clear" data-clear="1">清空</span>' +
      '</div>' + items;
    // 绑定 checkbox（仅 change；e.target 标识触发源，用于区分全选框/单选项）
    dd.querySelectorAll('input[type=checkbox]').forEach(inp => {
      inp.addEventListener('change', function (e) { handleFilterChange(e.target); });
    });
    // 清空按钮
    dd.querySelector('[data-clear]').addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      dd.querySelectorAll('input[type=checkbox][value]').forEach(c => c.checked = false);
      var allChk = dd.querySelector('input[data-all]');
      if (allChk) allChk.checked = false;
      filterSet(FILTER_IDS[key], []);
      syncFiltersFromUI();
      try {
        _needsRebuild = false;
        applyAll();
      } finally {
        _needsRebuild = true;
      }
    });
    // ★ 初始化勾选态 + 同步 data-val（页面重入时保持筛选一致性）
    var curVals = gstate.filters[key] || [];
    dd.querySelectorAll('input[type=checkbox][value]').forEach(function (inp) {
      inp.checked = curVals.indexOf(inp.value) >= 0;
    });
    var allInit = dd.querySelector('input[data-all]');
    if (allInit) allInit.checked = options.length > 0 && curVals.length === options.length;
    filterSet(FILTER_IDS[key], curVals);
  }

  // 筛选 checkbox 变化处理（区域/品牌通用）
  function handleFilterChange(src) {
    ['region', 'brand'].forEach(key => {
      var dd = document.getElementById(FILTER_IDS[key] + 'DD');
      if (!dd) return;
      var allChk = dd.querySelector('input[data-all]');
      if (!allChk) return;
      var chks = Array.from(dd.querySelectorAll('input[type=checkbox][value]'));
      if (src === allChk) {
        // 「全选」框被操作 → 反向驱动该筛选下所有项
        chks.forEach(function (c) { c.checked = allChk.checked; });
      } else {
        // 单选项被操作 → 同步「全选」框状态（全部勾上则全选框勾上，否则取消）
        allChk.checked = chks.length > 0 && chks.every(function (c) { return c.checked; });
      }
      // ★ 关键修复：把当前勾选值持久化到 data-val，供 syncFiltersFromUI 读取
      var vals = chks.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
      filterSet(FILTER_IDS[key], vals);
    });
    syncFiltersFromUI();
    try {
      _needsRebuild = false;
      applyAll();
    } finally {
      _needsRebuild = true;
    }
  }

  // 从 UI 同步筛选状态到 gstate.filters
  function syncFiltersFromUI() {
    gstate.filters.regions = filterVal(FILTER_IDS.region);
    gstate.filters.brands = filterVal(FILTER_IDS.brand);
  }

  // 构建/刷新两个筛选项面板
  function buildFilterUI() {
    ['region', 'brand'].forEach(buildFilterPanel);
    // 按钮展开/收起
    ['gsFilterRegion', 'gsFilterBrand'].forEach(function (fid) {
      var btn = document.getElementById(fid + 'Btn');
      if (btn) btn.onclick = function (e) {
        e.stopPropagation();
        var dd = document.getElementById(fid + 'DD');
        if (!dd) return;
        var wasOpen = dd.classList.contains('open');
        // 关闭其它
        [FILTER_IDS.region, FILTER_IDS.brand].forEach(otherId => {
          if (otherId === fid) return;
          var otherDd = document.getElementById(otherId + 'DD');
          if (otherDd) otherDd.classList.remove('open');
        });
        dd.classList.toggle('open', !wasOpen);
      };
      // 面板阻止冒泡
      var dd = document.getElementById(fid + 'DD');
      if (dd) dd.addEventListener('click', function (e) { e.stopPropagation(); });
    });
    // 初始反填
    syncFiltersFromUI();
  }

  window.renderGuestSourcePage = function () {
    bind();
    // 进入页面时强制重建选择器 DOM：数据源可能在其它页（数据管理）被上传更新，
    // 必须每次进入都依据最新 byMonth 重建年份/月份下拉，否则新增的月份不出现。
    _needsRebuild = true;
    // 延迟到下一帧渲染：页面刚从 display:none 切换为可见，浏览器尚未完成 layout reflow。
    // 若同步调用 echarts.init()，容器尺寸仍为 0×0 导致图表空白；setTimeout/rAF 后浏览器已完成重排。
    requestAnimationFrame(function() { renderAll(); });
    // 二次保险：部分浏览器首帧后容器尺寸仍未稳定，再延迟一次 resize
    setTimeout(function() { resizeAllCharts(); }, 150);
  };

  // 外部穿透入口：从其它页面（如 drawer）跳转到客源页并下钻到指定单店
  window.guestDrillToHotel = function(code) {
    _drill.level = 2;
    _drill.hotelCode = String(code);
    _drill.region = null;  // 单店模式不锁定区域（允许用户自由切换）
    renderAll();
  };

  // 暴露渠道映射给模态面板（app.js openGuestDrillModal 使用）
  window._GUEST_GROUPS = GUEST_GROUPS;

  window.addEventListener('resize', () => { for (const k in charts) charts[k].resize(); });
})();
