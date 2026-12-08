// Contract between the city world (cityWorld.ts: what the island contains) and the city
// screen (screens/City.tsx: player, camera, driving, UI). Units are metres-ish; y is up.
import type * as THREE from 'three'

export type Place = 'home' | 'clothing' | 'dealership' | 'bar' | 'centre' | 'leaderboard' | 'burger' | 'mart' | 'arena' | 'exchange'

export interface AABB { x0: number; x1: number; z0: number; z1: number }

/** An oriented box on the ground (cars): centre, heading (rotation.y, forward = +z local), half width and half length. */
export interface OBB { x: number; z: number; rot: number; hw: number; hl: number }

/**
 * Shared, mutable snapshot between the screen and the world's traffic sim (pull style, no callbacks,
 * because the world is cached across screen mounts). The screen fills `player` and `parked` before
 * world.update; the world fills `solids` (traffic cars and pedestrians near anyone) and the outputs.
 */
export interface CitySim {
  player: {
    x: number
    z: number
    r: number // body radius on foot
    onFoot: boolean // false while driving (then `car` is set)
    down: boolean // knocked over or getting up: cars still brake, nobody hits again
    car: (OBB & { speed: number }) | null // the car the player is driving
  }
  parked: OBB[] // drivable cars standing still (the player's own and the parked ones)
  /** Moving bodies near a point: cars as boxes, people as circles. Filled by the world each update. */
  near: (x: number, z: number, r: number, cb: (s: Solid) => void) => void
  /** Set by the world when a traffic car couldn't stop and touched the player on foot; the screen clears it. */
  knock: { dx: number; dz: number; speed: number } | null
  /** Show a short shout bubble above a point (pedestrian diving, the player falling, a horn). */
  shout: (x: number, y: number, z: number, text: string) => void
  stats: { knockdowns: number; dives: number; brakes: number; honks: number }
}
export type Solid = { kind: 'car'; box: OBB; speed: number } | { kind: 'person'; x: number; z: number; r: number }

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
  sim?: CitySim // traffic and pedestrians that react to the player, plus their collision bodies
  debug?: () => unknown // dev-only snapshot of traffic and pedestrians (window.__city.traffic)
}
