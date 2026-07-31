import openpyxl, json, os, re, glob

# ============================================================
# 2025 年数据导入脚本
# 来源：
#   月度经营/25年经营/25年管理费.xlsx  -> 各店 202501~202512 管理费「目标/达成」
#   月度经营/25年经营/25年X月经营.xlsx -> 各店 202501~202512 经营(总收入/综合OCC/综合ADR/...)
# 目标：把 2025 全年 12 个月合并进 dashboard/js/data.js 的 monthly[]，
#       并扩展 meta.months 至 [202501..202512, 202601..202607]。
# 注意：本脚本只动 2025 月的 monthly + months，保留 2026 及所有其它字段。
#       重新生成 data.js（build_data.py）会清空 2025，须在其后重跑本脚本。
# ============================================================

DASH = "C:/Users/宝哥/Desktop/管理费门店/dashboard/js/data.js"
OPS_DIR = "C:/Users/宝哥/Desktop/管理费门店/月度经营/25年经营"


def fnum(v):
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip().replace(",", "")
        if s in ("", "—", "-", "None", "nan", "#N/A"):
            return None
        try:
            return float(s)
        except Exception:
            return None
    try:
        f = float(v)
        return None if f != f else f
    except Exception:
        return None


def fstr(v):
    if v is None:
        return None
    s = str(v).strip()
    return s if s and s not in ("None", "nan") else None


# ---------- 1. 读取 25年管理费.xlsx ----------
fee_path = os.path.join(OPS_DIR, "25年管理费.xlsx")
wb = openpyxl.load_workbook(fee_path, data_only=True)
ws = wb["2025年管理费收取情况"]
rows = list(ws.iter_rows(values_only=True))
hdr = rows[1]
code_i = hdr.index("酒店代码")

# 表头 row1 合并单元格：col10='25年管理费目标'(10~21)、col22='25年管理费达成'(22~33)、
# col34='25年管理费完成率'(34~45)。每个块含 12 个连续月份(202501..202512)。
# 用合并表头标签定位每块起始列，再顺取后续 12 个「值为 2025XX 整数」的列。
hdr0 = rows[0]


def find_block_start(label):
    for i, v in enumerate(hdr0):
        if v == label:
            return i
    return None


def block_cols(start):
    res = {}
    cnt = 0
    i = start
    while cnt < 12 and i < len(hdr):
        v = hdr[i]
        if isinstance(v, (int, float)) and 202501 <= int(v) <= 202512:
            res[int(v)] = i
            cnt += 1
        i += 1
    return res


t_start = find_block_start("25年管理费目标")
a_start = find_block_start("25年管理费达成")
target_cols = block_cols(t_start)
actual_cols = block_cols(a_start)
months = sorted(target_cols.keys())
print("检测到 2025 月份:", months)
print("目标列:", target_cols)
print("达成列:", actual_cols)

fee_data = {}  # code -> {ym: {target, actual}}
for r in rows[3:]:
    if not r or len(r) <= code_i or r[code_i] is None:
        continue
    code = str(r[code_i]).strip()
    if not code:
        continue
    dd = {}
    for ym in months:
        t = fnum(r[target_cols[ym]]) if target_cols[ym] < len(r) else None
        a = fnum(r[actual_cols[ym]]) if actual_cols[ym] < len(r) else None
        dd[ym] = {"target": t, "actual": a}
    fee_data[code] = dd
print("管理费记录酒店数:", len(fee_data))


# ---------- 2. 读取 25年X月经营.xlsx ----------
OP_MAP = {
    "总收入": "totalRev", "综合出租率(%)": "occ", "综合平均房价": "adr", "综合RevPar": "revpar",
    "过夜出租率(%)": "onightOcc", "不含佣总收入": "exCommTotalRev", "可用房数": "availRooms",
    "出租房数": "occRooms", "物理房量": "physRooms", "收益经理": "manager", "管理类型": "mgrType",
    "经营期间": "bizPeriod", "PMS正式上线日": "pmsDate",
}
op_files = {}
for p in glob.glob(os.path.join(OPS_DIR, "25年*月经营.xlsx")):
    fn = os.path.basename(p)
    m = re.search(r"25年(\d{1,2})月经营", fn)
    if m:
        op_files[int(m.group(1))] = p
