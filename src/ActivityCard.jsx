import { SPORTS, formatDistance } from './data.js'
import SportIcon from './SportIcon.jsx'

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

export default function ActivityCard({ activity, onZoom, onClose }) {
  const p = activity.properties
  const sport = SPORTS[p.activity_type] || SPORTS.other
  return (
    <div className="card">
      <button className="close" onClick={onClose} aria-label="Close">
        ×
      </button>
      <p className="sport" style={{ '--sport': sport.color }}>
        <SportIcon sport={p.activity_type} size={14} /> {sport.label}
      </p>
      <h2>{p.name}</h2>
      <p className="muted">{formatDate(p.date)}</p>
      <div className="card-stats">
        <div>
          <span>{formatDistance(p.distance_km, p.activity_type)}</span>
          <small>Distance</small>
        </div>
        <div>
          <span>{formatDuration(p.duration_min)}</span>
          <small>Time</small>
        </div>
      </div>
      <p className="card-start">
        <small>Start</small>
        <code>{formatStart(activity.geometry.coordinates[0])}</code>
      </p>
      <div className="card-actions">
        <button className="button" onClick={() => onZoom(activity)}>
          Zoom to route
        </button>
        <a className="link" href={p.garmin_url} target="_blank" rel="noreferrer">
          View on Garmin Connect
        </a>
      </div>
    </div>
  )
}
