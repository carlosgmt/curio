"use client";

import React, { useEffect, useRef } from "react";
import type * as THREE_NS from "three";
import type { CellarWineView } from "@/lib/v2/api/cellar";
import {
  composeRealLabelTexture,
  createEstateLabelCanvas,
  createPaperBumpCanvas,
  resolveBottleSpec,
  type BottleSilhouette,
  type ResolvedBottleSpec,
} from "@/lib/cellar/bottleSpecs";
import {
  createPlanarPebbleCanvas,
  readDomPolaritySafe,
  resolveCellarAgingHex,
} from "@/lib/aspect/planarPebble";

export interface VirtualCellarRack3DProps {
  wines: CellarWineView[];
  activeIndex: number;
  onSelectIndex: (nextIndex: number) => void;
  onActivateActiveItem?: (activeIndex: number) => void;
  onWebglUnavailable?: () => void;
  compact?: boolean;
}

const VIRTUAL_WINDOW = 14;
const SLOT_SPACING = 1.06;
const RACK_FLOOR_Y = -0.88;
const REST_Z = 0;
const REST_TILT_X = 0;

interface BottleEntry {
  wineId: string;
  index: number;
  signature: string;
  group: THREE_NS.Group;
  pebbleMesh: THREE_NS.Mesh;
  pebbleMat: THREE_NS.MeshBasicMaterial;
  pebbleTex: THREE_NS.CanvasTexture;
  hitMesh: THREE_NS.Mesh;
  labelMesh: THREE_NS.Mesh;
  labelMat: THREE_NS.MeshStandardMaterial;
  customLabelGeom: THREE_NS.CylinderGeometry | null;
  spec: ResolvedBottleSpec;
  wine: CellarWineView;
  disposables: { dispose: () => void }[];
  imageLoaded: boolean;
}

async function loadAuthenticatedImage(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      credentials: "include",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.size || !blob.type.startsWith("image/")) return null;
    const objUrl = URL.createObjectURL(blob);
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(null);
      };
      img.src = objUrl;
    });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

function createContactShadowCanvas(): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.49
  );
  grad.addColorStop(0, "rgba(18,15,12,0.46)");
  grad.addColorStop(0.55, "rgba(18,15,12,0.18)");
  grad.addColorStop(1, "rgba(18,15,12,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function createStudioEnvironment(
  THREE: typeof THREE_NS,
  renderer: THREE_NS.WebGLRenderer
): THREE_NS.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color("#2a2622");

  const disposables: { dispose: () => void }[] = [];
  const addPanel = (
    w: number,
    h: number,
    colorHex: string,
    pos: [number, number, number],
    rot: [number, number, number]
  ) => {
    const geom = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    envScene.add(mesh);
    disposables.push(geom, mat);
  };

  // Tall vertical warm-white softbox on front-left for crisp wine-bottle glass streak
  addPanel(2.4, 16, "#fff7e8", [-7.5, 1.5, 6.0], [0, Math.PI * 0.3, 0]);
  // Narrow crisp cool-white highlight strip on front-right
  addPanel(1.3, 15, "#eef4ff", [7.8, 1.2, 5.2], [0, -Math.PI * 0.34, 0]);
  // Overhead diffused fill panel
  addPanel(14, 7, "#fffaf2", [0, 8.5, 1.5], [Math.PI / 2, 0, 0]);
  // Soft warm bounce floor & subtle back rim
  addPanel(18, 12, "#463d34", [0, -5.5, 0], [-Math.PI / 2, 0, 0]);
  addPanel(10, 10, "#66625d", [0, 2.0, -9.0], [0, 0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const rt = pmrem.fromScene(envScene, 0.035);
  const envTex = rt.texture;

  pmrem.dispose();
  for (const d of disposables) {
    try {
      d.dispose();
    } catch {
      // ignore
    }
  }
  return envTex;
}

function interpolateSmoothProfile(
  THREE: typeof THREE_NS,
  controlCoords: Array<[number, number]>,
  divisions: number
): THREE_NS.Vector2[] {
  const curve = new THREE.SplineCurve(
    controlCoords.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y))
  );
  const pts = curve.getPoints(divisions);
  // Clamp negative radii caused by spline overshoot near axis
  return pts.map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
}

function buildCurvedLabelGeometry(
  THREE: typeof THREE_NS,
  radius: number,
  aspect: number,
  defaultH: number,
  maxH: number
): THREE_NS.CylinderGeometry {
  const safeAspect = Math.max(0.45, Math.min(2.8, aspect));
  let h = defaultH;
  let thetaLen = (h * safeAspect) / radius;

  const minTheta = Math.PI * 0.5;
  const maxTheta = Math.PI * 0.94;
  if (thetaLen > maxTheta) {
    thetaLen = maxTheta;
    h = (thetaLen * radius) / safeAspect;
  } else if (thetaLen < minTheta) {
    thetaLen = minTheta;
    h = (thetaLen * radius) / safeAspect;
  }

  if (h > maxH) {
    h = maxH;
    thetaLen = Math.max(minTheta * 0.85, Math.min(maxTheta, (h * safeAspect) / radius));
  }

  return new THREE.CylinderGeometry(
    radius,
    radius,
    h,
    48,
    1,
    true,
    -thetaLen / 2,
    thetaLen
  );
}

