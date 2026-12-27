// All server-side storage lives here: the Garmin access token, the cached
// activities and the route choices. Swap this module to move to a database
// later; the rest of the server only calls these functions.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const DIR = join(process.cwd(), '.data')
const TOKEN = join(DIR, 'token.json')
const ACTIVITIES = join(DIR, 'activities.json')
const CHOICES = join(DIR, 'choices.json')

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

async function writeJson(path, value) {
  await mkdir(DIR, { recursive: true })
  await writeFile(path, JSON.stringify(value), { mode: 0o600 })
}

// { access_token, expires_at } or null
export const readToken = () => readJson(TOKEN)
export const saveToken = (token) => writeJson(TOKEN, token)

// { fetched_at, profile: { name, image_url }, no_gps: [id], activities: FeatureCollection } or null
export const readActivityCache = () => readJson(ACTIVITIES)
export const saveActivityCache = (cache) => writeJson(ACTIVITIES, cache)

// { pinned: [id], hidden: [id], names: { "<lon>,<lat>": name } }: the owner's
// own choice of routes to show, and their own names for places.
export const readChoices = async () => ({ pinned: [], hidden: [], names: {}, ...(await readJson(CHOICES)) })
export const saveChoices = (choices) => writeJson(CHOICES, choices)

// ---------- Strava (one folder, one file per athlete) ----------
const STRAVA_DIR = join(DIR, 'strava')
const stravaFile = (name) => join(STRAVA_DIR, name)
const safeId = (id) => String(id).replace(/[^0-9a-z]/gi, '')

async function writeStravaJson(name, value) {
  await mkdir(STRAVA_DIR, { recursive: true })
  await writeFile(stravaFile(name), JSON.stringify(value), { mode: 0o600 })
}

// { <session id>: <athlete id> }
export const readStravaSessions = async () => (await readJson(stravaFile('sessions.json'))) || {}
export const saveStravaSessions = (sessions) => writeStravaJson('sessions.json', sessions)

// { id, access_token, refresh_token, expires_at, profile: { name, image_url } }
export const readStravaAthlete = (id) => readJson(stravaFile(`athlete-${safeId(id)}.json`))
export const saveStravaAthlete = (id, athlete) => writeStravaJson(`athlete-${safeId(id)}.json`, athlete)

// { fetched_at, full_fetch_at, profile, activities: FeatureCollection }
export const readStravaActivities = (id) => readJson(stravaFile(`activities-${safeId(id)}.json`))
export const saveStravaActivities = (id, cache) => writeStravaJson(`activities-${safeId(id)}.json`, cache)
