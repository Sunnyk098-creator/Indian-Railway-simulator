import * as THREE from 'three';

/**
 * Deterministic pseudo-random helper so procedural textures look consistent and sharp.
 */
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureColorTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface TextureBundle {
  ballast: THREE.CanvasTexture;
  ballastBump: THREE.CanvasTexture;
  sleeper: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  platformFloor: THREE.CanvasTexture;
  platformRoughness: THREE.CanvasTexture;
  platformCoping: THREE.CanvasTexture;
  tactileYellow: THREE.CanvasTexture;
  canopyBlue: THREE.CanvasTexture;
  stationWall: THREE.CanvasTexture;
  stationDoor: THREE.CanvasTexture;
  stationBoardMain: THREE.CanvasTexture;
  stationBoards: THREE.CanvasTexture[];
  platformSign1: THREE.CanvasTexture;
  platformSign2: THREE.CanvasTexture;
  platformSigns: THREE.CanvasTexture[];
  waitingHallSign: THREE.CanvasTexture;
  waterBoothSign: THREE.CanvasTexture;
  shopTeaSign: THREE.CanvasTexture;
  shopFoodSign: THREE.CanvasTexture;
  shopBookSign: THREE.CanvasTexture;
  ticketCounterSign: THREE.CanvasTexture;
  ledTrainDisplay: THREE.CanvasTexture;
  clockFace: THREE.CanvasTexture;
  locoSide: THREE.CanvasTexture;
  wap4LocoSide: THREE.CanvasTexture;
  wag9LocoSide: THREE.CanvasTexture;
  coachSide: THREE.CanvasTexture;
  shatabdiCoachSide: THREE.CanvasTexture;
  freightWagonSide: THREE.CanvasTexture;
  coachInfoBoard: THREE.CanvasTexture;
  signalPoleStripe: THREE.CanvasTexture;
  whistleBoard: THREE.CanvasTexture;
  roadAsphalt: THREE.CanvasTexture;
  waterRipple: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  speedometerDial: THREE.CanvasTexture;
  powerDial: THREE.CanvasTexture;
  pressureDial: THREE.CanvasTexture;
  cabScreenCenter: THREE.CanvasTexture;
  cabScreenRight: THREE.CanvasTexture;
  cabScreenLeft: THREE.CanvasTexture;
  stopBoard: THREE.CanvasTexture;
  speedLimitTex: (kmh: number) => THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): TextureBundle {
  const allTextures: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(t: T): T => {
    allTextures.push(t);
    return t;
  };

  // 1. Crushed Granite Stone Ballast (color + matching linear bump/roughness map)
  const [ballast, ballastBump] = (() => {
    const [c, ctx] = makeCanvas(512, 512);
    const [bc, bCtx] = makeCanvas(512, 512);
    const rand = seededRandom(101);
    ctx.fillStyle = '#5f5950';
    ctx.fillRect(0, 0, 512, 512);
    bCtx.fillStyle = '#686868';
    bCtx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 5200; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const w = 4 + rand() * 8;
      const h = 3 + rand() * 6;
      const rot = rand() * Math.PI;
      const shade = Math.floor(64 + rand() * 88);
      const warm = Math.floor(rand() * 14);
      const bump = Math.floor(95 + rand() * 150);

      ctx.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.65)}, ${shade - 4})`;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();

      bCtx.fillStyle = `rgb(${bump}, ${bump}, ${bump})`;
      bCtx.save();
      bCtx.translate(x, y);
      bCtx.rotate(rot);
      bCtx.fillRect(-w / 2, -h / 2, w, h);
      bCtx.restore();
    }
    for (let i = 0; i < 1500; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const s = 2 + rand() * 4;
      ctx.fillStyle = `rgba(22, 19, 16, ${0.18 + rand() * 0.25})`;
      ctx.fillRect(x, y, s, s);
      bCtx.fillStyle = 'rgba(20, 20, 20, 0.55)';
      bCtx.fillRect(x, y, s, s);
    }

    const colTex = track(configureColorTexture(c, maxAnisotropy, 3, 80));
    const bumpTex = new THREE.CanvasTexture(bc);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;
    bumpTex.repeat.set(3, 80);
    bumpTex.anisotropy = maxAnisotropy;
    bumpTex.needsUpdate = true;
    return [colTex, track(bumpTex)];
  })();

  // 2. Concrete Sleeper (weathered prestressed concrete with tie-pad AO)
  const sleeper = (() => {
    const [c, ctx] = makeCanvas(256, 128);
    const rand = seededRandom(202);
    ctx.fillStyle = '#929089';
    ctx.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 1100; i++) {
      const v = Math.floor(118 + rand() * 42);
      ctx.fillStyle = `rgb(${v}, ${v - 1}, ${v - 4})`;
      ctx.fillRect(rand() * 256, rand() * 128, 2 + rand() * 4, 2 + rand() * 3);
    }
    // Rail seat & chamfer AO
    ctx.fillStyle = 'rgba(40, 36, 32, 0.22)';
    ctx.fillRect(0, 0, 256, 12);
    ctx.fillRect(0, 116, 256, 12);
    ctx.fillStyle = 'rgba(35, 30, 25, 0.28)';
    ctx.fillRect(36, 16, 28, 96);
    ctx.fillRect(192, 16, 28, 96);
    return track(configureColorTexture(c, maxAnisotropy, 1, 1));
  })();

  // 3. Natural Muted Indian Countryside Earth & Grass (non-cartoonish)
  const grass = (() => {
    const [c, ctx] = makeCanvas(512, 512);
    const rand = seededRandom(303);
    ctx.fillStyle = '#4e5d38';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6500; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 62 + Math.floor(rand() * 44);
      const g = 78 + Math.floor(rand() * 48);
      const b = 38 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.48)`;
      ctx.fillRect(x, y, 2 + rand() * 7, 2 + rand() * 6);
    }
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = `rgba(118, 98, 68, ${0.22 + rand() * 0.24})`;
      ctx.fillRect(rand() * 512, rand() * 512, 3 + rand() * 6, 2 + rand() * 4);
    }
    return track(configureColorTexture(c, maxAnisotropy, 44, 128));
  })();

  // 4. Platform Paving Tiles + Linear Roughness Map
  const [platformFloor, platformRoughness] = (() => {
    const [c, ctx] = makeCanvas(512, 512);
    const [rc, rCtx] = makeCanvas(512, 512);
    const rand = seededRandom(404);
    ctx.fillStyle = '#b49c93';
    ctx.fillRect(0, 0, 512, 512);
    rCtx.fillStyle = '#c8c8c8';
    rCtx.fillRect(0, 0, 512, 512);
    const tile = 64;
    for (let ty = 0; ty < 512; ty += tile) {
      for (let tx = 0; tx < 512; tx += tile) {
        const delta = Math.floor((rand() - 0.5) * 18);
        ctx.fillStyle = `rgb(${176 + delta}, ${156 + delta}, ${148 + delta})`;
        ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
        const rVal = 175 + Math.floor((rand() - 0.5) * 40);
        rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
        rCtx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
      }
    }
    for (let i = 0; i < 2500; i++) {
      const d = rand() > 0.5 ? 240 : 45;
      ctx.fillStyle = `rgba(${d}, ${d}, ${d}, 0.05)`;
      ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
    ctx.strokeStyle = 'rgba(78, 62, 56, 0.35)';
    ctx.lineWidth = 2;
    rCtx.strokeStyle = '#ffffff';
    rCtx.lineWidth = 2;
    for (let i = 0; i <= 512; i += tile) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();

      rCtx.beginPath();
      rCtx.moveTo(i, 0);
      rCtx.lineTo(i, 512);
      rCtx.stroke();
      rCtx.beginPath();
      rCtx.moveTo(0, i);
      rCtx.lineTo(512, i);
      rCtx.stroke();
    }
    const colTex = track(configureColorTexture(c, maxAnisotropy, 4, 48));
    const roughTex = new THREE.CanvasTexture(rc);
    roughTex.wrapS = THREE.RepeatWrapping;
    roughTex.wrapT = THREE.RepeatWrapping;
    roughTex.repeat.set(4, 48);
    roughTex.anisotropy = maxAnisotropy;
    roughTex.needsUpdate = true;
    return [colTex, track(roughTex)];
  })();

  // 5. Terracotta Red Platform Coping Edge
  const platformCoping = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    const rand = seededRandom(505);
    ctx.fillStyle = '#9e453b';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 800; i++) {
      const d = Math.floor((rand() - 0.5) * 24);
      ctx.fillStyle = `rgb(${158 + d}, ${69 + Math.floor(d * 0.5)}, ${59 + Math.floor(d * 0.5)})`;
      ctx.fillRect(rand() * 256, rand() * 256, 4 + rand() * 8, 3 + rand() * 6);
    }
    ctx.fillStyle = 'rgba(30, 12, 10, 0.16)';
    for (let y = 0; y < 256; y += 64) {
      ctx.fillRect(0, y, 256, 2);
    }
    return track(configureColorTexture(c, maxAnisotropy, 1, 45));
  })();

  // 6. Yellow Tactile Safety Line
  const tactileYellow = (() => {
    const [c, ctx] = makeCanvas(128, 128);
    ctx.fillStyle = '#e5a91c';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#c48a0c';
    for (let y = 8; y < 128; y += 24) {
      for (let x = 8; x < 128; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return track(configureColorTexture(c, maxAnisotropy, 1, 140));
  })();

  // 7. Corrugated Blue Platform Shelter Sheet
  const canopyBlue = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    for (let x = 0; x < 256; x += 16) {
      const grad = ctx.createLinearGradient(x, 0, x + 16, 0);
      grad.addColorStop(0, '#366da3');
      grad.addColorStop(0.5, '#689fd4');
      grad.addColorStop(1, '#2b5988');
      ctx.fillStyle = grad;
      ctx.fillRect(x, 0, 16, 256);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, 126, 256, 4);
    return track(configureColorTexture(c, maxAnisotropy, 24, 3));
  })();

  // 8. Station Building Cream Stucco Wall
  const stationWall = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    const rand = seededRandom(808);
    ctx.fillStyle = '#ebe1d0';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      const d = Math.floor((rand() - 0.5) * 16);
      ctx.fillStyle = `rgb(${235 + d}, ${225 + d}, ${208 + d})`;
      ctx.fillRect(rand() * 256, rand() * 256, 3 + rand() * 5, 3 + rand() * 5);
    }
    return track(configureColorTexture(c, maxAnisotropy, 4, 2));
  })();

  // 9. Station Blue Door
  const stationDoor = (() => {
    const [c, ctx] = makeCanvas(128, 256);
    ctx.fillStyle = '#1d568c';
    ctx.fillRect(0, 0, 128, 256);
    ctx.strokeStyle = '#113a63';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 112, 240);
    ctx.fillStyle = '#2567a6';
    ctx.fillRect(18, 20, 92, 92);
    ctx.fillRect(18, 128, 92, 108);
    ctx.fillStyle = '#9ec5e6';
    ctx.fillRect(26, 28, 76, 76);
    ctx.fillStyle = '#e5b247';
    ctx.fillRect(100, 118, 8, 18);
    return track(configureColorTexture(c, maxAnisotropy, 1, 1));
  })();

  // 10. Iconic Yellow Indian Station Nameboards (5 Unique Stations, Hindi + English)
  const makeStationBoard = (
    nameHi: string,
    nameEn: string,
    msl: number
  ): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(1024, 384);
    ctx.fillStyle = '#f5c018';
    ctx.fillRect(0, 0, 1024, 384);

    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 14;
    ctx.strokeRect(14, 14, 996, 356);

    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = 'bold 88px "Noto Sans Devanagari", "Mangal", sans-serif';
    ctx.fillText(nameHi, 512, 118);

    ctx.font = '800 68px "Outfit", "Arial Black", sans-serif';
    ctx.fillText(nameEn.toUpperCase(), 512, 232);

    ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(
      `समुद्र तल से ऊँचाई ${msl} मी.  ·  HEIGHT ABOVE M.S.L. ${msl} M`,
      512,
      318
    );

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  };

  const stationBoards = [
    makeStationBoard('आगरा सेंट्रल', 'AGRA CENTRAL', 169),
    makeStationBoard('धौलपुर जंक्शन', 'DHOLPUR JN.', 177),
    makeStationBoard('मुरैना स्टेशन', 'MORENA', 184),
    makeStationBoard('ग्वालियर जंक्शन', 'GWALIOR JN.', 211),
    makeStationBoard('झाँसी जंक्शन', 'JHANSI JN.', 284),
  ];
  const stationBoardMain = stationBoards[0];

  const makePlatformSign = (num: string): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(512, 192);
    ctx.fillStyle = '#f5c018';
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 10;
    ctx.strokeRect(10, 10, 492, 172);
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 42px "Noto Sans Devanagari", sans-serif';
    ctx.fillText(`प्लेटफ़ॉर्म संख्या ${num}`, 256, 66);
    ctx.font = '800 44px "Outfit", sans-serif';
    ctx.fillText(`PLATFORM NO. ${num}`, 256, 130);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  };

  const platformSigns: THREE.CanvasTexture[] = [];
  for (let p = 1; p <= 8; p++) {
    platformSigns.push(makePlatformSign(String(p)));
  }
  const platformSign1 = platformSigns[0];
  const platformSign2 = platformSigns[1];

  const makeStationFacilitySign = (
    hindi: string,
    english: string,
    bg: string,
    fg: string
  ): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px "Noto Sans Devanagari", sans-serif';
    ctx.fillText(hindi, 256, 44);
    ctx.font = '700 30px "Outfit", sans-serif';
    ctx.fillText(english, 256, 88);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  };

  const waitingHallSign = makeStationFacilitySign(
    'यात्री प्रतीक्षालय / टिकट घर',
    'WAITING HALL · BOOKING OFFICE',
    '#14395b',
    '#f8fafc'
  );

  const waterBoothSign = makeStationFacilitySign(
    'शीतल पेयजल (प्याऊ)',
    'DRINKING WATER',
    '#0d5c75',
    '#ffffff'
  );

  const shopTeaSign = makeStationFacilitySign(
    'गरम चाय व स्नैक्स',
    'CHAI GARAM · TEA STALL',
    '#7c2d12',
    '#fef08a'
  );

  const shopFoodSign = makeStationFacilitySign(
    'जनता भोजन व जलपान',
    'IRCTC FOOD PLAZA',
    '#1e3a8a',
    '#f8fafc'
  );

  const shopBookSign = makeStationFacilitySign(
    'ए. एच. व्हीलर बुक स्टॉल',
    'BOOKS & NEWS STAND',
    '#064e3b',
    '#ecfdf5'
  );

  const ticketCounterSign = makeStationFacilitySign(
    'अनारक्षित टिकट काउंटर',
    'TICKET COUNTER',
    '#581c87',
    '#faf5ff'
  );

  const ledTrainDisplay = (() => {
    const [c, ctx] = makeCanvas(512, 160);
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 504, 152);
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.fillText('12002  BHOPAL SHATABDI', 22, 46);
    ctx.fillStyle = '#22c55e';
    ctx.font = 'bold 22px "JetBrains Mono", monospace';
    ctx.fillText('PF 1  ·  10:00  ·  ON TIME', 22, 92);
    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 20px "JetBrains Mono", monospace';
    ctx.fillText('12951  RAJDHANI EXP   PF 2', 22, 132);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 11. Station Clock Face
  const clockFace = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#f8f5ec';
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 10;
    ctx.stroke();

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.save();
      ctx.translate(128, 128);
      ctx.rotate(a);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-3, -108, 6, i % 3 === 0 ? 18 : 11);
      ctx.restore();
    }
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(84, 96);
    ctx.stroke();

    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(182, 78);
    ctx.stroke();

    ctx.fillStyle = '#b91c1c';
    ctx.beginPath();
    ctx.arc(128, 128, 7, 0, Math.PI * 2);
    ctx.fill();

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 12. Modern Indian Electric Locomotive Livery Side Texture (WAP-7 Silver-Grey / Crimson)
  const locoSide = (() => {
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#dfe4ea';
    ctx.fillRect(0, 0, 1024, 256);
    // Crimson express band
    ctx.fillStyle = '#9e1c24';
    ctx.fillRect(0, 108, 1024, 78);
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 103, 1024, 5);
    ctx.fillRect(0, 186, 1024, 5);
    // Lower dark chassis skirt
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 191, 1024, 65);

    // Side cooling louvers
    for (let x = 210; x <= 760; x += 68) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(x, 34, 48, 52);
      ctx.fillStyle = '#1e293b';
      for (let ly = 40; ly < 82; ly += 7) {
        ctx.fillRect(x + 4, ly, 40, 3);
      }
    }

    // Machine-room portholes & rear cab side windows
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(46, 36, 68, 48);
    ctx.fillRect(910, 36, 68, 48);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.strokeRect(46, 36, 68, 48);
    ctx.strokeRect(910, 36, 68, 48);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WAP-7  ·  30418  ·  NORTH CENTRAL', 512, 156);

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 12b. WAP-4 Crimson / Cream AI Locomotive Texture
  const wap4LocoSide = (() => {
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(0, 128, 1024, 44);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 198, 1024, 58);
    for (let x = 220; x <= 740; x += 72) {
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(x, 38, 48, 66);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(x + 4, 44, 40, 6);
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(46, 36, 68, 48);
    ctx.fillRect(910, 36, 68, 48);
    ctx.fillStyle = '#7f1d1d';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WAP-4  ·  22694  ·  JHANSI SHED', 512, 159);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 12c. WAG-9 Freight Electric Locomotive Texture (Dark Green + Yellow Stripe)
  const wag9LocoSide = (() => {
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#14532d';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 122, 1024, 34);
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 194, 1024, 62);
    for (let x = 210; x <= 760; x += 68) {
      ctx.fillStyle = '#052e16';
      ctx.fillRect(x, 36, 48, 62);
    }
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(44, 34, 66, 48);
    ctx.fillRect(914, 34, 66, 48);
    ctx.fillStyle = '#052e16';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('WAG-9H  ·  31284  ·  FREIGHT', 512, 148);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13. Sleek Modern Express Passenger Coach Side Texture with real see-through Window Cutouts
  const coachSide = (() => {
    const [c, ctx] = makeCanvas(1024, 256);
    // Pearl-grey upper body + slate window band + crisp red lower pinstripe
    ctx.fillStyle = '#d5dbe2';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(0, 0, 1024, 34);
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, 62, 1024, 86);
    ctx.fillStyle = '#c81e2b';
    ctx.fillRect(0, 188, 1024, 14);
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 206, 1024, 50);

    // Door bays (recessed open doorways — sliding red double doors animate separately)
    for (const dx of [24, 944]) {
      ctx.clearRect(dx + 4, 32, 48, 174);
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(dx + 2, 30, 52, 178);
    }

    // Real transparent window cutouts (see interior seats from outside, look outside from interior!)
    for (let i = 0; i < 8; i++) {
      const wx = 108 + i * 102;
      ctx.clearRect(wx + 4, 71, 78, 68);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 4;
      ctx.strokeRect(wx + 2, 69, 82, 72);
    }

    // Class & coach markings
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('2', 124, 174);
    ctx.fillText('2', 900, 174);
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    ctx.fillText('EXPRESS  24108-AC   160 KM/H', 512, 173);

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13-alt. Blue/Silver Shatabdi AI Passenger Coach Livery
  const shatabdiCoachSide = (() => {
    const [c, ctx] = makeCanvas(1024, 256);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, 1024, 38);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 62, 1024, 86);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(0, 176, 1024, 28);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 206, 1024, 50);
    for (let i = 0; i < 8; i++) {
      const wx = 108 + i * 102;
      ctx.fillStyle = '#1e3a5f';
      ctx.fillRect(wx + 4, 71, 78, 68);
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 3;
      ctx.strokeRect(wx + 2, 69, 82, 72);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SHATABDI EXPRESS  ·  EXECUTIVE AC', 512, 196);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13-freight. BOXN Oxide Red Corrugated Freight Wagon Side Texture
  const freightWagonSide = (() => {
    const [c, ctx] = makeCanvas(512, 192);
    ctx.fillStyle = '#7c2d12';
    ctx.fillRect(0, 0, 512, 192);
    for (let x = 24; x < 488; x += 48) {
      ctx.fillStyle = '#5c1f0c';
      ctx.fillRect(x, 8, 12, 168);
      ctx.fillStyle = '#9a3412';
      ctx.fillRect(x + 12, 8, 6, 168);
    }
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 20px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('BOXNHL  ·  IR FREIGHT  ·  68T', 256, 104);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13a. Coach Interior Destination & Seat Display Texture
  const coachInfoBoard = (() => {
    const [c, ctx] = makeCanvas(512, 128);
    ctx.fillStyle = '#09111a';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = '#fde047';
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px "JetBrains Mono", monospace';
    ctx.fillText('12002  AGRA  ->  JHANSI', 256, 52);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px "Outfit", sans-serif';
    ctx.fillText('CHAIR CAR  ·  SEATS 1 - 72  ·  WELCOME', 256, 94);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13b. Red/White Striped Signal Pole Texture
  const signalPoleStripe = (() => {
    const [c, ctx] = makeCanvas(64, 512);
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = (y / 64) % 2 === 0 ? '#dc2626' : '#f1f5f9';
      ctx.fillRect(0, y, 64, 64);
    }
    const tex = configureColorTexture(c, maxAnisotropy, 1, 2);
    return track(tex);
  })();

  // 13c. Indian Railways W/L (Whistle for Level Crossing) Board
  const whistleBoard = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 14;
    ctx.strokeRect(10, 10, 236, 236);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 84px "Outfit", sans-serif';
    ctx.fillText('W/L', 128, 104);
    ctx.font = 'bold 42px "Noto Sans Devanagari", sans-serif';
    ctx.fillText('सीटी', 128, 186);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 13d. Two-Lane Asphalt Road Texture
  const roadAsphalt = (() => {
    const [c, ctx] = makeCanvas(512, 256);
    ctx.fillStyle = '#333b44';
    ctx.fillRect(0, 0, 512, 256);
    const rand = seededRandom(808);
    for (let i = 0; i < 1800; i++) {
      const s = 42 + Math.floor(rand() * 26);
      ctx.fillStyle = `rgb(${s},${s + 3},${s + 6})`;
      ctx.fillRect(rand() * 512, rand() * 256, 3, 3);
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 14, 512, 8);
    ctx.fillRect(0, 234, 512, 8);
    ctx.fillStyle = '#facc15';
    for (let x = 16; x < 512; x += 64) {
      ctx.fillRect(x, 123, 34, 10);
    }
    return track(configureColorTexture(c, maxAnisotropy, 6, 1));
  })();

  // 13e. River & Pond Water Surface Ripple Texture
  const waterRipple = (() => {
    const [c, ctx] = makeCanvas(256, 256);
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#0f5c78');
    grad.addColorStop(0.5, '#197592');
    grad.addColorStop(1, '#0e4d64');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.25)';
    ctx.lineWidth = 2;
    for (let y = 12; y < 256; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(64, y - 6, 192, y + 6, 256, y);
      ctx.stroke();
    }
    return track(configureColorTexture(c, maxAnisotropy, 6, 6));
  })();

  // 14. Soft Radial Contact Shadow
  const contactShadow = (() => {
    const [c, ctx] = makeCanvas(128, 128);
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return track(tex);
  })();

  // 15. Cab Instrument Analog Dials (Speedometer, Power %, Brake Pressure BAR)
  const makeDialTex = (
    title: string,
    unit: string,
    minVal: number,
    maxVal: number,
    step: number,
    redStart?: number
  ): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(128, 128, 124, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 8;
    ctx.stroke();

    const startAng = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;

    if (redStart !== undefined) {
      const redFrac = (redStart - minVal) / (maxVal - minVal);
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(128, 128, 102, startAng + redFrac * sweep, startAng + sweep);
      ctx.stroke();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ticks = Math.round((maxVal - minVal) / step);
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const a = startAng + frac * sweep;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(128 + cos * 92, 128 + sin * 92);
      ctx.lineTo(128 + cos * 110, 128 + sin * 110);
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 17px "JetBrains Mono", monospace';
      ctx.fillText(
        String(minVal + i * step),
        128 + cos * 72,
        128 + sin * 72
      );
    }

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 15px "Outfit", sans-serif';
    ctx.fillText(title, 128, 174);
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.fillText(unit, 128, 196);

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  };

  const speedometerDial = makeDialTex('SPEED', 'KM/H', 0, 140, 20, 110);
  const powerDial = makeDialTex('TRACTION', '% PWR', 0, 100, 20);
  const pressureDial = makeDialTex('BRAKE CYL', 'BAR', 0, 6, 1, 5);

  // 16. Platform Stopping Marker ("STOP")
  const stopBoard = (() => {
    const [c, ctx] = makeCanvas(256, 128);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 54px "Outfit", sans-serif';
    ctx.fillText('STOP', 128, 52);
    ctx.font = 'bold 26px "Noto Sans Devanagari", sans-serif';
    ctx.fillText('रुकिए · इंजन', 128, 98);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  const speedLimitTex = (kmh: number): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(256, 256);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.fillStyle = '#111111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 92px "JetBrains Mono", monospace';
    ctx.fillText(String(kmh), 128, 114);
    ctx.font = 'bold 28px "Outfit", sans-serif';
    ctx.fillText('KM/H', 128, 182);
    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  };

  // 17. Cab Center ETCS / Speedometer MFD (matches Reference #4)
  const cabScreenCenter = (() => {
    const [c, ctx] = makeCanvas(512, 384);
    ctx.fillStyle = '#071124';
    ctx.fillRect(0, 0, 512, 384);
    ctx.strokeStyle = '#1e3a5f';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 496, 368);

    // Circular digital speedometer ring
    ctx.strokeStyle = '#1e40af';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(180, 175, 116, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(180, 175, 102, Math.PI * 0.75, Math.PI * 2.25);
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    for (let v = 0; v <= 140; v += 20) {
      const a = Math.PI * 0.75 + (v / 140) * Math.PI * 1.5;
      ctx.fillText(String(v), 180 + Math.cos(a) * 80, 180 + Math.sin(a) * 80);
    }

    // Right side ETCS route & gradient bars
    ctx.fillStyle = '#0f1f3d';
    ctx.fillRect(326, 26, 162, 310);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(326, 26, 162, 310);
    ctx.fillStyle = '#93c5fd';
    ctx.textAlign = 'left';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.fillText('LINE: 25 kV AC', 338, 52);
    ctx.fillText('SIG : ACTIVE', 338, 78);
    ctx.fillText('PANT: UP', 338, 104);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(342, 130, 14, 180);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(374, 130, 96, 180);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(382, 240, 80, 6);

    // Bottom soft-key labels
    ctx.fillStyle = '#172554';
    ctx.fillRect(16, 336, 480, 32);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('MAIN   |   ETCS   |   DATA   |   ALERTS', 256, 356);

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 18. Cab Right Traction & Diagnostics MFD
  const cabScreenRight = (() => {
    const [c, ctx] = makeCanvas(512, 384);
    ctx.fillStyle = '#080e1a';
    ctx.fillRect(0, 0, 512, 384);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 496, 368);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    ctx.fillText('TRACTION & PNEUMATICS', 24, 38);

    for (let i = 0; i < 4; i++) {
      const bx = 42 + i * 74;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(bx, 68, 42, 180);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(bx + 4, 152, 34, 92);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = 'bold 13px "JetBrains Mono", monospace';
      ctx.fillText(`TM${i + 1}`, bx + 8, 270);
    }

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(346, 68, 140, 180);
    ctx.fillStyle = '#22c55e';
    ctx.fillText('BP: 5.0 BAR', 358, 104);
    ctx.fillStyle = '#f59e0b';
    ctx.fillText('BC: ACTIVE', 358, 140);
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('MR: 8.2 BAR', 358, 176);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText('V : 25.4 kV', 358, 212);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(24, 304, 464, 52);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 15px "JetBrains Mono", monospace';
    ctx.fillText('AGC -> JHS  ·  EXP 12002  ·  READY', 42, 336);

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  // 19. Cab Left Timetable & Radio MFD (Interactive Timetable Screen)
  const cabScreenLeft = (() => {
    const [c, ctx] = makeCanvas(512, 384);
    ctx.fillStyle = '#07131e';
    ctx.fillRect(0, 0, 512, 384);
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, 496, 368);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 18px "Outfit", sans-serif';
    ctx.fillText('SCHEDULE & DISPATCHER LOG', 24, 42);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    ctx.fillText('TAP TO OPEN FULL 5-STATION TIMETABLE', 24, 68);

    const rows = [
      '01  AGRA CENTRAL    DEP 10:00  PF 1',
      '02  DHOLPUR JN.     ARR 10:03  PF 1',
      '03  MORENA          ARR 10:07  PF 2',
      '04  GWALIOR JN.     ARR 10:11  PF 1',
      '05  JHANSI JN.      ARR 10:15  PF 1',
    ];
    rows.forEach((r, idx) => {
      const y = 112 + idx * 46;
      ctx.fillStyle = idx === 0 ? '#0c4a6e' : '#0f172a';
      ctx.fillRect(24, y - 24, 464, 36);
      ctx.fillStyle = idx === 0 ? '#fde047' : '#e2e8f0';
      ctx.font = 'bold 15px "JetBrains Mono", monospace';
      ctx.fillText(r, 36, y);
    });

    const tex = configureColorTexture(c, maxAnisotropy, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return track(tex);
  })();

  return {
    ballast,
    ballastBump,
    sleeper,
    grass,
    platformFloor,
    platformRoughness,
    platformCoping,
    tactileYellow,
    canopyBlue,
    stationWall,
    stationDoor,
    stationBoardMain,
    stationBoards,
    platformSign1,
    platformSign2,
    platformSigns,
    waitingHallSign,
    waterBoothSign,
    shopTeaSign,
    shopFoodSign,
    shopBookSign,
    ticketCounterSign,
    ledTrainDisplay,
    clockFace,
    locoSide,
    wap4LocoSide,
    wag9LocoSide,
    coachSide,
    shatabdiCoachSide,
    freightWagonSide,
    coachInfoBoard,
    signalPoleStripe,
    whistleBoard,
    roadAsphalt,
    waterRipple,
    contactShadow,
    speedometerDial,
    powerDial,
    pressureDial,
    cabScreenCenter,
    cabScreenRight,
    cabScreenLeft,
    stopBoard,
    speedLimitTex,
    dispose: () => {
      for (const tex of allTextures) {
        tex.dispose();
      }
    },
  };
}
