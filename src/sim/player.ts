import * as THREE from 'three';
import { getRouteCenterPos, getTrack1OffsetX, STATIONS } from './route';
import { COACH_CONFIG, CONSIST_TOTAL_LENGTH_M, TRACK_2_X } from './train';
import { CameraViewMode, ColliderBox } from './types';

export interface PlayerInputState {
  moveX: number;
  moveY: number;
}

export interface ElevatorPlayerBridge {
  getElevatorCarY: (elevatorId: string) => number;
  isElevatorDoorOpenForPlayer: (elevatorId: string, playerY: number) => boolean;
}

export interface PlayerControllerHandles {
  camera: THREE.PerspectiveCamera;
  input: PlayerInputState;
  addLookDelta: (dx: number, dy: number, inCabin: boolean) => void;
  addInspectOrbit: (dx: number, dy: number) => void;
  addInspectZoom: (deltaDist: number) => void;
  adjustCameraZoom: (mode: CameraViewMode, delta: number) => void;
  getCabinFov: () => number;
  resetInspectCamera: () => void;
  setSensitivity: (s: number) => void;
  resetToPlatformSpawn: () => void;
  placeOutsideCab: (worldPos: THREE.Vector3) => void;
  resetCabinLook: () => void;
  enterCoach: (coachIndex: number, side: 'left' | 'right', doorZLocal: number) => void;
  exitCoach: (worldPos: THREE.Vector3, side: 'left' | 'right') => void;
  getActiveCoachIndex: () => number | null;
  getNearCoachExitDoor: (
    leftDoorsOpen: boolean,
    rightDoorsOpen: boolean
  ) => { side: 'left' | 'right'; doorZLocal: number } | null;
  lockToElevator: (elevatorId: string, lockX: number, lockZ: number) => void;
  unlockFromElevator: () => void;
  getRidingElevatorId: () => string | null;
  updateWalking: (delta: number, elevatorBridge?: ElevatorPlayerBridge) => boolean;
  updateCoachWalking: (
    delta: number,
    getCoachTransform: (
      coachIndex: number,
      posOut: THREE.Vector3,
      quatOut: THREE.Quaternion
    ) => void
  ) => boolean;
  updateInspectCamera: (delta: number, anchorWorldPos: THREE.Vector3) => void;
  updateExteriorCamera: (
    mode: 'front' | 'rear' | 'side',
    delta: number,
    getExteriorViewTransform: (
      mode: 'front' | 'rear' | 'side',
      zoomDist: number,
      posOut: THREE.Vector3,
      lookOut: THREE.Vector3
    ) => void
  ) => void;
  updateCabinCamera: (cabWorldPos: THREE.Vector3, cabWorldQuat: THREE.Quaternion) => void;
  getPosition: () => THREE.Vector3;
  dispose: () => void;
}

const EYE_HEIGHT = 1.68;
const COACH_EYE_HEIGHT = 1.62;
const PLAYER_RADIUS = 0.42;
const WALK_SPEED = 3.8;
const RUN_SPEED = 6.0;
const COACH_WALK_SPEED = 2.6;

const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _moveDir = new THREE.Vector3();
const _localLookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _localLookQuat = new THREE.Quaternion();
const _routeCenter = new THREE.Vector3();
const _coachWorldPos = new THREE.Vector3();
const _coachWorldQuat = new THREE.Quaternion();
const _coachEyeLocal = new THREE.Vector3();
const _extTargetPos = new THREE.Vector3();
const _extTargetLook = new THREE.Vector3();
const _extCurPos = new THREE.Vector3();
const _extCurLook = new THREE.Vector3();

