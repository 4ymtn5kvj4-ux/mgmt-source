/* ============ ECharts builders ============ */
const charts = {};
const PALETTE = ['#b45309','#0d9488','#3b82f6','#f472b6','#a78bfa','#fb923c','#34d399','#60a5fa','#f87171','#facc15'];

function mk(id) {
  if (charts[id]) { charts[id].dispose(); }
  const el = document.getElementById(id);
  if (!el) return null;
  charts[id] = echarts.init(el, null, { renderer: 'canvas' });
  return charts[id];
}
function baseGrid(extra) { return Object.assign({ left: 50, right: 30, top: 30, bottom: 40, containLabel: true }, extra || {}); }
const AXIS = {
  axisLine: { lineStyle: { color: 'rgba(15,23,42,.24)' } },
  axisTick: { lineStyle: { color: 'rgba(15,23,42,.24)' } },
  axisLabel: { color: '#1e293b', fontSize: 12, fontWeight: 600 },
  splitLine: { lineStyle: { color: 'rgba(15,23,42,.12)', type: 'dashed' } },
  nameTextStyle: { color: '#334155', fontSize: 11, fontWeight: 600 }
};
const TOOLTIP = {
  backgroundColor: 'rgba(255,255,255,.98)', borderColor: 'rgba(200,147,31,.6)',
  borderWidth: 1, padding: 10, textStyle: { color: '#0f172a', fontSize: 12.5 },
  extraCssText: 'box-shadow:0 8px 24px rgba(15,23,42,.2);border-radius:8px;'
};

