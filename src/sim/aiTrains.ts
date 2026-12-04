import * as THREE from 'three';
import { getTrack1OffsetX, RouteSignalDef, sampleTrackTransform, STATIONS } from './route';
import { TextureBundle } from './textures';
import { CONSIST_TOTAL_LENGTH_M } from './train';
import { TrackOccupancySpan } from './types';

type AiTrainKind = 'shatabdi' | 'rajdhani' | 'freight' | 'memu';

interface AiVehicleUnit {
  group: THREE.Group;
  offsetFromHead: number; // distance behind train head along movement direction
  wheels: THREE.Object3D[];
  wheelRadius: number;
}

interface AiTrainInstance {
  id: string;
  name: string;
  kind: AiTrainKind;
  track: 'track1' | 'track2' | 'loop';
  fixedLoopX: number;
  direction: 1 | -1; // +1 = +S (Agra->Jhansi), -1 = -S (Jhansi->Agra)
  headS: number;
  speedMs: number;
  maxSpeedMs: number;
  totalLength: number;
  dwellTimer: number;
  lastStationStop: number;
  sidingParked: boolean;
  units: AiVehicleUnit[];
  pilotHead?: THREE.Group;
  pilotArm?: THREE.Group;
  assistantHead?: THREE.Group;
}

const RAIL_TOP_Y = 0.36;

export class AiTrafficManager {
  private group = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
  private trains: AiTrainInstance[] = [];
  private occupancySpans: TrackOccupancySpan[] = [];

  private _pos = new THREE.Vector3();
  private _quat = new THREE.Quaternion();
  private elapsed = 0;

  constructor(scene: THREE.Scene, textures: TextureBundle) {
    scene.add(this.group);
    this.buildAllAiTrains(textures);
  }

