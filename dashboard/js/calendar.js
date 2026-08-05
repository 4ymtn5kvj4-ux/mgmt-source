/* ============================================================
 * calendar.js — 门店经营日历（原生看板样式模块）
 * 数据源：window.CALENDAR_DATA = { meta, days, brands, zones, stores, storeList }
 * 依赖：echarts（看板已全局加载）
 * 渲染入口：window.renderCalendar()  （由 app.js 在切到 calendar 页时调用）
 * ============================================================ */
(function () {
  'use strict';
  var D = window.CALENDAR_DATA;
  if (!D) { console.warn('[calendar] 未找到 CALENDAR_DATA'); return; }

  /* ---------- 开业时间索引（交叉 DASHBOARD_DATA.hotels.open） ---------- */
  var allOpenMonths = {}; // 当前日历门店可用的全部开业月份，用于判断「全选」是否等价于「无筛选」
  var openDateMap = {};
  (function buildOpenDateMap() {
    var DH = window.DASHBOARD_DATA;
    if (!DH || !Array.isArray(DH.hotels)) return;
    DH.hotels.forEach(function (h) {
      if (!h || !h.id || !h.open) return;
      var m = String(h.open).slice(0, 7); // YYYY-MM
      if (/^\d{4}-\d{2}$/.test(m)) openDateMap[h.id] = m;
    });
  })();
  function getOpenMonth(code) { return openDateMap[code] || null; }
  function filterByOpenMonths(codes) {
    if (!state.openMonths || state.openMonths.length === 0) return codes;
    var set = {};
    state.openMonths.forEach(function (m) { set[m] = true; });
    return codes.filter(function (code) { return set[getOpenMonth(code)]; });
  }

  var WEEK = ['一', '二', '三', '四', '五', '六', '日']; // 周一..周日
  // 颜色分段（出租率越高越好 → 暖黄到深红）
  var SCALE = [
    { t: 0.95, bg: '#b91c1c', tx: '#fff' }, // 深红
    { t: 0.85, bg: '#ea580c', tx: '#fff' }, // 橙红
    { t: 0.70, bg: '#f59e0b', tx: '#1f2937' }, // 橙黄，深色字
    { t: 0.55, bg: '#fcd34d', tx: '#1f2937' }, // 黄色，深色字
    { t: 0.00, bg: '#fef3c7', tx: '#1f2937' }  // 浅黄，深色字
  ];
  function colorFor(v) {
    if (v == null || isNaN(v)) return { bg: '#e2e8f0', tx: '#94a3b8' };
    for (var i = 0; i < SCALE.length; i++) if (v >= SCALE[i].t) return SCALE[i];
    return SCALE[SCALE.length - 1];
  }
  function fmtPct(v) { return (v * 100).toFixed(1) + '%'; }
  function fmtMoney(v) {
    if (v >= 1e8) return '¥' + (v / 1e8).toFixed(2) + '亿';
    if (v >= 1e4) return '¥' + (v / 1e4).toFixed(1) + '万';
    return '¥' + Math.round(v).toLocaleString();
  }
  function fmtInt(v) { return Math.round(v).toLocaleString(); }
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  }

  var state = { metric: 'comprehensive', brands: [], zones: [], store: '', openMonths: [], year: '', month: 0,
    startDate: '', endDate: '', compareStartDate: '', compareEndDate: '', rankLimit: 0, showCompare: true, showRaw: false,
    rankSort: { key: 'comp', dir: 'desc' } };
  var chWeek = null, chTrend = null;

  /* ---------- 选择范围对应的日序列 ---------- */
  function getScopeSeries() {
    var codes = null;
    if (state.store) {
      // 开业时间筛选对单店也生效
      if (state.openMonths.length > 0 && filterByOpenMonths([state.store]).length === 0) return [];
      var s = D.stores[state.store];
      if (s) return s;
    }
    var hasBrands = state.brands && state.brands.length > 0;
    var hasZones = state.zones && state.zones.length > 0;
    // 当选中月份覆盖了全部可用开业月份时，等价于无筛选，仍走预聚合快捷路径
    var allMonthKeys = Object.keys(allOpenMonths);
    var isSelectAll = state.openMonths.length > 0 && allMonthKeys.length > 0 &&
      state.openMonths.length === allMonthKeys.length &&
      state.openMonths.every(function (m) { return allOpenMonths[m]; });
    // 无开业时间筛选时走预聚合的快捷序列
    if (state.openMonths.length === 0 || isSelectAll) {
      if (hasBrands && hasZones) {
        codes = D.storeList.filter(function (x) { return state.brands.indexOf(x.brand) >= 0 && state.zones.indexOf(x.zone) >= 0; })
          .map(function (x) { return x.code; });
      } else if (hasBrands) {
        codes = D.storeList.filter(function (x) { return state.brands.indexOf(x.brand) >= 0; })
          .map(function (x) { return x.code; });
      } else if (hasZones) {
        codes = D.storeList.filter(function (x) { return state.zones.indexOf(x.zone) >= 0; })
          .map(function (x) { return x.code; });
      } else {
        return D.days;
      }
      if (codes) return buildFromStores(codes);
      return D.days;
    }
    // 有开业时间筛选时，需按门店粒度重建
    codes = D.storeList.filter(function (x) {
      return (!hasBrands || state.brands.indexOf(x.brand) >= 0) && (!hasZones || state.zones.indexOf(x.zone) >= 0);
    }).map(function (x) { return x.code; });
    codes = filterByOpenMonths(codes);
    if (codes.length === 0) return [];
    return buildFromStores(codes);
  }
  function buildFromStores(codes) {
    var byDate = {};
    codes.forEach(function (code) {
      var s = D.stores[code]; if (!s) return;
      s.forEach(function (d) {
        var a = byDate[d.date] || (byDate[d.date] = { a: 0, o: 0, r: 0, ow: 0 });
        a.a += d.available; a.o += d.occupied; a.r += d.revenue; a.ow += d.available * d.overnight;
      });
    });
    return Object.keys(byDate).sort().map(function (date) {
      var a = byDate[date];
      var dt = new Date(date + 'T00:00:00');
      return {
        date: date, dow: (dt.getDay() + 6) % 7,
        comprehensive: a.a ? a.o / a.a : 0, overnight: a.a ? a.ow / a.a : 0,
        available: a.a, occupied: a.o, revenue: a.r, adr: a.o ? a.r / a.o : 0, revpar: a.a ? a.r / a.a : 0
      };
    });
  }

  /* ---------- 区间过滤（年份/月份聚焦优先，其次起止日期） ---------- */
  function filterRange(series) {
    if (state.year) {
      if (state.month) {
        var ym = state.year + '-' + ('0' + state.month).slice(-2);
        return series.filter(function (d) { return d.date.indexOf(ym) === 0; });
      }
      return series.filter(function (d) { return d.date.indexOf(state.year) === 0; });
    }
    var start = state.startDate, end = state.endDate;
    if (start || end) {
      return series.filter(function (d) {
        return (!start || d.date >= start) && (!end || d.date <= end);
      });
    }
    return series;
  }
  function filterCompareRange(series) {
    var start = state.compareStartDate, end = state.compareEndDate;
    if (!start && !end) return [];
    return series.filter(function (d) {
      return (!start || d.date >= start) && (!end || d.date <= end);
    });
  }
  function filterByDates(series, start, end) {
    if (!series || !series.length) return [];
    if (!start && !end) return series;
    return series.filter(function (d) { return (!start || d.date >= start) && (!end || d.date <= end); });
  }

  /* ---------- 聚合指标 ---------- */
  function computeMetrics(series) {
    var a = 0, o = 0, r = 0, ow = 0;
    series.forEach(function (d) { a += d.available; o += d.occupied; r += d.revenue; ow += d.available * d.overnight; });
    return {
      rev: r, available: a, occupied: o,
      comp: a ? o / a : 0, over: a ? ow / a : 0, adr: o ? r / o : 0, revp: a ? r / a : 0
    };
  }
  function yoyBadge(cur, prev, isRev) {
    if (!prev) return '';
    var diff = cur - prev;
    var pct = prev ? (diff / prev * 100) : 0;
    var cls = diff >= 0 ? 'up' : 'down';
    var arr = diff >= 0 ? '▲' : '▼';
    var num = isRev ? fmtMoney(Math.abs(diff)) : (Math.abs(pct).toFixed(1) + '%');
    return '<span class="kpi-yoy ' + cls + '">' + arr + ' ' + num + '</span>';
  }
  function rankYoyBadge(cur, prev, isRev) {
    if (prev == null || prev === 0) return '';
    var diff = cur - prev;
    var pct = prev ? (diff / prev * 100) : 0;
    var cls = diff >= 0 ? 'up' : 'down';
    var arr = diff >= 0 ? '▲' : '▼';
    var num = isRev ? fmtMoney(Math.abs(diff)) : (Math.abs(pct).toFixed(1) + '%');
    return '<span class="cr-yoy ' + cls + '">' + arr + ' ' + num + '</span>';
  }

  /* ---------- KPI ---------- */
  function renderKpi(series, compareSeries) {
    var hasCompare = !!(compareSeries && compareSeries.length);
    var showYoy = !!(state.showCompare && hasCompare);
    var showRaw = !!(state.showRaw && hasCompare);
    var cur = computeMetrics(series), prev = (showYoy || showRaw) ? computeMetrics(compareSeries) : null;
    var rawMap = {
      '总营收': { k: 'rev', fmt: fmtMoney },
      '综合出租率': { k: 'comp', fmt: fmtPct },
      '过夜出租率': { k: 'over', fmt: fmtPct },
      '平均ADR': { k: 'adr', fmt: function (v) { return '¥' + v.toFixed(1); } },
      '平均RevPAR': { k: 'revp', fmt: function (v) { return '¥' + v.toFixed(1); } },
      '出租间夜': { k: 'occupied', fmt: fmtInt }
    };
    var cards = [
      { l: '总营收', v: fmtMoney(cur.rev), yoy: yoyBadge(cur.rev, prev && prev.rev, true), s: fmtInt(cur.available) + ' 可售房', rawK: 'rev' },
      { l: '综合出租率', v: fmtPct(cur.comp), yoy: yoyBadge(cur.comp, prev && prev.comp, false), s: '平均', rawK: 'comp' },
      { l: '过夜出租率', v: fmtPct(cur.over), yoy: yoyBadge(cur.over, prev && prev.over, false), s: '平均', rawK: 'over' },
      { l: '平均ADR', v: '¥' + (cur.adr).toFixed(1), yoy: yoyBadge(cur.adr, prev && prev.adr, false), s: '房费均价', rawK: 'adr' },
      { l: '平均RevPAR', v: '¥' + (cur.revp).toFixed(1), yoy: yoyBadge(cur.revp, prev && prev.revp, false), s: '每可售房收入', rawK: 'revp' },
      { l: '出租间夜', v: fmtInt(cur.occupied), yoy: yoyBadge(cur.occupied, prev && prev.occupied, false), s: '出租 ' + fmtInt(cur.occupied) + ' 间夜', rawK: 'occupied' }
    ];
    var box = $('calKpi'); box.innerHTML = '';
    cards.forEach(function (c) {
      var rawHtml = '';
      if (showRaw && prev && prev[c.rawK] != null) {
        var rawV = rawMap[c.l].fmt(prev[c.rawK]);
        rawHtml = '<div class="kpi-raw">同期 ' + rawV + '</div>';
      }
      var card = el('div', 'kpi-card');
      card.innerHTML = '<div class="kpi-v-wrap"><span class="kpi-v">' + c.v + '</span>' + (c.yoy || '') + '</div>' + rawHtml + '<div class="kpi-l">' + c.l + '</div><div class="kpi-s">' + c.s + '</div>';
      box.appendChild(card);
    });
  }

  /* ---------- 日历热力网格 ---------- */
  function renderHeat(seriesAll) {
    var box = $('calHeat'); box.innerHTML = '';
    var byMonth = {};
    seriesAll.forEach(function (d) { var m = d.date.slice(0, 7); (byMonth[m] || (byMonth[m] = [])).push(d); });
    Object.keys(byMonth).sort().forEach(function (m) {
      var arr = byMonth[m];
      var totalA = arr.reduce(function (s, d) { return s + d.available; }, 0);
      var avg;
      if (state.metric === 'overnight') {
        var totalOW = arr.reduce(function (s, d) { return s + d.available * d.overnight; }, 0);
        avg = totalA ? totalOW / totalA : 0;
      } else {
        var totalO = arr.reduce(function (s, d) { return s + d.occupied; }, 0);
        avg = totalA ? totalO / totalA : 0;
      }
      var panel = el('div', 'cal-month');
      var head = el('div', 'cal-month-h',
        '<span class="cal-month-name">' + m.replace('2026-', '2026年') + '月</span>' +
        '<span class="cal-month-avg">平均' + (state.metric === 'comprehensive' ? '综合' : '过夜') + ' ' + fmtPct(avg) + '</span>');
      panel.appendChild(head);
      var grid = el('div', 'cal-grid');
      WEEK.forEach(function (w) { grid.appendChild(el('div', 'cal-wd', w)); });
      // 首格偏移
      var first = arr[0], firstDow = first.dow;
      for (var i = 0; i < firstDow; i++) grid.appendChild(el('div', 'cal-cell empty'));
      arr.forEach(function (d) {
        var c = colorFor(d[state.metric]);
        var cell = el('div', 'cal-cell');
        cell.style.background = c.bg; cell.style.color = c.tx;
        var isOver = d[state.metric] >= 1.0;
        cell.innerHTML = '<span class="cal-d">' + parseInt(d.date.slice(8, 10), 10) + '</span>' +
          '<span class="cal-v">' + fmtPct(d[state.metric]) + '</span>' +
          (isOver ? '<span class="cal-over">●</span>' : '');
        cell.title = d.date + '\n综合 ' + fmtPct(d.comprehensive) + '｜过夜 ' + fmtPct(d.overnight) +
          '\n可售 ' + fmtInt(d.available) + '｜出租 ' + fmtInt(d.occupied) +
          '\n营收 ' + fmtMoney(d.revenue) + '｜ADR ¥' + d.adr.toFixed(1) + '｜RevPAR ¥' + d.revpar.toFixed(1);
        grid.appendChild(cell);
      });
      panel.appendChild(grid);
      box.appendChild(panel);
    });
    // 图例
    var lg = $('calLegend'); lg.innerHTML = '';
    SCALE.slice().reverse().forEach(function (s) {
      var it = el('span', 'cal-leg-item');
      var label = s.t === 0 ? '< 55%' : Math.round(s.t * 100) + '%+';
      it.innerHTML = '<i style="background:' + s.bg + '"></i>' + label;
      lg.appendChild(it);
    });
    var note = el('span', 'cal-leg-note', '数值可超过100%，源于源表超售/加床口径');
    lg.appendChild(note);
  }

  /* ---------- 星期规律 ---------- */
  function renderWeek(series) {
    var acc = [0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0],
        adrAcc = [0, 0, 0, 0, 0, 0, 0], adrCnt = [0, 0, 0, 0, 0, 0, 0];
    var wdA = 0, wdO = 0, weA = 0, weO = 0;
    series.forEach(function (d) {
      acc[d.dow] += d[state.metric]; cnt[d.dow]++;
      if (d.adr > 0) { adrAcc[d.dow] += d.adr; adrCnt[d.dow]++; }
      // dow: 0=周一 ... 4=周五 5=周六 6=周日
      if (d.dow === 6 || d.dow <= 3) { wdA += d.available; wdO += d.occupied; }
      else { weA += d.available; weO += d.occupied; }
    });
    var y = acc.map(function (v, i) { return cnt[i] ? +(v / cnt[i] * 100).toFixed(1) : 0; });
    var yAdr = adrAcc.map(function (v, i) { return adrCnt[i] ? +(v / adrCnt[i]).toFixed(1) : 0; });
    var wdOcc = wdA ? wdO / wdA : 0, weOcc = weA ? weO / weA : 0;
    var wdDesc = state.metric === 'overnight' ? '过夜' : '综合';
    var descEl = $('calWeekDesc');
    if (descEl) descEl.textContent = '周日-周四平均' + wdDesc + ' ' + fmtPct(wdOcc) + '，周五-周六平均' + wdDesc + ' ' + fmtPct(weOcc);
    var box = $('ch-cal-week');
    if (!window.echarts) return;
    if (!chWeek) chWeek = echarts.init(box);
    chWeek.setOption({
      grid: { left: 48, right: 56, top: 30, bottom: 28 },
      tooltip: { trigger: 'axis', axisPointer: { type: 'cross' },
        formatter: function (params) {
          var p = params[0];
          var res = '<b>' + p.name + '</b><br/>' + p.marker + ' 平均出租率：' + p.value + '%';
          var a = params.filter(function (x) { return x.seriesName === '平均ADR'; })[0];
          if (a) res += '<br/>' + a.marker + ' 平均ADR：¥' + a.value;
          return res;
        } },
      legend: { data: ['平均出租率', '平均ADR'], top: 0, right: 0, itemGap: 16, textStyle: { fontSize: 11, color: '#475569' } },
      xAxis: { type: 'category', data: WEEK.map(function (w) { return '周' + w; }), axisLine: { lineStyle: { color: '#cbd5e1' } } },
      yAxis: [
        { type: 'value', name: '出租率', nameTextStyle: { color: '#475569', fontSize: 11, padding: [0,0,0,-30] }, axisLabel: { formatter: '{value}%' }, splitLine: { lineStyle: { color: '#eef2f7' } } },
        { type: 'value', name: 'ADR', nameTextStyle: { color: '#475569', fontSize: 11, padding: [0,-30,0,0] }, axisLabel: { formatter: '¥{value}' }, splitLine: { show: false } }
      ],
      series: [
        { name: '平均出租率', type: 'bar', data: y, barWidth: '42%', itemStyle: { color: '#2563eb', borderRadius: [4, 4, 0, 0] },
          label: { show: true, position: 'insideTop', formatter: '{c}%', color: '#fff', fontSize: 11, distance: 4 } },
        { name: '平均ADR', type: 'line', yAxisIndex: 1, data: yAdr, smooth: true, symbol: 'circle', symbolSize: 6,
          lineStyle: { color: '#c8931f', width: 2 }, itemStyle: { color: '#c8931f' },
          label: { show: true, position: 'top', formatter: '¥{c}', color: '#92400e', fontSize: 10, distance: 8,
            backgroundColor: 'rgba(255,255,255,0.85)', padding: [1, 4], borderRadius: 4 } }
      ]
    }, true);
  }

  /* ---------- 区间趋势 ---------- */
  function renderTrend(series, compareSeries) {
    var box = $('ch-cal-trend');
    if (!window.echarts) return;
    var x = series.map(function (d) { return d.date.slice(5); });
    var y = series.map(function (d) { return +(d[state.metric] * 100).toFixed(1); });
    var seriesList = [{
      name: '本期', type: 'line', data: y, smooth: true, showSymbol: false,
      lineStyle: { color: '#0d9488', width: 2 }, areaStyle: { color: 'rgba(13,148,136,.12)' }
    }];
    if (state.showCompare && compareSeries && compareSeries.length) {
      var yComp = compareSeries.slice(0, series.length).map(function (d) {
        return d ? +(d[state.metric] * 100).toFixed(1) : null;
      });
      while (yComp.length < series.length) yComp.push(null);
      seriesList.push({
        name: '同比', type: 'line', data: yComp, smooth: true, showSymbol: false,
        lineStyle: { color: '#7c3aed', width: 2, type: 'dashed' },
        areaStyle: { color: 'rgba(124,58,237,.06)' }
      });
    }
    if (!chTrend) chTrend = echarts.init(box);
    chTrend.setOption({
      grid: { left: 48, right: 16, top: 34, bottom: 28 },
      tooltip: { trigger: 'axis', valueFormatter: function (v) { return v + '%'; } },
      legend: { data: seriesList.map(function (s) { return s.name; }), top: 0, right: 0, itemGap: 16, textStyle: { fontSize: 11, color: '#475569' } },
      xAxis: { type: 'category', data: x, axisLine: { lineStyle: { color: '#cbd5e1' } }, axisLabel: { interval: Math.floor(x.length / 8) } },
      yAxis: { type: 'value', axisLabel: { formatter: '{value}%' }, splitLine: { lineStyle: { color: '#eef2f7' } } },
      series: seriesList
    }, true);
  }

  /* ---------- 门店排行 ---------- */
  function renderRank() {
    var box = $('p-cal-rank'), tbl = $('calRank');
    var hasBrands = state.brands && state.brands.length > 0;
    var hasZones = state.zones && state.zones.length > 0;
    // 原始值（同期数值）= 对比期实际值；同比 = 变化徽章。两者共用对比区间。
    // 若已选具体门店，排行表仅展示该门店（与上方 KPI/趋势口径一致）。
    var hasCompare = state.compareStartDate && state.compareEndDate;
    var showYoy = (state.showCompare || state.showRaw) && hasCompare;
    var curStart = state.startDate, curEnd = state.endDate;
    var prevStart = state.compareStartDate, prevEnd = state.compareEndDate;
    var codes;
    if (state.store) {
      codes = [state.store];
    } else {
      codes = D.storeList.filter(function (x) {
        return (!hasBrands || state.brands.indexOf(x.brand) >= 0) && (!hasZones || state.zones.indexOf(x.zone) >= 0);
      }).map(function (x) { return x.code; });
    }
    codes = filterByOpenMonths(codes);
    var rows = codes.map(function (code) {
      var s = D.stores[code]; if (!s || !s.length) return null;
      var curS = filterByDates(s, curStart, curEnd);
      var prevS = showYoy ? filterByDates(s, prevStart, prevEnd) : [];
      var cur = computeMetrics(curS), prev = (showYoy && prevS.length) ? computeMetrics(prevS) : null;
      var meta = D.storeList.filter(function (x) { return x.code === code; })[0] || { name: code, brand: '', zone: '' };
      return { code: code, name: meta.name, brand: meta.brand, zone: meta.zone || '—',
        comp: cur.comp, over: cur.over, adr: cur.adr, revp: cur.revp, rev: cur.rev,
        compPrev: prev && prev.comp, overPrev: prev && prev.over, adrPrev: prev && prev.adr,
        revpPrev: prev && prev.revp, revPrev: prev && prev.rev };
    }).filter(Boolean);
    var sortKey = state.rankSort && state.rankSort.key || 'comp';
    var sortDir = state.rankSort && state.rankSort.dir || 'desc';
    rows.sort(function (m, n) {
      var a = m[sortKey], b = n[sortKey];
      if (a == null) a = -Infinity;
      if (b == null) b = -Infinity;
      var diff = a - b;
      return sortDir === 'asc' ? diff : -diff;
    });
    if (state.rankLimit > 0) rows = rows.slice(0, state.rankLimit);
    box.classList.remove('hidden');
    function adrFmt(v) { return '¥' + v.toFixed(1); }
    function cell(curV, prevV, isRev, fmt) {
      var html = '<div class="cr-main">' + fmt(curV) + '</div>';
      if (state.showRaw && prevV != null) {
        html += '<div class="cr-raw">同期 ' + fmt(prevV) + '</div>';
      }
      if (state.showCompare && prevV != null) {
        html += '<div class="cr-yoy-row">' + rankYoyBadge(curV, prevV, isRev) + '</div>';
      }
      return html;
    }
    var sortCols = [
      { key: 'rev', label: '总营收' },
      { key: 'comp', label: '综合出租率' },
      { key: 'over', label: '过夜出租率' },
      { key: 'adr', label: 'ADR' },
      { key: 'revp', label: 'RevPAR' }
    ];
    var metricThs = sortCols.map(function (c) {
      var active = sortKey === c.key;
      var cls = 'cal-rank-sortable' + (active ? ' active' : '') + (active && sortDir === 'asc' ? ' asc' : '');
      return '<th class="' + cls + '" data-sort="' + c.key + '">' + c.label + '</th>';
    }).join('');
    var h = '<table class="tbl cal-rank-tbl"><thead><tr>' +
      '<th class="cal-rank-store">门店</th><th>品牌</th><th>战区</th>' + metricThs +
      '</tr></thead><tbody>';
    rows.forEach(function (r, idx) {
      h += '<tr><td class="cal-rank-store" data-code="' + r.code + '" title="点击穿透查看单店数据：' + r.name + '">' + (state.rankLimit > 0 ? (idx + 1) + '. ' : '') + r.name + '</td>' +
        '<td>' + (r.brand || '—') + '</td><td>' + r.zone + '</td>' +
        '<td>' + cell(r.rev, r.revPrev, true, fmtMoney) + '</td>' +
        '<td>' + cell(r.comp, r.compPrev, false, fmtPct) + '</td>' +
        '<td>' + cell(r.over, r.overPrev, false, fmtPct) + '</td>' +
        '<td>' + cell(r.adr, r.adrPrev, false, adrFmt) + '</td>' +
        '<td>' + cell(r.revp, r.revpPrev, false, adrFmt) + '</td></tr>';
    });
    h += '</tbody></table>';
    tbl.innerHTML = h;
    // 表头排序
    tbl.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = this.getAttribute('data-sort');
        if (state.rankSort.key === k) {
          state.rankSort.dir = state.rankSort.dir === 'asc' ? 'desc' : 'asc';
        } else {
          state.rankSort.key = k; state.rankSort.dir = 'desc';
        }
        renderRank();
      });
    });
    // 行点击穿透到单店抽屉
    var tbody = tbl.querySelector('tbody');
    if (tbody) {
      tbody.onclick = function (e) {
        var td = e.target.closest('.cal-rank-store');
        if (!td) return;
        var code = td.getAttribute('data-code');
        if (!code || !window.DASHBOARD_DATA || !window.DASHBOARD_DATA.hotels || !window.openDrawer) return;
        var h = window.DASHBOARD_DATA.hotels.filter(function (x) { return x.id === code; })[0];
        if (h) window.openDrawer(h);
      };
    }
    // 排行标签
    var tagText = '集团整体';
    if (state.store) {
      var sm = D.storeList.filter(function (x) { return x.code === state.store; })[0] || {};
      tagText = sm.name || state.store;
    } else {
      var parts = [];
      if (state.brands && state.brands.length > 0) parts.push(state.brands.join('、') + ' 品牌');
      if (state.zones && state.zones.length > 0) parts.push(state.zones.join('、') + ' 战区');
      if (parts.length > 0) tagText = parts.join(' · ');
    }
    if (state.rankLimit > 0) tagText += ' · Top ' + state.rankLimit;
    var sortCol = sortCols.filter(function (c) { return c.key === sortKey; })[0] || { label: '综合出租率' };
    tagText += ' · 按' + sortCol.label + (sortDir === 'asc' ? '升序' : '降序');
    if (state.showCompare) tagText += ' · 含同比';
    if (state.showRaw) tagText += ' · 含同期数值';
    $('calRankTag').textContent = tagText;
  }

  /* ---------- 范围文本 ---------- */
  function renderScope() {
    var s = '集团整体';
    if (state.store) s = (D.storeList.filter(function (x) { return x.code === state.store; })[0] || {}).name || state.store;
    else {
      var parts = [];
      if (state.brands && state.brands.length > 0) parts.push(state.brands.join('、') + ' 品牌');
      if (state.zones && state.zones.length > 0) parts.push(state.zones.join('、') + ' 战区');
      if (parts.length > 0) s = parts.join(' · ');
    }
    if (state.openMonths.length > 0) {
      var om = state.openMonths.slice().sort();
      var omText = om.length <= 3 ? om.join('、') : (om[0] + ' 等 ' + om.length + ' 个月');
      s += ' · 开业' + omText;
    }
    var t = ' · 全部';
    if (state.year) t = ' · ' + state.year + '年' + (state.month ? (state.month + '月') : '全年');
    else if (state.startDate || state.endDate) t = ' · ' + (state.startDate || D.meta.dateStart) + ' 至 ' + (state.endDate || D.meta.dateEnd);
    $('calScope').textContent = '当前范围：' + s + t;
  }

  /* ---------- 主渲染 ---------- */
  function render() {
    if (!D) return;
    var all = getScopeSeries();
    var range = filterRange(all);
    var compareRange = filterCompareRange(all);
    renderScope();
    renderKpi(range, compareRange);
    renderHeat(range);
    renderWeek(range);
    renderTrend(range, compareRange);
    renderRank();
    $('calHeatTag').textContent = (state.metric === 'comprehensive' ? '综合出租率' : '过夜出租率') + '热力';
    $('calTrendTag').textContent = state.year ? (state.year + '年' + (state.month ? state.month + '月' : '全年')) : (state.startDate || state.endDate ? '自定义区间' : '全部');
  }

  /* ---------- 开业时间多选控件 ---------- */
  function initOpenMonthControl() {
    var btn = $('calOpenMonth'), pop = $('popCalOpenMonth'), txt = btn.querySelector('.msel-txt');
    if (btn.dataset.calInit) return;
    btn.dataset.calInit = '1';
    // 从 DASHBOARD_DATA 抽取可用的开业年月（仅保留在经营日历门店列表中的）
    allOpenMonths = {}; var yearSet = {};
    D.storeList.forEach(function (s) {
      var m = getOpenMonth(s.code);
      if (!m) return;
      allOpenMonths[m] = true; yearSet[m.slice(0, 4)] = true;
    });
    var years = Object.keys(yearSet).sort().reverse();
    if (years.length === 0) {
      btn.disabled = true; txt.textContent = '无数据'; pop.innerHTML = '<div class="pop-row" style="color:#94a3b8">未找到开业时间</div>'; return;
    }

    function updateLabel() {
      var n = state.openMonths.length;
      txt.textContent = n === 0 ? '全部' : (n <= 2 ? state.openMonths.slice().sort().join('、') : '已选 ' + n + ' 个月');
    }
    function syncUI() {
      var sel = {};
      state.openMonths.forEach(function (m) { sel[m] = true; });
      years.forEach(function (y) {
        var yAll = true, yAny = false;
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + ('0' + m).slice(-2);
          var has = !!allOpenMonths[ym];
          var checked = !!sel[ym];
          var cb = pop.querySelector('input[data-ym="' + ym + '"]');
          if (cb) { cb.checked = checked; cb.parentNode.classList.toggle('checked', checked); }
          if (has) { if (checked) yAny = true; else yAll = false; }
        }
        var ycb = pop.querySelector('input[data-year="' + y + '"]');
        if (ycb) { ycb.checked = yAny; ycb.indeterminate = yAny && !yAll; }
      });
      updateLabel();
    }

    // 构建弹窗（操作按钮置顶，年份按最新降序）
    pop.innerHTML = '<div class="pop-actions pop-actions-top"><button data-act="all">全选</button><button data-act="clear">清空</button><button data-act="invert">反选</button></div>' +
      years.map(function (y) {
        var monthsHtml = '';
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + ('0' + m).slice(-2);
          if (!allOpenMonths[ym]) continue;
          monthsHtml += '<label data-ym="' + ym + '"><input type="checkbox" data-ym="' + ym + '" value="' + ym + '">' + m + '月</label>';
        }
        return '<div class="cal-open-year"><label><input type="checkbox" data-year="' + y + '" value="' + y + '">' + y + '年</label></div>' +
          '<div class="cal-open-months">' + monthsHtml + '</div>';
      }).join('');

    // 事件：点击年份 → 切换该年全部月份
    pop.querySelectorAll('input[data-year]').forEach(function (ycb) {
      ycb.addEventListener('change', function () {
        var y = ycb.value, add = ycb.checked, changed = false;
        for (var m = 1; m <= 12; m++) {
          var ym = y + '-' + ('0' + m).slice(-2);
          if (!allOpenMonths[ym]) continue;
          var idx = state.openMonths.indexOf(ym);
          if (add && idx < 0) { state.openMonths.push(ym); changed = true; }
          else if (!add && idx >= 0) { state.openMonths.splice(idx, 1); changed = true; }
        }
        if (changed) { syncUI(); render(); }
      });
    });
    // 事件：点击月份 → 切换单个
    pop.querySelectorAll('input[data-ym]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var ym = cb.value, idx = state.openMonths.indexOf(ym);
        if (cb.checked && idx < 0) state.openMonths.push(ym);
        else if (!cb.checked && idx >= 0) state.openMonths.splice(idx, 1);
        syncUI(); render();
      });
    });
    // 事件：全选 / 清空 / 反选
    pop.querySelectorAll('.pop-actions button').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.dataset.act;
        if (act === 'all') {
          var existing = {};
          state.openMonths.forEach(function (m) { existing[m] = true; });
          Object.keys(allOpenMonths).forEach(function (m) { if (!existing[m]) state.openMonths.push(m); });
        } else if (act === 'clear') {
          state.openMonths = [];
        } else if (act === 'invert') {
          var allMonths = Object.keys(allOpenMonths).sort();
          var selected = {};
          state.openMonths.forEach(function (m) { selected[m] = true; });
          var result = [];
          allMonths.forEach(function (m) { if (!selected[m]) result.push(m); });
          state.openMonths = result;
        }
        syncUI(); render();
      });
    });
    // 打开/关闭弹窗
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      document.querySelectorAll('.msel-pop').forEach(function (p) { if (p !== pop) p.classList.remove('open'); });
      pop.classList.toggle('open');
    });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    updateLabel();
  }

  /* ---------- 通用平面多选弹窗 ---------- */
  function initMultiSelect(btnId, popId, items, stateKey, allText) {
    var btn = $(btnId), pop = $(popId), txt = btn.querySelector('.msel-txt');
    if (btn.dataset.calInit) return;
    btn.dataset.calInit = '1';
    function updateLabel() {
      var arr = state[stateKey] || [];
      txt.textContent = arr.length === 0 ? allText : (arr.length <= 2 ? arr.join('、') : '已选 ' + arr.length + ' 项');
    }
    function syncUI() {
      var sel = {};
      (state[stateKey] || []).forEach(function (v) { sel[v] = true; });
      pop.querySelectorAll('input[data-v]').forEach(function (cb) {
        cb.checked = !!sel[cb.value];
        cb.parentNode.classList.toggle('checked', !!sel[cb.value]);
      });
      updateLabel();
    }
    pop.innerHTML = '<div class="pop-actions pop-actions-top"><button data-act="all">全选</button><button data-act="clear">清空</button><button data-act="invert">反选</button></div>' +
      '<div class="cal-multi-list">' + items.map(function (it) {
        return '<label data-v="' + it + '"><input type="checkbox" data-v="' + it + '" value="' + it + '">' + it + '</label>';
      }).join('') + '</div>';
    pop.querySelectorAll('input[data-v]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var v = cb.value, arr = state[stateKey] || [], idx = arr.indexOf(v);
        if (cb.checked && idx < 0) arr.push(v);
        else if (!cb.checked && idx >= 0) arr.splice(idx, 1);
        state.store = ''; $('calStore').value = '';
        syncUI(); render();
      });
    });
    pop.querySelectorAll('.pop-actions button').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.dataset.act;
        if (act === 'all') {
          state[stateKey] = items.slice();
        } else if (act === 'clear') {
          state[stateKey] = [];
        } else if (act === 'invert') {
          var sel = {};
          (state[stateKey] || []).forEach(function (v) { sel[v] = true; });
          state[stateKey] = items.filter(function (v) { return !sel[v]; });
        }
        state.store = ''; $('calStore').value = '';
        syncUI(); render();
      });
    });
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      document.querySelectorAll('.msel-pop').forEach(function (p) { if (p !== pop) p.classList.remove('open'); });
      pop.classList.toggle('open');
    });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    syncUI();
  }

  /* ---------- 初始化控件 ---------- */
  function initControls() {
    // 品牌多选
    initMultiSelect('calBrand', 'popCalBrand', D.meta.brands.slice().sort(), 'brands', '全部品牌');
    // 战区多选
    initMultiSelect('calZone', 'popCalZone', D.meta.zones.slice().sort(), 'zones', '全部战区');

    // 门店
    var dl = $('calStoreList');
    function updateStoreDatalist() {
      var hasBrands = state.brands && state.brands.length > 0;
      var hasZones = state.zones && state.zones.length > 0;
      var list = D.storeList.filter(function (x) {
        return (!hasBrands || state.brands.indexOf(x.brand) >= 0) && (!hasZones || state.zones.indexOf(x.zone) >= 0);
      });
      dl.innerHTML = list.map(function (x) { return '<option value="' + x.name + '">' + x.code + ' · ' + (x.zone || '—') + '</option>'; }).join('');
    }
    updateStoreDatalist();
    // 年份
    var ysel = $('calYear');
    var yearSet = {};
    D.days.forEach(function (d) { yearSet[d.date.slice(0, 4)] = true; });
    var yearList = Object.keys(yearSet).sort();
    var latestYear = yearList[yearList.length - 1] || '';
    ysel.innerHTML = yearList.map(function (y) { return '<option value="' + y + '">' + y + '年</option>'; }).join('');
    // 月份
    var msel = $('calMonth');
    msel.innerHTML = '<option value="0">全年</option>' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) {
      return '<option value="' + m + '">' + m + '月</option>';
    }).join('');

    // 时间区间
    var dstart = $('calStartDate'), dend = $('calEndDate');
    dstart.min = dend.min = D.meta.dateStart;
    dstart.max = dend.max = D.meta.dateEnd;

    function setDateRange(start, end, fromPicker) {
      dstart.value = start || ''; dend.value = end || '';
      state.startDate = start || ''; state.endDate = end || '';
      if (!fromPicker) { ysel.value = ''; msel.value = '0'; state.year = ''; state.month = 0; }
    }
    function yearBounds(year) {
      var days = D.days.filter(function (d) { return d.date.indexOf(year) === 0; });
      if (!days.length) return { start: '', end: '' };
      return { start: days[0].date, end: days[days.length - 1].date };
    }
    function monthBounds(year, month) {
      var ym = year + '-' + ('0' + month).slice(-2);
      var days = D.days.filter(function (d) { return d.date.indexOf(ym) === 0; });
      if (!days.length) return { start: '', end: '' };
      return { start: days[0].date, end: days[days.length - 1].date };
    }
    function updateRangeByYearMonth() {
      var year = state.year, month = state.month;
      if (!year) { setDateRange(D.meta.dateStart, D.meta.dateEnd, true); return; }
      if (month) { var b = monthBounds(year, month); setDateRange(b.start, b.end, true); }
      else { var b = yearBounds(year); setDateRange(b.start, b.end, true); }
    }

    // 同比时间区间：默认取去年同期
    var cstart = $('calCompareStart'), cend = $('calCompareEnd');
    cstart.min = cend.min = D.meta.dateStart;
    cstart.max = cend.max = D.meta.dateEnd;
    function lastYearRange(start, end) {
      if (!start || !end) return { start: '', end: '' };
      var s = new Date(start + 'T00:00:00'); s.setFullYear(s.getFullYear() - 1);
      var e = new Date(end + 'T00:00:00'); e.setFullYear(e.getFullYear() - 1);
      function fmt(d) {
        return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
      }
      return { start: fmt(s), end: fmt(e) };
    }
    function setCompareRange(start, end) {
      cstart.value = start || ''; cend.value = end || '';
      state.compareStartDate = start || ''; state.compareEndDate = end || '';
    }
    function autoCompareRange() {
      var curStart = state.startDate, curEnd = state.endDate;
      if (!curStart || !curEnd) { setCompareRange('', ''); return; }
      var ly = lastYearRange(curStart, curEnd);
      // 若去年同期超出数据范围则清空
      if (ly.start < D.meta.dateStart || ly.end > D.meta.dateEnd) { setCompareRange('', ''); return; }
      setCompareRange(ly.start, ly.end);
    }

    // 默认展示最新年份（全年）
    ysel.value = latestYear;
    msel.value = '0';
    state.year = latestYear;
    state.month = 0;
    updateRangeByYearMonth();
    autoCompareRange();

    // 指标切换
    document.querySelectorAll('#calMetricSeg .seg-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('#calMetricSeg .seg-btn').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.metric = btn.getAttribute('data-m');
        render();
      });
    });
    ysel.addEventListener('change', function () {
      state.year = ysel.value;
      state.month = parseInt(msel.value, 10) || 0;
      updateRangeByYearMonth();
      autoCompareRange();
      render();
    });
    msel.addEventListener('change', function () {
      state.month = parseInt(msel.value, 10) || 0;
      if (!state.year) { state.year = ysel.value || latestYear; }
      updateRangeByYearMonth();
      autoCompareRange();
      render();
    });
    dstart.addEventListener('change', function () { setDateRange(dstart.value, dend.value); autoCompareRange(); render(); });
    dend.addEventListener('change', function () { setDateRange(dstart.value, dend.value); autoCompareRange(); render(); });
    cstart.addEventListener('change', function () { setCompareRange(cstart.value, cend.value); render(); });
    cend.addEventListener('change', function () { setCompareRange(cstart.value, cend.value); render(); });
    // 同比数值显示开关
    var cbCmp = $('calShowCompare');
    if (cbCmp) {
      cbCmp.checked = state.showCompare !== false;
      cbCmp.addEventListener('change', function () {
        state.showCompare = cbCmp.checked;
        var grp = $('calCompareGrp');
        if (grp) grp.classList.toggle('off', !cbCmp.checked);
        render();
      });
    }
    var cbRaw = $('calShowRaw');
    if (cbRaw) {
      cbRaw.checked = state.showRaw === true;
      cbRaw.addEventListener('change', function () {
        state.showRaw = cbRaw.checked;
        // 勾选但对比区间为空时，自动填充去年同期，确保同期数值有数据
        if (cbRaw.checked && (!state.compareStartDate || !state.compareEndDate)) {
          autoCompareRange();
        }
        render();
      });
    }
    var st = $('calStore');
    st.addEventListener('change', function () {
      var v = st.value.trim();
      var hit = D.storeList.filter(function (x) { return x.name === v || x.code === v; })[0];
      if (hit) {
        state.store = hit.code; state.brands = []; state.zones = [];
        // 同步关闭品牌/战区弹窗并刷新其 UI
        ['popCalBrand', 'popCalZone'].forEach(function (id) { $(id).classList.remove('open'); });
        updateStoreDatalist();
      }
      else { state.store = ''; }
      render();
    });
    var stClear = $('calStoreClear');
    stClear.addEventListener('click', function () {
      st.value = '';
      state.store = '';
      render();
    });

    // 排行条数
    var rsel = $('calRankLimit');
    rsel.value = state.rankLimit || '0';
    rsel.addEventListener('change', function () { state.rankLimit = parseInt(rsel.value, 10) || 0; render(); });

    // 开业时间多选
    initOpenMonthControl();
  }

  function boot() {
    if (!document.getElementById('calKpi')) return;
    initControls();
    render();
  }

  // 暴露渲染入口（app.js 切页时调用）
  window.renderCalendar = function () {
    if (!chWeek && window.echarts) { /* lazy init on show */ }
    boot();
    // 容器显示后才能量量算尺寸
    setTimeout(function () { if (chWeek) chWeek.resize(); if (chTrend) chTrend.resize(); }, 60);
  };

  // 暴露单店经营日历弹窗渲染入口（app.js 单店抽屉调用）
  window.renderStoreCalendarPopup = function (storeCode, storeName, year) {
    var series = (D.stores[storeCode] || []).slice();
    if (year) series = series.filter(function (d) { return d.date.indexOf(String(year)) === 0; });
    var box = $('storeCalBody'); if (!box) return;
    box.innerHTML = '';
    $('storeCalTitle').textContent = (storeName || storeCode) + ' · 经营日历';
    $('storeCalSub').textContent = year ? (year + '年') : '全部日期';
    if (!series.length) {
      box.innerHTML = '<div style="padding:40px;text-align:center;color:#94a3b8">该门店暂无经营日历数据</div>';
      return;
    }
    var byMonth = {};
    series.forEach(function (d) { var m = d.date.slice(0, 7); (byMonth[m] || (byMonth[m] = [])).push(d); });
    var heat = el('div', 'sc-heat');
    Object.keys(byMonth).sort().forEach(function (m) {
      var arr = byMonth[m];
      var totalA = arr.reduce(function (s, d) { return s + d.available; }, 0);
      var totalO = arr.reduce(function (s, d) { return s + d.occupied; }, 0);
      var avg = totalA ? totalO / totalA : 0;
      var panel = el('div', 'sc-month');
      panel.appendChild(el('div', 'sc-month-h',
        '<span class="sc-month-name">' + m.replace('2026-', '2026年') + '月</span>' +
        '<span class="sc-month-avg">平均综合 ' + fmtPct(avg) + '</span>'));
      var grid = el('div', 'sc-grid');
      WEEK.forEach(function (w) { grid.appendChild(el('div', 'sc-wd', w)); });
      var first = arr[0], firstDow = first.dow;
      for (var i = 0; i < firstDow; i++) grid.appendChild(el('div', 'sc-cell empty'));
      arr.forEach(function (d) {
        var c = colorFor(d.comprehensive);
        var cell = el('div', 'sc-cell');
        cell.style.background = c.bg; cell.style.color = c.tx;
        var isOver = d.comprehensive >= 1.0;
        cell.innerHTML = '<span class="sc-d">' + parseInt(d.date.slice(8, 10), 10) + '</span>' +
          '<span class="sc-v">' + fmtPct(d.comprehensive) + '</span>' +
          (isOver ? '<span class="sc-over">●</span>' : '');
        cell.title = d.date + '\n综合 ' + fmtPct(d.comprehensive) + '｜过夜 ' + fmtPct(d.overnight) +
          '\n可售 ' + fmtInt(d.available) + '｜出租 ' + fmtInt(d.occupied) +
          '\n营收 ' + fmtMoney(d.revenue) + '｜ADR ¥' + d.adr.toFixed(1) + '｜RevPAR ¥' + d.revpar.toFixed(1);
        grid.appendChild(cell);
      });
      panel.appendChild(grid);
      heat.appendChild(panel);
    });
    box.appendChild(heat);
    var leg = el('div', 'sc-leg');
    SCALE.slice().reverse().forEach(function (s) {
      var it = el('span', 'sc-leg-item');
      var label = s.t === 0 ? '< 55%' : Math.round(s.t * 100) + '%+';
      it.innerHTML = '<i style="background:' + s.bg + '"></i>' + label;
      leg.appendChild(it);
    });
    var note = el('span', 'cal-leg-note', '数值可超过100%，源于源表超售/加床口径');
    leg.appendChild(note);
    box.appendChild(leg);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { if (window.__calPageActive) boot(); });
  } else { boot(); }
})();
