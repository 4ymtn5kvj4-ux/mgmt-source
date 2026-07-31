import pandas as pd, numpy as np, json, hashlib, datetime as dt

f = "管理费达成数据.xlsx"
raw = pd.read_excel(f, sheet_name="管理费达成数据", header=None)
h1 = raw.iloc[1].tolist()
data = raw.iloc[2:].copy(); data.columns = h1; data = data.reset_index(drop=True)

# ---- 动态识别月份：从表头第1行（h1）读取目标组的月份值（支持7月及以后）----
# 注意：表头第1行中 目标/达成/收入/OCC/ADR 每个指标组都各自带 202601~，
# 因此只扫描「目标组」连续递增的月份；遇到回退(新指标组重头)即停止。
h0 = raw.iloc[0].tolist()
def _col_of(name):
    try: return h0.index(name)
    except ValueError: return None
_target_start = _col_of('综合管理费月度目标')
MONTHS = []
if _target_start is not None:
    prev = 0
    j = _target_start
    while j < len(h1):
        v = h1[j]
        if v is None or (isinstance(v, float) and np.isnan(v)):
            break
        try:
            m = int(round(float(v)))
        except Exception:
            break
        if not (202001 <= m <= 209912):
            break
        if MONTHS and m <= prev:  # 序列回退 = 进入下一个指标组，停止
            break
        MONTHS.append(m); prev = m; j += 1
if not MONTHS:
    MONTHS = [202601, 202602, 202603, 202604, 202605, 202606]
print("detected months:", MONTHS)

def g(row, name):
    v = row.get(name)
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return None
    return v

def num(v):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return None
    try:
        return float(v)
    except Exception:
        return None

def det(seed, lo, hi):
    h = int(hashlib.md5(seed.encode()).hexdigest(), 16)
    return lo + (h % 10000) / 10000.0 * (hi - lo)

def _make_map(start):
    return {m: (start + i) for i, m in enumerate(MONTHS)}
_tstart = _col_of('综合管理费月度目标')
_astart = _col_of('综合管理费月度达成')
_rstart = _col_of('总收入')
_ostart = _col_of('OCC')
_adstart = _col_of('ADR')
tcols  = _make_map(_tstart) if _tstart is not None else {}
acols  = _make_map(_astart) if _astart is not None else {}
rcols  = _make_map(_rstart) if _rstart is not None else {}
ocols  = _make_map(_ostart) if _ostart is not None else {}
adcols = _make_map(_adstart) if _adstart is not None else {}

hotels = []
for _, r in data.iterrows():
    name = g(r, '酒店名称')
    if name is None:
        continue
    name = str(name).strip()
    if name == '集团总计':
        continue
    brand = g(r, '品牌'); region = g(r, '区域')
    if brand is None and region is None:
        if num(g(r, '综合管理费目标')) is None and num(g(r, '综合管理费达成')) is None:
            continue
    code = g(r, '酒店代码')
    code = str(code).strip() if code is not None else ("H%03d" % (len(hotels) + 1))
    brand = str(brand).strip() if brand is not None else "未分类"
    region = str(region).strip() if region is not None else "未分区"
    # 品牌归并：子品牌并入主品牌（如 欢致S/欢致X 属于 欢致）
    BRAND_MAP = {"欢致S": "欢致", "欢致X": "欢致"}
    brand = BRAND_MAP.get(brand, brand)
    open_date = g(r, '开业日期')
    try:
        od = pd.to_datetime(open_date).date().isoformat() if open_date is not None else None
    except Exception:
        od = None
    year = g(r, '经营年份'); year = int(year) if year is not None else None
    rooms = num(g(r, '房量'))
    target_total = num(g(r, '综合管理费目标'))
    actual_total = num(g(r, '综合管理费达成'))
    rate_total = num(g(r, '达成率'))
    collected = g(r, '管理费上半年收取月份数')
    collected = int(collected) if collected is not None else 0

    monthly = []
    for m in MONTHS:
        t = num(r.iloc[tcols[m]]) if tcols[m] < len(r) else None
        a = num(r.iloc[acols[m]]) if acols[m] < len(r) else None
        rev = num(r.iloc[rcols[m]]) if rcols[m] < len(r) else None
        occ = num(r.iloc[ocols[m]]) if ocols[m] < len(r) else None
        adr = num(r.iloc[adcols[m]]) if adcols[m] < len(r) else None
        revpar = (adr * occ) if (adr is not None and occ is not None) else None
        monthly.append({"m": m, "target": t, "actual": a, "rev": rev,
                        "occ": occ, "adr": adr, "revpar": revpar})
    hotels.append({
        "id": code, "name": name, "brand": brand, "region": region,
        "open": od, "year": year, "rooms": int(rooms) if rooms is not None else None,
        "target": target_total, "actual": actual_total, "rate": rate_total,
        "collected": collected, "monthly": monthly
    })

