import * as THREE from 'three';
import {
  CURVE_ZONES,
  getRouteCenterPos,
  getRouteZoneAt,
  getTrack1OffsetX,
  LEVEL_CROSSINGS,
  RouteSignalDef,
  sampleTrackTransform,
  STATIONS,
} from './route';
import { TextureBundle } from './textures';
import {
  ColliderBox,
  ElevatorPromptInfo,
  LevelCrossingRuntime,
  QualityProfile,
} from './types';

export interface WorldHandles {
  colliders: ColliderBox[];
  getGroundHeight: (x: number, z: number) => number;
  sunLight: THREE.DirectionalLight;
  skyMesh: THREE.Mesh;
  cloudGroup: THREE.Group;
  updateVegetationProfile: (profile: QualityProfile) => void;
  updateSignals: (signals: RouteSignalDef[]) => void;
  updateElevators: (delta: number) => void;
  updateCrossingsAndTraffic: (
    delta: number,
    crossings: LevelCrossingRuntime[],
    elapsed: number
  ) => void;
  getElevatorPrompt: (
    playerPos: THREE.Vector3,
    ridingElevatorId: string | null
  ) => ElevatorPromptInfo | null;
  triggerElevator: (
    playerPos: THREE.Vector3,
    ridingElevatorId: string | null
  ) => {
    action: 'none' | 'called' | 'board_ride' | 'step_out';
    elevatorId: string | null;
    lockX?: number;
    lockZ?: number;
  };
  getElevatorCarY: (elevatorId: string) => number;
  isElevatorDoorOpenForPlayer: (elevatorId: string, playerY: number) => boolean;
  update: (elapsed: number, focusPos: THREE.Vector3) => void;
  dispose: () => void;
}

const TRACK_2_X = 2.5;
const TRACK_GAUGE_HALF = 0.84;
const PLATFORM_Y = 0.90;
const FOB_DECK_Y = 6.55;

interface SignalVisual {
  id: string;
  greenMat: THREE.MeshBasicMaterial;
  yellowMat: THREE.MeshBasicMaterial;
  redMat: THREE.MeshBasicMaterial;
}

interface StationElevator {
  id: string;
  label: string;
  cx: number;
  cz: number;
  shaftW: number;
  shaftD: number;
  carGroup: THREE.Group;
  lowerDoorL: THREE.Mesh;
  lowerDoorR: THREE.Mesh;
  upperDoorL: THREE.Mesh;
  upperDoorR: THREE.Mesh;
  indicatorMat: THREE.MeshBasicMaterial;
  carY: number;
  targetFloor: 'bottom' | 'top';
  doorOpenFrac: number;
  moving: boolean;
}

