#!/bin/bash
# Rust 侧统一校验：fmt --check + clippy(-D warnings) + test(离线, bin jlocal)。
# 零 npm 依赖，复用本机 cargo；供 #195 接入 `check:rust`。
# 说明：#175 收口前若并行域仍在改 Rust 源码，本脚本会如实报失败，
#       不在此脚本内批量格式化或重写其他领域文件。
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CARGO_MANIFEST="$SCRIPT_DIR/../src-tauri/Cargo.toml"
export CARGO_NET_OFFLINE="${CARGO_NET_OFFLINE:-true}"

fail=0

echo "==> [1/3] cargo fmt --check"
cargo fmt --check --manifest-path "$CARGO_MANIFEST"
if [ $? -ne 0 ]; then
  fail=1
  echo "❌ fmt 未通过"
else
  echo "✅ fmt 通过"
fi

echo "==> [2/3] cargo clippy --all-targets -- -D warnings (offline=$CARGO_NET_OFFLINE)"
cargo clippy --manifest-path "$CARGO_MANIFEST" --all-targets -- -D warnings
if [ $? -ne 0 ]; then
  fail=1
  echo "❌ clippy 未通过"
else
  echo "✅ clippy 通过"
fi

echo "==> [3/3] cargo test --bin jlocal (offline=$CARGO_NET_OFFLINE)"
cargo test --manifest-path "$CARGO_MANIFEST" --bin jlocal
if [ $? -ne 0 ]; then
  fail=1
  echo "❌ Rust 测试未通过"
else
  echo "✅ Rust 测试通过"
fi

if [ "$fail" -ne 0 ]; then
  echo "❌ check:rust 存在未通过项"
  exit 1
fi
echo "✅ check:rust 全部通过"
exit 0
