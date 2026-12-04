import { RailwayAudioEngine } from './audio';
import {
  createInitialSignals,
  formatScheduleHHMM,
  formatSimClock,
  getCurveSpeedLimit,
  getTrackSlopeSine,
  getTrackSpeedInfo,
  LEVEL_CROSSINGS,
  RouteSignalDef,
  STATIONS,
} from './route';
import { PassengerSimulation } from './passengers';
import { CONSIST_TOTAL_LENGTH_M } from './train';
import {
  CabinControlId,
  LevelCrossingRuntime,
  ReverserMode,
  SignalAspect,
  SpeedRestrictionInfo,
  TimetableRow,
  TrackOccupancySpan,
} from './types';

// Exact specified train physics parameters (km/h & km/h/s)
export const TRAIN_PHYSICS_CONFIG = {
  MAX_SPEED: 130.0, // km/h
  ACCELERATION_RATE: 1.4, // km/h/s at 100% throttle
  ROLLING_RESISTANCE: 0.15, // km/h/s deceleration when throttle = 0
  NORMAL_BRAKE: 2.0, // km/h/s at 100% normal brake
  EMERGENCY_BRAKE: 3.5, // km/h/s immediate high deceleration
  BRAKE_DELAY: 2.0, // seconds for brake application to build to 100%
};

export class TrainSimulation {
  public headS = 0; // Stationary at Agra Central STOP marker
  public speedMs = 0;
  public throttlePct = 0; // Continuous 0..100
  public brakePct = 100; // Continuous 0..100 (starts 100% applied)
  public brakeAppliedFrac = 1.0; // Lagged brake effectiveness 0..1 over BRAKE_DELAY=2.0s
  public brakePressureBar = 5.0; // 0..5.0 bar
  public emergencyBrakeActive = false;
  public wiperActive = false;
  public pantographUp = true;
  public enginePowerPct = 0;
  public reverser: ReverserMode = 'neutral';
  public leftDoorsOpen = false;
  public rightDoorsOpen = false;
  public headlightLevel: 0 | 1 | 2 = 1;

  public inGameMinutes = 59.35; // 09:59:21 (Scheduled departure 10:00)
  public elapsedDriveSec = 0;
  public signals: RouteSignalDef[] = createInitialSignals();
  public crossings: LevelCrossingRuntime[] = LEVEL_CROSSINGS.map((lc) => ({
    id: lc.id,
    name: lc.name,
    s: lc.s,
    whistleBoardS: lc.whistleBoardS,
    state: 'open',
    barrierFrac: 0,
    lightsActive: false,
    warningTimer: 0,
    whistleAwarded: false,
  }));

  public currentStationIdx = 0; // Origin = 0 (Agra Central)
  public nextStationIdx = 1; // Target = 1 (Dholpur Junction)
  public stationStopPhase: 'none' | 'boarding' | 'ready' = 'none';
  public boardingSecondsLeft = 0;
  public doorOpenedAtStation = false;

  public score = 0;
  public instabilityPct = 0;
  public derailRollRad = 0;
  public incident: null | {
    type: 'spad' | 'derailment' | 'completed';
    title: string;
    detail: string;
  } = null;

  public alertMessage: string | null = null;
  private alertTimer = 0;
  private enteredCabinOnce = false;
  private announcedApproachForStation = -1;
  private stationArrivedRecorded = new Set<number>([0]);
  private actualArrivals = new Map<number, number>();
  private departedStations = new Set<number>();
  private signalGreenTimer = 0;
  private redWarnCooldown = 0;
  private speedWarnCooldown = 0;
  private overspeedPenaltyCooldown = 0;
  private terminalCompleteTimer = -1;
  private lastThrottleClickBucket = 0;
  private aiOccupancySpans: TrackOccupancySpan[] = [];

  private audio: RailwayAudioEngine;
  private passengers?: PassengerSimulation;
  private onSignalsChanged?: (signals: RouteSignalDef[]) => void;

  constructor(
    audio: RailwayAudioEngine,
    onSignalsChanged?: (signals: RouteSignalDef[]) => void,
    passengers?: PassengerSimulation
  ) {
    this.audio = audio;
    this.onSignalsChanged = onSignalsChanged;
    this.passengers = passengers;
    this.updateSignalsLogic(0);
  }

