/**
 * ┌──────────────────────────────────────────────────────────────────────────────────────┐
 * │                                                                                      │
 * │         ██╗     ██╗██████╗  █████╗                                                   │
 * │         ██║     ██║██╔══██╗██╔══██╗                                                  │
 * │         ██║     ██║██████╔╝███████║                                                  │
 * │         ██║     ██║██╔══██╗██╔══██║                                                  │
 * │         ███████╗██║██║  ██║██║  ██║                                                  │
 * │         ╚══════╝╚═╝╚═╝  ╚═╝╚═╝  ╚═╝                                                  │
 * │                                                                                      │
 * ├─────────────────┬────────────────────────────────────────────────────────────────────
 * │ Copyright       │ (c) Gurpinder Gill
 * │ License         │ MIT
 * │ Package Name    │ lira-prototype
 * │ Module Name     │ lira/common/ui/gpu_canvas/desktop_ui/desktop_window_scene
 * │ Filename        │ desktop_window_scene.ts
 * │ File Version    │ 0.1.0
 * │ Created Date    │ 2026-11-24
 * │ Modified Date   │ 2026-11-24
 * ├─────────────────┼────────────────────────────────────────────────────────────────────
 * │ Description     │ The library's own entry point: composes layout.ts/panel_pipeline.ts/
 * │                 │ backdrop.ts/icons.ts/text_pipeline.ts/font_atlas.ts into one real,
 * │                 │ interactive "modern OS window" scene, drawn entirely through WebGPU --
 * │                 │ overlapping windows on a desktop, each movable by its title bar
 * │                 │ and resizable from any edge or corner, raised and focused on press.
 * ├─────────────────┼────────────────────────────────────────────────────────────────────
 * │ Change Log      │ [CHANGELOG.md](./CHANGELOG.md)
 * │ Issues Log      │ [ISSUES.md](./ISSUES.md)
 * └─────────────────┴────────────────────────────────────────────────────────────────────┘
 *
 * @module lira/common/ui/gpu_canvas/desktop_ui/desktop_window_scene
 * @file desktop_window_scene.ts
 * @author Gurpinder Gill
 * @license MIT
 */
import { backdropResolution, createBackdropPipelines, createBackdropResources, createBackdropTextures, destroyBackdropResources, destroyBackdropTextures, drawBackdrop, writeBackdropUniforms } from "./backdrop";
import { bakeFontAtlas, type FontAtlas } from "./font_atlas";
import { CONTROL_DOT_ICONS, createLinePipeline, createLineResource, destroyLineResource, drawLine, instantiateIconCircles, instantiateIconLines, TOOLBAR_ICONS, writeLineUniforms, type LineInstance, type LineResource } from "./icons";
import {
  clampWindowPosition,
  clampWindowSize,
  computeDesktopWindowLayout,
  DEFAULT_DESKTOP_WINDOW_LAYOUT_CONFIG,
  hitTestRects,
  rectCenter,
  rectContainsPoint,
  RESIZE_CURSORS,
  resizeEdgeAt,
  resizeWindowRect,
  type ControlDotId,
  type DesktopWindowLayout,
  type Rect,
  type ResizeEdge,
  type WindowPosition,
  type WindowSize,
} from "./layout";
import {
  createPanelPipeline,
  createPanelQuadMesh,
  createPanelResource,
  destroyPanelQuadMesh,
  destroyPanelResource,
  drawPanel,
  PANEL_MODE_GLASS,
  PANEL_MODE_SHADOW,
  PANEL_MODE_SOLID,
  rebindPanelResource,
  writePanelUniforms,
  type PanelInstance,
  type PanelResource,
  type Rgba,
} from "./panel_pipeline";
import { createTextPipelineBundle, createTextResource, destroyTextPipelineBundle, destroyTextResource, drawText, writeTextQuads, type TextResource } from "./text_pipeline";
import type { GpuCanvasContextLike, GpuDeviceLike } from "../webgpu_types";

