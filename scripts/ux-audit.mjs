#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

const DEFAULT_URL = 'http://localhost:5173';
const DEFAULT_OUT = path.resolve(process.cwd(), 'ux-audit-out');

const VIEWPORTS = [
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '390x844', width: 390, height: 844 },
];

function parseArgs(argv) {
  const args = {
    url: DEFAULT_URL,
    out: DEFAULT_OUT,
    headless: true,
    renderer: 'auto',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--url' && argv[i + 1]) {
      args.url = argv[++i].replace(/\/+$/, '');
    } else if (token === '--out' && argv[i + 1]) {
      args.out = path.resolve(argv[++i]);
    } else if (token === '--headed') {
      args.headless = false;
    } else if (token === '--headless') {
      args.headless = true;
    } else if (token === '--renderer' && argv[i + 1]) {
      args.renderer = argv[++i];
    }
  }

  return args;
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

async function launchBrowser({ headless, renderer }) {
  const launchArgs = ['--ignore-gpu-blocklist'];
  if (renderer === 'swiftshader') {
    launchArgs.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader');
    return chromium.launch({ headless, args: launchArgs });
  }
  try {
    return await chromium.launch({ headless, channel: 'chromium', args: launchArgs });
  } catch {
    return chromium.launch({ headless, args: launchArgs });
  }
}

async function createContext(browser, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  return context;
}

async function waitForGraphReady(page, { dismissGuide = true, loadAllObjects = false } = {}) {
  const startedAt = Date.now();
  await page.waitForSelector('.graph-canvas canvas', { state: 'attached', timeout: 90000 });
  await page.waitForFunction(
    () => {
      const loading = document.querySelector('.loading-state');
      const dbg = window.__TENANT_GRAPH_DEBUG__;
      return !loading && Boolean(dbg) && dbg.nodeCount > 0 && dbg.frameCount >= 3;
    },
    undefined,
    { polling: 250, timeout: 90000 },
  );

  const guidePresent = await page.locator('.sample-guide').isVisible().catch(() => false);
  let guideDismissed = false;
  if (dismissGuide && guidePresent) {
    const closeBtn = page.locator('button[aria-label="Close sample guide"]');
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click({ timeout: 10000 });
      await page.waitForTimeout(150);
      guideDismissed = true;
    }
  }

  const initialDebug = await readDebugTelemetry(page);
  let loadMoreClicks = 0;

  if (loadAllObjects) {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const overlayBtn = page.locator('.graph-limit-state button').first();
      const sidebarBtn = page.locator('.display-limit button').first();
      const targetBtn = (await overlayBtn.isVisible().catch(() => false))
        ? overlayBtn
        : (await sidebarBtn.isVisible().catch(() => false))
          ? sidebarBtn
          : null;
      if (!targetBtn) {
        break;
      }
      await targetBtn.click({ timeout: 15000 }).catch(async () => {
        await targetBtn.click({ force: true, timeout: 10000 });
      });
      loadMoreClicks += 1;
      await page.waitForTimeout(600);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
  }

  // Wait for camera fit animation and rendered frames
  await page.waitForTimeout(850);
  await page.waitForFunction(
    (minFrame) => (window.__TENANT_GRAPH_DEBUG__?.frameCount ?? 0) >= minFrame,
    (initialDebug?.frameCount ?? 0) + 2,
    { polling: 250, timeout: 20000 },
  ).catch(() => {});

  return { guidePresent, guideDismissed, initialDebug, loadMoreClicks, loadTimeMs: Date.now() - startedAt };
}

async function resetSampleWorkspace(page) {
  const resetBtn = page.locator('button[title="Reset to signed-in user"]');
  await resetBtn.click({ timeout: 10000 });
  await page.waitForFunction(
    () => !document.querySelector('.loading-state') && (window.__TENANT_GRAPH_DEBUG__?.nodeCount ?? 0) > 0,
    undefined,
    { polling: 150, timeout: 30000 },
  );
  await page.waitForTimeout(550);
}

async function readDebugTelemetry(page) {
  return page.evaluate(() => {
    const dbg = window.__TENANT_GRAPH_DEBUG__;
    if (!dbg) return null;

    const nonFaded = dbg.labelBoxes.filter((box) => !box.faded);
    let overlapPairs = 0;
    for (let i = 0; i < nonFaded.length; i += 1) {
      for (let j = i + 1; j < nonFaded.length; j += 1) {
        const a = nonFaded[i];
        const b = nonFaded[j];
        if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) {
          overlapPairs += 1;
        }
      }
    }

    const canvas = document.querySelector('.graph-canvas canvas');
    let webglRenderer = 'unknown';
    try {
      if (canvas) {
        const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (gl) {
          const ext = gl.getExtension('WEBGL_debug_renderer_info');
          webglRenderer = ext
            ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
            : String(gl.getParameter(gl.RENDERER));
        }
      }
    } catch {
      // ignore
    }

    return {
      nodeCount: dbg.nodeCount,
      edgeCount: dbg.edgeCount,
      visibleLabelCount: dbg.visibleLabelCount,
      fadedLabelCount: dbg.fadedLabelCount,
      totalLabelCount: dbg.totalLabelCount,
      nonFadedLabelOverlaps: overlapPairs,
      renderCalls: dbg.renderer.info.render.calls,
      triangles: dbg.renderer.info.render.triangles,
      lines: dbg.renderer.info.render.lines,
      points: dbg.renderer.info.render.points,
      geometries: dbg.renderer.info.memory.geometries,
      textures: dbg.renderer.info.memory.textures,
      canvasWidth: dbg.canvasWidth,
      canvasHeight: dbg.canvasHeight,
      cameraDistance: dbg.cameraDistance,
      frameCount: dbg.frameCount,
      webglRenderer,
    };
  });
}

