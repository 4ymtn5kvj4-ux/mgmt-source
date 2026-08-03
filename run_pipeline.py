#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
import_tool 管线统一 runner
================================
原因：Node.js 在 Windows 无控制台父进程下反复 execFile/spawn Python 子进程，
运行若干次后会进入坏状态，子进程返回 code=1 且无 stdout/stderr（疑似管道句柄泄漏）。
解决：Node 端只启动本 runner 一次，由本 runner 在同一 Python 进程内顺序执行
全部脚本（通过 runpy.run_path），避免 Node 反复创建子进程。

为避免 Node↔Python 之间的 stdout/stderr 管道句柄泄漏，本 runner 将所有输出
写到 ROOT/refresh.log（文件），Node 端以 stdio:'ignore' 启动本进程、不建立管道，
进程结束后读取 refresh.log 回传前端。

用法：python run_pipeline.py [ROOT]
  ROOT 默认取脚本所在目录（即管理费门店项目根目录）。
"""
import os
import sys
import io

ROOT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))
os.chdir(ROOT)

LOG_PATH = os.path.join(ROOT, "refresh.log")


class _FileLogger(io.TextIOBase):
    """把所有输出同时写到 refresh.log 与真正的 stdout（供手动调试）。"""
    def __init__(self, fp):
        self.fp = fp
    def write(self, s):
        try:
            self.fp.write(s)
            self.fp.flush()
        except Exception:
            pass
        try:
            sys.__stdout__.write(s)
            sys.__stdout__.flush()
        except Exception:
            pass
        return len(s)
    def flush(self):
        try: self.fp.flush()
        except Exception: pass


_logf = open(LOG_PATH, "w", encoding="utf-8")
sys.stdout = _FileLogger(_logf)
sys.stderr = _FileLogger(_logf)

# 必须在重定向 stdout 之后才 import runpy 并执行，确保脚本内的 print 也写文件
import runpy
import traceback


def log(msg):
    print(msg, flush=True)


# 顺序必须与 import_tool/server.js PIPELINE 一致
STEPS = [
    ("fetcher.py", False, "前置：采集层拉取最新接口数据"),
    ("build_data.py", True, "解析管理费达成数据（含新增月份）"),
    ("build_fee_progress.py", True, "注入管理费收取进度（创建月度记录）"),
    ("build_ops.py", True, "合并实际经营数据（PMS 经营简报）"),
    ("merge_touliu.py", True, "合并真实投流复盘数据"),
    ("build_fee_detail.py", True, "重建门店管理费明细（保底目标）"),
    # build_calendar 必须排在 build_guest_source 之前：它只写独立文件 calendar_data.js，
    # 而客源脚本要用其中最新的 code->zone 映射来剔除第六战区。
    ("build_calendar.py", True, "重建门店经营日历数据（calendar_data.js，来自经营日历 Excel）"),
    ("build_guest_source.py", True, "重建客源结构（每日明细聚合，byMonth）"),
    ("build_guest_2025.py", True, "重建客源结构（2025 byMonth，每日明细齐全时自动跳过）"),
    ("build_2025.py", True, "导入 2025 全年历史数据（必须最后，恢复同比）"),
    ("build_activity.py", True, "重建营销活动参与数据"),
    ("sync_deploy.py", False, "自动同步看板（含经营日历）到 deploy 仓库并推送线上"),
]

# ---------------------------------------------------------------------------
# 子集（按数据源单独刷新）。每个子集最后都带 sync_deploy 以自动推送线上。
# 说明：
#  - 仅 build_data.py 会整体覆盖 data.js（故 mgmt 必须连带跑完下游补丁脚本）。
#  - 其余脚本均为「读取现有 data.js 补丁式改写」，可单独安全运行。
#  - build_calendar / build_activity 写的是独立文件（calendar_data.js / activity.js）。
# ---------------------------------------------------------------------------
SUBSETS = {
    "all": STEPS,
    "calendar": [
        ("build_calendar.py", True, "重建门店经营日历数据（calendar_data.js）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "activity": [
        ("build_activity.py", True, "重建营销活动参与数据（activity.js）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "touliu": [
        ("merge_touliu.py", True, "合并真实投流复盘数据"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "guest": [
        ("build_guest_source.py", True, "重建客源结构（当年 byMonth）"),
        ("build_guest_2025.py", True, "重建客源结构（2025 byMonth）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "ops": [
        ("build_ops.py", True, "合并实际经营数据（PMS 经营简报）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "feeprogress": [
        ("build_fee_progress.py", True, "注入管理费收取进度（创建月度记录）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "feedetail": [
        ("build_fee_detail.py", True, "重建门店管理费明细（保底目标）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "mgmtdata": [
        ("build_ops.py", True, "合并实际经营数据（PMS 经营简报）"),
        ("build_fee_progress.py", True, "注入管理费收取进度（创建月度记录）"),
        ("build_fee_detail.py", True, "重建门店管理费明细（保底目标）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
    "mgmt": [
        ("build_data.py", True, "解析管理费达成数据（整体重建 data.js，含新增月份）"),
        ("build_fee_progress.py", True, "注入管理费收取进度"),
        ("build_ops.py", True, "合并实际经营数据（PMS）"),
        ("merge_touliu.py", True, "合并真实投流复盘数据"),
        ("build_fee_detail.py", True, "重建门店管理费明细"),
        ("build_guest_source.py", True, "重建客源结构（当年）"),
        ("build_guest_2025.py", True, "重建客源结构（2025）"),
        ("build_2025.py", True, "导入 2025 全年历史（恢复同比，必须最后）"),
        ("sync_deploy.py", False, "自动同步看板到线上并推送"),
    ],
}


def run_step(name, critical):
    path = os.path.join(ROOT, name)
    if not os.path.exists(path):
        log(f"[runner] 跳过 {name}：文件不存在")
        return True
    try:
        # 每次以 __main__ 执行，模拟命令行独立运行；隔离 globals
        runpy.run_path(path, run_name="__main__")
        return True
    except SystemExit as e:
        if e.code in (0, None):
            return True
        log(f"[runner] {name} 退出码: {e.code}")
        return False
    except Exception as e:
        log(f"[runner] {name} 异常: {e}")
        traceback.print_exc()
        return False


def main():
    subset = sys.argv[2] if len(sys.argv) > 2 else "all"
    steps = SUBSETS.get(subset, STEPS)
    log(f"[runner] 启动，项目根目录: {ROOT} | 子集: {subset}")
    failed = []
    for name, critical, label in steps:
        marker = "[critical]" if critical else "[optional]"
        log(f"\n[runner] {marker} ▶ {label}  [{name}]")
        ok = run_step(name, critical)
        if not ok:
            msg = f"{name} 执行失败"
            failed.append(msg)
            if critical:
                log(f"[runner] ❌ 关键步骤失败，停止管线: {msg}")
                log("[runner] STATUS=FAILED")
                sys.exit(1)
            else:
                log(f"[runner] ⚠️ 非关键步骤失败，继续: {msg}")
    if failed:
        log(f"\n[runner] 完成（有非关键失败）: {', '.join(failed)}")
        log("[runner] STATUS=OK_WITH_WARNINGS")
    else:
        log("\n[runner] ✅ 全部步骤完成")
        log("[runner] STATUS=OK")


if __name__ == "__main__":
    try:
        main()
    finally:
        try:
            _logf.close()
        except Exception:
            pass