  public reset() {
    this.headS = 0;
    this.speedMs = 0;
    this.throttlePct = 0;
    this.brakePct = 100;
    this.brakeAppliedFrac = 1.0;
    this.brakePressureBar = 5.0;
    this.emergencyBrakeActive = false;
    this.wiperActive = false;
    this.pantographUp = true;
    this.enginePowerPct = 0;
    this.reverser = 'neutral';
    this.leftDoorsOpen = false;
    this.rightDoorsOpen = false;
    this.headlightLevel = 1;
    this.inGameMinutes = 59.35;
    this.elapsedDriveSec = 0;
    this.signals = createInitialSignals();
    this.crossings = LEVEL_CROSSINGS.map((lc) => ({
      id: lc.id,
      name: lc.name,
      s: lc.s,
      whistleBoardS: lc.whistleBoardS,
      state: 'open',
      barrierFrac: 0,
      lightsActive: false,
      warningTimer: 0,
      whistleAwarded: false,
    }));
    this.currentStationIdx = 0;
    this.nextStationIdx = 1;
    this.stationStopPhase = 'none';
    this.boardingSecondsLeft = 0;
    this.doorOpenedAtStation = false;
    this.score = 0;
    this.instabilityPct = 0;
    this.derailRollRad = 0;
    this.incident = null;
    this.alertMessage = null;
    this.enteredCabinOnce = false;
    this.announcedApproachForStation = -1;
    this.stationArrivedRecorded = new Set<number>([0]);
    this.actualArrivals.clear();
    this.departedStations.clear();
    this.signalGreenTimer = 0;
    this.overspeedPenaltyCooldown = 0;
    this.terminalCompleteTimer = -1;
    this.lastThrottleClickBucket = 0;
    this.aiOccupancySpans = [];
    this.audio.setCrossingBellActive(false);
    this.passengers?.reset();
    this.updateSignalsLogic(0);
    this.onSignalsChanged?.(this.signals);
  }

  public setAiOccupancySpans(spans: TrackOccupancySpan[]) {
    this.aiOccupancySpans = spans;
  }

  private setAlert(msg: string, duration = 3.5) {
    this.alertMessage = msg;
    this.alertTimer = duration;
  }

  public onPlayerEnteredCabin() {
    if (!this.enteredCabinOnce) {
      this.enteredCabinOnce = true;
      this.audio.announce(
        'Locomotive ready for departure. Departure is scheduled for 10:00 AM.',
        true
      );
    }
  }

  public getTargetMaxSpeedKmh(): number {
    switch (this.reverser) {
      case 'forward':
        return TRAIN_PHYSICS_CONFIG.MAX_SPEED;
      case 'reverse':
        return 45;
      case 'neutral':
        return 0;
    }
  }

  public getSpeedRestrictionInfo(): SpeedRestrictionInfo {
    return getTrackSpeedInfo(this.headS);
  }

  public engageEmergencyBrake() {
    if (this.emergencyBrakeActive || this.incident) return;
    this.emergencyBrakeActive = true;
    this.throttlePct = 0;
    this.enginePowerPct = 0;
    this.brakePct = 100;
    this.brakeAppliedFrac = 1.0;
    this.audio.playEmergencyBrakeWarning();
    this.setAlert('EMERGENCY BRAKE ACTIVE! Release E-BRK control to restore traction.', 5);
    this.audio.announce('Emergency brake engaged! All traction cut.', true);
  }

  public releaseEmergencyBrake() {
    if (!this.emergencyBrakeActive) return;
    this.emergencyBrakeActive = false;
    this.throttlePct = 0;
    this.brakePct = 100;
    this.audio.playAirRelease(1.0);
    this.setAlert('Emergency brake reset. Train brake at 100% — release A9 to move.', 3.5);
  }

  public onHornSounded() {
    if (this.incident) return;
    for (const lc of this.crossings) {
      if (!lc.whistleAwarded && Math.abs(this.headS - lc.whistleBoardS) <= 95) {
        lc.whistleAwarded = true;
        this.score += 50;
        this.setAlert(`+50 pts · Whistle sounded for ${lc.name}`, 3.5);
        break;
      }
    }
  }

  public getActiveWhistlePrompt(): boolean {
    for (const lc of this.crossings) {
      if (!lc.whistleAwarded && Math.abs(this.headS - lc.whistleBoardS) <= 95) {
        return true;
      }
    }
    return false;
  }

  public getActiveCrossingAlert(): string | null {
    for (const lc of this.crossings) {
      const dist = lc.s - this.headS;
      if (dist > -40 && dist < 520 && lc.state !== 'open') {
        const label =
          lc.state === 'closed'
            ? 'BARRIERS CLOSED'
            : lc.state === 'closing'
            ? 'BARRIERS CLOSING'
            : 'CROSSING WARNING';
        return `${lc.name} (${Math.max(0, Math.round(dist))}m) · ${label}`;
      }
    }
    return null;
  }

