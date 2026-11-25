"use client";

import { useEffect, useRef } from "react";
import DahanaLogo from "@/assets/dahana-logo-no-bg.png";
import {
  chaseValue,
  liveAmplitude,
  normalizeVisualEnergy,
} from "@/lib/lightshow/visualEnergy";
import { hexToRgb } from "@/lib/lightshow/design";
import type { LightshowDesign, LogoPlasmaColor } from "@/lib/lightshow/types";

interface MusicalVisualProps {
  design: LightshowDesign;
  energy: number;
  rawEnergy: number;
  bassEnergy: number;
  rawBassEnergy: number;
  leftEnergy?: number;
  rightEnergy?: number;
  pitchClass: number;
  pitchHeight: number;
  active: boolean;
  reducedMotion: boolean;
  hexBloomColor?: string;
  logoColor?: LogoPlasmaColor;
}

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

interface VeinSegment {
  x1: number; y1: number;
  x2: number; y2: number;
  depth: number;
  armIndex: number;
  parentIdx: number;   // -1 for root arms
  childIndices: number[];
}

interface LogoVeinSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dist: number;      // 0..1 normalized radial distance from center
  depth: number;     // 1..7 radial depth layer
  armIndex: number;  // 0..ROOT_ARMS-1 radial sector
  isEdge: boolean;
}

interface HexCell {
  cx: number;
  cy: number;
  dist: number;
}

interface Shockwave {
  radius: number;
  maxRadius: number;
  speed: number;
  birthAmp: number;
  opacity: number;
}

