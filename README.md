# Krikbuzz Live

[Open the live match](https://web-production-75800154.up.railway.app) · [Live match API](https://web-production-75800154.up.railway.app/api/matches) · [Health check](https://web-production-75800154.up.railway.app/api/health)

Krikbuzz Live replays India vs Pakistan at the Melbourne Cricket Ground on 23 October 2022. Everyone watches the same **historical replay**. Follow the score, read commentary and ask questions without an account. Sign in to predict the next over or post in fan chat.

[Run locally](#run-locally) · [Test logins](#test-logins) · [API and WebSocket contract](ARCHITECTURE.md#public-contract) · [Verification](#verification) · [Feature status](#feature-status) · [AI usage log](#ai-usage-log)

## The demo match

Room `demo` replays all 251 deliveries of the 2022 ICC Men's T20 World Cup Super 12 match at roughly 1.9 seconds per delivery. Pakistan score 159/8 and India reach 160/6 on Ashwin’s winning single. Each replay lasts about eight minutes. The next game starts on the next tick, and the delivery sequence number (`seq`) keeps increasing. Fans who know the match can anticipate prediction outcomes.

The delivery record in [server/mcg2022.ts](server/mcg2022.ts) is adapted from [Cricsheet](https://cricsheet.org/downloads/) match 1298150, available under the [Open Data Commons Attribution License v1.0](https://opendatacommons.org/licenses/by/1-0/). Names are expanded and deliveries grouped by over. For context see the [ICC match report](https://www.icc-cricket.com/news/the-king-lives-kohli-masterclass-helps-india-beat-pakistan-in-mcg-thriller). Timestamps and commentary belong to the simulation.

### Try the demo

1. Open **Live** in two tabs. Both follow the same score. Refresh the [match list](https://web-production-75800154.up.railway.app/api/matches) after a few seconds to see `seq` increase for room `demo`.
2. In **Ask the match**, try “Who is the top scorer?” and compare the answer with the current innings in **Scorecard**. Then ask “Who will win tomorrow?” The app declines forecasts. The API returns the answer, its source and the `seq` used. The dialog labels local answers **Scorecard lookup**.
3. Once the score appears, take one tab offline for about 30 seconds, then reconnect. Open **What did I miss? → View missed commentary**. The recap stays fixed while the live score advances.
4. With a [fan account](#test-logins), open **Predictions**, choose a run range and select **Lock prediction**. Check **Leaderboard** after the predicted over ends.

## Using the match centre

Open **Live** for the current batters, bowler and ball-by-ball feed. Select **Info** for the toss, venue and officials. The first innings shows CRR and projected score. The chase shows CRR, required rate (RR) and target. **Squads** compares the playing XIs, benches and head coaches. **Points table** shows historical Group 2 standings. **Leaderboard** ranks fans.

In **Graphs**, tap an over or focus the graph and use the left and right arrows to compare scores, rates, over totals and estimated win probability. The win estimate uses a simple scoring model.

On the **Wagon wheel**, tap a position to see the number of singles, doubles, triples, fours and sixes and their combined runs off the bat. The next scoring shot ends the selection. Use **Latest** to return immediately and clear the filters. Directions are approximate, based on [India Today](https://www.indiatoday.in/sports/cricket/story/india-vs-pakistan-live-score-ind-pak-updates-t20-world-cup-super-12-rohit-babar-kohli-2288631-2022-10-23), [Cricket World](https://www.cricketworld.com/cricket/india-vs-pakistan/match/commentary/52668) for Pakistan's 9.3 and [NDTV Sports](https://sports.ndtv.com/cricket/live-commentary/ind-vs-pak-super-12-match-4-melbourne-inpk10232022209250). The replay has no measured shot coordinates.

**Predictions** accepts one pick per fan for the next over. Choose **0–5**, **6–10** or **11+** runs before the first delivery, even if it turns out to be a wide or no-ball. Extras count. An exact range earns 10 points, a neighbouring range earns 3 and any other pick earns 0. For example, if the over costs 8 runs, a 6–10 pick earns 10 points. Standings accumulate across replays. Wickets, milestones and other practice challenges only affect personal accuracy.

On mobile, switch between **Commentary** and **Chat** under the live score. Wider screens show both together. Chat allows five messages per fan in a rolling ten-second window. Top-ten fans get a live rank under their name. Authors can remove their messages. Tap your profile icon, choose a face and select **Save profile**. Your avatar updates on existing messages and the leaderboard. Your cricket preferences stay private. Account deletion requires your password.

### Catch up after a disconnect

**What did I miss?** appears when the app recovers missed deliveries. Compare the scores and overs before and after the gap, along with elapsed time, runs, fours, sixes and wickets. A reload while offline loses the original timer, so the card says **Back online**. On small screens with the keyboard open, the recap can stay hidden until you leave the chat input. Your draft stays in place.

**View missed commentary** shows up to the last 60 missed deliveries, oldest first, including dismissals, batting milestones every 25 runs, innings changes and results. The totals cover the entire interruption. The browser builds the recap from the ordered WebSocket replay without calling Gemini.

If you were signed in, the recap checks your five most recent over predictions and shows points for overs that ended in those deliveries. Practice picks are excluded. If a result is still **Pending** after two automatic retries, select **Refresh pending results** to check again without submitting another pick.

## Run locally

Use Node.js 24.14 or newer in the 24.x series (tested with 24.16.0), npm and a non-root account on Windows, macOS or Linux. The browser tests use Chrome. A fresh checkout runs without an `.env` file, API key or external database.

```sh
git clone https://github.com/Syanx24/krikbuzz-live.git
cd krikbuzz-live
npm ci
npm run build
npm run local
```

Open [the local app](http://127.0.0.1:3000). The first run initializes PostgreSQL on loopback port 55432 under the ignored `data/` directory. Stop with Ctrl+C. Only run one local cluster at a time.

`npm run local` ignores `DATABASE_URL` but still reads other settings from the environment and `.env`. Leave `REDIS_URL` and `GEMINI_API_KEY` unset for a self-contained replay. Use a separate Redis instance or prefix for local testing.

For a local build with a configured Gemini key, `npm run local -- --interactive-ai` sends only Ask and chat moderation requests to Gemini. The simulator uses local commentary and recaps in this mode to preserve quota. Omit the flag to exercise all four operations.

For Vite development use `npm run dev`. It uses `DATABASE_URL` when set and otherwise starts the same local cluster. Restart for server changes. To run a built release with managed PostgreSQL, set `DATABASE_URL` and use `npm start`. Schema migrations run at startup.

### Test logins

Start with **Sign in → New here? Create account**. Example local test data is `fan@example.test`, `TestFan-2026!`, username `TestFan`. Create it on your own local instance, then sign out and sign back in. No public account has been pre-created. On a shared host use a unique address and password. Reading scores, standings and Ask do not require sign-in.

To test admin locally, set `ADMIN_EMAIL` and a strong `ADMIN_PASSWORD` for an unused address before startup. Sign in and call `POST /api/matches/demo/simulate` with `Authorization: Bearer <token>`. Expect HTTP 401 without a session and 403 with a fan token. In scheduled mode an admin request waits for the next delivery. Changing the environment password does not rotate an existing password. Never publish admin credentials.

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

## Verification

### Results for [`b6dbfd7`](https://github.com/Syanx24/krikbuzz-live/commit/b6dbfd737e602111e1b15fa9c33f4e084f8c5462) on 25 December 2026

|Check|Observed result|
|---|---|
|[Build and automated tests](https://github.com/Syanx24/krikbuzz-live/actions/runs/51758941112)|49 Node tests and 8 browser tests passed. The isolated 50-client test also passed with a 2,203 ms delay in a PostgreSQL write.|
|[Hosted WebSocket check](https://github.com/Syanx24/krikbuzz-live/actions/runs/51759322687)|50 clients received 12 deliveries each. Across 600 receipts, p95 latency was 61 ms and the maximum was 68 ms. One client recovered all three missed deliveries in order. Live traffic during and after reconnect peaked at 66 ms.|
|Separate 30-second disconnect on the live site|A phone-sized browser and a desktop browser recovered the same 16 deliveries in REST order. Both received the next live ball alongside 48 uninterrupted viewers. The recap showed India moving from 102/4 to 129/4 and Kohli reaching 50.|

The [load test](tests/load.ts) compares each client’s arrival time with the server’s scheduled delivery time. Both clocks must be synchronized. Every measured live receipt must arrive in under one second, scheduled deliveries must be at most three seconds apart, and replayed sequence numbers must match REST. See the [hosted run history](https://github.com/Syanx24/krikbuzz-live/actions/workflows/hosted.yml) for individual runs or rerun **Hosted match check** from GitHub Actions.

### Run the checks

|Command|What it checks|
|---|---|
|`npm run check`|TypeScript type checking without building the client.|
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

## Feature status

|Area|Implementation and verification|
|---|---|
|M1 · Accounts|The live site passed signup, login and account deletion. The admin simulation route rejected anonymous requests (401) and fans (403). [Contract tests](tests/contract.test.ts) also check logout and server-assigned roles.|
|M2 · Scoring and storage|[Replay tests](tests/mcg2022.test.ts) check every over, extras, wickets, both final scores and the next game’s sequence number. Integration tests cover restarts and compressed history.|
|M3 · Live updates|The [hosted test](#verification) checked 50 WebSocket clients and ordered recovery. Earlier runs exposed delays during database writes. The [release clock](ARCHITECTURE.md#ball-lifecycle) now schedules deliveries ahead of time.|
|M4 · Predictions|The live site rejected late picks. Isolated tests check competing submissions, duplicate rejection, 10/3/0 scoring and [practice picks](tests/markets.test.ts) staying out of the leaderboard.|
|M5 · Chat|The live site rejected abusive text (422). Integration tests verify delivery to other viewers and the per-fan rate limit (429).|
|M6 and G2 · Gemini|Real Gemini checks covered a 16-delivery commentary batch, match questions, moderation and three highlights per innings. On the live site the top scorer matched the scorecard, a forecast was refused and both innings had AI recaps. Repeated games can reuse validated commentary and recap choices.|
|M7 · Interface|Chrome checks covered all 11 match tabs and widths of 320, 390, 768, 1024 and 1440 px, plus offline reload and reconnect. Physical-device and screen-reader checks remain open.|
|G1 · Multiple gateways|[Redis tests](tests/redis.test.ts) and [failover tests](tests/failover.test.ts) passed in CI with two gateways and shared PostgreSQL. The live site runs one web instance with private Redis and PostgreSQL.|
|Bonus · Offline, push and voice|Chrome reloaded the cached scorecard offline. A separate Chrome profile confirmed a test notification and a wicket notification from the hosted service. Voice input fills the Ask field on [supported browsers](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) with microphone permission. A physical microphone test remains open.|

### Wicket alerts

New wickets trigger an in-page banner by default while the match is visible. Older deliveries on reconnect are silent. For device push, open the bell in a regular browser window on HTTPS or the local production preview, enable alerts and allow notifications. Use **Send test alert**. The server reports acceptance by the push provider. The service worker separately confirms receipt after the browser accepts the notification for display. OS notification settings can still hide banners.

Permission belongs to the exact site and browser profile. For example, localhost and 127.0.0.1 have separate subscriptions. Open the bell to restore a matching subscription after a server reset. If a test never arrives, refresh, disable device alerts, then enable them again. Keep the VAPID pair stable and use a public HTTPS contact URL. On Windows, check [notification settings and Do Not Disturb](https://support.microsoft.com/en-gb/windows/experience/notifications-and-do-not-disturb-in-windows).

## Deployment

Use the included Dockerfile or a long-lived Node web service. Build with `npm ci && npm run build`. Run `npm start`. Put TLS and WebSocket upgrades on the same origin, disable scale-to-zero, keep database and Redis close to the gateways, and mount secrets through the platform. Keep both gateways on the same release. The container uses the managed database and has no local persistence requirements. The preview uses this Dockerfile with the service’s private database URL.

Check `/api/health` and also sample `/api/matches` for sequence progress. Confirm HTTPS and WSS in an incognito window. Run the load check externally, restart a gateway, inspect replay, and run the real Gemini smoke test. Check provider costs, backup restores, egress, quota and storage. Monitor [project quota](https://ai.google.dev/gemini-api/docs/rate-limits) before and after launch. The server batches up to 16 played deliveries or waits 35 seconds for a partial batch. A cold eight-minute replay typically takes 16 commentary calls and two recap calls if all responses succeed. The server shares duplicate work and saves only validated choices in PostgreSQL. Once those prompts are cached, identical loops use no additional background requests. Ask and moderation still need quota. A provider outage leaves the scoreboard live with local commentary.

For Railway, set the Dockerfile, health path `/api/health`, health timeout of 120 seconds and restart-on-failure policy in service settings. New services should use [service settings or Infrastructure as Code](https://docs.railway.com/infrastructure-as-code) because `railway.json` is a legacy format. The preview was deployed from an exported Git tree without the legacy file. Publish only the web service. Set PORT to the same port used by the domain. Use private references for PostgreSQL and Redis, keep `ARCHIVE_GAMES=true`, and watch storage and credits. [Trial and Free plan limits](https://docs.railway.com/pricing/free-plan) can interrupt service. Verify the project remains reachable at the end of the trial.

## AI usage log

- OpenAI Codex assisted with requirements analysis, design, implementation, debugging, tests, documentation and the migration to PostgreSQL, Drizzle and Gemini.
- Codex helped build and test the reconnect recap, including extras, personal over results, milestones, innings changes, replay rollover and a timed 30-second disconnect in desktop and mobile layouts. It also helped document the demo and verify the linked test runs.
- OpenAI image generation produced the earlier night stadium in public/stadium.webp. Codex helped implement the responsive dashboard, original batter artwork in [drive.svg](public/drive.svg), motion and browser regression tests. The app bundles [Outfit](https://fontsource.org/fonts/outfit) locally through Fontsource. The flags and ball logo are vector artwork in the project.
- Runtime AI is Google Gemini through the server SDK. The model has no SQL access. The automated suite and CI use controlled replies. The opt-in live check uses a real key with synthetic inputs. During integration testing Gemini rejected a five-second SDK deadline. The adapter now sends a 15-second server deadline and enforces local waits of three seconds for Ask, 7.5 seconds for moderation and 12 seconds for background work. Codex helped add quota backoff, replay caching, timing checks and the separation between scored and practice picks.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the event flow, data model, API and trade-offs.