  public setThrottle(pct: number) {
    const clamped = Math.round(Math.max(0, Math.min(100, pct)));
    if (clamped === this.throttlePct) return;
    if (clamped > 0 && this.emergencyBrakeActive) {
      this.setAlert('EMERGENCY BRAKE ACTIVE! Release emergency brake first.');
      this.throttlePct = 0;
      return;
    }
    if (clamped > 0 && !this.pantographUp) {
      this.setAlert('Raise Pantograph (25 kV OHE) before applying throttle!');
      this.throttlePct = 0;
      return;
    }
    if (clamped > 0 && (this.leftDoorsOpen || this.rightDoorsOpen)) {
      this.setAlert('Close all passenger doors before applying power!');
      this.audio.announce('Passenger doors must be closed before departure.');
      this.throttlePct = 0;
      return;
    }
    this.throttlePct = clamped;
    const bucket = Math.floor(clamped / 10);
    if (bucket !== this.lastThrottleClickBucket) {
      this.lastThrottleClickBucket = bucket;
      this.audio.playRelayClick(1.0 + clamped * 0.003);
    }
  }

  public setBrake(pct: number) {
    if (this.emergencyBrakeActive) {
      this.brakePct = 100;
      return;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const prev = this.brakePct;
    this.brakePct = clamped;
    if (prev - clamped >= 8) {
      this.audio.playAirRelease(0.6);
    } else if (clamped - prev >= 10) {
      this.audio.playBrakeApplication(0.75);
    } else if (Math.abs(clamped - prev) >= 12) {
      this.audio.playRelayClick(0.8);
    }
  }

  public handleControlTap(id: CabinControlId): 'open_timetable' | void {
    if (this.incident) return;

    switch (id) {
      case 'emergency_brake': {
        if (this.emergencyBrakeActive) {
          this.releaseEmergencyBrake();
        } else {
          this.engageEmergencyBrake();
        }
        return;
      }

      case 'wiper': {
        this.wiperActive = !this.wiperActive;
        this.audio.playRelayClick(this.wiperActive ? 1.2 : 0.85);
        return;
      }

      case 'pantograph': {
        this.pantographUp = !this.pantographUp;
        if (!this.pantographUp) {
          this.throttlePct = 0;
          this.setAlert('Pantograph lowered — 25kV traction power isolated.');
        } else {
          this.setAlert('Pantograph raised — 25kV line energized.');
        }
        this.audio.playAirRelease(0.5);
        return;
      }

      case 'reverser': {
        if (Math.abs(this.speedMs) > 0.25) {
          this.setAlert('Stop train completely before changing direction!');
          this.audio.playRelayClick(0.6);
          return;
        }
        const order: ReverserMode[] = ['reverse', 'neutral', 'forward'];
        const idx = order.indexOf(this.reverser);
        this.reverser = order[(idx + 1) % order.length];
        this.audio.playRelayClick(1.15);
        return;
      }

      case 'headlight': {
        this.headlightLevel = ((this.headlightLevel + 1) % 3) as 0 | 1 | 2;
        this.audio.playRelayClick(1.25);
        return;
      }

      case 'door_left_open':
      case 'door_right_open':
      case 'door_open_all': {
        if (Math.abs(this.speedMs) > 0.25) {
          this.setAlert('Cannot open passenger doors while train is moving.');
          return;
        }
        const nearSt = this.findNearestStationInStopZone();
        if (!nearSt) {
          this.setAlert('Stop aligned with a station platform to open doors.');
          return;
        }
        if (id === 'door_left_open') this.leftDoorsOpen = true;
        else if (id === 'door_right_open') this.rightDoorsOpen = true;
        else {
          this.leftDoorsOpen = true;
          this.rightDoorsOpen = true;
        }
        this.throttlePct = 0;
        this.audio.playDoorSound(true);
        this.onDoorsOpenedAtStation(nearSt.index);
        return;
      }

      case 'door_close_all': {
        if (this.leftDoorsOpen || this.rightDoorsOpen) {
          this.leftDoorsOpen = false;
          this.rightDoorsOpen = false;
          this.audio.playDoorSound(false);
          if (this.stationStopPhase === 'boarding') {
            this.setAlert('Passengers still boarding...');
          }
        } else {
          this.audio.playRelayClick(0.9);
        }
        return;
      }

      case 'timetable_screen': {
        this.audio.playRelayClick(1.3);
        return 'open_timetable';
      }
    }
  }

  private findNearestStationInStopZone() {
    for (const st of STATIONS) {
      if (Math.abs(this.headS - st.trackS) <= 55) {
        return st;
      }
    }
    return null;
  }

  private onDoorsOpenedAtStation(stationIdx: number) {
    const st = STATIONS[stationIdx];
    this.doorOpenedAtStation = true;

    if (stationIdx === STATIONS.length - 1) {
      if (this.terminalCompleteTimer < 0) {
        this.passengers?.setupStation(stationIdx, true);
        this.terminalCompleteTimer = 7.5;
        this.setAlert(`Welcome to ${st.nameEn}. Passengers are disembarking...`, 5.5);
        this.audio.announce(`Welcome to ${st.nameEn}. Passengers may now disembark.`, true);
      }
      return;
    }

    if (stationIdx > 0 && this.stationStopPhase === 'none') {
      this.passengers?.setupStation(stationIdx, true);
      this.stationStopPhase = 'boarding';
      this.boardingSecondsLeft = 18.0;
    }
  }

  private getNextSignalAhead(): { sig: RouteSignalDef; dist: number } | null {
    let best: RouteSignalDef | null = null;
    let bestDist = Infinity;
    for (const sig of this.signals) {
      const d = sig.s - this.headS;
      if (d >= -1.5 && d < bestDist) {
        bestDist = d;
        best = sig;
      }
    }
    return best ? { sig: best, dist: bestDist } : null;
  }

  private isBlockSpanOccupiedByTraffic(minS: number, maxS: number): boolean {
    for (let i = 0; i < this.aiOccupancySpans.length; i++) {
      const sp = this.aiOccupancySpans[i];
      if (sp.track !== 'track2') continue;
      if (sp.maxS >= minS && sp.minS <= maxS) return true;
    }
    return false;
  }

  private updateSignalsLogic(delta: number) {
    let changed = false;

    for (let i = 0; i < this.signals.length; i++) {
      const sig = this.signals[i];
      const nextSigS = i + 1 < this.signals.length ? this.signals[i + 1].s : 10700;
      const followSigS = i + 2 < this.signals.length ? this.signals[i + 2].s : 10700;
      const prev = sig.aspect;

      // Real block occupancy check ahead of this signal
      const nextBlockOccupied = this.isBlockSpanOccupiedByTraffic(sig.s + 2, nextSigS);
      const followBlockOccupied =
        i + 1 < this.signals.length &&
        this.isBlockSpanOccupiedByTraffic(nextSigS + 2, followSigS);

      if (nextBlockOccupied) {
        sig.aspect = 'red';
      } else if (sig.kind === 'starter') {
        const st = STATIONS[sig.stationIndex];
        const atThisStation = Math.abs(this.headS - st.trackS) < 60;
        const doorsClosed = !this.leftDoorsOpen && !this.rightDoorsOpen;

        if (sig.stationIndex === 0) {
          if (
            doorsClosed &&
            (this.inGameMinutes >= 59.75 ||
              (this.enteredCabinOnce && this.signalGreenTimer > 5.5))
          ) {
            sig.aspect = followBlockOccupied ? 'yellow' : 'green';
          } else {
            sig.aspect = 'red';
          }
        } else if (this.stationArrivedRecorded.has(sig.stationIndex)) {
          if (
            atThisStation &&
            doorsClosed &&
            this.doorOpenedAtStation &&
            this.stationStopPhase === 'ready'
          ) {
            sig.aspect = followBlockOccupied ? 'yellow' : 'green';
          } else if (!this.departedStations.has(sig.stationIndex)) {
            sig.aspect = 'red';
          }
        } else {
          sig.aspect = 'red';
        }
      } else if (sig.kind === 'approach') {
        const st = STATIONS[sig.stationIndex];
        const starter = this.signals.find(
          (x) => x.stationIndex === sig.stationIndex && x.kind === 'starter'
        );
        if (starter && starter.aspect === 'red' && this.headS < st.trackS) {
          sig.aspect = 'yellow';
        } else if (followBlockOccupied) {
          sig.aspect = 'yellow';
        } else {
          sig.aspect = 'green';
        }
      } else {
        // Intermediate block signal driven strictly by next block & following block occupancy
        const nextSignal = i + 1 < this.signals.length ? this.signals[i + 1] : null;
        if (followBlockOccupied || (nextSignal && nextSignal.aspect === 'red')) {
          sig.aspect = 'yellow';
        } else {
          sig.aspect = 'green';
        }
      }

      if (sig.aspect !== prev) {
        changed = true;
        if (
          sig.kind === 'starter' &&
          sig.aspect === 'green' &&
          Math.abs(this.headS - STATIONS[sig.stationIndex].trackS) < 85
        ) {
          this.audio.playSignalWarning();
          this.audio.announce('Signal is now green. Departure permitted.', true);
        }
      }
    }

    if (changed) {
      this.onSignalsChanged?.(this.signals);
    }

    if (this.enteredCabinOnce && !this.leftDoorsOpen && !this.rightDoorsOpen) {
      this.signalGreenTimer += delta;
    }
  }

  private updateLevelCrossings(dt: number) {
    const playerMinS = this.headS - CONSIST_TOTAL_LENGTH_M;
    const playerMaxS = this.headS;
    let bellShouldRing = false;

    for (const lc of this.crossings) {
      // Bidirectional approach trigger: 500m ahead + 100m rear-of-train clear
      const playerTriggered =
        playerMaxS >= lc.s - 500 && playerMinS <= lc.s + 100;

      // Also check any AI trains approaching on Track 1 or Track 2
      let aiTriggered = false;
      for (let i = 0; i < this.aiOccupancySpans.length; i++) {
        const sp = this.aiOccupancySpans[i];
        if (sp.maxS >= lc.s - 500 && sp.minS <= lc.s + 100) {
          aiTriggered = true;
          break;
        }
      }

      const trainNear = playerTriggered || aiTriggered;

      if (trainNear) {
        if (lc.state === 'open' || lc.state === 'opening') {
          lc.state = 'warning';
          lc.warningTimer = 3.0; // Mandatory 3s warning lights & bell before lowering!
          lc.lightsActive = true;
        } else if (lc.state === 'warning') {
          lc.lightsActive = true;
          lc.warningTimer = Math.max(0, lc.warningTimer - dt);
          if (lc.warningTimer <= 0) {
            lc.state = 'closing';
          }
        } else if (lc.state === 'closing') {
          lc.lightsActive = true;
          lc.barrierFrac = Math.min(1, lc.barrierFrac + dt / 2.2);
          if (lc.barrierFrac >= 1) {
            lc.state = 'closed';
          }
        } else if (lc.state === 'closed') {
          lc.lightsActive = true;
          lc.barrierFrac = 1;
        }
      } else {
        if (lc.state === 'warning') {
          lc.state = 'open';
          lc.lightsActive = false;
        } else if (lc.state === 'closing' || lc.state === 'closed') {
          lc.state = 'opening';
          lc.lightsActive = true;
        } else if (lc.state === 'opening') {
          lc.barrierFrac = Math.max(0, lc.barrierFrac - dt / 2.0);
          if (lc.barrierFrac <= 0) {
            lc.barrierFrac = 0;
            lc.state = 'open';
            lc.lightsActive = false;
          }
        }
      }

      if (
        lc.lightsActive &&
        Math.abs(this.headS - lc.s) < 620 &&
        (lc.state === 'warning' || lc.state === 'closing' || lc.state === 'closed')
      ) {
        bellShouldRing = true;
      }
    }

    this.audio.setCrossingBellActive(bellShouldRing);
  }

  public update(delta: number) {
    const dt = Math.min(delta, 0.08);

    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) this.alertMessage = null;
    }
    if (this.redWarnCooldown > 0) this.redWarnCooldown -= dt;
    if (this.speedWarnCooldown > 0) this.speedWarnCooldown -= dt;
    if (this.overspeedPenaltyCooldown > 0) this.overspeedPenaltyCooldown -= dt;

