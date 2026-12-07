import { useEffect, useRef } from 'react'
import { IsoView } from '../iso/engine'
import { box } from '../iso/kit'
import { character } from '../iso/models'
import { carImage, hatImage, portraitOf } from '../iso/portrait'
import { HatId, Look } from './state'

const pix = { imageRendering: 'pixelated' as const }

/** Pixel portrait of a blocky character. `size` is the rendered height in CSS px. */
export function Avatar({ look, size = 120 }: { look: Look; size?: number; walking?: boolean }) {
  return <img src={portraitOf(look)} alt="" width={Math.round((size * 40) / 60)} height={size} style={pix} className="avatar" />
}

export function CarSprite({ carId, width = 90 }: { carId: string; width?: number }) {
  return <img src={carImage(carId)} alt="" width={width} height={Math.round((width * 44) / 72)} style={pix} />
}

export function HatIcon({ hat, width = 72 }: { hat: HatId; width?: number }) {
  return <img src={hatImage(hat)} alt="" width={width} height={Math.round((width * 24) / 36)} style={pix} />
}

/** Live, slowly turning character on a pixel turntable (creator mirror). */
export function AvatarStage({ look, height = 320 }: { look: Look; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const viewRef = useRef<IsoView | null>(null)
  useEffect(() => {
    const v = new IsoView(ref.current!, { pixelScale: 4, viewHeight: 3.5, background: null, shadowSize: 3 })
    v.target.set(0, 1.05, 0)
    v.scene.add(box(1.7, 0.24, 1.7, 0xe0b97a, 0, -0.24, 0), box(1.3, 0.04, 1.3, 0xf2d49b, 0, 0, 0, { outline: false }))
    v.placeCamera()
    viewRef.current = v
    v.start(30)
    return () => v.dispose()
  }, [])
  useEffect(() => {
    const v = viewRef.current!
    const c = character(look)
    v.scene.add(c)
    const stop = v.addUpdater((_, t) => {
      c.rotation.y = Math.sin(t * 0.8) * 0.9
    })
    v.render()
    return () => {
      stop()
      v.scene.remove(c)
    }
  }, [JSON.stringify(look)]) // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} className="stage-canvas" style={{ width: (height * 3) / 4, height, ...pix }} aria-label="Character preview" role="img" />
}
