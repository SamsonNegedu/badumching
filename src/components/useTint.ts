import { useEffect, useState } from 'react'

const SAMPLE = 8

/** Average colour of a picture, or undefined when it can't be read (a cross-origin image). */
export function useTint(src?: string): string | undefined {
  const [tint, setTint] = useState<string>()
  useEffect(() => {
    setTint(undefined)
    if (!src) return
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const c = document.createElement('canvas')
        c.width = c.height = SAMPLE
        const ctx = c.getContext('2d')!
        ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE)
        const d = ctx.getImageData(0, 0, SAMPLE, SAMPLE).data
        let r = 0, g = 0, b = 0
        for (let i = 0; i < d.length; i += 4) [r, g, b] = [r + d[i], g + d[i + 1], b + d[i + 2]]
        const n = d.length / 4
        setTint(`rgb(${Math.round(r / n)} ${Math.round(g / n)} ${Math.round(b / n)})`)
      } catch {
        /* tainted canvas: the goal hue stands in */
      }
    }
    img.src = src
  }, [src])
  return tint
}

