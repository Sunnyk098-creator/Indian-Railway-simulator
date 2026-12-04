import * as THREE from 'three';
import { SignalAspect, SpeedRestrictionInfo, StationConfig } from './types';

export const STATIONS: StationConfig[] = [
  {
    index: 0,
    nameEn: 'Agra Central',
    nameHi: 'आगरा सेंट्रल',
    code: 'AGC',
    trackS: 0,
    size: 'large',
    platformCount: 8,
    platformNumber: 1,
    platformSide: 'left',
    scheduledArrivalMin: null,
    scheduledDepartureMin: 60, // 10:00
    accentColor: 0x9b3e33,
    roofColor: 0x366da3,
    wallColor: 0xebe1d0,
  },
  {
    index: 1,
    nameEn: 'Dholpur Junction',
    nameHi: 'धौलपुर जंक्शन',
    code: 'DHO',
    trackS: 2200,
    size: 'medium',
    platformCount: 6,
    platformNumber: 1,
    platformSide: 'left',
    scheduledArrivalMin: 63, // 10:03
    scheduledDepartureMin: 64, // 10:04
    accentColor: 0x854d27,
    roofColor: 0x2f6f6d,
    wallColor: 0xf1e7d5,
  },
  {
    index: 2,
    nameEn: 'Morena Station',
    nameHi: 'मुरैना स्टेशन',
    code: 'MRA',
    trackS: 4600,
    size: 'small',
    platformCount: 4,
    platformNumber: 2,
    platformSide: 'right',
    scheduledArrivalMin: 67, // 10:07
    scheduledDepartureMin: 68, // 10:08
    accentColor: 0x7c3645,
    roofColor: 0x3b608c,
    wallColor: 0xe6dfd3,
  },
  {
    index: 3,
    nameEn: 'Gwalior Junction',
    nameHi: 'ग्वालियर जंक्शन',
    code: 'GWL',
    trackS: 7400,
    size: 'large',
    platformCount: 8,
    platformNumber: 1,
    platformSide: 'left',
    scheduledArrivalMin: 71, // 10:11
    scheduledDepartureMin: 72, // 10:12
    accentColor: 0x9a4829,
    roofColor: 0x2c5b84,
    wallColor: 0xefe5d1,
  },
  {
    index: 4,
    nameEn: 'Jhansi Junction',
    nameHi: 'झाँसी जंक्शन',
    code: 'JHS',
    trackS: 10400,
    size: 'large',
    platformCount: 8,
    platformNumber: 1,
    platformSide: 'left',
    scheduledArrivalMin: 75, // 10:15
    scheduledDepartureMin: null,
    accentColor: 0x8d2b2b,
    roofColor: 0x1d4e78,
    wallColor: 0xede2cf,
  },
];

export interface CurveZone {
  sStart: number;
  sEnd: number;
  ampX: number; // Peak lateral deflection (meters)
  speedLimitKmh: number;
}

export interface GradeZone {
  sStart: number;
  sEnd: number;
  peakY: number; // Peak elevation change (meters)
}

export const CURVE_ZONES: CurveZone[] = [
  { sStart: 500, sEnd: 1700, ampX: 34, speedLimitKmh: 95 },
  { sStart: 2700, sEnd: 4100, ampX: -42, speedLimitKmh: 85 },
  { sStart: 5150, sEnd: 6850, ampX: 48, speedLimitKmh: 80 },
  { sStart: 7950, sEnd: 9850, ampX: -38, speedLimitKmh: 90 },
];

export const GRADE_ZONES: GradeZone[] = [
  { sStart: 600, sEnd: 1650, peakY: 5.5 },
  { sStart: 2750, sEnd: 4050, peakY: -4.2 },
  { sStart: 5200, sEnd: 6800, peakY: 6.4 },
  { sStart: 8000, sEnd: 9800, peakY: -3.5 },
];

export interface SpeedZoneDef {
  sStart: number;
  sEnd: number;
  limitKmh: number;
  name: string;
}

