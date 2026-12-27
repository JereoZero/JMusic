#!/bin/bash
# S9-11 性能收口门禁入口
#
# 收口前必跑（不接入 npm run check / check:all / CI / Release / watch）：
#   1) npm run build                # 产出真实生产 dist
#   2) npm run check:startup        # S9-10 生产包启动冒烟
#   3) npm run check:perf-gate -- --tag <版本>-gate
#      -> 复用 perf.sh quick + scan-bench.sh quick，与 1.7.9 基线对比并判定回退
#   4) 按 gate-report.md 末尾「关键交互检查清单」人工实机签收（列表/歌词滚动等）
#
# 用法:
#   bash scripts/check-perf-gate.sh [--tag <名>] [--app <path.app>] [--repo <dir>] [--note <文本>]
#        [--baseline-app <baseline.json>] [--baseline-scan <report.json>]
#        [--current-app <baseline.json>] [--current-scan <report.json>]
#   bash scripts/check-perf-gate.sh --self-test
#
# 说明：
#   - 默认基线：perf/results/1.7.9-quick/baseline.json 与 perf/results/1.7.9-scan-quick/report.json；
#     扫描基线 1.7.9 缺失时回退 1.7.8-scan-quick/report.json（脚本会打印实际路径）。
#   - --current-app / --current-scan 可复用已测结果（不重新启动应用或跑扫描）。
#   - 完整 `perf.sh measure` 仍只在用户明确要求时手动跑；本入口只跑 quick 子集。
#   - 不修改业务源码、不读写用户曲库/偏好；结果归档在仓库外 perf/results/<tag>/。

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

find_perf_dir() {
  if [ -n "${JLOCAL_PERF_DIR:-}" ] && [ -f "$JLOCAL_PERF_DIR/bin/perf.sh" ]; then
    echo "$JLOCAL_PERF_DIR"; return 0
  fi
  for cand in "$REPO_DIR/../perf" "$REPO_DIR/../../perf" "/Users/jz/J/mus1/Jlocal/perf"; do
    if [ -f "$cand/bin/perf.sh" ]; then
      (cd "$cand" && pwd); return 0
    fi
  done
  return 1
}

PERF_DIR="$(find_perf_dir || true)"
if [ -z "$PERF_DIR" ]; then
  echo "❌ 未找到 perf/ 目录（可用 JLOCAL_PERF_DIR 指定）" >&2
  exit 2
fi

TAG=""
APP=""
NOTE=""
BASE_APP=""
BASE_SCAN=""
CUR_APP=""
CUR_SCAN=""
OUT_DIR=""
SELF_TEST=0
REPO_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --tag) TAG="${2:-}"; shift 2 ;;
    --app) APP="${2:-}"; shift 2 ;;
    --repo) REPO_ARG="${2:-}"; shift 2 ;;
    --note) NOTE="${2:-}"; shift 2 ;;
    --baseline-app) BASE_APP="${2:-}"; shift 2 ;;
    --baseline-scan) BASE_SCAN="${2:-}"; shift 2 ;;
    --current-app) CUR_APP="${2:-}"; shift 2 ;;
    --current-scan) CUR_SCAN="${2:-}"; shift 2 ;;
    --out-dir) OUT_DIR="${2:-}"; shift 2 ;;
    --self-test) SELF_TEST=1; shift ;;
    -h|--help) sed -n '2,25p' "$0"; exit 0 ;;
    *) echo "未知参数: $1" >&2; exit 2 ;;
  esac
done

if [ "$SELF_TEST" -eq 1 ]; then
  if [ -n "$BASE_APP" ] && [ -n "$BASE_SCAN" ]; then
    node "$SCRIPT_DIR/perf-gate.mjs" self-test --baseline-app "$BASE_APP" --baseline-scan "$BASE_SCAN"
  elif [ -n "$BASE_APP" ]; then
    node "$SCRIPT_DIR/perf-gate.mjs" self-test --baseline-app "$BASE_APP"
  elif [ -n "$BASE_SCAN" ]; then
    node "$SCRIPT_DIR/perf-gate.mjs" self-test --baseline-scan "$BASE_SCAN"
  else
    node "$SCRIPT_DIR/perf-gate.mjs" self-test
  fi
  exit $?
fi

