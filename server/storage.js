// All server-side storage lives here: the Garmin access token and the cached
// swims. Swap this module to move to a database later; the rest of the server
// only calls these four functions.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const DIR = join(process.cwd(), '.data')
const TOKEN = join(DIR, 'token.json')
const SWIMS = join(DIR, 'swims.json')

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

// { fetched_at, swims: FeatureCollection } or null
export const readSwimCache = () => readJson(SWIMS)
export const saveSwimCache = (cache) => writeJson(SWIMS, cache)
