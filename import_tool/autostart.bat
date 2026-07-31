@echo off
cd /d "C:\Users\宝哥\Desktop\管理费门店\import_tool"
set MGMT_AUTOREFRESH=false
set MGMT_NOOPEN=1
start "" /min "C:\Users\宝哥\.workbuddy\binaries\node\versions\22.22.2\node.exe" "C:\Users\宝哥\Desktop\管理费门店\import_tool\server.js" >> "C:\Users\宝哥\Desktop\管理费门店\import_tool\server.log" 2>&1
