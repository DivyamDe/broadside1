import * as THREE from 'three';

export interface TextureBundle {
  woodAlbedo: THREE.Texture;
  woodNormal: THREE.DataTexture;
  woodRoughness: THREE.DataTexture;
  hullAlbedo: THREE.Texture;
  hullNormal: THREE.DataTexture;
  hullRoughness: THREE.DataTexture;
  deckAlbedo: THREE.Texture;
  deckNormal: THREE.DataTexture;
  deckRoughness: THREE.DataTexture;
  sailAlbedo: THREE.Texture;
  sailNormal: THREE.DataTexture;
  stoneAlbedo: THREE.Texture;
  stoneNormal: THREE.DataTexture;
  stoneRoughness: THREE.DataTexture;
  roofAlbedo: THREE.Texture;
  roofNormal: THREE.DataTexture;
  sandAlbedo: THREE.Texture;
  sandNormal: THREE.DataTexture;
  rockAlbedo: THREE.Texture;
  rockNormal: THREE.DataTexture;
  grassAlbedo: THREE.Texture;
  grassNormal: THREE.DataTexture;
  palmBarkAlbedo: THREE.Texture;
  palmBarkNormal: THREE.DataTexture;
  ironAlbedo: THREE.Texture;
  ironNormal: THREE.DataTexture;
  ironRoughness: THREE.DataTexture;
  oceanAlbedo: THREE.Texture;
  oceanNormal: THREE.DataTexture;
  skyTexture: THREE.Texture;
  metalNormal: THREE.DataTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

const REAL_TEXTURE_URLS = {
  wood: '/src__assets__images__tex_oak_planks_1797158474248.jpg',
  stone: '/src__assets__images__tex_stone_masonry_1797158476076.jpg',
  sand: '/src__assets__images__tex_beach_sand_1797158474826.jpg',
  rock: '/src__assets__images__tex_cliff_rock_1797158476496.jpg',
  sail: '/src__assets__images__tex_sail_canvas_1797158477330.jpg',
  cannonIron: '/src__assets__images__tex_cannon_iron_1797158764107.jpg',
  grass: '/src__assets__images__tex_island_foliage_1797158765248.jpg',
  oceanWater: '/src__assets__images__tex_ocean_water_1797159247292.jpg',
  deckTeak: '/src__assets__images__tex_ship_deck_teak_1797159246888.jpg',
  tarredHull: '/src__assets__images__tex_tarred_hull_wood_1797159247481.jpg',
  terracotta: '/src__assets__images__tex_terracotta_roof_1797159247445.jpg',
  palmBark: '/src__assets__images__tex_palm_bark_1797159250251.jpg',
  skyPanorama: '/src__assets__images__tex_sky_panorama_1797159249908.jpg',
} as const;

function hash2d(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmTileable(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * smoothNoise(u * freq, v * freq, freq, seed + i * 17);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function computeNormalDataInto(
  height: Float32Array,
  size: number,
  strength: number,
  outData: Uint8Array
): void {
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const tl = height[ym * size + xm];
      const t = height[ym * size + x];
      const tr = height[ym * size + xp];
      const l = height[y * size + xm];
      const r = height[y * size + xp];
      const bl = height[yp * size + xm];
      const b = height[yp * size + x];
      const br = height[yp * size + xp];

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;

      const idx = (y * size + x) * 4;
      outData[idx] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      outData[idx + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      outData[idx + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      outData[idx + 3] = 255;
    }
  }
}

function normalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
  anisotropy: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  computeNormalDataInto(height, size, strength, data);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function roughnessFromHeight(
  values: Float32Array,
  size: number,
  anisotropy: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(values[i] * 255)));
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function createCanvasAlbedo(
  size: number,
  anisotropy: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Loads a real raster texture into an existing CanvasTexture slot and derives
 * matching pixel-accurate normal & optional roughness maps in place!
 */
function hydrateRealPbrTexture(
  url: string,
  albedoTex: THREE.CanvasTexture,
  normalTex: THREE.DataTexture,
  normalStrength: number,
  roughnessTex?: THREE.DataTexture,
  roughBase = 0.65,
  roughRange = 0.25,
  targetRes = 768
): void {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const albedoCanvas = albedoTex.image as HTMLCanvasElement;
    albedoCanvas.width = targetRes;
    albedoCanvas.height = targetRes;
    const aCtx = albedoCanvas.getContext('2d');
    if (!aCtx) return;
    aCtx.drawImage(img, 0, 0, targetRes, targetRes);
    albedoTex.needsUpdate = true;

    // Sample down to 256x256 for fast Sobel tangent-space normal & roughness derivation
    const nSize = normalTex.image.width;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = nSize;
    sampleCanvas.height = nSize;
    const sCtx = sampleCanvas.getContext('2d');
    if (!sCtx) return;
    sCtx.drawImage(img, 0, 0, nSize, nSize);
    const pixels = sCtx.getImageData(0, 0, nSize, nSize).data;

    const heights = new Float32Array(nSize * nSize);
    for (let i = 0; i < nSize * nSize; i++) {
      const lum =
        (pixels[i * 4] * 0.299 + pixels[i * 4 + 1] * 0.587 + pixels[i * 4 + 2] * 0.114) / 255;
      heights[i] = lum;
    }

    computeNormalDataInto(heights, nSize, normalStrength, normalTex.image.data as Uint8Array);
    normalTex.needsUpdate = true;

    if (roughnessTex) {
      const rData = roughnessTex.image.data as Uint8Array;
      for (let i = 0; i < nSize * nSize; i++) {
        // Darker crevices = rougher; raised surfaces = slightly smoother
        const val = Math.max(
          0,
          Math.min(255, Math.round((roughBase + (1 - heights[i]) * roughRange) * 255))
        );
        rData[i * 4] = val;
        rData[i * 4 + 1] = val;
        rData[i * 4 + 2] = val;
        rData[i * 4 + 3] = 255;
      }
      roughnessTex.needsUpdate = true;
    }
  };
  img.src = url;
}

export function createProceduralTextureBundle(renderer: THREE.WebGLRenderer): TextureBundle {
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texSize = 256;

  // 1. OAK DECK & HULL PLANKING (Instant procedural base + hydrated with real oak plank JPG)
  const woodHeight = new Float32Array(texSize * texSize);
  const woodRough = new Float32Array(texSize * texSize);
  const woodAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    const img = ctx.createImageData(texSize, texSize);
    for (let y = 0; y < texSize; y++) {
      for (let x = 0; x < texSize; x++) {
        const idx = y * texSize + x;
        const g = fbmTileable((x / texSize) * 2, (y / texSize) * 12, 6, 3, 17);
        woodHeight[idx] = 0.5 + g * 0.35;
        woodRough[idx] = 0.6 + g * 0.25;
        img.data[idx * 4] = Math.round(138 + g * 38);
        img.data[idx * 4 + 1] = Math.round(92 + g * 28);
        img.data[idx * 4 + 2] = Math.round(52 + g * 18);
        img.data[idx * 4 + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  woodAlbedo.repeat.set(0.45, 0.45);
  const woodNormal = normalFromHeight(woodHeight, texSize, 2.8, anisotropy);
  woodNormal.repeat.set(0.45, 0.45);
  const woodRoughness = roughnessFromHeight(woodRough, texSize, anisotropy);
  woodRoughness.repeat.set(0.45, 0.45);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.wood, woodAlbedo, woodNormal, 3.0, woodRoughness, 0.55, 0.35);

  // 2. WOVEN MARITIME SAIL CANVAS
  const sailHeight = new Float32Array(texSize * texSize);
  const sailAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#EAE4D7';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) sailHeight[i] = 0.5;
  });
  sailAlbedo.repeat.set(1.5, 1.5);
  const sailNormal = normalFromHeight(sailHeight, texSize, 2.0, anisotropy);
  sailNormal.repeat.set(1.5, 1.5);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.sail, sailAlbedo, sailNormal, 2.2);

  // 3. WEATHERED LIMESTONE FORTRESS MASONRY
  const stoneHeight = new Float32Array(texSize * texSize);
  const stoneRough = new Float32Array(texSize * texSize);
  const stoneAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#9D9382';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) {
      stoneHeight[i] = 0.5;
      stoneRough[i] = 0.8;
    }
  });
  stoneAlbedo.repeat.set(2, 1.5);
  const stoneNormal = normalFromHeight(stoneHeight, texSize, 3.4, anisotropy);
  stoneNormal.repeat.set(2, 1.5);
  const stoneRoughness = roughnessFromHeight(stoneRough, texSize, anisotropy);
  stoneRoughness.repeat.set(2, 1.5);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.stone, stoneAlbedo, stoneNormal, 3.6, stoneRoughness, 0.65, 0.3);

  // 4. COASTAL BEACH SAND
  const sandHeight = new Float32Array(texSize * texSize);
  const sandAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#DFC48C';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) sandHeight[i] = 0.5;
  });
  sandAlbedo.repeat.set(3.5, 3.5);
  const sandNormal = normalFromHeight(sandHeight, texSize, 2.2, anisotropy);
  sandNormal.repeat.set(3.5, 3.5);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.sand, sandAlbedo, sandNormal, 2.4);

  // 5. VOLCANIC CLIFF ROCK & MOSS
  const rockHeight = new Float32Array(texSize * texSize);
  const rockAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#4C5849';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) rockHeight[i] = 0.5;
  });
  rockAlbedo.repeat.set(3, 3);
  const rockNormal = normalFromHeight(rockHeight, texSize, 3.4, anisotropy);
  rockNormal.repeat.set(3, 3);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.rock, rockAlbedo, rockNormal, 3.6);

  // 5B. COASTAL ISLAND GRASS & FOLIAGE MEADOW
  const grassHeight = new Float32Array(texSize * texSize);
  const grassAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#3B6E3A';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) grassHeight[i] = 0.5;
  });
  grassAlbedo.repeat.set(3, 3);
  const grassNormal = normalFromHeight(grassHeight, texSize, 2.5, anisotropy);
  grassNormal.repeat.set(3, 3);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.grass, grassAlbedo, grassNormal, 2.8);

  // 5C. FORGED CAST-IRON NAVAL CANNON METAL
  const ironHeight = new Float32Array(texSize * texSize);
  const ironRough = new Float32Array(texSize * texSize);
  const ironAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#2B323B';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) {
      ironHeight[i] = 0.5;
      ironRough[i] = 0.34;
    }
  });
  ironAlbedo.repeat.set(1.5, 1.5);
  const ironNormal = normalFromHeight(ironHeight, texSize, 2.6, anisotropy);
  ironNormal.repeat.set(1.5, 1.5);
  const ironRoughness = roughnessFromHeight(ironRough, texSize, anisotropy);
  ironRoughness.repeat.set(1.5, 1.5);
  hydrateRealPbrTexture(
    REAL_TEXTURE_URLS.cannonIron,
    ironAlbedo,
    ironNormal,
    2.8,
    ironRoughness,
    0.22,
    0.35
  );

  // 1B. DARK TARRED NAVAL FRIGATE HULL PLANKING
  const hullHeight = new Float32Array(texSize * texSize);
  const hullRough = new Float32Array(texSize * texSize);
  const hullAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#312924';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) {
      hullHeight[i] = 0.5;
      hullRough[i] = 0.72;
    }
  });
  hullAlbedo.repeat.set(1.2, 1.2);
  const hullNormal = normalFromHeight(hullHeight, texSize, 3.2, anisotropy);
  hullNormal.repeat.set(1.2, 1.2);
  const hullRoughness = roughnessFromHeight(hullRough, texSize, anisotropy);
  hullRoughness.repeat.set(1.2, 1.2);
  hydrateRealPbrTexture(
    REAL_TEXTURE_URLS.tarredHull,
    hullAlbedo,
    hullNormal,
    3.5,
    hullRoughness,
    0.58,
    0.34
  );

  // 1C. SCRUBBED GOLDEN TEAK SHIP DECK PLANKS
  const deckHeight = new Float32Array(texSize * texSize);
  const deckRough = new Float32Array(texSize * texSize);
  const deckAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#C99864';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) {
      deckHeight[i] = 0.5;
      deckRough[i] = 0.66;
    }
  });
  deckAlbedo.repeat.set(0.55, 0.55);
  const deckNormal = normalFromHeight(deckHeight, texSize, 2.8, anisotropy);
  deckNormal.repeat.set(0.55, 0.55);
  const deckRoughness = roughnessFromHeight(deckRough, texSize, anisotropy);
  deckRoughness.repeat.set(0.55, 0.55);
  hydrateRealPbrTexture(
    REAL_TEXTURE_URLS.deckTeak,
    deckAlbedo,
    deckNormal,
    3.1,
    deckRoughness,
    0.52,
    0.32
  );

  // 3B. MEDITERRANEAN TERRACOTTA ROOF TILES
  const roofHeight = new Float32Array(texSize * texSize);
  const roofAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#B85A3B';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) roofHeight[i] = 0.5;
  });
  roofAlbedo.repeat.set(2.5, 2.0);
  const roofNormal = normalFromHeight(roofHeight, texSize, 3.2, anisotropy);
  roofNormal.repeat.set(2.5, 2.0);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.terracotta, roofAlbedo, roofNormal, 3.5);

  // 5D. TROPICAL COCONUT PALM TRUNK BARK
  const palmHeight = new Float32Array(texSize * texSize);
  const palmBarkAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#735844';
    ctx.fillRect(0, 0, texSize, texSize);
    for (let i = 0; i < texSize * texSize; i++) palmHeight[i] = 0.5;
  });
  palmBarkAlbedo.repeat.set(2.2, 1.4);
  const palmBarkNormal = normalFromHeight(palmHeight, texSize, 3.2, anisotropy);
  palmBarkNormal.repeat.set(2.2, 1.4);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.palmBark, palmBarkAlbedo, palmBarkNormal, 3.6);

  // 6. REAL SUNLIT OCEAN WATER ALBEDO & WAVE NORMAL MAP
  const oceanHeight = new Float32Array(texSize * texSize);
  for (let y = 0; y < texSize; y++) {
    for (let x = 0; x < texSize; x++) {
      const u = (x / texSize) * Math.PI * 2;
      const v = (y / texSize) * Math.PI * 2;
      const w1 = Math.sin(u * 2 + v * 3) * 0.35;
      const w2 = Math.cos(u * 5 - v * 2) * 0.25;
      const w3 = Math.sin(u * 7 + v * 6) * 0.16;
      const w4 = fbmTileable(x / texSize, y / texSize, 8, 3, 307) * 0.45;
      oceanHeight[y * texSize + x] = 0.5 + (w1 + w2 + w3) * 0.35 + w4 * 0.4;
    }
  }
  const oceanAlbedo = createCanvasAlbedo(texSize, anisotropy, (ctx) => {
    ctx.fillStyle = '#0F5A80';
    ctx.fillRect(0, 0, texSize, texSize);
  });
  oceanAlbedo.repeat.set(64, 64);
  const oceanNormal = normalFromHeight(oceanHeight, texSize, 2.8, anisotropy);
  oceanNormal.repeat.set(64, 64);
  hydrateRealPbrTexture(REAL_TEXTURE_URLS.oceanWater, oceanAlbedo, oceanNormal, 3.0);

  // 6B. PHOTOREALISTIC MARITIME SKY PANORAMA
  const skyLoader = new THREE.TextureLoader();
  const skyTexture = skyLoader.load(REAL_TEXTURE_URLS.skyPanorama);
  skyTexture.colorSpace = THREE.SRGBColorSpace;
  skyTexture.wrapS = THREE.RepeatWrapping;
  skyTexture.wrapT = THREE.ClampToEdgeWrapping;

  // 7. BRUSHED METAL NORMAL MAP
  const metalHeight = new Float32Array(texSize * texSize);
  for (let y = 0; y < texSize; y++) {
    const streak = hash2d(0, y, 88) * 0.35;
    for (let x = 0; x < texSize; x++) {
      metalHeight[y * texSize + x] = streak + fbmTileable(x / texSize, y / texSize, 4, 2, 99) * 0.25;
    }
  }
  const metalNormal = normalFromHeight(metalHeight, texSize, 1.3, anisotropy);

  // 8. SOFT RADIAL CONTACT / WAKE SHADOW TEXTURE
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const shCtx = shadowCanvas.getContext('2d')!;
  const grad = shCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
  grad.addColorStop(0, 'rgba(6, 20, 34, 0.55)');
  grad.addColorStop(0.55, 'rgba(186, 230, 253, 0.22)');
  grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.needsUpdate = true;

  return {
    woodAlbedo,
    woodNormal,
    woodRoughness,
    hullAlbedo,
    hullNormal,
    hullRoughness,
    deckAlbedo,
    deckNormal,
    deckRoughness,
    sailAlbedo,
    sailNormal,
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    roofAlbedo,
    roofNormal,
    sandAlbedo,
    sandNormal,
    rockAlbedo,
    rockNormal,
    grassAlbedo,
    grassNormal,
    palmBarkAlbedo,
    palmBarkNormal,
    ironAlbedo,
    ironNormal,
    ironRoughness,
    oceanAlbedo,
    oceanNormal,
    skyTexture,
    metalNormal,
    contactShadow,
    dispose: () => {
      woodAlbedo.dispose();
      woodNormal.dispose();
      woodRoughness.dispose();
      hullAlbedo.dispose();
      hullNormal.dispose();
      hullRoughness.dispose();
      deckAlbedo.dispose();
      deckNormal.dispose();
      deckRoughness.dispose();
      sailAlbedo.dispose();
      sailNormal.dispose();
      stoneAlbedo.dispose();
      stoneNormal.dispose();
      stoneRoughness.dispose();
      roofAlbedo.dispose();
      roofNormal.dispose();
      sandAlbedo.dispose();
      sandNormal.dispose();
      rockAlbedo.dispose();
      rockNormal.dispose();
      grassAlbedo.dispose();
      grassNormal.dispose();
      palmBarkAlbedo.dispose();
      palmBarkNormal.dispose();
      ironAlbedo.dispose();
      ironNormal.dispose();
      ironRoughness.dispose();
      oceanAlbedo.dispose();
      oceanNormal.dispose();
      skyTexture.dispose();
      metalNormal.dispose();
      contactShadow.dispose();
    },
  };
}
