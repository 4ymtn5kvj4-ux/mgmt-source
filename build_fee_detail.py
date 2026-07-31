# -*- coding: utf-8 -*-
"""
build_fee_detail.py — 从「门店管理费明细表.xlsx」读取门店明细数据，
提取 OCC保底目标、管理费类型等信息，写入 meta.feeDetail[]。
数据源：门店管理费明细表.xlsx (Sheet1)
输出：dashboard/js/data.js → meta.feeDetail
"""
import os, re, json, glob, math, openpyxl

DASH = os.path.join('dashboard', 'js', 'data.js')
SRC = '门店管理费明细表.xlsx'
SHEET = 'Sheet1'

def num(v):
    """安全转数值"""
    if v is None: return None
    if isinstance(v, str):
        s = v.strip()
        if s in ('', '#N/A', '#DIV/0!', '—', '-', 'None'): return None
        try: return float(s.replace(',', ''))
        except: return None
    try: return float(v)
    except: return None

def main():
    print(f'=== build_fee_detail ===')
    print(f'源文件: {SRC} ({SHEET})')

    # ---- 1. 读取 data.js ----
    with open(DASH, 'r', encoding='utf-8') as f:
        src = f.read()
    idx = src.index('{')
    depth = 0; e = idx
    for i in range(idx, len(src)):
        if src[i] == '{': depth += 1
        elif src[i] == '}': depth -= 1
        if depth == 0: e = i; break
    D = json.loads(src[idx:e+1])
    hotels = D['hotels']
    code_set = {h['id'] for h in hotels}
    print(f'data.js 酒店: {len(hotels)}')

    # ---- 2. 读取 门店管理费明细表.xlsx ----
    wb = openpyxl.load_workbook(SRC, data_only=True)
    ws = wb[SHEET]
    rows = list(ws.iter_rows(values_only=True))
    hdr = [str(c).strip() if c else '' for c in rows[0]]
    print(f'源表行数: {len(rows)-1}, 表头: {hdr[:15]}')

    # 列映射
    col_map = {}
    for i, name in enumerate(hdr):
        if name == '代码': col_map['code'] = i
        elif name == '门店': col_map['name'] = i
        elif name == '战区': col_map['region'] = i
        elif name == '管理类型': col_map['mgmtType'] = i
        elif name == '收取月份': col_map['collectMonth'] = i
        elif name == '房量': col_map['rooms'] = i
        elif name == '管理费目标': col_map['mgtGoalType'] = i
        elif name == '出租率目标': col_map['occTarget'] = i

    print(f'列映射: {col_map}')

    # ---- 3. 构建 feeDetail 列表 ----
    feeDetail = []
    matched = 0
    no_occ_count = 0
    has_occ_count = 0

    for row in rows[1:]:
        code = str(row[col_map.get('code', 0)] or '').strip()
        if not code or code not in code_set:
            continue

        name = str(row[col_map.get('name', 1)] or '').strip()
        region = str(row[col_map.get('region', 2)] or '').strip()
        mgmt_type = str(row[col_map.get('mgmtType', 3)] or '').strip()
        collect_month = num(row[col_map.get('collectMonth', 6)])
        rooms = num(row[col_map.get('rooms', 8)])

        # OCC保底目标（Col 出租率目标）
        occ_raw = row[col_map.get('occTarget', 12)]
        occ_target = parse_occ_target(occ_raw)

        entry = {
            'code': code,
            'name': name,
            'region': region,
            'occTarget': occ_target,
            'collectMonth': int(collect_month) if collect_month else 0,
            'mgmtType': mgmt_type,
            'rooms': int(rooms) if rooms else 0
        }
        feeDetail.append(entry)
        matched += 1
        if occ_target is not None:
            has_occ_count += 1
        else:
            no_occ_count += 1

    print(f'\n匹配酒店: {matched}')
    print(f'有OCC保底目标: {has_occ_count}')
    print(f'无OCC保底目标: {no_occ_count}')

    # ---- 4. 写入 data.js ----
    D['meta']['feeDetail'] = feeDetail
    out = 'window.DASHBOARD_DATA = ' + json.dumps(D, ensure_ascii=False) + ';\n'
    with open(DASH, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'\ndata.js 已更新: {len(out):,} bytes, meta.feeDetail={len(feeDetail)} 条')

def parse_occ_target(v):
    """
    解析 OCC 保底目标值。
    输入可能是：
    - 数字(小数形式): 0.8 表示 80%
    - 数字(整数形式): 80 或 158 等（需要判断是否为百分比值）
    - 字符串: '#N/A', '', ' ' 等 → 无目标
    根据附表规则：
      Ep/ER 类型 → 80%
      Sp/Sxp/Sxfp/Sfp/STp → 有具体值
      S/R/G/固定管理费/政策免 → 无OCC考核
    """
    if v is None:
        return None
    if isinstance(v, (int, float)):
        if math.isnan(v):
            return None
        fv = float(v)
        # 常见OCC目标范围: 50%-100% 即 0.5-1.0 或 50-100
        # 特殊值如 158/200/215 是 RP 值不是OCC
        if fv > 2:
            # 可能是 RP 值(158/200/215)，不算作OCC目标
            # 但也可能是百分比形式(如 72 表示 72%)
            if 40 <= fv <= 100:
                return fv / 100.0
            return None  # >100 的非标准值视为无OCC目标
        return fv  # 0.x 形式的小数
    if isinstance(v, str):
        s = v.strip().upper()
        if s in ('', '#N/A', '#DIV/0!', '—', '-', 'NONE'):
            return None
        if s.strip() == ' ':
            return None  # 空格表示无OCC考核
        try:
            f = float(s.replace('%', ''))
            if f > 2:
                if 40 <= f <= 100:
                    return f / 100.0
                return None
            return f
        except:
            return None
    return None

if __name__ == '__main__':
    main()
