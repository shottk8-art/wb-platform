# WB API production integration

## Estimated WB warehouse stock coverage

When exact warehouse orders are unavailable, `stock-history.ts` retains at most
29 daily balance observations (28 days), aggregated by product and location,
inside the atomically published stock snapshot. It stores neither sizes nor raw
orders. A same-day refresh replaces a point; forecast-only recovery with the
same source timestamp does not add one. Only complete `warehouse_remains` reports
can seed this history; legacy aggregate sources cannot seed physical locations.

An estimate needs at least three usable intervals of 20–48 hours. The rate is
the sum of observed decreases divided by their elapsed days, including unchanged
positive balances. Intervals containing increases, missing balances, initial
zero stock or long gaps are excluded from both numerator and denominator.
Missing locations are never synthesized as zero. Stock transfers, write-offs and
returns can still affect the observed net change; the UI labels it `Оценка`,
uses `≈`, and exposes the method on hover and click. No decrease or insufficient
history leaves the duration and recommendation unknown. Exact warehouse-specific
orders take precedence. FBS forecasts, financial data, access and daily provider
request cadence are unchanged. The history is server-only; stock responses
contain just the estimate and its observation dates.

Validation: `node tests/stock-history.mjs`, existing stock worker/logistics tests,
and desktop/mobile presentation fixtures. A synthetic test is not a live
multi-day forecast validation; rollout begins collecting real daily observations.

Every authenticated shop owner can connect a personal WB token (acc=3, not
sandbox) in Settings. WB verifies it; local JWT claims are not authentication.
`access.ts` authorizes each action against the exact shop owner or linked member.
Only owners connect/check/disconnect credentials. Team members can read and
update their shop's business data, matching existing file-report permissions.
Public storefront visibility never grants private API access. AI permissions
are unchanged. Ozon remains file-based.

Deploy `wb-api` and apply `20261011120000_wb_api_production.sql` on top of the
previous migrations before publishing the frontend. Keys stay encrypted in
Vault. Client roles have no direct table, key or worker-RPC privileges. Browser
requests require `auth.getUser()`; disabling gateway JWT verification does not
disable application authentication. Status reads never decrypt credentials.

Connect queues only that shop's current and eleven previous months. The private
pg_cron/pg_net dispatcher runs every minute, handling at most four shops fairly
by next-request time and one job per seller. History reconciliation is bounded
to ten shops per tick and at most hourly per shop. Expired connections are not
queued or leased. Leases are random, expiring, single-use server capabilities;
the service-role worker cannot be triggered using a browser/anonymous key.

Monthly stages: finance -> orders -> internal advertising -> WB Media. Finance
uses daily reports for the current month, weekly for closed months, ID-based
pagination, integer kopecks and deduplication. Cursor/totals commit together.
Conservative 63-second scheduling and any longer WB Retry duration apply per
shop; replacing a key does not reset cooldown. Errors have bounded retries.
Closing the browser cannot stop the queue. `preview_step` remains read-only
for already-open legacy clients; no test controls are exposed in the interface.

Overview uses the familiar dashboard. Unconnected shops retain file results;
connected shops default to API unless the user chose files. WB source preference
is shop-scoped. Ozon always reads uploaded reports; combined mode sums selected
WB results and Ozon files, never API plus files for the same marketplace.
Refresh queues a replacement snapshot and preserves the previous completed
snapshot until ready. Pure cabinet/trend reads never call WB. Trend uses stored
finance aggregates and shared catalogue reads, not raw operation scans.

Profit uses actual retrieved financial values, live cost prices/tax, money-funded
advertising and manual operating/external promotion expenses. Missing costs and
non-Media sources stay unknown. Per the owner's policy, unavailable Media uses
a labelled temporary zero with a six-hour source-only retry. Bonus advertising is reference-only. Advertising
already included in financial deductions is not deducted twice. API ingestion
inserts new SKU costs without replacing existing costs or names; it never writes
monthly_reports/sku_sales/uploads or changes Ozon imports. API data is not public.

Run `node tests/wb-api.mjs`, `node tests/wb-api-access.mjs` and the other `wb-api*`
regressions for handler, isolation, calculation, queue, read-budget and UI tests.

## Private daily analytics pilot

`20261111115958_preload_recent_unit_economics.sql` hooks the existing hourly
shop-history reconciliation to prepare the exact private pilot's current and
previous unit months. It skips ready coverage and loading/failed jobs; the normal
queue/limits/explicit-error-retry policy stay intact. The helper is service-only,
uses the existing month advisory lock/index, and creates no raw data or new cron.
Browser prefetch reads only these two saved months and coalesces requests in a
bounded context-local memory cache; source updates invalidate it. Opening a tab
does not restart ingestion. Explicit Show rereads live cost/tax calculations.