export function buildRailwayWorld(
  scene: THREE.Scene,
  textures: TextureBundle,
  initialProfile: QualityProfile,
  initialSignals: RouteSignalDef[]
): WorldHandles {
  const disposables: Array<{ dispose: () => void }> = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const elevatorsRef: StationElevator[] = [];
  const colliders: ColliderBox[] = [];
  const addCollider = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    minY = -50,
    maxY = 50
  ) => {
    colliders.push({ minX, maxX, minZ, maxZ, minY, maxY });
  };

  // =========================================================================
  // 1. SKY DOME, SUN DISC & CLOUDS (follows focus position for 11km corridor)
  // =========================================================================
  const skyGeo = trackGeo(new THREE.SphereGeometry(560, 32, 20));
  const skyMat = trackMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor: { value: new THREE.Color('#2c63a8') },
        midColor: { value: new THREE.Color('#80b8e6') },
        horizonColor: { value: new THREE.Color('#d7e3ec') },
        sunDir: { value: new THREE.Vector3(0.45, 0.42, -0.78).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
          col = mix(col, topColor, smoothstep(0.22, 0.85, h));
          float sunDot = max(dot(normalize(vWorldDir), sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.80) * pow(sunDot, 24.0) * 0.25;
          col += vec3(1.0, 0.98, 0.90) * smoothstep(0.9985, 0.9996, sunDot) * 1.4;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyMesh);

  const cloudGroup = new THREE.Group();
  const cloudMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.78,
      fog: true,
    })
  );
  const cloudPuffGeo = trackGeo(new THREE.IcosahedronGeometry(1, 1));
  for (let i = 0; i < 24; i++) {
    const cluster = new THREE.Group();
    const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.2;
    const dist = 210 + (i % 5) * 45;
    cluster.position.set(
      Math.cos(angle) * dist,
      72 + (i % 4) * 14,
      Math.sin(angle) * dist
    );
    const puffs = 3 + (i % 3);
    for (let p = 0; p < puffs; p++) {
      const puff = new THREE.Mesh(cloudPuffGeo, cloudMat);
      puff.position.set((p - 1) * 9, (p % 2) * 2.5, ((p * 7) % 5) - 2);
      puff.scale.set(14 + (p % 2) * 5, 4.5 + (p % 2) * 2, 9 + (p % 3) * 3);
      cluster.add(puff);
    }
    cloudGroup.add(cluster);
  }
  scene.add(cloudGroup);

  // =========================================================================
  // 2. LIGHTING RIG (Sun tracks focusPos so shadows stay sharp along 11km!)
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0x95ccf5, 0x4b5c3a, 0.9);
  hemiLight.position.set(0, 60, 0);
  scene.add(hemiLight);

  const sunOffset = new THREE.Vector3(62, 58, -105);
  const sunLight = new THREE.DirectionalLight(0xfff1d4, 2.05);
  sunLight.position.copy(sunOffset);
  sunLight.castShadow = initialProfile.shadowsEnabled;
  sunLight.shadow.mapSize.set(
    initialProfile.shadowMapSize,
    initialProfile.shadowMapSize
  );
  sunLight.shadow.camera.near = 10;
  sunLight.shadow.camera.far = 260;
  const shadowExtent = 78;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const fillLight = new THREE.DirectionalLight(0xb8d7f5, 0.42);
  fillLight.position.set(-50, 26, 55);
  scene.add(fillLight);

  // =========================================================================
  // 3. CONTINUOUS CORRIDOR TERRAIN, CURVED BALLAST, RAILS & OHE WIRES
  // =========================================================================
  const groundMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.grass,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  // Subdivided terrain mesh whose Z rows conform continuously to route grade Y - 0.08
  // so grass NEVER floats up to cabin windshield height or buries depressed valleys!
  const GROUND_SEG_X = 12;
  const GROUND_SEG_Z = 72;
  const groundGeo = trackGeo(
    new THREE.PlaneGeometry(1400, 1400, GROUND_SEG_X, GROUND_SEG_Z)
  );
  groundGeo.rotateX(-Math.PI / 2);
  const groundPosAttr = groundGeo.attributes.position as THREE.BufferAttribute;
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.position.set(0, 0, 0);
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Build continuous curved & graded ribbon geometry helper along `s` in [-260, 10800]
  const ROUTE_S_MIN = -260;
  const ROUTE_S_MAX = 10800;
  const RIBBON_STEP = 16; // 16m sample step -> ~690 segments total (very lightweight!)

  const buildTrackRibbonGeo = (
    trackOffsetX: number | ((s: number) => number),
    halfWidth: number,
    heightBottom: number,
    heightTop: number,
    bevelSide = 0,
    sMin = ROUTE_S_MIN,
    sMax = ROUTE_S_MAX
  ): THREE.BufferGeometry => {
    const steps = Math.ceil((sMax - sMin) / RIBBON_STEP);
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const rVec = new THREE.Vector3();

    for (let i = 0; i <= steps; i++) {
      const s = Math.min(sMax, sMin + i * RIBBON_STEP);
      const tx = typeof trackOffsetX === 'function' ? trackOffsetX(s) : trackOffsetX;
      sampleTrackTransform(s, tx, p, q);
      rVec.set(1, 0, 0).applyQuaternion(q);

      const vCoord = s * 0.1;
      // 4 cross-section vertices: Outer-L, Top-L, Top-R, Outer-R
      const pts = [
        [-(halfWidth + bevelSide), heightBottom],
        [-halfWidth, heightTop],
        [halfWidth, heightTop],
        [halfWidth + bevelSide, heightBottom],
      ];
      for (let k = 0; k < 4; k++) {
        verts.push(
          p.x + rVec.x * pts[k][0],
          p.y + pts[k][1],
          p.z + rVec.z * pts[k][0]
        );
        uvs.push(k / 3, vCoord);
      }

      if (i < steps) {
        const base = i * 4;
        const next = (i + 1) * 4;
        for (let k = 0; k < 3; k++) {
          indices.push(base + k, next + k, next + k + 1);
          indices.push(base + k, next + k + 1, base + k + 1);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return trackGeo(geo);
  };

  const ballastMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.ballast,
      bumpMap: textures.ballastBump,
      bumpScale: 0.045,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  const railHeadMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb9c2cc,
      roughness: 0.24,
      metalness: 0.9,
    })
  );
  const railWebMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x4b3d36,
      roughness: 0.68,
      metalness: 0.58,
    })
  );
  const wireMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1f2937 }));

  const mainTrackDefs: Array<(s: number) => number> = [
    getTrack1OffsetX,
    () => TRACK_2_X,
  ];
  for (const txFn of mainTrackDefs) {
    // Ballast prism ribbon
    const ballastMesh = new THREE.Mesh(
      buildTrackRibbonGeo(txFn, 1.55, 0.0, 0.16, 0.55),
      ballastMat
    );
    ballastMesh.receiveShadow = true;
    scene.add(ballastMesh);

    // Left & Right Steel Rails + Overhead Contact & Catenary Wires
    for (const side of [-1, 1]) {
      const rxFn = (s: number) => txFn(s) + side * TRACK_GAUGE_HALF;
      const headMesh = new THREE.Mesh(
        buildTrackRibbonGeo(rxFn, 0.042, 0.324, 0.36, 0.0),
        railHeadMat
      );
      scene.add(headMesh);

      const webMesh = new THREE.Mesh(
        buildTrackRibbonGeo(rxFn, 0.03, 0.24, 0.324, 0.0),
        railWebMat
      );
      scene.add(webMesh);
    }

    // Contact wire (y = 5.55) & Catenary wire (y = 6.35)
    scene.add(
      new THREE.Mesh(buildTrackRibbonGeo(txFn, 0.014, 5.535, 5.565, 0.0), wireMat)
    );
    scene.add(
      new THREE.Mesh(buildTrackRibbonGeo(txFn, 0.011, 6.338, 6.362, 0.0), wireMat)
    );
  }

  // Station Yard & Multi-Platform Loop Tracks:
  // Large (AGC, GWL, JHS) = 8 tracks (-12.7..-48.1), Medium (DHO) = 6 tracks, Small (MRA) = 4 tracks
  const LARGE_YARD_XS = [-12.7, -17.7, -27.9, -32.9, -43.1, -48.1];
  const MEDIUM_YARD_XS = [-12.7, -17.7, -27.9, -32.9];
  const SMALL_YARD_XS = [-13.6, -18.6];

  const getStationExtraTracks = (stIndex: number): number[] => {
    const size = STATIONS[stIndex].size;
    if (size === 'large') return LARGE_YARD_XS;
    if (size === 'medium') return MEDIUM_YARD_XS;
    return SMALL_YARD_XS;
  };

  for (const st of STATIONS) {
    const zMin = st.trackS - 235;
    const zMax = st.trackS + 235;
    const extraXs = getStationExtraTracks(st.index);

    for (const tx of extraXs) {
      const ballastMesh = new THREE.Mesh(
        buildTrackRibbonGeo(tx, 1.48, 0.0, 0.16, 0.5, zMin, zMax),
        ballastMat
      );
      ballastMesh.receiveShadow = true;
      scene.add(ballastMesh);

      for (const side of [-1, 1]) {
        const rx = tx + side * TRACK_GAUGE_HALF;
        scene.add(
          new THREE.Mesh(
            buildTrackRibbonGeo(rx, 0.042, 0.324, 0.36, 0.0, zMin, zMax),
            railHeadMat
          )
        );
        scene.add(
          new THREE.Mesh(
            buildTrackRibbonGeo(rx, 0.03, 0.24, 0.324, 0.0, zMin, zMax),
            railWebMat
          )
        );
      }
      scene.add(
        new THREE.Mesh(
          buildTrackRibbonGeo(tx, 0.013, 5.535, 5.565, 0.0, zMin, zMax),
          wireMat
        )
      );
      scene.add(
        new THREE.Mesh(
          buildTrackRibbonGeo(tx, 0.01, 6.338, 6.362, 0.0, zMin, zMax),
          wireMat
        )
      );
    }
  }

  // =========================================================================
  // 4. SLIDING-WINDOW INSTANCED SLEEPERS, CLIPS & OHE MASTS + DROPPERS (ZERO LAG!)
  // =========================================================================
  const SLEEPER_SPACING = 0.72;
  const SLEEPER_POOL_HALF = 260;
  const SLEEPER_WINDOW = SLEEPER_POOL_HALF * 2;
  const sleeperGeo = trackGeo(new THREE.BoxGeometry(2.54, 0.12, 0.24));
  const sleeperMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.sleeper,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const sleeperInst = new THREE.InstancedMesh(
    sleeperGeo,
    sleeperMat,
    SLEEPER_WINDOW * 2
  );
  sleeperInst.frustumCulled = false;
  sleeperInst.receiveShadow = true;
  scene.add(sleeperInst);

  // Yard Track Concrete Sleepers across all 5 multi-platform stations
  const yardSleeperMatrices: THREE.Matrix4[] = [];
  const _yd = new THREE.Object3D();
  const _yPos = new THREE.Vector3();
  const _yQuat = new THREE.Quaternion();
  for (const st of STATIONS) {
    const zMin = st.trackS - 230;
    const zMax = st.trackS + 230;
    const extraXs = getStationExtraTracks(st.index);
    for (let s = zMin + 4; s <= zMax - 4; s += 1.05) {
      for (const tx of extraXs) {
        sampleTrackTransform(s, tx, _yPos, _yQuat);
        _yd.position.set(_yPos.x, _yPos.y + 0.18, _yPos.z);
        _yd.quaternion.copy(_yQuat);
        _yd.scale.set(1, 1, 1);
        _yd.updateMatrix();
        yardSleeperMatrices.push(_yd.matrix.clone());
      }
    }
  }
  const yardSleeperInst = new THREE.InstancedMesh(
    sleeperGeo,
    sleeperMat,
    yardSleeperMatrices.length
  );
  for (let i = 0; i < yardSleeperMatrices.length; i++) {
    yardSleeperInst.setMatrixAt(i, yardSleeperMatrices[i]);
  }
  yardSleeperInst.instanceMatrix.needsUpdate = true;
  yardSleeperInst.receiveShadow = true;
  scene.add(yardSleeperInst);

  const clipGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.05, 0.14));
  const clipMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3b3532, roughness: 0.65, metalness: 0.6 })
  );
  const clipInst = new THREE.InstancedMesh(clipGeo, clipMat, SLEEPER_WINDOW * 4);
  clipInst.frustumCulled = false;
  scene.add(clipInst);

  // Rail Joint Fishplates / Splice Bars (every 18m along Track 1 & Track 2)
  const JOINT_SPACING = 18;
  const JOINT_POOL_COUNT = 26;
  const fishplateGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.075, 0.48));
  const fishplateMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x3f332b, roughness: 0.55, metalness: 0.72 })
  );
  const fishplateInst = new THREE.InstancedMesh(
    fishplateGeo,
    fishplateMat,
    JOINT_POOL_COUNT * 4
  );
  fishplateInst.frustumCulled = false;
  scene.add(fishplateInst);

  // OHE Masts Sliding Pool + Vertical Dropper Wires (every 32m, 28 pairs = 896m span)
  const MAST_SPACING = 32;
  const MAST_POOL_PAIRS = 28;
  const mastMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7a8694, roughness: 0.42, metalness: 0.78 })
  );
  const insulatorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.3, metalness: 0.1 })
  );
  const mastPostGeo = trackGeo(new THREE.BoxGeometry(0.22, 7.2, 0.22));
  const mastArmGeo = trackGeo(new THREE.BoxGeometry(2.9, 0.08, 0.08));
  const mastStayGeo = trackGeo(new THREE.BoxGeometry(2.95, 0.05, 0.05));
  const insulatorGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.07, 0.35, 8));
  const dropperGeo = trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.8, 4));

  const mastPostInst = new THREE.InstancedMesh(mastPostGeo, mastMat, MAST_POOL_PAIRS * 2);
  const mastArmInst = new THREE.InstancedMesh(mastArmGeo, mastMat, MAST_POOL_PAIRS * 2);
  const mastStayInst = new THREE.InstancedMesh(mastStayGeo, mastMat, MAST_POOL_PAIRS * 2);
  const insulatorInst = new THREE.InstancedMesh(
    insulatorGeo,
    insulatorMat,
    MAST_POOL_PAIRS * 2
  );
  const dropperInst = new THREE.InstancedMesh(dropperGeo, wireMat, MAST_POOL_PAIRS * 3);
  for (const inst of [mastPostInst, mastArmInst, mastStayInst, insulatorInst, dropperInst]) {
    inst.frustumCulled = false;
    scene.add(inst);
  }
  mastPostInst.castShadow = true;

  // OHE Steel Portal Gantries spanning multi-platform tracks at all 5 station throats
  for (const st of STATIONS) {
    const extraXs = getStationExtraTracks(st.index);
    const westMostX = extraXs[extraXs.length - 1] - 2.4;
    for (let s = st.trackS - 210; s <= st.trackS + 210; s += 55) {
      if (Math.abs(s - (st.trackS - 50)) < 22) continue; // Keep clear of FOB
      const eastColX = 4.65;
      const spanW = eastColX - westMostX;
      const midX = (westMostX + eastColX) / 2;

      sampleTrackTransform(s, 0, _yPos, _yQuat);
      const portal = new THREE.Group();
      portal.position.copy(_yPos);
      portal.quaternion.copy(_yQuat);

      const westCol = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.28, 7.5, 0.28)),
        mastMat
      );
      westCol.position.set(westMostX, 3.75, 0);
      westCol.castShadow = true;
      portal.add(westCol);

      const eastCol = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.26, 7.5, 0.26)),
        mastMat
      );
      eastCol.position.set(eastColX, 3.75, 0);
      portal.add(eastCol);

      const beam = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(spanW + 0.4, 0.24, 0.22)),
        mastMat
      );
      beam.position.set(midX, 6.75, 0);
      portal.add(beam);

      for (const tx of extraXs) {
        const regArm = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.08, 1.25, 0.08)),
          mastMat
        );
        regArm.position.set(tx, 6.1, 0);
        portal.add(regArm);

        const ins = new THREE.Mesh(insulatorGeo, insulatorMat);
        ins.position.set(tx, 6.45, 0);
        portal.add(ins);
      }
      scene.add(portal);
    }
  }

  // Diagonal Track Crossover Turnouts & Point Motor Boxes connecting EVERY station's yard tracks
  const pointMotorMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.35 })
  );
  const addCrossover = (sStart: number, sEnd: number, xA: number, xB: number) => {
    sampleTrackTransform(sStart, xA, _yPos, _yQuat);
    const pB = new THREE.Vector3();
    const qB = new THREE.Quaternion();
    sampleTrackTransform(sEnd, xB, pB, qB);

    const dx = pB.x - _yPos.x;
    const dz = pB.z - _yPos.z;
    const len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const midX = (_yPos.x + pB.x) / 2;
    const midY = (_yPos.y + pB.y) / 2;
    const midZ = (_yPos.z + pB.z) / 2;

    const xoGroup = new THREE.Group();
    xoGroup.position.set(midX, midY, midZ);
    xoGroup.rotation.y = yaw;

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.12, len)),
        railHeadMat
      );
      rail.position.set(side * TRACK_GAUGE_HALF, 0.3, 0);
      xoGroup.add(rail);
    }
    const bearerSteps = Math.floor(len / 1.4);
    for (let b = 0; b <= bearerSteps; b++) {
      const bz = -len / 2 + b * 1.4;
      const bearer = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.6, 0.1, 0.22)),
        sleeperMat
      );
      bearer.position.set(0, 0.19, bz);
      xoGroup.add(bearer);
    }
    scene.add(xoGroup);

    const pm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.55, 0.34, 0.82)),
      pointMotorMat
    );
    pm.position.set(_yPos.x + (xB > xA ? -1.45 : 1.45), _yPos.y + 0.25, _yPos.z + 1.5);
    scene.add(pm);
  };

  for (const st of STATIONS) {
    const extraXs = getStationExtraTracks(st.index);
    const t1 = getTrack1OffsetX(st.trackS);
    // North throat crossovers connecting Track 2 <-> Track 1 <-> Loop Tracks
    addCrossover(st.trackS + 125, st.trackS + 168, TRACK_2_X, t1);
    let prevX = t1;
    for (let i = 0; i < extraXs.length; i++) {
      addCrossover(
        st.trackS + 140 + i * 11,
        st.trackS + 205 + i * 8,
        prevX,
        extraXs[i]
      );
      prevX = extraXs[i];
    }
    // South throat crossovers
    prevX = t1;
    for (let i = 0; i < extraXs.length; i++) {
      addCrossover(
        st.trackS - 205 - i * 8,
        st.trackS - 140 - i * 11,
        extraXs[i],
        prevX
      );
      prevX = extraXs[i];
    }
  }

  // =========================================================================
  // 5. SHARED STATION MATERIALS & HOME STATION (AGRA CENTRAL AT s = 0)
  // =========================================================================
  const platformSurfaceMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.platformFloor,
      roughnessMap: textures.platformRoughness,
      roughness: 0.85,
      metalness: 0.04,
    })
  );
  const platformCopingMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.platformCoping,
      roughness: 0.78,
      metalness: 0.04,
    })
  );
  const platformWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x9c453b, roughness: 0.86, metalness: 0.03 })
  );
  const tactileMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.tactileYellow,
      roughness: 0.72,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const steelFrameMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, metalness: 0.72 })
  );
  const pillarBaseMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, metalness: 0.15 })
  );
  const doorMat = trackMat(
    new THREE.MeshStandardMaterial({ map: textures.stationDoor, roughness: 0.48, metalness: 0.15 })
  );
  const darkWindowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e3a52, roughness: 0.15, metalness: 0.75 })
  );
  const postMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.7 })
  );
  const benchRedMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55, metalness: 0.25 })
  );
  const benchMetalMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.7 })
  );
  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffd27a,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    })
  );

  // Reusable furniture geometries
  const benchSeatGeo = trackGeo(new THREE.BoxGeometry(0.52, 0.07, 2.15));
  const benchBackGeo = trackGeo(new THREE.BoxGeometry(0.07, 0.42, 2.15));
  const benchLegGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.44, 0.09));
  const lampPoleGeo = trackGeo(new THREE.CylinderGeometry(0.07, 0.1, 4.6, 8));
  const lampArmGeo = trackGeo(new THREE.BoxGeometry(1.4, 0.08, 0.08));
  const lampHeadGeo = trackGeo(new THREE.BoxGeometry(0.45, 0.1, 0.25));
  const stopBoardMat = trackMat(
    new THREE.MeshStandardMaterial({ map: textures.stopBoard, roughness: 0.4 })
  );

  // Build Station 0 (Agra Central) — Preserving 100% of Phase 1 architecture + STOP marker!
  {
    const st0 = STATIONS[0];
    const canopyMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.canopyBlue,
        roughness: 0.42,
        metalness: 0.48,
        side: THREE.DoubleSide,
      })
    );
    const stuccoMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.stationWall,
        roughness: 0.85,
        metalness: 0.02,
      })
    );
    const brickRedMat = trackMat(
      new THREE.MeshStandardMaterial({ color: st0.accentColor, roughness: 0.78, metalness: 0.04 })
    );

    const buildPlatform = (
      xMin: number,
      xMax: number,
      trackSide: 'left' | 'right'
    ) => {
      const width = xMax - xMin;
      const centerX = (xMin + xMax) / 2;
      const length = 170;

      const deck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(width, PLATFORM_Y, length)),
        [
          platformWallMat,
          platformWallMat,
          platformSurfaceMat,
          platformWallMat,
          platformWallMat,
          platformWallMat,
        ]
      );
      deck.position.set(centerX, PLATFORM_Y / 2, 0);
      deck.receiveShadow = true;
      deck.castShadow = true;
      scene.add(deck);

      const copingX = trackSide === 'left' ? xMin + 0.22 : xMax - 0.22;
      const coping = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.48, 0.12, length)),
        platformCopingMat
      );
      coping.position.set(copingX, PLATFORM_Y - 0.03, 0);
      coping.receiveShadow = true;
      scene.add(coping);

      const tactileX = trackSide === 'left' ? xMin + 0.75 : xMax - 0.75;
      const tactile = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.36, length - 2)),
        tactileMat
      );
      tactile.rotation.x = -Math.PI / 2;
      tactile.position.set(tactileX, PLATFORM_Y + 0.012, 0);
      tactile.receiveShadow = true;
      scene.add(tactile);

      const rampShape = new THREE.Shape();
      rampShape.moveTo(0, 0);
      rampShape.lineTo(8, 0);
      rampShape.lineTo(0, PLATFORM_Y);
      rampShape.closePath();

      const rampGeo = trackGeo(
        new THREE.ExtrudeGeometry(rampShape, { depth: width, bevelEnabled: false })
      );
      rampGeo.rotateY(Math.PI / 2);
      rampGeo.translate(-width / 2, 0, 0);

      const northRamp = new THREE.Mesh(rampGeo, platformCopingMat);
      northRamp.position.set(centerX, 0, 85);
      northRamp.receiveShadow = true;
      scene.add(northRamp);

      const southRamp = new THREE.Mesh(rampGeo, platformCopingMat);
      southRamp.rotation.y = Math.PI;
      southRamp.position.set(centerX, 0, -85);
      southRamp.receiveShadow = true;
      scene.add(southRamp);
    };

    buildPlatform(4.25, 14.4, 'left');
    buildPlatform(-10.95, -4.25, 'right'); // PF 2/3 Island (serves Track 1 -2.5 & Track 3 -12.7)
    buildPlatform(-26.15, -19.45, 'left'); // PF 4/5 Island (serves Track 4 -17.7 & Track 5 -27.9)
    buildPlatform(-41.35, -34.65, 'left'); // PF 6/7 Island (serves Track 6 -32.9 & Track 7 -43.1)
    buildPlatform(-57.0, -49.85, 'right'); // PF 8 (serves Track 8 -48.1)

    const buildCanopy = (centerX: number, width: number, zStart: number, zEnd: number) => {
      const length = zEnd - zStart;
      const midZ = (zStart + zEnd) / 2;
      const halfW = width / 2;

      const roofGeoL = trackGeo(new THREE.BoxGeometry(halfW + 0.15, 0.07, length));
      const roofL = new THREE.Mesh(roofGeoL, canopyMat);
      roofL.position.set(centerX - halfW / 2, PLATFORM_Y + 3.85, midZ);
      roofL.rotation.z = 0.15;
      roofL.castShadow = true;
      roofL.receiveShadow = true;
      scene.add(roofL);

      const roofR = new THREE.Mesh(roofGeoL, canopyMat);
      roofR.position.set(centerX + halfW / 2, PLATFORM_Y + 3.85, midZ);
      roofR.rotation.z = -0.15;
      roofR.castShadow = true;
      roofR.receiveShadow = true;
      scene.add(roofR);

      const ridge = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.24, 0.18, length)),
        steelFrameMat
      );
      ridge.position.set(centerX, PLATFORM_Y + 4.18, midZ);
      scene.add(ridge);

      const colGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 3.65, 10));
      const baseGeo = trackGeo(new THREE.BoxGeometry(0.54, 0.42, 0.54));
      const trussArmGeo = trackGeo(new THREE.BoxGeometry(width * 0.94, 0.14, 0.14));

      for (let z = zStart + 4; z <= zEnd - 4; z += 14) {
        const col = new THREE.Mesh(colGeo, steelFrameMat);
        col.position.set(centerX, PLATFORM_Y + 1.82, z);
        col.castShadow = true;
        scene.add(col);

        const base = new THREE.Mesh(baseGeo, pillarBaseMat);
        base.position.set(centerX, PLATFORM_Y + 0.21, z);
        scene.add(base);

        const beam = new THREE.Mesh(trussArmGeo, steelFrameMat);
        beam.position.set(centerX, PLATFORM_Y + 3.55, z);
        scene.add(beam);

        for (const s of [-1, 1]) {
          const strut = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.08, 1.5, 0.08)),
            steelFrameMat
          );
          strut.position.set(centerX + s * (width * 0.16), PLATFORM_Y + 3.02, z);
          strut.rotation.z = -s * 0.65;
          scene.add(strut);
        }

        addCollider(centerX - 0.34, centerX + 0.34, z - 0.34, z + 0.34);
      }
    };

    buildCanopy(9.1, 8.6, -30, 58);
    buildCanopy(9.1, 8.6, -82, -57);
    buildCanopy(-7.6, 5.8, -30, 52);
    buildCanopy(-7.6, 5.8, -82, -57);
    buildCanopy(-22.8, 5.8, -30, 48);
    buildCanopy(-38.0, 5.8, -30, 48);
    buildCanopy(-53.4, 5.8, -28, 42);

    // Main Station Building
    const buildingCore = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.8, 5.8, 68)),
      stuccoMat
    );
    buildingCore.position.set(18.7, PLATFORM_Y + 2.9, 0);
    buildingCore.castShadow = true;
    buildingCore.receiveShadow = true;
    scene.add(buildingCore);
    addCollider(14.6, 23.0, -34.2, 34.2);

    const buildingParapet = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(8.2, 0.55, 68.4)),
      brickRedMat
    );
    buildingParapet.position.set(18.7, PLATFORM_Y + 5.95, 0);
    scene.add(buildingParapet);

    const portico = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(8.6, 2.5, 14)),
      stuccoMat
    );
    portico.position.set(18.5, PLATFORM_Y + 7.1, 0);
    portico.castShadow = true;
    scene.add(portico);

    const porticoTop = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(9.0, 0.5, 14.4)),
      brickRedMat
    );
    porticoTop.position.set(18.5, PLATFORM_Y + 8.45, 0);
    scene.add(porticoTop);

    const clockCase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(1.05, 1.05, 0.25, 24)),
      pillarBaseMat
    );
    clockCase.rotation.z = Math.PI / 2;
    clockCase.position.set(14.15, PLATFORM_Y + 7.1, 0);
    scene.add(clockCase);

    const clockDial = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.95, 24)),
      trackMat(new THREE.MeshBasicMaterial({ map: textures.clockFace }))
    );
    clockDial.rotation.y = -Math.PI / 2;
    clockDial.position.set(14.01, PLATFORM_Y + 7.1, 0);
    scene.add(clockDial);

    const archPilasterGeo = trackGeo(new THREE.BoxGeometry(0.65, 4.8, 1.1));
    const archHeaderGeo = trackGeo(new THREE.BoxGeometry(0.7, 0.75, 6.4));
    const doorGeo = trackGeo(new THREE.BoxGeometry(0.18, 2.85, 1.55));
    const winGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.45, 1.85));

    for (let z = -30; z <= 30; z += 6) {
      const pilaster = new THREE.Mesh(archPilasterGeo, brickRedMat);
      pilaster.position.set(14.65, PLATFORM_Y + 2.4, z);
      pilaster.castShadow = true;
      scene.add(pilaster);

      if (z < 30) {
        const bayZ = z + 3;
        const archTrim = new THREE.Mesh(archHeaderGeo, brickRedMat);
        archTrim.position.set(14.65, PLATFORM_Y + 4.45, bayZ);
        scene.add(archTrim);

        if (Math.abs(bayZ) < 10) {
          const doubleDoor = new THREE.Mesh(
            trackGeo(new THREE.BoxGeometry(0.16, 3.1, 2.6)),
            doorMat
          );
          doubleDoor.position.set(14.7, PLATFORM_Y + 1.55, bayZ);
          scene.add(doubleDoor);
        } else if (Math.abs(bayZ) % 12 === 9) {
          const door = new THREE.Mesh(doorGeo, doorMat);
          door.position.set(14.7, PLATFORM_Y + 1.42, bayZ);
          scene.add(door);
        } else {
          const win = new THREE.Mesh(winGeo, darkWindowMat);
          win.position.set(14.7, PLATFORM_Y + 2.2, bayZ);
          scene.add(win);
        }
      }
    }

    const waitingSign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.15, 1.15, 7.2)),
      trackMat(new THREE.MeshStandardMaterial({ map: textures.waitingHallSign, roughness: 0.45 }))
    );
    waitingSign.position.set(14.28, PLATFORM_Y + 5.2, 0);
    scene.add(waitingSign);

    const buildBoundaryWall = (zStart: number, zEnd: number) => {
      const len = zEnd - zStart;
      const midZ = (zStart + zEnd) / 2;
      const wall = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.45, 2.7, len)),
        stuccoMat
      );
      wall.position.set(14.15, PLATFORM_Y + 1.35, midZ);
      wall.castShadow = true;
      wall.receiveShadow = true;
      scene.add(wall);
      addCollider(13.85, 14.5, zStart, zEnd);

      const cap = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.62, 0.2, len)),
        brickRedMat
      );
      cap.position.set(14.15, PLATFORM_Y + 2.75, midZ);
      scene.add(cap);

      for (let z = zStart + 4; z <= zEnd - 4; z += 8) {
        const post = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.68, 2.9, 0.68)),
          brickRedMat
        );
        post.position.set(14.15, PLATFORM_Y + 1.45, z);
        scene.add(post);
      }
    };
    buildBoundaryWall(-85, -34);
    buildBoundaryWall(34, 85);

    // Full-Width Agra Foot Overbridge (FOB) spanning ALL 8 platforms (x in [-55.0 .. 11.6]) at z = -52
    const fobFloorMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x6c727a, roughness: 0.86, metalness: 0.12 })
    );
    const fobTrussMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.65 })
    );
    const fobZ = -52;
    const fobWidth = 66.6;
    const fobMidX = (-55.0 + 11.6) / 2; // -21.7

    const fobSpan = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobWidth, 0.28, 3.0)),
      fobFloorMat
    );
    fobSpan.position.set(fobMidX, FOB_DECK_Y - 0.14, fobZ);
    fobSpan.castShadow = true;
    fobSpan.receiveShadow = true;
    scene.add(fobSpan);

    for (const dz of [-1.42, 1.42]) {
      const railTop = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(fobWidth, 0.14, 0.12)),
        fobTrussMat
      );
      railTop.position.set(fobMidX, FOB_DECK_Y + 2.35, fobZ + dz);
      scene.add(railTop);

      const railMid = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(fobWidth, 0.1, 0.1)),
        fobTrussMat
      );
      railMid.position.set(fobMidX, FOB_DECK_Y + 1.15, fobZ + dz);
      scene.add(railMid);

      for (let vx = -54.0; vx <= 10.8; vx += 3.0) {
        const post = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.12, 2.4, 0.12)),
          fobTrussMat
        );
        post.position.set(vx, FOB_DECK_Y + 1.2, fobZ + dz);
        scene.add(post);
      }
    }

    const fobRoof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobWidth + 0.4, 0.1, 3.4)),
      canopyMat
    );
    fobRoof.position.set(fobMidX, FOB_DECK_Y + 2.52, fobZ);
    fobRoof.castShadow = true;
    scene.add(fobRoof);

    for (const px of [-53.4, -38.0, -22.8, -7.6, 4.7, 11.4]) {
      for (const pz of [fobZ - 1.3, fobZ + 1.3]) {
        const pier = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.32, FOB_DECK_Y - PLATFORM_Y, 0.32)),
          fobTrussMat
        );
        pier.position.set(px, PLATFORM_Y + (FOB_DECK_Y - PLATFORM_Y) / 2, pz);
        pier.castShadow = true;
        scene.add(pier);
      }
    }

    const buildFobRamp = (rampX: number) => {
      const zStart = -31.5;
      const zEnd = -50.5;
      const dz = zStart - zEnd;
      const dy = FOB_DECK_Y - PLATFORM_Y;
      const length = Math.hypot(dz, dy);
      const angle = Math.atan2(dy, dz);

      const rampMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.4, 0.24, length)),
        fobFloorMat
      );
      rampMesh.position.set(
        rampX,
        (PLATFORM_Y + FOB_DECK_Y) / 2 - 0.12,
        (zStart + zEnd) / 2
      );
      rampMesh.rotation.x = -angle;
      rampMesh.castShadow = true;
      rampMesh.receiveShadow = true;
      scene.add(rampMesh);

      for (const side of [-1.15, 1.15]) {
        const handrail = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.08, 0.08, length)),
          fobTrussMat
        );
        handrail.position.set(
          rampX + side,
          (PLATFORM_Y + FOB_DECK_Y) / 2 + 0.96,
          (zStart + zEnd) / 2
        );
        handrail.rotation.x = -angle;
        scene.add(handrail);
      }
    };
    // Walkable staircases / ramps down to EVERY platform at Agra Central!
    for (const rx of [10.4, -7.6, -22.8, -38.0, -53.4]) {
      buildFobRamp(rx);
    }

    // =========================================================================
    // 5b. TWO FUNCTIONAL GLASS STATION ELEVATORS (PLATFORM 1 & 2 <-> FOB)
    // =========================================================================
    const buildStationElevator = (
      id: string,
      label: string,
      cx: number,
      cz: number,
      doorFaceSide: 1 | -1 // +1 = door faces +X, -1 = door faces -X; connects FOB at z=-50.5
    ) => {
      const shaftW = 2.6;
      const shaftD = 2.6;
      const shaftH = FOB_DECK_Y - PLATFORM_Y + 2.75;

      const glassPanelMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.28,
          roughness: 0.1,
          metalness: 0.65,
          depthWrite: false,
        })
      );
      const carFloorMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.22 })
      );
      const carWallMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.38 })
      );
      const elevDoorMat = trackMat(
        new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.38, metalness: 0.45 })
      );
      const indicatorMat = trackMat(
        new THREE.MeshBasicMaterial({ color: 0x22c55e })
      );

      const shaftGroup = new THREE.Group();
      shaftGroup.position.set(cx, 0, cz);
      scene.add(shaftGroup);

      // 4 Vertical Steel Corner Posts
      const postGeo = trackGeo(new THREE.BoxGeometry(0.16, shaftH, 0.16));
      for (const px of [-shaftW / 2, shaftW / 2]) {
        for (const pz of [-shaftD / 2, shaftD / 2]) {
          const post = new THREE.Mesh(postGeo, fobTrussMat);
          post.position.set(px, PLATFORM_Y + shaftH / 2, pz);
          post.castShadow = true;
          shaftGroup.add(post);
        }
      }

      // Shaft cap roof & top frame
      const shaftCap = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shaftW + 0.35, 0.24, shaftD + 0.35)),
        fobTrussMat
      );
      shaftCap.position.set(0, PLATFORM_Y + shaftH, 0);
      shaftGroup.add(shaftCap);

      // Glass enclosure on East/West/North sides (South +Z side is boarding entrance!)
      const sideGlass = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.04, shaftH - 0.3, shaftD - 0.18)),
        glassPanelMat
      );
      for (const gx of [-shaftW / 2, shaftW / 2]) {
        const sg = sideGlass.clone();
        sg.position.set(gx, PLATFORM_Y + shaftH / 2, 0);
        shaftGroup.add(sg);
      }

      // Back (-Z facing FOB) glass above FOB deck / between floors
      const backGlassLower = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shaftW - 0.2, FOB_DECK_Y - PLATFORM_Y - 0.2, 0.04)),
        glassPanelMat
      );
      backGlassLower.position.set(0, PLATFORM_Y + (FOB_DECK_Y - PLATFORM_Y) / 2, -shaftD / 2);
      shaftGroup.add(backGlassLower);

      // Short Upper Landing Bridge connecting Elevator South/North (-Z) to FOB span (z = -50.5)
      const bridgeLen = Math.abs(-50.5 - (cz - shaftD / 2)) + 0.4;
      const upperBridge = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shaftW, 0.26, bridgeLen)),
        fobFloorMat
      );
      upperBridge.position.set(0, FOB_DECK_Y - 0.13, -shaftD / 2 - bridgeLen / 2 + 0.15);
      upperBridge.castShadow = true;
      upperBridge.receiveShadow = true;
      shaftGroup.add(upperBridge);

      for (const rx of [-shaftW / 2 + 0.06, shaftW / 2 - 0.06]) {
        const rail = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.08, 1.05, bridgeLen)),
          fobTrussMat
        );
        rail.position.set(rx, FOB_DECK_Y + 0.52, -shaftD / 2 - bridgeLen / 2 + 0.15);
        shaftGroup.add(rail);
      }

      // Moving Elevator Car Group
      const carGroup = new THREE.Group();
      carGroup.position.set(0, PLATFORM_Y, 0);
      shaftGroup.add(carGroup);

      const carBase = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shaftW - 0.32, 0.14, shaftD - 0.32)),
        carFloorMat
      );
      carBase.position.y = -0.05;
      carGroup.add(carBase);

      const carTop = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(shaftW - 0.32, 0.12, shaftD - 0.32)),
        carWallMat
      );
      carTop.position.y = 2.32;
      carGroup.add(carTop);

      for (const wx of [-(shaftW - 0.36) / 2, (shaftW - 0.36) / 2]) {
        const cw = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.06, 2.24, shaftD - 0.36)),
          carWallMat
        );
        cw.position.set(wx, 1.15, 0);
        carGroup.add(cw);
      }

      const carLight = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.1, 0.04, 1.1)),
        lampGlowMat
      );
      carLight.position.y = 2.24;
      carGroup.add(carLight);

      const indicator = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.42, 0.14, 0.08)),
        indicatorMat
      );
      indicator.position.set(0, 2.32, shaftD / 2 + 0.05);
      shaftGroup.add(indicator);

      // Animated sliding doors (bottom platform side +Z, top FOB side -Z)
      const lowerDoorL = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.85, 2.1, 0.06)),
        elevDoorMat
      );
      const lowerDoorR = lowerDoorL.clone();
      lowerDoorL.position.set(-0.44, PLATFORM_Y + 1.05, shaftD / 2);
      lowerDoorR.position.set(0.44, PLATFORM_Y + 1.05, shaftD / 2);
      shaftGroup.add(lowerDoorL, lowerDoorR);

      const upperDoorL = lowerDoorL.clone();
      const upperDoorR = lowerDoorR.clone();
      upperDoorL.position.set(-0.44, FOB_DECK_Y + 1.05, -shaftD / 2);
      upperDoorR.position.set(0.44, FOB_DECK_Y + 1.05, -shaftD / 2);
      shaftGroup.add(upperDoorL, upperDoorR);

      // Side colliders for the steel shaft walls (front/back doorways remain passable when door open!)
      addCollider(cx - shaftW / 2 - 0.15, cx - shaftW / 2 + 0.18, cz - shaftD / 2, cz + shaftD / 2);
      addCollider(cx + shaftW / 2 - 0.18, cx + shaftW / 2 + 0.15, cz - shaftD / 2, cz + shaftD / 2);
      void doorFaceSide;

      return {
        id,
        label,
        cx,
        cz,
        shaftW,
        shaftD,
        carGroup,
        lowerDoorL,
        lowerDoorR,
        upperDoorL,
        upperDoorR,
        indicatorMat,
        carY: PLATFORM_Y,
        targetFloor: 'bottom' as 'bottom' | 'top',
        doorOpenFrac: 1, // Bottom door starts open ready for passengers & engineer!
        moving: false,
      };
    };

    const elevators = [
      buildStationElevator('elev_pf1', 'PF 1 Lift', 7.4, -46.2, -1),
      buildStationElevator('elev_pf2', 'PF 2/3 Lift', -6.8, -46.2, 1),
      buildStationElevator('elev_pf45', 'PF 4/5 Lift', -21.2, -46.2, 1),
    ];
    elevatorsRef.push(...elevators);

    // Agra Central Yellow Station Boards
    const addMainStationBoard = (x: number, z: number, rotY: number) => {
      const group = new THREE.Group();
      const board = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(4.4, 1.65, 0.14)),
        trackMat(new THREE.MeshStandardMaterial({ map: textures.stationBoards[0], roughness: 0.4 }))
      );
      board.position.y = 2.65;
      board.castShadow = true;
      group.add(board);

      for (const px of [-1.75, 1.75]) {
        const post = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.065, 0.075, 3.5, 8)),
          postMat
        );
        post.position.set(px, 1.75, 0);
        group.add(post);
      }
      group.position.set(x, PLATFORM_Y, z);
      group.rotation.y = rotY;
      scene.add(group);
      addCollider(x - 0.6, x + 0.6, z - 2.3, z + 2.3);
    };

    addMainStationBoard(8.8, 69, -Math.PI / 2);
    addMainStationBoard(8.8, -69, -Math.PI / 2);
    addMainStationBoard(-7.6, 69, Math.PI / 2);
    addMainStationBoard(-7.6, -69, Math.PI / 2);
    addMainStationBoard(-22.8, 66, Math.PI / 2);
    addMainStationBoard(-38.0, 66, Math.PI / 2);
    addMainStationBoard(-53.4, 66, Math.PI / 2);

    const addHangingSign = (x: number, z: number, tex: THREE.Texture) => {
      const sign = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.1, 0.85, 2.3)),
        trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }))
      );
      sign.position.set(x, PLATFORM_Y + 3.0, z);
      scene.add(sign);
    };
    addHangingSign(6.3, 18, textures.platformSigns[0]);
    addHangingSign(6.3, -22, textures.platformSigns[0]);
    addHangingSign(-5.6, 18, textures.platformSigns[1]);
    addHangingSign(-9.4, -22, textures.platformSigns[2]);
    addHangingSign(-21.0, 18, textures.platformSigns[3]);
    addHangingSign(-24.6, -22, textures.platformSigns[4]);
    addHangingSign(-36.2, 18, textures.platformSigns[5]);
    addHangingSign(-39.8, -22, textures.platformSigns[6]);
    addHangingSign(-51.6, 18, textures.platformSigns[7]);

    // LED Train Information Boards on Platforms
    const ledMat = trackMat(
      new THREE.MeshBasicMaterial({ map: textures.ledTrainDisplay })
    );
    for (const [lx, lz] of [
      [7.8, 2],
      [-7.6, 2],
      [-22.8, 2],
    ]) {
      const led = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.65, 2.6)), ledMat);
      led.position.set(lx, PLATFORM_Y + 3.15, lz);
      scene.add(led);
    }

    // Station Shops (Tea, Food/Snacks, Book Stall, Ticket Counter, Toilets, Dustbins)
    const addPlatformShop = (
      x: number,
      z: number,
      bodyColor: number,
      signTex: THREE.Texture
    ) => {
      const shop = new THREE.Group();
      const box = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.1, 2.4, 3.6)),
        trackMat(new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.6 }))
      );
      box.position.y = 1.2;
      box.castShadow = true;
      shop.add(box);
      const roof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.5, 0.14, 3.9)),
        brickRedMat
      );
      roof.position.y = 2.45;
      shop.add(roof);
      const sign = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.08, 0.56, 3.4)),
        trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.35 }))
      );
      sign.position.set(-1.08, 2.08, 0);
      shop.add(sign);
      shop.position.set(x, PLATFORM_Y, z);
      scene.add(shop);
      addCollider(x - 1.15, x + 1.15, z - 1.9, z + 1.9);
    };

    addPlatformShop(12.6, -14, 0x78350f, textures.shopTeaSign);
    addPlatformShop(12.6, 34, 0x991b1b, textures.shopFoodSign);
    addPlatformShop(12.6, -24, 0x1e3a8a, textures.shopBookSign);
    addPlatformShop(12.6, 42, 0x0f766e, textures.ticketCounterSign);
    addPlatformShop(-7.6, 36, 0x78350f, textures.shopTeaSign);
    addPlatformShop(-22.8, 30, 0x991b1b, textures.shopFoodSign);

    // Public Toilets Block & Platform Dustbins
    const toiletBlock = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.4, 2.6, 4.6)),
      stuccoMat
    );
    toiletBlock.position.set(12.5, PLATFORM_Y + 1.3, 68);
    scene.add(toiletBlock);
    addCollider(11.2, 13.8, 65.5, 70.5);

    const dustbinMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.5 })
    );
    const dustbinGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.18, 0.72, 10));
    for (const [dx, dz] of [
      [11.4, -18],
      [11.4, 8],
      [11.4, 28],
      [-7.6, -10],
      [-7.6, 18],
      [-22.8, 12],
    ]) {
      const db = new THREE.Mesh(dustbinGeo, dustbinMat);
      db.position.set(dx, PLATFORM_Y + 0.36, dz);
      scene.add(db);
    }

    const addBench = (x: number, z: number, facingTrackX: number) => {
      const g = new THREE.Group();
      const seat = new THREE.Mesh(benchSeatGeo, benchRedMat);
      seat.position.y = 0.45;
      seat.castShadow = true;
      g.add(seat);

      const back = new THREE.Mesh(benchBackGeo, benchRedMat);
      back.position.set(facingTrackX > 0 ? -0.22 : 0.22, 0.72, 0);
      back.rotation.z = facingTrackX > 0 ? 0.14 : -0.14;
      back.castShadow = true;
      g.add(back);

      for (const lz of [-0.88, 0.88]) {
        const leg = new THREE.Mesh(benchLegGeo, benchMetalMat);
        leg.position.set(0, 0.22, lz);
        g.add(leg);
      }
      g.position.set(x, PLATFORM_Y, z);
      scene.add(g);
      addCollider(x - 0.35, x + 0.35, z - 1.15, z + 1.15);
    };

    for (const bz of [-26, -8, 12, 32, 48]) {
      addBench(12.2, bz, -1);
      addBench(-7.6, bz, 1);
      addBench(-22.8, bz, -1);
      addBench(-38.0, bz, 1);
    }

    // Drinking Water Booth
    const waterBooth = new THREE.Group();
    const boothBase = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.1, 1.05, 3.4)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.45 }))
    );
    boothBase.position.y = 0.525;
    boothBase.castShadow = true;
    waterBooth.add(boothBase);

    const boothBasin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.85, 0.12, 3.2)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.8 }))
    );
    boothBasin.position.set(-0.08, 1.08, 0);
    waterBooth.add(boothBasin);

    const boothWall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.2, 2.25, 3.4)),
      stuccoMat
    );
    boothWall.position.set(0.45, 1.125, 0);
    waterBooth.add(boothWall);

    const boothSign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.65, 3.2)),
      trackMat(new THREE.MeshStandardMaterial({ map: textures.waterBoothSign, roughness: 0.4 }))
    );
    boothSign.position.set(0.32, 1.95, 0);
    waterBooth.add(boothSign);
    waterBooth.position.set(12.9, PLATFORM_Y, 22);
    scene.add(waterBooth);
    addCollider(12.2, 13.6, 20.1, 23.9);

    for (const lz of [-76, -63, 63, 76]) {
      for (const [lx, dir] of [
        [11.2, -1],
        [-7.6, 1],
        [-22.8, -1],
        [-38.0, 1],
      ]) {
        const pole = new THREE.Mesh(lampPoleGeo, postMat);
        pole.position.set(lx, PLATFORM_Y + 2.3, lz);
        pole.castShadow = true;
        scene.add(pole);

        const arm = new THREE.Mesh(lampArmGeo, postMat);
        arm.position.set(lx + dir * 0.65, PLATFORM_Y + 4.55, lz);
        scene.add(arm);

        const head = new THREE.Mesh(lampHeadGeo, lampGlowMat);
        head.position.set(lx + dir * 1.25, PLATFORM_Y + 4.48, lz);
        scene.add(head);

        addCollider(lx - 0.2, lx + 0.2, lz - 0.2, lz + 0.2);
      }
    }

    // Overhead Concrete Water Tank
    const tankGroup = new THREE.Group();
    const tankColGeo = trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 9.5, 8));
    for (const [cx, cz] of [
      [-1.8, -1.8],
      [1.8, -1.8],
      [-1.8, 1.8],
      [1.8, 1.8],
    ]) {
      const col = new THREE.Mesh(tankColGeo, steelFrameMat);
      col.position.set(cx, 4.75, cz);
      tankGroup.add(col);
    }
    const tankDrum = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(3.2, 2.9, 3.8, 16)),
      stuccoMat
    );
    tankDrum.position.y = 11.2;
    tankGroup.add(tankDrum);
    const tankCap = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(3.3, 1.2, 16)),
      brickRedMat
    );
    tankCap.position.y = 13.7;
    tankGroup.add(tankCap);
    tankGroup.position.set(-36, 0, -104);
    scene.add(tankGroup);
  }

  // Helper returning platform X spans for any station (8/6/4 platforms)
  const getStationPlatformSpans = (
    stIndex: number
  ): Array<{ xMin: number; xMax: number; labelNums: number[]; rampX: number }> => {
    const st = STATIONS[stIndex];
    if (st.size === 'large') {
      return [
        { xMin: 4.25, xMax: 14.0, labelNums: [1], rampX: 10.4 },
        { xMin: -10.95, xMax: -4.25, labelNums: [2, 3], rampX: -7.6 },
        { xMin: -26.15, xMax: -19.45, labelNums: [4, 5], rampX: -22.8 },
        { xMin: -41.35, xMax: -34.65, labelNums: [6, 7], rampX: -38.0 },
        { xMin: -57.0, xMax: -49.85, labelNums: [8], rampX: -53.4 },
      ];
    }
    if (st.size === 'medium') {
      return [
        { xMin: 4.25, xMax: 13.8, labelNums: [1], rampX: 10.2 },
        { xMin: -10.95, xMax: -4.25, labelNums: [2, 3], rampX: -7.6 },
        { xMin: -26.15, xMax: -19.45, labelNums: [4, 5], rampX: -22.8 },
        { xMin: -41.0, xMax: -34.65, labelNums: [6], rampX: -37.8 },
      ];
    }
    // Small (Morena, 4 PF): Island PF 2/3 at [-6.85 .. +0.75] right next to Track 2 (+2.5) & Track 1 (-8.6)
    return [
      { xMin: 4.25, xMax: 11.6, labelNums: [1], rampX: 8.8 },
      { xMin: -6.85, xMax: 0.75, labelNums: [2, 3], rampX: -3.05 },
      { xMin: -27.0, xMax: -20.35, labelNums: [4], rampX: -23.6 },
    ];
  };

  // =========================================================================
  // 6. STATIONS 2–5 (DHOLPUR, MORENA, GWALIOR, JHANSI) + STOP MARKERS
  // =========================================================================
  for (const st of STATIONS) {
    const stopX = st.platformSide === 'left' ? 4.55 : 0.45;
    const stopPost = new THREE.Group();
    const spPole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.1, 8)),
      postMat
    );
    spPole.position.y = 1.05;
    stopPost.add(spPole);
    const spSign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.9, 0.45, 0.06)),
      stopBoardMat
    );
    spSign.position.y = 2.05;
    stopPost.add(spSign);
    stopPost.position.set(stopX, PLATFORM_Y, st.trackS);
    scene.add(stopPost);

    if (st.index === 0) continue; // Agra Central built above!

    const sg = new THREE.Group();
    sg.position.set(0, 0, st.trackS);
    scene.add(sg);

    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({ color: st.wallColor, roughness: 0.86 })
    );
    const accentMat = trackMat(
      new THREE.MeshStandardMaterial({ color: st.accentColor, roughness: 0.78 })
    );
    const roofMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: st.roofColor,
        roughness: 0.45,
        metalness: 0.42,
        side: THREE.DoubleSide,
      })
    );
    const ledMat = trackMat(
      new THREE.MeshBasicMaterial({ map: textures.ledTrainDisplay })
    );

    const spans = getStationPlatformSpans(st.index);
    const westEdge = spans[spans.length - 1].xMin;
    const eastEdge = spans[0].xMax;

    for (const sp of spans) {
      const pWidth = sp.xMax - sp.xMin;
      const pCenterX = (sp.xMin + sp.xMax) / 2;

      const pDeck = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pWidth, PLATFORM_Y, 165)),
        [
          platformWallMat,
          platformWallMat,
          platformSurfaceMat,
          platformWallMat,
          platformWallMat,
          platformWallMat,
        ]
      );
      pDeck.position.set(pCenterX, PLATFORM_Y / 2, 0);
      pDeck.receiveShadow = true;
      sg.add(pDeck);

      const tactile = new THREE.Mesh(
        trackGeo(new THREE.PlaneGeometry(0.36, 162)),
        tactileMat
      );
      tactile.rotation.x = -Math.PI / 2;
      tactile.position.set(sp.xMin + 0.72, PLATFORM_Y + 0.012, 0);
      sg.add(tactile);

      // Canopy shelter
      const canopy = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(pWidth * 0.84, 0.09, 86)),
        roofMat
      );
      canopy.position.set(pCenterX, PLATFORM_Y + 3.9, 0);
      canopy.castShadow = true;
      sg.add(canopy);

      for (let z = -36; z <= 36; z += 18) {
        const col = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.13, 0.15, 3.8, 8)),
          steelFrameMat
        );
        col.position.set(pCenterX, PLATFORM_Y + 1.9, z);
        sg.add(col);
      }

      // Platform Number Sign & Benches
      const signTex =
        textures.platformSigns[Math.min(7, Math.max(0, sp.labelNums[0] - 1))];
      const pSign = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.1, 0.85, 2.3)),
        trackMat(new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }))
      );
      pSign.position.set(pCenterX, PLATFORM_Y + 3.0, 12);
      sg.add(pSign);

      for (const bz of [-22, 0, 22]) {
        const bench = new THREE.Mesh(benchSeatGeo, benchRedMat);
        bench.position.set(pCenterX, PLATFORM_Y + 0.45, bz);
        sg.add(bench);
      }
    }

    // Station Building on Main East/West Frontage
    const isLeftPlatform = st.platformSide === 'left';
    const bldgX = isLeftPlatform ? eastEdge + 3.8 : westEdge - 3.8;
    const bldg = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.2, 5.4, 52)),
      wallMat
    );
    bldg.position.set(bldgX, PLATFORM_Y + 2.7, 0);
    bldg.castShadow = true;
    sg.add(bldg);

    const bldgTrim = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(7.5, 0.5, 52.4)),
      accentMat
    );
    bldgTrim.position.set(bldgX, PLATFORM_Y + 5.55, 0);
    sg.add(bldgTrim);

    const facadeX = isLeftPlatform ? eastEdge + 0.11 : westEdge - 0.11;
    for (let z = -20; z <= 20; z += 8) {
      const door = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.14, 2.7, 1.6)),
        doorMat
      );
      door.position.set(facadeX, PLATFORM_Y + 1.35, z);
      sg.add(door);
    }

    // Full-Width Foot Overbridge + Walkable Stairs to EVERY Platform
    const fobSpanW = eastEdge - westEdge - 2.0;
    const fobMidX = (eastEdge + westEdge) / 2;
    const stFobSpan = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobSpanW, 0.26, 2.8)),
      steelFrameMat
    );
    stFobSpan.position.set(fobMidX, FOB_DECK_Y - 0.13, -52);
    stFobSpan.castShadow = true;
    sg.add(stFobSpan);
    const stFobRoof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(fobSpanW + 0.4, 0.1, 3.2)),
      roofMat
    );
    stFobRoof.position.set(fobMidX, FOB_DECK_Y + 2.35, -52);
    sg.add(stFobRoof);

    for (const sp of spans) {
      const pier = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.28, FOB_DECK_Y - PLATFORM_Y, 0.28)),
        steelFrameMat
      );
      pier.position.set(sp.rampX, PLATFORM_Y + (FOB_DECK_Y - PLATFORM_Y) / 2, -52);
      sg.add(pier);

      // Walkable ramp connecting FOB (-50.5) to each platform (-31.5)
      const rampLen = Math.hypot(19.0, FOB_DECK_Y - PLATFORM_Y);
      const rampAng = Math.atan2(FOB_DECK_Y - PLATFORM_Y, 19.0);
      const rampMesh = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(2.2, 0.22, rampLen)),
        steelFrameMat
      );
      rampMesh.position.set(sp.rampX, (PLATFORM_Y + FOB_DECK_Y) / 2 - 0.12, -41.0);
      rampMesh.rotation.x = -rampAng;
      sg.add(rampMesh);
    }

    // Tea & Snack Stalls + LED Board + Water Booth
    const stallX = isLeftPlatform ? eastEdge - 1.5 : westEdge + 1.5;
    const stall = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(2.0, 2.3, 3.2)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.6 }))
    );
    stall.position.set(stallX, PLATFORM_Y + 1.15, -16);
    sg.add(stall);
    const stallSign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, 0.55, 3.0)),
      trackMat(new THREE.MeshStandardMaterial({ map: textures.shopTeaSign }))
    );
    stallSign.position.set(stallX + (isLeftPlatform ? -1.04 : 1.04), PLATFORM_Y + 2.0, -16);
    sg.add(stallSign);

    const led = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.6, 2.4)), ledMat);
    led.position.set(spans[0].rampX - 2.0, PLATFORM_Y + 3.1, 2);
    sg.add(led);

    if (st.index === 1 || st.index === 3) {
      const booth = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(1.1, 2.1, 3.0)),
        trackMat(new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.45 }))
      );
      booth.position.set(stallX, PLATFORM_Y + 1.05, 24);
      sg.add(booth);
    }
    if (st.index === 3 || st.index === 4) {
      const tower = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(4.6, 8.2, 7.6)),
        accentMat
      );
      tower.position.set(bldgX, PLATFORM_Y + 4.1, 0);
      sg.add(tower);
      const clock = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(0.95, 20)),
        trackMat(new THREE.MeshBasicMaterial({ map: textures.clockFace }))
      );
      clock.rotation.y = isLeftPlatform ? -Math.PI / 2 : Math.PI / 2;
      clock.position.set(bldgX + (isLeftPlatform ? -2.35 : 2.35), PLATFORM_Y + 6.8, 0);
      sg.add(clock);
    }

    // Station Nameboards (both ends of main platform)
    const boardMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.stationBoards[st.index],
        roughness: 0.4,
      })
    );
    const mainSpanCenter =
      st.platformSide === 'right' && spans[1]
        ? (spans[1].xMin + spans[1].xMax) / 2
        : (spans[0].xMin + spans[0].xMax) / 2;
    for (const bz of [-60, 60]) {
      const bGroup = new THREE.Group();
      const bFace = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(4.4, 1.65, 0.14)),
        boardMat
      );
      bFace.position.y = 2.65;
      bGroup.add(bFace);
      for (const px of [-1.75, 1.75]) {
        const p = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 3.4, 8)),
          postMat
        );
        p.position.set(px, 1.7, 0);
        bGroup.add(p);
      }
      bGroup.position.set(mainSpanCenter, PLATFORM_Y, bz);
      bGroup.rotation.y = isLeftPlatform ? -Math.PI / 2 : Math.PI / 2;
      sg.add(bGroup);
    }

    for (const lz of [-68, 68]) {
      const lx = isLeftPlatform ? eastEdge - 2.2 : westEdge + 2.2;
      const pole = new THREE.Mesh(lampPoleGeo, postMat);
      pole.position.set(lx, PLATFORM_Y + 2.3, lz);
      sg.add(pole);
      const head = new THREE.Mesh(lampHeadGeo, lampGlowMat);
      head.position.set(lx + (isLeftPlatform ? -0.9 : 0.9), PLATFORM_Y + 4.5, lz);
      sg.add(head);
    }
  }

  // Yellow Railway Signal & Relay Control Cabins at Agra North Throat & Jhansi South Throat
  const cabinYellowMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.72 })
  );
  const cabinRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.55, metalness: 0.3 })
  );
  for (const scS of [138, 10205]) {
    sampleTrackTransform(scS, -7.8, _yPos, _yQuat);
    const scGroup = new THREE.Group();
    scGroup.position.copy(_yPos);
    scGroup.quaternion.copy(_yQuat);

    const lower = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.4, 3.0, 6.2)),
      cabinYellowMat
    );
    lower.position.y = 1.5;
    lower.castShadow = true;
    scGroup.add(lower);

    const upper = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.7, 2.2, 6.5)),
      cabinYellowMat
    );
    upper.position.y = 4.1;
    scGroup.add(upper);

    const glassStrip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(4.82, 1.05, 5.4)),
      darkWindowMat
    );
    glassStrip.position.y = 4.35;
    scGroup.add(glassStrip);

    const roof = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(5.2, 0.35, 7.0)),
      cabinRoofMat
    );
    roof.position.y = 5.38;
    scGroup.add(roof);
    scene.add(scGroup);
  }

  // =========================================================================
  // 7. DYNAMIC COLOR-LIGHT SIGNALS & CURVE SPEED RESTRICTION BOARDS
  // =========================================================================
  const signalVisuals = new Map<string, SignalVisual>();
  const lensGeo = trackGeo(new THREE.CircleGeometry(0.13, 12));
  const sigPoleGeo = trackGeo(new THREE.CylinderGeometry(0.09, 0.11, 5.2, 10));
  const sigHeadGeo = trackGeo(new THREE.BoxGeometry(0.5, 1.42, 0.36));
  const sigPoleStripeMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.signalPoleStripe,
      roughness: 0.45,
      metalness: 0.35,
    })
  );
  const relayBoxGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.96, 0.44));
  const relayBoxMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.6, metalness: 0.45 })
  );

  const _sigPos = new THREE.Vector3();
  const _sigQuat = new THREE.Quaternion();
  for (const sig of initialSignals) {
    const sg = new THREE.Group();
    const pole = new THREE.Mesh(sigPoleGeo, sigPoleStripeMat);
    pole.position.y = 2.6;
    pole.castShadow = true;
    sg.add(pole);

    const base = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.45, 0.25, 0.45)),
      pillarBaseMat
    );
    base.position.y = 0.12;
    sg.add(base);

    const relayBox = new THREE.Mesh(relayBoxGeo, relayBoxMat);
    relayBox.position.set(0.62, 0.55, 0);
    relayBox.castShadow = true;
    sg.add(relayBox);

    const headBox = new THREE.Mesh(sigHeadGeo, postMat);
    headBox.position.y = 4.75;
    sg.add(headBox);

    const greenMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1e293b }));
    const yellowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x1e293b }));
    const redMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xef4444 }));

    const greenLens = new THREE.Mesh(lensGeo, greenMat);
    greenLens.position.set(0, 5.15, -0.19);
    greenLens.rotation.y = Math.PI;
    sg.add(greenLens);

    const yellowLens = new THREE.Mesh(lensGeo, yellowMat);
    yellowLens.position.set(0, 4.75, -0.19);
    yellowLens.rotation.y = Math.PI;
    sg.add(yellowLens);

    const redLens = new THREE.Mesh(lensGeo, redMat);
    redLens.position.set(0, 4.35, -0.19);
    redLens.rotation.y = Math.PI;
    sg.add(redLens);

    sampleTrackTransform(sig.s, 4.45, _sigPos, _sigQuat);
    sg.position.copy(_sigPos);
    sg.quaternion.copy(_sigQuat);
    scene.add(sg);

    signalVisuals.set(sig.id, { id: sig.id, greenMat, yellowMat, redMat });
  }

  const updateSignals = (signals: RouteSignalDef[]) => {
    for (let i = 0; i < signals.length; i++) {
      const s = signals[i];
      const vis = signalVisuals.get(s.id);
      if (!vis) continue;
      vis.greenMat.color.setHex(s.aspect === 'green' ? 0x22c55e : 0x1e293b);
      vis.yellowMat.color.setHex(s.aspect === 'yellow' ? 0xf59e0b : 0x1e293b);
      vis.redMat.color.setHex(s.aspect === 'red' ? 0xef4444 : 0x1e293b);
    }
  };
  updateSignals(initialSignals);

  // Curve Speed Restriction Boards (placed 180m ahead of every curve)
  for (const cz of CURVE_ZONES) {
    const boardGroup = new THREE.Group();
    const pole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8)),
      postMat
    );
    pole.position.y = 1.4;
    boardGroup.add(pole);

    const disc = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.55, 0.55, 0.08, 20)),
      trackMat(
        new THREE.MeshStandardMaterial({
          map: textures.speedLimitTex(cz.speedLimitKmh),
          roughness: 0.4,
        })
      )
    );
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 2.6;
    boardGroup.add(disc);

    sampleTrackTransform(cz.sStart - 160, 4.35, _sigPos, _sigQuat);
    boardGroup.position.copy(_sigPos);
    boardGroup.quaternion.copy(_sigQuat);
    scene.add(boardGroup);
  }

  // 7b. 3 Animated Level Crossings (Phataks), W/L Whistle Boards & Road Traffic AI
  const roadMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.roadAsphalt,
      roughness: 0.9,
      metalness: 0.04,
    })
  );
  const hutWallMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xe7dfd1, roughness: 0.86 })
  );
  const whistleMat = trackMat(
    new THREE.MeshStandardMaterial({ map: textures.whistleBoard, roughness: 0.4 })
  );

  interface CrossingVisual {
    id: string;
    s: number;
    booms: Array<{ pivot: THREE.Group; sideSign: 1 | -1 }>;
    lampMatsA: THREE.MeshBasicMaterial[];
    lampMatsB: THREE.MeshBasicMaterial[];
  }
  const crossingVisuals: CrossingVisual[] = [];

  for (const lc of LEVEL_CROSSINGS) {
    // W/L Whistle Board 600m ahead of crossing
    const wbGroup = new THREE.Group();
    const wbPole = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 2.7, 8)),
      postMat
    );
    wbPole.position.y = 1.35;
    wbGroup.add(wbPole);
    const wbBoard = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.9, 0.9, 0.08)),
      whistleMat
    );
    wbBoard.position.y = 2.6;
    wbGroup.add(wbBoard);
    sampleTrackTransform(lc.whistleBoardS, 4.35, _sigPos, _sigQuat);
    wbGroup.position.copy(_sigPos);
    wbGroup.quaternion.copy(_sigQuat);
    scene.add(wbGroup);

    // Crossing Roadway & Animated Barriers
    sampleTrackTransform(lc.s, 0, _sigPos, _sigQuat);
    const lcGroup = new THREE.Group();
    lcGroup.position.copy(_sigPos);
    lcGroup.quaternion.copy(_sigQuat);

    const road = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(120, 0.14, 7.6)),
      roadMat
    );
    road.position.y = 0.07;
    road.receiveShadow = true;
    lcGroup.add(road);

    // White Stop Bars on East & West approaches
    const stopBarGeo = trackGeo(new THREE.BoxGeometry(0.42, 0.02, 7.0));
    const stopBarMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
    for (const sx of [-8.2, 8.2]) {
      const sb = new THREE.Mesh(stopBarGeo, stopBarMat);
      sb.position.set(sx, 0.15, 0);
      lcGroup.add(sb);
    }

    const booms: Array<{ pivot: THREE.Group; sideSign: 1 | -1 }> = [];
    const lampMatsA: THREE.MeshBasicMaterial[] = [];
    const lampMatsB: THREE.MeshBasicMaterial[] = [];

    for (const bx of [-6.4, 6.4]) {
      const sideSign = (bx > 0 ? 1 : -1) as 1 | -1;
      for (const bz of [-4.1, 4.1]) {
        const gatePost = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.32, 2.1, 0.32)),
          postMat
        );
        gatePost.position.set(bx, 1.05, bz);
        lcGroup.add(gatePost);

        // Dual alternating red warning lamps on mast
        const mA = trackMat(new THREE.MeshBasicMaterial({ color: 0x331111 }));
        const mB = trackMat(new THREE.MeshBasicMaterial({ color: 0x331111 }));
        lampMatsA.push(mA);
        lampMatsB.push(mB);
        for (const [lxOff, lMat] of [
          [-0.22, mA],
          [0.22, mB],
        ] as const) {
          const lamp = new THREE.Mesh(
            trackGeo(new THREE.SphereGeometry(0.11, 8, 8)),
            lMat
          );
          lamp.position.set(bx + lxOff, 2.22, bz);
          lcGroup.add(lamp);
        }

        // Pivoting red/white striped barrier boom
        const pivot = new THREE.Group();
        pivot.position.set(bx, 1.05, bz);
        const arm = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(5.6, 0.13, 0.13)),
          sigPoleStripeMat
        );
        arm.position.set(-sideSign * 2.8, 0, 0);
        pivot.add(arm);
        pivot.rotation.z = sideSign * 1.32; // Starts open/up
        lcGroup.add(pivot);
        booms.push({ pivot, sideSign });
      }
    }

    const hut = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(3.4, 3.1, 3.4)),
      hutWallMat
    );
    hut.position.set(9.2, 1.55, 6.6);
    hut.castShadow = true;
    lcGroup.add(hut);
    scene.add(lcGroup);

    crossingVisuals.push({
      id: lc.id,
      s: lc.s,
      booms,
      lampMatsA,
      lampMatsB,
    });
  }

  // Road Traffic AI Pool (Cars, Trucks, Buses stopping cleanly behind closed phataks + highway lanes)
  interface RoadVehicle {
    group: THREE.Group;
    mode: 'crossing' | 'highway';
    crossingIdx: number;
    laneZ: number;
    dir: 1 | -1;
    posParam: number; // X for crossing road (-55..55), S for parallel highway
    speed: number;
    maxSpeed: number;
    highwayLat: number;
  }
  const roadVehicles: RoadVehicle[] = [];
  const vehColors = [0xef4444, 0x3b82f6, 0xf59e0b, 0x10b981, 0xe2e8f0, 0x6366f1];
  const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 }));

  const buildRoadVehicleMesh = (kind: 'car' | 'bus' | 'truck', colorHex: number) => {
    const g = new THREE.Group();
    const bMat = trackMat(
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.45, metalness: 0.2 })
    );
    const len = kind === 'car' ? 3.8 : kind === 'bus' ? 7.6 : 6.4;
    const h = kind === 'car' ? 1.1 : kind === 'bus' ? 2.4 : 2.1;
    const w = kind === 'car' ? 1.7 : 2.2;

    const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(len, h, w)), bMat);
    body.position.y = 0.45 + h / 2;
    body.castShadow = true;
    g.add(body);

    const cabWin = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(len * 0.55, h * 0.36, w + 0.04)),
      darkWindowMat
    );
    cabWin.position.y = 0.45 + h * 0.72;
    g.add(cabWin);

    const wheelGeo = trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 10));
    wheelGeo.rotateX(Math.PI / 2);
    for (const wx of [-len * 0.32, len * 0.32]) {
      for (const wz of [-w * 0.48, w * 0.48]) {
        const wh = new THREE.Mesh(wheelGeo, tireMat);
        wh.position.set(wx, 0.36, wz);
        g.add(wh);
      }
    }
    scene.add(g);
    return g;
  };

  for (let cIdx = 0; cIdx < LEVEL_CROSSINGS.length; cIdx++) {
    for (let v = 0; v < 4; v++) {
      const dir = (v % 2 === 0 ? 1 : -1) as 1 | -1;
      const kind = v === 1 ? 'bus' : v === 3 ? 'truck' : 'car';
      const mesh = buildRoadVehicleMesh(kind, vehColors[(cIdx * 4 + v) % vehColors.length]);
      roadVehicles.push({
        group: mesh,
        mode: 'crossing',
        crossingIdx: cIdx,
        laneZ: dir > 0 ? 1.7 : -1.7,
        dir,
        posParam: -45 + v * 22,
        speed: 8,
        maxSpeed: kind === 'car' ? 11.5 : 8.5,
        highwayLat: 0,
      });
    }
  }
  // 4 Highway Express Vehicles along parallel NH-44 & Bypass zones
  for (let h = 0; h < 4; h++) {
    const dir = (h % 2 === 0 ? 1 : -1) as 1 | -1;
    const mesh = buildRoadVehicleMesh(h === 2 ? 'truck' : 'car', vehColors[(h + 2) % vehColors.length]);
    roadVehicles.push({
      group: mesh,
      mode: 'highway',
      crossingIdx: 0,
      laneZ: 0,
      dir,
      posParam: (h < 2 ? 2550 : 6000) + h * 180,
      speed: 18,
      maxSpeed: h === 2 ? 16 : 22,
      highwayLat: dir > 0 ? 22.0 : 25.5,
    });
  }

  // 7c. Chambal & Sindh Steel-Truss River Bridges + Animated Water Channels
  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.waterRipple,
      color: 0x0ea5e9,
      roughness: 0.16,
      metalness: 0.65,
    })
  );
  const bridgeSteelMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.48, metalness: 0.72 })
  );
  const bridgePierMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 })
  );

  for (const rCenter of [3530, 8860]) {
    sampleTrackTransform(rCenter, 0, _sigPos, _sigQuat);
    const riverGroup = new THREE.Group();
    riverGroup.position.copy(_sigPos);
    riverGroup.quaternion.copy(_sigQuat);

    // Wide Shimmering River Surface below bridge
    const waterMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(320, 150)),
      waterMat
    );
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = -3.8;
    riverGroup.add(waterMesh);

    // Steel Through-Truss Railway Bridge Deck & Girders spanning Track 1 & 2
    for (const gx of [-5.2, 0.0, 5.2]) {
      const topChord = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.32, 0.32, 130)),
        bridgeSteelMat
      );
      topChord.position.set(gx, 6.8, 0);
      riverGroup.add(topChord);

      for (let gz = -60; gz <= 60; gz += 12) {
        const vert = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.28, 7.2, 0.28)),
          bridgeSteelMat
        );
        vert.position.set(gx, 3.2, gz);
        riverGroup.add(vert);
      }
    }
    for (const pz of [-42, 0, 42]) {
      const pier = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(10.5, 4.4, 2.6)),
        bridgePierMat
      );
      pier.position.set(0, -2.2, pz);
      riverGroup.add(pier);
    }
    scene.add(riverGroup);
  }

  // 7d. Highway Corridors, Multi-Part Houses, Factories & Streetlights across 8 Route Zones
  const houseBodyMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf1e5d3, roughness: 0.88 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.85 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.82 })),
  ];
  const houseRoofMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.72 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.75 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })),
  ];

  // Parallel NH-44 Highway Ribbon (`2450..3250` & `5850..6850`) + Streetlights
  for (const [hMin, hMax] of [
    [2450, 3250],
    [5850, 6850],
  ]) {
    const hwyMesh = new THREE.Mesh(
      buildTrackRibbonGeo(23.75, 4.5, 0.02, 0.14, 0.4, hMin, hMax),
      roadMat
    );
    hwyMesh.receiveShadow = true;
    scene.add(hwyMesh);

    for (let hs = hMin + 30; hs < hMax; hs += 65) {
      sampleTrackTransform(hs, 29.2, _sigPos, _sigQuat);
      const pole = new THREE.Mesh(lampPoleGeo, postMat);
      pole.position.set(_sigPos.x, _sigPos.y + 2.3, _sigPos.z);
      scene.add(pole);
      const head = new THREE.Mesh(lampHeadGeo, lampGlowMat);
      head.position.set(_sigPos.x - 0.7, _sigPos.y + 4.5, _sigPos.z);
      scene.add(head);
    }
  }

  // Zone-specific Buildings (Multi-part rural houses, town blocks, industrial factories w/ chimneys)
  for (let s = 480; s < 10200; s += 85) {
    const zone = getRouteZoneAt(s);
    if (zone.kind === 'forest' || zone.kind === 'river') continue;
    const isNearSt = STATIONS.some((st) => Math.abs(s - st.trackS) < 130);
    if (isNearSt) continue;

    const side = (Math.floor(s / 85) % 2 === 0 ? 1 : -1);
    const lat = side * (zone.kind === 'highway' && side === 1 ? 36 : 24 + (s % 18));
    sampleTrackTransform(s, lat, _sigPos, _sigQuat);

    if (zone.kind === 'industrial') {
      const shed = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(16, 6.2, 22)),
        houseBodyMats[2]
      );
      shed.position.set(_sigPos.x, _sigPos.y + 3.1, _sigPos.z);
      shed.quaternion.copy(_sigQuat);
      scene.add(shed);
      const chimney = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.65, 1.1, 14, 10)),
        houseRoofMats[1]
      );
      chimney.position.set(_sigPos.x + side * 6, _sigPos.y + 7, _sigPos.z);
      scene.add(chimney);
    } else if (zone.kind === 'rural' || zone.kind === 'town') {
      const hg = new THREE.Group();
      const body = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(6.4, 3.2, 5.8)),
        houseBodyMats[(s >> 3) % houseBodyMats.length]
      );
      body.position.y = 1.6;
      hg.add(body);
      const roof = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(4.8, 1.8, 4)),
        houseRoofMats[(s >> 2) % houseRoofMats.length]
      );
      roof.rotation.y = Math.PI / 4;
      roof.position.y = 4.1;
      hg.add(roof);
      const door = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.12, 1.9, 1.0)),
        doorMat
      );
      door.position.set(-side * 3.22, 0.95, 0);
      hg.add(door);
      hg.position.copy(_sigPos);
      hg.quaternion.copy(_sigQuat);
      scene.add(hg);
    }
  }

  // 7c. Distant City / Industrial / Warehouse Skyline Buildings along major junctions
  const cityWallMats = [
    trackMat(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.78 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.75 })),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xa89f91, roughness: 0.85 })),
  ];
  const cityRoofMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.25 })
  );
  for (const zoneCenter of [80, 7400, 10360]) {
    for (let i = 0; i < 16; i++) {
      const s = zoneCenter - 260 + i * 38;
      const side = i % 2 === 0 ? -1 : 1;
      const lat = side * (44 + (i % 4) * 14);
      const w = 14 + (i % 3) * 6;
      const h = 7 + (i % 5) * 3.8;
      const d = 16 + (i % 4) * 5;
      sampleTrackTransform(s, lat, _sigPos, _sigQuat);

      const bldg = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w, h, d)),
        cityWallMats[i % cityWallMats.length]
      );
      bldg.position.set(_sigPos.x, _sigPos.y + h / 2, _sigPos.z);
      bldg.quaternion.copy(_sigQuat);
      scene.add(bldg);

      const bRoof = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6)),
        cityRoofMat
      );
      bRoof.position.set(_sigPos.x, _sigPos.y + h + 0.25, _sigPos.z);
      bRoof.quaternion.copy(_sigQuat);
      scene.add(bRoof);
    }
  }

  // =========================================================================
  // 8. MULTI-SPECIES INSTANCED TREES (BROAD, PALM, PINE), BUSHES, ROCKS & GRASS
  // =========================================================================
  const MAX_TREES = 260;
  const MAX_PALMS = 84;
  const MAX_PINES = 84;
  const MAX_ROCKS = 110;
  const MAX_BUSHES = 240;
  const MAX_GRASS = 1200;

  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 3.6, 8));
  const trunkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x564132, roughness: 0.92 })
  );
  const crownGeo = trackGeo(new THREE.IcosahedronGeometry(1.9, 1));
  const crownMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 })
  );

  const treeTrunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, MAX_TREES);
  const treeCrownAInst = new THREE.InstancedMesh(crownGeo, crownMat, MAX_TREES);
  const treeCrownBInst = new THREE.InstancedMesh(crownGeo, crownMat, MAX_TREES);
  const treeCrownCInst = new THREE.InstancedMesh(crownGeo, crownMat, MAX_TREES);
  treeTrunkInst.castShadow = true;
  treeCrownAInst.castShadow = true;
  treeCrownBInst.castShadow = true;

  // Palm Trees & Conical Pines & Trackside Boulders
  const palmTrunkGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.24, 5.4, 7));
  const palmCrownGeo = trackGeo(new THREE.ConeGeometry(2.1, 1.3, 6));
  const palmTrunkInst = new THREE.InstancedMesh(palmTrunkGeo, trunkMat, MAX_PALMS);
  const palmCrownInst = new THREE.InstancedMesh(palmCrownGeo, crownMat, MAX_PALMS);

  const pineCrownGeo = trackGeo(new THREE.ConeGeometry(1.75, 5.2, 7));
  const pineInst = new THREE.InstancedMesh(pineCrownGeo, crownMat, MAX_PINES);

  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(0.95, 0));
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.92 })
  );
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, MAX_ROCKS);

  const bushGeo = trackGeo(new THREE.DodecahedronGeometry(0.75, 1));
  const bushInst = new THREE.InstancedMesh(bushGeo, crownMat, MAX_BUSHES);

  const grassGeo = trackGeo(new THREE.ConeGeometry(0.16, 0.42, 4));
  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 })
  );
  const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, MAX_GRASS);

  for (const inst of [
    treeTrunkInst,
    treeCrownAInst,
    treeCrownBInst,
    treeCrownCInst,
    palmTrunkInst,
    palmCrownInst,
    pineInst,
    rockInst,
    bushInst,
    grassInst,
  ]) {
    inst.frustumCulled = false;
    scene.add(inst);
  }

  const treePalette = [0x3d6d28, 0x4b7f30, 0x355e22, 0x598b34, 0x2f541e];
  const colorTmp = new THREE.Color();
  for (let i = 0; i < MAX_TREES; i++) {
    colorTmp.setHex(treePalette[i % treePalette.length]);
    treeCrownAInst.setColorAt(i, colorTmp);
    colorTmp.offsetHSL(0.01, 0.02, 0.04);
    treeCrownBInst.setColorAt(i, colorTmp);
    colorTmp.offsetHSL(-0.01, -0.02, -0.04);
    treeCrownCInst.setColorAt(i, colorTmp);
  }
  for (let i = 0; i < MAX_PALMS; i++) {
    colorTmp.setHex(i % 2 === 0 ? 0x4d7c0f : 0x65a30d);
    palmCrownInst.setColorAt(i, colorTmp);
  }
  for (let i = 0; i < MAX_PINES; i++) {
    colorTmp.setHex(i % 2 === 0 ? 0x166534 : 0x14532d);
    pineInst.setColorAt(i, colorTmp);
  }
  for (let i = 0; i < MAX_BUSHES; i++) {
    colorTmp.setHex(treePalette[(i + 2) % treePalette.length]);
    bushInst.setColorAt(i, colorTmp);
  }
  for (let i = 0; i < MAX_GRASS; i++) {
    colorTmp.setHex(i % 2 === 0 ? 0x5c8f32 : 0x467326);
    grassInst.setColorAt(i, colorTmp);
  }
  for (const inst of [
    treeCrownAInst,
    treeCrownBInst,
    treeCrownCInst,
    palmCrownInst,
    pineInst,
    bushInst,
    grassInst,
  ]) {
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  }

  const updateVegetationProfile = (profile: QualityProfile) => {
    const tc = Math.min(profile.treeCount, MAX_TREES);
    treeTrunkInst.count = tc;
    treeCrownAInst.count = tc;
    treeCrownBInst.count = tc;
    treeCrownCInst.count = tc;
    palmTrunkInst.count = Math.min(Math.round(tc * 0.32), MAX_PALMS);
    palmCrownInst.count = palmTrunkInst.count;
    pineInst.count = Math.min(Math.round(tc * 0.32), MAX_PINES);
    rockInst.count = Math.min(Math.round(profile.bushCount * 0.42), MAX_ROCKS);
    bushInst.count = Math.min(profile.bushCount, MAX_BUSHES);
    grassInst.count = Math.min(profile.grassCount, MAX_GRASS);
  };
  updateVegetationProfile(initialProfile);

  const hash01 = (n: number): number => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };

  let lastCorridorBucket = Number.NaN;
  const dummy = new THREE.Object3D();
  const _wPos = new THREE.Vector3();
  const _wQuat = new THREE.Quaternion();
  const _rVec = new THREE.Vector3();

  const isNearAnyStation = (s: number): boolean => {
    for (let i = 0; i < STATIONS.length; i++) {
      if (Math.abs(s - STATIONS[i].trackS) < 110) return true;
    }
    return false;
  };

  const refreshSlidingCorridor = (focusS: number) => {
    const bucket = Math.floor(focusS / 12);
    if (bucket === lastCorridorBucket) return;
    lastCorridorBucket = bucket;

    // 1. Sleepers & Clips (Track 1 dynamically tracks Morena island alignment!)
    const baseSleeperIdx = Math.floor(
      (focusS - SLEEPER_POOL_HALF * SLEEPER_SPACING) / SLEEPER_SPACING
    );
    let sIdx = 0;
    let cIdx = 0;
    for (let i = 0; i < SLEEPER_WINDOW; i++) {
      const s = (baseSleeperIdx + i) * SLEEPER_SPACING;
      const t1x = getTrack1OffsetX(s);
      for (const tx of [t1x, TRACK_2_X]) {
        sampleTrackTransform(s, tx, _wPos, _wQuat);
        _rVec.set(1, 0, 0).applyQuaternion(_wQuat);

        dummy.position.set(_wPos.x, _wPos.y + 0.18, _wPos.z);
        dummy.quaternion.copy(_wQuat);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sleeperInst.setMatrixAt(sIdx++, dummy.matrix);

        dummy.position.set(
          _wPos.x - _rVec.x * TRACK_GAUGE_HALF,
          _wPos.y + 0.245,
          _wPos.z - _rVec.z * TRACK_GAUGE_HALF
        );
        dummy.updateMatrix();
        clipInst.setMatrixAt(cIdx++, dummy.matrix);

        dummy.position.set(
          _wPos.x + _rVec.x * TRACK_GAUGE_HALF,
          _wPos.y + 0.245,
          _wPos.z + _rVec.z * TRACK_GAUGE_HALF
        );
        dummy.updateMatrix();
        clipInst.setMatrixAt(cIdx++, dummy.matrix);
      }
    }
    sleeperInst.instanceMatrix.needsUpdate = true;
    clipInst.instanceMatrix.needsUpdate = true;

    // 1b. Rail Joint Fishplates
    const baseJointIdx = Math.floor(
      (focusS - (JOINT_POOL_COUNT * JOINT_SPACING) / 2) / JOINT_SPACING
    );
    let jIdx = 0;
    for (let i = 0; i < JOINT_POOL_COUNT; i++) {
      const js = (baseJointIdx + i) * JOINT_SPACING;
      const t1x = getTrack1OffsetX(js);
      for (const tx of [t1x, TRACK_2_X]) {
        sampleTrackTransform(js, tx, _wPos, _wQuat);
        _rVec.set(1, 0, 0).applyQuaternion(_wQuat);
        dummy.quaternion.copy(_wQuat);
        dummy.scale.set(1, 1, 1);

        dummy.position.set(
          _wPos.x - _rVec.x * TRACK_GAUGE_HALF,
          _wPos.y + 0.285,
          _wPos.z - _rVec.z * TRACK_GAUGE_HALF
        );
        dummy.updateMatrix();
        fishplateInst.setMatrixAt(jIdx++, dummy.matrix);

        dummy.position.set(
          _wPos.x + _rVec.x * TRACK_GAUGE_HALF,
          _wPos.y + 0.285,
          _wPos.z + _rVec.z * TRACK_GAUGE_HALF
        );
        dummy.updateMatrix();
        fishplateInst.setMatrixAt(jIdx++, dummy.matrix);
      }
    }
    fishplateInst.instanceMatrix.needsUpdate = true;

    // 2. OHE Masts
    const baseMastIdx = Math.floor(
      (focusS - (MAST_POOL_PAIRS * MAST_SPACING) / 2) / MAST_SPACING
    );
    let mIdx = 0;
    for (let i = 0; i < MAST_POOL_PAIRS; i++) {
      const z = (baseMastIdx + i) * MAST_SPACING;
      const skipFob = STATIONS.some((st) => Math.abs(z - (st.trackS - 52)) < 14);
      const inStation = isNearAnyStation(z);
      const t1x = getTrack1OffsetX(z);
      const eastOffset = inStation ? 4.85 : 4.35;
      const westOffset = t1x - (inStation ? 2.1 : 1.85);

      sampleTrackTransform(z, 0, _wPos, _wQuat);
      _rVec.set(1, 0, 0).applyQuaternion(_wQuat);

      for (const side of [-1, 1]) {
        if (skipFob) {
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          mastPostInst.setMatrixAt(mIdx, dummy.matrix);
          mastArmInst.setMatrixAt(mIdx, dummy.matrix);
          mastStayInst.setMatrixAt(mIdx, dummy.matrix);
          insulatorInst.setMatrixAt(mIdx, dummy.matrix);
          mIdx++;
          continue;
        }
        const mx = side === -1 ? westOffset : eastOffset;
        const dirToTrack = -side;
        const trackX = side === -1 ? t1x : TRACK_2_X;
        const reachMid = (mx + trackX) / 2;

        dummy.scale.set(1, 1, 1);
        dummy.quaternion.copy(_wQuat);
        dummy.position.set(
          _wPos.x + _rVec.x * mx,
          _wPos.y + 3.6,
          _wPos.z + _rVec.z * mx
        );
        dummy.updateMatrix();
        mastPostInst.setMatrixAt(mIdx, dummy.matrix);

        dummy.position.set(
          _wPos.x + _rVec.x * reachMid,
          _wPos.y + 5.62,
          _wPos.z + _rVec.z * reachMid
        );
        dummy.updateMatrix();
        mastArmInst.setMatrixAt(mIdx, dummy.matrix);

        dummy.position.set(
          _wPos.x + _rVec.x * reachMid,
          _wPos.y + 6.18,
          _wPos.z + _rVec.z * reachMid
        );
        dummy.rotateZ(dirToTrack * -0.25);
        dummy.updateMatrix();
        mastStayInst.setMatrixAt(mIdx, dummy.matrix);

        dummy.quaternion.copy(_wQuat);
        dummy.rotateZ(Math.PI / 2);
        dummy.position.set(
          _wPos.x + _rVec.x * (mx + dirToTrack * 0.38),
          _wPos.y + 5.62,
          _wPos.z + _rVec.z * (mx + dirToTrack * 0.38)
        );
        dummy.updateMatrix();
        insulatorInst.setMatrixAt(mIdx, dummy.matrix);
        mIdx++;
      }

      for (let k = 0; k < 3; k++) {
        const ds = z + k * 10.6;
        const dTrack = k % 2 === 0 ? getTrack1OffsetX(ds) : TRACK_2_X;
        sampleTrackTransform(ds, dTrack, _wPos, _wQuat);
        dummy.scale.set(1, 1, 1);
        dummy.quaternion.copy(_wQuat);
        dummy.position.set(_wPos.x, _wPos.y + 5.95, _wPos.z);
        dummy.updateMatrix();
        dropperInst.setMatrixAt(i * 3 + k, dummy.matrix);
      }
    }
    for (const inst of [mastPostInst, mastArmInst, mastStayInst, insulatorInst, dropperInst]) {
      inst.instanceMatrix.needsUpdate = true;
    }

    // 3. Broad Trees, Palms, Pines, Boulders, Bushes & Grass (always clear of all 8 station tracks!)
    const treeSpan = 560;
    const baseTreeSlot = Math.floor((focusS - treeSpan / 2) / 2.4);
    for (let i = 0; i < MAX_TREES; i++) {
      const slot = baseTreeSlot + i;
      const s = slot * 2.4 + hash01(slot * 3) * 1.8;
      const side = slot % 2 === 0 ? 1 : -1;
      const nearSt = isNearAnyStation(s);
      const lat = nearSt
        ? side === 1
          ? 27 + hash01(slot * 7) * 70
          : -(62 + hash01(slot * 7) * 65)
        : side * (12 + hash01(slot * 7) * 85);

      const center = getRouteCenterPos(s, _wPos);
      const x = center.x + lat;
      const y = center.y;
      const z = center.z;
      const sc = 0.82 + hash01(slot * 11) * 0.72;
      const h = 3.6 * sc;

      dummy.position.set(x, y + h * 0.48, z);
      dummy.rotation.set(0, hash01(slot * 13) * Math.PI * 2, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      treeTrunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, y + h + 1.0 * sc, z);
      dummy.scale.set(1.15 * sc, 0.92 * sc, 1.15 * sc);
      dummy.updateMatrix();
      treeCrownAInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x + 1.1 * sc, y + h + 0.35 * sc, z - 0.6 * sc);
      dummy.scale.set(0.82 * sc, 0.78 * sc, 0.85 * sc);
      dummy.updateMatrix();
      treeCrownBInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x - 1.0 * sc, y + h + 0.5 * sc, z + 0.7 * sc);
      dummy.scale.set(0.78 * sc, 0.74 * sc, 0.8 * sc);
      dummy.updateMatrix();
      treeCrownCInst.setMatrixAt(i, dummy.matrix);
    }
    for (const inst of [treeTrunkInst, treeCrownAInst, treeCrownBInst, treeCrownCInst]) {
      inst.instanceMatrix.needsUpdate = true;
    }

    const basePalmSlot = Math.floor((focusS - 260) / 6.8);
    for (let i = 0; i < MAX_PALMS; i++) {
      const slot = basePalmSlot + i;
      const s = slot * 6.8;
      const side = slot % 2 === 0 ? 1 : -1;
      const nearSt = isNearAnyStation(s);
      const lat = nearSt
        ? side === 1
          ? 26 + hash01(slot * 51) * 36
          : -(61 + hash01(slot * 51) * 36)
        : side * (13 + hash01(slot * 51) * 44);
      const center = getRouteCenterPos(s, _wPos);
      const sc = 0.85 + hash01(slot * 53) * 0.55;
      dummy.position.set(center.x + lat, center.y + 2.7 * sc, center.z);
      dummy.rotation.set(0.06 * side, hash01(slot * 57) * Math.PI * 2, 0.05 * side);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      palmTrunkInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(center.x + lat, center.y + 5.5 * sc, center.z);
      dummy.scale.set(sc * 1.15, sc, sc * 1.15);
      dummy.updateMatrix();
      palmCrownInst.setMatrixAt(i, dummy.matrix);
    }
    palmTrunkInst.instanceMatrix.needsUpdate = true;
    palmCrownInst.instanceMatrix.needsUpdate = true;

    const basePineSlot = Math.floor((focusS - 260) / 6.8);
    for (let i = 0; i < MAX_PINES; i++) {
      const slot = basePineSlot + i;
      const s = slot * 6.8 + 3.2;
      const side = slot % 2 === 0 ? -1 : 1;
      const nearSt = isNearAnyStation(s);
      const lat = nearSt
        ? side === 1
          ? 28 + hash01(slot * 61) * 42
          : -(62 + hash01(slot * 61) * 42)
        : side * (15 + hash01(slot * 61) * 52);
      const center = getRouteCenterPos(s, _wPos);
      const sc = 0.8 + hash01(slot * 63) * 0.7;
      dummy.position.set(center.x + lat, center.y + 2.8 * sc, center.z);
      dummy.rotation.set(0, hash01(slot * 67) * Math.PI, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      pineInst.setMatrixAt(i, dummy.matrix);
    }
    pineInst.instanceMatrix.needsUpdate = true;

    const baseRockSlot = Math.floor((focusS - 240) / 4.4);
    for (let i = 0; i < MAX_ROCKS; i++) {
      const slot = baseRockSlot + i;
      const s = slot * 4.4;
      const side = slot % 2 === 0 ? 1 : -1;
      const nearSt = isNearAnyStation(s);
      const lat = nearSt
        ? side === 1
          ? 25 + hash01(slot * 71) * 20
          : -(61 + hash01(slot * 71) * 20)
        : side * (5.2 + hash01(slot * 71) * 22);
      const center = getRouteCenterPos(s, _wPos);
      const sc = 0.45 + hash01(slot * 73) * 0.75;
      dummy.position.set(center.x + lat, center.y + 0.25 * sc, center.z);
      dummy.rotation.set(hash01(slot * 77), hash01(slot * 79), 0);
      dummy.scale.set(sc * 1.3, sc * 0.7, sc);
      dummy.updateMatrix();
      rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;

    const baseBushSlot = Math.floor((focusS - 220) / 1.9);
    for (let i = 0; i < MAX_BUSHES; i++) {
      const slot = baseBushSlot + i;
      const s = slot * 1.9;
      const side = slot % 2 === 0 ? 1 : -1;
      const nearSt = isNearAnyStation(s);
      const lat = nearSt
        ? side === 1
          ? 24 + hash01(slot * 17) * 24
          : -(61 + hash01(slot * 17) * 24)
        : side * (5.6 + hash01(slot * 17) * 22);
      const center = getRouteCenterPos(s, _wPos);
      const sc = 0.65 + hash01(slot * 19) * 0.85;
      dummy.position.set(center.x + lat, center.y + 0.42 * sc, center.z);
      dummy.rotation.set(0, hash01(slot * 23) * Math.PI, 0);
      dummy.scale.set(1.2 * sc, 0.75 * sc, 1.1 * sc);
      dummy.updateMatrix();
      bushInst.setMatrixAt(i, dummy.matrix);
    }
    bushInst.instanceMatrix.needsUpdate = true;

    const baseGrassSlot = Math.floor((focusS - 180) / 0.32);
    for (let i = 0; i < MAX_GRASS; i++) {
      const slot = baseGrassSlot + i;
      const s = slot * 0.32;
      const nearSt = isNearAnyStation(s);
      let lat: number;
      if (slot % 3 === 0) {
        lat = (hash01(slot * 29) - 0.5) * 0.9;
      } else {
        const side = slot % 2 === 0 ? 1 : -1;
        lat = nearSt
          ? side === 1
            ? 16 + hash01(slot * 31) * 14
            : -(60 + hash01(slot * 31) * 14)
          : side * (4.6 + hash01(slot * 31) * 14);
      }
      const center = getRouteCenterPos(s, _wPos);
      const sc = 0.7 + hash01(slot * 37) * 0.8;
      dummy.position.set(center.x + lat, center.y + 0.18 * sc, center.z);
      dummy.rotation.set(
        (hash01(slot * 41) - 0.5) * 0.25,
        hash01(slot * 43) * Math.PI,
        (hash01(slot * 47) - 0.5) * 0.25
      );
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      grassInst.setMatrixAt(i, dummy.matrix);
    }
    grassInst.instanceMatrix.needsUpdate = true;
  };

  refreshSlidingCorridor(0);

  const _groundCenterTmp = new THREE.Vector3();
  const conformGroundToRoute = (centerZ: number) => {
    const cols = GROUND_SEG_X + 1;
    const rows = GROUND_SEG_Z + 1;
    for (let r = 0; r < rows; r++) {
      const localZ = groundPosAttr.getZ(r * cols);
      const wz = centerZ + localZ;
      let gy = getRouteCenterPos(wz, _groundCenterTmp).y - 0.08;
      // Dip terrain cleanly beneath Chambal (3530) & Sindh (8860) river bridges!
      if (Math.abs(wz - 3530) < 72 || Math.abs(wz - 8860) < 72) {
        gy -= 4.5;
      }
      for (let c = 0; c < cols; c++) {
        groundPosAttr.setY(r * cols + c, gy);
      }
    }
    groundPosAttr.needsUpdate = true;
  };
  conformGroundToRoute(0);

  // =========================================================================
  // 9. WALKABLE FLOOR HEIGHT QUERY & STATION ELEVATOR CONTROLLER
  // =========================================================================
  const getGroundHeight = (x: number, z: number): number => {
    // Foot Overbridge deck at Agra Central (z = -53.6..-50.4) spanning ALL 8 platforms!
    if (z >= -53.6 && z <= -50.4 && x >= -55.0 && x <= 11.6) {
      return FOB_DECK_Y;
    }
    // Elevator upper landing bridges connecting elevators to FOB
    for (const el of elevatorsRef) {
      if (
        Math.abs(x - el.cx) <= el.shaftW * 0.5 &&
        z >= -50.6 &&
        z <= el.cz - el.shaftD * 0.5 + 0.2
      ) {
        return FOB_DECK_Y;
      }
    }

    // Agra Central Ramps to ALL 8 platforms
    const agraSpans = getStationPlatformSpans(0);
    if (z <= -31.5 && z >= -50.5) {
      for (const sp of agraSpans) {
        if (Math.abs(x - sp.rampX) <= 1.3) {
          const t = (-31.5 - z) / 19.0;
          return PLATFORM_Y + THREE.MathUtils.clamp(t, 0, 1) * (FOB_DECK_Y - PLATFORM_Y);
        }
      }
    }

    // Agra Central Platforms 1..8
    for (const sp of agraSpans) {
      if (x >= sp.xMin && x <= sp.xMax) {
        if (z >= -85 && z <= 85) return PLATFORM_Y;
        if (z > 85 && z <= 93) return PLATFORM_Y * (1 - (z - 85) / 8);
        if (z < -85 && z >= -93) return PLATFORM_Y * (1 - (-85 - z) / 8);
      }
    }

    // Stations 2–5 Multi-Platforms, FOBs & Walkable Stairs
    for (let i = 1; i < STATIONS.length; i++) {
      const st = STATIONS[i];
      const dz = z - st.trackS;
      const spans = getStationPlatformSpans(i);
      const westEdge = spans[spans.length - 1].xMin;
      const eastEdge = spans[0].xMax;

      if (dz >= -53.5 && dz <= -50.5 && x >= westEdge && x <= eastEdge) {
        return FOB_DECK_Y;
      }
      if (dz <= -31.5 && dz >= -50.5) {
        for (const sp of spans) {
          if (Math.abs(x - sp.rampX) <= 1.25) {
            const t = (-31.5 - dz) / 19.0;
            return PLATFORM_Y + THREE.MathUtils.clamp(t, 0, 1) * (FOB_DECK_Y - PLATFORM_Y);
          }
        }
      }
      if (Math.abs(dz) <= 82.5) {
        for (const sp of spans) {
          if (x >= sp.xMin && x <= sp.xMax) return PLATFORM_Y;
        }
      }
    }

    return 0.0;
  };

  const updateElevators = (delta: number) => {
    const dt = Math.min(delta, 0.08);
    for (const el of elevatorsRef) {
      const targetY = el.targetFloor === 'top' ? FOB_DECK_Y : PLATFORM_Y;
      const dist = targetY - el.carY;
      if (Math.abs(dist) > 0.02) {
        // Close doors smoothly before/while moving
        el.doorOpenFrac = Math.max(0, el.doorOpenFrac - dt * 3.0);
        if (el.doorOpenFrac <= 0.05) {
          el.moving = true;
          const step = Math.sign(dist) * Math.min(Math.abs(dist), 2.1 * dt);
          el.carY += step;
        }
      } else {
        el.carY = targetY;
        el.moving = false;
        el.doorOpenFrac = Math.min(1, el.doorOpenFrac + dt * 2.5);
      }

      el.carGroup.position.y = el.carY;
      el.indicatorMat.color.setHex(el.moving ? 0xf59e0b : 0x22c55e);

      const lowerOpen = !el.moving && el.targetFloor === 'bottom' ? el.doorOpenFrac : 0;
      const upperOpen = !el.moving && el.targetFloor === 'top' ? el.doorOpenFrac : 0;
      el.lowerDoorL.position.x = -0.44 - lowerOpen * 0.72;
      el.lowerDoorR.position.x = 0.44 + lowerOpen * 0.72;
      el.upperDoorL.position.x = -0.44 - upperOpen * 0.72;
      el.upperDoorR.position.x = 0.44 + upperOpen * 0.72;
    }
  };

  const findNearestElevator = (playerPos: THREE.Vector3) => {
    for (const el of elevatorsRef) {
      const dx = Math.abs(playerPos.x - el.cx);
      const dz = Math.abs(playerPos.z - el.cz);
      if (dx <= 2.3 && dz <= 3.1) {
        return el;
      }
    }
    return null;
  };

  const getElevatorPrompt = (
    playerPos: THREE.Vector3,
    ridingElevatorId: string | null
  ): ElevatorPromptInfo | null => {
    if (ridingElevatorId) {
      const el = elevatorsRef.find((e) => e.id === ridingElevatorId);
      if (!el) return null;
      return {
        elevatorId: el.id,
        label: el.moving
          ? 'Elevator Moving...'
          : el.targetFloor === 'top'
          ? 'Ride Down to Platform'
          : 'Ride Up to Foot Overbridge',
        floorLabel:
          el.carY > (PLATFORM_Y + FOB_DECK_Y) / 2 ? 'FOB Level' : 'Platform Level',
        isMoving: el.moving,
      };
    }
    const el = findNearestElevator(playerPos);
    if (!el) return null;
    const playerOnTop = playerPos.y > (PLATFORM_Y + FOB_DECK_Y) / 2;
    const carAtSameFloor =
      !el.moving &&
      ((playerOnTop && el.targetFloor === 'top') ||
        (!playerOnTop && el.targetFloor === 'bottom'));
    return {
      elevatorId: el.id,
      label: el.moving
        ? `${el.label} Moving...`
        : carAtSameFloor
        ? playerOnTop
          ? 'Take Lift Down to Platform'
          : 'Take Lift Up to Overbridge'
        : `Call ${el.label}`,
      floorLabel: playerOnTop ? 'FOB Level' : 'Platform Level',
      isMoving: el.moving,
    };
  };

  const triggerElevator = (
    playerPos: THREE.Vector3,
    ridingElevatorId: string | null
  ): {
    action: 'none' | 'called' | 'board_ride' | 'step_out';
    elevatorId: string | null;
    lockX?: number;
    lockZ?: number;
  } => {
    if (ridingElevatorId) {
      const el = elevatorsRef.find((e) => e.id === ridingElevatorId);
      if (!el || el.moving) return { action: 'none', elevatorId: ridingElevatorId };
      el.targetFloor = el.targetFloor === 'bottom' ? 'top' : 'bottom';
      el.moving = true;
      return { action: 'board_ride', elevatorId: el.id, lockX: el.cx, lockZ: el.cz };
    }

    const el = findNearestElevator(playerPos);
    if (!el || el.moving) return { action: 'none', elevatorId: null };
    const playerOnTop = playerPos.y > (PLATFORM_Y + FOB_DECK_Y) / 2;
    const neededFloor: 'bottom' | 'top' = playerOnTop ? 'top' : 'bottom';

    if (el.targetFloor !== neededFloor) {
      el.targetFloor = neededFloor;
      el.moving = true;
      return { action: 'called', elevatorId: el.id };
    }

    // Car is right at player's floor -> step inside and send to opposite floor!
    el.targetFloor = neededFloor === 'bottom' ? 'top' : 'bottom';
    el.moving = true;
    return {
      action: 'board_ride',
      elevatorId: el.id,
      lockX: el.cx,
      lockZ: el.cz,
    };
  };

  const getElevatorCarY = (elevatorId: string): number => {
    const el = elevatorsRef.find((e) => e.id === elevatorId);
    return el ? el.carY : PLATFORM_Y;
  };

  const isElevatorDoorOpenForPlayer = (
    elevatorId: string,
    playerY: number
  ): boolean => {
    const el = elevatorsRef.find((e) => e.id === elevatorId);
    if (!el || el.moving) return false;
    const playerTop = playerY > (PLATFORM_Y + FOB_DECK_Y) / 2;
    return (
      el.doorOpenFrac > 0.7 &&
      ((playerTop && el.targetFloor === 'top') ||
        (!playerTop && el.targetFloor === 'bottom'))
    );
  };

  const _vehPos = new THREE.Vector3();
  const _vehQuat = new THREE.Quaternion();
  const updateCrossingsAndTraffic = (
    delta: number,
    crossings: LevelCrossingRuntime[],
    elapsed: number
  ) => {
    const dt = Math.min(delta, 0.08);
    textures.waterRipple.offset.x = (elapsed * 0.05) % 1;
    textures.waterRipple.offset.y = (elapsed * 0.03) % 1;

    // 1. Animate Phatak Boom Barriers & Flashing Red Lamps
    const flashA = Math.sin(elapsed * 9.0) > 0;
    for (let i = 0; i < crossingVisuals.length; i++) {
      const cv = crossingVisuals[i];
      const rt = crossings[i];
      if (!rt) continue;

      const boomAngle = (1 - rt.barrierFrac) * 1.32;
      for (const b of cv.booms) {
        b.pivot.rotation.z = b.sideSign * boomAngle;
      }
      for (const m of cv.lampMatsA) {
        m.color.setHex(rt.lightsActive && flashA ? 0xff2222 : 0x331111);
      }
      for (const m of cv.lampMatsB) {
        m.color.setHex(rt.lightsActive && !flashA ? 0xff2222 : 0x331111);
      }
    }

    // 2. Update Road Traffic AI (queues behind stop bars when gate closed/warning!)
    for (let i = 0; i < roadVehicles.length; i++) {
      const rv = roadVehicles[i];
      if (rv.mode === 'crossing') {
        const lc = crossings[rv.crossingIdx];
        const gateLocked = lc && (lc.lightsActive || lc.barrierFrac > 0.03);
        let targetSpeed = rv.maxSpeed;

        // Check stop line ahead of vehicle before crossing tracks (x in [-8.2 .. +8.2])
        if (gateLocked) {
          const stopPos = rv.dir > 0 ? -9.5 : 9.5;
          const distToStop = (stopPos - rv.posParam) * rv.dir;
          if (distToStop >= -0.4 && distToStop < 16) {
            targetSpeed = Math.min(targetSpeed, distToStop < 1.2 ? 0 : distToStop * 0.65);
          }
        }

        // Check leading vehicle on same crossing lane
        for (let j = 0; j < roadVehicles.length; j++) {
          if (i === j) continue;
          const other = roadVehicles[j];
          if (
            other.mode !== 'crossing' ||
            other.crossingIdx !== rv.crossingIdx ||
            other.dir !== rv.dir
          ) {
            continue;
          }
          const gap = (other.posParam - rv.posParam) * rv.dir;
          if (gap > 0 && gap < 11) {
            targetSpeed = Math.min(targetSpeed, gap < 6.8 ? 0 : (gap - 6.5) * 1.4);
          }
        }

        const accel = targetSpeed > rv.speed ? 5.0 : 9.5;
        if (rv.speed < targetSpeed) {
          rv.speed = Math.min(targetSpeed, rv.speed + accel * dt);
        } else {
          rv.speed = Math.max(targetSpeed, rv.speed - accel * dt);
        }

        rv.posParam += rv.dir * rv.speed * dt;
        if (rv.posParam > 56) rv.posParam = -56;
        if (rv.posParam < -56) rv.posParam = 56;

        sampleTrackTransform(lc.s + rv.laneZ, rv.posParam, _vehPos, _vehQuat);
        rv.group.position.set(_vehPos.x, _vehPos.y + 0.14, _vehPos.z);
        rv.group.quaternion.copy(_vehQuat);
        rv.group.rotateY(rv.dir > 0 ? 0 : Math.PI);
      } else {
        // Highway parallel traffic
        rv.posParam += rv.dir * rv.speed * dt;
        if (rv.posParam > 6840) rv.posParam = 2460;
        if (rv.posParam < 2460) rv.posParam = 6840;
        sampleTrackTransform(rv.posParam, rv.highwayLat, _vehPos, _vehQuat);
        rv.group.position.set(_vehPos.x, _vehPos.y + 0.14, _vehPos.z);
        rv.group.quaternion.copy(_vehQuat);
        rv.group.rotateY(rv.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
      }
    }
  };

  return {
    colliders,
    getGroundHeight,
    sunLight,
    skyMesh,
    cloudGroup,
    updateVegetationProfile,
    updateSignals,
    updateElevators,
    updateCrossingsAndTraffic,
    getElevatorPrompt,
    triggerElevator,
    getElevatorCarY,
    isElevatorDoorOpenForPlayer,
    update: (elapsed: number, focusPos: THREE.Vector3) => {
      skyMesh.position.copy(focusPos);
      cloudGroup.position.set(focusPos.x, 0, focusPos.z);
      cloudGroup.rotation.y = elapsed * 0.002;

      // Ground stays strictly at route grade Y - 0.08 (NEVER focusPos.y!)
      groundMesh.position.set(focusPos.x, 0, focusPos.z);
      conformGroundToRoute(focusPos.z);

      sunLight.position.copy(focusPos).add(sunOffset);
      sunLight.target.position.copy(focusPos);

      refreshSlidingCorridor(focusPos.z);
    },
    dispose: () => {
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}
