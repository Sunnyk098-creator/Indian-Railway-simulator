import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { AiTrafficManager } from './aiTrains';
import { AudioChannelId, RailwayAudioEngine } from './audio';
import { CabinStateSnapshot, LAYER_INTERACT, LAYER_OCCLUDE } from './cabin';
import { PassengerSimulation } from './passengers';
import { TrainSimulation } from './physics';
import { createPlayerController, PlayerControllerHandles } from './player';
import { getCurveSpeedLimit, STATIONS } from './route';
import { createProceduralTextures, TextureBundle } from './textures';
import { buildExpressTrain, CoachDoorMatch, TrainVisualHandles } from './train';
import {
  CabinControlId,
  CameraViewMode,
  GameSettings,
  QUALITY_PROFILES,
  SimulatorHudState,
} from './types';
import { buildRailwayWorld, WorldHandles } from './world';

export interface EngineCallbacks {
  onProgress?: (percent: number, label: string) => void;
  onHudUpdate?: (state: SimulatorHudState) => void;
  onOpenTimetable?: () => void;
  onContextLost?: (lost: boolean) => void;
}

export class RailwaySimulatorEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private textures: TextureBundle;
  private audio: RailwayAudioEngine;
  private passengers: PassengerSimulation;
  private physics: TrainSimulation;
  private world: WorldHandles;
  private train: TrainVisualHandles;
  private aiTrains: AiTrafficManager;
  private player: PlayerControllerHandles;
  private isSoftwareGl: boolean;
  private settings: GameSettings;
  private callbacks: EngineCallbacks;

  private playerMode: CameraViewMode = 'preview';
  private trainBoarded = false;
  private hornActive = false;
  private spaceHornDown = false;
  private speakerActiveTimer = 0;
  private lastAnnouncement: string | null = null;
  private aimedControlId: CabinControlId | null = null;
  private activeDragControl: 'throttle' | 'brake' | null = null;
  private dragStartValue = 0;
  private nearbyCoachMatch: CoachDoorMatch | null = null;

  private raycaster = new THREE.Raycaster();
  private readonly centerNdc = new THREE.Vector2(0, 0);
  private readonly pointerNdc = new THREE.Vector2();
  private readonly _cabPos = new THREE.Vector3();
  private readonly _cabQuat = new THREE.Quaternion();
  private readonly _boardingPos = new THREE.Vector3();
  private readonly _inspectPos = new THREE.Vector3();
  private readonly _focusPos = new THREE.Vector3();

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private lastHudEmitAt = 0;
  private isWalkingMoving = false;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    callbacks: EngineCallbacks = {}
  ) {
    this.container = container;
    this.settings = { ...initialSettings };
    this.callbacks = callbacks;
    this.raycaster.far = 3.6;

    this.callbacks.onProgress?.(12, 'Initializing 3D renderer...');

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) for GPU-safe pacing
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const profile = QUALITY_PROFILES[this.settings.quality];

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#d7e3ec');
    this.scene.fog = new THREE.FogExp2('#d7e3ec', profile.fogDensity);

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(64, width / height, 0.12, profile.farClip);

    // Studio IBL reflections for metallic rails, loco body, and glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    this.audio = new RailwayAudioEngine((text) => {
      this.lastAnnouncement = text;
      this.speakerActiveTimer = 4.2;
      this.emitHud(true);
    });
    this.audio.setSettings(this.settings.masterVolume, this.settings.announcementsEnabled);

    this.passengers = new PassengerSimulation(this.scene);

    this.physics = new TrainSimulation(
      this.audio,
      (signals) => {
        this.world?.updateSignals(signals);
      },
      this.passengers
    );

    this.callbacks.onProgress?.(36, 'Generating station boards & instrument dials...');
    const maxAniso = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);
    this.textures = createProceduralTextures(maxAniso);

    this.callbacks.onProgress?.(64, 'Building Agra–Jhansi railway corridor...');
    this.world = buildRailwayWorld(
      this.scene,
      this.textures,
      profile,
      this.physics.signals
    );
    this.passengers.setColliders(this.world.colliders);

    this.callbacks.onProgress?.(80, 'Spawning AI trains & assembling electric locomotive...');
    this.train = buildExpressTrain(this.scene, this.textures);
    this.aiTrains = new AiTrafficManager(this.scene, this.textures);

    this.player = createPlayerController(
      this.camera,
      this.world.colliders,
      this.world.getGroundHeight,
      () => this.physics.headS,
      () => this.audio.playFootstep()
    );
    this.player.setSensitivity(this.settings.lookSensitivity);

    this.applySettings(this.settings);

    // Sync initial stationary consist transform immediately
    this.train.updateConsist(
      0.016,
      this.physics.headS,
      this.physics.speedMs,
      this.buildCabinSnapshot(),
      false,
      0
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.addEventListener('wheel', this.handleWheel, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.callbacks.onProgress?.(100, 'Ready');
    this.emitHud(true);
    this.clock.start();
    this.tick();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const canHorn =
      this.playerMode === 'cabin' ||
      this.playerMode === 'front' ||
      this.playerMode === 'rear' ||
      this.playerMode === 'side' ||
      this.playerMode === 'inspect';
    if (!canHorn) return;
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      this.audio.initAndResume();
      this.spaceHornDown = true;
      this.hornActive = true;
      this.audio.setHornActive(true);
      this.physics.onHornSounded();
      this.emitHud(true);
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Space' && this.spaceHornDown) {
      this.spaceHornDown = false;
      this.hornActive = false;
      this.audio.setHornActive(false);
      this.emitHud(true);
    }
  };

  private handleWheel = (e: WheelEvent) => {
    if (
      this.playerMode === 'inspect' ||
      this.playerMode === 'front' ||
      this.playerMode === 'rear' ||
      this.playerMode === 'side' ||
      this.playerMode === 'cabin'
    ) {
      this.player.adjustCameraZoom(this.playerMode, e.deltaY * 0.012);
    }
  };

  private setMode(next: CameraViewMode) {
    if (this.playerMode === next) return;
    if (this.playerMode === 'coach' && next !== 'coach') {
      this.train.setActiveInteriorCoach(null);
    }
    this.playerMode = next;
    const nextNear = next === 'cabin' || next === 'coach' ? 0.08 : 0.15;
    let projDirty = false;
    if (Math.abs(this.camera.near - nextNear) > 1e-4) {
      this.camera.near = nextNear;
      projDirty = true;
    }
    if (next !== 'cabin' && Math.abs(this.camera.fov - 64) > 0.05) {
      this.camera.fov = 64;
      projDirty = true;
    }
    if (projDirty) {
      this.camera.updateProjectionMatrix();
    }
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = () => {
    this.callbacks.onContextLost?.(false);
  };

  private handleResize = () => {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.applyRendererSize();
  };

  private applyRendererSize() {
    const profile = QUALITY_PROFILES[this.settings.quality];
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const pixelRatio = this.isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio) * profile.renderScale;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  public applySettings(next: GameSettings) {
    this.settings = { ...next };
    const profile = QUALITY_PROFILES[next.quality];

    this.applyRendererSize();

    const shadows = !this.isSoftwareGl && profile.shadowsEnabled;
    this.renderer.shadowMap.enabled = shadows;
    this.world.sunLight.castShadow = shadows;
    if (
      shadows &&
      this.world.sunLight.shadow.mapSize.width !== profile.shadowMapSize
    ) {
      this.world.sunLight.shadow.mapSize.set(profile.shadowMapSize, profile.shadowMapSize);
      this.world.sunLight.shadow.map?.dispose();
      this.world.sunLight.shadow.map = null;
    }

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = profile.fogDensity;
    }
    this.camera.far = profile.farClip;
    this.camera.updateProjectionMatrix();

    this.world.updateVegetationProfile(profile);
    this.player.setSensitivity(next.lookSensitivity);
    this.audio.setSettings(next.masterVolume, next.announcementsEnabled);
  }

  public resumeAudio() {
    this.audio.initAndResume();
  }

  public registerMp3Channel(id: AudioChannelId, url: string) {
    this.audio.registerMp3Channel(id, url);
  }

  public startWalking() {
    this.audio.initAndResume();
    this.trainBoarded = false;
    this.setMode('walking');
    this.hornActive = false;
    this.audio.setHornActive(false);
    this.activeDragControl = null;
    this.aimedControlId = null;
    this.nearbyCoachMatch = null;
    this.train.cabin.setHighlight(null);
    this.train.setActiveInteriorCoach(null);
    this.player.unlockFromElevator();
    this.player.resetToPlatformSpawn();
    this.emitHud(true);
  }

  public toggleInspectMode() {
    this.audio.initAndResume();
    if (this.playerMode === 'inspect') {
      this.setMode('walking');
      this.emitHud(true);
      return;
    }
    if (this.playerMode === 'walking') {
      this.setMode('inspect');
      this.player.resetInspectCamera();
      this.emitHud(true);
    }
  }

  public cycleCameraMode() {
    this.audio.initAndResume();
    if (this.trainBoarded) {
      const driveModes: CameraViewMode[] = ['cabin', 'front', 'side', 'rear', 'inspect'];
      const idx = driveModes.indexOf(this.playerMode);
      const next = driveModes[(idx + 1) % driveModes.length];
      if (next === 'inspect') {
        this.player.resetInspectCamera();
      }
      if (next !== 'cabin') {
        this.activeDragControl = null;
        this.aimedControlId = null;
        this.train.cabin.setHighlight(null);
      } else {
        this.player.resetCabinLook();
      }
      this.setMode(next);
      this.emitHud(true);
      return;
    }

    if (this.playerMode === 'walking') {
      this.setMode('inspect');
      this.player.resetInspectCamera();
      this.emitHud(true);
    } else if (this.playerMode === 'inspect') {
      this.setMode('walking');
      this.emitHud(true);
    }
  }

  public setCameraMode(mode: CameraViewMode) {
    if (mode === 'preview') return;
    this.audio.initAndResume();
    if (mode === 'inspect') {
      this.player.resetInspectCamera();
    } else if (mode === 'cabin') {
      this.player.resetCabinLook();
    }
    if (mode !== 'cabin') {
      this.activeDragControl = null;
      this.aimedControlId = null;
      this.train.cabin.setHighlight(null);
    }
    this.setMode(mode);
    this.emitHud(true);
  }

  public addInspectZoom(deltaDist: number) {
    this.player.adjustCameraZoom(this.playerMode, deltaDist);
  }

  public triggerEmergencyBrake(engage: boolean) {
    this.audio.initAndResume();
    if (engage) {
      this.physics.engageEmergencyBrake();
    } else {
      this.physics.releaseEmergencyBrake();
    }
    this.emitHud(true);
  }

  public toggleWiper() {
    this.audio.initAndResume();
    this.physics.handleControlTap('wiper');
    this.emitHud(true);
  }

  public togglePantograph() {
    this.audio.initAndResume();
    this.physics.handleControlTap('pantograph');
    this.emitHud(true);
  }

  public soundHornFromHud(active: boolean) {
    this.audio.initAndResume();
    this.hornActive = active;
    this.audio.setHornActive(active);
    if (active) {
      this.physics.onHornSounded();
    }
    this.emitHud(true);
  }

  public resetJourney() {
    this.audio.initAndResume();
    this.trainBoarded = false;
    this.hornActive = false;
    this.spaceHornDown = false;
    this.audio.setHornActive(false);
    this.activeDragControl = null;
    this.aimedControlId = null;
    this.nearbyCoachMatch = null;
    this.train.cabin.setHighlight(null);
    this.train.setActiveInteriorCoach(null);
    this.lastAnnouncement = null;
    this.speakerActiveTimer = 0;
    this.physics.reset();
    this.setMode('walking');
    this.player.unlockFromElevator();
    this.player.resetToPlatformSpawn();
    this.emitHud(true);
  }

  public enterCabin(): boolean {
    if (Math.abs(this.physics.speedMs) >= 0.8) return false;
    this.audio.initAndResume();
    this.trainBoarded = true;
    this.setMode('cabin');
    this.player.unlockFromElevator();
    this.player.input.moveX = 0;
    this.player.input.moveY = 0;
    this.player.resetCabinLook();
    this.audio.playRelayClick(1.0);
    this.physics.onPlayerEnteredCabin();
    this.emitHud(true);
    return true;
  }

  public exitCabin(): boolean {
    if (Math.abs(this.physics.speedMs) >= 0.8) {
      this.audio.announce('Stop the train completely before exiting the cabin.');
      this.emitHud(true);
      return false;
    }
    this.trainBoarded = false;
    this.setMode('walking');
    this.hornActive = false;
    this.spaceHornDown = false;
    this.audio.setHornActive(false);
    this.activeDragControl = null;
    this.aimedControlId = null;
    this.train.cabin.setHighlight(null);
    this.train.getCabBoardingWorldPos(this._boardingPos);
    this.player.placeOutsideCab(this._boardingPos);
    this.audio.playDoorSound(true);
    this.emitHud(true);
    return true;
  }

  public enterCoach(): boolean {
    if (this.playerMode !== 'walking' || Math.abs(this.physics.speedMs) >= 0.8) {
      return false;
    }
    const match = this.train.findNearbyCoachDoor(
      this.player.getPosition(),
      this.physics.leftDoorsOpen,
      this.physics.rightDoorsOpen
    );
    if (!match) return false;

    this.audio.initAndResume();
    this.player.enterCoach(match.coachIndex, match.side, match.doorZLocal);
    this.train.setActiveInteriorCoach(match.coachIndex);
    this.setMode('coach');
    this.player.input.moveX = 0;
    this.player.input.moveY = 0;
    this.audio.playDoorSound(true);
    this.emitHud(true);
    return true;
  }

  public exitCoach(): boolean {
    if (this.playerMode !== 'coach') return false;
    if (Math.abs(this.physics.speedMs) >= 0.8) {
      this.audio.announce('Stop the train completely before exiting the coach.');
      this.emitHud(true);
      return false;
    }
    const activeIdx = this.player.getActiveCoachIndex();
    if (activeIdx === null) return false;

    const exitDoor = this.player.getNearCoachExitDoor(
      this.physics.leftDoorsOpen,
      this.physics.rightDoorsOpen
    );
    if (!exitDoor) {
      this.audio.announce('Walk to an open coach doorway to step out onto the platform.');
      this.emitHud(true);
      return false;
    }

    this.train.getCoachExitWorldPos(
      activeIdx,
      exitDoor.side,
      exitDoor.doorZLocal,
      this._boardingPos
    );
    this.train.setActiveInteriorCoach(null);
    this.player.exitCoach(this._boardingPos, exitDoor.side);
    this.setMode('walking');
    this.audio.playDoorSound(true);
    this.emitHud(true);
    return true;
  }

  public interactElevator() {
    if (this.playerMode !== 'walking') return;
    this.audio.initAndResume();
    const res = this.world.triggerElevator(
      this.player.getPosition(),
      this.player.getRidingElevatorId()
    );
    if (
      res.action === 'board_ride' &&
      res.elevatorId &&
      res.lockX !== undefined &&
      res.lockZ !== undefined
    ) {
      this.player.lockToElevator(res.elevatorId, res.lockX, res.lockZ);
      this.audio.playRelayClick(0.85);
    } else if (res.action === 'called') {
      this.audio.playRelayClick(0.65);
    }
    this.emitHud(true);
  }

  public resetCabinView() {
    if (this.playerMode === 'cabin') {
      this.player.resetCabinLook();
    } else if (this.playerMode === 'inspect') {
      this.player.resetInspectCamera();
    }
  }

  public setMoveInput(moveX: number, moveY: number) {
    this.player.input.moveX = moveX;
    this.player.input.moveY = moveY;
  }

  public addLookDelta(dx: number, dy: number) {
    if (this.playerMode === 'walking' || this.playerMode === 'coach') {
      this.player.addLookDelta(dx, dy, false);
    } else if (this.playerMode === 'inspect') {
      this.player.addInspectOrbit(dx, dy);
    } else if (this.playerMode === 'cabin') {
      this.player.addLookDelta(dx, dy, true);
    }
  }

  // =========================================================================
  // 3D CABIN RAYCAST & INTERACTION API
  // =========================================================================
  private beginControlInteraction(
    id: CabinControlId
  ): 'throttle' | 'brake' | 'horn' | 'tap' | null {
    if (this.playerMode !== 'cabin' || this.physics.incident) return null;
    this.audio.initAndResume();

    if (id === 'throttle') {
      this.activeDragControl = 'throttle';
      this.dragStartValue = this.physics.throttlePct;
      this.emitHud(true);
      return 'throttle';
    }
    if (id === 'brake') {
      this.activeDragControl = 'brake';
      this.dragStartValue = this.physics.brakePct;
      this.emitHud(true);
      return 'brake';
    }
    if (id === 'horn') {
      this.hornActive = true;
      this.audio.setHornActive(true);
      this.physics.onHornSounded();
      this.emitHud(true);
      return 'horn';
    }

    const res = this.physics.handleControlTap(id);
    if (res === 'open_timetable') {
      this.callbacks.onOpenTimetable?.();
    }
    this.emitHud(true);
    return 'tap';
  }

  private raycastCabinControl(ndcX: number, ndcY: number): CabinControlId | null {
    // Ensure camera world matrix matches the current frame's quaternion/position before raycasting!
    this.camera.updateMatrixWorld(true);
    this.pointerNdc.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    // 1. Check solid cabin occlusion meshes on LAYER_OCCLUDE so controls behind console/wall cannot be picked
    this.raycaster.layers.set(LAYER_OCCLUDE);
    const occluders = this.raycaster.intersectObjects(
      this.train.cabin.occlusionMeshes,
      true
    );
    const nearestOccluderDist = occluders.length > 0 ? occluders[0].distance : Infinity;

    // 2. Check tight non-overlapping control hitboxes & visible lever meshes on LAYER_INTERACT
    this.raycaster.layers.set(LAYER_INTERACT);
    const hits = this.raycaster.intersectObjects(
      this.train.cabin.interactiveHitboxes,
      false
    );
    if (hits.length === 0) return null;
    const hit = hits[0];
    if (hit.distance > nearestOccluderDist + 0.04) return null;

    return (hit.object.userData.controlId as CabinControlId | undefined) ?? null;
  }

  public tryBeginControlAtClientPoint(
    clientX: number,
    clientY: number
  ): 'throttle' | 'brake' | 'horn' | 'tap' | null {
    if (this.playerMode !== 'cabin') return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
    const hitId = this.raycastCabinControl(ndcX, ndcY);
    if (!hitId) return null;
    return this.beginControlInteraction(hitId);
  }

  public tryBeginControlAtNdc(
    ndcX: number,
    ndcY: number
  ): 'throttle' | 'brake' | 'horn' | 'tap' | null {
    if (this.playerMode !== 'cabin') return null;
    const hitId = this.raycastCabinControl(ndcX, ndcY);
    if (!hitId) return null;
    return this.beginControlInteraction(hitId);
  }

  public beginAimedControl(): 'throttle' | 'brake' | 'horn' | 'tap' | null {
    if (this.playerMode !== 'cabin' || !this.aimedControlId) return null;
    return this.beginControlInteraction(this.aimedControlId);
  }

  public dragActiveControl(totalDeltaY: number) {
    if (!this.activeDragControl || this.physics.incident) return;
    // Drag UP (totalDeltaY < 0) increases notch/value; drag DOWN decreases
    if (this.activeDragControl === 'throttle') {
      const nextVal = this.dragStartValue - (totalDeltaY / 130) * 100;
      this.physics.setThrottle(nextVal);
      this.emitHud(true);
    } else if (this.activeDragControl === 'brake') {
      const nextVal = this.dragStartValue - (totalDeltaY / 145) * 100;
      this.physics.setBrake(nextVal);
      this.emitHud(true);
    }
  }

  public endControlInteraction() {
    const hadInteraction =
      this.activeDragControl !== null || (this.hornActive && !this.spaceHornDown);
    this.activeDragControl = null;
    if (!this.spaceHornDown && this.hornActive) {
      this.hornActive = false;
      this.audio.setHornActive(false);
    }
    if (hadInteraction) {
      this.emitHud(true);
    }
  }

  // =========================================================================
  // STATE SNAPSHOTS & HUD EMISSION
  // =========================================================================
  private buildCabinSnapshot(): CabinStateSnapshot {
    const nextSig = this.physics.getNextSignalAspect();
    const curveLimit = getCurveSpeedLimit(this.physics.headS);
    const speedKmh = Math.abs(this.physics.speedMs) * 3.6;
    return {
      speedKmh,
      throttlePct: this.physics.throttlePct,
      brakePct: this.physics.brakePct,
      brakeAppliedPct: Math.round(this.physics.brakeAppliedFrac * 100),
      brakePressureBar: this.physics.brakePressureBar,
      emergencyBrakeActive: this.physics.emergencyBrakeActive,
      wiperActive: this.physics.wiperActive,
      pantographUp: this.physics.pantographUp,
      enginePowerPct: this.physics.enginePowerPct,
      reverser: this.physics.reverser,
      leftDoorsOpen: this.physics.leftDoorsOpen,
      rightDoorsOpen: this.physics.rightDoorsOpen,
      headlightLevel: this.physics.headlightLevel,
      signalIsRed: nextSig.aspect === 'red',
      overspeedWarning: speedKmh > curveLimit + 8 || this.physics.instabilityPct > 25,
      speakerActive: this.speakerActiveTimer > 0,
    };
  }

  private detectLocationLabel(): string {
    if (this.playerMode === 'inspect') {
      return 'Orbit View · WAP-7 Express 12002';
    }
    if (this.playerMode === 'front') {
      return 'Front Loco Cam · Mainline';
    }
    if (this.playerMode === 'rear') {
      return 'Rear Train Cam · Mainline';
    }
    if (this.playerMode === 'side') {
      return 'Side Tracking Cam · Mainline';
    }
    if (this.playerMode === 'coach') {
      const cIdx = this.player.getActiveCoachIndex();
      return cIdx !== null
        ? `Coach B${cIdx + 1} Interior · Express 12002`
        : 'Passenger Coach Interior';
    }
    if (this.playerMode === 'cabin') {
      const nearest = STATIONS.reduce((best, st) =>
        Math.abs(this.physics.headS - st.trackS) < Math.abs(this.physics.headS - best.trackS)
          ? st
          : best
      );
      if (Math.abs(this.physics.headS - nearest.trackS) < 120) {
        return `Cab · ${nearest.nameEn}`;
      }
      return 'Driver Cabin · Mainline';
    }
    const pos = this.player.getPosition();
    const nearStation = STATIONS.reduce((best, st) =>
      Math.abs(pos.z - st.trackS) < Math.abs(pos.z - best.trackS) ? st : best
    );
    const stName =
      Math.abs(pos.z - nearStation.trackS) < 125 ? nearStation.nameEn : 'Corridor';
    if (this.player.getRidingElevatorId()) return `Glass Elevator · ${stName}`;
    if (pos.y > 4.2) return `Foot Overbridge · ${stName}`;
    if (pos.y > 1.3) return `Station Stairs · ${stName}`;
    if (pos.x >= 4.0 && pos.x <= 15.0) {
      return `Platform 1 · ${stName}`;
    }
    if (pos.x <= -4.0 && pos.x >= -13.0) {
      return `Platform 2 · ${stName}`;
    }
    if (pos.x < -13.0) {
      return `Platforms 3–${nearStation.platformCount} · ${stName}`;
    }
    return 'Station Yard';
  }

  private canPlayerBoardCab(): boolean {
    if (this.playerMode !== 'walking' || this.player.getRidingElevatorId()) return false;
    if (Math.abs(this.physics.speedMs) >= 0.8) return false;
    const p = this.player.getPosition();
    this.train.getCabBoardingWorldPos(this._boardingPos);
    const distBoard = p.distanceTo(this._boardingPos);
    const nearEitherSide =
      Math.abs(p.z - this._boardingPos.z) < 4.5 && Math.abs(p.x - 2.5) < 5.2;
    return distBoard < 4.5 || nearEitherSide;
  }

  private emitHud(force: boolean) {
    if (!this.callbacks.onHudUpdate) return;
    const now = performance.now();
    if (!force && now - this.lastHudEmitAt < 85) return;
    this.lastHudEmitAt = now;

    const cabSnap = this.buildCabinSnapshot();
    const nextSig = this.physics.getNextSignalAspect();
    const nextSt =
      STATIONS[this.physics.nextStationIdx] ?? STATIONS[STATIONS.length - 1];
    const distToNext = nextSt.trackS - this.physics.headS;
    const times = this.physics.getTimeStrings();

    const activeCoachIndex =
      this.playerMode === 'coach' ? this.player.getActiveCoachIndex() : null;
    const canExitCoach =
      this.playerMode === 'coach' &&
      Math.abs(this.physics.speedMs) < 0.8 &&
      this.player.getNearCoachExitDoor(
        this.physics.leftDoorsOpen,
        this.physics.rightDoorsOpen
      ) !== null;

    const elevatorPrompt =
      this.playerMode === 'walking'
        ? this.world.getElevatorPrompt(
            this.player.getPosition(),
            this.player.getRidingElevatorId()
          )
        : null;

    const state: SimulatorHudState = {
      playerMode: this.playerMode,
      locationLabel: this.detectLocationLabel(),
      canEnterCabin: this.canPlayerBoardCab(),
      canEnterCoach:
        this.playerMode === 'walking' &&
        Math.abs(this.physics.speedMs) < 0.8 &&
        !this.player.getRidingElevatorId() &&
        this.nearbyCoachMatch
          ? this.nearbyCoachMatch.coachIndex
          : null,
      activeCoachIndex,
      canExitCoach,
      elevatorPrompt,
      speedKmh: Math.round(cabSnap.speedKmh),
      targetSpeedKmh: this.physics.getTargetMaxSpeedKmh(),
      speedInfo: this.physics.getSpeedRestrictionInfo(),
      throttlePct: this.physics.throttlePct,
      brakePct: Math.round(this.physics.brakePct),
      brakeAppliedPct: cabSnap.brakeAppliedPct,
      brakePressureBar: Number(this.physics.brakePressureBar.toFixed(1)),
      emergencyBrakeActive: this.physics.emergencyBrakeActive,
      wiperActive: this.physics.wiperActive,
      pantographUp: this.physics.pantographUp,
      enginePowerPct: Math.round(this.physics.enginePowerPct),
      reverser: this.physics.reverser,
      leftDoorsOpen: this.physics.leftDoorsOpen,
      rightDoorsOpen: this.physics.rightDoorsOpen,
      headlightLevel: this.physics.headlightLevel,
      signalAspect: nextSig.aspect,
      nextSignalDistM: nextSig.distM,
      nextStationName: nextSt.nameEn,
      nextStationDistM: Math.max(0, Math.round(distToNext)),
      stopMarkerOffsetM:
        Math.abs(distToNext) <= 350 ? Math.round(distToNext) : null,
      inGameTimeStr: times.inGameTimeStr,
      scheduledArrivalStr: times.scheduledArrivalStr,
      travelTimeStr: times.travelTimeStr,
      currentDelayMin: this.physics.getCurrentDelayMin(),
      stationStopPhase: this.physics.stationStopPhase,
      boardingSecondsLeft: Math.ceil(this.physics.boardingSecondsLeft),
      passengerStats: this.passengers.getStats(),
      instabilityPct: Math.round(this.physics.instabilityPct),
      curveLimitKmh: getCurveSpeedLimit(this.physics.headS),
      score: this.physics.score,
      crossingAlert: this.physics.getActiveCrossingAlert(),
      whistlePrompt: this.physics.getActiveWhistlePrompt(),
      alertMessage: this.physics.alertMessage,
      lastAnnouncement: this.lastAnnouncement,
      incident: this.physics.incident,
      aimedControl:
        this.playerMode === 'cabin' && this.aimedControlId
          ? this.train.cabin.getControlMeta(this.aimedControlId, cabSnap)
          : null,
      timetable: this.physics.getTimetableRows(),
    };

    this.callbacks.onHudUpdate(state);
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const delta = Math.min(this.clock.getDelta(), 0.1);
    const elapsed = this.clock.getElapsedTime();

    if (this.speakerActiveTimer > 0) {
      this.speakerActiveTimer = Math.max(0, this.speakerActiveTimer - delta);
    }

    // Run train simulation, AI traffic, level crossings & passenger movement once player leaves preview menu
    if (this.playerMode !== 'preview') {
      this.physics.setAiOccupancySpans(this.aiTrains.getOccupancySpans());
      this.physics.update(delta);
      this.aiTrains.update(delta, this.physics.signals, this.physics.headS);
      this.world.updateElevators(delta);
      this.world.updateCrossingsAndTraffic(delta, this.physics.crossings, elapsed);
      this.passengers.update(delta, {
        headS: this.physics.headS,
        speedMs: this.physics.speedMs,
        currentStationIdx: this.physics.currentStationIdx,
        nextStationIdx: this.physics.nextStationIdx,
        leftDoorsOpen: this.physics.leftDoorsOpen,
        rightDoorsOpen: this.physics.rightDoorsOpen,
        visibleLimit: QUALITY_PROFILES[this.settings.quality].visiblePassengerLimit,
      });
    }

    const cabSnap = this.buildCabinSnapshot();
    this.train.updateConsist(
      delta,
      this.physics.headS,
      this.physics.speedMs,
      cabSnap,
      this.hornActive,
      this.physics.derailRollRad
    );

    if (this.playerMode === 'walking') {
      this.isWalkingMoving = this.player.updateWalking(delta, {
        getElevatorCarY: this.world.getElevatorCarY,
        isElevatorDoorOpenForPlayer: this.world.isElevatorDoorOpenForPlayer,
      });
      this._focusPos.copy(this.player.getPosition());
      this.nearbyCoachMatch =
        Math.abs(this.physics.speedMs) < 0.8
          ? this.train.findNearbyCoachDoor(
              this._focusPos,
              this.physics.leftDoorsOpen,
              this.physics.rightDoorsOpen
            )
          : null;
    } else if (this.playerMode === 'coach') {
      this.nearbyCoachMatch = null;
      this.isWalkingMoving = this.player.updateCoachWalking(
        delta,
        this.train.getCoachWorldTransform
      );
      this._focusPos.copy(this.player.getPosition());
    } else if (this.playerMode === 'inspect') {
      this.nearbyCoachMatch = null;
      this.isWalkingMoving = false;
      this.train.getConsistInspectAnchor(this._inspectPos);
      this.player.updateInspectCamera(delta, this._inspectPos);
      this._focusPos.copy(this._inspectPos);
    } else if (
      this.playerMode === 'front' ||
      this.playerMode === 'rear' ||
      this.playerMode === 'side'
    ) {
      this.nearbyCoachMatch = null;
      this.isWalkingMoving = false;
      this.player.updateExteriorCamera(
        this.playerMode,
        delta,
        this.train.getExteriorViewTransform
      );
      this.train.getConsistInspectAnchor(this._focusPos);
    } else if (this.playerMode === 'cabin') {
      this.nearbyCoachMatch = null;
      this.isWalkingMoving = false;
      this.train.getCabCameraWorldTransform(this._cabPos, this._cabQuat);
      this.player.updateCabinCamera(this._cabPos, this._cabQuat);
      this._focusPos.copy(this._cabPos);

      // Single centralized center-crosshair occlusion-aware raycast
      const hitId = this.raycastCabinControl(this.centerNdc.x, this.centerNdc.y);
      this.aimedControlId = this.activeDragControl ?? hitId;
      this.train.cabin.setHighlight(this.aimedControlId);
    } else {
      // Gentle scenic overview on Start Menu framing stationary loco & Platform 1
      this.nearbyCoachMatch = null;
      this.isWalkingMoving = false;
      const sway = Math.sin(elapsed * 0.14) * 5;
      this.camera.position.set(11.2, 4.1, 18 + sway);
      this.camera.lookAt(3.2, 2.3, -6);
      this._focusPos.set(2.5, 1.5, 0);
    }

    this.world.update(elapsed, this._focusPos);

    // Spatial sound update
    const pPos = this.player.getPosition();
    this.train.getCabBoardingWorldPos(this._boardingPos);
    let nearStation = false;
    for (let i = 0; i < STATIONS.length; i++) {
      if (Math.abs(this._focusPos.z - STATIONS[i].trackS) < 115) {
        nearStation = true;
        break;
      }
    }
    let crossingDistM = 999;
    for (let i = 0; i < this.physics.crossings.length; i++) {
      const lc = this.physics.crossings[i];
      if (lc.state !== 'open') {
        const d = Math.abs(this.physics.headS - lc.s);
        if (d < crossingDistM) crossingDistM = d;
      }
    }

    this.audio.update(delta, {
      speedMs: this.physics.speedMs,
      throttlePct: this.physics.throttlePct,
      brakePct: this.physics.brakePct,
      inCabin: this.playerMode === 'cabin' || this.playerMode === 'coach',
      distanceToLocoM: pPos.distanceTo(this._boardingPos),
      isWalkingMoving: this.isWalkingMoving,
      nearStation,
      crossingDistM,
    });

    this.renderer.render(this.scene, this.camera);
    this.emitHud(false);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.domElement.removeEventListener('wheel', this.handleWheel);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    this.aiTrains.dispose();
    this.passengers.dispose();
    this.player.dispose();
    this.train.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.envRT?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
