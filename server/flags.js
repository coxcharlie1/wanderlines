// Feature flags on the server, from Flagsmith (the same flags as src/flags.js).
// The server checks a flag too, so a feature that is off cannot be used by a
// direct request. The result is cached for CACHE_MS; without a Flagsmith key,
// or when Flagsmith cannot be reached, the VITE_FLAG_* value in .env is used.
const API = 'https://edge.api.flagsmith.com/api/v1/flags/'
const CACHE_MS = 30 * 1000
const TIMEOUT_MS = 3000

const FLAG_DEFS = {
  strava: { feature: 'strava_connect', envName: 'VITE_FLAG_STRAVA' },
}

let cache = null // { at, states: Map(feature name → enabled) }

async function flagStates(key) {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.states
  const res = await fetch(API, { headers: { 'X-Environment-Key': key }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`Flagsmith answered ${res.status}`)
  const states = new Map((await res.json()).map((s) => [s.feature?.name, s.enabled]))
  cache = { at: Date.now(), states }
  return states
}

export async function isEnabled(env, name) {
  const def = FLAG_DEFS[name]
  const fallback = env[def.envName] === 'true'
  const key = env.VITE_FLAGSMITH_ENVIRONMENT_KEY
  if (!key) return fallback
  try {
    const states = await flagStates(key)
    return states.has(def.feature) ? states.get(def.feature) : fallback
  } catch (err) {
    console.warn(`Feature flags: ${err.message}. Using the values in .env.`)
    return fallback
  }
}
