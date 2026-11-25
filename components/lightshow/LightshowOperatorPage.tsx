"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AudienceExperience from "@/components/lightshow/AudienceExperience";
import BeatDetector from "@/components/lightshow/BeatDetector";
import OperatorControls from "@/components/lightshow/OperatorControls";
import {
  DEFAULT_INPUT_GAIN,
  DEFAULT_NOISE_GATE,
  emergencyStopLightshow,
  writeLightshowState,
  type AudioInputDevice,
} from "@/hooks/useBeatDetection";
import { useHasMounted } from "@/hooks/useHasMounted";
import { useLightshowState } from "@/hooks/useLightshowState";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { LightshowDesign, LogoPlasmaColor } from "@/lib/lightshow/types";

const OPERATOR_PIN = process.env.NEXT_PUBLIC_OPERATOR_PIN ?? "4242";

export default function LightshowOperatorPage() {
  const hasMounted = useHasMounted();
  const [authenticated, setAuthenticated] = useState(false);
  const { state, meta } = useLightshowState({ includeAudienceCount: authenticated });
  const { reducedMotion } = useReducedMotion();
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [design, setDesign] = useState<LightshowDesign>("radial");
  const [active, setActive] = useState(false);
  const [manualEnergy, setManualEnergy] = useState(40);
  const [manualMode, setManualMode] = useState(true);
  const [audioEnergy, setAudioEnergy] = useState(0);
  const [bassEnergy, setBassEnergy] = useState(0);
  const [leftEnergy, setLeftEnergy] = useState(0);
  const [rightEnergy, setRightEnergy] = useState(0);
  const [channelCount, setChannelCount] = useState(2);
  const [monitorAudio, setMonitorAudio] = useState(false);
  const [pitchClass, setPitchClass] = useState(-1);
  const [pitchHeight, setPitchHeight] = useState(0.5);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [bpm, setBpm] = useState(120);
  const [hexBloomColor, setHexBloomColor] = useState<string>(state.hexBloomColor ?? "#FF6010");
  const [logoColor, setLogoColor] = useState<LogoPlasmaColor>(state.logoColor ?? "blue");

  useEffect(() => {
    if (state.hexBloomColor) {
      setHexBloomColor(state.hexBloomColor);
    }
  }, [state.hexBloomColor]);

  useEffect(() => {
    if (state.logoColor) {
      setLogoColor(state.logoColor);
    }
  }, [state.logoColor]);

  // Audio Input / Line-In state
  const [devices, setDevices] = useState<AudioInputDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [activeDeviceLabel, setActiveDeviceLabel] = useState<string | null>(null);
  const [inputGain, setInputGain] = useState(DEFAULT_INPUT_GAIN);
  const [noiseGate, setNoiseGate] = useState(DEFAULT_NOISE_GATE);
  const refreshDevicesRef = useRef<((requestPermission?: boolean) => Promise<void>) | null>(null);

  const handlePinSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (pin === OPERATOR_PIN) {
      setAuthenticated(true);
      setPinError(null);
      return;
    }
    setPinError("Invalid operator PIN.");
  };

  const handleDevicesChange = useCallback(
    (
      nextDevices: AudioInputDevice[],
      nextActiveLabel: string | null,
      refreshFn: (requestPermission?: boolean) => Promise<void>,
    ) => {
      setDevices(nextDevices);
      setActiveDeviceLabel(nextActiveLabel);
      refreshDevicesRef.current = refreshFn;
    },
    [],
  );

  const handleDeviceSelect = useCallback(
    (deviceId: string) => {
      setSelectedDeviceId(deviceId);
      const chosen = devices.find((d) => d.deviceId === deviceId);
      if (chosen?.isLineIn) {
        setInputGain(1.3);
        setNoiseGate(5);
      }
    },
    [devices],
  );

  const syncState = useCallback(
    async (partial: {
      design?: LightshowDesign;
      active?: boolean;
      hexBloomColor?: string;
      logoColor?: LogoPlasmaColor;
    }) => {
      const nextDesign = partial.design ?? design;
      const nextActive = partial.active ?? active;
      const nextColor = partial.hexBloomColor ?? hexBloomColor;
      const nextLogoColor = partial.logoColor ?? logoColor;
      const currentEnergy = manualMode ? manualEnergy : audioEnergy;

      await writeLightshowState({
        design: nextDesign,
        active: nextActive,
        hexBloomColor: nextColor,
        logoColor: nextLogoColor,
        effect: nextActive ? "portal" : "idle",
        energy: currentEnergy,
        bassEnergy,
        leftEnergy: manualMode ? manualEnergy : leftEnergy,
        rightEnergy: manualMode ? manualEnergy : rightEnergy,
        stereoChannels: 2,
        pitchClass,
        pitchHeight,
      });
    },
    [active, audioEnergy, bassEnergy, design, hexBloomColor, leftEnergy, logoColor, manualEnergy, manualMode, pitchClass, pitchHeight, rightEnergy],
  );

  if (!authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#030308] px-6 text-white">
        <div className="w-full max-w-md rounded border border-white/10 bg-black/40 p-8">
          <p className="font-[family-name:var(--font-orbitron)] text-[10px] uppercase tracking-[0.35em] text-blue-300/75">
            Show Control Access
          </p>
          <h1 className="mt-3 font-[family-name:var(--font-orbitron)] text-2xl uppercase tracking-[0.18em]">
            Enter PIN
          </h1>

          {!hasMounted ? (
            <>
              <div
                aria-hidden="true"
                className="mt-6 h-12 rounded border border-white/15 bg-black/60"
              />
              <div
                aria-hidden="true"
                className="mt-6 h-12 rounded border border-blue-400/40 bg-blue-500/10"
              />
            </>
          ) : (
            <form onSubmit={handlePinSubmit}>
              <input
                type="password"
                inputMode="numeric"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                className="mt-6 w-full rounded border border-white/15 bg-black px-4 py-3 text-white outline-none"
                placeholder="Operator PIN"
                autoComplete="off"
              />
              {pinError && <p className="mt-3 text-sm text-red-300">{pinError}</p>}
              <button
                type="submit"
                className="mt-6 w-full rounded border border-blue-400/50 bg-blue-500/15 px-4 py-3 font-[family-name:var(--font-orbitron)] text-xs uppercase tracking-[0.28em] text-blue-100 transition hover:bg-blue-500/25 hover:shadow-[0_0_16px_rgba(59,130,246,0.3)]"
              >
                Unlock Panel
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const previewState = {
    ...state,
    design,
    active,
    hexBloomColor,
    logoColor,
    energy: manualMode ? manualEnergy : audioEnergy,
    bassEnergy,
    leftEnergy: manualMode ? manualEnergy : leftEnergy,
    rightEnergy: manualMode ? manualEnergy : rightEnergy,
    stereoChannels: 2,
    pitchClass,
    pitchHeight,
  };

  return (
    <div className="min-h-screen bg-[#030308] text-white">
      <div className="mx-auto grid min-h-screen max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="rounded border border-white/10 bg-black/35 p-5">
          <OperatorControls
            design={design}
            active={active}
            manualEnergy={manualEnergy}
            manualMode={manualMode}
            bpm={bpm}
            audienceCount={meta.audienceCount}
            audioEnergy={audioEnergy}
            bassEnergy={bassEnergy}
            leftEnergy={leftEnergy}
            rightEnergy={rightEnergy}
            channelCount={channelCount}
            monitorAudio={monitorAudio}
            audioError={audioError}
            devices={devices}
            selectedDeviceId={selectedDeviceId}
            activeDeviceLabel={activeDeviceLabel}
            inputGain={inputGain}
            noiseGate={noiseGate}
            hexBloomColor={hexBloomColor}
            onHexBloomColorChange={(nextColor) => {
              setHexBloomColor(nextColor);
              void syncState({ hexBloomColor: nextColor });
            }}
            logoColor={logoColor}
            onLogoColorChange={(nextLogoColor) => {
              setLogoColor(nextLogoColor);
              void syncState({ logoColor: nextLogoColor });
            }}
            onDesignChange={(nextDesign) => {
              setDesign(nextDesign);
              void syncState({ design: nextDesign });
            }}
            onActiveChange={(nextActive) => {
              setActive(nextActive);
              void syncState({ active: nextActive });
            }}
            onManualEnergyChange={setManualEnergy}
            onManualModeChange={setManualMode}
            onBpmChange={setBpm}
            onDeviceChange={handleDeviceSelect}
            onRefreshDevices={() => {
              void refreshDevicesRef.current?.(true);
            }}
            onInputGainChange={setInputGain}
            onNoiseGateChange={setNoiseGate}
            onMonitorAudioChange={setMonitorAudio}
            onEmergencyStop={() => {
              setActive(false);
              void emergencyStopLightshow();
            }}
          />
        </div>

        <div className="flex min-h-[70vh] flex-col gap-4">
          <div className="flex items-center justify-between px-1">
            <p className="font-[family-name:var(--font-orbitron)] text-[10px] uppercase tracking-[0.28em] text-white/45">
              Live Preview
            </p>
            <p className="font-[family-name:var(--font-orbitron)] text-xs uppercase tracking-[0.2em] text-blue-200">
              {meta.audienceCount} phones live
            </p>
          </div>
          <div className="relative min-h-[520px] flex-1 overflow-hidden rounded border border-white/10 bg-black">
            <AudienceExperience
              state={previewState}
              reducedMotion={reducedMotion}
              showDesignLabel
              preview
              smooth={false}
              bpm={bpm}
              manualMode={manualMode}
              manualEnergy={manualEnergy}
              pitchClass={pitchClass}
              pitchHeight={pitchHeight}
            />
          </div>
        </div>
      </div>

      <BeatDetector
        enabled={authenticated}
        design={design}
        hexBloomColor={hexBloomColor}
        logoColor={logoColor}
        manualEnergy={manualEnergy}
        manualMode={manualMode}
        active={active}
        deviceId={selectedDeviceId}
        inputGain={inputGain}
        noiseGate={noiseGate}
        monitorAudio={monitorAudio}
        onEnergyChange={(
          energy,
          bass,
          nextPitchClass,
          nextPitchHeight,
          nextLeft,
          nextRight,
          nextChannels,
        ) => {
          setAudioEnergy(energy);
          setBassEnergy(bass);
          setPitchClass(nextPitchClass);
          setPitchHeight(nextPitchHeight);
          setLeftEnergy(nextLeft);
          setRightEnergy(nextRight);
          setChannelCount(nextChannels);
        }}
        onError={setAudioError}
        onDevicesChange={handleDevicesChange}
      />
    </div>
  );
}
