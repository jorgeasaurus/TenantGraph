# TODOS

Post-merge follow-ups deferred during the CEO Plan Review of PR #5 (`revamp/final`).

## P2 — Engineering & Quality

### 1. v2 Playwright E2E Smoke Suite
- **What:** Build a lean Playwright smoke suite targeting the v2 Vantage-style SVG shell (`?sampleTenant=1`, `⌘K` omnibox, Topology ↔ Flow toggle, 4-tab InspectorDrawer, first-login walkthrough persistence, and 390×844 mobile touch targets).
- **Why:** Replaces the removed stale `scripts/ux-audit.mjs` (which targeted deleted v1 `.result-list` selectors) and protects rendered SVG, keyboard, and responsive flows that unit tests cannot cover.
- **Pros:** Catches visual, layout, and keyboard regressions before merge.
- **Cons:** Adds ~15s browser runtime if later enabled in CI.
- **Context:** `scripts/ux-audit.mjs` was cut in PR #5 (`R1-UX-AUDIT`). Playwright `^1.61.1` is already installed in `devDependencies`.
- **Effort:** Human: M (~1d) | CC+gstack: S (~30min)
- **Depends on:** PR #5 merged.

### 2. Decompose 4 Giant UI/Model Files & Restore React Doctor 100/100
- **What:** Split `src/components/graph/TenantGraphCanvas.tsx` (1,852L), `src/components/graph/svgGraphModel.ts` (1,465L), `src/components/details/InspectorDrawer.tsx` (1,023L), and `src/components/layout/AppShell.tsx` (740L) into focused sub-modules, and move non-component exports out of `src/components/graph/svgNodeIcons.tsx:68`.
- **Why:** Restores React Doctor from 85/100 (13 warnings) back to 100/100 and reduces cognitive load and merge friction in the repository's hottest files (`tasks/lessons.md`).
- **Pros:** Cleaner module boundaries, faster Fast Refresh, easier onboarding.
- **Cons:** Pure structural refactor requiring careful test verification.
- **Context:** Flagged by React Doctor on PR #5; deliberately deferred post-merge under SCOPE REDUCTION to avoid pre-merge churn.
- **Effort:** Human: L (~2d) | CC+gstack: M (~1h)
- **Depends on:** PR #5 merged + `.github/workflows/ci.yml` active.

### 3. Memoize `tenantHygiene` Strictly on `state.graph`
- **What:** Split `tenantHygiene = analyzeAdminImpact(state.graph, undefined)` out of `selectWorkspaceGraphDerived` (`src/components/layout/workspaceSelectors.ts:56-57`) so it recomputes only when `state.graph` changes rather than on every selection or filter toggle.
- **Why:** Eliminates roughly half of per-selection CPU work (~23ms → ~10ms on the 342-object stress fixture).
- **Pros:** Snappier node selection and keyboard cycling on large tenants.
- **Cons:** Minor selector signature update across `useTenantGraphWorkspace.ts` and tests.
- **Context:** Identified in Section 7 Performance Review of PR #5.
- **Effort:** Human: S (~2h) | CC+gstack: S (~10min)
- **Depends on:** None.

## P3 — Polish & Documentation

### 4. Refresh README Screenshots to v2 SVG + Flow UI
- **What:** Replace `docs/screenshots/user-device-relationships.png` and `docs/screenshots/conditional-access-block.png` embedded in `README.md:39,43` with fresh captures of the Vantage-style SVG canvas and Flow view.
- **Why:** `README.md` already describes the SVG + `d3-force` graph, while the embedded PNGs still depict the retired Three.js UI.
- **Pros:** Accurate first-impression documentation on GitHub.
- **Cons:** Needs fresh browser captures in `?sampleTenant=1`.
- **Effort:** Human: S (~1h) | CC+gstack: S (~10min)
- **Depends on:** PR #5 merged.

### 5. Surface a Subtle HUD Indicator for the 400-Node Canvas Cap
- **What:** Read the `capped` flag from `src/components/graph/svgGraphModel.ts` and show a subtle non-blocking HUD chip when expanding `+N` pills reaches the 400-node visual cap.
- **Why:** Prevents silent no-op pill clicks in very large enterprise tenants (>400 visible nodes).
- **Pros:** Clear feedback at scale with minimal UI footprint.
- **Cons:** Needs spacing verification against mobile overlays.
- **Effort:** Human: S (~2h) | CC+gstack: S (~10min)
- **Depends on:** None.