function getBottleProfileData(
  THREE: typeof THREE_NS,
  silhouette: BottleSilhouette
): {
  bodyPoints: THREE_NS.Vector2[];
  liquidPoints: THREE_NS.Vector2[];
  capsulePoints: THREE_NS.Vector2[];
  collarY: number;
  collarRadius: number;
  labelRadius: number;
  defaultLabelH: number;
  maxLabelHeight: number;
  labelCenterY: number;
  totalHeight: number;
  maxRadius: number;
} {
  const pts = (coords: Array<[number, number]>) =>
    coords.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));

  if (silhouette === "champagne") {
    const bodyBase = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.08],
        [0.14, 0.03],
        [0.245, 0.0],
        [0.278, 0.035],
        [0.282, 0.14],
        [0.283, 0.56],
        [0.275, 0.78],
        [0.238, 1.02],
        [0.175, 1.24],
        [0.122, 1.44],
        [0.095, 1.62],
        [0.088, 1.78],
      ],
      56
    );
    const lip = pts([
      [0.092, 1.80],
      [0.105, 1.825],
      [0.105, 1.855],
      [0.096, 1.875],
      [0.068, 1.875],
    ]);
    const liquidPoints = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.10],
        [0.21, 0.05],
        [0.262, 0.08],
        [0.265, 0.56],
        [0.256, 0.78],
        [0.22, 1.01],
        [0.158, 1.22],
        [0.105, 1.42],
        [0.078, 1.56],
        [0.0, 1.56],
      ],
      40
    );
    return {
      bodyPoints: [...bodyBase, ...lip],
      liquidPoints,
      capsulePoints: interpolateSmoothProfile(
        THREE,
        [
          [0.145, 1.32],
          [0.126, 1.46],
          [0.099, 1.63],
          [0.093, 1.79],
          [0.109, 1.828],
          [0.109, 1.862],
          [0.098, 1.884],
          [0.0, 1.884],
        ],
        32
      ),
      collarY: 1.32,
      collarRadius: 0.147,
      labelRadius: 0.285,
      defaultLabelH: 0.48,
      maxLabelHeight: 0.62,
      labelCenterY: 0.42,
      totalHeight: 1.88,
      maxRadius: 0.283,
    };
  }

  if (silhouette === "burgundy") {
    const bodyBase = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.07],
        [0.14, 0.025],
        [0.232, 0.0],
        [0.264, 0.032],
        [0.267, 0.14],
        [0.267, 0.60],
        [0.258, 0.84],
        [0.222, 1.06],
        [0.156, 1.26],
        [0.105, 1.46],
        [0.087, 1.64],
        [0.084, 1.73],
      ],
      56
    );
    const lip = pts([
      [0.088, 1.75],
      [0.101, 1.772],
      [0.101, 1.798],
      [0.092, 1.812],
      [0.064, 1.812],
    ]);
    const liquidPoints = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.085],
        [0.20, 0.045],
        [0.248, 0.07],
        [0.25, 0.60],
        [0.241, 0.83],
        [0.205, 1.04],
        [0.139, 1.24],
        [0.089, 1.44],
        [0.073, 1.54],
        [0.0, 1.54],
      ],
      40
    );
    return {
      bodyPoints: [...bodyBase, ...lip],
      liquidPoints,
      capsulePoints: interpolateSmoothProfile(
        THREE,
        [
          [0.104, 1.45],
          [0.093, 1.62],
          [0.089, 1.73],
          [0.105, 1.77],
          [0.105, 1.802],
          [0.095, 1.82],
          [0.0, 1.82],
        ],
        30
      ),
      collarY: 1.45,
      collarRadius: 0.106,
      labelRadius: 0.269,
      defaultLabelH: 0.52,
      maxLabelHeight: 0.68,
      labelCenterY: 0.44,
      totalHeight: 1.82,
      maxRadius: 0.267,
    };
  }

  if (silhouette === "flute") {
    const bodyBase = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.055],
        [0.11, 0.02],
        [0.188, 0.0],
        [0.214, 0.03],
        [0.216, 0.15],
        [0.216, 0.90],
        [0.208, 1.12],
        [0.172, 1.35],
        [0.125, 1.58],
        [0.09, 1.76],
        [0.081, 1.88],
      ],
      56
    );
    const lip = pts([
      [0.086, 1.90],
      [0.097, 1.922],
      [0.097, 1.946],
      [0.088, 1.96],
      [0.06, 1.96],
    ]);
    const liquidPoints = interpolateSmoothProfile(
      THREE,
      [
        [0.0, 0.07],
        [0.165, 0.04],
        [0.198, 0.065],
        [0.199, 0.90],
        [0.191, 1.11],
        [0.155, 1.33],
        [0.109, 1.55],
        [0.072, 1.66],
        [0.0, 1.66],
      ],
      40
    );
    return {
      bodyPoints: [...bodyBase, ...lip],
      liquidPoints,
      capsulePoints: interpolateSmoothProfile(
        THREE,
        [
          [0.108, 1.64],
          [0.093, 1.77],
          [0.086, 1.88],
          [0.101, 1.92],
          [0.101, 1.95],
          [0.091, 1.966],
          [0.0, 1.966],
        ],
        30
      ),
      collarY: 1.64,
      collarRadius: 0.11,
      labelRadius: 0.218,
      defaultLabelH: 0.62,
      maxLabelHeight: 0.82,
      labelCenterY: 0.56,
      totalHeight: 1.97,
      maxRadius: 0.216,
    };
  }

  // Bordeaux (classic high-shoulder upright)
  const bodyBase = interpolateSmoothProfile(
    THREE,
    [
      [0.0, 0.068],
      [0.125, 0.024],
      [0.205, 0.0],
      [0.236, 0.028],
      [0.241, 0.12],
      [0.242, 0.98],
      [0.236, 1.12],
      [0.204, 1.24],
      [0.132, 1.33],
      [0.092, 1.44],
      [0.085, 1.62],
      [0.083, 1.74],
    ],
    58
  );
  const lip = pts([
    [0.088, 1.76],
    [0.101, 1.785],
    [0.101, 1.816],
    [0.092, 1.832],
    [0.062, 1.832],
  ]);
  const liquidPoints = interpolateSmoothProfile(
    THREE,
    [
      [0.0, 0.082],
      [0.185, 0.042],
      [0.223, 0.065],
      [0.225, 0.98],
      [0.218, 1.11],
      [0.185, 1.22],
      [0.115, 1.31],
      [0.075, 1.42],
      [0.07, 1.56],
      [0.0, 1.56],
    ],
    42
  );
  return {
    bodyPoints: [...bodyBase, ...lip],
    liquidPoints,
    capsulePoints: interpolateSmoothProfile(
      THREE,
      [
        [0.096, 1.43],
        [0.09, 1.62],
        [0.088, 1.74],
        [0.105, 1.784],
        [0.105, 1.82],
        [0.095, 1.838],
        [0.0, 1.838],
      ],
      30
    ),
    collarY: 1.43,
    collarRadius: 0.098,
    labelRadius: 0.244,
    defaultLabelH: 0.62,
    maxLabelHeight: 0.86,
    labelCenterY: 0.56,
    totalHeight: 1.84,
    maxRadius: 0.242,
  };
}

