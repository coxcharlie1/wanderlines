import { useEffect, useRef, useState } from 'react'
import { SPORTS } from './data.js'
import { placeName } from './placeNames.js'

const TOP = 3
const canHover = typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches

// The "N locations" stat. With one sport selected, a hover (or a tap) opens a
// card with the top places for that sport. A hover on a place previews it on
// the globe; a click flies there.
// The key of a place for the owner's own names.
export const placeKey = ([lon, lat]) => `${lon.toFixed(3)},${lat.toFixed(3)}`

export default function TopPlaces({ sport, locations, total, onPreview, onFly, customNames = {}, onRename }) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null) // placeKey of the row being renamed
  const [names, setNames] = useState({})
  const closeTimer = useRef(null)
  const rootRef = useRef(null)
  const enabled = sport !== 'all'
  const info = SPORTS[sport] || SPORTS.other
  const top = locations.slice(0, TOP)

  // Look up the names of the top places when the card opens.
  useEffect(() => {
    if (!open || !enabled) return
    for (const loc of top) {
      const key = `${sport}:${loc.center.join(',')}`
      if (names[key]) continue
      placeName(loc.center, sport).then((n) => setNames((all) => ({ ...all, [key]: n })))
    }
  }, [open, enabled, sport, top, names])

  // Close on a click outside, and when the sport changes.
  useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) close()
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  })
  useEffect(() => close(), [sport]) // eslint-disable-line react-hooks/exhaustive-deps

  function close() {
    setOpen(false)
    setEditing(null)
    onPreview(null)
  }
  const hoverIn = () => {
    clearTimeout(closeTimer.current)
    setOpen(true)
  }
  const hoverOut = () => {
    closeTimer.current = setTimeout(close, 200)
  }
  const hover = canHover ? { onMouseEnter: hoverIn, onMouseLeave: hoverOut } : {}

  return (
    <span className="top-places" ref={rootRef} {...hover}>
      <button
        className={`loc ${enabled ? 'enabled' : ''} ${open ? 'open' : ''}`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <b>{locations.length}</b> {locations.length === 1 ? 'location' : 'locations'}
      </button>
      <div
        className={`places-card ${open ? 'open' : ''}`}
        style={{ '--sport': enabled ? info.color : '#3ee0ff' }}
        role="dialog"
        aria-label="Top places"
      >
        {!enabled ? (
          <div className="hint">Pick one sport to see its top places.</div>
        ) : (
          <>
            <h3>
              Top {info.label.toLowerCase()} places <span>{locations.length} locations</span>
            </h3>
            {open &&
              top.map((loc, i) => {
                const key = placeKey(loc.center)
                const looked = names[`${sport}:${loc.center.join(',')}`]
                const custom = customNames[key]
                const fly = () => {
                  close()
                  onFly(loc.center)
                }
                return (
                  <div
                    key={key}
                    className="place-row"
                    role="button"
                    tabIndex={0}
                    onMouseEnter={() => onPreview(loc.center)}
                    onMouseLeave={() => onPreview(null)}
                    onClick={() => editing !== key && fly()}
                    onKeyDown={(e) => e.key === 'Enter' && editing !== key && fly()}
                  >
                    <span className="rank">{i + 1}</span>
                    <span className="name">
                      {editing === key ? (
                        <input
                          className="rename"
                          autoFocus
                          defaultValue={custom || looked?.name || ''}
                          maxLength={60}
                          placeholder={looked?.name}
                          aria-label="Place name"
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            e.stopPropagation()
                            if (e.key === 'Enter') {
                              const value = e.currentTarget.value.trim()
                              onRename(key, value === looked?.name ? '' : value)
                              setEditing(null)
                            }
                            if (e.key === 'Escape') setEditing(null)
                          }}
                          onBlur={() => setEditing(null)}
                        />
                      ) : (
                        <>
                          {custom || (looked ? looked.name : '…')}{' '}
                          {(custom ? looked?.town !== custom && looked?.town : looked?.area) && (
                            <small>{custom ? looked.town : looked.area}</small>
                          )}
                          {onRename && (
                            <button
                              className="edit"
                              aria-label="Rename this place"
                              title="Rename this place"
                              onClick={(e) => {
                                e.stopPropagation()
                                setEditing(key)
                              }}
                            >
                              ✎
                            </button>
                          )}
                        </>
                      )}
                    </span>
                    <span className="count">
                      <b>{loc.count}</b> {info.noun[loc.count === 1 ? 0 : 1]}
                    </span>
                    <span className="bar">
                      <i style={{ '--w': `${(loc.count / total) * 100}%` }} />
                    </span>
                  </div>
                )
              })}
            <div className="foot">Click a place to fly there</div>
          </>
        )}
      </div>
    </span>
  )
}