export const SPEED_ZONES: SpeedZoneDef[] = [
  { sStart: -300, sEnd: 320, limitKmh: 65, name: 'Agra Yard Throat' },
  { sStart: 320, sEnd: 560, limitKmh: 110, name: 'Agra Departure' },
  { sStart: 560, sEnd: 1680, limitKmh: 95, name: 'Forest Curve' },
  { sStart: 1680, sEnd: 2040, limitKmh: 110, name: 'Maniyan Phatak' },
  { sStart: 2040, sEnd: 2420, limitKmh: 65, name: 'Dholpur Station' },
  { sStart: 2420, sEnd: 2820, limitKmh: 130, name: 'Highway Express' },
  { sStart: 2820, sEnd: 3980, limitKmh: 85, name: 'Chambal River & Curve' },
  { sStart: 3980, sEnd: 4440, limitKmh: 115, name: 'Rural Plains' },
  { sStart: 4440, sEnd: 4780, limitKmh: 65, name: 'Morena Station' },
  { sStart: 4780, sEnd: 5250, limitKmh: 130, name: 'Morena Fast Corridor' },
  { sStart: 5250, sEnd: 6780, limitKmh: 80, name: 'Gwalior Ridge Curve' },
  { sStart: 6780, sEnd: 7220, limitKmh: 110, name: 'Gwalior North Phatak' },
  { sStart: 7220, sEnd: 7620, limitKmh: 65, name: 'Gwalior Junction' },
  { sStart: 7620, sEnd: 8100, limitKmh: 125, name: 'Industrial Corridor' },
  { sStart: 8100, sEnd: 9780, limitKmh: 90, name: 'Betwa Valley Curve' },
  { sStart: 9780, sEnd: 10180, limitKmh: 105, name: 'Jhansi Outer' },
  { sStart: 10180, sEnd: 10800, limitKmh: 60, name: 'Jhansi Yard Limit' },
];

export interface RouteZoneDef {
  sStart: number;
  sEnd: number;
  kind: 'urban' | 'forest' | 'highway' | 'river' | 'rural' | 'town' | 'industrial';
  label: string;
}

export const ROUTE_ZONES: RouteZoneDef[] = [
  { sStart: -300, sEnd: 450, kind: 'urban', label: 'Agra City & Yard' },
  { sStart: 450, sEnd: 1550, kind: 'forest', label: 'Keetham Reserved Forest' },
  { sStart: 1550, sEnd: 2040, kind: 'rural', label: 'Maniyan Village & Farms' },
  { sStart: 2040, sEnd: 2450, kind: 'town', label: 'Dholpur Town' },
  { sStart: 2450, sEnd: 3250, kind: 'highway', label: 'NH-44 Parallel Expressway' },
  { sStart: 3250, sEnd: 3820, kind: 'river', label: 'Chambal River Bridge' },
  { sStart: 3820, sEnd: 4460, kind: 'rural', label: 'Morena Farmland' },
  { sStart: 4460, sEnd: 4820, kind: 'town', label: 'Morena Town' },
  { sStart: 4820, sEnd: 5850, kind: 'forest', label: 'Sank Woodland' },
  { sStart: 5850, sEnd: 6850, kind: 'highway', label: 'Gwalior Bypass Highway' },
  { sStart: 6850, sEnd: 7650, kind: 'urban', label: 'Gwalior City' },
  { sStart: 7650, sEnd: 8550, kind: 'industrial', label: 'Malanpur Industrial Estate' },
  { sStart: 8550, sEnd: 9200, kind: 'river', label: 'Sindh River Crossing' },
  { sStart: 9200, sEnd: 10100, kind: 'rural', label: 'Bundelkhand Villages' },
  { sStart: 10100, sEnd: 10800, kind: 'urban', label: 'Jhansi Junction City' },
];

export interface LevelCrossingDef {
  id: string;
  name: string;
  s: number;
  whistleBoardS: number; // 600m before crossing
}