function readIsDarkMode(): boolean {
  if (typeof document === "undefined") return false;
  const pol = document.documentElement.getAttribute("data-polarity");
  if (pol === "dark" || pol === "neon") return true;
  if (pol === "light") return false;
  const cl = document.documentElement.classList;
  if (cl.contains("dark")) return true;
  if (cl.contains("light")) return false;
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

export default function VirtualCellarRack3D({
  wines,
  activeIndex,
  onSelectIndex,
  onActivateActiveItem,
  onWebglUnavailable,
  compact = false,
}: VirtualCellarRack3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const winesRef = useRef<CellarWineView[]>(wines);
  const activeIndexRef = useRef<number>(activeIndex);
  const onSelectIndexRef = useRef(onSelectIndex);
  const onActivateActiveItemRef = useRef(onActivateActiveItem);
  const onWebglUnavailableRef = useRef(onWebglUnavailable);

  winesRef.current = wines;
  activeIndexRef.current = activeIndex;
  onSelectIndexRef.current = onSelectIndex;
  onActivateActiveItemRef.current = onActivateActiveItem;
  onWebglUnavailableRef.current = onWebglUnavailable;

  const cameraXRef = useRef<number>(0);
  const scrollPanOffsetRef = useRef<number>(0);
  const activeOrbitYRef = useRef<number>(0);
  const hoveredIdRef = useRef<string | null>(null);
  const syncWindowRef = useRef<() => void>(() => {});
  const isPointerDownRef = useRef<boolean>(false);

  const stageHeight = compact ? 330 : 410;

  useEffect(() => {
    activeOrbitYRef.current = 0;
  }, [activeIndex]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let rafId = 0;
    let renderer: THREE_NS.WebGLRenderer | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let themeObserver: MutationObserver | null = null;
    let envTex: THREE_NS.Texture | null = null;
    const entries = new Map<string, BottleEntry>();
    const sharedDisposables: { dispose: () => void }[] = [];

    const disposeEntry = (entry: BottleEntry) => {
      if (entry.customLabelGeom) {
        try {
          entry.customLabelGeom.dispose();
        } catch {
          // ignore
        }
        entry.customLabelGeom = null;
      }
      for (const d of entry.disposables) {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      }
      entry.disposables.length = 0;
    };

    const setup = async () => {
      let THREE: typeof THREE_NS;
      try {
        THREE = await import("three");
      } catch {
        onWebglUnavailableRef.current?.();
        return;
      }
      if (cancelled || !hostRef.current) return;

      const width = Math.max(320, host.clientWidth || 720);
      const height = stageHeight;

      try {
        const probe = document.createElement("canvas");
        const gl =
          probe.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
          probe.getContext("webgl", { failIfMajorPerformanceCaveat: false });
        if (!gl) {
          onWebglUnavailableRef.current?.();
          return;
        }
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance",
        });
      } catch {
        onWebglUnavailableRef.current?.();
        return;
      }

      const canvas = renderer.domElement;
      const handleContextLost = (ev: Event) => {
        ev.preventDefault();
        onWebglUnavailableRef.current?.();
      };
      canvas.addEventListener("webglcontextlost", handleContextLost, false);

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.display = "block";
      canvas.style.touchAction = "pan-y";
      canvas.style.cursor = "grab";
      canvas.setAttribute("data-testid", "cellar-rack-webgl-canvas");

      host.replaceChildren(canvas);

      const scene = new THREE.Scene();
      envTex = createStudioEnvironment(THREE, renderer);
      scene.environment = envTex;

      const camera = new THREE.PerspectiveCamera(18, width / height, 0.1, 80);
      const initX = activeIndexRef.current * SLOT_SPACING;
      cameraXRef.current = initX;
      camera.position.set(initX, 0.14, compact ? 9.6 : 9.0);

      // Matte-lit studio lighting paired with PMREM reflections for liquid-smooth blown glass
      let activePolarity = readDomPolaritySafe();
      const hemi = new THREE.HemisphereLight(0xfffaf0, 0x262420, readIsDarkMode() ? 0.95 : 1.08);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff4e2, 1.85);
      keyLight.position.set(initX + 3.6, 4.8, 6.2);
      scene.add(keyLight);
      scene.add(keyLight.target);

      const rimLight = new THREE.DirectionalLight(0xe4eeff, 1.15);
      rimLight.position.set(-4.5, 3.0, 2.2);
      scene.add(rimLight);

      const glassStreakLight = new THREE.PointLight(0xfff1d8, 1.15, 11, 1.2);
      glassStreakLight.position.set(initX - 0.85, 0.8, 3.4);
      scene.add(glassStreakLight);

      // Shared cotton-paper bump texture for realistic curved label tactility
      const bumpCanvas = createPaperBumpCanvas();
      const paperBumpTex = new THREE.CanvasTexture(bumpCanvas);
      paperBumpTex.wrapS = THREE.RepeatWrapping;
      paperBumpTex.wrapT = THREE.RepeatWrapping;
      paperBumpTex.repeat.set(2, 2);
      sharedDisposables.push(paperBumpTex);

      // Shared radial grounding contact shadow texture
      const shadowCanvas = createContactShadowCanvas();
      const shadowTex = new THREE.CanvasTexture(shadowCanvas);
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: readIsDarkMode() ? 0.65 : 0.48,
      });
      sharedDisposables.push(shadowTex, shadowMat);

      const pebbleGeom = new THREE.PlaneGeometry(1.24, 1.54);
      sharedDisposables.push(pebbleGeom);

      const buildBottlePebbleTex = (w: CellarWineView, pol: ReturnType<typeof readDomPolaritySafe>) => {
        const pebbleCanvas = createPlanarPebbleCanvas({
          seed: `${w.id}|${w.title}`,
          colorHex: resolveCellarAgingHex(w.agingClass, pol),
          polarity: pol,
          variant: "duotone",
        });
        const tex = new THREE.CanvasTexture(pebbleCanvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
      };

      const updateStageTheme = () => {
        const dark = readIsDarkMode();
        hemi.intensity = dark ? 0.95 : 1.08;
        shadowMat.opacity = dark ? 0.65 : 0.48;
        const nextPol = readDomPolaritySafe();
        if (nextPol !== activePolarity) {
          activePolarity = nextPol;
          for (const entry of entries.values()) {
            const oldTex = entry.pebbleTex;
            const nextTex = buildBottlePebbleTex(entry.wine, activePolarity);
            entry.pebbleMat.map = nextTex;
            entry.pebbleMat.needsUpdate = true;
            entry.pebbleTex = nextTex;
            try {
              oldTex.dispose();
            } catch {
              // ignore
            }
          }
        }
      };
      themeObserver = new MutationObserver(updateStageTheme);
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-polarity"],
      });
      window.addEventListener("curio-aspect-change", updateStageTheme);

      // Shared 64-segment smooth LatheGeometry silhouettes + inner liquid + neck collar + shadow disc
      const profileGeoms = new Map<
        BottleSilhouette,
        {
          bodyGeom: THREE_NS.LatheGeometry;
          liquidGeom: THREE_NS.LatheGeometry;
          capsuleGeom: THREE_NS.LatheGeometry;
          collarGeom: THREE_NS.TorusGeometry;
          defaultLabelGeom: THREE_NS.CylinderGeometry;
          shadowGeom: THREE_NS.CircleGeometry;
          meta: ReturnType<typeof getBottleProfileData>;
        }
      >();
      for (const sil of ["bordeaux", "burgundy", "champagne", "flute"] as const) {
        const meta = getBottleProfileData(THREE, sil);
        const bodyGeom = new THREE.LatheGeometry(meta.bodyPoints, 64);
        const liquidGeom = new THREE.LatheGeometry(meta.liquidPoints, 48);
        const capsuleGeom = new THREE.LatheGeometry(meta.capsulePoints, 48);
        const collarGeom = new THREE.TorusGeometry(meta.collarRadius, 0.0085, 10, 36);
        collarGeom.rotateX(Math.PI / 2);
        const defaultLabelGeom = buildCurvedLabelGeometry(
          THREE,
          meta.labelRadius,
          0.8,
          meta.defaultLabelH,
          meta.maxLabelHeight
        );
        const shadowGeom = new THREE.CircleGeometry(meta.maxRadius * 1.18, 32);
        shadowGeom.rotateX(-Math.PI / 2);

        profileGeoms.set(sil, {
          bodyGeom,
          liquidGeom,
          capsuleGeom,
          collarGeom,
          defaultLabelGeom,
          shadowGeom,
          meta,
        });
        sharedDisposables.push(
          bodyGeom,
          liquidGeom,
          capsuleGeom,
          collarGeom,
          defaultLabelGeom,
          shadowGeom
        );
      }

      const buildSignature = (w: CellarWineView) =>
        `${w.title}|${w.winery || ""}|${w.vintage || ""}|${w.colorStyle || ""}|${w.agingClass || ""}|${w.bottleQty}|${w.bottleFormatMl}|${w.imageUrl || ""}|${w.labelImageUrl || ""}`;

      const buildEntry = (wine: CellarWineView, index: number): BottleEntry => {
        const entryDisposables: { dispose: () => void }[] = [];
        const spec = resolveBottleSpec(wine);
        const geomBundle = profileGeoms.get(spec.silhouette)!;

        // Instant procedural estate canvas so bottles never flash blank while loading real label textures
        const estateCanvas = createEstateLabelCanvas(wine);
        const labelTex = new THREE.CanvasTexture(estateCanvas);
        labelTex.colorSpace = THREE.SRGBColorSpace;
        labelTex.anisotropy = Math.min(8, renderer?.capabilities.getMaxAnisotropy() ?? 4);

        const glassMat = spec.isClearGlass
          ? new THREE.MeshPhysicalMaterial({
              color: new THREE.Color("#f2f6ef"),
              roughness: 0.05,
              metalness: 0.02,
              clearcoat: 1.0,
              clearcoatRoughness: 0.03,
              ior: 1.52,
              reflectivity: 1.0,
              envMapIntensity: 1.7,
              transparent: true,
              opacity: wine.bottleQty === 0 ? 0.28 : 0.34,
              depthWrite: false,
            })
          : new THREE.MeshPhysicalMaterial({
              color: new THREE.Color(spec.glassHex),
              roughness: 0.055,
              metalness: 0.02,
              clearcoat: 1.0,
              clearcoatRoughness: 0.04,
              ior: 1.52,
              reflectivity: 1.0,
              envMapIntensity: 1.55,
              transparent: wine.bottleQty === 0,
              opacity: wine.bottleQty === 0 ? 0.88 : 1.0,
            });

        const capsuleMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(spec.capsuleHex),
          metalness: 0.78,
          roughness: 0.25,
          clearcoat: 0.35,
          clearcoatRoughness: 0.25,
          envMapIntensity: 1.35,
        });

        const labelMat = new THREE.MeshStandardMaterial({
          map: labelTex,
          bumpMap: paperBumpTex,
          bumpScale: 0.0022,
          roughness: 0.78,
          metalness: 0.02,
          envMapIntensity: 0.4,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });

        const bottleScaleGroup = new THREE.Group();
        bottleScaleGroup.scale.set(spec.scaleR, spec.scaleY, spec.scaleR);

        // Grounding contact shadow disc
        const shadowMesh = new THREE.Mesh(geomBundle.shadowGeom, shadowMat);
        shadowMesh.position.y = 0.003;
        bottleScaleGroup.add(shadowMesh);

        // Inner liquid core for clear flint glass bottles (white / rosé / orange)
        if (spec.isClearGlass) {
          const liquidMat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(spec.liquidHex),
            roughness: 0.14,
            metalness: 0.02,
            clearcoat: 0.5,
            envMapIntensity: 0.9,
            transparent: wine.bottleQty === 0,
            opacity: wine.bottleQty === 0 ? 0.55 : 1.0,
          });
          const liquidMesh = new THREE.Mesh(geomBundle.liquidGeom, liquidMat);
          liquidMesh.userData.wineId = wine.id;
          bottleScaleGroup.add(liquidMesh);
          entryDisposables.push(liquidMat);
        }

        const bodyMesh = new THREE.Mesh(geomBundle.bodyGeom, glassMat);
        bodyMesh.userData.wineId = wine.id;
        bodyMesh.renderOrder = spec.isClearGlass ? 2 : 0;
        bottleScaleGroup.add(bodyMesh);

        const capsuleMesh = new THREE.Mesh(geomBundle.capsuleGeom, capsuleMat);
        capsuleMesh.userData.wineId = wine.id;
        capsuleMesh.renderOrder = 3;
        bottleScaleGroup.add(capsuleMesh);

        const collarMesh = new THREE.Mesh(geomBundle.collarGeom, capsuleMat);
        collarMesh.position.y = geomBundle.meta.collarY;
        collarMesh.userData.wineId = wine.id;
        collarMesh.renderOrder = 3;
        bottleScaleGroup.add(collarMesh);

        const labelMesh = new THREE.Mesh(geomBundle.defaultLabelGeom, labelMat);
        labelMesh.position.y = geomBundle.meta.labelCenterY;
        labelMesh.userData.wineId = wine.id;
        labelMesh.renderOrder = 4;
        bottleScaleGroup.add(labelMesh);

        // Generous invisible raycast hit box covering the bottle
        const hitGeom = new THREE.BoxGeometry(
          Math.max(0.58, geomBundle.meta.maxRadius * 2.2 * spec.scaleR),
          geomBundle.meta.totalHeight * spec.scaleY + 0.12,
          Math.max(0.58, geomBundle.meta.maxRadius * 2.2 * spec.scaleR)
        );
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitMesh = new THREE.Mesh(hitGeom, hitMat);
        hitMesh.position.y = (geomBundle.meta.totalHeight * spec.scaleY) / 2;
        hitMesh.userData.wineId = wine.id;
        bottleScaleGroup.add(hitMesh);

        const group = new THREE.Group();
        group.add(bottleScaleGroup);
        group.position.set(index * SLOT_SPACING, RACK_FLOOR_Y, REST_Z);
        group.rotation.set(REST_TILT_X, 0, 0);

        const pebbleTex = buildBottlePebbleTex(wine, activePolarity);
        const pebbleMat = new THREE.MeshBasicMaterial({
          map: pebbleTex,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          opacity: index === activeIndexRef.current ? 1.0 : 0.72,
        });
        const pebbleMesh = new THREE.Mesh(pebbleGeom, pebbleMat);
        pebbleMesh.position.set(index * SLOT_SPACING, RACK_FLOOR_Y + 0.94, -0.36);

        entryDisposables.push(
          labelTex,
          glassMat,
          capsuleMat,
          labelMat,
          hitGeom,
          hitMat,
          pebbleMat
        );

        const entry: BottleEntry = {
          wineId: wine.id,
          index,
          signature: buildSignature(wine),
          group,
          pebbleMesh,
          pebbleMat,
          pebbleTex,
          hitMesh,
          labelMesh,
          labelMat,
          customLabelGeom: null,
          spec,
          wine,
          disposables: entryDisposables,
          imageLoaded: false,
        };

        if (spec.labelImageUrl || spec.fallbackImageUrl) {
          void (async () => {
            let img = await loadAuthenticatedImage(spec.labelImageUrl);
            if (!img && spec.fallbackImageUrl) {
              img = await loadAuthenticatedImage(spec.fallbackImageUrl);
            }
            if (cancelled || !img) return;
            const live = entries.get(wine.id);
            if (!live || live !== entry) return;

            const composed = composeRealLabelTexture(img, wine);
            const nextTex = new THREE.CanvasTexture(composed.canvas);
            nextTex.colorSpace = THREE.SRGBColorSpace;
            nextTex.anisotropy = Math.min(8, renderer?.capabilities.getMaxAnisotropy() ?? 4);
            entryDisposables.push(nextTex);

            const curvedGeom = buildCurvedLabelGeometry(
              THREE,
              geomBundle.meta.labelRadius,
              composed.aspect,
              geomBundle.meta.defaultLabelH,
              geomBundle.meta.maxLabelHeight
            );
            if (entry.customLabelGeom) {
              try {
                entry.customLabelGeom.dispose();
              } catch {
                // ignore
              }
            }
            entry.customLabelGeom = curvedGeom;
            entry.labelMesh.geometry = curvedGeom;
            entry.labelMesh.position.y = geomBundle.meta.labelCenterY;

            labelMat.map = nextTex;
            labelMat.transparent = composed.transparent;
            labelMat.bumpScale = composed.transparent ? 0.0005 : 0.0022;
            labelMat.roughness = composed.transparent ? 0.32 : 0.74;
            labelMat.needsUpdate = true;
            entry.imageLoaded = true;
          })();
        }

        return entry;
      };

      syncWindowRef.current = () => {
        const curWines = winesRef.current;
        const actIdx = activeIndexRef.current;

        const minIdx = Math.max(0, actIdx - VIRTUAL_WINDOW);
        const maxIdx = Math.min(curWines.length - 1, actIdx + VIRTUAL_WINDOW);
        const desiredIds = new Set<string>();

        for (let i = minIdx; i <= maxIdx; i++) {
          const w = curWines[i];
          desiredIds.add(w.id);
          const sig = buildSignature(w);
          const existing = entries.get(w.id);
          if (existing && existing.signature === sig) {
            existing.index = i;
          } else {
            if (existing) {
              scene.remove(existing.group);
              scene.remove(existing.pebbleMesh);
              try {
                existing.pebbleTex.dispose();
              } catch {
                // ignore
              }
              disposeEntry(existing);
              entries.delete(w.id);
            }
            const created = buildEntry(w, i);
            entries.set(w.id, created);
            scene.add(created.pebbleMesh);
            scene.add(created.group);
          }
        }

        for (const [id, entry] of entries.entries()) {
          if (!desiredIds.has(id)) {
            scene.remove(entry.group);
            scene.remove(entry.pebbleMesh);
            try {
              entry.pebbleTex.dispose();
            } catch {
              // ignore
            }
            disposeEntry(entry);
            entries.delete(id);
          }
        }
      };

      syncWindowRef.current();

      // Raycasting & pointer interaction
      const raycaster = new THREE.Raycaster();
      const pointerNdc = new THREE.Vector2();
      let downX = 0;
      let downY = 0;
      let lastMoveX = 0;
      let dragMode: "none" | "rotate" | "pan" = "none";

      const pickWineId = (clientX: number, clientY: number): string | null => {
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return null;
        pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hitTargets = Array.from(entries.values()).map((e) => e.hitMesh);
        const hits = raycaster.intersectObjects(hitTargets, false);
        const id = hits[0]?.object?.userData?.wineId;
        return typeof id === "string" ? id : null;
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!isPointerDownRef.current) {
          const hitId = pickWineId(e.clientX, e.clientY);
          hoveredIdRef.current = hitId;
          canvas.style.cursor = hitId ? "pointer" : "grab";
          return;
        }
        const dx = e.clientX - lastMoveX;
        lastMoveX = e.clientX;
        if (Math.abs(e.clientX - downX) > 6 && dragMode === "none") {
          const hitId = pickWineId(downX, downY);
          const actWine = winesRef.current[activeIndexRef.current];
          dragMode = hitId && actWine && hitId === actWine.id ? "rotate" : "pan";
        }
        if (dragMode === "rotate") {
          activeOrbitYRef.current = Math.max(
            -0.75,
            Math.min(0.75, activeOrbitYRef.current + dx * 0.012)
          );
        } else if (dragMode === "pan") {
          scrollPanOffsetRef.current -= dx * 0.008;
        }
      };

      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        isPointerDownRef.current = true;
        downX = e.clientX;
        downY = e.clientY;
        lastMoveX = e.clientX;
        dragMode = "none";
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      };

      const finishPointer = (e: PointerEvent) => {
        if (!isPointerDownRef.current) return;
        isPointerDownRef.current = false;
        const moved = Math.hypot(e.clientX - downX, e.clientY - downY);

        if (moved < 8) {
          const hitId = pickWineId(e.clientX, e.clientY);
          if (hitId) {
            const idx = winesRef.current.findIndex((w) => w.id === hitId);
            if (idx >= 0) {
              if (idx === activeIndexRef.current) {
                onActivateActiveItemRef.current?.(idx);
              } else {
                onSelectIndexRef.current(idx);
              }
            }
          }
        } else if (dragMode === "pan") {
          const curCamX = activeIndexRef.current * SLOT_SPACING + scrollPanOffsetRef.current;
          const count = winesRef.current.length;
          if (count > 0) {
            const snapped = Math.max(
              0,
              Math.min(count - 1, Math.round(curCamX / SLOT_SPACING))
            );
            scrollPanOffsetRef.current = 0;
            if (snapped !== activeIndexRef.current) {
              onSelectIndexRef.current(snapped);
            }
          }
        } else {
          scrollPanOffsetRef.current = 0;
        }

        dragMode = "none";
        try {
          if (canvas.hasPointerCapture(e.pointerId)) {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
      };

      const onPointerLeave = () => {
        hoveredIdRef.current = null;
      };

      let wheelAccum = 0;
      let lastWheelTrigger = 0;
      const onWheel = (e: WheelEvent) => {
        const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey;
        if (!horiz) return;
        const delta = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 3) return;
        e.preventDefault();
        const now = performance.now();
        wheelAccum += delta;
        if (now - lastWheelTrigger < 140) return;
        if (Math.abs(wheelAccum) >= 24) {
          const step = wheelAccum > 0 ? 1 : -1;
          wheelAccum = 0;
          lastWheelTrigger = now;
          const next = Math.max(
            0,
            Math.min(winesRef.current.length - 1, activeIndexRef.current + step)
          );
          if (next !== activeIndexRef.current) {
            onSelectIndexRef.current(next);
          }
        }
      };

      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointerup", finishPointer);
      canvas.addEventListener("pointercancel", finishPointer);
      canvas.addEventListener("pointerleave", onPointerLeave);
      canvas.addEventListener("wheel", onWheel, { passive: false });

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver((obs) => {
          const rect = obs[0]?.contentRect;
          if (!rect || !renderer || rect.width < 40) return;
          renderer.setSize(rect.width, stageHeight, false);
          camera.aspect = rect.width / stageHeight;
          camera.updateProjectionMatrix();
        });
        resizeObserver.observe(host);
      }

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const animate = () => {
        if (cancelled || !renderer) return;
        rafId = window.requestAnimationFrame(animate);

        const targetCamX = activeIndexRef.current * SLOT_SPACING + scrollPanOffsetRef.current;
        cameraXRef.current += (targetCamX - cameraXRef.current) * 0.14;
        camera.position.x = cameraXRef.current;
        camera.lookAt(cameraXRef.current, 0.10, 0);

        keyLight.position.x = cameraXRef.current + 3.6;
        keyLight.target.position.set(cameraXRef.current, 0.08, 0);
        keyLight.target.updateMatrixWorld();
        glassStreakLight.position.x +=
          (cameraXRef.current - 0.85 - glassStreakLight.position.x) * 0.12;

        const actIdx = activeIndexRef.current;
        for (const entry of entries.values()) {
          const isAct = entry.index === actIdx;
          const isHovered = entry.wineId === hoveredIdRef.current;
          const isHov = !isAct && isHovered;

          const tx = entry.index * SLOT_SPACING;
          const ty = isAct ? RACK_FLOOR_Y + 0.06 : isHov ? RACK_FLOOR_Y + 0.03 : RACK_FLOOR_Y;
          const tz = isAct ? 0.42 : isHov ? 0.18 : REST_Z;
          const trx = 0;
          const tryAngle = isAct ? activeOrbitYRef.current : 0;

          entry.group.position.x += (tx - entry.group.position.x) * 0.16;
          entry.group.position.y += (ty - entry.group.position.y) * 0.16;
          entry.group.position.z += (tz - entry.group.position.z) * 0.16;
          entry.group.rotation.x += (trx - entry.group.rotation.x) * 0.16;
          entry.group.rotation.y += (tryAngle - entry.group.rotation.y) * 0.16;

          entry.pebbleMesh.position.set(entry.group.position.x, RACK_FLOOR_Y + 0.94, -0.36);
          const targetPScale = isAct ? (isHovered ? 1.15 : 1.12) : isHov ? 1.05 : 0.9;
          const nextScale = entry.pebbleMesh.scale.x + (targetPScale - entry.pebbleMesh.scale.x) * 0.16;
          entry.pebbleMesh.scale.set(nextScale, nextScale, 1);
          const tiltSign = entry.index % 2 === 0 ? 1 : -1;
          const targetPRotZ = prefersReducedMotion
            ? 0
            : isHovered
            ? tiltSign * 0.045
            : isAct
            ? tiltSign * 0.018
            : 0;
          entry.pebbleMesh.rotation.z += (targetPRotZ - entry.pebbleMesh.rotation.z) * 0.16;
          const targetPOpacity = isAct ? 1.0 : isHov ? 0.85 : 0.7;
          entry.pebbleMat.opacity += (targetPOpacity - entry.pebbleMat.opacity) * 0.16;
        }

        renderer.render(scene, camera);
      };

      animate();

      return () => {
        window.removeEventListener("curio-aspect-change", updateStageTheme);
        canvas.removeEventListener("webglcontextlost", handleContextLost);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointerup", finishPointer);
        canvas.removeEventListener("pointercancel", finishPointer);
        canvas.removeEventListener("pointerleave", onPointerLeave);
        canvas.removeEventListener("wheel", onWheel);
      };
    };

    let cleanupListeners: (() => void) | undefined;
    void setup().then((fn) => {
      if (cancelled) {
        fn?.();
      } else {
        cleanupListeners = fn;
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      cleanupListeners?.();
      for (const entry of entries.values()) {
        try {
          entry.pebbleTex.dispose();
        } catch {
          // ignore
        }
        disposeEntry(entry);
      }
      entries.clear();
      if (envTex) {
        try {
          envTex.dispose();
        } catch {
          // ignore
        }
        envTex = null;
      }
      for (const d of sharedDisposables) {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      }
      if (renderer) {
        renderer.dispose();
        renderer = null;
      }
    };
  }, [compact, stageHeight]);

  useEffect(() => {
    syncWindowRef.current();
  }, [wines, activeIndex]);

  return (
    <div
      ref={hostRef}
      data-testid="virtual-cellar-rack-3d"
      className="relative w-full select-none"
      style={{ height: stageHeight }}
    />
  );
}