    if (this.incident) {
      this.speedMs = Math.max(0, this.speedMs - 14 * dt);
      this.headS += this.speedMs * dt;
      if (this.incident.type === 'derailment') {
        this.derailRollRad = Math.min(0.24, this.derailRollRad + dt * 0.35);
      }
      this.audio.setCrossingBellActive(false);
      return;
    }

    // Advance in-game clock (1 real sec = 1 sim sec)
    this.inGameMinutes += dt / 60;
    this.elapsedDriveSec += dt;

    // 1. Brake Delay & Cylinder Pressure Dynamics (BRAKE_DELAY = 2.0 seconds)
    const desiredBrakeFrac = this.emergencyBrakeActive ? 1.0 : this.brakePct / 100;
    const brakeRate = 1.0 / TRAIN_PHYSICS_CONFIG.BRAKE_DELAY;
    if (this.brakeAppliedFrac < desiredBrakeFrac) {
      this.brakeAppliedFrac = Math.min(
        desiredBrakeFrac,
        this.brakeAppliedFrac + brakeRate * dt
      );
    } else if (this.brakeAppliedFrac > desiredBrakeFrac) {
      this.brakeAppliedFrac = Math.max(
        desiredBrakeFrac,
        this.brakeAppliedFrac - brakeRate * 1.4 * dt
      );
    }
    this.brakePressureBar = this.brakeAppliedFrac * 5.0;