async function measureViewportLayout(page, viewport) {
  return page.evaluate(({ width, height }) => {
    const rectOf = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    };

    const canvas = document.querySelector('.graph-canvas canvas') || document.querySelector('.graph-canvas');
    const cRect = canvas ? canvas.getBoundingClientRect() : null;
    const viewportArea = width * height;
    let visibleCanvasArea = 0;
    let canvasArea = 0;

    if (cRect) {
      canvasArea = Math.max(0, cRect.width) * Math.max(0, cRect.height);
      const ix1 = Math.max(0, cRect.left);
      const iy1 = Math.max(0, cRect.top);
      const ix2 = Math.min(width, cRect.right);
      const iy2 = Math.min(height, cRect.bottom);
      visibleCanvasArea = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
    }

    return {
      viewport: `${width}x${height}`,
      viewportArea,
      canvasRect: cRect
        ? { x: Math.round(cRect.x), y: Math.round(cRect.y), width: Math.round(cRect.width), height: Math.round(cRect.height) }
        : null,
      toolbarRect: rectOf('.toolbar'),
      sidebarRect: rectOf('.sidebar'),
      inspectorRect: rectOf('.relationship-inspector'),
      canvasArea: Math.round(canvasArea),
      visibleCanvasArea: Math.round(visibleCanvasArea),
      canvasViewportSharePct: viewportArea > 0 ? Math.round((visibleCanvasArea / viewportArea) * 10000) / 100 : 0,
      canvasTotalSharePct: viewportArea > 0 ? Math.round((canvasArea / viewportArea) * 10000) / 100 : 0,
      horizontalOverflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - width)),
      documentScrollHeight: Math.round(document.documentElement.scrollHeight),
    };
  }, viewport);
}

async function captureViewportSnapshot(page, { mode, url, vp, outDir, readyMeta, consoleErrors }) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  const layout = await measureViewportLayout(page, vp);
  const debug = await readDebugTelemetry(page);
  const screenshotPath = path.join(outDir, `${mode}-${vp.name}.png`);
  await page.screenshot({ path: screenshotPath, fullPage: false, timeout: 20000 });

  return {
    mode,
    viewport: vp.name,
    url,
    screenshotPath,
    loadTimeMs: readyMeta.loadTimeMs,
    guideBlockedOnLoad: readyMeta.guidePresent,
    initialCappedNodeCount: readyMeta.initialDebug?.nodeCount ?? 0,
    loadMoreClicks: readyMeta.loadMoreClicks,
    layout,
    debug,
    consoleErrors: [...consoleErrors],
  };
}

