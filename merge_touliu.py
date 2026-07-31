import openpyxl, json, os, re, glob

DASH = "C:/Users/宝哥/Desktop/管理费门店/dashboard/js/data.js"
SRC = "C:/Users/宝哥/Desktop/管理费门店/2026每月复盘（新战区）"

# 动态扫描投流目录：匹配文件名中的「X月」识别月份（支持7月及以后）
FILES = {}
if os.path.isdir(SRC):
    for p in glob.glob(os.path.join(SRC, "*.xlsx")):
        fn = os.path.basename(p)
        if fn.startswith("~$"):
            continue
        m = re.search(r"(\d{1,2})\s*月", fn)
        if m:
            FILES[int(m.group(1))] = fn
print("投流目录扫描到月份文件:", {k: FILES[k] for k in sorted(FILES)})

# 战区排除已取消：用户看板需保留全部战区（含第六战区），仅在前端自行筛选对比。
# 保留空集合以兼容下方过滤代码路径（不排除任何行）。
EXCLUDE_REGIONS = set()

# canonical channel names (normalize whitespace + case)
CANON = {"ota": "OTA", "OTA": "OTA", "Ota": "OTA"}
def canon(name):
    n = name.strip()
    if n.lower() in ("ota",):
        return "OTA"
    return CANON.get(n, n)

def num(v):
    if v is None: return 0.0
    if isinstance(v, str):
        s = v.strip()
        if s in ("", "#N/A", "#DIV/0!", "—", "-", "None"): return 0.0
        try: return float(s.replace(",", ""))
        except: return 0.0
    try: return float(v)
    except: return 0.0

# layout-B (3月) header suffixes -> field
B_SUFFIX = ["使用率", "完成率", "ROI", "GMV", "目标", "消耗"]

def find_data_sheet(wb):
    """自动定位「单店明细」工作表：扫描所有 sheet，优先名称含「单店」且表头含「酒店代码」的；
    无则取首个含「酒店代码」的 sheet；再无则取第一个 sheet。
    避免源文件把 sheet 改名(如 单店 -> 单店投流数据)导致 wb['单店'] KeyError 崩溃。"""
    cand = None
    for name in wb.sheetnames:
        try:
            rows = list(wb[name].iter_rows(values_only=True, max_row=3))
        except Exception:
            continue
        flat = [str(c).strip() if c is not None else "" for r in rows for c in r]
        if "酒店代码" in flat:
            if "单店" in name:
                return wb[name]
            cand = wb[name]
    if cand is not None:
        return cand
    return wb[wb.sheetnames[0]]

