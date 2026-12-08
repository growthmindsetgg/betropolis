// Contract between the city world (cityWorld.ts: what the island contains) and the city
// screen (screens/City.tsx: player, camera, driving, UI). Units are metres-ish; y is up.
import type * as THREE from 'three'

export type Place = 'home' | 'clothing' | 'dealership' | 'bar' | 'centre' | 'leaderboard' | 'burger' | 'mart' | 'arena'

export interface AABB { x0: number; x1: number; z0: number; z1: number }

export interface Lot {
  id: Place
  label: string
  door: { x: number; z: number } // stand here and press E to enter
  labelPos: { x: number; y: number; z: number } // where the floating name tag sits
  entrance: { x: number; z: number; rotY: number; w: number; h: number } // the doorway on the wall (rotY faces the street)
}

export interface ParkedCar {
  carId: string // one of CARS ids in game/state.ts
  x: number
  z: number
  rotY: number
}

export interface CityWorld {
  group: THREE.Group // everything static and animated, add to the scene as-is
  lots: Lot[] // must include all six Place ids
  blockers: AABB[] // solid footprints for people and cars (buildings, trees, fences, poles)
  isLand: (x: number, z: number) => boolean // true where people and cars may stand
  spawn: { x: number; z: number; rotY: number } // outside the player's home
  homeParking: ParkedCar // where the player's own car parks (carId is ignored)
  parked: ParkedCar[] // other parked cars the player can get into
  roads: [number, number][][] // polylines of road centre lines (for the minimap)
  size: { minX: number; maxX: number; minZ: number; maxZ: number } // land bounds (minimap)
  update: (dt: number, t: number) => void // animate water, traffic, pedestrians, etc.
  // optional extras (the screen works without them)
  isHill?: (x: number, z: number) => boolean // scenery hills (not walkable), drawn darker on the minimap
  setNight?: (n: number) => void // 0 = day, 1 = night: lit windows, street lamps, neon, sea tint
  readonly night?: number // the last value passed to setNight
}
