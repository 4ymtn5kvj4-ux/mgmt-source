/* ============ Data Manager: 本地覆盖持久化 + 导出 ============
 * 加载顺序：data.js → datamgr.js → util.js → charts.js → app.js
 * 作用：
 *  1) 在 util.js 绑定 D 引用之前，从 localStorage 应用用户覆盖到 window.DASHBOARD_DATA
 *  2) 暴露 DM.* 工具函数，供 app.js 的「数据管理」页面调用
 */
(function () {
  const LS_KEY = 'dm_override_v1';

  /* ---- 数据版本指纹：对当前 data.js（应用覆盖前的原始对象）做稳定哈希 ----
   * 用途：本地覆盖保存时记录它基于哪份 data.js（baseFP）；
   * 下次启动若 data.js 被重跑（指纹变化，含数值刷新），自动丢弃过期覆盖，
   * 避免旧覆盖长期掩盖后端新生成的 data.js。 */
  function fpOf(obj) {
    let s;
    try { s = JSON.stringify(obj); } catch (e) { return '0'; }
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return String(h >>> 0) + '.' + s.length;
  }
  // 在应用任何覆盖之前，先固化当前 data.js 的原始指纹
  const ORIGINAL_FP = fpOf(window.DASHBOARD_DATA);

  // URL 一键清除：访问 ?reset 或 ?fresh 时清掉本地覆盖，回到 data.js 原始数据
  if (/[?&](reset|fresh)\b/i.test(location.search || '')) {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    console.info('[DM] 已按 URL 请求清除本地覆盖');
  }

  /* ---- 启动应用：原地应用 localStorage 覆盖 ---- */
  function applyOverride() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return false;
      const ov = JSON.parse(raw);
      const D = window.DASHBOARD_DATA;
      if (!D || !D.meta) return false;
      // 版本校验：覆盖无指纹（旧版本）或指纹与当前 data.js 不符（已重跑）→ 自动丢弃
      if (!ov.baseFP || ov.baseFP !== ORIGINAL_FP) {
        try { localStorage.removeItem(LS_KEY); } catch (e) {}
        console.warn('[DM] 检测到 data.js 已更新，本地覆盖已自动失效并清除。');
        return false;
      }
      if (Array.isArray(ov.hotels)) D.hotels = ov.hotels;
      if (Array.isArray(ov.feeDetail)) D.meta.feeDetail = ov.feeDetail;
      if (ov.feeProgress && typeof ov.feeProgress === 'object') D.meta.feeProgress = ov.feeProgress;
      // 客源结构：新「按年月库」模型（含 byMonth）；兼容旧 periods（迁移到 byMonth）
      const normSel = (sel) => {
        const out = { cur: [], prev: [], yoy: [] };
        ['cur', 'prev', 'yoy'].forEach(s => {
          let v = sel && sel[s];
          if (typeof v === 'string') v = v ? [v] : [];
          if (Array.isArray(v)) out[s] = v.map(String);
        });
        return out;
      };
      /* 完整性校验：检测 guestSource 覆盖中是否存在脏数据。
       * 旧版浅拷贝 bug（mergeHotelsByCode 直接改写 byMonth 源对象）会让同一门店跨月
       * 的 gran 累加，导致其某月「各渠道 occ 之和」远超该门店当月总 occ。
       * 关键不变量：对任一门店任一月，Σ(gran[cn].occ) ≈ h.occ（渠道明细之和应等于门店总间夜）。
       * 正常数据该比值 ≤ 1.3；一旦 > 1.5 即判定为跨月累加污染（2月以上时比值≥2.0），
       * 直接丢弃该 localStorage 覆盖，恢复 data.js 原始数据。
       * （单渠道 occ>50万 的绝对上限仍保留作为二级防护。） */
      const GS_OCC_RATIO = 1.5;
      const GS_SANITY_OCC = 500000;
      function validateGuestSource(ovBM) {
        if (!ovBM || typeof ovBM !== 'object') return { ok: true };
        for (const ym in ovBM) {
          const p = ovBM[ym];
          if (!p || !Array.isArray(p.hotels)) continue;
          for (let i = 0; i < p.hotels.length; i++) {
            const h = p.hotels[i];
            if (!h || !h.gran) continue;
            let gsum = 0;
            for (const cn in h.gran) {
              const gv = h.gran[cn];
              if (gv && typeof gv.occ === 'number') {
                gsum += gv.occ;
                if (gv.occ > GS_SANITY_OCC) {
                  return { ok: false, reason: 'guestSource channel occ overflow',
                    ym, hotelIdx: i, code: h.code || h.name || '?', channel: cn, value: gv.occ };
                }
              }
            }
            const occ = (typeof h.occ === 'number') ? h.occ : 0;
            if (occ > 0 && gsum > occ * GS_OCC_RATIO) {
              return { ok: false, reason: 'guestSource gran-sum exceeds hotel occ (' +
                (gsum / occ).toFixed(1) + 'x)', ym, hotelIdx: i, code: h.code || h.name || '?',
                channel: '(sum)', value: gsum };
            }
          }
        }
        return { ok: true };
      }
      if (ov.guestSource && ov.guestSource.byMonth && typeof ov.guestSource.byMonth === 'object') {
        // 先校验再合并
        const gsCheck = validateGuestSource(ov.guestSource.byMonth);
        if (!gsCheck.ok) {
          try { localStorage.removeItem(LS_KEY); } catch (e) {}
          console.warn('[DM] ⚠️ 检测到客源覆盖数据异常（' + gsCheck.reason +
            '）：' + gsCheck.ym + ' 酒店' + gsCheck.code + ' 渠道' + gsCheck.channel +
            '=' + gsCheck.value.toLocaleString() + '，已自动丢弃该覆盖。' +
            '请用 ?reset 清除或重新上传客源数据。');
          return true; // 当作"已处理"，不继续应用
        }
        // 合并：以文件 byMonth 为基，本地覆盖同月，本地没有的月份(如202607)保持可见；避免整颗替换盖掉新月份
        const baseBM = (D.meta.guestSource && D.meta.guestSource.byMonth) || {};
        const ovBM = ov.guestSource.byMonth || {};
        D.meta.guestSource = {
          byMonth: Object.assign({}, baseBM, ovBM),
          sel: normSel(ov.guestSource.sel || (D.meta.guestSource && D.meta.guestSource.sel))
        };
      } else if (ov.guestSource && ov.guestSource.periods && typeof ov.guestSource.periods === 'object') {
        const bm = {}; const P = ov.guestSource.periods;
        ['cur', 'prev', 'yoy'].forEach(s => {
          const p = P[s]; if (!p || !p.hotels) return;
          const m = (p.label || '').match(/(\d{4})\D+(\d{1,2})/);
          const ym = m ? (+m[1]) * 100 + (+m[2]) : null;
          if (ym) bm[String(ym)] = { label: p.label, hotels: p.hotels };
        });
        if (Object.keys(bm).length) D.meta.guestSource = { byMonth: bm, sel: normSel(null) };
      }
      if (Array.isArray(ov.months)) {
        // 合并：保留原始月份并加入覆盖中新增的月份，去重排序
        const set = new Set(D.meta.months.concat(ov.months));
        D.meta.months = Array.from(set).sort((a, b) => a - b);
      }
      D.__overrideApplied = true; // 标记：当前数据已被 localStorage 覆盖（用于诊断徽标）
      return true;
    } catch (e) {
      console.warn('[DM] applyOverride failed:', e);
      return false;
    }
  }
  const appliedAtStart = applyOverride();

  /* ---- 工具函数 ---- */
  const DM = {
    LS_KEY,
    appliedAtStart,
    hasOverride() { return !!localStorage.getItem(LS_KEY); },

    /* 把当前内存中的看板数据（已含用户修改）持久化到 localStorage */
    save() {
      const D = window.DASHBOARD_DATA;
      const payload = {
        baseFP: ORIGINAL_FP, // 记录本覆盖基于哪份 data.js（重跑后自动失效）
        hotels: D.hotels,
        feeDetail: D.meta.feeDetail || [],
        feeProgress: D.meta.feeProgress || {},
        guestSource: D.meta.guestSource || null,
        months: D.meta.months || []
      };
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(payload));
        return true;
      } catch (e) {
        console.error('[DM] save failed:', e);
        alert('保存失败：本地存储空间可能已满（' + e.message + '）');
        return false;
      }
    },

    /* 清除本地覆盖，恢复 data.js 原始数据 */
    reset() {
      localStorage.removeItem(LS_KEY);
      localStorage.removeItem('dm_adhoc_v1'); // 同时清空临时对比分析独立数据源
      return true;
    },

    /* 导出当前完整数据为 data.js 文件下载 */
    exportData() {
      const D = window.DASHBOARD_DATA;
      const text = 'window.DASHBOARD_DATA = ' + JSON.stringify(D) + ';\n';
      const blob = new Blob([text], { type: 'application/javascript;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ts = new Date().toISOString().slice(0, 10);
      a.download = 'data_' + ts + '.js';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  window.DM = DM;
})();
