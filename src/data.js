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

// The owner's route choices: { pinned: [id], hidden: [id] }.
export async function loadChoices() {
  const res = await fetch('/api/choices')
  if (!res.ok) throw new Error(`Could not load your route choices (${res.status}).`)
  return res.json()
}

export async function saveChoices(choices) {
  const res = await fetch('/api/choices', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(choices),
  })
  if (!res.ok) throw new Error(`Could not save your route choices (${res.status}).`)
  return res.json()
}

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

// ---------- Best routes ----------
// Activities of the same sport that start within SAME_PLACE_M of the first
// (oldest) activity of a group are one "location". For each location the
// "Best routes" view shows:
//   - the longest route, and
//   - the personal best: the fastest time among the routes whose distance is
//     within BEST_DISTANCE_SHARE of the longest one.
// Hidden routes take no part in the pick, so the next one takes their place.
// Pinned routes always show.
export const SAME_PLACE_M = 300
export const BEST_DISTANCE_SHARE = 0.9

function metersBetween([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371e3 * Math.asin(Math.sqrt(h))
}

// Returns Map(id -> { place, routesHere, longest, best, pinned, hidden, shown }).
export function pickRoutes(collection, choices = {}) {
  const pinned = new Set(choices.pinned)
  const hidden = new Set(choices.hidden)
  const byDate = [...collection.features].sort((a, b) => a.properties.date.localeCompare(b.properties.date))

  const places = []
  for (const f of byDate) {
    const start = f.geometry.coordinates[0]
    const sport = f.properties.activity_type
    let place = places.find((p) => p.sport === sport && metersBetween(p.start, start) <= SAME_PLACE_M)
    if (!place) places.push((place = { sport, start, features: [] }))
    place.features.push(f)
  }

  const info = new Map()
  places.forEach((place, index) => {
    const candidates = place.features.filter((f) => !hidden.has(f.properties.id))
    let longest = null
    for (const f of candidates) {
      if (!longest || (f.properties.distance_km || 0) > (longest.properties.distance_km || 0)) longest = f
    }
    let best = null
    if (longest) {
      const minKm = (longest.properties.distance_km || 0) * BEST_DISTANCE_SHARE
      for (const f of candidates) {
        const p = f.properties
        if ((p.distance_km || 0) < minKm || p.duration_min == null) continue
        if (!best || p.duration_min < best.properties.duration_min) best = f
      }
    }
    for (const f of place.features) {
      const id = f.properties.id
      const isLongest = f === longest
      const isBest = f === best
      const isPinned = pinned.has(id)
      info.set(id, {
        place: index,
        routesHere: place.features.length,
        longest: isLongest,
        best: isBest,
        pinned: isPinned,
        hidden: hidden.has(id),
        shown: isPinned || isLongest || isBest,
      })
    }
  })
  return info
}

export function filterShown(collection, picks) {
  return { ...collection, features: collection.features.filter((f) => picks.get(f.properties.id)?.shown) }
}
