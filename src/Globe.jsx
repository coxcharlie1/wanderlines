import { useEffect, useRef, useState } from 'react'
import mapboxgl from 'mapbox-gl'
import SwimCard from './SwimCard.jsx'
import { toStartPoints } from './data.js'

const TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
const ROUTE_ZOOM = 9 // routes appear (and markers hide) from this zoom
const SPIN_MAX_ZOOM = 5 // auto-spin only when zoomed out
const GLOW = '#3ee0ff'

function routeBounds(feature) {
  const bounds = new mapboxgl.LngLatBounds()
  feature.geometry.coordinates.forEach((c) => bounds.extend(c))
  return bounds
}

export default function Globe({ swims }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const [selected, setSelected] = useState(null)


  useEffect(() => {
    if (!TOKEN) return
    mapboxgl.accessToken = TOKEN
    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: 'mapbox://styles/mapbox/dark-v11',
      projection: 'globe',
      center: [0, 20],
      zoom: 1.6,
    })
    mapRef.current = map

    // --- Free spin when zoomed out. The first click, touch or scroll stops it;
    // zooming back out to SPIN_MAX_ZOOM or less starts it again. ---
    let spinning = true
    function spin() {
      if (!spinning || map.getZoom() > SPIN_MAX_ZOOM) return
      const center = map.getCenter()
      center.lng -= 4
      map.easeTo({ center, duration: 1000, easing: (t) => t })
    }
    function stopSpin() {
      if (!spinning) return
      spinning = false
      map.stop()
    }
    map.on('mousedown', stopSpin)
    map.on('touchstart', stopSpin)
    map.on('wheel', stopSpin)
    map.on('moveend', spin)
    let zoomAtStart = map.getZoom()
    map.on('zoomstart', () => { zoomAtStart = map.getZoom() })
    map.on('zoomend', () => {
      const zoom = map.getZoom()
      if (!spinning && zoom < zoomAtStart - 0.01 && zoom <= SPIN_MAX_ZOOM) {
        spinning = true
        spin()
      }
    })

    map.on('style.load', () => {
      map.setFog({
        color: 'rgb(12, 18, 32)',
        'high-color': 'rgb(36, 92, 223)',
        'horizon-blend': 0.06,
        'space-color': 'rgb(4, 6, 14)',
        'star-intensity': 0.5,
      })

      // Satellite basemap that fades in when zoomed into routes, under the labels.
      const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id
      // Static Tiles API: newer Mapbox accounts get HTTP 429 from the old
      // mapbox://mapbox.satellite raster tiles.
      map.addSource('satellite', {
        type: 'raster',
        tiles: [
          `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/{z}/{x}/{y}@2x?access_token=${TOKEN}`,
        ],
        tileSize: 512,
        maxzoom: 19,
        attribution: '© Mapbox © Maxar',
      })
      map.addLayer(
        {
          id: 'satellite',
          type: 'raster',
          source: 'satellite',
          minzoom: ROUTE_ZOOM - 0.5,
          paint: {
            'raster-opacity': ['interpolate', ['linear'], ['zoom'], ROUTE_ZOOM - 0.5, 0, ROUTE_ZOOM + 1, 1],
          },
        },
        firstSymbol,
      )

      // Clustered start points.
      map.addSource('swim-points', {
        type: 'geojson',
        data: toStartPoints(swims),
        cluster: true,
        clusterRadius: 45,
        clusterMaxZoom: ROUTE_ZOOM - 1,
      })
      const radius = ['case', ['has', 'point_count'], ['step', ['get', 'point_count'], 12, 10, 16, 50, 22], 6]
      map.addLayer({
        id: 'points-glow',
        type: 'circle',
        source: 'swim-points',
        maxzoom: ROUTE_ZOOM,
        paint: {
          'circle-color': GLOW,
          'circle-radius': ['*', radius, 2.4],
          'circle-blur': 1,
          'circle-opacity': 0.45,
        },
      })
      map.addLayer({
        id: 'points',
        type: 'circle',
        source: 'swim-points',
        maxzoom: ROUTE_ZOOM,
        paint: {
          'circle-color': ['case', ['has', 'point_count'], GLOW, '#e8fbff'],
          'circle-radius': radius,
          'circle-stroke-color': GLOW,
          'circle-stroke-width': 1.5,
          'circle-opacity': 0.9,
        },
      })
      map.addLayer({
        id: 'cluster-count',
        type: 'symbol',
        source: 'swim-points',
        maxzoom: ROUTE_ZOOM,
        filter: ['has', 'point_count'],
        layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 12 },
        paint: { 'text-color': '#04121a' },
      })

      // Routes.
      map.addSource('swim-routes', { type: 'geojson', data: swims })
      map.addLayer({
        id: 'routes-glow',
        type: 'line',
        source: 'swim-routes',
        minzoom: ROUTE_ZOOM,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': GLOW, 'line-width': 10, 'line-blur': 8, 'line-opacity': 0.5 },
      })
      map.addLayer({
        id: 'routes',
        type: 'line',
        source: 'swim-routes',
        minzoom: ROUTE_ZOOM,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': GLOW, 'line-width': 3 },
      })

      spin()
    })

    // --- Clicks ---
    const findSwim = (id) => swims.features.find((f) => f.properties.id === id)

    map.on('click', 'points', (e) => {
      const f = e.features[0]
      if (f.properties.cluster) {
        map.getSource('swim-points').getClusterExpansionZoom(f.properties.cluster_id, (err, zoom) => {
          if (!err) map.easeTo({ center: f.geometry.coordinates, zoom: zoom + 0.5 })
        })
      } else {
        setSelected(findSwim(f.properties.id))
      }
    })
    map.on('click', 'routes', (e) => setSelected(findSwim(e.features[0].properties.id)))
    for (const layer of ['points', 'routes']) {
      map.on('mouseenter', layer, () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', layer, () => { map.getCanvas().style.cursor = '' })
    }

    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [swims])

  // Highlight the selected route.
  useEffect(() => {
    const map = mapRef.current
    if (!map?.getLayer('routes')) return
    map.setPaintProperty('routes', 'line-color', [
      'case', ['==', ['get', 'id'], selected?.properties.id ?? ''], '#ffffff', GLOW,
    ])
  }, [selected])

  function zoomTo(swim) {
    mapRef.current?.fitBounds(routeBounds(swim), { padding: 80, maxZoom: 17, duration: 3000 })
  }

  if (!TOKEN) {
    return (
      <div className="center">
        <div className="panel">
          <h1>Missing Mapbox token</h1>
          <p>
            Set <code>VITE_MAPBOX_TOKEN</code> in a <code>.env</code> file and restart the dev server.
          </p>
        </div>
      </div>
    )
  }

  return (
    <>
      <div ref={containerRef} className="map" />
      {selected && <SwimCard swim={selected} onZoom={zoomTo} onClose={() => setSelected(null)} />}
    </>
  )
}