async function profileLoadedWebGL(page, modeKey) {
  const canvasLocator = page.locator('.graph-canvas canvas');
  const box = await canvasLocator.boundingBox();
  if (!box) {
    throw new Error(`Canvas bounding box not found for ${modeKey}`);
  }

  const startSnapshot = await readDebugTelemetry(page);

  await page.evaluate(() => {
    const state = {
      active: true,
      deltas: [],
      drawCalls: [],
      visibleLabels: [],
      lastTs: performance.now(),
    };
    window.__AUDIT_RAF__ = state;
    const tick = (ts) => {
      if (!state.active) return;
      const dt = ts - state.lastTs;
      state.lastTs = ts;
      if (dt > 0 && dt < 2000) {
        state.deltas.push(dt);
      }
      const dbg = window.__TENANT_GRAPH_DEBUG__;
      if (dbg) {
        state.drawCalls.push(dbg.renderer.info.render.calls);
        state.visibleLabels.push(dbg.visibleLabelCount);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  // Phase 1: Idle baseline
  await page.waitForTimeout(450);

  // Phase 2: Pan / orbit drag (start & end in empty canvas margins so OrbitControls moves without clicking a zone)
  const startX = box.x + 24;
  const startY = box.y + 24;
  const midX = box.x + box.width * 0.65;
  const midY = box.y + box.height * 0.32;
  const endX = box.x + box.width - 24;
  const endY = box.y + 24;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(midX, midY, { steps: 18 });
  await page.mouse.move(endX, endY, { steps: 18 });
  await page.mouse.up();
  await page.waitForTimeout(250);

  // Phase 3: Wheel zoom in & out
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 8; i += 1) {
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(35);
  }
  for (let i = 0; i < 8; i += 1) {
    await page.mouse.wheel(0, 180);
    await page.waitForTimeout(35);
  }
  await page.waitForTimeout(250);

  // Phase 4: Hover sweep across canvas grid
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const hx = box.x + box.width * (0.2 + col * 0.2);
      const hy = box.y + box.height * (0.2 + row * 0.2);
      await page.mouse.move(hx, hy, { steps: 2 });
      await page.waitForTimeout(30);
    }
  }
  await page.waitForTimeout(250);

  const rafMetrics = await page.evaluate(() => {
    const state = window.__AUDIT_RAF__;
    if (state) state.active = false;
    return {
      deltas: state?.deltas ?? [],
      drawCalls: state?.drawCalls ?? [],
      visibleLabels: state?.visibleLabels ?? [],
    };
  });

  const endSnapshot = await readDebugTelemetry(page);
  const sortedDeltas = [...rafMetrics.deltas].sort((a, b) => a - b);
  const sortedCalls = [...rafMetrics.drawCalls].sort((a, b) => a - b);
  const sortedLabels = [...rafMetrics.visibleLabels].sort((a, b) => a - b);
  const meanMs = sortedDeltas.length > 0 ? sortedDeltas.reduce((sum, v) => sum + v, 0) / sortedDeltas.length : 0;

  return {
    mode: modeKey,
    viewport: '1440x900',
    nodeCount: endSnapshot?.nodeCount ?? startSnapshot?.nodeCount ?? 0,
    edgeCount: endSnapshot?.edgeCount ?? startSnapshot?.edgeCount ?? 0,
    webglRenderer: endSnapshot?.webglRenderer ?? 'unknown',
    sampleFrames: sortedDeltas.length,
    frameTimeMs: {
      p50: round(percentile(sortedDeltas, 50)),
      p95: round(percentile(sortedDeltas, 95)),
      p99: round(percentile(sortedDeltas, 99)),
      max: round(sortedDeltas.at(-1) ?? 0),
      mean: round(meanMs),
    },
    avgFps: meanMs > 0 ? round(1000 / meanMs, 1) : 0,
    droppedFramesOver33ms: sortedDeltas.filter((d) => d > 33.3).length,
    drawCalls: {
      min: sortedCalls[0] ?? 0,
      median: percentile(sortedCalls, 50),
      p95: percentile(sortedCalls, 95),
      max: sortedCalls.at(-1) ?? 0,
    },
    visibleLabels: {
      min: sortedLabels[0] ?? 0,
      median: percentile(sortedLabels, 50),
      max: sortedLabels.at(-1) ?? 0,
    },
    triangles: endSnapshot?.triangles ?? 0,
    lines: endSnapshot?.lines ?? 0,
    geometries: endSnapshot?.geometries ?? 0,
    textures: endSnapshot?.textures ?? 0,
    nonFadedLabelOverlaps: endSnapshot?.nonFadedLabelOverlaps ?? 0,
  };
}

async function runCoreAdminWorkflowsOnSamplePage(page, guideBlockedOnLoad) {
  const workflows = {};
  const guideFriction = guideBlockedOnLoad
    ? ['Sample tenant guide overlay blocks workspace on initial load (1 extra click to dismiss).']
    : [];

  // Workflow (a): Blast radius of a group/policy with exclusions
  {
    console.log('[ux-audit]   -> workflow (a) blast radius + exclusions');
    await resetSampleWorkspace(page);
    const started = Date.now();
    const friction = [...guideFriction];
    let clicks = guideBlockedOnLoad ? 1 : 0;
    let steps = guideBlockedOnLoad ? 1 : 0;
    let cameraRescues = 0;

    const searchInput = page.locator('input[aria-label="Search tenant objects"]');
    await searchInput.fill('Severed Floor');
    await searchInput.press('Enter');
    steps += 1;
    await page.waitForTimeout(300);

    await page.locator('.result-list button.result-item', { hasText: 'Severed Floor' }).first().click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(550);

    const blastRadiusBefore = await page.locator('.blast-radius-grid').innerText().catch(() => '');

    await searchInput.fill('Severed Floor Windows Compliance');
    await searchInput.press('Enter');
    steps += 1;
    await page.waitForTimeout(300);

    await page.locator('.result-list button.result-item', { hasText: 'Severed Floor Windows Compliance' }).first().click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(600);

    const impactSummary = await page.locator('.admin-impact-panel > p').innerText().catch(() => '');
    const inspectorText = await page.locator('.relationship-inspector').innerText().catch(() => '');
    const debugAfterSample = await readDebugTelemetry(page);

    if (!/exclusion/i.test(inspectorText)) {
      friction.push('Sample tenant has no exclusion targets and inspector does not distinguish inclusion vs exclusion semantics.');
    }

    if ((debugAfterSample?.cameraDistance ?? 0) > 450 || (debugAfterSample?.visibleLabelCount ?? 0) <= 1) {
      await page.locator('button[title="Fit graph"]').click();
      clicks += 1;
      cameraRescues += 1;
      friction.push(`Camera/label legibility required Fit Graph rescue (distance=${debugAfterSample?.cameraDistance}, visibleLabels=${debugAfterSample?.visibleLabelCount}).`);
    }

    workflows.blastRadiusWithExclusions = {
      name: '(a) Blast radius of a group/policy with exclusions',
      completed: Boolean(impactSummary && /touches/i.test(impactSummary)),
      exclusionSemanticsSupported: false,
      clickCount: clicks,
      stepCount: steps,
      durationMs: Date.now() - started,
      cameraRescues,
      friction,
      evidence: {
        impactSummary,
        blastRadiusSample: blastRadiusBefore.replace(/\s+/g, ' ').trim(),
      },
    };
  }

  // Workflow (b): Explaining a blocked Conditional Access sign-in
  {
    console.log('[ux-audit]   -> workflow (b) blocked CA sign-in');
    await resetSampleWorkspace(page);
    const started = Date.now();
    const friction = [...guideFriction];
    let clicks = guideBlockedOnLoad ? 1 : 0;
    let steps = guideBlockedOnLoad ? 1 : 0;
    let cameraRescues = 0;

    const debugBefore = await readDebugTelemetry(page);

    const signInScrollInfo = await page.evaluate(() => {
      const inspector = document.querySelector('.relationship-inspector');
      const panel = document.querySelector('[data-guide="signins"]');
      if (!inspector || !panel) return { found: false, initiallyBelowFold: false, offsetTopPx: 0 };
      const iRect = inspector.getBoundingClientRect();
      const pRect = panel.getBoundingClientRect();
      return {
        found: true,
        initiallyBelowFold: pRect.top > iRect.bottom,
        offsetTopPx: Math.round(pRect.top - iRect.top),
      };
    });

    if (signInScrollInfo.initiallyBelowFold) {
      friction.push(`Sign-ins panel starts below the fold inside RelationshipInspector (${signInScrollInfo.offsetTopPx}px down).`);
    }

    const caSelect = page.locator('.signin-filters label:has-text("CA") select');
    await caSelect.scrollIntoViewIfNeeded();
    await caSelect.selectOption('failed');
    clicks += 1;
    steps += 1;

    await page.locator('.signin-filters button:has-text("Load Sign-Ins")').click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(350);

    const blockingPolicyVisible = await page.locator('.ca-policy-groups', { hasText: 'Block outie BYOD for MDR' }).isVisible().catch(() => false);
    const failureText = await page.locator('.signin-detail').innerText().catch(() => '');

    const showOnGraphBtn = page.locator('.signin-detail button:has-text("Show on Graph")');
    await showOnGraphBtn.scrollIntoViewIfNeeded();
    await showOnGraphBtn.click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(750);

    const debugAfter = await readDebugTelemetry(page);
    const projectedNodesDelta = (debugAfter?.nodeCount ?? 0) - (debugBefore?.nodeCount ?? 0);
    const projectedEdgesDelta = (debugAfter?.edgeCount ?? 0) - (debugBefore?.edgeCount ?? 0);

    if ((debugAfter?.cameraDistance ?? 0) > 450) {
      await page.locator('button[title="Fit graph"]').click();
      clicks += 1;
      cameraRescues += 1;
      friction.push('Camera required Fit Graph rescue after projecting sign-in event.');
    }

    workflows.blockedConditionalAccessSignIn = {
      name: '(b) Explaining a blocked Conditional Access sign-in',
      completed: Boolean(blockingPolicyVisible && projectedNodesDelta > 0 && projectedEdgesDelta > 0),
      clickCount: clicks,
      stepCount: steps,
      durationMs: Date.now() - started,
      cameraRescues,
      friction,
      evidence: {
        blockingPolicyFound: blockingPolicyVisible,
        failureReasonFound: /blocked due to Conditional Access/i.test(failureText),
        projectedNodesDelta,
        projectedEdgesDelta,
      },
    };
  }

  // Workflow (c): Tracing path from user/device to app/profile
  {
    console.log('[ux-audit]   -> workflow (c) path trace user/device -> app/profile');
    await resetSampleWorkspace(page);
    const started = Date.now();
    const friction = [...guideFriction];
    let clicks = guideBlockedOnLoad ? 1 : 0;
    let steps = guideBlockedOnLoad ? 1 : 0;
    let cameraRescues = 0;

    const depthSelect = page.locator('select[aria-label="Relationship depth"]');
    await depthSelect.selectOption('2');
    clicks += 1;
    steps += 1;

    const detailsScrollInfo = await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar');
      const details = document.querySelector('[data-guide="details"]');
      const pathFinder = document.querySelector('[data-guide="path-finder"]');
      if (!sidebar || !details || !pathFinder) return { detailsTop: 0, pathTop: 0, sidebarHeight: 0 };
      const sRect = sidebar.getBoundingClientRect();
      return {
        detailsTop: Math.round(details.getBoundingClientRect().top - sRect.top),
        pathTop: Math.round(pathFinder.getBoundingClientRect().top - sRect.top),
        sidebarHeight: Math.round(sRect.height),
      };
    });

    if (detailsScrollInfo.detailsTop > detailsScrollInfo.sidebarHeight) {
      friction.push(`DetailsPanel ("Selection" / Expand) is buried ${detailsScrollInfo.detailsTop}px down the sidebar.`);
    }
    if (detailsScrollInfo.pathTop > detailsScrollInfo.sidebarHeight) {
      friction.push(`PathFinder ("Why does this apply?") is buried ${detailsScrollInfo.pathTop}px down the sidebar.`);
    }

    const expandBtn = page.locator('[data-guide="details"] button.secondary-action');
    await expandBtn.scrollIntoViewIfNeeded();
    if (await expandBtn.isEnabled()) {
      await expandBtn.click();
      clicks += 1;
      steps += 1;
      await page.waitForTimeout(700);
    }

    const targetSelect = page.locator('[data-guide="path-finder"] select');
    await targetSelect.scrollIntoViewIfNeeded();
    const options = await targetSelect.locator('option').evaluateAll((els) =>
      els.map((el) => ({ value: el.value, text: el.textContent?.trim() ?? '' })),
    );
    const appOption = options.find((opt) => /Macrodata Refiner|Kier Keeper|app/i.test(opt.text)) ?? options[0];

    let pathSummary = '';
    let pathStepCount = 0;
    if (appOption) {
      await targetSelect.selectOption(appOption.value);
      clicks += 1;
      steps += 1;
      await page.waitForTimeout(250);
      pathSummary = await page.locator('.path-result > p').innerText().catch(() => '');
      pathStepCount = await page.locator('.path-result ol li').count();
    } else {
      friction.push('No app/profile target candidates appeared in PathFinder after depth-2 expansion.');
    }

    const debugAfter = await readDebugTelemetry(page);
    if ((debugAfter?.cameraDistance ?? 0) > 450) {
      await page.locator('button[title="Fit graph"]').click();
      clicks += 1;
      cameraRescues += 1;
    }

    workflows.tracePathUserToApp = {
      name: '(c) Tracing path from user/device to app/profile',
      completed: Boolean(pathStepCount > 0 && pathSummary),
      clickCount: clicks,
      stepCount: steps,
      durationMs: Date.now() - started,
      cameraRescues,
      friction,
      evidence: {
        selectedTarget: appOption?.text ?? 'none',
        candidateCount: options.length,
        pathStepCount,
        pathSummary,
      },
    };
  }

  // Workflow (d): Auditing broad/stale assignments & copying evidence
  {
    console.log('[ux-audit]   -> workflow (d) broad/stale audit + copy evidence');
    await resetSampleWorkspace(page);
    const started = Date.now();
    const friction = [...guideFriction];
    let clicks = guideBlockedOnLoad ? 1 : 0;
    let steps = guideBlockedOnLoad ? 1 : 0;
    const cameraRescues = 0;

    const searchInput = page.locator('input[aria-label="Search tenant objects"]');
    await searchInput.fill('Kier Keeper');
    await searchInput.press('Enter');
    steps += 1;
    await page.waitForTimeout(300);

    await page.locator('.result-list button.result-item', { hasText: 'Kier Keeper' }).first().click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(600);

    const findingsText = await page.locator('.admin-impact-panel').innerText().catch(() => '');
    const broadFindingDetected = /All users assignment target|broad tenant audience/i.test(findingsText);
    if (!broadFindingDetected) {
      friction.push('Broad assignment target finding ("All users") did not surface automatically for Kier Keeper.');
    }
    if (!/stale/i.test(findingsText)) {
      friction.push('No dedicated stale-assignment finding surfaced (only generic unconnected-object info).');
    }

    const copyBtn = page.locator('.admin-impact-panel button:has-text("Copy Evidence")');
    await copyBtn.scrollIntoViewIfNeeded();
    await copyBtn.click();
    clicks += 1;
    steps += 1;
    await page.waitForTimeout(150);

    const copiedLabel = await page.locator('.admin-impact-panel button').innerText().catch(() => '');
    const clipboardText = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');

    workflows.auditBroadAssignmentsAndCopyEvidence = {
      name: '(d) Auditing broad/stale assignments & copying evidence',
      completed: Boolean(
        broadFindingDetected &&
        /Evidence Copied/i.test(copiedLabel) &&
        clipboardText.includes('Tenant Graph investigation:'),
      ),
      clickCount: clicks,
      stepCount: steps,
      durationMs: Date.now() - started,
      cameraRescues,
      friction,
      evidence: {
        broadFindingDetected,
        buttonConfirmedCopied: /Evidence Copied/i.test(copiedLabel),
        clipboardChars: clipboardText.length,
        clipboardFirstLine: clipboardText.split('\n')[0] ?? '',
      },
    };
  }

  return workflows;
}