/* ---- region completion ranking (horizontal) ---- */
function chartRegionRank(id, rows) {
  const c = mk(id); if (!c) return;
  const sorted = rows.slice().sort((a, b) => a.rate - b.rate); // asc for horizontal
  c.setOption({
    grid: baseGrid({ left: 90, right: 50 }),
    tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' } }, TOOLTIP),
    xAxis: Object.assign({ type: 'value', axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' } }, AXIS),
    yAxis: Object.assign({ type: 'category', data: sorted.map(r => r.key) }, AXIS),
    series: [{
      type: 'bar', data: sorted.map(r => ({
        value: r.rate,
        itemStyle: { color: r.rate >= 1 ? '#22c55e' : (r.rate >= 0.8 ? '#b45309' : '#f05252'),
          borderRadius: [0, 5, 5, 0] }
      })),
      barWidth: '58%',
      label: { show: true, position: 'right', color: '#334155', formatter: p => (p.value * 100).toFixed(1) + '%' }
    }]
  });
}

/* ---- monthly dual axis: target / actual / rate ---- */
function chartMonthDual(id, hotels) {
  const c = mk(id); if (!c) return;
  const ms = scopeMonths();
  const tgt = monthlyTargetSums(hotels), act = monthlyActualSums(hotels);
  const labels = ms.map(monthLabel);
  const targets = ms.map(m => tgt[m]);
  const actuals = ms.map(m => act[m]);
  const rates = ms.map((m, i) => targets[i] > 0 ? +(actuals[i] / targets[i]).toFixed(3) : null);
  c.setOption({
    grid: baseGrid({ top: 40 }),
    tooltip: Object.assign({ trigger: 'axis' }, TOOLTIP),
    legend: { data: ['月度目标', '月度实际', '完成率'], textStyle: { color: '#334155' }, top: 0 },
    xAxis: Object.assign({ type: 'category', data: labels }, AXIS),
    yAxis: [
      Object.assign({ type: 'value', name: '金额(元)', nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
      Object.assign({ type: 'value', name: '完成率', min: 0, max: 1.2, nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' }, splitLine: { show: false } }, AXIS)
    ],
    series: [
      { name: '月度目标', type: 'bar', data: targets, barWidth: '32%', itemStyle: { color: 'rgba(96,165,250,.45)', borderRadius: [4, 4, 0, 0] } },
      { name: '月度实际', type: 'bar', itemStyle: { color: '#f05252' }, data: actuals.map(v => ({
          value: v, itemStyle: { borderRadius: [4, 4, 0, 0] }
        })), barWidth: '32%' },
      { name: '完成率', type: 'line', yAxisIndex: 1, data: rates, smooth: true,
        lineStyle: { color: '#b45309', width: 3 }, itemStyle: { color: '#b45309' },
        label: { show: true, color: '#b45309', formatter: p => p.value != null ? (p.value * 100).toFixed(0) + '%' : '' } }
    ]
  });
}

/* ---- brand contribution TOP10 (bar) ---- */
function chartBrandTop(id, rows, topN) {
  const c = mk(id); if (!c) return;
  const sorted = rows.slice().sort((a, b) => b.actual - a.actual).slice(0, topN || 10);
  const asc = sorted.slice().reverse();
  c.setOption({
    grid: baseGrid({ left: 70 }),
    tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtMoney(v) }, TOOLTIP),
    xAxis: Object.assign({ type: 'value', axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
    yAxis: Object.assign({ type: 'category', data: asc.map(r => r.key) }, AXIS),
    series: [{
      type: 'bar', data: asc.map(r => r.actual), barWidth: '55%',
      itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
        { offset: 0, color: '#b8860b' }, { offset: 0.5, color: '#d4a017' }, { offset: 1, color: '#f5c842' }]), borderRadius: [0, 5, 5, 0] },
      label: { show: true, position: 'right', color: '#78350f', fontWeight: 600, fontSize: 12, formatter: p => (p.value / 10000).toFixed(1) + '万' }
    }]
  });
}

/* ---- brand matrix bubble: x=count y=rate size=actual ---- */
function chartBrandMatrix(id, rows) {
  const c = mk(id); if (!c) return;
  const maxA = Math.max(...rows.map(r => r.actual), 1);
  c.setOption({
    grid: baseGrid({ top: 30 }),
    tooltip: Object.assign({ trigger: 'item' }, TOOLTIP, { formatter: p => {
      const d = p.data; return `<b>${d.name}</b><br/>酒店数: ${d.cnt}<br/>完成率: ${pct(d.rate)}<br/>管理费: ${fmtMoney(d.actual)}`;
    } }),
    xAxis: Object.assign({ type: 'value', name: '酒店数量', nameTextStyle: { color: '#334155' } }, AXIS),
    yAxis: Object.assign({ type: 'value', name: '完成率', min: 0, max: 1.2, nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' } }, AXIS),
    series: [{
      type: 'scatter',
      data: rows.map((r, i) => ({ name: r.key, cnt: r.count, rate: r.rate, actual: r.actual,
        value: [r.count, r.rate, r.actual],
        symbolSize: 14 + (r.actual / maxA) * 46,
        itemStyle: { color: PALETTE[i % PALETTE.length], opacity: .8, borderColor: '#fff', borderWidth: .5 } })),
      label: { show: true, formatter: p => p.data.name, position: 'top', color: '#334155', fontSize: 10 }
    }]
  });
}

/* ---- four quadrant scatter: x=revpar y=rate size=rev color=brand ---- */
function chartQuad(id, hotels) {
  const c = mk(id); if (!c) return;
  const pts = hotels.map(h => { const a = aggHotel(h); return { h, a }; }).filter(o => o.a.revpar != null && o.a.rate != null);
  const revpars = pts.map(o => o.a.revpar), rates = pts.map(o => o.a.rate);
  const mx = median(revpars), my = median(rates);
  const maxRev = Math.max(...pts.map(o => o.a.rev), 1);
  const byBrand = {};
  pts.forEach(o => { (byBrand[o.h.brand] = byBrand[o.h.brand] || []).push(o); });
  const series = Object.keys(byBrand).map((b, i) => ({
    name: b, type: 'scatter',
    data: byBrand[b].map(o => ({ name: o.h.name, value: [o.a.revpar, o.a.rate, o.a.rev],
      symbolSize: 10 + (o.a.rev / maxRev) * 40,
      itemStyle: { color: PALETTE[i % PALETTE.length], opacity: .82, borderColor: 'rgba(15,23,42,.15)', borderWidth: .5 } })),
    emphasis: { focus: 'series' }
  }));
  c.setOption({
    color: PALETTE,
    grid: baseGrid({ top: 20, left: 60 }),
    tooltip: Object.assign({ trigger: 'item' }, TOOLTIP, { formatter: p => `<b>${p.data.name}</b><br/>RevPAR: ¥${fmt(p.value[0],1)}<br/>完成率: ${pct(p.value[1])}<br/>收入: ${fmtMoney(p.value[2])}` }),
    legend: { type: 'scroll', textStyle: { color: '#334155' }, top: 0, width: '90%' },
    xAxis: Object.assign({ type: 'value', name: 'RevPAR(元)', nameTextStyle: { color: '#334155' }, scale: true,
      splitLine: { lineStyle: { color: 'rgba(15,23,42,.08)' } } }, AXIS),
    yAxis: Object.assign({ type: 'value', name: '管理费完成率', min: 0, max: 1.2, nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' } }, AXIS),
    series: series.concat([{
      type: 'scatter', data: [], markLine: {
        silent: true, symbol: 'none', lineStyle: { color: 'rgba(15,23,42,.22)', type: 'dashed' },
        data: [{ xAxis: mx }, { yAxis: my }],
        label: { color: '#334155', fontSize: 10 }
      }
    }]),
    graphic: [
      { type: 'text', right: 14, top: 28, style: { text: '优秀(高RevPAR·高完成率)', fill: 'rgba(34,197,94,.9)', fontSize: 11 } },
      { type: 'text', left: 14, top: 28, style: { text: '运营提升空间', fill: 'rgba(245,158,11,.9)', fontSize: 11 } },
      { type: 'text', left: 14, bottom: 18, style: { text: '重点关注', fill: 'rgba(240,82,82,.9)', fontSize: 11 } },
      { type: 'text', right: 14, bottom: 18, style: { text: '管理费回收风险', fill: 'rgba(248,113,113,.9)', fontSize: 11 } }
    ]
  });
}

/* ---- region monthly trend (single or all lines) ---- */
function chartRegionTrend(id, hotels, regionKey) {
  const c = mk(id); if (!c) return;
  const ms = scopeMonths();
  const labels = ms.map(monthLabel);
  let series;
  if (regionKey && regionKey !== 'all') {
    const hs = hotels.filter(h => h.region === regionKey);
    const act = monthlyActualSums(hs), tgt = monthlyTargetSums(hs);
    series = [
      { name: '实际', type: 'line', smooth: true, data: ms.map(m => act[m]), lineStyle: { color: '#0d9488', width: 3 }, itemStyle: { color: '#0d9488' } },
      { name: '目标', type: 'line', smooth: true, data: ms.map(m => tgt[m]), lineStyle: { color: '#b45309', width: 2, type: 'dashed' }, itemStyle: { color: '#b45309' } }
    ];
  } else {
    const byRegion = {};
    hotels.forEach(h => { (byRegion[h.region] = byRegion[h.region] || []).push(h); });
    series = Object.keys(byRegion).map((rg, i) => {
      const act = monthlyActualSums(byRegion[rg]);
      return { name: rg, type: 'line', smooth: true, data: ms.map(m => act[m]),
        lineStyle: { color: PALETTE[i % PALETTE.length], width: 2 }, itemStyle: { color: PALETTE[i % PALETTE.length] } };
    });
  }
  c.setOption({
    grid: baseGrid({ top: 36 }),
    tooltip: Object.assign({ trigger: 'axis', valueFormatter: v => fmtMoney(v) }, TOOLTIP),
    legend: { type: 'scroll', textStyle: { color: '#334155' }, top: 0, width: '92%' },
    xAxis: Object.assign({ type: 'category', data: labels, boundaryGap: false }, AXIS),
    yAxis: Object.assign({ type: 'value', axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
    series
  });
}

/* ---- ROI budget vs actual (grouped bar by region or brand) ---- */
function chartRoiBudget(id, rows, dimName) {
  const c = mk(id); if (!c) return;
  const sorted = rows.slice().sort((a, b) => b.tspend - a.tspend).slice(0, 12).reverse();
  // 计算完成率（半口径：分子全量门店实际投入，分母排除2026新店预算，与渠道图一致）
  sorted.forEach(r => {
    r.tcomp = (r.tbud && r.tbud > 0) ? ((r.tcompSpend || 0) || (r.tspend || 0)) / r.tbud : null;
  });
  // 数据标签开关（全局，默认显示）
  window._roiBudShowLabel = window._roiBudShowLabel !== undefined ? window._roiBudShowLabel : true;

  c.setOption({
    grid: baseGrid({ left: 100 }),
    tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => fmtMoney(v), extraCssText: 'max-width:280px' }, TOOLTIP),
    legend: { data: ['投流预算', '实际投入'], textStyle: { color: '#334155' }, top: 0 },
    xAxis: Object.assign({ type: 'value', axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
    yAxis: Object.assign({ type: 'category', data: sorted.map(r => r.key) }, AXIS),
    series: [
      { name: '投流预算', type: 'bar', data: sorted.map(r => r.tbud), barWidth: '34%', itemStyle: { color: 'rgba(96,165,250,.5)', borderRadius: [0, 4, 4, 0] },
        label: { show: !!window._roiBudShowLabel, position: 'right', formatter: p => (p.value != null ? fmtMoney(p.value) : ''), fontSize: 11, color: '#64748b' } },
      { name: '实际投入', type: 'bar', data: sorted.map(r => r.tspend), barWidth: '34%', itemStyle: { color: '#b45309', borderRadius: [0, 4, 4, 0] },
        label: { show: !!window._roiBudShowLabel, position: 'right', formatter: p => (p.value != null ? fmtMoney(p.value) : ''), fontSize: 11, color: '#9a3412' } }
    ]
  });

  // 渲染区域投流完成率表格
  renderRoiBudgetRateTable(sorted);
}

/* ---- 区域投流完成率明细表（紧跟在预算vs投入图下方） ---- */
let roiRateSort = { key: 'tcomp', dir: -1 };  // 默认完成率降序
function renderRoiBudgetRateTable(sorted) {
  const el = document.getElementById('tbl-roiBudgetRate');
  if (!el) return;

  if (!sorted || !sorted.length) { el.innerHTML = '<div class="muted" style="padding:12px">暂无数据</div>'; return; }

  // 排序
  const k = roiRateSort.key, d = roiRateSort.dir;
  const rows = sorted.slice().sort((a, b) => {
    switch (k) {
      case 'key': return d * a.key.localeCompare(b.key, 'zh-CN');
      case 'tbud': return d * ((a.tbud || 0) - (b.tbud || 0));
      case 'tspend': return d * ((a.tspend || 0) - (b.tspend || 0));
      case 'tcomp': return d * ((a.tcomp || 0) - (b.tcomp || 0));
      case 'troi': {
        const va = a.troi != null ? a.troi : ((a.tbrought || 0) > 0 && (a.tspend || 0) > 0 ? a.tbrought / a.tspend : -999);
        const vb = b.troi != null ? b.troi : ((b.tbrought || 0) > 0 && (b.tspend || 0) > 0 ? b.tbrought / b.tspend : -999);
        return d * (va - vb);
      }
      default: return 0;
    }
  });

  // 箭头指示器
  const arrow = kk => roiRateSort.key === kk ? (roiRateSort.dir === 1 ? ' ▲' : ' ▼') : '';

  let tBud = 0, tSpend = 0, tCompSpend = 0;
  sorted.forEach(r => { tBud += (r.tbud || 0); tSpend += (r.tspend || 0); tCompSpend += (r.tcompSpend || 0); });
  const totalComp = (tBud > 0) ? (tCompSpend || tSpend) / tBud : null;

  const head = `<thead><tr>
    <th class="sortable" data-k="key">区域${arrow('key')}</th><th class="num sortable" data-k="tbud">投流预算${arrow('tbud')}</th><th class="num sortable" data-k="tspend">实际投入${arrow('tspend')}</th>
    <th class="num sortable" data-k="tcomp">完成率${arrow('tcomp')}</th><th class="num sortable" data-k="troi">ROI${arrow('troi')}</th><th class="num" style="width:120px">进度</th>
  </tr></thead>`;

  const body = rows.map(r => {
    const comp = r.tcomp != null ? r.tcomp * 100 : null;
    const roiVal = (r.troi != null) ? r.troi : ((r.tbrought || 0) > 0 && (r.tspend || 0) > 0 ? (r.tbrought / r.tspend) : null);
    const cls = comp != null ? (comp >= 100 ? 'ok' : comp >= 80 ? 'warn' : 'bad') : '';
    const roiCls = roiVal != null ? (roiVal >= 3 ? 'ok' : roiVal >= 2 ? 'warn' : 'bad') : '';
    return `<tr>
      <td>${r.key}</td>
      <td class="num">${r.tbud != null ? fmtMoney(r.tbud) : '—'}</td>
      <td class="num">${r.tspend != null ? fmtMoney(r.tspend) : '—'}</td>
      <td class="num ${cls}">${comp != null ? comp.toFixed(1) + '%' : '—'}</td>
      <td class="num ${roiCls}">${roiVal != null ? roiVal.toFixed(2) + 'x' : '—'}</td>
      <td class="num"><div style="display:inline-block;min-width:100px;height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden;vertical-align:middle">
        <div style="height:100%;border-radius:4px;width:${Math.min(comp || 0, 150)}%;background:${comp >= 100 ? '#22c55e' : comp >= 80 ? '#f59e0b' : '#ef4444'}"></div></div></td>
    </tr>`;
  }).join('');

  // 合计行ROI用总产出/总投入
  let tBrought = 0;
  sorted.forEach(r => { tBrought += (r.tbrought || 0); });
  const totalRoi = (tSpend > 0) ? (tBrought / tSpend) : null;

  const sumRow = `<tr class="tbl-grand-sum">
    <td>合计</td>
    <td class="num">${fmtMoney(tBud)}</td>
    <td class="num">${fmtMoney(tSpend)}</td>
    <td class="num ${totalComp != null && totalComp >= 1 ? 'ok' : totalComp != null && totalComp >= 0.8 ? 'warn' : 'bad'}">${totalComp != null ? (totalComp * 100).toFixed(1) + '%' : '—'}</td>
    <td class="num ${totalRoi != null && totalRoi >= 3 ? 'ok' : totalRoi != null && totalRoi >= 2 ? 'warn' : ''}">${totalRoi != null ? totalRoi.toFixed(2) + 'x' : '—'}</td>
    <td class="num"><div style="display:inline-block;min-width:100px;height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden;vertical-align:middle">
      <div style="height:100%;border-radius:4px;width:${Math.min((totalComp||0)*100, 150)}%;background:${totalComp>=1?'#22c55e':totalComp>=0.8?'#f59e0b':'#ef4444'}"></div></div></td>
  </tr>`;

  el.innerHTML = `<table class="dt compact-tbl">${head}<tbody>${body}${sumRow}</tbody></table>`;

  // 绑定排序事件（进度列不可排）
  el.querySelectorAll('th[data-k]').forEach(th => {
    th.style.cursor = 'pointer';
    th.addEventListener('click', () => {
      const kk = th.dataset.k;
      if (roiRateSort.key === kk) { roiRateSort.dir *= -1; }
      else { roiRateSort.key = kk; roiRateSort.dir = -1; }  // 默认降序
      renderRoiBudgetRateTable(sorted);
    });
  });
}

/* ---- ROI TOP20 (hotel) horizontal bar ---- */
function chartRoiTop(id, hotels) {
  const c = mk(id); if (!c) return;
  const arr = hotels.map(h => ({ h, a: aggHotel(h) }))
    .filter(o => o.a.troi != null)
    .sort((a, b) => b.a.troi - a.a.troi).slice(0, 20).reverse();
  // 按ROI值着色：高→绿，中→蓝，低→橙
  const maxRoi = Math.max(...arr.map(o => o.a.troi), 1);
  const minRoi = Math.min(...arr.map(o => o.a.troi), 0);
  const tightMax = Math.ceil(maxRoi * 1.12);  // 收紧上界，避免右侧空白
  const roiColor = v => {
    if (v >= 25) return '#059669';   // 高ROI 深绿
    if (v >= 18) return '#10b981';   // 较高 绿
    if (v >= 12) return '#0ea5e9';   // 中高 天蓝
    if (v >= 8)  return '#3b82f6';   // 中 蓝
    if (v >= 4)  return '#6366f1';   // 中低 靛
    return '#f59e0b';                // 低 橙
  };
  c.setOption({
    grid: baseGrid({ left: 180, right: 80, top: 8, bottom: 8 }),
    tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' },
      formatter: p => `<b>${p[0].name}</b><br/>ROI: <b>${p[0].value.toFixed(2)}</b>` }, TOOLTIP),
    xAxis: Object.assign({ type: 'value', name: 'ROI', nameTextStyle: { color: '#334155', fontSize: 12 }, min: 0, max: tightMax, axisLabel: { color: '#64748b', fontSize: 11, formatter: v => '' + v } }, AXIS),
    yAxis: Object.assign({
      type: 'category', data: arr.map(o => o.h.name),
      axisLabel: { color: '#334155', fontSize: 11, width: 170, overflow: 'truncate', ellipsis: '...' }
    }, AXIS),
    series: [{
      type: 'bar',
      data: arr.map((o, i) => ({
        value: o.a.troi,
        itemStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: roiColor(o.a.troi) },
            { offset: 1, color: roiColor(o.a.troi) + '99' }
          ]),
          borderRadius: [0, 6, 6, 0]
        }
      })),
      barWidth: '55%',
      barGap: '40%',
      label: {
        show: true, position: 'right', fontSize: 13, fontWeight: 600, color: '#1e293b',
        formatter: p => p.value.toFixed(2)
      },
      emphasis: {
        itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0,0,0,.15)' },
        label: { fontSize: 15, fontWeight: 700 }
      }
    }]
  });
}

/* ---- ROI efficiency matrix: x=spend y=roi size=rev ---- */
function chartRoiMatrix(id, hotels) {
  const c = mk(id); if (!c) return;
  const arr = hotels.map(h => ({ h, a: aggHotel(h) })).filter(o => o.a.troi != null && o.a.tspend > 0);
  const maxRev = Math.max(...arr.map(o => o.a.rev), 1);
  c.setOption({
    grid: baseGrid({ top: 30 }),
    tooltip: Object.assign({ trigger: 'item' }, TOOLTIP, { formatter: p => `<b>${p.data.name}</b><br/>投入: ${fmtMoney(p.data.spend)}<br/>ROI: ${p.data.roi.toFixed(2)}<br/>收入: ${fmtMoney(p.data.rev)}` }),
    xAxis: Object.assign({ type: 'value', name: '实际投入(元)', nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
    yAxis: Object.assign({ type: 'value', name: 'ROI', nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => '' + v } }, AXIS),
    series: [{
      type: 'scatter',
      data: arr.map((o, i) => ({ name: o.h.name, spend: o.a.tspend, roi: o.a.troi, rev: o.a.rev,
        value: [o.a.tspend, o.a.troi, o.a.rev],
        symbolSize: 10 + (o.a.rev / maxRev) * 42,
        itemStyle: { color: PALETTE[i % PALETTE.length], opacity: .8, borderColor: '#fff', borderWidth: .5 } })),
      label: { show: false }
    }]
  });
}

/* ---- ROI distribution pie (by roi bucket) ---- */
function chartRoiDist(id, hotels) {
  const c = mk(id); if (!c) return;
  const buckets = { 'ROI<2': 0, '2-3': 0, '3-4': 0, '4-5': 0, '≥5': 0 };
  hotels.forEach(h => { const a = aggHotel(h); if (a.troi == null) return;
    if (a.troi < 2) buckets['ROI<2']++; else if (a.troi < 3) buckets['2-3']++;
    else if (a.troi < 4) buckets['3-4']++; else if (a.troi < 5) buckets['4-5']++; else buckets['≥5']++;
  });
  c.setOption({
    tooltip: Object.assign({ trigger: 'item', formatter: '{b}: {c}家 ({d}%)' }, TOOLTIP),
    legend: { bottom: 0, textStyle: { color: '#334155' } },
    series: [{
      type: 'pie', radius: ['42%', '70%'], center: ['50%', '45%'],
      itemStyle: { borderColor: '#ffffff', borderWidth: 2 },
      label: { color: '#334155' },
      data: Object.keys(buckets).map((k, i) => ({ name: k, value: buckets[k], itemStyle: { color: PALETTE[i] } }))
    }]
  });
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/* resize all */
function resizeCharts() { Object.values(charts).forEach(c => c && c.resize()); }
window.addEventListener('resize', resizeCharts);

/* ---- channel 投流预算 vs 实际投入 + 完成率 (bar+bar+line) ---- */
function chartChannelBudget(id, rows) {
  const c = mk(id); if (!c) return;
  const cats = rows.map(r => r.channel);
  c.setOption({
    grid: baseGrid({ top: 50 }),
    tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' },
      formatter: function(params) {
        var s = '<b>' + params[0].axisValue + '</b>';
        params.forEach(function(p) {
          if (p.seriesName === '投流完成率') {
            s += '<br/>' + p.marker + p.seriesName + ': <b>' + (p.value != null ? (p.value * 100).toFixed(0) + '%' : '—') + '</b>';
          } else {
            s += '<br/>' + p.marker + p.seriesName + ': <b>' + fmtMoney(p.value) + '</b>';
          }
        });
        return s;
      }
    }, TOOLTIP),
    legend: { data: ['投流预算', '实际投入', '投流完成率'], textStyle: { color: '#334155' }, top: 0 },
    xAxis: Object.assign({ type: 'category', data: cats, axisLabel: { color: '#334155', interval: 0, rotate: cats.length > 5 ? 20 : 0 } }, AXIS),
    yAxis: [
      Object.assign({ type: 'value', name: '金额(元)', nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v / 10000).toFixed(0) + '万' } }, AXIS),
      Object.assign({ type: 'value', name: '完成率', min: 0, max: 1.5, nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' }, splitLine: { show: false } }, AXIS)
    ],
    series: [
      { name: '投流预算', type: 'bar', data: rows.map(r => r.budget), itemStyle: { color: 'rgba(96,165,250,.55)', borderRadius: [4, 4, 0, 0] }, barWidth: '28%' },
      { name: '实际投入', type: 'bar', data: rows.map(r => r.spend), itemStyle: { color: '#b45309', borderRadius: [4, 4, 0, 0] }, barWidth: '28%' },
      { name: '投流完成率', type: 'line', yAxisIndex: 1, data: rows.map(r => r.comp == null ? null : +r.comp.toFixed(3)),
        itemStyle: { color: '#f472b6' }, lineStyle: { width: 2.5 }, symbol: 'circle', symbolSize: 8,
        label: { show: true, position: 'top', color: '#f472b6', formatter: p => p.value == null ? '' : (p.value * 100).toFixed(0) + '%' } }
    ]
  });
}

/* ---- channel 投流ROI (bar) ---- */
function chartChannelRoi(id, rows) {
  const c = mk(id); if (!c) return;
  const cats = rows.map(r => r.channel);
  c.setOption({
    grid: baseGrid({ top: 40 }),
    tooltip: Object.assign({ trigger: 'axis' }, TOOLTIP),
    legend: { data: ['ROI'], textStyle: { color: '#334155' }, top: 0 },
    xAxis: Object.assign({ type: 'category', data: cats, axisLabel: { color: '#334155', interval: 0, rotate: cats.length > 5 ? 20 : 0 } }, AXIS),
    yAxis: Object.assign({ type: 'value', name: 'ROI', nameTextStyle: { color: '#334155' }, axisLabel: { color: '#334155', formatter: v => '' + v } }, AXIS),
    series: [
      { name: 'ROI', type: 'bar', data: rows.map(r => r.roi == null ? null : +r.roi.toFixed(2)),
        itemStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: '#34d399' },
          { offset: 0.5, color: '#10b981' },
          { offset: 1, color: '#059669' }
        ]), borderRadius: [6, 6, 0, 0] }, barWidth: '48%',
        label: { show: true, position: 'top', color: '#065f46', fontWeight: 600, fontSize: 12, formatter: p => p.value == null ? '—' : p.value.toFixed(1) } }
    ]
  });
}
