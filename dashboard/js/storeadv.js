/* ============================================================
 * 门店AI分析
 * 自动检索选中门店 2026 YTD 与 2025 同期数据，按 月/季/周几/日 颗粒度分析；
 * 结合客源渠道结构变化、总ADR/渠道ADR；本门店年度对比（2026 vs 2025同期）；
 * 规则引擎生成问题诊断与提升建议；内置渠道政策参考库。
 * 顶部「酒店」筛选联动：顶部筛选哪家门店，本页展示哪家门店。
 * ============================================================ */
(function () {
  'use strict';
  if (!window.DASHBOARD_DATA) return;
  var D = window.DASHBOARD_DATA;
  var C = window.CALENDAR_DATA || null;
  var GS = (D.meta && D.meta.guestSource) || null;

  var SA_STATE = { sel: null, gran: 'month' };

  /* ---------- 渠道分组（归并为 6 大分析口径：OTA·携程/美团/飞猪、抖音、会员、企业会员、商旅、散客） ---------- */
  var CHANNEL_GROUPS = {
    'OTA·携程': ['携程', '携程钟点房', '携程会员'],
    'OTA·美团': ['美团', '美团钟点房'],
    'OTA·飞猪': ['飞猪', '飞猪钟点房', '飞猪会员'],
    '抖音': ['抖音非直连', '抖音直连', 'DYHY（停用）', '抖音'],
    '会员': ['官微会员', '官微钟点房', '官微企会', '官微午夜房', '会员步入'],
    '企业会员': ['企会步入', '协议固定价', '协议C', '系列旅行团', '订房中心'],
    '商旅': ['集团商旅'],
    '散客': ['散客', '散客钟点房', '线下午夜房'],
    '其他': ['同程艺龙', '去哪儿', '去哪', '免费房', '其他', '长包房', '小红书', '支付宝出行', '京东', '缤客', '安可达', '亿客行', '散订旅游团', 'OTA', '其他渠道']
  };
  var GROUP_ORDER = ['OTA·携程', 'OTA·美团', 'OTA·飞猪', '抖音', '会员', '企业会员', '商旅', '散客', '其他'];
  function groupOf(ch) {
    for (var g in CHANNEL_GROUPS) { if (CHANNEL_GROUPS[g].indexOf(ch) >= 0) return g; }
    return '其他';
  }

  /* ---------- 周几标签 ---------- */
  var DOW = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  function dowIdx(d) { return ((d - 1) % 7 + 7) % 7; } // 1=Mon..7=Sun -> 0..6

  /* ---------- 工具 ---------- */
  function num(v) { v = Number(v); return isNaN(v) ? 0 : v; }
  function diffRate(a, b) { if (!b) return null; return (a - b) / b; }
  function fix(n, d) { if (n == null || isNaN(n)) return '—'; return Number(n).toFixed(d == null ? 1 : d); }
  function pctSign(r) { if (r == null || isNaN(r)) return '—'; return (r >= 0 ? '+' : '') + (r * 100).toFixed(1) + '%'; }
  function fmtInt2(n) { n = Math.round(num(n)); return n.toLocaleString('en-US'); }
  // 坐标轴合并：保留 AXIS 默认，并允许覆盖 axisLabel（避免 formatter 被覆盖）
  function ax(extra) {
    var a = Object.assign({}, AXIS, extra || {});
    if (extra && extra.axisLabel) a.axisLabel = Object.assign({}, AXIS.axisLabel, extra.axisLabel);
    return a;
  }

  /* ---------- 月份配对（2026 YTD 与 2025 同期） ---------- */
  function monthsForYear(y) { return (D.meta.months || []).filter(function (m) { return Math.floor(m / 100) === y; }).sort(); }
  function buildPairs() {
    var m26 = monthsForYear(2026), m25 = monthsForYear(2025);
    var n = Math.min(m26.length, m25.length), out = [];
    for (var i = 0; i < n; i++) out.push({ y26: m26[i], y25: m25[i], label: (m26[i] % 100) + '月' });
    return out;
  }
  var PAIRS = buildPairs();

  /* ---------- 单月指标（PMS房量口径） ---------- */
  function monthMetrics(h, m) {
    // >>> 优先从「门店经营日历」取该月数据（总营收/综合OCC/过夜OCC/综合ADR/综合RevPAR）；无数据回退 PMS <<<
    var CD = window.CALENDAR_DATA;
    var arr = CD && CD.stores ? CD.stores[h.id] : null;
    if (arr && arr.length) {
      var a2 = 0, o2 = 0, r2 = 0, n2 = 0, stay2 = 0;
      for (var i = 0; i < arr.length; i++) {
        var d = arr[i];
        var ym = parseInt(String(d.date).slice(0, 7).replace('-', ''), 10);
        if (ym !== m) continue;
        var av = d.available || 0, oc = d.occupied || 0;
        a2 += av; o2 += oc; r2 += d.revenue || 0;
        stay2 += (d.overnight || 0) * av; n2++;
      }
      if (n2 > 0 && a2 > 0) {
        return { m: m, rev: r2, avail: a2, sold: o2, occ: o2 / a2, adr: o2 > 0 ? r2 / o2 : 0, revpar: r2 / a2, stayOcc: a2 > 0 ? stay2 / a2 : null };
      }
    }
    // 回退原 PMS 口径
    var mm = (h.monthly || []).find(function (x) { return x.m === m; });
    if (!mm) return null;
    var rev = (mm.rev != null) ? mm.rev : ((mm.op && mm.op.totalRev) || 0);
    var avail = 0, sold = 0;
    if (mm.op && mm.op.availRooms != null && mm.op.occRooms != null) { avail = mm.op.availRooms; sold = mm.op.occRooms; }
    else if (mm.occ != null && (h.rooms || 0) > 0) { var rooms = h.rooms || 0; var d = daysIn(m); avail = rooms * d; sold = mm.occ * avail; }
    else return null; // 无可用经营数据（未导入/未开业），不计入
    return { m: m, rev: rev, avail: avail, sold: sold, occ: avail ? sold / avail : 0, adr: sold ? rev / sold : 0, revpar: avail ? rev / avail : 0, stayOcc: null };
  }
  function aggMonths(h, months) {
    var rev = 0, avail = 0, sold = 0, cnt = 0;
    months.forEach(function (m) { var x = monthMetrics(h, m); if (!x) return; rev += x.rev; avail += x.avail; sold += x.sold; cnt++; });
    return { rev: rev, avail: avail, sold: sold, cnt: cnt, occ: avail ? sold / avail : null, adr: sold ? rev / sold : null, revpar: avail ? rev / avail : null };
  }

  /* ---------- 选中门店 ---------- */
  function saGetHotel() {
    var s = '';
    try { s = ((typeof state !== 'undefined' && state && state.search) || '').trim().toLowerCase(); } catch (e) { s = ''; }
    if (s) {
      var hit = D.hotels.find(function (h) { return h.name.toLowerCase().indexOf(s) >= 0 || h.id.toLowerCase() === s || h.id.toLowerCase().indexOf(s) >= 0; });
      if (hit) { SA_STATE.sel = hit.id; return hit; }
    }
    if (SA_STATE.sel) { var h2 = D.hotels.find(function (h) { return h.id === SA_STATE.sel; }); if (h2) return h2; }
    return D.hotels[0];
  }
  function gsHotel(ym, name) {
    if (!GS || !GS.byMonth[ym]) return null;
    return GS.byMonth[ym].hotels.find(function (x) { return x.name === name; }) || null;
  }
  function provinceCity(h) {
    // 优先 guestSource；缺失时从门店名推断常见城市/省份
    var prov = '', city = '';
    if (GS) {
      var ym = (D.meta.months || []).filter(function (m) { return Math.floor(m / 100) === 2026; })[0];
      var gh = gsHotel(ym, h.name);
      if (gh) { prov = gh.province || ''; city = gh.city || ''; }
    }
    if (!prov || !city) {
      var hint = h.name.replace(/[（(].*$/, '');
      var map = [['北京', '北京'], ['上海', '上海'], ['天津', '天津'], ['重庆', '重庆'], ['广州', '广东'], ['深圳', '广东'], ['东莞', '广东'], ['佛山', '广东'], ['青岛', '山东'], ['济南', '山东'], ['烟台', '山东'], ['长沙', '湖南'], ['武汉', '湖北'], ['郑州', '河南'], ['西安', '陕西'], ['杭州', '浙江'], ['宁波', '浙江'], ['温州', '浙江'], ['南昌', '江西'], ['太原', '山西'], ['合肥', '安徽'], ['昆明', '云南'], ['贵阳', '贵州'], ['兰州', '甘肃'], ['乌鲁木齐', '新疆'], ['西宁', '青海'], ['石家庄', '河北'], ['呼和浩特', '内蒙古'], ['三亚', '海南'], ['成都', '四川'], ['南京', '江苏'], ['苏州', '江苏']];
      for (var i = 0; i < map.length; i++) { if (hint.indexOf(map[i][0]) >= 0) { if (!city) city = map[i][0]; if (!prov) prov = map[i][1]; break; } }
    }
    return { prov: prov || '—', city: city || '—' };
  }

  /* ---------- 渠道聚合（按门店名 + 月份集合） ---------- */
  function channelAgg(name, months) {
    var map = {}; // channel -> {occ,rev}
    months.forEach(function (ym) {
      var gh = gsHotel(ym, name); if (!gh || !gh.gran) return;
      Object.keys(gh.gran).forEach(function (ch) {
        var g = gh.gran[ch]; map[ch] = map[ch] || { occ: 0, rev: 0 };
        map[ch].occ += (g.occ || 0); map[ch].rev += (g.rev || 0);
      });
    });
    return map;
  }
  function groupChannels(map) {
    var out = {}; GROUP_ORDER.forEach(function (g) { out[g] = { occ: 0, rev: 0 }; });
    Object.keys(map).forEach(function (ch) {
      var g = groupOf(ch); out[g].occ += map[ch].occ; out[g].rev += map[ch].rev;
    });
    return out;
  }

  /* ---------- 本门店年度对比（2026 vs 2025同期） ---------- */
  function storeYoY(a26, a25) {
    return {
      occ: { v26: a26.occ, v25: a25.occ, diff: (a26.occ != null && a25.occ != null) ? (a26.occ - a25.occ) : null },
      adr: { v26: a26.adr, v25: a25.adr, diff: (a26.adr != null && a25.adr != null) ? (a26.adr - a25.adr) : null },
      revpar: { v26: a26.revpar, v25: a25.revpar, diff: (a26.revpar != null && a25.revpar != null) ? (a26.revpar - a25.revpar) : null },
      rev: { v26: a26.rev, v25: a25.rev, diff: (a26.rev != null && a25.rev != null) ? (a26.rev - a25.rev) : null }
    };
  }

  /* ---------- 渠道政策参考库（内置，需定期人工更新） ---------- */
  var CHANNEL_POLICY = [
    { ch: 'OTA·携程', date: '2026-07', title: '携程「金牌服务商」流量加权', note: '2026 Q3 提高核心门店的金牌标签权重，价格竞争力（BCOM 指数）低于同业将降权。建议维持价格一致性并提升点评分。', action: '核对门店在携程的价格竞争力与点评回复率，避免被降权。' },
    { ch: 'OTA·美团', date: '2026-07', title: '美团「神会员」补贴收紧', note: '美团对低价引流订单的补贴回收，纯低价策略 ROI 下降。', action: '减少依赖美团低价房，引导用户加购早餐/延退权益包提升客单。' },
    { ch: 'OTA·飞猪', date: '2026-06', title: '飞猪会员通体系', note: '飞猪与阿里生态会员互通，高净值用户占比提升。', action: '保证飞猪旗舰店房型完整与权益对齐，争取高星用户流量。' },
    { ch: '抖音', date: '2026-06', title: '抖音本地生活团购新规', note: '抖音要求团购券核销与 PMS 直连，非直连订单结算周期延长。', action: '抖音按管理要求不计入投流口径；如做内容种草，优先引导至会员承接转化。' },
    { ch: '会员', date: '2026-07', title: '官微会员复购权益升级', note: '集团官微会员体系上线「连住优惠+积分抵现」，复购率目标提升。', action: '强化前台入会话术与企微触达，把 OTA 散客转化为会员沉淀。' },
    { ch: '企业会员', date: '2026-05', title: '协议客户价统一', note: '协议价与门店散价价差收窄，企业客户贡献稳定。', action: '梳理本地协议单位清单，针对低出租率周中主动推送协议价促单。' },
    { ch: '商旅', date: '2026-05', title: '集团商旅客源维护', note: '集团商旅客源对周中出租率支撑明显，需保持价格与房态配合。', action: '关注集团商旅预订窗口，提前锁房并争取长住/连住订单。' }
  ];

  /* ============================================================
   * 渲染入口
   * ============================================================ */
  function renderStoreAdv() {
    var h = saGetHotel();
    if (!h) return;
    var m26 = PAIRS.map(function (p) { return p.y26; });
    var m25 = PAIRS.map(function (p) { return p.y25; });
    var a26 = aggMonths(h, m26), a25 = aggMonths(h, m25);
    var geo = provinceCity(h);
    var cal = (C && C.stores && C.stores[h.id]) ? C.stores[h.id] : null;

    renderStoreBar(h, geo, cal);
    renderKPI(h, a26, a25);
    renderGranChart(h, cal);
    renderChannelPanel(h, m26, m25);
    renderPlatformPanel(h, a26, a25);
    renderAdvice(h, a26, a25, geo, cal);
    renderPolicyPanel(h);
  }

  /* ---------- 门店信息条 + 门店下拉 ---------- */
  function renderStoreBar(h, geo, cal) {
    var sel = document.getElementById('saStoreSel');
    if (sel && !sel._built) {
      sel._built = true;
      var byRegion = {};
      D.hotels.forEach(function (x) { (byRegion[x.region] = byRegion[x.region] || []).push(x); });
      var html = '';
      Object.keys(byRegion).sort().forEach(function (rg) {
        html += '<optgroup label="' + rg + '">';
        byRegion[rg].sort(function (a, b) { return a.name.localeCompare(b.name, 'zh'); }).forEach(function (x) {
          html += '<option value="' + x.id + '">' + x.name + '</option>';
        });
        html += '</optgroup>';
      });
      sel.innerHTML = html;
      sel.addEventListener('change', function () {
        SA_STATE.sel = this.value;
        // 与顶部「酒店」筛选联动：同步全局筛选状态，使其它页面也一致
        try {
          if (typeof state !== 'undefined' && state) {
            var hh = D.hotels.find(function (x) { return x.id === this.value; }.bind(this));
            state.search = hh ? hh.name : '';
            var fi = document.getElementById('fHotel'); if (fi) fi.value = state.search;
          }
        } catch (e) {}
        renderStoreAdv();
      });
    }
    if (sel) sel.value = h.id;
    var meta = document.getElementById('saStoreMeta');
    if (meta) {
      var calOk = cal ? '已接入每日经营' : '无每日明细';
      meta.innerHTML =
        chip('品牌', h.brand) + chip('区域', h.region) + chip('省份', geo.prov) + chip('城市', geo.city) +
        chip('状态', h.status || '—') + chip('开业', h.open || '—') + chip('房量', (h.rooms || '—') + ' 间') + chip('数据', calOk);
    }
  }
  function chip(k, v) { return '<span class="sa-chip"><b>' + k + '</b>' + (v == null ? '—' : v) + '</span>'; }

  /* ---------- KPI ---------- */
  function renderKPI(h, a26, a25) {
    var box = document.getElementById('saKpi'); if (!box) return;
    function card(label, v26, v25, type) {
      if (v26 == null || v25 == null) {
        return '<div class="sa-kpi-card"><div class="sa-kpi-l">' + label + '</div>' +
          '<div class="sa-kpi-v">—</div>' +
          '<div class="sa-kpi-s">同期 —</div></div>';
      }
      var d = diffRate(v26, v25);
      var cls = d == null ? '' : (d >= 0 ? 'sa-up' : 'sa-down');
      var sub = type === 'money' ? fmtMoney(v25) : (type === 'pct' ? pct(v25) : fmtInt2(v25));
      var main = type === 'money' ? fmtMoney(v26) : (type === 'pct' ? pct(v26) : fmtInt2(v26));
      return '<div class="sa-kpi-card"><div class="sa-kpi-l">' + label + '</div>' +
        '<div class="sa-kpi-v">' + main + '</div>' +
        '<div class="sa-kpi-s">同期 ' + sub + ' <span class="' + cls + '">' + (d == null ? '' : pctSign(d)) + '</span></div></div>';
    }
    box.innerHTML =
      card('出租率 OCC', a26.occ, a25.occ, 'pct') +
      card('平均房价 ADR', a26.adr, a25.adr, 'money') +
      card('RevPAR', a26.revpar, a25.revpar, 'money') +
      card('营收', a26.rev, a25.rev, 'money') +
      card('已售房晚', a26.sold, a25.sold, 'int');
  }

  /* ---------- 颗粒度主图 ---------- */
  function renderGranChart(h, cal) {
    var g = SA_STATE.gran;
    var el = document.getElementById('saGranChart'); if (!el) return;
    var chart = mk('saGranChart'); if (!chart) return;
    var opt;
    if (g === 'month') opt = monthOpt(h);
    else if (g === 'quarter') opt = quarterOpt(h);
    else if (g === 'weekday') opt = weekdayOpt(h, cal);
    else opt = dayOpt(h, cal);
    chart.setOption(opt, true);
  }
  function monthOpt(h) {
    var labels = PAIRS.map(function (p) { return p.label; });
    var v26 = PAIRS.map(function (p) { var x = monthMetrics(h, p.y26); return x ? +(x.occ * 100).toFixed(1) : null; });
    var v25 = PAIRS.map(function (p) { var x = monthMetrics(h, p.y25); return x ? +(x.occ * 100).toFixed(1) : null; });
    var a26 = PAIRS.map(function (p) { var x = monthMetrics(h, p.y26); return x ? Math.round(x.adr) : null; });
    return {
      tooltip: TOOLTIP, legend: { data: ['2026 出租率%', '2025 出租率%', '2026 ADR'], top: 0 },
      grid: baseGrid({ top: 40 }), xAxis: Object.assign({ type: 'category', data: labels }, AXIS),
      yAxis: [ax({ type: 'value', name: '出租率%', axisLabel: { formatter: '{value}%' } }), ax({ type: 'value', name: 'ADR', position: 'right' })],
      series: [
        { name: '2026 出租率%', type: 'bar', data: v26, itemStyle: { color: '#3b82f6' }, barWidth: 14 },
        { name: '2025 出租率%', type: 'bar', data: v25, itemStyle: { color: '#cbd5e1' }, barWidth: 14 },
        { name: '2026 ADR', type: 'line', yAxisIndex: 1, data: a26, itemStyle: { color: '#f59e0b' }, smooth: true }
      ]
    };
  }
  function quarterOpt(h) {
    var qs = [{ n: 'Q1', ms: [1, 2, 3] }, { n: 'Q2', ms: [4, 5, 6] }, { n: 'Q3', ms: [7, 8, 9] }];
    var labels = [], v26 = [], v25 = [];
    qs.forEach(function (q) {
      var p26 = PAIRS.filter(function (p) { return q.ms.indexOf(p.y26 % 100) >= 0; });
      var p25 = PAIRS.filter(function (p) { return q.ms.indexOf(p.y25 % 100) >= 0; });
      if (!p26.length) return;
      labels.push(q.n);
      var a = aggMonths(h, p26.map(function (p) { return p.y26; }));
      var b = aggMonths(h, p25.map(function (p) { return p.y25; }));
      v26.push(a.occ != null ? +(a.occ * 100).toFixed(1) : null);
      v25.push(b.occ != null ? +(b.occ * 100).toFixed(1) : null);
    });
    return {
      tooltip: TOOLTIP, legend: { data: ['2026 出租率%', '2025 出租率%'], top: 0 },
      grid: baseGrid({ top: 40 }), xAxis: Object.assign({ type: 'category', data: labels }, AXIS),
      yAxis: Object.assign({ type: 'value', name: '出租率%', axisLabel: { formatter: '{value}%' } }, AXIS),
      series: [
        { name: '2026 出租率%', type: 'bar', data: v26, itemStyle: { color: '#3b82f6' }, barWidth: 30, label: { show: true, position: 'top', formatter: '{c}%' } },
        { name: '2025 出租率%', type: 'bar', data: v25, itemStyle: { color: '#cbd5e1' }, barWidth: 30, label: { show: true, position: 'top', formatter: '{c}%' } }
      ]
    };
  }
  function weekdayOpt(h, cal) {
    if (!cal) return noDataOpt('该门店无每日经营明细，无法按周几分析');
    function avgByDow(year) {
      var sums = [0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0];
      cal.forEach(function (d) { if (d.date.indexOf(String(year)) !== 0) return; var i = dowIdx(d.dow); sums[i] += (d.comprehensive || 0); cnt[i]++; });
      return sums.map(function (s, i) { return cnt[i] ? +(s / cnt[i] * 100).toFixed(1) : null; });
    }
    return {
      tooltip: TOOLTIP, legend: { data: ['2026 出租率%', '2025 出租率%'], top: 0 },
      grid: baseGrid({ top: 40 }), xAxis: Object.assign({ type: 'category', data: DOW }, AXIS),
      yAxis: Object.assign({ type: 'value', name: '出租率%', axisLabel: { formatter: '{value}%' }, max: 100 }, AXIS),
      series: [
        { name: '2026 出租率%', type: 'bar', data: avgByDow(2026), itemStyle: { color: '#3b82f6' }, barWidth: 22, label: { show: true, position: 'top', formatter: '{c}%' } },
        { name: '2025 出租率%', type: 'bar', data: avgByDow(2025), itemStyle: { color: '#cbd5e1' }, barWidth: 22, label: { show: true, position: 'top', formatter: '{c}%' } }
      ]
    };
  }
  function dayOpt(h, cal) {
    if (!cal) return noDataOpt('该门店无每日经营明细，无法按日分析');
    function series(year) {
      return cal.filter(function (d) { return d.date.indexOf(String(year)) === 0; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; })
        .map(function (d) { return [d.date, +( (d.comprehensive || 0) * 100).toFixed(1)]; });
    }
    return {
      tooltip: Object.assign({ trigger: 'axis' }, TOOLTIP), legend: { data: ['2026 每日出租率%', '2025 每日出租率%'], top: 0 },
      grid: baseGrid({ top: 40 }),
        xAxis: Object.assign({ type: 'time' }, AXIS),
      yAxis: ax({ type: 'value', name: '出租率%', axisLabel: { formatter: '{value}%' }, max: 100 }),
      series: [
        { name: '2026 每日出租率%', type: 'line', showSymbol: false, data: series(2026), itemStyle: { color: '#3b82f6' }, lineStyle: { width: 1 } },
        { name: '2025 每日出租率%', type: 'line', showSymbol: false, data: series(2025), itemStyle: { color: '#cbd5e1' }, lineStyle: { width: 1 } }
      ]
    };
  }
  function noDataOpt(msg) {
    return { title: { text: msg, left: 'center', top: 'middle', textStyle: { color: '#94a3b8', fontSize: 14, fontWeight: 400 } }, xAxis: { show: false }, yAxis: { show: false }, series: [] };
  }

  /* ---------- 渠道结构面板 ---------- */
  function renderChannelPanel(h, m26, m25) {
    var box = document.getElementById('saChannel'); if (!box) return;
    if (!GS) { box.innerHTML = '<div class="sa-empty">当前数据未包含客源结构（guestSource），无法分析渠道。</div>'; return; }
    var g26 = groupChannels(channelAgg(h.name, m26));
    var g25 = groupChannels(channelAgg(h.name, m25));
    var tot26 = 0, tot25 = 0; GROUP_ORDER.forEach(function (g) { tot26 += g26[g].occ; tot25 += g25[g].occ; });
    var rows = GROUP_ORDER.map(function (g) {
      var o26 = g26[g].occ, o25 = g25[g].occ;
      var sh26 = tot26 ? o26 / tot26 : 0, sh25 = tot25 ? o25 / tot25 : 0;
      var adr26 = o26 ? g26[g].rev / o26 : 0, adr25 = o25 ? g25[g].rev / o25 : 0;
      return { g: g, o26: o26, o25: o25, sh26: sh26, sh25: sh25, dSh: sh26 - sh25, adr26: adr26, adr25: adr25, dAdr: diffRate(adr26, adr25) };
    }).filter(function (r) { return r.o26 > 0 || r.o25 > 0; })
      .sort(function (a, b) { return b.o26 - a.o26; });

    var head = '<tr><th>渠道族群</th><th class="sa-num">2026间夜</th><th class="sa-num">2025间夜</th><th class="sa-num">2026占比</th><th class="sa-num">2025占比</th><th class="sa-num">占比变化</th><th class="sa-num">2026 ADR</th><th class="sa-num">2025 ADR</th><th class="sa-num">ADR同比</th></tr>';
    if (!rows.length) { box.innerHTML = '<div class="sa-empty">该门店 2026 或 2025 同期暂无客源结构数据，无法分析渠道。</div>'; return; }
    var body = rows.map(function (r) {
      var dShCls = r.dSh >= 0 ? 'sa-up' : 'sa-down';
      var dAdrCls = r.dAdr == null ? '' : (r.dAdr >= 0 ? 'sa-up' : 'sa-down');
      return '<tr>' +
        '<td>' + r.g + '</td>' +
        '<td class="sa-num">' + fmtInt2(r.o26) + '</td>' +
        '<td class="sa-num">' + fmtInt2(r.o25) + '</td>' +
        '<td class="sa-num">' + pct(r.sh26) + '</td>' +
        '<td class="sa-num">' + pct(r.sh25) + '</td>' +
        '<td class="sa-num ' + dShCls + '">' + (r.dSh >= 0 ? '+' : '') + (r.dSh * 100).toFixed(1) + 'pp</td>' +
        '<td class="sa-num">' + fmtMoney(r.adr26) + '</td>' +
        '<td class="sa-num">' + fmtMoney(r.adr25) + '</td>' +
        '<td class="sa-num ' + dAdrCls + '">' + (r.dAdr == null ? '—' : pctSign(r.dAdr)) + '</td>' +
        '</tr>';
    }).join('');
    box.innerHTML = '<table class="sa-tbl"><thead>' + head + '</thead><tbody>' + body + '</tbody></table>';

    // 渠道结构堆叠图
    var chart = mk('saChannelChart');
    if (chart) {
      var cats = rows.map(function (r) { return r.g; });
      chart.setOption({
        tooltip: Object.assign({
          trigger: 'axis', axisPointer: { type: 'shadow' },
          formatter: function (params) {
            var head = params[0] && params[0].name ? '<div class="sa-chart-tip-head">' + params[0].name + '</div>' : '';
            var body = params.map(function (p) {
              var v = Math.abs(Array.isArray(p.value) ? p.value[1] : p.value);
              return '<div class="sa-chart-tip-row"><span class="sa-chart-tip-dot" style="background:' + (p.color || '#999') + '"></span>' + p.seriesName + '：<b>' + fmtInt2(v) + '</b></div>';
            }).join('');
            return head + body;
          }
        }, TOOLTIP),
        legend: { data: ['2026 间夜', '2025 间夜'], top: 0 },
        grid: baseGrid({ top: 40 }),
        xAxis: Object.assign({ type: 'category', data: cats }, AXIS),
        yAxis: Object.assign({ type: 'value', name: '间夜', axisLabel: { formatter: function (v) { return fmtInt2(Math.abs(v)); } } }, AXIS),
        series: [
          { name: '2026 间夜', type: 'bar', stack: 't', data: rows.map(function (r) { return Math.round(r.o26); }), itemStyle: { color: '#3b82f6' } },
          { name: '2025 间夜', type: 'bar', stack: 't', data: rows.map(function (r) { return -Math.round(r.o25); }), itemStyle: { color: '#cbd5e1' } }
        ]
      }, true);
    }
  }

  /* ---------- 本门店年度对比 ---------- */
  function renderPlatformPanel(h, a26, a25) {
    var box = document.getElementById('saPlatform'); if (!box) return;
    var yoy = storeYoY(a26, a25);
    function row(label, k, isPct) {
      var d = yoy[k] || {};
      var v26 = d.v26, v25 = d.v25, diff = d.diff;
      function fmt(v) {
        if (v == null) return '—';
        return isPct ? pct(v) : fmtMoney(v);
      }
      function diffFmt(v) {
        if (v == null) return '—';
        if (isPct) return (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + 'pp';
        return (v >= 0 ? '+' : '') + fmtMoney(v);
      }
      var cls = (diff == null) ? '' : (diff >= 0 ? 'sa-up' : 'sa-down');
      return '<tr><td>' + label + '</td><td class="sa-num">' + fmt(v26) + '</td><td class="sa-num">' + fmt(v25) + '</td><td class="sa-num ' + cls + '">' + diffFmt(diff) + '</td></tr>';
    }
    box.innerHTML = '<table class="sa-tbl"><thead><tr><th>指标</th><th class="sa-num">本门店 2026</th><th class="sa-num">本门店 2025同期</th><th class="sa-num">同比变化</th></tr></thead><tbody>' +
      row('出租率 OCC', 'occ', true) +
      row('平均房价 ADR', 'adr', false) +
      row('RevPAR', 'revpar', false) +
      row('营收', 'rev', false) +
      '</tbody></table>';

    var chart = mk('saPlatformChart');
    if (chart) {
      chart.setOption({
        tooltip: TOOLTIP, legend: { data: ['2026 本门店', '2025同期 本门店'], top: 0 },
        grid: baseGrid({ top: 40 }),
        xAxis: Object.assign({ type: 'category', data: ['OCC%', 'ADR', 'RevPAR'] }, AXIS),
        yAxis: [ax({ type: 'value', name: 'OCC%', max: 100, axisLabel: { formatter: '{value}%' } }), ax({ type: 'value', name: '金额', position: 'right' })],
        series: [
          { name: '2026 本门店', type: 'bar', data: [a26.occ != null ? +(a26.occ * 100).toFixed(1) : 0, Math.round(a26.adr || 0), Math.round(a26.revpar || 0)], itemStyle: { color: '#0d9488' }, barWidth: 26 },
          { name: '2025同期 本门店', type: 'bar', data: [a25.occ != null ? +(a25.occ * 100).toFixed(1) : 0, Math.round(a25.adr || 0), Math.round(a25.revpar || 0)], itemStyle: { color: '#94a3b8' }, barWidth: 26 }
        ]
      }, true);
    }
  }

  /* ---------- 建议引擎 ---------- */
  function renderAdvice(h, a26, a25, geo, cal) {
    var box = document.getElementById('saAdvice'); if (!box) return;
    var adv = [];
    function add(level, title, detail) { adv.push({ level: level, title: title, detail: detail }); }

    var occY = diffRate(a26.occ, a25.occ);
    var adrY = diffRate(a26.adr, a25.adr);
    var revY = diffRate(a26.rev, a25.rev);

    if (a26.occ == null) add('warn', '数据缺失', '该门店 2026 同期部分月份无经营记录，建议核对数据导入。');
    if (occY != null) {
      if (occY < -0.05) add('warn', '出租率同比下滑', '2026 出租率 ' + pct(a26.occ) + '，较 2025 同期 ' + pct(a25.occ) + ' 下降 ' + pctSign(occY) + '。需排查渠道流失与价格竞争力。');
      else if (occY > 0.05) add('good', '出租率增长亮眼', '2026 出租率同比 ' + pctSign(occY) + '，势头良好，建议趁势提升 ADR 与会员沉淀。');
      else add('info', '出租率基本持平', '同比 ' + pctSign(occY) + '，建议从结构优化与周中短板突破。');
    }
    if (adrY != null) {
      if (adrY < -0.05 && occY != null && occY > 0.03) add('warn', '以价换量', 'ADR 同比 ' + pctSign(adrY) + ' 但出租率上升，存在以价换量，可尝试小幅提价测试弹性。');
      else if (adrY < -0.05) add('warn', '房价下行', 'ADR 同比 ' + pctSign(adrY) + '，建议复盘 OTA 价格一致性与权益包设计。');
      else if (adrY > 0.05) add('good', '房价提升有效', 'ADR 同比 ' + pctSign(adrY) + '，收益管理见效。');
    }
    if (revY != null && revY < -0.03) add('warn', '营收承压', '2026 营收同比 ' + pctSign(revY) + '，需结合出租率与房价双维度诊断。');

    // 周几短板
    if (cal) {
      var sums = [0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0];
      cal.forEach(function (d) { if (d.date.indexOf('2026') !== 0) return; var i = dowIdx(d.dow); sums[i] += (d.comprehensive || 0); cnt[i]++; });
      var arr = sums.map(function (s, i) { return { i: i, v: cnt[i] ? s / cnt[i] : 0 }; }).sort(function (a, b) { return a.v - b.v; });
      if (arr.length && arr[0].v > 0) add('info', '周中短板：' + DOW[arr[0].i], '2026 周' + DOW[arr[0].i].charAt(1) + '出租率仅 ' + pct(arr[0].v) + '，为全周最低。建议针对企业会员/商旅/会员推周中特惠。');
    }

    // 渠道结构变化
    if (GS) {
      var g26 = groupChannels(channelAgg(h.name, PAIRS.map(function (p) { return p.y26; })));
      var g25 = groupChannels(channelAgg(h.name, PAIRS.map(function (p) { return p.y25; })));
      var tot26 = 0, tot25 = 0; GROUP_ORDER.forEach(function (g) { tot26 += g26[g].occ; tot25 += g25[g].occ; });
      var deltas = GROUP_ORDER.map(function (g) {
        var s26 = tot26 ? g26[g].occ / tot26 : 0, s25 = tot25 ? g25[g].occ / tot25 : 0;
        return { g: g, d: s26 - s25, o26: g26[g].occ };
      }).filter(function (r) { return r.o26 > 0; }).sort(function (a, b) { return a.d - b.d; });
      if (deltas.length) {
        var worst = deltas[0], best = deltas[deltas.length - 1];
        if (worst.d < -0.02) add('warn', '渠道流失：' + worst.g, worst.g + ' 间夜占比同比下降 ' + (worst.d * 100).toFixed(1) + 'pp，需复盘该渠道政策与投放。');
        if (best.d > 0.02) add('good', '渠道增长：' + best.g, best.g + ' 间夜占比同比 +' + (best.d * 100).toFixed(1) + 'pp，已成主力来源，建议强化运营。');
      }
    }

    // 本门店年度对比（2026 vs 2025同期）
    if (a26.occ != null && a25.occ != null && a25.occ > 0) {
      var gap = diffRate(a26.occ, a25.occ);
      if (gap != null && gap < -0.05) add('warn', '出租率同比下滑明显', '本门店出租率同比下降 ' + pctSign(gap) + '，需优先复盘客源结构与价格策略。');
      else if (gap != null && gap > 0.05) add('good', '出租率同比提升', '本门店出租率同比提升 ' + pctSign(gap) + '，可沉淀有效运营动作。');
    }
    if (a26.revpar != null && a25.revpar != null && a25.revpar > 0) {
      var rgap = diffRate(a26.revpar, a25.revpar);
      if (rgap != null && rgap < -0.05) add('warn', 'RevPAR 同比下滑', '本门店 RevPAR 同比下降 ' + pctSign(rgap) + '，关注 ADR 与 OCC 双降风险。');
      else if (rgap != null && rgap > 0.05) add('good', 'RevPAR 同比增长', '本门店 RevPAR 同比增长 ' + pctSign(rgap) + '，收益表现优于去年同期。');
    }

    if (!adv.length) add('info', '暂无明显异常', '当前维度指标平稳，保持例行运营即可。');

    var clsMap = { warn: 'sa-adv-warn', good: 'sa-adv-good', info: 'sa-adv-info' };
    var iconMap = { warn: '⚠', good: '✔', info: 'ℹ' };
    box.innerHTML = adv.map(function (a) {
      return '<div class="sa-adv ' + clsMap[a.level] + '"><div class="sa-adv-h">' + iconMap[a.level] + ' ' + a.title + '</div><div class="sa-adv-d">' + a.detail + '</div></div>';
    }).join('');
  }

  /* ---------- AI 外部行业洞察 ---------- */
  function monthlySummary(h, months) {
    return months.map(function (m) {
      var x = monthMetrics(h, m); if (!x) return null;
      return (m % 100) + '月 OCC' + (x.occ * 100).toFixed(1) + '% ADR' + Math.round(x.adr) + ' RevPAR' + Math.round(x.revpar);
    }).filter(Boolean).join(' · ');
  }
  function channelSummary(h) {
    var m26 = PAIRS.map(function (p) { return p.y26; });
    var m25 = PAIRS.map(function (p) { return p.y25; });
    var g26 = groupChannels(channelAgg(h.name, m26));
    var g25 = groupChannels(channelAgg(h.name, m25));
    var t26 = 0, t25 = 0;
    GROUP_ORDER.forEach(function (k) { t26 += g26[k].occ; t25 += g25[k].occ; });
    if (t26 <= 0) return '';
    var parts = [];
    GROUP_ORDER.forEach(function (k) {
      if (g26[k].occ <= 0 && g25[k].occ <= 0) return;
      var sh26 = (g26[k].occ / t26 * 100);
      var sh25 = (t25 > 0 ? g25[k].occ / t25 * 100 : null);
      var dpp = (sh25 != null) ? (sh26 - sh25) : null;
      var adr26 = g26[k].occ > 0 ? (g26[k].rev / g26[k].occ) : 0;
      var adr25 = g25[k].occ > 0 ? (g25[k].rev / g25[k].occ) : 0;
      var s = k + '(间夜占比' + sh26.toFixed(1) + '%' + (dpp != null ? (dpp >= 0 ? ' +' : ' ') + dpp.toFixed(1) + 'pp' : '') + ', ADR ' + Math.round(adr26) + (adr25 > 0 ? ' vs25 ' + Math.round(adr25) : '') + ')';
      parts.push(s);
    });
    return parts.join(' · ');
  }
  function currentInsightMetrics(h) {
    var m26 = PAIRS.map(function (p) { return p.y26; });
    var m25 = PAIRS.map(function (p) { return p.y25; });
    var a26 = aggMonths(h, m26), a25 = aggMonths(h, m25);
    var pc = provinceCity(h);
    var district = (h.zone || h.district || h['商圈'] || '').toString().trim();
    return {
      province: pc.prov, city: pc.city, district: district, brand: h.brand || '', hotelName: h.name,
      occ: a26.occ != null ? (a26.occ * 100).toFixed(1) : '',
      adr: a26.adr != null ? a26.adr.toFixed(0) : '',
      revpar: a26.revpar != null ? a26.revpar.toFixed(0) : '',
      yoyOcc: (a26.occ != null && a25.occ != null) ? ((a26.occ - a25.occ) * 100).toFixed(1) : '',
      yoyAdr: (a26.adr != null && a25.adr != null) ? ((a26.adr - a25.adr).toFixed(0)) : '',
      yoyRevpar: (a26.revpar != null && a25.revpar != null) ? ((a26.revpar - a25.revpar).toFixed(0)) : '',
      month: D.meta.months && D.meta.months.length ? String(D.meta.months[D.meta.months.length - 1]) : '',
      monthlyY26: monthlySummary(h, m26),
      monthlyY25: monthlySummary(h, m25),
      channel: channelSummary(h),
      channelPeriod: (D.meta.months && D.meta.months.length
        ? '2026年' + (D.meta.months[0] % 100) + '月-' + (D.meta.months[D.meta.months.length - 1] % 100) + '月 vs 2025年同期'
        : '2026年累计 vs 2025年同期')
    };
  }
  function renderAiLoading() {
    var box = document.getElementById('saAiResult'); if (!box) return;
    box.innerHTML = '<div class="sa-ai-loading"><span class="sa-ai-spin"></span> 正在检索外部行业数据并生成建议，请稍候…</div>';
  }
  function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function inlineMd(s) { return s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'); }
  function saMdToHtml(md) {
    if (!md) return '';
    md = String(md).trim();
    var fence = md.match(/^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/);
    if (fence) md = fence[1].trim();
    else md = md.replace(/^```[a-zA-Z]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
    var lines = md.split(/\r?\n/), out = [], inList = false;
    function closeList() { if (inList) { out.push('</ul>'); inList = false; } }
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (/^\s*---\s*$/.test(line)) { closeList(); out.push('<hr class="sa-ai-hr">'); continue; }
      var h2 = line.match(/^##\s+(.+)$/);
      if (h2) { closeList(); out.push('<h3 class="sa-ai-h2"><span class="sa-ai-bd"></span>' + inlineMd(escHtml(h2[1])) + '</h3>'); continue; }
      var h3 = line.match(/^###\s+(.+)$/);
      if (h3) { closeList(); out.push('<h4 class="sa-ai-h3">' + inlineMd(escHtml(h3[1])) + '</h4>'); continue; }
      var li = line.match(/^\s*[-*]\s+(.+)$/);
      if (li) {
        if (!inList) { out.push('<ul class="sa-ai-ul">'); inList = true; }
        out.push('<li>' + inlineMd(escHtml(li[1])) + '</li>');
        continue;
      }
      if (line.trim() === '') { closeList(); continue; }
      closeList();
      out.push('<p class="sa-ai-p">' + inlineMd(escHtml(line)) + '</p>');
    }
    closeList();
    return out.join('\n');
  }
  function renderAiResult(res) {
    var box = document.getElementById('saAiResult'); if (!box) return;
    if (!res.ok) {
      var err = (res.message || res.error || '生成失败');
      if (res.status) err += ' (HTTP ' + res.status + ')';
      if (res.detail) err += '<br><span class="sa-ai-err-detail">' + String(res.detail).replace(/</g, '&lt;').slice(0, 300) + '</span>';
      box.innerHTML = '<div class="sa-ai-error">⚠ ' + err + '</div>';
      return;
    }
    var p = res.prompt || {};
    var area = p.city || p.province || '—';
    var ov = [
      { k: '分析门店', v: p.hotelName || '—' },
      { k: '城市/省份', v: area },
      { k: '品牌', v: p.brand || '—' },
      { k: '分析月份', v: p.month || '—' },
      { k: 'AI 模型', v: res.model || '—' },
      { k: '外部资料', v: ((res.sources || 0) > 0 ? res.sources + ' 条' : '未检索到') }
    ];
    if (p.district) ov.splice(2, 0, { k: '商圈', v: p.district });
    var ovHtml = '<div class="sa-ai-ov">' + ov.map(function (o) {
      return '<div class="sa-ai-ov-i"><div class="sa-ai-ov-k">' + escHtml(o.k) + '</div><div class="sa-ai-ov-v">' + escHtml(String(o.v)) + '</div></div>';
    }).join('') + '</div>';
    var srcTag = (res.sources || 0) > 0
      ? ('已联网检索 <b>' + res.sources + '</b> 条外部行业资料')
      : '未检索到外部资料（基于模型通用行业经验）';
    var html = ovHtml
      + '<div class="sa-ai-banner">📌 ' + escHtml(area) + ' · ' + escHtml(p.brand || '') + ' 门店经营提升建议 — ' + srcTag + '</div>'
      + '<div class="sa-ai-body">' + saMdToHtml(res.content) + '</div>';
    box.innerHTML = html;
  }
  function bindAiInsight() {
    var btn = document.getElementById('saAiBtn'); if (!btn || btn._bound) return; btn._bound = true;
    btn.addEventListener('click', function () {
      var h = saGetHotel();
      var params = currentInsightMetrics(h);
      var qs = Object.keys(params).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k] || ''); }).join('&');
      renderAiLoading();
      fetch('/api/industry-insight?' + qs, { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (j) { renderAiResult(j); })
        .catch(function (e) { renderAiResult({ ok: false, error: '请求失败：' + (e.message || e) }); });
    });
  }

  /* ---------- 渠道政策库 ---------- */
  function renderPolicyPanel(h) {
    var box = document.getElementById('saPolicy'); if (!box) return;
    // 仅高亮门店当前依赖的渠道（2026 有间夜的族群）
    var dep = {};
    if (GS) {
      var g = groupChannels(channelAgg(h.name, PAIRS.map(function (p) { return p.y26; })));
      GROUP_ORDER.forEach(function (k) { if (g[k].occ > 0) dep[k] = true; });
    }
    var html = '<div class="sa-policy-note">以下为内置渠道政策参考库（截至 2026-07，需定期人工更新）；结合本店渠道依赖高亮相关条目。</div>';
    html += CHANNEL_POLICY.map(function (p) {
      var hot = dep[p.ch] ? ' sa-policy-hot' : '';
      return '<div class="sa-policy' + hot + '"><div class="sa-policy-h"><span class="sa-policy-ch">' + p.ch + '</span><span class="sa-policy-date">' + p.date + '</span></div>' +
        '<div class="sa-policy-t">' + p.title + '</div>' +
        '<div class="sa-policy-n">' + p.note + '</div>' +
        '<div class="sa-policy-a">▶ ' + p.action + '</div></div>';
    }).join('');
    box.innerHTML = html;
  }

  /* ---------- 颗粒度 Tab 绑定 ---------- */
  function bindTabs() {
    var tabs = document.querySelectorAll('.sa-gran-tab');
    tabs.forEach(function (t) {
      if (t._bound) return; t._bound = true;
      t.addEventListener('click', function () {
        SA_STATE.gran = this.dataset.g;
        tabs.forEach(function (x) { x.classList.toggle('active', x === t); });
        var h = saGetHotel();
        var cal = (C && C.stores && C.stores[h.id]) ? C.stores[h.id] : null;
        renderGranChart(h, cal);
      });
    });
  }

  window.renderStoreAdv = function () {
    bindTabs();
    bindAiInsight();
    renderStoreAdv();
  };
})();
