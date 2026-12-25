#!/bin/bash
# 工作流 YAML 校验入口（零 npm 依赖，复用 ruby Psych）。
# 详见 check-workflows.rb。可在 #195 统一检查脚本中接入 `check:workflows`。
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec ruby "$SCRIPT_DIR/check-workflows.rb"