The same exact user/shop gate also protects `unit`. The pilot ingestion stores
`finance_model.unit` (per-normalized-article financial totals, counts, shared
bucket), not raw operations. A requested month range reads the same completed
snapshots as the overview and validates cursor/count and every finance total.
The shared live catalogue is paginated once for the whole range. Missing
coverage queues preparation only on explicit action, using `daily_start` and the
existing durable queue; reads/hover never invoke WB.

Unit economics is **direct-only**, per the owner: article financial charges,
live COGS and tax. Direct financial ad deductions stay charged once. Actual
account advertising minus already-withheld finance advertising is a signed
common-source adjustment, never allocated to products. All shared finance and
manual costs are shown separately, so article net results are explicitly labelled
before common costs. Margin uses profit/sales; return on costs uses profit/direct
expenses, recomputed from range totals, never averaged. Nonpositive denominators
and unknown costs stay null. Monthly tax-rounding is reconciled in kopecks.

The private TOPLASH daily pilot is authorized separately in `daily-access.ts`:
only the verified platform owner's exact user ID and this exact shop ID can
call `daily` / `daily_start`. Other API functionality stays available to all
existing authorized owners/members. No public or member daily-data endpoint.

Only this shop's future finance pages append bounded `finance_model.daily`
day/SKU aggregates through the same atomic page commit; no raw operations are
stored. Advertising stores day/payment-type totals. Preparing an older month
explicitly uses the existing durable refresh queue and preserves the previous
complete snapshot. Reads have no upstream WB calls. `daily.ts` verifies full
row/cursor/period coverage, daily advertising totals, and day/month profit
equality before monthly manual expenses. Operation dates use `rrDate` (Moscow); out-of-period/undated amounts
remain a separate visible bucket. Current cost catalogue and tax remain live.
By the owner's explicit correction, operational and external promotion expenses
are excluded from daily profit and its breakdown, while the monthly overview
still deducts them. Only month-only Media uses labelled allocation; tax rounding
reconciles to the monthly amount. Ozon is excluded because
its manual reports do not establish a complete daily ledger.

Comparisons read the same daily models with this exclusion policy in both
periods. Closed months use the full prior month, partial months the matching
elapsed calendar days. The graph compares calendar day numbers; table deltas
use the previous actual calendar day. Unknown/zero bases never invent a percent.
Missing comparison data has a preparation action and never blocks current data.

## Storage and query budgets

Apply the three `2026101118*` migrations before deploying compact ingestion.
Each finance page is reduced to money totals and distinct SKU totals, using
integer kopecks. `wb_api_commit_finance_page` atomically compares the previous
cursor AND operation count before committing the model, summary and cursor.
Retries cannot double-count; compact snapshots reject raw-operation writes.
Storage grows with distinct products, not the number of financial operations.

Seller-price sales are stored separately as `totals.salesAmount` and per-SKU
`sales_revenue`: agreed unit price times sale quantity, less returns. Service
and correction rows do not create new buyouts. `sales_covered_rows` prevents
old/partial aggregates from masquerading as a complete sales total. Original
WB financial totals and the payout calculation are not replaced.

`tools/repair-wb-sales.mjs` defaults to a read-only plan. Explicit `--apply`
enriches saved months only after every original total, product money/quantity,
cursor and count matches, with a compare-and-swap on the saved JSON. It does
not update sources, expenses, payout, timestamps or files, persist raw rows,
or trigger the year-wide multi-source queue. Normal dashboard reads never
initiate this maintenance. In-place completed-model coverage invalidates the
client revision without making row-count progress reload the chart.

Legacy raw rows must be archived, authenticated-decrypted and checked against
every committed cursor/count/summary and existing valid model before cleanup.
`tools/verify-wb-archive.mjs` verifies chunk hashes and continuity offline and
generates guarded compact-model updates. Keep the encrypted archive and its
passphrase outside the published repository. Never run a large SQL backfill or
DELETE/VACUUM FULL against a disk-exhausted staging table. Cleanup is a separate,
explicit maintenance operation, not a side effect of applying migrations.

Two usable completed snapshots per month are retained; unfinished/error jobs
are untouched. Only compact jobs with no raw rows can be pruned. Worker cron
logs expire after seven days. No reports, costs, uploaded files, credentials or
manual settings participate in retention. Status and trend reads cover the
last twelve calendar months. Unchanged row-count progress does not reload the
dashboard. File trends use one RLS-scoped aggregate RPC; SKU/cost lists are
paginated to avoid silently truncating catalogs at 1000 rows. XLSX/ZIP libraries
load on first import, not on opening Overview.

Regressions: `wb-api-storage-budget.mjs` (50,000 operations, zero raw writes,
exact totals and atomic rollback), `wb-api-read-budget.mjs` (four queries for
twelve months, no raw reads), `file-read-budget.cjs` (1105 products and one
trend RPC), `import-lazy-budget.cjs` (one shared first-import library load),
and `wb-api-compact-ingestion.sql` (rollback-only database checks).

## Upstream request budget (reviewed 2026-11-16)

