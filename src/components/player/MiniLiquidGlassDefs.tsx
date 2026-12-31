/**
 * Windows 小窗液态玻璃折射滤镜定义。
 *
 * 每个玻璃圆键内渲染三层与专辑封面精确对齐的副本：
 * - .mini-glass-copy：磨砂内芯 + 位移折射；
 * - .mini-glass-copy-mid：中间清晰度过渡层；
 * - .mini-glass-copy-rim：外圈低模糊的清晰折射环，让背景线条/色块在边缘明显弯折（液态玻璃识别关键）。
 * 不使用 backdrop-filter: url()：WebView2 (Chromium 150) 的 backdrop 路径不渲染 feImage 位移图（实测无位移）。
 * 位移图按圆形超椭圆高度场生成：外圈折射带约占直径 18.5%（36/38/46 分别 6.7/7.0/8.5px），
 * 弯曲量在整条折射带内渐进抬升（v^1.6），中心保持 (128,128) 不偏移；
 * 画布 68/70/78 = 按钮 36/38/46 两侧各留 16px 采样余量。
 * 位移 scale 固定 20（最大 ±10px）：比 24 略收一点，减少外沿过度挤压产生的糊感，配合 CSS 低模糊保持边缘通透。
 */
import { MINI_GLASS_COPY_PADDING } from '../../utils/miniGlassRefraction'

const LENS_MAP_36 =
  'data:image/png;base64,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'

const LENS_MAP_38 =
  'data:image/png;base64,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'

const LENS_MAP_46 =
  'data:image/png;base64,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'

type MiniLensFilterProps = {
  id: string
  canvasSize: number
  scale: number
  map: string
}

function MiniLensFilter({ id, canvasSize, scale, map }: MiniLensFilterProps) {
  return (
    <filter
      id={id}
      x={0}
      y={0}
      width={canvasSize}
      height={canvasSize}
      filterUnits="userSpaceOnUse"
      primitiveUnits="userSpaceOnUse"
      colorInterpolationFilters="sRGB"
    >
      <feImage
        href={map}
        x={0}
        y={0}
        width={canvasSize}
        height={canvasSize}
        preserveAspectRatio="none"
        result="lensMap"
      />
      <feDisplacementMap
        in="SourceGraphic"
        in2="lensMap"
        scale={scale}
        xChannelSelector="R"
        yChannelSelector="G"
      />
    </filter>
  )
}

export function MiniLiquidGlassDefs() {
  return (
    <svg
      data-mini-liquid-glass-defs
      aria-hidden="true"
      width="0"
      height="0"
      style={{
        position: 'absolute',
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <defs>
        <MiniLensFilter
          id="jlocal-mini-lens-36"
          canvasSize={36 + MINI_GLASS_COPY_PADDING * 2}
          scale={20}
          map={LENS_MAP_36}
        />
        <MiniLensFilter
          id="jlocal-mini-lens-38"
          canvasSize={38 + MINI_GLASS_COPY_PADDING * 2}
          scale={20}
          map={LENS_MAP_38}
        />
        <MiniLensFilter
          id="jlocal-mini-lens-46"
          canvasSize={46 + MINI_GLASS_COPY_PADDING * 2}
          scale={20}
          map={LENS_MAP_46}
        />
      </defs>
    </svg>
  )
}
