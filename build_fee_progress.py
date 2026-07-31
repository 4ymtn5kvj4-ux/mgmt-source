"""
build_fee_progress.py — 解析 管理费进度/X月.xlsx，提取当月管理费预算/实际/营收预算/实际
按 PMS编码 匹配看板酒店代码 →
  1) 写入 meta.feeProgress[]（按月份归档）
  2) 注入到对应酒店的 monthly[2026MM] 记录（target=本月预算综合管理费, actual=本月实际综合管理费,
     rev=本月实际营收），使7月与1-6月一样作为「正常月度」参与全部前端聚合（不再依赖 fp 回退）
  3) 酒店级 fpMgtTgt/fpMgtAct/fpRevTgt/fpRevAct 仍保留（兼容 aggHotel 的回退逻辑）
支持多月份（文件名含「X月」识别月份），当前仅7月有数据。
"""

import openpyxl, json, os, re, glob

DASH = "C:/Users/宝哥/Desktop/管理费门店/dashboard/js/data.js"
SRC = "C:/Users/宝哥/Desktop/管理费门店/管理费进度"

def num(v):
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        if s in ("", "#N/A", "#DIV/0!", "—", "-", "None"):
            return None
        try:
            return float(s.replace(",", ""))
        except Exception:
            return None
    try:
        return float(v)
    except Exception:
        return None

# ---- load data.js ----
with open(DASH, "r", encoding="utf-8") as f:
    src = f.read()
idx = src.index("{")
depth = 0
end = idx
for i in range(idx, len(src)):
    if src[i] == "{":
        depth += 1
    elif src[i] == "}":
        depth -= 1
    if depth == 0:
        end = i
        break
D = json.loads(src[idx:end + 1])
hotels = D["hotels"]
by_code = {h["id"]: h for h in hotels}
code_set = set(by_code.keys())

# ---- scan fee progress files ----
FILES = {}
if os.path.isdir(SRC):
    for p in glob.glob(os.path.join(SRC, "*.xlsx")):
        fn = os.path.basename(p)
        if fn.startswith("~$"):
            continue
        m = re.search(r"(\d{1,2})\s*月", fn)
        if m:
            FILES[int(m.group(1))] = p

print(f"管理费进度目录扫描: {FILES}")

# ---- parse each month file, build feeProgress + inject monthly ----
feeProgress = {}                       # { code: { monthNum: { mgtTgt, mgtAct, revTgt, revAct } } }
new_months = set()

for monthNum, path in sorted(FILES.items()):
    print(f"\n--- {monthNum}月 ---")
    wb = openpyxl.load_workbook(path, data_only=True)
    sheet = wb[wb.sheetnames[0]]
    rows = list(sheet.iter_rows(values_only=True))
    hdr = [str(c).strip() if c is not None else "" for c in rows[0]]
    print(f"表头前10列: {hdr[:10]}")

    col_map = {}
    for i, name in enumerate(hdr):
        if name == "PMS编码":
            col_map["pms"] = i
        elif name == "本月预算综合管理费":
            col_map["mgtTgt"] = i
        elif name == "本月实际综合管理费":
            col_map["mgtAct"] = i
        elif name == "本月预算营收":
            col_map["revTgt"] = i
        elif name == "本月实际营收":
            col_map["revAct"] = i

    ym = 202600 + monthNum               # 7 -> 202607
    new_months.add(ym)
    matched = 0
    for row in rows[1:]:
        pms = str(row[col_map.get("pms", 2)] or "").strip()
        if not pms or pms not in code_set:
            continue
        entry = {
            "mgtTgt": num(row[col_map.get("mgtTgt", 3)]),
            "mgtAct": num(row[col_map.get("mgtAct", 4)]),
            "revTgt": num(row[col_map.get("revTgt", 6)]),
            "revAct": num(row[col_map.get("revAct", 7)])
        }
        # 仅当至少一项非零才记录（避免 mgtAct=0 等合法零值被误删）
        if not any(v is not None and v != 0 for v in entry.values()):
            continue

        feeProgress.setdefault(pms, {})[monthNum] = entry

        h = by_code[pms]
        # 找到或创建该月月度记录（build_ops.py 已为7月创建带 op 的记录，这里补充管费/营收）
        mm = next((x for x in h["monthly"] if x["m"] == ym), None)
        if mm is None:
            mm = {"m": ym, "target": None, "actual": None, "rev": None,
                  "occ": None, "adr": None, "revpar": None}
            h["monthly"].append(mm)
        # 注入当月管理费目标/达成/营收（实际值优先用于 rev 展示）
        if entry["mgtTgt"] is not None:
            mm["target"] = entry["mgtTgt"]
        if entry["mgtAct"] is not None:
            mm["actual"] = entry["mgtAct"]
        if entry["revAct"] is not None:
            mm["rev"] = entry["revAct"]
        # 酒店级 fp 字段（兼容 aggHotel 回退）
        h["fpMgtTgt"] = entry["mgtTgt"]
        h["fpMgtAct"] = entry["mgtAct"]
        h["fpRevTgt"] = entry["revTgt"]
        h["fpRevAct"] = entry["revAct"]
        matched += 1
    print(f"匹配酒店数: {matched}")

# ---- 清除未出现在本次上传集合中的门店的 fp 字段 ----
# 使追踪集合严格等于「最新上传的有管理费预算的门店」(与前端 dmFpApply 一致)
fp_codes = set(feeProgress.keys())
cleared = 0
for h in hotels:
    if h.get("id") not in fp_codes:
        for k in ("fpMgtTgt", "fpMgtAct", "fpRevTgt", "fpRevAct"):
            if k in h:
                del h[k]
                cleared += 1
print(f"清除历史 fp 字段的门店条目数: {cleared}")

# ---- write to meta + extend months ----
D["meta"]["feeProgress"] = {k: {str(mn): v for mn, v in mv.items()} for k, mv in feeProgress.items()}
print(f"\n总feeProgress门店数: {len(feeProgress)}")

existing = list(D["meta"]["months"])
for ym in sorted(new_months):
    if ym not in existing:
        existing.append(ym)
D["meta"]["months"] = sorted(existing)

# monthly 排序
for h in hotels:
    h["monthly"].sort(key=lambda x: x["m"])

out_js = "window.DASHBOARD_DATA = " + json.dumps(D, ensure_ascii=False) + ";\n"
with open(DASH, "w", encoding="utf-8") as fp:
    fp.write(out_js)

print(f"data.js 已更新, 字节: {len(out_js.encode())}")
print(f"meta.months: {D['meta']['months']}")
