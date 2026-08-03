# -*- coding: utf-8 -*-
"""
build_calendar.py — 经营日历数据源管线（支持多年份）
==================================================
数据源（用户后续上传位置）：管理费门店/经营日历/{25年经营简报, 26年经营简报}
  每个 Excel = 当日全门店经营快照（sheet1），列含：
    战区, 酒店名称, 酒店代码, 品牌, 收益经理, 经营期间, 管理类型, PMS正式上线日,
    物理房量, 可用房数, 出租房数, 总收入, 房费收入, OTA佣金, 不含佣房费收入,
    不含佣总收入, 餐饮收入, 会议收入, 其他收入, 综合出租率(%), 过夜出租率(%), 综合平均房价, 综合RevPar

文件名两种格式（年份推断方式不同）：
  · 25年简报：2025-01-01.xlsx          → 文件名含完整日期，直接解析
  · 26年简报：1月/1月10日xlsx.xlsx     → 月份子目录 + 中文月日，年份从简报目录名(26年)推断

⚠️ 区间导出修正（2026-08-03 加）
  部分日报导出时区间选错（首行「查询日期：A至B」中 A != B），数值是 A..B 的**累计**而非单日，
  典型表现为当天出租房数/可用房数约为正常值的 2 倍（如 2025-08-06 实际是 08-05~08-06 两天累计）。
  本脚本会解析首行查询区间：
    · span == 1 → 单日数据，直接采用
    · span  > 1 → 用「区间累计 − 区间内前序各天的单日值」还原当天真实单日值
  若区间内某天缺单日数据（无法还原），保留原值并打印警告。
  已知受影响的 13 个文件：2025-07-28、2025-08-06/08/10/12/14/16/18/20、2025-09-09/11/13/15

产出：dashboard/js/calendar_data.js  ->  window.CALENDAR_DATA = {...}
结构：
  meta:   { generated, dateStart, dateEnd, nDays, brands[], zones[], rangeFixed[] }
  days:   [ {date,dow,comprehensive,overnight,available,occupied,revenue,adr,revpar} ]   # 集团（全年份）
  brands: { 品牌: [ 同上 day 序列 ] }
  zones:  { 战区: [ 同上 day 序列 ] }      # 战区归属以最新日期那份 Excel 为准
  stores: { 酒店代码: [ 同上 day 序列 ] }  # 按门店代码匹配，含25/26年
  storeList: [ {code,name,brand,zone} ]   # zone/brand/name 以最新日期归属覆盖

口径：
  comprehensive = Σ出租房数 / Σ可用房数
  overnight     = Σ(可用房数×过夜率) / Σ可用房数
  adr    = Σ总收入 / Σ出租房数
  revpar = Σ总收入 / Σ可用房数
  单店：未修正日直接取原始比率列；区间修正日按还原后的 出租/可用 重算
"""
import os, re, json, glob, warnings, zipfile
from collections import defaultdict
from datetime import datetime, date, timedelta

warnings.filterwarnings('ignore')  # 屏蔽 openpyxl "no default style" 噪音

ROOT = os.path.dirname(os.path.abspath(__file__))
# 数据源根目录（其下包含 *年经营简报）
SRC_ROOTS = [
    os.path.join(ROOT, '经营日历'),
]
OUT = os.path.join(ROOT, 'dashboard', 'js', 'calendar_data.js')

QUERY_PAT = re.compile(r'查询日期[：:]\s*(\d{4}-\d{2}-\d{2})\D{0,4}(\d{4}-\d{2}-\d{2})')
TAG_PAT = re.compile(r'<[^>]+>')


def num(v):
    if v is None: return 0.0
    if isinstance(v, (int, float)): return float(v)
    s = str(v).replace('%', '').replace(',', '').strip()
    if s == '' or s == 'None': return 0.0
    try: return float(s)
    except: return 0.0


def parse_date_year(fname, year):
    """文件名 → YYYY-MM-DD。支持两种格式。"""
    # 格式1: 2025-01-01.xlsx
    m = re.search(r'(\d{4})-(\d{1,2})-(\d{1,2})', fname)
    if m:
        return f'{int(m.group(1)):04d}-{int(m.group(2)):02d}-{int(m.group(3)):02d}'
    # 格式2: 1月10日xlsx.xlsx （年份来自简报目录名）
    m = re.search(r'(\d+)\s*月\s*(\d+)\s*日', fname)
    if m:
        return f'{year:04d}-{int(m.group(1)):02d}-{int(m.group(2)):02d}'
    return None


