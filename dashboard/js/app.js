/* ============ App: state UI, pages, drill, export ============ */
const PAGE_TITLES = {
  home: ['集团经营总览', '区域 · 品牌 · 酒店 三级穿透分析'],
  region: ['区域管理费分析', '各区域收取进度与月度趋势'],
  brand: ['品牌经营分析', '品牌管理费贡献与完成率矩阵'],
  hotel: ['酒店单店经营分析', '单店经营能力与四象限定位'],
  roi: ['投流ROI分析', '线上营销投入产出效率'],
  feetrack: ['管理费收取追踪', '有出租率目标门店的月度收取达标情况'],
  newold: ['新店与存量店对比', '2026年开业新店 vs 2026年前存量店'],
  datamanage: ['数据管理', '门店数据的维护、新增、删除与导出'],
  guest: ['客源结构分析', '2026 / 2025 门店渠道出租间夜与房费收入（区域 · 品牌 · 省份 · 城市）'],
  storeadv: ['门店AI分析', 'AI 外部行业洞察 + 门店经营分析：按 月/季/周几/日 颗粒度自动分析 2026 与 2025 同期，结合渠道结构与本门店年度对比给出提升建议'],
  activity: ['活动参与分析', '集团 · 战区 · 门店 三级穿透：集团/OTA/抖音/会员 活动参与率'],
  calendar: ['门店经营日历', '2026 集团 · 品牌 · 战区 · 单店 每日经营热力与预订趋势']
};

/* ---------- multiselect popups ---------- */
function buildMulti(id, popId, items, key, labelFn) {
  const pop = document.getElementById(popId);
  pop.innerHTML = items.map(v => `<label class="pop-row"><input type="checkbox" value="${v}">${labelFn ? labelFn(v) : v}</label>`).join('') +
    `<div class="pop-actions"><button data-act="all">全选</button><button data-act="clear">清空</button></div>`;
  document.getElementById(id).addEventListener('click', e => {
    e.stopPropagation();
    document.querySelectorAll('.msel-pop').forEach(p => { if (p.id !== popId) p.classList.remove('open'); });
    pop.classList.toggle('open');
  });
  pop.addEventListener('click', e => e.stopPropagation());
  pop.querySelectorAll('input').forEach(cb => cb.addEventListener('change', () => {
    state[key] = [...pop.querySelectorAll('input:checked')].map(c => c.value);
    updateMselLabel(id, state[key]);
    renderAll();
  }));
  pop.querySelectorAll('.pop-actions button').forEach(b => b.addEventListener('click', () => {
    const all = b.dataset.act === 'all';
    pop.querySelectorAll('input').forEach(cb => cb.checked = all);
    state[key] = all ? items.slice() : [];
    updateMselLabel(id, state[key]);
    renderAll();
  }));
}
function updateMselLabel(id, arr) {
  const el = document.getElementById(id).querySelector('.msel-txt');
  if (id === 'fMonth') {
    const ym = getYearMonths(state.year);
    const span = ym.length ? ((ym[0] % 100) + '-' + (ym[ym.length - 1] % 100) + '月') : '全年';
    const mlbl = v => monthLabel(+v);
    el.textContent = (!Array.isArray(arr) || arr.length === 0) ? ('全年(' + span + ')') :
      (arr.length <= 2 ? arr.map(mlbl).join('、') : ('已选' + arr.length + '个月'));
  } else {
    el.textContent = arr.length === 0 ? '全部' : (arr.length <= 2 ? arr.join('、') : `已选 ${arr.length} 项`);
  }
}
document.addEventListener('click', () => document.querySelectorAll('.msel-pop').forEach(p => p.classList.remove('open')));

/* ---------- KPI cards ---------- */
function renderKPI() {
  const hs = filteredHotels();
  const g = groupAgg(hs);
  const sums = monthlyActualSums(hs);
  const allTgt = monthlyTargetSums(hs);
  const mList = ALL_MONTHS;
  const ms = scopeMonths();
  // 经营首页核心指标改用「门店经营日历」数据源（总营收/综合OCC/过夜OCC/综合ADR/综合RevPAR），管理费链路不变
  const cal = calendarAgg(hs, ms);
  const useCal = !!(cal && cal.nDays > 0);
  const calTag = useCal ? ('经营日历 · 截至' + (cal.dateEnd || '最新')) : '';
  const isMonth = ms.length > 0 && ms.length < mList.length;
  const scopeName = isMonth ? (ms.length === 1 ? monthLabel(ms[0]) : '已选' + ms.length + '个月') : '全年';
  // 年度目标：仅统计当前所选年份的全年月份（避免跨年混算）
  const yearMonths = getYearMonths(state.year);
  const annualTgt = yearMonths.reduce((s, m) => s + (allTgt[m] || 0), 0);
  // 环比：对比所选最末月份与其在 ALL_MONTHS 中的上一月份（跨年安全，如 202601 vs 202512）
  const lastSel = ms.length ? ms[ms.length - 1] : null;
  const pos = lastSel != null ? mList.indexOf(lastSel) : -1;
  const lastM = lastSel != null ? (sums[lastSel] || 0) : 0;
  const prevM = pos > 0 ? (sums[mList[pos - 1]] || 0) : 0;
  const mom = prevM > 0 ? (lastM - prevM) / prevM : null;
  // 集团总营收"累计"：所选月份范围内营收合计（多年度下不再做跨年 YTD，避免错位）
  let cumRev = 0;
  for (const m of ms) cumRev += hs.reduce((a, h) => a + (h.monthly.find(x => x.m === m)?.rev || 0), 0);

  const momHtml = mom == null ? '—' : `<span class="${mom >= 0 ? 'up' : 'down'}">${mom >= 0 ? '▲' : '▼'} ${pct(Math.abs(mom))}</span>`;
  const cards = [
    { name: '管理费目标', ico: '◎', main: fmtMoney(g.target), unit: '',
      sub: isMonth
        ? `<span>${scopeName}目标 <b>${fmtMoney(g.target)}</b></span><span>年度 <b>${fmtMoney(annualTgt)}</b></span>`
        : `<span>年度 <b>${fmtMoney(annualTgt)}</b></span><span>月均 <b>${fmtMoney(annualTgt / ms.length)}</b></span>`, bar: 100 },
    { name: '管理费实际达成', ico: '¥', main: fmtMoney(g.actual),
      sub: `<span>${isMonth ? scopeName + '已收' : '累计已收'} <b>${fmtMoney(g.actual)}</b></span><span>环比 ${momHtml}</span>`, bar: g.rate ? Math.min(g.rate, 1) * 100 : 0 },
    { name: '管理费完成率', ico: '✓', main: pct(g.rate),
      sub: `<span>实际/目标</span><span class="${g.rate >= 1 ? 'up' : 'down'}">${g.rate >= 1 ? '达标' : '缺口 ' + pct(1 - g.rate)}</span>`, bar: g.rate ? Math.min(g.rate, 1) * 100 : 0 },
    { name: '集团总营收', ico: '∑', main: fmtMoney(useCal ? cal.rev : g.rev),
      sub: useCal
        ? `<span>经营日历合计 <b>${fmtMoney(cal.rev)}</b></span><span>${calTag}</span>`
        : `<span>${isMonth ? scopeName + '营收' : '累计'} <b>${fmtMoney(g.rev)}</b></span><span>${isMonth ? '累计 <b>' + fmtMoney(cumRev) + '</b>' : '月均 <b>' + fmtMoney(g.rev / ms.length) + '</b>'}</span>`, bar: 100 },
    { name: '综合出租率 OCC', ico: '%', main: pct(useCal ? cal.occ : g.occ),
      sub: useCal
        ? `<span>房量加权</span><span>${cal.nStores}店 · ${calTag}</span>`
        : `<span>集团加权平均</span><span>${scopeName} · ${hs.length}店</span>`, bar: (useCal ? cal.occ : g.occ || 0) * 100 },
    { name: '过夜出租率', ico: '%', main: useCal ? pct(cal.stayOcc) : '—',
      sub: useCal
        ? `<span>过夜口径</span><span>${calTag}</span>`
        : `<span>经营日历无数据</span>`, bar: useCal ? (cal.stayOcc || 0) * 100 : 0 },
    { name: '综合 ADR', ico: '¥', main: fmtMoney(useCal ? cal.adr : g.adr, 1),
      sub: useCal
        ? `<span>平均房价</span><span>${calTag}</span>`
        : `<span>平均房价</span><span>加权</span>`, bar: 80 },
    { name: '综合 RevPAR', ico: '¥', main: useCal ? fmtMoney(cal.revpar, 1) : '—',
      sub: useCal
        ? `<span>房量加权</span><span>${calTag}</span>`
        : `<span>经营日历无数据</span>`, bar: useCal ? Math.min((cal.revpar || 0) / 400 * 100, 100) : 0 }
  ];
  document.getElementById('kpiRow').innerHTML = cards.map(c => `
    <div class="kpi">
      <div class="k-top"><div class="k-name">${c.name}</div><div class="k-ico">${c.ico}</div></div>
      <div class="k-main">${c.main}</div>
      <div class="k-sub">${c.sub}</div>
      <div class="k-bar"><i style="width:${Math.max(2, c.bar)}%"></i></div>
    </div>`).join('');
}

/* ---------- table builder ---------- */
function tableHTML(headers, rows, rowClick, sortKey, sortDir) {
  const arrow = k => sortKey === k ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '';
  const th = headers.map(h => `<th class="${sortKey ? (h.numeric ? 'sortable num' : 'sortable') : ''}" data-k="${h.key}">${h.label}${arrow(h.key)}</th>`).join('');
  const tb = rows.map((r, i) => `<tr data-i="${i}"${rowClick ? ' style="cursor:pointer"' : ''}>${headers.map(h => `<td>${r[h.key]}</td>`).join('')}</tr>`).join('');
  return `<table class="dt${sortKey ? ' sortable' : ''}"><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`;
}

/* ---------- region table ---------- */
function regionRows(hs) {
  return aggBy(hs, 'region').map(r => {
    const collected = hs.filter(h => h.region === r.key && aggHotel(h).actual > 0).length;
    return { key: r.key, count: r.count, target: r.target, actual: r.actual, rate: r.rate,
      collected, collectRate: r.count ? collected / r.count : 0 };
  }).sort((a, b) => b.rate - a.rate);
}
function renderRegionTable(elId, drill) {
  const hs = filteredHotels();
  const raw = regionRows(hs);
  // 排序
  const k = regionSort.key, d = regionSort.dir;
  const sorted = raw.slice().sort((a, b) => {
    switch (k) {
      case '区域': return d * a.key.localeCompare(b.key, 'zh-CN');
      case '管理费目标': return d * ((a.target || 0) - (b.target || 0));
      case '管理费达成': return d * ((a.actual || 0) - (b.actual || 0));
      case '完成率': return d * ((a.rate || 0) - (b.rate || 0));
      case '酒店数量': return d * ((a.count || 0) - (b.count || 0));
      case '已收酒店': return d * ((a.collected || 0) - (b.collected || 0));
      case '收取率': return d * ((a.collectRate || 0) - (b.collectRate || 0));
      default: return d * ((a.rate || 0) - (b.rate || 0));
    }
  });
  const arrow = kk => regionSort.key === kk ? (regionSort.dir === 1 ? ' ▲' : ' ▼') : '';
  const headers = [
    { key: '区域', label: '区域' + arrow('区域') },
    { key: '管理费目标', label: '管理费目标' + arrow('管理费目标') },
    { key: '管理费达成', label: '管理费达成' + arrow('管理费达成') },
    { key: '完成率', label: '完成率' + arrow('完成率') },
    { key: '酒店数量', label: '酒店数量' + arrow('酒店数量') },
    { key: '已收酒店', label: '已收酒店' + arrow('已收酒店') },
    { key: '收取率', label: '收取率' + arrow('收取率') }
  ];
  const rows = sorted.map(r => ({
    key: r.key, 区域: r.key, 管理费目标: fmtMoney(r.target), 管理费达成: fmtMoney(r.actual),
    完成率: ratePill(r.rate), 酒店数量: r.count, 已收酒店: r.collected, 收取率: pct(r.collectRate)
  }));
  document.getElementById(elId).innerHTML = tableHTML(headers, rows);
  if (drill) document.getElementById(elId).querySelectorAll('tbody tr').forEach(tr => {
    tr.addEventListener('click', () => drillToRegion(rows[+tr.dataset.i].key));
  });
  // 排序点击
  document.getElementById(elId).querySelectorAll('th[data-k]').forEach(th => {
    th.style.cursor = 'pointer';
    th.addEventListener('click', () => {
      const kk = th.dataset.k;
      if (regionSort.key === kk) { regionSort.dir *= -1; }
      else { regionSort.key = kk; regionSort.dir = -1; }  // 默认降序
      renderRegionTable(elId, drill);
    });
  });
}

/* ---------- brand table ---------- */
function brandRows(hs) {
  return aggBy(hs, 'brand').map(r => ({ key: r.key, count: r.count, target: r.target, actual: r.actual, rate: r.rate, per: r.count ? r.actual / r.count : 0 }))
    .sort((a, b) => b.actual - a.actual);
}
function renderBrandTable(elId, drill) {
  const hs = filteredHotels();
  const rows = brandRows(hs).map(r => ({
    key: r.key, 品牌: r.key, 酒店数量: r.count, 管理费目标: fmtMoney(r.target),
    管理费达成: fmtMoney(r.actual), 完成率: ratePill(r.rate), 平均单店贡献: fmtMoney(r.per)
  }));
  document.getElementById(elId).innerHTML = tableHTML(
    [{ key: '品牌', label: '品牌' }, { key: '酒店数量', label: '酒店数量' }, { key: '管理费目标', label: '管理费目标' },
     { key: '管理费达成', label: '管理费达成' }, { key: '完成率', label: '完成率' }, { key: '平均单店贡献', label: '平均单店贡献' }],
    rows);
  if (drill) document.getElementById(elId).querySelectorAll('tbody tr').forEach(tr => {
    tr.addEventListener('click', () => drillToBrand(rows[+tr.dataset.i].key));
  });
}

/* ---------- hotel table ---------- */
function hotelRows(hs) {
  return hs.map(h => { const a = aggHotel(h); return { h, a }; });
}
const HOTEL_SORTS = [
  { key: 'rev', label: '收入TOP' }, { key: 'occ', label: 'OCC TOP' }, { key: 'adr', label: 'ADR TOP' },
  { key: 'revpar', label: 'RevPAR TOP' }, { key: 'rate', label: '完成率TOP' }, { key: 'actual', label: '管理费TOP' }
];
function renderHotelTable() {
  const hs = filteredHotels();
  let rows = hotelRows(hs);
  rows.sort((x, y) => {
    const a = x.a[state.sortKey], b = y.a[state.sortKey];
    if (a == null) return 1; if (b == null) return -1;
    return state.sortDir === 'desc' ? b - a : a - b;
  });
  const data = rows.map(o => ({
    h: o.h, 酒店: o.h.name, 区域: o.h.region, 品牌: o.h.brand, 房量: o.h.rooms ?? '—',
    管理费目标: fmtMoney(o.a.target), 管理费达成: fmtMoney(o.a.actual), 完成率: ratePill(o.a.rate), 总收入: fmtMoney(o.a.rev),
    OCC: pct(o.a.occ), ADR: fmtMoney(o.a.adr, 1), RevPAR: o.a.revpar == null ? '—' : fmtMoney(o.a.revpar, 1)
  }));
  document.getElementById('tbl-hotel').innerHTML = tableHTML(
    [{ key: '酒店', label: '酒店' }, { key: '区域', label: '区域' }, { key: '品牌', label: '品牌' }, { key: '房量', label: '房量' },
     { key: '管理费目标', label: '管理费目标' }, { key: '管理费达成', label: '管理费达成' }, { key: '完成率', label: '完成率' }, { key: '总收入', label: '总收入' },
     { key: 'OCC', label: 'OCC' }, { key: 'ADR', label: 'ADR' }, { key: 'RevPAR', label: 'RevPAR' }],
    data);
  var tbl = document.getElementById('tbl-hotel');
  if (tbl) {
    tbl.querySelectorAll('tbody tr').forEach(tr => {
      tr.addEventListener('click', () => { openDrawer(data[+tr.dataset.i].h); });
    });
  }
  // sortbar
  document.getElementById('hotelSortBar').innerHTML = HOTEL_SORTS.map(s =>
    `<span class="sb ${s.key === state.sortKey ? 'active' : ''}" data-k="${s.key}">${s.label}</span>`).join('');
  document.getElementById('hotelSortBar').querySelectorAll('.sb').forEach(sb => sb.addEventListener('click', () => {
    const k = sb.dataset.k;
    if (state.sortKey === k) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
    else { state.sortKey = k; state.sortDir = 'desc'; }
    renderHotelTable();
  }));
}

/* ---------- ROI table ---------- */
let roiSort = { key: 'ROI', dir: 'desc' };
function renderRoiTable() {
  const hs = filteredHotels();
  const headers = [
    { key: '酒店', label: '酒店' }, { key: '区域', label: '区域' }, { key: '品牌', label: '品牌' },
    { key: '投流预算', label: '投流预算', numeric: true }, { key: '实际投入', label: '实际投入', numeric: true },
    { key: '完成率', label: '完成率', numeric: true }, { key: '带来收入', label: '带来收入', numeric: true },
    { key: 'ROI', label: 'ROI', numeric: true }
  ];
  let rows = hs.map(h => ({ h, a: aggHotel(h) })).filter(o => o.a.tspend > 0)
    .map(o => ({
      h: o.h, 酒店: o.h.name, 区域: o.h.region, 品牌: o.h.brand, 投流预算: fmtMoney(o.a.tbud),
      实际投入: fmtMoney(o.a.tspend), 完成率: o.a.tcomp == null ? '—' : pct(o.a.tcomp),
      带来收入: fmtMoney(o.a.tbrought), ROI: o.a.troi == null ? '—' : o.a.troi.toFixed(2),
      _投流预算: o.a.tbud || 0, _实际投入: o.a.tspend || 0,
      _完成率: o.a.tcomp == null ? -Infinity : o.a.tcomp,
      _带来收入: o.a.tbrought || 0, _ROI: o.a.troi == null ? -Infinity : o.a.troi
    }));
  const sortVal = r => r['_' + roiSort.key] != null ? r['_' + roiSort.key] : r[roiSort.key];
  rows.sort((a, b) => {
    const av = sortVal(a), bv = sortVal(b);
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (typeof av === 'string' && typeof bv === 'string') {
      return roiSort.dir === 'desc' ? bv.localeCompare(av, 'zh-CN') : av.localeCompare(bv, 'zh-CN');
    }
    return roiSort.dir === 'desc' ? bv - av : av - bv;
  });
  const tbl = document.getElementById('tbl-roi');
  tbl.innerHTML = tableHTML(headers, rows, true, roiSort.key, roiSort.dir);
  tbl.querySelectorAll('tbody tr').forEach(tr => {
    tr.addEventListener('click', () => openDrawer(rows[+tr.dataset.i].h));
  });
  tbl.querySelectorAll('thead th[data-k]').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.k;
      if (roiSort.key === k) roiSort.dir = roiSort.dir === 'desc' ? 'asc' : 'desc';
      else { roiSort.key = k; roiSort.dir = 'desc'; }
      renderRoiTable();
    });
  });
}

/* ---------- channel 投流明细 ---------- */
// 投流页专用过滤：尊重区域/品牌/状态/搜索筛选，但不排除 rooms=null 的店（保留有投流预算的空壳店）
function roiFiltered() {
  return D.hotels.filter(h => {
    if (state.regions.length && !state.regions.includes(h.region)) return false;
    if (state.brands.length && !state.brands.includes(h.brand)) return false;
    if (state.status !== 'all' && h.status !== state.status) return false;
    if (state.search) {
      const s = state.search.toLowerCase();
      if (!(h.name.toLowerCase().includes(s) || h.id.toLowerCase().includes(s))) return false;
    }
    // 不排除 rooms=null（保留有投流预算的空壳店），其余同 passFilter
    return true;
  });
}
function renderChannelSection() {
  const hs = roiFiltered();
  const rows = channelAgg(hs);
  chartChannelBudget('ch-channelBudget', rows);
  chartChannelRoi('ch-channelRoi', rows);
  // 投入占比分母 = 原子渠道合计（不含 OTA 派生汇总行），避免 OTA 重复计入
  const sumSpend = rows.filter(r => r.channel !== 'OTA').reduce((s, r) => s + r.spend, 0);
  const data = rows.map(r => ({
    渠道: r.channel === 'OTA' ? 'OTA（合计）' : r.channel,
    投流预算: fmtMoney(r.budget), 实际投入: fmtMoney(r.spend),
    完成率: r.comp == null ? '—' : pct(r.comp), 带来收入: fmtMoney(r.output),
    ROI: r.roi == null ? '—' : r.roi.toFixed(2), 投入占比: r.channel === 'OTA' ? '—' : (sumSpend > 0 ? pct(r.spend / sumSpend) : '—')
  }));
  document.getElementById('tbl-channel').innerHTML = tableHTML(
    [{ key: '渠道', label: '渠道' }, { key: '投流预算', label: '投流预算' }, { key: '实际投入', label: '实际投入' },
     { key: '完成率', label: '完成率' }, { key: '带来收入', label: '带来收入' }, { key: 'ROI', label: 'ROI' }, { key: '投入占比', label: '投入占比' }],
    data);
}

/* ---------- hotel mini stats (hotel page) ---------- */
function renderHotelMini() {
  const hs = filteredHotels();
  const g = groupAgg(hs);
  const cells = [
    ['筛选酒店数', hs.length + ' 家'], ['管理费达成', fmtMoney(g.actual)],
    ['平均完成率', pct(g.rate)], ['总收入', fmtMoney(g.rev)],
    ['平均OCC', pct(g.occ)], ['平均ADR', fmtMoney(g.adr, 1)],
    ['投流投入', fmtMoney(g.tspend)], ['投流ROI', g.troi ? g.troi.toFixed(2) : '—']
  ];
  document.getElementById('hotelMini').innerHTML = cells.map(c => `<div class="mini-stat"><div class="ms-l">${c[0]}</div><div class="ms-v">${c[1]}</div></div>`).join('');
  document.getElementById('hotelScopeTag').textContent = `共 ${hs.length} 家`;
}

/* ---------- drill ---------- */
function drillToRegion(r) {
  state.regions = [r]; state.brands = []; state.search = '';
  syncFilterUI();
  gotoPage('hotel');
}
function drillToBrand(b) {
  state.brands = [b]; state.regions = []; state.search = '';
  syncFilterUI();
  gotoPage('hotel');
}
function updateDrillPath() {
  const parts = ['集团'];
  if (state.regions.length) parts.push('区域: ' + state.regions.join('/'));
  if (state.brands.length) parts.push('品牌: ' + state.brands.join('/'));
  if (state.search) parts.push('搜索: ' + state.search);
  document.getElementById('drillPath').textContent = parts.join('  ›  ');
}

/* ---------- pages ---------- */
const SUB_PAGES = ['region', 'brand', 'newold', 'hotel'];   // 集团经营首页下拉中的子页面
function gotoPage(p) {
  // 数据管理页需口令保护（本次会话仅验证一次）
  if (p === 'datamanage' && !window.__dmUnlocked) {
    var pwd = window.prompt('请输入数据管理口令：');
    if (pwd === null) return;            // 取消，不跳转
    if (pwd !== 'Jjy') { alert('口令错误，无法进入数据管理页'); return; }
    window.__dmUnlocked = true;
  }
  state.page = p;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === p));
  // 父组（集团经营首页）高亮 / 展开联动
  const grp = document.querySelector('.nav-group');
  const underHome = p === 'home' || SUB_PAGES.includes(p);
  grp.classList.toggle('active-parent', underHome);
  if (SUB_PAGES.includes(p)) grp.classList.add('open');          // 进入子页时保持展开，便于定位
  if (p !== 'home' && !SUB_PAGES.includes(p)) { grp.classList.remove('open'); grp.classList.remove('active-parent'); }
  document.querySelectorAll('.page').forEach(s => s.classList.add('hidden'));
  document.getElementById('page-' + p).classList.remove('hidden');
  document.getElementById('pageTitle').textContent = PAGE_TITLES[p][0];
  document.getElementById('pageSub').textContent = PAGE_TITLES[p][1];
  document.body.classList.toggle('hide-kpi', p !== 'home');
  document.body.classList.toggle('hide-filters', p === 'guest' || p === 'datamanage' || p === 'activity' || p === 'calendar');
  // 进入活动页时重置下钻到集团层级
  if (p === 'activity' && window.resetActivityDrill) window.resetActivityDrill();
  // 进入经营日历页时渲染（容器显示后才能正确量算图表尺寸）
  if (p === 'calendar' && window.renderCalendar) window.renderCalendar();
  if (state.page === 'home') renderKPI();
  renderPage();
  updateDrillPath();
}
function renderPage() {
  const hs = filteredHotels();
  if (state.page === 'home') {
    chartRegionRank('ch-regionRank', regionRows(hs));
    chartMonthDual('ch-monthTrend', hs);
      const tt = document.getElementById('trendTag');
    if (tt) {
      const ms = scopeMonths();
      const years = new Set(ALL_MONTHS.map(m => Math.floor(m / 100)));
      const span = years.size > 1 ? (monthLabel(ALL_MONTHS[0]) + ' ~ ' + monthLabel(ALL_MONTHS[ALL_MONTHS.length - 1])) : ((ALL_MONTHS[0] % 100) + '-' + (ALL_MONTHS[ALL_MONTHS.length - 1] % 100) + '月');
      tt.textContent = (!Array.isArray(state.month) || state.month.length === 0) ? ('全线(' + span + ')') :
        (state.month.length === 1 ? (monthLabel(+state.month[0])) : ('已选' + state.month.length + '个月')) + ' · 全年趋势';
    }
    chartBrandTop('ch-brandTop', brandRows(hs), 10);
    chartQuad('ch-quad', hs);
    renderRegionTable('tbl-regionHome', true);
  } else if (state.page === 'region') {
    chartRegionRank('ch-regionRank2', regionRows(hs));
    chartRegionTrend('ch-regionTrend', hs, document.getElementById('regionTrendSel').value || 'all');
    renderRegionTable('tbl-region', true);
  } else if (state.page === 'brand') {
    chartBrandTop('ch-brandTop2', brandRows(hs), 10);
    chartBrandMatrix('ch-brandMatrix', brandRows(hs));
    renderBrandTable('tbl-brand', true);
  } else if (state.page === 'hotel') {
    chartQuad('ch-quad2', hs);
    renderHotelMini();
    renderHotelTable();
  } else if (state.page === 'roi') {
    // 投流预算表：使用 roiFiltered（尊重区域/品牌等筛选，保留 rooms=null 有投流预算的店）
    const roiHs = roiFiltered();
    chartRoiBudget('ch-roiBudget', regionRows(roiHs).map(r => ({ ...r, ...aggHotelOf(roiHs, 'region', r.key) })), '区域');
    chartRoiTop('ch-roiTop', hs);
    chartRoiMatrix('ch-roiMatrix', hs);
    chartRoiDist('ch-roiDist', hs);
    renderChannelSection();
    renderRoiTable();
    // 投流预算图数据标签开关
    var lblCb = document.getElementById('roiBudLabel');
    if (lblCb && !lblCb._bound) {
      lblCb._bound = true;
      lblCb.addEventListener('change', function () {
        window._roiBudShowLabel = this.checked;
        const rHs = roiFiltered();
        chartRoiBudget('ch-roiBudget', regionRows(rHs).map(r => ({ ...r, ...aggHotelOf(rHs, 'region', r.key) })), '区域');
      });
    }
  } else if (state.page === 'feetrack') {
    renderFeeTrackPage();
  } else if (state.page === 'newold') {
    renderNewOldPage();
  } else if (state.page === 'datamanage') {
    renderDataManagePage();
  } else if (state.page === 'guest') {
    const gsel = document.getElementById('gsGranularity');
    const isAdhoc = gsel && gsel.value === 'adhoc';
    const monthlyEl = document.getElementById('pMonthlyGuest');
    const adhocEl = document.getElementById('pAdhoc');
    if (monthlyEl) monthlyEl.classList.toggle('hidden', !!isAdhoc);
    if (adhocEl) adhocEl.classList.toggle('hidden', !isAdhoc);
    if (isAdhoc) { if (window.initAdhoc) window.initAdhoc(); requestAnimationFrame(function () { if (window.initAdhoc) window.initAdhoc(); }); }
    else { if (window.renderGuestAnalysisPage) window.renderGuestAnalysisPage(); }
  } else if (state.page === 'storeadv') {
    if (window.renderStoreAdv) window.renderStoreAdv();
  } else if (state.page === 'activity') {
    if (window.renderActivityPage) window.renderActivityPage();
  }
  resizeCharts();
}
function aggHotelOf(hs, dim, key) {
  const sub = hs.filter(h => h[dim] === key);
  const a = groupAgg(sub);
  // a.tcomp 已由 groupAgg 按 tcompSpend(全量)/tbud(排除新店预算) 半口径计算，直接使用
  return { tbud: a.tbud, tspend: a.tspend, tbrought: a.tbrought, troi: a.troi, tcompSpend: a.tcompSpend || 0, tcomp: a.tcomp };
}

/* ---------- drawer (hotel detail) ---------- */
// 抽屉当前查看的门店引用（年份切换时复用）
var _drawerHotel = null;

function openDrawer(h) {
  _drawerHotel = h;
  // 年份选择器：默认2026，恢复上次选择
  var sel = document.getElementById('drawerYearSel');
  var lastYr = sel.getAttribute('data-last') || '2026';
  sel.value = (h.monthly.some(function(m){return m.m>=202501&&m.m<=202512;}) && lastYr==='2025') ? '2025' : '2026';
  sel.setAttribute('data-last', sel.value);
  renderDrawerContent(h, +sel.value);
  // 绑定年份切换
  sel.onchange = function() {
    sel.setAttribute('data-last', this.value);
    if (_drawerHotel) renderDrawerContent(_drawerHotel, +this.value);
  };
  document.getElementById('drawer').classList.add('open');
  document.getElementById('drawerMask').classList.add('open');
}