    // 2. Doors / Pantograph / E-Brake Interlock
    const doorsOpen = this.leftDoorsOpen || this.rightDoorsOpen;
    if ((doorsOpen || !this.pantographUp || this.emergencyBrakeActive) && this.throttlePct > 0) {
      this.throttlePct = 0;
    }

    // 3. Terminal disembark completion & intermediate station passenger exchange
    if (this.terminalCompleteTimer > 0) {
      const paxDone = this.passengers ? this.passengers.isExchangeComplete() : false;
      this.terminalCompleteTimer = Math.max(0, this.terminalCompleteTimer - dt);
      if (paxDone || this.terminalCompleteTimer <= 0) {
        const finalSt = STATIONS[STATIONS.length - 1];
        const arrMin = this.actualArrivals.get(finalSt.index) ?? this.inGameMinutes;
        const delay = Math.round(arrMin - (finalSt.scheduledArrivalMin ?? arrMin));
        const delayTxt =
          delay > 0
            ? `${delay} minute${delay > 1 ? 's' : ''} late`
            : delay < 0
            ? `${Math.abs(delay)} minute${Math.abs(delay) > 1 ? 's' : ''} early`
            : 'right on time';
        this.score += delay <= 1 ? 200 : 100;
        this.audio.announce(
          `Journey completed at ${finalSt.nameEn} ${delayTxt}.`,
          true
        );
        this.incident = {
          type: 'completed',
          title: 'Journey Completed · Jhansi Junction',
          detail: `Arrived at ${finalSt.nameEn} ${delayTxt}. Final Score: ${this.score} pts. Review your 5-station timetable report below.`,
        };
        return;
      }
    }

