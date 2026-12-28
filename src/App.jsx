import { useEffect, useMemo, useState } from 'react'
import Globe from './Globe.jsx'
import SportIcon from './SportIcon.jsx'
import TopPlaces from './TopPlaces.jsx'
import { FLAGS } from './flags.js'
import {
  SPORTS,
  SOURCES,
  stravaLogout,
  loadActivities,
  refreshActivities,
  computeStats,
  filterBySport,
  filterShown,
  formatDistance,
  loadChoices,
  pickRoutes,
  saveChoices,
  SAME_PLACE_M,
  BEST_DISTANCE_SHARE,
  STACKED_M,
} from './data.js'

const SOURCE_KEY = 'wanderlines:source'
const STRAVA_NOTICES = {
  denied: 'You did not allow Wanderlines to see your Strava activities.',
  scope: 'Wanderlines needs access to your activities. Connect again and keep "View data about your activities" on.',
  error: 'The Strava login did not work. Please try again.',
}

// The source at start: ?source=strava after the Strava login, else the last
// one used. Without the Strava flag, always Garmin.
function initialSource() {
  if (!FLAGS.strava) return 'garmin'
  const params = new URLSearchParams(location.search)
  if (params.get('source') === 'strava' || params.has('strava')) return 'strava'
  return localStorage.getItem(SOURCE_KEY) === 'strava' ? 'strava' : 'garmin'
}