function renderDrawerContent(h, year) {
  const a = aggHotelByYear(h, year);
  document.getElementById('drawerTitle').textContent = h.name;
  document.getElementById('drawerSub').textContent = `${h.region} · ${h.brand} · ${h.id} · ${h.status}`;
  // 按年份过滤月度数据
  const ymStart = year * 100 + 1;
  const ymEnd = year * 100 + 12;
  const yrMonthly = h.monthly.filter(mm => mm.m >= ymStart && mm.m <= ymEnd);
  const mRows = yrMonthly.map(mm => {
    const hasOp = mm.op && (mm.op.occ != null || mm.op.adr != null || mm.op.totalRev != null || mm.op.revpar != null);
    // 「实」标签仅标注当年及以后的上传实测数据（2025为导入历史数据，不标）
    const isUploaded = hasOp && mm.m >= 202601;
    const occV = safeOcc(hasOp ? mm.op.occ : mm.occ);
    const adrV = hasOp ? mm.op.adr : mm.adr;
    const revparV = hasOp ? mm.op.revpar : mm.revpar;
    const revV = hasOp ? mm.op.totalRev : mm.rev;
    const tag = isUploaded ? ' <span class="op-tag">实</span>' : '';
    return `<tr><td>${monthLabel(mm.m)}${tag}</td><td>${fmtMoney(mm.target)}</td><td>${fmtMoney(mm.actual)}</td>
    <td>${ratePill(mm.target ? mm.actual / mm.target : null)}</td><td>${fmtMoney(revV)}</td>
    <td>${pct(occV)}</td><td>${fmtMoney(adrV,1)}</td><td>${revparV==null?'—':fmtMoney(revparV,1)}</td>
    <td>${fmtMoney(mm.tspend)}</td><td>${mm.tcomp==null?'—':pct(mm.tcomp)}</td><td>${mm.troi==null?'—':mm.troi.toFixed(2)}</td></tr>`;
  }).join('');

  // 所选月份综合各渠道 ROI 汇总：按渠道汇总所选月份的预算/投入/产出/ROI
  const chAgg = {};  // { channel: { budget, spend, output } }
  yrMonthly.forEach(mm => {
    if (!mm.tchannels || !Object.keys(mm.tchannels).length) return;
    const tc = mm.tchannels;
    Object.entries(tc).forEach(([ch, c]) => {
      const e = chAgg[ch] = chAgg[ch] || { budget: 0, spend: 0, output: 0 };
      e.budget += c.budget || 0; e.spend += c.spend || 0; e.output += c.output || 0;
    });
  });
  // OTA 合计 = 全部原子渠道的投流合计
  let oB=0, oS=0, oO=0;
  Object.keys(chAgg).forEach(ch => { oB += chAgg[ch].budget; oS += chAgg[ch].spend; oO += chAgg[ch].output; });
  if(oB||oS||oO){ chAgg['OTA（合计）']={budget:oB,spend:oS,output:oO,_ota:true}; }
  const orderedCh = Object.entries(chAgg).sort((a,b)=>(b[1].spend||0)-(a[1].spend||0));
  const roiPanelRows = orderedCh.map(([ch, c]) => {
    const roi = c.spend > 0 ? (c.output / c.spend) : null;
    const comp = c.budget > 0 ? pct(c.spend / c.budget) : '—';
    return `<tr>
      <td style="font-weight:${c._ota?'700':'400'};color:${c._ota?'#fbbf24':'inherit'}">${ch}</td>
      <td>${fmtMoney(c.budget)}</td><td>${fmtMoney(c.spend)}</td>
      <td>${comp}</td><td>${fmtMoney(c.output)}</td>
      <td class="${roi!=null&&roi>=5?'ok':roi!=null&&roi>=3?'warn':roi!=null?'bad':''}">${roi!=null?roi.toFixed(2):'—'}</td>
    </tr>`;
  }).join('');
  const opPanel = orderedCh.length ? `<div class="dcard"><h4>所选月份综合 · 各渠道 ROI</h4>
    <div class="table-wrap"><table class="dt"><thead><tr>
      <th>渠道</th><th>投入预算</th><th>实际投入</th><th>完成率</th><th>投入产出(GMV)</th><th>ROI</th>
    </tr></thead><tbody>${roiPanelRows}</tbody></table></div></div>` : '';

  // Build monthly channel detail HTML (OTA derived as sum of 5 sub-channels)
  const chHTML = yrMonthly.map(mm => {
    if (!mm.tchannels || !Object.keys(mm.tchannels).length) return '';
    const tc = mm.tchannels;
    // derived OTA rollup for this month
    let oB=0, oS=0, oO=0;
    Object.entries(tc).forEach(([ch, c]) => { oB += c.budget||0; oS += c.spend||0; oO += c.output||0; });
    const ordered = (oB||oS||oO ? [['OTA（合计）', {budget:oB, spend:oS, output:oO, _ota:true}]] : [])
      .concat(Object.entries(tc).sort((a,b)=>(b[1].spend||0)-(a[1].spend||0)).map(([ch,c])=>[ch,c]));
    const chRows = ordered.map(([ch, c]) => {
      const roi = c.spend > 0 ? (c.output / c.spend) : null;
      const chColor = c._ota ? '#b45309' : '#0284c7';
      return `<tr>
        <td style="color:${chColor};font-weight:${c._ota?'700':'400'}">${ch}</td>
        <td>${fmtMoney(c.budget)}</td>
        <td>${fmtMoney(c.spend)}</td>
        <td>${c.budget > 0 ? pct(c.spend / c.budget) : '—'}</td>
        <td>${fmtMoney(c.output)}</td>
        <td>${roi != null ? roi.toFixed(2) : '—'}</td>
      </tr>`;
    }).join('');
    if (!chRows) return '';
    return `<div class="drawer-month-ch"><div class="drawer-mch-title">${monthLabel(mm.m)} 渠道明细</div>
      <table class="dt"><thead><tr>
        <th>渠道</th><th>投入预算</th><th>实际投入</th><th>完成率</th><th>投入产出(GMV)</th><th>ROI</th>
      </tr></thead><tbody>${chRows}</tbody></table></div>`;
  }).filter(Boolean).join('');

  document.getElementById('drawerBody').innerHTML = `
    <div class="dcard"><h4>基础信息</h4><div class="dgrid">
      <div class="dcell"><div class="l">房量</div><div class="v">${h.rooms ?? '—'}</div></div>
      <div class="dcell"><div class="l">开业日期</div><div class="v">${h.open ?? '—'}</div></div>
      <div class="dcell"><div class="l">经营年份</div><div class="v">${h.year ?? '—'}</div></div>
      <div class="dcell"><div class="l">经营状态</div><div class="v">${h.status}</div></div>
      <div class="dcell" style="grid-column:1/-1;text-align:right;padding-top:4px;display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
        ${chHTML ? `<button class="btn-drill-guest" id="btnDrillToui" title="查看该酒店各月渠道投流明细">月度投流明细 →</button>` : ''}
        <button class="btn-drill-guest" data-actcode="${h.id || h.code}" data-actname="${h.name}" id="btnDrillAct" title="查看该门店活动参与率">活动参与率 →</button>
        <button class="btn-drill-guest" data-hcode="${h.id || h.code}" id="btnDrillGuest" title="查看该酒店各月客源渠道明细">客源结构分析 →</button>
        <button class="btn-drill-guest" id="btnStoreCal" title="查看该门店经营日历">经营日历 →</button>
      </div>
    </div></div>
    <div class="dcard"><h4>管理费 & 经营</h4>
      <div class="drow">
        <div class="dcell"><div class="l">管理费目标</div><div class="v">${fmtMoney(a.target)}</div></div>
        <div class="dcell"><div class="l">管理费达成</div><div class="v">${fmtMoney(a.actual)}</div></div>
        <div class="dcell"><div class="l">完成率</div><div class="v">${pct(a.rate)}</div></div>
        <div class="dcell"><div class="l">收取月份</div><div class="v">${yrMonthly.filter(mm=>mm.actual>0).length}/${yrMonthly.length}</div></div>
      </div>
      <div class="drow">
        <div class="dcell"><div class="l">总收入</div><div class="v">${fmtMoney(a.rev)}</div></div>
        <div class="dcell"><div class="l">OCC</div><div class="v">${pct(a.occ)}</div></div>
        <div class="dcell"><div class="l">ADR</div><div class="v">${fmtMoney(a.adr,1)}</div></div>
        <div class="dcell"><div class="l">RevPAR</div><div class="v">${a.revpar==null?'—':fmtMoney(a.revpar,1)}</div></div>
      </div>
      <div class="drow">
        <div class="dcell"><div class="l">投流预算</div><div class="v">${a.tbud==null?'—':fmtMoney(a.tbud)}</div></div>
        <div class="dcell"><div class="l">投流投入</div><div class="v">${a.tspend==null?'—':fmtMoney(a.tspend)}</div></div>
        <div class="dcell"><div class="l">完成率</div><div class="v">${a.tcomp==null?'—':pct(a.tcomp)}</div></div>
        <div class="dcell"><div class="l">投流ROI</div><div class="v">${a.troi==null?'—':a.troi.toFixed(2)}</div></div>
      </div>
    </div>
    <div class="dcard"><h4>月度明细</h4>
      ${_drawerYoyToggles(year, yrMonthly.length > 0 && yrMonthly[0].m >= 202601)}
      <div class="table-wrap"><table class="dt"><thead><tr>${_drawerYoyHead()}</tr></thead><tbody>${_drawerYoyBody(h, yrMonthly, year)}</tbody></table></div>
    </div>
    ${opPanel}
    <div class="dcard"><h4>月度管理费趋势（目标 vs 实际）</h4><div class="dchart" id="drawerChart"></div></div>
    <div class="dnote">${META.note}</div>`;
  // 绑定同比/同期 checkbox 切换事件
  document.querySelectorAll('.dyoy-lab input[data-yoy]').forEach(cb => {
    cb.addEventListener('change', function() {
      _drawerYoy[this.dataset.yoy] = this.checked;
      if (_drawerHotel) renderDrawerContent(_drawerHotel, +document.getElementById('drawerYearSel').value);
    });
  });
  // 同比值/同比率 单选切换
  document.querySelectorAll('input[name="drawerDiffMode"]').forEach(rb => {
    rb.addEventListener('change', function() {
      if (this.checked) _drawerYoy.diffMode = this.dataset.dm;
      if (_drawerHotel) renderDrawerContent(_drawerHotel, +document.getElementById('drawerYearSel').value);
    });
  });
  // 穿透按钮：客源结构分析 → 打开模态面板（不跳转，联动抽屉年份）
  var drillBtn = document.getElementById('btnDrillGuest');
  if (drillBtn) drillBtn.onclick = function () {
    const code = this.getAttribute('data-hcode');
    const name = h.name;
    const selYear = +document.getElementById('drawerYearSel').value;
    openGuestDrillModal(code, name, selYear);
  };
  // 投流明细 → 打开弹窗
  var touiBtn = document.getElementById('btnDrillToui');
  if (touiBtn) touiBtn.onclick = function () { openTouiDetailModal(h); };
  // 活动参与率 → 打开弹窗
  var actBtn = document.getElementById('btnDrillAct');
  if (actBtn) actBtn.onclick = function () {
    var code = this.getAttribute('data-actcode') || h.id || h.code;
    var name = this.getAttribute('data-actname') || h.name;
    openActivityDetailModal(code, name);
  };
  // 经营日历 → 打开弹窗
  var calBtn = document.getElementById('btnStoreCal');
  if (calBtn) calBtn.onclick = function () {
    var code = h.id || h.code;
    var selYear = +document.getElementById('drawerYearSel').value;
    openStoreCalendarModal(code, h.name, selYear);
  };
  // mini chart: actual vs target by month (用筛选后的 yrMonthly)
  const c = mk('drawerChart');
  if (c) {
    c.setOption({
      grid: baseGrid({ top: 30 }),
      tooltip: Object.assign({ trigger: 'axis', valueFormatter: v => fmtMoney(v) }, TOOLTIP),
      legend: { data: ['目标', '实际'], textStyle: { color: '#334155' }, top: 0 },
      xAxis: Object.assign({ type: 'category', data: yrMonthly.map(mm => monthLabel(mm.m)) }, AXIS),
      yAxis: Object.assign({ type: 'value', axisLabel: { color: '#334155', formatter: v => (v/10000).toFixed(0)+'万' } }, AXIS),
      series: [
        { name: '目标', type: 'bar', data: yrMonthly.map(mm => mm.target), itemStyle: { color: 'rgba(96,165,250,.5)', borderRadius:[4,4,0,0] }, barWidth: '32%' },
        { name: '实际', type: 'bar', data: yrMonthly.map(mm => mm.actual), itemStyle: { color: '#b45309', borderRadius:[4,4,0,0] }, barWidth: '32%' }
      ]
    });
  }
}
/* ---------- 抽屉月度明细：同比 / 同期 筛选 ---------- */
var _drawerYoy = { samePeriod: false, yoy: false, diffMode: 'value' };
// 同比表展示模式：'value'=差值(金额/pp), 'rate'=同比率(%)
var _yoyDiffMode = 'value';

// 同比表列组（全局，renderYoyRegionTable/BrandTable/HotelTable 共用）
// 每组 3 列：2026 / 2025 / 差值(含同比%在下)
var _YC_GROUPS = [
  ['管理费目标', 3, 'yc-tgt'],
  ['管理费达成', 3, 'yc-act'],
  ['总营收',     3, 'yc-rev'],
  ['OCC',        3, 'yc-occ'],
  ['ADR',        3, 'yc-adr'],
  ['RevPAR',     3, 'yc-rpar']
];
var _YC_CLASSES = [];
_YC_GROUPS.forEach(function(g){ for(var i=0;i<g[1];i++) _YC_CLASSES.push(g[2]); });

function _yoyPrevMap(h, year) {
  const py = year - 1;
  const map = {};
  (h.monthly || []).forEach(mm => {
    if (Math.floor(mm.m / 100) === py) map[mm.m % 100] = mm;
  });
  return map;
}

function _yoyFmt(v, fmt, dfmt) {
  // 同比列：{val, rate} 根据 _drawerYoy.diffMode 显示差值或百分比
  if (fmt === 'yoy') {
    if (!v || (v.val == null && v.rate == null)) return '—';
    var pos = (_drawerYoy.diffMode === 'rate') ? (v.rate != null && v.rate >= 0) : (v.val != null && v.val >= 0);
    var cls = pos ? 'yoy-up' : 'yoy-down';
    var txt;
    if (_drawerYoy.diffMode === 'rate') {
      txt = v.rate != null ? ((v.rate >= 0 ? '+' : '') + (v.rate * 100).toFixed(1) + '%') : '—';
    } else if (dfmt === 'pp') {
      txt = v.val != null ? ((v.val >= 0 ? '+' : '') + (v.val * 100).toFixed(1) + 'pp') : '—';
    } else if (dfmt === 'money1') {
      txt = v.val != null ? ((v.val >= 0 ? '+' : '') + fmtMoney(v.val, 1)) : '—';
    } else {
      txt = v.val != null ? ((v.val >= 0 ? '+' : '') + fmtMoney(v.val)) : '—';
    }
    return '<span class="' + cls + '">' + txt + '</span>';
  }
  if (v == null) return '—';
  if (fmt === 'pct') return pct(v);
  if (fmt === 'money') return fmtMoney(v);
  if (fmt === 'money1') return fmtMoney(v, 1);
  if (fmt === 'rate') return ratePill(v);
  if (fmt === 'roi') return v != null ? v.toFixed(2) : '—';
  return String(v);
}

function _yoyDiff(cur, prev) { return cur != null && prev != null ? cur - prev : null; }
function _yoyRate(cur, prev) { return cur != null && prev != null && prev !== 0 ? (cur - prev) / Math.abs(prev) : null; }

function _drawerYoyToggles(year, hasPrevYearData) {
  if (!hasPrevYearData) return '';
  const c = (k, label) => `<label class="dyoy-lab"><input type="checkbox" data-yoy="${k}" ${_drawerYoy[k] ? 'checked' : ''}>${label}</label>`;
  // 同比值/同比率 单选（仅在"展示同比"勾选时可用）
  var rmDisabled = _drawerYoy.yoy ? '' : ' disabled';
  var rmStyle = _drawerYoy.yoy ? '' : 'opacity:.4;';
  var rm = '<span class="dyoy-rm" style="margin-left:10px;' + rmStyle + '">' +
    '<label class="dyoy-lab" style="margin-right:4px"><input type="radio" name="drawerDiffMode" data-dm="value"' + (_drawerYoy.diffMode==='value'?' checked':'') + rmDisabled + '>同比值</label>' +
    '<label class="dyoy-lab"><input type="radio" name="drawerDiffMode" data-dm="rate"' + (_drawerYoy.diffMode==='rate'?' checked':'') + rmDisabled + '>同比率</label>' +
    '</span>';
  return '<div class="dyoy-bar">' + c('samePeriod', '展示同期数据') + c('yoy', '展示同比') + rm + '</div>';
}

/* 列组定义 - 按指标类别分组 */
var _DYCOL_GROUPS = [
  { key:'mgt', label:'管理费', bg:'#eff6ff', bgb:'#dbeafe',
    cols:[
      {k:'target',  lab:'26年目标', fmt:'money'},
      {k:'actual',  lab:'26年达成', fmt:'money'},
      {k:'rate',    lab:'达成率',   fmt:'rate'},
      {k:'pActual', lab:'25年达成', fmt:'money', ext:true},
      {k:'rRate',   lab:'达成同比', fmt:'yoy', dfmt:'money', ext:true}
    ]
  },
  { key:'rev', label:'总营收', bg:'#f0fdf4', bgb:'#dcfce7',
    cols:[
      {k:'rev',  lab:'26年收入', fmt:'money'},
      {k:'pRev', lab:'25年收入', fmt:'money', ext:true},
      {k:'rRev', lab:'收入同比', fmt:'yoy', dfmt:'money', ext:true}
    ]
  },
  { key:'occ', label:'OCC', bg:'#fefce8', bgb:'#fef9c3',
    cols:[
      {k:'occ',  lab:'26年OCC', fmt:'pct'},
      {k:'pOcc', lab:'25年OCC', fmt:'pct',  ext:true},
      {k:'rOcc', lab:'OCC同比', fmt:'yoy', dfmt:'pp',   ext:true}
    ]
  },
  { key:'adr', label:'ADR', bg:'#fff7ed', bgb:'#ffedd5',
    cols:[
      {k:'adr',  lab:'26年ADR', fmt:'money1'},
      {k:'pAdr', lab:'25年ADR', fmt:'money1',ext:true},
      {k:'rAdr', lab:'ADR同比', fmt:'yoy', dfmt:'money1', ext:true}
    ]
  },
  { key:'rpar', label:'RevPAR', bg:'#faf5ff', bgb:'#f3e8ff',
    cols:[
      {k:'revpar',  lab:'26年RevPAR', fmt:'money1'},
      {k:'pRevpar', lab:'25年RevPAR', fmt:'money1',ext:true},
      {k:'rRevpar', lab:'RevPAR同比', fmt:'yoy', dfmt:'money1', ext:true}
    ]
  },
  { key:'tl', label:'投流', bg:'#f0f9ff', bgb:'#e0f2fe',
    cols:[
      {k:'tBudget', lab:'预算',    fmt:'money'},
      {k:'tSpend',  lab:'实际投入', fmt:'money'},
      {k:'tComp',   lab:'完成率',  fmt:'pct'},
      {k:'tRoi',    lab:'ROI',     fmt:'roi'}
    ]
  }
];

function _drawerYoyHead() {
  var h = '<th>月份</th>';
  _DYCOL_GROUPS.forEach(function(g) {
    g.cols.forEach(function(c){
      if (c.ext && !((c.k.startsWith('p') && _drawerYoy.samePeriod) ||
                     (c.k.startsWith('r') && _drawerYoy.yoy))) return;
      var cls = c.ext ? 'dyoy-th' : '';
      if (c.fmt === 'dv' || c.fmt === 'yoy') cls += ' dv';
      if (c.fmt === 'rate') cls += ' dr';
      h += '<th class="' + cls + '" style="background:'+g.bgb+'">' + c.lab + '</th>';
    });
  });
  return '<tr>' + h + '</tr>';
}

function _drawerYoyBody(h, yrMonthly, year) {
  const pmap = _yoyPrevMap(h, year);
  return yrMonthly.map(mm => {
    const pm = pmap[mm.m % 100];
    const hasOp = mm.op && (mm.op.occ != null || mm.op.adr != null || mm.op.totalRev != null || mm.op.revpar != null);
    const isUploaded = hasOp && mm.m >= 202601;
    const occV = safeOcc(hasOp ? mm.op.occ : mm.occ);
    const adrV = hasOp ? mm.op.adr : mm.adr;
    const revparV = hasOp ? mm.op.revpar : mm.revpar;
    const revV = hasOp ? mm.op.totalRev : mm.rev;
    const tag = isUploaded ? ' <span class="op-tag">实</span>' : '';
    const pHasOp = pm && pm.op && (pm.op.occ != null || pm.op.adr != null || pm.op.totalRev != null);
    const pOcc = pHasOp ? pm.op.occ : (pm ? pm.occ : null);
    const pAdr = pHasOp ? pm.op.adr : (pm ? pm.adr : null);
    const pRevpar = pHasOp ? pm.op.revpar : (pm ? pm.revpar : null);
    const pRev = pHasOp ? pm.op.totalRev : (pm ? pm.rev : null);
    const pTarget = pm ? pm.target : null;
    const pActual = pm ? pm.actual : null;

    var vals = {
      target: mm.target, actual: mm.actual,
      rate: mm.target ? mm.actual / mm.target : null,
      rev: revV, occ: occV, adr: adrV, revpar: revparV,
      tBudget: mm.tbudget||0, tSpend: mm.tspend||0,
      tComp: mm.tcomp, tRoi: mm.troi,
      pTarget:pTarget, pActual:pActual, pRev:pRev, pOcc:pOcc, pAdr:pAdr, pRevpar:pRevpar,
      rRate:{ val:_yoyDiff(mm.actual, pActual), rate:_yoyRate(mm.actual, pActual) },
      rRev:{ val:_yoyDiff(revV, pRev), rate:_yoyRate(revV, pRev) },
      rOcc:{ val:_yoyDiff(occV, pOcc), rate:_yoyRate(occV, pOcc) },
      rAdr:{ val:_yoyDiff(adrV, pAdr), rate:_yoyRate(adrV, pAdr) },
      rRevpar:{ val:_yoyDiff(revparV, pRevpar), rate:_yoyRate(revparV, pRevpar) }
    };

    var cells = '<td style="background:#f8fafc;font-weight:600">'+monthLabel(mm.m)+tag+'</td>';
    _DYCOL_GROUPS.forEach(function(g) {
      g.cols.forEach(function(c){
        var v = vals[c.k];
        if (c.ext && !((c.k.startsWith('p') && _drawerYoy.samePeriod) ||
                       (c.k.startsWith('r') && _drawerYoy.yoy))) return;
        var cls = '';
        if (c.fmt === 'dv' || c.fmt === 'yoy') cls = ' dv';
        if (c.fmt === 'rate') cls = ' dr';
        cells += '<td class="' + cls + '" style="background:'+g.bg+'">'+_yoyFmt(v, c.fmt, c.dfmt)+'</td>';
      });
    });
    return '<tr>' + cells + '</tr>';
  }).join('');
}

function closeDrawer() {
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('drawerMask').classList.remove('open');
}
document.getElementById('drawerX').addEventListener('click', closeDrawer);
document.getElementById('drawerMask').addEventListener('click', closeDrawer);

