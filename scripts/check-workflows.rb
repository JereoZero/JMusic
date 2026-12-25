#!/usr/bin/env ruby
# 校验 GitHub Actions 工作流 YAML 合法性与基础结构完整性。
#
# 零新 npm 依赖：直接使用 macOS / Linux runner 自带的 Ruby Psych 解析器。
# 用法：
#   ruby scripts/check-workflows.rb
#   bash scripts/check-workflows.sh   # 等价入口（如存在）
#
# 说明：Ruby/Psych 会把未加引号的顶层 `on:` 解析成布尔键 `true`，
#       读取触发条件时需同时兼容 `on` 与 `true` 两种键名。

require 'yaml'
require 'fileutils'

SCRIPT_DIR = File.expand_path(__dir__)
PROJECT_ROOT = File.expand_path('..', SCRIPT_DIR)
WORKFLOW_DIR = File.join(PROJECT_ROOT, '.github', 'workflows')

failures = []
warnings = []

workflow_files = Dir.glob(File.join(WORKFLOW_DIR, '*.{yml,yaml}')).sort

if workflow_files.empty?
  failures << "未在 #{WORKFLOW_DIR} 找到任何 .yml/.yaml 工作流文件"
end

workflow_files.each do |file|
  rel = File.basename(file)
  begin
    wf = YAML.load_file(file)
  rescue Psych::SyntaxError => e
    failures << "#{rel}: YAML 语法错误 — #{e.message}"
    next
  end

  unless wf.is_a?(Hash)
    failures << "#{rel}: 顶层不是映射（map）"
    next
  end

  # 顶层必备键：name / 触发条件(on) / jobs
  trigger = wf['on'] || wf[true]
  if wf['name'].nil?
    failures << "#{rel}: 缺少顶层 `name`"
  end
  if trigger.nil?
    failures << "#{rel}: 缺少触发条件 `on`"
  end
  jobs = wf['jobs']
  unless jobs.is_a?(Hash) && !jobs.empty?
    failures << "#{rel}: `jobs` 缺失或为空"
    next
  end

  jobs.each do |job_name, job|
    unless job.is_a?(Hash)
      failures << "#{rel}: job `#{job_name}` 不是映射"
      next
    end
    if job['runs-on'].nil?
      failures << "#{rel}: job `#{job_name}` 缺少 `runs-on`"
    end

    steps = job['steps']
    unless steps.is_a?(Array)
      failures << "#{rel}: job `#{job_name}` 缺少 steps 数组"
      next
    end
    steps.each_with_index do |step, i|
      unless step.is_a?(Hash)
        failures << "#{rel}: job `#{job_name}` 第 #{i + 1} 个 step 不是映射"
        next
      end
      if step['uses'].nil? && step['run'].nil?
        failures << "#{rel}: job `#{job_name}` 第 #{i + 1} 个 step 既无 `uses` 也无 `run`"
      end
    end
  end

  # 本仓库约定：build job 必须依赖 ci 门禁，且 build 带 matrix
  build = jobs['build']
  if build.is_a?(Hash)
    if build['needs'] != 'ci'
      failures << "#{rel}: build job 未依赖 ci（`needs: ci`）"
    end
    matrix = build.dig('strategy', 'matrix', 'include')
    unless matrix.is_a?(Array) && !matrix.empty?
      failures << "#{rel}: build job 的 matrix.include 为空或缺失"
    end
  end
end

warnings.each { |w| puts "⚠️  #{w}" }

if failures.empty?
  puts "✅ 工作流 YAML 校验通过（#{workflow_files.size} 个文件）："
  workflow_files.each { |f| puts "   - #{File.basename(f)}" }
  exit 0
else
  puts "❌ 工作流校验失败："
  failures.each { |f| puts "   - #{f}" }
  exit 1
end
