/**
 * Windows 小窗液态玻璃折射滤镜定义。
 *
 * 位移图按圆形凸透镜高度场生成：边缘一圈 bezel 宽度的圆角/球面轮廓换算成 R/G 法线位移，
 * 中心保持 (128,128) 不偏移；feDisplacementMap 在内侧拉取背景形成边缘折射，
 * 在 WebView2 (Chromium) 的 backdrop-filter 中生效。尺寸分别对应返回 36px / 常规 38px / 播放 46px。
 * 仅当浏览器支持 backdrop-filter: url(#...) 时由 base.css 的 @supports 分支启用，不支持时保留薄白玻璃回退。
 */
const LENS_MAP_36 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAAEfElEQVR42sWYzU4bVxTHf/OBDaYICokqOYts2ihRGzUvUIlNH6Ev0ZeY8VNU6gt036BuugmKQiuxARXLFNoqlmIDsg22sWfsOzP3dnHGsQ3ms9i90sULg+6P/zn3nv85lu/7hnssz4MNoAKcAe30swK8BvwC91ruXSE2gQ/AD1UIm6BCiGKYAz51YXEBvl+Bvzz5vTd3hHNvC7IF/HQIrSqELYgCiBXoBIwGC3BtsB1wMzCfg6VlyOfhVw/e3RLMvQnkCPi5CLUydJqguhD3QcdDGGMEyLbAssFywHHBzUK2ArlDePQUfvSgegOYex1MsQ7FHTg9geAcVA+SSGCMBozADJaV/nAssG2wQ3C64LRh7gy+OYLiK/C9q6Hcq2B296FUgkYDwi6oUVUGEBOuwwDKSsCKwYrAVmD3wQnh5Tm4L66GsifB7O/KbhxD0IJ+AIkaV4br7mb6vaXBjsFRkA0g14K1Y3i+Cy92BepaIM+DelGUOa1D0EnDdFGZOyzLgJ2AE0OmB7kOrNbhRQkeFy9DjSt0BDtFCVMQgFKQpIn7X5elwUkgoyAXwFoDXhXlzIlAngfFbTg5hW4oMPdV5Sa1MgoWQ/jsFL7aHldpqNAWlGtwHkBfQaJBPyDMxwMNOBqyCpYCeFqTs8eAPA8Oy9DsQE9BPCWYUShXw7yClQ48Kw9VEoU2odqCroIoEXXMFIGsVKW5BBYV5FvCMAT6AK0Q+rGoM02YUShXQzaG5TAtkIDteVBtQxBNP1RXhS4XwZO2hM1mA5ohqDgN1Q1v3oMplG5HQyaGlRDYAJcKhCO3ysxQIctIzjgaFpSYKZcziKPZw4xBaXAjcXgubcRdDTT8P9agPoZgcyZ0thbaWS9jQGuJEmdgU5H4OVqyfpZQxkiqJFrymArYvJYMz8QCNavIDW5zouWGN0PpDuyCD/m2vAVuqtLMUsfI2xdEUGmD74+81MuhvJrujHLJpDD9WKrEx5capFfJt6SuzCVp6Mx0YRItdbOrpI7yZgSo4MMXZam882r6oRuEqqfEYRyUJVzjfuideJOlQLyKMyWowa3qK/Fe5ZqcfcmgFXz4cltc3GIors5OHjZ0xogLVUpc6ckp7G0P1bnsqavic9ca4nszSnyw9QCe2mjx50qJX280xL9TvcbkF3x4tCcdwWpdOoRMTzqG+6o1UCWJpYMJOtLRlEpQ2xtXZ2JfVvDh+Y70TmvH0ktlA+mt7DhV65Z9mdHSyyVKerugJb3e/i6Udi7DTAQaQH1dgpdv4fF7+KQO821wA3B6YEdpZ5qkhXFkm0S2jiDpQRxArw2dOtTewx9vYac0GQbAWV9fn/jV5jp89wus/gPnGhJLDkIDA5gL28RgItB9gYm60G/C+Qmc/Am//Q5/B1fD3Dj9KKR/6PmwtQflZ9DKQ7gMUQ7iDGgHtJ0KpCVfYiXjmrAl45vyQTqO8R9oPjQKtnkgr3z7CYQroBYgciVt4lgGWGET2pWRgZUP305jglYY+Q89HzYqw5FeeHGk58PnwPodb+W/iC+W22eD950AAAAASUVORK5CYII='

