export type Msg = { text: string; bad?: boolean; link?: string } | null

export function timeLeft(ts: number) {
  const s = ts - Date.now() / 1000
  if (s <= 0) return 'Closed'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return d > 0 ? `${d}d ${h}h left` : h > 0 ? `${h}h left` : `${m}m left`
}

export const pct = (p: number) => `${Math.round(p * 100)}%`
export const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 0 })

export function Toast({ msg }: { msg: Msg }) {
  if (!msg) return null
  return (
    <p className={msg.bad ? 'toast bad' : 'toast'} role="status">
      {msg.text}
      {msg.link && (
        <>
          {' '}
          <a href={msg.link} target="_blank" rel="noreferrer">View on Solscan</a>
        </>
      )}
    </p>
  )
}

export function Odds({ yes }: { yes: number }) {
  const y = Math.min(99, Math.max(1, Math.round(yes * 100)))
  return (
    <div className="odds" aria-label={`${y}% Yes`}>
      <div className="yes" style={{ width: `${y}%` }}>Yes {y}%</div>
      <div className="no">No {100 - y}%</div>
    </div>
  )
}