def read_query_span(fpath, fallback):
    """解析首行「查询日期：A至B」→ (A, B, span天数)。识别失败按单日处理。"""
    txt = ''
    try:
        z = zipfile.ZipFile(fpath)
        for n in z.namelist():
            if 'sharedStrings' in n:
                txt = z.read(n).decode('utf-8', 'ignore'); break
        if not txt:
            for n in z.namelist():
                if n.startswith('xl/worksheets/'):
                    txt = z.read(n).decode('utf-8', 'ignore'); break
        z.close()
    except Exception:
        return (fallback, fallback, 1)
    m = QUERY_PAT.search(TAG_PAT.sub('', txt))
    if not m:
        return (fallback, fallback, 1)
    a, b = m.group(1), m.group(2)
    try:
        span = (date.fromisoformat(b) - date.fromisoformat(a)).days + 1
    except Exception:
        return (fallback, fallback, 1)
    if span < 1:
        return (fallback, fallback, 1)
    return (a, b, span)


import openpyxl
total_files = 0

# ============ 第一遍：逐文件读取门店级原始值 + 查询区间 ============
# file_raw[date][code]  = [available, occupied, revenue, overnightRooms, compRaw, overRaw]
file_raw = defaultdict(dict)
file_span = {}                       # date -> (start, end, span)
file_meta = defaultdict(dict)        # date -> {code: (zone, brand, name)}

# 扫描所有年份简报
brief_dirs = []
for src_root in SRC_ROOTS:
    if not os.path.isdir(src_root):
        continue
    for brief in sorted(glob.glob(os.path.join(src_root, '*年经营简报'))):
        ym = re.search(r'(\d{2})\s*年', os.path.basename(brief))
        year = 2000 + int(ym.group(1)) if ym else 2026
        brief_dirs.append((brief, year))

print('发现年份简报：')
for brief, year in brief_dirs:
    print('  ', year, '年 <-', brief)

for brief, year in brief_dirs:
    for fpath in sorted(glob.glob(os.path.join(brief, '**', '*.xlsx'), recursive=True)):
        fname = os.path.basename(fpath)
        if fname.startswith('~$'):
            continue
        d = parse_date_year(fname, year)
        if not d:
            continue
        total_files += 1
        try:
            wb = openpyxl.load_workbook(fpath, data_only=True)
            ws = wb['sheet1']
        except Exception as e:
            print('  ! 跳过无法读取的文件', fpath, e)
            continue
        rows = list(ws.iter_rows(values_only=True))
        wb.close()
        if len(rows) < 3:
            continue
        file_span[d] = read_query_span(fpath, d)
        cur_zone = None
        for row in rows[2:]:
            if not row:
                continue
            zone_raw = row[0]
            name = row[1]
            code = row[2]
            # 战区表头行 / 小计行：name 为空（战区名可能带“小计”后缀）
            if name is None and code is None:
                if zone_raw:
                    z = str(zone_raw).replace('小计', '').replace('合计', '').strip()
                    if z:
                        cur_zone = z
                continue
            if not code:  # 无效门店行
                continue
            code = str(code).strip()
            if '小计' in str(name):
                continue
            brand = str(row[3]).strip() if row[3] else ''
            zone = str(zone_raw).strip() if zone_raw else ''
            if zone and '小计' in zone:
                zone = zone.replace('小计', '')
            # 战区标题行：zone_raw 本身即战区名 → 更新 cur_zone
            if zone:
                cur_zone = zone
            if not zone:
                zone = cur_zone or ''
            a = num(row[9]); o = num(row[10]); r = num(row[11])
            comp = num(row[19]); over = num(row[20])
            file_raw[d][code] = [a, o, r, a * (over if over else 0), comp, over]
            file_meta[d][code] = (zone, brand, str(name).strip())

# ============ 第二遍：把「区间累计」还原为单日 ============
single = {}          # date -> {code: [a,o,r,ov,comp,over]}
range_fixed = []     # 已修正的日期
range_unfixable = []

all_dates = sorted(file_raw.keys())
# 先落单日可信数据
for d in all_dates:
    if file_span.get(d, (d, d, 1))[2] <= 1:
        single[d] = file_raw[d]

# 再按日期升序还原区间累计（前序天已就绪）
for d in all_dates:
    s, e, sp = file_span.get(d, (d, d, 1))
    if sp <= 1:
        continue
    prev_days = []
    cur = date.fromisoformat(s)
    endd = date.fromisoformat(e)
    while cur < endd:
        prev_days.append(cur.isoformat())
        cur += timedelta(days=1)
    missing = [p for p in prev_days if p not in single]
    if missing:
        range_unfixable.append((d, s, e, missing[:3]))
        single[d] = file_raw[d]
        continue
    out = {}
    for code, v in file_raw[d].items():
        sub = [v[0], v[1], v[2], v[3]]
        for p in prev_days:
            pv = single[p].get(code)
            if pv:
                sub[0] -= pv[0]; sub[1] -= pv[1]; sub[2] -= pv[2]; sub[3] -= pv[3]
        a2 = max(0.0, sub[0]); o2 = max(0.0, sub[1])
        r2 = max(0.0, sub[2]); ov2 = max(0.0, sub[3])
        # 比率列必须按还原后的房量重算（原始比率是区间口径，不可沿用）
        out[code] = [a2, o2, r2, ov2, (o2 / a2 if a2 else 0.0), (ov2 / a2 if a2 else 0.0)]
    single[d] = out
    range_fixed.append(d)