const CONTENT_MESSAGE = "A reusable, WebGPU-drawn window chrome -- panel_pipeline.ts, backdrop.ts, icons.ts and text_pipeline.ts, composed here.";

/** One window this scene shows. `initial` is its starting frame as
 * fractions of the canvas (0..1), resolved against the real canvas size
 * on the first frame and then kept in pixels, so a later canvas resize
 * doesn't rescale it. A window without `initial` starts centred and
 * sized from the canvas (`computeDesktopWindowLayout()`'s own margin
 * default), and keeps following the canvas size until it's resized. */
export interface DesktopWindowSpec {
  readonly title: string;
  readonly message: string;
  readonly initial?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
}

/** The scene `gpu_canvas_view.ts` shows: two overlapping windows, so
 * stacking, focus, moving and resizing can all be tried against each
 * other. */
export const DEFAULT_DESKTOP_WINDOWS: readonly DesktopWindowSpec[] = [
  { title: "LIRA Desktop", message: CONTENT_MESSAGE, initial: { x: 0.05, y: 0.06, width: 0.56, height: 0.6 } },
  { title: "LIRA Desktop 2", message: "Drag an edge or corner to resize; drag the title bar to move.", initial: { x: 0.38, y: 0.32, width: 0.56, height: 0.6 } },
];

const CONTROL_DOT_COLORS: Record<ControlDotId, Rgba> = {
  close: [0.92, 0.32, 0.31, 1],
  minimize: [0.96, 0.75, 0.18, 1],
  maximize: [0.2, 0.76, 0.34, 1],
};

// Per window, at most: shadow, glass frame, 3 control dots, 4 toolbar
// buttons, their icon circles -- and one reopen pill while closed.
const PANELS_PER_WINDOW = 16;
const LINES_PER_WINDOW = 16;
const TOOLBAR_IDS = new Set(["back", "search", "settings", "info"]);

/** Everything one window's own real state tracks. `position`/`size` are
 * `undefined` only before the first frame places it (or, for `size`, for
 * as long as a window without an `initial` frame hasn't been resized and
 * so still follows the canvas); every frame writes the resolved, clamped
 * values back, so the next frame starts from exactly where this one
 * ended up. `layout` is the last frame's own resolved layout -- the
 * frame pointer events hit-test against, since they can arrive between
 * frames. */
interface WindowState {
  readonly id: number;
  readonly spec: DesktopWindowSpec;
  closed: boolean;
  minimized: boolean;
  maximized: boolean;
  position: WindowPosition | undefined;
  size: WindowSize | undefined;
  layout: DesktopWindowLayout | undefined;
  readonly titleText: TextResource;
  readonly messageText: TextResource;
  readonly statusText: TextResource;
  readonly reopenText: TextResource;
}

/** A move or resize in progress, from the `handlePointerDown()` that
 * started it to the `handlePointerUp()`/`handlePointerLeave()` that ends
 * it -- `start` is the window's own frame when it began, so every move
 * is applied from there, not accumulated. */
interface Drag {
  readonly window: WindowState;
  readonly edge: ResizeEdge | undefined;
  readonly startX: number;
  readonly startY: number;
  readonly start: Rect;
}

export interface DesktopWindowScene {
  renderFrame(nowMs: number): void;
  /** `px`/`py` are real canvas pixel coordinates -- `gpu_canvas_view.ts`'s
   * own pointer listener is the "minimal vanilla JS" this feature's own
   * specification calls for (capturing *input*, not drawing anything);
   * every visible response to it -- hover highlight, press feedback,
   * focus and stacking, or a window moving or resizing while dragged --
   * is still a WebGPU draw this state change merely feeds into on the
   * *next* `renderFrame()` call, never a DOM/CSS effect of its own. */
  handlePointerMove(px: number, py: number): void;
  handlePointerDown(px: number, py: number): void;
  handlePointerUp(px: number, py: number): void;
  handlePointerLeave(): void;
  /** The CSS cursor for where the pointer last was (or for the drag in
   * progress): a resize cursor over a window's edge or corner,
   * `default` everywhere else -- the one thing the view applies to the
   * DOM, since a cursor can't be drawn by the GPU. */
  readonly cursor: string;
  destroy(): void;
}