export default function App() {
  const [source, setSource] = useState(initialSource)
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [sport, setSport] = useState('all')
  const [view, setView] = useState('best') // 'best' | 'all'
  const [choices, setChoices] = useState({ pinned: [], hidden: [], names: {} })
  const [about, setAbout] = useState(false)
  const [focus, setFocus] = useState(null) // { center, fly } from the Top places card

  async function run(load) {
    setBusy(true)
    setNotice('')
    try {
      const result = await load()
      setState({
        status: 'ready',
        activities: result.activities,
        profile: result.profile,
        fetchedAt: result.fetched_at,
      })
      if (result.warning) setNotice(result.warning)
    } catch (err) {
      // Keep showing the activities we have; show the problem as a notice.
      if (err.connect) {
        setState({ status: 'connect' })
        return
      }
      setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err.message }))
      setNotice(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    loadChoices().then(setChoices, (err) => setNotice(err.message))
    // Show a message from the Strava login, then clean the address bar.
    const params = new URLSearchParams(location.search)
    const strava = params.get('strava')
    if (strava || params.has('source')) {
      history.replaceState(null, '', location.pathname)
      if (STRAVA_NOTICES[strava]) setTimeout(() => setNotice(STRAVA_NOTICES[strava]))
    }
  }, [])

  // Load the activities of the source, and again when it changes.
  useEffect(() => {
    localStorage.setItem(SOURCE_KEY, source)
    setState({ status: 'loading' })
    setSport('all')
    run(() => loadActivities(source))
  }, [source]) // eslint-disable-line react-hooks/exhaustive-deps

  async function disconnectStrava() {
    await stravaLogout()
    setState({ status: 'connect' })
  }

  // Pin or hide a route, or undo it. `kind` is 'pinned' or 'hidden'; a route
  // cannot be both.
  function toggleChoice(id, kind) {
    const other = kind === 'pinned' ? 'hidden' : 'pinned'
    const on = !choices[kind].includes(id)
    updateChoices({
      ...choices,
      [kind]: on ? [...choices[kind], id] : choices[kind].filter((x) => x !== id),
      [other]: choices[other].filter((x) => x !== id),
    })
  }

  // Give a place your own name; an empty name goes back to the Mapbox name.
  function renamePlace(key, name) {
    const names = { ...choices.names }
    if (name.trim()) names[key] = name.trim()
    else delete names[key]
    updateChoices({ ...choices, names })
  }

  async function updateChoices(next) {
    const before = choices
    setChoices(next)
    try {
      await saveChoices(next)
    } catch (err) {
      setChoices(before)
      setNotice(err.message)
    }
  }

  const all = state.activities
  const picks = useMemo(() => all && pickRoutes(all, choices), [all, choices])
  // The stats count all activities of the sport; the globe shows the best
  // routes only, unless the "All routes" view is on.
  const ofSport = useMemo(() => all && filterBySport(all, sport), [all, sport])
  const best = useMemo(() => ofSport && filterShown(ofSport, picks), [ofSport, picks])
  const onGlobe = view === 'all' ? ofSport : best
  const counts = useMemo(() => all && computeStats(all).bySport, [all])

  if (state.status === 'loading') {
    return (
      <div className="center muted">
        Loading your activities from {source === 'strava' ? 'Strava' : 'Garmin Connect'}… The first load can take a
        few minutes.
      </div>
    )
  }
  // Garmin or Strava, at the end of the view chips (only with the Strava flag).
  const sourceSwitch =
    FLAGS.strava &&
    Object.entries(SOURCES).map(([key, s]) => (
      <button
        key={key}
        className={`chip source ${source === key ? 'active' : ''}`}
        style={{ '--sport': key === 'strava' ? '#fc4c02' : '#e8f4ff' }}
        onClick={() => setSource(key)}
      >
        {s.label}
      </button>
    ))

  if (state.status === 'connect') {
    return (
      <div className="center">
        <div className="panel">
          <h1>Wanderlines</h1>
          <p>Connect your Strava account to see your activities as routes on a 3D globe.</p>
          <a className="strava-connect" href="/api/strava/login">
            Connect with Strava
          </a>
          <p className="muted small">Wanderlines only reads your activities. You can disconnect at any time.</p>
          <button className="link" onClick={() => setSource('garmin')}>
            Back to the Garmin globe
          </button>
        </div>
        {notice && (
          <div className="notice" onClick={() => setNotice('')}>
            {notice}
          </div>
        )}
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="center">
        <div className="panel">
          <h1>Wanderlines</h1>
          <p className="error">{state.error}</p>
          <button className="button" disabled={busy} onClick={() => run(() => loadActivities(source))}>
            Try again
          </button>
          {FLAGS.strava && (
            <p>
              <button className="link" onClick={() => setSource(source === 'strava' ? 'garmin' : 'strava')}>
                Switch to {source === 'strava' ? 'Garmin' : 'Strava'}
              </button>
            </p>
          )}
        </div>
      </div>
    )
  }

  const stats = computeStats(ofSport)
  const sports = Object.keys(SPORTS).filter((key) => counts[key])
  return (
    <>
      <Globe activities={onGlobe} picks={picks} onToggleChoice={toggleChoice} focus={focus} />
      {source === 'strava' && <div className="powered-by">Powered by Strava</div>}
      <div className="topbar">
        <div className="stats">
          {state.profile?.name && (
            <span className="profile">
              {state.profile.image_url && <img src={state.profile.image_url} alt="" />}
              {state.profile.name}
              {source === 'strava' && (
                <button className="link muted-link disconnect-inline" onClick={disconnectStrava}>
                  Disconnect
                </button>
              )}
            </span>
          )}
          <span><b>{stats.count}</b> {stats.count === 1 ? 'activity' : 'activities'}</span>
          <span><b>{formatDistance(stats.distanceKm)}</b></span>
          <TopPlaces
            sport={sport}
            locations={stats.locations}
            total={stats.count}
            onPreview={(center) => setFocus(center && { center, fly: false })}
            onFly={(center) => setFocus({ center, fly: true })}
            customNames={choices.names}
            onRename={renamePlace}
          />
          <button
            className="link refresh"
            aria-label={`Refresh from ${SOURCES[source].label}`}
            disabled={busy}
            title={state.fetchedAt && `Last fetched ${new Date(state.fetchedAt).toLocaleString()}`}
            onClick={() => run(() => refreshActivities(source))}
          >
            <span className="refresh-icon" aria-hidden="true">
              ↻
            </span>
            <span className="refresh-text">
              {busy ? 'Refreshing…' : `Refresh from ${SOURCES[source].label}`}
            </span>
          </button>
          {source === 'strava' && (
            <button className="link muted-link disconnect-end" onClick={disconnectStrava}>
              Disconnect
            </button>
          )}
        </div>
        {sports.length > 1 && (
          <div className="filters" role="group" aria-label="Filter by sport">
            <button className={sport === 'all' ? 'chip active' : 'chip'} onClick={() => setSport('all')}>
              <SportIcon sport="all" /> All
            </button>
            {sports.map((key) => (
              <button
                key={key}
                className={sport === key ? 'chip active' : 'chip'}
                style={{ '--sport': SPORTS[key].color }}
                onClick={() => setSport(key)}
              >
                <SportIcon sport={key} /> {SPORTS[key].label} <small>{counts[key]}</small>
              </button>
            ))}
          </div>
        )}
        <div className="filters view-row" role="group" aria-label="Routes to show">
          <button className={view === 'best' ? 'chip active' : 'chip'} onClick={() => setView('best')}>
            Best routes <small>{best.features.length}</small>
          </button>
          <button className={view === 'all' ? 'chip active' : 'chip'} onClick={() => setView('all')}>
            All routes <small>{ofSport.features.length}</small>
          </button>
          <button className="chip info" aria-label="About the routes on the globe" onClick={() => setAbout(true)}>
            i
          </button>
          {sourceSwitch && <span className="chip-gap" aria-hidden="true" />}
          {sourceSwitch}
        </div>
      </div>
      {about && (
        <div className="about" role="dialog" aria-label="About the routes" onClick={() => setAbout(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <button className="close" onClick={() => setAbout(false)} aria-label="Close">
              ×
            </button>
            <h2>Which routes show on the globe?</h2>
            <p>
              Many activities follow the same route. So the <b>Best routes</b> view shows only a few routes for each
              place. A place is all the activities of one sport that start within {SAME_PLACE_M} m and end within{' '}
              {SAME_PLACE_M} m of each other.
            </p>
            <ul>
              <li>
                <b>Loops and out-and-back routes</b> (they end where they started) show only the fastest route, by
                average pace.
              </li>
              <li>
                <b>One-way routes</b> show the longest route and the personal best: the fastest time on a route of at
                least {Math.round(BEST_DISTANCE_SHARE * 100)}% of the longest distance.
              </li>
              <li>
                A route that lies on top of a faster route (within {STACKED_M} m) does not show, so lines do not stack.
              </li>
            </ul>
            <p>The athlete can also pin a route to always show it, or hide a route.</p>
            <p>
              The totals at the top count all activities. <b>All routes</b> shows every route.
            </p>
          </div>
        </div>
      )}
      {notice && (
        <div className="notice" onClick={() => setNotice('')}>
          {notice}
        </div>
      )}
    </>
  )
}