interface Debris {
  angle: number;
  speed: number;
  radius: number;
  size: number;
  decay: number;
  opacity: number;
  colorT: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Math helpers
// ─────────────────────────────────────────────────────────────────────────────

function lerp(a: number, b: number, t: number) { return a + (b - a) * t; }
function clamp(v: number, lo: number, hi: number) { return v < lo ? lo : v > hi ? hi : v; }

// ─────────────────────────────────────────────────────────────────────────────
// Color helpers
// ─────────────────────────────────────────────────────────────────────────────

function novaColor(pitchH: number, intensity: number, alpha: number): string {
  const pH = clamp(Number.isFinite(pitchH) ? pitchH : 0.5, 0, 1);
  const iv = clamp(Number.isFinite(intensity) ? intensity : 0, 0, 1);
  const al = clamp(Number.isFinite(alpha) ? alpha : 0, 0, 1);
  let r: number, g: number, b: number;
  if (pH < 0.5) {
    const t = pH / 0.5;
    r = 255;
    g = Math.round(lerp(lerp(60, 120, iv), 255, t));
    b = Math.round(lerp(lerp(0, 30, iv), lerp(180, 255, iv), t));
  } else {
    const t = (pH - 0.5) / 0.5;
    r = Math.round(lerp(255, lerp(140, 200, iv), t));
    g = Math.round(lerp(255, lerp(180, 230, iv), t));
    b = 255;
  }
  r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
  const dimmed = clamp(iv * 1.4, 0, 1);
  return `rgba(${r},${g},${b},${(al * dimmed).toFixed(3)})`;
}

// Hex color — quantized lookup table built dynamically for the selected color
const HEX_STEPS = 32;

function buildHexColorTable(colorHex = "#FF6010"): {
  table: string[][];
  dimStroke: string;
} {
  const [baseR, baseG, baseB] = hexToRgb(colorHex);
  const table: string[][] = [];
  for (let ei = 0; ei <= HEX_STEPS; ei++) {
    const energy = ei / HEX_STEPS;
    const row: string[] = [];
    for (let di = 0; di <= HEX_STEPS; di++) {
      const dist = di / HEX_STEPS;
      const bloom = clamp(energy - dist * 0.85, 0, 1);
      let r: number, g: number, b: number;
      if (bloom < 0.4) {
        const t = bloom / 0.4;
        r = Math.round(lerp(baseR * 0.15, baseR * 0.55, t));
        g = Math.round(lerp(baseG * 0.15, baseG * 0.55, t));
        b = Math.round(lerp(baseB * 0.15, baseB * 0.55, t));
      } else if (bloom < 0.75) {
        const t = (bloom - 0.4) / 0.35;
        r = Math.round(lerp(baseR * 0.55, baseR, t));
        g = Math.round(lerp(baseG * 0.55, baseG, t));
        b = Math.round(lerp(baseB * 0.55, baseB, t));
      } else {
        const t = (bloom - 0.75) / 0.25;
        r = Math.round(lerp(baseR, 255, t * 0.85));
        g = Math.round(lerp(baseG, 255, t * 0.85));
        b = Math.round(lerp(baseB, 255, t * 0.85));
      }
      row.push(`rgb(${r},${g},${b})`);
    }
    table.push(row);
  }
  const dimStroke = `rgba(${Math.round(baseR * 0.25)},${Math.round(baseG * 0.25)},${Math.round(baseB * 0.25)},0.35)`;
  return { table, dimStroke };
}

// Vein color — quantized lookup table
const VEIN_STEPS = 16;
const veinColorTable: string[][] = (() => {
  const table: string[][] = [];
  for (let ci = 0; ci <= VEIN_STEPS; ci++) {
    const c = ci / VEIN_STEPS;
    const row: string[] = [];
    for (let pi = 0; pi <= VEIN_STEPS; pi++) {
      const warmth = 1 - (pi / VEIN_STEPS);
      let r: number, g: number, b: number;
      if (c < 0.5) {
        const t = c / 0.5;
        r = Math.round(lerp(0, lerp(40, 0, warmth), t));
        g = Math.round(lerp(30, 200, t));
        b = Math.round(lerp(120, 255, t));
      } else {
        const t = (c - 0.5) / 0.5;
        r = Math.round(lerp(lerp(40, 0, warmth), 255, t));
        g = Math.round(lerp(200, 255, t));
        b = 255;
      }
      row.push(`rgb(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)})`);
    }
    table.push(row);
  }
  return table;
})();

function veinColor(charge: number, pitchHeight: number): string {
  const ci = Math.round(clamp(charge, 0, 1) * VEIN_STEPS);
  const pi = Math.round(clamp(pitchHeight, 0, 1) * VEIN_STEPS);
  return veinColorTable[ci][pi];
}

// Logo plasma color — quantized lookup tables for Blue, Red, and Orange options
const logoRedColorTable: string[][] = (() => {
  const table: string[][] = [];
  for (let ci = 0; ci <= VEIN_STEPS; ci++) {
    const c = ci / VEIN_STEPS;
    const row: string[] = [];
    for (let pi = 0; pi <= VEIN_STEPS; pi++) {
      const warmth = 1 - pi / VEIN_STEPS;
      let r: number, g: number, b: number;
      if (c < 0.5) {
        const t = c / 0.5;
        r = Math.round(lerp(90, 255, t));
        g = Math.round(lerp(0, lerp(45, 15, warmth), t));
        b = Math.round(lerp(15, lerp(70, 30, warmth), t));
      } else {
        const t = (c - 0.5) / 0.5;
        r = 255;
        g = Math.round(lerp(lerp(45, 15, warmth), 240, t));
        b = Math.round(lerp(lerp(70, 30, warmth), 245, t));
      }
      row.push(`rgb(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)})`);
    }
    table.push(row);
  }
  return table;
})();

const logoOrangeColorTable: string[][] = (() => {
  const table: string[][] = [];
  for (let ci = 0; ci <= VEIN_STEPS; ci++) {
    const c = ci / VEIN_STEPS;
    const row: string[] = [];
    for (let pi = 0; pi <= VEIN_STEPS; pi++) {
      const warmth = 1 - pi / VEIN_STEPS;
      let r: number, g: number, b: number;
      if (c < 0.5) {
        const t = c / 0.5;
        r = Math.round(lerp(110, 255, t));
        g = Math.round(lerp(28, lerp(120, 85, warmth), t));
        b = Math.round(lerp(0, 16, t));
      } else {
        const t = (c - 0.5) / 0.5;
        r = 255;
        g = Math.round(lerp(lerp(120, 85, warmth), 245, t));
        b = Math.round(lerp(16, 225, t));
      }
      row.push(`rgb(${clamp(r, 0, 255)},${clamp(g, 0, 255)},${clamp(b, 0, 255)})`);
    }
    table.push(row);
  }
  return table;
})();

function logoPlasmaColor(
  charge: number,
  pitchHeight: number,
  colorMode: LogoPlasmaColor,
): string {
  const ci = Math.round(clamp(charge, 0, 1) * VEIN_STEPS);
  const pi = Math.round(clamp(pitchHeight, 0, 1) * VEIN_STEPS);
  if (colorMode === "red") return logoRedColorTable[ci][pi];
  if (colorMode === "orange") return logoOrangeColorTable[ci][pi];
  return veinColorTable[ci][pi];
}

// ─────────────────────────────────────────────────────────────────────────────
// Geometry builders — run once on resize
// ─────────────────────────────────────────────────────────────────────────────

const HEX_SIZE_DIV = 11;

function buildHexGrid(width: number, height: number): HexCell[] {
  const cells: HexCell[] = [];
  const size = Math.min(width, height) / HEX_SIZE_DIV;
  const cellW = size * 2;
  const cellH = Math.sqrt(3) * size;
  const cols = Math.ceil(width / (cellW * 0.75)) + 2;
  const rows = Math.ceil(height / cellH) + 2;
  const ox = width / 2;
  const oy = height / 2;
  const maxD = Math.sqrt(ox * ox + oy * oy);
  for (let col = -2; col < cols; col++) {
    for (let row = -2; row < rows; row++) {
      const cx = col * cellW * 0.75 + size;
      const cy = row * cellH + (col % 2 === 0 ? 0 : cellH / 2) + size;
      const dx = cx - ox;
      const dy = cy - oy;
      cells.push({ cx, cy, dist: clamp(Math.sqrt(dx * dx + dy * dy) / maxD, 0, 1) });
    }
  }
  return cells;
}

const ROOT_ARMS = 8;
const CHARGE_DROP = 0.10;

function buildVeinSegments(width: number, height: number, seed: number): VeinSegment[] {
  const segs: VeinSegment[] = [];
  let rng = seed;
  const rand = () => { rng = (rng * 16807) % 2147483647; return (rng - 1) / 2147483646; };
  const cx = width / 2;
  const cy = height / 2;
  const STEP_BASE = Math.min(width, height) * 0.072;
  const SPREAD = Math.PI / 6;
  const MAX_SEGS = 300;

  type QNode = { x: number; y: number; depth: number; armIndex: number; angle: number; parentSegIdx: number };
  const queue: QNode[] = [{ x: cx, y: cy, depth: 0, armIndex: -1, angle: 0, parentSegIdx: -1 }];

  while (queue.length > 0 && segs.length < MAX_SEGS) {
    const node = queue.shift()!;
    if (node.depth > 6) continue;

    const branchCount = node.depth === 0 ? ROOT_ARMS : (rand() < 0.4 ? 2 : 1);
    for (let b = 0; b < branchCount; b++) {
      if (segs.length >= MAX_SEGS) break;

      const angle = node.depth === 0
        ? (b / ROOT_ARMS) * Math.PI * 2
        : node.angle + (rand() - 0.5) * SPREAD * 2;

      const step = STEP_BASE * (1 - node.depth * 0.06) * (0.85 + rand() * 0.3);
      const nx = node.x + Math.cos(angle) * step;
      const ny = node.y + Math.sin(angle) * step;
      const armIndex = node.depth === 0 ? b : node.armIndex;
      const segIdx = segs.length;

      segs.push({
        x1: node.x, y1: node.y,
        x2: nx, y2: ny,
        depth: node.depth + 1,
        armIndex,
        parentIdx: node.parentSegIdx,
        childIndices: [],
      });

      if (node.parentSegIdx >= 0) {
        segs[node.parentSegIdx].childIndices.push(segIdx);
      }

      queue.push({ x: nx, y: ny, depth: node.depth + 1, armIndex, angle, parentSegIdx: segIdx });
    }
  }
  return segs;
}

function armChargeFactor(armIndex: number, pitchClass: number, fallbackTime?: number): number {
  let effectivePitch = pitchClass;
  if (effectivePitch < 0) {
    if (typeof fallbackTime === "number") {
      // Smooth dynamic sweep if pitch has not yet been detected
      effectivePitch = (fallbackTime * 0.5) % 12;
    } else {
      return 1;
    }
  }
  const targetArm = (effectivePitch * ROOT_ARMS) / 12;
  let dist = Math.abs(armIndex - targetArm);
  if (dist > ROOT_ARMS / 2) dist = ROOT_ARMS - dist;
  return Math.pow(1 - dist / (ROOT_ARMS / 2), 1.8) * 0.9 + 0.1;
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export default function MusicalVisual({
  design,
  energy,
  rawEnergy,
  bassEnergy,
  rawBassEnergy,
  leftEnergy,
  rightEnergy,
  pitchClass,
  pitchHeight,
  active,
  reducedMotion,
  hexBloomColor,
  logoColor,
}: MusicalVisualProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({
    design,
    energy,
    rawEnergy,
    bassEnergy,
    rawBassEnergy,
    leftEnergy: leftEnergy ?? energy,
    rightEnergy: rightEnergy ?? energy,
    pitchClass,
    pitchHeight,
    active,
    reducedMotion,
    hexBloomColor: hexBloomColor ?? "#FF6010",
    logoColor: logoColor ?? "blue",
  });
  propsRef.current = {
    design,
    energy,
    rawEnergy,
    bassEnergy,
    rawBassEnergy,
    leftEnergy: leftEnergy ?? energy,
    rightEnergy: rightEnergy ?? energy,
    pitchClass,
    pitchHeight,
    active,
    reducedMotion,
    hexBloomColor: hexBloomColor ?? "#FF6010",
    logoColor: logoColor ?? "blue",
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // ── geometry ─────────────────────────────────────────────────────────────
    let hexCells: HexCell[] = [];
    let veinSegs: VeinSegment[] = [];
    let rootSegIndices: number[] = [];
    let segCharge = new Float32Array(0);
    let hexR = 0;

    // ── Sathsara Dahana Logo radial plasma geometry ──────────────────────────
    let logoSegs: LogoVeinSegment[] = [];
    let logoMaskCanvas: HTMLCanvasElement | null = null;
    let logoWorkCanvas: HTMLCanvasElement | null = null;
    let logoBox = { x: 0, y: 0, w: 0, h: 0, maxR: 1 };
    const logoArmCharges = new Float32Array(ROOT_ARMS);
    const logoImg = new Image();
    let logoLoaded = false;

    const rebuildLogoGeometry = (w: number, h: number) => {
      if (!logoLoaded || w <= 0 || h <= 0) return;

      const aspect = (logoImg.naturalWidth || 406) / (logoImg.naturalHeight || 364);
      const maxW = w * 0.82;
      const maxH = h * 0.72;
      let lw = maxW;
      let lh = lw / aspect;
      if (lh > maxH) {
        lh = maxH;
        lw = lh * aspect;
      }
      lw = Math.max(40, Math.round(lw));
      lh = Math.max(40, Math.round(lh));
      const lx = Math.round((w - lw) / 2);
      const ly = Math.round((h - lh) / 2);
      const maxR = Math.sqrt((lw / 2) * (lw / 2) + (lh / 2) * (lh / 2));
      logoBox = { x: lx, y: ly, w: lw, h: lh, maxR: Math.max(1, maxR) };

      if (!logoMaskCanvas) {
        logoMaskCanvas = document.createElement("canvas");
      }
      if (!logoWorkCanvas) {
        logoWorkCanvas = document.createElement("canvas");
      }
      logoMaskCanvas.width = lw;
      logoMaskCanvas.height = lh;
      logoWorkCanvas.width = lw;
      logoWorkCanvas.height = lh;

      const maskCtx = logoMaskCanvas.getContext("2d");
      if (!maskCtx) return;
      maskCtx.clearRect(0, 0, lw, lh);
      maskCtx.drawImage(logoImg, 0, 0, lw, lh);

      const imgData = maskCtx.getImageData(0, 0, lw, lh).data;
      const nextLogoSegs: LogoVeinSegment[] = [];
      const step = Math.max(3, Math.round(Math.min(lw, lh) / 72));
      const cx = lw / 2;
      const cy = lh / 2;

      const alphaAt = (px: number, py: number) => {
        if (px < 0 || py < 0 || px >= lw || py >= lh) return 0;
        return imgData[(py * lw + px) * 4 + 3];
      };

      for (let py = step; py < lh - step; py += step) {
        for (let px = step; px < lw - step; px += step) {
          const a = alphaAt(px, py);
          if (a < 55) continue;

          const dx = px - cx;
          const dy = py - cy;
          const dist = clamp(Math.sqrt(dx * dx + dy * dy) / (maxR * 0.92), 0, 1);
          const depth = clamp(Math.floor(dist * 6) + 1, 1, 7);
          const angle = (Math.atan2(dy, dx) + Math.PI * 2) % (Math.PI * 2);
          const armIndex = Math.floor((angle / (Math.PI * 2)) * ROOT_ARMS) % ROOT_ARMS;

          const aRight = alphaAt(px + step, py);
          const aDown = alphaAt(px, py + step);
          const aLeft = alphaAt(px - step, py);
          const aUp = alphaAt(px, py - step);
          const isEdge = aRight < 55 || aDown < 55 || aLeft < 55 || aUp < 55;

          if (aRight >= 55) {
            nextLogoSegs.push({
              x1: lx + px,
              y1: ly + py,
              x2: lx + px + step,
              y2: ly + py,
              dist,
              depth,
              armIndex,
              isEdge,
            });
          }
          if (aDown >= 55) {
            nextLogoSegs.push({
              x1: lx + px,
              y1: ly + py,
              x2: lx + px,
              y2: ly + py + step,
              dist,
              depth,
              armIndex,
              isEdge,
            });
          }
        }
      }

      logoSegs = nextLogoSegs;
    };

    logoImg.onload = () => {
      logoLoaded = true;
      rebuildLogoGeometry(canvas.clientWidth, canvas.clientHeight);
    };
    logoImg.src = DahanaLogo.src;

    // ── hex bloom dynamic color cache ────────────────────────────────────────
    let cachedHexColor = "";
    let cachedHexTable: string[][] = [];
    let cachedDimStroke = "rgba(40,0,80,0.35)";

    const ensureHexColorTable = (colorHex: string) => {
      if (colorHex === cachedHexColor && cachedHexTable.length > 0) return;
      cachedHexColor = colorHex;
      const built = buildHexColorTable(colorHex);
      cachedHexTable = built.table;
      cachedDimStroke = built.dimStroke;
    };

    const rebuildGeometry = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      hexCells = buildHexGrid(w, h);
      veinSegs = buildVeinSegments(w, h, 42);
      rootSegIndices = veinSegs.map((s, i) => s.depth === 1 ? i : -1).filter(i => i >= 0);
      segCharge = new Float32Array(veinSegs.length);
      hexR = Math.min(w, h) / HEX_SIZE_DIV;
      rebuildLogoGeometry(w, h);
    };

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = parent.clientWidth * dpr;
      canvas.height = parent.clientHeight * dpr;
      canvas.style.width = `${parent.clientWidth}px`;
      canvas.style.height = `${parent.clientHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rebuildGeometry();
    };

    resize();
    window.addEventListener("resize", resize);

    // ── frame state ───────────────────────────────────────────────────────────
    let displayEnergy = 0;
    let displayBass = 0;
    let displayLeft = 0;
    let displayRight = 0;
    let time = 0;
    let frameId = 0;
    let smoothPitchH = 0.5;

    // Supernova state
    const shockwaves: Shockwave[] = [];
    const debris: Debris[] = [];
    let prevAmp = 0;

    const spawnDetonation = (w: number, h: number, amp: number, pH: number) => {
      const diag = Math.sqrt(w * w + h * h) * 0.55;
      const speed = 2.8 + amp * 5.5;
      shockwaves.push({ radius: 0, maxRadius: diag, speed, birthAmp: amp, opacity: 1 });
      if (amp > 0.5) {
        shockwaves.push({ radius: 0, maxRadius: diag, speed: speed * 1.35, birthAmp: amp * 0.6, opacity: 0.7 });
      }
      const count = Math.round(lerp(8, 38, amp));
      for (let i = 0; i < count; i++) {
        debris.push({
          angle: Math.random() * Math.PI * 2,
          speed: 1.5 + Math.random() * amp * 7,
          radius: 0,
          size: 0.8 + Math.random() * (1.5 + amp * 2.5),
          decay: 0.96 - Math.random() * 0.04,
          opacity: 0.6 + Math.random() * 0.4,
          colorT: pH + (Math.random() - 0.5) * 0.2,
        });
      }
    };

    // ── DRAW: Supernova ───────────────────────────────────────────────────────
    const drawSupernova = (
      w: number,
      h: number,
      amp: number,
      bass: number,
      pH: number,
      stereoPan: number,
    ) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2 + stereoPan * (w * 0.06);
      const cy = h / 2;

      if (amp > 0.18 && amp - prevAmp > 0.06) spawnDetonation(w, h, amp, pH);
      prevAmp = amp;

      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const sw = shockwaves[i];
        sw.radius += sw.speed;
        const prog = sw.radius / sw.maxRadius;
        sw.opacity = clamp(1 - prog * 1.1, 0, 1);
        if (sw.opacity <= 0.01) { shockwaves.splice(i, 1); continue; }
        const thick = (3 + sw.birthAmp * 8) * (1 - prog * 0.7);
        const fade = 1 - prog * prog;
        ctx.beginPath();
        ctx.arc(cx, cy, sw.radius, 0, Math.PI * 2);
        ctx.strokeStyle = novaColor(pH, sw.birthAmp * 0.85, sw.opacity * 0.3 * fade);
        ctx.lineWidth = thick * 3.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, sw.radius, 0, Math.PI * 2);
        ctx.strokeStyle = novaColor(pH, sw.birthAmp * 0.85, sw.opacity * fade);
        ctx.lineWidth = thick;
        ctx.stroke();
      }

      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.radius += d.speed;
        d.speed *= 0.985;
        d.opacity *= d.decay;
        if (d.opacity < 0.015) { debris.splice(i, 1); continue; }
        ctx.beginPath();
        ctx.arc(cx + Math.cos(d.angle) * d.radius, cy + Math.sin(d.angle) * d.radius, d.size, 0, Math.PI * 2);
        ctx.fillStyle = novaColor(clamp(d.colorT, 0, 1), 0.7 + d.opacity * 0.3, d.opacity);
        ctx.fill();
      }

      const breathe = Math.sin(time * 1.6) * 0.012;
      const coreR = Math.min(w, h) * (0.045 + amp * 0.08 + bass * 0.025 + breathe);
      const coronaR = coreR * (3.5 + amp * 2.5);
      const corona = ctx.createRadialGradient(cx, cy, coreR * 0.5, cx, cy, coronaR);
      corona.addColorStop(0, novaColor(pH, amp, 0.35 + amp * 0.25));
      corona.addColorStop(0.4, novaColor(pH, amp * 0.7, 0.12 + amp * 0.1));
      corona.addColorStop(1, novaColor(pH, 0, 0));
      ctx.beginPath(); ctx.arc(cx, cy, coronaR, 0, Math.PI * 2);
      ctx.fillStyle = corona; ctx.fill();

      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      core.addColorStop(0, `rgba(255,255,255,${(0.85 + amp * 0.15).toFixed(2)})`);
      core.addColorStop(0.3, novaColor(pH, 1, 0.9));
      core.addColorStop(0.7, novaColor(pH, 0.8, 0.6));
      core.addColorStop(1, novaColor(pH, 0.4, 0));
      ctx.beginPath(); ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fillStyle = core; ctx.fill();
    };

    // ── DRAW: Hex Bloom ───────────────────────────────────────────────────────
    const HEX_ANGLE = Math.PI / 3;
    const HEX_OFFSET = -Math.PI / 6;

    const traceHex = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = HEX_ANGLE * i + HEX_OFFSET;
        if (i === 0) {
          ctx.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
        } else {
          ctx.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
        }
      }
      ctx.closePath();
    };

    const drawHexBloom = (
      w: number,
      h: number,
      amp: number,
      bass: number,
      leftAmp: number,
      rightAmp: number,
    ) => {
      ensureHexColorTable(propsRef.current.hexBloomColor);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      const breathe = Math.sin(time * 1.1) * 0.04;
      const outerR = hexR * 0.88;

      for (const cell of hexCells) {
        // Blend between Left channel energy and Right channel energy across screen width
        const sideT = clamp(cell.cx / Math.max(1, w), 0, 1);
        const channelAmp = lerp(leftAmp, rightAmp, sideT);
        const localAmp = channelAmp * 0.65 + amp * 0.35;
        const totalEnergy = clamp(localAmp + bass * 0.35 + breathe, 0, 1);
        const bloom = clamp(totalEnergy - cell.dist * 0.82, 0, 1);

        if (bloom < 0.01) {
          traceHex(cell.cx, cell.cy, outerR);
          ctx.globalAlpha = 1;
          ctx.strokeStyle = cachedDimStroke;
          ctx.lineWidth = 0.5;
          ctx.stroke();
          continue;
        }

        const ei = Math.round(clamp(totalEnergy, 0, 1) * HEX_STEPS);
        const di = Math.round(clamp(cell.dist, 0, 1) * HEX_STEPS);
        const col = cachedHexTable[ei]?.[di] || "#FF6010";

        // Fill
        traceHex(cell.cx, cell.cy, outerR);
        ctx.globalAlpha = clamp(bloom * 0.85, 0, 0.9);
        ctx.fillStyle = col;
        ctx.fill();

        // Border
        ctx.globalAlpha = clamp(bloom * 1.2, 0, 1);
        ctx.strokeStyle = col;
        ctx.lineWidth = 0.8 + bloom * 2;
        ctx.stroke();

        // Inner glow
        if (bloom > 0.6) {
          traceHex(cell.cx, cell.cy, outerR * 0.55 * bloom);
          ctx.globalAlpha = (bloom - 0.6) * 0.7;
          ctx.fillStyle = col;
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
    };

    // ── DRAW: Plasma Veins ────────────────────────────────────────────────────
    const computeCharges = (
      rootCharge: number,
      pc: number,
      leftCharge: number,
      rightCharge: number,
    ) => {
      segCharge.fill(0);
      for (const idx of rootSegIndices) {
        const seg = veinSegs[idx];
        const isRightSide = seg.x2 >= seg.x1;
        const sideBoost = isRightSide ? rightCharge : leftCharge;
        const blendedRoot = rootCharge * 0.5 + sideBoost * 0.5;
        segCharge[idx] = blendedRoot * armChargeFactor(seg.armIndex, pc, time);
      }
      for (let i = 0; i < veinSegs.length; i++) {
        if (segCharge[i] < 0.01) continue;
        const childCharge = clamp(segCharge[i] - CHARGE_DROP, 0, 1);
        for (const ci of veinSegs[i].childIndices) {
          segCharge[ci] = childCharge;
        }
      }
    };

    const drawPlasmaVeins = (
      w: number,
      h: number,
      amp: number,
      bass: number,
      pc: number,
      pH: number,
      leftAmp: number,
      rightAmp: number,
    ) => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;

      const rawCharge = clamp(Math.pow(amp, 0.6) + bass * 0.4, 0, 1);
      const rawLeftCharge = clamp(Math.pow(leftAmp, 0.6) + bass * 0.4, 0, 1);
      const rawRightCharge = clamp(Math.pow(rightAmp, 0.6) + bass * 0.4, 0, 1);
      const pulse = Math.sin(time * 2.8) * 0.18 + Math.sin(time * 1.1) * 0.07;
      const rootCharge = clamp(rawCharge + pulse * rawCharge, 0, 1);
      const leftCharge = clamp(rawLeftCharge + pulse * rawLeftCharge, 0, 1);
      const rightCharge = clamp(rawRightCharge + pulse * rawRightCharge, 0, 1);

      computeCharges(rootCharge, pc, leftCharge, rightCharge);

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Core vein lines — branch intensity varies with musical charge
      for (let i = 0; i < veinSegs.length; i++) {
        const charge = segCharge[i];
        if (charge < 0.01) continue;
        const seg = veinSegs[i];
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.strokeStyle = veinColor(charge, pH);
        ctx.globalAlpha = 0.5 + charge * 0.5;
        ctx.lineWidth = clamp(2.8 - seg.depth * 0.32, 0.5, 2.8);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;

      // Center glow
      if (rootCharge > 0.08 && veinSegs.length > 0) {
        const cx = veinSegs[0].x1;
        const cy = veinSegs[0].y1;
        const glR = 8 + rootCharge * 28;
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, glR);
        gr.addColorStop(0, veinColor(1, pH));
        gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = rootCharge * 0.95;
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(cx, cy, glR, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };

    // ── DRAW: Sathsara Dahana Logo (Symmetrically Radial like Hex Bloom) ──────
    const drawSathsaraLogo = (
      w: number,
      h: number,
      amp: number,
      bass: number,
      pH: number,
      leftAmp: number,
      rightAmp: number,
      colorMode: LogoPlasmaColor,
    ) => {
      const targetHex =
        colorMode === "red"
          ? "#EF4444"
          : colorMode === "orange"
            ? "#FF6010"
            : "#3B82F6";
      ensureHexColorTable(targetHex);

      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;

      const breathe = Math.sin(time * 1.1) * 0.04;
      const symmetricAmp = (leftAmp + rightAmp) * 0.325 + amp * 0.35;
      const totalEnergy = clamp(symmetricAmp + bass * 0.35 + breathe, 0, 1);

      const cx = w / 2;
      const cy = h / 2;

      // Symmetrical 360° radial bloom masked inside the Sathsara Dahana logo silhouette
      if (logoLoaded && logoMaskCanvas && logoWorkCanvas && logoBox.w > 0) {
        const wCtx = logoWorkCanvas.getContext("2d");
        if (wCtx) {
          const lw = logoBox.w;
          const lh = logoBox.h;
          const lcx = lw / 2;
          const lcy = lh / 2;

          wCtx.globalCompositeOperation = "source-over";
          wCtx.clearRect(0, 0, lw, lh);

          // Subtle resting silhouette (like Hex Bloom's dim outline cells)
          wCtx.fillStyle =
            colorMode === "red"
              ? "rgba(75, 12, 20, 0.30)"
              : colorMode === "orange"
                ? "rgba(85, 32, 8, 0.30)"
                : "rgba(12, 35, 90, 0.30)";
          wCtx.fillRect(0, 0, lw, lh);

          if (totalEnergy > 0.01) {
            // Symmetrical concentric radial gradient blooming from center outward
            const reachR = Math.max(8, logoBox.maxR * clamp(totalEnergy / 0.82, 0.08, 1.15));
            const grad = wCtx.createRadialGradient(lcx, lcy, 0, lcx, lcy, reachR);
            const ei = Math.round(clamp(totalEnergy, 0, 1) * HEX_STEPS);
            const centerCol = cachedHexTable[ei]?.[0] || targetHex;
            const midCol =
              cachedHexTable[ei]?.[Math.round(HEX_STEPS * 0.45)] || targetHex;
            const outerCol =
              cachedHexTable[ei]?.[Math.round(HEX_STEPS * 0.8)] || targetHex;

            grad.addColorStop(0, "#FFFFFF");
            grad.addColorStop(0.22, centerCol);
            grad.addColorStop(0.6, midCol);
            grad.addColorStop(0.88, outerCol);
            grad.addColorStop(1, "rgba(0,0,0,0)");

            wCtx.beginPath();
            wCtx.arc(lcx, lcy, reachR, 0, Math.PI * 2);
            wCtx.fillStyle = grad;
            wCtx.fill();
          }

          // Mask strictly to the Sathsara Dahana calligraphy
          wCtx.globalCompositeOperation = "destination-in";
          wCtx.drawImage(logoMaskCanvas, 0, 0);
          wCtx.globalCompositeOperation = "source-over";

          ctx.globalAlpha = clamp(0.35 + totalEnergy * 0.65, 0.25, 1);
          ctx.drawImage(logoWorkCanvas, logoBox.x, logoBox.y);
          ctx.globalAlpha = 1;
        }
      }

      // Symmetrical radial bloom across the logo calligraphy segments (identical formula to Hex Bloom)
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const ei = Math.round(clamp(totalEnergy, 0, 1) * HEX_STEPS);

      for (let i = 0; i < logoSegs.length; i++) {
        const seg = logoSegs[i];
        const bloom = clamp(totalEnergy - seg.dist * 0.82, 0, 1);

        if (bloom < 0.01) {
          if (seg.isEdge) {
            ctx.beginPath();
            ctx.moveTo(seg.x1, seg.y1);
            ctx.lineTo(seg.x2, seg.y2);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = cachedDimStroke;
            ctx.lineWidth = 0.6;
            ctx.stroke();
          }
          continue;
        }

        const di = Math.round(clamp(seg.dist, 0, 1) * HEX_STEPS);
        const col =
          bloom > 0.72
            ? logoPlasmaColor(bloom, pH, colorMode)
            : cachedHexTable[ei]?.[di] || targetHex;

        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.strokeStyle = col;
        ctx.globalAlpha = seg.isEdge
          ? clamp(bloom * 1.2, 0, 1)
          : clamp(bloom * 0.85, 0, 0.9);
        ctx.lineWidth = seg.isEdge ? 0.9 + bloom * 2.2 : 0.7 + bloom * 1.6;
        ctx.stroke();
      }

      ctx.globalAlpha = 1;

      // Symmetrical radial center bloom glow
      if (totalEnergy > 0.06) {
        const glR = 12 + totalEnergy * 48;
        const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, glR);
        gr.addColorStop(0, logoPlasmaColor(1, pH, colorMode));
        gr.addColorStop(
          0.45,
          colorMode === "red"
            ? "rgba(239, 68, 68, 0.32)"
            : colorMode === "orange"
              ? "rgba(255, 96, 16, 0.32)"
              : "rgba(59, 130, 246, 0.32)",
        );
        gr.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = totalEnergy * 0.9;
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(cx, cy, glR, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    };

    // ── RAF loop ──────────────────────────────────────────────────────────────
    const draw = () => {
      const {
        design: d, energy: e, rawEnergy: re,
        bassEnergy: be, rawBassEnergy: rbe,
        leftEnergy: le, rightEnergy: rie,
        pitchClass: pc, pitchHeight: ph,
        active: isActive, reducedMotion: reduced,
      } = propsRef.current;

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;

      const rise = reduced ? 0.78 : 0.92;
      const fall = reduced ? 0.55 : 0.72;

      displayEnergy = chaseValue(displayEnergy, normalizeVisualEnergy(e), rise, fall);
      displayBass = chaseValue(displayBass, normalizeVisualEnergy(be), reduced ? 0.80 : 0.94, reduced ? 0.58 : 0.75);
      displayLeft = chaseValue(displayLeft, normalizeVisualEnergy(le), rise, fall);
      displayRight = chaseValue(displayRight, normalizeVisualEnergy(rie), rise, fall);

      const bassLive = normalizeVisualEnergy(rbe) * 0.88 + displayBass * 0.12;
      const amp = liveAmplitude(displayEnergy, normalizeVisualEnergy(re), bassLive);
      const leftAmp = liveAmplitude(displayLeft, normalizeVisualEnergy(le), bassLive);
      const rightAmp = liveAmplitude(displayRight, normalizeVisualEnergy(rie), bassLive);
      const stereoPan = clamp((rightAmp - leftAmp) * 1.8, -1, 1);

      const safePh = Number.isFinite(ph) ? ph : 0.5;
      smoothPitchH += (safePh - smoothPitchH) * (reduced ? 0.12 : 0.18);
      time += reduced ? 0.008 : 0.016;

      ctx.globalAlpha = 1;

      if (!isActive) {
        displayEnergy = 0; displayBass = 0; displayLeft = 0; displayRight = 0;
        shockwaves.length = 0; debris.length = 0; prevAmp = 0;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        frameId = requestAnimationFrame(draw);
        return;
      }

      if (d === "radial") {
        drawSupernova(w, h, amp, bassLive, smoothPitchH, stereoPan);
      } else if (d === "grid") {
        drawHexBloom(w, h, amp, bassLive, leftAmp, rightAmp);
      } else if (d === "logo") {
        drawSathsaraLogo(
          w,
          h,
          amp,
          bassLive,
          smoothPitchH,
          leftAmp,
          rightAmp,
          propsRef.current.logoColor,
        );
      } else {
        drawPlasmaVeins(w, h, amp, bassLive, pc ?? -1, smoothPitchH, leftAmp, rightAmp);
      }

      frameId = requestAnimationFrame(draw);
    };

    frameId = requestAnimationFrame(draw);
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frameId);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