/* ---------- 客源穿透模态面板（单店月度渠道趋势） ---------- */
var _gdChart = null;  // ECharts 实例
function openGuestDrillModal(code, name, optYear) {
  var D = window.DASHBOARD_DATA;
  var byMonth = (D.meta && D.meta.guestSource && D.meta.guestSource.byMonth) || {};
  // 按 code(或 id，主数据用 id 字段) 找酒店主数据（取 region/brand 等展示信息）
  var hotel = (D.hotels || []).find(function(h) { return h.code === code || h.id === code; }) || {};

  // 收集该店有数据的所有月份
  var allMonths = Object.keys(byMonth).map(Number).filter(function(ym) {
    var p = byMonth[String(ym)];
    return p && p.hotels && p.hotels.some(function(h) { return h.code === code; });
  }).sort(function(a,b) { return a - b; });

  if (!allMonths.length) {
    document.getElementById('gdTitle').textContent = '客源渠道趋势 — ' + name;
    document.getElementById('gdSub').textContent = '暂无客源数据';
    document.getElementById('gdBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">该门店暂无客源结构数据</div>';
    document.getElementById('gdModal').classList.add('open');
    document.getElementById('gdMask').classList.add('open');
    return;
  }

  // ── 按指定年份筛选；未指定则默认最新年度 ──
  var targetYear = optYear || Math.floor(allMonths[allMonths.length - 1] / 100);
  var months = allMonths.filter(function(ym) { return Math.floor(ym / 100) === targetYear; });
  // 若指定年无数据则回退最新年（防御）
  if (!months.length) {
    targetYear = Math.floor(allMonths[allMonths.length - 1] / 100);
    months = allMonths.filter(function(ym) { return Math.floor(ym / 100) === targetYear; });
  }
  if (!months.length) months = allMonths;

  document.getElementById('gdTitle').textContent = '客源渠道月度趋势';
  document.getElementById('gdSub').textContent = name + '（' + (hotel.region||'') + ' · ' + (hotel.brand||'') + ' · ' + code + '）' + '  · ' + targetYear + '年';

  // 聚合：每月各渠道 occ / share / rev / adr
  // 复用「客源结构分析」模块的归并口径（CH_TO_GRP / GROUP_ORDER / COLOR），确保抽屉弹窗与客源页一致
  var GA = window.GUEST_ANALYSIS || {};
  var CH_TO_GRP = GA.CH_TO_GRP || {};
  var GO = GA.GROUP_ORDER || ['OTA','抖音','商旅','会员','企业会员','散客'];
  var GC = GA.COLOR || { 'OTA':'#3b82f6', '抖音':'#a855f7', '商旅':'#06b6d4', '会员':'#22c55e', '企业会员':'#f97316', '散客':'#94a3b8' };
  function groupOf(cn) { return CH_TO_GRP[cn] || '未归类'; }

  var xData = months.map(function(m) { return Math.floor(m/100) + '年' + (m%100) + '月'; });
  // monthMap: ym → { totalOcc, totalRev, avail, groups:{g:{occ,share,rev,adr}}, gran:{}, yoy:{} }
  var monthMap = {};
  months.forEach(function(ym) {
    var p = byMonth[String(ym)];
    var hEntry = (p.hotels||[]).find(function(h){ return h.code === code; });
    if (!hEntry) { monthMap[ym] = { totalOcc:0, totalRev:0, avail:1, groups:{}, gran:{}, yoy:{} }; return; }
    var total = hEntry.occ || 0;
    var totalRev = hEntry.rev || 0;
    var avail = hEntry.avail || 1;
    var groups = {}, gran = {};
    GO.forEach(function(g) { groups[g] = { occ:0, share:0, rev:0, adr:0 }; });
    var gRaw = hEntry.gran || {};
    Object.keys(gRaw).forEach(function(cn) {
      var cv = gRaw[cn];
      var foundG = groupOf(cn);
      var tgt = (foundG && groups[foundG]) ? groups[foundG] : null;
      if (tgt) {
        tgt.occ += cv.occ||0;
        tgt.rev += cv.rev||0;
      }
      gran[cn] = { occ:cv.occ||0, rev:cv.rev||0, share:(avail>0?(cv.occ||0)/avail:0), adr:(cv.occ>0?(cv.rev||0)/cv.occ:0) };
    });
    // 计算 share & adr
    GO.forEach(function(g) {
      groups[g].share = total>0 ? groups[g].occ/total : 0;
      groups[g].adr = groups[g].occ > 0 ? groups[g].rev / groups[g].occ : 0;
    });

    // ── 同期对比 ──
    var yoyYm = ym > 10000 ? (ym - 10000) : null;  // 202606 → 2006 (invalid), need proper
    // 正确的同期：同年份减1
    var y = Math.floor(ym / 100);
    var m = ym % 100;
    var prevYm = (y - 1) * 100 + m;
    var yoyData = null;
    if (byMonth[String(prevYm)]) {
      var yp = byMonth[String(prevYm)];
      var yEntry = (yp.hotels||[]).find(function(h){ return h.code === code; });
      if (yEntry) {
        yoyData = { occ: yEntry.occ||0, rev: yEntry.rev||0 };
        var yg = {}; GO.forEach(function(g){ yg[g]={occ:0,rev:0}; });
        var yr = yEntry.gran || {};
        Object.keys(yr).forEach(function(cn){
          var cv = yr[cn];
          var g = groupOf(cn);
          if (g && yg[g]) { yg[g].occ += cv.occ||0; yg[g].rev += cv.rev||0; }
        });
        yoyData.groups = yg;
      }
    }
    monthMap[ym] = { totalOcc:total, totalRev:totalRev, avail:avail, groups:groups, gran:gran, yoy:yoyData || {} };
  });

  // ── 可选显隐状态 ──
  var showADR = false;   // 默认隐藏ADR
  var showYoy = false;   // 默认隐藏同比
  var showShare = true;  // 默认显示占比

  // 构建控制栏 HTML
  function buildControls() {
    return '<div class="gd-ctrl" style="display:flex;align-items:center;gap:16px;padding:8px 0;border-bottom:1px solid #f1f5f9;margin-bottom:10px;font-size:12px">' +
      '<label style="display:flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" id="gdShowADR" '+(showADR?'checked':'')+'> 显示ADR</label>' +
      '<label style="display:flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" id="gdShowYoy" '+(showYoy?'checked':'')+'> 显示同比</label>' +
      '<label style="display:flex;align-items:center;gap:4px;cursor:pointer"><input type="checkbox" id="gdShowShare" '+(showShare?'checked':'')+'> 显示占比</label>' +
      '</div>';
  }

  // 构建图表 option（柱状图=绝对值occ，折线图=占比%/ADR）
  function buildChartOpt() {
    // 安全取值：确保 monthMap[m] 存在且 groups 已初始化
    function safeOcc(g, m) { var info = monthMap[m]; return info && info.groups && info.groups[g] ? (info.groups[g].occ||0) : 0; }
    function safeShare(g, m) { var info = monthMap[m]; return info && info.groups && info.groups[g] ? ((info.groups[g].share||0)*100) : 0; }
    function safeADR(m) { var info = monthMap[m]; return (info && info.totalOcc > 0) ? +(info.totalRev/info.totalOcc).toFixed(0) : null; }

    var barSeries = GO.map(function(g,i) {
      return {
        name: g, type:'bar', stack:'occ',
        data: months.map(function(m){ return Math.round(safeOcc(g, m)); }),
        itemStyle: { color: GC[g] || '#94a3b8' },
        label: { show:false }
      };
    });
    var lineSeries = [];
    if (showShare) {
      lineSeries = lineSeries.concat(GO.filter(function(g){ return g!=='OTA'; }).map(function(g) {
        return {
          name: g+'占比', type:'line', yAxisIndex:1,
          data: months.map(function(m){ return +safeShare(g,m).toFixed(1); }),
          itemStyle: { color: GC[g], width:2 }, symbol:'circle', symbolSize:6,
          label: { show:true, position:'top', fontSize:10, color:GC[g], formatter:'{c}%' }
        };
      }));
    }
    if (showADR) {
      lineSeries.push({
        name: 'ADR', type:'line', yAxisIndex:2,
        data: months.map(safeADR),
        itemStyle: { color:'#ef4444', width:2.5 }, symbol:'diamond', symbolSize:7,
        label: { show:true, position:'bottom', fontSize:10, color:'#ef4444', formatter:'{c}' }
      });
    }
    // tooltip
    var tipFormatter = function(params) {
      var s='<b>'+params[0].axisValue+'</b><br/>';
      var barSum=0;
      params.forEach(function(p){
        if (p.seriesType==='bar') { s+=p.marker+' '+p.seriesName+'：'+p.value.toLocaleString()+' 间夜<br/>'; barSum+=p.value||0; }
        else if (p.seriesName.indexOf('占比')>=0) { s+='<span style="color:'+p.color+'">●</span> '+p.seriesName+'：'+p.value+'%<br/>'; }
        else if (p.seriesName==='ADR') { s+='<span style="color:'+p.color+'">◆</span> '+p.seriesName+'：¥'+p.value+'<br/>'; }
      });
      s+='<b>合计：'+barSum.toLocaleString()+" 间夜</b>";
      return s;
    };

    var legendData = GO.slice();
    if (showShare) legendData = legendData.concat(GO.filter(function(g){return g!=='OTA';}).map(function(g){return g+'占比'}));
    if (showADR) legendData.push('ADR');

    var yAxes = [
      { type:'value', name:'间夜', position:'left', axisLabel:{ fontSize:10, color:'#64748b' }, splitLine:{lineStyle:'#f1f5f9'} }
    ];
    if (showShare) {
      yAxes.push({ type:'value', name:'占比%', position:'right', min:0, max:100, axisLabel:{ fontSize:10, color:'#94a3b8', formatter:'{value}%' } });
    }
    if (showADR) {
      yAxes.push({ type:'value', name:'ADR(¥)', position:'right', offset: showShare ? 50 : 0, axisLabel:{ fontSize:10, color:'#ef4444', formatter:'¥{value}' }, splitLine:{show:false} });
    }

    return {
      tooltip: { trigger:'axis', confine:true, formatter: tipFormatter },
      legend: { data: legendData, top:0, textStyle:{fontSize:11,color:'#475569'}, itemWidth:14,itemHeight:8 },
      grid: { left:55, right: showADR&&showShare?90:(showADR||showShare?60:40), top:36, bottom:30, containLabel:false },
      xAxis: { type:'category', data:xData, axisLabel:{ fontSize:10, color:'#64748b', rotate:20 }, axisLine:{lineStyle:'#e2e8f0'} },
      yAxis: yAxes,
      series: barSeries.concat(lineSeries)
    };
  }

  // 渲染表格（动态列）
  // 各渠道浅色底（用于表格列区分），与客源结构分析页 COLOR 一致
  var GC_LIGHT = { 'OTA':'#eff6ff', '抖音':'#faf5ff', '商旅':'#ecfeff', '会员':'#f0fdf4', '企业会员':'#fff7ed', '散客':'#f8fafc' };
  var GC_HDR  = { 'OTA':'#dbeafe', '抖音':'#f3e8ff', '商旅':'#cffafe', '会员':'#dcfce7', '企业会员':'#ffedd5', '散客':'#e2e8f0' };

  function buildTable() {
    var hdrRow = '<th>月份</th><th colspan="3" style="background:#f1f5f9">合计</th>';
    var subRow = '<th style="background:#f1f5f9"></th><th style="background:#f1f5f9">(间夜)</th><th style="background:#f1f5f9">ADR</th><th style="background:#f1f5f9">OCC</th>';
    GO.forEach(function(g) {
      var hc = GC_HDR[g] || '#f8fafc';
      hdrRow += '<th colspan="'+(1 + (showShare?1:0) + (showADR?1:0) + (showYoy?1:0))+'" style="background:'+hc+'">'+g+'</th>';
      subRow += '<th style="background:'+hc+'">间夜</th>';
      if (showShare) subRow += '<th style="background:'+hc+'">占比</th>';
      if (showADR) subRow += '<th style="background:'+hc+'">ADR</th>';
      if (showYoy) subRow += '<th style="background:'+hc+'">同比</th>';
    });
    if (showYoy) { hdrRow += '<th colspan="2" style="background:#f1f5f9">同期对比</th>'; subRow += '<th style="background:#f1f5f9">合计Δ</th><th style="background:#f1f5f9">ADRΔ</th>'; }

    var tblRows = months.map(function(m) {
      var info = monthMap[m];
      var tds = '<td>'+xData[months.indexOf(m)]+'</td>';
      var totalADR = info.totalOcc > 0 ? info.totalRev / info.totalOcc : 0;
      var totalOCC = info.avail > 0 ? info.totalOcc / info.avail * 100 : 0;
      tds += '<td class="r" style="background:#f8fafc">'+info.totalOcc.toLocaleString()+'</td>';
      tds += '<td class="r" style="background:#f8fafc">'+(totalADR>0?'¥'+Math.round(totalADR):'—')+'</td>';
      tds += '<td class="r" style="background:#f8fafc">'+(totalOCC>0?totalOCC.toFixed(1)+'%':'—')+'</td>';
      GO.forEach(function(g) {
        var bg = GC_LIGHT[g] || '#fff';
        var gd = info.groups[g];
        tds += '<td class="r" style="background:'+bg+'">'+gd.occ.toLocaleString()+'</td>';
        if (showShare) tds += '<td class="r" style="background:'+bg+'">'+(gd.share*100).toFixed(1)+'%</td>';
        if (showADR) tds += '<td class="r" style="background:'+bg+'">'+(gd.adr>0?'¥'+Math.round(gd.adr):'—')+'</td>';
        if (showYoy) {
          var yg = (info.yoy||{}).groups||{};
          var yg_ = yg[g]||{occ:0};
          var delta = yg_.occ !== 0 ? ((gd.occ - yg_.occ) / Math.abs(yg_.occ) * 100) : (gd.occ > 0 ? NaN : 0);
          var dstr = isNaN(delta) ? '—' : (delta>=0?'+':'')+delta.toFixed(1)+'%';
          var dcls = !isNaN(delta) && delta<0 ? 'color:#16a34a' : (!isNaN(delta)&&delta>0?'color:#dc2626':'');
          tds += '<td class="r" style="background:'+bg+';'+dcls+'">'+dstr+'</td>';
        }
      });
      if (showYoy) {
        var yo = info.yoy||{};
        var tDelta = yo.occ !== 0 ? ((info.totalOcc - yo.occ) / Math.abs(yo.occ) * 100) : (info.totalOcc > 0 ? NaN : 0);
        var curADR = info.totalOcc > 0 ? info.totalRev / info.totalOcc : 0;
        var yoyADR = yo.occ > 0 ? (yo.rev||0) / yo.occ : 0;
        var aDelta = yoyADR > 0 ? ((curADR - yoyADR) / yoyADR * 100) : (curADR > 0 ? NaN : 0);
        var tdStr = isNaN(tDelta)?'—':(tDelta>=0?'+':'')+tDelta.toFixed(1)+'%';
        var adStr = isNaN(aDelta)?'—':(aDelta>=0?'+':'')+aDelta.toFixed(1)+'%';
        tds += '<td class="r" style="background:#f8fafc;'+(!isNaN(tDelta)&&tDelta<0?'color:#16a34a':(!isNaN(tDelta)&&tDelta>0?'color:#dc2626':''))+'">'+tdStr+'</td>';
        tds += '<td class="r" style="background:#f8fafc;'+(!isNaN(aDelta)&&aDelta<0?'color:#16a34a':(!isNaN(aDelta)&&aDelta>0?'color:#dc2626':''))+'">'+adStr+'</td>';
      }
      return '<tr>' + tds + '</tr>';
    }).join('');

    return '<table class="dt"><thead><tr>'+hdrRow+'</tr><tr class="sub">'+subRow+'</tr></thead><tbody>'+tblRows+'</tbody></table>';
  }

  // 组装完整HTML并渲染
  function render() {
    var html = buildControls() +
      '<div class="gd-chart" id="gdChart"></div>' +
      '<div class="gd-table-wrap">' + buildTable() + '</div>';

    document.getElementById('gdBody').innerHTML = html;
    document.getElementById('gdModal').classList.add('open');
    document.getElementById('gdMask').classList.add('open');

    // 绑定checkbox事件
    var cbA = document.getElementById('gdShowADR');
    var cbY = document.getElementById('gdShowYoy');
    var cbS = document.getElementById('gdShowShare');
    if (cbA) cbA.onchange = function(){ showADR=this.checked; render(); };
    if (cbY) cbY.onchange = function(){ showYoy=this.checked; render(); };
    if (cbS) cbS.onchange = function(){ showShare=this.checked; render(); };

    // 渲染图表（确保 modal 完全可见 + 用全新容器）
    requestAnimationFrame(function(){
      setTimeout(function(){
        var el = document.getElementById('gdChart');
        if (!el) return;
        // 强制设显式像素尺寸，绕过任何 flex/CSS 布局问题
        var pw = (el.parentElement && el.parentElement.clientWidth) || 800;
        el.style.cssText = 'width:' + Math.max(pw - 40, 700) + 'px;height:380px;display:block;position:relative;';
        void el.offsetHeight;

        // 先清理旧实例（用 getInstanceByDom 确保彻底清除）
        var oldInst = echarts.getInstanceByDom(el);
        if (oldInst) { try { oldInst.dispose(); } catch(e) {} }
        if (_gdChart) { try { _gdChart.dispose(); } catch(e) {} _gdChart = null; }

        try {
          _gdChart = echarts.init(el, null, { renderer: 'canvas', width: el.clientWidth, height: 380 });
          if (!_gdChart || typeof _gdChart.setOption !== 'function') {
            throw new Error('echarts.init 返回无效实例 (type=' + typeof _gdChart + ')');
          }
          var opt = buildChartOpt();
          _gdChart.setOption(opt);
          setTimeout(function(){ if(_gdChart && typeof _gdChart.resize === 'function') _gdChart.resize(); }, 150);
        } catch(e) {
          console.error('[gdModal] 图表渲染异常:', e.message, e.stack);
          el.style.height = 'auto';
          el.innerHTML = '<div style="padding:20px;color:#dc2626;text-align:center;background:#fef2f2;border-radius:8px;margin-top:10px">⚠ 图表渲染失败: '+e.message+'</div>';
        }
      }, 300);  // 等 modal .open 的 280ms transition 完成
    });
  }

  render();
}
function closeGuestDrillModal() {
  document.getElementById('gdModal').classList.remove('open');
  document.getElementById('gdMask').classList.remove('open');
  if (_gdChart) { _gdChart.dispose(); _gdChart = null; }
}
// 绑定关闭事件
document.getElementById('gdX').addEventListener('click', closeGuestDrillModal);
document.getElementById('gdMask').addEventListener('click', closeGuestDrillModal);

/* ---------- 投流明细弹窗 ---------- */
function openTouiDetailModal(hotel) {
  // 复用 drawer 中已生成的 chHTML 逻辑（月度渠道明细）
  var chHTML = hotel.monthly.map(function(mm) {
    if (!mm.tchannels || !Object.keys(mm.tchannels).length) return '';
    var tc = mm.tchannels;
    var oB=0, oS=0, oO=0;
    Object.keys(tc).forEach(function(ch){ var c=tc[ch]; oB += c.budget||0; oS += c.spend||0; oO += c.output||0; });
    var ordered = (oB||oS||oO ? [['OTA（合计）', {budget:oB, spend:oS, output:oO, _ota:true}]] : [])
      .concat(Object.keys(tc).map(function(ch){ return [ch, tc[ch]]; }).sort(function(a,b){ return (b[1].spend||0)-(a[1].spend||0); }));
    var chRows = ordered.map(function(pair){
      var ch = pair[0], c = pair[1];
      var roi = c.spend > 0 ? (c.output / c.spend) : null;
      var chColor = c._ota ? '#b45309' : '#0284c7';
      return '<tr>' +
        '<td style="color:'+chColor+';font-weight:'+(c._ota?'700':'400')+'">'+ch+'</td>' +
        '<td>'+fmtMoney(c.budget)+'</td><td>'+fmtMoney(c.spend)+'</td>' +
        '<td>'+(c.budget > 0 ? pct(c.spend / c.budget) : '—')+'</td>' +
        '<td>'+fmtMoney(c.output)+'</td>' +
        '<td>'+(roi != null ? roi.toFixed(2) : '—')+'</td></tr>';
    }).join('');
    if (!chRows) return '';
    return '<div class="drawer-month-ch"><div class="drawer-mch-title">'+monthLabel(mm.m)+' 渠道明细</div>' +
      '<table class="dt"><thead><tr><th>渠道</th><th>投入预算</th><th>实际投入</th><th>完成率</th><th>投入产出(GMV)</th><th>ROI</th></tr></thead>' +
      '<tbody>'+chRows+'</tbody></table></div>';
  }).filter(Boolean).join('');

  document.getElementById('touiTitle').textContent = '月度各渠道投流明细';
  document.getElementById('touiSub').textContent = hotel.name + '（' + (hotel.region||'') + ' · ' + (hotel.brand||'') + ' · ' + (hotel.id||hotel.code||'') + '）';

  if (!chHTML) {
    document.getElementById('touiBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">该门店暂无投流明细数据</div>';
  } else {
    document.getElementById('touiBody').innerHTML = '<div style="max-height:60vh;overflow:auto">' + chHTML + '</div>';
  }

  document.getElementById('touiModal').classList.add('open');
  document.getElementById('touiMask').classList.add('open');
}
function closeTouiDetailModal() {
  document.getElementById('touiModal').classList.remove('open');
  document.getElementById('touiMask').classList.remove('open');
}
document.getElementById('touiX').addEventListener('click', closeTouiDetailModal);
document.getElementById('touiMask').addEventListener('click', closeTouiDetailModal);

/* ---------- 活动参与率弹窗（门店级） ---------- */
var ACT_CAT_META = {
  group:{name:'集团活动',color:'#c8931f'}, ota:{name:'OTA活动',color:'#2563eb'},
  ctrip:{name:'携程',color:'#3b82f6'}, meituan:{name:'美团',color:'#f59e0b'}, fliggy:{name:'飞猪',color:'#06b6d4'},
  douyin:{name:'抖音活动',color:'#db2777'}, member:{name:'会员活动',color:'#16a34a'}
};
var ACT_MAIN_CATS = ['group','ota','douyin','member'];
var ACT_OTA_SUBS = ['ctrip','meituan','fliggy'];
function openActivityDetailModal(code, name) {
  var AD = window.ACTIVITY_DATA;
  if (!AD) {
    document.getElementById('actTitle').textContent = '活动参与率';
    document.getElementById('actSub').textContent = '';
    document.getElementById('actBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">暂未加载活动数据</div>';
    document.getElementById('actModal').classList.add('open');
    document.getElementById('actMask').classList.add('open');
    return;
  }
  var store = AD.stores.find(function(s){ return s.code === code; });
  var det = AD.detail.find(function(s){ return s.code === code; });
  document.getElementById('actTitle').textContent = '活动参与率';
  document.getElementById('actSub').textContent = name + '（' + code + '）';

  if (!store && !det) {
    document.getElementById('actBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">该门店未在活动数据中找到</div>';
    document.getElementById('actModal').classList.add('open');
    document.getElementById('actMask').classList.add('open');
    return;
  }

  // KPI 卡片
  var p = store ? store.p : {};
  var kpiHtml = '<div class="act-kpi" style="margin-bottom:16px">';
  ACT_MAIN_CATS.forEach(function(k) {
    var d = p[k] || {t:0,j:0};
    var rate = d.t > 0 ? d.j / d.t : 0;
    var rc = rate >= 0.6 ? '#22c55e' : (rate >= 0.3 ? '#f59e0b' : '#ef4444');
    kpiHtml += '<div class="act-kpi-card ak-'+k+'" style="flex:1;min-width:140px">'+
      '<div class="ak-name">'+ACT_CAT_META[k].name+'</div>'+
      '<div class="ak-rate" style="color:'+rc+'">'+(rate*100).toFixed(1)+'%</div>'+
      '<div class="ak-sub">参与 <b>'+d.j+'</b> / 总 <b>'+d.t+'</b></div>'+
      '</div>';
  });
  kpiHtml += '</div>';

  // 明细表
  var tblHtml = '';
  if (det) {
    // 按类别分组
    var groups = {};
    AD.activityNames.forEach(function(an) {
      var cat = AD.actCat[an] || 'group';
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push({ name: an, status: det.acts[an] || '未参与' });
    });
    tblHtml = '<table class="dt"><thead><tr><th>活动名称</th><th>类别</th><th>参与状态</th></tr></thead><tbody>';
    ACT_MAIN_CATS.concat(ACT_OTA_SUBS).forEach(function(cat) {
      var list = groups[cat];
      if (!list || !list.length) return;
      var meta = ACT_CAT_META[cat];
      tblHtml += '<tr class="act-grp"><td colspan="3" style="background:'+meta.color+'1a;color:'+meta.color+';font-weight:700">'+meta.name+'</td></tr>';
      list.forEach(function(a) {
        var y = a.status === '参与';
        tblHtml += '<tr>'+
          '<td>'+a.name+'</td>'+
          '<td style="color:'+meta.color+';font-weight:600">'+meta.name+'</td>'+
          '<td><span class="act-badge '+(y?'y':'n')+'">'+a.status+'</span></td></tr>';
      });
    });
    tblHtml += '</tbody></table>';
  } else {
    tblHtml = '<div style="padding:14px;color:#94a3b8">暂无该门店活动明细清单</div>';
  }

  document.getElementById('actBody').innerHTML = kpiHtml + tblHtml;
  document.getElementById('actModal').classList.add('open');
  document.getElementById('actMask').classList.add('open');
}
function closeActivityDetailModal() {
  document.getElementById('actModal').classList.remove('open');
  document.getElementById('actMask').classList.remove('open');
}
document.getElementById('actX').addEventListener('click', closeActivityDetailModal);
document.getElementById('actMask').addEventListener('click', closeActivityDetailModal);

/* ---------- 门店经营日历弹窗 ---------- */
function openStoreCalendarModal(code, name, year) {
  document.getElementById('storeCalTitle').textContent = '门店经营日历';
  document.getElementById('storeCalSub').textContent = '';
  document.getElementById('storeCalBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">加载中…</div>';
  document.getElementById('storeCalModal').classList.add('open');
  document.getElementById('storeCalMask').classList.add('open');
  if (window.renderStoreCalendarPopup) {
    window.renderStoreCalendarPopup(code, name, year);
  } else {
    document.getElementById('storeCalBody').innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">经营日历模块未加载</div>';
  }
}
function closeStoreCalendarModal() {
  document.getElementById('storeCalModal').classList.remove('open');
  document.getElementById('storeCalMask').classList.remove('open');
}
document.getElementById('storeCalX').addEventListener('click', closeStoreCalendarModal);
document.getElementById('storeCalMask').addEventListener('click', closeStoreCalendarModal);

/* ---------- export ---------- */
function exportExcelNow() {
  const hs = filteredHotels();
  let headers, rows, name;
  if (state.page === 'brand') {
    headers = [{ key: '品牌', label: '品牌' }, { key: '酒店数量', label: '酒店数量' }, { key: '管理费目标', label: '管理费目标' },
      { key: '管理费达成', label: '管理费达成' }, { key: '完成率', label: '完成率' }, { key: '平均单店贡献', label: '平均单店贡献' }];
    rows = brandRows(hs).map(r => ({ 品牌: r.key, 酒店数量: r.count, 管理费目标: Math.round(r.target), 管理费达成: Math.round(r.actual), 完成率: +(r.rate*100).toFixed(1), 平均单店贡献: Math.round(r.per) }));
    name = '品牌经营分析';
  } else if (state.page === 'hotel' || state.page === 'home') {
    headers = [{ key: '酒店', label: '酒店' }, { key: '区域', label: '区域' }, { key: '品牌', label: '品牌' }, { key: '房量', label: '房量' },
      { key: '管理费达成', label: '管理费达成' }, { key: '完成率', label: '完成率' }, { key: '总收入', label: '总收入' }, { key: 'OCC', label: 'OCC' }, { key: 'ADR', label: 'ADR' }, { key: 'RevPAR', label: 'RevPAR' }];
    rows = hotelRows(hs).map(o => ({ 酒店: o.h.name, 区域: o.h.region, 品牌: o.h.brand, 房量: o.h.rooms ?? '', 管理费达成: Math.round(o.a.actual), 完成率: o.a.rate==null?null:+(o.a.rate*100).toFixed(1), 总收入: Math.round(o.a.rev), OCC: o.a.occ==null?null:+(o.a.occ*100).toFixed(1), ADR: Math.round(o.a.adr), RevPAR: o.a.revpar==null?null:Math.round(o.a.revpar) }));
    name = '酒店单店分析';
  } else if (state.page === 'roi') {
    headers = [{ key: '酒店', label: '酒店' }, { key: '区域', label: '区域' }, { key: '品牌', label: '品牌' }, { key: '投流预算', label: '投流预算' }, { key: '实际投入', label: '实际投入' }, { key: '完成率', label: '完成率' }, { key: '带来收入', label: '带来收入' }, { key: 'ROI', label: 'ROI' }];
    rows = hs.map(h => ({ h, a: aggHotel(h) })).filter(o => o.a.tspend>0).map(o => ({ 酒店:o.h.name, 区域:o.h.region, 品牌:o.h.brand, 投流预算:Math.round(o.a.tbud), 实际投入:Math.round(o.a.tspend), 完成率:o.a.tcomp==null?'—':+(o.a.tcomp*100).toFixed(1), 带来收入:Math.round(o.a.tbrought), ROI:+(o.a.troi).toFixed(2) }));
    // channel breakdown sheet
    const crows = channelAgg(hs);
    const csum = crows.reduce((s, r) => s + r.spend, 0);
    const cheaders = [{ key: '渠道', label: '渠道' }, { key: '投流预算', label: '投流预算' }, { key: '实际投入', label: '实际投入' }, { key: '完成率', label: '完成率' }, { key: '带来收入', label: '带来收入' }, { key: 'ROI', label: 'ROI' }, { key: '投入占比', label: '投入占比' }];
    const cdata = crows.map(r => ({ 渠道:r.channel, 投流预算:Math.round(r.budget), 实际投入:Math.round(r.spend), 完成率:r.comp==null?'—':+(r.comp*100).toFixed(1), 带来收入:Math.round(r.output), ROI:r.roi==null?'—':+r.roi.toFixed(2), 投入占比:csum>0?+(r.spend/csum*100).toFixed(1):0 }));
    const ms = scopeMonths();
  const scope = (!Array.isArray(state.month) || state.month.length === 0) ? (ALL_MONTHS.length ? (monthLabel(ALL_MONTHS[0]) + '~' + monthLabel(ALL_MONTHS[ALL_MONTHS.length-1])) : '全年') : (state.month.length === 1 ? (monthLabel(+state.month[0])) : ('已选' + state.month.length + '个月'));
    exportExcelSheets([
      { name: '投流ROI明细', headers, rows },
      { name: '渠道投流明细', headers: cheaders, rows: cdata }
    ], `投流ROI分析_${scope}.xlsx`);
    return;
  } else {
    headers = [{ key: '区域', label: '区域' }, { key: '管理费目标', label: '管理费目标' }, { key: '管理费达成', label: '管理费达成' }, { key: '完成率', label: '完成率' }, { key: '酒店数量', label: '酒店数量' }, { key: '已收酒店', label: '已收酒店' }, { key: '收取率', label: '收取率' }];
    rows = regionRows(hs).map(r => ({ 区域:r.key, 管理费目标:Math.round(r.target), 管理费达成:Math.round(r.actual), 完成率:+(r.rate*100).toFixed(1), 酒店数量:r.count, 已收酒店:r.collected, 收取率:+(r.collectRate*100).toFixed(1) }));
    name = '区域管理费分析';
  }
  const ms = scopeMonths();
  const scope = (!Array.isArray(state.month) || state.month.length === 0) ? (ALL_MONTHS.length ? (monthLabel(ALL_MONTHS[0]) + '~' + monthLabel(ALL_MONTHS[ALL_MONTHS.length-1])) : '全年') : (state.month.length === 1 ? (monthLabel(+state.month[0])) : ('已选' + state.month.length + '个月'));
  exportExcel(headers, rows, `${name}_${scope}.xlsx`);
}

/* ---------- master render ---------- */
/* ---------- 管理费收取追踪（独立页面） ---------- */
let feeSort = { key: 'mgtRate', dir: -1 };
let feeFiltStatus = 'all';   // all | miss | ok
let feeFiltOcc = 'all';      // all | hasOcc | noOcc
let feeFiltRegion = 'all';   // all | 区域名（单选）
let feeFiltExclude = new Set();  // 排除的区域集合（点击区域行「排除」按钮加入）
let regionSort = { key: 'rate', dir: -1 };  // 区域管理费收取总览排序
const brandOf = {};
D.hotels.forEach(h => { brandOf[h.id] = h.brand; });

function buildFeeTrackRows() {
  const fd = D.meta.feeDetail || [];
  const fdMap = {};
  fd.forEach(d => { fdMap[d.code] = d; });
  // 管理费收取追踪不使用 passFilter（含 rooms>0 等运营筛选），因为管理费预算与房量无关。
  // 但需响应全局区域/品牌/搜索筛选（让顶部筛选条的区域下拉等能联动此页）。
  const allowed = new Set(D.hotels.filter(h => {
    if (state.regions.length && !state.regions.includes(h.region)) return false;
    if (state.brands.length && !state.brands.includes(h.brand)) return false;
    if (state.search) {
      const s = state.search.toLowerCase();
      if (!(h.name.toLowerCase().includes(s) || h.id.toLowerCase().includes(s))) return false;
    }
    return true;
  }).map(h => h.id));
  const ms = scopeMonths();

  // 追踪集 = 出现在《管理费进度》上传表中的门店（有管理费预算 fpMgtTgt，或有实际管理费 fpMgtAct）。
  // 该字段由上传「管理费进度/X月.xlsx」写入；每次重新上传会自动按最新上传集合刷新（见 dmFpApply 清除逻辑）。
  // 注意：源文件中有「零预算但有实收」的门店（如 12 家 ms 系列店），其 fpMgtAct 必须计入「实际管理费」，
  // 否则页面实际管理费会与源文件（本月实际综合管理费合计）不一致。故入集标准放宽为 fpMgtTgt/fpMgtAct 任一非空。
  // 营收预算(fpRevTgt)/出租率目标(occTarget)/月度目标(monthly.target) 不计入预算汇总，但 occTarget 门店仍纳入 OCC 保障统计。
  const trackHotels = D.hotels.filter(h => allowed.has(h.id) && (h.fpMgtTgt != null || h.fpMgtAct != null)).map(h => {
    const d = fdMap[h.id] || { code: h.id, name: h.name, region: h.region || '', occTarget: null,
      collectMonth: 0, mgmtType: '', rooms: h.rooms || 0 };
    let mgtTgt = 0, mgtAct = 0, revSum = 0;
    let occSum = 0, adrSum = 0, revparSum = 0, roiSum = 0, roiN = 0;
    let metCount = 0, missCount = 0, checkCount = 0;
    for (const m of ms) {
      const mo = m % 100;
      if (d.collectMonth !== 0 && d.collectMonth !== mo) continue;
      const mm = h.monthly.find(x => x.m === m);
      // 管理费字段仍从 monthly 取（链路不变）
      if (mm) {
        if (mm.target != null) mgtTgt += mm.target;
        if (mm.actual != null) mgtAct += mm.actual;
        if (mm.troi != null) { roiSum += mm.troi; roiN++; }
      }
      // 总收入/综合OCC/过夜OCC/ADR/RevPAR 优先从「门店经营日历」取（无数据回退 PMS）
      const cal = calendarMonthMetrics(h, m);
      if (!cal) continue;
      revSum += cal.rev;
      if (cal.occ != null) { occSum += cal.occ; }
      if (cal.adr != null) { adrSum += cal.adr; }
      if (cal.revpar != null) { revparSum += cal.revpar; }
      // OCC达标判定（仅在有occTarget时），用综合OCC
      if (d.occTarget != null) { checkCount++; if (cal.occ >= d.occTarget) metCount++; else missCount++; }
    }
    const fpMgtTgt = h.fpMgtTgt || null;
    const fpMgtAct = h.fpMgtAct || null;
    const fpRevTgt = h.fpRevTgt || null;
    const fpRevAct = h.fpRevAct || null;
    const mgtRate = (fpMgtTgt && fpMgtTgt > 0) ? fpMgtAct / fpMgtTgt : null;
    const revRate = (fpRevTgt && fpRevTgt > 0) ? fpRevAct / fpRevTgt : null;
    let lastOcc = null;
    for (let i = ms.length - 1; i >= 0; i--) {
      const cal = calendarMonthMetrics(h, ms[i]);
      if (!cal) continue;
      if (lastOcc == null && cal.occ != null) { lastOcc = cal.occ; break; }
    }
    return { d, h, mgtTgt, mgtAct, revSum,
      occAvg: checkCount > 0 ? occSum / checkCount : null,
      adrAvg: checkCount > 0 ? adrSum / checkCount : null,
      revparAvg: checkCount > 0 ? revparSum / checkCount : null,
      roiAvg: roiN > 0 ? roiSum / roiN : null,
      met: metCount, miss: missCount, check: checkCount,
      fpMgtTgt, fpMgtAct, fpRevTgt, fpRevAct, mgtRate, revRate, lastOcc };
  });

  // ---- 应用筛选 ----
  let rows = trackHotels;
  if (feeFiltStatus === 'miss') {
    rows = rows.filter(r => r.d.occTarget != null && r.lastOcc != null && r.lastOcc < r.d.occTarget);
  } else if (feeFiltStatus === 'ok') {
    rows = rows.filter(r => r.d.occTarget != null && r.lastOcc != null && r.lastOcc >= r.d.occTarget);
  }
  if (feeFiltOcc === 'hasOcc') {
    rows = rows.filter(r => r.d.occTarget != null);
  } else if (feeFiltOcc === 'noOcc') {
    rows = rows.filter(r => r.d.occTarget == null);
  }
  if (feeFiltRegion !== 'all') {
    rows = rows.filter(r => (r.d.region || '未分配') === feeFiltRegion);
  }
  if (feeFiltExclude.size) {
    rows = rows.filter(r => !feeFiltExclude.has(r.d.region || '未分配'));
  }

  return { all: trackHotels, filtered: rows };
}

function renderFeeTrackPage() {
  const el = document.getElementById('tbl-feetrack');
  const sumEl = document.getElementById('ft-summary');
  if (!el || !sumEl) return;

  const ms = scopeMonths();
  const { all: trackHotels, filtered } = buildFeeTrackRows();

  if (!trackHotels.length) { sumEl.innerHTML = ''; el.innerHTML = '<div style="color:var(--muted2)">暂无收取追踪数据</div>'; return; }

  sumEl.innerHTML = '';

  const st = document.getElementById('ftScopeTag');
  if (st) st.textContent = ms.length===ALL_MONTHS.length?('全年(1-'+(ALL_MONTHS[ALL_MONTHS.length-1]%100)+'月)'):('已选 '+ms.map(monthLabel).join(', '));

  // ---- 概览条（9项，基于当前筛选后的数据） ----
  // 改用 filtered（已应用区域选择/排除）而非 trackHotels，使汇总随区域筛选联动。
  // OCC保底达标：以门店最近一个月OCC为准（与明细表「超额OCC%/状态」列一致）
  const occMetHotels = filtered.filter(r => r.d.occTarget != null && r.lastOcc != null && r.lastOcc >= r.d.occTarget).length;
  const occMissHotels = filtered.filter(r => r.d.occTarget != null && r.lastOcc != null && r.lastOcc < r.d.occTarget).length;
  // OCC保底门店数 = 有occ目标的门店（达标率分母以此为基准）
  const occBaseCount = filtered.filter(r => r.d.occTarget != null).length;
  const occRate = occBaseCount > 0 ? occMetHotels / occBaseCount : 0;
  const sMgtTgt = filtered.reduce((s,r)=>s+(r.fpMgtTgt||0),0);
  const sMgtAct = filtered.reduce((s,r)=>s+(r.fpMgtAct||0),0);
  const mgtRateAll = sMgtTgt>0?sMgtAct/sMgtTgt:null;
  const sRevTgt = filtered.reduce((s,r)=>s+(r.fpRevTgt||0),0);
  const sRevAct = filtered.reduce((s,r)=>s+(r.fpRevAct||0),0);
  const revRateAll = sRevTgt>0?sRevAct/sRevTgt:null;

  document.getElementById('ft-ok-bar').style.width=(occRate*100).toFixed(1)+'%';
  document.getElementById('ft-no-bar').style.width=((1-occRate*1)*100).toFixed(1)+'%';

  const ovEl = document.getElementById('ft-overview');
  if (ovEl) {
    ovEl.innerHTML = [
      ['管理费预算', fmtMoney(sMgtTgt)],
      ['实际管理费', fmtMoney(sMgtAct)],
      ['管理费完成率', mgtRateAll!=null?pct(mgtRateAll):'—', mgtRateAll!=null?(mgtRateAll>=1?'ok':mgtRateAll>=0.8?'warn':'bad'):''],
      ['当月营收预算', fmtMoney(sRevTgt)],
      ['实际营收', fmtMoney(sRevAct)],
      ['营收完成率', revRateAll!=null?pct(revRateAll):'—', revRateAll!=null?(revRateAll>=1?'ok':revRateAll>=0.8?'warn':'bad'):''],
      ['OCC保底门店', occBaseCount + ' 家'],
      ['OCC保底达标', occMetHotels, 'ok'],
      ['达标率', (occRate*100).toFixed(1)+'%', occRate>=0.8?'ok':occRate>=0.5?'warn':'bad']
    ].map(c => `<div class="mini-stat"><div class="ms-l">${c[0]}</div><div class="ms-v ${c[2]||''}">${c[1]}</div></div>`).join('');
  }

  // ---- 各区域保底达标明细 ----
  renderFtRegionTable(trackHotels);

  // ---- 明细表（基于筛选后数据） ----
  const k=feeSort.key, dir=feeSort.dir;
  const sorted = filtered.slice().sort((a,b)=>{
    switch(k){
      case'code':return dir*a.d.code.localeCompare(b.d.code);
      case'region':return dir*(a.d.region||'').localeCompare(b.d.region||'');
      case'mgtTgt':return dir*((a.fpMgtTgt||0)-(b.fpMgtTgt||0));
      case'mgtAct':return dir*((a.fpMgtAct||0)-(b.fpMgtAct||0));
      case'mgtRate':return dir*((a.mgtRate||0)-(b.mgtRate||0));
      case'revTgt':return dir*((a.fpRevTgt||0)-(b.fpRevTgt||0));
      case'revAct':return dir*((a.fpRevAct||0)-(b.fpRevAct||0));
      case'revRate':return dir*((a.revRate||0)-(b.revRate||0));
      case'occTarget':return dir*((a.d.occTarget||0)-(b.d.occTarget||0));
      case'lastOcc':const av=a.lastOcc==null?-999:a.lastOcc,bv=b.lastOcc==null?-999:b.lastOcc;return dir*(av-bv);
      default:return dir*((a.mgtRate||0)-(b.mgtRate||0));
    }
  });
  const arrow=kk=>feeSort.key===kk?(feeSort.dir===1?' ▲':' ▼'):'';

  // ---- 筛选按钮行 ----
  const filtBtn = (key, val, label) => {
    const active = (key==='status'?feeFiltStatus:feeFiltOcc)===val;
    return `<button class="pill ft-filt ${active?'active':''}" data-ft="${key}:${val}">${label}</button>`;
  };

  const head=`<thead><tr>
    <th data-k="code">酒店代码${arrow('code')}</th>
    <th>酒店名称</th>
    <th data-k="region">区域${arrow('region')}</th>
    <th>品牌</th>
    <th>管理费类型</th>
    <th data-k="mgtTgt">当月管理费预算${arrow('mgtTgt')}</th>
    <th data-k="mgtAct">当月实际管理费${arrow('mgtAct')}</th>
    <th data-k="mgtRate">管理费完成率${arrow('mgtRate')}</th>
    <th data-k="revTgt">当月营收预算${arrow('revTgt')}</th>
    <th data-k="revAct">当月实际营收${arrow('revAct')}</th>
    <th data-k="revRate">营收完成率${arrow('revRate')}</th>
    <th data-k="occTarget">出租率目标OCC${arrow('occTarget')}</th>
    <th data-k="lastOcc">最新综合OCC${arrow('lastOcc')}</th>
    <th>状态</th>
  </tr></thead>`;
  const body=sorted.map(r=>{
    const hasOcc = r.d.occTarget != null;
    const occOk = hasOcc && r.lastOcc != null && r.lastOcc >= r.d.occTarget;
    const occMiss = hasOcc && r.lastOcc != null && r.lastOcc < r.d.occTarget;
    const statusPill = !hasOcc ? '<span class="pill muted">无目标</span>'
      : r.lastOcc == null ? '<span class="pill muted">缺数据</span>'
      : occOk ? '<span class="pill ok">达标 ✓</span>'
      : '<span class="pill bad">未达标 ✗</span>';
    return `<tr data-i="${sorted.indexOf(r)}" style="cursor:pointer" title="点击查看门店详情">
      <td>${r.d.code}</td><td>${r.h.name||'—'}</td><td>${r.d.region}</td>
      <td>${brandOf[r.d.code]||'—'}</td><td>${r.d.mgmtType||'—'}</td>
      <td>${r.fpMgtTgt!=null?fmtMoney(r.fpMgtTgt):'—'}</td>
      <td>${r.fpMgtAct!=null?fmtMoney(r.fpMgtAct):'—'}</td>
      <td class="${r.mgtRate!=null&&(r.mgtRate>=1?'ok':r.mgtRate>=0.8?'warn':'bad')}">${r.mgtRate!=null?pct(r.mgtRate):'—'}</td>
      <td>${r.fpRevTgt!=null?fmtMoney(r.fpRevTgt):'—'}</td>
      <td>${r.fpRevAct!=null?fmtMoney(r.fpRevAct):'—'}</td>
      <td class="${r.revRate!=null&&(r.revRate>=1?'ok':r.revRate>=0.8?'warn':'bad')}">${r.revRate!=null?pct(r.revRate):'—'}</td>
      <td>${hasOcc?pct(r.d.occTarget):'—'}</td>
      <td class="${hasOcc?(occOk?'ok':'bad'):''}">${r.lastOcc!=null?pct(r.lastOcc):'—'}</td>
      <td>${statusPill}</td>
    </tr>`}).join('');
  el.innerHTML='<div class="ft-filt-bar">'
    + '<span class="ff-label">状态：</span>' + filtBtn('status','all','全部') + filtBtn('status','miss','未达标') + filtBtn('status','ok','已达标')
    + '<span class="ff-gap"></span>'
    + '<span class="ff-label">出租率目标：</span>' + filtBtn('occ','all','全部') + filtBtn('occ','hasOcc','有目标') + filtBtn('occ','noOcc','无目标')
    + '</div>'
    + `<table class="dt sortable">${head}<tbody>${body}</tbody></table>`
    + '<div class="ft-count">' + sorted.length + ' / ' + trackHotels.length + ' 家（点击行可查看门店详情）</div>';
  // 门店行点击穿透 → 打开详情抽屉
  el.querySelectorAll('#tbl-feetrack tbody tr').forEach(tr => {
    tr.addEventListener('click', () => {
      const idx = +tr.dataset.i;
      if (sorted[idx]) openDrawer(sorted[idx].h);
    });
  });
  el.querySelectorAll('th[data-k]').forEach(th=>th.addEventListener('click',()=>{
    const kk=th.dataset.k;
    if(feeSort.key===kk)feeSort.dir*=-1;else feeSort={key:kk,dir:1};
    renderFeeTrackPage();
  }));
  el.querySelectorAll('.ft-filt').forEach(btn=>btn.addEventListener('click',()=>{
    const [k,v]=btn.dataset.ft.split(':');
    if(k==='status')feeFiltStatus=v;else feeFiltOcc=v;
    renderFeeTrackPage();
  }));
}

// 格式化管理费完成率单元格（null→—，否则用pct格式化）
function fmtMrtCell(rate) { return rate != null ? pct(rate) : '—'; }

// 各区域保底达标明细（基于全量追踪门店，按区域聚合）
function renderFtRegionTable(trackHotels) {
  const el = document.getElementById('tbl-ft-region');
  if (!el) return;

  const groups = {};
  trackHotels.forEach(r => {
    const reg = r.d.region || '未分配';
    if (!groups[reg]) groups[reg] = { region: reg, base: 0, met: 0, miss: 0,
      mgtTgtBase: 0, mgtActBase: 0,   // 保底门店(有occTarget)的管理费
      mgtTgtNoBase: 0, mgtActNoBase: 0 // 无保底门店(无occTarget)的管理费
    };
    const g = groups[reg];
    if (r.d.occTarget != null) {
      g.base++;  // 保底门店数（有出租率目标）
      if (r.lastOcc != null) {
        if (r.lastOcc >= r.d.occTarget) g.met++; else g.miss++;
      }
      // 保底门店管理费
      g.mgtTgtBase += (r.fpMgtTgt || 0);
      g.mgtActBase += (r.fpMgtAct || 0);
    } else {
      // 无保底门店管理费
      g.mgtTgtNoBase += (r.fpMgtTgt || 0);
      g.mgtActNoBase += (r.fpMgtAct || 0);
    }
  });

  const rows = Object.values(groups).map(g => {
    const mgtTgtAll = g.mgtTgtBase + g.mgtTgtNoBase;
    const mgtActAll = g.mgtActBase + g.mgtActNoBase;
    return {
      region: g.region, base: g.base, met: g.met, miss: g.miss,
      rate: g.base > 0 ? g.met / g.base : 0,
      mgtRateBase: g.mgtTgtBase > 0 ? g.mgtActBase / g.mgtTgtBase : null,
      mgtRateNoBase: g.mgtTgtNoBase > 0 ? g.mgtActNoBase / g.mgtTgtNoBase : null,
      mgtRateAll: mgtTgtAll > 0 ? mgtActAll / mgtTgtAll : null
    };
  }).sort((a, b) => b.rate - a.rate);  // 达标率降序

  const head = `<thead><tr>
    <th>区域</th>
    <th class="num">保底门店数</th>
    <th class="num">达标门店数</th>
    <th class="num">未达标门店数</th>
    <th class="num">保底达标率</th>
    <th class="num">保底门店<br/>管理费完成率</th>
    <th class="num">无保底门店<br/>管理费完成率</th>
    <th class="num">全量门店<br/>管理费完成率</th>
    <th class="rg-act">操作</th>
  </tr></thead>`;

  const body = rows.map(g => {
    const active = feeFiltRegion === g.region ? ' active' : '';
    const excluded = feeFiltExclude.has(g.region) ? ' excluded' : '';
    const exOn = feeFiltExclude.has(g.region);
    return `<tr class="ft-reg-row${active}${excluded}" data-region="${g.region}">
      <td>${g.region}</td>
      <td class="num">${g.base}</td>
      <td class="num ok">${g.met}</td>
      <td class="num ${g.miss > 0 ? 'bad' : ''}">${g.miss}</td>
      <td class="num ${g.rate >= 0.8 ? 'ok' : g.rate >= 0.5 ? 'warn' : 'bad'}">${(g.rate * 100).toFixed(1)}%</td>
      <td class="num ${g.mgtRateBase != null ? (g.mgtRateBase >= 1 ? 'ok' : g.mgtRateBase >= 0.8 ? 'warn' : 'bad') : ''}">${fmtMrtCell(g.mgtRateBase)}</td>
      <td class="num ${g.mgtRateNoBase != null ? (g.mgtRateNoBase >= 1 ? 'ok' : g.mgtRateNoBase >= 0.8 ? 'warn' : 'bad') : ''}">${fmtMrtCell(g.mgtRateNoBase)}</td>
      <td class="num ${g.mgtRateAll != null ? (g.mgtRateAll >= 1 ? 'ok' : g.mgtRateAll >= 0.8 ? 'warn' : 'bad') : ''}">${fmtMrtCell(g.mgtRateAll)}</td>
      <td class="rg-act"><a href="javascript:;" class="rg-exclude${exOn?' on':''}" data-region="${g.region}">${exOn?'✓ 已排除':'排除'}</a></td>
    </tr>`;
  }).join('');

  const tBase = rows.reduce((s, g) => s + g.base, 0);
  const tMet = rows.reduce((s, g) => s + g.met, 0);
  const tMiss = rows.reduce((s, g) => s + g.miss, 0);
  const tRate = tBase > 0 ? tMet / tBase : 0;
  // 合计行：汇总各区域的保底/无保底/全量
  let sumBt=0, sumBa=0, sumNt=0, sumNa=0;
  rows.forEach(g=>{
    const gb = groups[g.region];
    if(gb){ sumBt+=gb.mgtTgtBase; sumBa+=gb.mgtActBase; sumNt+=gb.mgtTgtNoBase; sumNa+=gb.mgtActNoBase; }
  });
  const smRb = sumBt>0?sumBa/sumBt:null;
  const smRn = sumNt>0?sumNa/sumNt:null;
  const smRa = (sumBt+sumNt)>0?(sumBa+sumNa)/(sumBt+sumNt):null;

  const sumRow = `<tr class="tbl-grand-sum">
    <td>合计</td>
    <td class="num">${tBase}</td>
    <td class="num">${tMet}</td>
    <td class="num">${tMiss}</td>
    <td class="num">${(tRate * 100).toFixed(1)}%</td>
    <td class="num">${fmtMrtCell(smRb)}</td>
    <td class="num">${fmtMrtCell(smRn)}</td>
    <td class="num">${fmtMrtCell(smRa)}</td>
  </tr>`;

  // 筛选状态文案：单选区域 + 排除列表
  let statusHtml;
  const exList = [...feeFiltExclude];
  if (feeFiltRegion === 'all' && exList.length === 0) {
    statusHtml = `<div class="ft-count">点击区域行可筛选下方明细表；点「排除」可从汇总中剔除该战区</div>`;
  } else {
    const parts = [];
    if (feeFiltRegion !== 'all') parts.push(`已选区域：<b>${feeFiltRegion}</b>`);
    if (exList.length) parts.push(`已排除：<b>${exList.join('、')}</b>`);
    statusHtml = `<div class="ft-count">${parts.join(' · ')} · <a href="javascript:;" id="ftRegClear">清除筛选</a></div>`;
  }
  el.innerHTML = `<table class="dt">${head}<tbody>${body}${sumRow}</tbody></table>` + statusHtml;

  // 点击区域行 = 单选该区域（与排除互斥：选区域时清空排除）
  el.querySelectorAll('.ft-reg-row').forEach(tr => tr.addEventListener('click', (e) => {
    if (e.target.closest('.rg-exclude')) return;  // 排除按钮单独处理
    const reg = tr.dataset.region;
    feeFiltRegion = (feeFiltRegion === reg) ? 'all' : reg;
    feeFiltExclude.clear();
    renderFeeTrackPage();
  }));
  // 排除按钮
  el.querySelectorAll('.rg-exclude').forEach(a => a.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    const reg = a.dataset.region;
    feeFiltRegion = 'all';  // 排除模式与单选互斥
    if (feeFiltExclude.has(reg)) feeFiltExclude.delete(reg); else feeFiltExclude.add(reg);
    renderFeeTrackPage();
  }));
  // 清除筛选
  const clr = document.getElementById('ftRegClear');
  if (clr) clr.addEventListener('click', (e) => { e.preventDefault(); feeFiltRegion = 'all'; feeFiltExclude.clear(); renderFeeTrackPage(); });
}

/* ---------- 新店 vs 存量店 ---------- */
// 新店：2026年开业 且 开业月份落在【当前选中月份】集合内（选1月只看1月开业，选1+2月看两者合计）
function openMonthOf(h) { const mm = parseInt((h.open || '').slice(5, 7), 10); return isNaN(mm) ? null : mm; }
function isNewStore(h) {
  const o = h.open || '';
  if (o.slice(0, 4) !== '2026') return false;        // 必须是2026年开业，避免与存量店（往年同月开业）重复
  const om = openMonthOf(h);
  if (om == null) return false;
  const sel = scopeMonths().map(m => m % 100);        // 选中的月份数字集合
  return sel.includes(om);
}
// 存量店：2026年之前开业（与选中月份无关，任何2026月份均已开业）
function isOldStore(h) { const o = h.open || ''; const y = o.slice(0, 4); return y !== '' && y !== '2026' && /^\d{4}$/.test(y); }
// 25年前开业存量店：用于更严格的同比分析（排除2025年新开业门店）
function isPre2025Store(h) { const o = h.open || ''; const y = o.slice(0, 4); return y !== '' && y !== '2026' && y !== '2025' && /^\d{4}$/.test(y); }
function groupDim(hs, dim) {
  const m = {};
  hs.forEach(h => { const k = h[dim] || '未知'; (m[k] = m[k] || []).push(h); });
  return Object.keys(m).map(k => ({ key: k, count: m[k].length, ...groupAgg(m[k]) }))
    .sort((a, b) => b.actual - a.actual);
}
function rateCls(r) { return r == null ? '' : r >= 1 ? 'ok' : r >= 0.8 ? 'warn' : 'bad'; }
function noStat(label, val, cls) { return `<div class="no-stat"><div class="ns-l">${label}</div><div class="ns-v ${cls || ''}">${val}</div></div>`; }

function renderNewOldPage() {
  document.querySelectorAll('#noSeg .seg').forEach(b => b.classList.toggle('active', b.dataset.seg === state.seg));
  // 切换到新店/存量店时滚动到顶部，防止看不到上方内容
  var pageEl = document.getElementById('page-newold');
  if (pageEl) { pageEl.scrollIntoView({ behavior: 'instant', block: 'start' }); }

  // ── 同比分析模式（独立视图） ──
  if (state.seg === 'yoy') { renderYoyAnalysisPage(); return; }
  if (state.seg === 'yoy25') { renderYoy25AnalysisPage(); return; }

  const base = filteredHotels();
  const newH = base.filter(isNewStore), oldH = base.filter(isOldStore);
  const selM = scopeMonths().map(m => m % 100);
  const newTag = selM.length === 1 ? (selM[0] + '月') : (selM[0] + '–' + selM[selM.length - 1] + '月');
  const segName = s => s === 'old' ? '存量店（2026年前）' : '新店（2026年' + newTag + '开业）';

  // 对比条：始终并排展示两组
  const cmp = document.getElementById('noCompare');
  const card = (title, hs, active) => {
    const a = groupAgg(hs);
    return `<div class="no-card ${active ? 'active' : ''}">
      <div class="no-card-h">${title}<span class="no-badge">${hs.length} 家</span></div>
      <div class="no-stats">
        ${noStat('管理费目标', fmtMoney(a.target))}
        ${noStat('管理费收取', fmtMoney(a.actual))}
        ${noStat('管理费完成率', pct(a.rate), rateCls(a.rate))}
        ${noStat('总营收', fmtMoney(a.rev))}
        ${noStat('OCC', pct(a.occ))}
        ${noStat('ADR', fmtMoney(a.adr, 1))}
        ${noStat('RevPAR', fmtMoney(a.revpar, 1))}
      </div></div>`;
  };
  cmp.innerHTML = card(segName('new'), newH, state.seg === 'new') + card(segName('old'), oldH, state.seg === 'old');

  const sel = state.seg === 'old' ? oldH : newH;
  const regionP = document.getElementById('p-no-region');
  const brandP = document.getElementById('p-no-brand');
  const dp = document.getElementById('noDrillPath');

  if (state.noDrill) {
    regionP.classList.add('hidden'); brandP.classList.add('hidden');
    const { dim, key } = state.noDrill;
    const sub = sel.filter(h => h[dim] === key);
    dp.innerHTML = `<span class="no-crumb">${segName(state.seg)}</span> › <span class="no-crumb">${dim === 'region' ? '区域' : '品牌'}：${key}</span> <a class="no-back" id="noBack">← 返回</a>`;
    document.getElementById('noHotelTag').textContent = `${sub.length} 家 · 点击行查看详情`;
    renderNoHotelTable(sub);
    const bk = document.getElementById('noBack');
    if (bk) bk.addEventListener('click', () => { state.noDrill = null; renderNewOldPage(); });
  } else {
    regionP.classList.remove('hidden'); brandP.classList.remove('hidden');
    dp.innerHTML = '';
    document.getElementById('noHotelTag').textContent = `${sel.length} 家 · 点击行查看详情`;
    renderNoRegionTable(sel);
    renderNoBrandTable(sel);
    renderNoHotelTable(sel);
    // 新店/存量店专属图表（带数据标签+完成率）
    renderNoCharts(sel);
  }
}

function renderNoHotelTable(hs) {
  const el = document.getElementById('tbl-no-hotel');
  if (!el) return;
  if (!hs.length) { el.innerHTML = '<div style="color:var(--muted2)">当前筛选下无门店</div>'; return; }
  const rows = hs.map(h => ({ h, a: aggHotel(h) }));
  const body = rows.map((r, i) => `
    <tr data-i="${i}">
      <td>${r.h.name}</td><td>${r.h.region}</td><td>${r.h.brand}</td>
      <td>${fmtMoney(r.a.target)}</td>
      <td>${fmtMoney(r.a.actual)}</td>
      <td>${ratePill(r.a.rate)}</td>
      <td>${fmtMoney(r.a.rev)}</td>
      <td>${pct(r.a.occ)}</td>
      <td>${fmtMoney(r.a.adr, 1)}</td>
      <td>${r.a.revpar == null ? '—' : fmtMoney(r.a.revpar, 1)}</td>
    </tr>`).join('');
  el.innerHTML = `<table class="dt"><thead><tr>
    <th>酒店</th><th>区域</th><th>品牌</th>
    <th>管理费目标</th><th>管理费收取</th><th>完成率</th>
    <th>总营收</th><th>OCC</th><th>ADR</th><th>RevPAR</th>
  </tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => openDrawer(rows[+tr.dataset.i].h)));
}

function renderNoRegionTable(sel) {
  const el = document.getElementById('tbl-no-region');
  if (!el) return;
  const rows = groupDim(sel, 'region');
  const body = rows.map((r, i) => `
    <tr data-i="${i}">
      <td>${r.key}</td><td>${r.count}</td>
      <td>${fmtMoney(r.target)}</td><td>${fmtMoney(r.actual)}</td>
      <td>${ratePill(r.rate)}</td><td>${fmtMoney(r.rev)}</td>
      <td>${pct(r.occ)}</td><td>${fmtMoney(r.adr, 1)}</td>
      <td>${r.revpar == null ? '—' : fmtMoney(r.revpar, 1)}</td>
    </tr>`).join('');
  el.innerHTML = `<table class="dt"><thead><tr>
    <th>区域</th><th>门店数</th><th>管理费目标</th><th>管理费收取</th><th>完成率</th>
    <th>总营收</th><th>OCC</th><th>ADR</th><th>RevPAR</th>
  </tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { state.noDrill = { dim: 'region', key: rows[+tr.dataset.i].key }; renderNewOldPage(); }));
}

function renderNoBrandTable(sel) {
  const el = document.getElementById('tbl-no-brand');
  if (!el) return;
  const rows = groupDim(sel, 'brand');
  const body = rows.map((r, i) => `
    <tr data-i="${i}">
      <td>${r.key}</td><td>${r.count}</td>
      <td>${fmtMoney(r.target)}</td><td>${fmtMoney(r.actual)}</td>
      <td>${ratePill(r.rate)}</td><td>${fmtMoney(r.rev)}</td>
      <td>${pct(r.occ)}</td><td>${fmtMoney(r.adr, 1)}</td>
      <td>${r.revpar == null ? '—' : fmtMoney(r.revpar, 1)}</td>
    </tr>`).join('');
  el.innerHTML = `<table class="dt"><thead><tr>
    <th>品牌</th><th>门店数</th><th>管理费目标</th><th>管理费收取</th><th>完成率</th>
    <th>总营收</th><th>OCC</th><th>ADR</th><th>RevPAR</th>
  </tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { state.noDrill = { dim: 'brand', key: rows[+tr.dataset.i].key }; renderNewOldPage(); }));
}

/* ---------- 新店/存量店图表（区域+品牌，带数据标签+完成率） ---------- */
function renderNoCharts(sel) {
  var chartsRow = document.getElementById('yoyChartsRow');
  if (!chartsRow) return;
  // 下钻时隐藏图表
  chartsRow.style.display = state.noDrill ? 'none' : '';

  // 区域图表：管理费达成 + 完成率
  _renderNoBarChart('chart-no-region', groupDim(sel, 'region'), '管理费达成对比（按区域）');
  // 品牌图表
  _renderNoBarChart('chart-no-brand', groupDim(sel, 'brand'), '管理费达成对比（按品牌）');
}

function _renderNoBarChart(containerId, rows, title) {
  var el = document.getElementById(containerId);
  if (!el) return;
  // 销毁旧实例（避免切换tab时内存泄漏/渲染冲突）
  if (el._noChart) { try { el._noChart.dispose(); } catch(e){} el._noChart = null; }
  if (el._yChart) { try { el._yChart.dispose(); } catch(e){} el._yChart = null; }
  el.innerHTML = '<div class="yct"></div>';
  var ct = el.querySelector('.yct');
  if (!ct || !echarts) { el.style.display = 'none'; return; }
  try {
    var w = ct.clientWidth || 400, hh = ct.clientHeight || 300;
    var chart = echarts.init(ct, null, { renderer: 'canvas', width: w, height: hh });
    var categories = rows.map(function(r){ return r.key; });
    var actuals = rows.map(function(r){ return r.actual || 0; });
    var targets = rows.map(function(r){ return r.target || 0; });
    var rates = rows.map(function(r){ return r.rate != null ? (r.rate * 100) : null; });

    chart.setOption({
      title:{ text:title, left:'center', top:2, textStyle:{fontSize:13,color:'#64748b'} },
      tooltip:{
        trigger:'axis', axisPointer:{type:'shadow'},
        formatter:function(params){
          var idx = params[0].dataIndex;
          var s = '<b>' + categories[idx] + '</b><br/>';
          s += '管理费达成: ' + fmtMoney(actuals[idx]) + '<br/>';
          s += '管理费目标: ' + fmtMoney(targets[idx]) + '<br/>';
          if (rates[idx] != null) s += '完成率: ' + rates[idx].toFixed(1) + '%';
          return s;
        }
      },
      legend:{ data:['管理费达成','完成率%'], bottom:0, textStyle:{fontSize:11} },
      grid:{ left:55, right:50, top:38, bottom:32 },
      xAxis:{ type:'category', data:categories, axisLabel:{ fontSize:10, rotate:20 } },
      yAxis:[
        { type:'value', name:'', axisLabel:{ fontSize:10, formatter:function(v){ return v>=10000?(v/10000).toFixed(1)+'万':String(v); } } },
        { type:'value', name:'完成率%', min:0, max:120, axisLabel:{ fontSize:10, formatter:'{value}%' }, splitLine:{ show:false } }
      ],
      series:[
        {
          name:'管理费达成', type:'bar', data:actuals,
          itemStyle:{ color:'#3b82f6' }, barMaxWidth:28,
          label:{
            show:true, position:'top', fontSize:10, color:'#334155',
            formatter:function(p){
              if(p.value == null) return '';
              var v = p.value;
              if(Math.abs(v) >= 100000000) return (v/100000000).toFixed(1)+'亿';
              if(v >= 10000) return (v/10000).toFixed(1)+'万';
              return String(Math.round(v));
            }
          }
        },
        {
          name:'完成率%', type:'line', yAxisIndex:1, data:rates,
          itemStyle:{ color:'#ef4444', borderColor:'#fff', borderWidth:1.5 },
          symbol:'circle', symbolSize:7,
          label:{ show:true, position:'top', fontSize:9, color:'#dc2626',
            formatter:function(p){ return p.value != null ? p.value.toFixed(1)+'%' : ''; } },
          lineStyle:{ width:2 }
        }
      ]
    });
    el._noChart = chart;
    setTimeout(function(){ if (chart && typeof chart.resize === 'function') chart.resize(); }, 160);
  } catch(e) { el.style.display = 'none'; }
}

/* ---------- 存量店同比分析（2026 vs 2025） ---------- */
function renderYoyAnalysisPage() {
  try {
  const base = filteredHotels().filter(isOldStore); // 仅存量店
  const cmp = document.getElementById('noCompare');
  const regionP = document.getElementById('p-no-region');
  const brandP = document.getElementById('p-no-brand');
  const dp = document.getElementById('noDrillPath');
  const hotelP = document.getElementById('p-no-hotel');

  // 同比页：按筛选月份区间对比去年同期（而非整年对比）
  const { curMonths, prevMonths } = yoyMonthSets();
  // 2026年数据用 groupAgg（与存量店tab一致，取年度列 h.target/h.actual）
  const a26 = groupAgg(base);
  // 2025年数据用 groupAggByYear（从月度累加，无年度列）
  const a25 = groupAggByYear(base, 2025, prevMonths);
  const periodLabel = yoyPeriodLabel(curMonths, prevMonths);
  cmp.innerHTML = `<div class="yoy-summary">
    <div class="yoy-card"><div class="yoy-card-h">存量店汇总（26年前） <span class="no-badge">${base.length} 家</span></div>
    <div class="yoy-period">${periodLabel ? ('同比区间：' + periodLabel) : ''}</div>
    <div class="yoy-stats">
      ${_yoyKpi('管理费目标', a26.target, a25.target)}
      ${_yoyKpi('管理费达成', a26.actual, a25.actual)}
      ${_yoyKpi('完成率', a26.rate, a25.rate, true)}
      ${_yoyKpi('总营收', a26.rev, a25.rev)}
      ${_yoyKpi('OCC', a26.occ, a25.occ, true)}
      ${_yoyKpi('ADR', a26.adr, a25.adr)}
      ${_yoyKpi('RevPAR', a26.revpar, a25.revpar)}
    </div></div></div>`;

  // 图表行：非下钻时显示
  var chartsRow = document.getElementById('yoyChartsRow');
  if (chartsRow) chartsRow.style.display = state.yoyDrill ? 'none' : '';

  if (state.yoyDrill) {
    regionP.classList.add('hidden'); brandP.classList.add('hidden');
    const { dim, key } = state.yoyDrill;
    const sub = base.filter(h => h[dim] === key);
    const dimLabel = dim === 'region' ? '区域' : '品牌';
    dp.innerHTML = `<span class="no-crumb">存量店同比分析（26年前）</span> › <span class="no-crumb">${dimLabel}：${key}</span> <a class="no-back" id="yoyBack" onclick="state.yoyDrill=null;renderYoyAnalysisPage();return false;">← 返回</a>`;
    hotelP.classList.remove('hidden');
    document.getElementById('noHotelTag').textContent = `${sub.length} 家 · 点击行查看详情`;
    renderYoyHotelTable(sub);
  } else {
    regionP.classList.remove('hidden'); brandP.classList.remove('hidden');
    dp.innerHTML = '';
    hotelP.classList.remove('hidden');
    document.getElementById('noHotelTag').textContent = `${base.length} 家 · 点击行查看门店明细`;
    // 注入同比值/率切换标签
    var dt = document.getElementById('yoyDiffToggleRegion');
    if (dt) dt.innerHTML = _yoyDiffToggleHtml();
    dt = document.getElementById('yoyDiffToggleBrand');
    if (dt) dt.innerHTML = _yoyDiffToggleHtml();
    renderYoyRegionTable(base);
    renderYoyBrandTable(base);
    renderYoyHotelTable(base);
  }
  } catch(e) { var cmp = document.getElementById('noCompare'); if(cmp) cmp.innerHTML = '<div style="color:red;padding:20px">同比页渲染错误: ' + e.message + '</div>'; }
}

/* ---------- 存量店（25年前开业）同比分析（2026 vs 2025） ---------- */
function renderYoy25AnalysisPage() {
  try {
  const base = filteredHotels().filter(isPre2025Store); // 仅25年前开业的存量店
  const cmp = document.getElementById('noCompare');
  const regionP = document.getElementById('p-no-region');
  const brandP = document.getElementById('p-no-brand');
  const dp = document.getElementById('noDrillPath');
  const hotelP = document.getElementById('p-no-hotel');

  // 同比页：按筛选月份区间对比去年同期
  const { curMonths, prevMonths } = yoyMonthSets();
  const a26 = groupAgg(base);
  const a25 = groupAggByYear(base, 2025, prevMonths);
  const periodLabel = yoyPeriodLabel(curMonths, prevMonths);
  cmp.innerHTML = `<div class="yoy-summary">
    <div class="yoy-card"><div class="yoy-card-h">存量店汇总（25年前） <span class="no-badge">${base.length} 家</span></div>
    <div class="yoy-period">${periodLabel ? ('同比区间：' + periodLabel) : ''}</div>
    <div class="yoy-stats">
      ${_yoyKpi('管理费目标', a26.target, a25.target)}
      ${_yoyKpi('管理费达成', a26.actual, a25.actual)}
      ${_yoyKpi('完成率', a26.rate, a25.rate, true)}
      ${_yoyKpi('总营收', a26.rev, a25.rev)}
      ${_yoyKpi('OCC', a26.occ, a25.occ, true)}
      ${_yoyKpi('ADR', a26.adr, a25.adr)}
      ${_yoyKpi('RevPAR', a26.revpar, a25.revpar)}
    </div></div></div>`;

  // 图表行
  var chartsRow = document.getElementById('yoyChartsRow');
  if (chartsRow) chartsRow.style.display = state.yoyDrill ? 'none' : '';

  if (state.yoyDrill) {
    regionP.classList.add('hidden'); brandP.classList.add('hidden');
    const { dim, key } = state.yoyDrill;
    const sub = base.filter(h => h[dim] === key);
    const dimLabel = dim === 'region' ? '区域' : '品牌';
    dp.innerHTML = `<span class="no-crumb">存量店同比分析（25年前）</span> › <span class="no-crumb">${dimLabel}：${key}</span> <a class="no-back" id="yoyBack" onclick="state.yoyDrill=null;renderYoy25AnalysisPage();return false;">← 返回</a>`;
    hotelP.classList.remove('hidden');
    document.getElementById('noHotelTag').textContent = `${sub.length} 家 · 点击行查看详情`;
    renderYoyHotelTable(sub);
  } else {
    regionP.classList.remove('hidden'); brandP.classList.remove('hidden');
    dp.innerHTML = '';
    hotelP.classList.remove('hidden');
    document.getElementById('noHotelTag').textContent = `${base.length} 家 · 点击行查看门店明细`;
    var dt = document.getElementById('yoyDiffToggleRegion');
    if (dt) dt.innerHTML = _yoyDiffToggleHtml();
    dt = document.getElementById('yoyDiffToggleBrand');
    if (dt) dt.innerHTML = _yoyDiffToggleHtml();
    renderYoyRegionTable(base);
    renderYoyBrandTable(base);
    renderYoyHotelTable(base);
  }
  } catch(e) { var cmp = document.getElementById('noCompare'); if(cmp) cmp.innerHTML = '<div style="color:red;padding:20px">同比页(25年前)渲染错误: ' + e.message + '</div>'; }
}

function _yoyKpi(label, v26, v25, isPct) {
  const diff = (v26 != null && v25 != null) ? v26 - v25 : null;
  const rate = (v26 != null && v25 != null && v25 !== 0) ? (v26 - v25) / Math.abs(v25) : null;
  const fmtV = isPct ? pct : fmtMoney;
  const v1 = isPct ? (v => (v != null ? (v * 100).toFixed(1) + '%' : '—')) : fmtMoney;
  const cls = rate == null ? '' : rate >= 0 ? 'yoy-up' : 'yoy-down';
  const arrow = rate == null ? '' : (rate >= 0 ? '↑' : '↓');
  return `<div class="ykpi"><div class="ykpi-l">${label}</div><div class="ykpi-v">
    <div class="ykpi-row"><span>2026</span><strong>${v1(v26)}</strong></div>
    <div class="ykpi-row"><span>2025</span><strong>${v1(v25)}</strong></div>
    <div class="ykpi-diff ${cls}">${arrow}${diff != null ? (isPct ? ((diff * 100).toFixed(2) + 'pp') : fmtMoney(diff)) : '—'} (${rate != null ? (rate >= 0 ? '+' : '') + (rate * 100).toFixed(1) + '%' : '—'})</div></div></div>`;
}

/* 由当前月份筛选推导同比对比月份集合
   主对比年 = 筛选月份中的最大年份（通常为 2026）；
   当前年月份 = 筛选中属于主对比年的月份；
   去年同期 = 同一批月份前移一年（m-100，YYYYMM 一年=100）。
   例：筛选 2026年1-6月 → curMonths=[202601..202606]，prevMonths=[202501..202506]。 */
function yoyMonthSets() {
  const ms = scopeMonths();
  const years = [...new Set(ms.map(m => Math.floor(m / 100)))];
  let primaryYear = Math.max(...years);
  let curMonths = ms.filter(m => Math.floor(m / 100) === primaryYear);
  if (!curMonths.length && years.length) {
    primaryYear = years[years.length - 1];
    curMonths = ms.filter(m => Math.floor(m / 100) === primaryYear);
  }
  const prevMonths = curMonths.map(m => m - 100);
  return { curMonths, prevMonths, primaryYear };
}

function yoyPeriodLabel(curMonths, prevMonths) {
  if (!curMonths.length) return '';
  const fmt = m => (Math.floor(m / 100)) + '年' + (m % 100) + '月';
  const f = curMonths[0], l = curMonths[curMonths.length - 1];
  const pf = prevMonths[0], pl = prevMonths[prevMonths.length - 1];
  const cur = (f === l) ? fmt(f) : (fmt(f) + '~' + fmt(l));
  const prev = (pf === pl) ? fmt(pf) : (fmt(pf) + '~' + fmt(pl));
  return cur + ' 对比 ' + prev;
}

function _yoyRow(h) {
  var curMs = yoyMonthSets(), prevMs = curMs.prevMonths;
  // 2026年用 aggHotel（与存量店tab一致，取年度列）
  var a26 = aggHotel(h);
  // 2025年用 aggHotelByYear（从月度累加），null防护
  var a25 = aggHotelByYear(h, 2025, prevMs);
  if (!a25 || typeof a25 !== 'object') a25 = { target:0, actual:0, rate:null, rev:0, occ:null, adr:null, revpar:null };
  if (typeof a26 !== 'object' || !a26) a26 = { target:0, actual:0, rate:null, rev:0, occ:null, adr:null, revpar:null };
  return { h, a26, a25 };
}

function _yoyChange(cur, prev) {
  if (cur == null || prev == null) return { val: null, rate: null };
  return { val: cur - prev, rate: prev !== 0 ? (cur - prev) / Math.abs(prev) : null };
}
// 根据当前模式格式化同比差值列：'value'=金额/pp值, 'rate'=百分比
function _yoyDiffHtml(change, isPct) {
  if (!change || change.val == null && change.rate == null) return '—';
  var cls = change.rate != null ? (change.rate >= 0 ? 'yoy-up' : 'yoy-down') : '';
  if (_yoyDiffMode === 'rate') {
    return '<span class="' + cls + '">' + (change.rate != null ? ((change.rate >= 0 ? '+' : '') + (change.rate * 100).toFixed(1) + '%') : '—') + '</span>';
  }
  // value mode
  if (isPct) {
    return '<span class="' + cls + '">' + (change.val != null ? (change.val * 100).toFixed(1) + 'pp' : '—') + '</span>';
  }
  return '<span class="' + cls + '">' + (change.val != null ? fmtMoney(change.val) : '—') + '</span>';
}
// 格式化同比率列（始终显示百分比，红涨绿跌）
function _yoyRateHtml(change) {
  if (!change || change.rate == null) return '—';
  var cls = change.rate >= 0 ? 'yoy-up' : 'yoy-down';
  return '<span class="' + cls + '">' + (change.rate >= 0 ? '+' : '') + (change.rate * 100).toFixed(1) + '%' + '</span>';
}
// 合并差值+同比%到同一单元格里（差值在上 / 同比%在下）
function _yoyDiffRateHtml(change, isPct) {
  var diff = _yoyDiffHtml(change, isPct);
  var rate = _yoyRateHtml(change);
  if (diff === '—' && rate === '—') return '—';
  return diff + (rate !== '—' ? '<br><small style="opacity:.85">' + rate + '</small>' : '');
}
// 同比值/率切换标签HTML
function _yoyDiffToggleHtml() {
  return '<span style="font-size:11.5px;margin-left:8px">' +
    '<label style="cursor:pointer;margin-right:6px"><input type="radio" name="yoyDiffMode" value="value"' + (_yoyDiffMode==='value'?' checked':'') + ' onchange="_yoyDiffMode=\'value\';renderYoyAnalysisPage();"> 同比值</label>' +
    '<label style="cursor:pointer"><input type="radio" name="yoyDiffMode" value="rate"' + (_yoyDiffMode==='rate'?' checked':'') + ' onchange="_yoyDiffMode=\'rate\';renderYoyAnalysisPage();"> 同比率</label>' +
    '</span>';
}

/* 同比页右侧柱状图：26 vs 25 对比 */
function _renderYoyBarChart(containerId, categories, data26, data25, title) {
  var el = document.getElementById(containerId);
  if (!el) return;
  // 销毁旧实例（避免切换tab时内存泄漏/渲染冲突）
  if (el._yChart) { try { el._yChart.dispose(); } catch(e){} el._yChart = null; }
  if (el._noChart) { try { el._noChart.dispose(); } catch(e){} el._noChart = null; }
  el.innerHTML = '<div class="yct"></div>';
  var ct = el.querySelector('.yct');
  if (!ct || !echarts) { el.style.display = 'none'; return; }
  try {
    var w = ct.clientWidth || 400, hh = ct.clientHeight || 280;
    // 计算同比率
    var rates = data26.map(function(v, i) {
      var p = data25[i];
      if (v == null || p == null || p === 0) return null;
      return (v - p) / Math.abs(p);
    });
    var chart = echarts.init(ct, null, { renderer: 'canvas', width: w, height: hh });
    chart.setOption({
      title:{ text:title, left:'center', top:0, textStyle:{fontSize:13,color:'#64748b'} },
      tooltip:{ trigger:'axis', axisPointer:{type:'shadow'},
        formatter:function(params){
          var idx = params[0].dataIndex;
          var s = '<b>' + categories[idx] + '</b><br/>';
          s += '2026: ' + fmtMoney(data26[idx]) + '<br/>';
          s += '2025: ' + fmtMoney(data25[idx]) + '<br/>';
          if (rates[idx] != null) s += '同比: ' + (rates[idx] >= 0 ? '+' : '') + (rates[idx] * 100).toFixed(1) + '%';
          return s;
        }
      },
      legend:{ data:['2026','2025','同比%'], bottom:0, textStyle:{fontSize:11} },
      grid:{ left:55, right:50, top:36, bottom:28 },
      xAxis:{ type:'category', data:categories, axisLabel:{ fontSize:10, rotate:20 } },
      yAxis:[
        { type:'value', axisLabel:{ fontSize:10, formatter:function(v){ return v>=10000?(v/10000).toFixed(1)+'万':String(v); } } },
        { type:'value', name:'', min:null, max:null, axisLabel:{ fontSize:10, formatter:function(v){ return v+'%'; } }, splitLine:{ show:false } }
      ],
      series:[
        { name:'2026', type:'bar', data:data26, itemStyle:{ color:'#3b82f6' }, barMaxWidth:22,
          label:{ show:true, position:'top', fontSize:9, color:'#334155',
            formatter:function(p){ if(p.value==null)return''; var v=p.value; if(Math.abs(v)>=100000000)return(v/100000000).toFixed(1)+'亿';if(v>=10000)return(v/10000).toFixed(1)+'万';return String(Math.round(v));} }
        },
        { name:'2025', type:'bar', data:data25, itemStyle:{ color:'#94a3b8' }, barMaxWidth:22,
          label:{ show:true, position:'top', fontSize:9, color:'#64748b',
            formatter:function(p){ if(p.value==null)return''; var v=p.value; if(Math.abs(v)>=100000000)return(v/100000000).toFixed(1)+'亿';if(v>=10000)return(v/10000).toFixed(1)+'万';return String(Math.round(v));} }
        },
        { name:'同比%', type:'line', yAxisIndex:1, data:rates,
          itemStyle:{ color:'#ef4444', borderColor:'#fff', borderWidth:1.5 },
          symbol:'circle', symbolSize:6,
          label:{ show:true, position:'top', fontSize:8, color:'#dc2626',
            formatter:function(p){ return p.value != null ? (p.value >= 0 ? '+':'') + (p.value * 100).toFixed(1) + '%' : ''; }
          },
          lineStyle:{ width:2, type:'solid' }
        }
      ]
    });
    el._yChart = chart;
    // 容器初始可能 0 尺寸（刚切页），延迟 resize 一次
    setTimeout(function(){ if (chart && typeof chart.resize === 'function') chart.resize(); }, 160);
  } catch(e) { el.style.display = 'none'; }
}

function renderYoyRegionTable(hs) {
  const el = document.getElementById('tbl-no-region');
  if (!el) return;
  const { curMonths, prevMonths } = yoyMonthSets();
  const regions = {};
  hs.forEach(h => { const k = h.region || '未知'; (regions[k] = regions[k] || []).push(h); });
  const rows = Object.entries(regions).map(([key, list]) => {
    const a26 = groupAgg(list), a25 = groupAggByYear(list, 2025, prevMonths);
    return { key, count: list.length, a26, a25 };
  }).sort((a, b) => b.a26.actual - a.a26.actual);

  // 第三列标题：同比值模式=差值，同比率模式=同比%
  var diffLab = _yoyDiffMode === 'rate' ? '同比%' : '差值';

  const body = rows.map((r, i) => {
    const t = _yoyChange(r.a26.target, r.a25.target);
    const c = _yoyChange(r.a26.actual, r.a25.actual);
    const rv = _yoyChange(r.a26.rev, r.a25.rev);
    const oc = _yoyChange(r.a26.occ, r.a25.occ);
    const ad = _yoyChange(r.a26.adr, r.a25.adr);
    const rp = _yoyChange(r.a26.revpar, r.a25.revpar);
    var ci = 0;
    var cls = function(){ return ' class="'+_YC_CLASSES[ci++]+'"'; };
    return `<tr data-i="${i}">
      <td>${r.key}</td><td>${r.count}</td>
      <td${cls()}>${fmtMoney(r.a26.target)}</td><td${cls()}>${fmtMoney(r.a25.target)}</td><td${cls()}>${_yoyDiffRateHtml(t, false)}</td>
      <td${cls()}>${fmtMoney(r.a26.actual)}</td><td${cls()}>${fmtMoney(r.a25.actual)}</td><td${cls()}>${_yoyDiffRateHtml(c, false)}</td>
      <td${cls()}>${fmtMoney(r.a26.rev)}</td><td${cls()}>${fmtMoney(r.a25.rev)}</td><td${cls()}>${_yoyDiffRateHtml(rv, false)}</td>
      <td${cls()}>${pct(r.a26.occ)}</td><td${cls()}>${pct(r.a25.occ)}</td><td${cls()}>${_yoyDiffRateHtml(oc, true)}</td>
      <td${cls()}>${fmtMoney(r.a26.adr, 1)}</td><td${cls()}>${fmtMoney(r.a25.adr, 1)}</td><td${cls()}>${_yoyDiffRateHtml(ad, false)}</td>
      <td${cls()}>${r.a26.revpar == null ? '—' : fmtMoney(r.a26.revpar, 1)}</td><td${cls()}>${r.a25.revpar == null ? '—' : fmtMoney(r.a25.revpar, 1)}</td><td${cls()}>${_yoyDiffRateHtml(rp, false)}</td>
    </tr>`;
  }).join('');

  // 表头：第一行=类别名（colspan），第二行=子标题（居中），每列带类别class
  var h1 = '<th rowspan="2">区域</th><th rowspan="2">门店数</th>';
  var h2 = '';
  _YC_GROUPS.forEach(function(g){
    h1 += '<th colspan="' + g[1] + '" class="yc-hd ' + g[2] + '">' + g[0] + '</th>';
  });
  // 子标题内容（每组 3 列：26 / 25 / 差值(含同比%)）
  var subs = [
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值'
  ];
  h2 = subs.map(function(s,i){ return '<th class="'+_YC_CLASSES[i]+'">'+s+'</th>'; }).join('');

  el.innerHTML = `<table class="dt yoy-tb"><thead><tr>${h1}</tr><tr>${h2}</tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { state.yoyDrill = { dim: 'region', key: rows[+tr.dataset.i].key }; renderYoyAnalysisPage(); }));

  // 右侧图表：区域达成对比柱状图
  _renderYoyBarChart('chart-no-region', rows.map(function(r){ return r.key; }),
    rows.map(function(r){ return r.a26.actual || 0; }),
    rows.map(function(r){ return r.a25.actual || 0; }),
    '管理费达成对比');
}

