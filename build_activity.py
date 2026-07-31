# -*- coding: utf-8 -*-
"""活动参与分析数据生成脚本（2026-07-14）。

读取「营销活动/营销活动1-6月.xlsx」两个 sheet：
  - 单店合计        ：每家门店各活动类别的 总次数 / 参与次数 / 参与率
  - 参与活动门店清单：每家门店在 16 个具体活动上的 参与/未参与 明细

生成 dashboard/js/activity.js（window.ACTIVITY_DATA），供活动参与分析页使用。
参与率口径：参与率 = Σ参与次数 / Σ总次数（集团/战区/门店聚合时一致）。
"""
import openpyxl, os, json, datetime

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(BASE, '营销活动', '营销活动1-6月.xlsx')
OUT = os.path.join(BASE, 'dashboard', 'js', 'activity.js')

# 类别定义（key 与前端一致）
CATEGORIES = [
    {'key': 'group',  'name': '活动总参与', 'parent': None},
    {'key': 'ota',    'name': 'OTA活动',  'parent': None},
    {'key': 'ctrip',  'name': '携程',     'parent': 'ota'},
    {'key': 'meituan','name': '美团',     'parent': 'ota'},
    {'key': 'fliggy', 'name': '飞猪',     'parent': 'ota'},
    {'key': 'douyin', 'name': '抖音活动', 'parent': None},
    {'key': 'member', 'name': '会员活动', 'parent': None},
]

# 单店合计 sheet 列索引（0-based）：每个类别取 [总次数, 参与次数] 两列
# A=0名称 B=1代码 C=2战区 | 之后每组3列(总/参与/率)
SUM_COLS = {
    'group':  (3, 4),
    'ota':    (6, 7),
    'ctrip':  (9, 10),
    'meituan':(12, 13),
    'fliggy': (15, 16),
    'member': (18, 19),
    'douyin': (21, 22),
}

# 单个活动 → 所属类别 映射（用于门店明细分组）
ACT_CAT = {
    'OTA3-6月通兑': 'ota',
    '全渠道心动日': 'ota',
    '携程小红书双渠道': 'ctrip',
    '携程双机位直播': 'ctrip',
    '携程商旅排序活动': 'ctrip',
    '美团五一流量扶持活动': 'meituan',
    '美团心动日超团': 'meituan',
    '飞猪超级房券活动': 'fliggy',
    '会员春日错峰游': 'member',
    '会员出游特惠': 'member',
    '抖音达运1月': 'douyin',
    '抖音达运2月': 'douyin',
    '抖音达运3月': 'douyin',
    '抖音达运4月': 'douyin',
    '抖音达运5月': 'douyin',
    '抖音达运6月': 'douyin',
}


def conv(v):
    """单元格值转 JS 友好类型。"""
    if v is None:
        return 0
    if isinstance(v, float):
        if v.is_integer():
            return int(v)
        return round(v, 6)
    return v


def main():
    wb = openpyxl.load_workbook(SRC, data_only=True)

    # ---------- 单店合计 ----------
    ws = wb['单店合计']
    rows = list(ws.iter_rows(values_only=True))
    hdr = rows[0]
    stores = []
    for r in rows[1:]:
        if not r[1]:  # 无酒店代码跳过
            continue
        code = str(r[1]).strip()
        name = str(r[0]).strip() if r[0] else ''
        region = str(r[2]).strip() if r[2] else ''
        p = {}
        for cat, (tc, jc) in SUM_COLS.items():
            t = int(conv(r[tc]) or 0)
            j = int(conv(r[jc]) or 0)
            p[cat] = {'t': t, 'j': j}
        stores.append({'code': code, 'name': name, 'region': region, 'p': p})

    # ---------- 派生「活动总参与」= OTA + 会员 + 抖音（覆盖原 Excel 集团列） ----------
    for s in stores:
        p = s['p']
        total_t = (p.get('ota', {}).get('t', 0) +
                   p.get('member', {}).get('t', 0) +
                   p.get('douyin', {}).get('t', 0))
        total_j = (p.get('ota', {}).get('j', 0) +
                   p.get('member', {}).get('j', 0) +
                   p.get('douyin', {}).get('j', 0))
        p['group'] = {'t': total_t, 'j': total_j}

    # ---------- 参与活动门店清单 ----------
    ws2 = wb['参与活动门店清单']
    rows2 = list(ws2.iter_rows(values_only=True))
    hdr2 = [str(x).strip() if x else '' for x in rows2[0]]
    activity_names = hdr2[3:]  # D 列起
    detail = []
    for r in rows2[1:]:
        if not r[1]:
            continue
        code = str(r[1]).strip()
        name = str(r[0]).strip() if r[0] else ''
        region = str(r[2]).strip() if r[2] else ''
        acts = {}
        for i, an in enumerate(activity_names):
            val = r[3 + i]
            acts[an] = '参与' if val and str(val).strip() == '参与' else '未参与'
        detail.append({'code': code, 'name': name, 'region': region, 'acts': acts})

    # 战区去重保序
    regions = []
    for s in stores:
        if s['region'] and s['region'] not in regions:
            regions.append(s['region'])

    data = {
        'generated': datetime.date.today().isoformat(),
        'source': '营销活动1-6月.xlsx',
        'categories': CATEGORIES,
        'activityNames': activity_names,
        'actCat': ACT_CAT,
        'regions': regions,
        'stores': stores,
        'detail': detail,
    }

    js = '/* 自动生成，请勿手改。来源：营销活动/营销活动1-6月.xlsx | 生成于 %s */\n' % data['generated']
    js += 'window.ACTIVITY_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n'

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(js)

    # 控制台汇总
    print('门店数:', len(stores))
    print('明细数:', len(detail))
    print('战区:', regions)
    # 集团级参与率校验
    def agg(cat):
        t = sum(s['p'][cat]['t'] for s in stores)
        j = sum(s['p'][cat]['j'] for s in stores)
        return t, j, (j / t if t else 0)
    print('\n--- 集团级参与率校验 ---')
    for cat in ['group', 'ota', 'ctrip', 'meituan', 'fliggy', 'member', 'douyin']:
        t, j, rate = agg(cat)
        print('  %-8s 总=%d 参与=%d 参与率=%.2f%%' % (cat, t, j, rate * 100))
    print('\n已写入:', OUT)


if __name__ == '__main__':
    main()
