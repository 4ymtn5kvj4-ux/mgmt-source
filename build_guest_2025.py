# -*- coding: utf-8 -*-
"""
导入 2025 年 1-12 月客源渠道数据 → data.js 的 meta.guestSource.byMonth
用法: python build_guest_2025.py
依赖: openpyxl (无需 venv)
"""
import openpyxl, json, os, re, sys, copy
import glob as _glob
import calendar as _calendar

DATA_JS = 'dashboard/js/data.js'
SRC_DIR = '客源结构/2025年客源渠道'
DAILY_DIR = '客源结构/客源结构表'

def fnum(v):
    """安全转数字"""
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip().replace(',', '').replace('¥', '')
        if s in ('', '-', 'None', 'nan', '#N/A', '—'):
            return None
        try:
            return float(s)
        except:
            return None
    try:
        f = float(v)
        return None if f != f else f  # 排除 NaN
    except:
        return None

def parse_city(name):
    """从酒店名称提取城市/省份（简化版）"""
    if not name or not isinstance(name, str):
        return '', ''
    # 括号内城市
    m = re.search(r'[（(](.+?)[）)]', name)
    city = m.group(1) if m else ''
    province = ''  # 暂不提取省份
    return city, province

def parse_one_file(filepath, month, hotels_by_code, hotels_by_name):
    """解析一个月份的客源 Excel，返回 records 列表"""
    wb = openpyxl.load_workbook(filepath, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    
    if len(rows) < 4:
        print(f'  WARNING: {os.path.basename(filepath)} 行数不足({len(rows)}行)，跳过')
        return []
    
    row2 = [str(c).strip() if c is not None else '' for c in (rows[1] or [])]
    
    # 找渠道列：row2 是 0-indexed 列表，第6列(携程)的 index=5
    # JS 代码: for(c=6; c<=row2.length; c+=7) { nm=row2[c-1] }
    # 每个渠道占 7 列（出租间夜/过夜间夜/房费/间夜占比/收入占比/贡献值/过夜贡献值）
    # 所以 Python 中从 ci=5 开始，每次 +7
    gran_cols = []
    xiaoji_col = -1  # 0-indexed position of 小计出租间夜
    ci = 5
    while ci < len(row2):
        nm = row2[ci]
        if nm is None or str(nm).strip() == '':
            break
        s = str(nm).strip()
        if s == '酒店小计':
            xiaoji_col = ci
            break
        gran_cols.append({'name': s, 'col': ci})  # 0-indexed
        ci += 7
    
    if not gran_cols:
        print(f'  WARNING: 未识别到渠道列 ({os.path.basename(filepath)})')
        return []
    
    records = []
    no_brand_codes = []
    
    for ri in range(3, len(rows)):  # 数据从第4行开始（index=3）
        row = rows[ri]
        if not row or len(row) < 3:
            continue
        
        code = str(row[2]).strip() if row[2] is not None else ''
        if not code:
            continue
        
        name = str(row[1]) if row[1] is not None else ''
        
        # 匹配酒店
        master = hotels_by_code.get(code)
        brand = master.get('brand', '') if master else ''
        region = master.get('region', '') if master else ''
        
        if not brand and code not in no_brand_codes:
            no_brand_codes.append(code)
        
        if not region and row[0] is not None:
            region = str(row[0]).strip()
        
        city, province = parse_city(name)
        
        # 解析每个渠道的指标（0-indexed）
        # 每个渠道占 7 列：出租间夜(0)/过夜间夜(1,跳过)/房费(2)/间夜占比(3)/收入占比(4,跳过)/贡献值(5)/过夜贡献值(6)
        gran = {}
        total_contr = 0
        for gc in gran_cols:
            col = gc['col']  # 0-indexed
            occ_val = fnum(row[col]) if col < len(row) else None              # [0] 出租间夜
            # col+1 = 过夜间夜（跳过，不参与聚合）
            rev_val = fnum(row[col + 2]) if col + 2 < len(row) else None     # [2] 综合房费收入
            share_val = fnum(row[col + 3]) if col + 3 < len(row) else None    # [3] 综合间夜占比
            # col+4 = 收入占比（跳过）
            contr_val = fnum(row[col + 5]) if col + 5 < len(row) else None    # [5] 渠道贡献值
            
            if (occ_val is not None and occ_val != 0) or (rev_val is not None and rev_val != 0):
                gran[gc['name']] = {
                    'occ': occ_val or 0,
                    'rev': rev_val or 0,
                    'share': share_val or 0,
                    'contr': contr_val or 0,
                }
                total_contr += (contr_val or 0)
        
        # 酒店小计（总出租间夜、总房费收入）— 0-indexed
        tot_occ = fnum(row[xiaoji_col]) if xiaoji_col >= 0 and xiaoji_col < len(row) else 0
        tot_rev = fnum(row[xiaoji_col + 1]) if xiaoji_col >= 0 and xiaoji_col + 1 < len(row) else 0
        avail = (tot_occ / total_contr) if (total_contr > 0 and tot_occ > 0) else 0
        
        if len(gran) == 0:
            continue
        
        records.append({
            'code': code,
            'name': name,
            'region': region,
            'brand': brand,
            'province': province,
            'city': city,
            'avail': round(avail, 6),
            'occ': round(tot_occ, 2),
            'rev': round(tot_rev, 2),
            'contr': round(total_contr, 6),
            'share': 1.0,
            'gran': gran,
        })
    
    return records


def main():
    # 读现有 data.js
    with open(DATA_JS, 'r', encoding='utf-8') as f:
        txt = f.read()
    
    js_start = txt.index('=') + 1
    js_body = txt[js_start:].strip()
    if js_body.endswith(';'):
        js_body = js_body[:-1]
    D = json.loads(js_body)
    
    # 建立酒店代码→信息映射（用于匹配品牌/区域）
    hotels_by_code = {}
    hotels_by_name = {}
    for h in D.get('hotels', []):
        hotels_by_code[h['id']] = {'brand': h.get('brand', ''), 'region': h.get('region', '')}
        hotels_by_name[h.get('name', '')] = h['id']
    
    print(f'已加载 data.js: {len(D["hotels"])} 家酒店')
    
    # 确保 guestSource 存在
    D.setdefault('meta', {}).setdefault('guestSource', {}).setdefault('byMonth', {})
    byMonth = D['meta']['guestSource']['byMonth']
    
    # 导入 12 个月
    imported = 0
    skipped = 0
    for month in range(1, 13):
        ym = 202500 + month
        fname = f'{month}月xlsx.xlsx'
        fpath = os.path.join(SRC_DIR, fname)
        
        if not os.path.exists(fpath):
            print(f'MISSING: {fname}，跳过')
            skipped += 1
            continue
        
        # 守卫：每日明细（客源结构表）是权威源，月度汇总存在残缺。
        # 若该月每日文件近乎齐全（build_guest_source 已按每日明细写入），此处不得覆盖。
        exp_days = _calendar.monthrange(2025, month)[1]
        daily_n = len([f for f in _glob.glob(os.path.join(DAILY_DIR, f'2025-{month:02d}-*.xlsx'))
                       if not os.path.basename(f).startswith('~$')])
        if daily_n >= exp_days - 1:
            print(f'SKIP: 2025年{month}月 已由每日明细聚合({daily_n}/{exp_days}天)，不用月度汇总覆盖')
            skipped += 1
            continue
        
        records = parse_one_file(fpath, month, hotels_by_code, hotels_by_name)
        
        # 统计
        total_occ = sum(r['occ'] for r in records)
        total_rev = sum(r['rev'] for r in records)
        
        byMonth[str(ym)] = {
            'label': f'2025年{month}月',
            'hotels': records,
        }
        print(f'✓ 2025年{month}月: {len(records)} 家店, 总间夜={total_occ:,.0f}, 总房费=¥{total_rev:,.0f}')
        imported += 1
    
    # 写回 data.js
    output = 'window.DASHBOARD_DATA=' + json.dumps(D, ensure_ascii=False, separators=(',', ':')) + ';'
    
    # 备份
    bak_path = DATA_JS.replace('.js', f'_guest2025_before.js')
    with open(bak_path, 'w', encoding='utf-8') as f:
        f.write(txt)
    
    with open(DATA_JS, 'w', encoding='utf-8') as f:
        f.write(output)
    
    print(f'\n=== 完成 ===')
    print(f'导入: {imported}/12 个月, 跳过: {skipped}')
    print(f'byMonth 现有 keys: {sorted(byMonth.keys())}')
    print(f'备份: {bak_path}')


if __name__ == '__main__':
    main()
