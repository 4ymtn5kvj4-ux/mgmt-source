# 管理费门店经营驾驶舱 —— 移交 IT 交付说明

> 文档用途：业务方（宝哥）将「管理费门店经营驾驶舱」整体移交给 IT 团队接手、部署、维护并打通数据自动化。
> 配套文档：《数据接口需求说明书.md》（看板所需数据字段/口径，供 IT 做系统对接）。
> 版本：2026-07-21

---

## 一、系统总览（架构）

```
┌─────────────────────────────────────────────────────────────┐
│  业务系统(PMS/财务/投流/会员)  ──→  源 Excel（人工/系统导出）     │
└─────────────────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────┐
│  数据服务层  import_tool/server.js (Node, 端口 8777)            │
│   • 一键刷新：按固定顺序编排 9 个 Python 脚本重跑管线           │
│   • 对外只读数据 API：/api/overview 等                          │
│   • 文件上传：/api/upload                                      │
│   • 健康检查：/api/health / /api/status                         │
└─────────────────────────────────────────────────────────────┘
                         │ 生成/维护
                         ▼
┌─────────────────────────────────────────────────────────────┐
│  数据文件  dashboard/js/data.js（脚本产出）                     │
│            dashboard/js/data_latest.js（前端实际加载，需同步）  │
└─────────────────────────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────┐
│  前端看板  dashboard/ (纯静态 HTML/JS/CSS + 本地 echarts)        │
│   启动：dashboard/serve.py (Python, 端口 8080, 含 /save)       │
└─────────────────────────────────────────────────────────────┘
```

**一句话**：前端是纯静态页面；数据由 Python 脚本从 Excel 生成 `data.js`；Node 服务 `server.js` 负责编排刷新脚本并对外提供数据 API。

---

## 二、技术栈与依赖

| 组件 | 技术 | 依赖 | 备注 |
|---|---|---|---|
| 前端看板 | HTML / CSS / 原生 JS / ECharts 5 | 无构建、无 npm；图表库本地 `libs/echarts.min.js` | 纯静态，浏览器直接打开即可 |
| 数据管线 | Python 3.13.12（受管） | `openpyxl`（其余脚本）| 标准库 + openpyxl |
| 管理费解析 | Python venv（含 `pandas` + `numpy`）| `build_data.py` 专用 | 路径见第四节 |
| 数据服务 | Node.js 22.22.2 | 仅 Node 原生模块 + 本地 `agg.js`；**无需 npm install** | `server.js` |

> 当前本机 Python/Node 均为「受管运行时」路径（见第四节硬编码清单），移交时 IT 需改为目标服务器实际路径或环境变量。

---

## 三、目录结构（交付内容）

```
管理费门店/
├── dashboard/                    ← 前端看板（核心交付，必给）
│   ├── index.html                ← 入口页（引用 data_latest.js）
│   ├── css/style.css
│   ├── js/
│   │   ├── data.js               ← 管线脚本生成的数据（主数据）
│   │   ├── data_latest.js        ← ⚠ 前端实际加载的数据（= data.js 的同步副本）
│   │   ├── data_guest2025_before.js, data_latest.js（历史/备份，可留可删）
│   │   ├── activity.js           ← 营销活动数据（build_activity.py 生成）
│   │   ├── app.js / charts.js / util.js / guestsrc.js / guestadhoc.js / activitypage.js / datamgr.js ← 前端逻辑
│   │   └── _backups/             ← data.js 自动备份（保留最近5份）
│   ├── libs/echarts.min.js, xlsx.full.min.js   ← 本地依赖库（必给，保证离线）
│   └── serve.py                  ← 本地服务（含 /save 接口）
├── import_tool/                  ← 数据服务层（必给，做自动化/API 用）
│   ├── server.js                 ← Node 数据服务（编排+API）
│   ├── agg.js                    ← API 聚合逻辑
│   ├── public/                   ← 数据控制台前端（index.html/app.js/console.html）
│   ├── start.bat                 ← 双击启动（硬编码 node 路径，需改）
│   └── gen_mock.py               ← 测试用 mock 数据生成（仅测试，可删）
├── build_*.py (9个)              ← 数据管线脚本（必给，数据自动化的核心逻辑）
│   build_data.py / build_fee_progress.py / build_ops.py / merge_touliu.py
│   build_fee_detail.py / build_2025.py / build_activity.py
│   build_guest_source.py / build_guest_2025.py
├── 源数据目录（Excel，当前样本，交给 IT 对齐字段用）
│   管理费达成数据.xlsx / 管理费进度/ / 门店管理费明细表.xlsx
│   2026每月复盘（新战区）/ / 月度经营/ / 营销活动/ / 客源结构/ / 月度经营/25年经营/
└── 文档/
    数据接口需求说明书.md（上一轮产出）
    看板移交IT交付说明.md（本文档）
```

---

## 四、⚠ 移交必须处理的「硬编码路径」（最关键！）

当前代码里写死了宝哥本机路径，**IT 接手第一件事就是改掉**，否则在服务器上跑不起来。

| 文件 | 位置 | 当前硬编码值 | 应交由 IT 改为 |
|---|---|---|---|
| `import_tool/server.js` | 第 10 行 `ROOT` | `C:/Users/宝哥/Desktop/管理费门店` | 目标服务器实际项目根目录（建议改相对路径或读环境变量）|
| `import_tool/server.js` | 第 17 行 `PY_VENV` | `C:/Users/宝哥/.workbuddy/binaries/python/envs/default/Scripts/python.exe` | 服务器上含 pandas/numpy 的 Python 解释器路径 |
| `import_tool/server.js` | 第 18 行 `PY_MGMT` | `C:/Users/宝哥/.workbuddy/binaries/python/versions/3.13.12/python.exe` | 服务器上含 openpyxl 的 Python 解释器路径 |
| `import_tool/server.js` | 第 14 行 `PORT` | `8777` | 按服务器端口规划调整 |
| `import_tool/start.bat` | 第 2 行 | `C:/Users/宝哥/.workbuddy/binaries/node/versions/22.22.2/node.exe` | 服务器 Node 路径，或直接用 `node server.js` |
| `dashboard/serve.py` | 第 29 行 `PORT_CANDIDATES` | `8080/8081/...` | 按部署规划调整（前端静态服务）|