/** `createAtlas`'s own real default (`() => bakeFontAtlas()`) bakes a
 * real font atlas via an ordinary 2D canvas -- `font_atlas.ts`'s own
 * docstring on why jsdom (this project's own test environment) can
 * never do that (no real `<canvas>` 2D rasteriser at all). The same
 * injection-point shape `gpu_canvas_view.ts`'s own `createCamera`/
 * `createOrientationSensor` parameters already use, for the same
 * reason: a test exercising this scene's own composition/interaction
 * logic supplies a small, hand-built `FontAtlas` instead.
 *
 * `windows` are this scene's own windows, back to front to begin with:
 * the last is in front and focused. Pressing a window raises and
 * focuses it; pressing the empty desktop unfocuses every window. Each
 * window has its own close/minimize/maximize state; a closed window
 * leaves a "Reopen" pill in a row across the middle of the desktop,
 * drawn above every window. A window's title bar moves it (not while
 * maximized), and any of its four edges or four corners resizes it
 * (not while minimized or maximized), never below
 * `MIN_WINDOW_WIDTH`/`MIN_WINDOW_HEIGHT` and never larger than the
 * canvas. Each window's panels, icon lines and text are drawn together,
 * one window after another, so a window in front fully covers the one
 * behind it -- drawing every window's panels first and every window's
 * text last would let text from the back window show through the
 * front one. */
