import { useEffect, useMemo, useState } from 'react'
import Globe from './Globe.jsx'
import SportIcon from './SportIcon.jsx'
import {
  SPORTS,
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
} from './data.js'

export default function App() {
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [sport, setSport] = useState('all')
  const [view, setView] = useState('best') // 'best' | 'all'
  const [choices, setChoices] = useState({ pinned: [], hidden: [] })
  const [about, setAbout] = useState(false)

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
      setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err.message }))
      setNotice(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    run(loadActivities)
    loadChoices().then(setChoices, (err) => setNotice(err.message))
  }, [])

  // Pin or hide a route, or undo it. `kind` is 'pinned' or 'hidden'; a route
  // cannot be both.
  async function toggleChoice(id, kind) {
    const other = kind === 'pinned' ? 'hidden' : 'pinned'
    const on = !choices[kind].includes(id)
    const next = {
      [kind]: on ? [...choices[kind], id] : choices[kind].filter((x) => x !== id),
      [other]: choices[other].filter((x) => x !== id),
    }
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
        Loading your activities from Garmin Connect… The first load can take a few minutes.
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="center">
        <div className="panel">
          <h1>Wanderlines</h1>
          <p className="error">{state.error}</p>
          <button className="button" disabled={busy} onClick={() => run(loadActivities)}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  const stats = computeStats(ofSport)
  const sports = Object.keys(SPORTS).filter((key) => counts[key])
  return (
    <>
      <Globe activities={onGlobe} picks={picks} onToggleChoice={toggleChoice} />
      <div className="topbar">
        <div className="stats">
          {state.profile?.name && (
            <span className="profile">
              {state.profile.image_url && <img src={state.profile.image_url} alt="" />}
              {state.profile.name}
            </span>
          )}
          <span><b>{stats.count}</b> {stats.count === 1 ? 'activity' : 'activities'}</span>
          <span><b>{formatDistance(stats.distanceKm, sport)}</b></span>
          <span><b>{stats.locations}</b> locations</span>
          <button
            className="link"
            disabled={busy}
            title={state.fetchedAt && `Last fetched ${new Date(state.fetchedAt).toLocaleString()}`}
            onClick={() => run(refreshActivities)}
          >
            {busy ? 'Refreshing…' : 'Refresh from Garmin'}
          </button>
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
        <div className="filters" role="group" aria-label="Routes to show">
          <button className={view === 'best' ? 'chip active' : 'chip'} onClick={() => setView('best')}>
            Best routes <small>{best.features.length}</small>
          </button>
          <button className={view === 'all' ? 'chip active' : 'chip'} onClick={() => setView('all')}>
            All routes <small>{ofSport.features.length}</small>
          </button>
          <button className="chip info" aria-label="About the routes on the globe" onClick={() => setAbout(true)}>
            i
          </button>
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
              Many activities follow the same route. So the <b>Best routes</b> view shows at most two routes for each
              place:
            </p>
            <ul>
              <li>
                <b>Longest:</b> the longest route that starts at this place.
              </li>
              <li>
                <b>Personal best:</b> the fastest time on a route of about the same distance as the longest (at
                least {Math.round(BEST_DISTANCE_SHARE * 100)}% of its distance). Often this is the longest route
                itself.
              </li>
            </ul>
            <p>
              A place is all the activities of one sport that start within {SAME_PLACE_M} m of each other.
              The athlete can also pin a route to always show it, or hide a route.
            </p>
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
