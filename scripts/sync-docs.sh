#!/bin/bash
# 文档版本头同步兼容入口：统一调用跨平台 Node 实现（sync-docs.mjs）。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$SCRIPT_DIR/sync-docs.mjs" "$@"
