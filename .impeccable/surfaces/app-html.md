---
version: 1
slug: "app-html"
primary_target: "app.html"
related_targets: ["assets/corbel.css","assets/corbel.js"]
---

# Кабинет продавца — Corbel reference reconstruction

Current permissions: [central section map, 18 November 2026](#central-section-map--18-november-2026).
Current inventory contract: [operational stocks extension, 6 December 2026](#operational-stocks-extension-6-december-2026).
Its stock-only grant supersedes older inventory pilot and ordinary-membership requirements for stocks only.
Older pilot gates and sidebar review evidence below retain their historical scope.

12 November 2026, retired inventory: add a reversible “Не отслеживать / Вернуть в отслеживание” action in the selected product and an “Исключённые” segment, following Corbel Products status filtering. Excluded cards are omitted from monitoring totals and notifications; preserve their identity for recovery even after WB removes the card. Store these preferences on the server independently of API snapshots/connections. No financial/source-stock mutation or access expansion.

12 November 2026, private inventory pilot: only the same immutable platform-administrator/TOPLASH pair sees `#stocks`, its menu link and the header notification bell. Live Corbel Products table and bell panel were inspected before implementation. Use the established light/dark tokens, compact four-metric summary, searchable warehouse/status list, selected article's warehouse/size ledger and a nonmodal notification panel. Latest stock comes from both current WB and seller-warehouse endpoints; client transit is separate. Show fetched time, stale/error/loading states, an adjustable 14-day alert and 30-day target based on 28 complete Moscow days of orders. Unknown/zero demand has no invented forecast. Every filter and selection uses the loaded snapshot; shop/user/source changes clear stale UI immediately. Backend/DB must enforce the exact private gate; store one compact complete snapshot, never history or raw orders, and refresh through one-use server leases with WB limits. Ozon/financial calculations and other accounts remain unchanged.

11 November 2026, mandatory owner rule: consult the live Corbel reference before implementing every UI element, animation or structural change. Entry: https://demo.codeandchill.store/corbel/#/customers ; inspect the relevant linked screen and actual interaction, not remembered screenshots. This applies across the WB platform. The current unit redesign borrows Customers' compact statistic row, counted segment filters, search/sort header and sortable financial columns; wide layouts keep the selected SKU's economics next to the list, narrow layouts provide a focused detail/back path. Preserve financial values, null semantics, source caches and the exact private TOPLASH gate.

Wide-screen refinement: the unit workspace fills the available cabinet width without a fixed 1440px cap. Above 1100px of content width, align the summary and table in the flexible left column and the selected SKU ledger in a 340–440px right column spanning both; common costs align with the table. Narrow screens retain the list/detail back path, with full-width period fields below 360px. Do not restore legacy KPI spans or shrink currency labels onto separate lines.

11 November 2026, private TOPLASH advanced analytics: extend the incumbent shell
with the same exact-user/shop gated `#daily` view (`#secDailyAnalytics`) and accessible
«Ежедневная прибыль / Юнит-экономика» tabs. Show actual daily/cumulative profit with
the shared Overview Dynamics graph, an accessible daily table and linked expense
ledger. Keep Corbel light/dark, a compact native-backed month/action toolbar and
labelled mobile rows. Monthly manual operating/external-promotion costs remain
excluded from daily results by the owner's explicit decision.
Compare matching elapsed days/full closed months with the previous month, add
previous-calendar-day table deltas, and keep current data usable while comparison
is prepared. Show only month-only Media allocations explicitly; preserve unknowns/losses,
and keep out-of-period/undated financial amounts outside the plotted dates. No
raw-operation storage, Ozon daily invention, paid AI or wider feature access.

The local unit extension covers articles over one month or an inclusive month
range. The owner explicitly chose direct expenses only: never allocate shared
costs to articles or units. «Чистая прибыль по прямым расходам» denotes profit
before common costs; list common sums separately under «Не включено в товары».
The new `unit` endpoint keeps the daily experiment's exact user/TOPLASH gate after
ordinary shop authorization. This is an ordinary scoped extension of the incumbent
Corbel world; no global token, sidecar, dependency, font or asset change is needed.

27 October 2026, sales-value correction: the owner explicitly keeps “Итого к перечислению” unchanged and wants seller-price buyouts in “Сумма продаж” for every shop. Preserve the four KPI layout and Corbel light/dark. An older API snapshot without price coverage shows a dash plus “Обновите месяц — нужны цены выкупов” in the existing comparison caption; do not invent a payout/realization fallback or silently sum API with files. This is a data-binding and recovery-copy correction, not a redesign. Publication and historical refresh remain separate actions.

23 October 2026, latest owner instruction: onboarding, plans and simulated payments are temporarily disconnected. Remove their runtime imports, guide/menu action, welcome container, draft-resume hooks and account billing mount. Preserve existing shops/members, data, profile/theme, demo Settings link, routes and permissions. Empty accounts enter the normal cabinet with a compact explicit “Новый магазин” action, never automatic shop creation or a first-run/payment gate. Only the existing create dialog writes a shop. Keep disabled feature sources for later return; do not purge browser drafts/subscription history. This supersedes the client-start/plan requirements below; publication remains separately authorized.

Profit availability, 23 October 2026: explain a real null net profit visibly below the primary KPI row and in its comparison caption. Preserve the established Operate/Corbel light/dark world. State the actual missing-cost count, or the existing incomplete-source/media/advertising reason, with a specific recovery action. Cost recovery opens the shared catalogue filtered to the raw missing article identities, retaining existing save behavior and a show-all action. Clear the explanation and filter synchronously on source/month/shop changes and hide them for a known zero/loss/profit. Preserve formulas, null semantics, imports, API reads and permissions; aggregate diagnostic metadata across month ranges and marketplaces without changing totals. No new motion or production data writes.

Shop-name extension, 22 October 2026: put a compact inline name form first in Settings, in the existing Corbel card/field/button vocabulary and both themes. Only the owner edits, members see a readonly field with an explanation. Accept a trimmed 1–80-character name and explicit Save; blank/unchanged/loading states disable Save, success and retry errors use the inline live status. Reset immediately on shop switch; a delayed result may only update its own shop option, never another shop's field or status. Update the native-backed selector and WB settings label without reloading analytics or API data. Preserve slug, owner, reports, costs, tax, keys, subscription and all existing permissions. No new motion or redesign.

## Approved extension: client start, 19 October 2026

Latest owner correction, 21 October 2026: onboarding now creates a shared shop by name only, with no WB/Ozon choice. Both sources are configured afterward using existing settings/reports. The new entry matches the cabinet through an interactive, explicitly synthetic KPI/month preview rather than a large static illustration; travelling step selection, interruptible bar changes, hover/focus tooltip and the existing radial theme switch preserve the current component language. Real accounting, shop/member permissions, test tariffs and all source rules remain unchanged. See index-html.md for the current local contract; no global dashboard redesign is authorized.

Entry timing clarification (owner request, 21 October 2026): show the same onboarding to anonymous visitors before Telegram. Authentication remains required before any real shop creation. Resume only a per-tab draft bound to the confirmed session user, on the final explicit «Создать магазин» step. Existing owned/member shops bypass this continuation and keep their data and access unchanged. Test-plan selection is still a browser-only simulation, never server permission or a real payment. The entry surface contract lives in index-html.md; no dashboard, API or financial redesign is authorized by this change.

Demo navigation refinement (owner request, same date): remove the standalone demo action from the rail and place it after tax in Settings, using a compact responsive row, explicit synthetic-data copy and the existing `/demo.html` new-tab link. Preserve onboarding demo access, both themes, keyboard focus and every real data/API/auth/payment path. No new motion or service work.

Copy clarification (owner request, same date): the owner found the onboarding confusing and verbose. Keep its Corbel artwork, themes, animation and real creation/payment boundaries. Use plain Russian, one message per state and the consistent sequence «Магазин → Тариф → Проверка». Name the final action «Создать магазин» and show the selected marketplace's concrete next action (WB API key in settings; Ozon file in reports). Remove duplicated promotional captions, repeated storage/payment notes and vague scale/ready phrasing. Keep test payment and zero charge explicit; disclose developer failure controls and storage/limit details under native details. Hide account-only history/cancellation tools during first setup without removing them from account billing. Preserve exact prices, limits, two-marketplace counting and actual permissions. This supersedes earlier local copy-preservation wording, not the visual world.

Terminology for this flow: «магазин» is the entity being created; «маркетплейс» is WB or Ozon as its data source; «тариф» is the selected offer; «подписка» is the account-period state, shown only in account billing. Do not alternate these words for stylistic variety.

Color and illustration refinement (owner request, same date): add one authored transparent raster still life of inventory and analytics to the onboarding story, with a compact visible mobile placement. Preserve the existing Corbel page field, typography, three-step flow and all copy/financial truth. Indigo marks the primary action and WB choice; violet distinguishes Ozon and the larger plan; jade acknowledges completion. Give plan capacity a small exact geometric SVG motif, not fictional metrics. The one focal motion is the completion check and a short expanding contour; supporting selection/step transitions remain bounded and interruptible. No perpetual motion, network work on interaction, paid provider, new entitlement or dashboard redesign. Reduced motion retains static artwork and instant state cues. This supersedes the earlier local restriction on new imagery; the global world remains unchanged.

Modern onboarding refinement (owner request, same date): replace the long simultaneous form/pricing composition with three concise screens (shop, optional test plan, ready), preserving all real shop creation and browser-only payment semantics. Keep the Corbel type/palette and both themes; expand the existing motion vocabulary to a bounded step-panel transition and a one-shot success check. Name/platform survive Back; no real shop is created before the explicit final action. Account billing gets matching focused checkout/result screens. No dashboard, financial, API, auth or quota redesign. Reduced motion keeps instant navigation and a static success check. No new font, dependency, imagery, commercial claims or provider connection.

The owner requested onboarding and simulated payments. Extend the incumbent Corbel world, not a new design direction: existing type, semantic light/dark tokens, standard controls, restrained checkout reveal with reduced-motion fallback. First-time users explicitly create one real shop or open a separate synthetic `/demo.html`; invited members and existing shops retain their access without a forced onboarding or payment. Account contains two test plans: RUB 1990 for 2 marketplace shops / 2 employees, RUB 2990 for 6 / 6. WB + Ozon uses two places, not one. Test outcomes are browser-local, per user, clearly labelled simulation and never server entitlements. Ozon remains manual reports. No payment provider, card fields, real money, automatic renewal, live quotas or legal-compliance claims. The earlier prohibition on demonstration data continues on real financial screens; the new separately labelled demo is explicitly authorized.

Mode: Operate. User-pinned reference: https://demo.codeandchill.store/corbel/#/dashboard, inspected dashboard and settings/profile on 19 October 2026. Code-led, independently authored; no paid template source is copied.

## Direction contract

THESIS: The user superseded every previous visual rule. Reconstruct Corbel's actual page composition and component family; keep only the existing technical product and real WB/Ozon data.

OWN-WORLD: Measured Corbel palette, typography, 66px header, 264px rail, compact 16px panels and native motion. Instrument Sans body and Bricolage Grotesque display/numbers, with Cyrillic coverage retained. Both light and dark themes. No obsolete Apple treatment, mandatory Manrope identity, invented template data or fake shop score.

STORY: Select a shop and marketplace, read verified monthly profit and expenses, click a KPI to inspect its trend, manage imports and costs, then configure API, tax and access. Profile displays the real Telegram identity; appearance is local, not a fake saved account update.

FIRST VIEWPORT: Reference-aligned topbar with section icon, title, theme/profile tools; shop and search in the rail; four primary KPI cells only. Directly below, a half-circle profitability gauge on the left and reference-style monthly bars on the right. Advertising/DRR follows, then expenses and SKU: paired on a sufficiently wide workspace, stacked otherwise. Every important existing metric remains available.

FORM: User-pinned Corbel reference, code-led, no concept tournament. KPI-to-chart selection, travelling menu, masked headings, radial theme and compact rail follow the reference. Gauge is the real net-profit/sales ratio, never an invented performance score. Russian labels and working account/API/import controls remain. Fresh full finish review compares reference captures and build captures, not only isolated bug fixes.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Constraints: preserve all data isolation, accounting, API, Ozon import, AI owner restriction, empty/loading/error states and existing interactive IDs. User files and untracked duplicate assets stay untouched.

## Analytics pair layout

When the actual analytics section reaches1100px, place expenses on the left (minimum460px, .9fr) and SKU on the right (1.2fr), with a16px gap and aligned top edges. Keep natural card heights, no blank stretched panels. Ring maximum180px in the paired expense panel; legend/comparisons remain beside it and retain every category. Give compact SKU rank/quantity/revenue stable44/90/138px columns, a flexible product column and16% relative-revenue bar. Expanded financial columns still scroll internally. Below1100px keep the original single column; expense cards below440px place the ring above the legend. Container-aware layout also follows sidebar collapse and zoom; no DOM reordering, new animation, service read or financial change. Apply to cabinet and public file-based storefront in both themes.

## Shop selector refinement

Unify the rail's shop name and existing marketplace metadata inside the same native-backed select trigger. A36px initials tile identifies the actual selected shop; the name remains one ellipsized line with its full native title, existing WB/Ozon metadata is muted below, and the chevron remains right-aligned. The whole64px-high control is clickable, with one12px border radius and a200ms surface/border transition, no lift or new navigation. Keep the original shopSwitch select, marketplaceBadge node, options, change handlers, keyboard/disabled/empty states and data-isolation logic. Compact rail shows only the same monogram in a52px control; mobile drawer retains the full selector. Both themes/reduced-motion required. No server, storage, financial or permission changes.

## Month range extension

Keep the established Corbel composition. Add Month/Range controls and labelled start/end month selectors to the overview toolbar. Range affects every analytical total, expense category, SKU and chart; compare against the immediately preceding interval of equal calendar-month length. Preserve unknowns, recompute ratios from totals, reject incomplete monthly coverage, and suppress comparisons for the current partial month. Keep monthly editing/AI and refresh actions monthly, with a concise explanation in range mode. No schema, auth, permissions or upstream synchronization changes. Cover desktop and 390px layouts in both themes; keyboard controls reuse existing selects.

## Expense component extension — Traffic sources

The user's newer pinned component is Analytics → Traffic sources, replacing the earlier Total visits arrangement. Put the segmented ring on the left and the single-column legend on the right. Rows show a 10px swatch, category, right-aligned percentage and a muted signed ruble amount below. Retain our prior-period comparisons as secondary information, not invented traffic data. At rest the ring centre shows the true expense total; hover/focus/tap shows the category share and name. Selected segments scale to 1.045 around the ring centre; other segments dim to .28, the row uses surface-2. Leaving a row or segment restores the total and all segments. SVG geometry matches the inspected viewBox180/r70/stroke18 with adaptive gaps for very small real categories. Preserve every category, unknowns, signed corrections and month/range comparisons. Mobile stacks a180px ring over readable rows. Both themes and keyboard/reduced-motion paths required. No source, financial formula, service or access changes.

Motion thesis: linked row/ring focus is the focal moment. A bounded ring reveal, 420ms segment transform/opacity and 200ms row tint establish continuity; percentage-to-percentage counts use one interruptible360ms loop. Changing between rubles and percentages uses a short text reveal rather than interpolating incomparable units. No request, storage write, chart redraw or perpetual animation on hover. Cancel old animation/observers on source replacement and settle immediately for hidden documents or reduced motion.

## SKU component extension — Analytics Top products

Replace the separate SKU bar chart with the user-pinned Analytics Top products table: rank, a34px pastel initials tile, product name with muted article/ABC, bought quantity, bold ruble revenue and a6px relative-to-leader revenue bar. Preserve every product, search, ABC filters, sorting, totals and previous-period comparisons; this is not a top-six truncation. Compact mode shows the reference's core columns; a working “Все показатели” control discloses cost and gross-profit columns, and “Фильтры” discloses the existing controls. No fake product links or images. Both themes follow the reference's surface-2 row hover (150ms), no row lift; small screens keep all figures in labelled rows without page overflow. Negative, zero and unknown values stay truthful; only known positive revenue draws a positive bar, with no minimum fake fill. Financial formulas, API/tenant/source/month/range logic stay unchanged. Motion thesis: the thin revenue bars explain relative contribution; reveal only the first12 bars with one bounded760ms transform animation and capped150ms stagger, cancelled on rerender/hidden/reduced-motion. Final data is visible without animation and hover makes no request.

## Trend interaction extension — Revenue

Profitability extension (23 October 2026): the existing profitability gauge has an accessible question-button with a real highlighted, viewport-bounded tooltip (portal outside card clipping), plus “Смотреть динамику” selecting the existing trend. Preserve Corbel, the four main KPIs, both chart styles/themes and reduced motion. Compute monthly margin from loaded net profit/sales; preserve nulls, losses and >100%; period guide is total profit/total sales, comparisons in percentage points. Preserve the selection across KPI rerenders and support late gauge mounting. Touch targets are44px on mobile; Escape/outside/toggle dismiss the help. No financial-source, service, permission or publication change.

Reproduce the inspected Revenue interaction inside the existing Chart.js trend: one travelling rounded highlight and white cap, a three-row tooltip at the plot top, animated values and a bold active month. User amendment: the tooltip is hidden at rest and disappears when the pointer leaves the chart, focus leaves its months, or Escape is pressed; hovering, focusing or tapping a month reveals it again. Pointer leave restores the selected period without showing the tooltip or running hidden counters; touch and arrow/Home/End keys inspect actual months. Add the reference-style average guide and compact period summary without changing the selected data, KPI-to-chart link, range, source or formulas. Tooltip uses the selected metric, actual bought quantity (sales for the quantity metric), and previous-calendar-month comparison, never fictional orders, forecasts or missing-year comparisons. Unknowns stay unknown; current partial months do not compare to a full month; DRR period guides use summed advertising/base, not averaged percentages. Both themes, negative/zero/sparse series and reduced-motion must work. Motion is bounded, interruptible and local; no reads, sync or paid analysis on hover. Keep native line mode and all existing financial access rules.

Motion thesis: the travelling highlight is the focal moment. Its horizontal position and height preserve continuity between months; bold labels and aligned changing values provide feedback. Use one isolated CSS transform/height transition plus one interruptible 450ms number loop, never per-frame canvas updates or network calls. Initial, hidden-document and reduced-motion states settle immediately.

## Private daily graph and unit economics extension

Use [daily-analytics.js](../../assets/daily-analytics.js) with the existing WBTrend
plugin from [trend-interaction.js](../../assets/trend-interaction.js). Daily bars
reuse the dashboard's diagonal pattern, round ends and zero baseline; line mode
retains gaps and signed values. Keep «По дням / Накопительно», the previous-month
dashed violet overlay and the existing comparison/preparation behavior. Tooltip
rows are current daily/cumulative profit, matching prior-month profit and their
comparison, not the overview's bought-quantity row. Null has no highlight; zero and
losses retain their truthful shared treatment. Tiny dashboard changes expose the
existing bar-pattern helper and keep native x labels transparent for this shared
interaction; they do not change overview formulas or financial access.

Reuse the travelling highlight/white cap (point ring for a line), bounded tooltip,
bold active day, average guide and day count. Pointer/touch/focus and arrows/Home/End
inspect days; leave/focus exit, pointer cancellation and Escape dismiss and restore
the initial selection. Keep a text alternative and accessible day buttons. The
bounded 1200 ms reveal has capped stagger. Shared travel transitions and a single
interruptible 450 ms value loop update only the isolated overlay/text, with no
hover requests or per-frame canvas redraws. Reduced motion settles immediately
and hidden documents stop counters. Generic
`afterDestroy` uses the parent saved in WBTrend state because Chart.js nulls its
canvas, then cancels the loop and removes listeners/overlay/summary before remount.

Unit economics uses [unit-economics.js](../../assets/unit-economics.js) and its local
[CSS](../../assets/unit-economics.css): four joined stats, searchable/sortable article
table, selected-product expense ledger and a separate common-cost ledger. Direct
profit = article sales − article-linked WB expenses − catalogue cost − current-rate
tax. Margin = that profit / sales × 100%; return on costs = that profit / direct
expenses × 100%. Compute range/summary ratios from totals; unknown or nonpositive
bases have no percentage. Preserve signed corrections, losses, zero and nulls.
Only advertising linked to the article in the financial report is direct; shared
advertising/Media, unassigned amounts, operating costs and external promotion stay
separate. The advertising-source difference retains its sign; promo bonuses do not
reduce profit. Do not transfer daily month-only Media allocations into articles.

Label both native-backed month bounds; «Показать» loads the range explicitly and
preparation covers only missing months. Incomplete coverage is not a full result.
Search by article/name, sort by sales/profit/margin/return, and select a product by
its real button. «За период / На единицу» changes its ledger amounts only, dividing
by buyouts net of returns when positive; otherwise show period amounts with a clear
notice. Cancelling a period/context read restores Show/preparation controls and
aria-busy, clears old results and rejects stale responses. Empty products clear
both the per-unit notice and missing-cost note. No extra financial source or wider
access is authorized.

At ≤600 px the unit table becomes labelled two-column rows, product identity spans
both columns, search/sort stack and month controls remain two labelled columns.
Summary is 2×2; product and common ledgers stack below the table, with a full-width
period/unit switch and wrapping labels. Preserve readable amounts, all expense
rows and both themes without page overflow. Surface-2 row hover/focus uses the
existing 150 ms tint without lift; reduced motion removes it. No new visual world.

## Private extension evidence

Inspected local synthetic captures under `.impeccable/review/`: daily graph
`advanced-daily-desktop.jpg` and `advanced-daily-mobile-light.jpg`; unit desktop
light/dark `unit-desktop.jpg` and `unit-desktop-dark.jpg`; mobile dark summary
`unit-mobile-dark.jpg`; labelled table `unit-mobile-table.jpg`; per-unit ledger and
separate common costs `unit-mobile-ledger-top.jpg` and `unit-mobile-ledger-bottom.jpg`.
These are 1440×1000 desktop and 390×844 mobile viewport examples, not live-account
or physical-device evidence. Native `fullPage` capture is unsupported in this
setup; `unit-mobile-full.jpg` is not full-page evidence.

The handoff reports 32 passing regression checks and three affected checks rerun
after the Chart.js lifecycle fix; the later unit cancellation/empty-state fixes
also have reproducible passing UI regressions. Relevant UI regression source was
inspected; suites were not rerun in this documentation pass. The finish reviewer's
handed-off final verdict is SHIP after both material unit state findings were
resolved, with no further implementation changes requested. This records that
scoped verdict, not a financial, live-account or physical-device review by the
documenter; static captures do not prove complete motion fidelity. This
documentation update includes no commit or deployment.

## QUALITY BAR

The pinned Corbel dashboard and profile screenshots are the comparative standard, not an invitation to reinterpret the product. Match the shell proportions, four-cell KPI composition with lower comparison/minichart area, aligned 365px gauge/bar panels, compact profile identity/field grid and small appearance switch. Preserve the same hierarchy in both themes and a usable 390px layout. Quantitative visuals must use actual monthly series, a zero baseline for bars, meaningful precision and explicit missing-data states. Motion follows the measured reference with reduced-motion support; static screenshots alone do not prove full motion fidelity. No demo data or unsupported account tools may be added to the production UI.

## Customers reference adaptation, 11 November 2026

Directly inspected the current Customers list and customer detail in live Corbel,
and read the page's public stylesheet/animation behavior. Reused its counted
segments, inline search/sort header, sortable numeric columns and compact metric
hierarchy under our financial meanings. List/detail transitions are adapted to
our adjacent ledger rather than replacing the shop route. No invented metrics,
customer data, billing, remote libraries or financial distribution were added.

Local geometry checked with synthetic responses in `tests/unit-layout-preview.cjs`:
1600px and 1440px light/dark retain list + 320px ledger in one row; 896px has four
198px metric tiles in one row; 390px has two columns, readable 16px form controls
and no page/metric overflow. The 320px unknown-state check preserves dashes and
explicit explanations; narrow ratio labels were then changed to horizontal rows.
UI regressions cover segment counts and matching selection, sort directions,
zero vs unknown expenses, empty results, narrow detail/back focus and no
interaction requests. These local captures are not physical-device evidence.

## TOPLASH promo menu extension — 18 November 2026

Bounded Operate extension of the main `/app` cabinet, not a redesign. Invited
accounts lacked the shortcut because its old client gate required the owner
account and selected TOPLASH shop. [app.html](../../app.html) now loads
`assets/promo-navigation.js?v=20261118-menu1`; the ordinary anchor reads
«Статистика по промокодам TOPLASH» and links to `/promocodes.html`, without
`data-view` routing or owner/view/selected-shop visibility overrides.

The [account-level controller](../../assets/promo-navigation.js) requests
authenticated `promocodes_access` for fixed TOPLASH and requires strict
`allowed === true` plus the matching shop. The server retains `authorizePromo`;
its access action returns only `allowed`, `owner` and `shop_id`, without reading
financial models or calling WB. Only the owner or explicitly invited accounts
qualify. Ordinary membership alone grants nothing; feature-only viewers need no
ordinary TOPLASH membership. Selecting another shop does not change this access.

Keep the link hidden while checking, denied or offline; recheck on tab return.
Sign-out, account or token replacement clears visibility, aborts the old request
and advances a generation guard against late responses. Duplicate initial auth
events share one check. Shop dropdown and ordinary section changes neither hide
the shortcut nor trigger another promo-access request. Existing Corbel styles,
fonts, icons and motion remain unchanged, with no new CSS or visual assets.

The parent inspected live Corbel Customers navigation/focus this turn and opened
the settled captures below. These are **sidebar-only local fixtures** using the
actual app markup, shared CSS/motion and controller with synthetic transport.
Their placeholder main content is unshipped and supplies no full-app verification.

| Evidence | Scope |
| --- | --- |
| [Desktop light](../review/promo-menu-desktop-light.png), [dark](../review/promo-menu-desktop-dark.png) | 1488×918; sidebar only |
| [Mobile light](../review/promo-menu-mobile-light.png), [dark](../review/promo-menu-mobile-dark-320.png) | 390×844 / 320×640; sidebar only |

Parent reports browser checks of destination navigation, keyboard access, shop/
section independence, invited and owner access, denied/revoked/logout states and
no overflow. Reported passing suites: `promo-navigation.cjs`,
`promocodes-routes.mjs`, `promocodes-invitations.mjs`, `wb-promocodes.mjs`,
`promocodes-history.mjs` and `promocodes-ui.cjs`. No tests or browser checks were
rerun by this documentation pass. Parent confirmed two active production invitees;
no identities are recorded. Actual invited production login and physical-phone
behavior remain unverified.

The initial review could not inspect artifacts under an ambiguous no-tools
instruction and covered reported facts only. Its replacement independently read
all scoped source files and opened all four PNGs, returning **SHIP for this
sidebar extension**, with no material fixes. This does not certify the placeholder
main content or actual invited production session. Publication awaits the parent.
The [promo brief](promocodes-html.md) retains the destination's separate
catalogue, financial and access contract; global design artifacts remain unchanged.

## Central section map — 18 November 2026

**Mode: Operate; bounded code-led extension.** This dated permission update
supersedes earlier exact-user/shop pilot and admin-only AI rules, including older
inherited descriptions. The global Corbel visual system stays intact. The parent
inspected live Settings/Profile + Team; no comp, assets, fonts or palette were added.

[app.html](../../app.html) consumes the server-confirmed account map through
[section-access.js](../../assets/section-access.js); the ten flags and default
six ordinary sections are recorded in the [admin brief](admin-html.md).
Daily/unit, Stocks and AI require explicit grants for other accounts. AI requires
Overview; grants still require existing shop ownership/membership for shop data.
Server endpoints and restrictive RLS enforce access without profile-metadata roles.

Refresh `my_section_access` every 60 seconds while visible and on tab return.
An unchanged map emits no change event and does not reload finance. Unknown or
failed maps fail closed with recoverable «Обновить доступы» status; a late
`INITIAL_SESSION` must not clear an already confirmed map for the same user.
Actual map changes invalidate stale work, update section links, Settings tabs and
the local finder, and choose an allowed main view even from a disallowed hash.
Account-only opens its permitted profile; promo-only shows a clear standalone
TOPLASH CTA without requiring a shop. Existing type, themes and motion are retained.

[promo-navigation.js](../../assets/promo-navigation.js) now follows map changes:
revoke/grant aborts the previous check and runs a fresh authenticated
`promocodes_access` check when permitted. It makes no financial queries or WB
calls. Selected-shop independence remains; the earlier claim that ordinary section
changes never trigger a promo check is superseded for actual map changes.
[reference.js](../../assets/reference.js), [reference.css](../../assets/reference.css),
[daily-analytics.js](../../assets/daily-analytics.js) and [stocks.js](../../assets/stocks.js)
retain the existing layouts while respecting the map.

Shared financial reads support any permitted financial consumer; write authority
stays separate. Overview-only may save manual operating/external-promotion expenses
on an existing report via UPSERT, never create a report or alter its other fields.
Reports alone cannot delete purchase prices, erase cost-upload history or overwrite
manual expenses, including by deleting their report. Purchase-price editing requires Costs.
Feature collection is eligible only on an existing shop with an entitled owner or
bound member. Disabling optional analytics lets ongoing core financial sync finish
without extra optional advertising calls. Financial formulas and shop isolation remain.

Final actual-HTML/JS synthetic captures, all opened by the parent (local dimensions
checked here; images not reopened):

| Evidence | Scope |
| --- | --- |
| [Account-only](../review/section-access-account-only.png) | 1488×918; permitted main view |
| [Promo-only dark](../review/section-access-promos-only.png), [light](../review/section-access-promos-only-light.png) | 1488×918; final standalone CTA |
| [Promo-only mobile dark](../review/section-access-promos-mobile-dark-390.png), [light](../review/section-access-promos-mobile-light-320.png) | 390×844 / 320×640 |

The [admin evidence](admin-html.md#evidence-and-limits-for-this-correction) records
the parent's 92 offline passes, final targeted checks, real rollback SQL/RLS and
690-row / 477-article regression, four applied migrations and zero lasting customer
flag changes. Hypatia's final **SHIP / three findings resolved** is at fix-list
scope after four corrected captures and two local suites, not broad surface approval.
Prior evidence stays historical. Shared glow remains inherited baseline only.
This pass read source and global context, used no browser/network/DB and reran no
implementation suites. Physical phones and invited real accounts remain unverified;
no paid WB/OpenAI calls. Global DESIGN, sidecar, config and code are preserved.
Commit and deployment remain pending with the parent; no new published hash is claimed.

## Operational stocks extension (6 December 2026)

**Mode: Operate; narrow ordinary, code-led extension of the incumbent Corbel system.**
The observed implementation is [app.html](../../app.html),
[stocks.js](../../assets/stocks.js) and [stocks.css](../../assets/stocks.css), with
the stock-specific server/access contracts described below and in
[CONTEXT.md](../../CONTEXT.md#операционные-остатки-и-подготовка-поставок-06122026).
This extends the existing inventory list/detail workspace; no new visual world,
palette, font, token set or global shell redesign is established. Existing
financial formulas and Ozon manual-report flows retain their separate contracts.
Earlier review verdicts above do not apply to this extension.

### Warehouse rules and demand truth

Managers with stock access select the warehouses they supply and set each
warehouse's warning lead time and target stock in days. The lead time expresses
preparation/delivery time, not a hard-coded universal deadline. General defaults
remain available; a warehouse can override them. Selection and per-warehouse rules
are shared per shop in `wb_stock_tracking.warehouse_rules`, protected by `revision`
conflict checks. Product exclusions remain independent and apply across that
shop's warehouses; changing warehouse rules must not erase them. Once rules are
configured, a newly discovered warehouse requires explicit selection before it
joins monitoring; discovery alone is not consent to track it.

Daily operational demand is calculated per **product + location** over the last
28 completed Moscow calendar days, excluding cancelled orders. WB warehouses use
Statistics `supplier/orders`, matched only when the normalized warehouse name
identifies one warehouse. FBS uses Marketplace orders plus their status response,
joined to the seller warehouse ID (`warehouseId` in the order payload). Denied,
partial or unconfirmed sources leave the affected location's demand and forecast
unknown. Never substitute shop-wide demand, sales, payouts or a different
warehouse's orders. A confirmed zero demand still gives no finite stock-duration
forecast. Retain only compact operational identifiers/counts and coverage metadata;
no raw monetary fields, buyer details, addresses or raw order payloads are retained.

Stock days = available location quantity / positive daily demand; recommended
supply = the nonnegative rounded-up shortfall to the configured target. Quantities
in transit to/from buyers do not increase available stock. Unavailable stock stays
`null` and renders as a dash; a missing source does not manufacture a zero. These
operational recommendations do not alter accounting formulas or create a WB supply.

### Stock-only access and shared work

`wb_stock_viewers` grants stock access separately from `shop_members`. Only a
verified Telegram login binds a pending invitation to the authenticated user;
editable profile metadata is not an activation source. The owner manages these
grants in «Доступ для логистов». Stock-only users receive minimal shop metadata
through `my_stock_shops`, including `stock_only`, and use `stocks_connection` for
connection availability rather than the ordinary API status response. The stock
grant authorizes only its scoped operational actions; other API routes retain
their own authorization and are denied without independent ordinary access.
For a selected `stock_only` shop, the cabinet hides financial sections and their
reads, keeping the permitted Stocks/account path. Existing ordinary membership
and independently granted permissions are not replaced by this invitation.

«В работе» is a shared server queue keyed by shop + warehouse + product in
`wb_stock_work`. Claims are atomic; another employee cannot take over, change the
quantity or release the task. Only its assignee may edit or release it. Saved task
identity survives source replacement, monitoring changes and disappearance from
the latest snapshot. Existing work remains visible, manageable by its assignee
and exportable even when its product is excluded, its warehouse is untracked or
its stock is missing. Missing quantities remain `null`. Starting new work still
requires an eligible tracked location. Taking work does not silence the deficit.
«Список поставки» exports all work rows, independently of the active list filter.

Unsaved warehouse settings retain the revision captured when editing began.
Polling, work mutations and other unrelated actions must not overwrite that draft
or advance its revision, even when their response contains newer server settings.
A stale save is rejected instead of replacing another manager's rules. «Отменить
изменения» rereads the server and restores its saved rules; it does not reset to
browser defaults. Late responses cannot repaint a different user/shop context.

### Incumbent UI and responsive behavior

Keep the existing Corbel light/dark semantic colors, fonts, flat panels, counted
status segments, native-backed filters and list/detail selection. The summary
contains operational stock measures only. «Склады и сроки» is a prominent action
beside Refresh that opens and focuses the existing settings disclosure. Warehouse
search and select-all/clear controls work within that disclosure; saved rules and
unsaved state have explicit feedback. The selected location shows quantity, local
demand, lead/target recommendation and the existing work form with assignee state.

Wide workspaces keep the list beside a sticky location detail; narrow layouts
stack the detail and retain the back-to-list focus path. Mobile rows become
labelled cards rather than a compressed desktop header, with wrapping identity,
paired stock measures and readable labelled rule inputs. Preserve visible focus,
touch controls and reduced motion. The small detail reveal and notification panel
reuse existing bounded behavior. Code and saved captures show an extension of the
incumbent system; this pass establishes no pixel-identical match to a freshly
inspected live Corbel screen or complete motion fidelity.

### CUA capture evidence and limits

The handoff reports synthetic CUA checks with no JavaScript errors and no page
overflow at widths **320, 390, 768, 1265, 1440 and 2560 px**. These are reported
viewport checks, not a claim that every state/theme combination was captured at
every width. Saved evidence is in
[`private-logistics-20261206/review`](../../../private-logistics-20261206/review/).
This documentation pass opened `desktop.jpg`, `fix-desktop-dark.jpg`,
`mobile-settings-final.jpg` and `fix-mobile-dark.jpg`; the directory also contains
the other desktop/mobile/theme and corrected work/missing-stock captures.
All are viewport captures. The full-page option is unsupported; scrolling captures
do not become full-page proof. Synthetic transport and static images do not prove
physical-phone behavior, real collaborator acceptance or live account/source access.

### Regression and DB evidence

The supplied handoff reports passes for `tests/stocks-ui.mjs`,
`tests/stock-logistics.mjs`, `tests/wb-api-stocks.mjs` and
`tests/wb-api-stock-routes.mjs`, plus rollback DB checks in
`tests/stock-logistics.sql`. Inspected regression source includes original-draft
revision protection, preservation across unrelated work changes and management/
export of missing or untracked work. The documenter did not rerun these suites or
connect to a database; rollback checks are not real multi-user acceptance.

### Detector and review status

The one handed-off detector result is
[`private-logistics-20261206/detector.json`](../../../private-logistics-20261206/detector.json).
It retains the unchanged global shell warnings and stock style advisories; it is
not a clean-detector verdict. No extra detector run or token correction was made
in this documentation pass.

The fresh reviewer's three requested fixes are resolved, with **SHIP within that
fix scope**, as confirmed in the final handoff. This verdict does not broaden QA
coverage, establish whole-app approval or provide deployment proof. The observed
implementation follows the incumbent Corbel system as an ordinary extension.

The actual task-identity migration filename is
`20261206163103_stock_work_queue_identity.sql`. During the work, `origin/main`
advanced eight commits. The user integrated the implementation with those commits
in `/Users/karlshott/Documents/wbplatform/private-logistics-20261206/integration`
to preserve operator/goals. That integration is user-reported and was not inspected
by the documenter; the user will copy this final documentation diff into it.

This pass writes only this surface brief and `CONTEXT.md` in the original project
root, preserving unrelated content and the existing `DESIGN.md`,
`.impeccable/design.json`, `.impeccable/config.json` and tokens. It performs no
further inspection, QA, redesign, commit or deployment.

## Stock dashboard extension (6 December 2026)

**Mode: Operate; presentation-only continuation of the incumbent Corbel light/dark.**
Sources: [app.html](../../app.html), [stocks.css](../../assets/stocks.css),
[stocks.js](../../assets/stocks.js) and the new
[stock-dashboard.js](../../assets/stock-dashboard.js). The builder reports inspecting
live [Corbel Dashboard](https://demo.codeandchill.store/corbel/#/dashboard) before
implementation. This adds no visual world, global tokens, fonts or shell changes;
the preceding operational rules and their historical evidence remain intact.

### Snapshot-derived summary and interactions

`WBStockDashboard.summarize` derives presentation from the exact current
`inventory.logistics.locations` and warehouse metadata, without recalculating
demand or forecasts. Monitoring counts use tracked, non-excluded product + warehouse
positions. Four clickable KPIs show replenishment risk (`out + low`), available
quantity, confirmed zero-stock positions and work positions, opening the existing
cached list with `attention`, `all`, `out` and `work` respectively. Work counts include
all existing assignments, including excluded, untracked or missing-stock positions.
Any unknown monitored quantity makes its aggregate quantity unknown, shown as «—».

The ring separates `out`, `low`, `ok` and `unknown`; missing quantity/forecast stays
explicit, with gray unknown segments and «Нет прогноза», never fabricated zero,
forecast days or green reassurance. Legend pointer/focus highlights the matching
segment; legend buttons and arcs filter the same list. Warehouse stacks show the
same status proportions, ordered by zero-stock/low-stock urgency, then known days.
The first six expand to all warehouses. Pointer/focus opens a viewport-bounded
tooltip with actual quantities, status counts and known nearest depletion only;
clicking opens that warehouse's cached positions. Escape/leave/context changes
dismiss transient state. No interaction adds API reads or provider refreshes.

Four KPI columns become two at a 740px workspace; the chart pair stacks at 820px,
and the ring/legend stack on the narrowest phones. Existing semantic theme colors,
focus, native list/detail paths and reduced motion remain. Warehouse bars have one
bounded reveal on changed data; hidden/inactive contexts cancel motion and tooltips.

### Overview signal, context and cold-load recovery

The compact WB stock signal in Overview uses the same snapshot and fetched/stale
state, explicitly independent of the selected financial month/range. It is visible
only with stock permission in an allowed WB-inclusive Overview, hidden for Ozon-only
scope and other views. It opens deficit, unknown or all positions as appropriate.
User/shop/source/permission resets clear old dashboard state and reject late reads;
view/scope changes update visibility without adding requests or financial access.
Warehouse rules, exclusions, draft revision protection, shared work/exports and
stock-only grants retain the preceding contract. No backend, DB, API or Supabase
implementation changes belong to this dashboard extension.

A cold stock-read failure now shows «Не удалось проверить остатки WB» and an explicit
«Повторить» action instead of remaining at «Проверяем». Retry enters the disabled
loading state while in flight and uses the existing controller `load()` →
`WBApi.cabinet('stocks')` read. It does not invoke `stocks_refresh` or change provider
refresh policy. A failed later read keeps the last snapshot visibly qualified.

### Dashboard evidence and reported checks

Private evidence: [review directory](../../../private-stock-dashboard-20261206/review/)
at `/Users/karlshott/Documents/wbplatform/private-stock-dashboard-20261206/review/`.
The 12 original viewport captures cover widths 320, 390, 768, 1265, 1440 and 2560px
and light/dark examples: `desktop-light.jpg`, `desktop-dark.jpg`, `mobile-light.jpg`,
`mobile-dark.jpg`, `mobile-charts.jpg`, `overview-mobile.jpg`, `width-320.jpg`,
`width-768.jpg`, `user-1265.jpg`, `width-2560.jpg`, `tooltip.jpg` and `unknown.jpg`.
After the fix, `overview-mobile.jpg` was updated and `cold-error-mobile.jpg` (390px)
and `cold-error-desktop.jpg` (1440px) were added. These use a synthetic fixture;
they are viewport evidence, not live finance, full-page, physical-device or real
multi-user proof. The documenter listed the files but did not reopen images or run QA.

Reported passes: `tests/stock-dashboard.cjs` (pure counts and actual module
visibility), `tests/stocks-ui.mjs` (both actual controllers' cold failure/retry
recovery plus existing draft/work/race cases), `tests/private-shop-context.mjs`,
`tests/client-entry.cjs`, `tests/section-access.cjs`, `tests/section-access-server.mjs`,
`tests/reference-shell.cjs`, `tests/corbel-components.mjs`, `tests/corbel-motion.mjs`,
`tests/corbel-select-lifecycle.mjs`, `tests/analysis-overview.mjs` and
`tests/stock-logistics.mjs`, plus syntax, diffcheck and HTML unique-ID checks.
The final handoff reconfirms both real-controller tests, syntax and diffcheck after
the fix; none were rerun here. These reports do not widen the evidence limits above.

The single [dashboard detector result](../../../private-stock-dashboard-20261206/detector.json)
retains incumbent global-shell and 11px-font advisories; it is not a clean global
verdict. No detector rerun or token/config correction was performed here.

### Final review and publication status

Hilbert's full review initially returned **FIX** for one P2: cold-load checking
remained stuck. The builder fixed it. The final reviewer outcome supplied in the builder handoff
is **RESOLVED** for that sole P2, **CLEAR within this one-fix scope**, disposition
**SHIP**. This is not a global no-issues, whole-app, live-account or multi-user claim.
Publication and verification are performed by the build thread after this documentation
pass; delivery proof is recorded separately. The handed-off main baseline was `ae9fa27`, with
concurrent operator/goals already preserved; no branch integration is performed here.
This documentation pass writes only this brief and `CONTEXT.md`, preserving all
prior content, DESIGN, sidecar, config, tokens and code; no memory writes, tests,
detector runs, commit or deployment.

## Stock monitoring simplification (6 December 2026, latest owner decision)

This supersedes earlier work-queue UI contracts. The owner explicitly removed
manual shipment quantities, claiming/releasing tasks and subsequent completion.
The current stock surface presents observations and recommendations only:
shortage / available quantity / zero stock / unknown forecast KPI buttons,
warehouse and status charts, filters, product detail, warehouse rules and access.
The work tab/counter, shipment form, ownership badges and queue CSV action are
removed from markup, controller and styles. No frontend `stocks_work` call remains.
Shortage changes automatically with the next actual stock snapshot. Recommended
quantity is read-only information, with no task or shipment created by the UI.

Legacy backend work records/routes are retained for compatibility, with no data
purge or new schema. Frontend ignores task-only `missing` locations/warehouses;
real stock carrying a legacy task remains visible without workflow ownership.
Regression tests cover these cases, automatic replenishment status, draft rules,
late responses, scope/permission resets and first-load retry. The synthetic visual
fixture no longer supports work mutations. Live Corbel Customers and its segment
filter were consulted before edits; incumbent light/dark tokens and motion remain.

Evidence is private: `../private-stock-simple-20261206/review/`, with synthetic
stock examples on desktop/mobile. This is not physical-device or live multi-user
proof. The visual logistics instruction and daily sheet in `../output/pdf/` are
replaced to remove the retired steps. No new external notifications are introduced.

## Monitored product selection (7 December 2026)

Operate-mode extension of the incumbent stock surface, after live Corbel Customers
list/filter inspection. The new «Товары» button opens an inline disclosure above
stock KPIs: a unique product catalogue, search by name/article/WB ID, monitored /
excluded filters and immediately saved checkboxes. Product exclusion remains shared
by this shop across every warehouse. Missing-stock excluded products remain
recoverable; zero stock never automatically disables tracking. The catalogue uses
the existing inventory response and `stocks_tracking`, with no provider calls,
backend/schema changes or reintroduction of shipment work actions.

Rendering is bounded to 100 matching products with progressive expansion; search
covers the full catalogue. Failed writes restore confirmed selection, in-flight
writes cannot overlap, shop/user changes reject stale results, warehouse drafts
remain intact. Exclusions immediately update the existing dashboards, lists and
bell through their unchanged model. Native checkbox focus, shared theme tokens,
reduced motion and responsive one/two-column composition are preserved.

Synthetic evidence: `../private-stock-products-20261207/review/`, light/dark desktop
and mobile, 320/390/1440px; exclusion and restoration verified against both list
and dashboard counts. Controller, stock summary, context/access, entry, shell and
appearance checks passed. The four-page logistics PDF now explains product
selection. No physical-phone, live-account or live multi-user proof is claimed.

## FBS warehouse forecast recovery (7 December 2026)

Operate-mode correction on the existing stock surface, after inspecting the live
Corbel Customers reference. Reuse the incumbent warning, selected-position detail,
KPI/filter and both themes; no new dashboard layout or shipment-work flow.
The monitored source's denial is visible near the summary and in its detail.
An inaccessible feed remains unknown; completed zero-order history explicitly
explains why coverage cannot be estimated. Recovered data removes the warning.

Forecast demand remains scoped to the product and seller warehouse: non-cancelled
FBS assembly orders / 28 complete Moscow days. No shop-wide velocity substitution.
API-key requests and safe category-aware error messages are covered by the actual
fetch/parser/model contract replay. Key replacement queues missing history using
the existing fresh quantity snapshot, without another Analytics download or
overwriting an active lease/newer revision. Daily inventory cadence is unchanged.

Live diagnosis: seven owner shops lack the Marketplace category (WB 403); another
shop's FBS read returned 401. The owner will replace keys later. Backend ACTIVE v74 is deployed;
working live FBS forecasts are not claimed until the updated keys and complete
per-warehouse history are verified. Synthetic light/dark desktop/mobile evidence
is in `../private-fbs-forecast-20261207/review/` (390/1440px), with no page overflow.
Calculation, cancellation/pagination, safe errors, key-save recovery, private
section/shop isolation and existing controller/dashboard regressions passed.

## Live FBS cursor correction (8 December 2026)

Backend-only contract correction; existing presentation is unchanged. WB returned
an actual int64 pagination cursor outside JavaScript's exact integer range.
Read the original JSON without rounding, keep the cursor as a validated decimal
string, compare it as BigInt and send the exact digits back. Terminal `next=0`
still processes the final page's statuses before publication. No new provider
call, table, stored raw order, financial formula or inventory cadence is introduced.

The real worker regression failed before the fix and passed afterward, including
the final-page/cancellation and private warehouse coverage cases. ACTIVE v77 no
longer contains temporary shape-only diagnostics. A live updated-key shop completed
its FBS history with no feed error; calculations on its saved stock/settings were
verified through the platform's actual models. No new browser/device proof or
successful credential access for other shops is claimed.

## Visible reasons for absent coverage (8 December 2026)

After live Corbel Customers inspection, refine the incumbent labels and add one
compact inline explanation above the existing table. Unknown coverage with known
stock and a complete zero-order warehouse feed is «Нет заказов»; unavailable stock
or history is «Нет данных». Keep the «Нет прогноза» filter and unchanged model/risk
classifications. The visible-row explanation gives reason counts and period dates;
hover text and the existing selected-item detail explain each row. The KPI caption
and ring note separate zero demand from missing data. Do not invent coverage or
substitute another warehouse's sales. No backend/permission/provider change.

Actual affected rows were checked against the live page and saved model data.
Controller/dashboard regressions cover zero vs unavailable, mixed states, search,
filters and synchronous scope reset. Synthetic 320/390/1440px checks in both themes
are saved outside the repo in `private-fbs-forecast-20261208/reason-review/`.

## Overview dates and manual expense dates — 10 December 2026

Operate extension after inspecting live Corbel Dashboard/Analytics controls.
The existing Month/Range modes remain; «Даты» reuses `WBDateRange` with a desktop
calendar pair and the incumbent mobile sheet. The shared daily chart interaction
keeps exact dates, signed values, gaps, keyboard/touch selection, tooltip dismissal
and reduced motion. All overview figures and products follow the committed dates.
No new source request on hover, new theme, font or artwork is introduced.

Monthly manual totals remain authoritative. A dated list decomposes those totals;
legacy undated sums are shown separately with «Указать дату». The full-width mobile
category selector and 44px fields replace an initially cramped two-column form.
Store/source/account changes discard stale reads and save feedback. API, file and
marketplace expenses remain separate. Edits, AI and explicit WB refresh stay in the
monthly mode. Missing day coverage or undated costs have an explicit explanation.

Local full-app synthetic checks covered date entry/apply, 2-day recalculation,
KPI/chart linkage, daily tooltip, keyboard dismissal, monthly return and dated
expense save. Desktop and 390px light/dark views were inspected; after the single
layout fix, the phone form was confirmed with no overflow and a readable category.
These are browser/viewport checks, not physical-device or real-collaborator proof.
The detector retains ten incumbent shell findings and one advisory for the
intentional 16px mobile input size already required by DESIGN. No clean global
verdict or independent reviewer approval is claimed. Backend and source validation
are recorded in CONTEXT; no customer test amounts or raw financial rows ship.