[ -n "$REPO_ARG" ] && REPO_DIR="$REPO_ARG"
[ -z "$TAG" ] && TAG="gate-$(date +%Y%m%d-%H%M%S)"

if [ -z "$BASE_APP" ]; then BASE_APP="$PERF_DIR/results/1.7.9-quick/baseline.json"; fi
if [ -z "$BASE_SCAN" ]; then
  if [ -f "$PERF_DIR/results/1.7.9-scan-quick/report.json" ]; then
    BASE_SCAN="$PERF_DIR/results/1.7.9-scan-quick/report.json"
  else
    BASE_SCAN="$PERF_DIR/results/1.7.8-scan-quick/report.json"
  fi
fi
[ -z "$OUT_DIR" ] && OUT_DIR="$PERF_DIR/results/$TAG"

for f in "$BASE_APP" "$BASE_SCAN"; do
  if [ ! -f "$f" ]; then echo "❌ 缺少基线文件: $f" >&2; exit 2; fi
done

echo "==> S9-11 性能收口门禁：tag=$TAG"
echo "    perf=$PERF_DIR"
echo "    repo=$REPO_DIR"
echo "    baselineApp=$BASE_APP"
echo "    baselineScan=$BASE_SCAN"

if [ -z "$CUR_APP" ]; then
  if [ -z "$APP" ]; then
    if [ -d "/Users/jz/Desktop/JlocalMusic.app" ]; then
      APP="/Users/jz/Desktop/JlocalMusic.app"
    else
      APP="/Applications/JlocalMusic.app"
    fi
  fi
  if [ ! -d "$APP" ]; then
    echo "❌ 未找到被测 App: $APP（可用 --app 指定，或 --current-app 复用已有结果）" >&2
    exit 2
  fi
  echo "==> [1/2] perf.sh quick（应用冷启动 / RSS / CPU）"
  APP_TAG="${TAG}-app"
  if [ -n "$NOTE" ]; then
    bash "$PERF_DIR/bin/perf.sh" quick --tag "$APP_TAG" --app "$APP" --note "$NOTE"
  else
    bash "$PERF_DIR/bin/perf.sh" quick --tag "$APP_TAG" --app "$APP"
  fi
  CUR_APP="$PERF_DIR/results/$APP_TAG/baseline.json"
else
  echo "==> [1/2] 复用已有冷启动结果: $CUR_APP"
fi

if [ -z "$CUR_SCAN" ]; then
  echo "==> [2/2] scan-bench.sh quick（扫描 / 刷新 / 导入）"
  SCAN_TAG="${TAG}-scan"
  # 1.7.9 扫描基线使用旧的纯 WAV/无封面夹具，门禁固定 legacy wav profile 保证同口径对比
  if [ -n "$NOTE" ]; then
    bash "$PERF_DIR/bin/scan-bench.sh" quick --tag "$SCAN_TAG" --repo "$REPO_DIR" --note "$NOTE" --fixture wav
  else
    bash "$PERF_DIR/bin/scan-bench.sh" quick --tag "$SCAN_TAG" --repo "$REPO_DIR" --fixture wav
  fi
  CUR_SCAN="$PERF_DIR/results/$SCAN_TAG/report.json"
else
  echo "==> [2/2] 复用已有扫描结果: $CUR_SCAN"
fi

for f in "$CUR_APP" "$CUR_SCAN"; do
  if [ ! -f "$f" ]; then echo "❌ 缺少当前结果文件: $f" >&2; exit 2; fi
done

echo "==> 评估回退阈值与输出收口报告"
EVAL_ARGS=(
  evaluate
  --baseline-app "$BASE_APP"
  --current-app "$CUR_APP"
  --baseline-scan "$BASE_SCAN"
  --current-scan "$CUR_SCAN"
  --tag "$TAG"
  --out-dir "$OUT_DIR"
)
[ -n "$NOTE" ] && EVAL_ARGS+=(--note "$NOTE")
set +e
node "$SCRIPT_DIR/perf-gate.mjs" "${EVAL_ARGS[@]}"
GATE_EXIT=$?
set -e
echo "门禁报告：$OUT_DIR/gate-report.md"
echo "JSON：    $OUT_DIR/gate-report.json"
exit "$GATE_EXIT"