export const LEVEL_CROSSINGS: LevelCrossingDef[] = [
  { id: 'lc_1', name: 'Maniyan Phatak', s: 1920, whistleBoardS: 1320 },
  { id: 'lc_2', name: 'Morena Gate', s: 4320, whistleBoardS: 3720 },
  { id: 'lc_3', name: 'Gwalior North Phatak', s: 6980, whistleBoardS: 6380 },
];

export interface RouteSignalDef {
  id: string;
  s: number;
  stationIndex: number;
  kind: 'starter' | 'approach' | 'block';
  aspect: SignalAspect;
}

export function createInitialSignals(): RouteSignalDef[] {
  const signals: RouteSignalDef[] = [];
  for (const st of STATIONS) {
    if (st.index > 0) {
      signals.push({
        id: `app_${st.code}`,
        s: st.trackS - 520,
        stationIndex: st.index,
        kind: 'approach',
        aspect: 'yellow',
      });
    }
    if (st.index < STATIONS.length - 1) {
      signals.push({
        id: `dep_${st.code}`,
        s: st.trackS + 96,
        stationIndex: st.index,
        kind: 'starter',
        aspect: 'red',
      });
    }
  }

  // Intermediate Block Signals along the 10.4km corridor
  const blockPoints: Array<{ id: string; s: number; stationIndex: number }> = [
    { id: 'blk_1', s: 920, stationIndex: 1 },
    { id: 'blk_2', s: 3120, stationIndex: 2 },
    { id: 'blk_3', s: 3780, stationIndex: 2 },
    { id: 'blk_4', s: 5620, stationIndex: 3 },
    { id: 'blk_5', s: 6420, stationIndex: 3 },
    { id: 'blk_6', s: 8420, stationIndex: 4 },
    { id: 'blk_7', s: 9320, stationIndex: 4 },
  ];
  for (const bp of blockPoints) {
    signals.push({
      id: bp.id,
      s: bp.s,
      stationIndex: bp.stationIndex,
      kind: 'block',
      aspect: 'green',
    });
  }

  signals.sort((a, b) => a.s - b.s);
  return signals;
}

/**
 * Smooth C2-continuous bell curve in [0, 1] using raised cosine: 0.5*(1 - cos(2*pi*t)).
 * Zero position & slope at endpoints so every station stays 100% straight and level!
 */
export function smoothBell(
  s: number,
  sStart: number,
  sEnd: number
): { val: number; dValDs: number } {
  if (s <= sStart || s >= sEnd) return { val: 0, dValDs: 0 };
  const len = sEnd - sStart;
  const t = (s - sStart) / len;
  const twoPiT = Math.PI * 2 * t;
  const val = 0.5 * (1 - Math.cos(twoPiT));
  const dValDs = (Math.PI / len) * Math.sin(twoPiT);
  return { val, dValDs };
}

/**
 * Track 1 lateral offset relative to route centerline.
 * Normally -2.5m; smoothly widens to -8.6m around Morena (s=4600) so an island platform
 * sits flush between Track 2 (+2.5m) and Track 1 (-8.6m) with zero track overlap.
 */
export function getTrack1OffsetX(s: number): number {
  const { val } = smoothBell(s, 4340, 4860);
  return -2.5 - 6.1 * val;
}

export function getRouteZoneAt(s: number): RouteZoneDef {
  for (let i = 0; i < ROUTE_ZONES.length; i++) {
    if (s >= ROUTE_ZONES[i].sStart && s < ROUTE_ZONES[i].sEnd) {
      return ROUTE_ZONES[i];
    }
  }
  return ROUTE_ZONES[0];
}

export function getRouteCenterPos(s: number, out = new THREE.Vector3()): THREE.Vector3 {
  let x = 0;
  let y = 0;
  for (let i = 0; i < CURVE_ZONES.length; i++) {
    const cz = CURVE_ZONES[i];
    if (s > cz.sStart && s < cz.sEnd) {
      x += cz.ampX * smoothBell(s, cz.sStart, cz.sEnd).val;
    }
  }
  for (let i = 0; i < GRADE_ZONES.length; i++) {
    const gz = GRADE_ZONES[i];
    if (s > gz.sStart && s < gz.sEnd) {
      y += gz.peakY * smoothBell(s, gz.sStart, gz.sEnd).val;
    }
  }
  return out.set(x, y, s);
}

