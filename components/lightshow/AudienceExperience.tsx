"use client";

import { useEffect, useRef } from "react";
import MusicalVisual from "@/components/lightshow/MusicalVisual";
import ShowBackground from "@/components/lightshow/ShowBackground";
import { applyDesignCssVariables } from "@/lib/lightshow/design";
import { useSmoothedLightshowState } from "@/hooks/useSmoothedLightshowState";
import { mapAudioToVisualEnergy } from "@/lib/lightshow/visualEnergy";
import { useBpmBeat } from "@/hooks/usebpmbeat";
import {
  DESIGN_PALETTES,
  STATE_DESIGN_TO_OPERATOR,
  type LightshowState,
} from "@/lib/lightshow/types";

interface AudienceExperienceProps {
  state: LightshowState;
  reducedMotion: boolean;
  showDesignLabel?: boolean;
  preview?: boolean;
  smooth?: boolean;
  // BPM & manual mode — forwarded from operator
  bpm?: number;          // 60–180, defaults to 120
  manualMode?: boolean;
  manualEnergy?: number; // 0–100
  // Pitch — supplied by BeatDetector when available
  pitchClass?: number;   // 0–11; -1 = none
  pitchHeight?: number;  // 0–1
}

export default function AudienceExperience({
  state,
  reducedMotion,
  showDesignLabel = true,
  preview = false,
  smooth = true,
  bpm = 120,
  manualMode = false,
  manualEnergy = 50,
  pitchClass = -1,
  pitchHeight = 0.5,
}: AudienceExperienceProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const smoothed  = useSmoothedLightshowState(state);
  const liveState = smooth ? smoothed : state;

  // ── BPM beat signal ──────────────────────────────────────────────────────
  const beatEnergy = useBpmBeat({
    bpm,
    energy: manualEnergy / 100,   // normalise 0–100 → 0–1
    active: liveState.active,
    manualMode,
  });

  // ── Energy routing (Stereo Left + Right + Combined) ──────────────────────
  const baseEnergy = manualMode
    ? beatEnergy * 100
    : liveState.energy;

  const baseBass = manualMode
    ? beatEnergy * 80
    : liveState.bassEnergy;

  const leftChannelEnergy = manualMode
    ? baseEnergy
    : (liveState.leftEnergy ?? liveState.energy);

  const rightChannelEnergy = manualMode
    ? baseEnergy
    : (liveState.rightEnergy ?? liveState.energy);

  const visualEnergy    = mapAudioToVisualEnergy(baseEnergy,       baseBass);
  const rawVisualEnergy = mapAudioToVisualEnergy(state.energy,     state.bassEnergy);
  const leftVisualEnergy  = mapAudioToVisualEnergy(leftChannelEnergy,  baseBass);
  const rightVisualEnergy = mapAudioToVisualEnergy(rightChannelEnergy, baseBass);

  const rawBassEnergy = manualMode ? beatEnergy * 80 : state.bassEnergy;

  // Use explicit pitch props if passed (e.g. preview), otherwise use live synced pitch from state
  const effectivePitchClass =
    pitchClass !== -1 ? pitchClass : (liveState.pitchClass ?? -1);
  const effectivePitchHeight =
    pitchClass !== -1 ? pitchHeight : (liveState.pitchHeight ?? 0.5);

  // ── Design CSS variables ─────────────────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current;
    if (container) {
      const palette = { ...DESIGN_PALETTES[liveState.design] };
      if (liveState.design === "grid" && liveState.hexBloomColor) {
        palette.primary = liveState.hexBloomColor;
      } else if (liveState.design === "logo") {
        palette.primary =
          liveState.logoColor === "red"
            ? "#EF4444"
            : liveState.logoColor === "orange"
              ? "#FF6010"
              : "#3B82F6";
        palette.secondary =
          liveState.logoColor === "red"
            ? "#7F1D1D"
            : liveState.logoColor === "orange"
              ? "#7C2D12"
              : "#1E3A8A";
      }
      applyDesignCssVariables(container, palette);
    }
  }, [liveState.design, liveState.hexBloomColor, liveState.logoColor]);

  const labelGlow =
    liveState.design === "radial"
      ? "0 0 18px rgba(157, 78, 221, 0.65)"
      : liveState.design === "grid"
        ? `0 0 18px ${liveState.hexBloomColor || "#FF6010"}88`
        : liveState.design === "logo"
          ? liveState.logoColor === "red"
            ? "0 0 18px rgba(239, 68, 68, 0.7)"
            : liveState.logoColor === "orange"
              ? "0 0 18px rgba(255, 96, 16, 0.7)"
              : "0 0 18px rgba(59, 130, 246, 0.7)"
          : "0 0 18px rgba(29, 158, 117, 0.55)";

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden ${
        preview ? "h-full w-full" : "fixed inset-0 h-[100dvh] w-full"
      }`}
      style={{ touchAction: "none", backgroundColor: "#000000" }}
    >
      <ShowBackground
        design={liveState.design}
        energy={visualEnergy}
        reducedMotion={reducedMotion}
        active={liveState.active}
        hexBloomColor={liveState.hexBloomColor}
        logoColor={liveState.logoColor}
      />

      <div className="absolute inset-0 flex items-center justify-center">
        <div className="relative h-full w-full">
          <MusicalVisual
            design={liveState.design}
            energy={visualEnergy}
            rawEnergy={rawVisualEnergy}
            bassEnergy={baseBass}
            rawBassEnergy={rawBassEnergy}
            leftEnergy={leftVisualEnergy}
            rightEnergy={rightVisualEnergy}
            pitchClass={effectivePitchClass}
            pitchHeight={effectivePitchHeight}
            active={liveState.active}
            reducedMotion={reducedMotion}
            hexBloomColor={liveState.hexBloomColor}
            logoColor={liveState.logoColor}
          />
        </div>
      </div>

      {showDesignLabel && liveState.active && (
        <div className="pointer-events-none absolute inset-x-0 bottom-10 flex justify-center px-6">
          <p
            className="font-[family-name:var(--font-orbitron)] text-xs uppercase tracking-[0.45em] text-white/70"
            style={{ textShadow: labelGlow }}
          >
            {STATE_DESIGN_TO_OPERATOR[liveState.design]}
          </p>
        </div>
      )}

      {!liveState.active && (
        <div className="absolute inset-0 bg-black" aria-hidden="true" />
      )}
    </div>
  );
}