async function runKeyboardAndAccessibilityOnSamplePage(page, mobileTouchAudit) {
  await resetSampleWorkspace(page);

  // Re-open sample guide to test Escape dismissal cleanly
  let escapeClosesGuide = false;
  const openGuideBtn = page.locator('button[data-guide="guide-button"]');
  if (await openGuideBtn.isVisible().catch(() => false)) {
    await openGuideBtn.click();
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    escapeClosesGuide = !(await page.locator('.sample-guide').isVisible().catch(() => false));
    if (!escapeClosesGuide) {
      await page.locator('button[aria-label="Close sample guide"]').click();
      await page.waitForTimeout(150);
    }
  }

  const tabUntil = async (predicateFn, maxTabs = 80) => {
    let tabs = 0;
    let visibleFocusCount = 0;
    for (let i = 0; i < maxTabs; i += 1) {
      await page.keyboard.press('Tab');
      tabs += 1;
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        const hasOutline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth || '0') > 0;
        const hasShadow = style.boxShadow && style.boxShadow !== 'none';
        return {
          tag: el.tagName.toLowerCase(),
          ariaLabel: el.getAttribute('aria-label') || '',
          className: typeof el.className === 'string' ? el.className : '',
          text: (el.textContent || '').trim().slice(0, 60),
          hasFocusIndicator: Boolean(hasOutline || hasShadow),
        };
      });
      if (info?.hasFocusIndicator) visibleFocusCount += 1;
      if (info && predicateFn(info)) {
        return { reached: true, tabs, info, visibleFocusRatio: round(visibleFocusCount / tabs, 2) };
      }
    }
    return { reached: false, tabs, info: null, visibleFocusRatio: round(visibleFocusCount / Math.max(1, tabs), 2) };
  };

  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  const toSearch = await tabUntil((info) => info.tag === 'input' && info.ariaLabel === 'Search tenant objects', 40);
  if (toSearch.reached) {
    await page.keyboard.type('Kier Keeper');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
  }

  const toResult = await tabUntil(
    (info) => info.className.includes('result-item') && info.text.includes('Kier Keeper'),
    60,
  );
  if (toResult.reached) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(500);
  }

  const inspectorOpenAfterKeyboardSelect = await page.locator('.relationship-inspector').isVisible().catch(() => false);

  let copyEvidenceReached = false;
  let tabsToCopyEvidence = 0;
  for (let i = 0; i < 40; i += 1) {
    await page.keyboard.press('Shift+Tab');
    tabsToCopyEvidence += 1;
    const text = await page.evaluate(() => (document.activeElement?.textContent || '').trim());
    if (text.includes('Copy Evidence')) {
      copyEvidenceReached = true;
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      break;
    }
  }

  const keyboardClipboard = copyEvidenceReached
    ? await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')
    : '';

  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  const escapeClosesInspector = !(await page.locator('.relationship-inspector').isVisible().catch(() => false));

  let axeResults = null;
  try {
    const axeModule = await import('axe-core');
    const axeSource = axeModule.default?.source ?? axeModule.source;
    if (axeSource) {
      await page.addScriptTag({ content: axeSource });
      axeResults = await page.evaluate(async () => {
        const res = await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
        });
        return {
          violationsCount: res.violations.length,
          violations: res.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
            help: v.help,
          })),
        };
      });
    }
  } catch {
    axeResults = null;
  }

  const domAudit = await page.evaluate(() => {
    const parseColor = (str) => {
      if (!str || str === 'transparent') return [0, 0, 0, 0];
      const match = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
      if (!match) return null;
      return [
        Number(match[1]),
        Number(match[2]),
        Number(match[3]),
        match[4] === undefined ? 1 : Number(match[4]),
      ];
    };

    const blendOver = (fg, bg) => {
      const a = fg[3];
      return [
        fg[0] * a + bg[0] * (1 - a),
        fg[1] * a + bg[1] * (1 - a),
        fg[2] * a + bg[2] * (1 - a),
        1,
      ];
    };

    const effectiveBg = (el) => {
      const layers = [];
      let curr = el;
      while (curr && curr.nodeType === 1) {
        const c = parseColor(getComputedStyle(curr).backgroundColor);
        if (c && c[3] > 0) layers.push(c);
        curr = curr.parentElement;
      }
      let result = [4, 7, 20, 1];
      for (let i = layers.length - 1; i >= 0; i -= 1) {
        result = blendOver(layers[i], result);
      }
      return result;
    };

    const luminance = ([r, g, b]) => {
      const channel = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };

    const contrastRatio = (c1, c2) => {
      const l1 = luminance(c1);
      const l2 = luminance(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const headings = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((el) => ({
      level: Number(el.tagName[1]),
      text: (el.textContent || '').trim().slice(0, 40),
    }));
    const hasH1 = headings.some((h) => h.level === 1);
    const headingSkips = [];
    for (let i = 1; i < headings.length; i += 1) {
      if (headings[i].level - headings[i - 1].level > 1) {
        headingSkips.push(`${headings[i - 1].level}->${headings[i].level}`);
      }
    }

    const interactive = [...document.querySelectorAll('button, a[href], input, select, textarea, summary')];
    const unlabeledControls = [];
    for (const el of interactive) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const name = (
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        el.textContent ||
        el.closest('label')?.textContent ||
        ''
      ).trim();
      if (!name) {
        unlabeledControls.push({ tag: el.tagName.toLowerCase(), className: el.className || '' });
      }
    }

    const seenIds = new Set();
    const duplicateIds = [];
    for (const el of document.querySelectorAll('[id]')) {
      if (seenIds.has(el.id)) duplicateIds.push(el.id);
      seenIds.add(el.id);
    }

    const textElements = [...document.querySelectorAll('header *, aside *, main *, nav *')];
    const contrastFailures = [];
    let contrastChecked = 0;

    for (const el of textElements) {
      const hasDirectText = [...el.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent && node.textContent.trim().length > 0,
      );
      if (!hasDirectText) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || parseFloat(style.opacity) < 0.05) continue;

      const fgRaw = parseColor(style.color);
      if (!fgRaw) continue;
      const bg = effectiveBg(el);
      const fg = blendOver([fgRaw[0], fgRaw[1], fgRaw[2], fgRaw[3] * parseFloat(style.opacity || '1')], bg);
      const ratio = contrastRatio(fg, bg);
      const fontSize = parseFloat(style.fontSize || '14');
      const fontWeight = parseInt(style.fontWeight || '400', 10);
      const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
      const threshold = isLarge ? 3.0 : 4.5;
      contrastChecked += 1;

      if (ratio < threshold) {
        contrastFailures.push({
          selector: `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`,
          text: (el.textContent || '').trim().slice(0, 42),
          ratio: Math.round(ratio * 100) / 100,
          threshold,
          fontSize: Math.round(fontSize * 10) / 10,
          color: style.color,
        });
      }
    }

    contrastFailures.sort((a, b) => a.ratio - b.ratio);

    return {
      landmarks: {
        header: document.querySelectorAll('header').length,
        main: document.querySelectorAll('main').length,
        nav: document.querySelectorAll('nav').length,
        aside: document.querySelectorAll('aside').length,
      },
      hasH1,
      headingCount: headings.length,
      headingSkips,
      unlabeledControlCount: unlabeledControls.length,
      unlabeledControls: unlabeledControls.slice(0, 10),
      duplicateIdCount: duplicateIds.length,
      contrastChecked,
      contrastFailureCount: contrastFailures.length,
      worstContrastRatio: contrastFailures[0]?.ratio ?? null,
      contrastFailureSamples: contrastFailures.slice(0, 12),
    };
  });

  return {
    keyboardNavigation: {
      escapeClosesGuide,
      escapeClosesInspector,
      searchReached: toSearch.reached,
      tabStopsToSearch: toSearch.tabs,
      resultReached: toResult.reached,
      tabStopsSearchToResult: toResult.tabs,
      inspectorOpenAfterKeyboardSelect,
      copyEvidenceReached,
      shiftTabsToCopyEvidence: tabsToCopyEvidence,
      keyboardClipboardVerified: keyboardClipboard.includes('Tenant Graph investigation:'),
      focusVisibilityRatio: round((toSearch.visibleFocusRatio + toResult.visibleFocusRatio) / 2, 2),
      completed: Boolean(
        toSearch.reached &&
        toResult.reached &&
        inspectorOpenAfterKeyboardSelect &&
        copyEvidenceReached &&
        keyboardClipboard.includes('Tenant Graph investigation:'),
      ),
    },
    axeResults,
    domAndContrast: domAudit,
    mobileTouchTargets: mobileTouchAudit,
  };
}

