// The /api/choices endpoint: the routes the owner pinned (always show) or hid
// (never show in the "Best routes" view), and the owner's own place names.
// GET reads them; PUT replaces them.
import { readChoices, saveChoices } from './storage.js'

const MAX_BODY = 100_000 // bytes

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > MAX_BODY) throw new Error('Request body is too large.')
  }
  return JSON.parse(body)
}

const MAX_NAME = 60

// { "<lon>,<lat>": "Alki Beach" }: only short, non-empty strings.
function nameMap(value) {
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, name] of Object.entries(value)) {
    if (typeof name === 'string' && name.trim()) out[key.slice(0, 40)] = name.trim().slice(0, MAX_NAME)
  }
  return out
}

const idList = (value) =>
  Array.isArray(value) ? [...new Set(value.filter((id) => typeof id === 'string'))] : []

export function choicesMiddleware() {
  return async (req, res, next) => {
    if (req.url.split('?')[0] !== '/api/choices') return next()
    try {
      if (req.method === 'GET') return send(res, 200, await readChoices())
      if (req.method === 'PUT') {
        const body = await readBody(req)
        const choices = { pinned: idList(body.pinned), hidden: idList(body.hidden), names: nameMap(body.names) }
        await saveChoices(choices)
        return send(res, 200, choices)
      }
      return send(res, 405, { error: 'Use GET or PUT.' })
    } catch (err) {
      return send(res, 400, { error: err.message || 'Bad request' })
    }
  }
}
