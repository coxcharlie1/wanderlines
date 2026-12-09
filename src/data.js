// All browser-side data access goes through this module.

async function request(method) {
  const res = await fetch('/api/activities', { method })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status}).`)
    err.rateLimited = res.status === 429
    throw err
  }
  return body // { fetched_at, profile, activities, warning? }
}

export const loadActivities = () => request('GET')
export const refreshActivities = () => request('POST')

// The sports, in the order the filter shows them. `activity_type` holds the key.
export const SPORTS = {
  run: { label: 'Run', color: '#ff8a3d' },
  ride: { label: 'Ride', color: '#ffd23f' },
  hike: { label: 'Hike', color: '#5ee08a' },
  swim: { label: 'Swim', color: '#3ee0ff' },
  other: { label: 'Other', color: '#c79bff' },
}

// A Mapbox expression that gives the color of a feature's sport.
export const sportColorExpression = [
  'match',
  ['get', 'activity_type'],
  ...Object.entries(SPORTS).flatMap(([key, s]) => [key, s.color]),
  SPORTS.other.color,
]

// One start point per activity, for the clustered markers.
export function toStartPoints(collection) {
  return {
    type: 'FeatureCollection',
    features: collection.features.map((f) => ({
      type: 'Feature',
      id: f.id,
      geometry: { type: 'Point', coordinates: f.geometry.coordinates[0] },
      properties: f.properties,
    })),
  }
}

export function filterBySport(collection, sport) {
  if (sport === 'all') return collection
  return { ...collection, features: collection.features.filter((f) => f.properties.activity_type === sport) }
}

// Distances are stored in km (distance_km). Swims show in yards; everything
// else shows in miles.
const YARDS_PER_KM = 1093.6133
const MILES_PER_KM = 0.621371

export function formatDistance(km, sport) {
  if (km == null) return '–'
  if (sport === 'swim') return `${Math.round(km * YARDS_PER_KM).toLocaleString()} yd`
  const mi = km * MILES_PER_KM
  return `${mi.toLocaleString(undefined, { maximumFractionDigits: mi < 100 ? 1 : 0 })} mi`
}

export function computeStats(collection) {
  const fs = collection.features
  // A "location" is a ~1 km grid cell around the activity's start point.
  const locations = new Set(
    fs.map((f) => f.geometry.coordinates[0].map((c) => c.toFixed(2)).join(',')),
  )
  const bySport = {}
  for (const f of fs) bySport[f.properties.activity_type] = (bySport[f.properties.activity_type] || 0) + 1
  return {
    count: fs.length,
    distanceKm: fs.reduce((sum, f) => sum + (f.properties.distance_km || 0), 0),
    locations: locations.size,
    bySport,
  }
}
