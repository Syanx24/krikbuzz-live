# Krikbuzz Live

[Open the live match](https://web-production-75800154.up.railway.app) · [Health check](https://web-production-75800154.up.railway.app/api/health) · [Hosted WebSocket test history](https://github.com/Syanx24/krikbuzz-live/actions/workflows/hosted.yml)

A mobile match centre for a continuous **historical replay** of India vs Pakistan at Melbourne Cricket Ground on 23 October 2022. Watch without an account, inspect the scorecard and ask a question. Sign in for over predictions and fan chat. On mobile, switch between Commentary and Chat under the live score. On wider screens, chat sits beside commentary. **Ask the match** opens the match Q&A.

## The demo match

Room `demo` replays the 2022 ICC Men's T20 World Cup Super 12 match from the first delivery through Ashwin’s winning single. Pakistan score 159/8 and India reach 160/6 on the final ball. All 251 deliveries run at roughly 1.9 seconds each, about eight minutes per match. The next replay starts on the next tick. Everyone shares the same timeline. Fans familiar with the match can anticipate the outcomes of over predictions.

The delivery record in [server/mcg2022.ts](server/mcg2022.ts) is adapted from [Cricsheet](https://cricsheet.org/downloads/) match 1298150, available under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). Names are expanded and deliveries grouped by over. For context see the [ICC match report](https://www.icc-cricket.com/news/the-king-lives-kohli-masterclass-helps-india-beat-pakistan-in-mcg-thriller). Timestamps and commentary belong to the simulation.

## Using the match centre

Open **Live** for the current batters, bowler and ball-by-ball feed. Select **Info** for the toss, venue and officials. The first innings shows CRR and projected score. The chase shows CRR, required rate (RR) and target. **Squads** compares the playing XIs, benches and head coaches. **Points table** shows historical Group 2 standings. **Leaderboard** ranks fans.

In **Graphs**, tap an over or focus the graph and use the left and right arrows to compare scores, rates, over totals and estimated win probability. The win estimate uses a simple scoring model.

On the **Wagon wheel**, tap a position to see the number of singles, doubles, triples, fours and sixes and their combined runs off the bat. The next scoring shot ends the selection. Use **Latest** to return immediately and clear the filters. Directions are approximate, based on [India Today](https://www.indiatoday.in/sports/cricket/story/india-vs-pakistan-live-score-ind-pak-updates-t20-world-cup-super-12-rohit-babar-kohli-2288631-2022-10-23), [Cricket World](https://www.cricketworld.com/cricket/india-vs-pakistan/match/commentary/52668) for Pakistan's 9.3 and [NDTV Sports](https://sports.ndtv.com/cricket/live-commentary/ind-vs-pak-super-12-match-4-melbourne-inpk10232022209250). The replay has no measured shot coordinates.

**Predictions** awards points only for a locked next-over range. The exact range earns 10 points, the adjacent range earns 3 and a miss earns 0. Only one pick per fan per over is accepted. All extra challenges, including wickets and milestones, track personal practice accuracy only. The grid shows up to eight questions, drops to three near the finish and pauses at the innings break. Results update at over end.

Top-ten fans get a live rank under their name in **Chat**. Authors can remove their messages. Tap your profile icon, choose a face and select **Save profile**. Your avatar updates on existing messages and the leaderboard. Your cricket preferences stay private. Account deletion requires your password.

**What did I miss?** appears after a connection loss if the app recovers deliveries. Compare the teams, scores and overs before and after the gap, along with elapsed time, runs, fours, sixes and wickets. A reload while offline loses the original timer, so the card says **Back online**. The live score keeps updating independently.

**View missed commentary** opens the latest 60 missed deliveries, oldest first. It includes dismissals, milestones at multiples of 25 batter runs, innings changes and match results. The totals cover the entire interruption. The browser reuses the ordered replay and makes no Gemini calls. If a missed over ended, signed-in fans can see results from their five most recent over predictions. The card reads the authenticated predictions endpoint and shows the server's points. Practice picks are excluded.

## Run locally

Use Node 24.16 or later in the 24.x series, npm and a supported non-root Windows, macOS or Linux account. Chrome is used for browser tests. Start in the directory containing package.json.

```sh
npm ci
npm run build
npm run local
```

Open [the local app](http://127.0.0.1:3000). The first run initializes a real PostgreSQL cluster on loopback port 55432 under ignored `data/`. Stop with Ctrl+C. Only run one local cluster at a time. This mode always uses the private local database. The browser update stream works without configuring hosted services.

For a local build with a configured Gemini key, `npm run local -- --interactive-ai` sends only Ask and chat moderation requests to Gemini. The simulator uses local commentary and recaps in this mode to preserve quota. Omit the flag to exercise all four operations.

For Vite development use `npm run dev`. It uses DATABASE_URL when set and otherwise starts the same local cluster. Restart for server changes. To run a built release with managed PostgreSQL use `npm start`. Schema migrations run at startup.

### Test logins

Start with **Sign in → New here? Create account**. Example local test data is `fan@example.test`, `TestFan-2026!`, username `TestFan`. Create it on your own local instance, then sign out and sign back in. No public account has been pre-created. On a shared host use a unique address and password. Reading scores, standings and Ask do not require sign-in.

To test admin locally, set ADMIN_EMAIL and a strong ADMIN_PASSWORD **before first startup** for an unused email. Sign in with that account and call the simulate endpoint. The server only creates an admin if the address is unused. Setting a new environment password does not rotate an existing password. Never publish admin credentials. Tests generate isolated accounts and databases.

### Configure services

Copy [.env.example](.env.example) to an ignored `.env` or use your host's secret manager. Only configure the features you want to exercise.

|Setting|Purpose|
|---|---|
|DATABASE_URL|Managed PostgreSQL URL with verified TLS, a dedicated schema owner and a direct or session-pooled connection for migrations. Example shape `postgresql://USER:PASSWORD@HOST/DB?sslmode=verify-full`.|
|REDIS_URL, REDIS_PREFIX|Use a private Redis instance with TLS and a prefix unique to this deployment. All gateways must share the database, prefix and Redis. Without Redis, run a single gateway.|
|GEMINI_API_KEY, GEMINI_MODEL|Server-only [Gemini API](https://ai.google.dev/gemini-api/docs/text-generation) key. Default model `gemini-3.5-flash-lite`. Check availability and quota in [the model catalogue](https://ai.google.dev/gemini-api/docs/models).|
|ARCHIVE_GAMES|Optional. Set true on producers to losslessly compress older games in PostgreSQL. Monitor storage and keep backups.|
|SIMULATOR|Defaults to on. Set false only on a dedicated follower. At least one producer must stay up.|
|SCHEDULED_REPLAY|Set true on producers for a new installation. Local preview enables this automatically. For a rolling upgrade, deploy this version to every gateway before enabling the flag. Once a schedule exists, a restarted producer resumes it. Earlier readers cannot distinguish future balls and must stay offline.|
|PORT, TRUST_PROXY_HOPS|Port defaults to 3000. Set trusted proxy hops only behind a fixed proxy chain that blocks direct requests.|
|VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT|Generate keys once with `npx web-push generate-vapid-keys`. Set a real HTTPS contact URL or mailto address. Keep the private key server-side and stable across releases.|

Gemini receives delivery facts, the submitted question or the chat text needed to perform its task. It receives no bearer token or email from the application. Free-form fan input may itself contain personal information. The model chooses from grounded outputs. The score arrives first. Without a key, commentary and highlights use local facts, Ask uses a limited intent matcher and chat uses a basic abuse filter. These fallbacks do not count as live AI validation. When configured moderation is unavailable, chat returns 503 and invites a retry.

### Verification

|Command|What it checks|
|---|---|
|`npm run build`|TypeScript and Vite production build.|
|`npm test`|Scoring, real PostgreSQL migrations and transactions, auth, HTTP contract, WebSocket replay, chat, prediction races, restarts and Gemini SDK against a local test endpoint. Set TEST_REDIS_URL to an isolated Redis server before starting the command to also run cross-gateway relay and two-process failover tests.|
|`npm run test:browser`|After building, Playwright uses isolated browser contexts with PostgreSQL to exercise account forms, chat, picks, rankings, Ask, alerts, offline recovery and the winning over. It also checks narrow layouts, long names, keyboard focus and reduced motion. Set BROWSER_CHANNEL to another installed Playwright channel if needed.|
|`npm run load:local -- 50 12`|Starts an isolated PostgreSQL database and HTTP server. Tests 50 sockets, 12 deliveries and a reconnect. Omitting the two arguments defaults to 50 sockets and six deliveries.|
|`npm run load:local -- 50 12 --slow-refill`|Delays a real database insert by 2.2 seconds in the isolated test, checks the delay occurred, and applies the same one-second limit to all live receipts.|
|`npm run load -- https://YOUR-HOST 50 12`|Run against your own deployment using synchronized clocks. Requires every measured live receipt below 1000 ms and verifies missed sequence IDs against REST.|
|`npm run test:push`|After building, opt in to an actual network test of Chrome Web Push. Uses a temporary browser profile, a local test server, a disposable PostgreSQL database and fresh VAPID keys. Verifies service-worker acknowledgements for a test and two successive wickets. Requires Chrome and access to Google’s push service.|
|`npm run test:gemini`|Opt-in check making up to five real Gemini requests with synthetic inputs. Checks 16 lines of commentary from one batch, a grounded answer, an unsupported forecast, clean and abusive chat, and a three-highlight recap. Uses API quota.|
|`npm run db:generate`|Generate a reviewed SQL migration after changing server/schema.ts.|

Never point test tools at a service you do not control. Integration tests create their own PostgreSQL databases. Browser traces on failure are ignored by Git.

On 24 December 2026, [the clean Linux run for d5759a3](https://github.com/Syanx24/krikbuzz-live/actions/runs/51639344206) passed the build, Node, browser and local load checks. The Windows suite passed 44 Node tests with Redis enabled and six browser journeys. Two additional loopback runs checked delivery frequency and reconnects with 50 clients.

|Initial balls per client|Initial receipts|Initial p95 / maximum|Maximum live latency during recovery|Longest delivery gap|Missed balls replayed in order|
|---|---|---|---|---|---|
|18|900|37 / 41 ms|353 ms|2,742 ms|3 of 3|
|30|1,500|37 / 79 ms|26 ms|1,961 ms|3 of 3|

The [hosted test](https://github.com/Syanx24/krikbuzz-live/actions/runs/51641893974) passed against the public HTTPS and WSS origin from a separate Linux runner. It checks 600 receipts across 50 clients, enforces sub-second live latency and a three-second maximum gap, then compares missed sequence numbers against REST. Rerun **Hosted match check** from Actions to use a fresh GitHub runner. The test subtracts a server timestamp from the client clock, so both hosts need synchronized clocks. The local Windows clock was roughly six seconds ahead during the first cross-host attempt, which failed. The same thresholds apply on both runners.

## Feature status

|Area|Implementation and verification|
|---|---|
|M1–M5|Local checks cover server roles, legal overs, reconnects, compressed history, 10/3/0 scoring and rolling chat limits. The public preview passed signup, login, fan rejection at the admin route, prediction locking, duplicate rejection, exact scoring and moderation. Earlier hosted tests exposed latency spikes during immediate writes. See the linked run history for individual results and the architecture notes for the new release clock.|
|M6 and G2|Real Gemini checks passed for a 16-delivery batch, grounded Ask, clean and abusive chat, and three highlights. The deployment also returned a grounded top scorer, a refusal for a forecast, HTTP 422 for abuse, stored AI lines and an AI innings recap. If a batch is interrupted, startup can restore missing lines from exact cached choices in the three most recent games.|
|M7|A clean Chrome context verified the public app at 320, 390, 768, 1024 and 1440 px with no horizontal overflow, plus offline reload and reconnect. Physical devices and a screen-reader review remain.|
|G1|Redis Pub/Sub and expiring standings cache exercised with two independent gateway instances and shared PostgreSQL locally. The free preview runs one web instance with private Redis and PostgreSQL.|
|Bonus|Offline scorecard reload tested in Chrome. The bell controls in-page wicket banners and device push separately. A disposable Chrome profile confirmed a test notification and a natural wicket from the hosted service. Device permission and OS settings still control delivery. Voice fills the Ask field on [supported browsers](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) with microphone permission. Typed input remains available.|

### Wicket alerts

New wickets trigger an in-page banner by default while the match is visible. Older deliveries on reconnect are silent. For device push, open the bell in a regular browser window on HTTPS or the local production preview, enable alerts and allow notifications. Use **Send test alert**. The server reports acceptance by the push provider. The service worker separately confirms receipt after the browser accepts the notification for display. OS notification settings can still hide banners.

Permission belongs to the exact site and browser profile. For example, localhost and 127.0.0.1 have separate subscriptions. Open the bell to restore a matching subscription after a server reset. If a test never arrives, refresh, disable device alerts, then enable them again. Keep the VAPID pair stable and use a public HTTPS contact URL. On Windows, check [notification settings and Do Not Disturb](https://support.microsoft.com/en-gb/windows/experience/notifications-and-do-not-disturb-in-windows).

## Deployment

Use the included Dockerfile or a long-lived Node web service. Build with `npm ci && npm run build`. Run `npm start`. Put TLS and WebSocket upgrades on the same origin, disable scale-to-zero, keep database and Redis close to the gateways, and mount secrets through the platform. Keep both gateways on the same release. The container uses the managed database and has no local persistence requirements. The preview uses this Dockerfile with the service’s private database URL.

Check `/api/health` and also sample `/api/matches` for sequence progress. Confirm HTTPS and WSS in an incognito window. Run the load check externally, restart a gateway, inspect replay, and run the real Gemini smoke test. Check provider costs, backup restores, egress, quota and storage. Monitor [project quota](https://ai.google.dev/gemini-api/docs/rate-limits) before and after launch. The server batches up to 16 played deliveries or waits 35 seconds for a partial batch. A cold eight-minute replay typically takes 16 commentary calls and two recap calls if all responses succeed. The server shares duplicate work and saves only validated choices in PostgreSQL. Once those prompts are cached, identical loops use no additional background requests. Ask and moderation still need quota. A provider outage leaves the scoreboard live with local commentary.

For Railway, set the Dockerfile, health path `/api/health`, health timeout of 120 seconds and restart-on-failure policy in service settings. New services should use [service settings or Infrastructure as Code](https://docs.railway.com/infrastructure-as-code) because `railway.json` is a legacy format. The preview was deployed from an exported Git tree without the legacy file. Publish only the web service. Set PORT to the same port used by the domain. Use private references for PostgreSQL and Redis, keep `ARCHIVE_GAMES=true`, and watch storage and credits. [Trial and Free plan limits](https://docs.railway.com/pricing/free-plan) can interrupt service. Verify the project remains reachable at the end of the trial.

## AI usage log

- Codex helped build and test the client-side reconnect recap, including extras, personal over results, milestones, innings changes, replay rollover and a timed 30-second disconnect on desktop and mobile.

- OpenAI Codex assisted with requirements analysis, design, implementation, debugging, tests, documentation and the migration to PostgreSQL, Drizzle and Gemini.
- OpenAI image generation produced the earlier night stadium in public/stadium.webp. Codex helped implement the responsive dashboard, original batter artwork in [drive.svg](public/drive.svg), motion and browser regression tests. The app bundles [Outfit](https://fontsource.org/fonts/outfit) locally through Fontsource. The flags and ball logo are vector artwork in the project.
- Runtime AI is Google Gemini through the server SDK. The model has no SQL access. The automated suite and CI use controlled replies. The opt-in live check uses a real key with synthetic inputs. During integration testing Gemini rejected a five-second SDK deadline. The adapter now sends a 15-second server deadline and enforces local waits of three seconds for Ask, 7.5 seconds for moderation and 12 seconds for background work. Codex helped add quota backoff, replay caching, timing checks and the separation between scored and practice picks.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the event flow, data model, API and trade-offs.