function renderYoyBrandTable(hs) {
  const el = document.getElementById('tbl-no-brand');
  if (!el) return;
  const { curMonths, prevMonths } = yoyMonthSets();
  const brands = {};
  hs.forEach(h => { const k = h.brand || '未知'; (brands[k] = brands[k] || []).push(h); });
  const rows = Object.entries(brands).map(([key, list]) => {
    const a26 = groupAgg(list), a25 = groupAggByYear(list, 2025, prevMonths);
    return { key, count: list.length, a26, a25 };
  }).sort((a, b) => b.a26.actual - a.a26.actual);

  const body = rows.map((r, i) => {
    const tc = _yoyChange(r.a26.target, r.a25.target);
    const ac = _yoyChange(r.a26.actual, r.a25.actual);
    return `<tr data-i="${i}">
      <td>${r.key}</td><td>${r.count}</td>
      <td class="yc-tgt">${fmtMoney(r.a26.target)}</td><td class="yc-tgt">${fmtMoney(r.a25.target)}</td><td class="yc-tgt">${_yoyDiffRateHtml(tc, false)}</td>
      <td class="yc-act">${fmtMoney(r.a26.actual)}</td><td class="yc-act">${fmtMoney(r.a25.actual)}</td><td class="yc-act">${_yoyDiffRateHtml(ac, false)}</td>
    </tr>`;
  }).join('');
  el.innerHTML = `<table class="dt yoy-tb"><thead><tr>
    <th>品牌</th><th>门店数</th>
    <th colspan="3" class="yc-hd yc-tgt">管理费目标</th><th colspan="3" class="yc-hd yc-act">管理费达成</th>
    </tr><tr>
    <th></th><th></th>
    <th class="yc-tgt">26</th><th class="yc-tgt">25</th><th class="yc-tgt">差值</th>
    <th class="yc-act">26</th><th class="yc-act">25</th><th class="yc-act">差值</th>
    </tr></thead><tbody>${body}</tbody></table>`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => { state.yoyDrill = { dim: 'brand', key: rows[+tr.dataset.i].key }; renderYoyAnalysisPage(); }));

  // 右侧图表：品牌达成对比柱状图
  _renderYoyBarChart('chart-no-brand', rows.map(function(r){ return r.key; }),
    rows.map(function(r){ return r.a26.actual || 0; }),
    rows.map(function(r){ return r.a25.actual || 0; }),
    '品牌达成对比');
}

