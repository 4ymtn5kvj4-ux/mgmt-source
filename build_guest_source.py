# -*- coding: utf-8 -*-
"""客源结构重跑脚本（byMonth 模型，2026-07-11 重构）。

扫描 客源结构/{year}年客源渠道/*.xlsx（按文件名 'X月' 识别月份），
用与前端 app.js 中 dmGuestParseOne 完全一致的解析逻辑解析，注入
dashboard/js/data.js 的 meta.guestSource.byMonth[ym] = {label, hotels}。

解析规则（与前端 dmGuestParseOne 对齐）：
  表头 row2（1-idx 列6起，每7列一个渠道）：渠道名；'酒店小计' 列跳过但记录列号
  数据行（row4起）：code=列3, name=列2, region=列1(优先主数据)
  每个渠道组（起始列 c, 1-idx）：
    occ   = 列 c   (出租间夜)         <- 前端 row[c-1]
    rev   = 列 c+2 (综合房费收入)     <- 前端 row[c+1]
    share = 列 c+3 (综合间夜占比)     <- 前端 row[c+2]
    contr = 列 c+5 (渠道贡献值)       <- 前端 row[c+4]
  酒店小计（列 x，1-idx）：
    totOcc = 列 x   (出租间夜)        <- 前端 row[x-1]
    totRev = 列 x+1 (过夜间夜)        <- 前端 row[x]（与前端一致，保留原偏移）
  酒店 avail = totOcc / totalContr（totalContr = Σ 渠道贡献值），任一为0则0
  品牌取主数据 D.hotels[code].brand；region 优先主数据否则行首；
  城市/省份由名称解析（与前端 DM_GUEST_CITY_PROV 完全一致）。

策略：仅覆盖解析到的月份（同名 ym 更新），不删除 byMonth 中其它月份；保留 sel。
"""
import openpyxl, json, os, re, glob, io, zipfile

BASE = os.path.dirname(os.path.abspath(__file__))
DASH = os.path.join(BASE, 'dashboard', 'js', 'data.js')
SRC_ROOT = os.path.join(BASE, '客源结构')
YEARS = ['2026', '2025']

# 与前端 app.js DM_GUEST_CITY_PROV 完全一致
CITY_PROVINCE = {
    '长沙':'湖南','永州':'湖南','张家界':'湖南','株洲':'湖南','岳阳':'湖南','郴州':'湖南','娄底':'湖南','邵阳':'湖南','怀化':'湖南','衡阳':'湖南','常德':'湖南','吉首':'湖南','益阳':'湖南','浏阳':'湖南','汨罗':'湖南','宁乡':'湖南','新化':'湖南','衡东':'湖南','城步':'湖南','蓝山':'湖南','临湘':'湖南','湘阴':'湖南','平江':'湖南','茶陵':'湖南','零陵':'湖南','冷水滩':'湖南','华容':'湖南','道县':'湖南','汝城':'湖南','宜章':'湖南','芷江':'湖南','溆浦':'湖南','汉寿':'湖南','永顺':'湖南','安化':'湖南','衡山':'湖南','龙南':'江西','贵州':'贵州','湖南':'湖南','青岛':'山东','烟台':'山东','威海':'山东','日照':'山东','潍坊':'山东','即墨':'山东','龙口':'山东','南昌':'江西','景德镇':'江西','新余':'江西','抚州':'江西','上高':'江西','樟树':'江西','深圳':'广东','梅州':'广东','中山':'广东','广州':'广东','阳朔':'广西','桂林':'广西','武汉':'湖北','枣阳':'湖北','咸宁':'湖北','随州':'湖北','洛阳':'河南','南阳':'河南','开封':'河南','亳州':'安徽','黄山':'安徽','池州':'安徽','合肥':'安徽','大同':'山西','呼伦贝尔':'内蒙古','重庆':'重庆','万州':'重庆','遵义':'贵州','贵阳':'贵州','昆明':'云南','丽江':'云南','芒市':'云南','兰州':'甘肃','天津':'天津','宝鸡':'陕西','西宁':'青海','哈密':'新疆','沙雅':'新疆','海口':'海南','漳州':'福建','温州':'浙江','安吉':'浙江','沧州':'河北','鸡东':'黑龙江','广汉':'四川','苏州':'江苏','南京':'江苏','昌硕':'浙江','九州昌硕':'浙江'
}
_CITY_KEYS = sorted(CITY_PROVINCE.keys(), key=len, reverse=True)


