import * as THREE from 'three';
import { IslandObstacle, MAELSTROM_X, MAELSTROM_Y, PowerupKind } from './src__shared__gameTypes.ts';
import { TextureBundle } from './src__game__threeTextures.ts';

export const WORLD_SCALE = 0.08;

export interface ShipModelHandles {
  root: THREE.Group;
  hullGroup: THREE.Group;
  turretGroup: THREE.Group;
  cannonBarrel: THREE.Object3D;
  muzzleFlashMesh: THREE.Mesh;
  flagMesh: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  wakeMesh: THREE.Mesh;
  sailMaterial: THREE.MeshPhysicalMaterial;
  hullMaterial: THREE.MeshStandardMaterial;
  flashMaterials: THREE.MeshStandardMaterial[];
  baseColors: THREE.Color[];
  dispose: () => void;
}

export interface IslandModelHandles {
  group: THREE.Group;
  beaconGroup: THREE.Group | null;
  dispose: () => void;
}

export interface SeagullHandles {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  orbitX: number;
  orbitZ: number;
  radius: number;
  speed: number;
  phase: number;
  altitude: number;
  dispose: () => void;
}

function createShipHullShape(length: number, width: number): THREE.Shape {
  const halfL = length / 2;
  const halfW = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(halfL, 0);
  shape.quadraticCurveTo(halfL * 0.42, halfW, -halfL * 0.65, halfW * 0.82);
  shape.lineTo(-halfL, halfW * 0.56);
  shape.lineTo(-halfL, -halfW * 0.56);
  shape.lineTo(-halfL * 0.65, -halfW * 0.82);
  shape.quadraticCurveTo(halfL * 0.42, -halfW, halfL, 0);
  return shape;
}

/**
 * Builds an authentic curved 3D wooden frigate hull facing +X using longitudinal
 * stations from stern transom (-2.25) to sharp cutwater bow (+2.38).
 */
