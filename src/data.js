// All browser-side data access goes through this module.

async function request(method) {
  const res = await fetch('/api/swims', { method })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status}).`)
    err.rateLimited = res.status === 429
    throw err
  }
  return body // { fetched_at, swims }
}

export const loadSwims = () => request('GET')
export const refreshSwims = () => request('POST')

// One start point per swim, for the clustered markers.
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

// Distances are stored in km (distance_km) and shown in yards.
const YARDS_PER_KM = 1093.6133
export const formatYards = (km) =>
  km == null ? '–' : `${Math.round(km * YARDS_PER_KM).toLocaleString()} yd`

export function computeStats(collection) {
  const fs = collection.features
  // A "location" is a ~1 km grid cell around the swim's start point.
  const locations = new Set(
    fs.map((f) => f.geometry.coordinates[0].map((c) => c.toFixed(2)).join(',')),
  )
  return {
    swims: fs.length,
    distanceKm: fs.reduce((sum, f) => sum + (f.properties.distance_km || 0), 0),
    locations: locations.size,
  }
}
