#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
可插拔数据采集层（骨架） —— 管理费门店驾驶舱
============================================
把各业务系统的 REST API 数据，转换成看板管线所需的 Excel 结构并落盘，
从而让 build_*.py 无需改动即可消费“接口数据”（API 优先，失败则保留现有 Excel = 回退）。

工作方式：
  1. 读取同目录 sources.json（各系统 enabled / api / path / type 配置）
  2. 对 enabled 的系统：调 REST API → 调对应 transform_<key>() 转成 DataFrame → 备份旧文件 → 覆盖写 xlsx
  3. 对 disabled 的系统：跳过，保留现有 Excel（人工样本或上次 API 结果）

IT 落地只需：
  - 在 sources.json 填各系统的 baseUrl / endpoint / headers(认证) / params
  - 在下方 transform_<key>() 中，按真实 API 的 JSON 结构，返回与现有源 Excel **列完全一致**的 DataFrame
  - 把该系统 enabled 改为 true

运行：python fetcher.py   （由 import_tool/server.js 在刷新前自动调用）
"""
import os
import sys
import json
import time
import shutil
import traceback

ROOT = os.path.dirname(os.path.abspath(__file__))
CFG_PATH = os.path.join(ROOT, "sources.json")
BACKUP_DIR = os.path.join(ROOT, ".incoming_backup")


def log(msg):
    print("[fetcher] " + str(msg), flush=True)


try:
    import requests
except ImportError:
    log("ERROR: 缺少 requests 库，请运行: pip install requests")
    sys.exit(2)

import pandas as pd


def load_cfg():
    if not os.path.exists(CFG_PATH):
        log("WARN: 未找到 sources.json，跳过采集（保留现有 Excel）")
        return {"systems": {}}
    try:
        with open(CFG_PATH, encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        log("ERROR: sources.json 解析失败: " + str(e))
        return {"systems": {}}


def backup(target):
    if not os.path.exists(target):
        return
    os.makedirs(BACKUP_DIR, exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    dst = os.path.join(BACKUP_DIR, os.path.basename(target) + "." + stamp)
    try:
        shutil.copy2(target, dst)
    except Exception:
        pass


def fetch_json(api):
    method = str(api.get("method", "GET")).upper()
    base = str(api.get("baseUrl", "")).rstrip("/")
    ep = str(api.get("endpoint", "")).lstrip("/")
    url = base + "/" + ep if ep else base
    kwargs = dict(
        headers=api.get("headers", {}) or {},
        params=api.get("params", {}) or {},
        timeout=api.get("timeout", 30),
    )
    if method == "POST" and api.get("body"):
        kwargs["json"] = api["body"]
    resp = requests.request(method, url, **kwargs)
    resp.raise_for_status()
    return resp.json()


# -------------------- 各系统转换钩子（IT 按真实 API 实现） --------------------
# 每个函数接收 API 原始 JSON，返回与现有源 Excel **列结构完全一致** 的 pandas.DataFrame
# 列名/顺序必须与 build_*.py 当前读取的源 Excel 一致（详见《数据接口需求说明书.md》）
# type=file 系统返回单个 DataFrame；type=dir 系统返回 dict: { "文件名.xlsx": DataFrame }

def transform_manage(data, cfg):
    """管理费达成数据.xlsx（单文件）。"""
    raise NotImplementedError("transform_manage: 请按真实 API JSON 实现 -> 与源表列一致的 DataFrame")


def transform_feeDetail(data, cfg):
    """门店管理费明细表.xlsx（单文件）。"""
    raise NotImplementedError("transform_feeDetail: 未实现")


def transform_feeProgress(data, cfg):
    """管理费进度/（多文件，每月一个 xlsx）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_feeProgress: 未实现")


def transform_ops(data, cfg):
    """月度经营/（多文件）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_ops: 未实现")


def transform_touliu(data, cfg):
    """2026每月复盘（新战区）/（多文件）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_touliu: 未实现")


def transform_guest(data, cfg):
    """客源结构/2026年客源渠道/（多文件）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_guest: 未实现")


def transform_guest2025(data, cfg):
    """客源结构/2025年客源渠道/（多文件）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_guest2025: 未实现")


def transform_activity(data, cfg):
    """营销活动/营销活动1-6月.xlsx（单文件）。"""
    raise NotImplementedError("transform_activity: 未实现")


def transform_hist2025(data, cfg):
    """月度经营/（25年管理费.xlsx + 25年*月经营.xlsx，多文件）。返回 dict{文件名:DataFrame}。"""
    raise NotImplementedError("transform_hist2025: 未实现")


TRANSFORMS = {
    "manage": transform_manage,
    "feeDetail": transform_feeDetail,
    "feeProgress": transform_feeProgress,
    "ops": transform_ops,
    "touliu": transform_touliu,
    "guest": transform_guest,
    "guest2025": transform_guest2025,
    "activity": transform_activity,
    "hist2025": transform_hist2025,
}


def write_target(cfg, df):
    typ = cfg.get("type", "file")
    base = os.path.join(ROOT, cfg.get("path", ""))
    if typ == "dir":
        if not isinstance(df, dict):
            raise ValueError("type=dir 的系统 transform 必须返回 dict{文件名:DataFrame}")
        for fname, sub in df.items():
            t = os.path.join(base, fname)
            os.makedirs(os.path.dirname(t), exist_ok=True)
            backup(t)
            sub.to_excel(t, index=False)
    else:
        os.makedirs(os.path.dirname(base) or ROOT, exist_ok=True)
        backup(base)
        df.to_excel(base, index=False)


def process(key, cfg):
    if not cfg.get("enabled"):
        log("[skip] %s 未启用（保留现有 Excel 作回退）" % key)
        return
    api = cfg.get("api") or {}
    if not api.get("baseUrl"):
        log("[skip] %s 已启用但缺少 api.baseUrl，跳过" % key)
        return
    fn = TRANSFORMS.get(key)
    if fn is None:
        log("[skip] %s 无对应转换函数" % key)
        return
    try:
        log("[fetch] %s 调用 API: %s%s" % (key, api.get("baseUrl", ""), api.get("endpoint", "")))
        raw = fetch_json(api)
        df = fn(raw, cfg)
        write_target(cfg, df)
        log("[ok] %s 数据已落盘 -> %s" % (key, cfg.get("path")))
    except NotImplementedError as e:
        log("[TODO] %s 转换未实现，保留现有 Excel: %s" % (key, e))
    except Exception as e:
        log("[ERROR] %s 采集失败，保留旧文件: %s" % (key, e))
        traceback.print_exc()


def main():
    cfg = load_cfg()
    systems = cfg.get("systems", {})
    if not systems:
        log("无系统配置，直接退出（保留现有 Excel）")
        return
    log("开始采集，共 %d 个系统配置" % len(systems))
    for key, sc in systems.items():
        try:
            process(key, sc)
        except Exception as e:
            log("[ERROR] %s 处理异常: %s" % (key, e))
    log("采集完成")


if __name__ == "__main__":
    main()
