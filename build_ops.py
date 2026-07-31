import openpyxl, json, os, re, glob

# 实际经营数据合并脚本
# 读取「月度经营/X月经营.xlsx」（PMS 经营简报导出），按酒店代码匹配，
# 将 总收入 / 综合OCC / 综合ADR / 综合RevPAR 等实际经营指标合并进
# dashboard/js/data.js 中对应月份的 monthly.op 字段。
# 该模板不含管理费与投流数据，仅作为经营效益（出租率/房价/收入）实际值来源。

DASH = "C:/Users/宝哥/Desktop/管理费门店/dashboard/js/data.js"
OPS_DIR = "C:/Users/宝哥/Desktop/管理费门店/月度经营"

# ---- 扫描「X月经营.xlsx」（文件名含「X月经营」即识别为某月实际经营数据）----
FILES = {}
if os.path.isdir(OPS_DIR):
    for p in glob.glob(os.path.join(OPS_DIR, "*.xlsx")):
        fn = os.path.basename(p)
        if fn.startswith("~$"):
            continue
        m = re.search(r"(\d{1,2})\s*月经营", fn)
        if m:
            FILES[int(m.group(1))] = p
print("经营数据月份文件:", {k: os.path.basename(v) for k, v in sorted(FILES.items())})

CODE_COL = 2  # 酒店代码 列索引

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
        if f != f:  # NaN
            return None
        return f
    except Exception:
        return None

def fstr(v):
    if v is None:
        return None
    s = str(v).strip()
    return s if s and s not in ("None", "nan") else None

def parse_file(p):
    wb = openpyxl.load_workbook(p, data_only=True)
    ws = wb["sheet1"]
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[1]
    ci = {name: i for i, name in enumerate(hdr) if name}
    def col(name):
        return ci.get(name)
    out = {}
    for r in rows[2:]:
        if CODE_COL >= len(r):
            continue
        code = r[CODE_COL]
        if code is None:
            continue
        code = str(code).strip()
        if not code:
            continue
        def get(name):
            i = col(name)
            return r[i] if (i is not None and i < len(r)) else None
        occ = fnum(get("综合出租率(%)"))
        adr = fnum(get("综合平均房价"))
        revpar = fnum(get("综合RevPar"))
        totalRev = fnum(get("总收入"))
        onightOcc = fnum(get("过夜出租率(%)"))
        exCommTotalRev = fnum(get("不含佣总收入"))
        availRooms = fnum(get("可用房数"))
        occRooms = fnum(get("出租房数"))
        physRooms = fnum(get("物理房量"))
        # 跳过无任何经营指标的空行
        if occ is None and adr is None and revpar is None and totalRev is None:
            continue
        pms = get("PMS正式上线日")
        pmsDate = pms.isoformat() if hasattr(pms, "isoformat") else fstr(pms)
        out[code] = {
            "totalRev": totalRev, "occ": occ, "adr": adr, "revpar": revpar,
            "onightOcc": onightOcc, "exCommTotalRev": exCommTotalRev,
            "availRooms": availRooms, "occRooms": occRooms, "physRooms": physRooms,
            "manager": fstr(get("收益经理")), "mgrType": fstr(get("管理类型")),
            "bizPeriod": fstr(get("经营期间")), "pmsDate": pmsDate,
            "region": fstr(get("战区"))
        }
    return out

# ---- 解析所有月份 ----
op_data = {}        # code -> {month: op}
file_months = {}
for mon, p in FILES.items():
    rec = parse_file(p)
    file_months[mon] = os.path.basename(p)
    for code, op in rec.items():
        op_data.setdefault(code, {})[mon] = op
print("经营记录数:", sum(len(v) for v in op_data.values()), "酒店数:", len(op_data))

# ---- 读取看板数据 ----
txt = open(DASH, encoding="utf-8").read()
js = txt[txt.index("=") + 1:].strip()
if js.endswith(";"):
    js = js[:-1]
D = json.loads(js)

by_code = {h["id"]: h for h in D["hotels"]}

matched = 0
new_months = set()
for code, monmap in op_data.items():
    h = by_code.get(code)
    if not h:
        continue  # 仅合并已存在于看板（有管理费）的酒店；经营模板不含管理费，不新增酒店
    for mon, op in monmap.items():
        ym = 202600 + mon  # 7 -> 202607
        new_months.add(ym)
        mm = next((x for x in h["monthly"] if x["m"] == ym), None)
        if mm is None:
            mm = {"m": ym, "target": None, "actual": None, "rev": None,
                  "occ": None, "adr": None, "revpar": None}
            h["monthly"].append(mm)
        mm["op"] = op
        matched += 1

# ---- 扩展月份列表 ----
existing = list(D["meta"]["months"])
for ym in sorted(new_months):
    if ym not in existing:
        existing.append(ym)
D["meta"]["months"] = sorted(existing)

# ---- monthly 排序 ----
for h in D["hotels"]:
    h["monthly"].sort(key=lambda x: x["m"])

D["meta"]["opsSource"] = "月度经营/" + "、".join("%d月经营.xlsx" % m for m in sorted(file_months))

out_js = "window.DASHBOARD_DATA = " + json.dumps(D, ensure_ascii=False) + ";\n"
with open(DASH, "w", encoding="utf-8") as fp:
    fp.write(out_js)

# ---- 校验 ----
print("匹配写入记录数:", matched, "月份范围:", D["meta"]["months"])
sample = None
for h in D["hotels"]:
    for mm in h["monthly"]:
        if mm.get("op"):
            sample = (h["name"], mm["m"], mm["op"])
            break
    if sample:
        break
if sample:
    o = sample[2]
    print("样例 %s %d: 总收入=%s 综合OCC=%s 综合ADR=%s 综合RevPAR=%s" % (
        sample[0], sample[1], o["totalRev"], o["occ"], o["adr"], o["revpar"]))
print("data.js 已更新, 字节:", len(out_js))
