import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
  Camera,
  Compass,
  DoorOpen,
  Droplets,
  Eye,
  Maximize2,
  Minimize2,
  Radio,
  RotateCcw,
  Settings,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PassengerPanel } from './components/PassengerPanel';
import { TimetableModal } from './components/TimetableModal';
import { TouchControls } from './components/TouchControls';
import { RailwaySimulatorEngine } from './sim/game';
import {
  CameraViewMode,
  GameSettings,
  GraphicsQuality,
  ReverserMode,
  SimulatorHudState,
} from './sim/types';

const STORAGE_KEY = 'ires_settings_v2';

const DEFAULT_SETTINGS: GameSettings = {
  quality: 'medium',
  lookSensitivity: 0.0042,
  masterVolume: 0.75,
  announcementsEnabled: true,
};

function loadSavedSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const quality: GraphicsQuality =
      parsed.quality === 'low' ||
      parsed.quality === 'medium' ||
      parsed.quality === 'high'
        ? parsed.quality
        : 'medium';
    const lookSensitivity =
      typeof parsed.lookSensitivity === 'number' &&
      parsed.lookSensitivity >= 0.0015 &&
      parsed.lookSensitivity <= 0.01
        ? parsed.lookSensitivity
        : DEFAULT_SETTINGS.lookSensitivity;
    const masterVolume =
      typeof parsed.masterVolume === 'number' &&
      parsed.masterVolume >= 0 &&
      parsed.masterVolume <= 1
        ? parsed.masterVolume
        : DEFAULT_SETTINGS.masterVolume;
    const announcementsEnabled =
      typeof parsed.announcementsEnabled === 'boolean'
        ? parsed.announcementsEnabled
        : DEFAULT_SETTINGS.announcementsEnabled;
    return { quality, lookSensitivity, masterVolume, announcementsEnabled };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function formatShortReverser(r: ReverserMode): string {
  switch (r) {
    case 'reverse':
      return 'REV';
    case 'neutral':
      return 'NEUT';
    case 'forward':
      return 'FWD';
  }
}