# ============ 第三遍：由单日数据构建各级序列 ============
group_acc = {}
brand_acc = defaultdict(dict)
zone_acc = defaultdict(dict)
store_acc = defaultdict(dict)
store_meta = {}
brands_seen = set()
zones_seen = set()

latest_date = max(single.keys()) if single else ''

for d in sorted(single.keys()):
    for code, v in single[d].items():
        a, o, r, ov, comp, over = v
        zone, brand, name = file_meta[d].get(code, ('', '', ''))
        # 集团
        g = group_acc.setdefault(d, [0, 0, 0, 0])
        g[0] += a; g[1] += o; g[2] += r; g[3] += ov
        # 品牌
        if brand:
            brands_seen.add(brand)
            gb = brand_acc[brand].setdefault(d, [0, 0, 0, 0])
            gb[0] += a; gb[1] += o; gb[2] += r; gb[3] += ov
        # 战区
        if zone:
            zones_seen.add(zone)
            gz = zone_acc[zone].setdefault(d, [0, 0, 0, 0])
            gz[0] += a; gz[1] += o; gz[2] += r; gz[3] += ov
        # 单店（比率：未修正日用原始列，修正日已在上一步重算）
        comp_v = comp if comp else (o / a if a else 0)
        store_acc[code][d] = {
            'available': a, 'occupied': o, 'revenue': r,
            'comprehensive': comp_v, 'overnight': over,
            'adr': (r / o if o else 0), 'revpar': (r / a if a else 0),
        }
        m = store_meta.get(code)
        if not m:
            store_meta[code] = {'code': code, 'name': name, 'brand': brand, 'zone': zone}
        else:
            if not m['brand'] and brand: m['brand'] = brand
            if not m['zone'] and zone: m['zone'] = zone
            if not m['name']: m['name'] = name

# 以最新日期那份 Excel 的 名称/战区/品牌 覆盖（区域以最新数据源匹配）
latest_map = file_meta.get(latest_date, {})
for code, m in store_meta.items():
    if code in latest_map:
        z, b, nm = latest_map[code]
        if z: m['zone'] = z
        if b: m['brand'] = b
        if nm: m['name'] = nm


def to_series(acc):
    arr = []
    for d in sorted(acc.keys()):
        a, o, r, ow = acc[d]
        arr.append({
            'date': d, 'dow': datetime.strptime(d, '%Y-%m-%d').weekday(),
            'comprehensive': (o / a if a else 0),
            'overnight': (ow / a if a else 0),
            'available': a, 'occupied': o, 'revenue': r,
            'adr': (r / o if o else 0), 'revpar': (r / a if a else 0),
        })
    return arr


days = to_series(group_acc)
brands = {b: to_series(acc) for b, acc in brand_acc.items()}
zones = {z: to_series(acc) for z, acc in zone_acc.items()}
stores = {c: [dict(date=d, dow=datetime.strptime(d, '%Y-%m-%d').weekday(), **v) for d, v in sorted(s.items())]
          for c, s in store_acc.items()}
storeList = [store_meta[c] for c in sorted(store_meta.keys())]

meta = {
    'generated': datetime.now().strftime('%Y-%m-%dT%H:%M:%S'),
    'dateStart': days[0]['date'] if days else '',
    'dateEnd': days[-1]['date'] if days else '',
    'nDays': len(days),
    'brands': sorted(brands_seen),
    'zones': sorted(zones_seen),
    'rangeFixed': range_fixed,
}

DATA = {
    'meta': meta,
    'days': days,
    'brands': brands,
    'zones': zones,
    'stores': stores,
    'storeList': storeList,
}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, 'w', encoding='utf8') as f:
    f.write('window.CALENDAR_DATA = ')
    json.dump(DATA, f, ensure_ascii=False)
    f.write(';\n')

# 年份分布统计
y22 = defaultdict(int)
for d in days:
    y22[d['date'][:4]] += 1
print('数据源年份简报:', [f'{y}年' for _, y in brief_dirs])
print('解析文件数:', total_files)
print('日期范围:', meta['dateStart'], '~', meta['dateEnd'], '共', meta['nDays'], '天')
print('各年天数:', dict(y22))
print('品牌数:', len(meta['brands']), meta['brands'])
print('战区数:', len(meta['zones']))
print('门店数(去重code):', len(storeList))
print('区域归属权威日期(latest):', latest_date)
if range_fixed:
    print(f'⚠️ 区间导出已修正 {len(range_fixed)} 天（区间累计→单日）: ' + ', '.join(range_fixed))
if range_unfixable:
    print(f'❌ 无法修正的区间文件 {len(range_unfixable)} 个（缺前序单日数据，已保留原值）:')
    for d, s, e, miss in range_unfixable:
        print(f'    {d}: 查询区间 {s}~{e}，缺 {miss}')
print('输出:', OUT, '(', round(os.path.getsize(OUT) / 1024 / 1024, 2), 'MB )')
