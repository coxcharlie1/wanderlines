// "Connect with Strava": OAuth login, token refresh and the athlete's
// activities, as Vite server middleware. STRAVA_CLIENT_SECRET is read here only
// and never sent to the browser.
//
// Routes:
//   GET  /api/strava/login       → redirect to Strava's consent page
//   GET  /api/strava/callback    → Strava redirects here; saves the tokens
//   GET  /api/strava/activities  → the athlete's activities (cache or fetch)
//   POST /api/strava/activities  → fetch new activities since the last fetch
//   GET  /api/strava/photos/:id  → the photos of one activity
//   POST /api/strava/logout      → forget this browser's session
import { randomBytes } from 'node:crypto'
import { simplify } from './garmin.js'
import { isEnabled } from './flags.js'
import {
  readStravaSessions,
  saveStravaSessions,
  readStravaAthlete,
  saveStravaAthlete,
  readStravaActivities,
  saveStravaActivities,
} from './storage.js'

const AUTHORIZE_URL = 'https://www.strava.com/oauth/authorize'
const TOKEN_URL = 'https://www.strava.com/oauth/token'
const API = 'https://www.strava.com/api/v3'
const SCOPE = 'read,activity:read_all'
const PAGE_SIZE = 200 // the most that Strava allows
const TOKEN_MARGIN_S = 60 * 60 // refresh when less than 1 hour is left
// Strava's API Policy (6.2) allows a cache of at most 7 days. After that, the
// app loads all activities from Strava again.
const CACHE_MAX_MS = 7 * 24 * 60 * 60 * 1000
const DETAIL_CONCURRENCY = 3 // parallel requests for routes that the list leaves out
const PHOTO_SIZE = 600 // px
const SESSION_COOKIE = 'wl_strava'
const STATE_COOKIE = 'wl_strava_state'

class AuthError extends Error {}
class RateLimitError extends Error {}

// ---------- HTTP helpers ----------

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function redirect(res, location, cookies = []) {
  res.statusCode = 302
  if (cookies.length) res.setHeader('Set-Cookie', cookies)
  res.setHeader('Location', location)
  res.end()
}

function cookiesOf(req) {
  const out = {}
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

const cookie = (name, value, maxAgeS) =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}`

function originOf(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http'
  return `${proto}://${req.headers.host}`
}

// ---------- Tokens ----------

async function tokenRequest(env, params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...params }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new AuthError(body.message || `Strava login failed (${res.status}).`)
  return body
}

// A valid access token for the athlete; refreshes it when needed.
async function accessTokenFor(env, athlete) {
  if (athlete.expires_at - TOKEN_MARGIN_S > Date.now() / 1000) return athlete.access_token
  const t = await tokenRequest(env, { grant_type: 'refresh_token', refresh_token: athlete.refresh_token })
  Object.assign(athlete, { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at })
  await saveStravaAthlete(athlete.id, athlete)
  return athlete.access_token
}

async function apiGet(token, path) {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } })
  if (res.status === 429) throw new RateLimitError('Strava says: too many requests. Wait 15 minutes, then refresh.')
  if (res.status === 401) throw new AuthError('Strava access ended. Connect with Strava again.')
  if (!res.ok) throw new Error(`Strava request failed (${res.status}).`)
  return res.json()
}

// ---------- Activities ----------

// Strava sport_type values grouped into the sports that the app shows.
export function sportOf(type = '') {
  if (/Swim/.test(type)) return 'swim'
  if (/Run/.test(type)) return 'run'
  if (/Ride|Velomobile|Handcycle/.test(type)) return 'ride'
  if (/Hike|Walk/.test(type)) return 'hike'
  return 'other'
}

// Google encoded polyline (precision 5) → [[lon, lat], ...]
export function decodePolyline(str) {
  const coords = []
  let i = 0
  let lat = 0
  let lon = 0
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0
      let result = 0
      let b
      do {
        b = str.charCodeAt(i++) - 63
        result |= (b & 0x1f) << shift
        shift += 5
      } while (b >= 0x20)
      const delta = result & 1 ? ~(result >> 1) : result >> 1
      if (axis === 0) lat += delta
      else lon += delta
    }
    coords.push([lon / 1e5, lat / 1e5])
  }
  return coords
}

// Some watches (for example Garmin Swim 2) give an activity GPS data, but the
// activity list has no route line for it. Its own page has the route.
const routeMissing = (a) =>
  !a.map?.summary_polyline && !a.trainer && !a.manual && !/Virtual/.test(a.sport_type || a.type || '')

