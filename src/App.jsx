import { useEffect, useState } from 'react'
import Globe from './Globe.jsx'
import { loadSwims, refreshSwims, computeStats, formatYards } from './data.js'

export default function App() {
  const [state, setState] = useState({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function run(load) {
    setBusy(true)
    setNotice('')
    try {
      const result = await load()
      setState({ status: 'ready', swims: result.swims, fetchedAt: result.fetched_at })
      if (result.warning) setNotice(result.warning)
    } catch (err) {
      // Keep showing the swims we have; show the problem as a notice.
      setState((s) => (s.status === 'ready' ? s : { status: 'error', error: err.message }))
      setNotice(err.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    run(loadSwims)
  }, [])

  if (state.status === 'loading') {
    return (
      <div className="center muted">
        Loading your swims from Garmin Connect… The first load can take a minute.
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="center">
        <div className="panel">
          <h1>Swim Globe</h1>
          <p className="error">{state.error}</p>
          <button className="button" disabled={busy} onClick={() => run(loadSwims)}>
            Try again
          </button>
        </div>
      </div>
    )
  }

  const stats = computeStats(state.swims)
  return (
    <>
      <Globe swims={state.swims} />
      <div className="stats">
        <span><b>{stats.swims}</b> swims</span>
        <span><b>{formatYards(stats.distanceKm)}</b></span>
        <span><b>{stats.locations}</b> locations</span>
        <button
          className="link"
          disabled={busy}
          title={state.fetchedAt && `Last fetched ${new Date(state.fetchedAt).toLocaleString()}`}
          onClick={() => run(refreshSwims)}
        >
          {busy ? 'Refreshing…' : 'Refresh from Garmin'}
        </button>
      </div>
      {notice && (
        <div className="notice" onClick={() => setNotice('')}>
          {notice}
        </div>
      )}
    </>
  )
}
