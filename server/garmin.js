// Garmin Connect Personal API access and the /api/activities endpoint, as Vite
// server middleware. GARMIN_API_KEY is read here only and never sent to the
// browser.
import { readToken, saveToken, readActivityCache, saveActivityCache } from './storage.js'

const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
const PAGE_SIZE = 100 // the list endpoint fails above some page size; 100 works
const CONCURRENCY = 3 // parallel detail requests, to stay gentle on the API
const TOKEN_MARGIN_S = 60 * 60 // get a new token when less than 1 hour is left
const SIMPLIFY_TOLERANCE = 0.00003 // degrees, about 3 m

class RateLimitError extends Error {}
class AuthError extends Error {}

// ---------- Auth ----------

async function newToken(apiKey) {
  const res = await fetch(BASE + TOKEN_PATH, {
    method: 'POST',
    headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` },
  })
  if (res.status === 429) throw rateLimited()
  if (!res.ok) {
    throw new AuthError(
      `Garmin refused the API key (HTTP ${res.status}). It may be wrong or expired. ` +
        'Create a new key in Garmin Connect and put it in .env as GARMIN_API_KEY.',
    )
  }
  // The body is a raw JWT. Its "exp" claim gives the expiry (24 hours).
  const access_token = (await res.text()).trim()
  const { exp } = JSON.parse(Buffer.from(access_token.split('.')[1], 'base64url').toString())
  const token = { access_token, expires_at: exp }
  await saveToken(token)
  return token
}

async function getAccessToken(apiKey) {
  const token = await readToken()
  if (token && token.expires_at - TOKEN_MARGIN_S > Date.now() / 1000) return token.access_token
  return (await newToken(apiKey)).access_token
}

const rateLimited = () =>
  new RateLimitError('Garmin is limiting requests right now. Please wait a few minutes and refresh again.')

async function apiGet(token, path, attempt = 1) {
  const res = await fetch(BASE + path, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  })
  // Garmin sometimes times out (502/503/504); try again a few times.
  if (res.status >= 502 && res.status <= 504 && attempt < 3) {
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt))
    return apiGet(token, path, attempt + 1)
  }
  if (res.status === 429) throw rateLimited()
  if (res.status === 401) throw new AuthError('Garmin rejected the access token. Please refresh again.')
  if (!res.ok) throw new Error(`Garmin API error (HTTP ${res.status}) for ${path.split('?')[0]}.`)
  return res.json()
}

// ---------- Douglas-Peucker ----------

function perpDistSq([x, y], [x1, y1], [x2, y2]) {
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  let t = lenSq ? ((x - x1) * dx + (y - y1) * dy) / lenSq : 0
  t = Math.max(0, Math.min(1, t))
  const px = x1 + t * dx - x
  const py = y1 + t * dy - y
  return px * px + py * py
}

export function simplify(coords, tolerance = SIMPLIFY_TOLERANCE) {
  if (coords.length < 3) return coords
  const tolSq = tolerance * tolerance
  const keep = new Uint8Array(coords.length)
  keep[0] = keep[coords.length - 1] = 1
  const stack = [[0, coords.length - 1]]
  while (stack.length) {
    const [start, end] = stack.pop()
    let maxD = 0
    let index = -1
    for (let i = start + 1; i < end; i++) {
      const d = perpDistSq(coords[i], coords[start], coords[end])
      if (d > maxD) { maxD = d; index = i }
    }
    if (index !== -1 && maxD > tolSq) {
      keep[index] = 1
      stack.push([start, index], [index, end])
    }
  }
  return coords.filter((_, i) => keep[i])
}

// ---------- Activities ----------

// Garmin type keys (running, trail_running, cycling, road_biking, hiking,
// open_water_swimming, ...) grouped into the sports that the app shows.
export function sportOf(typeKey = '') {
  if (/swim/.test(typeKey)) return 'swim'
  if (/run/.test(typeKey)) return 'run'
  if (/cycl|bik|ride/.test(typeKey)) return 'ride'
  if (/hik|walk|trek|mountaineer/.test(typeKey)) return 'hike'
  return 'other'
}

const DEFAULT_NAMES = { swim: 'Swim', run: 'Run', ride: 'Ride', hike: 'Hike', other: 'Activity' }

// Activities that can have a route: a GPS start point, and not a multisport
// parent (it has no track of its own).
const hasRoute = (a) => a.startLatitude != null && a.activityType?.typeKey !== 'multi_sport'

async function listActivities(token) {
  const all = []
  for (let start = 0; ; start += PAGE_SIZE) {
    const page = await apiGet(
      token,
      `/activitylist-service/activities/search/activities?start=${start}&limit=${PAGE_SIZE}`,
    )
    all.push(...page)
    if (page.length < PAGE_SIZE) return all
  }
}

// The owner's name and picture, from the newest activity. The picture links
// are public S3 URLs, so the browser can load them without a login.
function profileOf(activities) {
  const a = activities[0]
  if (!a) return null
  return {
    name: a.ownerFullName || a.ownerDisplayName || null,
    image_url: a.ownerProfileImageUrlMedium || a.ownerProfileImageUrlSmall || null,
  }
}

async function trackFor(token, activityId) {
  const details = await apiGet(
    token,
    `/activity-service/activity/${activityId}/details?maxChartSize=1&maxPolylineSize=4000`,
  )
  const points = details.geoPolylineDTO?.polyline || []
  return simplify(
    points
      .filter((p) => p.valid !== false && Number.isFinite(p.lat) && Number.isFinite(p.lon))
      .map((p) => [p.lon, p.lat]),
  )
}

function toFeature(a, coordinates) {
  // startTimeGMT looks like "2026-11-26 15:23:03"
  const date = a.startTimeGMT ? `${a.startTimeGMT.replace(' ', 'T')}Z` : a.startTimeLocal
  const seconds = a.movingDuration ?? a.duration
  const sport = sportOf(a.activityType?.typeKey)
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates },
    properties: {
      id: String(a.activityId),
      name: a.activityName || DEFAULT_NAMES[sport],
      date,
      distance_km: a.distance == null ? null : Math.round(a.distance) / 1000,
      duration_min: seconds == null ? null : Math.round((seconds / 60) * 10) / 10,
      activity_type: sport,
      visibility: 'private',
      owner_id: 'me',
      garmin_url: `https://connect.garmin.com/modern/activity/${a.activityId}`,
    },
  }
}

