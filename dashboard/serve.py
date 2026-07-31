# -*- coding: utf-8 -*-
"""
管理费门店看板 —— 本地服务器（静态服务 + 一键保存接口）

用法（在 dashboard 目录下运行）：
    cd dashboard
    python serve.py
默认尝试端口 8080；若被占用会自动顺延到下一个可用端口（8081/8082/8090/8888），
并在启动信息中打印实际使用的端口。浏览器打开提示的地址即可。

相比 `python -m http.server`，本服务额外提供：
    POST /save   请求体为 data.js 文本内容，服务端写入 ./js/data.js
                —— 供「数据管理」页「保存到本地文件」按钮调用，实现一键落地到硬盘。
                每次写入前会自动备份旧文件到 ./js/_backups/（保留最近 5 份）。

注意：只有用本服务（而非 `python -m http.server`）打开看板时，
「保存到本地文件」按钮才能写回硬盘。否则按钮会自动降级为「浏览器保存 + 下载文件」。
"""
import os
import sys
import glob
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))   # dashboard/ 目录
DATA_JS = os.path.join(ROOT, "js", "data.js")
BACKUP_DIR = os.path.join(ROOT, "js", "_backups")

PORT_CANDIDATES = [8080, 8081, 8082, 8090, 8888]


class Server(ThreadingHTTPServer):
    # 关闭地址复用，避免与占用同端口的旧进程「共享」监听导致请求错位；
    # 端口被占用时直接抛错，由 main() 顺延到下一个候选端口。
    allow_reuse_address = False
    daemon_threads = True


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        # 禁止浏览器缓存任何静态资源，确保前端每次刷新都拿到最新代码
        # （尤其解决客源趋势图等频繁迭代时，旧 ?v 参数命中旧 JS 缓存的问题）
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send(self, code, text, ctype="text/plain; charset=utf-8"):
        body = text.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        # 仅允许 /save 接口
        if self.path.split("?")[0] != "/save":
            self._send(404, "Not Found")
            return
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        raw = self.rfile.read(length) if length > 0 else b""
        if not raw:
            self._send(400, "Empty body")
            return
        try:
            # 备份旧文件（最多保留最近 5 份）
            if os.path.exists(DATA_JS):
                os.makedirs(BACKUP_DIR, exist_ok=True)
                stamp = time.strftime("%Y%m%d-%H%M%S")
                bak = os.path.join(BACKUP_DIR, "data_%s.js" % stamp)
                try:
                    with open(DATA_JS, "rb") as fsrc, open(bak, "wb") as fdst:
                        fdst.write(fsrc.read())
                except Exception:
                    pass
                # 清理多余备份
                olds = sorted(glob.glob(os.path.join(BACKUP_DIR, "data_*.js")))
                for old in olds[:-5]:
                    try:
                        os.remove(old)
                    except Exception:
                        pass
            with open(DATA_JS, "wb") as f:
                f.write(raw)
            self._send(200, "OK: data.js saved (%d bytes)" % len(raw))
        except Exception as e:
            self._send(500, "Save failed: %s" % e)

    def log_message(self, fmt, *args):
        # 安静日志，仅输出 save 请求
        if args and isinstance(args[0], str) and args[0].startswith("POST /save"):
            sys.stderr.write("[serve] %s - %s\n" % (self.address_string(), fmt % args))


def main():
    os.chdir(ROOT)
    httpd = None
    used_port = None
    for PORT in PORT_CANDIDATES:
        try:
            httpd = Server(("0.0.0.0", PORT), Handler)
            used_port = PORT
            break
        except OSError as e:
            sys.stderr.write("端口 %d 被占用（%s），尝试下一个…\n" % (PORT, e))
    if httpd is None:
        sys.stderr.write("所有候选端口均被占用，无法启动。请关闭占用 8080/8081/8090 的程序后重试。\n")
        sys.exit(1)

    print("=" * 56)
    print("管理费门店看板本地服务已启动")
    print("  访问地址： http://localhost:%d" % used_port)
    print("  （含 /save 接口，支持「数据管理」页一键保存到 data.js）")
    print("  停止服务： 在下方按 Ctrl+C")
    print("=" * 56)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止。")


if __name__ == "__main__":
    main()
