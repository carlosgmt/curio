"use client";

import React, { useEffect, useRef } from "react";
import type * as THREE_NS from "three";
import type { CellarWineView } from "@/lib/v2/api/cellar";
import {
  createEstateLabelCanvas,
  createRealLabelCanvas,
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
  labelMat: THREE_NS.MeshStandardMaterial;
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

function getBottleProfileData(
  THREE: typeof THREE_NS,
  silhouette: BottleSilhouette
): {
  bodyPoints: THREE_NS.Vector2[];
  capsulePoints: THREE_NS.Vector2[];
  labelRadius: number;
  labelHeight: number;
  labelY: number;
  totalHeight: number;
  maxRadius: number;
} {
  const pts = (coords: Array<[number, number]>) =>
    coords.map(([r, y]) => new THREE.Vector2(r, y));

  if (silhouette === "champagne") {
    return {
      bodyPoints: pts([
        [0.0, 0.03],
        [0.24, 0.0],
        [0.278, 0.04],
        [0.28, 0.74],
        [0.255, 0.94],
        [0.19, 1.15],
        [0.12, 1.38],
        [0.088, 1.62],
        [0.084, 1.79],
        [0.098, 1.83],
        [0.095, 1.86],
        [0.068, 1.86],
      ]),
      capsulePoints: pts([
        [0.14, 1.32],
        [0.118, 1.44],
        [0.093, 1.62],
        [0.09, 1.79],
        [0.102, 1.835],
        [0.098, 1.868],
        [0.0, 1.868],
      ]),
      labelRadius: 0.283,
      labelHeight: 0.46,
      labelY: 0.41,
      totalHeight: 1.87,
      maxRadius: 0.28,
    };
  }

  if (silhouette === "burgundy") {
    return {
      bodyPoints: pts([
        [0.0, 0.03],
        [0.23, 0.0],
        [0.264, 0.04],
        [0.265, 0.78],
        [0.24, 0.98],
        [0.175, 1.18],
        [0.105, 1.38],
        [0.084, 1.62],
        [0.082, 1.74],
        [0.095, 1.77],
        [0.092, 1.79],
        [0.064, 1.79],
      ]),
      capsulePoints: pts([
        [0.094, 1.44],
        [0.088, 1.62],
        [0.086, 1.74],
        [0.099, 1.772],
        [0.096, 1.796],
        [0.0, 1.796],
      ]),
      labelRadius: 0.268,
      labelHeight: 0.52,
      labelY: 0.42,
      totalHeight: 1.8,
      maxRadius: 0.265,
    };
  }

  if (silhouette === "flute") {
    return {
      bodyPoints: pts([
        [0.0, 0.025],
        [0.185, 0.0],
        [0.214, 0.035],
        [0.215, 0.98],
        [0.195, 1.2],
        [0.145, 1.44],
        [0.095, 1.68],
        [0.078, 1.88],
        [0.09, 1.92],
        [0.086, 1.94],
        [0.06, 1.94],
      ]),
      capsulePoints: pts([
        [0.1, 1.63],
        [0.086, 1.78],
        [0.082, 1.88],
        [0.094, 1.922],
        [0.09, 1.946],
        [0.0, 1.946],
      ]),
      labelRadius: 0.218,
      labelHeight: 0.62,
      labelY: 0.56,
      totalHeight: 1.95,
      maxRadius: 0.215,
    };
  }

  // Bordeaux (default upright shoulder)
  return {
    bodyPoints: pts([
      [0.0, 0.03],
      [0.205, 0.0],
      [0.238, 0.035],
      [0.24, 1.04],
      [0.228, 1.15],
      [0.165, 1.27],
      [0.095, 1.36],
      [0.082, 1.62],
      [0.08, 1.76],
      [0.094, 1.795],
      [0.09, 1.82],
      [0.062, 1.82],
    ]),
    capsulePoints: pts([
      [0.092, 1.43],
      [0.086, 1.62],
      [0.084, 1.76],
      [0.098, 1.797],
      [0.094, 1.826],
      [0.0, 1.826],
    ]),
    labelRadius: 0.243,
    labelHeight: 0.62,
    labelY: 0.58,
    totalHeight: 1.83,
    maxRadius: 0.24,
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
    const entries = new Map<string, BottleEntry>();
    const sharedDisposables: { dispose: () => void }[] = [];

    const disposeEntry = (entry: BottleEntry) => {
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
      renderer.toneMappingExposure = 1.12;
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.display = "block";
      canvas.style.touchAction = "pan-y";
      canvas.style.cursor = "grab";
      canvas.setAttribute("data-testid", "cellar-rack-webgl-canvas");

      host.replaceChildren(canvas);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(18, width / height, 0.1, 80);
      const initX = activeIndexRef.current * SLOT_SPACING;
      cameraXRef.current = initX;
      camera.position.set(initX, 0.14, compact ? 9.6 : 9.0);

      // Clean matte-lit studio lighting without cast shadows or 3D rack clutter
      let activePolarity = readDomPolaritySafe();
      const hemi = new THREE.HemisphereLight(0xfffaf0, 0x262420, readIsDarkMode() ? 1.18 : 1.28);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xfff4e2, 2.05);
      keyLight.position.set(initX + 3.6, 4.8, 6.2);
      scene.add(keyLight);
      scene.add(keyLight.target);

      const rimLight = new THREE.DirectionalLight(0xe0ecff, 1.25);
      rimLight.position.set(-4.5, 3.0, 2.2);
      scene.add(rimLight);

      const glassStreakLight = new THREE.PointLight(0xfff1d8, 1.35, 11, 1.2);
      glassStreakLight.position.set(initX - 0.85, 0.8, 3.4);
      scene.add(glassStreakLight);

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
        hemi.intensity = dark ? 1.18 : 1.28;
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

      // Shared profile geometries per silhouette so bottles share GPU buffers cleanly
      const profileGeoms = new Map<
        BottleSilhouette,
        {
          bodyGeom: THREE_NS.LatheGeometry;
          capsuleGeom: THREE_NS.LatheGeometry;
          labelGeom: THREE_NS.CylinderGeometry;
          meta: ReturnType<typeof getBottleProfileData>;
        }
      >();
      for (const sil of ["bordeaux", "burgundy", "champagne", "flute"] as const) {
        const meta = getBottleProfileData(THREE, sil);
        const bodyGeom = new THREE.LatheGeometry(meta.bodyPoints, 40);
        const capsuleGeom = new THREE.LatheGeometry(meta.capsulePoints, 32);
        const thetaLen = Math.PI * 0.86;
        const labelGeom = new THREE.CylinderGeometry(
          meta.labelRadius,
          meta.labelRadius,
          meta.labelHeight,
          32,
          1,
          true,
          -thetaLen / 2,
          thetaLen
        );
        profileGeoms.set(sil, { bodyGeom, capsuleGeom, labelGeom, meta });
        sharedDisposables.push(bodyGeom, capsuleGeom, labelGeom);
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

        const glassMat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(spec.glassHex),
          roughness: spec.isClearGlass ? 0.1 : 0.14,
          metalness: spec.isClearGlass ? 0.02 : 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08,
          reflectivity: 0.92,
          transparent: wine.bottleQty === 0,
          opacity: wine.bottleQty === 0 ? 0.88 : 1.0,
        });

        const capsuleMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(spec.capsuleHex),
          roughness: 0.34,
          metalness: 0.56,
        });

        const labelMat = new THREE.MeshStandardMaterial({
          map: labelTex,
          roughness: 0.68,
          metalness: 0.03,
        });

        const bottleScaleGroup = new THREE.Group();
        bottleScaleGroup.scale.set(spec.scaleR, spec.scaleY, spec.scaleR);

        const bodyMesh = new THREE.Mesh(geomBundle.bodyGeom, glassMat);
        bodyMesh.userData.wineId = wine.id;
        bottleScaleGroup.add(bodyMesh);

        const capsuleMesh = new THREE.Mesh(geomBundle.capsuleGeom, capsuleMat);
        capsuleMesh.userData.wineId = wine.id;
        bottleScaleGroup.add(capsuleMesh);

        const labelMesh = new THREE.Mesh(geomBundle.labelGeom, labelMat);
        labelMesh.position.y = geomBundle.meta.labelY;
        labelMesh.userData.wineId = wine.id;
        bottleScaleGroup.add(labelMesh);

        // Generous invisible raycast hit box covering the reclined bottle
        const hitGeom = new THREE.BoxGeometry(
          Math.max(0.56, geomBundle.meta.maxRadius * 2.2 * spec.scaleR),
          geomBundle.meta.totalHeight * spec.scaleY + 0.12,
          Math.max(0.56, geomBundle.meta.maxRadius * 2.2 * spec.scaleR)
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
          labelMat,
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
            const composed = createRealLabelCanvas(img, wine);
            const nextTex = new THREE.CanvasTexture(composed);
            nextTex.colorSpace = THREE.SRGBColorSpace;
            nextTex.anisotropy = Math.min(8, renderer?.capabilities.getMaxAnisotropy() ?? 4);
            entryDisposables.push(nextTex);
            labelMat.map = nextTex;
            labelMat.roughness = 0.56;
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
