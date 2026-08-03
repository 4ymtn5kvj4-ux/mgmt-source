#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
sync_deploy.py — 经营日历 / 看板 自动同步到线上 deploy 仓库
============================================================
把本地 dashboard（index.html / css / js，含 calendar_data.js）同步到
deploy/mgmt-cloud，提交并推送到 GitHub（触发 Render 自动重新部署）。

设计要点：
- 只同步看板代码与数据；**绝不**触碰 users.json（线上定制账号）与 libs/（echarts/xlsx）。
- 推送凭据优先级：环境变量 GITHUB_TOKEN / GH_TOKEN > 本地 git credential store。
- 若两者都没有，则只完成「复制 + 提交」到 deploy 仓库，并打印手动 push 提示（非致命）。

用法：
  python sync_deploy.py            # 复制 + 提交 + 推送（若凭据可用）
  GITHUB_TOKEN=xxx python sync_deploy.py
"""
import os
import sys
import shutil
import subprocess
import fnmatch
import datetime

ROOT = os.path.abspath(os.path.dirname(os.path.abspath(__file__)))
DEPLOY = os.path.join(ROOT, "deploy", "mgmt-cloud")
SRC_JS = os.path.join(ROOT, "dashboard", "js")
DST_JS = os.path.join(DEPLOY, "dashboard", "js")
SRC_CSS = os.path.join(ROOT, "dashboard", "css", "style.css")
DST_CSS = os.path.join(DEPLOY, "dashboard", "css", "style.css")
SRC_HTML = os.path.join(ROOT, "dashboard", "index.html")
DST_HTML = os.path.join(DEPLOY, "dashboard", "index.html")

REPO = "https://github.com/4ymtn5kvj4-ux/mgmt-dashboard.git"
BRANCH = "main"

# 绝不复制的开发临时文件
EXCLUDE_FILES = {"_test.js", "data_guest2025_before.js"}
EXCLUDE_PATTERNS = ("_*.js", "v*.js", "*_before.js", "*.tmp")


def log(msg):
    print(msg, flush=True)


def git(cwd, *args):
    return subprocess.run(list(args), cwd=cwd, capture_output=True, text=True)


def mirror_data_latest():
    """把 data.js 镜像为 data_latest.js。

    所有 build_*.py 只写 data.js，但看板 index.html 实际加载的是 data_latest.js。
    历史上多次因漏做这一步导致「管线跑完但看板/线上still旧数据」，故固化进同步流程。
    """
    src = os.path.join(SRC_JS, "data.js")
    dst = os.path.join(SRC_JS, "data_latest.js")
    if not os.path.exists(src):
        log("  [镜像] 跳过：data.js 不存在")
        return
    shutil.copy2(src, dst)
    log(f"  [镜像] data.js -> data_latest.js ({os.path.getsize(dst):,} 字节)")


def copy_dashboard():
    mirror_data_latest()
    copied = []
    os.makedirs(DST_JS, exist_ok=True)
    for f in sorted(os.listdir(SRC_JS)):
        if not f.endswith(".js"):
            continue
        if f in EXCLUDE_FILES:
            continue
        if any(fnmatch.fnmatch(f, p) for p in EXCLUDE_PATTERNS):
            continue
        shutil.copy2(os.path.join(SRC_JS, f), os.path.join(DST_JS, f))
        copied.append(os.path.join("js", f))
    shutil.copy2(SRC_CSS, DST_CSS)
    shutil.copy2(SRC_HTML, DST_HTML)
    copied += ["css/style.css", "index.html"]
    return copied


def main():
    if not os.path.isdir(os.path.join(DEPLOY, ".git")):
        log(f"[sync] 跳过：{DEPLOY} 不是 git 仓库（无需同步）")
        return
    if not os.path.isfile(SRC_HTML):
        log(f"[sync] 跳过：本地 dashboard/index.html 不存在")
        return

    copied = copy_dashboard()
    log(f"[sync] 已复制 {len(copied)} 个文件到 deploy/mgmt-cloud/dashboard")

    st = git(DEPLOY, "git", "status", "-s")
    if not st.stdout.strip():
        log("[sync] deploy 仓库无变更，无需提交")
        return

    # 只暂存本次实际复制的文件，避免 `git add dashboard` 误扫进临时/备份文件（如 *.bak_test）
    for rel in copied:
        git(DEPLOY, "git", "add", os.path.join("dashboard", rel))
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    cm = git(DEPLOY, "git", "-c", "user.name=WorkBuddy", "-c",
             "user.email=assistant@workbuddy.local", "commit",
             "-m", f"sync: 自动同步看板（含经营日历）{ts}")
    log(cm.stdout.strip() or cm.stderr.strip())

    # 推送
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    push_env = dict(os.environ)
    push_env["GIT_TERMINAL_PROMPT"] = "0"
    if token:
        # GitHub PAT 必须放在 password 位置；GCM 会拦截 URL 内嵌 token 并弹窗，
        # 故用内联凭据助手直接提供 用户名/密码，并禁用终端弹窗。
        GITHUB_USER = "4ymtn5kvj4-ux"
        helper = "credential.helper=!printf 'username={}\\npassword={}\\n'".format(GITHUB_USER, token)
        p = subprocess.run(
            ["git", "-c", helper, "push", "origin", BRANCH],
            cwd=DEPLOY, env=push_env, capture_output=True, text=True,
        )
    else:
        # 无 token：依赖凭据库（已配置 store 且本地已绕过 GCM），直接推 origin
        p = subprocess.run(
            ["git", "push", "origin", BRANCH],
            cwd=DEPLOY, env=push_env, capture_output=True, text=True,
        )
    if p.returncode == 0:
        log("[sync] ✅ 已推送到 GitHub，Render 将自动重新部署")
    else:
        log("[sync] ⚠️ 提交已在本地 deploy 仓库完成，但推送失败：")
        log(p.stderr.strip() or p.stdout.strip())
        log("[sync] 请手动执行：cd deploy/mgmt-cloud && git push origin main")


if __name__ == "__main__":
    main()