// Fetches the activity list, and the GPS track only for activities not in the
// cache. Progress is saved even when Garmin stops us part of the way. An
// activity whose track still fails after the retries is skipped and tried
// again next time.
async function fetchActivities(apiKey) {
  const token = await getAccessToken(apiKey)
  const listed = await listActivities(token)
  const profile = profileOf(listed)
  const activities = listed.filter(hasRoute)

  const cached = await readActivityCache()
  const known = new Map(cached?.activities.features.map((f) => [f.properties.id, f]) || [])
  const noGps = new Set(cached?.no_gps || [])

  const todo = activities.filter((a) => {
    const id = String(a.activityId)
    return !known.has(id) && !noGps.has(id)
  })

  let failure = null
  let skipped = 0
  let next = 0
  async function worker() {
    while (next < todo.length && !failure) {
      const a = todo[next++]
      try {
        const coords = await trackFor(token, a.activityId)
        if (coords.length >= 2) known.set(String(a.activityId), toFeature(a, coords))
        else noGps.add(String(a.activityId))
      } catch (err) {
        if (err instanceof RateLimitError || err instanceof AuthError) failure = err
        else { skipped++; console.warn(`Skipped activity ${a.activityId}: ${err.message}`) }
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker))

  // Keep the order of the activity list (newest first), with fresh metadata.
  const features = activities
    .filter((a) => known.has(String(a.activityId)))
    .map((a, i) => ({ ...toFeature(a, known.get(String(a.activityId)).geometry.coordinates), id: i }))

  const cache = {
    fetched_at: new Date().toISOString(),
    profile,
    no_gps: [...noGps],
    activities: { type: 'FeatureCollection', features },
  }
  await saveActivityCache(cache)
  if (failure) throw failure
  return { ...cache, skipped }
}

// ---------- HTTP ----------

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

export function garminMiddleware(env) {
  let running = null // one fetch at a time

  return async (req, res, next) => {
    if (req.url.split('?')[0] !== '/api/activities') return next()
    try {
      if (!env.GARMIN_API_KEY) {
        throw new AuthError('Set GARMIN_API_KEY in .env, then restart the server.')
      }
      if (req.method !== 'POST') {
        const cache = await readActivityCache()
        if (cache) {
          return send(res, 200, {
            fetched_at: cache.fetched_at,
            profile: cache.profile,
            activities: cache.activities,
          })
        }
      }
      running ||= fetchActivities(env.GARMIN_API_KEY).finally(() => { running = null })
      const cache = await running
      const warning = cache.skipped
        ? `Garmin did not send the route of ${cache.skipped} activities. Refresh later to try again.`
        : undefined
      return send(res, 200, {
        fetched_at: cache.fetched_at,
        profile: cache.profile,
        activities: cache.activities,
        warning,
      })
    } catch (err) {
      if (err instanceof RateLimitError) return send(res, 429, { error: err.message })
      if (err instanceof AuthError) return send(res, 401, { error: err.message })
      console.error(err)
      return send(res, 502, { error: err.message || 'Server error' })
    }
  }
}
