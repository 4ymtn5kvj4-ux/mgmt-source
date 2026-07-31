/* ============ 活动参与分析页（20260714a） ============
 * 数据：window.ACTIVITY_DATA（由 build_activity.py 从「营销活动/营销活动1-6月.xlsx」生成）
 * 维度：集团 → 战区 → 门店 三级穿透
 * 指标：集团 / OTA / 抖音 / 会员 活动参与率（参与率 = Σ参与次数 / Σ总次数）
 */
(function () {
  'use strict';

  // 类别元数据（颜色 / 名称 / 顺序）
  const ACT_CAT_META = {
    group:   { name: '活动总参与', color: '#c8931f' },
    ota:     { name: 'OTA活动',  color: '#2563eb' },
    ctrip:   { name: '携程',     color: '#3b82f6' },
    meituan: { name: '美团',     color: '#f59e0b' },
    fliggy:  { name: '飞猪',     color: '#06b6d4' },
    douyin:  { name: '抖音活动', color: '#db2777' },
    member:  { name: '会员活动', color: '#16a34a' }
  };
  const MAIN_CATS = ['group', 'ota', 'douyin', 'member'];   // 四个主分析维度
  const OTA_SUBS = ['ctrip', 'meituan', 'fliggy'];          // OTA 细分

  // 下钻状态：region=null&store=null → 集团；region 设&store=null → 战区；store 设 → 门店
  window.actDrill = { region: null, store: null };

  // 筛选状态
  window.actFilter = { year: 2026, regions: [], age: 'all' };

  function A() { return window.ACTIVITY_DATA; }
  function storeName(code) {
    const d = A(); if (!d) return code;
    const s = d.stores.find(x => x.code === code) || d.detail.find(x => x.code === code);
    return s ? s.name : code;
  }

  function resetActivityDrill() { window.actDrill = { region: null, store: null }; }

  /* 聚合一组门店的各类别 总次数 / 参与次数 / 参与率 */
  function aggActivity(stores) {
    const cats = ['group', 'ota', 'ctrip', 'meituan', 'fliggy', 'member', 'douyin'];
    const res = {};
    cats.forEach(c => {
      let t = 0, j = 0;
      stores.forEach(s => { const p = (s.p && s.p[c]) || { t: 0, j: 0 }; t += (p.t || 0); j += (p.j || 0); });
      res[c] = { t, j, rate: t > 0 ? j / t : 0 };
    });
    return res;
  }

  /* 参与率颜色档位 */
  function rateClass(rate) {
    if (rate >= 0.6) return 'rate-good';
    if (rate >= 0.3) return 'rate-mid';
    return 'rate-bad';
  }

  /* 表格内参与率单元格（进度条 + 百分比 + 档位色） */
  function rateCell(rate) {
    const pctv = (rate * 100).toFixed(1) + '%';
    const col = rate >= 0.6 ? '#22c55e' : (rate >= 0.3 ? '#f59e0b' : '#ef4444');
    return `<span class="act-prog"><i style="width:${Math.min(100, rate * 100)}%;background:${col}"></i></span>` +
           `<b class="${rateClass(rate)}">${pctv}</b>`;
  }

  /* ============ KPI 卡片 ============ */
  function renderActivityKPI(agg) {
    const cards = [
      { key: 'group',  cls: 'ak-group',  name: '活动总参与率' },
      { key: 'ota',    cls: 'ak-ota',    name: 'OTA活动参与率' },
      { key: 'douyin', cls: 'ak-douyin', name: '抖音活动参与率' },
      { key: 'member', cls: 'ak-member', name: '会员活动参与率' }
    ];
    document.getElementById('actKpi').innerHTML = cards.map(c => {
      const d = agg[c.key];
      const rc = rateClass(d.rate);
      return `<div class="act-kpi-card ${c.cls}">
        <div class="ak-name">${c.name}</div>
        <div class="ak-rate ${rc}">${(d.rate * 100).toFixed(1)}%</div>
        <div class="ak-sub">参与 <b>${d.j}</b> / 总 <b>${d.t}</b></div>
        <div class="ak-bar"><i style="width:${Math.min(100, d.rate * 100)}%"></i></div>
      </div>`;
    }).join('');
  }

  /* ============ 抖音月度参与门店数 ============ */
  /* 从 detail 数据统计每个抖音月度活动的参与门店数 */
  function renderDouyinMonthly(stores) {
    const el = document.getElementById('actDouyinMonthly');
    if (!el) return;
    const d = A();
    if (!d || !d.detail || !d.activityNames) { el.style.display = 'none'; return; }

    // 找出所有抖音活动名（按 activityNames 顺序）
    const dyActs = d.activityNames.filter(an => (d.actCat[an] || '') === 'douyin');
    if (!dyActs.length) { el.style.display = 'none'; return; }
    el.style.display = '';

    // 统计每项的参与门店数
    const codeSet = new Set(stores.map(s => s.code));
    const rows = dyActs.map(an => {
      let join = 0, total = 0;
      d.detail.forEach(det => {
        if (!codeSet.has(det.code)) return;
        total++;
        if ((det.acts[an] || '未参与') === '参与') join++;
      });
      return { name: an.replace('抖音', ''), join, total };
    });

    el.innerHTML = '<div class="act-dy-mi" style="background:#fce7f3;border-color:#db2777"><span class="dy-label">📊 抖音月度参与</span></div>' +
      rows.map(r =>
        '<div class="act-dy-mi"><span class="dy-label">' + r.name + '</span>' +
        '<span class="dy-val">' + r.join + '</span><span class="dy-total">/' + r.total + '店</span></div>'
      ).join('');
  }

  /* ============ 主图：四类参与率对比（横向柱状） ============ */
  function chartActivityRates(id, agg) {
    const c = mk(id); if (!c) return;
    const items = MAIN_CATS.map(k => ({ key: k, name: ACT_CAT_META[k].name, color: ACT_CAT_META[k].color }));
    const sorted = items.slice().reverse();   // 横向柱状：从上到下
    c.setOption({
      grid: baseGrid({ left: 78, right: 56 }),
      tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => (v * 100).toFixed(1) + '%' }, TOOLTIP),
      xAxis: Object.assign({ type: 'value', max: 1, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' } }, AXIS),
      yAxis: Object.assign({ type: 'category', data: sorted.map(r => r.name) }, AXIS),
      series: [{
        type: 'bar', barWidth: '46%',
        data: sorted.map(r => ({ value: agg[r.key].rate, itemStyle: { color: r.color, borderRadius: [0, 5, 5, 0] } })),
        label: { show: true, position: 'right', color: '#334155', fontWeight: 600, formatter: p => (p.value * 100).toFixed(1) + '%' }
      }]
    });
  }

  /* ============ OTA 渠道细分图（携程/美团/飞猪） ============ */
  function chartActivityOta(id, agg) {
    const c = mk(id); if (!c) return;
    const items = OTA_SUBS.map(k => ({ key: k, name: ACT_CAT_META[k].name, color: ACT_CAT_META[k].color }));
    const sorted = items.slice().reverse();
    c.setOption({
      grid: baseGrid({ left: 64, right: 56 }),
      tooltip: Object.assign({ trigger: 'axis', axisPointer: { type: 'shadow' }, valueFormatter: v => (v * 100).toFixed(1) + '%' }, TOOLTIP),
      xAxis: Object.assign({ type: 'value', max: 1, axisLabel: { color: '#334155', formatter: v => (v * 100).toFixed(0) + '%' } }, AXIS),
      yAxis: Object.assign({ type: 'category', data: sorted.map(r => r.name) }, AXIS),
      series: [{
        type: 'bar', barWidth: '46%',
        data: sorted.map(r => ({ value: agg[r.key].rate, itemStyle: { color: r.color, borderRadius: [0, 5, 5, 0] } })),
        label: { show: true, position: 'right', color: '#334155', fontWeight: 600, formatter: p => (p.value * 100).toFixed(1) + '%' }
      }]
    });
  }

  /* ============ 面包屑（纯路径，返回按钮在表格标题栏） ============ */
  function renderActivityBreadcrumb() {
    const d = window.actDrill;
    let html = '';
    html += `<span class="act-bc-item" data-lvl="root">集团</span>`;
    if (d.region) {
      html += `<span class="act-bc-sep">›</span>`;
      if (d.store) {
        html += `<span class="act-bc-item" data-lvl="region">${d.region}</span>`;
        html += `<span class="act-bc-sep">›</span><span class="act-bc-cur">${storeName(d.store)}</span>`;
      } else {
        html += `<span class="act-bc-cur">${d.region}</span>`;
      }
    }
    const el = document.getElementById('actBreadcrumb');
    el.innerHTML = html;
    el.querySelectorAll('.act-bc-item').forEach(it => it.addEventListener('click', () => {
      const lvl = it.dataset.lvl;
      if (lvl === 'root') window.actDrill = { region: null, store: null };
      else if (lvl === 'region') window.actDrill.store = null;
      renderActivityPage();
    }));
  }

  /* ============ 区域 / 门店 明细表（可下钻） ============ */
  function renderActivityTable(scope, drill) {
    const d = A();
    let rows, title, hint;
    if (!drill.region) {
      // 集团级：按战区聚合
      const byReg = {};
      d.regions.forEach(r => byReg[r] = []);
      scope.forEach(s => { (byReg[s.region] = byReg[s.region] || []).push(s); });
      rows = d.regions.filter(r => byReg[r] && byReg[r].length).map(r => {
        const a = aggActivity(byReg[r]);
        return { _key: r, name: r, count: byReg[r].length, a, _type: 'region' };
      }).sort((x, y) => y.a.group.rate - x.a.group.rate);
      title = '各战区活动参与率';
      hint = '点击行下钻 →';
    } else {
      // 战区级：列出门店
      rows = scope.map(s => ({
        _key: s.code, name: s.name, count: 1, a: aggActivity([s]), _type: 'store'
      })).sort((x, y) => y.a.group.rate - x.a.group.rate);
      title = drill.region + ' · 门店活动参与率';
      hint = '点击行查看明细 →';
    }
    document.getElementById('actTableTitle').textContent = title;
    document.getElementById('actTableHint').textContent = hint;

    // 返回按钮：下钻状态时在标题栏显示
    const ph = document.querySelector('#pActTable .panel-h');
    let backBtn = document.getElementById('actTblBack');
    if (drill.region) {
      if (!backBtn) {
        backBtn = document.createElement('button');
        backBtn.id = 'actTblBack';
        backBtn.className = 'act-tbl-back';
        backBtn.textContent = '← 返回';
        ph.insertBefore(backBtn, ph.firstChild);
      }
      backBtn.style.display = '';
      // 重新绑定（避免重复）
      const nb = backBtn.cloneNode(true);
      backBtn.parentNode.replaceChild(nb, backBtn);
      const newBack = document.getElementById('actTblBack');
      newBack.addEventListener('click', () => {
        if (window.actDrill.store) window.actDrill.store = null;
        else window.actDrill.region = null;
        renderActivityPage();
      });
    } else {
      if (backBtn) backBtn.style.display = 'none';
    }

    const headers = [
      { key: 'name', label: drill.region ? '门店' : '战区' },
      ...(drill.region ? [] : [{ key: 'count', label: '门店数' }]),
      { key: 'group', label: '活动总参与率' },
      { key: 'ota', label: 'OTA参与率' },
      { key: 'douyin', label: '抖音参与率' },
      { key: 'member', label: '会员参与率' }
    ];
    const data = rows.map(r => ({
      name: r.name,
      count: r.count,
      group: rateCell(r.a.group.rate),
      ota: rateCell(r.a.ota.rate),
      douyin: rateCell(r.a.douyin.rate),
      member: rateCell(r.a.member.rate),
      _key: r._key,
      _type: r._type
    }));
    document.getElementById('tbl-activity').innerHTML = tableHTML(headers, data);

    const tbl = document.getElementById('tbl-activity');
    tbl.querySelectorAll('tbody tr').forEach(tr => tr.addEventListener('click', () => {
      const row = data[+tr.dataset.i];
      if (row._type === 'region') {
        window.actDrill.region = row._key;
        window.actDrill.store = null;
      } else {
        window.actDrill.store = row._key;
      }
      renderActivityPage();
    }));
  }

  /* ============ 门店活动参与明细（下钻到门店） ============ */
  function renderActivityDetail(code) {
    const d = A();
    const det = d.detail.find(x => x.code === code);
    const store = d.stores.find(x => x.code === code);
    document.getElementById('actDetailTitle').textContent =
      (store ? store.name : code) + ' · 活动参与明细';

    if (!det) {
      document.getElementById('tbl-actDetail').innerHTML = '<div class="muted" style="padding:14px">暂无该门店活动明细</div>';
      return;
    }

    // 按类别分组展示
    const groups = {};
    d.activityNames.forEach(an => {
      const cat = d.actCat[an] || 'group';
      (groups[cat] = groups[cat] || []).push({ name: an, status: det.acts[an] || '未参与' });
    });

    let html = '<table class="dt"><thead><tr>' +
      '<th>活动名称</th><th>类别</th><th>参与状态</th></tr></thead><tbody>';
    MAIN_CATS.concat(OTA_SUBS).forEach(cat => {
      const list = groups[cat];
      if (!list || !list.length) return;
      const meta = ACT_CAT_META[cat];
      // 类别分组头
      html += `<tr class="act-grp"><td colspan="3" style="background:${meta.color}1a;color:${meta.color};font-weight:700">${meta.name}</td></tr>`;
      list.forEach(a => {
        const y = a.status === '参与';
        html += `<tr>
          <td>${a.name}</td>
          <td style="color:${meta.color};font-weight:600">${meta.name}</td>
          <td><span class="act-badge ${y ? 'y' : 'n'}">${a.status}</span></td>
        </tr>`;
      });
    });
    html += '</tbody></table>';

    // 顶部小结：该门店各主类别参与次数
    const sum = store ? store.p : null;
    if (sum) {
      const sub = MAIN_CATS.map(k => `${ACT_CAT_META[k].name} ${sum[k].j}/${sum[k].t}`).join(' ｜ ');
      html = `<div class="act-detail-sum">${sub}</div>` + html;
    }
    document.getElementById('tbl-actDetail').innerHTML = html;
  }

  /* ============ 主渲染入口 ============ */
  /* ============ 活动页筛选（年度/区域/开业年限） ============ */

  /* 获取筛选后的门店列表 */
  function getFilteredStores() {
    const d = A(); if (!d) return [];
    const f = window.actFilter;
    let list = d.stores.slice();

    // 区域筛选
    if (f.regions && f.regions.length > 0) {
      const rSet = new Set(f.regions);
      list = list.filter(s => rSet.has(s.region));
    }

    // 开业年限筛选：交叉 D.hotels 取 openDate
    if (f.age && f.age !== 'all' && typeof yearsSince === 'function') {
      const DH = window.DASHBOARD_DATA;
      if (DH && DH.hotels) {
        const hotelMap = {};
        DH.hotels.forEach(h => { hotelMap[h.id || h.code] = h; });
        list = list.filter(s => {
          const h = hotelMap[s.code] || hotelMap[s.name];
          if (!h || !h.open) return false;
          const ys = yearsSince(h.open);
          if (f.age === '0-2') return ys <= 2;
          if (f.age === '3-4') return ys >= 3 && ys <= 4;
          if (f.age === '5+') return ys >= 5;
          return true;
        });
      }
    }

    return list;
  }

  /* 更新活动页筛选标签文字 */
  function updateActFilterLabel(id, arr, allText) {
    const el = document.getElementById(id);
    if (!el) return;
    const txt = el.querySelector('.msel-txt');
    if (txt) txt.textContent = (!arr || arr.length === 0) ? (allText || '全部') : (arr.length <= 2 ? arr.join('、') : ('已选 ' + arr.length + ' 项'));
  }

  /* 初始化活动页筛选栏事件 */
  function initActivityFilters() {
    // 年度
    const ySel = document.getElementById('actYear');
    if (ySel) ySel.addEventListener('change', () => {
      window.actFilter.year = +ySel.value;
      renderActivityPage();
    });

    // 区域多选（手动构建弹层 + 显式绑定按钮 toggle）
    (function buildActRegionMulti() {
      var pop = document.getElementById('popActRegion');
      var btn = document.getElementById('actRegion');
      if (!pop || !btn) return;
      var items = (A().regions || []).slice();
      pop.innerHTML = items.map(function(v) {
        return '<label class="pop-row"><input type="checkbox" value="' + v + '">' + v + '</label>';
      }).join('') + '<div class="pop-actions"><button data-act="all">全选</button><button data-act="clear">清空</button></div>';

      // 按钮 → toggle 弹窗
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        document.querySelectorAll('.msel-pop').forEach(function(p) { if (p.id !== 'popActRegion') p.classList.remove('open'); });
        pop.classList.toggle('open');
      });
      pop.addEventListener('click', function(e) { e.stopPropagation(); });

      // checkbox 变更
      pop.querySelectorAll('input').forEach(function(cb) {
        cb.addEventListener('change', function() {
          window.actFilter.regions = [...pop.querySelectorAll('input:checked')].map(function(c) { return c.value; });
          updateActFilterLabel('actRegion', window.actFilter.regions);
          renderActivityPage();
        });
      });
      // 全选/清空
      pop.querySelectorAll('.pop-actions button').forEach(function(b) {
        b.addEventListener('click', function() {
          var all = b.dataset.act === 'all';
          pop.querySelectorAll('input').forEach(function(cb) { cb.checked = all; });
          window.actFilter.regions = all ? items.slice() : [];
          updateActFilterLabel('actRegion', window.actFilter.regions);
          renderActivityPage();
        });
      });
      // 同步状态
      if (window.actFilter.regions && window.actFilter.regions.length > 0) {
        pop.querySelectorAll('input').forEach(function(cb) {
          cb.checked = window.actFilter.regions.indexOf(cb.value) >= 0;
        });
        updateActFilterLabel('actRegion', window.actFilter.regions);
      }
    })();

    // 开业年限
    const aSel = document.getElementById('actAge');
    if (aSel) aSel.addEventListener('change', () => {
      window.actFilter.age = aSel.value;
      renderActivityPage();
    });
  }

  window.renderActivityPage = function () {
    const d = A();
    if (!d) { document.getElementById('actKpi').innerHTML = '<div class="muted">未加载活动数据</div>'; return; }
    const drill = window.actDrill;

    // 先按筛选条件过滤
    let baseStores = getFilteredStores();

    // 再按下钻状态缩放
    let scope, scopeLabel;
    if (!drill.region) {
      scope = baseStores;
      scopeLabel = '筛选（' + scope.length + ' 家门店 · ' + (new Set(baseStores.map(s=>s.region))).size + ' 个战区）';
    } else if (!drill.store) {
      scope = baseStores.filter(s => s.region === drill.region);
      scopeLabel = drill.region + '（' + scope.length + ' 家门店）';
    } else {
      scope = baseStores.filter(s => s.code === drill.store);
      scopeLabel = storeName(drill.store);
    }
    const agg = aggActivity(scope);

    renderActivityKPI(agg);
    renderDouyinMonthly(scope);
    chartActivityRates('ch-actRates', agg);
    chartActivityOta('ch-actOta', agg);
    renderActivityBreadcrumb();
    document.getElementById('actScopeTag').textContent = scopeLabel;

    const tblPanel = document.getElementById('pActTable');
    const detPanel = document.getElementById('pActDetail');
    if (drill.store) {
      tblPanel.classList.add('hidden');
      detPanel.classList.remove('hidden');
      renderActivityDetail(drill.store);
      // 绑定门店明细页返回按钮
      const backBtn = document.getElementById('actDetailBack');
      if (backBtn) {
        backBtn.onclick = () => { window.actDrill.store = null; renderActivityPage(); };
      }
    } else {
      tblPanel.classList.remove('hidden');
      detPanel.classList.add('hidden');
      renderActivityTable(scope, drill);
    }
  };

  window.resetActivityDrill = resetActivityDrill;

  // 初始化筛选栏（延迟到 DOM ready 后）
  setTimeout(initActivityFilters, 0);
})();