  private trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    this.disposables.push(g);
    return g;
  };
  private trackMat = <T extends THREE.Material>(m: T): T => {
    this.disposables.push(m);
    return m;
  };

  private buildAllAiTrains(textures: TextureBundle) {
    // Shared materials
    const darkSteelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e252d, roughness: 0.56, metalness: 0.78 })
    );
    const wheelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x52606d, roughness: 0.34, metalness: 0.88 })
    );
    const roofMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c8796, roughness: 0.5, metalness: 0.42 })
    );
    const clearGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xa5d8ff,
        transparent: true,
        opacity: 0.24,
        roughness: 0.08,
        metalness: 0.65,
        depthWrite: false,
      })
    );
    const interiorDarkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.75 })
    );
    const lightMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xfffbeb }));
    const tailMat = this.trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444 }));
    const pantoRedMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.45 })
    );

    // Loco Pilot materials
    const skinMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xc68652, roughness: 0.75 })
    );
    const uniformMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.78 })
    );
    const capMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 })
    );
    const hiVisMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6 })
    );

    const buildPilotFigure = (isAssistant: boolean) => {
      const fig = new THREE.Group();
      const torso = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.36, 0.48, 0.2)),
        isAssistant ? hiVisMat : uniformMat
      );
      torso.position.y = 0.24;
      fig.add(torso);

      const headGrp = new THREE.Group();
      headGrp.position.y = 0.57;
      const head = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(0.11, 10, 10)),
        skinMat
      );
      headGrp.add(head);
      const cap = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.115, 0.12, 0.07, 10)),
        capMat
      );
      cap.position.y = 0.08;
      headGrp.add(cap);
      const visor = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.16, 0.02, 0.09)),
        capMat
      );
      visor.position.set(0, 0.06, 0.11);
      headGrp.add(visor);
      fig.add(headGrp);

      const armPivot = new THREE.Group();
      armPivot.position.set(-0.22, 0.42, 0.04);
      const arm = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.04, 0.036, 0.34, 8)),
        isAssistant ? hiVisMat : uniformMat
      );
      arm.rotation.x = -0.85;
      arm.position.set(0, -0.1, 0.12);
      armPivot.add(arm);
      fig.add(armPivot);

      return { fig, headGrp, armPivot };
    };

    const buildAxle = (radius: number) => {
      const grp = new THREE.Group();
      const treadGeo = this.trackGeo(new THREE.CylinderGeometry(radius, radius, 0.12, 14));
      treadGeo.rotateZ(Math.PI / 2);
      const axleGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 1.82, 8));
      axleGeo.rotateZ(Math.PI / 2);
      grp.add(new THREE.Mesh(axleGeo, darkSteelMat));
      for (const sx of [-0.82, 0.82]) {
        const w = new THREE.Mesh(treadGeo, wheelMat);
        w.position.x = sx;
        grp.add(w);
      }
      return grp;
    };

    const buildAiLoco = (
      kind: AiTrainKind,
      sideTex: THREE.CanvasTexture,
      bodyColor: number,
      accentColor: number
    ) => {
      const g = new THREE.Group();
      const len = 18.4;
      const bodyMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.4, metalness: 0.25 })
      );
      const accentMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.38, metalness: 0.22 })
      );
      const sideMat = this.trackMat(
        new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.38, metalness: 0.24 })
      );

      const chassis = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.94, 0.34, len)),
        darkSteelMat
      );
      chassis.position.y = 1.5;
      chassis.castShadow = true;
      g.add(chassis);

      // Core engine room body (leaving front & rear cab bays open for visible pilots!)
      const core = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(3.0, 2.5, 13.4)),
        [sideMat, sideMat, roofMat, darkSteelMat, accentMat, accentMat]
      );
      core.position.set(0, 2.92, -0.2);
      core.castShadow = true;
      g.add(core);

      // Front visible Driver Cab (z = +6.5 .. +9.0) with transparent windshield & pilot figures!
      const cabLower = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.98, 1.38, 2.4)),
        accentMat
      );
      cabLower.position.set(0, 2.36, 7.7);
      cabLower.castShadow = true;
      g.add(cabLower);

      const cabDesk = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.7, 0.26, 0.68)),
        interiorDarkMat
      );
      cabDesk.position.set(0, 2.95, 8.32);
      g.add(cabDesk);

      const cabBack = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.8, 1.3, 0.12)),
        interiorDarkMat
      );
      cabBack.position.set(0, 3.55, 6.6);
      g.add(cabBack);

      for (const sx of [-1.42, 1.42]) {
        const post = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.14, 1.18, 0.18)),
          bodyMat
        );
        post.position.set(sx, 3.58, 8.76);
        g.add(post);

        const sideWall = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.12, 1.18, 1.8)),
          bodyMat
        );
        sideWall.position.set(sx, 3.58, 7.45);
        g.add(sideWall);
      }

      const cabRoof = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.96, 0.24, 2.6)),
        roofMat
      );
      cabRoof.position.set(0, 4.24, 7.65);
      g.add(cabRoof);

      const windshield = new THREE.Mesh(
        this.trackGeo(new THREE.PlaneGeometry(2.68, 0.98)),
        clearGlassMat
      );
      windshield.position.set(0, 3.56, 8.78);
      windshield.rotation.y = Math.PI;
      g.add(windshield);

      // Visible Loco Pilot + Assistant Pilot seated inside front cab!
      const pilot = buildPilotFigure(false);
      pilot.fig.position.set(-0.56, 2.75, 7.72);
      g.add(pilot.fig);

      const assistant = buildPilotFigure(true);
      assistant.fig.position.set(0.58, 2.75, 7.72);
      g.add(assistant.fig);

      // Rear Cab
      const rearCab = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.98, 2.5, 2.2)),
        bodyMat
      );
      rearCab.position.set(0, 2.92, -7.9);
      g.add(rearCab);

      // Headlights & Tail Markers
      for (const hx of [-0.22, 0.22]) {
        const hl = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.11, 10)), lightMat);
        hl.position.set(hx, 2.26, 8.92);
        g.add(hl);
      }
      for (const tx of [-0.95, 0.95]) {
        const tl = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.08, 8)), tailMat);
        tl.rotation.y = Math.PI;
        tl.position.set(tx, 2.2, -9.02);
        g.add(tl);
      }

      // Roof Pantograph
      if (kind !== 'memu') {
        const pBase = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(1.1, 0.14, 1.3)),
          pantoRedMat
        );
        pBase.position.set(0, 4.35, -3.8);
        g.add(pBase);

        const pBow = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(1.4, 0.05, 0.22)),
          roofMat
        );
        pBow.position.set(0, 5.45, -3.8);
        g.add(pBow);

        for (const sx of [-0.4, 0.4]) {
          const arm = new THREE.Mesh(
            this.trackGeo(new THREE.BoxGeometry(0.05, 1.1, 0.05)),
            pantoRedMat
          );
          arm.position.set(sx, 4.9, -3.9);
          arm.rotation.x = 0.22;
          g.add(arm);
        }
      }

      const wheels: THREE.Object3D[] = [];
      const wRadius = 0.52;
      for (const bz of [-5.2, 5.2]) {
        const bogie = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(2.34, 0.34, 4.2)),
          darkSteelMat
        );
        bogie.position.set(0, 1.0, bz);
        g.add(bogie);
        for (const ax of [-1.45, 0, 1.45]) {
          const ws = buildAxle(wRadius);
          ws.position.set(0, RAIL_TOP_Y + wRadius, bz + ax);
          g.add(ws);
          wheels.push(ws);
        }
      }

      this.group.add(g);
      return {
        unit: { group: g, offsetFromHead: len / 2, wheels, wheelRadius: wRadius },
        pilotHead: pilot.headGrp,
        pilotArm: pilot.armPivot,
        assistantHead: assistant.headGrp,
      };
    };

    const buildAiCoach = (
      sideTex: THREE.CanvasTexture,
      isFreight: boolean,
      len: number
    ): AiVehicleUnit => {
      const g = new THREE.Group();
      const sideMat = this.trackMat(
        new THREE.MeshStandardMaterial({ map: sideTex, roughness: 0.42, metalness: 0.22 })
      );
      const endMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: isFreight ? 0x5c3a21 : 0x334155,
          roughness: 0.6,
        })
      );

      const h = isFreight ? 2.15 : 2.86;
      const bodyY = isFreight ? 2.42 : 2.78;
      const body = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(2.96, h, len - 0.3)),
        [sideMat, sideMat, roofMat, darkSteelMat, endMat, endMat]
      );
      body.position.y = bodyY;
      body.castShadow = true;
      g.add(body);

      if (!isFreight) {
        const roof = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(2.68, 0.24, len - 0.5)),
          roofMat
        );
        roof.position.y = 4.3;
        g.add(roof);
      }

      const wheels: THREE.Object3D[] = [];
      const wRadius = 0.44;
      for (const bz of [-(len * 0.34), len * 0.34]) {
        const bogie = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(2.22, 0.3, 3.1)),
          darkSteelMat
        );
        bogie.position.set(0, 0.9, bz);
        g.add(bogie);
        for (const ax of [-1.05, 1.05]) {
          const ws = buildAxle(wRadius);
          ws.position.set(0, RAIL_TOP_Y + wRadius, bz + ax);
          g.add(ws);
          wheels.push(ws);
        }
      }

      this.group.add(g);
      return { group: g, offsetFromHead: 0, wheels, wheelRadius: wRadius };
    };

    const assembleTrain = (
      id: string,
      name: string,
      kind: AiTrainKind,
      track: 'track1' | 'track2' | 'loop',
      fixedLoopX: number,
      direction: 1 | -1,
      headS: number,
      maxSpeedKmh: number,
      locoTex: THREE.CanvasTexture,
      bodyCol: number,
      accentCol: number,
      coachTex: THREE.CanvasTexture,
      coachCount: number,
      isFreight: boolean
    ) => {
      const units: AiVehicleUnit[] = [];
      const locoBuilt = buildAiLoco(kind, locoTex, bodyCol, accentCol);
      let cursor = 18.4 + 0.9;
      units.push(locoBuilt.unit);

      const coachLen = isFreight ? 13.8 : 20.6;
      for (let c = 0; c < coachCount; c++) {
        const u = buildAiCoach(coachTex, isFreight, coachLen);
        u.offsetFromHead = cursor + coachLen / 2;
        cursor += coachLen + 0.9;
        units.push(u);
      }

      this.trains.push({
        id,
        name,
        kind,
        track,
        fixedLoopX,
        direction,
        headS,
        speedMs: (maxSpeedKmh * 0.6) / 3.6,
        maxSpeedMs: maxSpeedKmh / 3.6,
        totalLength: cursor,
        dwellTimer: 0,
        lastStationStop: -1,
        sidingParked: false,
        units,
        pilotHead: locoBuilt.pilotHead,
        pilotArm: locoBuilt.pilotArm,
        assistantHead: locoBuilt.assistantHead,
      });
    };

    // 1. 12001 Shatabdi Express (Southbound -1 on Track 1, approaching Agra from Dholpur!)
    assembleTrain(
      'ai_shatabdi',
      '12001 Shatabdi Express',
      'shatabdi',
      'track1',
      -2.5,
      -1,
      2150,
      92,
      textures.locoSide,
      0x1d4ed8,
      0x2563eb,
      textures.shatabdiCoachSide,
      6,
      false
    );

    // 2. 12951 Rajdhani Express (Northbound +1 ahead of player on Track 2 -> triggers real block signals!)
    assembleTrain(
      'ai_rajdhani',
      '12951 Rajdhani Express',
      'rajdhani',
      'track2',
      2.5,
      1,
      1280,
      86,
      textures.wap4LocoSide,
      0x991b1b,
      0xb91c1c,
      textures.coachSide,
      6,
      false
    );

    // 3. BOXN-504 Heavy Goods Freight (WAG-9 + 8 BOXN wagons running Southbound on Track 1)
    assembleTrain(
      'ai_freight',
      'BOXN-504 Freight',
      'freight',
      'track1',
      -2.5,
      -1,
      7850,
      58,
      textures.wag9LocoSide,
      0x15803d,
      0x166534,
      textures.freightWagonSide,
      8,
      true
    );

    // 4. 64122 MEMU Commuter Shuttle (Yard/Loop line at Gwalior/Agra parallel track)
    assembleTrain(
      'ai_memu',
      '64122 MEMU Shuttle',
      'memu',
      'loop',
      -12.7,
      1,
      7180,
      48,
      textures.shatabdiCoachSide,
      0x0284c7,
      0xfacc15,
      textures.shatabdiCoachSide,
      4,
      false
    );
  }

  public update(delta: number, signals: RouteSignalDef[], playerHeadS: number) {
    const dt = Math.min(delta, 0.08);
    this.elapsed += dt;
    this.occupancySpans.length = 0;

    for (let tIdx = 0; tIdx < this.trains.length; tIdx++) {
      const tr = this.trains[tIdx];

      // 1. Station dwell logic for passenger AI trains
      if (tr.dwellTimer > 0) {
        tr.dwellTimer = Math.max(0, tr.dwellTimer - dt);
        tr.speedMs = 0;
      } else {
        let targetSpeed = tr.maxSpeedMs;

        // Park Rajdhani cleanly in Gwalior loop siding once it reaches Gwalior so player can overtake!
        if (tr.id === 'ai_rajdhani' && tr.headS >= 7360 && !tr.sidingParked) {
          tr.track = 'loop';
          tr.fixedLoopX = -12.7;
          tr.sidingParked = true;
        }
        if (tr.sidingParked && tr.headS >= 7420) {
          targetSpeed = 0;
        }

        // Check Station stops for Shatabdi & Rajdhani
        if (tr.kind === 'shatabdi' || (tr.kind === 'rajdhani' && !tr.sidingParked)) {
          for (let sIdx = 0; sIdx < STATIONS.length; sIdx++) {
            const st = STATIONS[sIdx];
            if (tr.lastStationStop === st.index) continue;
            const dAhead = (st.trackS - tr.headS) * tr.direction;
            if (dAhead > 0 && dAhead < 140) {
              targetSpeed = Math.min(targetSpeed, Math.max(4, dAhead * 0.25));
            }
            if (Math.abs(st.trackS - tr.headS) <= 6) {
              tr.lastStationStop = st.index;
              tr.dwellTimer = 10.0;
              tr.speedMs = 0;
              targetSpeed = 0;
              break;
            }
          }
        }

        // Obey Red / Yellow Signals on Track 2 for Northbound AI
        if (tr.track === 'track2' && tr.direction === 1) {
          for (let sIdx = 0; sIdx < signals.length; sIdx++) {
            const sig = signals[sIdx];
            const dist = sig.s - tr.headS;
            if (dist > 0 && dist < 240 && sig.aspect === 'red') {
              targetSpeed = Math.min(targetSpeed, dist < 25 ? 0 : dist * 0.12);
            }
          }
        }

        // Avoid catching up to player train if same track
        if (tr.track === 'track2') {
          const gapAhead = playerHeadS - CONSIST_TOTAL_LENGTH_M - tr.headS;
          if (gapAhead > 0 && gapAhead < 260) {
            targetSpeed = Math.min(targetSpeed, gapAhead < 80 ? 0 : gapAhead * 0.14);
          }
        }

        // Avoid catching another AI train on the same track
        for (let o = 0; o < this.trains.length; o++) {
          if (o === tIdx) continue;
          const other = this.trains[o];
          if (other.track !== tr.track || other.direction !== tr.direction) continue;
          const distOther = (other.headS - tr.headS) * tr.direction - other.totalLength;
          if (distOther > 0 && distOther < 260) {
            targetSpeed = Math.min(targetSpeed, distOther < 75 ? 0 : distOther * 0.14);
          }
        }

        // Smooth acceleration / braking
        const accel = targetSpeed > tr.speedMs ? 1.8 : 3.2;
        if (tr.speedMs < targetSpeed) {
          tr.speedMs = Math.min(targetSpeed, tr.speedMs + accel * dt);
        } else if (tr.speedMs > targetSpeed) {
          tr.speedMs = Math.max(targetSpeed, tr.speedMs - accel * dt);
        }

        tr.headS += tr.direction * tr.speedMs * dt;

        // Clean corridor wraparound so AI traffic never stalls permanently
        if (tr.kind === 'memu') {
          if (tr.headS > 7560) {
            tr.direction = -1;
            tr.headS = 7555;
          } else if (tr.headS < 7060) {
            tr.direction = 1;
            tr.headS = 7065;
          }
        } else if (tr.direction === -1 && tr.headS < -240) {
          tr.headS = 10620;
          tr.lastStationStop = -1;
        } else if (tr.direction === 1 && !tr.sidingParked && tr.headS > 10620) {
          tr.headS = -220;
          tr.lastStationStop = -1;
        }
      }

      // 2. Record block occupancy span on Track 1 & Track 2
      if (tr.track === 'track1' || tr.track === 'track2') {
        const tailS = tr.headS - tr.direction * tr.totalLength;
        this.occupancySpans.push({
          track: tr.track,
          minS: Math.min(tr.headS, tailS),
          maxS: Math.max(tr.headS, tailS),
        });
      }

      // 3. Position every unit along track & animate wheels + visible loco pilot!
      for (let u = 0; u < tr.units.length; u++) {
        const unit = tr.units[u];
        const unitS = tr.headS - tr.direction * unit.offsetFromHead;
        const latX =
          tr.track === 'track1'
            ? getTrack1OffsetX(unitS)
            : tr.track === 'track2'
            ? 2.5
            : tr.fixedLoopX;

        sampleTrackTransform(unitS, latX, this._pos, this._quat);
        unit.group.position.copy(this._pos);
        unit.group.quaternion.copy(this._quat);
        if (tr.direction === -1) {
          unit.group.rotateY(Math.PI);
        }

        const wheelDist = tr.speedMs * dt;
        for (let w = 0; w < unit.wheels.length; w++) {
          unit.wheels[w].rotation.x += wheelDist / unit.wheelRadius;
        }
      }

      // Subtle living motion for AI Loco Pilot & Assistant inside the cab
      if (tr.pilotHead) {
        tr.pilotHead.rotation.y = Math.sin(this.elapsed * 0.9 + tIdx) * 0.16;
      }
      if (tr.pilotArm) {
        tr.pilotArm.rotation.x = Math.sin(this.elapsed * 1.4 + tIdx) * 0.08;
      }
      if (tr.assistantHead) {
        tr.assistantHead.rotation.y = Math.cos(this.elapsed * 0.7 + tIdx) * 0.22;
      }
    }
  }

  public getOccupancySpans(): TrackOccupancySpan[] {
    return this.occupancySpans;
  }

  public dispose() {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
