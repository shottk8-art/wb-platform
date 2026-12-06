---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["assets/entry.css","assets/client-start.js","assets/client-start.css","assets/welcome-preview.js","assets/onboarding-draft.js","app.html"]
---

# Прямой вход через Telegram

## Мобильная вёрстка — 6 December 2026

Уточнение действующего Corbel, без замены сценария входа: `assets/entry.css`
ограничен карточкой `#authScreen` и её переключателем темы. Панель 420px/16px,
логотип 44px, заголовок 28px/24px, поля 44px с шрифтом 16px на телефоне,
безопасные отступы и обычная вертикальная прокрутка на коротком экране.
Снята автоматическая фокусировка заголовка, создававшая синюю рамку в WebKit;
видимый клавиатурный фокус интерактивных элементов сохранён. У штатного iframe
Telegram — светлая схема и скруглённое отсечение прозрачных углов. Его параметры,
обратный вызов, проверка подписанного входа, демо и публичные ссылки сохраняются.

Локально проверены обе темы на 390px/1265px, узкая ширина 320px, ошибка загрузки
и прокрутка 844×390. В локальном стенде iframe синтетический: он воспроизводит
размер кнопки и чёрный фон углов, без авторизации. Это не доказательство работы
Telegram или физического iPhone. Финальное подтверждение настоящего виджета
выполняется на опубликованной странице. `preauth-entry.cjs`, `client-entry.cjs`
и `corbel-appearance.mjs` проходят; автоматический дизайн-хук не нашёл
детерминированных проблем в новом CSS. Визуальная система и токены не меняются.

## Решение владельца — 23 October 2026

Временно отключить весь онбординг, тарифы и тестовую оплату. Это решение отменяет прежний активный сценарий ниже. Гость сразу видит существующую Telegram-карточку в стиле Corbel, вошедший пользователь сразу направляется в app.html. Не читать, не связывать и не удалять старые черновики/тестовые подписки; не загружать модули client-start, onboarding-draft, test-subscription и welcome-preview на входе или в кабинете. Ссылки на отдельное демо и публичные витрины сохраняются. В новом аккаунте без магазинов — пустой рабочий кабинет и обычная явная кнопка «Новый магазин», без автоматической записи, мастера или выбора тарифа. Не менять Telegram-проверку, реальные магазины, участников, финансовые данные и права. Оставить прежние модули отключёнными в исходниках для возможного возврата. Обе темы, мобильный экран и клавиатура обязательны; новой анимации не требуется. Публикация — только по отдельной просьбе владельца.

## Архив отключённого сценария — 21 October 2026

Mode: Operate. This is an extension of the current Corbel platform, not a new identity or new financial workflow. The owner rejected the static illustration-led entry and explicitly removed marketplace selection. Keep the actual pre-auth sequence, test prices/capacities, identity binding and explicit authenticated create.

THESIS: start a shared WB/Ozon cabinet with one name, while showing the same linked-card/chart behavior users will encounter inside.

OWN-WORLD: inherit the cabinet's fonts, lavender page field, semantic light/dark surfaces, 12–16px panels, indigo selection and existing radial theme transition. No Apple/glass world, new font, dependency or new raster.

STORY: enter a business name, optionally try a plan, review, then Telegram; confirm real creation afterward. Neither a radio nor a hidden marketplace preference is stored. The existing data-layer default is not a restriction: both sources remain accessible. Account limits still count two marketplace connections separately.

FIRST VIEWPORT: compact shared header; left, concise two-source purpose and a labelled synthetic mini-dashboard; right, the existing three steps with a travelling active surface and a one-field form. On mobile the real setup comes first, the interactive preview follows. No first-view giant static 3D illustration.

FORM: typing updates only the preview shop name; metric buttons re-scale six true synthetic monthly bars, hover/focus/tap explains a month and pointer-leave/Escape hides the tooltip. Demo values come from the existing demo generator and accounting model, never a real seller. Motion thesis: KPI-to-chart continuity is the focal interaction, with 650ms bar transforms, one bounded initial reveal and an interruptible tooltip. Step transitions, button arrows and plan hover give supporting feedback. No loops or network-on-hover; hidden/reduced-motion cancel pending work and retain final states.

FINISH: batched desktop/current-viewport/mobile light/dark inspection, keyboard and reduced-motion checks, real index/app boot with synthetic auth transport, tests for no marketplace choice, draft isolation and coherent demo totals. No production deploy or real payment. Record scope and evidence, not a claim of real new-account Telegram verification.

Seed: none (existing pinned Corbel component family; narrowly specified refinement).

Carry only name and optional test-plan ID in an expiring per-tab sessionStorage draft; old marketplace fields are ignored. Bind it only to the confirmed Telegram session user, never as identity, payment proof, quota or entitlement. No account, shop or remote subscription is created anonymously. Existing owners and invited members keep their usual cabinet without shop replacement. Back/retry and blocked-storage recovery remain usable. Preserve /s/slug and ?shop= storefronts and their disabled-link fallback. No DB/RLS/auth-server or real money changes. Publication requires the owner's separate instruction.