print("parsed hotels:", len(hotels))

def status_of(h):
    od = h.get("open")
    try:
        y = dt.date.fromisoformat(od).year if od else None
    except Exception:
        y = None
    if y is None:
        return "已开业"
    age = 2026 - y
    if age <= 2:
        return "新开业"
    if y <= 2018:
        return "成熟店"
    return "已开业"

for h in hotels:
    h["status"] = status_of(h)

# 投流 synthetic (clearly modeled)
for h in hotels:
    for mm in h["monthly"]:
        rev = mm["rev"] or 0
        seed = "%s-%s" % (h['id'], mm['m'])
        budget = round(rev * 0.06, 2) if rev > 0 else 0
        spend = round(budget * det(seed + "s", 0.7, 1.15), 2)
        roi = round(det(seed + "r", 2.0, 5.5), 2)
        brought = round(spend * roi, 2)
        mm["tbudget"] = budget; mm["tspend"] = spend
        mm["tbrought"] = brought; mm["troi"] = roi

out = {
    "meta": {
        "title": "酒店集团经营管理费及经营效益综合分析驾驶舱",
        "months": MONTHS,
        "source": "管理费达成数据.xlsx（2026年%s月）" % ("-".join([str(m)[4:] for m in MONTHS]) if len(MONTHS) <= 12 else "多月度"),
        "note": "投流(线上营销)数据为按各酒店经营规模模拟生成，源表未包含投流明细，可在 data.js 中替换。",
        "currency": "元"
    },
    "hotels": hotels
}
# ---- 保护：保留既有 meta.guestSource（客源结构为前端维护/历史预填，build_data 不生成）----
import os as _os
_prev_js = "dashboard/js/data.js"
if _os.path.exists(_prev_js):
    try:
        with open(_prev_js, encoding="utf-8") as _fp:
            _prev_txt = _fp.read()
        _m = __import__("re").search(r"window\.DASHBOARD_DATA\s*=\s*(\{[\s\S]*\})\s*;", _prev_txt)
        if _m:
            _prev_D = json.loads(_m.group(1))
            _gs = (_prev_D.get("meta") or {}).get("guestSource")
            if _gs:
                out["meta"]["guestSource"] = _gs
                print("preserved existing guestSource (%d months)" % len(_gs.get("byMonth", {})))
    except Exception as _e:
        print("warn: could not preserve guestSource:", _e)

js = "window.DASHBOARD_DATA = " + json.dumps(out, ensure_ascii=False) + ";\n"
with open("dashboard/js/data.js", "w", encoding="utf-8") as fp:
    fp.write(js)
print("written dashboard/js/data.js, bytes:", len(js))
print("regions:", sorted(set(h['region'] for h in hotels)))
print("brands:", sorted(set(h['brand'] for h in hotels)))
print("status:", {s: sum(1 for h in hotels if h['status'] == s) for s in ['新开业', '成熟店', '已开业']})
