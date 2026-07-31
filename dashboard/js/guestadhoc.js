/* ============ 临时对比分析（独立数据源 D.meta.adhoc，不与任何其它数据关联）
   页内直接上传「本期 / 上期 / 同期」三张《客源结构》表 → 即时环比(本期vs上期)/同比(本期vs同期)分析
   仅供临时对比使用；数据存本地 localStorage(dm_adhoc_v1)，可一键清空 ============ */
(function () {
  'use strict';
  const D = window.DASHBOARD_DATA;

  const GROUP_ORDER = ['OTA', '抖音', '会员', '企业会员', '商旅', '散客'];
  const GROUP_COLOR = { 'OTA': '#3b82f6', '抖音': '#22c55e', '会员': '#eab308', '企业会员': '#f97316', '商旅': '#a855f7', '散客': '#06b6d4' };
  /* 汇总模板兼容：9渠道汇总表的「大类列名」→ 主渠道组。无子渠道明细时直接计入。
     明细文件（含携程/美团/飞猪等）不受影响：大类名不在子渠道集合，仅当 gran 中存在
     且未被子渠道覆盖时才累加，避免重复。 */
  const GROUP_ALIASES = {
    'OTA': 'OTA', '格美': 'OTA',
    '抖音': '抖音',
    '会员': '会员', '微信': '会员',
    '企业会员': '企业会员',
    '散客': '散客', '其他': '散客', '电话': '散客',
  };
  const SLOT_COLOR = { yoy: '#94a3b8', prev: '#60a5fa', cur: '#dc2626' };
  const SLOT_NAME = { cur: '本期', prev: '上期', yoy: '同期' };
  const GUEST_GROUPS = {
    'OTA': ['携程', '携程钟点房', '携程会员', '同程艺龙', '美团', '美团钟点房', '飞猪', '飞猪会员', '飞猪钟点房', '京东', '支付宝出行', '小红书', '缤客', '安可达', '亿客行'],
    '抖音': ['抖音直连', '抖音非直连'],
    '会员': ['官微会员', '官微午夜房', '官微钟点房', '会员步入'],
    '企业会员': ['官微企会', '企会步入', '协议C', '协议固定价', '系列旅行团', '散订旅游团', '长包房'],
    '商旅': ['集团商旅'],
    '散客': ['散客', '散客钟点房', '其他', '免费房', '线下午夜房', '订房中心'],
  };
  const _SUB_SET = new Set();
  GROUP_ORDER.forEach(g => (GUEST_GROUPS[g] || []).forEach(c => _SUB_SET.add(c)));
  /* 核心子渠道（直接展示）；其余归入「其它XX」可折叠组 */
  const GROUP_MAIN = {
    '企业会员': ['官微企会', '企会步入'],
    '散客': ['散客', '散客钟点房', '其他'],
    // 未列出的组 = 全部子渠道都直接展示（不分组）
  };

  /* OTA 二级品牌分组：OTA展开后 → 每个品牌可再展开看子渠道 */
  const OTA_BRAND_GROUPS = {
    '携程': ['携程', '携程会员', '携程钟点房'],
    '美团': ['美团', '美团钟点房'],
    '飞猪': ['飞猪', '飞猪会员', '飞猪钟点房'],
  };
  // OTA 中不属于任何品牌组的独立渠道（直接展示，不折叠）
  const OTA_STANDALONE = ['同程艺龙'];

  const astate = {
    filters: { regions: [], brands: [], excludeRegions: [], hotel: '', age: 'all' },
    showMom: true, showYoy: true,
    showMetrics: { occ: true, rev: true, adr: true, contr: true, share: true },
    channelValMode: false,
    showRawPrev: false,
    showRawYoy: false,
    trendMetric: 'occ',
  };
  const charts = {};
  let _inited = false;

  /* ---------- 数据访问 ---------- */
  const AK_LS_KEY = 'dm_adhoc_v1';
  function Aroot() { return D.meta.adhoc || (D.meta.adhoc = { slots: { cur: null, prev: null, yoy: null } }); }
  function slot(s) { const r = Aroot(); return r.slots ? r.slots[s] : null; }
  function hasAny() { const r = Aroot(); return !!(r.slots && (r.slots.cur || r.slots.prev || r.slots.yoy)); }
  function aHydrate() {
    try { const raw = localStorage.getItem(AK_LS_KEY); if (raw) { const o = JSON.parse(raw); if (o && o.slots) D.meta.adhoc = o; } }
    catch (e) { console.warn('[ADHOC] hydrate failed', e); }
  }
  function aPersist() {
    try {
      if (hasAny()) localStorage.setItem(AK_LS_KEY, JSON.stringify(Aroot()));
      else localStorage.removeItem(AK_LS_KEY);
    } catch (e) { console.warn('[ADHOC] persist failed', e); }
  }
  window.adhocPersist = aPersist;
  aHydrate();

  /* ---------- 聚合（间夜/房费口径，与月度客源一致） ---------- */
  function aggHotels(hotels) {
    const total = { occ: 0, rev: 0, avail: 0 };
    const groups = {};
    GROUP_ORDER.forEach(g => { groups[g] = { occ: 0, rev: 0 }; });
    (hotels || []).forEach(h => {
      total.occ += h.occ || 0; total.rev += h.rev || 0; total.avail += h.avail || 0;
      const used = new Set();
      GROUP_ORDER.forEach(g => {
        GUEST_GROUPS[g].forEach(cn => {
          const gv = h.gran && h.gran[cn];
          if (gv) { groups[g].occ += gv.occ || 0; groups[g].rev += gv.rev || 0; used.add(cn); }
        });
      });
      // 汇总模板兼容：把未被子渠道覆盖的大类列名计入对应组
      Object.keys(GROUP_ALIASES).forEach(alias => {
        if (used.has(alias)) return;
        const g = GROUP_ALIASES[alias];
        const gv = h.gran && h.gran[alias];
        if (gv) { groups[g].occ += gv.occ || 0; groups[g].rev += gv.rev || 0; }
      });
    });
    GROUP_ORDER.forEach(g => {
      const o = groups[g].occ;
      groups[g].adr = o > 0 ? groups[g].rev / o : 0;
      groups[g].share = total.occ > 0 ? o / total.occ : 0;
      groups[g].contr = total.avail > 0 ? o / total.avail : 0;
    });
    total.adr = total.occ > 0 ? total.rev / total.occ : 0;
    return { total, groups };
  }
  function scopeHotels(s) {
    const sl = slot(s);
    let out = (sl && sl.hotels) ? sl.hotels.slice() : [];
    const f = astate.filters;
    if (f.regions && f.regions.length) out = out.filter(h => f.regions.indexOf(h.region) >= 0);
    if (f.excludeRegions && f.excludeRegions.length) out = out.filter(h => f.excludeRegions.indexOf(h.region) < 0);
    if (f.brands && f.brands.length) out = out.filter(h => f.brands.indexOf(h.brand) >= 0);
    if (f.age && f.age !== 'all') out = out.filter(h => hotelAgeBucket(h) === f.age);
    if (f.hotel && f.hotel.trim()) {
      const q = f.hotel.trim().toLowerCase();
      out = out.filter(h => (h.name || '').toLowerCase().indexOf(q) >= 0 || (h.code || '').toLowerCase().indexOf(q) >= 0);
    }
    return out;
  }
  function hotelAgeBucket(h) {
    let openDate = h.open;
    if (!openDate && h.code && D && D.hotels) {
      const m = D.hotels.find(x => x.code === h.code || x.id === h.code);
      if (m) openDate = m.open;
    }
    const years = yearsSince(openDate);   // 默认 = refDate()：当前筛选月份最大月月底
    if (years == null) return '5+';
    if (years <= 2) return '0-2';
    if (years <= 4) return '3-4';
    return '5+';
  }
  function curHotels() { return scopeHotels('cur'); }
  function prevHotels() { return scopeHotels('prev'); }
  function yoyHotels() { return scopeHotels('yoy'); }

  /* ---------- 多选框（区域 / 品牌 通用） ---------- */
  function multiVal(id) { const el = document.getElementById(id); if (!el) return []; return (el.getAttribute('data-val') || '').split(',').filter(Boolean); }
  function multiSet(id, vals) { const el = document.getElementById(id); if (!el) return; el.setAttribute('data-val', vals.join(',')); refreshMultiBtn(id); }
  function refreshMultiBtn(id) {
    const el = document.getElementById(id); if (!el) return;
    const vals = multiVal(id);
    const btn = document.getElementById(id + 'Btn'); if (!btn) return;
    const isEx = /Ex$/.test(id);
    btn.textContent = vals.length ? (vals.length <= 3 ? vals.join('、') : (isEx ? ('已排除 ' + vals.length + ' 项') : ('已选 ' + vals.length + ' 项'))) : (isEx ? '不排除' : '全部');
    btn.classList.toggle('ph', !vals.length);
  }
  function buildOptions(id, opts) {
    const dd = document.getElementById(id + 'DD'); if (!dd) return;
    if (!opts.length) { dd.innerHTML = '<div style="padding:10px 12px;color:#94a3b8;font-size:12px">暂无可选数据</div>'; return; }
    const sel = multiVal(id);
    const items = opts.map(o => `<label class="gs-mopt"><input type="checkbox" value="${o.v}" ${sel.indexOf(o.v) >= 0 ? 'checked' : ''}/> ${o.label}</label>`).join('');
    dd.innerHTML = `<div class="gs-mopt gs-head"><label class="gs-all"><input type="checkbox" data-all="1"/> 全选</label></div>` + items;
  }
  function bindMulti(id, onChange) {
    const el = document.getElementById(id); if (!el) return;
    const btn = document.getElementById(id + 'Btn');
    const dd = document.getElementById(id + 'DD');
    if (btn) btn.addEventListener('click', e => { e.stopPropagation(); dd.style.display = (dd.style.display === 'block') ? 'none' : 'block'; });
    if (dd) {
      dd.addEventListener('click', e => e.stopPropagation());
      dd.addEventListener('change', e => {
        const t = e.target; if (t.type !== 'checkbox') return;
        let cur = multiVal(id);
        if (t.dataset.all) { cur = t.checked ? Array.from(dd.querySelectorAll('input[type=checkbox][value]')).map(c => c.value) : []; buildOptions(id, _optCache[id] || []); multiSet(id, cur); }
        else { const v = t.value; if (t.checked) { if (cur.indexOf(v) < 0) cur.push(v); } else cur = cur.filter(x => x !== v); multiSet(id, cur); }
        if (onChange) onChange();
      });
    }
  }
  const _optCache = {};
  function setOptions(id, opts) { _optCache[id] = opts; buildOptions(id, opts); }
  function uniqueVals(field) {
    const set = new Set();
    ['cur', 'prev', 'yoy'].forEach(s => { const sl = slot(s); if (sl && sl.hotels) sl.hotels.forEach(h => { if (h[field]) set.add(h[field]); }); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }

  /* ---------- 初始化 ---------- */
  function initAdhoc() {
    if (!_inited) { bindStatic(); _inited = true; }
    rebuildFilters();
    renderUploadState();
    if (!hasAny()) {
      const box = document.getElementById('adKpi');
      if (box) box.innerHTML = '<div style="grid-column:1/-1;padding:24px;text-align:center;color:#94a3b8">请在上方分别上传「本期 / 上期 / 同期」三张《客源结构》表，即可生成对比分析（三档可只传部分）</div>';
      ['ch-adhocDim', 'ch-adhocRegion'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
      ['tbl-adhoc-main', 'tbl-adhoc-region'].forEach(id => { const el = document.getElementById(id); if (el) el.innerHTML = ''; });
      const st = document.getElementById('adPeriodStatus'); if (st) st.innerHTML = '';
      return;
    }
    renderAll();
  }
  function rebuildFilters() {
    setOptions('adFilterRegion', uniqueVals('region').map(r => ({ v: r, label: r })));
    setOptions('adFilterRegionEx', uniqueVals('region').map(r => ({ v: r, label: r })));
    setOptions('adFilterBrand', uniqueVals('brand').map(b => ({ v: b, label: b })));
    refreshMultiBtn('adFilterRegion'); refreshMultiBtn('adFilterBrand'); refreshMultiBtn('adFilterRegionEx');
  }
  function bindStatic() {
    // 三档上传
    ['cur', 'prev', 'yoy'].forEach(s => {
      const pick = document.getElementById('adPick_' + s);
      const file = document.getElementById('adFile_' + s);
      if (pick && file) pick.addEventListener('click', () => file.click());
      if (file) file.addEventListener('change', e => {
        const f = e.target.files && e.target.files[0];
        if (f) uploadSlot(s, f);
        e.target.value = '';
      });
    });
    // 清空
    const clr = document.getElementById('adClear');
    if (clr) clr.addEventListener('click', () => {
      if (!confirm('确认清空本期/上期/同期全部临时数据？')) return;
      D.meta.adhoc = { slots: { cur: null, prev: null, yoy: null } };
      aPersist();
      initAdhoc();
    });
    // 筛选
    bindMulti('adFilterRegion', () => { astate.filters.regions = multiVal('adFilterRegion'); renderAll(); });
    bindMulti('adFilterRegionEx', () => { astate.filters.excludeRegions = multiVal('adFilterRegionEx'); renderAll(); });
    bindMulti('adFilterBrand', () => { astate.filters.brands = multiVal('adFilterBrand'); renderAll(); });
    const age = document.getElementById('adFilterAge'); if (age) age.addEventListener('change', e => { astate.filters.age = e.target.value; renderAll(); });
    const hs = document.getElementById('adHotelSearch'); if (hs) hs.addEventListener('input', e => { astate.filters.hotel = e.target.value; renderAll(); });
    const mom = document.getElementById('adShowMom'); if (mom) mom.addEventListener('change', e => { astate.showMom = e.target.checked; renderAll(); });
    const yoy = document.getElementById('adShowYoy'); if (yoy) yoy.addEventListener('change', e => { astate.showYoy = e.target.checked; renderAll(); });
    // 指标勾选
    ['occ', 'rev', 'adr', 'contr', 'share'].forEach(m => {
      const cb = document.getElementById('adMetric_' + m);
      if (cb) cb.addEventListener('change', () => { astate.showMetrics[m] = cb.checked; renderChannelDetail(); });
    });
    const vm = document.getElementById('adChannelValMode'); if (vm) vm.addEventListener('change', e => { astate.channelValMode = e.target.checked; renderChannelDetail(); });
    // 上期/同期原数据展示
    const rp = document.getElementById('adShowRawPrev'); if (rp) rp.addEventListener('change', e => { astate.showRawPrev = e.target.checked; renderChannelDetail(); });
    const ry = document.getElementById('adShowRawYoy'); if (ry) ry.addEventListener('change', e => { astate.showRawYoy = e.target.checked; renderChannelDetail(); });
    // 趋势控件
    const tm = document.getElementById('adTrendMetric'); if (tm) tm.addEventListener('change', e => { astate.trendMetric = e.target.value; renderTrendChart(); });
    GROUP_ORDER.forEach(g => { const cb = document.getElementById('adTrendCh_' + g); if (cb) cb.addEventListener('change', () => renderTrendChart()); });
    // 导出
    const ex = document.getElementById('adExport'); if (ex) ex.addEventListener('click', exportExcel);
    // 全局收起
    document.addEventListener('click', () => { ['adFilterRegion', 'adFilterBrand'].forEach(id => { const dd = document.getElementById(id + 'DD'); if (dd) dd.style.display = 'none'; }); });
    // 标签输入
    ['cur', 'prev', 'yoy'].forEach(s => {
      const lab = document.getElementById('adLabel_' + s);
      if (lab) lab.addEventListener('change', () => { const sl = slot(s); if (sl) { sl.label = lab.value || SLOT_NAME[s]; aPersist(); renderAll(); renderUploadState(); } });
    });
  }
  function uploadSlot(s, file) {
    setHint(s, '解析中…', false);
    window.dmGuestParseOne(file).then(r => {
      const labEl = document.getElementById('adLabel_' + s);
      const label = (labEl && labEl.value.trim()) || file.name.replace(/\.(xlsx|xls|csv)$/i, '') || SLOT_NAME[s];
      Aroot().slots[s] = { label, fileName: file.name, hotels: r.records, granCols: r.granCols };
      aPersist();
      setHint(s, `✓ ${r.records.length} 家门店`, false);
      rebuildFilters();
      renderUploadState();
      renderAll();
    }).catch(err => { setHint(s, '✗ ' + (err.message || '解析失败'), true); });
  }
  function setHint(s, msg, isErr) {
    const el = document.getElementById('adHint_' + s);
    if (el) { el.textContent = msg || ''; el.className = 'dm-hint' + (isErr ? ' err' : (msg ? ' ok' : '')); }
  }
  function renderUploadState() {
    ['cur', 'prev', 'yoy'].forEach(s => {
      const sl = slot(s);
      const labEl = document.getElementById('adLabel_' + s);
      if (labEl && sl && sl.label && !labEl.value) labEl.value = sl.label;
      if (sl) setHint(s, `✓ ${sl.label}（${(sl.hotels || []).length} 家）`, false);
      else { const el = document.getElementById('adHint_' + s); if (el) { el.textContent = '未上传'; el.className = 'dm-hint'; } }
    });
  }

  /* ---------- 渲染 ---------- */
  function renderAll() { renderStatus(); renderKpi(); renderTrendChart(); renderChannelDetail(); renderRegion(); }
  function labOf(s) { const sl = slot(s); return sl ? (sl.label || SLOT_NAME[s]) : '—'; }
  function renderStatus() {
    const el = document.getElementById('adPeriodStatus'); if (!el) return;
    el.innerHTML = `本期：<b>${labOf('cur')}</b>（${curHotels().length}店） ｜ 上期(环比)：${labOf('prev')} ｜ 同期(同比)：${labOf('yoy')}`;
  }

  function pct(x) { return (x == null || isNaN(x)) ? '—' : (x * 100).toFixed(1) + '%'; }
  function fmtInt(n) { return (n == null || isNaN(n)) ? '—' : Math.round(n).toLocaleString('zh-CN'); }
  function momHtml(cur, base, show) {
    if (!show) return '';
    if (cur == null || base == null || base === 0) return '<span class="mom">—</span>';
    const r = (cur - base) / base;
    return `<span class="mom ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '▲' : '▼'}${(r * 100).toFixed(1)}%</span>`;
  }
  function renderKpi() {
    const cur = aggHotels(curHotels()), prev = aggHotels(prevHotels()), yoy = aggHotels(yoyHotels());
    const cOcc = cur.total.occ, cRev = cur.total.rev, cAdr = cur.total.adr;
    const cAvail = curHotels().reduce((s, h) => s + (h.avail || 0), 0);
    const pAvail = prevHotels().reduce((s, h) => s + (h.avail || 0), 0);
    const yAvail = yoyHotels().reduce((s, h) => s + (h.avail || 0), 0);
    const occRate = cAvail > 0 ? cOcc / cAvail : null;
    const pOccRate = pAvail > 0 ? prev.total.occ / pAvail : null;
    const yOccRate = yAvail > 0 ? yoy.total.occ / yAvail : null;
    const revpar = cAvail > 0 ? cRev / cAvail : null;
    const pRevpar = pAvail > 0 ? prev.total.rev / pAvail : null;
    const yRevpar = yAvail > 0 ? yoy.total.rev / yAvail : null;
    const cards = [
      { name: '出租间夜 OCC', val: fmtInt(cOcc), mom: momHtml(cOcc, prev.total.occ, astate.showMom), yoy: momHtml(cOcc, yoy.total.occ, astate.showYoy) },
      { name: '房费收入', val: '¥' + fmtInt(cRev), mom: momHtml(cRev, prev.total.rev, astate.showMom), yoy: momHtml(cRev, yoy.total.rev, astate.showYoy) },
      { name: 'ADR', val: '¥' + (cAdr ? cAdr.toFixed(1) : '—'), mom: momHtml(cAdr, prev.total.adr, astate.showMom), yoy: momHtml(cAdr, yoy.total.adr, astate.showYoy) },
      { name: 'OCC 出租率', val: pct(occRate), mom: momHtml(occRate, pOccRate, astate.showMom), yoy: momHtml(occRate, yOccRate, astate.showYoy) },
      { name: 'RevPAR', val: '¥' + (revpar ? revpar.toFixed(1) : '—'), mom: momHtml(revpar, pRevpar, astate.showMom), yoy: momHtml(revpar, yRevpar, astate.showYoy) },
      { name: '命中门店', val: curHotels().length + ' 家', mom: '', yoy: '' },
    ];
    document.getElementById('adKpi').innerHTML = cards.map((c, i) => `
      <div class="kpi-card ${['', 'gold', 'green', 'cyan', 'purple', ''][i % 6]}">
        <div class="kl">${c.name}</div>
        <div class="kv">${c.val}</div>
        <div class="ks">环比 ${c.mom || '—'} ｜ 同比 ${c.yoy || '—'}</div>
      </div>`).join('');
  }

  /* ---------- 趋势对比图（x=渠道，三档分组柱） ---------- */
  function chart(id) {
    const el = document.getElementById(id); if (!el) return null;
    if (charts[id]) { try { charts[id].dispose(); } catch (e) {} }
    charts[id] = echarts.init(el); return charts[id];
  }
  function getTrendChannels() { return GROUP_ORDER.filter(g => { const cb = document.getElementById('adTrendCh_' + g); return cb ? cb.checked : true; }); }
  function chVal(ag, g, metric) {
    if (!ag) return 0; const gd = ag.groups[g] || {};
    switch (metric) { case 'occ': return gd.occ || 0; case 'rev': return gd.rev || 0; case 'adr': return gd.adr || 0; case 'share': return gd.share || 0; case 'contr': return gd.contr || 0; default: return gd.occ || 0; }
  }
  function metricName(m) { return m === 'occ' ? '出租间夜' : m === 'rev' ? '房费(元)' : m === 'adr' ? 'ADR(元)' : m === 'share' ? '渠道占比(%)' : '贡献率(%)'; }
  function trendFmt(m, v) { if (m === 'share' || m === 'contr') return (v * 100).toFixed(1) + '%'; if (m === 'adr') return '¥' + Math.round(v); if (m === 'rev') return '¥' + Math.round(v).toLocaleString('zh-CN'); return Math.round(v).toLocaleString('zh-CN'); }
  function renderTrendChart() {
    const c = chart('ch-adhocDim'); if (!c) return;
    const el = document.getElementById('ch-adhocDim');
    if (el && (el.clientWidth < 10 || el.clientHeight < 10)) { setTimeout(renderTrendChart, 120); return; }
    const metric = astate.trendMetric;
    const chs = getTrendChannels();
    const aggs = { cur: aggHotels(curHotels()), prev: aggHotels(prevHotels()), yoy: aggHotels(yoyHotels()) };
    const order = ['cur', 'prev', 'yoy'].filter(s => {
      if (!slot(s)) return false;
      if (s === 'yoy' && !astate.showYoy) return false;
      if (s === 'prev' && !astate.showMom) return false;
      return true;
    }); // 时间序：本期→上期→同期（受 showMom/showYoy 控制）
    if (!order.length) { c.setOption({ title: { text: '暂无数据', left: 'center', top: 'center', textStyle: { color: '#94a3b8' } }, series: [] }, true); return; }
    const series = order.map(s => ({
      name: labOf(s), type: 'bar',
      data: chs.map(g => { const v = chVal(aggs[s], g, metric); return metric === 'share' || metric === 'contr' ? +(v * 100).toFixed(1) : Math.round(v); }),
      barMaxWidth: 26,
      itemStyle: { color: SLOT_COLOR[s], borderRadius: [2, 2, 0, 0] },
      label: { show: true, position: 'top', fontSize: 9, color: SLOT_COLOR[s], formatter: p => (p.value == null || p.value === 0) ? '' : (metric === 'share' || metric === 'contr' ? p.value + '%' : p.value.toLocaleString('zh-CN')) },
    }));
    c.setOption({
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      legend: { top: 0, textStyle: { fontSize: 11 } },
      grid: { left: 60, right: 20, top: 36, bottom: 30 },
      xAxis: { type: 'category', data: chs, axisLabel: { fontSize: 11 } },
      yAxis: { type: 'value', name: metricName(metric), axisLabel: { formatter: v => metric === 'occ' || metric === 'rev' ? (v >= 10000 ? (v / 10000) + '万' : v) : v } },
      series
    }, true);
  }

  /* ---------- 子渠道聚合（按单个渠道名聚合，用于展开明细） ---------- */
  function aggSubChannels(hotels, groupName) {
    const subNames = GUEST_GROUPS[groupName] || [];
    const result = {};
    subNames.forEach(cn => { result[cn] = { occ: 0, rev: 0 }; });
    (hotels || []).forEach(h => {
      if (!h.gran) return;
      subNames.forEach(cn => {
        const gv = h.gran[cn];
        if (gv) { result[cn].occ += gv.occ || 0; result[cn].rev += gv.rev || 0; }
      });
    });
    // 计算 adr / share / contr
    const totalOcc = Object.values(result).reduce((s, r) => s + r.occ, 0);
    const totalAvail = hotels.reduce((s, h) => s + (h.avail || 0), 0);
    const gTotalOcc = GROUP_ORDER.reduce((s, g) => {
      if (g === groupName) return s + totalOcc;
      return s + (GUEST_GROUPS[g] || []).reduce((ss, cn) => ss + Object.values(hotels).reduce((sss, h) => sss + ((h.gran && h.gran[cn]) ? h.gran[cn].occ || 0 : 0), 0), 0);
    }, 0); // 全部渠道总间夜（用于占比）
    Object.keys(result).forEach(cn => {
      const o = result[cn].occ;
      result[cn].adr = o > 0 ? result[cn].rev / o : 0;
      result[cn].share = totalOcc > 0 ? o / totalOcc : 0;     // 占组内比例
      result[cn].contr = totalAvail > 0 ? o / totalAvail : 0;
    });
    return result; // { '携程':{occ,rev,adr,share,contr}, ... }
  }

  /* ---------- 渠道结构明细（指标驱动本期/环比/同比）+ 集团合计 + 可展开子渠道 ---------- */
  let _expandedGroups = {};   // { 'OTA': true, ... }     一级：主渠道
  let _expandedOthers = {};   // { 'OTA': true, ... }     二级：「其它XX」折叠组
  let _expandedOtaBrand = {}; // { '携程': true, ... }    二级：OTA品牌分组(携程/美团/飞猪)
  function toggleGroup(g) {
    _expandedGroups[g] = !_expandedGroups[g];
    renderChannelDetail();
  }
  function toggleOthers(g) {
    _expandedOthers[g] = !_expandedOthers[g];
    renderChannelDetail();
  }
  function toggleOtaBrand(brand) {
    _expandedOtaBrand[brand] = !_expandedOtaBrand[brand];
    renderChannelDetail();
  }
  function rateCell(rate, valMode, val) {
    if (rate == null) return '—';
    if (valMode) return (val >= 0 ? '+' : '') + fmtInt(val);
    return (rate >= 0 ? '+' : '') + (rate * 100).toFixed(1) + '%';
  }
  /* 环比/同比单元格：百分比指标(share/contr)在 valMode 模式下显示百分点差(pp)，避免取整变0 */
  function momCell(m, rate, cv, baseVal, valMode) {
    if (!m.isPct) return rateCell(rate, valMode, cv - baseVal);
    // 百分比指标
    if (valMode) {
      // 显示百分点差：如 +10.5pp（保留一位小数）
      const pp = (cv - baseVal) * 100;
      return (pp >= 0 ? '+' : '') + pp.toFixed(1) + 'pp';
    }
    return rateCell(rate, false, cv - baseVal);
  }
  function renderChannelDetail() {
    const cur = aggHotels(curHotels()), prev = aggHotels(prevHotels()), yoy = aggHotels(yoyHotels());
    const show = astate.showMetrics, valMode = astate.channelValMode;
    const tAvail = cur.total.avail || 0;
    // 比例型指标(贡献/占比)必须用「各期自身的总量」做分母：
    //   贡献率 = 该渠道间夜 / 当期可售间夜；占比 = 该渠道间夜 / 当期出租间夜。
    // base(g, tot) 的第二参数 tot 传入对应期的 cur.total / prev.total / yoy.total，
    // 否则上期/同期(及其环比/同比)会误用当期分母，导致贡献率/占比失真（历史 bug）。
    const metrics = [
      { key: 'occ', name: '出租间夜', fmt: fmtInt, base: (g) => g.occ || 0, isPct: false },
      { key: 'rev', name: '房费', fmt: v => '¥' + fmtInt(v), base: (g) => g.rev || 0, isPct: false },
      { key: 'adr', name: 'ADR', fmt: v => '¥' + (v || 0).toFixed(1), base: (g) => (g.occ ? g.rev / g.occ : 0), isPct: false },
      { key: 'contr', name: '渠道贡献', fmt: v => (v * 100).toFixed(1) + '%', base: (g, tot) => ((tot && tot.avail) ? (g.occ || 0) / tot.avail : 0), isPct: true },
      { key: 'share', name: '渠道占比', fmt: v => (v * 100).toFixed(1) + '%', base: (g, tot) => ((tot && tot.occ) ? (g.occ || 0) / tot.occ : 0), isPct: true },
    ].filter(m => show[m.key]);
    // 表头
    let head = '<th>渠道</th>';
    metrics.forEach(m => {
      head += `<th>${m.name}·本期</th>`;
      if (astate.showRawPrev) head += `<th class="raw-col">${m.name}·上期</th>`;
      if (astate.showRawYoy) head += `<th class="raw-col">${m.name}·同期</th>`;
      if (astate.showMom) head += `<th>${m.name}·环比</th>`;
      if (astate.showYoy) head += `<th>${m.name}·同比</th>`;
    });

    // 辅助：生成一行 <td>
    function makeCells(labelData, isTotal) {
      const { label, cssClass, dotColor, onClick } = labelData;
      const arrow = onClick ? `<span class="ch-exp-arrow">${_expandedGroups[label] ? '▼' : '▶'}</span>` : '';
      const dot = dotColor ? `<span class="dot" style="background:${dotColor}"></span>` : '';
      const clickAttr = onClick ? ` style="cursor:pointer" onclick="${onClick}"` : '';
      let t = `<td class="ch-name ${cssClass || ''}"${clickAttr}>${arrow}${dot}${label}</td>`;
      metrics.forEach(m => {
        const cv = m.base(labelData, cur.total), pv = m.base((labelData._prev || {}), prev.total), yv = m.base((labelData._yoy || {}), yoy.total);
        t += `<td class="num${isTotal ? ' total-cell' : ''}">${m.fmt(cv)}</td>`;
        if (astate.showRawPrev) t += `<td class="num raw-col">${m.fmt(pv)}</td>`;
        if (astate.showRawYoy) t += `<td class="num raw-col">${m.fmt(yv)}</td>`;
        if (astate.showMom) {
          const mom = (pv != null && pv !== 0) ? (cv - pv) / pv : null;
          t += `<td class="num ${mom == null ? '' : (mom >= 0 ? 'up' : 'down')}">${mom == null ? '—' : momCell(m, mom, cv, pv, valMode)}</td>`;
        }
        if (astate.showYoy) {
          const yr = (yv != null && yv !== 0) ? (cv - yv) / yv : null;
          t += `<td class="num ${yr == null ? '' : (yr >= 0 ? 'up' : 'down')}">${yr == null ? '—' : momCell(m, yr, cv, yv, valMode)}</td>`;
        }
      });
      return `<tr>${t}</tr>`;
    }

    // ---- 行 1: 集团合计 ----
    // 集团合计的 prev/yoy 基值直接取 prev.total / yoy.total（与 cur.total 结构一致）
    let rows = '';
    const totalRowData = Object.assign({ label: '集团合计', cssClass: 'ch-total-row', _prev: prev.total, _yoy: yoy.total }, cur.total);
    rows += makeCells(totalRowData, true);

    // ---- 各主渠道行 + 可展开子渠道行 ----
    GROUP_ORDER.forEach(g => {
      const c = cur.groups[g] || {}, p = prev.groups[g] || {}, y = yoy.groups[g] || {};
      const rowData = Object.assign({
        label: g, dotColor: GROUP_COLOR[g],
        onClick: `toggleGroup('${g}')`,
        _prev: p, _yoy: y,
      }, c);
      rows += makeCells(rowData, false);

      // 展开子渠道（按组类型差异化渲染）
      if (_expandedGroups[g]) {
        const allSubs = GUEST_GROUPS[g] || [];
        const curSubs = aggSubChannels(curHotels(), g);
        const prevSubs = slot('prev') ? aggSubChannels(prevHotels(), g) : null;
        const yoySubs = slot('yoy') ? aggSubChannels(yoyHotels(), g) : null;
        let otherSubs = []; // 提前声明，供下方"其它XX"共享块使用

        // ---- OTA 特殊处理：三级层级（品牌分组 → 子渠道）----
        if (g === 'OTA') {
          Object.keys(OTA_BRAND_GROUPS).forEach(brand => {
            const children = OTA_BRAND_GROUPS[brand];
            const isBrandExpanded = !!_expandedOtaBrand[brand];
            const brandArrow = `<span class="ch-exp-arrow">${isBrandExpanded ? '▼' : '▶'}</span>`;
            const brandClick = ` style="cursor:pointer" onclick="toggleOtaBrand('${brand}')"`;

            // 品牌聚合行
            let brandAgg = { occ: 0, rev: 0 };
            children.forEach(cn => { const s = curSubs[cn]; if (s) { brandAgg.occ += s.occ || 0; brandAgg.rev += s.rev || 0; } });
            brandAgg.adr = brandAgg.occ > 0 ? brandAgg.rev / brandAgg.occ : 0;
            brandAgg.share = (cur.groups[g] || {}).occ ? brandAgg.occ / cur.groups[g].occ : 0;
            brandAgg.contr = tAvail ? brandAgg.occ / tAvail : 0;
            let brandPrevAgg = null, brandYoyAgg = null;
          if (prevSubs) { brandPrevAgg = { occ: 0, rev: 0 }; children.forEach(cn => { const s = prevSubs[cn]; if (s) { brandPrevAgg.occ += s.occ || 0; brandPrevAgg.rev += s.rev || 0; } }); brandPrevAgg.adr = brandPrevAgg.occ > 0 ? brandPrevAgg.rev / brandPrevAgg.occ : 0; }
          if (yoySubs) { brandYoyAgg = { occ: 0, rev: 0 }; children.forEach(cn => { const s = yoySubs[cn]; if (s) { brandYoyAgg.occ += s.occ || 0; brandYoyAgg.rev += s.rev || 0; } }); brandYoyAgg.adr = brandYoyAgg.occ > 0 ? brandYoyAgg.rev / brandYoyAgg.occ : 0; }

            const brandRowData = Object.assign({ label: brand, cssClass: 'ch-sub-row ch-brand-row', _prev: brandPrevAgg, _yoy: brandYoyAgg }, brandAgg);
            rows += `<tr><td class="ch-name ch-sub-row ch-brand-row"${brandClick}>${brandArrow}${brand}</td>` +
              metrics.map(m => {
                const cv = m.base(brandRowData, cur.total);
                const pv = brandPrevAgg ? m.base(brandPrevAgg, prev.total) : null;
                const yv = brandYoyAgg ? m.base(brandYoyAgg, yoy.total) : null;
                let html = `<td class="num">${m.fmt(cv)}</td>`;
                if (astate.showRawPrev) html += `<td class="num raw-col">${pv != null ? m.fmt(pv) : '—'}</td>`;
                if (astate.showRawYoy) html += `<td class="num raw-col">${yv != null ? m.fmt(yv) : '—'}</td>`;
                if (astate.showMom && pv != null) { const mom = (pv !== 0) ? (cv - pv) / pv : null; html += `<td class="num">${mom == null ? '—' : momCell(m, mom, cv, pv, valMode)}</td>`; }
                else if (astate.showMom) html += '<td class="num">—</td>';
                if (astate.showYoy && yv != null) { const yr = (yv !== 0) ? (cv - yv) / yv : null; html += `<td class="num">${yr == null ? '—' : momCell(m, yr, cv, yv, valMode)}</td>`; }
                else if (astate.showYoy) html += '<td class="num">—</td>';
                return html;
              }).join('') + '</tr>';

            // 展开后的品牌子渠道明细
            if (isBrandExpanded) {
              children.forEach(cn => {
                const cs = curSubs[cn] || {}, ps = prevSubs ? (prevSubs[cn] || {}) : null, ys = yoySubs ? (yoySubs[cn] || {}) : null;
                const subData = { label: cn, cssClass: 'ch-sub-row ch-sub-deep', _prev: ps, _yoy: ys };
                Object.assign(subData, cs);
                rows += makeCells(subData, false);
              });
            }
          });

          // OTA 独立渠道（不归入任何品牌组的，如 同程艺龙）
          OTA_STANDALONE.forEach(cn => {
            const cs = curSubs[cn] || {}, ps = prevSubs ? (prevSubs[cn] || {}) : null, ys = yoySubs ? (yoySubs[cn] || {}) : null;
            const subData = { label: cn, cssClass: 'ch-sub-row', _prev: ps, _yoy: ys };
            Object.assign(subData, cs);
            rows += makeCells(subData, false);
          });

          // 「其它OTA」折叠组（不在品牌组和独立渠道中的剩余小渠道）
          const brandedChildren = [].concat(...Object.values(OTA_BRAND_GROUPS), OTA_STANDALONE);
          otherSubs = allSubs.filter(cn => brandedChildren.indexOf(cn) < 0);

        } else {
          // ---- 非 OTA 组：核心直接展示 + 其它折叠 ----
          let mainSubs = GROUP_MAIN[g] || allSubs;
          otherSubs = allSubs.filter(cn => mainSubs.indexOf(cn) < 0);

          // 核心子渠道
          mainSubs.forEach(cn => {
            const cs = curSubs[cn] || {}, ps = prevSubs ? (prevSubs[cn] || {}) : null, ys = yoySubs ? (yoySubs[cn] || {}) : null;
            const subData = { label: cn, cssClass: 'ch-sub-row', _prev: ps, _yoy: ys };
            Object.assign(subData, cs);
            rows += makeCells(subData, false);
          });
        }

        // 「其它XX」折叠组（OTA 和非 OTA 共用）
        if (otherSubs.length > 0) {
          const othersLabel = '其它' + g;
          const isOtherExpanded = !!_expandedOthers[g];
          const othersArrow = `<span class="ch-exp-arrow">${isOtherExpanded ? '▼' : '▶'}</span>`;
          const othersClick = ` style="cursor:pointer" onclick="toggleOthers('${g}')"`;
          // 聚合「其它」行数据
          let otherAgg = { occ: 0, rev: 0 };
          otherSubs.forEach(cn => { const s = curSubs[cn]; if (s) { otherAgg.occ += s.occ || 0; otherAgg.rev += s.rev || 0; } });
          otherAgg.adr = otherAgg.occ > 0 ? otherAgg.rev / otherAgg.occ : 0;
          otherAgg.share = (cur.groups[g] || {}).occ ? otherAgg.occ / cur.groups[g].occ : 0;
          otherAgg.contr = tAvail ? otherAgg.occ / tAvail : 0;
          let otherPrevAgg = null, otherYoyAgg = null;
          if (prevSubs) { otherPrevAgg = { occ: 0, rev: 0 }; otherSubs.forEach(cn => { const s = prevSubs[cn]; if (s) { otherPrevAgg.occ += s.occ || 0; otherPrevAgg.rev += s.rev || 0; } }); otherPrevAgg.adr = otherPrevAgg.occ > 0 ? otherPrevAgg.rev / otherPrevAgg.occ : 0; }
          if (yoySubs) { otherYoyAgg = { occ: 0, rev: 0 }; otherSubs.forEach(cn => { const s = yoySubs[cn]; if (s) { otherYoyAgg.occ += s.occ || 0; otherYoyAgg.rev += s.rev || 0; } }); otherYoyAgg.adr = otherYoyAgg.occ > 0 ? otherYoyAgg.rev / otherYoyAgg.occ : 0; }

          const otherRowData = Object.assign({ label: othersLabel, cssClass: 'ch-other-row', _prev: otherPrevAgg, _yoy: otherYoyAgg }, otherAgg);
          rows += `<tr><td class="ch-name ch-other-row"${othersClick}>${othersArrow}${othersLabel}</td>` +
            metrics.map(m => {
              const cv = m.base(otherRowData, cur.total);
              const pv = otherPrevAgg ? m.base(otherPrevAgg, prev.total) : null;
              const yv = otherYoyAgg ? m.base(otherYoyAgg, yoy.total) : null;
              let html = `<td class="num">${m.fmt(cv)}</td>`;
              if (astate.showRawPrev) html += `<td class="num raw-col">${pv != null ? m.fmt(pv) : '—'}</td>`;
              if (astate.showRawYoy) html += `<td class="num raw-col">${yv != null ? m.fmt(yv) : '—'}</td>`;
              if (astate.showMom && pv != null) { const mom = (pv !== 0) ? (cv - pv) / pv : null; html += `<td class="num">${mom == null ? '—' : momCell(m, mom, cv, pv, valMode)}</td>`; }
              else if (astate.showMom) html += '<td class="num">—</td>';
              if (astate.showYoy && yv != null) { const yr = (yv !== 0) ? (cv - yv) / yv : null; html += `<td class="num">${yr == null ? '—' : momCell(m, yr, cv, yv, valMode)}</td>`; }
              else if (astate.showYoy) html += '<td class="num">—</td>';
              return html;
            }).join('') + '</tr>';

          // 展开后的其它子渠道明细
          if (_expandedOthers[g]) {
            otherSubs.forEach(cn => {
              const cs = curSubs[cn] || {}, ps = prevSubs ? (prevSubs[cn] || {}) : null, ys = yoySubs ? (yoySubs[cn] || {}) : null;
              const subData = { label: cn, cssClass: 'ch-sub-row ch-sub-deep', _prev: ps, _yoy: ys };
              Object.assign(subData, cs);
              rows += makeCells(subData, false);
            });
          }
        }
      }
    });

    document.getElementById('tbl-adhoc-main').innerHTML = `<table class="dt ch-table"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`;
    const st = document.getElementById('adChFilterStatus'); if (st) st.textContent = '指标：' + metrics.map(m => m.name).join(' / ') + '｜' + (valMode ? '增长值' : '增长率');
  }

  /* ---------- 区域结构（本期） ---------- */
  function regionAgg(hotels) {
    const map = {};
    (hotels || []).forEach(h => { const r = h.region || '未知'; (map[r] || (map[r] = [])).push(h); });
    return Object.keys(map).map(r => ({ region: r, agg: aggHotels(map[r]), count: map[r].length })).sort((a, b) => b.agg.total.occ - a.agg.total.occ);
  }
  function renderRegion() {
    const rows = regionAgg(curHotels());
    const c = chart('ch-adhocRegion'); if (!c) return;
    const el = document.getElementById('ch-adhocRegion');
    if (el && (el.clientWidth < 10 || el.clientHeight < 10)) { setTimeout(renderRegion, 120); return; }
    const regions = rows.map(r => r.region);
    // 各区域客源占比：每个区域内渠道占比 = 渠道间夜 / 区域总间夜 * 100
    const series = GROUP_ORDER.map(g => ({
      name: g, type: 'bar', stack: 'pct',
      data: rows.map(r => {
        const total = r.agg.total.occ || 1;
        const val = r.agg.groups[g] ? r.agg.groups[g].occ : 0;
        return +(val / total * 100).toFixed(1);
      }),
      itemStyle: { color: GROUP_COLOR[g] },
      label: { show: true, position: 'inside', fontSize: 10, color: '#fff',
        formatter: p => p.value > 5 ? p.value.toFixed(0) + '%' : '' }
    }));
    c.setOption({
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: params => {
          let s = '<b>' + params[0].axisValue + '</b><br/>';
          const row = rows.find(r => r.region === params[0].axisValue);
          const total = row ? row.agg.total.occ : 0;
          let sumPct = 0;
          params.forEach(p => {
            s += p.marker + p.seriesName + ': ' + p.value.toFixed(1) + '% (' + Math.round(p.value / 100 * total) + '间夜)<br/>';
            sumPct += p.value;
          });
          s += '<b>合计: 100% (' + Math.round(total) + '间夜)</b>';
          return s;
        }
      },
      legend: { top: 0, type: 'scroll', textStyle: { fontSize: 11 } },
      grid: { left: 60, right: 20, top: 40, bottom: 30 },
      xAxis: { type: 'category', data: regions },
      yAxis: { type: 'value', max: 100, name: '客源占比(%)', axisLabel: { formatter: '{value}%' } },
      series
    }, true);
    const tblRows = rows.map(r => {
      const total = r.agg.total.occ || 1;
      const cells = GROUP_ORDER.map(g => {
        const o = r.agg.groups[g] ? r.agg.groups[g].occ : 0;
        const rev = r.agg.groups[g] ? (r.agg.groups[g].rev || 0) : 0;
        const adr = o > 0 ? rev / o : 0;
        const pct = (o / total * 100).toFixed(1);
        return `<td class="num">${fmtInt(o)}<br><span class="sub">¥${adr.toFixed(1)}</span><br><span class="sub">${pct}%</span></td>`;
      }).join('');
      return `<tr><td>${r.region}<br><span class="sub">${r.count}店</span></td>${cells}</tr>`;
    }).join('');
    document.getElementById('tbl-adhoc-region').innerHTML = `<table class="dt"><thead><tr><th>区域</th>${GROUP_ORDER.map(g => `<th>${g}<br><small>间夜/ADR/占比</small></th>`).join('')}</tr></thead><tbody>${tblRows}</tbody></table>`;
  }

  /* ---------- 导出 ---------- */
  function exportExcel() {
    if (!hasAny()) { alert('暂无可导出的数据'); return; }
    const cur = aggHotels(curHotels()), prev = slot('prev') ? aggHotels(prevHotels()) : null, yoy = slot('yoy') ? aggHotels(yoyHotels()) : null;
    const chHead = ['渠道', '本期间夜', '本期房费', 'ADR', '环比间夜', '同比间夜', '环比房费', '同比房费'];
    const chRows = GROUP_ORDER.map(g => {
      const c = cur.groups[g] || {}, p = prev ? (prev.groups[g] || {}) : {}, y = yoy ? (yoy.groups[g] || {}) : {};
      const cOcc = c.occ || 0, pOcc = p.occ || 0, yOcc = y.occ || 0, cRev = c.rev || 0, pRev = p.rev || 0, yRev = y.rev || 0;
      return [g, Math.round(cOcc), Math.round(cRev), +(cOcc ? cRev / cOcc : 0).toFixed(1), pOcc ? Math.round(cOcc - pOcc) : '', yOcc ? Math.round(cOcc - yOcc) : '', pRev ? Math.round(cRev - pRev) : '', yRev ? Math.round(cRev - yRev) : ''];
    });
    const rgRows = regionAgg(curHotels()).map(r => [r.region, r.count].concat(GROUP_ORDER.map(g => Math.round(r.agg.groups[g] ? r.agg.groups[g].occ : 0))));
    const dRows = curHotels().map(h => [h.name || '', h.code || '', h.region || '', h.brand || '', h.occ || 0, Math.round(h.rev || 0), +(h.occ ? (h.rev || 0) / h.occ : 0).toFixed(1)]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([chHead, ...chRows]), '渠道结构明细');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['区域', '门店数'].concat(GROUP_ORDER.map(g => g + '间夜')), ...rgRows]), '各区域结构');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['酒店', '代码', '区域', '品牌', '出租间夜', '房费', 'ADR'], ...dRows]), '门店明细');
    XLSX.writeFile(wb, '临时对比_' + labOf('cur') + '.xlsx');
  }

  window.initAdhoc = initAdhoc;
  window.toggleGroup = toggleGroup;     // 主渠道展开
  window.toggleOthers = toggleOthers;   // 「其它XX」二级展开
  window.toggleOtaBrand = toggleOtaBrand; // OTA品牌三级展开(携程/美团/飞猪)
})();