function renderYoyHotelTable(hs) {
  const el = document.getElementById('tbl-no-hotel');
  if (!el) return;
  if (!hs.length) { el.innerHTML = '<div style="color:var(--muted2)">当前筛选下无门店</div>'; return; }
  const rows = hs.map(h => ({ ..._yoyRow(h), idx: hs.indexOf(h) }));

  // 格式化辅助：0或null统一显示为"—"
  const fv = function(v, isMoney, decimals) {
    if (v == null || v === 0) return '—';
    return isMoney ? fmtMoney(v, decimals) : (decimals ? v.toFixed(decimals) : v);
  };
  const fPct = function(v) { return v == null ? '—' : pct(v); };

  const body = rows.map((r, i) => {
    const tc = _yoyChange(r.a26.target, r.a25.target);
    const ac = _yoyChange(r.a26.actual, r.a25.actual);
    const rv = _yoyChange(r.a26.rev, r.a25.rev);
    const oc = _yoyChange(r.a26.occ, r.a25.occ);
    const ad = _yoyChange(r.a26.adr, r.a25.adr);
    const rp = _yoyChange(r.a26.revpar, r.a25.revpar);
    const dc = function(d, r2, isPct) {
      var v = d.val != null ? (isPct ? ((d.val * 100).toFixed(1) + 'pp') : fmtMoney(d.val)) : '—';
      var rt = d.rate != null ? ((d.rate >= 0 ? '+' : '') + (d.rate * 100).toFixed(1) + '%') : '';
      return '<span class="nm">' + v + '</span>' + (rt ? '<br><small class="' + (d.rate >= 0 ? 'yoy-up' : 'yoy-down') + '">' + rt + '</small>' : '—');
    };
    var ci = 0;
    var cls = function(){ return ' class="nm '+_YC_CLASSES[ci++]+'"'; };
    return `<tr data-i="${i}" style="cursor:pointer" onclick="openDrawer(rows[${i}].h)">
      <td title="${r.h.name}" style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.h.name}</td>
      <td>${r.h.region}</td><td>${r.h.brand}</td>
      <td${cls()}>${fv(r.a26.target,true)}</td><td${cls()}>${fv(r.a25.target,true)}</td><td${cls()}>${_yoyDiffRateHtml(tc,false)}</td>
      <td${cls()}>${fv(r.a26.actual,true)}</td><td${cls()}>${fv(r.a25.actual,true)}</td><td${cls().replace('nm','')}${ac.rate!=null?(ac.rate>=0?' yoy-up':' yoy-down'):''}">${_yoyDiffRateHtml(ac,false)}</td>
      <td${cls()}>${fv(r.a26.rev,true)}</td><td${cls()}>${fv(r.a25.rev,true)}</td><td${cls()}>${_yoyDiffRateHtml(rv,false)}</td>
      <td${cls()}>${fPct(r.a26.occ)}</td><td${cls()}>${fPct(r.a25.occ)}</td><td${cls()}>${_yoyDiffRateHtml(oc,true)}</td>
      <td${cls()}>${fv(r.a26.adr,true,1)}</td><td${cls()}>${fv(r.a25.adr,true,1)}</td><td${cls()}>${_yoyDiffRateHtml(ad,false)}</td>
      <td${cls()}>${fv(r.a26.revpar,true,1)}</td><td${cls()}>${fv(r.a25.revpar,true,1)}</td><td${cls()}>${_yoyDiffRateHtml(rp,false)}</td>
    </tr>`;
  }).join('');
  var h1 = '<th rowspan="2">酒店</th><th rowspan="2">区域</th><th rowspan="2">品牌</th>';
  var h2 = '';
  _YC_GROUPS.forEach(function(g){
    h1 += '<th colspan="' + g[1] + '" class="yc-hd ' + g[2] + '">' + g[0] + '</th>';
    for(var i=0;i<g[1];i++) h2 += '<th class="' + g[2] + '">';
  });
  // 子标题内容（每组 3 列：26 / 25 / 差值(含同比%)）
  var subs = [
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值',
    '26','25','差值'
  ];
  h2 = subs.map(function(s,i){ return '<th class="'+_YC_CLASSES[i]+'">'+s+'</th>'; }).join('');

  el.innerHTML = `<table class="dt yoy-tb"><thead><tr>${h1}</tr><tr>${h2}</tr></thead><tbody>${body}</tbody></table>`;
  // 绑定行点击 → 打开单店抽屉
  el.querySelectorAll('tbody tr').forEach(function(tr){
    tr.addEventListener('click', function(e){
      e.stopPropagation();
      var idx = +this.dataset.i;
      if(rows[idx]) openDrawer(rows[idx].h);
    });
  });
}

function renderAll() {
  if (state.page === 'home') renderKPI();
  renderPage();
  updateDrillPath();
}

/* ---------- wire up ---------- */
function syncFilterUI() {
  document.getElementById('fYear').value = state.year;
  updateMselLabel('fMonth', state.month);
  document.getElementById('fStatus').value = state.status;
  syncOpenMonthLabel();
  document.getElementById('fHotel').value = state.search;
  updateMselLabel('fRegion', state.regions);
  updateMselLabel('fBrand', state.brands);
  // sync multiselect checkbox states
  syncChecks('popRegion', state.regions);
  syncChecks('popBrand', state.brands);
  syncChecks('popMonth', state.month);
  syncOpenMonthChecks();
}
function syncChecks(popId, arr) {
  document.getElementById(popId).querySelectorAll('input').forEach(cb => cb.checked = arr.includes(cb.value));
}

/* 获取指定年份的月份列表（从 ALL_MONTHS 中过滤） */
function getYearMonths(year) {
  return ALL_MONTHS.filter(m => Math.floor(m / 100) === year);
}

/* 按当前 state.year 重建月份多选下拉 */
function rebuildMonthFilter() {
  const pop = document.getElementById('popMonth');
  if (!pop) return;
  const items = getYearMonths(state.year).map(String);
  // 防御：确保 state.month 为数组（历史可能为字符串 'all'）
  if (!Array.isArray(state.month)) state.month = [];
  const yearSet = new Set(items);
  state.month = state.month.filter(m => yearSet.has(m));
  pop.innerHTML = items.map(v => `<label class="pop-row"><input type="checkbox" value="${v}">${monthLabel(+v)}</label>`).join('')
    + `<div class="pop-actions"><button data-act="all">全选</button><button data-act="clear">清空</button></div>`;
  pop.querySelectorAll('input').forEach(cb => cb.addEventListener('change', () => {
    state.month = [...pop.querySelectorAll('input:checked')].map(c => c.value);
    updateMselLabel('fMonth', state.month);
    renderAll();
  }));
  pop.querySelectorAll('.pop-actions button').forEach(b => b.addEventListener('click', () => {
    const all = b.dataset.act === 'all';
    pop.querySelectorAll('input').forEach(cb => cb.checked = all);
    state.month = all ? items.slice() : [];
    updateMselLabel('fMonth', state.month);
    renderAll();
  }));
  syncChecks('popMonth', state.month);
  updateMselLabel('fMonth', state.month);
  // 确保按钮 click 事件（每次重建都重绑，防丢失）
  bindMselToggle('fMonth', 'popMonth');
}

/* ---------- 开业时间多选控件（参考经营日历的年度-月份网格） ---------- */
let _openMonthSet = {};
function getOpenMonths() {
  const set = {};
  D.hotels.forEach(h => {
    const open = h.open;
    if (!open) return;
    const ym = open.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(ym)) set[ym] = true;
  });
  return set;
}
function syncOpenMonthLabel() {
  const btn = document.getElementById('fOpenMonth');
  if (!btn) return;
  const txt = btn.querySelector('.msel-txt');
  const n = (state.openMonths || []).length;
  txt.textContent = n === 0 ? '全部' : (n <= 2 ? state.openMonths.slice().sort().join('、') : '已选 ' + n + ' 个月');
}
function syncOpenMonthChecks() {
  const pop = document.getElementById('popOpenMonth');
  if (!pop) return;
  const sel = {};
  (state.openMonths || []).forEach(m => { sel[m] = true; });
  Object.keys(_openMonthSet).forEach(ym => {
    const cb = pop.querySelector('input[data-ym="' + ym + '"]');
    if (cb) { cb.checked = !!sel[ym]; cb.parentNode.classList.toggle('checked', !!sel[ym]); }
  });
  // 年份复选框：全选/半选
  const years = [...new Set(Object.keys(_openMonthSet).map(m => m.slice(0, 4)))].sort();
  years.forEach(y => {
    let yAll = true, yAny = false;
    for (let m = 1; m <= 12; m++) {
      const ym = y + '-' + ('0' + m).slice(-2);
      if (!_openMonthSet[ym]) continue;
      if (sel[ym]) yAny = true; else yAll = false;
    }
    const ycb = pop.querySelector('input[data-year="' + y + '"]');
    if (ycb) { ycb.checked = yAny; ycb.indeterminate = yAny && !yAll; }
  });
  syncOpenMonthLabel();
}
function initOpenMonthFilter() {
  const btn = document.getElementById('fOpenMonth'), pop = document.getElementById('popOpenMonth');
  if (!btn || !pop) return;
  _openMonthSet = getOpenMonths();
  const yearSet = {};
  Object.keys(_openMonthSet).forEach(m => { yearSet[m.slice(0, 4)] = true; });
  const years = Object.keys(yearSet).sort().reverse();
  if (years.length === 0) {
    btn.disabled = true;
    btn.querySelector('.msel-txt').textContent = '无数据';
    pop.innerHTML = '<div class="pop-row" style="color:#94a3b8">未找到开业时间</div>';
    return;
  }

  pop.innerHTML = '<div class="pop-actions pop-actions-top"><button data-act="all">全选</button><button data-act="clear">清空</button><button data-act="invert">反选</button></div>' +
    years.map(y => {
      let monthsHtml = '';
      for (let m = 1; m <= 12; m++) {
        const ym = y + '-' + ('0' + m).slice(-2);
        if (!_openMonthSet[ym]) continue;
        monthsHtml += '<label data-ym="' + ym + '"><input type="checkbox" data-ym="' + ym + '" value="' + ym + '">' + m + '月</label>';
      }
      return '<div class="cal-open-year"><label><input type="checkbox" data-year="' + y + '" value="' + y + '">' + y + '年</label></div>' +
        '<div class="cal-open-months">' + monthsHtml + '</div>';
    }).join('');

  // 年份切换
  pop.querySelectorAll('input[data-year]').forEach(ycb => {
    ycb.addEventListener('change', () => {
      const y = ycb.value, add = ycb.checked;
      for (let m = 1; m <= 12; m++) {
        const ym = y + '-' + ('0' + m).slice(-2);
        if (!_openMonthSet[ym]) continue;
        const idx = state.openMonths.indexOf(ym);
        if (add && idx < 0) state.openMonths.push(ym);
        else if (!add && idx >= 0) state.openMonths.splice(idx, 1);
      }
      syncOpenMonthChecks(); renderAll();
    });
  });
  // 月份切换
  pop.querySelectorAll('input[data-ym]').forEach(cb => {
    cb.addEventListener('change', () => {
      const ym = cb.value, idx = state.openMonths.indexOf(ym);
      if (cb.checked && idx < 0) state.openMonths.push(ym);
      else if (!cb.checked && idx >= 0) state.openMonths.splice(idx, 1);
      syncOpenMonthChecks(); renderAll();
    });
  });
  // 全选/清空/反选
  pop.querySelectorAll('.pop-actions button').forEach(b => {
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      const allMonths = Object.keys(_openMonthSet).sort();
      if (act === 'all') {
        const existing = {};
        state.openMonths.forEach(m => { existing[m] = true; });
        allMonths.forEach(m => { if (!existing[m]) state.openMonths.push(m); });
      } else if (act === 'clear') {
        state.openMonths = [];
      } else if (act === 'invert') {
        const selected = {};
        state.openMonths.forEach(m => { selected[m] = true; });
        state.openMonths = allMonths.filter(m => !selected[m]);
      }
      syncOpenMonthChecks(); renderAll();
    });
  });

  bindMselToggle('fOpenMonth', 'popOpenMonth');
  syncOpenMonthChecks();
}

