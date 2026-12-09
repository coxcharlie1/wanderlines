# Swim Globe

Shows your open water swims from Garmin Connect on a 3D globe.

- **Frontend:** React + Vite + Mapbox GL JS.
- **Server:** Vite server middleware (`server/garmin.js`). It holds your Garmin key and serves `/api/swims`. There is no database.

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

Open http://localhost:5173. The first load gets all your swims from Garmin, which can take a minute. Later loads come from the cache.

`npm run build` followed by `npm run preview` also works, on the same port.

## How it works

1. The server exchanges `GARMIN_API_KEY` for an access token, which is valid for 24 hours. It gets a new token automatically when less than one hour is left.
2. It lists your swims with `GET /activitylist-service/activities/search/activities?activityType=swimming&activitySubType=open_water_swimming`, 100 per page, until a page is not full. Pool swims (`lap_swimming`) are not in this list.
3. For each swim with a start position, it gets the GPS track from `GET /activity-service/activity/{id}/details` (`geoPolylineDTO`). It simplifies the track with Douglas-Peucker (about 3 m tolerance). Swims without GPS are skipped.
4. The result is cached in `.data/swims.json` (git-ignored), and the token is cached in `.data/token.json`.

**Refresh from Garmin** (in the stats bar) gets the list again. It loads the GPS track only for swims that are not in the cache yet, so a refresh uses few requests.

Garmin does not publish rate limits for the Personal API. The server sends at most 3 requests at a time. If Garmin answers with HTTP 429, the app shows a message and keeps the swims it loaded. If a track times out after 3 tries, that swim is skipped and the next refresh tries it again.

All server-side storage is in `server/storage.js`. Replace that module to move to a database. Delete the `.data` folder to start again from nothing.

## Data shape

`/api/swims` returns `{ fetched_at, swims }`. `swims` is a GeoJSON FeatureCollection of LineStrings with these properties:

`id`, `name`, `date`, `distance_km`, `duration_min`, `activity_type` ("swim"), `visibility` ("private"), `owner_id` ("me"), `garmin_url`.