    if (this.stationStopPhase === 'boarding') {
      if (doorsOpen) {
        this.boardingSecondsLeft = Math.max(0, this.boardingSecondsLeft - dt);
        const paxReady = this.passengers ? this.passengers.isExchangeComplete() : false;
        if (paxReady || this.boardingSecondsLeft <= 0) {
          this.stationStopPhase = 'ready';
          this.setAlert('Boarding complete. Close all doors to receive green signal.', 5);
          this.audio.announce('Boarding complete. Close all passenger doors.');
        }
      }
    }

    // 4. Exact Physics Integration using TRAIN_PHYSICS_CONFIG (km/h & km/h/s)
    const canPower =
      this.reverser !== 'neutral' &&
      !doorsOpen &&
      this.pantographUp &&
      !this.emergencyBrakeActive;
    const targetPower = canPower ? this.throttlePct : 0;
    this.enginePowerPct += (targetPower - this.enginePowerPct) * Math.min(1, dt * 3.2);

    let speedKmhSigned = this.speedMs * 3.6;
    const maxAllowedKmh = this.getTargetMaxSpeedKmh();
    const dirSign = this.reverser === 'reverse' ? -1 : 1;

    // Acceleration from continuous 0..100% throttle
    let accelKmhS = 0;
    if (canPower && this.enginePowerPct > 0.2) {
      const alongKmh = speedKmhSigned * dirSign;
      const topCap = Math.min(maxAllowedKmh, TRAIN_PHYSICS_CONFIG.MAX_SPEED);
      const taper = topCap > 0 ? Math.max(0, Math.min(1, (topCap - alongKmh) / 6)) : 0;
      accelKmhS =
        dirSign *
        TRAIN_PHYSICS_CONFIG.ACCELERATION_RATE *
        (this.enginePowerPct / 100) *
        taper;
    }

    // Gentle track gradient influence (downhill assists, uphill resists)
    const slopeSin = getTrackSlopeSine(this.headS);
    accelKmhS -= slopeSin * 18.0;

    speedKmhSigned += accelKmhS * dt;

    // Rolling resistance when throttle = 0
    if (this.throttlePct === 0 && Math.abs(speedKmhSigned) > 0.001) {
      const rollDecel = TRAIN_PHYSICS_CONFIG.ROLLING_RESISTANCE * dt;
      if (Math.abs(speedKmhSigned) <= rollDecel) {
        speedKmhSigned = 0;
      } else {
        speedKmhSigned -= Math.sign(speedKmhSigned) * rollDecel;
      }
    }

    // Normal or Emergency Braking
    const activeBrakeDecelRate = this.emergencyBrakeActive
      ? TRAIN_PHYSICS_CONFIG.EMERGENCY_BRAKE
      : this.brakeAppliedFrac * TRAIN_PHYSICS_CONFIG.NORMAL_BRAKE;