/* 通用：为 msel 按钮绑定 toggle 弹窗事件 */
function bindMselToggle(btnId, popId) {
  var btn = document.getElementById(btnId);
  var pop = document.getElementById(popId);
  if (!btn || !pop) return;
  // 移除旧绑定（用 replaceNode trick 或直接覆盖 onclick）
  // 最简方案：用标志位防重复，首次绑后不再重复（addEventListener 重复不致命但浪费）
  if (btn._mselBound) return;
  btn._mselBound = true;
  btn.addEventListener('click', function(e) {
    e.stopPropagation();
    document.querySelectorAll('.msel-pop').forEach(function(p) { if (p.id !== popId) p.classList.remove('open'); });
    pop.classList.toggle('open');
  });
  pop.addEventListener('click', function(e) { e.stopPropagation(); });
}

document.getElementById('fYear').addEventListener('change', e => { 
  state.year = +e.target.value; 
  rebuildMonthFilter();
  renderAll(); 
});
document.getElementById('fStatus').addEventListener('change', e => { state.status = e.target.value; renderAll(); });
document.getElementById('fHotel').addEventListener('input', e => { state.search = e.target.value.trim(); renderAll(); });
document.getElementById('regionTrendSel').addEventListener('change', e => {
  chartRegionTrend('ch-regionTrend', filteredHotels(), e.target.value);
});
/* 导航：父组（集团经营首页）点击进入首页并切换下拉；caret 单独切换；子项/独立项各自跳转 */
document.querySelector('.nav-parent').addEventListener('click', e => {
  const grp = e.currentTarget.closest('.nav-group');
  if (e.target.classList.contains('caret')) { grp.classList.toggle('open'); return; }   // 仅展开/收起
  const opening = !grp.classList.contains('open');
  gotoPage('home');
  grp.classList.toggle('open', opening);
});
document.querySelectorAll('.nav-sub .nav-item').forEach(n => n.addEventListener('click', () => gotoPage(n.dataset.page)));
document.querySelectorAll('.nav > .nav-item:not(.nav-parent)').forEach(n => n.addEventListener('click', () => gotoPage(n.dataset.page)));
document.querySelectorAll('#noSeg .seg').forEach(b => b.addEventListener('click', () => {
  state.seg = b.dataset.seg; state.noDrill = null; renderNewOldPage();
}));
/* 客源结构分析：月度 / 临时对比 粒度切换 */
{ const gsel = document.getElementById('gsGranularity'); if (gsel) gsel.addEventListener('change', () => { if (state.page === 'guest') renderPage(); }); }
document.getElementById('btnReset').addEventListener('click', () => {
  state.month = []; state.regions = []; state.brands = []; state.search = ''; state.status = 'all'; state.openMonths = [];
  state.seg = 'new'; state.noDrill = null; state.yoyDrill = null;
  syncFilterUI(); renderAll();
});
document.getElementById('btnExcel').addEventListener('click', exportExcelNow);
document.getElementById('btnPdf').addEventListener('click', () => window.print());

/* region trend select options */
(function fillRegionTrend() {
  const sel = document.getElementById('regionTrendSel');
  sel.innerHTML = '<option value="all">全部区域</option>' + REGIONS.map(r => `<option value="${r}">${r}</option>`).join('');
})();

/* init — 月份按初始年份过滤；开业时间多选初始化 */
rebuildMonthFilter();
initOpenMonthFilter();

/* 区域筛选：自包含初始化（含按钮绑定，不依赖 buildMulti） */
(function initRegionFilter() {
  const pop = document.getElementById('popRegion');
  if (!pop) return;
  pop.innerHTML = REGIONS.map(v => `<label class="pop-row"><input type="checkbox" value="${v}">${v}</label>`).join('')
    + `<div class="pop-actions"><button data-act="all">全选</button><button data-act="clear">清空</button></div>`;
  pop.querySelectorAll('input').forEach(cb => cb.addEventListener('change', () => {
    state.regions = [...pop.querySelectorAll('input:checked')].map(c => c.value);
    updateMselLabel('fRegion', state.regions);
    renderAll();
  }));
  pop.querySelectorAll('.pop-actions button').forEach(b => b.addEventListener('click', () => {
    const all = b.dataset.act === 'all';
    pop.querySelectorAll('input').forEach(cb => cb.checked = all);
    state.regions = all ? REGIONS.slice() : [];
    updateMselLabel('fRegion', state.regions);
    renderAll();
  }));
  bindMselToggle('fRegion', 'popRegion');
})();

/* 品牌筛选：自包含初始化（含按钮绑定） */
(function initBrandFilter() {
  const pop = document.getElementById('popBrand');
  if (!pop) return;
  pop.innerHTML = BRANDS.map(v => `<label class="pop-row"><input type="checkbox" value="${v}">${v}</label>`).join('')
    + `<div class="pop-actions"><button data-act="all">全选</button><button data-act="clear">清空</button></div>`;
  pop.querySelectorAll('input').forEach(cb => cb.addEventListener('change', () => {
    state.brands = [...pop.querySelectorAll('input:checked')].map(c => c.value);
    updateMselLabel('fBrand', state.brands);
    renderAll();
  }));
  pop.querySelectorAll('.pop-actions button').forEach(b => b.addEventListener('click', () => {
    const all = b.dataset.act === 'all';
    pop.querySelectorAll('input').forEach(cb => cb.checked = all);
    state.brands = all ? BRANDS.slice() : [];
    updateMselLabel('fBrand', state.brands);
    renderAll();
  }));
  bindMselToggle('fBrand', 'popBrand');
})();

// 上传新月份后，重建全局月份筛选器（使用稳定的 ym 值，按当前年份过滤）
function dmRefreshMonthFilter() {
  rebuildMonthFilter();
}
syncFilterUI();
// 安全网：确保所有 msel 按钮都有 click toggle 绑定（buildMulti 内部可能因时序遗漏）
bindMselToggle('fMonth', 'popMonth');
bindMselToggle('fRegion', 'popRegion');
bindMselToggle('fBrand', 'popBrand');
gotoPage('home');
// 防护：确保抽屉遮罩层处于关闭状态（避免遮挡页面点击）
var dm = document.getElementById('drawerMask');
if (dm) dm.classList.remove('open');
var dw = document.getElementById('drawer');
if (dw) dw.classList.remove('open');
const opSrc = META.opsSource ? (' ｜ 实际经营：' + META.opsSource) : '';
document.getElementById('footNote').textContent = `数据来源：${META.source} ｜ ${META.note}${opSrc} ｜ 本看板为前端静态分析，筛选与下钻均实时联动。`;

/* =================== 数据管理页面 =================== */
let dmBound = false;
function dmFilterHotels() {
  const kw = (document.getElementById('dmSearch').value || '').trim().toLowerCase();
  const reg = document.getElementById('dmRegion').value || '';
  return D.hotels.filter(h => {
    if (reg && h.region !== reg) return false;
    if (kw && !(h.name || '').toLowerCase().includes(kw) && !(h.id || '').toLowerCase().includes(kw)) return false;
    return true;
  });
}
function dmGetFd(code) {
  return (D.meta.feeDetail || []).find(d => d.code === code);
}
function dmSetOccTarget(code, val) {
  const h = D.hotels.find(x => x.id === code);
  if (h) h.occTarget = val;
  const fd = dmGetFd(code);
  if (fd) fd.occTarget = val;
  else {
    const h0 = h || { name: code, region: '' };
    D.meta.feeDetail = D.meta.feeDetail || [];
    D.meta.feeDetail.push({ code, name: h0.name, region: h0.region, occTarget: val, collectMonth: 0, mgmtType: '', rooms: h0.rooms || 0 });
  }
}
function dmSetHint(msg, isErr) {
  const el = document.getElementById('dmHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function renderDataManagePage() {
  const tbl = document.getElementById('tbl-datamanage');
  if (!tbl) return;
  const regSel = document.getElementById('dmRegion');
  if (!regSel.dataset.filled) {
    const regs = [...new Set(D.hotels.map(h => h.region).filter(Boolean))].sort();
    regSel.innerHTML = '<option value="">全部区域</option>' + regs.map(r => `<option value="${r}">${r}</option>`).join('');
    regSel.dataset.filled = '1';
  }
  document.getElementById('dmScopeTag').textContent = `共 ${D.hotels.length} 家门店` + (window.DM && window.DM.hasOverride() ? ' · 已保存本地修改' : '');

  const hs = dmFilterHotels();
  const headers = ['', '代码', '名称', '战区', '品牌', '房量', '管理费目标', '管理费达成', 'OCC保底(%)', '操作'];
  const rows = hs.map(h => {
    const fd = dmGetFd(h.id);
    const occ = (h.occTarget != null) ? h.occTarget : (fd ? fd.occTarget : null);
    const occTxt = (occ != null && occ !== '') ? (occ < 2 ? (occ * 100).toFixed(0) : String(occ)) : '';
    return `<tr data-code="${h.id}">
      <td><input type="checkbox" class="dm-chk" data-code="${h.id}"></td>
      <td class="mono">${h.id}</td>
      <td><input class="dm-edit" data-code="${h.id}" data-field="name" value="${(h.name || '').replace(/"/g, '&quot;')}"></td>
      <td><input class="dm-edit" data-code="${h.id}" data-field="region" value="${(h.region || '').replace(/"/g, '&quot;')}"></td>
      <td><input class="dm-edit" data-code="${h.id}" data-field="brand" value="${(h.brand || '').replace(/"/g, '&quot;')}"></td>
      <td><input class="dm-edit num" data-code="${h.id}" data-field="rooms" value="${h.rooms ?? ''}" style="width:64px"></td>
      <td><input class="dm-edit num" data-code="${h.id}" data-field="target" value="${h.target ?? ''}" style="width:96px"></td>
      <td><input class="dm-edit num" data-code="${h.id}" data-field="actual" value="${h.actual ?? ''}" style="width:96px"></td>
      <td><input class="dm-edit num" data-code="${h.id}" data-field="occTarget" value="${occTxt}" style="width:68px"></td>
      <td><button class="btn tiny" data-act="month" data-code="${h.id}">月度</button>
          <button class="btn tiny danger" data-act="del" data-code="${h.id}">删除</button></td>
    </tr>`;
  }).join('');
  tbl.innerHTML = `<table class="dt dm-table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;

  // 行内编辑（change 写回内存 D，不重渲染，避免失焦）
  tbl.querySelectorAll('.dm-edit').forEach(inp => {
    inp.addEventListener('change', e => {
      const code = e.target.dataset.code, field = e.target.dataset.field;
      const h = D.hotels.find(x => x.id === code);
      if (!h) return;
      let v = e.target.value;
      if (e.target.classList.contains('num')) {
        v = v === '' ? null : Number(v);
        if (isNaN(v)) v = null;
      }
      if (field === 'occTarget') dmSetOccTarget(code, v == null ? null : (Number(v) / 100));
      else h[field] = v;
      dmSetHint('已修改「' + (h.name || code) + '」· ' + field + '，点「保存并生效」持久化');
    });
  });
  tbl.querySelectorAll('[data-act="month"]').forEach(b => b.addEventListener('click', () => dmOpenMonthModal(b.dataset.code)));
  tbl.querySelectorAll('[data-act="del"]').forEach(b => b.addEventListener('click', () => dmRemoveHotel(b.dataset.code)));
  const chkAll = document.getElementById('dmCheckAll');
  if (chkAll) chkAll.checked = false;

  if (!dmBound) {
    dmBound = true;
    document.getElementById('dmSearch').addEventListener('input', () => renderDataManagePage());
    document.getElementById('dmRegion').addEventListener('change', () => renderDataManagePage());
    document.getElementById('dmAdd').addEventListener('click', dmAddHotel);
    document.getElementById('dmSave').addEventListener('click', () => {
      if (window.DM && window.DM.save()) dmSetHint('已保存到本地（刷新不丢失）', false);
    });
    // 一键保存到本地文件 data.js：优先经本地服务 /save 写回硬盘；
    // 若服务不可用（如用 python -m http.server 或直接双击 html 打开），
    // 则自动降级为「浏览器保存 + 下载 data.js 文件」，保证数据不丢。
    function dmFallbackSave(text) {
      try {
        if (window.DM && window.DM.save()) {
          var blob = new Blob([text], { type: 'application/javascript' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'data.js';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(a.href);
          dmSetHint('⚠️ 未检测到本地保存服务，已先存入浏览器（重启不丢），并下载了 data.js。请将下载的 data.js 覆盖到 dashboard/js/ 目录完成永久保存；或用 serve.py 启动看板即可一键写回。', false);
          return;
        }
      } catch (e) {}
      dmSetHint('❌ 保存失败：请用 serve.py 启动看板后再试（详见数据管理页说明）。', true);
    }
    var dmSaveFileBtn = document.getElementById('dmSaveFile');
    if (dmSaveFileBtn) dmSaveFileBtn.addEventListener('click', function () {
      try {
        var D = window.DASHBOARD_DATA;
        var text = 'window.DASHBOARD_DATA = ' + JSON.stringify(D) + ';\n';
        dmSetHint('正在保存…');
        fetch('/save', { method: 'POST', headers: { 'Content-Type': 'application/javascript' }, body: text })
          .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, t: t }; }); })
          .then(function (res) {
            if (res.ok) dmSetHint('✅ 已永久保存到本地文件 data.js（重启不丢，可换电脑带走）', false);
            else dmFallbackSave(text);
          })
          .catch(function (e) {
            dmFallbackSave(text);
          });
      } catch (e) {
        dmSetHint('❌ 保存失败：' + e.message, true);
      }
    });
    document.getElementById('dmExport').addEventListener('click', () => {
      if (window.DM) { window.DM.exportData(); dmSetHint('已导出 data.js 文件'); }
    });
    document.getElementById('dmReset').addEventListener('click', () => {
      if (!confirm('确定重置？将清除所有本地修改并恢复原始数据（页面会刷新）。')) return;
      if (window.DM) { window.DM.reset(); location.reload(); }
    });
    document.getElementById('dmDelSel').addEventListener('click', dmRemoveSelected);
    chkAll && chkAll.addEventListener('change', e => {
      tbl.querySelectorAll('.dm-chk').forEach(c => c.checked = e.target.checked);
    });
  }
  bindFeeProgressUpload();
  bindOpsUpload();
  bindOpFeeUpload();
  bindTouliuUpload();
  bindGuestUpload();
  bindDataMaint();
  dmMaintRefreshMonths();
}
function dmAddHotel() {
  const code = 'NEW' + String(Date.now()).slice(-6);
  const h = {
    id: code, name: '新门店' + code, region: '', brand: '', rooms: 0,
    target: 0, actual: 0, year: 2026, open: '', status: '已开业',
    monthly: ALL_MONTHS.map(m => ({ m, target: 0, actual: 0, rev: 0 }))
  };
  D.hotels.push(h);
  D.meta.feeDetail = D.meta.feeDetail || [];
  D.meta.feeDetail.push({ code, name: h.name, region: '', occTarget: null, collectMonth: 0, mgmtType: '', rooms: 0 });
  dmSetHint('已新增门店「' + h.name + '」，请补全信息后保存');
  renderDataManagePage();
}
function dmRemoveHotel(code) {
  if (!confirm('删除门店 ' + code + '？未保存可刷新撤销。')) return;
  D.hotels = D.hotels.filter(h => h.id !== code);
  if (D.meta.feeDetail) D.meta.feeDetail = D.meta.feeDetail.filter(d => d.code !== code);
  dmSetHint('已删除门店 ' + code);
  renderDataManagePage();
}
function dmRemoveSelected() {
  const codes = [...document.querySelectorAll('.dm-chk:checked')].map(c => c.dataset.code);
  if (!codes.length) { dmSetHint('未选中任何门店', true); return; }
  if (!confirm('删除选中的 ' + codes.length + ' 家门店？')) return;
  const set = new Set(codes);
  D.hotels = D.hotels.filter(h => !set.has(h.id));
  if (D.meta.feeDetail) D.meta.feeDetail = D.meta.feeDetail.filter(d => !set.has(d.code));
  dmSetHint('已删除 ' + codes.length + ' 家门店');
  renderDataManagePage();
}
function dmOpenMonthModal(code) {
  const h = D.hotels.find(x => x.id === code);
  if (!h) return;
  const months = ALL_MONTHS;
  const rows = months.map(m => {
    const mm = h.monthly.find(x => x.m === m) || { m, target: 0, actual: 0, revTgt: 0, rev: 0 };
    const occ = (mm.op && mm.op.occ != null) ? mm.op.occ : (mm.occ != null ? mm.occ : null);
    const adr = (mm.op && mm.op.adr != null) ? mm.op.adr : (mm.adr != null ? mm.adr : null);
    const occTxt = (occ != null) ? (occ < 2 ? (occ * 100).toFixed(1) : String(occ)) : '';
    const adrTxt = (adr != null) ? String(adr) : '';
    return `<tr data-m="${m}">
      <td>${monthLabel(m)}</td>
      <td><input class="mm-edit" data-m="${m}" data-f="target" value="${mm.target ?? 0}" style="width:84px"></td>
      <td><input class="mm-edit" data-m="${m}" data-f="actual" value="${mm.actual ?? 0}" style="width:84px"></td>
      <td><input class="mm-edit" data-m="${m}" data-f="revTgt" value="${mm.revTgt ?? 0}" style="width:92px"></td>
      <td><input class="mm-edit" data-m="${m}" data-f="rev" value="${mm.rev ?? 0}" style="width:92px"></td>
      <td><input class="mm-edit" data-m="${m}" data-f="occ" value="${occTxt}" style="width:64px"></td>
      <td><input class="mm-edit" data-m="${m}" data-f="adr" value="${adrTxt}" style="width:64px"></td>
    </tr>`;
  }).join('');
  const modal = document.createElement('div');
  modal.className = 'dm-modal-mask';
  modal.innerHTML = `<div class="dm-modal">
    <div class="dm-modal-h"><h3>${h.name}（${code}）· 月度明细编辑</h3><button class="drawer-x" id="dmModalX">✕</button></div>
    <div class="dm-modal-b"><table class="dt"><thead><tr><th>月份</th><th>管理费目标</th><th>管理费达成</th><th>营收预算</th><th>总营收</th><th>OCC(%)</th><th>ADR</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="dm-modal-f"><button class="btn" id="dmModalSave">保存</button><button class="btn ghost" id="dmModalCancel">取消</button></div>
  </div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector('#dmModalX').addEventListener('click', close);
  modal.querySelector('#dmModalCancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  modal.querySelector('#dmModalSave').addEventListener('click', () => {
    modal.querySelectorAll('tbody tr').forEach(tr => {
      const m = Number(tr.dataset.m);
      let mm = h.monthly.find(x => x.m === m);
      if (!mm) { mm = { m, target: 0, actual: 0, revTgt: 0, rev: 0 }; h.monthly.push(mm); }
      tr.querySelectorAll('.mm-edit').forEach(inp => {
        const f = inp.dataset.f;
        let v = inp.value === '' ? 0 : Number(inp.value);
        if (isNaN(v)) v = 0;
        if (f === 'occ') {
          const occVal = v / 100;
          mm.op = mm.op || {};
          mm.op.occ = occVal; mm.occ = occVal;
        } else if (f === 'adr') {
          mm.op = mm.op || {};
          mm.op.adr = v; mm.adr = v;
        } else { mm[f] = v; }
      });
    });
    close();
    dmSetHint('已更新「' + h.name + '」月度数据，点「保存并生效」持久化');
  });
}

/* ===== 上传卡片通用：年份/月份下拉 → ym ===== */
let dmActiveCard = '';
function dmYmFromActive() {
  const p = dmActiveCard;
  const sel = document.getElementById(p + 'Year');
  const msel = document.getElementById(p + 'Month');
  const year = sel ? (+sel.value) : 2026;
  const monthNum = msel ? (+msel.value) : 7;
  return { year, monthNum, ym: year * 100 + monthNum };
}
// 选择文件时，用文件名自动预填年/月下拉（4位年份 + “X月”）
function dmAutoFillPeriod(prefix, name) {
  const ysel = document.getElementById(prefix + 'Year');
  const msel = document.getElementById(prefix + 'Month');
  if (!ysel || !msel) return;
  const ym = (name || '').match(/(20\d{2})/);
  const mo = (name || '').match(/(\d{1,2})\s*月/);
  if (ym && [2025, 2026, 2027].includes(+ym[1])) ysel.value = ym[1];
  if (mo) { const m = parseInt(mo[1], 10); if (m >= 1 && m <= 12) msel.value = m; }
}

/* ===== 管理费进度表上传（更新管理费追踪模块的当月预算/营收） ===== */
let dmFpBound = false;
let dmFpResult = null;   // { monthNum, ym, changes:[{code,name,mgtTgt,mgtAct,revTgt,revAct}], unmatched:[] }

function dmFpSetHint(msg, isErr) {
  const el = document.getElementById('dmFpHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function dmFpToNum(v) {
  if (v == null) return null;
  const s = String(v).replace(/,/g, '').trim();
  if (s === '' || s === '#N/A' || s === '#DIV/0!' || s === '—' || s === '-') return null;
  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}
function dmFpParseAndPreview(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
      if (!rows.length) { dmFpSetHint('文件为空', true); return; }
      const hdr = (rows[0] || []).map(c => String(c == null ? '' : c).trim());
      const idxOf = name => hdr.indexOf(name);
      let iPms = idxOf('PMS编码'), iMgtTgt = idxOf('本月预算综合管理费'),
          iMgtAct = idxOf('本月实际综合管理费'), iRevTgt = idxOf('本月预算营收'),
          iRevAct = idxOf('本月实际营收');
      const warns = [];
      if (iPms < 0) { iPms = 2; warns.push('未找到「PMS编码」列，按第3列兜底'); }
      if (iMgtTgt < 0) { iMgtTgt = 3; warns.push('未找到「本月预算综合管理费」列，按第4列兜底'); }
      if (iMgtAct < 0) { iMgtAct = 4; warns.push('未找到「本月实际综合管理费」列，按第5列兜底'); }
      if (iRevTgt < 0) { iRevTgt = 6; warns.push('未找到「本月预算营收」列，按第7列兜底'); }
      if (iRevAct < 0) { iRevAct = 7; warns.push('未找到「本月实际营收」列，按第8列兜底'); }

      const { year, monthNum, ym } = dmYmFromActive();

      const codeSet = new Set(D.hotels.map(h => h.id));
      const changes = [], unmatched = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const pms = String(row[iPms] == null ? '' : row[iPms]).trim();
        if (!pms) continue;
        if (!codeSet.has(pms)) { unmatched.push(pms); continue; }
        const entry = {
          mgtTgt: dmFpToNum(row[iMgtTgt]), mgtAct: dmFpToNum(row[iMgtAct]),
          revTgt: dmFpToNum(row[iRevTgt]), revAct: dmFpToNum(row[iRevAct])
        };
        if (![entry.mgtTgt, entry.mgtAct, entry.revTgt, entry.revAct].some(v => v != null && v !== 0)) continue;
        const h = D.hotels.find(x => x.id === pms);
        changes.push({ code: pms, name: h ? h.name : pms, ...entry });
      }
      dmFpResult = { monthNum, ym, changes, unmatched, warns };
      dmFpShowPreview();
      dmFpSetHint(`已解析：${changes.length} 家匹配 / ${unmatched.length} 家未匹配 · 月份=${monthNum}月${warns.length ? ' · ' + warns.join('；') : ''}`, false);
      const btn = document.getElementById('dmFpApply');
      if (btn) btn.disabled = changes.length === 0;
    } catch (err) {
      dmFpSetHint('解析失败：' + err.message, true);
    }
  };
  reader.readAsArrayBuffer(file);
}
function dmFpShowPreview() {
  const box = document.getElementById('dmFpPreview');
  if (!box) return;
  if (!dmFpResult) { box.innerHTML = ''; return; }
  const { monthNum, changes, unmatched, warns } = dmFpResult;
  const rows = changes.map(c => `<tr>
    <td class="mono">${c.code}</td>
    <td>${(c.name || '').replace(/</g, '&lt;')}</td>
    <td class="num">${c.mgtTgt != null ? c.mgtTgt.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.mgtAct != null ? c.mgtAct.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.revTgt != null ? c.revTgt.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.revAct != null ? c.revAct.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
  </tr>`).join('');
  const un = unmatched.length ? `<div class="dm-fp-unmatched">未匹配 PMS编码（${unmatched.length} 条，不会更新）：<span>${unmatched.map(x => x.replace(/</g, '&lt;')).join('、')}</span></div>` : '';
  const wn = warns.length ? `<div class="dm-fp-unmatched warn">字段兜底：${warns.join('；')}</div>` : '';
  box.innerHTML = `<div class="dm-fp-sum">将更新 <b>${changes.length}</b> 家门店的 <b>${monthNum}月</b> 管理费预算/实际 与 营收预算/实际（同步至管理费追踪模块当月数据）</div>
    <table class="dt dm-fp-table"><thead><tr><th>代码</th><th>名称</th><th>预算综合管理费</th><th>实际综合管理费</th><th>预算营收</th><th>实际营收</th></tr></thead><tbody>${rows}</tbody></table>${wn}${un}`;
}
function dmFpApply() {
  if (!dmFpResult || !dmFpResult.changes.length) return;
  const { ym, monthNum, changes } = dmFpResult;
  D.meta.feeProgress = D.meta.feeProgress || {};
  // 本次上传集合（以《管理费进度》表为准）：仅这些门店「有管理费预算指标」
  const newCodes = new Set(changes.map(c => c.code));
  // 清除「之前有 fp 字段、但本次未上传」的门店 → 追踪集合严格等于最新上传的有管理费预算的门店
  D.hotels.forEach(h => {
    if (h.fpMgtTgt != null && !newCodes.has(h.id)) {
      delete h.fpMgtTgt; delete h.fpMgtAct; delete h.fpRevTgt; delete h.fpRevAct;
    }
  });
  for (const c of changes) {
    const h = D.hotels.find(x => x.id === c.code);
    if (!h) continue;
    D.meta.feeProgress[c.code] = D.meta.feeProgress[c.code] || {};
    D.meta.feeProgress[c.code][String(monthNum)] = {
      mgtTgt: c.mgtTgt, mgtAct: c.mgtAct, revTgt: c.revTgt, revAct: c.revAct
    };
    let mm = h.monthly.find(x => x.m === ym);
    if (!mm) { mm = { m: ym, target: null, revTgt: null, actual: null, rev: null, occ: null, adr: null, revpar: null }; h.monthly.push(mm); }
    if (c.mgtTgt != null) mm.target = c.mgtTgt;
    if (c.revTgt != null) mm.revTgt = c.revTgt;
    if (c.mgtAct != null) mm.actual = c.mgtAct;
    if (c.revAct != null) mm.rev = c.revAct;
    h.fpMgtTgt = c.mgtTgt; h.fpMgtAct = c.mgtAct; h.fpRevTgt = c.revTgt; h.fpRevAct = c.revAct;
  }
  if (!D.meta.months.includes(ym)) { D.meta.months.push(ym); D.meta.months.sort((a, b) => a - b); }
  if (window.DM) window.DM.save();
  dmRefreshMonthFilter();
  dmFpSetHint(`已应用 ${changes.length} 家 ${monthNum}月 数据并更新看板（已持久化，刷新不丢失）`, false);
  dmFpResult = null;
  document.getElementById('dmFpApply').disabled = true;
  document.getElementById('dmFpPreview').innerHTML = '';
  document.getElementById('dmFpFileLabel').textContent = '';
}
function bindFeeProgressUpload() {
  if (dmFpBound) return;
  dmFpBound = true;
  const pick = document.getElementById('dmFpPick');
  const file = document.getElementById('dmFpFile');
  const apply = document.getElementById('dmFpApply');
  if (pick && file) pick.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    document.getElementById('dmFpFileLabel').textContent = f.name;
    dmActiveCard = 'dmFp'; dmAutoFillPeriod('dmFp', f.name);
    dmFpParseAndPreview(f);
    e.target.value = '';
  });
  if (apply) apply.addEventListener('click', dmFpApply);
}

/* ============ 月度经营数据上传（集团经营数据 / 实际经营，不含管理费·投流·客源） ============ */
let dmOpBound = false;
let dmOpResult = null;   // { monthNum, ym, changes:[{code,name,op}], unmatched:[] }

