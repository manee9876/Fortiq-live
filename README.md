# FORTIQ Live — deployment-ready Fortnite data website

This is a real-data website frontend wired to the Osirion Fortnite Public API through a Vercel serverless proxy.

## Deploy publicly (Vercel)
1. Create a free Vercel account at https://vercel.com/ .
2. Create a GitHub repository and upload the contents of this folder, or import this folder using Vercel's CLI from a computer with Node.js.
3. In Vercel choose **Add New → Project**, import the repository and deploy.
4. No environment variables are needed for the current public beta API. The proxy keeps all upstream calls on the server and applies a short cache.
5. Your deployed site receives a public `*.vercel.app` URL you can share.

You cannot publish a public URL from this ZIP alone; a hosting account and deployment action are required.

## Local testing
The serverless `/api/fortnite` route needs Vercel's local runtime:
- Install Node.js, then run `npm install -g vercel`
- In this folder run `vercel dev`
- Open the local URL printed by Vercel.

Opening `index.html` directly as a file will not work for live API calls because `/api/fortnite` requires the serverless proxy.

## Live integrations in this build
- Osirion API production host: `https://fnapi.osirion.gg`
- `/v1/version` game build
- `/v1/lightswitch` Fortnite service status
- `/v1/maps` map/POI data
- `/v1/tournaments` tournament feed
- `/v1/accounts/lookup-by-display-name` public account lookup
- `/v1/stats/account` account statistics attempt (provider schema may require parameters to be adjusted)
- `/v1/ranked/modes`, `/v1/ranked/account-ranks`
- `/v1/weapons`, `/v1/news`

The Osirion API is unofficial and currently in beta. Its docs describe rate limits: account endpoints 50 req/min, tournament leaderboards 60 req/min, other endpoints 100 req/min. Some account-related endpoints are currently open during beta. Provider response shapes or access may change. See https://dev.fnapi.osirion.gg/ .

## What this does NOT claim
- It does not stream the player's current live Battle Royale match or read GeForce NOW gameplay telemetry.
- Public Fortnite APIs do not provide unrestricted live player movement/kill-feed data for any arbitrary player.
- The site is not an Epic Games or NVIDIA product.
- Tournament schedule/eligibility/rules should be verified on https://www.fortnite.com/competitive .
- Fortnite's official Data API is for aggregated island engagement metrics, not individual Battle Royale player stats: https://dev.epicgames.com/documentation/fortnite/using-fortnite-data-api-in-fortnite .

## Files
- `index.html`, `styles.css`, `app.js`: site
- `api/fortnite.js`: Vercel serverless API proxy
- `vercel.json`: deployment config
