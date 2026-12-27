// All browser-side data access goes through this module.

// Where the activities come from: your own Garmin account, or the Strava
// account of the athlete who connected.
export const SOURCES = {
  garmin: { label: 'Garmin', url: '/api/activities' },
  strava: { label: 'Strava', url: '/api/strava/activities' },
}

async function request(source, method) {
  const res = await fetch(SOURCES[source].url, { method })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(body.error || `Request failed (${res.status}).`)
    err.rateLimited = res.status === 429
    err.connect = Boolean(body.connect) // the athlete must connect with Strava
    throw err
  }
  return body // { fetched_at, profile, activities, warning? }
}

export const loadActivities = (source = 'garmin') => request(source, 'GET')
export const refreshActivities = (source = 'garmin') => request(source, 'POST')
export const stravaLogout = () => fetch('/api/strava/logout', { method: 'POST' })

// The photos of a Strava activity: [{ url, caption }].
export async function loadPhotos(id) {
  const res = await fetch(`/api/strava/photos/${encodeURIComponent(id)}`)
  if (!res.ok) return []
  return (await res.json()).photos || []
}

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
  run: { label: 'Run', noun: ['run', 'runs'], color: '#ff8a3d' },
  ride: { label: 'Ride', noun: ['ride', 'rides'], color: '#ffd23f' },
  hike: { label: 'Hike', noun: ['hike', 'hikes'], color: '#5ee08a' },
  swim: { label: 'Swim', noun: ['swim', 'swims'], color: '#3ee0ff' },
  other: { label: 'Other', noun: ['activity', 'activities'], color: '#c79bff' },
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

// A start and a finish point per route. When the route ends within
// LOOP_END_M of its start, one "loop" point stands for both.
const LOOP_END_M = 60

export function toRouteEnds(collection) {
  const features = []
  for (const f of collection.features) {
    const coords = f.geometry.coordinates
    const start = coords[0]
    const end = coords[coords.length - 1]
    const props = { id: f.properties.id, activity_type: f.properties.activity_type }
    if (metersBetween(start, end) <= LOOP_END_M) {
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: start }, properties: { ...props, end: 'loop' } })
    } else {
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: start }, properties: { ...props, end: 'start' } })
      features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: end }, properties: { ...props, end: 'finish' } })
    }
  }
  return { type: 'FeatureCollection', features }
}

export function filterBySport(collection, sport) {
  if (sport === 'all') return collection
  return { ...collection, features: collection.features.filter((f) => f.properties.activity_type === sport) }
}

// Distances are stored in km (distance_km) and show in miles. Short distances
// get two decimals. Pass `unit: 'yd'` to show yards (a single swim).
const MILES_PER_KM = 0.621371
const YARDS_PER_KM = 1093.6133

export function formatDistance(km, unit = 'mi') {
  if (km == null) return '–'
  if (unit === 'yd') return `${Math.round(km * YARDS_PER_KM).toLocaleString()} yd`
  const mi = km * MILES_PER_KM
  const digits = mi < 2 ? 2 : mi < 100 ? 1 : 0
  return `${mi.toLocaleString(undefined, { maximumFractionDigits: digits })} mi`
}

// A "location" is all activities that start within LOCATION_M of the first
// (oldest) activity there. Sorted by the number of activities, most first.
export const LOCATION_M = 1000

export function groupLocations(collection) {
  const byDate = [...collection.features].sort((a, b) => a.properties.date.localeCompare(b.properties.date))
  const locations = []
  for (const f of byDate) {
    const start = f.geometry.coordinates[0]
    let loc = locations.find((l) => metersBetween(l.center, start) <= LOCATION_M)
    if (!loc) locations.push((loc = { center: start, count: 0, distanceKm: 0 }))
    loc.count++
    loc.distanceKm += f.properties.distance_km || 0
  }
  return locations.sort((a, b) => b.count - a.count)
}

export function computeStats(collection) {
  const fs = collection.features
  const bySport = {}
  for (const f of fs) bySport[f.properties.activity_type] = (bySport[f.properties.activity_type] || 0) + 1
  return {
    count: fs.length,
    distanceKm: fs.reduce((sum, f) => sum + (f.properties.distance_km || 0), 0),
    locations: groupLocations(collection),
    bySport,
  }
}

// ---------- Best routes ----------
// Activities of the same sport that start within SAME_PLACE_M and end within
// SAME_PLACE_M of the first (oldest) activity of a group are one "place". A
// route to a new area thus gets its own place, even from a known start.
// The "Best routes" view shows:
//   - for a loop or an out-and-back place (it ends where it started): only the
//     fastest route, by average pace;
//   - for a one-way place: the longest route and the personal best, which is
//     the fastest time among the routes whose distance is within
//     BEST_DISTANCE_SHARE of the longest one.
// Then routes that lie on top of a faster route of the same sport (at least
// STACKED_SHARE of their points within STACKED_M of it) are left out, so the
// globe shows no stacked lines.
// Hidden routes take no part in the pick, so the next one takes their place.
// Pinned routes always show.
export const SAME_PLACE_M = 300
export const BEST_DISTANCE_SHARE = 0.9
export const STACKED_M = 100
export const STACKED_SHARE = 0.8
const STACK_SAMPLES = 30

