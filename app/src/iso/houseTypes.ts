// Contract between the house interior (house.ts: what the home contains, built by the
// interior designer) and the room screen (screens/Room.tsx: player movement, camera, UI).
// Units are metres; y is up. The screen's camera looks from the +x/+z side down toward -x/-z
// (45° yaw, ~50° pitch), so walls on the +x and +z sides must be cut down (Sims-style).
import type * as THREE from 'three'
import type { AABB } from './cityTypes'

export type HouseSpot = 'pc' | 'bed' | 'wardrobe' | 'door'

export interface HouseWorld {
  group: THREE.Group // add to the scene as-is (includes interior lights)
  blockers: AABB[] // furniture and wall footprints the player can't walk through
  isFloor: (x: number, z: number) => boolean // true where the player may stand
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number } // floor extents (camera clamp)
  spawn: { x: number; z: number; rotY: number } // just inside the front door
  spots: {
    id: HouseSpot
    label: string // e.g. 'Use PC', 'Sleep', 'Change outfit', 'Go outside'
    stand: { x: number; z: number } // walkable point next to it; player within ~1.4 m can press E
    focus: { x: number; y: number; z: number } // where the floating tag sits
  }[]
  lighting: { hemi: number; sun: number; exposure: number; sunColor?: number } // tuning for the screen's hemisphere/sun/tone mapping
  background: number // clear colour behind the cut-away house
  update: (dt: number, t: number) => void // animate screen glow, curtains, ceiling fan, aquarium, etc.
}