export function createPlayerController(
  camera: THREE.PerspectiveCamera,
  colliders: ColliderBox[],
  getGroundHeight: (x: number, z: number) => number,
  getTrainHeadS: () => number,
  onFootstep?: () => void
): PlayerControllerHandles {
  const input: PlayerInputState = { moveX: 0, moveY: 0 };

  const position = new THREE.Vector3(7.8, 0.9, -11.5);
  let yaw = 2.75; // Facing toward the locomotive cab on Track 2
  let pitch = -0.02;
  let cabYawOffset = 0; // 0 = centered straight ahead through panoramic windshield
  let cabPitch = -0.15; // Natural seated gaze framing horizon + wraparound console
  let sensitivity = 0.0042;
  let bobPhase = 0;
  let stepTimer = 0;
  let currentGroundY = 0.9;

  let velX = 0;
  let velZ = 0;

  // Coach Interior Exploration State
  let activeCoachIndex: number | null = null;
  const coachLocalPos = new THREE.Vector3(0, COACH_CONFIG.floorY, 0);
  let coachYaw = 0;
  let coachPitch = -0.04;
  let coachVelX = 0;
  let coachVelZ = 0;

  // Elevator Riding State
  let ridingElevatorId: string | null = null;
  let elevatorLockX = 0;
  let elevatorLockZ = 0;
  let elevatorHasStartedMoving = false;

  // Exterior Train Inspection Orbit & Zoom State
  let inspectTargetYaw = 0.72;
  let inspectTargetPitch = 0.22;
  let inspectTargetDist = 15.5;
  let inspectCurYaw = 0.72;
  let inspectCurPitch = 0.22;
  let inspectCurDist = 15.5;
  let cabinFov = 64;
  let exteriorZoomDist = 15.5;
  let exteriorModeLast: string | null = null;

  const keys = new Set<string>();
  const onKeyDown = (e: KeyboardEvent) => {
    keys.add(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const resetToPlatformSpawn = () => {
    activeCoachIndex = null;
    ridingElevatorId = null;
    elevatorHasStartedMoving = false;
    position.set(7.8, getGroundHeight(7.8, -11.5), -11.5);
    currentGroundY = position.y;
    yaw = 2.75;
    pitch = -0.02;
    velX = 0;
    velZ = 0;
    camera.position.set(position.x, position.y + EYE_HEIGHT, position.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    camera.rotation.z = 0;
  };
  resetToPlatformSpawn();

  const placeOutsideCab = (worldPos: THREE.Vector3) => {
    const safeX =
      worldPos.x >= TRACK_2_X ? Math.max(4.9, worldPos.x) : Math.min(-4.9, worldPos.x);
    const groundY = getGroundHeight(safeX, worldPos.z);
    position.set(safeX, groundY, worldPos.z);
    currentGroundY = groundY;
    yaw = safeX > TRACK_2_X ? Math.PI / 2 : -Math.PI / 2;
    pitch = -0.02;
    velX = 0;
    velZ = 0;
  };

  const resetCabinLook = () => {
    cabYawOffset = 0;
    cabPitch = -0.15;
    cabinFov = 64;
    if (Math.abs(camera.fov - cabinFov) > 0.05) {
      camera.fov = cabinFov;
      camera.updateProjectionMatrix();
    }
  };

  const enterCoach = (
    coachIndex: number,
    side: 'left' | 'right',
    doorZLocal: number
  ) => {
    activeCoachIndex = coachIndex;
    ridingElevatorId = null;
    coachLocalPos.set(side === 'left' ? 0.92 : -0.92, COACH_CONFIG.floorY, doorZLocal);
    coachYaw = side === 'left' ? Math.PI / 2 : -Math.PI / 2;
    coachPitch = -0.04;
    coachVelX = 0;
    coachVelZ = 0;
    bobPhase = 0;
    stepTimer = 0.25;
  };

  const exitCoach = (worldPos: THREE.Vector3, side: 'left' | 'right') => {
    activeCoachIndex = null;
    const safeX =
      side === 'left' ? Math.max(4.85, worldPos.x) : Math.min(-4.85, worldPos.x);
    const groundY = getGroundHeight(safeX, worldPos.z);
    position.set(safeX, groundY, worldPos.z);
    currentGroundY = groundY;
    yaw = side === 'left' ? -Math.PI / 2 : Math.PI / 2;
    pitch = -0.02;
    velX = 0;
    velZ = 0;
  };

  const getNearCoachExitDoor = (
    leftDoorsOpen: boolean,
    rightDoorsOpen: boolean
  ): { side: 'left' | 'right'; doorZLocal: number } | null => {
    if (activeCoachIndex === null) return null;
    for (const dz of COACH_CONFIG.doorZs) {
      if (Math.abs(coachLocalPos.z - dz) <= 1.35) {
        if (leftDoorsOpen && coachLocalPos.x >= 0.45) {
          return { side: 'left', doorZLocal: dz };
        }
        if (rightDoorsOpen && coachLocalPos.x <= -0.45) {
          return { side: 'right', doorZLocal: dz };
        }
      }
    }
    return null;
  };

  const lockToElevator = (elevatorId: string, lockX: number, lockZ: number) => {
    ridingElevatorId = elevatorId;
    elevatorLockX = lockX;
    elevatorLockZ = lockZ;
    elevatorHasStartedMoving = false;
    velX = 0;
    velZ = 0;
  };

  const unlockFromElevator = () => {
    ridingElevatorId = null;
    elevatorHasStartedMoving = false;
  };

  const resetInspectCamera = () => {
    inspectTargetYaw = 0.72;
    inspectTargetPitch = 0.22;
    inspectTargetDist = 15.5;
  };

  const addLookDelta = (dx: number, dy: number, inCabin: boolean) => {
    if (inCabin) {
      cabYawOffset = THREE.MathUtils.clamp(
        cabYawOffset - dx * sensitivity,
        -Math.PI * 0.48,
        Math.PI * 0.48
      );
      cabPitch = THREE.MathUtils.clamp(
        cabPitch - dy * sensitivity,
        -Math.PI * 0.36,
        Math.PI * 0.24
      );
    } else if (activeCoachIndex !== null) {
      coachYaw -= dx * sensitivity;
      coachPitch = THREE.MathUtils.clamp(
        coachPitch - dy * sensitivity,
        -Math.PI * 0.4,
        Math.PI * 0.36
      );
    } else {
      yaw -= dx * sensitivity;
      pitch = THREE.MathUtils.clamp(
        pitch - dy * sensitivity,
        -Math.PI * 0.42,
        Math.PI * 0.42
      );
    }
  };

  const addInspectOrbit = (dx: number, dy: number) => {
    inspectTargetYaw -= dx * sensitivity * 1.15;
    inspectTargetPitch = THREE.MathUtils.clamp(
      inspectTargetPitch + dy * sensitivity * 0.9,
      0.06,
      0.86
    );
  };

  const addInspectZoom = (deltaDist: number) => {
    inspectTargetDist = THREE.MathUtils.clamp(
      inspectTargetDist + deltaDist,
      6.5,
      32.0
    );
  };

  const adjustCameraZoom = (mode: CameraViewMode, delta: number) => {
    if (mode === 'cabin') {
      cabinFov = THREE.MathUtils.clamp(cabinFov + delta * 1.4, 42, 72);
      camera.fov = cabinFov;
      camera.updateProjectionMatrix();
    } else if (mode === 'inspect') {
      addInspectZoom(delta);
    } else if (mode === 'front' || mode === 'rear' || mode === 'side') {
      exteriorZoomDist = THREE.MathUtils.clamp(exteriorZoomDist + delta, 6.5, 34.0);
    }
  };

  const isInsideAnyStationCorridor = (z: number): boolean => {
    for (let i = 0; i < STATIONS.length; i++) {
      if (Math.abs(z - STATIONS[i].trackS) < 92) return true;
    }
    return false;
  };

  const isWalkable = (nx: number, nz: number, curY: number): boolean => {
    if (nx < -60 || nx > 34 || nz < -130 || nz > 10600) return false;

    const targetGround = getGroundHeight(nx, nz);

    // Prevent stepping off elevated Foot Overbridge or platform edges laterally
    if (Math.abs(targetGround - curY) > 0.85) {
      return false;
    }

    // Prevent walking onto active main tracks inside stations (preserves Morena island PF 2/3)
    if (curY < 1.5 && isInsideAnyStationCorridor(nz)) {
      const t1x = getTrack1OffsetX(nz);
      if (Math.abs(nx - t1x) < 1.65 || Math.abs(nx - TRACK_2_X) < 1.65) {
        return false;
      }
    }

    // Dynamic Train Consist Collision (prevents walking into loco or any coach!)
    if (curY < 4.5) {
      const headS = getTrainHeadS();
      if (nz >= headS - CONSIST_TOTAL_LENGTH_M - 0.8 && nz <= headS + 1.4) {
        getRouteCenterPos(nz, _routeCenter);
        if (Math.abs(nx - (_routeCenter.x + TRACK_2_X)) < 1.98) {
          return false;
        }
      }
    }

    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (c.maxY !== undefined && curY > c.maxY) continue;
      if (c.minY !== undefined && curY + EYE_HEIGHT < c.minY) continue;

      if (
        nx + PLAYER_RADIUS > c.minX &&
        nx - PLAYER_RADIUS < c.maxX &&
        nz + PLAYER_RADIUS > c.minZ &&
        nz - PLAYER_RADIUS < c.maxZ
      ) {
        return false;
      }
    }
    return true;
  };

  const isCoachLocalWalkable = (nx: number, nz: number): boolean => {
    if (nx < -1.16 || nx > 1.16 || nz < -9.85 || nz > 9.85) return false;
    // Main saloon seats on both sides leave generous center aisle x in [-0.34, 0.34]
    if (nz >= -7.58 && nz <= 7.58 && Math.abs(nx) > 0.34) {
      return false;
    }
    // End lavatory / saloon partitions at z = ±8.25 leave center aisle doorway
    if (Math.abs(Math.abs(nz) - 8.25) < 0.24 && Math.abs(nx) > 0.26) {
      return false;
    }
    return true;
  };

  const collectPlanarInput = (): { ix: number; iy: number } => {
    let ix = input.moveX;
    let iy = input.moveY;

    if (keys.has('KeyW') || keys.has('ArrowUp')) iy += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) iy -= 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;

    const mag = Math.hypot(ix, iy);
    if (mag > 1) {
      ix /= mag;
      iy /= mag;
    }
    return { ix, iy };
  };

  const updateWalking = (
    delta: number,
    elevatorBridge?: ElevatorPlayerBridge
  ): boolean => {
    const dt = Math.min(delta, 0.08);

    if (ridingElevatorId && elevatorBridge) {
      position.x = THREE.MathUtils.damp(position.x, elevatorLockX, 10, dt);
      position.z = THREE.MathUtils.damp(position.z, elevatorLockZ, 10, dt);
      currentGroundY = elevatorBridge.getElevatorCarY(ridingElevatorId);
      position.y = currentGroundY;

      const doorOpen = elevatorBridge.isElevatorDoorOpenForPlayer(
        ridingElevatorId,
        currentGroundY
      );
      if (!doorOpen) {
        elevatorHasStartedMoving = true;
      } else if (elevatorHasStartedMoving) {
        // Arrived at destination floor & door opened: place right onto exit threshold
        const onTop = currentGroundY > 3.7;
        position.z = onTop ? elevatorLockZ - 1.55 : elevatorLockZ + 1.55;
        currentGroundY = getGroundHeight(position.x, position.z);
        position.y = currentGroundY;
        ridingElevatorId = null;
        elevatorHasStartedMoving = false;
      }

      camera.position.set(position.x, currentGroundY + EYE_HEIGHT, position.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch;
      camera.rotation.z = 0;
      return false;
    }

    const { ix, iy } = collectPlanarInput();
    const speed =
      keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN_SPEED : WALK_SPEED;

    _forward.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw)).normalize();

    _moveDir.set(0, 0, 0);
    _moveDir.addScaledVector(_forward, iy);
    _moveDir.addScaledVector(_right, ix);

    const targetVX = _moveDir.x * speed;
    const targetVZ = _moveDir.z * speed;

    velX = THREE.MathUtils.damp(velX, targetVX, 11, dt);
    velZ = THREE.MathUtils.damp(velZ, targetVZ, 11, dt);

    const stepX = velX * dt;
    const stepZ = velZ * dt;

    if (
      Math.abs(stepX) > 1e-5 &&
      isWalkable(position.x + stepX, position.z, currentGroundY)
    ) {
      position.x += stepX;
    } else if (Math.abs(stepX) > 1e-5) {
      velX = 0;
    }

    if (
      Math.abs(stepZ) > 1e-5 &&
      isWalkable(position.x, position.z + stepZ, currentGroundY)
    ) {
      position.z += stepZ;
    } else if (Math.abs(stepZ) > 1e-5) {
      velZ = 0;
    }

    const targetGroundY = getGroundHeight(position.x, position.z);
    currentGroundY = THREE.MathUtils.damp(currentGroundY, targetGroundY, 14, dt);
    position.y = currentGroundY;

    const planarSpeed = Math.hypot(velX, velZ);
    let bobOffset = 0;
    const isMoving = planarSpeed > 0.35;
    if (isMoving) {
      bobPhase += dt * (planarSpeed * 2.5);
      bobOffset = Math.sin(bobPhase) * 0.03 * Math.min(planarSpeed / WALK_SPEED, 1);
      stepTimer += dt * (planarSpeed / WALK_SPEED);
      if (stepTimer >= 0.46) {
        stepTimer = 0;
        onFootstep?.();
      }
    } else {
      bobPhase = 0;
      stepTimer = 0.35;
    }

    camera.position.set(position.x, currentGroundY + EYE_HEIGHT + bobOffset, position.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch;
    camera.rotation.z = 0;

    return isMoving;
  };

  const updateCoachWalking = (
    delta: number,
    getCoachTransform: (
      coachIndex: number,
      posOut: THREE.Vector3,
      quatOut: THREE.Quaternion
    ) => void
  ): boolean => {
    if (activeCoachIndex === null) return false;
    const dt = Math.min(delta, 0.08);
    const { ix, iy } = collectPlanarInput();

    _forward.set(-Math.sin(coachYaw), 0, -Math.cos(coachYaw)).normalize();
    _right.set(Math.cos(coachYaw), 0, -Math.sin(coachYaw)).normalize();

    _moveDir.set(0, 0, 0);
    _moveDir.addScaledVector(_forward, iy);
    _moveDir.addScaledVector(_right, ix);

    coachVelX = THREE.MathUtils.damp(coachVelX, _moveDir.x * COACH_WALK_SPEED, 12, dt);
    coachVelZ = THREE.MathUtils.damp(coachVelZ, _moveDir.z * COACH_WALK_SPEED, 12, dt);

    const stepX = coachVelX * dt;
    const stepZ = coachVelZ * dt;

    if (
      Math.abs(stepX) > 1e-5 &&
      isCoachLocalWalkable(coachLocalPos.x + stepX, coachLocalPos.z)
    ) {
      coachLocalPos.x += stepX;
    } else if (Math.abs(stepX) > 1e-5) {
      coachVelX = 0;
    }

    if (
      Math.abs(stepZ) > 1e-5 &&
      isCoachLocalWalkable(coachLocalPos.x, coachLocalPos.z + stepZ)
    ) {
      coachLocalPos.z += stepZ;
    } else if (Math.abs(stepZ) > 1e-5) {
      coachVelZ = 0;
    }

    const planarSpeed = Math.hypot(coachVelX, coachVelZ);
    let bobOffset = 0;
    const isMoving = planarSpeed > 0.25;
    if (isMoving) {
      bobPhase += dt * (planarSpeed * 2.8);
      bobOffset = Math.sin(bobPhase) * 0.02 * Math.min(planarSpeed / COACH_WALK_SPEED, 1);
      stepTimer += dt * (planarSpeed / COACH_WALK_SPEED);
      if (stepTimer >= 0.44) {
        stepTimer = 0;
        onFootstep?.();
      }
    } else {
      bobPhase = 0;
      stepTimer = 0.35;
    }

    getCoachTransform(activeCoachIndex, _coachWorldPos, _coachWorldQuat);
    _coachEyeLocal
      .set(coachLocalPos.x, COACH_CONFIG.floorY + COACH_EYE_HEIGHT + bobOffset, coachLocalPos.z)
      .applyQuaternion(_coachWorldQuat)
      .add(_coachWorldPos);
    camera.position.copy(_coachEyeLocal);

    _localLookEuler.set(coachPitch, coachYaw, 0, 'YXZ');
    _localLookQuat.setFromEuler(_localLookEuler);
    camera.quaternion.copy(_coachWorldQuat).multiply(_localLookQuat);

    // Keep player world position synced for audio distance / location display
    position.copy(_coachWorldPos);
    return isMoving;
  };

  const updateInspectCamera = (delta: number, anchorWorldPos: THREE.Vector3) => {
    const dt = Math.min(delta, 0.08);
    inspectCurYaw = THREE.MathUtils.damp(inspectCurYaw, inspectTargetYaw, 10, dt);
    inspectCurPitch = THREE.MathUtils.damp(inspectCurPitch, inspectTargetPitch, 10, dt);
    inspectCurDist = THREE.MathUtils.damp(inspectCurDist, inspectTargetDist, 10, dt);

    const cosP = Math.cos(inspectCurPitch);
    const camX = anchorWorldPos.x + Math.sin(inspectCurYaw) * cosP * inspectCurDist;
    const camY = Math.max(
      anchorWorldPos.y - 1.2,
      anchorWorldPos.y + Math.sin(inspectCurPitch) * inspectCurDist
    );
    const camZ = anchorWorldPos.z + Math.cos(inspectCurYaw) * cosP * inspectCurDist;

    camera.position.set(camX, camY, camZ);
    camera.lookAt(anchorWorldPos);
  };

  const updateExteriorCamera = (
    mode: 'front' | 'rear' | 'side',
    delta: number,
    getExteriorViewTransform: (
      mode: 'front' | 'rear' | 'side',
      zoomDist: number,
      posOut: THREE.Vector3,
      lookOut: THREE.Vector3
    ) => void
  ) => {
    const dt = Math.min(delta, 0.08);
    getExteriorViewTransform(mode, exteriorZoomDist, _extTargetPos, _extTargetLook);
    if (exteriorModeLast !== mode || _extCurPos.distanceTo(_extTargetPos) > 65) {
      _extCurPos.copy(_extTargetPos);
      _extCurLook.copy(_extTargetLook);
      exteriorModeLast = mode;
    } else {
      const k = 1 - Math.exp(-10 * dt);
      _extCurPos.lerp(_extTargetPos, k);
      _extCurLook.lerp(_extTargetLook, k);
    }
    camera.position.copy(_extCurPos);
    camera.lookAt(_extCurLook);
  };

  const updateCabinCamera = (
    cabWorldPos: THREE.Vector3,
    cabWorldQuat: THREE.Quaternion
  ) => {
    camera.position.copy(cabWorldPos);
    // Cab faces local +Z; Three.js camera looks down local -Z, so add Math.PI to yaw
    _localLookEuler.set(cabPitch, Math.PI + cabYawOffset, 0, 'YXZ');
    _localLookQuat.setFromEuler(_localLookEuler);
    camera.quaternion.copy(cabWorldQuat).multiply(_localLookQuat);
  };

  return {
    camera,
    input,
    addLookDelta,
    addInspectOrbit,
    addInspectZoom,
    adjustCameraZoom,
    getCabinFov: () => cabinFov,
    resetInspectCamera,
    setSensitivity: (s: number) => {
      sensitivity = s;
    },
    resetToPlatformSpawn,
    placeOutsideCab,
    resetCabinLook,
    enterCoach,
    exitCoach,
    getActiveCoachIndex: () => activeCoachIndex,
    getNearCoachExitDoor,
    lockToElevator,
    unlockFromElevator,
    getRidingElevatorId: () => ridingElevatorId,
    updateWalking,
    updateCoachWalking,
    updateInspectCamera,
    updateExteriorCamera,
    updateCabinCamera,
    getPosition: () => position,
    dispose: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    },
  };
}