export function getRouteDerivatives(s: number): { dxDs: number; dyDs: number } {
  let dxDs = 0;
  let dyDs = 0;
  for (let i = 0; i < CURVE_ZONES.length; i++) {
    const cz = CURVE_ZONES[i];
    if (s > cz.sStart && s < cz.sEnd) {
      dxDs += cz.ampX * smoothBell(s, cz.sStart, cz.sEnd).dValDs;
    }
  }
  for (let i = 0; i < GRADE_ZONES.length; i++) {
    const gz = GRADE_ZONES[i];
    if (s > gz.sStart && s < gz.sEnd) {
      dyDs += gz.peakY * smoothBell(s, gz.sStart, gz.sEnd).dValDs;
    }
  }
  return { dxDs, dyDs };
}

const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/**
 * Computes world position & orientation quaternion for a trackside or train object
 * at longitudinal stationing `s` and lateral offset `trackOffsetX` (e.g. +2.5 for Track 2).
 */
export function sampleTrackTransform(
  s: number,
  trackOffsetX: number,
  posOut: THREE.Vector3,
  quatOut: THREE.Quaternion
) {
  getRouteCenterPos(s - 0.5, _pA);
  getRouteCenterPos(s + 0.5, _pB);
  _tan.subVectors(_pB, _pA).normalize();
  _right.crossVectors(_up, _tan).normalize();

  const center = getRouteCenterPos(s, posOut);
  posOut.set(
    center.x + _right.x * trackOffsetX,
    center.y,
    center.z + _right.z * trackOffsetX
  );

  const orthoUp = _pA.crossVectors(_tan, _right).normalize();
  _basis.makeBasis(_right, orthoUp, _tan);
  quatOut.setFromRotationMatrix(_basis);
}

export function getTrackSlopeSine(s: number): number {
  const { dyDs } = getRouteDerivatives(s);
  return dyDs / Math.hypot(1, dyDs);
}

export function getCurveSpeedLimit(s: number): number {
  for (let i = 0; i < CURVE_ZONES.length; i++) {
    const cz = CURVE_ZONES[i];
    if (s >= cz.sStart && s <= cz.sEnd) {
      return cz.speedLimitKmh;
    }
  }
  return 130;
}

export function getTrackSpeedInfo(s: number): SpeedRestrictionInfo {
  let idx = 0;
  for (let i = 0; i < SPEED_ZONES.length; i++) {
    if (s >= SPEED_ZONES[i].sStart && s < SPEED_ZONES[i].sEnd) {
      idx = i;
      break;
    }
  }
  if (s >= SPEED_ZONES[SPEED_ZONES.length - 1].sStart) {
    idx = SPEED_ZONES.length - 1;
  }
  const cur = SPEED_ZONES[idx];
  const next = idx + 1 < SPEED_ZONES.length ? SPEED_ZONES[idx + 1] : null;
  const distToNext = next ? Math.max(0, Math.round(next.sStart - s)) : null;

  return {
    currentLimitKmh: cur.limitKmh,
    upcomingLimitKmh: next ? next.limitKmh : null,
    upcomingDistM: distToNext,
    zoneName: cur.name,
  };
}

export function formatSimClock(totalMinutesFrom0900: number): string {
  const totalSec = Math.max(0, Math.round(totalMinutesFrom0900 * 60));
  const hrs = 9 + Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatScheduleHHMM(minutesFrom0900: number | null): string {
  if (minutesFrom0900 === null) return '--:--';
  const hrs = 9 + Math.floor(minutesFrom0900 / 60);
  const mins = Math.floor(minutesFrom0900 % 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}
