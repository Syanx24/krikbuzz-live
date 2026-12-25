# Krikbuzz Live architecture

```mermaid
flowchart TD
  Fan[React 19, Tailwind and Vite PWA] -->|HTTPS and native WSS| Edge[Always-on origin]
  Edge --> A[Node 24, Express 5 and ws gateway A]
  Edge --> B[Node 24, Express 5 and ws gateway B]
  A <-->|Drizzle| PG[(Managed PostgreSQL)]
  B <-->|Drizzle| PG
  A <--> R[(Redis Pub/Sub and standings cache)]
  B <--> R
  A --> G[Gemini]
  B --> G
  A --> Push[Web Push]
  B --> Push
  Fan --> Local[Cached app shell and last scorecard]
```

## Ball lifecycle

The only room is `demo`. Unknown IDs are rejected. The server replays the Melbourne 2022 fixture from [Cricsheet](https://cricsheet.org/downloads/) match 1298150, adapted under [ODC-By 1.0](https://opendatacommons.org/licenses/by/1-0/). Each committed JSONB ball contains a fixture ID and a zero-based delivery index. A restarted producer resumes at the next event. A new fixture starts a fresh game without rewinding the durable sequence. Existing game history stays replayable. The browser ignores saved scorecards from a different fixture.

The script records bowling changes, scoring events and dismissals. The engine computes strike changes and every total. Bat runs are separate from team runs. Wides are excluded from balls faced. Byes and leg byes are excluded from bowling figures. A run-out counts only against the team. The final over includes a six on a no-ball (seven team runs), a wide that preserves the free hit, three byes, a stumping, a wide and the winning single. The server never sends future events in a match snapshot.

1. The simulator stores a rolling queue of six deliveries in PostgreSQL and refills it with three left. The transaction locks the match and resumes from the physical tail, so concurrent producers agree on sequence and time. Each timestamp is the scheduled instant at which the replay delivers that ball. It is fixed before insertion, spaced 1.9 seconds apart and never adjusted to hide late delivery. Only committed rows enter a gateway timer. The local clock and production hosts must be synchronized.
2. The scoring function assigns last committed seq + 1. Wides and no-balls carry a sequence number and contribute to runs. Only legal deliveries increment legalBalls. Display overs as quotient.remainder under division by six. Run rate is six times total runs divided by legal balls, or zero before the first legal ball. End on all out, 120 legal balls or reaching the target. Never reuse a seq at a game boundary.
3. All public reads enforce the same release time, including the match head, history, snapshot, Ask, practice markets and reconnect cursor. Prediction validation reads the released head under the match lock. The first ball of an over closes picks even if the gateway timer runs late. Admin simulation joins the next clock tick in scheduled mode. With the clock disabled an admin can step the simulator directly.
4. At release the gateway broadcasts immediately to local fans and publishes through Redis. Concurrent gateways deduplicate by seq. A separate worker locks the oldest released pending row, settles any completed over and clears the pending flag atomically. Failed transactions remain eligible for retry after a restart. It then refreshes standings, runs commentary and highlights, and sends wicket alerts. A crash after settlement can interrupt optional enrichments. A prolonged storage outage can exhaust the queue. Monitor refill time and release lag separately.
5. A gateway keeps an applied cursor per socket. It reads at most 128 stored balls at a time, checking for consecutive IDs. Live arrivals during replay raise the known upper bound. A single reader advances that socket until caught up. A missing published sequence triggers replay, and a periodic PostgreSQL head check also catches a dropped last notification. [Redis Pub/Sub](https://redis.io/docs/latest/develop/pubsub/) can lose a message, so all durable recovery comes from PostgreSQL. Only ball events advance the cursor. The browser requests an optional `heartbeat=1`. During pauses the gateway confirms the unchanged PostgreSQL head every four seconds. A matching head refreshes the browser watchdog without moving its cursor. Standard clients see the original event contract.
6. A new browser opens with a current-game snapshot. A returning browser subscribes from the last applied seq in its cached scorecard. An HTTP refresh cannot move that cursor past a missing socket event. The browser ignores stale IDs, reconnects on gaps or stalled heartbeats and refreshes non-ball panels. The service worker caches the static shell. Browser storage holds the current scorecard for offline reads. Mutating operations need a connection.

### What did I miss?

The browser remembers the last displayed score when the connection drops. It counts only missed deliveries accepted by the existing sequence check, preserving the totals if a retry interrupts recovery. Once the cursor reaches the reconnect snapshot, the card freezes its score and the live feed continues. The recap counts extras toward team runs and uses batter runs for boundaries and milestones. It retains the last 60 missed deliveries for the commentary dialog. This display limit leaves the full WebSocket replay unchanged.

For a signed-in fan, the card matches completed overs to the server's scored predictions by game, innings and over. Pending results can be refreshed without resubmitting a pick. The recap uses no Gemini calls and never changes the replay cursor, score or leaderboard.

## Rendering the live match

One React subscription drives the entire dashboard. CSS moves navigation and reflows the controls at phone widths, so resizing keeps the socket, drafts and focused input. Pausing commentary keeps a snapshot of the visible feed while the live cursor continues to advance. Resuming shows the current match even if the replay has looped.

The score renders directly from the latest accepted ball. A separate sequence marker enables short animations for visible, fresh deliveries. Replayed balls, cached scores and commentary edits do not trigger a second celebration. Reduced motion disables transitions and skips the animation calls. The service worker discovers the hashed scripts, styles and preloaded font from the built HTML, caches the illustration and replaces obsolete Krikbuzz shells on activation.

### Match analysis

All six graphs read the current replay up to the last released delivery. The worm, run-rate and bar views use the last ball of each over, including the unfinished over. Both partners share the stand's extras and the dismissal delivery counts toward that stand. The win estimate uses a baseline of eight runs per over, wickets relative to balls faced and a narrowing margin as the chase progresses. It is illustrative and has no role in grading.

The wagon wheel takes runs only from committed `batRuns`. Boundary directions use Melbourne delivery indices. Singles, doubles and triples use a separate ordered list of approximate sectors for each innings. The wheel assigns sectors before filtering or mirroring for left-handed batters. A manual selection stores the sequence of the latest scoring shot. It expires as soon as that sequence changes, including on replay after reconnecting. A wide, a bye or a commentary edit leaves it in place.

## Tables and invariants

|PostgreSQL relation|Purpose|
|---|---|
|users, sessions|Unique normalized email, salted scrypt hash and server role. A session stores only the digest of a random bearer token, a user reference and expiry. Logout revokes that digest. Browser persistence trades convenience for exposure to same-origin script compromise.|
|balls|The sequence primary key orders deliveries. The game and seq index serves the scorecard. JSONB holds the immutable release time and score. An indexed pending flag identifies unfinished scoring work. Commentary can be enriched after release.|
|ball_archives|Optional gzip-compressed JSON by game, with first and last seq for range lookup. Retains every delivery.|
|predictions|Primary key on user, game, innings, over. The same lock as the simulator protects cutoff checks. Nullable points distinguish pending from a scored miss.|
|specials|One practice choice per user, game, innings and question ID. Check the question under the match lock and resolve it at over end. New choices store null points. The official leaderboard reads only settled over predictions, so old challenge rewards cannot inflate a ranking.|
|chat, quota|Persist accepted text and author. An owner deletion replaces the stored text with a tombstone. A per-user advisory lock serializes quota reservation before moderation. After an immediate check for known abuse, attempts count toward five in a rolling ten seconds.|
|summaries|One recap per game and innings with three highlights.|
|replay_choices|Digest of model, task, instruction and ordered input paired with a validated commentary or recap choice. Contains no fan text.|
|push|Subscription endpoint and keys. Remove expired subscriptions after a 404 or 410. Do not log endpoints or credentials.|

With ARCHIVE_GAMES=true, at the end of a game the producer selects the complete game two games earlier. It checks continuity, stores the compressed payload and verifies a decompression round trip before deleting those individual rows in the same transaction. Readers fall back to the archive when the requested next seq is no longer in balls. This trades decompression on old replays for smaller storage. It does not remove the need for backups. Monitor growth, vacuum and disk capacity.

Redis startup waits up to four seconds for subscription. During a relay outage, local sockets still receive events and each gateway with connected fans checks the PostgreSQL head every 450 ms. Remote chat and other non-ball patches can be lost until a snapshot refresh.

Schema lives in server/schema.ts. Drizzle migrations are tracked in drizzle/. Gateways share one dedicated database. Start with a direct or session-pooled connection because startup uses a session advisory lock to serialize migration checks. Use a pool size within the database connection budget. The current default is ten connections per gateway.

## Public contract

|Route|Input and response|
|---|---|
|GET /api/health|{"status":"ok"}|
|POST /api/auth/signup|{email,password,name} → {token,user}. Signup always creates a fan.|
|POST /api/auth/login|{email,password} → {token,user}. Use Authorization: Bearer TOKEN on protected routes.|
|GET, PATCH, DELETE /api/auth/me|Bearer session required. The public username and avatar ID update through profile events. Chat and standings read the current avatar even on a cached score lookup. Cricket preferences stay private. Deletion requires the current password, removes fan sessions, picks and quota, and anonymizes messages.|
|GET /api/matches|{matches} with demo, latest seq, innings, one-based over, score and nextOver.|
|GET /api/matches/:id/balls?since=N|{balls} strictly after N through the head captured at request start. A missing N means zero. Full history can grow large.|
|GET /api/matches/:id/snapshot|Current game, chat, leaderboard and recent recaps for a fast first paint.|
|WS /ws?matchId=demo&since=N|JSON events. Every delivery has type ball and integer seq. Additional types are chat, profile, leaderboard, commentary and summary. Omit since for live-only.|
|POST /api/matches/:id/predictions|Authenticated {innings,over,bucket}. The client can include game to detect stale submissions. Allowed buckets are 0-5, 6-10 and 11+. Invalid input 400, duplicate or locked 409.|
|GET /api/matches/:id/predictions|Authenticated. Returns the fan's latest five over picks in {predictions}. A null points value means settlement is pending.|
|GET, POST /api/matches/:id/specials|Authenticated recent picks or a new {game,innings,id,choice,over}. Wicket and practice questions require the supplied question’s over. Stale and duplicate picks return 409.|
|GET /api/matches/:id/leaderboard|{leaderboard} with up to 100 fans ordered by points, exact hits and stable user ID.|
|POST /api/matches/:id/chat|Authenticated {text}. Blocked messages return 422 and quota excess returns 429.|
|DELETE /api/matches/:id/chat/:messageId|Only the author may remove a message. The chat event replaces the existing row by ID.|
|POST /api/matches/:id/ask|{question} → {answer,seq,source}.|
|GET /api/matches/:id/push|Public application server key, or null when push is unavailable.|
|POST /api/matches/:id/push|Register or remove this browser’s subscription. Keep all endpoints and key material private.|
|POST /api/matches/:id/push/test|Send a fixed test to the exact stored subscription matching both browser keys. A provider acknowledgement is distinct from the service worker's acknowledgement after showNotification.|
|POST /api/matches/:id/simulate|Admin only. A missing session gives 401, a fan gives 403.|

The API over is one-based. A commentary label of 7.2 means the second legal-ball position of over eight. The open prediction always targets the next over, even if the first delivery of this one was illegal. The final over opens the next innings or game. Exact picks score 10, adjacent buckets 3, opposite buckets 0. A partial final over counts as completed. The leaderboard is cumulative across games. Redis caches its derived rows for ten seconds under a sequence-specific key, so the next released ball changes the key. Settlement refreshes the cached standings.

The live challenge grid fills the remaining slots with practice questions about the next unopened over. In over 20 or with six runs or fewer to chase, the grid narrows to three and practice questions concern the final delivery. `shared/markets.ts` derives both eligibility and results from released balls. A null result means pending. A practice result of -1 means the innings ended before that over began and is excluded from accuracy. The standings query counts only settled rows from predictions. It never reads challenge scores, including historical rewards. Practice cannot change points, pick counts or tie-breaks.

## AI boundaries

The server calls four Gemini tasks. No generated prose is accepted as a source of statistics.

- **Commentary.** Immediately send a local factual line. Gemini composes a lead and finish from a set of clauses derived only from this ball. Accept a validated pair of indices and persist the resulting line. A patch refers to the original seq. Invalid replies leave the local line intact.
- **Ask.** In server/questions.ts, aggregate the stored deliveries for the current innings, or both innings for an explicitly requested match leader. Resolve the full question to a supported fact key, including specific overs, recorded batters, partnerships, officials and team totals in server/matchQueries.ts. Abusive questions return a blocked response with no statistic. Check the model selection against that key and render only a stored calculation. Refuse unknowns, missing targets, predictions and unsupported contexts. Responses carry the snapshot seq. This intentionally limited vocabulary can refuse valid questions or misclassify ambiguous wording.
- **Moderation.** Local checks catch common abusive terms. Gemini reviews remaining text as untrusted input. Only an explicit ALLOW passes when the model answers. A configured provider outage pauses chat. A keyless development run uses a weaker local filter.
- **Highlights.** Combine the final score with two distinct validated facts selected by Gemini, or a deterministic fallback. The client shows the three lines under Highlights.

Each task has a concurrency cap. A 429 starts a shared cooldown using provider retry details, including the Pacific reset for a daily limit. Other failures back off per task. The SDK uses a 15-second server deadline and one attempt. Local waits are three seconds for Ask, 7.5 seconds for chat and 12 seconds for background work. The server reuses exact moderation verdicts and Ask intent tokens in memory for up to five minutes. The answer itself always comes from the current scorecard.

Each gateway batches up to 16 already-played, uncached deliveries and flushes a partial batch after 35 seconds. The model chooses a pair of indices independently per record. An unexpected array length rejects the entire response. Each choice can reference only the original ball’s clauses. A cold start can show local lines during warm-up. Duplicate prompts share pending work. A repeated replay uses the saved Gemini choice only when the model, instruction and every clause match. Recaps use the same durable cache and bypass the commentary queue. Invalid responses and fallbacks are never saved as model choices. On startup a background sweep checks local lines from the three most recent games. It only restores exact cached choices, without new model calls or replaying socket events. A conditional JSONB update changes only the two commentary fields while the source is still local. Misses retry on the next loop.

## Capacity and operations

At 100,000 sockets, a 1 KB message every 1.9 seconds means roughly 53 MB/s of payload before framing, TLS, chat and retries. This is a sizing estimate. The current local benchmark uses 50 clients. Measure socket memory, event-loop delay, egress, database pool wait and reconnect bursts before scaling. Partition gateways by match, rate-limit reconnects with jitter, share serialized replay batches, batch AI work, and use a durable outbox for enrichment. Leaderboard aggregation over the entire predictions table will eventually need incremental totals. Cap replay backlogs and keep the immutable history accessible by indexed cursor. Do not infer hosted latency from a laptop benchmark.
