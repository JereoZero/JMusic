#!/bin/bash
# 工作流 YAML 校验兼容入口：统一调用跨平台 Node 实现（check-workflows.mjs）。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$SCRIPT_DIR/check-workflows.mjs" "$@"
