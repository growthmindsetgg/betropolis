import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { IsoView } from '../iso/engine'
import { character } from '../iso/models'
import { carImage, hatImage, humanPortrait, humanPortraitReady, portraitOf } from '../iso/portrait'
import { HatId, Look } from './state'

const pix = { imageRendering: 'auto' as const } // portraits are rendered supersampled, so scale them smoothly

/** Portrait of the character. `size` is the rendered height in CSS px. Shows the realistic body once its
 *  snapshot is ready (the procedural portrait stands in until then, or for good if the model can't load). */
export function Avatar({ look, size = 120 }: { look: Look; size?: number; walking?: boolean }) {
  const key = JSON.stringify(look)
  const [real, setReal] = useState<{ key: string; url: string } | null>(null)
  useEffect(() => {
    let live = true
    humanPortrait(look).then((url) => {
      if (live && url) setReal({ key, url })
    })
    return () => {
      live = false
    }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const src = (real?.key === key ? real.url : humanPortraitReady(look)) ?? portraitOf(look)
  return <img src={src} alt="" width={Math.round((size * 40) / 60)} height={size} style={pix} className="avatar" />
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
    // full-resolution HD turntable: soft shadows, studio reflections, ACES tone mapping
    const v = new IsoView(ref.current!, { hd: true, viewHeight: 2.75, background: null, shadowSize: 3 })
    v.target.set(0, 1.18, 0)
    v.renderer.toneMappingExposure = 0.95
    v.scene.environmentIntensity = 0.7
    if (v.bloom) v.bloom.strength = 0
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.9, 0.22, 48), new THREE.MeshStandardMaterial({ color: 0xe0b97a, roughness: 0.35 }))
    plinth.position.y = -0.11
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.02, 48), new THREE.MeshStandardMaterial({ color: 0xf6dcaa, roughness: 0.6 }))
    top.position.y = 0.01
    plinth.receiveShadow = top.receiveShadow = true
    v.scene.add(plinth, top)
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
  return <canvas ref={ref} className="stage-canvas hd" style={{ width: (height * 3) / 4, height }} aria-label="Character preview" role="img" />
}