    if (activeBrakeDecelRate > 0 && Math.abs(speedKmhSigned) > 0.001) {
      const bStep = activeBrakeDecelRate * dt;
      if (Math.abs(speedKmhSigned) <= bStep) {
        speedKmhSigned = 0;
      } else {
        speedKmhSigned -= Math.sign(speedKmhSigned) * bStep;
      }
    }

    // Hold stationary when parked under brake
    if (Math.abs(speedKmhSigned) < 0.08 && activeBrakeDecelRate > 0.4 && this.throttlePct < 5) {
      speedKmhSigned = 0;
    }

    // Enforce global MAX_SPEED cap (130 km/h)
    speedKmhSigned = Math.max(
      -45,
      Math.min(TRAIN_PHYSICS_CONFIG.MAX_SPEED, speedKmhSigned)
    );

    this.speedMs = speedKmhSigned / 3.6;
    this.headS += this.speedMs * dt;
    if (this.headS < -60) {
      this.headS = -60;
      this.speedMs = 0;
    }

    const speedKmh = Math.abs(this.speedMs) * 3.6;

    // 5. Level Crossings & Signals
    this.updateLevelCrossings(dt);
    this.updateSignalsLogic(dt);

    const nextSig = this.getNextSignalAhead();
    if (
      nextSig &&
      nextSig.sig.aspect === 'red' &&
      nextSig.dist < 45 &&
      speedKmh > 1.5 &&
      this.redWarnCooldown <= 0
    ) {
      this.redWarnCooldown = 7;
      this.audio.playSignalWarning();
      this.audio.announce('Signal is red. Please wait.');
    }

    for (const sig of this.signals) {
      if (
        sig.aspect === 'red' &&
        this.headS > sig.s + 1.8 &&
        this.headS < sig.s + 35 &&
        this.speedMs > 0.5
      ) {
        this.score = Math.max(0, this.score - 100);
        this.incident = {
          type: 'spad',
          title: 'Red Signal Violation (SPAD)',
          detail: `Train passed a red signal (${sig.id}) near ${STATIONS[sig.stationIndex].nameEn}. Emergency brakes applied (-100 pts).`,
        };
        this.audio.playEmergencyBrakeWarning();
        this.audio.announce('Emergency stop! Red signal passed.', true);
        return;
      }
    }

    // 6. Track Section & Curve Speed Limit Enforcement
    const speedInfo = getTrackSpeedInfo(this.headS);
    const curveLimit = getCurveSpeedLimit(this.headS);
    const effectiveLimit = Math.min(speedInfo.currentLimitKmh, curveLimit);

    if (speedKmh > effectiveLimit + 6) {
      const excess = speedKmh - effectiveLimit;
      if (this.overspeedPenaltyCooldown <= 0) {
        this.overspeedPenaltyCooldown = 8;
        this.score = Math.max(0, this.score - 25);
      }
      if (speedKmh > curveLimit + 10) {
        this.instabilityPct = Math.min(100, this.instabilityPct + (14 + excess * 1.1) * dt);
      }
      if (this.speedWarnCooldown <= 0) {
        this.speedWarnCooldown = 5;
        this.audio.playSignalWarning();
        this.setAlert(`Speed limit ${effectiveLimit} km/h exceeded! Reduce speed.`);
        this.audio.announce('Speed limit exceeded. Apply brakes.');
      }
      if (this.instabilityPct >= 100) {
        this.incident = {
          type: 'derailment',
          title: 'Train Derailed on Curve',
          detail: `Speed (${Math.round(speedKmh)} km/h) exceeded the ${curveLimit} km/h curve stability limit. Restart journey to recover.`,
        };
        this.audio.playEmergencyBrakeWarning();
        this.audio.announce('Derailment! Emergency stop triggered.', true);
        return;
      }
    } else {
      this.instabilityPct = Math.max(0, this.instabilityPct - 24 * dt);
    }