const LENS_MAP_38 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACYAAAAmCAYAAACoPemuAAAE1klEQVR42sWYTW8TVxSGn/mwgw2VHapKkVALKohVWdFlaX9Ff0xWM/4h3XZTqT8AiY8Agk1Y8aFA+bCpHFAAezwNM+OZufd2ca7jsUMChMS50iiS5SSP3nPm3Pc9ThiGhgOe1QCuAn1gCMT2Zx/5fLXDgY//pb8QBHAdeA38MYQ0gjyBooQasOzDySZ834ZngXzvGhB2jggsCOAm8OcLiN9ANoI8BZWDKsFocADfBccHvw5LDfimBSsrsBbAjS8A9D8H6DHw90MY9CGxCpVjC6RAazBGwFwHcMH1wPXBX4L6v9D8B06fgb8CePQZgP6noO71oPsUoreQbkORgSpAK4EyRp7JmcAZBxxPAL3/wB9B7T0svYbWRQiD/eH8/aBu3YdeF0ZDyBIocoEy2j7V18ZMyRwLaEpwXHBz+2TgJeDHUHu3P5y7F9SdO9B7AtEWpPG0fLq0amkLYypQzH7maHAVuCX4Y6gn0IihvQVnn8CVOwL3WWBBAPdvwauXMBpI+fJq+fQcyKdOBdAroJ5BYxtaA/jhJfx86+Nw7jxU7x50ezCKIJ2UzzY45uBzCQOuBk9BLYdGAq0IzvXg3L3dcLM99hiedmE4gjSDYqLS1wDNHUeDa2TmNRxYHsHFLnRbeygWBPBwA95GkGSQF6A06EOE2vmnBjwN9QKaGXwXwaWNWdWmpbwJ/QFspxZq0k9HdBxb1noBp1I4MxCGGbAggBebECWQFVAoUcpwhGBWuZqCEwW0Ezi/OVVNFLsOb2JI8grUUVJN4MwUrpnDSiwsU7DXMMpgXE77agFcO6p5GpZKaGXWHQBusArDGNIcSgVqQWpVVfMM+AoaOZyOIVwFl6sQpZAfA9Q8XF1BOxUz59OX3iorLuE4wFwtQ7WZi9P0GUJZzDb8ItmcebhCbLBPjIxhp/Kt4zqTay8Fl6FQulqoWTDfpDrGSCuVVjGXvtTVV7Nwizw7UEr6nb59K9upvBGeOT4wZWQyRPatdDursBzLDPGPAW4CVSqZpYOdOWYnfyuT6etZW+IsqL+0kdtmXMrtszP5QYLfSiy9VlMWzCyot4zcz0ku9zXXKmCdEH7clBv+RFGBW4BahRJHEyXwfBPCcN6P3RBPdCoVj+Qp8UxHBqbF8+WFeMD+QBh2GcVOCD9tiJtsZhbO9tuhz1HbV3khbvltBA82pmrtTkmPxH8vj6CRQa2QdHOYyhktOaIoJFcMR5IzeLRPSuqEcPauJJdWJEmmlktZ3UNISdqWr8glgY0iSWTdu7NqfTRXdkK4vCaZrzWQDFjPJBPuqPeFuXKikioko6bbkllfvYT1td1QeybxTgi/3Ja03N6S9FxPJE275RzgPkl8AqRLSfF5Iqk+2pKUf/v2x6H2BJvA/boOF9bh2x6cfAdLMdQ+gJeBOwa3AKcEFFDaR8nOQhegx6AyKD7AOIYP7+B9D56tw9r63lCf3PZ0QghCaHVh4xIMzkDShrwJ5RIoH4wH2pXtTvVCNkrWVBOlkkjWWBsP7Boq/Mr9WMf+gSCEmw9g8zzEK5C1IG+Aqstf0a7YKa0FSOWy2MtGsujbfG4XdyH8fpgbxSrg9edypcWnIbUKFr60VlnaXoogHlRWnSH8dpQ72E6lBKshXB1Ml8Pp/HI4hAvAlQNMl/8BzrTd8ltqoM0AAAAASUVORK5CYII='

const LENS_MAP_46 =
  'data:image/png;base64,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'

type MiniLensFilterProps = {
  id: string
  size: number
  scale: number
  map: string
}

function MiniLensFilter({ id, size, scale, map }: MiniLensFilterProps) {
  return (
    <filter
      id={id}
      x={0}
      y={0}
      width={size}
      height={size}
      filterUnits="userSpaceOnUse"
      primitiveUnits="userSpaceOnUse"
      colorInterpolationFilters="sRGB"
    >
      <feImage
        href={map}
        x={0}
        y={0}
        width={size}
        height={size}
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
        <MiniLensFilter id="jlocal-mini-lens-36" size={36} scale={7.6} map={LENS_MAP_36} />
        <MiniLensFilter id="jlocal-mini-lens-38" size={38} scale={8.6} map={LENS_MAP_38} />
        <MiniLensFilter id="jlocal-mini-lens-46" size={46} scale={11.5} map={LENS_MAP_46} />
      </defs>
    </svg>
  )
}
