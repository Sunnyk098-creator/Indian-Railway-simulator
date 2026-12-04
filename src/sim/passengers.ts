import * as THREE from 'three';
import { STATIONS } from './route';
import { COACH_CONFIG, CONSIST_TOTAL_LENGTH_M, TRACK_2_X } from './train';
import { ColliderBox, NpcCategory, PassengerActivityStats } from './types';

type PassengerRole =
  | 'stroll'
  | 'waiting'
  | 'seated'
  | 'fob'
  | 'vendor'
  | 'staff'
  | 'boarding'
  | 'alighting';

interface PassengerActor {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  category: NpcCategory;
  active: boolean;
  role: PassengerRole;
  stationIdx: number;
  coachIdx: number;
  doorZLocal: number;
  sideSign: 1 | -1; // +1 = left platform (+X), -1 = right platform (-X)
  pos: THREE.Vector3;
  target: THREE.Vector3;
  speed: number;
  walkPhase: number;
  waitTimer: number;
  stage: number; // 0 = walk to door queue, 1 = step up into coach doorway, 2 = inside coach
  seatYaw: number;
  pairedWithIdx: number; // For child paired with family adult
}

const SHIRT_COLORS = [
  0xe11d48, 0x2563eb, 0x0d9488, 0xd97706, 0x7c3aed,
  0xf8fafc, 0x16a34a, 0xea580c, 0x0284c7, 0xbe123c, 0x0f766e, 0xca8a04,
];
const SAREE_COLORS = [0xbe185d, 0x0f766e, 0xb45309, 0x6d28d9, 0xc2410c, 0x1d4ed8];
const PANTS_COLORS = [0x1e293b, 0x334155, 0x3f2e21, 0x1e3a5f, 0x27272a, 0x475569];
const SKIN_TONES = [0xc68652, 0xa86c3e, 0xd49b6a, 0x8d5524, 0xb67b4d];
const HAIR_COLORS = [0x111827, 0x1f1916, 0x3b2f2f, 0x9ca3af];

const COACH_CAPACITY = 72;
const MAX_POOL = 42;
const PLATFORM_Y = 0.90;
const COACH_FLOOR_Y = 1.51;
const FOB_DECK_Y = 6.55;

export class PassengerSimulation {
  private group = new THREE.Group();
  private disposables: Array<{ dispose: () => void }> = [];
  private actors: PassengerActor[] = [];
  private stationColliders: ColliderBox[] = [];