def parse_file(path, month):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = find_data_sheet(wb)
    rows = list(ws.iter_rows(values_only=True))
    skip_cols = set()   # 需忽略的列（源文件表头错误：完成率列被误标为"目标"，会污染预算）
    # detect header layout
    if rows[0][0] == "酒店代码":
        # ---- layout B: single header row, per-platform 目标/消耗/完成率/ROI/GMV
        hdr = [str(c).strip() if c is not None else "" for c in rows[0]]
        data_start = 1
        code_col = hdr.index("酒店代码")
        # find 战区 column for exclusion
        try: region_col = hdr.index("战区")
        except ValueError: region_col = -1
        def channel_of(i):
            name = hdr[i]
            for suf in B_SUFFIX:
                if name.endswith(suf):
                    ch = name[: -len(suf)].strip()
                    return canon(ch) if ch else None
            # plain channel name w/o suffix (e.g. just "携程")
            return canon(name) if name else None
        def field_of(i):
            name = hdr[i]
            if "目标" in name: return "budget"
            if "消耗" in name: return "spend"
            if "GMV" in name: return "output"
            return None
        # 修正源文件表头错误：某些渠道块把「完成率」列误标为「X目标」（如3月的美团/飞猪），
        # 导致该列(实为完成率比值)被当作预算累加。规则：同一渠道内出现第二个「目标」列时，
        # 该列实为完成率，标记为忽略（正确列序：目标/消耗/完成率/ROI/GMV）。
        seen_budget = set()
        for i in range(len(hdr)):
            ch = channel_of(i)
            if ch and field_of(i) == "budget":
                if ch in seen_budget:
                    skip_cols.add(i)
                else:
                    seen_budget.add(ch)
    else:
        # ---- layout A: row0 = group labels (carry fwd), row1 = platforms
        r0 = [str(c).strip() if c is not None else "" for c in rows[0]]
        r1 = [str(c).strip() if c is not None else "" for c in rows[1]]
        data_start = 2
        try:
            code_col = r1.index("酒店代码")
        except ValueError:
            code_col = 1
        # find 战区 column for exclusion (usually col 2 in layout A)
        try: region_col = r1.index("战区")
        except ValueError:
            try: region_col = r0.index("战区")
            except ValueError: region_col = -1
        groups = []
        cur = ""
        for i in range(len(r0)):
            if r0[i]:
                cur = r0[i]
            groups.append(cur)
        # platform (channel) name lives in r1, applied to every column of that platform block
        def channel_of(i):
            if i <= code_col: return None
            n = r1[i]
            return canon(n) if n else None
        def field_of(i):
            if i <= code_col: return None
            g = groups[i]
            if "预算" in g: return "budget"
            if "消耗" in g: return "spend"
            if "使用率" in g or "完成进度" in g: return None
            if "产出" in g: return "output"
            return None
    out = {}
    skipped = 0
    for r in rows[data_start:]:
        if code_col >= len(r): continue
        code = r[code_col]
        if code is None: continue
        code = str(code).strip()
        if code in ("", "集团", "酒店代码"): continue
        # skip excluded regions (源文件标注「剔除六战区」)
        if region_col >= 0 and region_col < len(r):
            reg = str(r[region_col]).strip() if r[region_col] else ""
            if reg in EXCLUDE_REGIONS:
                skipped += 1
                continue
        rec = {}
        for i in range(code_col + 1, len(r)):
            if i in skip_cols: continue
            ch = channel_of(i)
            f = field_of(i)
            if not ch or not f: continue
            rec.setdefault(ch, {"budget": 0.0, "spend": 0.0, "output": 0.0})
            rec[ch][f] += num(r[i])
        out[code] = rec
    if skipped:
        print(f"  ⚠ 已剔除 {EXCLUDE_REGIONS} 共 {skipped} 行")
    return out

