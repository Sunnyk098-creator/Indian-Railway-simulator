export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GameSettings {
  quality: GraphicsQuality;
  lookSensitivity: number;
  masterVolume: number;
  announcementsEnabled: boolean;
}

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

export interface QualityProfile {
  maxPixelRatio: number;
  renderScale: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  fogDensity: number;
  farClip: number;
  grassCount: number;
  bushCount: number;
  treeCount: number;
  visiblePassengerLimit: number;
}

export const QUALITY_PROFILES: Record<GraphicsQuality, QualityProfile> = {
  low: {
    maxPixelRatio: 1.0,
    renderScale: 0.8,
    shadowsEnabled: false,
    shadowMapSize: 512,
    fogDensity: 0.0042,
    farClip: 450,
    grassCount: 280,
    bushCount: 80,
    treeCount: 120,
    visiblePassengerLimit: 18,
  },
  medium: {
    maxPixelRatio: 1.5,
    renderScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    fogDensity: 0.003,
    farClip: 640,
    grassCount: 680,
    bushCount: 160,
    treeCount: 200,
    visiblePassengerLimit: 28,
  },
  high: {
    maxPixelRatio: 2.0,
    renderScale: 1.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    fogDensity: 0.0024,
    farClip: 820,
    grassCount: 1200,
    bushCount: 260,
    treeCount: 280,
    visiblePassengerLimit: 38,
  },
};

export type ReverserMode = 'reverse' | 'neutral' | 'forward';

export type SignalAspect = 'red' | 'yellow' | 'green';

export type CameraViewMode =
  | 'preview'
  | 'walking'
  | 'coach'
  | 'cabin'
  | 'front'
  | 'rear'
  | 'side'
  | 'inspect';

export type NpcCategory =
  | 'passenger'
  | 'family'
  | 'child'
  | 'elderly'
  | 'luggage'
  | 'staff'
  | 'security'
  | 'vendor';

export type CabinControlId =
  | 'throttle'
  | 'brake'
  | 'emergency_brake'
  | 'reverser'
  | 'horn'
  | 'headlight'
  | 'wiper'
  | 'pantograph'
  | 'door_left_open'
  | 'door_right_open'
  | 'door_close_all'
  | 'door_open_all'
  | 'timetable_screen';

export interface CabinControlMeta {
  id: CabinControlId;
  name: string;
  symbol: string;
  interactionType: 'drag_vertical' | 'hold' | 'tap';
  hint: string;
  valueText: string;
}

export interface StationConfig {
  index: number;
  nameEn: string;
  nameHi: string;
  code: string;
  trackS: number; // Train head stop position along route (meters)
  size: 'large' | 'medium' | 'small';
  platformCount: number; // 8 for large, 6 for medium, 4 for small
  platformNumber: number;
  platformSide: 'left' | 'right'; // Relative to train moving +S
  scheduledArrivalMin: number | null; // Minutes from 09:00 (e.g. 60 = 10:00)
  scheduledDepartureMin: number | null;
  accentColor: number;
  roofColor: number;
  wallColor: number;
}

export interface TimetableRow {
  stationIndex: number;
  nameEn: string;
  nameHi: string;
  platformNumber: number;
  scheduledArrival: string;
  scheduledDeparture: string;
  actualArrival: string;
  delayLabel: string;
  status: 'origin' | 'upcoming' | 'arrived' | 'departed' | 'completed';
}

export interface PassengerActivityStats {
  boardingTarget: number;
  alightingTarget: number;
  boardingDone: number;
  alightingDone: number;
  remainingOnTrain: number;
  trainCapacity: number;
  platformPassengers: number;
  waitingCount: number;
  coachOccupancies: number[];
  coachCapacity: number;
  isActive: boolean;
}

export interface ElevatorPromptInfo {
  elevatorId: string;
  label: string;
  floorLabel: string;
  isMoving: boolean;
}

export interface SpeedRestrictionInfo {
  currentLimitKmh: number;
  upcomingLimitKmh: number | null;
  upcomingDistM: number | null;
  zoneName: string;
}

export interface LevelCrossingRuntime {
  id: string;
  name: string;
  s: number;
  whistleBoardS: number;
  state: 'open' | 'warning' | 'closing' | 'closed' | 'opening';
  barrierFrac: number; // 0 = open (up), 1 = closed (horizontal)
  lightsActive: boolean;
  warningTimer: number;
  whistleAwarded: boolean;
}

export interface TrackOccupancySpan {
  track: 'track1' | 'track2';
  minS: number;
  maxS: number;
}

export interface SimulatorHudState {
  playerMode: CameraViewMode;
  locationLabel: string;
  canEnterCabin: boolean;
  canEnterCoach: number | null; // 0..6 when standing near a coach entrance
  activeCoachIndex: number | null; // 0..6 when walking inside a passenger coach
  canExitCoach: boolean;
  elevatorPrompt: ElevatorPromptInfo | null;
  speedKmh: number;
  targetSpeedKmh: number;
  speedInfo: SpeedRestrictionInfo;
  throttlePct: number; // Continuous 0..100
  brakePct: number; // Continuous 0..100
  brakeAppliedPct: number; // Lagged effective brake level 0..100
  brakePressureBar: number; // 0..5.0
  emergencyBrakeActive: boolean;
  wiperActive: boolean;
  pantographUp: boolean;
  enginePowerPct: number; // 0..100
  reverser: ReverserMode;
  leftDoorsOpen: boolean;
  rightDoorsOpen: boolean;
  headlightLevel: 0 | 1 | 2; // 0=Off, 1=Dim, 2=Bright
  signalAspect: SignalAspect;
  nextSignalDistM: number;
  nextStationName: string;
  nextStationDistM: number;
  stopMarkerOffsetM: number | null; // Within approach window
  inGameTimeStr: string;
  scheduledArrivalStr: string;
  travelTimeStr: string;
  currentDelayMin: number;
  stationStopPhase: 'none' | 'boarding' | 'ready';
  boardingSecondsLeft: number;
  passengerStats: PassengerActivityStats;
  instabilityPct: number;
  curveLimitKmh: number;
  score: number;
  crossingAlert: string | null;
  whistlePrompt: boolean;
  alertMessage: string | null;
  lastAnnouncement: string | null;
  incident: null | {
    type: 'spad' | 'derailment' | 'completed';
    title: string;
    detail: string;
  };
  aimedControl: CabinControlMeta | null;
  timetable: TimetableRow[];
}
