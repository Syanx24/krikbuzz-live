# Krikbuzz Live

A mobile match centre for a continuous **historical replay** of India vs Pakistan at Melbourne Cricket Ground on 23 October 2022. Watch without an account, inspect the scorecard and ask a question. Sign in for over predictions and fan chat. On mobile, switch between Commentary and Chat under the live score. On wider screens, chat sits beside commentary. **Krikbuzz Ai** opens the match Q&A.

## The demo match

Room `demo` replays the 2022 ICC Men's T20 World Cup Super 12 match from the first delivery through Ashwin’s winning single. Pakistan score 159/8 and India reach 160/6 on the final ball. All 251 deliveries run at roughly 1.9 seconds each, about eight minutes per match. The next replay starts on the next tick. Everyone shares the same timeline. Fans familiar with the match can anticipate the outcomes of over predictions.

The delivery record in [server/mcg2022.ts](server/mcg2022.ts) is adapted from [Cricsheet](https://cricsheet.org/downloads/) match 1298150, available under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). Names are expanded and deliveries grouped by over. For context see the [ICC match report](https://www.icc-cricket.com/news/the-king-lives-kohli-masterclass-helps-india-beat-pakistan-in-mcg-thriller). Timestamps and commentary belong to the simulation.

## Using the match centre

Open **Live** for the current batters, bowler and ball-by-ball feed. Select **Info** for the toss, venue and officials. The first innings shows CRR and projected score. The chase shows CRR, required rate (RR) and target. **Squads** compares the playing XIs, benches and head coaches. **Points table** shows historical Group 2 standings. **Leaderboard** ranks fans.

In **Graphs**, tap an over or focus the graph and use the left and right arrows to compare scores, rates, over totals and estimated win probability. The win estimate uses a simple scoring model.

On the **Wagon wheel**, tap a position to see the number of singles, doubles, triples, fours and sixes and their combined runs off the bat. The next scoring shot ends the selection. Use **Latest** to return immediately and clear the filters. Directions are approximate, based on [India Today](https://www.indiatoday.in/sports/cricket/story/india-vs-pakistan-live-score-ind-pak-updates-t20-world-cup-super-12-rohit-babar-kohli-2288631-2022-10-23), [Cricket World](https://www.cricketworld.com/cricket/india-vs-pakistan/match/commentary/52668) for Pakistan's 9.3 and [NDTV Sports](https://sports.ndtv.com/cricket/live-commentary/ind-vs-pak-super-12-match-4-melbourne-inpk10232022209250). The replay has no measured shot coordinates.

**Predictions** awards points only for a locked next-over range. The exact range earns 10 points, the adjacent range earns 3 and a miss earns 0. Only one pick per fan per over is accepted. All extra challenges, including wickets and milestones, track personal practice accuracy only. The grid shows up to eight questions, drops to three near the finish and pauses at the innings break. Results update at over end.

Top-ten fans get a live rank under their name in **Chat**. Authors can remove their messages. Tap your profile icon, choose a face and select **Save profile**. Your avatar updates on existing messages and the leaderboard. Your cricket preferences stay private. Account deletion requires your password.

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

Repeat the load check against the public origin to include its proxy, database and network latency.

## Feature status

|Area|Implementation and verification|
|---|---|
|M1–M5|Implemented and exercised locally with automated checks, including server-side roles, illegal balls, ordered recovery, 10/3/0 scoring, rolling chat limits and replay across compressed history. Live host verification pending.|
|M6 and G2|Verified all four Gemini operations with live gemini-3.5-flash-lite replies and synthetic match data on 24 December 2026. A local integration run checked the WebSocket commentary patch, REST persistence, grounded answer, chat 201 and 422, and the three-highlight recap. Hosted verification pending.|
|M7|Responsive UI, native dialogs, labelled controls, pause/filter, error and empty states. Automated browser journey passed locally. Physical devices and a screen-reader review remain.|
|G1|Redis Pub/Sub and expiring standings cache exercised with two independent gateway instances and shared PostgreSQL locally.|
|Bonus|Offline scorecard reload tested in Chrome. The bell controls in-page wicket banners and device push separately. Verify device notifications on each public origin. Voice fills the Ask field on [supported browsers](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) with microphone permission. Typed input remains available.|

### Wicket alerts

New wickets trigger an in-page banner by default while the match is visible. Older deliveries on reconnect are silent. For device push, open the bell in a regular browser window on HTTPS or the local production preview, enable alerts and allow notifications. Use **Send test alert**. The server reports acceptance by the push provider. The service worker separately confirms receipt after the browser accepts the notification for display. OS notification settings can still hide banners.

Permission belongs to the exact site and browser profile. For example, localhost and 127.0.0.1 have separate subscriptions. Open the bell to restore a matching subscription after a server reset. If a test never arrives, refresh, disable device alerts, then enable them again. Keep the VAPID pair stable and use a public HTTPS contact URL. On Windows, check [notification settings and Do Not Disturb](https://support.microsoft.com/en-gb/windows/experience/notifications-and-do-not-disturb-in-windows).

## Deployment

Use the included Dockerfile or a long-lived Node web service. Build with `npm ci && npm run build`. Run `npm start`. Put TLS and WebSocket upgrades on the same origin, disable scale-to-zero, keep database and Redis close to the gateways, and mount secrets through the platform. Keep both gateways on the same release. The container uses the managed database and has no local persistence requirements. The Docker image and hosted deployment still need verification.

Check `/api/health` and also sample `/api/matches` for sequence progress. Confirm HTTPS and WSS in an incognito window. Run the load check externally, restart a gateway, inspect replay, and run the real Gemini smoke test. Check provider costs, backup restores, egress, quota and storage. Monitor [project quota](https://ai.google.dev/gemini-api/docs/rate-limits) before and after launch. The server batches up to 16 played deliveries or waits 35 seconds for a partial batch. A cold eight-minute replay typically takes 16 commentary calls and two recap calls if all responses succeed. The server shares duplicate work and saves only validated choices in PostgreSQL. Once those prompts are cached, identical loops use no additional background requests. Ask and moderation still need quota. A provider outage leaves the scoreboard live with local commentary.

For Railway, [railway.json](railway.json) selects the Dockerfile, health endpoint and restart policy. Connect the web service to PostgreSQL and Redis via environment variables, keep sleep disabled, and set a public domain for HTTPS. Leave PORT to the host. Set secrets separately from the source. Verify database TLS and backups before launch. Set ARCHIVE_GAMES=true on small databases. Monitor free disk space and account usage. Deployment configuration alone does not guarantee uptime.

## AI usage log

- OpenAI Codex assisted with requirements analysis, design, implementation, debugging, tests, documentation and the migration to PostgreSQL, Drizzle and Gemini.
- OpenAI image generation produced the earlier night stadium in public/stadium.webp. Codex helped implement the responsive dashboard, original batter artwork in [drive.svg](public/drive.svg), motion and browser regression tests. The app bundles [Outfit](https://fontsource.org/fonts/outfit) locally through Fontsource. The flags and ball logo are vector artwork in the project.
- Runtime AI is Google Gemini through the server SDK. The model has no SQL access. The automated suite and CI use controlled replies. The opt-in live check uses a real key with synthetic inputs. During integration testing Gemini rejected a five-second SDK deadline. The adapter now sends a 15-second server deadline and enforces local waits of three seconds for Ask, 7.5 seconds for moderation and 12 seconds for background work. Codex helped add quota backoff, replay caching, timing checks and the separation between scored and practice picks.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the event flow, data model, API and trade-offs.