export function createDesktopWindowScene(
  device: GpuDeviceLike,
  context: GpuCanvasContextLike,
  format: string,
  canvas: HTMLCanvasElement,
  createAtlas: () => FontAtlas = () => bakeFontAtlas(),
  windows: readonly DesktopWindowSpec[] = DEFAULT_DESKTOP_WINDOWS,
): DesktopWindowScene {
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const panelPipeline = createPanelPipeline(device, format);
  const quadMesh = createPanelQuadMesh(device);
  const linePipeline = createLinePipeline(device, format);
  const backdropPipelines = createBackdropPipelines(device, format);
  const atlas: FontAtlas = createAtlas();
  const textBundle = createTextPipelineBundle(device, format, atlas);

  let backdropTextures = createBackdropTextures(device, format, Math.max(1, canvas.width), Math.max(1, canvas.height));
  let backdropResources = createBackdropResources(device, backdropPipelines, backdropTextures, sampler);

  const panelPool: PanelResource[] = Array.from({ length: PANELS_PER_WINDOW * windows.length }, () => createPanelResource(device, panelPipeline, sampler, backdropTextures.finalView));
  const linePool: LineResource[] = Array.from({ length: LINES_PER_WINDOW * windows.length }, () => createLineResource(device, linePipeline));

  /** Back to front: the last entry is drawn on top and hit-tested first. */
  const stack: WindowState[] = windows.map((spec, index) => ({
    id: index + 1,
    spec,
    closed: false,
    minimized: false,
    maximized: false,
    position: undefined,
    size: undefined,
    layout: undefined,
    titleText: createTextResource(device, textBundle),
    messageText: createTextResource(device, textBundle),
    statusText: createTextResource(device, textBundle),
    reopenText: createTextResource(device, textBundle),
  }));
  const allWindows = [...stack];

  // Seeded from the real textures just created above, not a sentinel
  // like -1 -- resizeBackdropIfNeeded()'s own job is to notice a
  // *later* resize, not to immediately treat the very first
  // renderFrame() call as one and redundantly recreate what setup
  // already built correctly against this same real canvas size.
  let backdropWidth = backdropTextures.width;
  let backdropHeight = backdropTextures.height;
  /** The last frame's own hit targets, front to back -- reopen pills
   * first (they're drawn over every window), then each window's own
   * controls followed by its whole frame, so a press anywhere on a front
   * window never reaches a control of a window behind it. Ids are
   * `${windowId}:${control}`; `frame` is a window's own catch-all. */
  let hitTargets: readonly { readonly id: string; readonly rect: Rect }[] = [];
  let focusedId: number | undefined = stack.at(-1)?.id;
  let hoveredId: string | undefined;
  let pressedId: string | undefined;
  let hoveredEdge: ResizeEdge | undefined;
  let drag: Drag | undefined;

  function resizeBackdropIfNeeded(width: number, height: number): void {
    const { width: targetWidth, height: targetHeight } = backdropResolution(width, height);
    if (targetWidth === backdropWidth && targetHeight === backdropHeight) return;
    destroyBackdropResources(backdropResources);
    destroyBackdropTextures(backdropTextures);
    backdropTextures = createBackdropTextures(device, format, width, height);
    backdropResources = createBackdropResources(device, backdropPipelines, backdropTextures, sampler);
    // Every pooled panel's own bindGroup referenced the *old* backdrop
    // texture's view -- panel_pipeline.ts's own rebindPanelResource()
    // docstring on why that's now a dangling reference that has to be
    // replaced, not left stale.
    for (const panel of panelPool) rebindPanelResource(device, panelPipeline, panel, sampler, backdropTextures.finalView);
    backdropWidth = targetWidth;
    backdropHeight = targetHeight;
  }

  /** `windowState`'s own layout for this frame, its stored position and
   * size resolved against the real canvas: a maximized window fills the
   * desktop (its stored frame untouched, so un-maximizing restores it);
   * otherwise the stored frame -- or, before the first frame, `initial`
   * or the centred canvas-sized default -- clamped back into reach and
   * written back. */
  function resolveLayout(windowState: WindowState, width: number, height: number): DesktopWindowLayout {
    if (windowState.maximized) return computeDesktopWindowLayout(width, height, { ...DEFAULT_DESKTOP_WINDOW_LAYOUT_CONFIG, margin: 0 });
    const initial = windowState.spec.initial;
    if (!windowState.size && initial) windowState.size = { width: initial.width * width, height: initial.height * height };
    if (!windowState.position && initial) windowState.position = [initial.x * width, initial.y * height];
    const size = windowState.size ? clampWindowSize(windowState.size, width, height) : undefined;
    const sized = computeDesktopWindowLayout(width, height, DEFAULT_DESKTOP_WINDOW_LAYOUT_CONFIG, undefined, size);
    const position = clampWindowPosition(windowState.position ?? [sized.window.x, sized.window.y], sized.window.width, width, height);
    if (windowState.size) windowState.size = size;
    windowState.position = position;
    return computeDesktopWindowLayout(width, height, DEFAULT_DESKTOP_WINDOW_LAYOUT_CONFIG, position, size);
  }

  /** The window rect a window currently occupies on screen -- just its
   * title bar while minimized. */
  function visibleRect(windowState: WindowState): Rect | undefined {
    if (windowState.closed || !windowState.layout) return undefined;
    return windowState.minimized ? windowState.layout.titleBar : windowState.layout.window;
  }

  function statusMessage(windowState: WindowState): string {
    if (windowState.minimized) return "Minimized";
    const [hoverWindow, hoverControl] = hoveredId?.split(":") ?? [];
    const hovering = hoverWindow === String(windowState.id) && hoverControl !== undefined && TOOLBAR_IDS.has(hoverControl);
    if (hovering) return `Hovering: ${hoverControl}`;
    if (windowState.maximized) return "Maximized";
    if (drag?.window === windowState) return drag.edge ? "Resizing" : "Moving";
    return "Ready";
  }

  function reopenLabel(windowState: WindowState): string {
    return windows.length === 1 ? "Reopen Window" : `Reopen ${windowState.spec.title}`;
  }

  /** The reopen pills for every closed window, one row centred on the
   * desktop (a single pill sits exactly in the middle). */
  function reopenPills(width: number, height: number): { window: WindowState; rect: Rect }[] {
    const closed = allWindows.filter((windowState) => windowState.closed);
    const widths = closed.map((windowState) => Math.max(140, reopenLabel(windowState).length * 8 + 32));
    const gap = 12;
    const total = widths.reduce((sum, pillWidth) => sum + pillWidth, 0) + gap * Math.max(0, closed.length - 1);
    let x = width / 2 - total / 2;
    return closed.map((windowState, index) => {
      const rect: Rect = { x, y: height / 2 - 20, width: widths[index], height: 40 };
      x += widths[index] + gap;
      return { window: windowState, rect };
    });
  }

  interface DrawGroup {
    panels: PanelInstance[];
    lines: LineInstance[];
    texts: TextResource[];
  }

  function composeWindow(windowState: WindowState, width: number, height: number, targets: { id: string; rect: Rect }[]): DrawGroup {
    const group: DrawGroup = { panels: [], lines: [], texts: [] };
    const layout = resolveLayout(windowState, width, height);
    windowState.layout = layout;
    if (windowState.closed) return group;
    const config = DEFAULT_DESKTOP_WINDOW_LAYOUT_CONFIG;
    const cornerRadius = config.cornerRadius;
    const focused = focusedId === windowState.id;
    const rect = windowState.minimized ? layout.titleBar : layout.window;
    const key = (control: string) => `${windowState.id}:${control}`;
    const windowTargets: { id: string; rect: Rect }[] = [];

    // A soft, SDF-based drop shadow beneath the whole frame
    // (panel_pipeline.ts's own PANEL_MODE_SHADOW) -- offset down and
    // slightly larger than the frame itself.
    group.panels.push({
      rect: { x: rect.x - 6, y: rect.y + 10, width: rect.width + 12, height: rect.height + 12 },
      cornerRadius: cornerRadius + 6,
      mode: PANEL_MODE_SHADOW,
      borderWidth: 0,
      shadowSoftness: 26,
      fillColor: [0, 0, 0, focused ? 0.4 : 0.28],
      borderColor: [0, 0, 0, 0],
      glassTint: [0, 0, 0, 0],
    });
    // One translucent frosted pane behind the *whole* frame, not one per
    // band -- a real window's own title bar blends seamlessly into its
    // body. Its border is the frame's own single hairline outline.
    group.panels.push({
      rect,
      cornerRadius,
      mode: PANEL_MODE_GLASS,
      borderWidth: 1.5,
      shadowSoftness: 0,
      fillColor: [0, 0, 0, 0],
      borderColor: [1, 1, 1, 0.22 * (focused ? 1 : 0.55)],
      glassTint: [0.08, 0.09, 0.14, focused ? 0.3 : 0.44],
    });

    for (const { id, rect: dotRect } of layout.controlDots) {
      windowTargets.push({ id: key(id), rect: dotRect });
      group.panels.push({
        rect: dotRect,
        cornerRadius: dotRect.width / 2,
        mode: PANEL_MODE_SOLID,
        borderWidth: 0,
        shadowSoftness: 0,
        fillColor: focused ? CONTROL_DOT_COLORS[id] : [0.55, 0.57, 0.62, 1],
        borderColor: [0, 0, 0, 0],
        glassTint: [0, 0, 0, 0],
      });
      if (hoveredId === key(id)) {
        const [cx, cy] = rectCenter(dotRect);
        group.lines.push(...instantiateIconLines(CONTROL_DOT_ICONS[id], cx, cy, dotRect.width * 0.62, 1.3, [0, 0, 0, 0.55]));
      }
    }

    const lastDot = layout.controlDots[layout.controlDots.length - 1].rect;
    writeTextQuads(device, windowState.titleText, atlas, windowState.spec.title, lastDot.x + lastDot.width + 18, layout.titleBar.y + (layout.titleBar.height - 14) / 2, 14, [1, 1, 1, focused ? 0.95 : 0.6], width, height);
    group.texts.push(windowState.titleText);

    if (!windowState.minimized) {
      group.lines.push({ from: [layout.toolbar.x, layout.toolbar.y], to: [layout.toolbar.x + layout.toolbar.width, layout.toolbar.y], thickness: 1, color: [1, 1, 1, 0.12] });
      group.lines.push({ from: [layout.statusBar.x, layout.statusBar.y], to: [layout.statusBar.x + layout.statusBar.width, layout.statusBar.y], thickness: 1, color: [1, 1, 1, 0.12] });

      for (const { id, rect: buttonRect } of layout.toolbarButtons) {
        windowTargets.push({ id: key(id), rect: buttonRect });
        const hovered = hoveredId === key(id);
        const pressed = pressedId === key(id);
        group.panels.push({
          rect: buttonRect,
          cornerRadius: 8,
          mode: PANEL_MODE_SOLID,
          borderWidth: 0,
          shadowSoftness: 0,
          fillColor: [1, 1, 1, pressed ? 0.28 : hovered ? 0.16 : 0],
          borderColor: [0, 0, 0, 0],
          glassTint: [0, 0, 0, 0],
        });
        const iconColor: Rgba = [0.92, 0.93, 0.96, focused ? 0.92 : 0.55];
        const [cx, cy] = rectCenter(buttonRect);
        group.lines.push(...instantiateIconLines(TOOLBAR_ICONS[id], cx, cy, buttonRect.width * 0.78, 1.6, iconColor));
        group.panels.push(...instantiateIconCircles(TOOLBAR_ICONS[id], cx, cy, buttonRect.width * 0.78, 1.6, iconColor));
      }

      writeTextQuads(device, windowState.messageText, atlas, windowState.spec.message, layout.content.x + config.contentPadding, layout.content.y + config.contentPadding, 13, [0.88, 0.89, 0.93, focused ? 0.85 : 0.5], width, height);
      writeTextQuads(device, windowState.statusText, atlas, statusMessage(windowState), layout.statusBar.x + config.contentPadding, layout.statusBar.y + (layout.statusBar.height - 11) / 2, 11, [0.8, 0.82, 0.88, 0.8], width, height);
      group.texts.push(windowState.messageText, windowState.statusText);
    }

    windowTargets.push({ id: key("frame"), rect });
    // This window is in front of every window composed before it, so its
    // own targets go ahead of theirs.
    targets.unshift(...windowTargets);
    return group;
  }

  function composePills(width: number, height: number, targets: { id: string; rect: Rect }[]): DrawGroup {
    const group: DrawGroup = { panels: [], lines: [], texts: [] };
    const pillTargets: { id: string; rect: Rect }[] = [];
    for (const { window: windowState, rect } of reopenPills(width, height)) {
      const id = `${windowState.id}:reopen`;
      pillTargets.push({ id, rect });
      const hot = hoveredId === id || pressedId === id;
      group.panels.push({
        rect,
        cornerRadius: 20,
        mode: PANEL_MODE_GLASS,
        borderWidth: 1.5,
        shadowSoftness: 0,
        fillColor: [0, 0, 0, 0],
        borderColor: [1, 1, 1, 0.3],
        glassTint: [0.1, 0.11, 0.16, pressedId === id ? 0.55 : hot ? 0.46 : 0.34],
      });
      writeTextQuads(device, windowState.reopenText, atlas, reopenLabel(windowState), rect.x + 20, rect.y + 13, 14, [1, 1, 1, 0.92], width, height);
      group.texts.push(windowState.reopenText);
    }
    targets.unshift(...pillTargets);
    return group;
  }

  function renderFrame(nowMs: number): void {
    const width = Math.max(1, canvas.width);
    const height = Math.max(1, canvas.height);
    resizeBackdropIfNeeded(width, height);
    writeBackdropUniforms(device, backdropResources, backdropTextures, nowMs / 1000);

    const targets: { id: string; rect: Rect }[] = [];
    const groups = stack.map((windowState) => composeWindow(windowState, width, height, targets));
    groups.push(composePills(width, height, targets));
    hitTargets = targets;

    const panelCount = groups.reduce((sum, group) => sum + group.panels.length, 0);
    const lineCount = groups.reduce((sum, group) => sum + group.lines.length, 0);
    if (panelCount > panelPool.length || lineCount > linePool.length) {
      throw new Error(`Desktop window scene produced more instances (${panelCount} panels, ${lineCount} lines) than its own pool size (${panelPool.length}/${linePool.length}) -- grow PANELS_PER_WINDOW/LINES_PER_WINDOW.`);
    }
    // One writePanelUniforms()/writeLineUniforms() call per instance,
    // against this frame's own pooled resources, numbered across every
    // group in draw order.
    let panelIndex = 0;
    let lineIndex = 0;
    const ranges = groups.map((group) => {
      const range = { panelStart: panelIndex, lineStart: lineIndex };
      for (const instance of group.panels) writePanelUniforms(device, panelPool[panelIndex++], width, height, instance);
      for (const instance of group.lines) writeLineUniforms(device, linePool[lineIndex++], width, height, instance);
      return range;
    });

    const encoder = device.createCommandEncoder();
    drawBackdrop(encoder, backdropPipelines, backdropTextures, backdropResources);

    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: "clear", storeOp: "store" }] });
    // The crisp, unblurred wallpaper is also this scene's own visible
    // desktop background -- drawn again here, directly into the real
    // swapchain target, reusing the exact same pipeline and bind group.
    pass.setPipeline(backdropPipelines.wallpaperPipeline);
    pass.setBindGroup(0, backdropResources.wallpaperBindGroup);
    pass.draw(3);

    groups.forEach((group, index) => {
      const { panelStart, lineStart } = ranges[index];
      for (let i = 0; i < group.panels.length; i++) drawPanel(pass, panelPipeline, quadMesh, panelPool[panelStart + i]);
      for (let i = 0; i < group.lines.length; i++) drawLine(pass, linePipeline, quadMesh, linePool[lineStart + i]);
      for (const text of group.texts) drawText(pass, textBundle.pipeline, text);
    });
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /** The front-most open window whose edge or corner `(px, py)` is on,
   * with that edge -- or undefined when the point is over a window's
   * own interior (or over a window that can't be resized right now),
   * so an edge of a window behind never pokes through a window in
   * front of it. */
  function resizeTargetAt(px: number, py: number): { window: WindowState; edge: ResizeEdge } | undefined {
    for (let i = stack.length - 1; i >= 0; i--) {
      const windowState = stack[i];
      const rect = visibleRect(windowState);
      if (!rect) continue;
      const resizable = !windowState.minimized && !windowState.maximized;
      const edge = resizable ? resizeEdgeAt(rect, px, py) : undefined;
      if (edge) return { window: windowState, edge };
      if (rectContainsPoint(rect, px, py)) return undefined;
    }
    return undefined;
  }

  function windowById(id: string | undefined): WindowState | undefined {
    return allWindows.find((windowState) => String(windowState.id) === id);
  }

  function raise(windowState: WindowState): void {
    const index = stack.indexOf(windowState);
    if (index !== -1 && index !== stack.length - 1) {
      stack.splice(index, 1);
      stack.push(windowState);
    }
  }

  function handlePointerMove(px: number, py: number): void {
    if (drag) {
      // Unclamped here on purpose -- clampWindowPosition()/clampWindowSize()
      // run once, centrally, in the *next* renderFrame() call (the same
      // place a plain canvas resize is clamped too).
      const dx = px - drag.startX;
      const dy = py - drag.startY;
      if (drag.edge) {
        const next = resizeWindowRect(drag.start, drag.edge, dx, dy);
        drag.window.position = [next.x, next.y];
        drag.window.size = { width: next.width, height: next.height };
      } else {
        drag.window.position = [drag.start.x + dx, drag.start.y + dy];
      }
      return; // dragging suppresses hover -- real window managers don't highlight whatever the cursor passes over mid-drag either
    }
    const resize = hitTestRects(hitTargets, px, py)?.endsWith(":reopen") ? undefined : resizeTargetAt(px, py);
    hoveredEdge = resize?.edge;
    hoveredId = resize ? undefined : hitTestRects(hitTargets, px, py);
  }

  function handlePointerDown(px: number, py: number): void {
    const hitId = hitTestRects(hitTargets, px, py);
    const resize = hitId?.endsWith(":reopen") ? undefined : resizeTargetAt(px, py);
    const [windowId, control] = (resize ? `${resize.window.id}:edge` : hitId)?.split(":") ?? [];
    const windowState = resize?.window ?? windowById(windowId);
    if (!windowState || control === "reopen") {
      // The empty desktop, or a reopen pill: no window is pressed.
      if (!windowState) focusedId = undefined;
      pressedId = hitId;
      return;
    }
    raise(windowState);
    focusedId = windowState.id;
    const layout = windowState.layout;
    if (!layout) return;
    const frame = windowState.minimized ? layout.titleBar : layout.window;
    if (resize) {
      drag = { window: windowState, edge: resize.edge, startX: px, startY: py, start: frame };
      return;
    }
    pressedId = control === "frame" ? undefined : hitId;
    // A move starts only on the title bar's own empty space -- not on a
    // control dot, and not while maximized (the window already fills
    // the desktop; there's nowhere to move it).
    if (control === "frame" && !windowState.maximized && rectContainsPoint(layout.titleBar, px, py)) {
      drag = { window: windowState, edge: undefined, startX: px, startY: py, start: frame };
    }
  }

  function handlePointerUp(px: number, py: number): void {
    if (drag) {
      drag = undefined;
      pressedId = undefined;
      return; // a drag is its own gesture -- never also a click on whatever happens to be under the pointer when it's released
    }
    const releasedOverSamePressedTarget = pressedId !== undefined && pressedId === hitTestRects(hitTargets, px, py);
    if (releasedOverSamePressedTarget) {
      const [windowId, control] = pressedId!.split(":");
      const windowState = windowById(windowId);
      if (windowState) {
        switch (control) {
          case "close":
            windowState.closed = true;
            if (focusedId === windowState.id) focusedId = undefined;
            break;
          case "minimize":
            windowState.minimized = !windowState.minimized;
            break;
          case "maximize":
            windowState.maximized = !windowState.maximized;
            break;
          case "reopen":
            windowState.closed = false;
            raise(windowState);
            focusedId = windowState.id;
            break;
          default:
            break; // toolbar buttons: hover/press visual feedback only, no persistent side effect
        }
      }
    }
    pressedId = undefined;
  }

  function handlePointerLeave(): void {
    hoveredId = undefined;
    hoveredEdge = undefined;
    pressedId = undefined;
    drag = undefined; // the pointer leaving the canvas ends a drag in progress, rather than leaving it stuck active with no further move events to update it
  }

  function destroy(): void {
    destroyBackdropResources(backdropResources);
    destroyBackdropTextures(backdropTextures);
    for (const panel of panelPool) destroyPanelResource(panel);
    destroyPanelQuadMesh(quadMesh);
    for (const line of linePool) destroyLineResource(line);
    for (const windowState of allWindows) {
      destroyTextResource(windowState.titleText);
      destroyTextResource(windowState.messageText);
      destroyTextResource(windowState.statusText);
      destroyTextResource(windowState.reopenText);
    }
    destroyTextPipelineBundle(textBundle);
  }

  return {
    renderFrame,
    handlePointerMove,
    handlePointerDown,
    handlePointerUp,
    handlePointerLeave,
    get cursor() {
      const edge = drag ? drag.edge : hoveredEdge;
      return edge ? RESIZE_CURSORS[edge] : "default";
    },
    destroy,
  };
}
