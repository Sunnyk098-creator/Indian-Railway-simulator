import * as THREE from 'three';
import { TextureBundle } from './textures';
import { CabinControlId, CabinControlMeta, ReverserMode } from './types';

export const LAYER_OCCLUDE = 0;
export const LAYER_INTERACT = 1;

export interface CabinStateSnapshot {
  speedKmh: number;
  throttlePct: number;
  brakePct: number;
  brakeAppliedPct: number;
  brakePressureBar: number;
  emergencyBrakeActive: boolean;
  wiperActive: boolean;
  pantographUp: boolean;
  enginePowerPct: number;
  reverser: ReverserMode;
  leftDoorsOpen: boolean;
  rightDoorsOpen: boolean;
  headlightLevel: 0 | 1 | 2;
  signalIsRed: boolean;
  overspeedWarning: boolean;
  speakerActive: boolean;
}

export interface CabinHandles {
  group: THREE.Group;
  cameraAnchorLocal: THREE.Vector3;
  interactiveHitboxes: THREE.Mesh[];
  occlusionMeshes: THREE.Object3D[];
  setHighlight: (id: CabinControlId | null) => void;
  getControlMeta: (id: CabinControlId, state: CabinStateSnapshot) => CabinControlMeta;
  updateVisuals: (delta: number, state: CabinStateSnapshot, hornActive: boolean) => void;
  dispose: () => void;
}