# ---- main entry (guarded so the module can be imported for testing) ----
def main():
    txt = open(DASH, encoding="utf-8").read()
    js = txt[txt.index("=")+1:].strip()
    if js.endswith(";"): js = js[:-1]
    D = json.loads(js)

    # ---- parse all months ----
    month_data = {}
    for m, f in FILES.items():
        p = os.path.join(SRC, f)
        if not os.path.exists(p):
            print("MISSING", p); continue
        month_data[m] = parse_file(p, m)
        tot = {"budget":0.0,"spend":0.0,"output":0.0}
        chans = {}
        for rec in month_data[m].values():
            for ch, v in rec.items():
                chans[ch] = chans.get(ch, 0) + 1
                tot["budget"] += v["budget"]; tot["spend"] += v["spend"]; tot["output"] += v["output"]
        print(f"{m}月: 门店数={len(month_data[m])} | 预算={tot['budget']:,.0f} 投入={tot['spend']:,.0f} 产出={tot['output']:,.0f}")
        print(f"     渠道列表: {sorted(chans.keys())}")

    # ---- merge into hotels (keep per-channel detail) ----
    # 修复：若酒店存在于主数据但缺少对应月份记录（如《管理费达成数据》未建7月记录，
    # 而《投流复盘》已有该店），则自动补建该月度记录，避免投流数据因无挂载点而丢失。
    hotel_by_code = {h["id"]: h for h in D["hotels"]}
    matched_keys = set()      # (code, ym) 已成功挂载投流
    created_records = 0
    for m, recs in month_data.items():
        ym = 202600 + m       # 2026 年基；当前数据均为 2026
        for code, rec in recs.items():
            h = hotel_by_code.get(code)
            if not h:
                continue      # 主数据中无此酒店，跳过
            # 找已有月份记录，没有则补建
            mm = next((x for x in h["monthly"] if x["m"] == ym), None)
            if mm is None:
                mm = {"m": ym, "target": None, "actual": None, "rev": None,
                      "occ": None, "adr": None, "revpar": None}
                h["monthly"].append(mm)
                created_records += 1
            # OTA 是携程/美团/飞猪/同程/去哪儿 五个渠道的合计，属于汇总口径，
            # 不能作为独立原子渠道重复计入（否则总投入被翻倍）。
            # 抖音：用户明确要求**永久剔除**（不计入看板投流），故与 OTA 一并排除。
            # 原子渠道 = 除 OTA 与 抖音 外的所有渠道；若某月只有 OTA 没有子渠道（极少见），则保留 OTA 兜底。
            atomic = {ch: c for ch, c in rec.items() if ch not in ("OTA", "抖音")}
            if not atomic and rec.get("OTA"):
                atomic = {"OTA": rec["OTA"]}
            tbudget = sum(c["budget"] for c in atomic.values())
            tspend = sum(c["spend"] for c in atomic.values())
            tbrought = sum(c["output"] for c in atomic.values())
            tchannels = {
                ch: {"budget": round(c["budget"], 2), "spend": round(c["spend"], 2), "output": round(c["output"], 2)}
                for ch, c in atomic.items() if (c["budget"] or c["spend"] or c["output"])
            }
            mm["tbudget"] = tbudget or None
            mm["tspend"] = tspend or None
            mm["tbrought"] = tbrought or None
            mm["tcomp"] = (tspend / tbudget) if tbudget > 0 else None
            mm["troi"] = (tbrought / tspend) if tspend > 0 else None
            mm["tchannels"] = tchannels
            matched_keys.add((code, ym))

    # 幂等清理：对本管道处理的月份，凡主数据中酒店有该月记录但源文件无投流数据者，清零
    for h in D["hotels"]:
        code = h["id"]
        for mm in h["monthly"]:
            m = mm["m"] % 100
            if m in month_data and (code, mm["m"]) not in matched_keys:
                mm["tbudget"] = None
                mm["tspend"] = None
                mm["tbrought"] = None
                mm["tcomp"] = None
                mm["troi"] = None
                mm["tchannels"] = {}
    matched_total = len(matched_keys)
    print(f"自动补建缺失月度记录数: {created_records}")

    # update meta note
    _ms = "-".join(str(k) for k in sorted(FILES))
    D["meta"]["note"] = "投流(线上营销)数据来自《2026每月复盘（新战区）》%s月真实复盘表，按酒店代码匹配；投流完成率=实际投入/预算，ROI=带来收入(产出GMV)/实际投入。已按渠道(携程/美团/飞猪/同程/去哪儿)拆分明细。OTA（合计）为各子渠道的投流合计，不作为独立渠道重复计算；抖音按管理要求永久剔除，不计入看板投流。" % _ms
    D["meta"]["touliuSource"] = "2026每月复盘（新战区）%s月真实投流复盘表" % _ms

    # ---- write back ----
    out_js = "window.DASHBOARD_DATA = " + json.dumps(D, ensure_ascii=False) + ";\n"
    with open(DASH, "w", encoding="utf-8") as fp:
        fp.write(out_js)

    # ---- verify ----
    print("\n匹配写入的酒店-月份记录数:", matched_total)
    # channel totals across full dataset
    chan_full = {}
    for h in D["hotels"]:
        for mm in h["monthly"]:
            for ch, v in mm.get("tchannels", {}).items():
                t = chan_full.setdefault(ch, {"budget":0.0,"spend":0.0,"output":0.0})
                t["budget"] += v["budget"]; t["spend"] += v["spend"]; t["output"] += v["output"]
    print("全渠道汇总(全期):")
    for ch in sorted(chan_full, key=lambda c: -chan_full[c]["spend"]):
        t = chan_full[ch]
        print(f"  {ch}: 预算={t['budget']:,.0f} 投入={t['spend']:,.0f} 完成率={t['spend']/t['budget']*100:.1f}% 产出={t['output']:,.0f} ROI={t['output']/t['spend']:.2f}x" if t['budget'] else f"  {ch}: 无预算")
    sample = None
    for h in D["hotels"]:
        for mm in h["monthly"]:
            if mm["m"]==202601 and mm.get("tchannels"):
                sample = (h["name"], mm); break
        if sample: break
    if sample:
        mm = sample[1]
        print(f"\n样例 {sample[0]} 1月 投流渠道: {list(mm['tchannels'].keys())}")
    print("data.js 已更新, 字节:", len(out_js))

if __name__ == "__main__":
    main()
