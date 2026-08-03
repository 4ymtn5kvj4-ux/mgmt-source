# -*- coding: utf-8 -*-
"""从每日明细聚合客源结构（修复月度汇总文件不全导致的总间夜缺失）。

源：客源结构/客源结构表/YYYY-MM-DD.xlsx（每日，含全部 zone，完整）
出：写入 dashboard/js/data.js 的 meta.guestSource.byMonth[ym].hotels
    - 完全复用 build_guest_source 的酒店对象结构，仅数据源改为每日明细聚合
    - 按 zone 剔除第六战区（data口径不含第六战区）

每日文件结构（已核对 2026-07）：
  row1: 标题；row2: 表头[战区,酒店名称,酒店代码,...,渠道名@col6步长7]；
  row3: 子表头[出租间夜,过夜间夜,综合房费收入,综合间夜占比,收入占比,渠道贡献值,过夜渠道贡献值]
  row4+: 数据行；含『战区小计』等小计行(酒店代码为空或名称含『小计』)需跳过。
每个渠道组起始列 c(1-idx)：出租间夜=c-1, 过夜间夜=c, 综合房费收入=c+1, 综合间夜占比=c+2,
  收入占比=c+3, 渠道贡献值=c+4, 过夜渠道贡献值=c+5。
"""
import openpyxl, io, zipfile, re, glob, os, json
from collections import defaultdict

BASE = os.path.dirname(os.path.abspath(__file__))
DASH = os.path.join(BASE, 'dashboard', 'js', 'data.js')
SRC_DIR = os.path.join(BASE, '客源结构', '客源结构表')
EXCLUDE_ZONE = '第六战区'

# 复用 build_guest_source 的辅助（品牌/省份解析等）
import build_guest_source as bg


def load_xlsx(fp):
    raw = open(fp, 'rb').read()
    z = zipfile.ZipFile(io.BytesIO(raw)); names = z.namelist()
    sheet = [n for n in names if n.startswith('xl/worksheets/') and n.endswith('.xml')][0]
    xml = z.read(sheet).decode('utf-8', 'ignore')
    xml2 = re.sub(r'<dimension ref="[^"]*"/>', '<dimension ref="A1:ZZ1000"/>', xml)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zo:
        for it in names:
            zo.writestr(it, xml2.encode() if it == sheet else z.read(it))
    return openpyxl.load_workbook(io.BytesIO(buf.getvalue()), data_only=True, read_only=True)


def num(v):
    if v is None:
        return 0.0
    if isinstance(v, str):
        s = v.strip().replace(',', '')
        if s in ('', '#N/A', '—', '-'):
            return 0.0
        try:
            return float(s)
        except Exception:
            return 0.0
    try:
        return float(v)
    except Exception:
        return 0.0


def load_zone_map():
    """从 calendar_data.js 的 storeList 取 code->zone，作为第六战区判定的权威来源。"""
    with open(os.path.join(BASE, 'dashboard', 'js', 'calendar_data.js'), 'r', encoding='utf-8') as f:
        t = f.read()
    cal = json.loads(t[t.find('{'):t.rfind('}') + 1])
    return {s.get('code'): s.get('zone') for s in cal.get('storeList', [])}


def aggregate_month(ym, zone_map):
    """聚合某月全部每日文件，返回 hotels 列表（已剔除第六战区）。"""
    y, m = int(ym[:4]), int(ym[4:])
    files = sorted(glob.glob(os.path.join(SRC_DIR, f'{y}-{m:02d}-*.xlsx')))
    if not files:
        print(f'  [跳过] 无每日文件: {ym}')
        return None
    # (code) -> 聚合
    agg = defaultdict(lambda: {
        'name': '', 'region': '', 'channels': defaultdict(lambda: [0.0, 0.0, 0.0, 0.0]),  # occ,over,rev,contr
    })
    for fp in files:
        wb = load_xlsx(fp); ws = wb['sheet1']
        hr = [r for r in ws.iter_rows(min_row=1, max_row=3, values_only=True)]
        row2 = hr[1]
        # 渠道列：col6(1-idx) 起，步长7
        chans = []  # (col0idx, name)
        c = 6
        while c <= len(row2):
            nm = row2[c - 1] if c - 1 < len(row2) else None
            if nm is None:
                break
            nm = str(nm).strip()
            if not nm:
                break
            if nm == '酒店小计':
                c += 7
                continue
            chans.append((c - 1, nm))
            c += 7
        for r in ws.iter_rows(min_row=4, values_only=True):
            if not r:
                continue
            code = r[2] if len(r) > 2 else None
            name = r[1] if len(r) > 1 else None
            if not (code and str(code).strip()):
                continue
            code = str(code).strip()
            name = str(name or '')
            if '小计' in name:
                continue
            # 按 code 查 zone（权威），剔除第六战区
            if zone_map.get(code) == EXCLUDE_ZONE:
                continue
            a = agg[code]
            a['name'] = name
            a['region'] = zone_map.get(code) or ''
            for col, chnm in chans:
                occ = num(r[col] if col < len(r) else None)
                over = num(r[col + 1] if col + 1 < len(r) else None)
                rev = num(r[col + 2] if col + 2 < len(r) else None)
                contr = num(r[col + 4] if col + 4 < len(r) else None)
                if occ == 0 and rev == 0 and contr == 0:
                    continue
                ch = a['channels'][chnm]
                ch[0] += occ; ch[1] += over; ch[2] += rev; ch[3] += contr
        wb.close()

    # 转成酒店对象（复用 build_guest_source 结构）
    brands = bg.brand_by_code(bg.load_data())
    hotels = []
    for code, a in agg.items():
        gran = {}
        totOcc = 0.0; totOver = 0.0; totRev = 0.0; totalContr = 0.0
        for chnm, ch in a['channels'].items():
            if ch[0] == 0 and ch[2] == 0:
                continue
            gran[chnm] = {
                'occ': ch[0], 'rev': ch[2],
                'share': 0, 'contr': round(ch[3], 4),
            }
            totOcc += ch[0]; totOver += ch[1]; totRev += ch[2]; totalContr += ch[3]
        if not gran:
            continue
        # 重算 share = 渠道间夜占比
        for chnm, g in gran.items():
            g['share'] = (g['occ'] / totOcc) if totOcc else 0
        avail = (totOcc / totalContr) if totalContr else 0
        city, province = bg.parse_city(a['name'])
        hotels.append({
            'code': code, 'name': a['name'], 'region': a['region'],
            'brand': brands.get(code) or '',
            'province': province, 'city': city,
            'avail': round(avail, 6),
            'occ': round(totOcc, 2), 'rev': round(totOver, 2),
            'contr': round(totalContr, 4), 'share': 1,
            'gran': gran,
        })
    return hotels


def main():
    import sys
    targets = sys.argv[1:] or ['202607', '202507']
    zone_map = load_zone_map()
    D = bg.load_data()
    byMonth = D['meta'].setdefault('guestSource', {}).setdefault('byMonth', {})
    for ym in targets:
        hotels = aggregate_month(ym, zone_map)
        if hotels is None:
            continue
        tot = sum(h['occ'] for h in hotels)
        byMonth[ym] = {'label': f'{ym[:4]}年{int(ym[4:])}月', 'hotels': hotels}
        print(f'  {ym}: 门店 {len(hotels)}  总间夜(不含第六战区) {int(tot)}')
    out = 'window.DASHBOARD_DATA = ' + json.dumps(D, ensure_ascii=False) + ';\n'
    with open(DASH, 'w', encoding='utf-8') as f:
        f.write(out)
    print('已写入', DASH)


if __name__ == '__main__':
    main()