function createLoftedHullGeometry(): THREE.BufferGeometry {
  const segsU = 18;
  // Profile fractions around cross-section: port top -> port bilge -> keel -> stbd bilge -> stbd top
  const profileT = [0, 1, 2, 3, 4, 5, 6];
  const cols = profileT.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segsU; i++) {
    const u = i / segsU; // 0 = stern, 1 = bow
    const x = -2.25 + u * 4.63;

    // Hull beam curve: wide stern transom, full midbody, pinched sharp bow
    let halfW: number;
    if (u < 0.45) {
      const t = u / 0.45;
      halfW = THREE.MathUtils.lerp(0.68, 1.18, Math.sin(t * Math.PI * 0.5));
    } else {
      const t = (u - 0.45) / 0.55;
      halfW = 1.18 * Math.pow(1 - t, 0.72) + 0.025;
    }

    // Sheer deck line rises gracefully toward quarterdeck (stern) and forecastle (bow)
    const sternRise = Math.pow(Math.max(0, 1 - u / 0.34), 1.6) * 0.34;
    const bowRise = Math.pow(Math.max(0, (u - 0.65) / 0.35), 1.5) * 0.28;
    const gunwaleY = 1.06 + sternRise + bowRise;

    // Keel rises slightly at the bow stem cutwater
    const keelLift = Math.pow(Math.max(0, (u - 0.72) / 0.28), 1.8) * 0.52;
    const keelY = -0.18 + keelLift;
    const midY = keelY + (gunwaleY - keelY) * 0.52;
    const lowY = keelY + (gunwaleY - keelY) * 0.2;

    const ringPts: [number, number][] = [
      [-halfW * 0.92, gunwaleY], // 0: port gunwale
      [-halfW * 1.0, midY],      // 1: port mid-flare
      [-halfW * 0.56, lowY],     // 2: port bilge
      [0, keelY],                // 3: center keel
      [halfW * 0.56, lowY],      // 4: starboard bilge
      [halfW * 1.0, midY],       // 5: starboard mid-flare
      [halfW * 0.92, gunwaleY],  // 6: starboard gunwale
    ];

    for (let j = 0; j < cols; j++) {
      const [z, y] = ringPts[j];
      positions.push(x, y, z);
      // Longitudinal plank UVs along X and girth V
      uvs.push(u * 2.4, (j / (cols - 1)) * 1.6);
    }
  }

  for (let i = 0; i < segsU; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, c);
      indices.push(a, c, d);
    }
  }

  // Cap flat stern transom at i = 0
  const sternCenterIdx = positions.length / 3;
  positions.push(-2.25, 0.72, 0);
  uvs.push(0, 0.5);
  for (let j = 0; j < cols - 1; j++) {
    indices.push(sternCenterIdx, j, j + 1);
  }
  // Close top edge of stern transom
  indices.push(sternCenterIdx, cols - 1, 0);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createShipModel(
  colorHex: string,
  accentHex: string,
  textures: TextureBundle
): ShipModelHandles {
  const root = new THREE.Group();
  const hullGroup = new THREE.Group();
  root.add(hullGroup);

  const disposables: Array<{ dispose: () => void }> = [];

  const hullMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(1.65, 1.65),
    roughnessMap: textures.hullRoughness,
    color: new THREE.Color('#DEDAD3'),
    roughness: 0.78,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    map: textures.deckAlbedo,
    normalMap: textures.deckNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.deckRoughness,
    color: new THREE.Color('#F2E9DC'),
    roughness: 0.68,
    metalness: 0.04,
  });
  const darkTimberMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    color: new THREE.Color('#8A7968'),
    roughness: 0.84,
    metalness: 0.06,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    normalMap: textures.metalNormal,
    color: new THREE.Color('#E3B14B'),
    roughness: 0.22,
    metalness: 0.9,
  });
  const castIronMat = new THREE.MeshStandardMaterial({
    map: textures.ironAlbedo,
    normalMap: textures.ironNormal,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughnessMap: textures.ironRoughness,
    color: new THREE.Color('#525E6E'),
    roughness: 0.34,
    metalness: 0.88,
  });
  const boreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#090D12'),
    roughness: 0.92,
    metalness: 0.1,
  });
  const ropeMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#C8AA7D'),
    transparent: true,
    opacity: 0.85,
  });
  const sailMat = new THREE.MeshPhysicalMaterial({
    map: textures.sailAlbedo,
    normalMap: textures.sailNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    color: new THREE.Color(colorHex),
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.45,
    sheenColor: new THREE.Color(accentHex),
    side: THREE.DoubleSide,
  });
  const jibMat = new THREE.MeshPhysicalMaterial({
    map: textures.sailAlbedo,
    normalMap: textures.sailNormal,
    color: new THREE.Color(accentHex),
    roughness: 0.84,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FEF08A'),
    emissive: new THREE.Color('#F59E0B'),
    emissiveIntensity: 1.9,
    roughness: 0.2,
    metalness: 0.1,
  });

  disposables.push(
    hullMat,
    deckMat,
    darkTimberMat,
    brassMat,
    castIronMat,
    boreMat,
    ropeMat,
    sailMat,
    jibMat,
    lanternMat
  );

  // 1. Lofted Curved Wooden Frigate Hull
  const hullGeo = createLoftedHullGeometry();
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hullGroup.add(hullMesh);
  disposables.push(hullGeo);

  // Dark timber gunwale rails wrapping port & starboard sheer
  const gunwaleShape = createShipHullShape(4.48, 2.26);
  const gunwalePoints = gunwaleShape.getPoints(20);
  const railCurvePts = gunwalePoints.map((p) => {
    const u = (p.x + 2.24) / 4.48;
    const sternRise = Math.pow(Math.max(0, 1 - u / 0.34), 1.6) * 0.34;
    const bowRise = Math.pow(Math.max(0, (u - 0.65) / 0.35), 1.5) * 0.28;
    return new THREE.Vector3(p.x, 1.07 + sternRise + bowRise, p.y * 0.92);
  });
  const railCurve = new THREE.CatmullRomCurve3(railCurvePts, true);
  const railGeo = new THREE.TubeGeometry(railCurve, 32, 0.065, 6, true);
  const railMesh = new THREE.Mesh(railGeo, darkTimberMat);
  railMesh.castShadow = true;
  hullGroup.add(railMesh);
  disposables.push(railGeo);

  // 2. Inset Oak Plank Main Deck
  const deckShape = createShipHullShape(4.05, 1.88);
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.14,
    bevelEnabled: false,
    curveSegments: 12,
  });
  deckGeo.rotateX(Math.PI / 2);
  deckGeo.translate(0, 0.96, 0);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.receiveShadow = true;
  hullGroup.add(deckMesh);
  disposables.push(deckGeo);

  // 3. Raised Quarterdeck, Captain's Stern Cabin Windows & Spoked Ship's Wheel
  const sternGeo = new THREE.BoxGeometry(1.18, 0.38, 1.38);
  const sternMesh = new THREE.Mesh(sternGeo, hullMat);
  sternMesh.position.set(-1.55, 1.15, 0);
  sternMesh.castShadow = true;
  sternMesh.receiveShadow = true;
  hullGroup.add(sternMesh);
  disposables.push(sternGeo);

  const quarterDeckGeo = new THREE.BoxGeometry(1.12, 0.06, 1.3);
  const quarterDeck = new THREE.Mesh(quarterDeckGeo, deckMat);
  quarterDeck.position.set(-1.55, 1.36, 0);
  quarterDeck.receiveShadow = true;
  hullGroup.add(quarterDeck);
  disposables.push(quarterDeckGeo);

  // Glowing stern cabin transom windows
  const winGeo = new THREE.BoxGeometry(0.06, 0.2, 0.22);
  disposables.push(winGeo);
  for (const wz of [-0.36, 0, 0.36]) {
    const winMesh = new THREE.Mesh(winGeo, lanternMat);
    winMesh.position.set(-2.16, 1.06, wz);
    hullGroup.add(winMesh);
  }

  // Spoked Helm Steering Wheel
  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(-1.08, 1.66, 0);
  const wheelRimGeo = new THREE.TorusGeometry(0.24, 0.032, 8, 16);
  wheelRimGeo.rotateY(Math.PI / 2);
  wheelGroup.add(new THREE.Mesh(wheelRimGeo, darkTimberMat));
  const spokeGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.54, 6);
  spokeGeo.rotateX(Math.PI / 2);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(spokeGeo, brassMat);
    spoke.rotation.x = (s * Math.PI) / 3;
    wheelGroup.add(spoke);
  }
  hullGroup.add(wheelGroup);
  disposables.push(wheelRimGeo, spokeGeo);

  const helmPostGeo = new THREE.BoxGeometry(0.14, 0.34, 0.14);
  const helmPost = new THREE.Mesh(helmPostGeo, darkTimberMat);
  helmPost.position.set(-1.14, 1.5, 0);
  hullGroup.add(helmPost);
  disposables.push(helmPostGeo);

  // Stern brass lantern
  const lanternPostGeo = new THREE.CylinderGeometry(0.04, 0.055, 0.55, 8);
  const lanternPost = new THREE.Mesh(lanternPostGeo, brassMat);
  lanternPost.position.set(-2.22, 1.48, 0);
  hullGroup.add(lanternPost);
  disposables.push(lanternPostGeo);

  const lanternGlobeGeo = new THREE.OctahedronGeometry(0.13, 1);
  const lanternGlobe = new THREE.Mesh(lanternGlobeGeo, lanternMat);
  lanternGlobe.position.set(-2.22, 1.8, 0);
  hullGroup.add(lanternGlobe);
  disposables.push(lanternGlobeGeo);

  // 4. Bowsprit, Prow Stempost & Starboard Anchor
  const bowspritGeo = new THREE.CylinderGeometry(0.045, 0.095, 1.75, 8);
  bowspritGeo.rotateZ(-Math.PI / 2 + 0.18);
  const bowsprit = new THREE.Mesh(bowspritGeo, darkTimberMat);
  bowsprit.position.set(2.55, 1.38, 0);
  bowsprit.castShadow = true;
  hullGroup.add(bowsprit);
  disposables.push(bowspritGeo);

  const figureheadGeo = new THREE.ConeGeometry(0.11, 0.42, 6);
  figureheadGeo.rotateZ(-Math.PI / 2 + 0.35);
  const figurehead = new THREE.Mesh(figureheadGeo, brassMat);
  figurehead.position.set(2.38, 1.05, 0);
  hullGroup.add(figurehead);
  disposables.push(figureheadGeo);

  // Anchor mounted at bow cheek
  const anchorShankGeo = new THREE.BoxGeometry(0.06, 0.46, 0.06);
  const anchorShank = new THREE.Mesh(anchorShankGeo, castIronMat);
  anchorShank.position.set(1.75, 0.92, 0.62);
  anchorShank.rotation.z = 0.25;
  hullGroup.add(anchorShank);
  disposables.push(anchorShankGeo);

  // 5. Broadside Gunport Miniature Iron Cannons (3 per side)
  const broadsideGeo = new THREE.CylinderGeometry(0.065, 0.095, 0.56, 8);
  broadsideGeo.rotateX(Math.PI / 2);
  const gunportFrameGeo = new THREE.BoxGeometry(0.24, 0.2, 0.08);
  disposables.push(broadsideGeo, gunportFrameGeo);
  for (const gx of [-0.45, 0.28, 0.98]) {
    for (const sideSign of [-1, 1]) {
      const zBase = sideSign * (gx === 0.98 ? 0.72 : 0.96);
      const portFrame = new THREE.Mesh(gunportFrameGeo, darkTimberMat);
      portFrame.position.set(gx, 0.82, zBase);
      hullGroup.add(portFrame);

      const broadsideBarrel = new THREE.Mesh(broadsideGeo, castIronMat);
      broadsideBarrel.position.set(gx, 0.82, zBase + sideSign * 0.16);
      hullGroup.add(broadsideBarrel);
    }
  }

  // 6. Main Mast (Stacked Course + Topsail) + Foremast (Foresail + Jib) + Rigging
  const mainMastGeo = new THREE.CylinderGeometry(0.075, 0.125, 4.35, 10);
  const mainMast = new THREE.Mesh(mainMastGeo, darkTimberMat);
  mainMast.position.set(0.38, 3.05, 0);
  mainMast.castShadow = true;
  hullGroup.add(mainMast);
  disposables.push(mainMastGeo);

  const foreMastGeo = new THREE.CylinderGeometry(0.055, 0.095, 3.05, 10);
  const foreMast = new THREE.Mesh(foreMastGeo, darkTimberMat);
  foreMast.position.set(1.36, 2.4, 0);
  foreMast.castShadow = true;
  hullGroup.add(foreMast);
  disposables.push(foreMastGeo);

  const crowsNestGeo = new THREE.CylinderGeometry(0.33, 0.24, 0.26, 10);
  const crowsNest = new THREE.Mesh(crowsNestGeo, darkTimberMat);
  crowsNest.position.set(0.38, 3.85, 0);
  hullGroup.add(crowsNest);
  disposables.push(crowsNestGeo);

  const mainYardGeo = new THREE.CylinderGeometry(0.048, 0.048, 2.55, 8);
  mainYardGeo.rotateX(Math.PI / 2);
  const topYardGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.85, 8);
  topYardGeo.rotateX(Math.PI / 2);
  const foreYardGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.65, 8);
  foreYardGeo.rotateX(Math.PI / 2);
  disposables.push(mainYardGeo, topYardGeo, foreYardGeo);

  const lowerYard = new THREE.Mesh(mainYardGeo, darkTimberMat);
  lowerYard.position.set(0.38, 1.72, 0);
  hullGroup.add(lowerYard);

  const midYard = new THREE.Mesh(mainYardGeo, darkTimberMat);
  midYard.position.set(0.38, 3.42, 0);
  hullGroup.add(midYard);

  const topYard = new THREE.Mesh(topYardGeo, darkTimberMat);
  topYard.position.set(0.38, 4.92, 0);
  hullGroup.add(topYard);

  const foreLowerYard = new THREE.Mesh(foreYardGeo, darkTimberMat);
  foreLowerYard.position.set(1.36, 1.78, 0);
  hullGroup.add(foreLowerYard);

  const foreUpperYard = new THREE.Mesh(foreYardGeo, darkTimberMat);
  foreUpperYard.position.set(1.36, 3.32, 0);
  hullGroup.add(foreUpperYard);

  // Helper to create billowing canvas square sail
  const createSquareSail = (w: number, h: number, bellyDepth: number): THREE.BufferGeometry => {
    const geo = new THREE.PlaneGeometry(w, h, 10, 8);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const sx = pos.getX(i);
      const sy = pos.getY(i);
      const nx = sx / (w * 0.5);
      const ny = sy / (h * 0.5);
      const belly = (1 - nx * nx * 0.68) * (1 - ny * ny * 0.6) * bellyDepth;
      pos.setZ(i, belly);
    }
    geo.computeVertexNormals();
    geo.rotateY(Math.PI / 2);
    return geo;
  };

  // Main Lower Course Sail
  const mainSailGeo = createSquareSail(2.35, 1.58, 0.48);
  const mainSailMesh = new THREE.Mesh(mainSailGeo, sailMat);
  mainSailMesh.position.set(0.42, 2.57, 0);
  mainSailMesh.castShadow = true;
  hullGroup.add(mainSailMesh);
  disposables.push(mainSailGeo);

  // Main Upper Topsail
  const topSailGeo = createSquareSail(1.75, 1.05, 0.32);
  const topSailMesh = new THREE.Mesh(topSailGeo, sailMat);
  topSailMesh.position.set(0.42, 4.36, 0);
  topSailMesh.castShadow = true;
  hullGroup.add(topSailMesh);
  disposables.push(topSailGeo);

  // Foresail
  const foreSailGeo = createSquareSail(1.52, 1.4, 0.34);
  const foreSailMesh = new THREE.Mesh(foreSailGeo, sailMat);
  foreSailMesh.position.set(1.4, 2.55, 0);
  foreSailMesh.castShadow = true;
  hullGroup.add(foreSailMesh);
  disposables.push(foreSailGeo);

  // Triangular Fore-Jib Sail
  const jibGeo = new THREE.BufferGeometry();
  const jibVerts = new Float32Array([
    1.36, 3.85, 0,
    1.38, 1.58, 0.07,
    3.2, 1.48, 0,
  ]);
  const jibUvs = new Float32Array([0, 1, 0, 0, 1, 0]);
  jibGeo.setAttribute('position', new THREE.BufferAttribute(jibVerts, 3));
  jibGeo.setAttribute('uv', new THREE.BufferAttribute(jibUvs, 2));
  jibGeo.computeVertexNormals();
  const jibMesh = new THREE.Mesh(jibGeo, jibMat);
  jibMesh.castShadow = true;
  hullGroup.add(jibMesh);
  disposables.push(jibGeo);

  // Fluttering Masthead Pennant Flag
  const flagGeo = new THREE.PlaneGeometry(0.95, 0.32, 6, 2);
  flagGeo.translate(0.47, 0, 0);
  const flagMesh = new THREE.Mesh(flagGeo, jibMat);
  flagMesh.position.set(0.38, 5.12, 0);
  hullGroup.add(flagMesh);
  disposables.push(flagGeo);

  // Hemp Rope Rigging Shrouds & Stays
  const ropePoints = [
    new THREE.Vector3(1.36, 3.88, 0), new THREE.Vector3(3.28, 1.54, 0),
    new THREE.Vector3(0.38, 5.08, 0), new THREE.Vector3(1.36, 3.88, 0),
    new THREE.Vector3(0.38, 3.85, 0), new THREE.Vector3(0.22, 1.05, 0.98),
    new THREE.Vector3(0.38, 3.85, 0), new THREE.Vector3(0.22, 1.05, -0.98),
    new THREE.Vector3(1.36, 3.45, 0), new THREE.Vector3(1.25, 1.06, 0.68),
    new THREE.Vector3(1.36, 3.45, 0), new THREE.Vector3(1.25, 1.06, -0.68),
    new THREE.Vector3(0.38, 3.85, 0), new THREE.Vector3(-1.42, 1.38, 0.62),
    new THREE.Vector3(0.38, 3.85, 0), new THREE.Vector3(-1.42, 1.38, -0.62),
  ];
  const ropeGeo = new THREE.BufferGeometry().setFromPoints(ropePoints);
  const riggingLines = new THREE.LineSegments(ropeGeo, ropeMat);
  hullGroup.add(riggingLines);
  disposables.push(ropeGeo);

  // Deck Cargo Cask & Stacked Cannonballs on Foredeck
  const caskProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.15, 0),
    new THREE.Vector2(0.19, 0.17),
    new THREE.Vector2(0.15, 0.34),
    new THREE.Vector2(0, 0.34),
  ];
  const caskGeo = new THREE.LatheGeometry(caskProfile, 10);
  const barrel = new THREE.Mesh(caskGeo, hullMat);
  barrel.position.set(0.88, 0.96, 0.52);
  barrel.castShadow = true;
  hullGroup.add(barrel);
  disposables.push(caskGeo);

  const shotRackGeo = new THREE.SphereGeometry(0.08, 8, 6);
  disposables.push(shotRackGeo);
  const shotOffsets: [number, number, number][] = [
    [0.85, 1.03, -0.52],
    [0.98, 1.03, -0.52],
    [0.91, 1.03, -0.4],
    [0.91, 1.15, -0.48],
  ];
  for (const [sx, sy, sz] of shotOffsets) {
    const rackBall = new THREE.Mesh(shotRackGeo, castIronMat);
    rackBall.position.set(sx, sy, sz);
    hullGroup.add(rackBall);
  }

  // 7. Heavy Wheeled Naval Deck Cannon Turret
  const turretGroup = new THREE.Group();
  turretGroup.position.set(-0.38, 1.02, 0);
  root.add(turretGroup);

  const turretRingGeo = new THREE.CylinderGeometry(0.58, 0.64, 0.12, 16);
  const turretRing = new THREE.Mesh(turretRingGeo, brassMat);
  turretRing.castShadow = true;
  turretGroup.add(turretRing);
  disposables.push(turretRingGeo);

  // Wheeled Oak Naval Gun Carriage
  const carriageGroup = new THREE.Group();
  turretGroup.add(carriageGroup);

  const cheekGeo = new THREE.BoxGeometry(0.95, 0.3, 0.11);
  disposables.push(cheekGeo);
  for (const cz of [-0.26, 0.26]) {
    const cheek = new THREE.Mesh(cheekGeo, darkTimberMat);
    cheek.position.set(-0.05, 0.25, cz);
    cheek.castShadow = true;
    carriageGroup.add(cheek);
  }

  const carriageBaseGeo = new THREE.BoxGeometry(0.86, 0.12, 0.44);
  const carriageBase = new THREE.Mesh(carriageBaseGeo, hullMat);
  carriageBase.position.set(-0.05, 0.14, 0);
  carriageGroup.add(carriageBase);
  disposables.push(carriageBaseGeo);

  // 4 Wooden Carriage Truck Wheels with Iron Rims
  const wheelGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12);
  wheelGeo.rotateX(Math.PI / 2);
  const wheelHubGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.11, 8);
  wheelHubGeo.rotateX(Math.PI / 2);
  disposables.push(wheelGeo, wheelHubGeo);
  for (const wx of [-0.34, 0.24]) {
    for (const wz of [-0.34, 0.34]) {
      const truckWheel = new THREE.Mesh(wheelGeo, hullMat);
      truckWheel.position.set(wx, 0.12, wz);
      truckWheel.castShadow = true;
      carriageGroup.add(truckWheel);

      const hub = new THREE.Mesh(wheelHubGeo, castIronMat);
      hub.position.set(wx, 0.12, wz);
      carriageGroup.add(hub);
    }
  }

  // Sculpted Forged-Iron Naval Cannon Barrel + Brass Reinforce Bands
  const cannonBarrel = new THREE.Group();
  turretGroup.add(cannonBarrel);

  const barrelProfile = [
    new THREE.Vector2(0.0, -0.78),   // Cascabel tip
    new THREE.Vector2(0.11, -0.74),  // Cascabel knob
    new THREE.Vector2(0.06, -0.66),  // Cascabel neck
    new THREE.Vector2(0.24, -0.6),   // Breech base ring
    new THREE.Vector2(0.26, -0.45),  // First reinforce
    new THREE.Vector2(0.23, 0.05),   // Second reinforce
    new THREE.Vector2(0.18, 0.65),   // Chase taper
    new THREE.Vector2(0.22, 0.88),   // Muzzle swell
    new THREE.Vector2(0.17, 0.94),   // Muzzle face
    new THREE.Vector2(0.1, 0.94),    // Inner lip
    new THREE.Vector2(0.08, 0.65),   // Hollow bore
    new THREE.Vector2(0.0, 0.65),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelProfile, 16);
  barrelGeo.rotateZ(-Math.PI / 2);
  barrelGeo.translate(0.32, 0.39, 0);
  const barrelMesh = new THREE.Mesh(barrelGeo, castIronMat);
  barrelMesh.castShadow = true;
  cannonBarrel.add(barrelMesh);
  disposables.push(barrelGeo);

  const bandGeo = new THREE.TorusGeometry(0.22, 0.025, 8, 16);
  bandGeo.rotateY(Math.PI / 2);
  disposables.push(bandGeo);
  for (const bx of [-0.14, 0.36]) {
    const band = new THREE.Mesh(bandGeo, brassMat);
    band.position.set(bx, 0.39, 0);
    band.scale.setScalar(bx < 0 ? 1.12 : 0.92);
    cannonBarrel.add(band);
  }

  const boreDiskGeo = new THREE.CircleGeometry(0.1, 10);
  boreDiskGeo.rotateY(Math.PI / 2);
  const boreDisk = new THREE.Mesh(boreDiskGeo, boreMat);
  boreDisk.position.set(1.265, 0.39, 0);
  cannonBarrel.add(boreDisk);
  disposables.push(boreDiskGeo);

  // Muzzle Flash Flame Cone (visible briefly on shot)
  const flashGeo = new THREE.ConeGeometry(0.38, 1.35, 10);
  flashGeo.rotateZ(-Math.PI / 2);
  flashGeo.translate(0.65, 0, 0);
  const flashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#FDE047'),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const muzzleFlashMesh = new THREE.Mesh(flashGeo, flashMat);
  muzzleFlashMesh.position.set(1.26, 0.39, 0);
  muzzleFlashMesh.visible = false;
  turretGroup.add(muzzleFlashMesh);
  disposables.push(flashGeo, flashMat);

  // 8. Spawn Protection Shield & Contact Shadow
  const shieldGeo = new THREE.SphereGeometry(2.45, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.6);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#FDE047'),
    transparent: true,
    opacity: 0.28,
    wireframe: true,
    depthWrite: false,
  });
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.position.y = 0.2;
  shieldMesh.visible = false;
  root.add(shieldMesh);
  disposables.push(shieldGeo, shieldMat);

  const wakeGeo = new THREE.PlaneGeometry(5.5, 3.4);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.position.y = 0.04;
  hullGroup.add(wakeMesh);
  disposables.push(wakeGeo, wakeMat);

  const flashMaterials = [hullMat, deckMat, sailMat, jibMat];
  const baseColors = flashMaterials.map((m) => m.color.clone());

  return {
    root,
    hullGroup,
    turretGroup,
    cannonBarrel,
    muzzleFlashMesh,
    flagMesh,
    shieldMesh,
    wakeMesh,
    sailMaterial: sailMat,
    hullMaterial: hullMat,
    flashMaterials,
    baseColors,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildPalmTree(
  x: number,
  baseY: number,
  z: number,
  seed: number,
  trunkMat: THREE.Material,
  frondMat: THREE.Material,
  coconutMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const tree = new THREE.Group();
  const leanX = Math.cos(seed) * 0.8;
  const leanZ = Math.sin(seed) * 0.8;

  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, baseY - 0.1, z),
    new THREE.Vector3(x + leanX * 0.55, baseY + 1.5, z + leanZ * 0.55),
    new THREE.Vector3(x + leanX, baseY + 3.0, z + leanZ),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 9, 0.15, 7, false);
  const trunk = new THREE.Mesh(trunkGeo, trunkMat);
  trunk.castShadow = true;
  tree.add(trunk);
  disposables.push(trunkGeo);

  const crownX = x + leanX;
  const crownY = baseY + 3.05;
  const crownZ = z + leanZ;

  // Individual arched curved palm fronds radiating out
  const frondGeo = new THREE.PlaneGeometry(0.65, 2.05, 2, 6);
  const fPos = frondGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const fx = fPos.getX(i);
    const fy = fPos.getY(i) + 1.025; // 0 to 2.05 along length
    const t = fy / 2.05;
    const taper = Math.sin(t * Math.PI) * 0.9 + 0.1;
    fPos.setX(i, fx * taper);
    fPos.setY(i, Math.sin(t * 1.45) * 0.45 - t * t * 0.9);
    fPos.setZ(i, fy);
  }
  frondGeo.computeVertexNormals();
  disposables.push(frondGeo);

  const frondCount = 6;
  for (let f = 0; f < frondCount; f++) {
    const leaf = new THREE.Mesh(frondGeo, frondMat);
    leaf.position.set(crownX, crownY, crownZ);
    leaf.rotation.y = (f * Math.PI * 2) / frondCount + seed * 0.3;
    leaf.castShadow = true;
    tree.add(leaf);
  }

  // Coconut cluster beneath fronds
  const cocoGeo = new THREE.SphereGeometry(0.15, 7, 6);
  disposables.push(cocoGeo);
  for (let c = 0; c < 3; c++) {
    const ca = (c * Math.PI * 2) / 3;
    const coco = new THREE.Mesh(cocoGeo, coconutMat);
    coco.position.set(crownX + Math.cos(ca) * 0.18, crownY - 0.16, crownZ + Math.sin(ca) * 0.18);
    tree.add(coco);
  }

  return tree;
}