    // 7. Station Approach, Arrival & Departure Tracking
    if (this.nextStationIdx < STATIONS.length) {
      const targetSt = STATIONS[this.nextStationIdx];
      const distToTarget = targetSt.trackS - this.headS;

      if (
        distToTarget <= 620 &&
        distToTarget > 60 &&
        this.announcedApproachForStation !== targetSt.index
      ) {
        this.announcedApproachForStation = targetSt.index;
        this.audio.announce(
          `Next station: ${targetSt.nameEn}. Prepare for the scheduled station stop.`,
          true
        );
      }

      if (
        Math.abs(distToTarget) <= 55 &&
        speedKmh < 0.35 &&
        !this.stationArrivedRecorded.has(targetSt.index)
      ) {
        this.stationArrivedRecorded.add(targetSt.index);
        this.actualArrivals.set(targetSt.index, this.inGameMinutes);
        this.currentStationIdx = targetSt.index;
        this.doorOpenedAtStation = false;
        this.stationStopPhase = 'none';

        const delay = Math.round(
          this.inGameMinutes - (targetSt.scheduledArrivalMin ?? this.inGameMinutes)
        );
        const stopBonus = Math.abs(distToTarget) < 18 ? 100 : 60;
        this.score += stopBonus;

        const sideHint =
          targetSt.platformSide === 'left'
            ? 'Open LEFT passenger doors.'
            : 'Open RIGHT passenger doors.';
        this.setAlert(`Arrived at ${targetSt.nameEn} (+${stopBonus} pts). ${sideHint}`, 6);

        if (delay >= 1) {
          this.audio.announce(
            `Train is running ${delay} minute${delay > 1 ? 's' : ''} late. ${sideHint}`,
            true
          );
        } else {
          this.audio.announce(`Arrived at ${targetSt.nameEn}. ${sideHint}`, true);
        }
      }
    }

    const curSt = STATIONS[this.currentStationIdx];
    if (
      curSt &&
      this.headS > curSt.trackS + 105 &&
      !this.departedStations.has(curSt.index)
    ) {
      this.departedStations.add(curSt.index);
      if (this.currentStationIdx < STATIONS.length - 1) {
        this.nextStationIdx = this.currentStationIdx + 1;
        this.stationStopPhase = 'none';
        this.doorOpenedAtStation = false;
        this.audio.announce(
          `Next station: ${STATIONS[this.nextStationIdx].nameEn}.`
        );
      }
    }
  }

  public getCurrentDelayMin(): number {
    if (this.stationArrivedRecorded.has(this.currentStationIdx)) {
      const st = STATIONS[this.currentStationIdx];
      const act = this.actualArrivals.get(st.index);
      if (act !== undefined && st.scheduledArrivalMin !== null) {
        return Math.round(act - st.scheduledArrivalMin);
      }
    }
    const nextSt = STATIONS[this.nextStationIdx];
    if (nextSt && nextSt.scheduledArrivalMin !== null) {
      if (this.inGameMinutes > nextSt.scheduledArrivalMin) {
        return Math.round(this.inGameMinutes - nextSt.scheduledArrivalMin);
      }
    }
    return 0;
  }

  public getNextSignalAspect(): { aspect: SignalAspect; distM: number } {
    const info = this.getNextSignalAhead();
    if (!info) return { aspect: 'green', distM: 0 };
    return { aspect: info.sig.aspect, distM: Math.max(0, Math.round(info.dist)) };
  }

  public getTimetableRows(): TimetableRow[] {
    return STATIONS.map((st) => {
      const arrived = this.stationArrivedRecorded.has(st.index);
      const departed = this.departedStations.has(st.index);
      const actualMin = this.actualArrivals.get(st.index);

      let delayLabel = '--';
      if (st.index === 0) {
        delayLabel = 'Origin';
      } else if (actualMin !== undefined && st.scheduledArrivalMin !== null) {
        const diff = Math.round(actualMin - st.scheduledArrivalMin);
        if (diff > 0) delayLabel = `+${diff} min Late`;
        else if (diff < 0) delayLabel = `${Math.abs(diff)} min Early`;
        else delayLabel = 'On Time';
      }

      let status: TimetableRow['status'] = 'upcoming';
      if (st.index === 0) status = departed ? 'departed' : 'origin';
      else if (st.index === STATIONS.length - 1 && arrived && this.incident?.type === 'completed')
        status = 'completed';
      else if (departed) status = 'departed';
      else if (arrived) status = 'arrived';

      return {
        stationIndex: st.index,
        nameEn: st.nameEn,
        nameHi: st.nameHi,
        platformNumber: st.platformNumber,
        scheduledArrival: formatScheduleHHMM(st.scheduledArrivalMin),
        scheduledDeparture: formatScheduleHHMM(st.scheduledDepartureMin),
        actualArrival:
          st.index === 0
            ? '09:59'
            : actualMin !== undefined
            ? formatScheduleHHMM(actualMin)
            : '--:--',
        delayLabel,
        status,
      };
    });
  }

  public getTimeStrings() {
    const nextSt = STATIONS[this.nextStationIdx] ?? STATIONS[STATIONS.length - 1];
    const mins = Math.floor(this.elapsedDriveSec / 60);
    const secs = Math.floor(this.elapsedDriveSec % 60);
    return {
      inGameTimeStr: formatSimClock(this.inGameMinutes),
      scheduledArrivalStr: formatScheduleHHMM(nextSt.scheduledArrivalMin),
      travelTimeStr: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    };
  }
}
