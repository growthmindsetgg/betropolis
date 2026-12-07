import { CARS, HatId, Look, OUTFITS } from './state'

const INK = '#1D1B3A'

function HairBack({ look }: { look: Look }) {
  const c = look.hairColor
  if (look.hair === 'long') return <path d="M26 40 Q26 14 50 14 Q74 14 74 40 L76 78 L24 78 Z" fill={c} stroke={INK} strokeWidth={2.5} />
  if (look.hair === 'bun') return <circle cx={50} cy={12} r={10} fill={c} stroke={INK} strokeWidth={2.5} />
  return null
}

function HairFront({ look }: { look: Look }) {
  const c = look.hairColor
  switch (look.hair) {
    case 'short':
      return <path d="M28 38 Q28 16 50 16 Q72 16 72 38 Q62 26 46 28 Q36 29 28 38 Z" fill={c} stroke={INK} strokeWidth={2.5} />
    case 'buzz':
      return <path d="M29 34 Q32 18 50 18 Q68 18 71 34 Q50 26 29 34 Z" fill={c} stroke={INK} strokeWidth={2} opacity={0.85} />
    case 'curly':
      return (
        <g fill={c} stroke={INK} strokeWidth={2.5}>
          {[30, 40, 50, 60, 70].map((x, i) => <circle key={x} cx={x} cy={i % 2 ? 20 : 24} r={9} />)}
        </g>
      )
    case 'long':
    case 'bun':
      return <path d="M28 40 Q28 18 50 18 Q72 18 72 40 Q58 28 50 30 Q40 28 28 40 Z" fill={c} stroke={INK} strokeWidth={2.5} />
  }
}

function FaceFeatures({ face }: { face: Look['face'] }) {
  const eyes =
    face === 'shades' ? (
      <g>
        <rect x={34} y={36} width={13} height={8} rx={3} fill={INK} />
        <rect x={53} y={36} width={13} height={8} rx={3} fill={INK} />
        <path d="M47 39 H53" stroke={INK} strokeWidth={2} />
      </g>
    ) : face === 'calm' ? (
      <g stroke={INK} strokeWidth={2.5} strokeLinecap="round" fill="none">
        <path d="M37 40 Q41 37 45 40" />
        <path d="M55 40 Q59 37 63 40" />
      </g>
    ) : (
      <g fill={INK}>
        <circle cx={41} cy={40} r={3} />
        <circle cx={59} cy={40} r={3} />
      </g>
    )
  const mouth =
    face === 'grin' ? (
      <path d="M40 50 Q50 60 60 50 Z" fill="#fff" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
    ) : face === 'calm' ? (
      <path d="M45 52 H55" stroke={INK} strokeWidth={2.5} strokeLinecap="round" />
    ) : (
      <path d="M42 50 Q50 56 58 50" stroke={INK} strokeWidth={2.5} fill="none" strokeLinecap="round" />
    )
  return (
    <g>
      {eyes}
      {mouth}
    </g>
  )
}

export function Hat({ hat }: { hat: HatId }) {
  const s = { stroke: INK, strokeWidth: 2.5, strokeLinejoin: 'round' as const }
  switch (hat) {
    case 'cap':
      return <g {...s}><path d="M28 30 Q30 12 50 12 Q70 12 72 30 Z" fill="#FF6B57" /><path d="M60 29 L86 31 L72 25 Z" fill="#FF6B57" /></g>
    case 'beanie':
      return <g {...s}><path d="M28 32 Q28 10 50 10 Q72 10 72 32 Z" fill="#7B61FF" /><rect x={26} y={28} width={48} height={8} rx={3} fill="#5A44D6" /><circle cx={50} cy={8} r={5} fill="#fff" /></g>
    case 'bucket':
      return <g {...s}><path d="M33 28 L36 12 H64 L67 28 Z" fill="#F3D9A4" /><path d="M22 30 Q50 22 78 30 Q50 36 22 30 Z" fill="#F3D9A4" /></g>
    case 'cowboy':
      return <g {...s}><path d="M36 26 Q36 6 50 10 Q64 6 64 26 Z" fill="#9B5E2E" /><path d="M14 28 Q30 34 50 30 Q70 34 86 28 Q70 22 50 26 Q30 22 14 28 Z" fill="#9B5E2E" /></g>
    case 'crown':
      return <path d="M32 26 L34 6 L42 16 L50 2 L58 16 L66 6 L68 26 Z" fill="#F2C230" {...s} />
    default:
      return null
  }
}

export function Avatar({ look, size = 120, walking = false }: { look: Look; size?: number; walking?: boolean }) {
  const outfit = OUTFITS.find((o) => o.id === look.outfit) ?? OUTFITS[0]
  return (
    <svg viewBox="0 0 100 140" width={size * (100 / 140)} height={size} className={walking ? 'avatar walking' : 'avatar'} aria-hidden>
      <HairBack look={look} />
      {/* legs */}
      <g className="legs" stroke={INK} strokeWidth={2.5}>
        <rect x={36} y={100} width={12} height={30} rx={4} fill={outfit.bottom} className="leg-l" />
        <rect x={52} y={100} width={12} height={30} rx={4} fill={outfit.bottom} className="leg-r" />
      </g>
      {/* body */}
      <path d="M30 70 Q30 62 40 62 H60 Q70 62 70 70 V104 H30 Z" fill={outfit.top} stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <circle cx={26} cy={86} r={6} fill={look.skin} stroke={INK} strokeWidth={2.5} />
      <circle cx={74} cy={86} r={6} fill={look.skin} stroke={INK} strokeWidth={2.5} />
      {/* head */}
      <circle cx={50} cy={40} r={23} fill={look.skin} stroke={INK} strokeWidth={2.5} />
      <FaceFeatures face={look.face} />
      <HairFront look={look} />
      <Hat hat={look.hat} />
    </svg>
  )
}

export function CarSprite({ carId, width = 90 }: { carId: string; width?: number }) {
  const car = CARS.find((c) => c.id === carId)
  if (!car) return null
  const tall = car.kind === 'suv'
  const low = car.kind === 'super'
  const roof = tall ? 'M22 22 H70 L78 34 H16 Z' : low ? 'M30 28 H62 L74 36 H22 Z' : 'M26 20 H62 L74 34 H18 Z'
  return (
    <svg viewBox="0 0 100 60" width={width} height={width * 0.6} aria-hidden>
      <path d={roof} fill="#BFE6F2" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
      <rect x={8} y={low ? 34 : 32} width={84} height={low ? 14 : 18} rx={7} fill={car.color} stroke={INK} strokeWidth={2.5} />
      <circle cx={28} cy={50} r={8} fill={INK} />
      <circle cx={72} cy={50} r={8} fill={INK} />
      <circle cx={28} cy={50} r={3} fill="#ddd" />
      <circle cx={72} cy={50} r={3} fill="#ddd" />
    </svg>
  )
}
