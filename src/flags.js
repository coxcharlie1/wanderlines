// Feature flags, controlled in Flagsmith (https://app.flagsmith.com). Turn a
// flag on or off there, then reload the page: no code change or restart.
//
// - VITE_FLAGSMITH_ENVIRONMENT_KEY in .env is the Flagsmith client-side
//   environment key. It is public by design, so the browser can have it.
// - Without the key, or when Flagsmith cannot be reached, each flag uses its
//   VITE_FLAG_* value in .env.
//
// main.jsx calls loadFlags() before the app starts, so FLAGS is ready then.
const KEY = import.meta.env.VITE_FLAGSMITH_ENVIRONMENT_KEY
const API = 'https://edge.api.flagsmith.com/api/v1/flags/'
const TIMEOUT_MS = 3000

// App name → Flagsmith feature name, and the fallback value.
const FLAG_DEFS = {
  // "Connect with Strava": other athletes see their own globe.
  strava: { feature: 'strava_connect', fallback: import.meta.env.VITE_FLAG_STRAVA === 'true' },
}

export const FLAGS = Object.fromEntries(Object.entries(FLAG_DEFS).map(([k, d]) => [k, d.fallback]))

export async function loadFlags() {
  if (!KEY) return FLAGS
  try {
    const res = await fetch(API, {
      headers: { 'X-Environment-Key': KEY },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Flagsmith answered ${res.status}`)
    const states = new Map((await res.json()).map((s) => [s.feature?.name, s.enabled]))
    for (const [name, def] of Object.entries(FLAG_DEFS)) {
      if (states.has(def.feature)) FLAGS[name] = states.get(def.feature)
    }
  } catch (err) {
    console.warn(`Feature flags: ${err.message}. Using the values in .env.`)
  }
  return FLAGS
}
