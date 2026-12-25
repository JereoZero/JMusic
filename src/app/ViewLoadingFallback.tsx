// 懒加载视图的占位：沿用项目已有的居中 spinner 写法（见 LyricsView 的加载态）
export default function ViewLoadingFallback() {
  return (
    <div className="h-full flex items-center justify-center">
      <div className="flex items-center gap-2 text-zinc-600">
        <div className="w-4 h-4 border-2 border-zinc-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm">加载中...</p>
      </div>
    </div>
  )
}