def parse_city(name):
    if not name:
        return '', ''
    name = str(name)
    m = re.search(r'[（(]([^（）()]*)[）)]', name)
    inner = m.group(1) if m else name
    cm = re.match(r'[一-龥]+', inner) or re.match(r'[一-龥]+', name)
    if not cm:
        return '', ''
    txt = cm.group(0)
    for key in _CITY_KEYS:
        if txt.startswith(key):
            return key, CITY_PROVINCE[key]
    for key in _CITY_KEYS:
        if key[:2] == txt[:2] and len(key) >= 2:
            return key, CITY_PROVINCE[key]
    return '', ''


def num(v):
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        if s in ('', '#N/A', '#DIV/0!', '—', '-', 'None'):
            return None
        try:
            return float(s.replace(',', ''))
        except Exception:
            return None
    try:
        return float(v)
    except Exception:
        return None


def load_data():
    with open(DASH, 'r', encoding='utf-8') as f:
        text = f.read().strip()
    if text.startswith('window.DASHBOARD_DATA = '):
        text = text[len('window.DASHBOARD_DATA = '):]
    if text.endswith(';'):
        text = text[:-1]
    return json.loads(text)


def brand_by_code(D):
    return {h['id']: h.get('brand') for h in D.get('hotels', [])}


def region_by_code(D):
    return {h['id']: (h.get('region') or '') for h in D.get('hotels', [])}


def load_workbook_fixed(path):
    """读取 xlsx。部分文件 <dimension> 错误地写成 A1 会导致 read_only 只读到 A 列，
    这里在内存中把 dimension 修正为足够大的范围再加载。"""
    raw = open(path, 'rb').read()
    try:
        z = zipfile.ZipFile(io.BytesIO(raw))
        names = z.namelist()
        sheet = [n for n in names if n.startswith('xl/worksheets/') and n.endswith('.xml')]
        if sheet:
            xml = z.read(sheet[0]).decode('utf-8', 'ignore')
            xml2 = re.sub(r'<dimension ref="[^"]*"/>', '<dimension ref="A1:ZZ1000"/>', xml)
            if xml2 != xml:
                buf = io.BytesIO()
                with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zo:
                    for item in names:
                        data = xml2.encode('utf-8', 'ignore') if item == sheet[0] else z.read(item)
                        zo.writestr(item, data)
                raw = buf.getvalue()
    except Exception:
        pass
    return openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)


def month_from_name(bn):
    m = re.search(r'(\d{1,2})\s*月', bn)
    if m:
        v = int(m.group(1))
        if 1 <= v <= 12:
            return v
    return 0