async function measureMobileTouchTargets(page) {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, a[href], select, input, summary')];
    let checked = 0;
    let undersized = 0;
    const samples = [];
    for (const el of controls) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      checked += 1;
      if (rect.width < 44 || rect.height < 44) {
        undersized += 1;
        if (samples.length < 10) {
          samples.push({
            tag: el.tagName.toLowerCase(),
            text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 35),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          });
        }
      }
    }
    return { checked, undersizedCount: undersized, samples };
  });
}

function buildMarkdownSummary(report) {
  const lines = [
    '# TenantGraph UX & Performance Audit Report',
    '',
    `- URL: \`${report.meta.url}\``,
    `- Timestamp: \`${report.meta.timestamp}\``,
    `- WebGL Renderer: \`${report.performance.sample.webglRenderer}\``,
    '',
    '## 1. Canvas Viewport Share & Telemetry',
    '',
    '| Mode | Viewport | Canvas Share (%) | Canvas Size | Nodes | Edges | Visible Labels | Faded Labels | Label Overlaps | Draw Calls | Cold Load (ms) | Guide Blocked |',
    '| --- | --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];

  for (const row of report.viewports) {
    lines.push(
      `| ${row.mode} | ${row.viewport} | ${row.layout.canvasViewportSharePct}% | ${row.layout.canvasRect?.width ?? 0}x${row.layout.canvasRect?.height ?? 0} | ${row.debug?.nodeCount ?? 0} | ${row.debug?.edgeCount ?? 0} | ${row.debug?.visibleLabelCount ?? 0} | ${row.debug?.fadedLabelCount ?? 0} | ${row.debug?.nonFadedLabelOverlaps ?? 0} | ${row.debug?.renderCalls ?? 0} | ${row.loadTimeMs} | ${row.guideBlockedOnLoad ? 'Yes' : 'No'} |`,
    );
  }

  lines.push(
    '',
    '## 2. WebGL Performance (Pan / Zoom / Hover @ 1440x900)',
    '',
    '| Dataset | Nodes | Edges | rAF p50 (ms) | rAF p95 (ms) | rAF max (ms) | Avg FPS | Dropped (>33ms) | Draw Calls (med / max) | Triangles | Geometries | Textures |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |',
  );

  for (const perf of [report.performance.sample, report.performance.stress]) {
    lines.push(
      `| ${perf.mode} | ${perf.nodeCount} | ${perf.edgeCount} | ${perf.frameTimeMs.p50} | ${perf.frameTimeMs.p95} | ${perf.frameTimeMs.max} | ${perf.avgFps} | ${perf.droppedFramesOver33ms}/${perf.sampleFrames} | ${perf.drawCalls.median} / ${perf.drawCalls.max} | ${perf.triangles} | ${perf.geometries} | ${perf.textures} |`,
    );
  }

  lines.push(
    '',
    '## 3. Core Admin Workflows (`/?sampleTenant=1` @ 1440x900)',
    '',
    '| Workflow | Completed | Clicks | Steps | Camera Rescues | Key Friction |',
    '| --- | --- | ---: | ---: | ---: | --- |',
  );

  for (const wf of Object.values(report.workflows)) {
    lines.push(
      `| ${wf.name} | ${wf.completed ? 'Pass' : 'Fail'} | ${wf.clickCount} | ${wf.stepCount} | ${wf.cameraRescues} | ${wf.friction.join('; ') || 'None'} |`,
    );
  }

  const kb = report.accessibility.keyboardNavigation;
  const dom = report.accessibility.domAndContrast;
  const touch = report.accessibility.mobileTouchTargets;

  lines.push(
    '',
    '## 4. Keyboard & Accessibility Audit',
    '',
    `- Keyboard flow (search -> select -> inspect -> copy evidence): **${kb.completed ? 'Pass' : 'Fail'}** (Tab to search: ${kb.tabStopsToSearch}, Search->Result: ${kb.tabStopsSearchToResult}, Shift+Tab->Copy Evidence: ${kb.shiftTabsToCopyEvidence}, Escape closes guide: ${kb.escapeClosesGuide ? 'Yes' : 'No'}, Escape closes inspector: ${kb.escapeClosesInspector ? 'Yes' : 'No'})`,
    `- Landmarks: header=${dom.landmarks.header}, main=${dom.landmarks.main}, nav=${dom.landmarks.nav}, aside=${dom.landmarks.aside} | Has \`<h1>\`: ${dom.hasH1 ? 'Yes' : 'No'} | Unlabeled controls: ${dom.unlabeledControlCount} | Duplicate IDs: ${dom.duplicateIdCount}`,
    `- WCAG AA Contrast: **${dom.contrastFailureCount} failures** out of ${dom.contrastChecked} checked text nodes (worst ratio: ${dom.worstContrastRatio ?? 'n/a'}:1)`,
    `- Mobile Touch Targets (390x844): **${touch.undersizedCount} / ${touch.checked}** interactive controls under 44x44px`,
    '',
  );

  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await fs.mkdir(args.out, { recursive: true });

  const browser = await launchBrowser(args);
  const viewports = [];

  try {
    console.log(`[ux-audit] Target URL: ${args.url}`);
    console.log(`[ux-audit] Output dir: ${args.out}`);

    // --- SESSION 1: Sample Tenant ---
    console.log('[ux-audit] 1/2 Loading sampleTenant=1 session...');
    const sampleCtx = await createContext(browser, VIEWPORTS[0]);
    const samplePage = await sampleCtx.newPage();
    const sampleErrors = [];
    samplePage.on('pageerror', (err) => sampleErrors.push(err.message));

    const sampleUrl = `${args.url}/?sampleTenant=1`;
    await samplePage.goto(sampleUrl, { waitUntil: 'domcontentloaded' });
    const sampleReady = await waitForGraphReady(samplePage, { dismissGuide: true, loadAllObjects: false });
    console.log(`[ux-audit]   -> sampleTenant loaded in ${sampleReady.loadTimeMs}ms`);

    // Capture all 3 clean baseline viewport screenshots BEFORE interactive profiling
    console.log('[ux-audit]   -> capturing sample @ 1440x900');
    viewports.push(
      await captureViewportSnapshot(samplePage, {
        mode: 'sample',
        url: sampleUrl,
        vp: VIEWPORTS[0],
        outDir: args.out,
        readyMeta: sampleReady,
        consoleErrors: sampleErrors,
      }),
    );

    console.log('[ux-audit]   -> capturing sample @ 1280x720');
    viewports.push(
      await captureViewportSnapshot(samplePage, {
        mode: 'sample',
        url: sampleUrl,
        vp: VIEWPORTS[1],
        outDir: args.out,
        readyMeta: sampleReady,
        consoleErrors: sampleErrors,
      }),
    );

    console.log('[ux-audit]   -> capturing sample @ 390x844 + touch targets');
    viewports.push(
      await captureViewportSnapshot(samplePage, {
        mode: 'sample',
        url: sampleUrl,
        vp: VIEWPORTS[2],
        outDir: args.out,
        readyMeta: sampleReady,
        consoleErrors: sampleErrors,
      }),
    );
    const mobileTouchAudit = await measureMobileTouchTargets(samplePage);

    // Back to 1440x900 for WebGL perf + 4 Core Admin Workflows + Keyboard/A11y audit
    await samplePage.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await samplePage.waitForTimeout(550);

    console.log('[ux-audit]   -> profiling WebGL on sample @ 1440x900');
    const samplePerf = await profileLoadedWebGL(samplePage, 'sample');

    console.log('[ux-audit]   -> running 4 core admin workflows...');
    const workflows = await runCoreAdminWorkflowsOnSamplePage(samplePage, sampleReady.guidePresent);

    console.log('[ux-audit]   -> running keyboard & accessibility/contrast audit...');
    const accessibility = await runKeyboardAndAccessibilityOnSamplePage(samplePage, mobileTouchAudit);

    await sampleCtx.close();

    // --- SESSION 2: Stress Tenant ---
    console.log('[ux-audit] 2/2 Loading stressTenant=1 session...');
    const stressCtx = await createContext(browser, VIEWPORTS[0]);
    const stressPage = await stressCtx.newPage();
    const stressErrors = [];
    stressPage.on('pageerror', (err) => stressErrors.push(err.message));

    const stressUrl = `${args.url}/?stressTenant=1`;
    await stressPage.goto(stressUrl, { waitUntil: 'domcontentloaded' });
    const stressReady = await waitForGraphReady(stressPage, { dismissGuide: true, loadAllObjects: true });
    console.log(`[ux-audit]   -> stressTenant loaded in ${stressReady.loadTimeMs}ms (loadMoreClicks=${stressReady.loadMoreClicks})`);

    // Capture all 3 clean stress viewport screenshots BEFORE interactive profiling
    console.log('[ux-audit]   -> capturing stress @ 1440x900');
    viewports.push(
      await captureViewportSnapshot(stressPage, {
        mode: 'stress',
        url: stressUrl,
        vp: VIEWPORTS[0],
        outDir: args.out,
        readyMeta: stressReady,
        consoleErrors: stressErrors,
      }),
    );

    console.log('[ux-audit]   -> capturing stress @ 1280x720');
    viewports.push(
      await captureViewportSnapshot(stressPage, {
        mode: 'stress',
        url: stressUrl,
        vp: VIEWPORTS[1],
        outDir: args.out,
        readyMeta: stressReady,
        consoleErrors: stressErrors,
      }),
    );

    console.log('[ux-audit]   -> capturing stress @ 390x844');
    viewports.push(
      await captureViewportSnapshot(stressPage, {
        mode: 'stress',
        url: stressUrl,
        vp: VIEWPORTS[2],
        outDir: args.out,
        readyMeta: stressReady,
        consoleErrors: stressErrors,
      }),
    );

    // Back to 1440x900 for WebGL perf + exclusion probe
    await stressPage.setViewportSize({ width: VIEWPORTS[0].width, height: VIEWPORTS[0].height });
    await stressPage.waitForTimeout(550);

    console.log('[ux-audit]   -> profiling WebGL on stress @ 1440x900');
    const stressPerf = await profileLoadedWebGL(stressPage, 'stress');

    // Probe exclusion semantics on stressTenant (Compliance 01 has All devices + Exclusion - Break Glass Accounts)
    console.log('[ux-audit]   -> probing exclusion semantics on stressTenant');
    const stressSearch = stressPage.locator('input[aria-label="Search tenant objects"]');
    await stressSearch.fill('Compliance 01');
    await stressSearch.press('Enter');
    await stressPage.waitForTimeout(300);
    await stressPage.locator('.result-list button.result-item', { hasText: 'Compliance 01' }).first().click();
    await stressPage.waitForTimeout(600);
    const stressInspectorText = await stressPage.locator('.relationship-inspector').innerText().catch(() => '');
    const stressDistinguishesExclusion = /excluded|exclusion target|exclude group/i.test(stressInspectorText);
    workflows.blastRadiusWithExclusions.exclusionSemanticsSupported = stressDistinguishesExclusion;
    if (!stressDistinguishesExclusion) {
      workflows.blastRadiusWithExclusions.friction.push(
        'On stressTenant (which includes exclusionGroupAssignmentTarget), baseline UI renders exclusions identically to inclusions ("Target" / "required") with no exclusion semantics.',
      );
    }

    await stressCtx.close();

    const report = {
      meta: {
        url: args.url,
        outDir: args.out,
        timestamp: new Date().toISOString(),
      },
      viewports,
      workflows,
      performance: {
        sample: samplePerf,
        stress: stressPerf,
      },
      accessibility,
    };

    const jsonPath = path.join(args.out, 'audit-report.json');
    const mdPath = path.join(args.out, 'audit-summary.md');
    const summaryMd = buildMarkdownSummary(report);

    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));
    await fs.writeFile(mdPath, summaryMd);

    console.log('\n' + summaryMd);
    console.log(`[ux-audit] Wrote ${jsonPath}`);
    console.log(`[ux-audit] Wrote ${mdPath}`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error('[ux-audit] Failed:', error);
  process.exitCode = 1;
});