function toFeature(a, polyline = a.map?.summary_polyline) {
  const coordinates = simplify(decodePolyline(polyline || ''))
  if (coordinates.length < 2) return null
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates },
    properties: {
      id: String(a.id),
      name: a.name,
      date: a.start_date,
      distance_km: a.distance == null ? null : Math.round(a.distance) / 1000,
      duration_min: a.moving_time == null ? null : Math.round((a.moving_time / 60) * 10) / 10,
      activity_type: sportOf(a.sport_type || a.type),
      visibility: a.private ? 'private' : 'public',
      owner_id: String(a.athlete?.id ?? ''),
      source: 'strava',
      source_url: `https://www.strava.com/activities/${a.id}`,
      photo_count: a.total_photo_count || 0,
    },
  }
}

async function listActivities(token, afterEpochS) {
  const all = []
  for (let page = 1; ; page++) {
    const after = afterEpochS ? `&after=${afterEpochS}` : ''
    const batch = await apiGet(token, `/athlete/activities?per_page=${PAGE_SIZE}&page=${page}${after}`)
    all.push(...batch)
    if (batch.length < PAGE_SIZE) return all
  }
}

// Route lines for listed activities that have none: from each activity's own
// page, 3 at a time. Known results come from `known` ({ id: polyline | '' }).
// Stops early on a rate limit; the rest is tried on the next refresh.
async function missingRoutes(token, activities, known) {
  const routes = {}
  const todo = []
  for (const a of activities.filter(routeMissing)) {
    if (known[a.id] !== undefined) routes[a.id] = known[a.id]
    else todo.push(a)
  }
  let limited = false
  let next = 0
  async function worker() {
    while (!limited && next < todo.length) {
      const a = todo[next++]
      try {
        const detail = await apiGet(token, `/activities/${a.id}`)
        routes[a.id] = detail.map?.polyline || detail.map?.summary_polyline || ''
      } catch (err) {
        if (err instanceof RateLimitError) limited = true
        else console.warn(`Strava activity ${a.id}: ${err.message}`)
      }
    }
  }
  await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, worker))
  const left = todo.filter((a) => routes[a.id] === undefined).length
  return { routes, left }
}

// Loads all activities, or only the new ones when `incremental` and the
// cache is fresh enough.
async function fetchActivities(env, athlete, { incremental }) {
  const token = await accessTokenFor(env, athlete)
  const cache = await readStravaActivities(athlete.id)
  const fresh = cache && Date.now() - Date.parse(cache.full_fetch_at) < CACHE_MAX_MS
  const knownRoutes = fresh ? cache.detail_routes || {} : {}
  let listed
  let kept = []
  let fullFetchAt
  if (incremental && fresh) {
    const latest = cache.activities.features.reduce((m, f) => (f.properties.date > m ? f.properties.date : m), '')
    const after = latest ? Math.floor(Date.parse(latest) / 1000) : 0
    listed = await listActivities(token, after)
    kept = cache.activities.features
    // Activities whose route was not loaded last time: list them again.
    const retry = new Set(cache.missing_ids || [])
    if (retry.size) listed.push(...(cache.missing_activities || []).filter((a) => retry.has(String(a.id))))
    fullFetchAt = cache.full_fetch_at
  } else {
    listed = await listActivities(token)
    fullFetchAt = new Date().toISOString()
  }
  const { routes, left } = await missingRoutes(token, listed, knownRoutes)
  const detailRoutes = { ...knownRoutes, ...routes }
  const added = listed.map((a) => toFeature(a, routeMissing(a) ? routes[a.id] : undefined)).filter(Boolean)
  const byId = new Map(kept.map((f) => [f.properties.id, f]))
  for (const f of added) byId.set(f.properties.id, f)
  const features = [...byId.values()].sort((a, b) => b.properties.date.localeCompare(a.properties.date))
  const missing = listed.filter((a) => routeMissing(a) && routes[a.id] === undefined)
  const result = {
    fetched_at: new Date().toISOString(),
    full_fetch_at: fullFetchAt,
    profile: athlete.profile,
    activities: { type: 'FeatureCollection', features },
    detail_routes: detailRoutes,
    missing_ids: missing.map((a) => String(a.id)),
    missing_activities: missing,
    warning: left
      ? `Strava limits the requests. ${left} routes are still missing. Refresh in 15 minutes to load them.`
      : undefined,
  }
  await saveStravaActivities(athlete.id, result)
  return result
}

async function photosOf(token, id) {
  const list = await apiGet(token, `/activities/${encodeURIComponent(id)}/photos?size=${PHOTO_SIZE}&photo_sources=true`)
  return (Array.isArray(list) ? list : [])
    .map((p) => ({
      url: p.urls?.[PHOTO_SIZE] || Object.values(p.urls || {}).pop(),
      caption: p.caption || '',
      video: p.type === 2 || Boolean(p.video_url), // the url is then the video's still image
    }))
    .filter((p) => p.url)
}

