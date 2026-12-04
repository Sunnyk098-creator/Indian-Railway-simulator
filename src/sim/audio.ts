export type AudioChannelId =
  | 'engine_idle'
  | 'engine_running'
  | 'train_horn'
  | 'wheel_rail'
  | 'brake_release'
  | 'brake_application'
  | 'door_open_close'
  | 'station_ambience'
  | 'passenger_ambience'
  | 'crossing_bell'
  | 'announcements'
  | 'signal_warning'
  | 'emergency_brake';

interface ExternalAudioSlot {
  url: string;
  buffer: AudioBuffer | null;
  loading: boolean;
  loopNode?: AudioBufferSourceNode | null;
  loopGain?: GainNode | null;
}

export class RailwayAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Engine Idle & Running loop nodes (smooth crossfade without re-triggering)
  private engineIdleGain: GainNode | null = null;
  private engineIdleOsc: OscillatorNode | null = null;
  private engineRunGain: GainNode | null = null;
  private engineOscA: OscillatorNode | null = null;
  private engineOscB: OscillatorNode | null = null;

  private trackNoiseGain: GainNode | null = null;
  private brakeSquealGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private passengerCrowdGain: GainNode | null = null;
  private hornGain: GainNode | null = null;
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private externalSlots = new Map<AudioChannelId, ExternalAudioSlot>();

  private volume = 0.75;
  private announcementsEnabled = true;
  private resumed = false;
  private railJointTimer = 0;
  private birdTimer = 2.5;
  private crossingBellActive = false;
  private crossingBellTimer = 0;
  private lastSpokenText = '';
  private lastSpokenAt = 0;
  private onSpeak?: (text: string) => void;

  constructor(onSpeak?: (text: string) => void) {
    this.onSpeak = onSpeak;
  }

  /**
   * Register an optional external MP3 URL for any of the 13 railway audio channels.
   * When present and decoded, playback seamlessly uses the MP3 buffer while falling back
   * cleanly to built-in Web Audio synthesis if no file is assigned or loading fails.
   */
  public registerMp3Channel(channel: AudioChannelId, url: string) {
    const slot: ExternalAudioSlot = {
      url,
      buffer: null,
      loading: false,
      loopNode: null,
      loopGain: null,
    };
    this.externalSlots.set(channel, slot);
    if (this.ctx) {
      void this.loadExternalBuffer(channel, slot);
    }
  }

  private async loadExternalBuffer(channel: AudioChannelId, slot: ExternalAudioSlot) {
    if (!this.ctx || slot.loading || slot.buffer) return;
    slot.loading = true;
    try {
      const res = await fetch(slot.url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      slot.buffer = await this.ctx.decodeAudioData(arr);
      if (
        (channel === 'engine_idle' ||
          channel === 'engine_running' ||
          channel === 'station_ambience' ||
          channel === 'passenger_ambience') &&
        this.masterGain
      ) {
        this.startExternalLoop(slot);
      }
    } catch {
      // Graceful fallback to procedural Web Audio synthesis
    } finally {
      slot.loading = false;
    }
  }

  private startExternalLoop(slot: ExternalAudioSlot) {
    if (!this.ctx || !this.masterGain || !slot.buffer || slot.loopNode) return;
    const src = this.ctx.createBufferSource();
    src.buffer = slot.buffer;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
    slot.loopNode = src;
    slot.loopGain = g;
  }

  private playExternalOneShot(channel: AudioChannelId, gainVal = 0.5): boolean {
    const slot = this.externalSlots.get(channel);
    if (!slot || !slot.buffer || !this.ctx || !this.masterGain || !this.resumed) {
      return false;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = slot.buffer;
    const g = this.ctx.createGain();
    g.gain.value = gainVal;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
    return true;
  }

  public initAndResume() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);

      // Shared white-noise buffer (2 seconds)
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // 1a. Engine Idle Channel (transformer hum + blower drone, smooth continuous loop)
      const idleFilter = this.ctx.createBiquadFilter();
      idleFilter.type = 'lowpass';
      idleFilter.frequency.value = 210;
      this.engineIdleGain = this.ctx.createGain();
      this.engineIdleGain.gain.value = 0.0;
      idleFilter.connect(this.engineIdleGain);
      this.engineIdleGain.connect(this.masterGain);

      this.engineIdleOsc = this.ctx.createOscillator();
      this.engineIdleOsc.type = 'triangle';
      this.engineIdleOsc.frequency.value = 49.5;
      this.engineIdleOsc.connect(idleFilter);
      this.engineIdleOsc.start();

      // 1b. Engine Running Channel (traction motor inverter whine + power drive)
      const engFilter = this.ctx.createBiquadFilter();
      engFilter.type = 'lowpass';
      engFilter.frequency.value = 420;
      this.engineRunGain = this.ctx.createGain();
      this.engineRunGain.gain.value = 0.0;
      engFilter.connect(this.engineRunGain);
      this.engineRunGain.connect(this.masterGain);

      this.engineOscA = this.ctx.createOscillator();
      this.engineOscA.type = 'sawtooth';
      this.engineOscA.frequency.value = 54;
      this.engineOscA.connect(engFilter);
      this.engineOscA.start();

      this.engineOscB = this.ctx.createOscillator();
      this.engineOscB.type = 'triangle';
      this.engineOscB.frequency.value = 108;
      this.engineOscB.connect(engFilter);
      this.engineOscB.start();

      // 2. Wheel & Rail Movement Track Bed Rumble
      const trackSrc = this.ctx.createBufferSource();
      trackSrc.buffer = this.noiseBuffer;
      trackSrc.loop = true;
      const trackFilter = this.ctx.createBiquadFilter();
      trackFilter.type = 'bandpass';
      trackFilter.frequency.value = 180;
      trackFilter.Q.value = 0.85;
      this.trackNoiseGain = this.ctx.createGain();
      this.trackNoiseGain.gain.value = 0.0;
      trackSrc.connect(trackFilter);
      trackFilter.connect(this.trackNoiseGain);
      this.trackNoiseGain.connect(this.masterGain);
      trackSrc.start();

      // 3. Brake Squeal Noise
      const brakeSrc = this.ctx.createBufferSource();
      brakeSrc.buffer = this.noiseBuffer;
      brakeSrc.loop = true;
      const brakeFilter = this.ctx.createBiquadFilter();
      brakeFilter.type = 'bandpass';
      brakeFilter.frequency.value = 1950;
      brakeFilter.Q.value = 12;
      this.brakeSquealGain = this.ctx.createGain();
      this.brakeSquealGain.gain.value = 0.0;
      brakeSrc.connect(brakeFilter);
      brakeFilter.connect(this.brakeSquealGain);
      this.brakeSquealGain.connect(this.masterGain);
      brakeSrc.start();

      // 4. Station / Wind Ambience
      const ambSrc = this.ctx.createBufferSource();
      ambSrc.buffer = this.noiseBuffer;
      ambSrc.loop = true;
      const ambFilter = this.ctx.createBiquadFilter();
      ambFilter.type = 'lowpass';
      ambFilter.frequency.value = 420;
      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.gain.value = 0.025;
      ambSrc.connect(ambFilter);
      ambFilter.connect(this.ambienceGain);
      this.ambienceGain.connect(this.masterGain);
      ambSrc.start();

      // 4b. Passenger Platform Ambience (soft crowd chatter bandpassed murmur)
      const paxSrc = this.ctx.createBufferSource();
      paxSrc.buffer = this.noiseBuffer;
      paxSrc.loop = true;
      const paxFilter = this.ctx.createBiquadFilter();
      paxFilter.type = 'bandpass';
      paxFilter.frequency.value = 650;
      paxFilter.Q.value = 1.4;
      this.passengerCrowdGain = this.ctx.createGain();
      this.passengerCrowdGain.gain.value = 0.0;
      paxSrc.connect(paxFilter);
      paxFilter.connect(this.passengerCrowdGain);
      this.passengerCrowdGain.connect(this.masterGain);
      paxSrc.start();

      // 5. Dual-Tone Indian Electric Locomotive Horn (311Hz + 392Hz)
      const hornFilter = this.ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 1400;
      this.hornGain = this.ctx.createGain();
      this.hornGain.gain.value = 0.0;
      hornFilter.connect(this.hornGain);
      this.hornGain.connect(this.masterGain);

      this.hornOscA = this.ctx.createOscillator();
      this.hornOscA.type = 'sawtooth';
      this.hornOscA.frequency.value = 311.13;
      this.hornOscA.connect(hornFilter);
      this.hornOscA.start();

      this.hornOscB = this.ctx.createOscillator();
      this.hornOscB.type = 'sawtooth';
      this.hornOscB.frequency.value = 392.0;
      this.hornOscB.connect(hornFilter);
      this.hornOscB.start();

      // Trigger load for any pre-registered MP3 channels
      for (const [ch, slot] of this.externalSlots.entries()) {
        if (!slot.buffer && !slot.loading) {
          void this.loadExternalBuffer(ch, slot);
        }
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.resumed = true;
  }

  public setSettings(volume: number, announcementsEnabled: boolean) {
    this.volume = volume;
    this.announcementsEnabled = announcementsEnabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.05);
    }
  }

  public setHornActive(active: boolean) {
    if (!this.ctx || !this.hornGain || !this.resumed) return;
    if (active && this.playExternalOneShot('train_horn', 0.48)) {
      this.hornGain.gain.setTargetAtTime(0.0, this.ctx.currentTime, 0.04);
      return;
    }
    const target = active ? 0.24 : 0.0;
    this.hornGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.04);
  }

  public setCrossingBellActive(active: boolean) {
    this.crossingBellActive = active;
    if (!active) {
      this.crossingBellTimer = 0;
    }
  }

  private playCrossingBellStrike(atten: number) {
    if (this.playExternalOneShot('crossing_bell', 0.32 * atten)) return;
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    for (const freq of [1320, 2640]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.065 * atten, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  public playRelayClick(pitch = 1.0) {
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(620 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(190 * pitch, t + 0.045);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  public playAirRelease(strength = 1.0) {
    if (this.playExternalOneShot('brake_release', 0.45 * strength)) return;
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.resumed) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.14 * strength, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.45);
  }

  public playBrakeApplication(strength = 0.8) {
    if (this.playExternalOneShot('brake_application', 0.4 * strength)) return;
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.resumed) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1150;
    filter.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11 * strength, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.3);
  }

  public playSignalWarning() {
    if (this.playExternalOneShot('signal_warning', 0.5)) return;
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1040, t);
    osc.frequency.setValueAtTime(780, t + 0.12);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  public playEmergencyBrakeWarning() {
    if (this.playExternalOneShot('emergency_brake', 0.65)) return;
    this.playAirRelease(1.5);
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const st = t + i * 0.22;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920, st);
      osc.frequency.setValueAtTime(640, st + 0.1);
      g.gain.setValueAtTime(0.11, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.19);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(st);
      osc.stop(st + 0.2);
    }
  }

  public playDoorSound(opening: boolean) {
    if (this.playExternalOneShot('door_open_close', 0.45)) return;
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    this.playAirRelease(0.75);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(opening ? 660 : 520, t);
    osc.frequency.setValueAtTime(opening ? 880 : 390, t + 0.14);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  public playFootstep() {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || !this.resumed) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.09);
  }

  private playRailJointThump(gainVal: number) {
    if (this.playExternalOneShot('wheel_rail', gainVal * 2.5)) return;
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.065);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.08);
  }

  private playBirdChirp() {
    if (!this.ctx || !this.masterGain || !this.resumed) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 2400 + Math.random() * 900;
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.exponentialRampToValueAtTime(base * 1.25, t + 0.07);
    osc.frequency.exponentialRampToValueAtTime(base * 0.9, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.025, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  public announce(text: string, force = false) {
    const now = performance.now();
    if (!force && text === this.lastSpokenText && now - this.lastSpokenAt < 8000) {
      return;
    }
    this.lastSpokenText = text;
    this.lastSpokenAt = now;
    this.onSpeak?.(text);

    if (!this.announcementsEnabled || this.volume <= 0.01) return;

    if (!this.playExternalOneShot('announcements', 0.4)) {
      if (this.ctx && this.masterGain && this.resumed) {
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, t);
        osc.frequency.setValueAtTime(1120, t + 0.09);
        g.gain.setValueAtTime(0.06, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.22);
      }
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 0.96;
        utter.pitch = 1.0;
        utter.volume = Math.min(1, this.volume * 1.1);
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore TTS blocked errors gracefully
      }
    }
  }

  public update(
    delta: number,
    params: {
      speedMs: number;
      throttlePct: number;
      brakePct: number;
      inCabin: boolean;
      distanceToLocoM: number;
      isWalkingMoving: boolean;
      nearStation?: boolean;
      crossingDistM?: number;
    }
  ) {
    if (!this.ctx || !this.resumed) return;
    const t = this.ctx.currentTime;

    const distAtten = params.inCabin
      ? 1.0
      : Math.max(0.15, 1.0 / (1 + params.distanceToLocoM * 0.06));

    const absSpeed = Math.abs(params.speedMs);
    const speedNorm = Math.min(absSpeed / 36, 1);
    const throtNorm = params.throttlePct / 100;
    const runBlend = Math.min(1, throtNorm * 0.65 + speedNorm * 0.75);

    // Smooth Engine Idle <-> Engine Running crossfade (never restarts clips/oscillators)
    const idleSlot = this.externalSlots.get('engine_idle');
    const runSlot = this.externalSlots.get('engine_running');

    if (idleSlot?.loopGain) {
      idleSlot.loopGain.gain.setTargetAtTime(
        (1 - runBlend * 0.65) * 0.28 * distAtten,
        t,
        0.15
      );
    } else if (this.engineIdleGain) {
      this.engineIdleGain.gain.setTargetAtTime(
        (1 - runBlend * 0.6) * 0.048 * distAtten,
        t,
        0.15
      );
    }

    if (runSlot?.loopGain) {
      runSlot.loopGain.gain.setTargetAtTime(runBlend * 0.35 * distAtten, t, 0.15);
    } else if (this.engineOscA && this.engineOscB && this.engineRunGain) {
      const baseFreq = 54 + throtNorm * 42 + speedNorm * 72;
      this.engineOscA.frequency.setTargetAtTime(baseFreq, t, 0.12);
      this.engineOscB.frequency.setTargetAtTime(baseFreq * 2.02, t, 0.12);
      this.engineRunGain.gain.setTargetAtTime(runBlend * 0.085 * distAtten, t, 0.14);
    }

    // Wheel & Rail rumble + rhythmic rail joint thump
    if (this.trackNoiseGain) {
      const rumbleGain = speedNorm * (params.inCabin ? 0.11 : 0.14 * distAtten);
      this.trackNoiseGain.gain.setTargetAtTime(rumbleGain, t, 0.1);
    }
    if (absSpeed > 1.2) {
      const jointInterval = Math.max(0.22, 13.0 / absSpeed);
      this.railJointTimer += delta;
      if (this.railJointTimer >= jointInterval) {
        this.railJointTimer = 0;
        this.playRailJointThump(Math.min(0.12, 0.03 + speedNorm * 0.09) * distAtten);
      }
    }

    // Brake squeal
    if (this.brakeSquealGain) {
      const squeal =
        absSpeed > 1.0 && params.brakePct > 10
          ? (params.brakePct / 100) * Math.min(absSpeed / 10, 1) * 0.055 * distAtten
          : 0.0;
      this.brakeSquealGain.gain.setTargetAtTime(squeal, t, 0.08);
    }

    // Station ambience & Passenger crowd ambience
    const stationSlot = this.externalSlots.get('station_ambience');
    const paxSlot = this.externalSlots.get('passenger_ambience');
    const crowdTarget =
      params.nearStation && absSpeed < 3.0 ? (params.inCabin ? 0.008 : 0.028) : 0.0;

    if (stationSlot?.loopGain) {
      stationSlot.loopGain.gain.setTargetAtTime(params.inCabin ? 0.06 : 0.18, t, 0.25);
    } else if (this.ambienceGain) {
      this.ambienceGain.gain.setTargetAtTime(params.inCabin ? 0.012 : 0.042, t, 0.2);
    }

    if (paxSlot?.loopGain) {
      paxSlot.loopGain.gain.setTargetAtTime(crowdTarget * 4, t, 0.25);
    } else if (this.passengerCrowdGain) {
      this.passengerCrowdGain.gain.setTargetAtTime(crowdTarget, t, 0.25);
    }

    // Level crossing bell pulse when warning/closing near train
    if (this.crossingBellActive) {
      this.crossingBellTimer -= delta;
      if (this.crossingBellTimer <= 0) {
        this.crossingBellTimer = 0.52;
        const cDist = params.crossingDistM ?? 150;
        const bellAtten = Math.max(0.08, 1.0 / (1 + cDist * 0.012));
        this.playCrossingBellStrike(bellAtten);
      }
    }

    if (!params.inCabin && absSpeed < 1.0) {
      this.birdTimer -= delta;
      if (this.birdTimer <= 0) {
        this.birdTimer = 3.5 + Math.random() * 4.5;
        this.playBirdChirp();
      }
    }
  }

  public dispose() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    for (const slot of this.externalSlots.values()) {
      try {
        slot.loopNode?.stop();
      } catch {
        // ignore
      }
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