function dmOpSetHint(msg, isErr) {
  const el = document.getElementById('dmOpHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function dmOpFmtDate(v) {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') {
    const d = new Date((v - 25569) * 86400 * 1000);
    return isNaN(d.getTime()) ? String(v) : d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  return s || null;
}
function fstr(v) {
  if (v == null) return null;
  const s = String(v).trim();
  return (s && s !== 'None' && s !== 'nan') ? s : null;
}
function dmOpParseAndPreview(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
      if (!rows.length) { dmOpSetHint('文件为空', true); return; }

      // 自动识别表头行：月度经营模板第1行为标题、第2行为表头；避免误读
      let hdrIdx = 0;
      for (let r = 0; r < Math.min(rows.length, 5); r++) {
        const h = (rows[r] || []).map(c => String(c == null ? '' : c).trim());
        if (h.indexOf('酒店代码') >= 0 || h.indexOf('综合出租率(%)') >= 0 || h.indexOf('PMS编码') >= 0) { hdrIdx = r; break; }
      }
      const hdr = (rows[hdrIdx] || []).map(c => String(c == null ? '' : c).trim());
      const idxOf = name => hdr.indexOf(name);

      const warns = [];
      let iCode = idxOf('酒店代码');
      if (iCode < 0) { iCode = idxOf('PMS编码'); if (iCode < 0) { iCode = 2; warns.push('未找到「酒店代码」列，按第3列兜底'); } }
      const iOcc = idxOf('综合出租率(%)'), iAdr = idxOf('综合平均房价'),
            iRevpar = idxOf('综合RevPar'), iTotal = idxOf('总收入'),
            iOnight = idxOf('过夜出租率(%)'), iExComm = idxOf('不含佣总收入'),
            iAvail = idxOf('可用房数'), iOccRooms = idxOf('出租房数'), iPhys = idxOf('物理房量'),
            iManager = idxOf('收益经理'), iMgrType = idxOf('管理类型'),
            iBiz = idxOf('经营期间'), iPms = idxOf('PMS正式上线日'), iRegion = idxOf('战区');
      if (iOcc < 0) warns.push('未找到「综合出租率(%)」列');
      if (iAdr < 0) warns.push('未找到「综合平均房价」列');
      if (iRevpar < 0) warns.push('未找到「综合RevPar」列');
      if (iTotal < 0) warns.push('未找到「总收入」列');

      const { year, monthNum, ym } = dmYmFromActive();

      const codeSet = new Set(D.hotels.map(h => h.id));
      const changes = [], unmatched = [];
      for (let i = hdrIdx + 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row) continue;
        const code = String(row[iCode] == null ? '' : row[iCode]).trim();
        if (!code) continue;
        if (!codeSet.has(code)) { unmatched.push(code); continue; }
        const occ = dmFpToNum(row[iOcc]);
        const adr = dmFpToNum(row[iAdr]);
        const revpar = dmFpToNum(row[iRevpar]);
        const totalRev = dmFpToNum(row[iTotal]);
        // 跳过无任何经营指标的空行（与 build_ops.py 一致）
        if ([occ, adr, revpar, totalRev].every(v => v == null)) continue;
        const op = {
          occ, adr, revpar, totalRev,
          onightOcc: dmFpToNum(row[iOnight]),
          exCommTotalRev: dmFpToNum(row[iExComm]),
          availRooms: dmFpToNum(row[iAvail]),
          occRooms: dmFpToNum(row[iOccRooms]),
          physRooms: dmFpToNum(row[iPhys]),
          manager: iManager >= 0 ? fstr(row[iManager]) : null,
          mgrType: iMgrType >= 0 ? fstr(row[iMgrType]) : null,
          bizPeriod: iBiz >= 0 ? fstr(row[iBiz]) : null,
          pmsDate: iPms >= 0 ? dmOpFmtDate(row[iPms]) : null,
          region: iRegion >= 0 ? fstr(row[iRegion]) : null
        };
        const h = D.hotels.find(x => x.id === code);
        changes.push({ code, name: h ? h.name : code, op });
      }
      dmOpResult = { monthNum, ym, changes, unmatched, warns };
      dmOpShowPreview();
      dmOpSetHint(`已解析：${changes.length} 家匹配 / ${unmatched.length} 家未匹配 · 月份=${monthNum}月 · 仅写入集团经营数据(实际经营)${warns.length ? ' · ' + warns.join('；') : ''}`, false);
      const btn = document.getElementById('dmOpApply');
      if (btn) btn.disabled = changes.length === 0;
    } catch (err) {
      dmOpSetHint('解析失败：' + err.message, true);
    }
  };
  reader.readAsArrayBuffer(file);
}
function dmOpShowPreview() {
  const box = document.getElementById('dmOpPreview');
  if (!box) return;
  if (!dmOpResult) { box.innerHTML = ''; return; }
  const { monthNum, changes, unmatched, warns } = dmOpResult;
  const fmt = v => (v != null ? v.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-');
  const rows = changes.slice(0, 200).map(c => {
    const o = c.op;
    return `<tr>
      <td class="mono">${c.code}</td>
      <td>${(c.name || '').replace(/</g, '&lt;')}</td>
      <td class="num">${fmt(o.occ)}%</td>
      <td class="num">${fmt(o.adr)}</td>
      <td class="num">${fmt(o.revpar)}</td>
      <td class="num">${fmt(o.totalRev)}</td>
    </tr>`;
  }).join('');
  const more = changes.length > 200 ? `<div class="dm-fp-unmatched">…仅显示前 200 条，共 ${changes.length} 条</div>` : '';
  const un = unmatched.length ? `<div class="dm-fp-unmatched">未匹配酒店代码（${unmatched.length} 条，不会更新）：<span>${unmatched.map(x => x.replace(/</g, '&lt;')).join('、')}</span></div>` : '';
  const wn = warns.length ? `<div class="dm-fp-unmatched warn">字段提示：${warns.join('；')}</div>` : '';
  box.innerHTML = `<div class="dm-fp-sum">将更新 <b>${changes.length}</b> 家门店的 <b>${monthNum}月</b> 集团经营数据（总收入 / 综合OCC / 综合ADR / 综合RevPAR / 房量；不影响管理费·投流·客源）</div>
    <table class="dt dm-fp-table"><thead><tr><th>代码</th><th>名称</th><th>综合OCC(%)</th><th>综合ADR</th><th>综合RevPAR</th><th>总收入</th></tr></thead><tbody>${rows}</tbody></table>${more}${wn}${un}`;
}
function dmOpApply() {
  if (!dmOpResult || !dmOpResult.changes.length) return;
  const { ym, monthNum, changes } = dmOpResult;
  // 仅写入实际经营 op；不动 feeProgress / monthly.target / actual / rev / guestSource
  for (const c of changes) {
    const h = D.hotels.find(x => x.id === c.code);
    if (!h) continue;
    let mm = h.monthly.find(x => x.m === ym);
    if (!mm) { mm = { m: ym, target: null, actual: null, rev: null, occ: null, adr: null, revpar: null }; h.monthly.push(mm); }
    mm.op = c.op;
  }
  if (!D.meta.months.includes(ym)) { D.meta.months.push(ym); D.meta.months.sort((a, b) => a - b); }
  if (window.DM) window.DM.save();
  dmRefreshMonthFilter();
  dmOpSetHint(`已应用 ${changes.length} 家 ${monthNum}月 集团经营数据并更新看板（已持久化，刷新不丢失）`, false);
  dmOpResult = null;
  document.getElementById('dmOpApply').disabled = true;
  document.getElementById('dmOpPreview').innerHTML = '';
  document.getElementById('dmOpFileLabel').textContent = '';
}
function bindOpsUpload() {
  if (dmOpBound) return;
  dmOpBound = true;
  const pick = document.getElementById('dmOpPick');
  const file = document.getElementById('dmOpFile');
  const apply = document.getElementById('dmOpApply');
  if (pick && file) pick.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    document.getElementById('dmOpFileLabel').textContent = f.name;
    dmActiveCard = 'dmOp'; dmAutoFillPeriod('dmOp', f.name);
    dmOpParseAndPreview(f);
    e.target.value = '';
  });
  if (apply) apply.addEventListener('click', dmOpApply);
}

/* ============ 管理费进度表上传（集团经营数据 / 管理费预算·营收预算·管理费实际·营收实际，不含管理费收取追踪） ============ */
let dmOpFeeBound = false;
let dmOpFeeResult = null;   // { monthNum, ym, changes:[{code,name,mgtTgt,revTgt,mgtAct,revAct}], unmatched:[] }

function dmOpFeeSetHint(msg, isErr) {
  const el = document.getElementById('dmOpFeeHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function dmOpFeeParseAndPreview(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
      if (!rows.length) { dmOpFeeSetHint('文件为空', true); return; }
      const hdr = (rows[0] || []).map(c => String(c == null ? '' : c).trim());
      const idxOf = name => hdr.indexOf(name);
      let iPms = idxOf('PMS编码'), iMgtTgt = idxOf('本月预算综合管理费'),
          iMgtAct = idxOf('本月实际综合管理费'), iRevTgt = idxOf('本月预算营收'),
          iRevAct = idxOf('本月实际营收');
      const warns = [];
      if (iPms < 0) { iPms = 2; warns.push('未找到「PMS编码」列，按第3列兜底'); }
      if (iMgtTgt < 0) { iMgtTgt = 3; warns.push('未找到「本月预算综合管理费」列，按第4列兜底'); }
      if (iMgtAct < 0) { iMgtAct = 4; warns.push('未找到「本月实际综合管理费」列，按第5列兜底'); }
      if (iRevTgt < 0) { iRevTgt = 6; warns.push('未找到「本月预算营收」列，按第7列兜底'); }
      if (iRevAct < 0) { iRevAct = 7; warns.push('未找到「本月实际营收」列，按第8列兜底'); }

      const { year, monthNum, ym } = dmYmFromActive();

      const codeSet = new Set(D.hotels.map(h => h.id));
      const changes = [], unmatched = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        const pms = String(row[iPms] == null ? '' : row[iPms]).trim();
        if (!pms) continue;
        if (!codeSet.has(pms)) { unmatched.push(pms); continue; }
        const entry = {
          mgtTgt: dmFpToNum(row[iMgtTgt]), revTgt: dmFpToNum(row[iRevTgt]),
          mgtAct: dmFpToNum(row[iMgtAct]), revAct: dmFpToNum(row[iRevAct])
        };
        if (![entry.mgtTgt, entry.revTgt, entry.mgtAct, entry.revAct].some(v => v != null && v !== 0)) continue;
        const h = D.hotels.find(x => x.id === pms);
        changes.push({ code: pms, name: h ? h.name : pms, ...entry });
      }
      dmOpFeeResult = { monthNum, ym, changes, unmatched, warns };
      dmOpFeeShowPreview();
      dmOpFeeSetHint(`已解析：${changes.length} 家匹配 / ${unmatched.length} 家未匹配 · 月份=${monthNum}月 · 仅写入集团经营数据(管理费/营收)${warns.length ? ' · ' + warns.join('；') : ''}`, false);
      const btn = document.getElementById('dmOpFeeApply');
      if (btn) btn.disabled = changes.length === 0;
    } catch (err) {
      dmOpFeeSetHint('解析失败：' + err.message, true);
    }
  };
  reader.readAsArrayBuffer(file);
}
function dmOpFeeShowPreview() {
  const box = document.getElementById('dmOpFeePreview');
  if (!box) return;
  if (!dmOpFeeResult) { box.innerHTML = ''; return; }
  const { monthNum, changes, unmatched, warns } = dmOpFeeResult;
  const rows = changes.map(c => `<tr>
    <td class="mono">${c.code}</td>
    <td>${(c.name || '').replace(/</g, '&lt;')}</td>
    <td class="num">${c.mgtTgt != null ? c.mgtTgt.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.revTgt != null ? c.revTgt.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.mgtAct != null ? c.mgtAct.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
    <td class="num">${c.revAct != null ? c.revAct.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) : '-'}</td>
  </tr>`).join('');
  const un = unmatched.length ? `<div class="dm-fp-unmatched">未匹配 PMS编码（${unmatched.length} 条，不会更新）：<span>${unmatched.map(x => x.replace(/</g, '&lt;')).join('、')}</span></div>` : '';
  const wn = warns.length ? `<div class="dm-fp-unmatched warn">字段兜底：${warns.join('；')}</div>` : '';
  box.innerHTML = `<div class="dm-fp-sum">将更新 <b>${changes.length}</b> 家门店的 <b>${monthNum}月</b> 集团经营数据：管理费预算 / 营收预算 / 管理费实际 / 营收实际（不影响管理费收取追踪）</div>
    <table class="dt dm-fp-table"><thead><tr><th>代码</th><th>名称</th><th>管理费预算</th><th>营收预算</th><th>管理费实际</th><th>营收实际</th></tr></thead><tbody>${rows}</tbody></table>${wn}${un}`;
}
function dmOpFeeApply() {
  if (!dmOpFeeResult || !dmOpFeeResult.changes.length) return;
  const { ym, monthNum, changes } = dmOpFeeResult;
  // 仅写入集团经营数据 monthly[ym] 的管理费/营收 4 字段；不动 feeProgress / op / guestSource
  for (const c of changes) {
    const h = D.hotels.find(x => x.id === c.code);
    if (!h) continue;
    let mm = h.monthly.find(x => x.m === ym);
    if (!mm) { mm = { m: ym, target: null, revTgt: null, actual: null, rev: null, occ: null, adr: null, revpar: null }; h.monthly.push(mm); }
    if (c.mgtTgt != null) mm.target = c.mgtTgt;   // 管理费预算
    if (c.revTgt != null) mm.revTgt = c.revTgt;   // 营收预算
    if (c.mgtAct != null) mm.actual = c.mgtAct;   // 管理费实际
    if (c.revAct != null) mm.rev = c.revAct;      // 营收实际
  }
  if (!D.meta.months.includes(ym)) { D.meta.months.push(ym); D.meta.months.sort((a, b) => a - b); }
  if (window.DM) window.DM.save();
  dmRefreshMonthFilter();
  dmOpFeeSetHint(`已应用 ${changes.length} 家 ${monthNum}月 集团经营数据并更新看板（已持久化，刷新不丢失）`, false);
  dmOpFeeResult = null;
  document.getElementById('dmOpFeeApply').disabled = true;
  document.getElementById('dmOpFeePreview').innerHTML = '';
  document.getElementById('dmOpFeeFileLabel').textContent = '';
}
function bindOpFeeUpload() {
  if (dmOpFeeBound) return;
  dmOpFeeBound = true;
  const pick = document.getElementById('dmOpFeePick');
  const file = document.getElementById('dmOpFeeFile');
  const apply = document.getElementById('dmOpFeeApply');
  if (pick && file) pick.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    document.getElementById('dmOpFeeFileLabel').textContent = f.name;
    dmActiveCard = 'dmOpFee'; dmAutoFillPeriod('dmOpFee', f.name);
    dmOpFeeParseAndPreview(f);
    e.target.value = '';
  });
  if (apply) apply.addEventListener('click', dmOpFeeApply);
}

/* ============ 投流ROI数据上传（解析《每月营销投流复盘》表，镜像 merge_touliu.py 双布局） ============ */
let dmTouliuBound = false;
let dmTouliuResult = null;   // { monthNum, ym, changes:[{code,name,ch:{budget,spend,output}}], unmatched:[], channels:[] }

function dmTouliuSetHint(msg, isErr) {
  const el = document.getElementById('dmTouliuHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function dmTouliuCanon(name) {
  const n = (name || '').trim();
  if (n.toLowerCase() === 'ota') return 'OTA';
  return n;
}
function dmTouliuParseAndPreview(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const wb = XLSX.read(e.target.result, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
      if (!rows.length) { dmTouliuSetHint('文件为空', true); return; }

      // ---- 布局识别（同 merge_touliu.py）----
      const r0 = (rows[0] || []).map(c => String(c == null ? '' : c).trim());
      let hdr, dataStart, code_col, channelOf, fieldOf;
      if (r0[0] === '酒店代码') {
        // layout B：单行表头，每平台 目标/消耗/完成率/ROI/GMV
        hdr = r0;
        dataStart = 1;
        code_col = hdr.indexOf('酒店代码');
        const B_SUFFIX = ['使用率', '完成率', 'ROI', 'GMV', '目标', '消耗'];
        channelOf = i => {
          const name = hdr[i];
          for (const suf of B_SUFFIX) { if (name.endsWith(suf)) { const ch = name.slice(0, -suf.length).trim(); return ch ? dmTouliuCanon(ch) : null; } }
          return hdr[i] ? dmTouliuCanon(hdr[i]) : null;
        };
        fieldOf = i => {
          const name = hdr[i];
          if (name.indexOf('目标') >= 0) return 'budget';
          if (name.indexOf('消耗') >= 0) return 'spend';
          if (name.indexOf('GMV') >= 0) return 'output';
          return null;
        };
      } else {
        // layout A：row0=分组标签，row1=平台名
        const r1 = (rows[1] || []).map(c => String(c == null ? '' : c).trim());
        dataStart = 2;
        try { code_col = r1.indexOf('酒店代码'); } catch (_) { code_col = 1; }
        if (code_col < 0) code_col = 1;
        const groups = [];
        let cur = '';
        for (let i = 0; i < r0.length; i++) { if (r0[i]) cur = r0[i]; groups.push(cur); }
        channelOf = i => (i <= code_col) ? null : (r1[i] ? dmTouliuCanon(r1[i]) : null);
        fieldOf = i => {
          if (i <= code_col) return null;
          const g = groups[i];
          if (g.indexOf('预算') >= 0) return 'budget';
          if (g.indexOf('消耗') >= 0) return 'spend';
          if (g.indexOf('使用率') >= 0 || g.indexOf('完成进度') >= 0) return null;
          if (g.indexOf('产出') >= 0) return 'output';
          return null;
        };
      }
      if (code_col < 0) { dmTouliuSetHint('未找到「酒店代码」列', true); return; }

      const warns = [];
      const { year, monthNum, ym } = dmYmFromActive();

      const codeSet = new Set(D.hotels.map(h => h.id));
      const changes = [], unmatched = [];
      const chanSeen = new Set();
      for (let i = dataStart; i < rows.length; i++) {
        const row = rows[i];
        if (!row || code_col >= row.length) continue;
        const code = String(row[code_col] == null ? '' : row[code_col]).trim();
        if (!code || code === '集团' || code === '酒店代码') continue;
        if (!codeSet.has(code)) { unmatched.push(code); continue; }
        const rec = {};
        for (let j = code_col + 1; j < row.length; j++) {
          const ch = channelOf(j); const f = fieldOf(j);
          if (!ch || !f) continue;
          if (!rec[ch]) rec[ch] = { budget: 0, spend: 0, output: 0 };
          const v = dmFpToNum(row[j]);
          if (v != null) rec[ch][f] += v;
          chanSeen.add(ch);
        }
        if (Object.keys(rec).length) {
          const h = D.hotels.find(x => x.id === code);
          changes.push({ code, name: h ? h.name : code, ch: rec });
        }
      }
      dmTouliuResult = { monthNum, ym, changes, unmatched, channels: Array.from(chanSeen).sort() };
      dmTouliuShowPreview();
      dmTouliuSetHint(`已解析：${changes.length} 家匹配 / ${unmatched.length} 家未匹配 · 月份=${monthNum}月 · 渠道=${dmTouliuResult.channels.length} 个${warns.length ? ' · ' + warns.join('；') : ''}`, false);
      const btn = document.getElementById('dmTouliuApply');
      if (btn) btn.disabled = changes.length === 0;
    } catch (err) {
      dmTouliuSetHint('解析失败：' + err.message, true);
    }
  };
  reader.readAsArrayBuffer(file);
}
function dmTouliuShowPreview() {
  const box = document.getElementById('dmTouliuPreview');
  if (!box) return;
  if (!dmTouliuResult) { box.innerHTML = ''; return; }
  const { monthNum, changes, unmatched, channels } = dmTouliuResult;
  const rows = changes.slice(0, 200).map(c => {
    const tb = Object.values(c.ch).reduce((s, x) => s + (x.budget || 0), 0);
    const ts = Object.values(c.ch).reduce((s, x) => s + (x.spend || 0), 0);
    const to = Object.values(c.ch).reduce((s, x) => s + (x.output || 0), 0);
    return `<tr>
      <td class="mono">${c.code}</td>
      <td>${(c.name || '').replace(/</g, '&lt;')}</td>
      <td class="num">${tb.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</td>
      <td class="num">${ts.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</td>
      <td class="num">${to.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</td>
      <td class="num">${Object.keys(c.ch).length}</td>
    </tr>`;
  }).join('');
  const more = changes.length > 200 ? `<div class="dm-fp-unmatched">…仅显示前 200 条，共 ${changes.length} 条</div>` : '';
  const un = unmatched.length ? `<div class="dm-fp-unmatched">未匹配酒店代码（${unmatched.length} 条，不会更新）：<span>${unmatched.map(x => x.replace(/</g, '&lt;')).join('、')}</span></div>` : '';
  box.innerHTML = `<div class="dm-fp-sum">将更新 <b>${changes.length}</b> 家门店的 <b>${monthNum}月</b> 投流数据（预算/投入/产出；OTA为各渠道合计，不作为独立渠道重复计入；抖音不计入原子渠道）</div>
    <table class="dt dm-fp-table"><thead><tr><th>代码</th><th>名称</th><th>总预算</th><th>总投入</th><th>总产出</th><th>渠道数</th></tr></thead><tbody>${rows}</tbody></table>${more}${un}`;
}
function dmTouliuApply() {
  if (!dmTouliuResult || !dmTouliuResult.changes.length) return;
  const { ym, monthNum, changes } = dmTouliuResult;
  for (const c of changes) {
    const h = D.hotels.find(x => x.id === c.code);
    if (!h) continue;
    let mm = h.monthly.find(x => x.m === ym);
    if (!mm) { mm = { m: ym, target: null, actual: null, rev: null, revTgt: null, occ: null, adr: null, revpar: null }; h.monthly.push(mm); }
    // 原子渠道 = 除 OTA / 抖音 外的渠道（与 merge_touliu.py 一致）
    const atomic = {};
    for (const ch in c.ch) { if (ch !== 'OTA' && ch !== '抖音') atomic[ch] = c.ch[ch]; }
    const hasAtomic = Object.keys(atomic).length > 0;
    const src = hasAtomic ? atomic : (c.ch.OTA ? { OTA: c.ch.OTA } : {});
    const tbudget = Object.values(src).reduce((s, x) => s + (x.budget || 0), 0) || null;
    const tspend = Object.values(src).reduce((s, x) => s + (x.spend || 0), 0) || null;
    const tbrought = Object.values(src).reduce((s, x) => s + (x.output || 0), 0) || null;
    mm.tbudget = tbudget; mm.tspend = tspend; mm.tbrought = tbrought;
    mm.tcomp = tbudget > 0 ? tspend / tbudget : null;
    mm.troi = tspend > 0 ? tbrought / tspend : null;
    mm.tchannels = {};
    for (const ch in src) {
      const x = src[ch];
      if (x.budget || x.spend || x.output) mm.tchannels[ch] = { budget: Math.round(x.budget * 100) / 100, spend: Math.round(x.spend * 100) / 100, output: Math.round(x.output * 100) / 100 };
    }
  }
  if (!D.meta.months.includes(ym)) { D.meta.months.push(ym); D.meta.months.sort((a, b) => a - b); }
  if (window.DM) window.DM.save();
  dmRefreshMonthFilter();
  dmTouliuSetHint(`已应用 ${changes.length} 家 ${monthNum}月 投流数据并更新看板（已持久化，刷新不丢失）`, false);
  dmTouliuResult = null;
  document.getElementById('dmTouliuApply').disabled = true;
  document.getElementById('dmTouliuPreview').innerHTML = '';
  document.getElementById('dmTouliuFileLabel').textContent = '';
}
function bindTouliuUpload() {
  if (dmTouliuBound) return;
  dmTouliuBound = true;
  const pick = document.getElementById('dmTouliuPick');
  const file = document.getElementById('dmTouliuFile');
  const apply = document.getElementById('dmTouliuApply');
  if (pick && file) pick.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    document.getElementById('dmTouliuFileLabel').textContent = f.name;
    dmActiveCard = 'dmTouliu'; dmAutoFillPeriod('dmTouliu', f.name);
    dmTouliuParseAndPreview(f);
    e.target.value = '';
  });
  if (apply) apply.addEventListener('click', dmTouliuApply);
}

/* ============ 客源结构数据上传（解析《客源结构》表，镜像 build_guest_source.py 合并进 meta.guestSource） ============ */
let dmGuestBound = false;
let dmGuestResult = null;   // { year, monthNum, ym, channels:[], records:[{code,name,region,brand,province,city, rec:{chanIdx:[occ,rev,ratio]}}], unmatched:[] }

function dmGuestSetHint(msg, isErr) {
  const el = document.getElementById('dmGuestHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
// 城市->省份 映射（精简自 build_guest_source.py，仅用于合并新增酒店的主数据）
const DM_GUEST_CITY_PROV = {
  '长沙':'湖南','永州':'湖南','张家界':'湖南','株洲':'湖南','岳阳':'湖南','郴州':'湖南','娄底':'湖南','邵阳':'湖南','怀化':'湖南','衡阳':'湖南','常德':'湖南','吉首':'湖南','益阳':'湖南','浏阳':'湖南','汨罗':'湖南','宁乡':'湖南','新化':'湖南','衡东':'湖南','城步':'湖南','蓝山':'湖南','临湘':'湖南','湘阴':'湖南','平江':'湖南','茶陵':'湖南','零陵':'湖南','冷水滩':'湖南','华容':'湖南','道县':'湖南','汝城':'湖南','宜章':'湖南','芷江':'湖南','溆浦':'湖南','汉寿':'湖南','永顺':'湖南','安化':'湖南','衡山':'湖南','龙南':'江西','贵州':'贵州','湖南':'湖南','青岛':'山东','烟台':'山东','威海':'山东','日照':'山东','潍坊':'山东','即墨':'山东','龙口':'山东','南昌':'江西','景德镇':'江西','新余':'江西','抚州':'江西','上高':'江西','樟树':'江西','深圳':'广东','梅州':'广东','中山':'广东','广州':'广东','阳朔':'广西','桂林':'广西','武汉':'湖北','枣阳':'湖北','咸宁':'湖北','随州':'湖北','洛阳':'河南','南阳':'河南','开封':'河南','亳州':'安徽','黄山':'安徽','池州':'安徽','合肥':'安徽','大同':'山西','呼伦贝尔':'内蒙古','重庆':'重庆','万州':'重庆','遵义':'贵州','贵阳':'贵州','昆明':'云南','丽江':'云南','芒市':'云南','兰州':'甘肃','天津':'天津','宝鸡':'陕西','西宁':'青海','哈密':'新疆','沙雅':'新疆','海口':'海南','漳州':'福建','温州':'浙江','安吉':'浙江','沧州':'河北','鸡东':'黑龙江','广汉':'四川','苏州':'江苏','南京':'江苏','昌硕':'浙江','九州昌硕':'浙江'
};
const DM_GUEST_CITY_KEYS = Object.keys(DM_GUEST_CITY_PROV).sort((a, b) => b.length - a.length);
function dmGuestParseCity(name) {
  if (!name) return ['', ''];
  const s = String(name);
  const m = s.match(/[（(]([^（）()]*)[）)]/);
  const inner = m ? m[1] : s;
  const cm = (inner.match(/[一-龥]+/) || (s.match(/[一-龥]+/)) || [''])[0];
  for (const k of DM_GUEST_CITY_KEYS) { if (cm.startsWith(k)) return [k, DM_GUEST_CITY_PROV[k]]; }
  for (const k of DM_GUEST_CITY_KEYS) { if (k.slice(0, 2) === cm.slice(0, 2) && k.length >= 2) return [k, DM_GUEST_CITY_PROV[k]]; }
  return ['', ''];
}
/* ===== 客源渠道归并配置（明细渠道 → 显示分组） ===== */
const GUEST_GROUPS = {
  'OTA': ['携程','携程钟点房','携程会员','同程艺龙','美团','美团钟点房','飞猪','飞猪会员','飞猪钟点房','京东','支付宝出行','小红书','缤客','安可达','亿客行'],
  '抖音': ['抖音直连','抖音非直连'],
  '会员': ['官微会员','官微午夜房','官微钟点房','会员步入'],
  '企业会员': ['官微企会','企会步入','协议C','协议固定价','系列旅行团','散订旅游团','长包房'],
  '商旅': ['集团商旅'],
  '散客': ['散客','散客钟点房','其他','免费房','线下午夜房','订房中心'],
};
// 钟点房独立视图（不计入上述分组合计，仅单独看占比）
const GUEST_CLOCK = ['携程钟点房','美团钟点房','飞猪钟点房','官微钟点房','散客钟点房'];
// 明细渠道 → 显示组 速查表
const GUEST_GRAN2GROUP = {};
Object.keys(GUEST_GROUPS).forEach(g => GUEST_GROUPS[g].forEach(c => { GUEST_GRAN2GROUP[c] = g; }));

// 解析单个客源结构文件 → Promise<{records, granCols, noBrand}>
function dmGuestParseOne(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null });
        if (rows.length < 4) { reject(new Error('行数不足')); return; }
        const row2 = (rows[1] || []).map(c => c == null ? '' : String(c).trim());
        const granCols = []; let xiaojiCol = -1;
        for (let c = 6; c <= row2.length; c += 7) {
          const nm = row2[c - 1];
          if (nm == null) break;
          const s = String(nm).trim();
          if (!s) break;
          if (s === '酒店小计') { xiaojiCol = c; continue; }
          granCols.push({ name: s, col: c });
        }
        if (!granCols.length) { reject(new Error('未识别到渠道列')); return; }
        const records = [], noBrand = [];
        for (let i = 3; i < rows.length; i++) {
          const row = rows[i];
          if (!row || row.length < 3) continue;
          const code = String(row[2] == null ? '' : row[2]).trim();
          if (!code) continue;
          const name = row[1] != null ? String(row[1]) : '';
          const master = D.hotels.find(x => x.id === code);
          const brand = master ? master.brand : '';
          if (!brand && noBrand.indexOf(code) < 0) noBrand.push(code);
          let region = (master && master.region) ? master.region : (row[0] != null ? String(row[0]).trim() : '');
          const pc = dmGuestParseCity(name);
          const city = pc[0], province = pc[1];
          const gran = {}; let totalContr = 0;
          for (const gc of granCols) {
            const occ = dmFpToNum(row[gc.col - 1]);
            const rev = dmFpToNum(row[gc.col + 1]);
            const share = dmFpToNum(row[gc.col + 2]);
            const contr = dmFpToNum(row[gc.col + 4]);
            if ((occ != null && occ !== 0) || (rev != null && rev !== 0)) {
              gran[gc.name] = { occ: occ || 0, rev: rev || 0, share: share || 0, contr: contr || 0 };
              totalContr += (contr || 0);
            }
          }
          const totOcc = xiaojiCol > 0 ? (dmFpToNum(row[xiaojiCol - 1]) || 0) : 0;
          const totRev = xiaojiCol > 0 ? (dmFpToNum(row[xiaojiCol]) || 0) : 0;
          const avail = (totalContr > 0 && totOcc > 0) ? totOcc / totalContr : 0;
          if (Object.keys(gran).length === 0) continue;
          records.push({ code, name, region, brand, province, city, avail, occ: totOcc, rev: totRev, contr: totalContr, share: 1, gran });
        }
        resolve({ records, noBrand, granCols: granCols.map(g => g.name) });
      } catch (err) { reject(err); }
    };
    reader.onerror = () => reject(new Error('读取失败'));
    reader.readAsArrayBuffer(file);
  });
}
// 从文件名识别月份（X月 / 第X周忽略；返回 1-12 或 0）
function dmGuestMonthFromName(name) {
  const m = (name || '').match(/(\d{1,2})\s*月/);
  if (m) { const v = +m[1]; if (v >= 1 && v <= 12) return v; }
  return 0;
}
// 解析多文件并预览
async function dmGuestParseAndPreview(files) {
  const year = +document.getElementById('dmGuestYear').value;
  const forceMonth = +document.getElementById('dmGuestMonth').value;   // 0=自动
  const parsed = [];   // [{ym, label, records, granCols}]
  const errs = [];
  for (const f of files) {
    let month = forceMonth || dmGuestMonthFromName(f.name);
    if (!month) { errs.push(`${f.name}：无法识别月份（请在「月份」下拉手动指定）`); continue; }
    try {
      const r = await dmGuestParseOne(f);
      const ym = year * 100 + month;
      parsed.push({ ym, month, label: year + '年' + month + '月', records: r.records, granCols: r.granCols, noBrand: r.noBrand });
    } catch (err) { errs.push(`${f.name}：${err.message}`); }
  }
  if (!parsed.length) { dmGuestSetHint('未解析到有效数据：' + errs.join('；'), true); return; }
  parsed.sort((a, b) => a.ym - b.ym);
  dmGuestResult = { parsed, errs };
  dmGuestShowPreview();
  const totHotels = parsed.reduce((s, p) => s + p.records.length, 0);
  dmGuestSetHint(`已解析 ${parsed.length} 个月份 · 合计 ${totHotels} 条门店记录${errs.length ? ' · ' + errs.length + ' 个文件跳过' : ''}`, false);
  const btn = document.getElementById('dmGuestApply');
  if (btn) btn.disabled = parsed.length === 0;
}
function dmGuestShowPreview() {
  const box = document.getElementById('dmGuestPreview');
  if (!box) return;
  if (!dmGuestResult || !dmGuestResult.parsed) { box.innerHTML = ''; return; }
  const { parsed, errs } = dmGuestResult;
  const rows = parsed.map(p => {
    let occ = 0, rev = 0; p.records.forEach(r => { occ += r.occ; rev += r.rev; });
    return `<tr>
      <td><b>${p.label}</b></td>
      <td class="num">${p.records.length}</td>
      <td class="num">${occ.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</td>
      <td class="num">¥${rev.toLocaleString('zh-CN', { maximumFractionDigits: 0 })}</td>
      <td class="num">${p.granCols.length}</td>
    </tr>`;
  }).join('');
  const errHtml = (errs && errs.length) ? `<div class="dm-fp-unmatched">跳过：${errs.join('；')}</div>` : '';
  box.innerHTML = `<div class="dm-fp-sum">将写入 <b>${parsed.length}</b> 个月份的客源数据库（应用后可在分析页选为本期/环比/同比）</div>
    <table class="dt dm-fp-table"><thead><tr><th>月份</th><th>门店数</th><th>出租间夜</th><th>房费</th><th>明细渠道</th></tr></thead><tbody>${rows}</tbody></table>${errHtml}`;
}
function dmGuestApply() {
  if (!dmGuestResult || !dmGuestResult.parsed || !dmGuestResult.parsed.length) return;
  const { parsed } = dmGuestResult;
  D.meta.guestSource = D.meta.guestSource || {};
  const GS = D.meta.guestSource;
  GS.byMonth = GS.byMonth || {};
  GS.sel = GS.sel || { cur: [], prev: [], yoy: [] };
  if (typeof GS.sel.cur === 'string') GS.sel.cur = GS.sel.cur ? [GS.sel.cur] : [];
  if (typeof GS.sel.prev === 'string') GS.sel.prev = GS.sel.prev ? [GS.sel.prev] : [];
  if (typeof GS.sel.yoy === 'string') GS.sel.yoy = GS.sel.yoy ? [GS.sel.yoy] : [];
  parsed.forEach(p => { GS.byMonth[String(p.ym)] = { label: p.label, hotels: p.records }; });
  if (window.DM) window.DM.save();
  dmGuestSetHint(`已写入 ${parsed.length} 个月份客源数据（${parsed.map(p => p.label).join('、')}），已持久化。请到「客源结构分析」页选择时间区间`, false);
  dmGuestResult = null;
  document.getElementById('dmGuestApply').disabled = true;
  document.getElementById('dmGuestPreview').innerHTML = '';
  document.getElementById('dmGuestFileLabel').textContent = '';
}
function bindGuestUpload() {
  if (dmGuestBound) return;
  dmGuestBound = true;
  const pick = document.getElementById('dmGuestPick');
  const file = document.getElementById('dmGuestFile');
  if (pick && file) pick.addEventListener('click', () => file.click());
  if (file) file.addEventListener('change', e => {
    const fs = e.target.files;
    if (!fs || !fs.length) return;
    const names = Array.from(fs).map(f => f.name);
    document.getElementById('dmGuestFileLabel').textContent = names.length > 1 ? `${names.length} 个文件` : names[0];
    // 若文件名含年份，自动同步年份下拉
    const yearMatch = (names[0] || '').match(/(20\d{2})/) || (Array.from(fs).map(f => f.name).join(' ').match(/(20\d{2})/));
    if (yearMatch) { const ys = document.getElementById('dmGuestYear'); if (ys && ['2025', '2026', '2027'].indexOf(yearMatch[1]) >= 0) ys.value = yearMatch[1]; }
    dmGuestParseAndPreview(Array.from(fs));
    e.target.value = '';
  });
}