def parse_file(path, brands, regions):
    """解析单个月文件，返回 (channels, hotels)。"""
    wb = load_workbook_fixed(path)
    ws = wb['sheet1']
    header_rows = []
    for row in wb['sheet1'].iter_rows(min_row=1, max_row=3, values_only=True):
        header_rows.append(row)
    row2 = header_rows[1] if len(header_rows) > 1 else (header_rows[0] if header_rows else [])

    # 渠道列表（col>=6 步长7），排除 酒店小计
    channels = []
    c = 6
    xiaojiCol = -1
    while c <= len(row2):
        nm = row2[c - 1] if c - 1 < len(row2) else None
        if nm is None:
            break
        nm = str(nm).strip()
        if not nm:
            break
        if nm == '酒店小计':
            xiaojiCol = c
            c += 7
            continue
        channels.append(nm)
        c += 7

    hotels = []
    for row in ws.iter_rows(min_row=4, values_only=True):
        if not row or len(row) < 3:
            continue
        code = row[2]
        if not code:
            continue
        code = str(code).strip()
        if not code:
            continue
        name = str(row[1] or '') if len(row) > 1 else ''
        brand = brands.get(code) or ''
        region = regions.get(code) or (str(row[0]).strip() if row[0] else '')
        city, province = parse_city(name)
        gran = {}
        totalContr = 0.0
        cc = 6
        while cc <= len(row2):
            nm = row2[cc - 1] if cc - 1 < len(row2) else None
            if nm is None:
                break
            nm = str(nm).strip()
            if not nm:
                break
            if nm == '酒店小计':
                cc += 7
                continue
            occ = num(row[cc - 1]) if cc - 1 < len(row) else None
            rev = num(row[cc + 1]) if cc + 1 < len(row) else None
            share = num(row[cc + 2]) if cc + 2 < len(row) else None
            contr = num(row[cc + 4]) if cc + 4 < len(row) else None
            if (occ is not None and occ != 0) or (rev is not None and rev != 0):
                gran[nm] = {
                    'occ': occ or 0,
                    'rev': rev or 0,
                    'share': share or 0,
                    'contr': contr or 0,
                }
                totalContr += (contr or 0)
            cc += 7
        totOcc = num(row[xiaojiCol - 1]) if xiaojiCol > 0 and xiaojiCol - 1 < len(row) else 0
        totRev = num(row[xiaojiCol]) if xiaojiCol > 0 and xiaojiCol < len(row) else 0
        avail = (totOcc / totalContr) if (totalContr and totOcc) else 0
        if not gran:
            continue
        hotels.append({
            'code': code, 'name': name, 'region': region, 'brand': brand,
            'province': province, 'city': city,
            'avail': round(avail, 6),
            'occ': totOcc or 0, 'rev': totRev or 0,
            'contr': round(totalContr, 4), 'share': 1,
            'gran': gran,
        })
    wb.close()
    return channels, hotels


def main():
    D = load_data()
    brands = brand_by_code(D)
    regions = region_by_code(D)
    byMonth = D['meta'].get('guestSource', {}).get('byMonth', {})
    found = []
    for year in YEARS:
        src_dir = os.path.join(SRC_ROOT, year + '年客源渠道')
        if not os.path.isdir(src_dir):
            print('[跳过] 目录不存在:', src_dir)
            continue
        files = [f for f in glob.glob(os.path.join(src_dir, '*.xlsx'))
                 if not os.path.basename(f).startswith('~$')]
        for fp in files:
            bn = os.path.basename(fp)
            mm = month_from_name(bn)
            if not mm:
                print('  [警告] 无法识别月份，跳过:', bn)
                continue
            try:
                ch, hotels = parse_file(fp, brands, regions)
            except Exception:
                import traceback
                traceback.print_exc()
                continue
            ym = int(year) * 100 + mm
            byMonth[str(ym)] = {'label': f'{year}年{mm}月', 'hotels': hotels}
            found.append((ym, len(hotels), len(ch)))
            print(f'  {year}年{mm}月 <- {bn} (渠道{len(ch)}，门店{len(hotels)})')

    GS = D['meta'].setdefault('guestSource', {})
    GS['byMonth'] = byMonth
    if 'sel' not in GS or not GS.get('sel'):
        yms = sorted(byMonth.keys())
        if yms:
            cur = yms[-1]
            yi = int(cur)
            prev = str(yi - 1) if str(yi - 1) in byMonth else (yms[-2] if len(yms) > 1 else cur)
            yoy = str(yi - 100) if str(yi - 100) in byMonth else cur
            GS['sel'] = {'cur': [cur], 'prev': [prev], 'yoy': [yoy]}

    out = 'window.DASHBOARD_DATA = ' + json.dumps(D, ensure_ascii=False) + ';\n'
    with open(DASH, 'w', encoding='utf-8') as f:
        f.write(out)

    print('\n=== 完成 ===')
    print('本次写入 ' + str(len(found)) + ' 个月份: ' + ', '.join(f'{y}({n}店)' for y, n, _ in found))
    print('byMonth 总月份数: ' + str(len(byMonth)))


if __name__ == '__main__':
    main()