> 建议：将这些路径抽取为「配置文件 / 环境变量」，避免再次硬编码。前端 `index.html` 引用的 `js/data_latest.js` 与管线产出的 `js/data.js` 需保持一致（刷新后同步复制，或把 `index.html` 引用改回 `data.js`）。

---

## 五、运行方式

### 1. 前端看板（本地 / 静态部署）
```bash
cd dashboard
python serve.py          # 标准库，无需额外安装；浏览器开 http://localhost:8080
# 或用任意静态服务器托管 dashboard/ 目录（注意：python -m http.server 无 /save 接口）
```
> 部署到公司环境：将 `dashboard/` 整体放到 Nginx / 静态托管 / 内网服务器即可，无需后端。

### 2. 数据服务 + 一键刷新（Node）
```bash
cd import_tool
node server.js           # 或双击 start.bat（需先改路径）
# 控制台：http://localhost:8777/console.html
# 一键刷新：POST http://localhost:8777/api/refresh
```
刷新会按**固定顺序**重跑 9 个 Python 脚本（见第六节），最终更新 `data.js`。

---

## 六、数据刷新顺序（已内置在 server.js，勿乱序）

```
build_data.py          → 解析管理费达成数据（含新增月份，会重置整份 data.js）
build_fee_progress.py  → 注入管理费收取进度（创建月度记录）
build_ops.py           → 合并实际经营（PMS 经营简报）
merge_touliu.py        → 合并真实投流复盘
build_fee_detail.py    → 重建门店管理费明细（保底目标）【须放最后】
build_guest_source.py  → 重建客源结构（当年）
build_guest_2025.py    → 重建客源结构（2025）
build_2025.py          → 导入 2025 全年历史【必须最后，否则被 build_data 清空】
build_activity.py      → 重建营销活动参与数据
```
> ⚠ `build_2025.py` 必须在 `build_data.py` 之后；`build_fee_detail.py` 须在费用写入步骤最后。漏跑任一会导致数据残缺。手动跑时也务必遵循此序（手动用 `python xxx.py`，注意 build_data 需 venv 解释器）。

---

## 七、对外数据 API（server.js 已暴露，IT 可直接对接）

| 方法 | 端点 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/status` | 服务/数据状态 |
| POST | `/api/refresh` 或 `/api/run` | 一键全量刷新（按序跑管线）|
| POST | `/api/upload` | 上传源 Excel 触发处理 |
| GET | `/api/<endpoint>?...` | 只读聚合数据，如 `/api/overview?y=2026&m1=1&m2=6`（概览/同比/分战区/分品牌/单店/投流/客源，详见 `agg.js`）|

> 若 IT 要做「看板实时取数」或「其他系统消费看板数据」，可在这些端点基础上扩展；当前前端仍读本地 `data.js`，API 为独立ReadOnly层。

---

## 八、给 IT 的文件打包清单（交付压缩包内容）

1. `dashboard/` 整个目录（前端 + 数据 + libs + serve.py）
2. `import_tool/` 整个目录（数据服务 + 控制台）
3. 9 个 `build_*.py` 脚本（根目录）
4. 当前各源 Excel 样本（供 IT 对齐字段，详见《数据接口需求说明书》）
5. 两份文档：`数据接口需求说明书.md` + 本文档
6. （可选）`data.js` 当前最新版作为初始化数据，避免 IT 首次跑管线缺源文件

---

## 九、关键业务规则与坑（IT 维护必读）

1. **唯一主键**：`酒店代码` 全集团唯一、跨系统一致。美宿系统 `MS-/HYMS-` 编码差异需映射统一。
2. **投流强规则**：`OTA`=携程+美团+飞猪+同程+去哪儿的汇总（不单列防翻倍）；**抖音永久剔除**不计入；2026 新店预算不计入完成率分母。
3. **空值勿填 0**：无数据填 `null/空`，0 会被当真实零值污染完成率/ROI。
4. **数据文件同步**：`index.html` 加载 `data_latest.js`，管线写 `data.js`，刷新后需同步。
5. **客源数据浅拷贝坑**：`guestsrc.js` 合并时需深拷贝渠道对象，否则多选/渲染会让原始数据被反复累加爆炸（如遇"数据越交互越大、刷新才好"，查此处）。
6. **金额单位**：人民币「元」；月份为整数 `yyyymm`。

---

## 十、落地建议（给业务方 / IT 对齐）

- **短期**：IT 先按第四节改掉硬编码路径 → 在测试服务器跑通 `node server.js` + `/api/refresh` → 前端 `dashboard/` 静态部署。即可接管现有看板。
- **中期**：IT 按《数据接口需求说明书》将「人工导出 Excel」替换为「系统直连/定时导出」，再把 `server.js` 的刷新改为定时任务（cron/调度），实现全自动。
- **长期**：扩展 `/api/*` 对外能力，或前端改为直接消费 API，去掉本地 `data.js` 中间文件。

---
*附：本文与《数据接口需求说明书.md》为一套交付物，分别回答「项目怎么跑/怎么移交」与「数据字段/口径怎么对接」两个问题。*