/* ============ 临时对比分析：三档上传绑定 ============
 * pAdhoc 区域的 adPick_cur/prev/yoy → 触发对应 file input
 * 复用 dmGuestParseOne() 解析，结果存 window._ADHOC_DATA */
function bindAdhocUploads() {
  // 初始化存储
  if (!window._ADHOC_DATA) {
    window._ADHOC_DATA = { cur:null, prev:null, yoy:null };
  }
  const SLOTS = ['cur','prev','yoy'];
  SLOTS.forEach(function(slot) {
    var pick = document.getElementById('adPick_'+slot);
    var file = document.getElementById('adFile_'+slot);
    if (!pick || !file) return;
    pick.addEventListener('click', function() { file.click(); });
    file.addEventListener('change', function(e) {
      var fs = e.target.files;
      if (!fs || !fs.length) return;
      var f = fs[0];
      var hintEl = document.getElementById('adHint_'+slot);
      if (hintEl) { hintEl.textContent = '解析中…'; hintEl.className = 'dm-hint'; }
      // 自动填标签
      var labelEl = document.getElementById('adLabel_'+slot);
      if (labelEl && !labelEl.value) {
        var m = f.name.match(/(20\d{2})[年\-\.]*(\d{1,2})/);
        if (m) labelEl.value = m[1]+'年'+Number(m[2])+'月';
        else labelEl.value = f.name.replace(/\.(xlsx|xls|csv)$/i,'');
      }
      dmGuestParseOne(f).then(function(res) {
        window._ADHOC_DATA[slot] = { fileName:f.name, label:'', records:res.records, granCols:res.granCols };
        if (hintEl) { hintEl.textContent = '✓ '+f.name+' ('+res.records.length+'店)'; hintEl.className = 'dm-hint ok'; }
        // 同步标签
        if (labelEl && labelEl.value) window._ADHOC_DATA[slot].label = labelEl.value;
        tryRenderAdhoc();
      }).catch(function(err) {
        console.warn('[adhoc] parse error:', err.message);
        if (hintEl) { hintEl.textContent = '✗ 解析失败: '+err.message; hintEl.className = 'dm-hint err'; }
      });
      e.target.value = '';
    });
    // 标签变更同步到数据
    var labelEl2 = document.getElementById('adLabel_'+slot);
    if (labelEl2) labelEl2.addEventListener('input', function() {
      if (window._ADHOC_DATA[slot]) window._ADHOC_DATA[slot].label = labelEl2.value;
    });
  });
  // 清空按钮
  var clearBtn = document.getElementById('adClear');
  if (clearBtn) clearBtn.addEventListener('click', function() {
    if (!confirm('确定清空全部已上传的临时对比数据？')) return;
    window._ADHOC_DATA = { cur:null, prev:null, yoy:null };
    SLOTS.forEach(function(s) {
      var h = document.getElementById('adHint_'+s); if(h){h.textContent='未上传';h.className='dm-hint';}
      var l = document.getElementById('adLabel_'+s); if(l) l.value='';
    });
    document.getElementById('adKpi').innerHTML = '';
    document.getElementById('tbl-adhoc-main').innerHTML = '';
    var chEl = document.getElementById('ch-adhocDim');
    if (chEl && window.echarts) { var inst = echarts.getInstanceByDom(chEl); if(inst)inst.dispose(); chEl.innerHTML=''; }
  });
}
// 检查三档是否齐全，尝试渲染
function tryRenderAdhoc() {
  var D = window._ADHOC_DATA;
  if (!D.cur || !D.prev || !D.yoy) {
    var ready = [D.cur,D.prev,D.yoy].filter(Boolean).length;
    var s = document.getElementById('adPeriodStatus');
    if (s) s.innerHTML = '<span style="color:#64748b;font-size:12px">已上传 '+ready+'/3 档'+(ready<3?'，请继续上传剩余文件':'，正在渲染…')+'</span>';
    if (ready < 3) return;
  }
  // 三档齐了 — 渲染 KPI + 图表 + 表格（复用 guestsrc 的聚合/渲染逻辑）
  renderAdhocComparison();
}

// 临时对比分析初始化入口（guest 页面切换到 adhoc 模式时调用）
window.initAdhoc = function() {
  bindAdhocUploads();
  // 若三档已有数据（切换回来时），重新渲染
  var D = window._ADHOC_DATA;
  if (D && D.cur && D.prev && D.yoy) renderAdhocComparison();
};

function renderAdhocComparison() {
  var D = window._ADHOC_DATA;
  if (!D.cur || !D.prev || !D.yoy) return;
  var slots = { cur:D.cur, prev:D.prev, yoy:D.yoy };
  var labels = { cur:(D.cur.label||'本期'), prev:(D.prev.label||'上期'), yoy:(D.yoy.label||'同期') };

  // 状态栏
  var stEl = document.getElementById('adPeriodStatus');
  if (stEl) stEl.innerHTML = '<span style="color:#16a34a;font-size:12px;font-weight:600">✓ 三档数据就绪：'+labels.cur+' / '+labels.prev+' / '+labels.yoy+'</span>';

  // KPI 卡：各档总间夜/总营收/ADR
  var kpiEl = document.getElementById('adKpi');
  if (kpiEl) {
    var kpiHTML = '';
    ['cur','prev','yoy'].forEach(function(s) {
      var d = slots[s];
      var tOcc = 0, tRev = 0;
      (d.records||[]).forEach(function(r){ tOcc += (r.occ||0); tRev += (r.rev||0); });
      var adr = tOcc > 0 ? tRev/tOcc : 0;
      var clr = s==='cur'?'#2563eb':(s==='prev'?'#f59e0b':'#8b5cf6');
      kpiHTML += '<div class="act-kpi-card" style="border-top:3px solid '+clr+'">'+
        '<div class="ak-sub" style="color:'+clr+'">'+labels[s]+'</div>'+
        '<div class="ak-rate" style="font-size:22px">'+tOcc.toLocaleString()+'</div>'+
        '<div class="ak-sub">间夜 · ADR ¥'+(adr>0?Math.round(adr):'—')+' · 营收 ¥'+tRev.toLocaleString()+'</div>'+
        '<div class="ak-sub">'+(d.records||[]).length+' 家门店</div></div>';
    });
    // 环比/同比汇总
    var cOcc=0,cRev=0,pOcc=0,pRev=0,yOcc=0,yRev=0;
    slots.cur.records.forEach(function(r){cOcc+=(r.occ||0);cRev+=(r.rev||0);});
    slots.prev.records.forEach(function(r){pOcc+=(r.occ||0);pRev+=(r.rev||0);});
    slots.yoy.records.forEach(function(r){yOcc+=(r.occ||0);yRev+=(r.rev||0);});
    var momR = pOcc>0?((cOcc-pOcc)/pOcc*100):0;
    var yoyR = yOcc>0?((cOcc-yOcc)/yOcc*100):0;
    kpiHTML += '<div class="act-kpi-card" style="border-top:3px solid #16a34a">'+
      '<div class="ak-sub" style="color:#16a34a">环比</div>'+
      '<div class="ak-rate" style="font-size:22px;color:'+(momR>=0?'#dc2626':'#16a34a')+'">'+(momR>=0?'+':'')+momR.toFixed(1)+'%</div>'+
      '<div class="ak-sub">同比</div>'+
      '<div class="ak-rate" style="font-size:18px;color:'+(yoyR>=0?'#dc2626':'#16a34a')+'">'+(yoyR>=0?'+':'')+yoyR.toFixed(1)+'%</div></div>';
    kpiEl.innerHTML = kpiHTML;
  }

  // 明细表：按门店匹配，显示三档对比
  var tblEl = document.getElementById('tbl-adhoc-main');
  if (!tblEl) return;

  // 以本期为基准，匹配上期和同期
  var curMap = {};
  (slots.cur.records||[]).forEach(function(r){ curMap[r.code]=r; });
  var prevMap = {};
  (slots.prev.records||[]).forEach(function(r){ prevMap[r.code]=r; });
  var yoyMap = {};
  (slots.yoy.records||[]).forEach(function(r){ yoyMap[r.code]=r; });

  var allCodes = Object.keys(curMap).sort();
  if (!allCodes.length) { tblEl.innerHTML='<div style="padding:20px;text-align:center;color:#94a3b8">无数据</div>'; return; }

  var hdr = '<th>门店</th><th colspan="3">'+labels.cur+'</th><th colspan="3">'+labels.prev+'</th><th colspan="3">'+labels.yoy+'</th><th>环比Δ</th><th>同比Δ</th>';
  var sub = '<th></th><th>间夜</th><th>ADR</th><th>房费</th><th>间夜</th><th>ADR</th><th>房费</th><th>间夜</th><th>ADR</th><th>房费</th><th>间夜</th><th>间夜</th>';
  var rows = allCodes.map(function(code){
    var cr = curMap[code], pr = prevMap[code], yr = yoyMap[code];
    var name = (cr&&cr.name)||code;
    var cO=(cr?cr.occ:0),cR=(cr?cr.rev:0),cA=cO>0?cR/cO:0;
    var pO=(pr?pr.occ:0),pR=(pr?pr.rev:0),pA=pO>0?pR/pO:0;
    var yO=(yr?yr.occ:0),yR=(yr?yr.rev:0),yA=yO>0?yR/yO:0;
    var mD = pO>0?((cO-pO)/pO*100):0;
    var yD = yO>0?((cO-yO)/yO*100):0;
    var mCls = mD!==0?(mD<0?'color:#16a34a':'color:#dc2626'):'';
    var yCls = yD!==0?(yD<0?'color:#16a34a':'color:#dc2626'):'';
    return '<tr><td title="'+code+'" style="font-size:12px;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">'+name+'</td>'+
      '<td class="r">'+cO.toLocaleString()+'</td><td class="r">'+(cA>0?'¥'+Math.round(cA):'—')+'</td><td class="r">¥'+cR.toLocaleString()+'</td>'+
      '<td class="r">'+(pr?pO.toLocaleString():'—')+'</td><td class="r">'+(pA>0?'¥'+Math.round(pA):'—')+'</td><td class="r">'+(pr?'¥'+pR.toLocaleString():'—')+'</td>'+
      '<td class="r">'+(yr?yO.toLocaleString():'—')+'</td><td class="r">'+(yA>0?'¥'+Math.round(yA):'—')+'</td><td class="r">'+(yr?'¥'+yR.toLocaleString():'—')+'</td>'+
      '<td class="r" style="'+mCls+'">'+(mD!==0?(mD>=0?'+':'')+mD.toFixed(1)+'%':'—')+'</td>'+
      '<td class="r" style="'+yCls+'">'+(yD!==0?(yD>=0?'+':'')+yD.toFixed(1)+'%':'—')+'</td></tr>';
  }).join('');
  // 合计行
  var tCO=0,tCR=0,tPO=0,tPR=0,tYO=0,tYR=0;
  allCodes.forEach(function(c){var r=curMap[c];if(r){tCO+=r.occ;tCR+=r.rev;} var r2=prevMap[c];if(r2){tPO+=r2.occ;tPR+=r2.rev;} var r3=yoyMap[c];if(r3){tYO+=r3.occ;tYR+=r3.rev;}});
  var tmD=tPO>0?((tCO-tPO)/tPO*100):0, tyD=tYO>0?((tCO-tYO)/tYO*100):0;
  rows+='<tr style="background:#f8fafc;font-weight:700"><td>合计</td>'+
    '<td class="r">'+tCO.toLocaleString()+'</td><td class="r">'+(tCO>0?'¥'+Math.round(tCR/tCO):'—')+'</td><td class="r">¥'+tCR.toLocaleString()+'</td>'+
    '<td class="r">'+tPO.toLocaleString()+'</td><td class="r">'+(tPO>0?'¥'+Math.round(tPR/tPO):'—')+'</td><td class="r">¥'+tPR.toLocaleString()+'</td>'+
    '<td class="r">'+tYO.toLocaleString()+'</td><td class="r">'+(tYO>0?'¥'+Math.round(tYR/tYO):'—')+'</td><td class="r">¥'+tYR.toLocaleString()+'</td>'+
    '<td class="r">'+(tmD!==0?(tmD>=0?'+':'')+tmD.toFixed(1)+'%':'—')+'</td>'+
    '<td class="r">'+(tyD!==0?(tyD>=0?'+':'')+tyD.toFixed(1)+'%':'—')+'</td></tr>';
  tblEl.innerHTML = '<table class="dt"><thead><tr>'+hdr+'</tr><tr class="sub">'+sub+'</tr></thead><tbody>'+rows+'</tbody></table>';
}
function dmMaintSetHint(msg, isErr) {
  const el = document.getElementById('dmMaintHint');
  if (!el) return;
  el.textContent = msg || '';
  el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : ''));
}
function dmMaintRefreshMonths() {
  const type = document.getElementById('dmMaintType').value;
  const year = document.getElementById('dmMaintYear').value;
  const sel = document.getElementById('dmMaintMonth');
  let months = [];
  if (type === 'guest') {
    // 按年月库：列出已上传的所有 ym（可按年份筛选）
    const bm = (D.meta.guestSource && D.meta.guestSource.byMonth) || {};
    let yms = Object.keys(bm).map(k => +k).filter(k => Math.floor(k / 100) === +year).sort((a, b) => a - b);
    if (!yms.length) { sel.innerHTML = '<option value="">该年份无客源数据</option>'; return; }
    sel.innerHTML = yms.map(ym => `<option value="${ym}">${bm[String(ym)].label || (ym % 100) + '月'}</option>`).join('');
    return;
  } else if (type === 'feetrack') {
    const fp = D.meta.feeProgress || {};
    const set = new Set();
    Object.values(fp).forEach(m => { Object.keys(m).forEach(k => set.add(Number(k))); });
    months = Array.from(set).sort((a, b) => a - b);
  } else {
    months = (D.meta.months || []).filter(m => Math.floor(m / 100) === +year).map(m => m % 100);
  }
  if (!months.length) months = [7, 8, 9, 10, 11, 12];
  sel.innerHTML = months.map(m => `<option value="${m}">${m}月</option>`).join('');
}
function dmMaintTypeChange() {
  const type = document.getElementById('dmMaintType').value;
  const showYear = type === 'op' || type === 'fee' || type === 'touliu' || type === 'guest';
  document.getElementById('dmMaintYear').style.display = showYear ? '' : 'none';
  document.getElementById('dmMaintYearLab').style.display = showYear ? '' : 'none';
  dmMaintRefreshMonths();
}
function dmMaintDelete() {
  const type = document.getElementById('dmMaintType').value;
  const year = document.getElementById('dmMaintYear').value;
  const mval = document.getElementById('dmMaintMonth').value;
  const month = Number(mval);
  if (!mval) return;
  let cnt = 0;
  let delLabel = month ? (month + '月') : mval;
  if (type === 'guest') {
    // 按年月库：删除指定 ym 整月客源数据
    const GS = D.meta.guestSource || {};
    GS.byMonth = GS.byMonth || {};
    if (!GS.byMonth[mval]) { dmMaintSetHint('该月份无客源数据', true); return; }
    delLabel = GS.byMonth[mval].label || mval;
    delete GS.byMonth[mval];
    // 若该 ym 正被选为对比区间，清除选择
    if (GS.sel) { ['cur', 'prev', 'yoy'].forEach(s => { if (GS.sel[s] === mval) GS.sel[s] = ''; }); }
    cnt = 1;
  } else if (type === 'feetrack') {
    const fp = D.meta.feeProgress || {};
    Object.keys(fp).forEach(code => { if (fp[code][month]) { delete fp[code][month]; cnt++; } });
  } else {
    const ym = (+year) * 100 + month;
    for (const h of D.hotels) {
      const mm = h.monthly.find(x => x.m === ym);
      if (!mm) continue;
      if (type === 'op') { if (mm.op) { delete mm.op; cnt++; } }
      else if (type === 'fee') { if (mm.target != null || mm.revTgt != null || mm.actual != null || mm.rev != null) { mm.target = null; mm.revTgt = null; mm.actual = null; mm.rev = null; cnt++; } }
      else if (type === 'touliu') { if (mm.tbudget != null || mm.tspend != null) { mm.tbudget = null; mm.tspend = null; mm.tbrought = null; mm.tcomp = null; mm.troi = null; mm.tchannels = {}; cnt++; } }
    }
  }
  if (window.DM) window.DM.save();
  dmMaintSetHint(`已删除 ${cnt} 条「${delLabel}」「${dmMaintTypeName(type)}」数据（已持久化）`, false);
}
function dmMaintTypeName(t) {
  return { op: '实际经营', fee: '管理费/营收', touliu: '投流ROI', guest: '客源结构', feetrack: '管理费收取追踪' }[t] || t;
}
function dmMaintEdit() {
  const type = document.getElementById('dmMaintType').value;
  const year = document.getElementById('dmMaintYear').value;
  const month = Number(document.getElementById('dmMaintMonth').value);
  if (!month) return;
  dmMaintOpenEditModal(type, year, month);
}
function dmMaintOpenEditModal(type, year, month) {
  const ym = (+year) * 100 + month;
  let rows = '', title = '';
  if (type === 'op') {
    title = `修改 ${month}月 实际经营数据（总收入/综合OCC/ADR/RevPAR）`;
    rows = D.hotels.filter(h => h.monthly.find(x => x.m === ym && x.op)).map(h => {
      const op = h.monthly.find(x => x.m === ym).op;
      return `<tr data-code="${h.id}">
        <td class="mono">${h.id}</td><td>${(h.name || '').replace(/</g, '&lt;')}</td>
        <td><input class="mm-edit" data-f="totalRev" value="${op.totalRev != null ? op.totalRev : ''}" style="width:96px"></td>
        <td><input class="mm-edit" data-f="occ" value="${op.occ != null ? (op.occ < 2 ? (op.occ * 100).toFixed(1) : op.occ) : ''}" style="width:72px"></td>
        <td><input class="mm-edit" data-f="adr" value="${op.adr != null ? op.adr : ''}" style="width:72px"></td>
        <td><input class="mm-edit" data-f="revpar" value="${op.revpar != null ? op.revpar : ''}" style="width:72px"></td>
      </tr>`;
    }).join('');
    dmMaintEditRender(title, rows, 'op', ym);
  } else if (type === 'fee') {
    title = `修改 ${month}月 管理费/营收（预算/实际）`;
    rows = D.hotels.filter(h => { const mm = h.monthly.find(x => x.m === ym); return mm && (mm.target != null || mm.actual != null || mm.revTgt != null || mm.rev != null); }).map(h => {
      const mm = h.monthly.find(x => x.m === ym);
      return `<tr data-code="${h.id}">
        <td class="mono">${h.id}</td><td>${(h.name || '').replace(/</g, '&lt;')}</td>
        <td><input class="mm-edit" data-f="target" value="${mm.target != null ? mm.target : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="revTgt" value="${mm.revTgt != null ? mm.revTgt : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="actual" value="${mm.actual != null ? mm.actual : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="rev" value="${mm.rev != null ? mm.rev : ''}" style="width:84px"></td>
      </tr>`;
    }).join('');
    dmMaintEditRender(title, rows, 'fee', ym);
  } else if (type === 'touliu') {
    title = `修改 ${month}月 投流数据（预算/投入/产出）`;
    rows = D.hotels.filter(h => { const mm = h.monthly.find(x => x.m === ym); return mm && (mm.tbudget != null || mm.tspend != null); }).map(h => {
      const mm = h.monthly.find(x => x.m === ym);
      return `<tr data-code="${h.id}">
        <td class="mono">${h.id}</td><td>${(h.name || '').replace(/</g, '&lt;')}</td>
        <td><input class="mm-edit" data-f="tbudget" value="${mm.tbudget != null ? mm.tbudget : ''}" style="width:90px"></td>
        <td><input class="mm-edit" data-f="tspend" value="${mm.tspend != null ? mm.tspend : ''}" style="width:90px"></td>
        <td><input class="mm-edit" data-f="tbrought" value="${mm.tbrought != null ? mm.tbrought : ''}" style="width:90px"></td>
      </tr>`;
    }).join('');
    dmMaintEditRender(title, rows, 'touliu', ym);
  } else if (type === 'feetrack') {
    title = `修改 ${month}月 管理费收取追踪（mgtTgt/mgtAct/revTgt/revAct）`;
    const fp = D.meta.feeProgress || {};
    rows = Object.keys(fp).filter(code => fp[code][month]).map(code => {
      const e = fp[code][month]; const h = D.hotels.find(x => x.id === code);
      return `<tr data-code="${code}">
        <td class="mono">${code}</td><td>${(h ? h.name : code).replace(/</g, '&lt;')}</td>
        <td><input class="mm-edit" data-f="mgtTgt" value="${e.mgtTgt != null ? e.mgtTgt : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="mgtAct" value="${e.mgtAct != null ? e.mgtAct : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="revTgt" value="${e.revTgt != null ? e.revTgt : ''}" style="width:84px"></td>
        <td><input class="mm-edit" data-f="revAct" value="${e.revAct != null ? e.revAct : ''}" style="width:84px"></td>
      </tr>`;
    }).join('');
    dmMaintEditRender(title, rows, 'feetrack', month);
  } else if (type === 'guest') {
    // 按年月库：客源为整表上传，修改请在数据管理页重新选择「年份+月份」上传覆盖对应 ym
    dmMaintSetHint('客源结构为整表按「年·月」上传，修改请在数据管理页重新选择年份+月份上传，会覆盖该月数据', false);
    return;
  }
}
function dmMaintEditRender(title, rows, type, key, year) {
  const modal = document.createElement('div');
  modal.className = 'dm-modal-mask';
  const headMap = {
    op: '<th>代码</th><th>名称</th><th>总收入</th><th>OCC(%)</th><th>ADR</th><th>RevPAR</th>',
    fee: '<th>代码</th><th>名称</th><th>管理费预算</th><th>营收预算</th><th>管理费实际</th><th>营收实际</th>',
    touliu: '<th>代码</th><th>名称</th><th>预算</th><th>投入</th><th>产出</th>',
    feetrack: '<th>代码</th><th>名称</th><th>预算综合管理费</th><th>实际综合管理费</th><th>预算营收</th><th>实际营收</th>',
    guest: '<th>代码</th><th>名称</th><th>渠道</th><th>出租间夜</th><th>房费收入</th>'
  };
  modal.innerHTML = `<div class="dm-modal">
    <div class="dm-modal-h"><h3>${title}</h3><button class="drawer-x" id="dmMaintX">✕</button></div>
    <div class="dm-modal-b" style="max-height:62vh;overflow:auto"><table class="dt"><thead><tr>${headMap[type]}</tr></thead><tbody>${rows || '<tr><td colspan="6" style="padding:18px;text-align:center;color:#64748b">该月无数据，可先上传</td></tr>'}</tbody></table></div>
    <div class="dm-modal-f"><button class="btn" id="dmMaintSave">保存</button><button class="btn ghost" id="dmMaintCancel">取消</button></div>
  </div>`;
  document.body.appendChild(modal);
  const close = () => modal.remove();
  modal.querySelector('#dmMaintX').addEventListener('click', close);
  modal.querySelector('#dmMaintCancel').addEventListener('click', close);
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  modal.querySelector('#dmMaintSave').addEventListener('click', () => {
    let cnt = 0;
    modal.querySelectorAll('tbody tr').forEach(tr => {
      const code = tr.dataset.code, hi = tr.dataset.hi, ci = tr.dataset.ci;
      tr.querySelectorAll('.mm-edit').forEach(inp => {
        const f = inp.dataset.f; let v = inp.value === '' ? null : Number(inp.value); if (isNaN(v)) v = null;
        if (type === 'op') { const h = D.hotels.find(x => x.id === code); const mm = h && h.monthly.find(x => x.m === key); if (mm && mm.op) { if (f === 'occ') mm.op.occ = v == null ? null : v / 100; else mm.op[f] = v; cnt++; } }
        else if (type === 'fee') { const h = D.hotels.find(x => x.id === code); const mm = h && h.monthly.find(x => x.m === key); if (mm) { mm[f] = v; cnt++; } }
        else if (type === 'touliu') { const h = D.hotels.find(x => x.id === code); const mm = h && h.monthly.find(x => x.m === key); if (mm && (mm.tbudget != null || mm.tspend != null || v != null)) { mm[f] = v; if (f === 'tbudget' || f === 'tspend') { mm.tcomp = (mm.tbudget > 0 && mm.tspend != null) ? mm.tspend / mm.tbudget : null; } if (f === 'tspend' || f === 'tbrought') { mm.troi = (mm.tspend > 0 && mm.tbrought != null) ? mm.tbrought / mm.tspend : null; } cnt++; } }
        else if (type === 'feetrack') { D.meta.feeProgress = D.meta.feeProgress || {}; D.meta.feeProgress[code] = D.meta.feeProgress[code] || {}; D.meta.feeProgress[code][key] = D.meta.feeProgress[code][key] || {}; D.meta.feeProgress[code][key][f] = v; cnt++; }
        // 注：客源(guest)编辑模态已不再开启（新三期整表模型），此处无 guest 分支
      });
    });
    if (window.DM) window.DM.save();
    close();
    dmMaintSetHint(`已保存 ${cnt} 处修改（${dmMaintTypeName(type)}），已持久化`, false);
  });
}
function bindDataMaint() {
  const type = document.getElementById('dmMaintType');
  const year = document.getElementById('dmMaintYear');
  const del = document.getElementById('dmMaintDel');
  const edit = document.getElementById('dmMaintEdit');
  if (type) { type.addEventListener('change', dmMaintTypeChange); }
  if (year) { year.addEventListener('change', dmMaintRefreshMonths); }
  if (del) del.addEventListener('click', () => {
    const type = document.getElementById('dmMaintType').value;
    const msel = document.getElementById('dmMaintMonth');
    const lbl = type === 'guest' ? (msel.options[msel.selectedIndex] ? msel.options[msel.selectedIndex].text : msel.value) : (msel.value + '月');
    if (!msel.value) return;
    if (!confirm(`确定删除「${lbl}」「${dmMaintTypeName(type)}」的全部数据？此操作不可通过撤销，需重新上传。删除前建议先导出 data.js 备份。`)) return;
    dmMaintDelete();
  });
  if (edit) edit.addEventListener('click', dmMaintEdit);
}
