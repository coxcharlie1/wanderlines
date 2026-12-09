import { useEffect, useMemo, useState } from 'react'
import Globe from './Globe.jsx'
import SportIcon from './SportIcon.jsx'
import {
  SPORTS,
  loadActivities,
  refreshActivities,
  computeStats,
  filterBySport,
  formatDistance,
} from './data.js'

export default function App() {
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [sport, setSport] = useState('all')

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
  }, [])

  const all = state.activities
  const shown = useMemo(() => all && filterBySport(all, sport), [all, sport])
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

  const stats = computeStats(shown)
  const sports = Object.keys(SPORTS).filter((key) => counts[key])
  return (
    <>
      <Globe activities={shown} />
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
      </div>
      {notice && (
        <div className="notice" onClick={() => setNotice('')}>
          {notice}
        </div>
      )}
    </>
  )
}
