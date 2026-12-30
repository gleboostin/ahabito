# Ahabito Studio — design system

The current visual system lives in `dist/redesign/studio.css`. It is the only stylesheet loaded outside the `legacy` cascade layer (see `scripts/build.mjs`), so it wins over the earlier design passes without specificity hacks. Earlier layers still supply component structure; they read the same custom properties, which Studio redefines.

## Direction

A friendly study desk: the Ahabito navy and cream from the wordmark, a bright study blue for every action, and one colour per subject. The existing clay illustrations (`assets/*-480.webp`) carry the personality, set on soft tinted bands with a faint squared-paper texture. Structure follows a classic app shell: a white sidebar, a content column and, on the home page, a right-hand panel for the week and reviews.

## Tokens

| Role | Token | Value |
| --- | --- | --- |
| Canvas / surface | `--c-canvas` / `--c-surface` | `#f2f4f9` / `#ffffff` |
| Ink / secondary / muted | `--c-ink` / `--c-ink-2` / `--c-muted` | `#1a2040` / `#39405f` / `#5b6382` |
| Brand navy / cream | `--c-brand` / `--c-cream` | `#242b47` / `#f3e8d4` |
| Action blue | `--c-primary` (+ `-hover`, `-soft`, `-tint`) | `#3355f6` |
| Algebra | `--c-algebra` | blue `#3355f6` |
| Geometry | `--c-geometry` | terracotta `#e46f2e` |
| Review / chat / SAT | `--c-violet` / `--c-teal` / `--c-amber` | tool accents |
| Status | `--c-success` / `--c-warning` / `--c-error` | with `-soft` grounds |

Type: Manrope throughout, fixed rem steps from `--t-xs` (12) to `--t-display` (44). Space: 4px base, `--s-1` to `--s-10`. Radius: 10 / 14 / 20 / 28 / pill. Shadows: `--sh-1` to `--sh-3`, offset and soft blur, tinted navy.

## Components

- **Buttons**: `.ah-btn` (`--primary`, `--ghost`, `--soft`); legacy `.button` classes map onto the same styles. Press scales to .97.
- **Card surface**: one white card with a 1px line, 20px radius and `--sh-1`. No nested cards, no coloured side stripes.
- **Page header band**: `.section-intro`, tinted per subject or tool, with artwork on the right.
- **Rows**: `.subject-material` flat list rows with a status dot.
- **Segmented control**: grade tabs, subject choice and filters share one pill control.
- **Answer options**: default, selected (blue), correct (green) and wrong (red) states, using colour and indicator only.

## Motion

- Home: one GSAP moment per page load. The hero settles, cards rise and meters fill to their real values. Later visits skip the entrance.
- Hover: cards lift 2px and arrows nudge 2px. Durations are 120–220ms with `--ease-out`.
- Lenis smooth wheel scrolling runs on long pages only (`redesign/smooth-scroll.js`). It is off on touch devices, with reduced motion, in Telegram, and on lesson, chat and admin screens.
- `prefers-reduced-motion` removes all transitions and the entrance.

## Light and dark themes

Every colour is a token, and dark values are defined in `studio.css` in two places: under `:root[data-theme="dark"]`, and under `prefers-color-scheme: dark` when the user hasn't chosen a theme. The moon/sun toggle sits beside the logo in the sidebar and the phone brand bar. `theme.js` saves the choice to `localStorage` (`ahabito.theme`), and `theme-init.js` applies it before first paint. The CSP blocks inline scripts, so it's a separate file that the build copies. The wordmark switches to cream through the `#ah-wordmark-cream` SVG filter.

The old palette's literal colours in the legacy stylesheets have been replaced with tokens, so the legacy layer follows the theme too.

## 3D hero

`redesign/hero-scene.jsx` uses three and @react-three/fiber to render the home illustration as live clay geometry: a navy torus, cream cube, sphere and pyramid, and a plus sign. They float gently and lean toward the cursor. The scene loads lazily after first paint, only on screens wider than 720px, and never with reduced motion, data saving, inside Telegram or without WebGL2. The still image stays underneath, and the scene stops rendering offscreen or in a hidden tab.

## Checks

- `npm run test:visual` builds nothing itself, so run `npm run build` first. It opens 12 pages at 1440, 820 and 390px in both themes and fails on horizontal overflow, script errors or text below 3:1 contrast. CI uploads full-page screenshots as the `visual-report` artifact. Locally you can point it at any installed Chromium-based browser with `PW_EXECUTABLE_PATH`.
- `npm run db:migrate:local && npm run db:seed:local` creates demo accounts and chats in the **local** D1, then prints session cookies for a student (`alia`) and an admin (`teacher`). Use them to review the signed-in screens with `npm run dev:pages`.
