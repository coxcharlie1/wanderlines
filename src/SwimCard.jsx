import { formatYards } from './data.js'

function formatDate(value) {
  const d = new Date(value)
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

function formatDuration(min) {
  if (min == null) return '–'
  const total = Math.round(min)
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

// Start point of the route as "47.69023° N, 122.40352° W" (5 decimals ≈ 1 m).
function formatStart([lon, lat]) {
  const fmt = (v, pos, neg) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? pos : neg}`
  return `${fmt(lat, 'N', 'S')}, ${fmt(lon, 'E', 'W')}`
}

export default function SwimCard({ swim, onZoom, onClose }) {
  const p = swim.properties
  return (
    <div className="card">
      <button className="close" onClick={onClose} aria-label="Close">
        ×
      </button>
      <h2>{p.name}</h2>
      <p className="muted">{formatDate(p.date)}</p>
      <div className="card-stats">
        <div>
          <span>{formatYards(p.distance_km)}</span>
          <small>Distance</small>
        </div>
        <div>
          <span>{formatDuration(p.duration_min)}</span>
          <small>Time</small>
        </div>
      </div>
      <p className="card-start">
        <small>Start</small>
        <code>{formatStart(swim.geometry.coordinates[0])}</code>
      </p>
      <div className="card-actions">
        <button className="button" onClick={() => onZoom(swim)}>
          Zoom to route
        </button>
        <a className="link" href={p.garmin_url} target="_blank" rel="noreferrer">
          View on Garmin Connect
        </a>
      </div>
    </div>
  )
}