  private coachOccupancies: number[] = [34, 42, 39, 46, 37, 41, 33];
  private activeStationIdx = 0;
  private boardingTarget = 0;
  private alightingTarget = 0;
  private boardingDone = 0;
  private alightingDone = 0;
  private waitingCount = 12;
  private platformPassengers = 32;
  private stationInitialized = -1;
  private spawnCooldown = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.buildHumanPool();
    this.setupStation(0, false);
  }

  public setColliders(colliders: ColliderBox[]) {
    this.stationColliders = colliders;
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.disposables.push(m);
    return m;
  }

  private pickCategory(i: number): NpcCategory {
    if (i % 14 === 5) return 'staff';
    if (i % 14 === 10) return 'security';
    if (i % 14 === 12) return 'vendor';
    if (i % 9 === 3) return 'elderly';
    if (i % 9 === 6) return 'family';
    if (i % 9 === 7) return 'child';
    if (i % 3 === 1) return 'luggage';
    return 'passenger';
  }

  private buildHumanPool() {
    // Anatomically proportioned shared geometries
    const pelvisGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.14, 0.2));
    const chestGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.42, 0.21));
    const neckGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.1, 8));
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 12, 10));
    const hairCapGeo = this.trackGeo(
      new THREE.SphereGeometry(0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56)
    );
    const bunGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 8, 8));
    const turbanGeo = this.trackGeo(new THREE.TorusGeometry(0.105, 0.045, 8, 14));
    const capBrimGeo = this.trackGeo(new THREE.BoxGeometry(0.19, 0.025, 0.14));

    const shoulderGeo = this.trackGeo(new THREE.SphereGeometry(0.062, 8, 6));
    const upperArmGeo = this.trackGeo(new THREE.CylinderGeometry(0.048, 0.042, 0.27, 8));
    upperArmGeo.translate(0, -0.135, 0);
    const foreArmGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.034, 0.25, 8));
    foreArmGeo.translate(0, -0.125, 0);
    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.038, 6, 6));

    const thighGeo = this.trackGeo(new THREE.CylinderGeometry(0.068, 0.056, 0.39, 8));
    thighGeo.translate(0, -0.195, 0);
    const shinGeo = this.trackGeo(new THREE.CylinderGeometry(0.052, 0.04, 0.39, 8));
    shinGeo.translate(0, -0.195, 0);
    const footGeo = this.trackGeo(new THREE.BoxGeometry(0.095, 0.065, 0.2));
    footGeo.translate(0, -0.03, 0.045);

    const sareeSkirtGeo = this.trackGeo(new THREE.CylinderGeometry(0.17, 0.22, 0.72, 10));
    const sareePalluGeo = this.trackGeo(new THREE.BoxGeometry(0.38, 0.44, 0.23));
    const suitcaseGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.44, 0.32));
    const suitcaseHandleGeo = this.trackGeo(new THREE.BoxGeometry(0.04, 0.28, 0.12));
    const backpackGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.36, 0.14));
    const caneGeo = this.trackGeo(new THREE.CylinderGeometry(0.015, 0.012, 0.84, 6));
    caneGeo.translate(0, -0.42, 0);
    const trayGeo = this.trackGeo(new THREE.BoxGeometry(0.42, 0.06, 0.3));
    const batonGeo = this.trackGeo(new THREE.CylinderGeometry(0.016, 0.014, 0.44, 6));
    batonGeo.translate(0, -0.22, 0);

    const shirtMats = SHIRT_COLORS.map((c) =>
      this.trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.76 }))
    );
    const sareeMats = SAREE_COLORS.map((c) =>
      this.trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.72 }))
    );
    const pantsMats = PANTS_COLORS.map((c) =>
      this.trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.84 }))
    );
    const skinMats = SKIN_TONES.map((c) =>
      this.trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.68 }))
    );
    const hairMats = HAIR_COLORS.map((c) =>
      this.trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }))
    );
    const staffVestMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.55 })
    );
    const securityMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x3b4230, roughness: 0.78 })
    );
    const shoeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.75 })
    );
    const bagMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.65 })
    );
    const suitcaseMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.62 })
    );
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.75 })
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.7 })
    );

    for (let i = 0; i < MAX_POOL; i++) {
      const category = this.pickCategory(i);
      const isFemaleSaree = (category === 'passenger' || category === 'family') && i % 2 === 1;
      const isChild = category === 'child';
      const isElderly = category === 'elderly';
      const isStaff = category === 'staff';
      const isSecurity = category === 'security';
      const isVendor = category === 'vendor';

      const root = new THREE.Group();
      const skinMat = skinMats[i % skinMats.length];
      const topMat = isStaff
        ? staffVestMat
        : isSecurity
        ? securityMat
        : isFemaleSaree
        ? sareeMats[i % sareeMats.length]
        : shirtMats[i % shirtMats.length];
      const bottomMat = isSecurity
        ? securityMat
        : isFemaleSaree
        ? sareeMats[i % sareeMats.length]
        : pantsMats[i % pantsMats.length];
      const hairMat = isElderly ? hairMats[3] : hairMats[i % 3];

      // Pelvis / Hips (y = 0.84m)
      const hips = new THREE.Group();
      hips.position.y = 0.84;
      root.add(hips);

      const pelvis = new THREE.Mesh(pelvisGeo, bottomMat);
      hips.add(pelvis);

      // Torso & Chest
      const torso = new THREE.Group();
      torso.position.y = 0.08;
      hips.add(torso);

      const chest = new THREE.Mesh(chestGeo, topMat);
      chest.position.y = 0.22;
      chest.castShadow = i % 2 === 0;
      torso.add(chest);

      if (isFemaleSaree) {
        const pallu = new THREE.Mesh(sareePalluGeo, topMat);
        pallu.position.set(0.02, 0.22, 0.01);
        pallu.rotation.z = 0.14;
        torso.add(pallu);

        const skirt = new THREE.Mesh(sareeSkirtGeo, bottomMat);
        skirt.position.set(0, -0.36, 0);
        hips.add(skirt);
      }

      // Neck & Head + Hair / Turban / Railway Cap
      const headGroup = new THREE.Group();
      headGroup.position.y = 0.44;
      torso.add(headGroup);

      const neck = new THREE.Mesh(neckGeo, skinMat);
      neck.position.y = 0.04;
      headGroup.add(neck);

      const head = new THREE.Mesh(headGeo, skinMat);
      head.position.y = 0.16;
      head.castShadow = i % 2 === 0;
      headGroup.add(head);

      const hair = new THREE.Mesh(hairCapGeo, hairMat);
      hair.position.y = 0.175;
      headGroup.add(hair);

      if (isFemaleSaree) {
        const bun = new THREE.Mesh(bunGeo, hairMat);
        bun.position.set(0, 0.15, -0.12);
        headGroup.add(bun);
      } else if (isStaff || isSecurity) {
        const capCrown = new THREE.Mesh(hairCapGeo, isSecurity ? securityMat : shirtMats[1]);
        capCrown.position.y = 0.19;
        capCrown.scale.set(1.06, 0.85, 1.06);
        headGroup.add(capCrown);

        const brim = new THREE.Mesh(capBrimGeo, shoeMat);
        brim.position.set(0, 0.2, 0.09);
        headGroup.add(brim);
      } else if (i % 11 === 4) {
        const turban = new THREE.Mesh(turbanGeo, shirtMats[(i + 3) % shirtMats.length]);
        turban.rotation.x = Math.PI / 2 - 0.18;
        turban.position.set(0, 0.22, -0.01);
        headGroup.add(turban);
      }

      // Articulated Arms (Shoulder -> Upper Arm -> Forearm -> Hand)
      const buildArm = (sx: number): THREE.Group => {
        const sh = new THREE.Group();
        sh.position.set(sx * 0.225, 0.4, 0);
        const cap = new THREE.Mesh(shoulderGeo, topMat);
        sh.add(cap);

        const uArm = new THREE.Mesh(upperArmGeo, topMat);
        sh.add(uArm);

        const elbow = new THREE.Group();
        elbow.position.y = -0.26;
        elbow.rotation.x = -0.15;
        sh.add(elbow);

        const fArm = new THREE.Mesh(foreArmGeo, skinMat);
        elbow.add(fArm);

        const hand = new THREE.Mesh(handGeo, skinMat);
        hand.position.y = -0.26;
        elbow.add(hand);

        torso.add(sh);
        return sh;
      };

      const leftShoulder = buildArm(1);
      const rightShoulder = buildArm(-1);

      // Articulated Legs (Hip -> Thigh -> Knee -> Shin -> Foot)
      const buildLeg = (lx: number): { hip: THREE.Group; knee: THREE.Group } => {
        const hip = new THREE.Group();
        hip.position.set(lx * 0.095, -0.05, 0);
        const thigh = new THREE.Mesh(thighGeo, bottomMat);
        hip.add(thigh);

        const knee = new THREE.Group();
        knee.position.y = -0.39;
        hip.add(knee);

        const shin = new THREE.Mesh(shinGeo, bottomMat);
        knee.add(shin);

        const foot = new THREE.Mesh(footGeo, shoeMat);
        foot.position.y = -0.39;
        knee.add(foot);

        hips.add(hip);
        return { hip, knee };
      };

      const leftLeg = buildLeg(1);
      const rightLeg = buildLeg(-1);

      // Category-specific accessories
      if (category === 'luggage') {
        const bag = new THREE.Mesh(backpackGeo, bagMat);
        bag.position.set(0, 0.24, -0.16);
        torso.add(bag);

        const trolley = new THREE.Mesh(suitcaseGeo, suitcaseMat);
        trolley.position.set(-0.34, 0.24, -0.06);
        root.add(trolley);

        const handle = new THREE.Mesh(suitcaseHandleGeo, steelMat);
        handle.position.set(-0.34, 0.56, -0.06);
        root.add(handle);
      } else if (isElderly) {
        const cane = new THREE.Mesh(caneGeo, woodMat);
        cane.position.set(-0.02, -0.48, 0.05);
        cane.rotation.x = -0.18;
        rightShoulder.add(cane);
        torso.rotation.x = 0.08;
      } else if (isVendor) {
        const tray = new THREE.Mesh(trayGeo, steelMat);
        tray.position.set(0, 0.16, 0.26);
        torso.add(tray);
      } else if (isSecurity) {
        const baton = new THREE.Mesh(batonGeo, woodMat);
        baton.position.set(0, -0.46, 0.04);
        rightShoulder.add(baton);
      }

      // Scale variation (adults 0.94..1.06, children 0.72)
      const bodyScale = isChild ? 0.72 : 0.94 + (i % 5) * 0.03;
      root.scale.setScalar(bodyScale);

      root.visible = false;
      this.group.add(root);

      const baseSpeed = isElderly
        ? 0.78
        : isChild
        ? 1.32
        : category === 'luggage'
        ? 1.02
        : 1.15 + (i % 5) * 0.1;

      this.actors.push({
        root,
        hips,
        torso,
        headGroup,
        leftShoulder,
        rightShoulder,
        leftHip: leftLeg.hip,
        rightHip: rightLeg.hip,
        leftKnee: leftLeg.knee,
        rightKnee: rightLeg.knee,
        category,
        active: false,
        role: 'stroll',
        stationIdx: 0,
        coachIdx: i % COACH_CONFIG.coachCount,
        doorZLocal: COACH_CONFIG.doorZs[i % 2],
        sideSign: 1,
        pos: new THREE.Vector3(),
        target: new THREE.Vector3(),
        speed: baseSpeed,
        walkPhase: i * 0.91,
        waitTimer: 0,
        stage: 0,
        seatYaw: Math.PI / 2,
        pairedWithIdx: isChild ? Math.max(0, i - 1) : -1,
      });
    }
  }

  public reset() {
    this.coachOccupancies = [34, 42, 39, 46, 37, 41, 33];
    this.stationInitialized = -1;
    this.setupStation(0, false);
  }

  public setupStation(stationIdx: number, isArrivalStop: boolean) {
    if (this.stationInitialized === stationIdx && !isArrivalStop) return;
    this.stationInitialized = stationIdx;
    this.activeStationIdx = stationIdx;
    this.boardingDone = 0;
    this.alightingDone = 0;

    if (stationIdx === 0) {
      this.boardingTarget = 12;
      this.alightingTarget = 0;
      this.waitingCount = 12;
      this.platformPassengers = 32;
    } else if (stationIdx === STATIONS.length - 1) {
      this.boardingTarget = 0;
      this.alightingTarget = 34;
      this.waitingCount = 0;
      this.platformPassengers = 24;
    } else {
      this.boardingTarget = 10 + (stationIdx % 3) * 3;
      this.alightingTarget = 8 + (stationIdx % 2) * 3;
      this.waitingCount = this.boardingTarget;
      this.platformPassengers = 28 + stationIdx * 3;
    }

    this.populatePlatformCrowd(stationIdx);
  }

  private getPlatformSafeXRange(
    stationIdx: number,
    sideSign: 1 | -1
  ): [number, number] {
    if (sideSign === 1) {
      return [4.95, 11.4];
    }
    // Morena island platform (PF 2/3) sits between Track 2 (+2.5) and Track 1 (-8.6)
    if (stationIdx === 2) {
      return [-5.8, -0.15];
    }
    return [-10.0, -4.95];
  }

  private populatePlatformCrowd(stationIdx: number) {
    const st = STATIONS[stationIdx];
    const sideSign: 1 | -1 = st.platformSide === 'left' ? 1 : -1;
    const [xMin, xMax] = this.getPlatformSafeXRange(stationIdx, sideSign);

    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      a.stationIdx = stationIdx;
      a.sideSign = sideSign;
      a.stage = 0;
      a.waitTimer = 0;

      // Reset pose
      a.hips.position.y = 0.84;
      a.leftHip.rotation.set(0, 0, 0);
      a.rightHip.rotation.set(0, 0, 0);
      a.leftKnee.rotation.set(0, 0, 0);
      a.rightKnee.rotation.set(0, 0, 0);

      // Put 4 actors walking across the station Foot Overbridge
      if (i < 4) {
        a.role = 'fob';
        a.active = true;
        const fobZ = st.trackS - 48 + (i % 2 === 0 ? -0.5 : 0.5);
        const startX = -14 + i * 7;
        a.pos.set(startX, FOB_DECK_Y, fobZ);
        a.target.set(i % 2 === 0 ? 10.5 : -24.0, FOB_DECK_Y, fobZ);
        a.root.position.copy(a.pos);
        continue;
      }

      // Place seated passengers on platform benches (Agra PF 1 / PF 2 + station benches)
      if (i >= 4 && i <= 8 && (stationIdx === 0 || i < 7)) {
        const benchZs = [-26, -8, 12, 32, 48];
        const bz = st.trackS + benchZs[(i - 4) % benchZs.length];
        const bx = sideSign === 1 ? 11.45 : xMin + 0.8;
        a.role = 'seated';
        a.active = true;
        a.pos.set(bx, PLATFORM_Y, bz + ((i % 2) - 0.5) * 0.6);
        a.target.copy(a.pos);
        a.seatYaw = sideSign === 1 ? -Math.PI / 2 : Math.PI / 2;
        a.root.position.copy(a.pos);
        a.root.rotation.y = a.seatYaw;
        continue;
      }

      // Vendors stationary near platform stalls
      if (a.category === 'vendor') {
        a.role = 'vendor';
        a.active = true;
        const vx = sideSign === 1 ? 11.1 : xMin + 1.0;
        const vz = st.trackS + (i % 2 === 0 ? -18 : 26);
        a.pos.set(vx, PLATFORM_Y, vz);
        a.target.copy(a.pos);
        a.seatYaw = sideSign === 1 ? -Math.PI / 2 : Math.PI / 2;
        a.root.position.copy(a.pos);
        continue;
      }

      // Station staff & security patrol platform & adjacent platforms
      if (a.category === 'staff' || a.category === 'security') {
        a.role = 'staff';
        a.active = true;
        const sx = xMin + 1.1 + (i % 3) * 1.4;
        const sz = st.trackS + ((i * 19) % 100) - 50;
        a.pos.set(sx, PLATFORM_Y, sz);
        a.target.set(sx, PLATFORM_Y, st.trackS + (i % 2 === 0 ? 35 : -35));
        a.root.position.copy(a.pos);
        continue;
      }

      // Background platform walkers on PF 2/3..PF 6 so multi-platform stations look alive!
      if (i >= 32 && st.platformCount >= 4) {
        const bgPlatX = i % 2 === 0 ? -7.5 : -22.5;
        const bgZ = st.trackS + ((i * 17) % 110) - 55;
        a.role = 'stroll';
        a.active = true;
        a.pos.set(bgPlatX, PLATFORM_Y, bgZ);
        a.target.set(bgPlatX, PLATFORM_Y, st.trackS + ((i * 13) % 90) - 45);
        a.root.position.copy(a.pos);
        continue;
      }

      // Main boarding platform walkers & waiters
      const span = Math.max(1.2, xMax - xMin);
      const platX = xMin + 0.6 + ((i * 1.37) % (span - 0.8));
      const zSpan = ((i * 17) % 126) - 63;
      const zPos = st.trackS + zSpan;
      a.role = i % 3 === 0 ? 'waiting' : 'stroll';
      a.active = true;
      a.pos.set(platX, PLATFORM_Y, zPos);
      const nextZ =
        st.trackS + THREE.MathUtils.clamp(zSpan + (i % 2 === 0 ? 18 : -18), -68, 68);
      a.target.set(platX, PLATFORM_Y, nextZ);
      a.root.position.copy(a.pos);
    }
  }

  public isExchangeComplete(): boolean {
    return (
      this.boardingDone >= this.boardingTarget &&
      this.alightingDone >= this.alightingTarget
    );
  }

  private pushOutFromObstacles(
    actor: PassengerActor,
    actorIdx: number,
    headS: number
  ) {
    if (actor.pos.y > 2.0 || actor.role === 'seated') return;

    // 1. Avoid solid player train consist (except when actor is actively climbing through open door!)
    if (actor.stage !== 1 && actor.role !== 'alighting') {
      const tailS = headS - CONSIST_TOTAL_LENGTH_M - 0.6;
      if (actor.pos.z >= tailS && actor.pos.z <= headS + 0.8) {
        const minClearX = TRACK_2_X + 1.82;
        const maxClearX = TRACK_2_X - 1.82;
        if (actor.pos.x > maxClearX && actor.pos.x < minClearX) {
          if (actor.pos.x >= TRACK_2_X) actor.pos.x = minClearX;
          else actor.pos.x = maxClearX;
        }
      }
    }

    // 2. Avoid static colliders (pillars, benches, kiosks)
    for (let c = 0; c < this.stationColliders.length; c++) {
      const box = this.stationColliders[c];
      if (box.maxY !== undefined && actor.pos.y > box.maxY) continue;
      if (box.minY !== undefined && actor.pos.y + 1.6 < box.minY) continue;
      const pad = 0.28;
      if (
        actor.pos.x > box.minX - pad &&
        actor.pos.x < box.maxX + pad &&
        actor.pos.z > box.minZ - pad &&
        actor.pos.z < box.maxZ + pad
      ) {
        const dxMin = Math.abs(actor.pos.x - (box.minX - pad));
        const dxMax = Math.abs(box.maxX + pad - actor.pos.x);
        const dzMin = Math.abs(actor.pos.z - (box.minZ - pad));
        const dzMax = Math.abs(box.maxZ + pad - actor.pos.z);
        const m = Math.min(dxMin, dxMax, dzMin, dzMax);
        if (m === dxMin) actor.pos.x = box.minX - pad;
        else if (m === dxMax) actor.pos.x = box.maxX + pad;
        else if (m === dzMin) actor.pos.z = box.minZ - pad;
        else actor.pos.z = box.maxZ + pad;
      }
    }

    // 3. Soft separation between nearby NPCs so they never clip through one another
    for (let j = 0; j < this.actors.length; j++) {
      if (j === actorIdx) continue;
      const other = this.actors[j];
      if (!other.active || !other.root.visible || other.role === 'seated') continue;
      if (Math.abs(other.pos.y - actor.pos.y) > 0.8) continue;
      const dx = actor.pos.x - other.pos.x;
      const dz = actor.pos.z - other.pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 0.0001 && dSq < 0.34) {
        const d = Math.sqrt(dSq);
        const push = (0.58 - d) * 0.22;
        actor.pos.x += (dx / d) * push;
        actor.pos.z += (dz / d) * push;
      }
    }
  }

  public update(
    delta: number,
    params: {
      headS: number;
      speedMs: number;
      currentStationIdx: number;
      nextStationIdx: number;
      leftDoorsOpen: boolean;
      rightDoorsOpen: boolean;
      visibleLimit: number;
    }
  ) {
    const dt = Math.min(delta, 0.08);

    let nearestIdx = params.currentStationIdx;
    let bestDist = Infinity;
    for (let i = 0; i < STATIONS.length; i++) {
      const d = Math.abs(params.headS - STATIONS[i].trackS);
      if (d < bestDist) {
        bestDist = d;
        nearestIdx = i;
      }
    }

    if (bestDist > 360) {
      for (let i = 0; i < this.actors.length; i++) {
        this.actors[i].root.visible = false;
      }
      return;
    }

    if (nearestIdx !== this.stationInitialized) {
      this.setupStation(nearestIdx, false);
    }

    const st = STATIONS[nearestIdx];
    const trainStoppedAtStation =
      Math.abs(params.headS - st.trackS) <= 60 && Math.abs(params.speedMs) < 0.35;
    const platformSide: 'left' | 'right' = st.platformSide;
    const doorOpenForPlatform =
      trainStoppedAtStation &&
      ((platformSide === 'left' && params.leftDoorsOpen) ||
        (platformSide === 'right' && params.rightDoorsOpen));

    const sideSign: 1 | -1 = platformSide === 'left' ? 1 : -1;
    const doorInsideX = TRACK_2_X + sideSign * 1.05; // Physically inside coach doorway!
    const doorStepX = TRACK_2_X + sideSign * 1.92; // Platform coping edge outside door
    const [xMin, xMax] = this.getPlatformSafeXRange(nearestIdx, sideSign);

    // Assign boarding & alighting tasks strictly when doors are open
    this.spawnCooldown -= dt;
    if (doorOpenForPlatform && this.spawnCooldown <= 0) {
      this.spawnCooldown = 0.45;

      const activeBoarders = this.actors.filter(
        (a) => a.active && a.role === 'boarding'
      ).length;
      const activeAlighters = this.actors.filter(
        (a) => a.active && a.role === 'alighting'
      ).length;

      if (this.boardingDone + activeBoarders < this.boardingTarget) {
        const candidate = this.actors.find(
          (a, idx) =>
            idx < params.visibleLimit &&
            a.active &&
            (a.role === 'stroll' || a.role === 'waiting') &&
            a.pos.x >= xMin - 0.5 &&
            a.pos.x <= xMax + 0.5
        );
        if (candidate) {
          candidate.role = 'boarding';
          candidate.stage = 0;
          candidate.waitTimer = 0;
          candidate.coachIdx = Math.floor(Math.random() * COACH_CONFIG.coachCount);
          candidate.doorZLocal = COACH_CONFIG.doorZs[Math.random() > 0.5 ? 1 : 0];
          const cCenterS = COACH_CONFIG.getCoachCenterS(params.headS, candidate.coachIdx);
          const doorWorldZ = cCenterS + candidate.doorZLocal;
          candidate.target.set(doorStepX, PLATFORM_Y, doorWorldZ);
        }
      }

      if (this.alightingDone + activeAlighters < this.alightingTarget) {
        const slot = this.actors.find(
          (a, idx) =>
            idx < params.visibleLimit &&
            a.active &&
            (a.role === 'stroll' || a.role === 'waiting')
        );
        if (slot) {
          slot.role = 'alighting';
          slot.stage = 0;
          slot.waitTimer = 0;
          slot.coachIdx = Math.floor(Math.random() * COACH_CONFIG.coachCount);
          slot.doorZLocal = COACH_CONFIG.doorZs[Math.random() > 0.5 ? 1 : 0];
          const cCenterS = COACH_CONFIG.getCoachCenterS(params.headS, slot.coachIdx);
          const doorWorldZ = cCenterS + slot.doorZLocal;
          // Start physically inside the coach vestibule at coach floor height!
          slot.pos.set(doorInsideX, COACH_FLOOR_Y, doorWorldZ);
          slot.target.set(doorStepX, PLATFORM_Y, doorWorldZ);
          slot.root.position.copy(slot.pos);
        }
      }
    } else if (!doorOpenForPlatform) {
      // Doors closed: any boarding passenger outside the door steps back to wait on platform
      for (let i = 0; i < this.actors.length; i++) {
        const a = this.actors[i];
        if (a.role === 'boarding') {
          a.role = 'waiting';
          a.stage = 0;
          a.pos.y = PLATFORM_Y;
          const safeX = sideSign === 1 ? 6.2 + (i % 4) : xMin + 1.2 + (i % 3);
          a.target.set(safeX, PLATFORM_Y, st.trackS + ((i * 13) % 70) - 35);
        }
      }
    }

    const limit = Math.min(params.visibleLimit, this.actors.length);
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i];
      if (!a.active || i >= limit) {
        a.root.visible = false;
        continue;
      }
      a.root.visible = true;

      // Seated animation pose
      if (a.role === 'seated') {
        a.root.position.set(a.pos.x, PLATFORM_Y, a.pos.z);
        a.root.rotation.y = a.seatYaw;
        a.hips.position.y = 0.56;
        a.leftHip.rotation.x = -Math.PI * 0.48;
        a.rightHip.rotation.x = -Math.PI * 0.48;
        a.leftKnee.rotation.x = Math.PI * 0.48;
        a.rightKnee.rotation.x = Math.PI * 0.48;
        a.leftShoulder.rotation.x = -0.25;
        a.rightShoulder.rotation.x = -0.25;
        continue;
      }

      // Idle / vendor / waiting stance
      if (a.role === 'vendor' || a.waitTimer > 0) {
        if (a.waitTimer > 0) a.waitTimer -= dt;
        a.hips.position.y = 0.84;
        a.leftHip.rotation.x = THREE.MathUtils.damp(a.leftHip.rotation.x, 0, 10, dt);
        a.rightHip.rotation.x = THREE.MathUtils.damp(a.rightHip.rotation.x, 0, 10, dt);
        a.leftKnee.rotation.x = THREE.MathUtils.damp(a.leftKnee.rotation.x, 0, 10, dt);
        a.rightKnee.rotation.x = THREE.MathUtils.damp(a.rightKnee.rotation.x, 0, 10, dt);
        a.leftShoulder.rotation.x = THREE.MathUtils.damp(
          a.leftShoulder.rotation.x,
          a.role === 'vendor' ? -0.65 : 0,
          10,
          dt
        );
        a.rightShoulder.rotation.x = THREE.MathUtils.damp(
          a.rightShoulder.rotation.x,
          a.role === 'vendor' ? -0.65 : 0,
          10,
          dt
        );
        a.headGroup.rotation.y = Math.sin(a.walkPhase + performance.now() * 0.0012) * 0.16;
        a.root.position.copy(a.pos);
        continue;
      }

      const dx = a.target.x - a.pos.x;
      const dz = a.target.z - a.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 0.14) {
        const step = Math.min(dist, a.speed * dt);
        a.pos.x += (dx / dist) * step;
        a.pos.z += (dz / dist) * step;
        a.pos.y = THREE.MathUtils.lerp(a.pos.y, a.target.y, Math.min(1, dt * 7));

        this.pushOutFromObstacles(a, i, params.headS);

        a.root.position.copy(a.pos);
        const desiredYaw = Math.atan2(dx, dz);
        a.root.rotation.y = desiredYaw;

        a.walkPhase += dt * a.speed * 5.6;
        const swing = Math.sin(a.walkPhase) * 0.58;
        a.hips.position.y = 0.84 + Math.abs(Math.sin(a.walkPhase)) * 0.025;
        a.leftHip.rotation.x = swing;
        a.rightHip.rotation.x = -swing;
        a.leftKnee.rotation.x = Math.max(0, -Math.sin(a.walkPhase) * 0.45);
        a.rightKnee.rotation.x = Math.max(0, Math.sin(a.walkPhase) * 0.45);
        a.leftShoulder.rotation.x = -swing * 0.65;
        a.rightShoulder.rotation.x = swing * 0.65;
        a.headGroup.rotation.y = 0;
      } else {
        // Reached waypoint
        if (a.role === 'fob') {
          a.target.x = a.pos.x > 0 ? -24.0 : 10.5;
          a.waitTimer = 0.7;
        } else if (a.role === 'boarding') {
          if (a.stage === 0 && doorOpenForPlatform) {
            // Stage 1: visibly step up from platform (0.90m) into open coach doorway (1.51m)!
            a.stage = 1;
            const cCenterS = COACH_CONFIG.getCoachCenterS(params.headS, a.coachIdx);
            a.target.set(doorInsideX, COACH_FLOOR_Y, cCenterS + a.doorZLocal);
          } else if (a.stage === 1 && doorOpenForPlatform) {
            // Truly entered inside the coach! Now increment statistics & disappear inside coach
            if (this.boardingDone < this.boardingTarget) {
              this.boardingDone += 1;
              this.waitingCount = Math.max(0, this.boardingTarget - this.boardingDone);
              this.platformPassengers = Math.max(0, this.platformPassengers - 1);
              this.coachOccupancies[a.coachIdx] = Math.min(
                COACH_CAPACITY,
                this.coachOccupancies[a.coachIdx] + 1
              );
            }
            if (this.boardingDone >= this.boardingTarget) {
              a.active = false;
              a.root.visible = false;
            } else {
              // Respawn another passenger arriving from station concourse
              a.role = 'waiting';
              a.stage = 0;
              const spawnX = sideSign === 1 ? xMax - 0.4 : xMin + 0.6;
              const spawnZ = st.trackS + (Math.random() - 0.5) * 65;
              a.pos.set(spawnX, PLATFORM_Y, spawnZ);
              a.target.set(
                sideSign === 1 ? 6.4 : (xMin + xMax) * 0.5,
                PLATFORM_Y,
                st.trackS + (Math.random() - 0.5) * 45
              );
              a.root.position.copy(a.pos);
            }
          }
        } else if (a.role === 'alighting') {
          if (a.stage === 0) {
            // Stepped out of coach onto platform! Increment alighted counter NOW!
            a.stage = 1;
            if (this.alightingDone < this.alightingTarget) {
              this.alightingDone += 1;
              this.platformPassengers += 1;
              if (this.coachOccupancies[a.coachIdx] > 0) {
                this.coachOccupancies[a.coachIdx] -= 1;
              }
            }
            a.target.set(
              sideSign === 1 ? xMax - 0.6 : xMin + 0.6,
              PLATFORM_Y,
              st.trackS + (Math.random() - 0.5) * 70
            );
          } else {
            a.role = 'stroll';
            a.stage = 0;
            a.waitTimer = 0.8 + Math.random();
            a.target.set(
              sideSign === 1 ? 7.2 + Math.random() * 3.5 : xMin + 0.8 + Math.random() * 2.5,
              PLATFORM_Y,
              st.trackS + (Math.random() - 0.5) * 80
            );
          }
        } else if (a.role === 'staff') {
          a.waitTimer = 1.2 + Math.random() * 1.5;
          a.target.set(a.pos.x, PLATFORM_Y, st.trackS + (Math.random() - 0.5) * 90);
        } else {
          a.waitTimer = 0.9 + Math.random() * 2.2;
          const nextX = THREE.MathUtils.clamp(
            a.pos.x + (Math.random() - 0.5) * 2.4,
            xMin + 0.5,
            xMax - 0.5
          );
          const nextZ =
            st.trackS + THREE.MathUtils.clamp((Math.random() - 0.5) * 110, -68, 68);
          a.target.set(nextX, PLATFORM_Y, nextZ);
        }
      }
    }
  }

  public getStats(): PassengerActivityStats {
    const remainingOnTrain = this.coachOccupancies.reduce((sum, n) => sum + n, 0);
    return {
      boardingTarget: this.boardingTarget,
      alightingTarget: this.alightingTarget,
      boardingDone: this.boardingDone,
      alightingDone: this.alightingDone,
      remainingOnTrain,
      trainCapacity: COACH_CAPACITY * COACH_CONFIG.coachCount,
      platformPassengers: this.platformPassengers,
      waitingCount: Math.max(0, this.boardingTarget - this.boardingDone),
      coachOccupancies: [...this.coachOccupancies],
      coachCapacity: COACH_CAPACITY,
      isActive: this.boardingTarget > 0 || this.alightingTarget > 0,
    };
  }

  public dispose() {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