// ---------- Middleware ----------

async function athleteOf(req) {
  const sid = cookiesOf(req)[SESSION_COOKIE]
  if (!sid) return null
  const athleteId = (await readStravaSessions())[sid]
  return athleteId ? readStravaAthlete(athleteId) : null
}

export function stravaMiddleware(env) {
  const running = new Map() // athlete id → fetch in progress

  return async (req, res, next) => {
    const url = new URL(req.url, 'http://x')
    if (!url.pathname.startsWith('/api/strava/')) return next()
    const route = url.pathname.slice('/api/strava/'.length)
    try {
      if (!(await isEnabled(env, 'strava'))) return send(res, 404, { error: 'Strava is not turned on.' })
      if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET) {
        throw new AuthError('Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET in .env, then restart the server.')
      }

      if (route === 'login' && req.method === 'GET') {
        const state = randomBytes(16).toString('hex')
        const params = new URLSearchParams({
          client_id: env.STRAVA_CLIENT_ID,
          redirect_uri: `${originOf(req)}/api/strava/callback`,
          response_type: 'code',
          approval_prompt: 'auto',
          scope: SCOPE,
          state,
        })
        return redirect(res, `${AUTHORIZE_URL}?${params}`, [cookie(STATE_COOKIE, state, 600)])
      }

      if (route === 'callback' && req.method === 'GET') {
        const expected = cookiesOf(req)[STATE_COOKIE]
        const clearState = cookie(STATE_COOKIE, '', 0)
        if (url.searchParams.get('error')) return redirect(res, '/?strava=denied', [clearState])
        if (!expected || url.searchParams.get('state') !== expected) {
          return redirect(res, '/?strava=error', [clearState])
        }
        if (!(url.searchParams.get('scope') || '').includes('activity:read')) {
          return redirect(res, '/?strava=scope', [clearState])
        }
        const t = await tokenRequest(env, { grant_type: 'authorization_code', code: url.searchParams.get('code') })
        const a = t.athlete
        const athlete = {
          id: String(a.id),
          access_token: t.access_token,
          refresh_token: t.refresh_token,
          expires_at: t.expires_at,
          profile: { name: [a.firstname, a.lastname].filter(Boolean).join(' '), image_url: a.profile_medium || null },
        }
        await saveStravaAthlete(athlete.id, athlete)
        const sid = randomBytes(32).toString('hex')
        const sessions = await readStravaSessions()
        sessions[sid] = athlete.id
        await saveStravaSessions(sessions)
        return redirect(res, '/?source=strava', [clearState, cookie(SESSION_COOKIE, sid, 60 * 60 * 24 * 180)])
      }

      if (route === 'logout' && req.method === 'POST') {
        const sid = cookiesOf(req)[SESSION_COOKIE]
        if (sid) {
          const sessions = await readStravaSessions()
          delete sessions[sid]
          await saveStravaSessions(sessions)
        }
        res.setHeader('Set-Cookie', cookie(SESSION_COOKIE, '', 0))
        return send(res, 200, { ok: true })
      }

      if (route === 'activities') {
        const athlete = await athleteOf(req)
        if (!athlete) return send(res, 401, { error: 'Connect with Strava to see your globe.', connect: true })
        if (req.method === 'GET') {
          const cache = await readStravaActivities(athlete.id)
          if (cache && Date.now() - Date.parse(cache.full_fetch_at) < CACHE_MAX_MS) {
            return send(res, 200, { fetched_at: cache.fetched_at, profile: cache.profile, activities: cache.activities })
          }
        }
        if (!running.has(athlete.id)) {
          running.set(
            athlete.id,
            fetchActivities(env, athlete, { incremental: req.method === 'POST' }).finally(() =>
              running.delete(athlete.id),
            ),
          )
        }
        const result = await running.get(athlete.id)
        return send(res, 200, {
          fetched_at: result.fetched_at,
          profile: result.profile,
          activities: result.activities,
          warning: result.warning,
        })
      }

      if (route.startsWith('photos/') && req.method === 'GET') {
        const athlete = await athleteOf(req)
        if (!athlete) return send(res, 401, { error: 'Connect with Strava first.', connect: true })
        const id = route.slice('photos/'.length)
        if (!/^\d+$/.test(id)) return send(res, 400, { error: 'Bad activity id.' })
        return send(res, 200, { photos: await photosOf(await accessTokenFor(env, athlete), id) })
      }

      return send(res, 404, { error: 'Unknown Strava route.' })
    } catch (err) {
      if (err instanceof RateLimitError) return send(res, 429, { error: err.message })
      if (err instanceof AuthError) return send(res, 401, { error: err.message, connect: true })
      console.error(err)
      return send(res, 502, { error: err.message || 'Server error' })
    }
  }
}