function formatCameraLabel(mode: CameraViewMode): string {
  switch (mode) {
    case 'cabin':
      return 'Cab POV';
    case 'front':
      return 'Front Cam';
    case 'side':
      return 'Side Cam';
    case 'rear':
      return 'Rear Cam';
    case 'inspect':
      return 'Orbit View';
    case 'coach':
      return 'Coach';
    default:
      return 'Walk';
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RailwaySimulatorEngine | null>(null);
  const padPointerRef = useRef<{
    id: number;
    startY: number;
    kind: 'throttle' | 'brake' | 'horn' | 'tap';
  } | null>(null);

  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [phase, setPhase] = useState<'loading' | 'menu' | 'playing'>('loading');
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Preparing railway scene...');
  const [hud, setHud] = useState<SimulatorHudState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [timetableOpen, setTimetableOpen] = useState(false);
  const [passengerPanelOpen, setPassengerPanelOpen] = useState(false);
  const prevStopPhaseRef = useRef<'none' | 'boarding' | 'ready'>('none');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [orientationNotice, setOrientationNotice] = useState(false);
  const [portraitWarnDismissed, setPortraitWarnDismissed] = useState(false);

  // Initialize Three.js simulator engine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RailwaySimulatorEngine(container, settings, {
      onProgress: (percent, label) => {
        setLoadProgress(percent);
        setLoadLabel(label);
        if (percent >= 100) {
          window.setTimeout(() => {
            setPhase((prev) => (prev === 'loading' ? 'menu' : prev));
          }, 260);
        }
      },
      onHudUpdate: (nextHud) => {
        setHud(nextHud);
        if (
          nextHud.stationStopPhase === 'boarding' &&
          prevStopPhaseRef.current !== 'boarding'
        ) {
          setPassengerPanelOpen(true);
        }
        prevStopPhaseRef.current = nextHud.stationStopPhase;
      },
      onOpenTimetable: () => setTimetableOpen(true),
      onContextLost: (lost) => setContextLost(lost),
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist & push settings updates to running engine
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
    engineRef.current?.applySettings(settings);
  }, [settings]);

  // Escape key closes open modals cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setTimetableOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Track fullscreen & mobile portrait orientation state
  useEffect(() => {
    const checkState = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      const isNarrowPortrait =
        window.innerWidth < window.innerHeight && window.innerWidth < 768;
      setOrientationNotice(isNarrowPortrait);
    };
    checkState();
    document.addEventListener('fullscreenchange', checkState);
    window.addEventListener('resize', checkState);
    window.addEventListener('orientationchange', checkState);
    return () => {
      document.removeEventListener('fullscreenchange', checkState);
      window.removeEventListener('resize', checkState);
      window.removeEventListener('orientationchange', checkState);
    };
  }, []);

  const requestFullscreenAndLandscape = async () => {
    try {
      const el = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          await el.requestFullscreen();
        } else if (el.webkitRequestFullscreen) {
          await el.webkitRequestFullscreen();
        }
      }
    } catch {
      // Fullscreen may be blocked in embedded frames; continue seamlessly
    }

    try {
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: string) => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape');
      }
    } catch {
      // Orientation lock only works in supported fullscreen mobile contexts
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await requestFullscreenAndLandscape();
      }
    } catch {
      // Ignore browser restriction
    }
  };

  const handleStartJourney = async () => {
    engineRef.current?.resumeAudio();
    await requestFullscreenAndLandscape();
    engineRef.current?.startWalking();
    setSettingsOpen(false);
    setTimetableOpen(false);
    setPhase('playing');
  };

  const handleRestartJourney = () => {
    setTimetableOpen(false);
    engineRef.current?.resetJourney();
  };

  const updateQuality = (quality: GraphicsQuality) => {
    setSettings((prev) => ({ ...prev, quality }));
  };

  const toggleMute = () => {
    setSettings((prev) => ({
      ...prev,
      masterVolume: prev.masterVolume > 0.02 ? 0 : 0.75,
    }));
  };

  // Right-side Crosshair Operate Pad handlers (controls whichever 3D object the center crosshair aims at)
  const handleOperatePadDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const kind = engineRef.current?.beginAimedControl();
    if (kind) {
      padPointerRef.current = { id: e.pointerId, startY: e.clientY, kind };
    }
  };

  const handleOperatePadMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = padPointerRef.current;
    if (!active || active.id !== e.pointerId) return;
    e.stopPropagation();
    if (active.kind === 'throttle' || active.kind === 'brake') {
      engineRef.current?.dragActiveControl(e.clientY - active.startY);
    }
  };

  const handleOperatePadUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = padPointerRef.current;
    if (!active || active.id !== e.pointerId) return;
    e.stopPropagation();
    padPointerRef.current = null;
    engineRef.current?.endControlInteraction();
  };

  const isMuted = settings.masterVolume <= 0.02;
  const inCabin = hud?.playerMode === 'cabin';
  const inCoach = hud?.playerMode === 'coach';
  const isInspect = hud?.playerMode === 'inspect';
  const inExteriorDrive =
    hud?.playerMode === 'front' ||
    hud?.playerMode === 'rear' ||
    hud?.playerMode === 'side';
  const inTrainOps = inCabin || inExteriorDrive;
  const doorSummary = hud
    ? hud.leftDoorsOpen && hud.rightDoorsOpen
      ? 'BOTH OPEN'
      : hud.leftDoorsOpen
      ? 'LEFT OPEN'
      : hud.rightDoorsOpen
      ? 'RIGHT OPEN'
      : 'CLOSED'
    : 'CLOSED';

  const signalDotColor =
    hud?.signalAspect === 'red'
      ? 'bg-red-500'
      : hud?.signalAspect === 'yellow'
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  const signalTextColor =
    hud?.signalAspect === 'red'
      ? 'text-red-400'
      : hud?.signalAspect === 'yellow'
      ? 'text-amber-300'
      : 'text-emerald-300';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0f1419] text-slate-100 select-none">
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 z-0" />

      {/* WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#0f1419]/95 p-6 text-center">
          <div className="max-w-md space-y-3">
            <h2 className="font-display text-xl font-bold text-white">
              Graphics Context Paused
            </h2>
            <p className="text-sm text-slate-300">
              Your device temporarily reclaimed WebGL resources. Waiting for automatic restoration.
            </p>
          </div>
        </div>
      )}

      {/* Loading Screen */}
      {phase === 'loading' && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#0f1419] px-6">
          <div className="w-full max-w-md space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium tracking-wide text-amber-400">
                Agra Central – Jhansi Junction · 5-Station Corridor
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Indian Railway Engineer Simulator
              </h1>
            </div>

            <div className="space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-amber-500 transition-all duration-200"
                  style={{ width: `${loadProgress}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{loadLabel}</span>
                <span className="font-mono-tabular">{loadProgress}%</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Starting Menu Screen */}
      {phase === 'menu' && (
        <div className="absolute inset-0 z-30 flex items-center bg-gradient-to-r from-[#0f1419]/92 via-[#0f1419]/75 to-[#0f1419]/30 px-6 sm:px-12 py-6">
          <div className="w-full max-w-xl space-y-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-400">
                <span>Agra Central (PF 1)</span>
                <span aria-hidden="true">·</span>
                <span>Electric Locomotive Duty</span>
              </div>
              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.08]">
                Indian Railway Engineer Simulator
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-lg leading-relaxed">
                Start on Platform 1 at Agra Central, walk up to the idling electric locomotive, board the driver&apos;s cabin, and operate physical 3D levers, brakes, signals, and doors across 5 stations.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleStartJourney}
                className="min-h-[46px] px-7 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-base tracking-tight transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Start Journey
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen((v) => !v)}
                className="min-h-[46px] px-4 py-3 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-white/15 text-slate-100 text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Settings className="w-4 h-4" />
                <span>Graphics &amp; Sound</span>
              </button>
            </div>

            {/* Inline Quality Bar on Start Menu */}
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-300">
              <span className="font-medium text-slate-400">Graphics Quality:</span>
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-900/90 border border-white/10">
                {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => updateQuality(q)}
                    className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      settings.quality === q
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Station: Left joystick to walk · Swipe to look</span>
              <span aria-hidden="true">·</span>
              <span>Cabin: Aim crosshair at 3D levers to operate</span>
            </div>
          </div>
        </div>
      )}

      {/* Active Gameplay HUD (Minimalist >= 85% unobstructed canvas) */}
      {phase === 'playing' && hud && (
        <>
          <TouchControls
            mode={hud.playerMode === 'preview' ? 'walking' : hud.playerMode}
            onMove={(x, y) => engineRef.current?.setMoveInput(x, y)}
            onLookDelta={(dx, dy) => engineRef.current?.addLookDelta(dx, dy)}
            onInspectZoom={(deltaDist) =>
              engineRef.current?.addInspectZoom(deltaDist)
            }
            onPointerInteractStart={(clientX, clientY) =>
              engineRef.current?.tryBeginControlAtClientPoint(clientX, clientY) ?? null
            }
            onPointerInteractDrag={(dy) =>
              engineRef.current?.dragActiveControl(dy)
            }
            onPointerInteractEnd={() =>
              engineRef.current?.endControlInteraction()
            }
          />

          {/* Single Crisp Central Aiming Crosshair + Inline Control Tooltip (Cabin mode only) */}
          {inCabin && !settingsOpen && !timetableOpen && !hud.incident && (
            <div
              aria-hidden="true"
              className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none"
            >
              <div className="relative flex items-center justify-center">
                <span
                  className={`w-1.5 h-1.5 rounded-full transition-transform ${
                    hud.aimedControl
                      ? 'bg-amber-400 ring-4 ring-amber-400/25 scale-125'
                      : 'bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.85)]'
                  }`}
                />
                {hud.aimedControl && (
                  <>
                    <span className="absolute w-6 h-6 rounded-full border border-amber-400/80" />
                    <div className="absolute left-6 top-1/2 -translate-y-1/2 whitespace-nowrap px-2 py-1 rounded bg-[#0c1118]/88 border border-amber-400/45 text-[11px] font-medium text-white shadow-lg flex items-center gap-1.5">
                      <span className="font-mono-tabular font-bold text-amber-400">
                        {hud.aimedControl.symbol}
                      </span>
                      <span>{hud.aimedControl.name}</span>
                      <span className="font-mono-tabular text-amber-200">
                        {hud.aimedControl.valueText}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Top Bar */}
          <div className="absolute top-2.5 left-3 right-3 z-20 flex items-start justify-between gap-2 pointer-events-none">
            {/* Top-Left Compact Telemetry Line */}
            <div className="px-3 py-1.5 rounded-lg bg-[#0c1118]/78 border border-white/15 pointer-events-auto max-w-[60vw]">
              {inTrainOps ? (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] sm:text-xs font-mono-tabular">
                  <span className="inline-flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${signalDotColor}`} />
                    <span className={`font-semibold uppercase ${signalTextColor}`}>
                      {hud.signalAspect}
                    </span>
                  </span>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-200">
                    {hud.nextSignalDistM > 0 ? `${hud.nextSignalDistM} m` : 'CLEAR'}
                  </span>
                  <span className="text-slate-600">|</span>
                  <span
                    className={
                      hud.leftDoorsOpen || hud.rightDoorsOpen
                        ? 'text-amber-300 font-semibold'
                        : 'text-emerald-300'
                    }
                  >
                    DOORS {doorSummary}
                  </span>
                  {inExteriorDrive && (
                    <>
                      <span className="text-slate-600 hidden sm:inline">|</span>
                      <span className="text-sky-300 hidden sm:inline">
                        {formatCameraLabel(hud.playerMode)}
                      </span>
                    </>
                  )}
                </div>
              ) : inCoach ? (
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-100">
                  <span className="font-display font-bold text-amber-400">
                    {hud.locationLabel}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-xs text-emerald-300">
                    {hud.activeCoachIndex !== null
                      ? `${hud.passengerStats.coachOccupancies[hud.activeCoachIndex] ?? 0}/${hud.passengerStats.coachCapacity} Seated`
                      : ''}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-xs text-slate-300">
                    {hud.inGameTimeStr}
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-100">
                  <span className="font-display font-bold text-amber-400">
                    {hud.locationLabel}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="font-mono-tabular text-slate-300">
                    {hud.inGameTimeStr}
                  </span>
                  <span className="text-slate-500">·</span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs">
                    <span className={`w-2 h-2 rounded-full ${signalDotColor}`} />
                    <span className={`uppercase ${signalTextColor}`}>
                      {hud.signalAspect}
                    </span>
                  </span>
                </div>
              )}
            </div>

            {/* Top-Right Compact Action Controls */}
            <div className="flex flex-wrap items-center justify-end gap-1.5 pointer-events-auto">
              <div className="px-2.5 min-h-[38px] rounded-lg bg-[#0c1118]/78 border border-white/15 flex items-center text-[11px] font-mono-tabular text-amber-300 font-semibold">
                {hud.score} pts
              </div>

              {(inTrainOps || isInspect) && (
                <>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.cycleCameraMode()}
                    title="Cycle Camera View"
                    className="min-h-[38px] px-2.5 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5 text-sky-400" />
                    <span className="hidden sm:inline">
                      {formatCameraLabel(hud.playerMode)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.addInspectZoom(-2.4)}
                    title="Zoom In"
                    aria-label="Zoom In"
                    className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.addInspectZoom(2.4)}
                    title="Zoom Out"
                    aria-label="Zoom Out"
                    className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                </>
              )}

              {inTrainOps && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.exitCabin()}
                  title="Exit Cab to Platform"
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <DoorOpen className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">Exit Cab</span>
                </button>
              )}

              {inCabin && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.resetCabinView()}
                  title="Center Cabin View"
                  aria-label="Center Cabin View"
                  className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <Compass className="w-4 h-4" />
                </button>
              )}

              {inCoach && (
                <button
                  type="button"
                  onClick={() => engineRef.current?.exitCoach()}
                  title="Exit Coach to Platform"
                  className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    hud.canExitCoach
                      ? 'bg-amber-500 border-amber-400 text-slate-950'
                      : 'bg-[#0c1118]/78 hover:bg-slate-800 border-white/15 text-slate-100'
                  }`}
                >
                  <DoorOpen className="w-4 h-4" />
                  <span className="hidden sm:inline">Exit Coach</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPassengerPanelOpen((v) => !v)}
                title="Passenger Movement"
                aria-label="Toggle Passenger Movement Panel"
                className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  passengerPanelOpen
                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                    : 'bg-[#0c1118]/78 hover:bg-slate-800 border-white/15 text-slate-100'
                }`}
              >
                <Users className="w-4 h-4" />
                <span className="hidden md:inline font-mono-tabular">
                  {hud.passengerStats.remainingOnTrain}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setTimetableOpen(true)}
                title="Route Timetable"
                aria-label="Open Route Timetable"
                className="min-w-[38px] min-h-[38px] px-2.5 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer"
              >
                <CalendarClock className="w-4 h-4 text-sky-400" />
                <span className="hidden md:inline">Timetable</span>
              </button>

              <button
                type="button"
                onClick={toggleMute}
                title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-red-400" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              {!inTrainOps && !inCoach && (
                <>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleInspectMode()}
                    title={isInspect ? 'Return to Walking' : 'Inspect Train Exterior'}
                    className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                      isInspect
                        ? 'bg-amber-500 border-amber-400 text-slate-950'
                        : 'bg-[#0c1118]/78 hover:bg-slate-800 border-white/15 text-slate-100'
                    }`}
                  >
                    <Eye className="w-4 h-4" />
                    <span className="hidden sm:inline">
                      {isInspect ? 'Walk' : 'Inspect'}
                    </span>
                  </button>

                  {!isInspect && (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.startWalking()}
                      title="Return to Platform 1 Spawn"
                      aria-label="Return to Platform 1 Spawn"
                      className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
                className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Settings"
                aria-label="Open Settings"
                className="min-w-[38px] min-h-[38px] px-2 rounded-lg bg-[#0c1118]/78 hover:bg-slate-800 border border-white/15 text-slate-100 flex items-center justify-center cursor-pointer"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Passenger Movement Panel */}
          {passengerPanelOpen && !settingsOpen && !timetableOpen && !hud.incident && (
            <div className="absolute top-14 left-3 z-20 pointer-events-none">
              <PassengerPanel
                stats={hud.passengerStats}
                stationStopPhase={hud.stationStopPhase}
                boardingSecondsLeft={hud.boardingSecondsLeft}
                activeCoachIndex={hud.activeCoachIndex}
                onClose={() => setPassengerPanelOpen(false)}
              />
            </div>
          )}

          {/* Top-Center Single Compact Station / Safety / Crossing Alert Pill */}
          {(hud.emergencyBrakeActive ||
            hud.whistlePrompt ||
            hud.crossingAlert ||
            hud.alertMessage ||
            hud.lastAnnouncement ||
            (inTrainOps &&
              (hud.stopMarkerOffsetM !== null || hud.stationStopPhase === 'boarding'))) && (
            <div className="absolute top-13 left-1/2 -translate-x-1/2 z-20 pointer-events-none max-w-md w-[88vw] flex justify-center">
              {hud.emergencyBrakeActive ? (
                <div className="px-3 py-1 rounded-lg bg-red-950/90 border border-red-400/60 text-red-100 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  <span>EMERGENCY BRAKE ACTIVE · Tap Reset E-BRK to restore</span>
                </div>
              ) : hud.whistlePrompt ? (
                <div className="px-3 py-1 rounded-lg bg-amber-950/90 border border-amber-400/60 text-amber-100 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>W/L WHISTLE BOARD · Blow Horn (+50 pts)</span>
                </div>
              ) : hud.crossingAlert ? (
                <div className="px-3 py-1 rounded-lg bg-[#0c1118]/85 border border-amber-400/45 text-amber-200 text-xs font-medium">
                  {hud.crossingAlert}
                </div>
              ) : hud.alertMessage ? (
                <div className="px-3 py-1 rounded-lg bg-amber-950/88 border border-amber-400/50 text-amber-200 text-xs font-medium flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{hud.alertMessage}</span>
                </div>
              ) : hud.lastAnnouncement ? (
                <div className="px-3 py-1 rounded-lg bg-[#0c1118]/80 border border-sky-400/30 text-sky-100 text-[11px] flex items-center gap-2">
                  <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{hud.lastAnnouncement}</span>
                </div>
              ) : hud.stationStopPhase === 'boarding' ? (
                <div className="px-3 py-1 rounded-lg bg-[#0c1118]/80 border border-emerald-400/40 text-emerald-200 text-xs font-mono-tabular">
                  {hud.nextStationName} · Boarding {hud.boardingSecondsLeft}s
                </div>
              ) : hud.stopMarkerOffsetM !== null ? (
                <div className="px-3 py-1 rounded-lg bg-[#0c1118]/80 border border-white/15 text-slate-200 text-xs font-mono-tabular">
                  {hud.nextStationName} · STOP{' '}
                  <span className="text-amber-300 font-semibold">
                    {hud.stopMarkerOffsetM >= 0 ? '+' : ''}
                    {hud.stopMarkerOffsetM}m
                  </span>
                </div>
              ) : null}
            </div>
          )}

          {/* Right-Side Aimed 3D Control Name, Symbol & Crosshair Interaction Pad (Cabin mode) */}
          {inCabin && hud.aimedControl && !hud.incident && (
            <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-44 sm:w-48 rounded-xl bg-[#0c1118]/85 border border-amber-400/45 p-3 space-y-2 pointer-events-auto">
              <div className="flex items-center justify-between gap-2">
                <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono-tabular text-[11px] font-bold">
                  {hud.aimedControl.symbol}
                </span>
                <span className="font-mono-tabular text-xs font-bold text-amber-300">
                  {hud.aimedControl.valueText}
                </span>
              </div>

              <div>
                <div className="text-xs sm:text-sm font-display font-bold text-white leading-tight">
                  {hud.aimedControl.name}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {hud.aimedControl.hint}
                </div>
              </div>

              <button
                type="button"
                onPointerDown={handleOperatePadDown}
                onPointerMove={handleOperatePadMove}
                onPointerUp={handleOperatePadUp}
                onPointerCancel={handleOperatePadUp}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 active:bg-amber-500/40 border border-amber-400/60 text-amber-200 font-semibold text-xs touch-none cursor-pointer transition-colors"
              >
                {hud.aimedControl.interactionType === 'drag_vertical'
                  ? 'Press & Drag Up/Down'
                  : hud.aimedControl.interactionType === 'hold'
                  ? 'Hold to Operate'
                  : 'Tap to Operate'}
              </button>
            </div>
          )}

          {/* Distinct Bottom-Right Horn & Deliberate Emergency Brake Controls (Train Driving Views) */}
          {inTrainOps && !hud.incident && (
            <div className="absolute bottom-16 right-3 z-20 flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  engineRef.current?.soundHornFromHud(true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  engineRef.current?.soundHornFromHud(false);
                }}
                onPointerCancel={() => engineRef.current?.soundHornFromHud(false)}
                className={`min-h-[42px] px-3 rounded-lg border text-xs font-display font-bold tracking-wide cursor-pointer touch-none transition-colors ${
                  hud.whistlePrompt
                    ? 'bg-amber-500 border-amber-300 text-slate-950'
                    : 'bg-[#0c1118]/82 hover:bg-slate-800 border-white/15 text-slate-100'
                }`}
              >
                HORN
              </button>

              <button
                type="button"
                onClick={() =>
                  engineRef.current?.triggerEmergencyBrake(!hud.emergencyBrakeActive)
                }
                className={`min-h-[42px] px-3.5 rounded-lg border text-xs font-display font-bold tracking-wide cursor-pointer transition-colors ${
                  hud.emergencyBrakeActive
                    ? 'bg-red-600 hover:bg-red-500 border-red-300 text-white'
                    : 'bg-red-950/88 hover:bg-red-800 border-red-500/70 text-red-200'
                }`}
              >
                {hud.emergencyBrakeActive ? 'RESET E-BRK' : 'E-BRK'}
              </button>
            </div>
          )}

          {/* Walking / Coach / Inspection Contextual Prompt */}
          {!inTrainOps && (
            <div className="absolute bottom-5 right-4 z-20 pointer-events-auto flex flex-col items-end gap-2">
              {inCoach ? (
                hud.canExitCoach ? (
                  <button
                    type="button"
                    onClick={() => engineRef.current?.exitCoach()}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
                  >
                    <DoorOpen className="w-5 h-5" />
                    <span>
                      Exit Coach{' '}
                      {hud.activeCoachIndex !== null
                        ? `B${hud.activeCoachIndex + 1}`
                        : ''}
                    </span>
                  </button>
                ) : (
                  <div className="px-3.5 py-2 rounded-lg bg-[#0c1118]/80 border border-white/15 text-xs text-slate-300">
                    Walk along the aisle to an open coach door to exit
                  </div>
                )
              ) : isInspect ? (
                <div className="px-3.5 py-2 rounded-lg bg-[#0c1118]/80 border border-amber-400/35 text-xs text-slate-200">
                  Drag to orbit · Pinch or scroll to zoom
                </div>
              ) : (
                <>
                  {hud.elevatorPrompt && (
                    <button
                      type="button"
                      disabled={hud.elevatorPrompt.isMoving}
                      onClick={() => engineRef.current?.interactElevator()}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:bg-slate-700 disabled:text-slate-300 text-slate-950 font-display font-bold text-sm flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
                    >
                      <ArrowUpDown className="w-4 h-4" />
                      <span>{hud.elevatorPrompt.label}</span>
                      <span className="font-mono-tabular text-[11px] opacity-80">
                        ({hud.elevatorPrompt.floorLabel})
                      </span>
                    </button>
                  )}

                  {hud.canEnterCoach !== null && (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.enterCoach()}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
                    >
                      <DoorOpen className="w-4 h-4" />
                      <span>Board Coach B{hud.canEnterCoach + 1}</span>
                    </button>
                  )}

                  {hud.canEnterCabin && (
                    <button
                      type="button"
                      onClick={() => engineRef.current?.enterCabin()}
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center gap-2 shadow-xl cursor-pointer transition-colors"
                    >
                      <DoorOpen className="w-5 h-5" />
                      <span>Enter Driver Cabin</span>
                    </button>
                  )}

                  {!hud.elevatorPrompt &&
                    hud.canEnterCoach === null &&
                    !hud.canEnterCabin && (
                      <div className="px-3.5 py-2 rounded-lg bg-[#0c1118]/78 border border-white/15 text-xs text-slate-300">
                        Walk to the locomotive cab, open coach doors, or station elevators
                      </div>
                    )}
                </>
              )}
            </div>
          )}

          {/* Slim 4-Group Telemetry Strip (Cab & Exterior Driving Views) */}
          {inTrainOps && (
            <div className="absolute bottom-2 left-3 right-3 z-20 pointer-events-none flex justify-center">
              <div className="w-full max-w-4xl px-3.5 py-1.5 rounded-xl bg-[#0c1118]/78 border border-white/15 pointer-events-auto">
                {hud.instabilityPct > 8 && (
                  <div className="mb-1 flex items-center gap-2 text-[10px] font-mono-tabular">
                    <span className="text-red-400 font-semibold uppercase">
                      Curve Instability {hud.instabilityPct}%
                    </span>
                    <div className="flex-1 h-1 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          hud.instabilityPct > 60 ? 'bg-red-500' : 'bg-amber-400'
                        }`}
                        style={{ width: `${hud.instabilityPct}%` }}
                      />
                    </div>
                    <span className="text-slate-300">Curve {hud.curveLimitKmh} km/h</span>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-[11px] font-mono-tabular items-center">
                  {/* Group 1: Speed / Limit */}
                  <div>
                    <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                      Speed / Limit
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`font-bold text-xs ${
                          hud.speedKmh > hud.speedInfo.currentLimitKmh + 4
                            ? 'text-red-400'
                            : 'text-white'
                        }`}
                      >
                        {hud.speedKmh}
                      </span>
                      <span className="text-slate-400">
                        / {hud.speedInfo.currentLimitKmh} km/h
                      </span>
                      {hud.speedInfo.upcomingLimitKmh !== null &&
                        hud.speedInfo.upcomingDistM !== null && (
                          <span className="text-amber-300 text-[10px]">
                            ▼{hud.speedInfo.upcomingLimitKmh} ({hud.speedInfo.upcomingDistM}m)
                          </span>
                        )}
                    </div>
                  </div>

                  {/* Group 2: Power & Brake */}
                  <div>
                    <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                      PWR / BRK
                    </div>
                    <div className="text-slate-200">
                      <span className="text-amber-300 font-semibold">
                        {hud.enginePowerPct}%
                      </span>
                      <span className="text-slate-500"> · </span>
                      <span className="text-sky-300 font-semibold">
                        BRK {hud.brakeAppliedPct}%
                      </span>
                      <span className="text-slate-400 hidden md:inline">
                        {' '}
                        ({hud.brakePressureBar.toFixed(1)}b)
                      </span>
                    </div>
                  </div>

                  {/* Group 3: Reverser + Wiper & Pantograph */}
                  <div className="flex items-center gap-1.5">
                    <div>
                      <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                        Dir / Cab
                      </div>
                      <div className="text-sky-300 font-bold">
                        {formatShortReverser(hud.reverser)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleWiper()}
                      title="Toggle Windshield Wipers"
                      className={`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                        hud.wiperActive
                          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
                          : 'bg-slate-900/70 border-white/15 text-slate-400 hover:text-white'
                      }`}
                    >
                      <Droplets className="w-3 h-3" />
                      <span>WPR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.togglePantograph()}
                      title="Toggle 25kV Pantograph"
                      className={`px-2 py-1 rounded border text-[10px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                        hud.pantographUp
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                          : 'bg-red-500/20 border-red-400/60 text-red-300'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      <span>25kV</span>
                    </button>
                  </div>

                  {/* Group 4: Clock / Next Station */}
                  <div>
                    <div className="text-[9px] text-slate-400 uppercase tracking-wider">
                      Clock / Next
                    </div>
                    <div className="text-slate-200 truncate">
                      <span>{hud.inGameTimeStr}</span>
                      <span className="text-slate-500"> · </span>
                      <span className="text-amber-300 font-semibold">
                        {hud.nextStationName} {hud.nextStationDistM}m
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Incident / Journey Completed Modal */}
      {phase === 'playing' && hud?.incident && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#090d12]/80 p-4">
          <div className="w-full max-w-md rounded-xl bg-[#141b22] border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <div
                className={`text-xs font-semibold uppercase tracking-wider ${
                  hud.incident.type === 'completed'
                    ? 'text-emerald-400'
                    : 'text-red-400'
                }`}
              >
                {hud.incident.type === 'completed'
                  ? 'Duty Completed'
                  : 'Safety Incident'}
              </div>
              <h2 className="font-display text-xl font-bold text-white">
                {hud.incident.title}
              </h2>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">
              {hud.incident.detail}
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setTimetableOpen(true)}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-100 text-sm font-semibold cursor-pointer"
              >
                View Timetable
              </button>
              <button
                type="button"
                onClick={handleRestartJourney}
                className="min-h-[44px] px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
              >
                Restart Journey
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Portrait Mode Fallback Banner */}
      {phase === 'playing' && orientationNotice && !portraitWarnDismissed && (
        <div className="absolute bottom-20 right-4 z-30 max-w-xs rounded-lg bg-[#0f1419]/92 border border-amber-500/40 p-3 text-xs text-slate-200 flex items-start gap-2.5">
          <div className="space-y-1">
            <p className="font-semibold text-amber-400">Landscape Recommended</p>
            <p className="text-slate-300">
              Rotate your device horizontally for the best cabin view and lever controls.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPortraitWarnDismissed(true)}
            aria-label="Dismiss orientation hint"
            className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 5-Station Route Timetable Modal */}
      {hud && (
        <TimetableModal
          open={timetableOpen}
          onClose={() => setTimetableOpen(false)}
          inGameTimeStr={hud.inGameTimeStr}
          currentDelayMin={hud.currentDelayMin}
          rows={hud.timetable}
        />
      )}

      {/* Settings Drawer / Modal */}
      {settingsOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0f1419]/80 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-auto rounded-xl bg-[#161d24] border border-white/15 p-5 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-white">
                Simulator Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close Settings"
                className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-slate-800 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Graphics Quality */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-300">
                Graphics Quality
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => updateQuality(q)}
                    className={`min-h-[42px] rounded-lg text-sm font-semibold capitalize border transition-colors cursor-pointer ${
                      settings.quality === q
                        ? 'bg-amber-500 border-amber-400 text-slate-950'
                        : 'bg-slate-800/80 border-white/10 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400">
                Medium balances shadows and smooth performance on Android Chrome.
              </p>
            </div>

            {/* Camera Look Sensitivity */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sens-slider" className="font-semibold text-slate-300">
                  Camera Look Sensitivity
                </label>
                <span className="font-mono-tabular text-amber-400">
                  {Math.round((settings.lookSensitivity / 0.0042) * 100)}%
                </span>
              </div>
              <input
                id="sens-slider"
                type="range"
                min={0.0018}
                max={0.0085}
                step={0.0003}
                value={settings.lookSensitivity}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    lookSensitivity: parseFloat(e.target.value),
                  }))
                }
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Master Audio Volume */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="vol-slider" className="font-semibold text-slate-300">
                  Sound Effects Volume
                </label>
                <span className="font-mono-tabular text-amber-400">
                  {Math.round(settings.masterVolume * 100)}%
                </span>
              </div>
              <input
                id="vol-slider"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.masterVolume}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    masterVolume: parseFloat(e.target.value),
                  }))
                }
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Spoken Announcements Toggle */}
            <div className="flex items-center justify-between gap-3 py-1">
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  Cab Radio Voice Announcements
                </div>
                <div className="text-[11px] text-slate-400">
                  Spoken signal, station &amp; delay alerts
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSettings((prev) => ({
                    ...prev,
                    announcementsEnabled: !prev.announcementsEnabled,
                  }))
                }
                className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                  settings.announcementsEnabled
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-slate-800 border-white/15 text-slate-400'
                }`}
              >
                {settings.announcementsEnabled ? 'Enabled' : 'Muted'}
              </button>
            </div>

            {/* Controls Reference */}
            <div className="rounded-lg bg-slate-900/80 border border-white/10 p-3 space-y-1.5 text-xs text-slate-300">
              <p className="font-semibold text-slate-100">Engineer Controls</p>
              <p>Station: Left joystick / WASD to walk · Drag to look · Use lifts or board open coaches</p>
              <p>Cabin: Aim the center crosshair at a 3D lever or switch, then drag or tap it (or use the Operate pad)</p>
              <p>Departure: Shift Reverser to FWD, release Brake to 0%, wait for Green signal, smoothly apply Throttle</p>
            </div>

            <div className="flex items-center justify-between pt-1">
              {phase === 'playing' ? (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    handleRestartJourney();
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Restart Journey
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="min-h-[42px] px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
