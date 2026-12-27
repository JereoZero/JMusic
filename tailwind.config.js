/** @type {import('tailwindcss').Config} */
export default {
  // 源码扫描统一由 src/styles/tailwind.css 的 @source 控制（需配合 source(none) 关闭自动全项目扫描）；
  // 这里保留空 content，避免测试字面量与非运行时文档（如 CHANGELOG）进入正式 CSS。
  content: [],
  theme: {
    extend: {},
  },
  plugins: [],
}