function coastalRadiusFactor(theta: number, seed: number): number {
  return (
    1 +
    Math.sin(theta * 3 + seed) * 0.08 +
    Math.cos(theta * 5 - seed * 1.7) * 0.055 +
    Math.sin(theta * 7 + seed * 0.5) * 0.03
  );
}

function createOrganicRadialGeometry(
  baseRadius: number,
  rings: number,
  slices: number,
  seed: number,
  heightFn: (normR: number, theta: number, worldR: number) => number,
  uvScaleRadius: number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    for (let s = 0; s <= slices; s++) {
      const theta = (s / slices) * Math.PI * 2;
      const lobe = coastalRadiusFactor(theta, seed);
      const rad = baseRadius * t * lobe;
      const x = Math.cos(theta) * rad;
      const z = Math.sin(theta) * rad;
      const y = heightFn(t, theta, rad);
      positions.push(x, y, z);
      uvs.push(x / (uvScaleRadius * 2) + 0.5, z / (uvScaleRadius * 2) + 0.5);
    }
  }

  const stride = slices + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < slices; s++) {
      const p00 = r * stride + s;
      const p10 = (r + 1) * stride + s;
      const p11 = (r + 1) * stride + (s + 1);
      const p01 = r * stride + (s + 1);
      indices.push(p00, p01, p10);
      indices.push(p01, p11, p10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function createIslandGroup(
  island: IslandObstacle,
  textures: TextureBundle
): IslandModelHandles {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  group.position.set(island.x * WORLD_SCALE, 0, island.y * WORLD_SCALE);

  const rockRadius = island.radius * WORLD_SCALE;
  const sandRadius = island.sandRadius * WORLD_SCALE;
  const seed = island.seed;
  let beaconGroup: THREE.Group | null = null;

  // 1. Organic Turquoise Shallow Reef Ring
  const reefPtsOuter: THREE.Vector3[] = [];
  const reefPtsInner: THREE.Vector3[] = [];
  const reefSlices = 40;
  for (let s = 0; s <= reefSlices; s++) {
    const theta = (s / reefSlices) * Math.PI * 2;
    const lobe = coastalRadiusFactor(theta, seed);
    reefPtsInner.push(
      new THREE.Vector3(
        Math.cos(theta) * sandRadius * 0.78 * lobe,
        0.02,
        Math.sin(theta) * sandRadius * 0.78 * lobe
      )
    );
    reefPtsOuter.push(
      new THREE.Vector3(
        Math.cos(theta) * sandRadius * 1.24 * lobe,
        0.02,
        Math.sin(theta) * sandRadius * 1.24 * lobe
      )
    );
  }
  const reefPositions: number[] = [];
  const reefIndices: number[] = [];
  for (let s = 0; s <= reefSlices; s++) {
    reefPositions.push(
      reefPtsInner[s].x, reefPtsInner[s].y, reefPtsInner[s].z,
      reefPtsOuter[s].x, reefPtsOuter[s].y, reefPtsOuter[s].z
    );
  }
  for (let s = 0; s < reefSlices; s++) {
    const a = s * 2;
    const b = a + 1;
    const c = (s + 1) * 2;
    const d = c + 1;
    reefIndices.push(a, c, b);
    reefIndices.push(b, c, d);
  }
  const reefGeo = new THREE.BufferGeometry();
  reefGeo.setAttribute('position', new THREE.Float32BufferAttribute(reefPositions, 3));
  reefGeo.setIndex(reefIndices);
  reefGeo.computeVertexNormals();
  const reefMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#2DD4BF'),
    transparent: true,
    opacity: 0.25,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(reefGeo, reefMat));
  disposables.push(reefGeo, reefMat);

  // 2. White Breaking Surf Foam Line hugging the cove shoreline
  const foamPts: THREE.Vector3[] = [];
  for (let s = 0; s <= reefSlices; s++) {
    const theta = (s / reefSlices) * Math.PI * 2;
    const lobe = coastalRadiusFactor(theta, seed);
    const r = sandRadius * 0.96 * lobe;
    foamPts.push(new THREE.Vector3(Math.cos(theta) * r, 0.08, Math.sin(theta) * r));
  }
  const foamCurve = new THREE.CatmullRomCurve3(foamPts, true);
  const foamGeo = new THREE.TubeGeometry(foamCurve, 48, 0.14, 5, true);
  const foamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#E0F2FE'),
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(foamGeo, foamMat));
  disposables.push(foamGeo, foamMat);

  // 3. Organically Sculpted Multi-Lobe Beach Sand Shore
  const sandGeo = createOrganicRadialGeometry(
    sandRadius * 1.04,
    6,
    36,
    seed,
    (t, theta) => {
      const ripple = Math.sin(theta * 4 + seed) * 0.08;
      if (t < 0.65) return 0.72 + ripple * 0.5;
      if (t < 0.88) return THREE.MathUtils.lerp(0.72, 0.16, (t - 0.65) / 0.23) + ripple;
      return THREE.MathUtils.lerp(0.16, -0.4, (t - 0.88) / 0.12);
    },
    sandRadius
  );
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sandAlbedo,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughness: 0.92,
    metalness: 0.0,
  });
  const sandMesh = new THREE.Mesh(sandGeo, sandMat);
  sandMesh.receiveShadow = true;
  group.add(sandMesh);
  disposables.push(sandGeo, sandMat);

  // 4. Jagged Volcanic Cliff Escarpment (craggy multi-octave rock skirt)
  const cliffHeight = island.hasFort ? 2.15 : 2.35;
  const rockGeo = createOrganicRadialGeometry(
    rockRadius * 1.01,
    6,
    34,
    seed,
    (t, theta) => {
      const crag =
        Math.sin(theta * 9 + seed * 2.3) * 0.18 +
        Math.cos(theta * 13 - seed) * 0.11;
      if (t < 0.72) return cliffHeight - 0.08;
      if (t < 0.86) return cliffHeight * 0.72 + crag;
      return Math.max(0.05, THREE.MathUtils.lerp(cliffHeight * 0.72, 0.15, (t - 0.86) / 0.14) + crag * 0.6);
    },
    rockRadius
  );
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.rockAlbedo,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(2.1, 2.1),
    roughness: 0.9,
    metalness: 0.04,
  });
  const rockMesh = new THREE.Mesh(rockGeo, rockMat);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  group.add(rockMesh);
  disposables.push(rockGeo, rockMat);

  // 5. Lush Coastal Grass & Foliage Plateau capping the island top
  const grassGeo = createOrganicRadialGeometry(
    rockRadius * 0.76,
    4,
    32,
    seed,
    (t, theta) => {
      const hill = island.hasFort
        ? 0.04 * (1 - t)
        : (1 - t * t) * 0.65 + Math.sin(theta * 3 + seed) * 0.12 * (1 - t);
      return cliffHeight + hill;
    },
    rockRadius
  );
  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassAlbedo,
    normalMap: textures.grassNormal,
    normalScale: new THREE.Vector2(1.7, 1.7),
    roughness: 0.88,
    metalness: 0.0,
  });
  const grassMesh = new THREE.Mesh(grassGeo, grassMat);
  grassMesh.castShadow = true;
  grassMesh.receiveShadow = true;
  group.add(grassMesh);
  disposables.push(grassGeo, grassMat);

  const plankMat = new THREE.MeshStandardMaterial({
    map: textures.deckAlbedo,
    normalMap: textures.deckNormal,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.deckRoughness,
    color: new THREE.Color('#D4C3AE'),
    roughness: 0.76,
    metalness: 0.04,
  });
  disposables.push(plankMat);

  if (island.hasFort) {
    // 6. Bastion Stone Fortress + Crenellations + Lighthouse + Wooden Pier + Real Iron Cannons
    const stoneMat = new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(2.05, 2.05),
      roughnessMap: textures.stoneRoughness,
      roughness: 0.85,
      metalness: 0.05,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: textures.roofAlbedo,
      normalMap: textures.roofNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      color: new THREE.Color('#EFE4DA'),
      roughness: 0.78,
      metalness: 0.05,
    });
    const lighthousePaintMat = new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      normalMap: textures.stoneNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      color: new THREE.Color('#F2ECE1'),
      roughness: 0.76,
    });
    const lanternGlassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#FEF08A'),
      emissive: new THREE.Color('#F59E0B'),
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });
    const fortIronMat = new THREE.MeshStandardMaterial({
      map: textures.ironAlbedo,
      normalMap: textures.ironNormal,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: textures.ironRoughness,
      color: new THREE.Color('#475569'),
      roughness: 0.35,
      metalness: 0.85,
    });
    disposables.push(stoneMat, roofMat, lighthousePaintMat, lanternGlassMat, fortIronMat);

    const wallSize = rockRadius * 0.84;
    const wallGeo = new THREE.BoxGeometry(wallSize, 1.65, wallSize);
    const wallMesh = new THREE.Mesh(wallGeo, stoneMat);
    wallMesh.position.y = cliffHeight + 0.78;
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    group.add(wallMesh);
    disposables.push(wallGeo);

    // Battlement stone merlons around parapet
    const merlonGeo = new THREE.BoxGeometry(0.55, 0.38, 0.35);
    disposables.push(merlonGeo);
    const half = wallSize * 0.5;
    for (let m = -1; m <= 1; m++) {
      const offset = m * (wallSize * 0.28);
      const nM = new THREE.Mesh(merlonGeo, stoneMat);
      nM.position.set(offset, cliffHeight + 1.78, half - 0.18);
      group.add(nM);
      const sM = new THREE.Mesh(merlonGeo, stoneMat);
      sM.position.set(offset, cliffHeight + 1.78, -half + 0.18);
      group.add(sM);
    }

    // Corner watchtowers + conical tile roofs
    const towerGeo = new THREE.CylinderGeometry(0.55, 0.65, 2.3, 10);
    const roofGeo = new THREE.ConeGeometry(0.76, 0.9, 10);
    disposables.push(towerGeo, roofGeo);
    const corners: [number, number][] = [
      [-half, -half],
      [half, -half],
      [-half, half],
      [half, half],
    ];
    for (const [cx, cz] of corners) {
      const tower = new THREE.Mesh(towerGeo, stoneMat);
      tower.position.set(cx, cliffHeight + 1.1, cz);
      tower.castShadow = true;
      group.add(tower);

      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.set(cx, cliffHeight + 2.65, cz);
      roof.castShadow = true;
      group.add(roof);
    }

    // Tall Coastal Lighthouse Tower on center keep with rotating beacon
    const lhGeo = new THREE.CylinderGeometry(0.62, 0.95, 4.4, 14);
    const lhMesh = new THREE.Mesh(lhGeo, lighthousePaintMat);
    lhMesh.position.y = cliffHeight + 2.65;
    lhMesh.castShadow = true;
    group.add(lhMesh);
    disposables.push(lhGeo);

    const lampGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.65, 12);
    const lampMesh = new THREE.Mesh(lampGeo, lanternGlassMat);
    lampMesh.position.y = cliffHeight + 5.15;
    group.add(lampMesh);
    disposables.push(lampGeo);

    const lhCapGeo = new THREE.ConeGeometry(0.7, 0.7, 12);
    const lhCap = new THREE.Mesh(lhCapGeo, roofMat);
    lhCap.position.y = cliffHeight + 5.82;
    group.add(lhCap);
    disposables.push(lhCapGeo);

    beaconGroup = new THREE.Group();
    beaconGroup.position.set(0, cliffHeight + 5.15, 0);
    beaconGroup.rotation.y = seed;
    const beamGeo = new THREE.ConeGeometry(1.8, 12, 16, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 6);
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#FEF08A'),
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    beaconGroup.add(new THREE.Mesh(beamGeo, beamMat));
    group.add(beaconGroup);
    disposables.push(beamGeo, beamMat);

    // Rampart cannons facing center of arena & flanking bay
    const dirToCenter = Math.atan2(
      MAELSTROM_Y * WORLD_SCALE - island.y * WORLD_SCALE,
      MAELSTROM_X * WORLD_SCALE - island.x * WORLD_SCALE
    );
    const fortCannonGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.25, 10);
    fortCannonGeo.rotateZ(-Math.PI / 2);
    disposables.push(fortCannonGeo);
    for (const angOffset of [0, Math.PI * 0.5]) {
      const ca = dirToCenter + angOffset;
      const fortCannon = new THREE.Mesh(fortCannonGeo, fortIronMat);
      fortCannon.position.set(
        Math.cos(ca) * (half + 0.22),
        cliffHeight + 1.75,
        Math.sin(ca) * (half + 0.22)
      );
      fortCannon.rotation.y = -ca;
      group.add(fortCannon);
    }

    // Real Wooden Pier / Jetty extending into the bay + moored barrels & cargo crates
    const pierGroup = new THREE.Group();
    pierGroup.rotation.y = -dirToCenter;
    const pierDeckGeo = new THREE.BoxGeometry(3.2, 0.16, 1.45);
    const pierDeck = new THREE.Mesh(pierDeckGeo, plankMat);
    pierDeck.position.set(sandRadius + 0.75, 0.42, 0);
    pierDeck.castShadow = true;
    pierDeck.receiveShadow = true;
    pierGroup.add(pierDeck);
    disposables.push(pierDeckGeo);

    const pilingGeo = new THREE.CylinderGeometry(0.11, 0.12, 1.4, 8);
    disposables.push(pilingGeo);
    for (const px of [sandRadius - 0.3, sandRadius + 1.9]) {
      for (const pz of [-0.6, 0.6]) {
        const piling = new THREE.Mesh(pilingGeo, plankMat);
        piling.position.set(px, 0.18, pz);
        pierGroup.add(piling);
      }
    }
    const dockBarrelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.46, 10);
    const dockBarrel = new THREE.Mesh(dockBarrelGeo, plankMat);
    dockBarrel.position.set(sandRadius + 1.4, 0.72, 0.32);
    pierGroup.add(dockBarrel);
    const dockCrateGeo = new THREE.BoxGeometry(0.46, 0.42, 0.46);
    const dockCrate = new THREE.Mesh(dockCrateGeo, plankMat);
    dockCrate.position.set(sandRadius + 0.85, 0.7, -0.35);
    dockCrate.rotation.y = 0.28;
    pierGroup.add(dockCrate);
    disposables.push(dockBarrelGeo, dockCrateGeo);

    group.add(pierGroup);
  } else {
    // 7. Reef Island: Multi-frond Palm Grove, Coastal Shrubs, Jagged Boulders & Beached Rowboat
    const trunkMat = new THREE.MeshStandardMaterial({
      map: textures.palmBarkAlbedo,
      normalMap: textures.palmBarkNormal,
      normalScale: new THREE.Vector2(1.45, 1.45),
      color: new THREE.Color('#E0D4C8'),
      roughness: 0.9,
      metalness: 0.0,
    });
    const frondMat = new THREE.MeshStandardMaterial({
      map: textures.grassAlbedo,
      normalMap: textures.grassNormal,
      normalScale: new THREE.Vector2(1.3, 1.3),
      color: new THREE.Color('#3FA963'),
      roughness: 0.68,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const coconutMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4B2D19'),
      roughness: 0.85,
    });
    disposables.push(trunkMat, frondMat, coconutMat);

    for (let p = 0; p < 4; p++) {
      const ang = (p * Math.PI * 2) / 4 + seed;
      const dist = rockRadius * (p === 0 ? 0.18 : 0.42);
      const palm = buildPalmTree(
        Math.cos(ang) * dist,
        cliffHeight + 0.15,
        Math.sin(ang) * dist,
        seed + p * 2.1,
        trunkMat,
        frondMat,
        coconutMat,
        disposables
      );
      group.add(palm);
    }

    // Lush coastal foliage shrubs
    const bushGeo = new THREE.DodecahedronGeometry(0.52, 1);
    disposables.push(bushGeo);
    for (let s = 0; s < 5; s++) {
      const ba = (s * Math.PI * 2) / 5 + seed * 0.7;
      const bush = new THREE.Mesh(bushGeo, frondMat);
      bush.position.set(
        Math.cos(ba) * (rockRadius * 0.48),
        cliffHeight + 0.42,
        Math.sin(ba) * (rockRadius * 0.48)
      );
      bush.scale.set(1.25, 0.75, 1.15);
      bush.castShadow = true;
      group.add(bush);
    }

    // Coastal boulders along shoreline
    const boulderGeo = new THREE.DodecahedronGeometry(0.62, 0);
    disposables.push(boulderGeo);
    for (let b = 0; b < 5; b++) {
      const ba = b * 1.3 + seed;
      const lobe = coastalRadiusFactor(ba, seed);
      const boulder = new THREE.Mesh(boulderGeo, rockMat);
      boulder.position.set(
        Math.cos(ba) * (rockRadius * lobe + 0.45),
        0.42,
        Math.sin(ba) * (rockRadius * lobe + 0.45)
      );
      boulder.scale.set(1.2, 0.75, 0.95);
      boulder.rotation.set(b, b * 0.7, 0);
      boulder.castShadow = true;
      group.add(boulder);
    }

    // Beached wooden rowboat on sand spit
    const boatShape = createShipHullShape(1.6, 0.72);
    const boatGeo = new THREE.ExtrudeGeometry(boatShape, {
      depth: 0.3,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
    });
    boatGeo.rotateX(Math.PI / 2);
    const rowboat = new THREE.Mesh(boatGeo, plankMat);
    rowboat.position.set(sandRadius * 0.76, 0.56, 0.35);
    rowboat.rotation.set(0.1, 0.65, 0.14);
    rowboat.castShadow = true;
    group.add(rowboat);
    disposables.push(boatGeo);
  }

  return {
    group,
    beaconGroup,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function createBuoyModel(textures: TextureBundle): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const redPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#DC2626'),
    roughness: 0.45,
    metalness: 0.25,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    normalMap: textures.metalNormal,
    color: new THREE.Color('#F59E0B'),
    roughness: 0.28,
    metalness: 0.85,
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#FEF08A'),
    emissive: new THREE.Color('#F59E0B'),
    emissiveIntensity: 1.8,
  });

  const floatGeo = new THREE.CylinderGeometry(0.62, 0.55, 0.55, 12);
  const floatMesh = new THREE.Mesh(floatGeo, redPaint);
  floatMesh.position.y = 0.22;
  floatMesh.castShadow = true;
  group.add(floatMesh);

  const cageGeo = new THREE.ConeGeometry(0.35, 1.05, 4, 1, true);
  const cage = new THREE.Mesh(cageGeo, brassMat);
  cage.position.y = 0.95;
  group.add(cage);

  const lampGeo = new THREE.SphereGeometry(0.16, 8, 8);
  const lamp = new THREE.Mesh(lampGeo, lightMat);
  lamp.position.y = 1.52;
  group.add(lamp);

  disposables.push(redPaint, brassMat, lightMat, floatGeo, cageGeo, lampGeo);

  return {
    group,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function createSeagullModel(
  orbitX: number,
  orbitZ: number,
  radius: number,
  phase: number
): SeagullHandles {
  const root = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#F8FAFC'),
    roughness: 0.7,
    side: THREE.DoubleSide,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#F59E0B'),
    roughness: 0.5,
  });

  const bodyGeo = new THREE.ConeGeometry(0.12, 0.65, 6);
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, whiteMat);
  root.add(body);

  const wingGeo = new THREE.PlaneGeometry(0.65, 0.22);
  wingGeo.rotateX(-Math.PI / 2);
  wingGeo.translate(0.325, 0, 0);
  const leftWing = new THREE.Mesh(wingGeo, whiteMat);
  const rightWing = new THREE.Mesh(wingGeo, whiteMat);
  rightWing.scale.x = -1;
  root.add(leftWing);
  root.add(rightWing);

  const beakGeo = new THREE.ConeGeometry(0.04, 0.18, 4);
  beakGeo.rotateX(Math.PI / 2);
  const beak = new THREE.Mesh(beakGeo, beakMat);
  beak.position.z = 0.36;
  root.add(beak);

  return {
    root,
    leftWing,
    rightWing,
    orbitX,
    orbitZ,
    radius,
    speed: 0.45 + Math.random() * 0.25,
    phase,
    altitude: 10.5 + Math.random() * 3.5,
    dispose: () => {
      whiteMat.dispose();
      beakMat.dispose();
      bodyGeo.dispose();
      wingGeo.dispose();
      beakGeo.dispose();
    },
  };
}

