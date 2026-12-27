import { useEffect, useState } from 'react'
import { SPORTS, formatDistance, loadPhotos } from './data.js'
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

// Why the "Best routes" view shows this route.
function badgesOf(pick) {
  if (!pick) return []
  const badges = []
  if (pick.best) badges.push(pick.loop ? 'Fastest' : 'Personal best')
  if (pick.longest) badges.push('Longest')
  if (pick.stacked) badges.push('Under a faster route')
  if (pick.pinned) badges.push('Pinned')
  if (pick.hidden) badges.push('Hidden')
  return badges
}

// The photos of the activity (Strava only), loaded when the card opens.
function usePhotos(p) {
  const [photos, setPhotos] = useState([])
  useEffect(() => {
    setPhotos([])
    if (p.source !== 'strava' || !p.photo_count) return
    let live = true
    loadPhotos(p.id).then((list) => live && setPhotos(list))
    return () => {
      live = false
    }
  }, [p.id, p.source, p.photo_count])
  return photos
}

// All photos of the activity: one large photo, and a thumbnail for each photo
// under it. A click on a thumbnail shows it large; a click on the large photo
// opens it at full size (a video opens on Strava).
function PhotoGallery({ photos, activity }) {
  const [index, setIndex] = useState(0)
  useEffect(() => setIndex(0), [activity.id])
  if (!photos.length) return <div className="card-photos loading" />
  const current = photos[Math.min(index, photos.length - 1)]
  return (
    <div className="card-photos">
      <a
        className={`photo-main ${current.video ? 'video' : ''}`}
        href={current.video ? activity.source_url : current.url}
        target="_blank"
        rel="noreferrer"
      >
        <img src={current.url} alt={current.caption || activity.name} />
        {photos.length > 1 && (
          <span className="photo-count">
            {Math.min(index, photos.length - 1) + 1} / {photos.length}
          </span>
        )}
      </a>
      {photos.length > 1 && (
        <div className="photo-thumbs">
          {photos.map((ph, i) => (
            <button
              key={ph.url}
              className={`${i === index ? 'active' : ''} ${ph.video ? 'video' : ''}`}
              aria-label={`Photo ${i + 1}`}
              onClick={() => setIndex(i)}
            >
              <img src={ph.url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default function ActivityCard({ activity, pick, onToggleChoice, onZoom, onClose }) {
  const p = activity.properties
  const photos = usePhotos(p)
  const sport = SPORTS[p.activity_type] || SPORTS.other
  return (
    <div className="card">
      <button className="close" onClick={onClose} aria-label="Close">
        ×
      </button>
      {p.photo_count > 0 && <PhotoGallery photos={photos} activity={p} />}
      <p className="sport" style={{ '--sport': sport.color }}>
        <SportIcon sport={p.activity_type} size={14} /> {sport.label}
      </p>
      <h2>{p.name}</h2>
      {badgesOf(pick).length > 0 && (
        <p className="badges">
          {badgesOf(pick).map((b) => (
            <span key={b} className={`badge ${b === 'Hidden' || b === 'Under a faster route' ? 'off' : ''}`}>
              {b}
            </span>
          ))}
        </p>
      )}
      <p className="muted">{formatDate(p.date)}</p>
      <div className="card-stats">
        <div>
          <span>{formatDistance(p.distance_km, p.activity_type === 'swim' ? 'yd' : 'mi')}</span>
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
      {pick && onToggleChoice && (
        <div className="card-choices">
          <small>
            {pick.routesHere === 1 ? 'The only route at this place' : `1 of ${pick.routesHere} routes at this place`}
          </small>
          <div>
            <button className={pick.pinned ? 'toggle on' : 'toggle'} onClick={() => onToggleChoice(p.id, 'pinned')}>
              {pick.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button className={pick.hidden ? 'toggle on' : 'toggle'} onClick={() => onToggleChoice(p.id, 'hidden')}>
              {pick.hidden ? 'Unhide' : 'Hide'}
            </button>
          </div>
        </div>
      )}
      <div className="card-actions">
        <button className="button" onClick={() => onZoom(activity)}>
          Zoom to route
        </button>
        <a
          className={p.source === 'strava' ? 'link strava-link' : 'link'}
          href={p.source_url || p.garmin_url}
          target="_blank"
          rel="noreferrer"
        >
          {p.source === 'strava' ? 'View on Strava' : 'View on Garmin Connect'}
        </a>
      </div>
    </div>
  )
}
