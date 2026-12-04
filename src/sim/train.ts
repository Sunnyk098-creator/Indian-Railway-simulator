import * as THREE from 'three';
import { buildDriverCabin, CabinHandles, CabinStateSnapshot } from './cabin';
import { sampleTrackTransform } from './route';
import { TextureBundle } from './textures';

export const TRACK_2_X = 2.5;
export const CONSIST_TOTAL_LENGTH_M = 175.5;
const RAIL_TOP_Y = 0.36;

export const COACH_CONFIG = {
  locoLen: 19.2,
  locoHalf: 9.6,
  coachLen: 21.2,
  coachGap: 1.05,
  coachCount: 7,
  floorY: 1.51,
  doorZs: [-9.45, 9.45] as const,
  getCoachCenterS(headS: number, coachIdx: number): number {
    const locoCenterS = headS - 9.6;
    const offsetFromCenter = 9.6 + 1.05 + 21.2 / 2 + coachIdx * (21.2 + 1.05);
    return locoCenterS - offsetFromCenter;
  },
};

export interface CoachDoorMatch {
  coachIndex: number;
  side: 'left' | 'right';
  doorZLocal: number;
  distance: number;
}

export interface TrainVisualHandles {
  root: THREE.Group;
  locoGroup: THREE.Group;
  cabin: CabinHandles;
  getCabBoardingWorldPos: (out?: THREE.Vector3) => THREE.Vector3;
  getCabCameraWorldTransform: (posOut: THREE.Vector3, quatOut: THREE.Quaternion) => void;
  getConsistInspectAnchor: (out?: THREE.Vector3) => THREE.Vector3;
  getExteriorViewTransform: (
    mode: 'front' | 'rear' | 'side',
    zoomDist: number,
    posOut: THREE.Vector3,
    lookOut: THREE.Vector3
  ) => void;
  getCoachWorldTransform: (
    coachIndex: number,
    posOut: THREE.Vector3,
    quatOut: THREE.Quaternion
  ) => void;
  findNearbyCoachDoor: (
    playerWorldPos: THREE.Vector3,
    leftDoorsOpen: boolean,
    rightDoorsOpen: boolean
  ) => CoachDoorMatch | null;
  getCoachExitWorldPos: (
    coachIndex: number,
    side: 'left' | 'right',
    doorZLocal: number,
    out?: THREE.Vector3
  ) => THREE.Vector3;
  setActiveInteriorCoach: (coachIndex: number | null) => void;
  updateConsist: (
    delta: number,
    headS: number,
    speedMs: number,
    cabinState: CabinStateSnapshot,
    hornActive: boolean,
    derailRollRad: number
  ) => void;
  dispose: () => void;
}

