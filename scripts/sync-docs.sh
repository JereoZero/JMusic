#!/bin/bash
# 自动同步「可安全覆盖」的文档版本号/日期头。
# 用法: bash scripts/sync-docs.sh
#
# 覆盖范围（与 .githooks/pre-push 的校验口径一致）：
#   1. docs/DEVELOPMENT_LOG.md 的 `> 文档版本：vX` 与 `**当前版本**: vX`
#   2. docs/BUGS.md 顶部的 `> 版本：vX` 与 `> 最后更新：YYYY-MM-DD`（若存在）
#
# 不会自动生成版本内容条目：CHANGELOG.md、README.md、README-zh.md、
# src/config/versionHistory.ts、docs/DEVELOPMENT_LOG.md（记录正文）、
# docs/BUGS_HISTORY.md、根目录 DEVELOPMENT_LOG.md（若存在）仍需按版本手动补条目，
# 由 pre-push 钩子校验是否存在对应版本标识。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR/.."

VERSION=$(node -p "require('$PROJECT_DIR/package.json').version")

echo "Syncing syncable doc headers to version $VERSION..."

# 1. docs/DEVELOPMENT_LOG.md：顶部“文档版本”和“当前版本”
if [ -f "$PROJECT_DIR/docs/DEVELOPMENT_LOG.md" ]; then
  if grep -q '^> 文档版本：v[0-9]' "$PROJECT_DIR/docs/DEVELOPMENT_LOG.md"; then
    perl -i -pe "s/^> 文档版本：v[0-9]+(\\.[0-9]+)+/> 文档版本：v$VERSION/" "$PROJECT_DIR/docs/DEVELOPMENT_LOG.md"
  fi
  if grep -q '\*\*当前版本\*\*' "$PROJECT_DIR/docs/DEVELOPMENT_LOG.md"; then
    perl -i -pe "s/\\*\\*当前版本\\*\\*: v[0-9]+(\\.[0-9]+)+/**当前版本**: v$VERSION/" "$PROJECT_DIR/docs/DEVELOPMENT_LOG.md"
  fi
fi

# 2. docs/BUGS.md：顶部版本与最后更新日期（若存在）
if [ -f "$PROJECT_DIR/docs/BUGS.md" ]; then
  if grep -q '^> 版本：v[0-9]' "$PROJECT_DIR/docs/BUGS.md"; then
    perl -i -pe "s/^> 版本：v[0-9]+(\\.[0-9]+)+/> 版本：v$VERSION/" "$PROJECT_DIR/docs/BUGS.md"
  fi

  TODAY=$(date +%Y-%m-%d)
  if grep -q '^> 最后更新：' "$PROJECT_DIR/docs/BUGS.md"; then
    perl -i -pe "s/^> 最后更新：[0-9]{4}-[0-9]{2}-[0-9]{2}/> 最后更新：$TODAY/" "$PROJECT_DIR/docs/BUGS.md"
  fi
fi

printf "✅ Syncable doc headers synced to v%s\n" "$VERSION"
echo "ℹ️  仍需手动确认版本内容条目：CHANGELOG.md、README.md、README-zh.md、src/config/versionHistory.ts、docs/DEVELOPMENT_LOG.md（正文）、docs/BUGS_HISTORY.md（若存在）、DEVELOPMENT_LOG.md（若存在）。"