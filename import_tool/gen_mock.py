# 生成测试用的模拟7月数据（仅用于端到端验证导入流程，非真实数据）
import openpyxl, random
random.seed(7)

# ---------- 1) 模拟管理费Excel（含7月列） ----------
wb = openpyxl.Workbook()
ws = wb.active
ws.title = "管理费达成数据"
# 表头第0行：组标签（综合管理费月度目标 / 达成 / 收入 / OCC / ADR）
h0 = [""]*43
for i in range(11): h0[i] = ""  # 前11列第0行留空
h0[11]="综合管理费月度目标"; h0[17]="综合管理费月度达成"; h0[23]="管理费上半年收取月份数"
h0[24]="总收入"; h0[30]="OCC"; h0[36]="ADR"
# 表头第1行：列名(序号..达成率) + 每个指标组 202601..202607
# build_data.py 用第1行作为 data.columns 取列名，所以列名必须放在第1行
months = [202601,202602,202603,202604,202605,202606,202607]
h1 = [""]*43
colnames = ["序号","酒店名称","酒店代码","品牌","区域","开业日期","经营年份","房量","综合管理费目标","综合管理费达成","达成率"]
for i in range(11): h1[i] = colnames[i]
for k,m in enumerate(months):
    h1[11+k]=m; h1[17+k]=m; h1[24+k]=m; h1[30+k]=m; h1[36+k]=m
for r in (h0,h1): ws.append(r)

brands = ["欢漫","欢致","悦致","希顾"]
regions = ["欢漫一区","欢致区","悦致区"]
for i in range(1, 21):
    code = "H%03d" % i
    row = [i, "测试酒店%d" % i, code, random.choice(brands), random.choice(regions),
           "2024-03-15", 2024, 120,
           random.randint(80000,200000), random.randint(70000,190000), 0.95, 6]
    # 各月：目标/达成/收入/OCC/ADR
    for k in range(7):
        tgt = random.randint(10000,30000); act = int(tgt*random.uniform(0.85,1.05))
        rev = random.randint(300000,800000); occ = round(random.uniform(0.6,0.9),3); adr = random.randint(280,420)
        row += [tgt, act, rev, occ, adr]
    ws.append(row)
wb.save("import_tool/_mock_manage.xlsx")
print("生成 _mock_manage.xlsx (7个月)")

# ---------- 2) 模拟7月投流复盘（layout A: 两行表头） ----------
wb2 = openpyxl.Workbook()
ws2 = wb2.active
ws2.title = "单店"
# 行0: 组标签（carry fwd）
g0 = [""]*20
g0[0]=""; g0[1]="酒店代码"
# 携程 block: 预算/消耗/产出 ; 美团 block: ...
chans = ["携程","美团","飞猪","同程","去哪儿"]
cols = ["预算","消耗","产出"]
g0[1]="酒店代码"
pos=2
blocks=[]
for ch in chans:
    for f in cols:
        g0[pos]=ch+("预算" if f=="预算" else ("消耗" if f=="消耗" else "产出"))
        blocks.append((ch,f)); pos+=1
# 行1: 平台名
g1=[""]*20
g1[1]="酒店代码"
pos=2
for ch,f in blocks:
    g1[pos]=ch; pos+=1
ws2.append(g0); ws2.append(g1)
for i in range(1,21):
    code = "H%03d" % i
    r=[i, code]
    for ch,f in blocks:
        if f=="预算": r.append(random.randint(20000,60000))
        elif f=="消耗": r.append(random.randint(18000,55000))
        else: r.append(random.randint(200000,600000))
    ws2.append(r)
wb2.save("import_tool/_mock_7yue.xlsx")
print("生成 _mock_7yue.xlsx (7月投流, layout A)")