Official live docs: [request limits](https://dev.wildberries.ru/docs/openapi/api-information),
[analytics](https://dev.wildberries.ru/docs/openapi/analytics),
[advertising](https://dev.wildberries.ru/docs/openapi/promotion),
[finance](https://dev.wildberries.ru/docs/openapi/documents-and-accounting).

- `/sales-funnel/products` updates once every two hours. Inventory reuses only
  its own complete exact 28-day demand/catalogue for less than two hours. Moscow
  date rollover, stale/future timestamps, malformed or partial data require a
  fresh read. Reuse never changes demand.checked_at. Stock quantities keep their
  independent daily refresh, including pagination and atomic publication.
  This daily interval was selected by the owner on 2026-11-16; explicit Refresh
  remains available with the existing 30-minute minimum and WB cooldowns.
- Monthly/daily and private SKU advertising reduce one `/adv/v1/upd` response.
  Legacy ads-only backfills still fetch once when campaign attribution is absent.
  Statistics remain batched by up to 50 campaigns for a <=31-day period.
- Private `wb_api_claim_analytics` coordinates a 21-second, burst=1 slot across
  inventory and monthly analytics; finance's 63-second cadence stays separate.
  Ordinary finance backfills cannot starve stock requests. Actual WB 429 delays
  persist in `upstream_blocked_until` and block both workers. Updates use
  GREATEST, so concurrent shorter failures never erase a longer Retry. A Media
  estimate also persists Retry before advancing. Reset is never used as Retry.
- Closed ready months are reused; hourly history reconciliation is not an hourly
  re-download. Current-month history advances daily and explicit Refresh remains
  available. Saved cabinet/trend/unit/daily/status reads never contact WB.
- Finance keeps 10,000-row durable pages because the previous larger pages hit
  the runtime CPU limit. WB's final 204 is still requested even after a short
  page; stop conditions and rrdId follow the official contract.

`tests/wb-api-request-budget.mjs` runs real worker paths with counted mock WB
calls; `tests/wb-api-request-budget.sql` checks private cooldowns/slots/isolation
inside rollback. No full history or credentials are fetched for audit alone.

## WB Media expense-first selection

WB can return `не удалось получить id баннеров размещения` from interval
statistics even for a parent listed as completed (status 7). This error never
proves zero spend. Before requesting statistics, the worker checks the campaign
card for every status. Explicit zero lifetime expenses, or all placements
provably outside the requested month, skip interval statistics entirely.
Positive lifetime expenses are NOT booked as monthly spend: the worker still
requests actual interval expenses. Missing expense evidence also requests the
interval, so an unknown campaign is never silently excluded. Invalid statistics
leave the month incomplete, with bounded retries and private shape diagnostics
(no raw statistics, credentials or arbitrary upstream fields).

Finance, orders, internal advertising, accumulated media money and the cursor
survive recovery. Zero evidence is retained with its campaign; cursor and totals
still commit together. A worker tick processes at most five campaigns (five
card requests for zero-expense campaigns, at most six requests if the last
campaign needs interval statistics), preserving the personal-token limit.
`node tests/wb-api-media-completed.mjs` replays the observed February response;
`node tests/wb-api-media-diagnostic.mjs` checks safe failure metadata and retries.

## Promo history identifiers

The same verified WB Seller promo card can occur in financial history under
its URL ID as well as the ID displayed inside the card. The private
`wb_promo_id_aliases` table explicitly links those historical IDs to the saved
canonical catalogue; names or similar codes never infer a relationship.
Apply `20261118100530_promocode_historical_ids.sql` before deploying this reader.
Verified account mappings are imported separately, never committed as fixtures.

Period reads fold each matching historical bucket into one canonical promo row,
including returns. Unmapped IDs remain excluded. A conflicting mapping fails
closed, and deleting a catalogue entry removes its aliases. The table has RLS,
no client grants and a composite shop/catalogue FK. No WB refetch, raw order
storage or financial-model rewrite is required for the correction.
`node tests/promocodes-history.mjs` exercises the real reader; the corresponding
SQL test checks private access and referential integrity inside rollback.

Promo invitations for an already bound member of TOPLASH activate immediately,
even when the Telegram session predates the invitation. New grants resolve only
the owner-managed membership in this exact shop. A pending legacy grant can
also activate on the next authorized promo read for that member's signed user ID.
This requires an explicit pending invitation, never reassigns a bound recipient,
and never changes shop membership. Unknown users retain the signed Telegram
login flow; editable profile metadata is not an identity source.
`node tests/promocodes-invitations.mjs` covers both invitation orders, revocation
and shop/recipient isolation.

The main `/app` navigation discovers the same grant through `promocodes_access`.
This authenticated action returns only `allowed`, `owner` and the fixed promo
shop ID; it never reads report models or requests WB. The account-level shortcut
remains visible when another shop is selected and labels its TOPLASH scope.
Client visibility stays hidden until a positive server reply, rechecks when the
tab returns, and clears on sign-out/account replacement. This visibility is not
authorization; the standalone page still checks every request on the server.