function metersBetween([lon1, lat1], [lon2, lat2]) {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6371e3 * Math.asin(Math.sqrt(h))
}

// Minutes per km; Infinity when the time or distance is not known.
function paceOf(f) {
  const { duration_min: min, distance_km: km } = f.properties
  return min != null && km > 0 ? min / km : Infinity
}

// Flat x/y in meters, good enough for the distances between nearby routes.
function toMeters([lon, lat]) {
  return [lon * 111320 * Math.cos((lat * Math.PI) / 180), lat * 110540]
}

function distanceToSegment([px, py], [ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - ax - t * dx, py - ay - t * dy)
}

// Share of the sample points of `a` that lie within STACKED_M of line `b`.
function coveredShare(samples, line) {
  let near = 0
  for (const p of samples) {
    for (let i = 1; i < line.length; i++) {
      if (distanceToSegment(p, line[i - 1], line[i]) <= STACKED_M) {
        near++
        break
      }
    }
  }
  return near / samples.length
}

function samplesOf(line) {
  const out = []
  for (let i = 0; i < STACK_SAMPLES; i++) out.push(line[Math.round((i * (line.length - 1)) / (STACK_SAMPLES - 1))])
  return out
}

// Returns Map(id -> { place, loop, routesHere, longest, best, stacked, pinned, hidden, shown }).
export function pickRoutes(collection, choices = {}) {
  const pinned = new Set(choices.pinned)
  const hidden = new Set(choices.hidden)
  const byDate = [...collection.features].sort((a, b) => a.properties.date.localeCompare(b.properties.date))

  const places = []
  for (const f of byDate) {
    const coords = f.geometry.coordinates
    const start = coords[0]
    const end = coords[coords.length - 1]
    const sport = f.properties.activity_type
    let place = places.find(
      (p) =>
        p.sport === sport &&
        metersBetween(p.start, start) <= SAME_PLACE_M &&
        metersBetween(p.end, end) <= SAME_PLACE_M,
    )
    if (!place) {
      const loop = metersBetween(start, end) <= SAME_PLACE_M
      places.push((place = { sport, start, end, loop, features: [] }))
    }
    place.features.push(f)
  }

  const info = new Map()
  const picked = [] // routes the rules chose, before the stacked check
  places.forEach((place, index) => {
    const candidates = place.features.filter((f) => !hidden.has(f.properties.id))
    let longest = null
    for (const f of candidates) {
      if (!longest || (f.properties.distance_km || 0) > (longest.properties.distance_km || 0)) longest = f
    }
    let best = null
    if (place.loop) {
      for (const f of candidates) if (paceOf(f) < (best ? paceOf(best) : Infinity)) best = f
    } else if (longest) {
      const minKm = (longest.properties.distance_km || 0) * BEST_DISTANCE_SHARE
      for (const f of candidates) {
        const p = f.properties
        if ((p.distance_km || 0) < minKm || p.duration_min == null) continue
        if (!best || p.duration_min < best.properties.duration_min) best = f
      }
    }
    best ||= longest // no times known: the longest stands in
    for (const f of place.features) {
      const id = f.properties.id
      const isLongest = f === longest
      const isBest = f === best
      const chosen = isBest || (isLongest && !place.loop)
      if (chosen && !pinned.has(id)) picked.push(f)
      info.set(id, {
        place: index,
        loop: place.loop,
        routesHere: place.features.length,
        longest: isLongest && !place.loop,
        best: isBest,
        stacked: false,
        pinned: pinned.has(id),
        hidden: hidden.has(id),
        shown: pinned.has(id) || chosen,
      })
    }
  })

  // Leave out a chosen route that lies on top of a faster shown route.
  const kept = collection.features
    .filter((f) => pinned.has(f.properties.id))
    .map((f) => ({ f, line: f.geometry.coordinates.map(toMeters) }))
  picked.sort((a, b) => paceOf(a) - paceOf(b))
  for (const f of picked) {
    const line = f.geometry.coordinates.map(toMeters)
    const samples = samplesOf(line)
    const sport = f.properties.activity_type
    const onTop = kept.some(
      (k) =>
        k.f.properties.activity_type === sport &&
        metersBetween(k.f.geometry.coordinates[0], f.geometry.coordinates[0]) < 50_000 &&
        coveredShare(samples, k.line) >= STACKED_SHARE,
    )
    if (onTop) Object.assign(info.get(f.properties.id), { stacked: true, shown: false })
    else kept.push({ f, line })
  }
  return info
}

export function filterShown(collection, picks) {
  return { ...collection, features: collection.features.filter((f) => picks.get(f.properties.id)?.shown) }
}
