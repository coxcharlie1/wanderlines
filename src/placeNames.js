// Place names from coordinates, with Mapbox (the token that draws the map).
// - Land sports: the neighborhood or town (Geocoding API v6, reverse), for
//   example "Green Lake, Seattle".
// - Swims: the nearest named park or beach (Tilequery API on Mapbox
//   Streets), for example "Golden Gardens Park, Seattle". Without one, the
//   neighborhood or town.
// The names are cached in localStorage, so each place is looked up only once.
const TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
const CACHE_PREFIX = 'wanderlines:place2:' // new prefix: the results now have `town`
const WATER_RADIUS_M = 600
const WATER_TYPES = new Set(['Beach', 'Park', 'Nature Reserve'])
const pending = new Map()

// Returns a promise of { name, area, town }.
export function placeName([lon, lat], sport) {
  const kind = sport === 'swim' ? 'water' : 'land'
  const key = `${kind}:${lon.toFixed(3)},${lat.toFixed(3)}`
  const cached = localStorage.getItem(CACHE_PREFIX + key)
  if (cached) return Promise.resolve(JSON.parse(cached))
  if (!pending.has(key)) pending.set(key, lookUp(lon, lat, kind, key))
  return pending.get(key)
}

async function getJson(url) {
  const res = await fetch(`${url}&access_token=${TOKEN}`)
  if (!res.ok) throw new Error(`Mapbox lookup failed (${res.status})`)
  return res.json()
}

async function areaName(lon, lat) {
  const json = await getJson(
    `https://api.mapbox.com/search/geocode/v6/reverse?longitude=${lon}&latitude=${lat}&types=neighborhood,locality,place`,
  )
  const props = json.features?.[0]?.properties
  if (!props) return null
  const area = [props.context?.place?.name, props.context?.region?.name].find((n) => n && n !== props.name) || ''
  // The town: for a neighborhood its town, for a town itself.
  const town = props.context?.place?.name || props.name
  return { name: props.name, area, town }
}

async function waterName(lon, lat) {
  const json = await getJson(
    `https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/tilequery/${lon},${lat}.json` +
      `?radius=${WATER_RADIUS_M}&limit=50&layers=poi_label`,
  )
  // The features come sorted by distance, nearest first.
  return json.features?.find((f) => f.properties.name && WATER_TYPES.has(f.properties.type))?.properties.name
}

async function lookUp(lon, lat, kind, key) {
  try {
    const [area, water] = await Promise.all([
      areaName(lon, lat),
      kind === 'water' ? waterName(lon, lat) : null,
    ])
    // `town` goes next to a name that the owner gives the place.
    const town = area?.town || ''
    const result = water
      ? { name: water, area: town, town }
      : area
        ? { name: area.name, area: area.area, town }
        : { name: 'Unknown place', area: '', town }
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(result))
    return result
  } catch {
    pending.delete(key) // try again next time
    return { name: `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`, area: '' }
  }
}