print("经营月份文件:", {k: os.path.basename(v) for k, v in sorted(op_files.items())})

op_data = {}  # code -> {ym: opdict}
for mon, p in op_files.items():
    ym = 202500 + mon
    wb2 = openpyxl.load_workbook(p, data_only=True)
    ws2 = wb2["sheet1"]
    r2 = list(ws2.iter_rows(values_only=True))
    h2 = r2[1]
    ci = {name: i for i, name in enumerate(h2) if name}
    code_i2 = 2  # 酒店代码 列索引
    cnt = 0
    for r in r2[2:]:
        if code_i2 >= len(r):
            continue
        code = r[code_i2]
        if code is None:
            continue
        code = str(code).strip()
        if not code:
            continue
        op = {}
        for colname, key in OP_MAP.items():
            i = ci.get(colname)
            v = r[i] if (i is not None and i < len(r)) else None
            if colname in ("总收入", "综合出租率(%)", "综合平均房价", "综合RevPar",
                           "过夜出租率(%)", "不含佣总收入", "可用房数", "出租房数", "物理房量"):
                v = fnum(v)
            elif colname == "PMS正式上线日":
                v = v.isoformat() if hasattr(v, "isoformat") else (str(v).strip() if v else None)
            else:
                v = str(v).strip() if v else None
            op[key] = v
        op_data.setdefault(code, {})[ym] = op
        cnt += 1
    print("  %s 解析 %d 行" % (os.path.basename(p), cnt))


# ---------- 3. 合并进 data.js ----------
txt = open(DASH, encoding="utf-8").read()
js = txt[txt.index("=") + 1:].strip()
if js.endswith(";"):
    js = js[:-1]
D = json.loads(js)
by_code = {h["id"]: h for h in D["hotels"]}

matched = 0
fee_matched = 0
op_matched = 0
for code, dd in fee_data.items():
    h = by_code.get(code)
    if not h:
        continue
    fee_matched += 1
    for ym, fa in dd.items():
        mm = next((x for x in h["monthly"] if x["m"] == ym), None)
        if mm is None:
            mm = {"m": ym, "target": None, "actual": None, "rev": None,
                  "occ": None, "adr": None, "revpar": None}
            h["monthly"].append(mm)
        mm["target"] = fa["target"]
        mm["actual"] = fa["actual"]
        op = op_data.get(code, {}).get(ym)
        if op:
            op_matched += 1
            mm["rev"] = op.get("totalRev")
            mm["op"] = op
            if op.get("occ") is not None:
                mm["occ"] = op["occ"]
            if op.get("adr") is not None:
                mm["adr"] = op["adr"]
            if op.get("revpar") is not None:
                mm["revpar"] = op["revpar"]
        matched += 1

# 月份扩展（原地排序，保持引用语义）
existing = list(D["meta"]["months"])
for ym in months:
    if ym not in existing:
        existing.append(ym)
existing.sort()
D["meta"]["months"] = existing

# monthly 排序
for h in D["hotels"]:
    h["monthly"].sort(key=lambda x: x["m"])

out = "window.DASHBOARD_DATA = " + json.dumps(D, ensure_ascii=False) + ";\n"
with open(DASH, "w", encoding="utf-8") as fp:
    fp.write(out)

print("管理费匹配酒店:", fee_matched, " 经营匹配记录:", op_matched, " 总写入 monthly:", matched)
print("月份范围:", D["meta"]["months"])

# 校验样例
sample = None
for h in D["hotels"]:
    for mm in h["monthly"]:
        if 202501 <= mm["m"] <= 202512 and mm.get("target") is not None:
            sample = (h["name"], mm)
            break
    if sample:
        break
if sample:
    s = sample[1]
    print("样例 %s %d: 目标=%s 达成=%s 营收=%s OCC=%s ADR=%s" % (
        sample[0], s["m"], s["target"], s["actual"], s.get("rev"),
        s.get("occ"), s.get("adr")))
print("data.js 已更新, 字节:", len(out))