export function buildDriverCabin(textures: TextureBundle): CabinHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const group = new THREE.Group();
  const occlusionMeshes: THREE.Object3D[] = [];
  const addOccluding = <T extends THREE.Object3D>(obj: T): T => {
    group.add(obj);
    occlusionMeshes.push(obj);
    return obj;
  };

  // Centered ergonomic driver eye position looking through wide panoramic windshield (+Z)
  const cameraAnchorLocal = new THREE.Vector3(0.0, 3.24, 7.72);

  // Materials matching Reference #4 sculpted modern cockpit
  const shellOffWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9dde2,
      roughness: 0.44,
      metalness: 0.14,
    })
  );
  const consolePanelLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xc5ccd4,
      roughness: 0.48,
      metalness: 0.18,
    })
  );
  const consoleAnthraciteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1b212a,
      roughness: 0.62,
      metalness: 0.34,
    })
  );
  const kneePadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x262d37,
      roughness: 0.78,
      metalness: 0.12,
    })
  );
  const cabWallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x454e59,
      roughness: 0.68,
      metalness: 0.22,
    })
  );
  const seatFabricMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x232a33,
      roughness: 0.88,
      metalness: 0.06,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.22,
      metalness: 0.88,
    })
  );
  const handleRubberMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x14181f,
      roughness: 0.72,
      metalness: 0.18,
    })
  );
  const windshieldGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xa5d8ff,
      transparent: true,
      opacity: 0.09,
      roughness: 0.06,
      metalness: 0.55,
      depthWrite: false,
    })
  );

  // =========================================================================
  // 1. CABIN SHELL (FLOOR, REAR BULKHEAD, SIDE WINDOWS, PANORAMIC WINDSHIELD)
  // =========================================================================
  const floor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.9, 0.08, 2.45)),
    consoleAnthraciteMat
  );
  floor.position.set(0, 1.82, 8.05);
  addOccluding(floor);

  // Rear bulkhead well behind camera (z = 6.82 -> 0.90m behind eye)
  const bulkhead = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.9, 2.38, 0.12)),
    cabWallMat
  );
  bulkhead.position.set(0, 2.98, 6.82);
  addOccluding(bulkhead);

  const ceiling = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.9, 0.1, 2.48)),
    cabWallMat
  );
  ceiling.position.set(0, 4.14, 8.04);
  addOccluding(ceiling);

  // Side walls & side windows (clear sightlines to platforms & signals)
  for (const sx of [-1.44, 1.44]) {
    const sideLower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.1, 1.18, 2.46)),
      cabWallMat
    );
    sideLower.position.set(sx, 2.38, 8.05);
    addOccluding(sideLower);

    const sideTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.1, 0.24, 2.46)),
      cabWallMat
    );
    sideTop.position.set(sx, 4.02, 8.05);
    addOccluding(sideTop);

    for (const pz of [6.96, 9.2]) {
      const pillar = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.12, 1.12, 0.16)),
        consoleAnthraciteMat
      );
      pillar.position.set(sx, 3.46, pz);
      if (pz > 8.5) pillar.rotation.x = 0.14;
      addOccluding(pillar);
    }

    const sideGlass = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(2.05, 0.98)),
      windshieldGlassMat
    );
    sideGlass.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    sideGlass.position.set(sx > 0 ? sx - 0.03 : sx + 0.03, 3.44, 8.08);
    group.add(sideGlass);
  }

  // Front lower apron strictly forward of z = 9.22 & below y = 3.04
  const frontSill = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.88, 0.22, 0.24)),
    consoleAnthraciteMat
  );
  frontSill.position.set(0, 2.98, 9.28);
  addOccluding(frontSill);

  const frontBrow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.88, 0.18, 0.24)),
    consoleAnthraciteMat
  );
  frontBrow.position.set(0, 4.02, 9.15);
  addOccluding(frontBrow);

  // Single wide unobstructed panoramic front windshield + twin wipers + sun visors
  const windshield = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.68, 0.96)),
    windshieldGlassMat
  );
  windshield.position.set(0, 3.51, 9.22);
  windshield.rotation.x = 0.14;
  windshield.rotation.y = Math.PI;
  group.add(windshield);

  const wiperPivots: Array<{ pivot: THREE.Group; baseAngle: number }> = [];
  for (const wx of [-0.52, 0.52]) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, 3.04, 9.21);
    pivot.rotation.x = 0.14;
    const arm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.022, 0.62, 0.018)),
      consoleAnthraciteMat
    );
    arm.position.y = 0.31;
    pivot.add(arm);
    const blade = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.016, 0.44, 0.024)),
      handleRubberMat
    );
    blade.position.set(0, 0.46, -0.01);
    pivot.add(blade);
    const baseAngle = wx < 0 ? 0.52 : -0.52;
    pivot.rotation.z = baseAngle;
    group.add(pivot);
    wiperPivots.push({ pivot, baseAngle });
  }

  for (const vx of [-0.68, 0.68]) {
    const visor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.12, 0.14, 0.025)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          transparent: true,
          opacity: 0.72,
          roughness: 0.3,
        })
      )
    );
    visor.position.set(vx, 3.92, 9.08);
    visor.rotation.x = -0.22;
    group.add(visor);
  }

  // =========================================================================
  // 2. CENTERED ERGONOMIC DRIVER'S SEAT (CLEARLY BELOW EYE HEIGHT y=3.24)
  // =========================================================================
  const seatGroup = new THREE.Group();
  seatGroup.position.set(0, 1.86, 7.42);
  const seatPedestal = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.15, 0.42, 12)),
    consoleAnthraciteMat
  );
  seatPedestal.position.y = 0.21;
  seatGroup.add(seatPedestal);

  const seatCushion = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.54, 0.11, 0.48)),
    seatFabricMat
  );
  seatCushion.position.y = 0.44;
  seatGroup.add(seatCushion);

  const seatBack = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.48, 0.56, 0.1)),
    seatFabricMat
  );
  seatBack.position.set(0, 0.75, -0.2);
  seatBack.rotation.x = -0.1;
  seatGroup.add(seatBack);

  const headrest = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.28, 0.18, 0.08)),
    seatFabricMat
  );
  headrest.position.set(0, 1.09, -0.23); // Top is y = 1.86 + 1.18 = 3.04 (< 3.24 eye!)
  seatGroup.add(headrest);

  for (const ax of [-0.31, 0.31]) {
    const armrest = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.07, 0.05, 0.34)),
      consoleAnthraciteMat
    );
    armrest.position.set(ax, 0.65, -0.02);
    seatGroup.add(armrest);
  }
  group.add(seatGroup);
  occlusionMeshes.push(seatGroup);

  // =========================================================================
  // 3. SCULPTED WRAPAROUND COCKPIT DESK (OFF-WHITE + ANTHRACITE, REF #4)
  // =========================================================================
  // Center knee-well & dark rubberized palm rest
  const deskCenterUnder = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.68, 0.8, 0.56)),
    consoleAnthraciteMat
  );
  deskCenterUnder.position.set(0, 2.24, 8.95);
  addOccluding(deskCenterUnder);

  const centerDeskLip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.68, 0.08, 0.46)),
    kneePadMat
  );
  centerDeskLip.position.set(0, 2.68, 8.58);
  addOccluding(centerDeskLip);

  // Left Wing (+X in loco space -> Driver's Left: Reverser, Horn, Headlight, Door Panel)
  const leftWing = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.12, 0.72)),
    shellOffWhiteMat
  );
  leftWing.position.set(0.8, 2.66, 8.55);
  leftWing.rotation.y = -0.14;
  addOccluding(leftWing);

  const leftPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.86, 0.02, 0.52)),
    consoleAnthraciteMat
  );
  leftPlate.position.set(0.78, 2.725, 8.54);
  leftPlate.rotation.y = -0.14;
  addOccluding(leftPlate);

  // Right Wing (-X in loco space -> Driver's Right: Master Throttle + Train Brake)
  const rightWing = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.06, 0.12, 0.72)),
    shellOffWhiteMat
  );
  rightWing.position.set(-0.8, 2.66, 8.55);
  rightWing.rotation.y = 0.14;
  addOccluding(rightWing);

  const rightPlate = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.86, 0.02, 0.52)),
    consolePanelLightMat
  );
  rightPlate.position.set(-0.76, 2.725, 8.54);
  rightPlate.rotation.y = 0.14;
  addOccluding(rightPlate);

  // Angled Wraparound Instrument Hood / Fascia across front of desk
  const centerHood = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.1, 0.36, 0.34)),
    consoleAnthraciteMat
  );
  centerHood.position.set(0, 2.86, 9.02);
  centerHood.rotation.x = -0.28;
  addOccluding(centerHood);

  const leftWingHood = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.92, 0.34, 0.3)),
    shellOffWhiteMat
  );
  leftWingHood.position.set(0.84, 2.85, 8.92);
  leftWingHood.rotation.x = -0.28;
  leftWingHood.rotation.y = -0.26;
  addOccluding(leftWingHood);

  const rightWingHood = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.92, 0.34, 0.3)),
    shellOffWhiteMat
  );
  rightWingHood.position.set(-0.84, 2.85, 8.92);
  rightWingHood.rotation.x = -0.28;
  rightWingHood.rotation.y = 0.26;
  addOccluding(rightWingHood);

  // =========================================================================
  // 4. INTERACTIVE CONTROLS REGISTRY & NON-OVERLAPPING LAYER_INTERACT HITBOXES
  // =========================================================================
  const interactiveHitboxes: THREE.Mesh[] = [];
  const controlMaterials = new Map<CabinControlId, THREE.MeshStandardMaterial[]>();
  const baseEmissives = new Map<THREE.MeshStandardMaterial, THREE.Color>();

  const registerControlVisual = (
    id: CabinControlId,
    visualMeshes: THREE.Mesh[],
    hitboxMesh: THREE.Mesh
  ) => {
    hitboxMesh.userData.controlId = id;
    hitboxMesh.layers.set(LAYER_INTERACT);
    interactiveHitboxes.push(hitboxMesh);
    const mats: THREE.MeshStandardMaterial[] = [];
    for (const m of visualMeshes) {
      // Also allow aiming directly at the visible 3D mesh itself for pixel-exact center/top picking
      m.userData.controlId = id;
      m.layers.enable(LAYER_INTERACT);
      interactiveHitboxes.push(m);
      if (m.material instanceof THREE.MeshStandardMaterial) {
        mats.push(m.material);
        if (!baseEmissives.has(m.material)) {
          baseEmissives.set(m.material, m.material.emissive.clone());
        }
      }
    }
    controlMaterials.set(id, mats);
  };

  const makeBoxHitbox = (w: number, h: number, d: number): THREE.Mesh =>
    new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w, h, d)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false }))
    );

  const makeCylHitbox = (r: number, h: number): THREE.Mesh =>
    new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(r, r, h, 12)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false }))
    );

  // --- A. MASTER THROTTLE LEVER (Driver's Right Inner, x = -0.36, z = 8.48) ---
  const throttleKnobMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.34, metalness: 0.38 })
  );
  const throttleGroup = new THREE.Group();
  throttleGroup.position.set(-0.36, 2.74, 8.48);

  const throttleSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.24)),
    consoleAnthraciteMat
  );
  throttleGroup.add(throttleSlot);

  const throttlePivot = new THREE.Group();
  throttleGroup.add(throttlePivot);
  const throttleShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.19, 10)),
    chromeMat
  );
  throttleShaft.position.y = 0.095;
  throttlePivot.add(throttleShaft);

  const throttleHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.028, 0.026, 0.12, 12)),
    throttleKnobMat
  );
  throttleHandle.rotation.z = Math.PI / 2;
  throttleHandle.position.y = 0.19;
  throttlePivot.add(throttleHandle);

  // Attach hitbox directly to rotating throttlePivot so aiming at shaft/handle center never drifts
  const throttleHit = makeBoxHitbox(0.16, 0.24, 0.12);
  throttleHit.position.y = 0.12;
  throttlePivot.add(throttleHit);
  registerControlVisual('throttle', [throttleHandle, throttleShaft], throttleHit);
  group.add(throttleGroup);

  // --- B. TRAIN BRAKE (A9) LEVER (Driver's Right Outer, x = -0.74, z = 8.48) ---
  const brakeKnobMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.34, metalness: 0.35 })
  );
  const brakeGroup = new THREE.Group();
  brakeGroup.position.set(-0.74, 2.74, 8.48);

  const brakeSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.11, 0.03, 0.24)),
    consoleAnthraciteMat
  );
  brakeGroup.add(brakeSlot);

  const brakePivot = new THREE.Group();
  brakeGroup.add(brakePivot);
  const brakeShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.014, 0.016, 0.19, 10)),
    chromeMat
  );
  brakeShaft.position.y = 0.095;
  brakePivot.add(brakeShaft);

  const brakeHandle = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.028, 0.026, 0.12, 12)),
    brakeKnobMat
  );
  brakeHandle.rotation.z = Math.PI / 2;
  brakeHandle.position.y = 0.19;
  brakePivot.add(brakeHandle);

  const brakeHit = makeBoxHitbox(0.16, 0.24, 0.12);
  brakeHit.position.y = 0.12;
  brakePivot.add(brakeHit);
  registerControlVisual('brake', [brakeHandle, brakeShaft], brakeHit);
  group.add(brakeGroup);

  // --- C. DIRECTION REVERSER (Driver's Left Inner, x = +0.58, z = 8.48) ---
  const revKnobMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.34, metalness: 0.35 })
  );
  const revGroup = new THREE.Group();
  revGroup.position.set(0.58, 2.74, 8.48);

  const revSlot = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.1, 0.028, 0.18)),
    consolePanelLightMat
  );
  revGroup.add(revSlot);

  const revPivot = new THREE.Group();
  revGroup.add(revPivot);
  const revShaft = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8)),
    chromeMat
  );
  revShaft.position.y = 0.07;
  revPivot.add(revShaft);

  const revHandle = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.085, 0.032, 0.042)),
    revKnobMat
  );
  revHandle.position.y = 0.14;
  revPivot.add(revHandle);

  const revHit = makeBoxHitbox(0.13, 0.18, 0.09);
  revHit.position.y = 0.09;
  revPivot.add(revHit);
  registerControlVisual('reverser', [revHandle, revShaft], revHit);
  group.add(revGroup);

  // --- D. RED HORN BUTTON (Driver's Left Front, x = +0.36, z = 8.36) ---
  const hornMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.25 })
  );
  const hornGroup = new THREE.Group();
  hornGroup.position.set(0.36, 2.74, 8.36);

  const hornBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.038, 0.044, 0.03, 14)),
    handleRubberMat
  );
  hornGroup.add(hornBase);

  const hornButton = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.03, 0.028, 0.045, 14)),
    hornMat
  );
  hornButton.position.y = 0.032;
  hornGroup.add(hornButton);

  const hornHit = makeCylHitbox(0.052, 0.09);
  hornHit.position.y = 0.04;
  hornGroup.add(hornHit);
  registerControlVisual('horn', [hornButton], hornHit);
  group.add(hornGroup);

  // --- E. HEADLIGHT ROTARY SWITCH (x = +0.58, z = 8.70) ---
  const headlightKnobMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.55 })
  );
  const hlGroup = new THREE.Group();
  hlGroup.position.set(0.58, 2.74, 8.7);

  const hlBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.026, 14)),
    handleRubberMat
  );
  hlGroup.add(hlBase);

  const hlKnob = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.022, 0.038, 0.068)),
    headlightKnobMat
  );
  hlKnob.position.y = 0.03;
  hlGroup.add(hlKnob);

  const hlHit = makeCylHitbox(0.052, 0.09);
  hlHit.position.y = 0.04;
  hlGroup.add(hlHit);
  registerControlVisual('headlight', [hlKnob], hlHit);
  group.add(hlGroup);

  // --- E2. EMERGENCY BRAKE MUSHROOM PLUNGER (x = -0.20, z = 8.70) ---
  const eBrkCapMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.28, metalness: 0.25 })
  );
  const eBrkCollarMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.2 })
  );
  const eBrkGroup = new THREE.Group();
  eBrkGroup.position.set(-0.2, 2.74, 8.7);
  const eBrkCollar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.048, 0.054, 0.026, 16)),
    eBrkCollarMat
  );
  eBrkGroup.add(eBrkCollar);
  const eBrkStem = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.016, 0.016, 0.045, 10)),
    chromeMat
  );
  eBrkStem.position.y = 0.028;
  eBrkGroup.add(eBrkStem);
  const eBrkCap = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.036, 0.032, 0.028, 16)),
    eBrkCapMat
  );
  eBrkCap.position.y = 0.052;
  eBrkGroup.add(eBrkCap);
  const eBrkHit = makeCylHitbox(0.056, 0.1);
  eBrkHit.position.y = 0.05;
  eBrkGroup.add(eBrkHit);
  registerControlVisual('emergency_brake', [eBrkCap, eBrkCollar], eBrkHit);
  group.add(eBrkGroup);

  // --- E3. WINDSHIELD WIPER ROTARY SWITCH (x = +0.58, z = 8.88) ---
  const wiperSwitchMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.32, metalness: 0.45 })
  );
  const wiperSwGroup = new THREE.Group();
  wiperSwGroup.position.set(0.58, 2.74, 8.88);
  const wiperSwBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.035, 0.04, 0.024, 14)),
    handleRubberMat
  );
  wiperSwGroup.add(wiperSwBase);
  const wiperSwKnob = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.02, 0.034, 0.06)),
    wiperSwitchMat
  );
  wiperSwKnob.position.y = 0.028;
  wiperSwGroup.add(wiperSwKnob);
  const wiperSwHit = makeCylHitbox(0.048, 0.085);
  wiperSwHit.position.y = 0.04;
  wiperSwGroup.add(wiperSwHit);
  registerControlVisual('wiper', [wiperSwKnob], wiperSwHit);
  group.add(wiperSwGroup);

  // --- E4. 25kV PANTOGRAPH RAISE/LOWER SWITCH (x = +0.36, z = 8.66) ---
  const pantoSwMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xf97316,
      emissiveIntensity: 0.35,
      roughness: 0.3,
    })
  );
  const pantoSwGroup = new THREE.Group();
  pantoSwGroup.position.set(0.36, 2.74, 8.66);
  const pantoSwBase = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.038, 0.042, 0.026, 14)),
    consoleAnthraciteMat
  );
  pantoSwGroup.add(pantoSwBase);
  const pantoSwKnob = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.036, 14)),
    pantoSwMat
  );
  pantoSwKnob.position.y = 0.03;
  pantoSwGroup.add(pantoSwKnob);
  const pantoSwHit = makeCylHitbox(0.05, 0.085);
  pantoSwHit.position.y = 0.04;
  pantoSwGroup.add(pantoSwHit);
  registerControlVisual('pantograph', [pantoSwKnob], pantoSwHit);
  group.add(pantoSwGroup);

  // --- F. 4 WELL-SPACED DOOR CONTROL BUTTONS (x = +0.92, z = 8.44, 18cm pitch) ---
  const doorPanel = new THREE.Group();
  doorPanel.position.set(0.92, 2.74, 8.44);
  doorPanel.rotation.y = -0.14;

  const dpBacking = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.36, 0.024, 0.34)),
    consolePanelLightMat
  );
  doorPanel.add(dpBacking);

  const doorSwitchSpecs: Array<{
    id: CabinControlId;
    x: number;
    z: number;
    color: number;
  }> = [
    { id: 'door_left_open', x: -0.09, z: 0.09, color: 0x22c55e },
    { id: 'door_right_open', x: 0.09, z: 0.09, color: 0x22c55e },
    { id: 'door_close_all', x: -0.09, z: -0.09, color: 0xef4444 },
    { id: 'door_open_all', x: 0.09, z: -0.09, color: 0x38bdf8 },
  ];

  const doorSwitchVisuals = new Map<CabinControlId, { mesh: THREE.Mesh }>();
  for (const sw of doorSwitchSpecs) {
    const swMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: sw.color,
        roughness: 0.32,
        metalness: 0.22,
      })
    );
    const bezel = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.034, 0.038, 0.02, 14)),
      consoleAnthraciteMat
    );
    bezel.position.set(sw.x, 0.015, sw.z);
    doorPanel.add(bezel);

    const btn = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.026, 0.028, 0.032, 14)),
      swMat
    );
    btn.position.set(sw.x, 0.028, sw.z);
    doorPanel.add(btn);

    const hit = makeCylHitbox(0.048, 0.085);
    hit.position.set(sw.x, 0.035, sw.z);
    doorPanel.add(hit);
    registerControlVisual(sw.id, [btn], hit);
    doorSwitchVisuals.set(sw.id, { mesh: btn });
  }
  group.add(doorPanel);

  // =========================================================================
  // 5. 3 MULTI-FUNCTION DISPLAYS (CENTER ETCS + RIGHT TRACTION + LEFT TIMETABLE)
  // =========================================================================
  // Center ETCS / Speedometer MFD + Physical Rotating Speed Needle
  const centerMfdGroup = new THREE.Group();
  centerMfdGroup.position.set(0, 2.91, 8.88);
  centerMfdGroup.rotation.x = -0.28;

  const centerBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.46, 0.34, 0.04)),
    consoleAnthraciteMat
  );
  centerMfdGroup.add(centerBezel);

  const centerScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.4, 0.28)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.cabScreenCenter,
      })
    )
  );
  centerScreen.position.z = -0.025;
  centerScreen.rotation.y = Math.PI;
  centerMfdGroup.add(centerScreen);

  const speedNeedlePivot = new THREE.Group();
  speedNeedlePivot.position.set(0.059, 0.012, -0.031);
  const speedNeedleMesh = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.007, 0.068, 0.005)),
    trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316 }))
  );
  speedNeedleMesh.position.y = 0.028;
  speedNeedlePivot.add(speedNeedleMesh);
  centerMfdGroup.add(speedNeedlePivot);

  group.add(centerMfdGroup);
  occlusionMeshes.push(centerBezel);

  // Right MFD (Traction & Pneumatics Diagnostics)
  const rightMfdGroup = new THREE.Group();
  rightMfdGroup.position.set(-0.78, 2.9, 8.8);
  rightMfdGroup.rotation.x = -0.28;
  rightMfdGroup.rotation.y = 0.26;

  const rightBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.32, 0.04)),
    consoleAnthraciteMat
  );
  rightMfdGroup.add(rightBezel);

  const rightScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.38, 0.26)),
    trackMat(new THREE.MeshBasicMaterial({ map: textures.cabScreenRight }))
  );
  rightScreen.position.z = -0.025;
  rightScreen.rotation.y = Math.PI;
  rightMfdGroup.add(rightScreen);
  group.add(rightMfdGroup);
  occlusionMeshes.push(rightBezel);

  // Left MFD (Interactive Schedule & Timetable Screen)
  const leftMfdGroup = new THREE.Group();
  leftMfdGroup.position.set(0.78, 2.9, 8.8);
  leftMfdGroup.rotation.x = -0.28;
  leftMfdGroup.rotation.y = -0.26;

  const leftBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.32, 0.04)),
    consoleAnthraciteMat
  );
  leftMfdGroup.add(leftBezel);

  const ttScreenMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.cabScreenLeft,
      emissive: 0x0ea5e9,
      emissiveMap: textures.cabScreenLeft,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    })
  );
  const ttScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.38, 0.26)),
    ttScreenMat
  );
  ttScreen.position.z = -0.025;
  ttScreen.rotation.y = Math.PI;
  leftMfdGroup.add(ttScreen);

  const ttHit = makeBoxHitbox(0.42, 0.28, 0.06);
  ttHit.position.z = -0.028;
  leftMfdGroup.add(ttHit);
  registerControlVisual('timetable_screen', [ttScreen], ttHit);
  group.add(leftMfdGroup);
  occlusionMeshes.push(leftBezel);

  // Small compact auxiliary analog dials flanking center MFD (Power & Brake Pressure)
  const buildMiniGauge = (x: number, y: number, z: number, dialTex: THREE.Texture) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.x = -0.28;

    const rim = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.068, 0.072, 0.028, 18)),
      consoleAnthraciteMat
    );
    rim.rotation.x = Math.PI / 2;
    g.add(rim);

    const face = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.062, 18)),
      trackMat(new THREE.MeshBasicMaterial({ map: dialTex }))
    );
    face.rotation.y = Math.PI;
    face.position.z = -0.019;
    g.add(face);

    const needlePivot = new THREE.Group();
    needlePivot.position.z = -0.025;
    const needle = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.005, 0.044, 0.004)),
      trackMat(new THREE.MeshBasicMaterial({ color: 0xf97316 }))
    );
    needle.position.y = 0.019;
    needlePivot.add(needle);
    g.add(needlePivot);

    group.add(g);
    return needlePivot;
  };

  const powerNeedle = buildMiniGauge(-0.34, 2.95, 8.92, textures.powerDial);
  const pressureNeedle = buildMiniGauge(-0.34, 2.8, 8.87, textures.pressureDial);

  // 4 Physical LED Warning Lamps on Left of Center MFD
  const makeLamp = (x: number, y: number, z: number, color: number) => {
    const mat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1e293b,
        emissive: color,
        emissiveIntensity: 0.06,
        roughness: 0.22,
      })
    );
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.015, 10, 10)),
      mat
    );
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mat;
  };

  const lampDoorMat = makeLamp(0.32, 2.97, 8.91, 0xf59e0b);
  const lampSignalMat = makeLamp(0.32, 2.91, 8.89, 0xef4444);
  const lampBrakeMat = makeLamp(0.32, 2.85, 8.87, 0xeab308);
  const lampOverspeedMat = makeLamp(0.32, 2.79, 8.85, 0xef4444);

  // =========================================================================
  // 6. OVERHEAD RAILWAY COMMUNICATION RADIO SPEAKER & WARM CAB DOME LIGHT
  // =========================================================================
  const cabDomeLight = new THREE.PointLight(0xfff4e0, 0.55, 4.5, 1.5);
  cabDomeLight.position.set(0, 3.92, 8.35);
  group.add(cabDomeLight);

  const speakerGroup = new THREE.Group();
  speakerGroup.position.set(1.14, 3.84, 8.82);
  speakerGroup.rotation.y = -0.45;
  const spkBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.2, 0.16, 0.11)),
    consoleAnthraciteMat
  );
  speakerGroup.add(spkBox);

  const spkGrille = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.055, 16)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.5 }))
  );
  spkGrille.rotation.y = Math.PI;
  spkGrille.position.z = -0.058;
  speakerGroup.add(spkGrille);

  const spkLedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x064e3b,
      emissive: 0x10b981,
      emissiveIntensity: 0.1,
    })
  );
  const spkLed = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.01, 8, 8)),
    spkLedMat
  );
  spkLed.position.set(0.065, 0.048, -0.058);
  speakerGroup.add(spkLed);
  group.add(speakerGroup);

  // Highlight state
  let currentHighlight: CabinControlId | null = null;
  const setHighlight = (id: CabinControlId | null) => {
    if (id === currentHighlight) return;
    if (currentHighlight) {
      const prevMats = controlMaterials.get(currentHighlight) || [];
      for (const m of prevMats) {
        const orig = baseEmissives.get(m);
        if (orig) m.emissive.copy(orig);
      }
    }
    currentHighlight = id;
    if (id) {
      const nextMats = controlMaterials.get(id) || [];
      for (const m of nextMats) {
        m.emissive.setHex(0x886611);
      }
    }
  };

  const formatReverserLabel = (r: ReverserMode): string => {
    switch (r) {
      case 'reverse':
        return 'REVERSE';
      case 'neutral':
        return 'NEUTRAL';
      case 'forward':
        return 'FORWARD';
    }
  };

  const getControlMeta = (
    id: CabinControlId,
    state: CabinStateSnapshot
  ): CabinControlMeta => {
    switch (id) {
      case 'throttle':
        return {
          id,
          name: 'Master Throttle',
          symbol: 'PWR',
          interactionType: 'drag_vertical',
          hint: 'Drag Up / Down',
          valueText: `${state.throttlePct}%`,
        };
      case 'brake':
        return {
          id,
          name: 'Train Brake (A9)',
          symbol: 'BRK',
          interactionType: 'drag_vertical',
          hint: 'Drag Up / Down',
          valueText: `${Math.round(state.brakePct)}%`,
        };
      case 'reverser':
        return {
          id,
          name: 'Direction Reverser',
          symbol: 'DIR',
          interactionType: 'tap',
          hint: 'Tap to Shift',
          valueText: formatReverserLabel(state.reverser),
        };
      case 'horn':
        return {
          id,
          name: 'Locomotive Horn',
          symbol: 'HRN',
          interactionType: 'hold',
          hint: 'Hold to Sound',
          valueText: 'Dual Tone',
        };
      case 'headlight':
        return {
          id,
          name: 'Headlight Control',
          symbol: 'LGT',
          interactionType: 'tap',
          hint: 'Tap to Cycle',
          valueText:
            state.headlightLevel === 2
              ? 'Bright'
              : state.headlightLevel === 1
              ? 'Dim'
              : 'Off',
        };
      case 'door_left_open':
        return {
          id,
          name: 'Open Left Doors',
          symbol: 'L-DR',
          interactionType: 'tap',
          hint: 'Tap Switch',
          valueText: state.leftDoorsOpen ? 'Open' : 'Closed',
        };
      case 'door_right_open':
        return {
          id,
          name: 'Open Right Doors',
          symbol: 'R-DR',
          interactionType: 'tap',
          hint: 'Tap Switch',
          valueText: state.rightDoorsOpen ? 'Open' : 'Closed',
        };
      case 'door_close_all':
        return {
          id,
          name: 'Close All Doors',
          symbol: 'CLS',
          interactionType: 'tap',
          hint: 'Tap Switch',
          valueText:
            !state.leftDoorsOpen && !state.rightDoorsOpen ? 'Locked' : 'Close',
        };
      case 'door_open_all':
        return {
          id,
          name: 'Open All Doors',
          symbol: 'ALL',
          interactionType: 'tap',
          hint: 'Tap Switch',
          valueText:
            state.leftDoorsOpen && state.rightDoorsOpen ? 'Both Open' : 'Open',
        };
      case 'emergency_brake':
        return {
          id,
          name: 'Emergency Brake',
          symbol: 'E-BRK',
          interactionType: 'tap',
          hint: state.emergencyBrakeActive ? 'Tap to Reset' : 'Tap to Slam',
          valueText: state.emergencyBrakeActive ? 'ENGAGED' : 'Armed',
        };
      case 'wiper':
        return {
          id,
          name: 'Windshield Wipers',
          symbol: 'WIPER',
          interactionType: 'tap',
          hint: 'Tap On / Off',
          valueText: state.wiperActive ? 'Sweeping' : 'Parked',
        };
      case 'pantograph':
        return {
          id,
          name: '25kV Pantograph',
          symbol: 'PANTO',
          interactionType: 'tap',
          hint: 'Tap Raise / Lower',
          valueText: state.pantographUp ? 'Raised' : 'Lowered',
        };
      case 'timetable_screen':
        return {
          id,
          name: 'Route Timetable',
          symbol: 'SCH',
          interactionType: 'tap',
          hint: 'Tap to View',
          valueText: '5 Stations',
        };
    }
  };

  let curThrottleAngle = -0.45;
  let curBrakeAngle = 0.58;
  let curRevAngle = 0;
  let wiperPhase = 0;

  const updateVisuals = (
    delta: number,
    state: CabinStateSnapshot,
    hornActive: boolean
  ) => {
    const dt = Math.min(delta, 0.08);

    // 1. Throttle Lever (-0.48 idle backward to +0.58 max forward, continuous!)
    const targetThrottleAng = -0.48 + (state.throttlePct / 100) * 1.06;
    curThrottleAngle = THREE.MathUtils.damp(curThrottleAngle, targetThrottleAng, 14, dt);
    throttlePivot.rotation.x = curThrottleAngle;

    // 2. Brake Lever (-0.48 released to +0.58 100% applied, continuous!)
    const targetBrakeAng = -0.48 + (state.brakePct / 100) * 1.06;
    curBrakeAngle = THREE.MathUtils.damp(curBrakeAngle, targetBrakeAng, 14, dt);
    brakePivot.rotation.x = curBrakeAngle;

    // 3. Reverser Lever (3-position: reverse / neutral / forward)
    const revMap: Record<ReverserMode, number> = {
      reverse: -0.46,
      neutral: 0,
      forward: 0.46,
    };
    curRevAngle = THREE.MathUtils.damp(curRevAngle, revMap[state.reverser], 16, dt);
    revPivot.rotation.x = curRevAngle;

    // 4. Horn depress & Emergency Brake plunger & Wiper/Panto switches
    hornButton.position.y = hornActive ? 0.018 : 0.032;
    eBrkCap.position.y = state.emergencyBrakeActive ? 0.028 : 0.052;
    eBrkCapMat.emissive.setHex(state.emergencyBrakeActive ? 0xef4444 : 0x000000);
    eBrkCapMat.emissiveIntensity = state.emergencyBrakeActive ? 1.5 : 0;

    wiperSwKnob.rotation.y = state.wiperActive ? 0.65 : -0.65;
    pantoSwKnob.position.y = state.pantographUp ? 0.036 : 0.022;
    pantoSwMat.emissive.setHex(state.pantographUp ? 0x22c55e : 0xf97316);
    pantoSwMat.emissiveIntensity = state.pantographUp ? 0.85 : 0.25;

    // 4b. Animated Windshield Wipers
    if (state.wiperActive) {
      wiperPhase += dt * 3.8;
      const sweep = Math.sin(wiperPhase) * 0.56;
      for (const wp of wiperPivots) {
        wp.pivot.rotation.z = sweep;
      }
    } else {
      for (const wp of wiperPivots) {
        wp.pivot.rotation.z = THREE.MathUtils.damp(
          wp.pivot.rotation.z,
          wp.baseAngle,
          8,
          dt
        );
      }
    }

    // 5. Headlight knob angle
    hlKnob.rotation.y = (state.headlightLevel - 1) * -0.7;

    // 6. Gauge & ETCS Speedometer Needles
    const setNeedle = (pivot: THREE.Group, frac: number) => {
      const clamped = THREE.MathUtils.clamp(frac, 0, 1);
      pivot.rotation.z = THREE.MathUtils.lerp(2.35, -2.35, clamped);
    };
    setNeedle(speedNeedlePivot, state.speedKmh / 140);
    setNeedle(powerNeedle, state.enginePowerPct / 100);
    setNeedle(pressureNeedle, state.brakePressureBar / 6);

    // 7. Warning Lamps
    const anyDoor = state.leftDoorsOpen || state.rightDoorsOpen;
    lampDoorMat.emissiveIntensity = anyDoor ? 1.8 : 0.06;
    lampSignalMat.emissiveIntensity = state.signalIsRed ? 1.8 : 0.06;
    lampBrakeMat.emissiveIntensity =
      state.emergencyBrakeActive || state.brakePct > 5 ? 1.6 : 0.06;
    lampOverspeedMat.emissiveIntensity =
      state.overspeedWarning || state.emergencyBrakeActive ? 2.2 : 0.06;

    // 8. Door Switch Illuminated Status
    const leftVis = doorSwitchVisuals.get('door_left_open');
    const rightVis = doorSwitchVisuals.get('door_right_open');
    if (leftVis && leftVis.mesh.material instanceof THREE.MeshStandardMaterial) {
      leftVis.mesh.material.emissive.setHex(state.leftDoorsOpen ? 0x16a34a : 0x000000);
      leftVis.mesh.material.emissiveIntensity = state.leftDoorsOpen ? 1.1 : 0;
    }
    if (rightVis && rightVis.mesh.material instanceof THREE.MeshStandardMaterial) {
      rightVis.mesh.material.emissive.setHex(state.rightDoorsOpen ? 0x16a34a : 0x000000);
      rightVis.mesh.material.emissiveIntensity = state.rightDoorsOpen ? 1.1 : 0;
    }

    // 9. Speaker LED
    spkLedMat.emissiveIntensity = state.speakerActive ? 2.0 : 0.12;
  };

  return {
    group,
    cameraAnchorLocal,
    interactiveHitboxes,
    occlusionMeshes,
    setHighlight,
    getControlMeta,
    updateVisuals,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
