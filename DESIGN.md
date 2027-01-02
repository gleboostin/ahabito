# Ahabito Sky: design system

The current look is in `dist/redesign/sky.css`, linked last in `dist/index.html` with `data-unlayered`. The build puts every stylesheet without that attribute into the `legacy` cascade layer (see `scripts/build.mjs`), so unlayered sheets win without specificity hacks. The Studio sheets (`studio.css`, `auth-studio.css`, `pages-studio.css`) are also unlayered and load before Sky. They still supply the structure of the account, rating, chat and sign-in screens. Every sheet reads the same `--c-*` custom properties, and Sky redefines them.

## Direction

A calm, bright study desk: soft sky-blue canvas, white cards, one blue for navigation and state, and one warm orange for the main action on a screen. Illustrations are flat SVG drawings on grid paper (`dist/sky-art.js`). There is no 3D, no scroll hijacking and no animation library. The header logo is the blue triangle mark with the «ahabito» word (`skyLogo()` in `dist/sky-avatar.js`); the module also draws the procedural learner avatars and the top-three rank medals. Screens that still show the raster wordmark recolour it blue with the `#ah-wordmark-sky` and `#ah-wordmark-sky-dark` SVG filters in `index.html`. Icons are Lucide outlines (`dist/sky-icons.js`, ISC, `dist/assets/LICENSE-lucide.txt`).

## Tokens

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Canvas / surface | `--c-canvas` / `--c-surface` | `#eef5fc` / `#ffffff` | `#0b111a` / `#131c29` |
| Ink / muted | `--c-ink` / `--c-muted` | `#0f172a` / `#475569` | `#f8fafc` / `#becde0` |
| Blue: navigation, selection, links | `--c-primary` (+ `-hover`, `-soft`, `-tint`), `--c-link` | `#2563eb` | `#70a5ff` |
| Orange: the main action, streak, due reviews | `--c-accent` (+ `-hover`, `-soft`, `-ink`) | `#f97316` | `#fb923c` |
| Algebra / geometry | `--c-algebra` / `--c-geometry` | blue / green | lighter tints |
| Status | `--c-success` / `--c-warning` / `--c-error` | with `-soft` grounds | |

Type: Inter for text (14px, letter-spacing -0.016em; self-hosted in `dist/assets/fonts`, OFL, loaded by `dist/redesign/sky-fonts.css`), Manrope 800 for headings (h1 30px, card titles 21px), KaTeX for formulas. Radius: 8 / 10 / 18 / pill. Layout: `--page: 1232px` at 92% width, `--gap: 20px`, `--pad: 25px`, `--header-h: 74px` (65px below 960px, 61px below 700px). «Сегодня» is a 65/35 grid of four cards: the lesson in progress, reviews, upcoming lessons, and the week with leaders in one card. The lesson splits 50/50: the summary on soft blue, the task on white. Shadows stay light (`--sh-2`, `--sh-3`) and are tinted blue.

## Shell

- **Header** (`dist/card-nav-view.js`, behaviour in `dist/sky-header.js`). It holds the wordmark, the course menu («Все курсы», Алгебра, Геометрия, links to the SAT and ОРТ trainer) and five tabs: Сегодня, Курсы, Тренажёр, Классы, Чаты. A sliding indicator marks the active tab. The header also has ⌘K search, the streak, the theme toggle and the account menu: profile, ИИ-репетитор, review, progress, rating.
- **⌘K search**: a dialog over the current page. It searches lessons of the active content pack and can send the query to the AI tutor.
- **Phones (≤ 760px)**: the tabs move to a bottom bar. Layouts are checked at 320, 375 and 390px with no horizontal scroll.

## Screens

- **Сегодня** (`dist/today-view.js`): the current lesson and its stage, reviews due today, upcoming lessons from the learning plan, the week goal, the top five of `/api/rating`, and a question box for the tutor.
- **Курсы** (`dist/courses-view.js`): chapters of the chosen grade, built from the active `CONTENT_PACK`. Each shows done, in progress or new. The course filter is saved in `localStorage` under `ahabito.course`.
- **Lesson** (`dist/course-ui.js`): a header and six stage tabs (Теория, Разминка, Разбор, Практика, По памяти, Итог). In task stages the summary of the lesson stays pinned on the left and the task sits on the right. Phones put the task first. «ИИ-репетитор» opens a drawer with the regular tutor chat, prefilled with the lesson and the task (`dist/lesson-tutor.js`).
- **Тренажёр, Классы, Чаты, account, rating, sign-in**: the existing screens, in the same tokens and with one orange primary action each.

## Components

- **Buttons**: `.sky-btn` (`--primary` orange, `--soft`, `--blue`, `--ghost`, `--sm`). The legacy `.button-primary` and `.ah-btn--primary` map to the same orange.
- **Cards**: white, 1px `--c-line`, 18px radius. No nested cards.
- **Progress**: `.sky-bar` (week goal) and `.sky-segments` (six lesson stages).
- **Answer options**: lettered (А, Б, В, Г). The selected option is blue, a correct one green, a wrong one red.

## Motion

Only CSS, plus the existing `interface-motion.js` for page entrances and progress growth. That script does not replay on re-renders of the same screen.

- The tab indicator slides. Popovers and the search dialog fade and rise slightly.
- Week goal and stage segments fill from the left when «Сегодня» opens.
- Buttons, tabs and answer options scale to .97 while pressed.
- A correct answer glows once and its explanation unfolds. A wrong answer gives one short shake and the worked solution slides in. No confetti.
- The tutor drawer slides in from the right, and the student card rises. Both sit over a darkened backdrop (`--c-scrim`).
- `prefers-reduced-motion: reduce` turns all of this off.

## Light and dark themes

Every colour is a token. Dark values are defined twice in `sky.css`: under `:root[data-theme="dark"]`, and under `prefers-color-scheme: dark` for when the user hasn't chosen a theme. `theme.js` saves the choice to `localStorage` under `ahabito.theme`. `theme-init.js` applies it before first paint; it is a separate file because the CSP blocks inline scripts.

## Checks

- `npm run test:visual` does not build, so run `npm run build` first. It opens the key pages, including «Сегодня», «Курсы» and a lesson, at 1440, 820, 390 and 320px in both themes. It fails on horizontal overflow, script errors or text below 3:1 contrast. Point it at an installed Chromium-based browser with `PW_EXECUTABLE_PATH`.
- The `e2e` project signs up learners against the real server and checks sign-in, the tutor, chats, profile and the student card.
