#!/usr/bin/env bash
# 启动 HomePetPoints 后端
# 用法（在项目根目录，Git Bash / WSL 下）：
#   ./start.sh            # 默认 3000 端口
#   PORT=3001 ./start.sh  # 指定端口
set -e

NODE_BIN="/c/Users/LiXin/.workbuddy/binaries/node/versions/22.22.2-6/node.exe"
NODE_MODULES="/c/Users/LiXin/.workbuddy/binaries/node/workspace/node_modules"
APP="/d/workspace/mine/HomePetPoints‌/HomePetPoints‌/server/app.js"

NODE_PATH="$NODE_MODULES" PORT="${PORT:-3000}" "$NODE_BIN" "$APP"