export function createCrateMesh(
  kind: PowerupKind,
  textures: TextureBundle
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const crateMat = new THREE.MeshStandardMaterial({
    map: textures.woodAlbedo,
    normalMap: textures.woodNormal,
    roughnessMap: textures.woodRoughness,
    color: new THREE.Color('#D97706'),
    roughness: 0.72,
    metalness: 0.05,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    normalMap: textures.metalNormal,
    color: new THREE.Color('#FCD34D'),
    roughness: 0.22,
    metalness: 0.88,
  });

  const boxGeo = new THREE.BoxGeometry(1.55, 1.3, 1.55);
  const box = new THREE.Mesh(boxGeo, crateMat);
  box.position.y = 0.45;
  box.castShadow = true;
  group.add(box);

  const strapGeo = new THREE.BoxGeometry(1.64, 0.22, 1.64);
  const strap = new THREE.Mesh(strapGeo, brassMat);
  strap.position.y = 0.45;
  group.add(strap);

  const ringGeo = new THREE.RingGeometry(1.4, 1.65, 24);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(
      kind === 'REPAIR' ? '#34D399' : kind === 'HEAVY' ? '#FB923C' : kind === 'RAPID' ? '#38BDF8' : '#FDE047'
    ),
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.08;
  group.add(ring);

  const emblemMat = new THREE.MeshStandardMaterial({
    color: ringMat.color,
    emissive: ringMat.color,
    emissiveIntensity: 1.1,
    roughness: 0.25,
    metalness: 0.6,
  });
  const orbGeo = new THREE.OctahedronGeometry(0.42, 0);
  const emblem = new THREE.Mesh(orbGeo, emblemMat);
  emblem.position.y = 1.95;
  emblem.name = 'emblem';
  group.add(emblem);

  disposables.push(crateMat, brassMat, boxGeo, strapGeo, ringGeo, ringMat, emblemMat, orbGeo);

  return {
    group,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function createShipwreckModel(
  seed: number,
  textures: TextureBundle
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const wreckWoodMat = new THREE.MeshStandardMaterial({
    map: textures.hullAlbedo,
    normalMap: textures.hullNormal,
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughnessMap: textures.hullRoughness,
    color: new THREE.Color('#7B7268'),
    roughness: 0.92,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const tornSailMat = new THREE.MeshStandardMaterial({
    map: textures.sailAlbedo,
    normalMap: textures.sailNormal,
    color: new THREE.Color('#B8AE9E'),
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const reefMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#2DD4BF'),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const foamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#E0F2FE'),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  // Tilted sunken frigate hull jutting out of shallow shoal
  const hullGeo = createLoftedHullGeometry();
  const hullMesh = new THREE.Mesh(hullGeo, wreckWoodMat);
  hullMesh.scale.set(1.15, 1.05, 1.15);
  hullMesh.position.set(0, -0.38, 0);
  hullMesh.rotation.set(0.28, seed, -0.34);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  group.add(hullMesh);

  // Snapped foremast & tilted yardarm with tattered cloth
  const mastGeo = new THREE.CylinderGeometry(0.11, 0.16, 3.6, 8);
  const mastMesh = new THREE.Mesh(mastGeo, wreckWoodMat);
  mastMesh.position.set(0.35, 1.1, -0.2);
  mastMesh.rotation.set(0.32, 0.2, -0.42);
  mastMesh.castShadow = true;
  group.add(mastMesh);

  const yardGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.4, 7);
  yardGeo.rotateX(Math.PI / 2);
  const yardMesh = new THREE.Mesh(yardGeo, wreckWoodMat);
  yardMesh.position.set(0.8, 2.05, -0.5);
  yardMesh.rotation.set(0.15, 0.4, -0.38);
  group.add(yardMesh);

  const ragGeo = new THREE.PlaneGeometry(1.75, 1.15, 4, 3);
  const ragPos = ragGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < ragPos.count; i++) {
    ragPos.setZ(i, Math.sin(ragPos.getX(i) * 3 + seed) * 0.16);
  }
  ragGeo.computeVertexNormals();
  const ragMesh = new THREE.Mesh(ragGeo, tornSailMat);
  ragMesh.position.set(0.85, 1.6, -0.55);
  ragMesh.rotation.set(0.12, 0.4, -0.36);
  group.add(ragMesh);

  const reefGeo = new THREE.RingGeometry(1.9, 3.5, 22);
  reefGeo.rotateX(-Math.PI / 2);
  const reefMesh = new THREE.Mesh(reefGeo, reefMat);
  reefMesh.position.y = 0.02;
  group.add(reefMesh);

  const foamGeo = new THREE.RingGeometry(1.65, 2.05, 22);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = 0.07;
  group.add(foamMesh);

  disposables.push(
    wreckWoodMat,
    tornSailMat,
    reefMat,
    foamMat,
    hullGeo,
    mastGeo,
    yardGeo,
    ragGeo,
    reefGeo,
    foamGeo
  );

  return {
    group,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

export function createSeaStackModel(
  radius: number,
  height: number,
  seed: number,
  textures: TextureBundle
): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const rockGeo = createOrganicRadialGeometry(
    radius,
    6,
    24,
    seed,
    (t, theta) => {
      const crag =
        Math.sin(theta * 7 + seed * 1.9) * 0.42 +
        Math.cos(theta * 11 - seed) * 0.25;
      if (t < 0.25) return height + (1 - t) * 0.4;
      if (t < 0.7) return THREE.MathUtils.lerp(height, height * 0.45, (t - 0.25) / 0.45) + crag;
      return Math.max(0.02, THREE.MathUtils.lerp(height * 0.45, -0.35, (t - 0.7) / 0.3) + crag * 0.4);
    },
    radius
  );

  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.rockAlbedo,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(2.2, 2.2),
    color: new THREE.Color('#B5AEA6'),
    roughness: 0.92,
    metalness: 0.04,
  });
  const stackMesh = new THREE.Mesh(rockGeo, rockMat);
  stackMesh.castShadow = true;
  stackMesh.receiveShadow = true;
  group.add(stackMesh);

  const capGeo = createOrganicRadialGeometry(
    radius * 0.38,
    3,
    18,
    seed + 0.5,
    (t) => height + (1 - t) * 0.3,
    radius * 0.5
  );
  const capMat = new THREE.MeshStandardMaterial({
    map: textures.grassAlbedo,
    normalMap: textures.grassNormal,
    normalScale: new THREE.Vector2(1.5, 1.5),
    roughness: 0.88,
  });
  const capMesh = new THREE.Mesh(capGeo, capMat);
  group.add(capMesh);

  const foamGeo = new THREE.RingGeometry(radius * 0.92, radius * 1.24, 24);
  foamGeo.rotateX(-Math.PI / 2);
  const foamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#E0F2FE'),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const foamMesh = new THREE.Mesh(foamGeo, foamMat);
  foamMesh.position.y = 0.06;
  group.add(foamMesh);

  disposables.push(rockGeo, rockMat, capGeo, capMat, foamGeo, foamMat);

  return {
    group,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