export function buildExpressTrain(
  scene: THREE.Scene,
  textures: TextureBundle
): TrainVisualHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const root = new THREE.Group();
  scene.add(root);

  const rotatingWheels: Array<{ mesh: THREE.Object3D; radius: number }> = [];
  const ceilingFans: THREE.Group[] = [];
  const leftDoorMeshes: THREE.Mesh[] = [];
  const rightDoorMeshes: THREE.Mesh[] = [];

  // Shared PBR Materials
  const darkSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e252d, roughness: 0.54, metalness: 0.78 })
  );
  const wheelSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x52606d, roughness: 0.32, metalness: 0.9 })
  );
  const redBufferMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.25 })
  );
  const whiteTrimMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.38, metalness: 0.16 })
  );
  const crimsonBodyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9e1c24, roughness: 0.38, metalness: 0.24 })
  );
  const safetyYellowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.3 })
  );
  const roofGreyMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x8b96a3, roughness: 0.48, metalness: 0.46 })
  );
  const insulatorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.28, metalness: 0.12 })
  );
  const glassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.88 })
  );
  const clearTintGlassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.65,
      depthWrite: false,
    })
  );
  const headlightMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xfffbeb })
  );
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const tailLightMat = trackMat(
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  const pantographRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.45 })
  );
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const buildWheelset = (radius: number): THREE.Group => {
    const axleGroup = new THREE.Group();
    const treadGeo = trackGeo(new THREE.CylinderGeometry(radius, radius, 0.13, 18));
    treadGeo.rotateZ(Math.PI / 2);
    const flangeGeo = trackGeo(
      new THREE.CylinderGeometry(radius + 0.035, radius + 0.035, 0.03, 18)
    );
    flangeGeo.rotateZ(Math.PI / 2);
    const axleGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 1.85, 10));
    axleGeo.rotateZ(Math.PI / 2);

    const axle = new THREE.Mesh(axleGeo, darkSteelMat);
    axleGroup.add(axle);

    for (const side of [-1, 1]) {
      const wheel = new THREE.Mesh(treadGeo, wheelSteelMat);
      wheel.position.x = side * 0.84;
      axleGroup.add(wheel);

      const flange = new THREE.Mesh(flangeGeo, wheelSteelMat);
      flange.position.x = side * 0.77;
      axleGroup.add(flange);
    }
    return axleGroup;
  };

  // =========================================================================
  // 1. INDIAN ELECTRIC LOCOMOTIVE (ZERO CAB OVERLAP + AERODYNAMIC NOSE)
  // =========================================================================
  const locoGroup = new THREE.Group();
  const locoLen = COACH_CONFIG.locoLen;
  const locoHalf = COACH_CONFIG.locoHalf;
  root.add(locoGroup);

  const locoShadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(4.2, locoLen + 2)),
    shadowMat
  );
  locoShadow.rotation.x = -Math.PI / 2;
  locoShadow.position.y = 0.168;
  locoGroup.add(locoShadow);

  const chassis = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.96, 0.34, locoLen - 0.3)),
    darkSteelMat
  );
  chassis.position.y = 1.52;
  chassis.castShadow = true;
  locoGroup.add(chassis);

  const underTank = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.24, 0.62, 5.2)),
    darkSteelMat
  );
  underTank.position.y = 1.04;
  locoGroup.add(underTank);

  for (const tz of [-3.4, 3.4]) {
    const airCyl = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 1.9, 12)),
      roofGreyMat
    );
    airCyl.rotation.z = Math.PI / 2;
    airCyl.position.set(0, 1.02, tz);
    locoGroup.add(airCyl);
  }

  const locoWheelR = 0.54;
  const springGeo = trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.28, 10));
  for (const bogieZ of [-5.2, 5.2]) {
    const bogieFrame = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.38, 0.34, 4.4)),
      darkSteelMat
    );
    bogieFrame.position.set(0, 1.02, bogieZ);
    locoGroup.add(bogieFrame);

    for (const sx of [-1.18, 1.18]) {
      const sideBeam = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 0.26, 4.35)),
        wheelSteelMat
      );
      sideBeam.position.set(sx, 0.94, bogieZ);
      locoGroup.add(sideBeam);
      for (const sz of [-0.78, 0.78]) {
        const sp = new THREE.Mesh(springGeo, safetyYellowMat);
        sp.position.set(sx, 1.12, bogieZ + sz);
        locoGroup.add(sp);
      }
    }

    for (const axOff of [-1.55, 0, 1.55]) {
      const ws = buildWheelset(locoWheelR);
      ws.position.set(0, RAIL_TOP_Y + locoWheelR, bogieZ + axOff);
      locoGroup.add(ws);
      rotatingWheels.push({ mesh: ws, radius: locoWheelR });
    }
  }

  const locoSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.locoSide,
      roughness: 0.36,
      metalness: 0.26,
    })
  );
  const bodyCore = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.04, 2.52, 14.15)),
    [
      locoSideMat,
      locoSideMat,
      roofGreyMat,
      darkSteelMat,
      crimsonBodyMat,
      crimsonBodyMat,
    ]
  );
  bodyCore.position.set(0, 2.94, -0.325);
  bodyCore.castShadow = true;
  bodyCore.receiveShadow = true;
  locoGroup.add(bodyCore);

  const roofCurve = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.58, 0.26, 16.5)),
    roofGreyMat
  );
  roofCurve.position.set(0, 4.32, 0.75);
  roofCurve.castShadow = true;
  locoGroup.add(roofCurve);

  const cabin = buildDriverCabin(textures);
  locoGroup.add(cabin.group);

  // Front Exterior Aerodynamic Nose
  const frontNoseGroup = new THREE.Group();
  frontNoseGroup.position.z = 7.4;

  const cabUnderApron = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.02, 0.36, 2.05)),
    crimsonBodyMat
  );
  cabUnderApron.position.set(0, 1.62, 1.0);
  frontNoseGroup.add(cabUnderApron);

  const noseShape = new THREE.Shape();
  noseShape.moveTo(0, 0);
  noseShape.lineTo(1.02, 0.08);
  noseShape.lineTo(0.86, 0.96);
  noseShape.lineTo(0.0, 1.24);
  noseShape.closePath();

  const slopedNoseGeo = trackGeo(
    new THREE.ExtrudeGeometry(noseShape, {
      depth: 2.92,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 2,
    })
  );
  slopedNoseGeo.rotateY(-Math.PI / 2);
  slopedNoseGeo.translate(1.46, 0, 0);
  const slopedNose = new THREE.Mesh(slopedNoseGeo, whiteTrimMat);
  slopedNose.position.set(0, 1.68, 1.94);
  slopedNose.castShadow = true;
  frontNoseGroup.add(slopedNose);

  const noseBand = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.0, 0.36, 0.92)),
    crimsonBodyMat
  );
  noseBand.position.set(0, 2.04, 2.38);
  frontNoseGroup.add(noseBand);

  for (const px of [-1.45, 1.45]) {
    const cornerPillar = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.14, 1.12, 0.16)),
      whiteTrimMat
    );
    cornerPillar.position.set(px, 3.46, 1.88);
    cornerPillar.rotation.x = 0.14;
    frontNoseGroup.add(cornerPillar);

    const mirrorArm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.22, 0.04, 0.04)),
      darkSteelMat
    );
    mirrorArm.position.set(px + Math.sign(px) * 0.12, 3.42, 1.66);
    frontNoseGroup.add(mirrorArm);

    const mirrorHousing = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.34, 0.12)),
      darkSteelMat
    );
    mirrorHousing.position.set(px + Math.sign(px) * 0.22, 3.36, 1.64);
    frontNoseGroup.add(mirrorHousing);
  }

  const roofBrow = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.0, 0.2, 0.32)),
    whiteTrimMat
  );
  roofBrow.position.set(0, 4.1, 1.78);
  frontNoseGroup.add(roofBrow);

  for (const sx of [-1.515, 1.515]) {
    const cabDoor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 1.92, 0.72)),
      crimsonBodyMat
    );
    cabDoor.position.set(sx, 2.74, 0.02);
    frontNoseGroup.add(cabDoor);

    const doorWin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.052, 0.56, 0.42)),
      glassMat
    );
    doorWin.position.set(sx, 3.34, 0.02);
    frontNoseGroup.add(doorWin);

    for (const hz of [-0.38, 0.42]) {
      const rail = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 1.45, 8)),
        safetyYellowMat
      );
      rail.position.set(sx + Math.sign(sx) * 0.07, 2.35, hz);
      frontNoseGroup.add(rail);
    }

    for (const sy of [0.95, 1.24]) {
      const step = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18, 0.04, 0.76)),
        darkSteelMat
      );
      step.position.set(sx + Math.sign(sx) * 0.04, sy, 0.02);
      frontNoseGroup.add(step);
    }
  }

  const frontBufferBeam = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.88, 0.4, 0.24)),
    redBufferMat
  );
  frontBufferBeam.position.set(0, 1.42, 2.94);
  frontNoseGroup.add(frontBufferBeam);

  for (const bx of [-0.94, 0.94]) {
    const buffer = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.15, 0.17, 0.42, 12)),
      darkSteelMat
    );
    buffer.rotation.x = Math.PI / 2;
    buffer.position.set(bx, 1.42, 3.16);
    frontNoseGroup.add(buffer);
  }
  const frontCoupler = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.24, 0.2, 0.55)),
    darkSteelMat
  );
  frontCoupler.position.set(0, 1.38, 3.18);
  frontNoseGroup.add(frontCoupler);

  const frontGuard = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.4, 0.46, 0.34)),
    darkSteelMat
  );
  frontGuard.position.set(0, 0.92, 2.88);
  frontGuard.rotation.x = -0.25;
  frontNoseGroup.add(frontGuard);

  const headlightBox = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.76, 0.32, 0.14)),
    darkSteelMat
  );
  headlightBox.position.set(0, 2.28, 2.85);
  frontNoseGroup.add(headlightBox);

  for (const hx of [-0.18, 0.18]) {
    const lamp = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.11, 14)),
      headlightMat
    );
    lamp.position.set(hx, 2.28, 2.93);
    frontNoseGroup.add(lamp);
  }

  const beamCone = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(2.4, 18, 16, 1, true)),
    beamMat
  );
  beamCone.rotation.x = -Math.PI / 2;
  beamCone.position.set(0, 2.2, 11.8);
  frontNoseGroup.add(beamCone);

  const locoSpotLight = new THREE.SpotLight(0xfffbeb, 0, 78, Math.PI / 6, 0.45, 1.4);
  locoSpotLight.position.set(0, 2.32, 2.95);
  locoSpotLight.target.position.set(0, 0.5, 34);
  frontNoseGroup.add(locoSpotLight);
  frontNoseGroup.add(locoSpotLight.target);

  locoGroup.add(frontNoseGroup);

  // Rear Cab Nose (-Z)
  const rearNoseGroup = new THREE.Group();
  rearNoseGroup.position.z = -7.4;
  rearNoseGroup.rotation.y = Math.PI;
  const rearLower = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.02, 1.48, 2.2)),
    crimsonBodyMat
  );
  rearLower.position.set(0, 2.38, 1.05);
  rearNoseGroup.add(rearLower);
  const rearUpper = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.96, 1.12, 1.95)),
    whiteTrimMat
  );
  rearUpper.position.set(0, 3.62, 0.85);
  rearUpper.rotation.x = 0.14;
  rearNoseGroup.add(rearUpper);
  for (const wx of [-0.72, 0.72]) {
    const ws = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.08, 0.68, 0.08)),
      glassMat
    );
    ws.position.set(wx, 3.66, 1.83);
    ws.rotation.x = 0.14;
    rearNoseGroup.add(ws);
  }
  for (const tx of [-1.05, 1.05]) {
    const tail = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.08, 10)),
      tailLightMat
    );
    tail.position.set(tx, 2.2, 2.18);
    rearNoseGroup.add(tail);
  }
  locoGroup.add(rearNoseGroup);

  // Roof Dynamic Brake Grid, Ceramic HV Insulators, Busbar & Pantographs
  const roofResistor = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.75, 0.28, 3.6)),
    darkSteelMat
  );
  roofResistor.position.set(0, 4.55, 0);
  locoGroup.add(roofResistor);

  const roofBusbar = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 9.6, 8)),
    pantographRedMat
  );
  roofBusbar.rotation.x = Math.PI / 2;
  roofBusbar.position.set(0.55, 4.62, 0);
  locoGroup.add(roofBusbar);

  for (const iz of [-3.8, -1.8, 1.8, 3.8]) {
    const ins = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 0.24, 10)),
      insulatorMat
    );
    ins.position.set(0.55, 4.5, iz);
    locoGroup.add(ins);
  }

  // Roof Flasher Warning Beacon
  const roofBeacon = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 12)),
    trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.7,
        roughness: 0.25,
      })
    )
  );
  roofBeacon.position.set(0, 4.56, 6.2);
  locoGroup.add(roofBeacon);

  let rearPantoLiftGroup: THREE.Group | null = null;
  let rearPantoBow: THREE.Mesh | null = null;
  let pantoLiftFrac = 1.0;

  const buildPantograph = (pz: number, isActiveRear: boolean) => {
    const panto = new THREE.Group();
    const base = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.1, 0.14, 1.4)),
      pantographRedMat
    );
    panto.add(base);

    const armGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.72, 0.06));
    if (isActiveRear) {
      const liftGroup = new THREE.Group();
      for (const sx of [-0.45, 0.45]) {
        const lowerArm = new THREE.Mesh(armGeo, pantographRedMat);
        lowerArm.position.set(sx, 0.34, -0.25);
        lowerArm.rotation.x = -0.68;
        liftGroup.add(lowerArm);

        const upperArm = new THREE.Mesh(armGeo, pantographRedMat);
        upperArm.position.set(sx, 0.76, -0.22);
        upperArm.rotation.x = 0.68;
        liftGroup.add(upperArm);
      }
      const bow = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.45, 0.05, 0.22)),
        roofGreyMat
      );
      bow.position.set(0, 1.07, 0.05);
      liftGroup.add(bow);
      panto.add(liftGroup);
      rearPantoLiftGroup = liftGroup;
      rearPantoBow = bow;
    } else {
      const folded = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.2, 0.12, 1.1)),
        pantographRedMat
      );
      folded.position.y = 0.14;
      panto.add(folded);
    }
    panto.position.set(0, 4.46, pz);
    locoGroup.add(panto);
  };
  buildPantograph(4.6, false);
  buildPantograph(-4.6, true);

  // =========================================================================
  // 2. 7 WALKABLE PASSENGER COACHES WITH SEATS, RACKS, FANS, LIGHTS & SLIDING DOORS
  // =========================================================================
  const coachSideMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.coachSide,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.36,
      metalness: 0.24,
    })
  );
  const coachEndMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.52,
      metalness: 0.26,
      side: THREE.DoubleSide,
    })
  );
  const coachFloorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f4752, roughness: 0.85, metalness: 0.08 })
  );
  const coachAisleCarpetMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.9, metalness: 0.02 })
  );
  const coachCeilingMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55, metalness: 0.12 })
  );
  const coachLedStripMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    })
  );
  const seatCushionMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.84, metalness: 0.06 })
  );
  const seatFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.42, metalness: 0.65 })
  );
  const luggageRackMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.72 })
  );
  const partitionMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.18 })
  );
  const infoBoardMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.coachInfoBoard,
      emissive: 0xf59e0b,
      emissiveMap: textures.coachInfoBoard,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    })
  );
  const doorRedMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.3,
      metalness: 0.28,
    })
  );
  const bellowsMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 })
  );

  const coachLen = COACH_CONFIG.coachLen;
  const coachGap = COACH_CONFIG.coachGap;
  const coachCount = COACH_CONFIG.coachCount;
  const coachWheelR = 0.45;

  // Hollow shell sides built via planes/boxes so both exterior and interior are cleanly visible without backface overlap
  const coachSideWallGeo = trackGeo(new THREE.PlaneGeometry(coachLen, 2.86));
  const coachEndWallGeo = trackGeo(new THREE.BoxGeometry(2.94, 2.84, 0.08));
  const coachFloorGeo = trackGeo(new THREE.BoxGeometry(2.88, 0.12, coachLen - 0.14));
  const coachAisleGeo = trackGeo(new THREE.BoxGeometry(0.8, 0.02, 16.4));
  const coachCeilingGeo = trackGeo(new THREE.BoxGeometry(2.86, 0.06, coachLen - 0.14));
  const coachLedStripGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.03, 16.2));
  const coachRoofGeo = trackGeo(new THREE.BoxGeometry(2.74, 0.26, coachLen - 0.3));
  const coachUnderGeo = trackGeo(new THREE.BoxGeometry(2.58, 0.44, coachLen - 1.4));
  const coachBogieGeo = trackGeo(new THREE.BoxGeometry(2.28, 0.32, 3.4));
  const acPodGeo = trackGeo(new THREE.BoxGeometry(1.72, 0.22, 2.4));
  const bellowsGeo = trackGeo(new THREE.BoxGeometry(1.38, 2.15, coachGap + 0.18));
  const coachShadowGeo = trackGeo(new THREE.PlaneGeometry(4.0, coachLen + 1.5));
  const slidingDoorGeo = trackGeo(new THREE.BoxGeometry(0.045, 2.02, 1.04));
  const doorGlassGeo = trackGeo(new THREE.BoxGeometry(0.058, 0.78, 0.32));

  // Interior furniture shared geometries
  const seatBaseGeo = trackGeo(new THREE.BoxGeometry(0.88, 0.12, 0.48));
  const seatBackGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.68, 0.11));
  const seatLegGeo = trackGeo(new THREE.BoxGeometry(0.76, 0.36, 0.08));
  const rackGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.04, 16.0));
  const partitionDoorGeo = trackGeo(new THREE.BoxGeometry(1.12, 2.38, 0.08));
  const infoBoardGeo = trackGeo(new THREE.PlaneGeometry(1.25, 0.32));
  const fanHubGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.08, 10));
  const fanBladeGeo = trackGeo(new THREE.BoxGeometry(0.58, 0.015, 0.09));

  // Single lightweight interior light that follows whichever coach the player is exploring
  const activeInteriorLight = new THREE.PointLight(0xfff4d6, 0, 14, 1.2);
  activeInteriorLight.position.set(0, 3.65, 0);
  root.add(activeInteriorLight);

  const coachGroups: Array<{ group: THREE.Group; offsetFromCenter: number }> = [];

  for (let c = 0; c < coachCount; c++) {
    const offsetFromCenter = locoHalf + coachGap + coachLen / 2 + c * (coachLen + coachGap);
    const cg = new THREE.Group();
    root.add(cg);
    coachGroups.push({ group: cg, offsetFromCenter });

    const cShadow = new THREE.Mesh(coachShadowGeo, shadowMat);
    cShadow.rotation.x = -Math.PI / 2;
    cShadow.position.y = 0.168;
    cg.add(cShadow);

    // Side walls with alpha-cutout see-through windows & doorways
    for (const sx of [-1, 1]) {
      const sideWall = new THREE.Mesh(coachSideWallGeo, coachSideMat);
      sideWall.position.set(sx * 1.47, 2.78, 0);
      sideWall.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      sideWall.castShadow = true;
      sideWall.receiveShadow = true;
      cg.add(sideWall);
    }

    // End bulkheads (with frosted glass corridor door outline)
    for (const ez of [-coachLen / 2 + 0.05, coachLen / 2 - 0.05]) {
      const endWall = new THREE.Mesh(coachEndWallGeo, coachEndMat);
      endWall.position.set(0, 2.78, ez);
      cg.add(endWall);

      const corridorDoor = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.76, 1.96, 0.1)),
        darkSteelMat
      );
      corridorDoor.position.set(0, 2.48, ez);
      cg.add(corridorDoor);
    }

    // Walkable Coach Interior Floor (top at y = 1.51) & Aisle Runner
    const cFloor = new THREE.Mesh(coachFloorGeo, coachFloorMat);
    cFloor.position.set(0, 1.45, 0);
    cFloor.receiveShadow = true;
    cg.add(cFloor);

    const aisleRunner = new THREE.Mesh(coachAisleGeo, coachAisleCarpetMat);
    aisleRunner.position.set(0, 1.515, 0);
    cg.add(aisleRunner);

    // Interior Ceiling & Warm LED Light Strip
    const cCeiling = new THREE.Mesh(coachCeilingGeo, coachCeilingMat);
    cCeiling.position.set(0, 4.08, 0);
    cg.add(cCeiling);

    const ledStrip = new THREE.Mesh(coachLedStripGeo, coachLedStripMat);
    ledStrip.position.set(0, 4.035, 0);
    cg.add(ledStrip);

    // 10 Rows of Transverse Passenger Seats (wide center aisle x in [-0.42, 0.42])
    for (let r = 0; r < 10; r++) {
      const sz = -7.2 + r * 1.6;
      const facing = r < 5 ? 1 : -1;
      for (const side of [-1, 1]) {
        const seatX = side * 0.94;
        const cushion = new THREE.Mesh(seatBaseGeo, seatCushionMat);
        cushion.position.set(seatX, 1.94, sz);
        cg.add(cushion);

        const leg = new THREE.Mesh(seatLegGeo, seatFrameMat);
        leg.position.set(seatX, 1.7, sz);
        cg.add(leg);

        const back = new THREE.Mesh(seatBackGeo, seatCushionMat);
        back.position.set(seatX, 2.31, sz - facing * 0.21);
        back.rotation.x = facing * 0.12;
        cg.add(back);
      }
    }

    // Overhead Aluminum Luggage Racks
    for (const rx of [-1.06, 1.06]) {
      const rack = new THREE.Mesh(rackGeo, luggageRackMat);
      rack.position.set(rx, 3.44, 0);
      cg.add(rack);
    }

    // End Lavatory Partition & Saloon Bulkheads (leaving central aisle open to z = ±9.85)
    for (const pz of [-8.25, 8.25]) {
      for (const px of [-0.94, 0.94]) {
        const part = new THREE.Mesh(partitionDoorGeo, partitionMat);
        part.position.set(px, 2.72, pz);
        cg.add(part);
      }
      // Interior Route Info Display above saloon entrance
      const board = new THREE.Mesh(infoBoardGeo, infoBoardMat);
      board.position.set(0, 3.68, pz - Math.sign(pz) * 0.06);
      if (pz > 0) board.rotation.y = Math.PI;
      cg.add(board);
    }

    // 3 Spinning Ceiling Fans per Coach
    for (const fz of [-4.5, 0, 4.5]) {
      const fanPivot = new THREE.Group();
      fanPivot.position.set(0, 3.92, fz);
      const hub = new THREE.Mesh(fanHubGeo, seatFrameMat);
      fanPivot.add(hub);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(fanBladeGeo, coachCeilingMat);
        blade.rotation.y = (b * Math.PI * 2) / 3;
        fanPivot.add(blade);
      }
      cg.add(fanPivot);
      ceilingFans.push(fanPivot);
    }

    // Bright Red Double Sliding Doors with recessed tinted door glass (clear of shell X=±1.47!)
    const buildDoorLeaf = (sideX: number, dz: number, arr: THREE.Mesh[]) => {
      const door = new THREE.Mesh(slidingDoorGeo, doorRedMat);
      door.position.set(sideX, 2.66, dz);
      door.userData.baseZ = dz;
      door.userData.slideDir = dz > 0 ? -1 : 1;

      for (const wz of [-0.22, 0.22]) {
        const win = new THREE.Mesh(doorGlassGeo, clearTintGlassMat);
        win.position.set(sideX > 0 ? 0.008 : -0.008, 0.36, wz);
        door.add(win);
      }
      cg.add(door);
      arr.push(door);
    };

    for (const dz of COACH_CONFIG.doorZs) {
      buildDoorLeaf(1.515, dz, leftDoorMeshes);
      buildDoorLeaf(-1.515, dz, rightDoorMeshes);
    }

    const roof = new THREE.Mesh(coachRoofGeo, roofGreyMat);
    roof.position.y = 4.32;
    roof.castShadow = true;
    cg.add(roof);

    for (const pz of [-6.8, 6.8]) {
      const pod = new THREE.Mesh(acPodGeo, roofGreyMat);
      pod.position.set(0, 4.5, pz);
      cg.add(pod);
    }

    const under = new THREE.Mesh(coachUnderGeo, darkSteelMat);
    under.position.y = 1.2;
    cg.add(under);

    for (const bz of [-7.4, 7.4]) {
      const bogie = new THREE.Mesh(coachBogieGeo, darkSteelMat);
      bogie.position.set(0, 0.92, bz);
      cg.add(bogie);

      for (const ax of [-1.1, 1.1]) {
        const ws = buildWheelset(coachWheelR);
        ws.position.set(0, RAIL_TOP_Y + coachWheelR, bz + ax);
        cg.add(ws);
        rotatingWheels.push({ mesh: ws, radius: coachWheelR });
      }
    }

    const bellows = new THREE.Mesh(bellowsGeo, bellowsMat);
    bellows.position.set(0, 2.45, coachLen / 2 + coachGap / 2);
    cg.add(bellows);

    // CBC Coupler & Brake Pipe Hose connecting coaches
    const coupler = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.24, 0.18, coachGap + 0.35)),
      darkSteelMat
    );
    coupler.position.set(0, 1.32, coachLen / 2 + coachGap / 2);
    cg.add(coupler);

    const brakeHose = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.032, 0.032, coachGap + 0.25, 8)),
      bellowsMat
    );
    brakeHose.rotation.x = Math.PI / 2;
    brakeHose.position.set(0.32, 1.14, coachLen / 2 + coachGap / 2);
    cg.add(brakeHose);
  }

  let leftDoorOpenFrac = 0;
  let rightDoorOpenFrac = 0;
  let lastHeadS = 0;

  const _tmpPos = new THREE.Vector3();
  const _tmpQuat = new THREE.Quaternion();
  const _localCheck = new THREE.Vector3();
  const _doorExitLocal = new THREE.Vector3();
  const _boardingLocal = new THREE.Vector3(2.25, 0, 7.5);

  const setActiveInteriorCoach = (coachIndex: number | null) => {
    if (coachIndex === null || coachIndex < 0 || coachIndex >= coachGroups.length) {
      activeInteriorLight.intensity = 0;
      if (activeInteriorLight.parent !== root) {
        root.add(activeInteriorLight);
      }
      return;
    }
    const targetGroup = coachGroups[coachIndex].group;
    if (activeInteriorLight.parent !== targetGroup) {
      targetGroup.add(activeInteriorLight);
    }
    activeInteriorLight.position.set(0, 3.65, 0);
    activeInteriorLight.intensity = 1.35;
  };

  const updateConsist = (
    delta: number,
    headS: number,
    speedMs: number,
    cabinState: CabinStateSnapshot,
    hornActive: boolean,
    derailRollRad: number
  ) => {
    lastHeadS = headS;
    const locoCenterS = headS - locoHalf;
    sampleTrackTransform(locoCenterS, TRACK_2_X, _tmpPos, _tmpQuat);
    locoGroup.position.copy(_tmpPos);
    locoGroup.quaternion.copy(_tmpQuat);
    if (Math.abs(derailRollRad) > 0.001) {
      locoGroup.rotateZ(derailRollRad);
    }

    for (let i = 0; i < coachGroups.length; i++) {
      const cg = coachGroups[i];
      sampleTrackTransform(
        locoCenterS - cg.offsetFromCenter,
        TRACK_2_X,
        _tmpPos,
        _tmpQuat
      );
      cg.group.position.copy(_tmpPos);
      cg.group.quaternion.copy(_tmpQuat);
      if (Math.abs(derailRollRad) > 0.001) {
        cg.group.rotateZ(derailRollRad * (0.6 - i * 0.05));
      }
    }

    const dist = speedMs * delta;
    for (let i = 0; i < rotatingWheels.length; i++) {
      const w = rotatingWheels[i];
      w.mesh.rotation.x += dist / w.radius;
    }

    // Smooth ceiling fan rotation inside coaches
    const fanSpin = delta * 5.2;
    for (let i = 0; i < ceilingFans.length; i++) {
      ceilingFans[i].rotation.y += fanSpin;
    }

    leftDoorOpenFrac = THREE.MathUtils.damp(
      leftDoorOpenFrac,
      cabinState.leftDoorsOpen ? 1 : 0,
      7,
      delta
    );
    rightDoorOpenFrac = THREE.MathUtils.damp(
      rightDoorOpenFrac,
      cabinState.rightDoorsOpen ? 1 : 0,
      7,
      delta
    );

    for (let i = 0; i < leftDoorMeshes.length; i++) {
      const d = leftDoorMeshes[i];
      d.position.z = d.userData.baseZ + d.userData.slideDir * leftDoorOpenFrac * 0.92;
      d.position.x = 1.515 + leftDoorOpenFrac * 0.04;
    }
    for (let i = 0; i < rightDoorMeshes.length; i++) {
      const d = rightDoorMeshes[i];
      d.position.z = d.userData.baseZ + d.userData.slideDir * rightDoorOpenFrac * 0.92;
      d.position.x = -1.515 - rightDoorOpenFrac * 0.04;
    }

    if (cabinState.headlightLevel === 0) {
      headlightMat.color.setHex(0x334155);
      beamMat.opacity = 0;
      locoSpotLight.intensity = 0;
    } else if (cabinState.headlightLevel === 1) {
      headlightMat.color.setHex(0xfef08a);
      beamMat.opacity = 0.05;
      locoSpotLight.intensity = 1.8;
    } else {
      headlightMat.color.setHex(0xffffff);
      beamMat.opacity = 0.12;
      locoSpotLight.intensity = 4.2;
    }

    // Smooth Rear Pantograph raise/lower animation (5.55m OHE contact height vs 4.55m folded)
    pantoLiftFrac = THREE.MathUtils.damp(
      pantoLiftFrac,
      cabinState.pantographUp ? 1 : 0,
      6,
      delta
    );
    if (rearPantoLiftGroup) {
      rearPantoLiftGroup.scale.y = 0.18 + 0.82 * pantoLiftFrac;
    }
    if (rearPantoBow) {
      rearPantoBow.position.y = 0.28 + 0.79 * pantoLiftFrac;
    }

    cabin.updateVisuals(delta, cabinState, hornActive);
  };

  const getCabBoardingWorldPos = (out = new THREE.Vector3()): THREE.Vector3 => {
    locoGroup.updateMatrixWorld();
    return out.copy(_boardingLocal).applyMatrix4(locoGroup.matrixWorld);
  };

  const getCabCameraWorldTransform = (
    posOut: THREE.Vector3,
    quatOut: THREE.Quaternion
  ) => {
    locoGroup.updateMatrixWorld();
    posOut.copy(cabin.cameraAnchorLocal).applyMatrix4(locoGroup.matrixWorld);
    locoGroup.getWorldQuaternion(quatOut);
  };

  const getConsistInspectAnchor = (out = new THREE.Vector3()): THREE.Vector3 => {
    sampleTrackTransform(lastHeadS - 18, TRACK_2_X, _tmpPos, _tmpQuat);
    return out.set(_tmpPos.x, _tmpPos.y + 2.4, _tmpPos.z);
  };

  const _viewOffset = new THREE.Vector3();
  const getExteriorViewTransform = (
    mode: 'front' | 'rear' | 'side',
    zoomDist: number,
    posOut: THREE.Vector3,
    lookOut: THREE.Vector3
  ) => {
    const zClamped = THREE.MathUtils.clamp(zoomDist, 6, 36);
    if (mode === 'front') {
      sampleTrackTransform(lastHeadS + zClamped, TRACK_2_X + 1.8, posOut, _tmpQuat);
      posOut.y += 3.2;
      sampleTrackTransform(lastHeadS - 10, TRACK_2_X, lookOut, _tmpQuat);
      lookOut.y += 2.6;
    } else if (mode === 'rear') {
      const tailS = lastHeadS - CONSIST_TOTAL_LENGTH_M;
      sampleTrackTransform(tailS - zClamped, TRACK_2_X - 2.2, posOut, _tmpQuat);
      posOut.y += 4.2;
      sampleTrackTransform(tailS + 16, TRACK_2_X, lookOut, _tmpQuat);
      lookOut.y += 2.5;
    } else {
      sampleTrackTransform(lastHeadS - 24, TRACK_2_X, _tmpPos, _tmpQuat);
      _viewOffset.set(zClamped * 1.1, 4.4, 8).applyQuaternion(_tmpQuat);
      posOut.copy(_tmpPos).add(_viewOffset);
      lookOut.copy(_tmpPos).setY(_tmpPos.y + 2.4);
    }
  };

  const getCoachWorldTransform = (
    coachIndex: number,
    posOut: THREE.Vector3,
    quatOut: THREE.Quaternion
  ) => {
    const cg = coachGroups[THREE.MathUtils.clamp(coachIndex, 0, coachGroups.length - 1)];
    cg.group.updateMatrixWorld();
    posOut.copy(cg.group.position);
    quatOut.copy(cg.group.quaternion);
  };

  const findNearbyCoachDoor = (
    playerWorldPos: THREE.Vector3,
    leftDoorsOpen: boolean,
    rightDoorsOpen: boolean
  ): CoachDoorMatch | null => {
    if (!leftDoorsOpen && !rightDoorsOpen) return null;
    let best: CoachDoorMatch | null = null;
    for (let i = 0; i < coachGroups.length; i++) {
      const g = coachGroups[i].group;
      g.updateMatrixWorld();
      _localCheck.copy(playerWorldPos);
      g.worldToLocal(_localCheck);
      if (Math.abs(_localCheck.x) > 4.2) continue;

      for (const dz of COACH_CONFIG.doorZs) {
        if (leftDoorsOpen && _localCheck.x > 0.5) {
          const d = Math.hypot(_localCheck.x - 2.1, _localCheck.z - dz);
          if (d < 2.6 && (!best || d < best.distance)) {
            best = { coachIndex: i, side: 'left', doorZLocal: dz, distance: d };
          }
        }
        if (rightDoorsOpen && _localCheck.x < -0.5) {
          const d = Math.hypot(_localCheck.x + 2.1, _localCheck.z - dz);
          if (d < 2.6 && (!best || d < best.distance)) {
            best = { coachIndex: i, side: 'right', doorZLocal: dz, distance: d };
          }
        }
      }
    }
    return best;
  };

  const getCoachExitWorldPos = (
    coachIndex: number,
    side: 'left' | 'right',
    doorZLocal: number,
    out = new THREE.Vector3()
  ): THREE.Vector3 => {
    const g = coachGroups[THREE.MathUtils.clamp(coachIndex, 0, coachGroups.length - 1)].group;
    g.updateMatrixWorld();
    _doorExitLocal.set(side === 'left' ? 2.35 : -2.35, 0, doorZLocal);
    return out.copy(_doorExitLocal).applyMatrix4(g.matrixWorld);
  };

  return {
    root,
    locoGroup,
    cabin,
    getCabBoardingWorldPos,
    getCabCameraWorldTransform,
    getConsistInspectAnchor,
    getExteriorViewTransform,
    getCoachWorldTransform,
    findNearbyCoachDoor,
    getCoachExitWorldPos,
    setActiveInteriorCoach,
    updateConsist,
    dispose: () => {
      cabin.dispose();
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
