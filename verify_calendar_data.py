import json, subprocess, sys, os
from pathlib import Path
from openpyxl import load_workbook
from datetime import datetime

BASE = Path('C:/Users/宝哥/Desktop/管理费门店')
DASH = BASE / 'dashboard/js/calendar_data.js'

# 1) 用 node 把 dashboard group days 抽成 JSON
print('Extracting dashboard days...')
node = 'C:/Users/宝哥/.workbuddy/binaries/node/versions/22.22.2/node.exe'
js = f"global.window=global; require('{DASH.as_posix()}'); const fs=require('fs'); fs.writeFileSync('{BASE.as_posix()}/cal_days.json', JSON.stringify(global.CALENDAR_DATA.days));"
subprocess.run([node, '-e', js], check=True, timeout=120)

days = json.loads((BASE / 'cal_days.json').read_text(encoding='utf-8'))
day_map = {d['date']: d for d in days}

def num(x):
    if x is None: return 0
    if isinstance(x, (int, float)): return x
    s = str(x).strip().replace(',', '').replace('，', '').replace('%', '')
    if not s: return 0
    try: return float(s)
    except: return 0

def excel_for_date(date_str):
    dt = datetime.strptime(date_str, '%Y-%m-%d')
    y, m, day = dt.year, dt.month, dt.day
    if y == 2026:
        p = BASE / f'经营日历/26年经营简报/{m}月/{m}月{day}日xlsx.xlsx'
    elif y == 2025:
        p = BASE / f'经营日历/25年经营简报/{date_str}.xlsx'
    else:
        return None
    return p if p.exists() else None

# 2) 抽样：每月 1 日、15 日、最后一日；全年另加 10 个随机
print('Sampling dates...')
import calendar
sample = []
for y, m_count in [(2025, 12), (2026, 7)]:
    for m in range(1, m_count + 1):
        _, last = calendar.monthrange(y, m)
        for d in [1, min(15, last), last]:
            sample.append(f'{y}-{m:02d}-{d:02d}')

sample = sorted(set(sample))
print('Sample size:', len(sample))

mismatches = []
over100 = {'source': 0, 'dashboard_group': 0, 'sampled_dates': []}
missing_files = []

for date in sample:
    if date not in day_map:
        print('Missing in dashboard:', date)
        continue
    dash = day_map[date]
    p = excel_for_date(date)
    if not p:
        missing_files.append(date)
        continue
    wb = load_workbook(p, data_only=True)
    ws = wb.active
    a_total = o_total = r_total = 0
    source_over100_stores = 0
    n = 0
    for row in ws.iter_rows(min_row=2, values_only=True):
        if not row or not row[2]:
            continue
        a = num(row[9]); o = num(row[10]); r = num(row[11]); comp = num(row[19])
        if a:
            a_total += a; o_total += o; r_total += r; n += 1
            if comp > 1.0:
                source_over100_stores += 1
    agg_comp = o_total / a_total if a_total else 0
    diff = abs(agg_comp - dash['comprehensive'])
    if diff > 0.001:
        mismatches.append((date, p.name, agg_comp, dash['comprehensive'], diff, n))
    if dash['comprehensive'] > 1.0:
        over100['dashboard_group'] += 1
    if source_over100_stores:
        over100['source'] += source_over100_stores
        over100['sampled_dates'].append((date, source_over100_stores))

print('\n=== 数据核对结果 ===')
print('Dashboard days:', len(days))
print('Missing source Excel files:', len(missing_files), missing_files[:5])
print('Mismatches (diff > 0.1%):', len(mismatches))
for m in mismatches[:10]:
    print(f"  {m[0]} {m[1]}: source {m[2]:.4%} dashboard {m[3]:.4%} diff {m[4]:.4%} rows={m[5]}")

print('\n>100% occupancy:')
print('  Source stores with comp>100% (sampled dates):', over100['source'])
print('  Dashboard group days with comp>100% (sampled):', over100['dashboard_group'])
print('  Sampled dates containing >100% stores:', over100['sampled_dates'][:10])

# 3) 月度均值对照（集团）
print('\n=== 月度均值（集团）===')
from collections import defaultdict
by_month = defaultdict(list)
for d in days:
    by_month[d['date'][:7]].append(d['comprehensive'])
for ym in sorted(by_month):
    vals = by_month[ym]
    print(f"{ym}: avg={sum(vals)/len(vals):.2%} min={min(vals):.2%} max={max(vals):.2%} days={len(vals)}")

# 清理
os.remove(BASE / 'cal_days.json')
