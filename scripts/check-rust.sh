#!/bin/bash
# Rust 侧统一校验兼容入口：统一调用跨平台 Node 实现（check-rust.mjs）。
# 传 --all-editions 可跑标准 / Pro / Aura 三版 clippy + test。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec node "$SCRIPT_DIR/check-rust.mjs" "$@"
