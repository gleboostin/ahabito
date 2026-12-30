# Ahabito reference redesign

Kind: existing education software; React home inside the existing application.
Direction: user-supplied centred editorial composition, compact app cards, Sand #E8CFBF / Wine #51232F / Sky #8CB8D0. Light sand #F6EEE8 canvas; off-white #FFFCF8 cards; 16px corners. Cormorant Garamond regular, licensed and locally hosted, replaces unavailable proprietary cosmosOracle for Cyrillic headings. Golos Text remains the body and mathematics font.

## User references and precedence

- DESIGN.md: light display weights, tight display tracking, centred composition, small flat rounded cards. Its monochrome palette is explicitly rejected by the user.
- Pinterest app screenshot: compact subject/progress boxes and existing bottom navigation.
- Palette image: exact Sand, Wine and Sky values above.
- User's explicit supplied layout and app functionality take precedence over taste-skill's random layout/palette dealer and full-screen marketing-section recipes. This is the actual learning app, not a new sales landing page; no unrelated photography, marketing footer, fake reviews, stock customers or fabricated usage figures.

## Copy and layout

Voice: direct Russian instructions for grades 7–11, short labels, no advertising promises.
Hero: 'Алгебра и геометрия.'; 'Теория и практика · 7–11 классы'; 'Выбери тему. Разберём её с примерами.' Existing personalised search passes the topic to the lessons conversation.
Dashboard: two subject cards and a real activity card; links to existing subject spaces. Lesson recommendations and mastery derive from existing state. Zero progress is displayed as zero.
Shortcuts: existing theory, review and student chat routes.
Shared skin: existing header, mobile nav, auth, account, tutor, ranking, chat. No changes to authorization, backend, lesson engine or saved state.

## Motion and performance

Taste skill's unchanged motion CSS provides opt-in hover/press. Declarative heading entrance avoids DOM mutation inside React. Existing R3F/ShaderGradient scene is recoloured and deferred; pause control unmounts its canvas. It stays a still with reduced motion/data saving and does not load below the tablet breakpoint. Existing adapted Liquid Glass renders only a local texture at the search edge. No screenshots of learner content are used.

## Verification

Local visual fixture creates an empty grade-8 guest only on a separate localhost preview origin; it is not packaged into the site. Its zero data are genuine empty records, not invented achievements. Local static preview does not expose production account/chat APIs. Real service calls require a deployed backend. Build/test results and screenshot artifacts are recorded under ignored artifacts/design-reference/.

Final application test run: 711 tests passed, zero failed or skipped. Includes existing registration, lessons, chat permissions, routing and storage tests, plus the new home data/React state tests and navigation focus regression. Production build succeeds. This change has not been published to Cloudflare; local preview is the reviewable result.

Full consistency scan covered 1440, 1024, 820, 768 and 390 widths plus a 320px overflow walk. It reported no overflow, overlapping text, hidden content, or text contrast failures. It found a genuine desktop navigation keyboard-focus contrast problem and undersized search/footer hit targets; these were corrected. The mobile dock now has an opaque backing to prevent content showing around its edges. A GPU shader compilation failure also switches the decorative scene back to the vector diagram.

The design checker is written for marketing pages. Its remaining full-screen section, single heading, 25% image coverage and card-edge alignment requirements conflict with the user's compact application reference. Its link and form checks treat Ahabito's existing hash router and local topic handoff as broken anchors/contact forms; the existing flow tests exercise those destinations. Shader lint also flags legitimate Three shader types (`sampler3D`, `sampler2DShadow`), the `gl_DrawID` built-in and `#include <common>`. These are not renamed. The near-flat glass layer is intentionally decorative, with a readable solid form below it. The bundled unchanged taste motion stylesheet is present even though its build fingerprint is not recognized by the filename check. These findings must not be represented as an entirely green design gate.

Gate result: `GATE: FAIL 61 (round 1 of 3)`. A second invocation reused the URL's cached result even after rebuilding; it was not a fresh pass. Findings and crops are retained under `.taste-skill/gate/` and `artifacts/design-reference/`. Final screenshots independently confirm the phone dock backing and corrected glass transparency. We retain the requested compact app composition instead of stretching it into marketing sections to satisfy this template-specific gate. The application tests and visual review have separate, narrower scopes as stated above.
