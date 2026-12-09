# Wanderlines

Shows where you have been: your runs, rides, hikes and open water swims from Garmin Connect, as routes on a 3D globe.

- **Frontend:** React + Vite + Mapbox GL JS.
- **Server:** Vite server middleware (`server/garmin.js`). It holds your Garmin key and serves `/api/activities`. There is no database.

It uses the Garmin Connect **Personal API**, which gives you read access to your own data with a key that you create yourself. Garmin allows it for personal use only, not for apps that serve other people.

## 1. Create a Garmin Personal API key

1. Sign in to Garmin Connect on the web.
2. Open https://connect.garmin.com/app/settings/personalApiToken.
3. Create a key and choose how long it stays valid (30 days to one year).
4. Copy the key now. Garmin shows it only once. It starts with `GCDC_`.

Garmin sends an email about a week before the key expires. Then create a new key and put it in `.env`.

## 2. Get a Mapbox token

Copy your default public token (it starts with `pk.`) from https://account.mapbox.com/access-tokens/.

The satellite view uses the Mapbox Static Tiles API (`styles/v1/mapbox/satellite-v9/tiles`). Newer Mapbox accounts get HTTP 429 from the older `mapbox.satellite` raster tiles.

## 3. Create `.env`

Copy `.env.example` to `.env` and fill in the values:

```
VITE_MAPBOX_TOKEN=pk.your_mapbox_public_token
GARMIN_API_KEY=GCDC_your_personal_api_key
```

- Only `VITE_*` values reach the browser. `GARMIN_API_KEY` stays on the server.
- `.env` is in `.gitignore`. Do not commit it.

## 4. Run

Use Node.js 20 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:5173. The first load gets all your activities from Garmin, which can take a few minutes. Later loads come from the cache.

`npm run build` followed by `npm run preview` also works, on the same port.

## How it works

1. The server exchanges `GARMIN_API_KEY` for an access token, which is valid for 24 hours. It gets a new token automatically when less than one hour is left.
2. It lists your activities with `GET /activitylist-service/activities/search/activities`, 100 per page, until a page is not full. It keeps only activities with a GPS start point, so pool swims and indoor activities are skipped. Multisport parent activities are skipped too.
3. For each activity, it gets the GPS track from `GET /activity-service/activity/{id}/details` (`geoPolylineDTO`). It simplifies the track with Douglas-Peucker (about 3 m tolerance).
4. The result is cached in `.data/activities.json` (git-ignored), and the token is cached in `.data/token.json`.

**Refresh from Garmin** (in the stats bar) gets the list again. It loads the GPS track only for activities that are not in the cache yet, so a refresh uses few requests.

### Sports

Each Garmin activity type goes into one sport (`sportOf` in `server/garmin.js`):

| Sport | Garmin types (examples) | Color | Distance |
|---|---|---|---|
| Run | `running`, `trail_running` | orange | miles |
| Ride | `cycling`, `road_biking`, `mountain_biking` | yellow | miles |
| Hike | `hiking`, `walking` | green | miles |
| Swim | `open_water_swimming` | cyan | yards |
| Other | everything else with GPS | violet | miles |

The chips under the stats bar filter the globe by sport.

### Best routes

Many activities repeat the same route, so the globe shows only the best routes by default (`pickRoutes` in `src/data.js`):

- A **place** is all activities of one sport that start within 300 m of the first activity there.
- For each place, the globe shows the **longest** route and the **personal best**: the fastest time on a route of at least 90% of the longest distance. Often this is the same route.
- **Pin** on the route card always shows a route. **Hide** leaves it out, and the next route takes its place. The choices are saved in `.data/choices.json` through `GET`/`PUT /api/choices` (`server/choices.js`).
- **All routes** shows every route. The totals in the stats bar always count all activities. The **i** button explains this to visitors.

Garmin does not publish rate limits for the Personal API. The server sends at most 3 requests at a time. If Garmin answers with HTTP 429, the app shows a message and keeps the activities it loaded. If a track times out after 3 tries, that activity is skipped and the next refresh tries it again.

All server-side storage is in `server/storage.js`. Replace that module to move to a database. Delete the `.data` folder to start again from nothing.

## Data shape

`/api/activities` returns `{ fetched_at, activities }`. `activities` is a GeoJSON FeatureCollection of LineStrings with these properties:

`id`, `name`, `date`, `distance_km`, `duration_min`, `activity_type` (`run`, `ride`, `hike`, `swim` or `other`), `visibility` ("private"), `owner_id` ("me"), `garmin_url`.
