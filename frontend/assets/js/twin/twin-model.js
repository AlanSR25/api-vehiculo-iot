/**
 * twin-model.js - Modelo tridimensional articulado fiel de la Grúa de Orugas WZY CRANE (SUPER POWER).
 * Construido en escala real (metros) a partir de las 6 vistas fotográficas de la unidad física.
 *
 * Jerarquía cinemática estable (Requisito 5.1 y 6.1):
 *   crane_root
 *    └─ chassis
 *        ├─ track_left  (oruga izquierda independiente + rodillos + eslabones animados)
 *        ├─ track_right (oruga derecha independiente + rodillos + eslabones animados)
 *        └─ turret_pivot (plataforma giratoria 360° sobre eje Y local)
 *            ├─ counterweight & engine deck (amarillo #EAB308 + tapa negra + escape curvo + calcomanías WZY/CRANE)
 *            ├─ cabin (lado izquierdo + ventanas negras + LEDs funcionales #7)
 *            ├─ winch_gantry (cabrestante superior y poleas)
 *            ├─ boom_pivot (pivote real del pasador en frente-derecha, rotación eje X local)
 *            │   ├─ lattice_boom (celosía reticulada negra + placas amarillas "SUPER POWER")
 *            │   └─ boom_tip_pulley (doble polea perforada en punta)
 *            │       └─ hook_pivot (compensa gravedad para colgar siempre vertical)
 *            │           ├─ hook_cable (cable metálico extensible)
 *            │           └─ hook_block (bloque negro + gancho metálico plateado)
 *            ├─ piston_left / piston_right (pistones hidráulicos dinámicos entre anclajes reales)
 *            └─ tension_cables (cables tensores dinámicos desde cabrestante a punta)
 */

/**
 * Dimensiones físicas de referencia en metros (escala 1:1 del vehículo físico WZY 8-CH Die Cast Crane).
 * Se centralizan aquí para mantener desviación dimensional < 5% respecto a la tabla de mediciones.
 */
export const VEHICLE_SPECS = Object.freeze({
  modelName: "WZY CRANE · SUPER POWER (8-CH Die Cast)",
  trackLength: 0.180,       // 18.0 cm largo de oruga
  trackWidth: 0.032,        // 3.2 cm ancho de cada oruga
  trackHeight: 0.044,       // 4.4 cm altura de oruga
  trackSeparation: 0.088,   // 8.8 cm entre centros de orugas (ancho total ~12.0 cm)
  chassisClearance: 0.014,  // 1.4 cm despeje al suelo
  turretLength: 0.175,      // 17.5 cm largo de plataforma + contrapeso
  turretWidth: 0.112,       // 11.2 cm ancho de plataforma
  turretHeight: 0.056,      // 5.6 cm altura del cuerpo amarillo
  cabinLength: 0.072,       // 7.2 cm largo de cabina izquierda
  cabinWidth: 0.046,        // 4.6 cm ancho de cabina
  cabinHeight: 0.064,       // 6.4 cm altura de cabina
  boomLength: 0.350,        // 35.0 cm largo de pluma de celosía negra
  boomWidth: 0.032,         // 3.2 cm ancho de celosía
  boomDepth: 0.030,         // 3.0 cm peralte de celosía
  hookMinDrop: 0.045,       // 4.5 cm cable mínimo (gancho arriba)
  hookMaxDrop: 0.240,       // 24.0 cm cable máximo (gancho abajo)
});

function createCanvasTexture(THREE, width, height, drawFn) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createSideDecalTexture(THREE, mirror = false) {
  return createCanvasTexture(THREE, 512, 160, (ctx, w, h) => {
    ctx.fillStyle = "#eab308";
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }

    // Rejillas superiores moldeadas (efecto relieve sutil)
    ctx.fillStyle = "rgba(120, 80, 0, 0.45)";
    for (let i = 0; i < 11; i++) {
      ctx.fillRect(28 + i * 14, 18, 6, 18);
      ctx.fillRect(28 + i * 14, 42, 6, 18);
    }

    // Franja trasera negra con CRANE + ajedrez rojo/negro
    ctx.fillStyle = "#111827";
    ctx.fillRect(16, 76, 148, 68);
    ctx.fillStyle = "#facc15";
    ctx.fillRect(20, 80, 140, 28);
    ctx.fillStyle = "#111827";
    ctx.font = "900 24px Arial Black, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CRANE", 90, 102);

    // Cuadritos ajedrezados rojo/negro
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 10; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "#dc2626" : "#111827";
        ctx.fillRect(22 + c * 13.5, 112 + r * 14, 13.5, 14);
      }
    }

    // Franja diagonal negra WZY / CONSTRUCTION TEAM
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.moveTo(174, 80);
    ctx.lineTo(340, 80);
    ctx.lineTo(372, 144);
    ctx.lineTo(174, 144);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#facc15";
    ctx.font = "italic 900 28px Arial Black, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("WZY", 188, 114);
    ctx.fillStyle = "#dc2626";
    ctx.fillRect(184, 120, 152, 16);
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 11px Arial, sans-serif";
    ctx.fillText("CONSTRUCTION TEAM", 192, 132);

    // Flecha roja/negra delantera
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.moveTo(392, 92);
    ctx.lineTo(486, 138);
    ctx.lineTo(418, 138);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#dc2626";
    ctx.beginPath();
    ctx.moveTo(408, 104);
    ctx.lineTo(468, 132);
    ctx.lineTo(424, 132);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  });
}

function createRearDecalTexture(THREE) {
  return createCanvasTexture(THREE, 384, 140, (ctx, w, h) => {
    ctx.fillStyle = "#eab308";
    ctx.fillRect(0, 0, w, h);

    // Bloques laterales negros del contrapeso
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 26, 48, 86);
    ctx.fillRect(w - 48, 26, 48, 86);

    // Placa central negra WZY
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    ctx.roundRect(76, 22, w - 152, 94, 12);
    ctx.fill();

    ctx.fillStyle = "#facc15";
    ctx.font = "italic 900 42px Arial Black, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WZY", w / 2, 74);

    ctx.fillStyle = "#dc2626";
    ctx.fillRect(104, 80, w - 208, 4);

    ctx.fillStyle = "#e5e7eb";
    ctx.font = "700 13px Arial, sans-serif";
    ctx.fillText("COME AND JOIN OUR TEAM", w / 2, 102);
  });
}

function createBoomBadgeTexture(THREE) {
  return createCanvasTexture(THREE, 320, 64, (ctx, w, h) => {
    ctx.fillStyle = "#facc15";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = "#111827";
    ctx.font = "900 30px Arial Black, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SUPER POWER", w / 2, h / 2 + 2);
  });
}

function buildTrackUnit(THREE, name, xOffset, materials) {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(xOffset, VEHICLE_SPECS.trackHeight / 2, 0);

  const L = VEHICLE_SPECS.trackLength;
  const W = VEHICLE_SPECS.trackWidth;
  const H = VEHICLE_SPECS.trackHeight;
  const wheelR = H * 0.45;
  const span = L - wheelR * 2;

  // Bastidor central negro de la oruga
  const frameGeo = new THREE.BoxGeometry(W * 0.78, H * 0.62, span);
  const frame = new THREE.Mesh(frameGeo, materials.blackMatte);
  frame.castShadow = true;
  frame.receiveShadow = true;
  group.add(frame);

  // Rueda motriz trasera y rueda tensora delantera (animables)
  const wheelGeo = new THREE.CylinderGeometry(wheelR, wheelR, W * 0.92, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(wheelR * 0.45, wheelR * 0.45, W * 1.0, 12);
  hubGeo.rotateZ(Math.PI / 2);

  const wheels = [];
  for (const zPos of [span / 2, -span / 2]) {
    const wGroup = new THREE.Group();
    wGroup.position.set(0, 0, zPos);
    const wMesh = new THREE.Mesh(wheelGeo, materials.rubberBlack);
    wMesh.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, materials.darkMetal);
    wGroup.add(wMesh, hub);
    group.add(wGroup);
    wheels.push(wGroup);
  }

  // Rodillos inferiores
  const rollerGeo = new THREE.CylinderGeometry(wheelR * 0.34, wheelR * 0.34, W * 0.86, 10);
  rollerGeo.rotateZ(Math.PI / 2);
  for (let i = -2; i <= 2; i++) {
    const rMesh = new THREE.Mesh(rollerGeo, materials.darkMetal);
    rMesh.position.set(0, -H * 0.25, (i * span) / 6);
    group.add(rMesh);
  }

  // Eslabones (tacos) alrededor del perímetro de la oruga para animación continua
  const treadCount = 26;
  const treadGeo = new THREE.BoxGeometry(W * 1.04, 0.0055, 0.011);
  const treads = [];
  const perimeter = 2 * span + 2 * Math.PI * wheelR;

  for (let i = 0; i < treadCount; i++) {
    const mesh = new THREE.Mesh(treadGeo, materials.rubberBlack);
    mesh.castShadow = true;
    group.add(mesh);
    treads.push({ mesh, s0: (i / treadCount) * perimeter });
  }

  function updateTreads(phaseDist) {
    const rotAngle = phaseDist / wheelR;
    wheels.forEach((w) => {
      w.rotation.x = rotAngle;
    });

    const halfSpan = span / 2;
    const arcLen = Math.PI * wheelR;
    for (const t of treads) {
      let s = (t.s0 + phaseDist) % perimeter;
      if (s < 0) s += perimeter;

      if (s < span) {
        // Tramo superior (+Z hacia frente)
        t.mesh.position.set(0, wheelR, -halfSpan + s);
        t.mesh.rotation.set(0, 0, 0);
      } else if (s < span + arcLen) {
        // Curva delantera (+Z)
        const a = ((s - span) / arcLen) * Math.PI;
        t.mesh.position.set(0, Math.cos(a) * wheelR, halfSpan + Math.sin(a) * wheelR);
        t.mesh.rotation.set(a, 0, 0);
      } else if (s < 2 * span + arcLen) {
        // Tramo inferior (-Z hacia atrás)
        const d = s - (span + arcLen);
        t.mesh.position.set(0, -wheelR, halfSpan - d);
        t.mesh.rotation.set(Math.PI, 0, 0);
      } else {
        // Curva trasera (-Z)
        const a = ((s - (2 * span + arcLen)) / arcLen) * Math.PI;
        t.mesh.position.set(0, -Math.cos(a) * wheelR, -halfSpan - Math.sin(a) * wheelR);
        t.mesh.rotation.set(Math.PI + a, 0, 0);
      }
    }
  }

  updateTreads(0);
  return { group, updateTreads };
}

function buildLatticeBoom(THREE, materials, boomBadgeTex) {
  const L = VEHICLE_SPECS.boomLength;
  const W = VEHICLE_SPECS.boomWidth;
  const D = VEHICLE_SPECS.boomDepth;

  const boomGroup = new THREE.Group();
  boomGroup.name = "lattice_boom";

  // 4 largueros longitudinales negros de la celosía (a lo largo del eje +Z desde el pasador z=0 hasta z=L)
  const chordGeo = new THREE.BoxGeometry(0.0042, 0.0042, L);
  const corners = [
    [-W / 2, D / 2],
    [W / 2, D / 2],
    [-W / 2, -D / 2],
    [W / 2, -D / 2],
  ];
  for (const [cx, cy] of corners) {
    const chord = new THREE.Mesh(chordGeo, materials.blackGloss);
    chord.position.set(cx, cy, L / 2);
    chord.castShadow = true;
    boomGroup.add(chord);
  }

  // Celosía reticulada (travesaños y diagonales en X por los 4 lados)
  const bays = 9;
  const bayLen = L / bays;
  const strutThick = 0.0028;

  const addBar = (p1, p2) => {
    const v1 = new THREE.Vector3(...p1);
    const v2 = new THREE.Vector3(...p2);
    const dir = new THREE.Vector3().subVectors(v2, v1);
    const len = dir.length();
    const geo = new THREE.BoxGeometry(strutThick, strutThick, len);
    const mesh = new THREE.Mesh(geo, materials.blackGloss);
    mesh.position.copy(v1).addScaledVector(dir, 0.5);
    mesh.lookAt(v2);
    mesh.castShadow = true;
    boomGroup.add(mesh);
  };

  for (let i = 0; i < bays; i++) {
    const z0 = i * bayLen;
    const z1 = (i + 1) * bayLen;
    // Marco vertical en z1
    addBar([-W / 2, D / 2, z1], [W / 2, D / 2, z1]);
    addBar([-W / 2, -D / 2, z1], [W / 2, -D / 2, z1]);
    addBar([-W / 2, -D / 2, z1], [-W / 2, D / 2, z1]);
    addBar([W / 2, -D / 2, z1], [W / 2, D / 2, z1]);

    // Diagonales laterales (izquierda y derecha)
    const diagFlip = i % 2 === 0;
    for (const sx of [-W / 2, W / 2]) {
      if (diagFlip) {
        addBar([sx, -D / 2, z0], [sx, D / 2, z1]);
      } else {
        addBar([sx, D / 2, z0], [sx, -D / 2, z1]);
      }
    }
    // Diagonales superior e inferior
    for (const sy of [-D / 2, D / 2]) {
      if (diagFlip) {
        addBar([-W / 2, sy, z0], [W / 2, sy, z1]);
      } else {
        addBar([W / 2, sy, z0], [-W / 2, sy, z1]);
      }
    }
  }

  // Placas amarillas "SUPER POWER" a ambos costados de la celosía (como en fotos 02 y 04)
  const badgeMat = new THREE.MeshStandardMaterial({
    map: boomBadgeTex,
    roughness: 0.35,
    metalness: 0.15,
  });
  const badgeGeo = new THREE.BoxGeometry(0.0025, D * 0.58, 0.095);
  for (const sx of [-W / 2 - 0.002, W / 2 + 0.002]) {
    const plate = new THREE.Mesh(badgeGeo, badgeMat);
    plate.position.set(sx, 0, L * 0.54);
    boomGroup.add(plate);
  }

  // Cabezal de doble polea perforada en la punta (z = L)
  const tipGroup = new THREE.Group();
  tipGroup.name = "boom_tip_pulley";
  tipGroup.position.set(0, 0, L);

  const headPlateGeo = new THREE.BoxGeometry(W * 1.08, D * 1.15, 0.026);
  const headPlate = new THREE.Mesh(headPlateGeo, materials.blackGloss);
  headPlate.castShadow = true;
  tipGroup.add(headPlate);

  const sheaveGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.012, 16);
  sheaveGeo.rotateZ(Math.PI / 2);
  const sheaveTop = new THREE.Mesh(sheaveGeo, materials.darkMetal);
  sheaveTop.position.set(0, 0.014, 0.014);
  const sheaveBot = new THREE.Mesh(sheaveGeo, materials.darkMetal);
  sheaveBot.position.set(0, -0.012, 0.018);
  tipGroup.add(sheaveTop, sheaveBot);

  boomGroup.add(tipGroup);

  return { boomGroup, tipGroup };
}

function createDynamicCylinder(THREE, barrelRadius, rodRadius, materials) {
  const barrelGroup = new THREE.Group();
  const barrelGeo = new THREE.CylinderGeometry(barrelRadius, barrelRadius, 1, 12);
  barrelGeo.rotateX(Math.PI / 2);
  barrelGeo.translate(0, 0, 0.5);
  const barrel = new THREE.Mesh(barrelGeo, materials.blackGloss);
  barrel.castShadow = true;
  barrelGroup.add(barrel);

  const rodGroup = new THREE.Group();
  const rodGeo = new THREE.CylinderGeometry(rodRadius, rodRadius, 1, 12);
  rodGeo.rotateX(Math.PI / 2);
  rodGeo.translate(0, 0, 0.5);
  const rod = new THREE.Mesh(rodGeo, materials.chromeSilver);
  rodGroup.add(rod);

  const root = new THREE.Group();
  root.add(barrelGroup, rodGroup);

  const dir = new THREE.Vector3();
  const negDir = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function alignBetween(localA, localB) {
    dir.subVectors(localB, localA);
    const totalLen = Math.max(0.02, dir.length());
    dir.normalize();
    negDir.copy(dir).negate();

    barrelGroup.position.copy(localA);
    barrelGroup.quaternion.setFromUnitVectors(zAxis, dir);
    barrelGroup.scale.set(1, 1, totalLen * 0.58);

    rodGroup.position.copy(localB);
    rodGroup.quaternion.setFromUnitVectors(zAxis, negDir);
    rodGroup.scale.set(1, 1, totalLen * 0.65);
  }

  return { root, alignBetween };
}

function createDynamicCable(THREE, radius, material) {
  const geo = new THREE.CylinderGeometry(radius, radius, 1, 8);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, 0.5);
  const mesh = new THREE.Mesh(geo, material);

  const dir = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);

  function alignBetween(localA, localB) {
    dir.subVectors(localB, localA);
    const len = Math.max(0.005, dir.length());
    dir.normalize();
    mesh.position.copy(localA);
    mesh.quaternion.setFromUnitVectors(zAxis, dir);
    mesh.scale.set(1, 1, len);
  }

  return { mesh, alignBetween };
}

/**
 * Construye el modelo articulado completo de la Grúa WZY CRANE (SUPER POWER).
 * @param {object} THREE - Módulo Three.js cargado por ESM.
 */
export function createWzyCraneModel(THREE) {
  const materials = {
    craneYellow: new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.32,
      metalness: 0.25,
    }),
    blackGloss: new THREE.MeshStandardMaterial({
      color: 0x161922,
      roughness: 0.36,
      metalness: 0.35,
    }),
    blackMatte: new THREE.MeshStandardMaterial({
      color: 0x1f2430,
      roughness: 0.72,
      metalness: 0.15,
    }),
    rubberBlack: new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.88,
      metalness: 0.05,
    }),
    darkMetal: new THREE.MeshStandardMaterial({
      color: 0x2c3240,
      roughness: 0.45,
      metalness: 0.65,
    }),
    chromeSilver: new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.2,
      metalness: 0.9,
    }),
    glassBlack: new THREE.MeshStandardMaterial({
      color: 0x090d16,
      roughness: 0.12,
      metalness: 0.75,
    }),
    cableSteel: new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.5,
    }),
    ledOff: new THREE.MeshStandardMaterial({
      color: 0xfff8d6,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.2,
    }),
    ledOn: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffe066,
      emissiveIntensity: 2.6,
      roughness: 0.1,
    }),
  };

  const sideTexRight = createSideDecalTexture(THREE, false);
  const sideTexLeft = createSideDecalTexture(THREE, true);
  const rearTex = createRearDecalTexture(THREE);
  const boomBadgeTex = createBoomBadgeTexture(THREE);

  // 1. Raíz del vehículo
  const root = new THREE.Group();
  root.name = "crane_root";

  // 2. Chasis e infraestructura de orugas
  const chassis = new THREE.Group();
  chassis.name = "chassis";
  root.add(chassis);

  const halfSep = VEHICLE_SPECS.trackSeparation / 2;
  const trackLeft = buildTrackUnit(THREE, "track_left", halfSep, materials);
  const trackRight = buildTrackUnit(THREE, "track_right", -halfSep, materials);
  chassis.add(trackLeft.group, trackRight.group);

  // Travesaño central del chasis y corona giratoria
  const basePlate = new THREE.Mesh(
    new THREE.BoxGeometry(VEHICLE_SPECS.trackSeparation * 0.95, 0.016, 0.095),
    materials.blackMatte
  );
  basePlate.position.set(0, VEHICLE_SPECS.trackHeight * 0.55, 0);
  basePlate.castShadow = true;
  chassis.add(basePlate);

  const slewRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.038, 0.014, 24),
    materials.darkMetal
  );
  slewRing.position.set(0, VEHICLE_SPECS.trackHeight + 0.005, 0);
  chassis.add(slewRing);

  // 3. Plataforma giratoria (turret_pivot en eje Y vertical)
  const turretPivot = new THREE.Group();
  turretPivot.name = "turret_pivot";
  turretPivot.position.set(0, VEHICLE_SPECS.trackHeight + 0.012, 0);
  chassis.add(turretPivot);

  const tL = VEHICLE_SPECS.turretLength;
  const tW = VEHICLE_SPECS.turretWidth;
  const tH = VEHICLE_SPECS.turretHeight;

  // Cuerpo principal amarillo con calcomanías laterales (CRANE + WZY) y trasera (WZY COME AND JOIN OUR TEAM)
  const bodyMats = [
    new THREE.MeshStandardMaterial({ map: sideTexLeft, roughness: 0.32, metalness: 0.2 }),  // +X (izquierda del vehículo)
    new THREE.MeshStandardMaterial({ map: sideTexRight, roughness: 0.32, metalness: 0.2 }), // -X (derecha del vehículo)
    materials.craneYellow,
    materials.blackMatte,
    materials.craneYellow, // +Z frente
    new THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.32, metalness: 0.2 }),      // -Z atrás
  ];
  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(tW, tH, tL), bodyMats);
  bodyMesh.position.set(0, tH / 2, -0.015);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  turretPivot.add(bodyMesh);

  // Tapa negra superior del motor (parte trasera) + escape curvo negro
  const engineDeck = new THREE.Mesh(
    new THREE.BoxGeometry(tW * 0.88, 0.014, tL * 0.44),
    materials.blackGloss
  );
  engineDeck.position.set(0, tH + 0.006, -tL * 0.26);
  engineDeck.castShadow = true;
  turretPivot.add(engineDeck);

  const exhaust = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0045, 0.005, 0.018, 10),
    materials.blackGloss
  );
  exhaust.position.set(-tW * 0.32, tH + 0.018, -tL * 0.40);
  exhaust.rotation.x = -0.35;
  turretPivot.add(exhaust);

  // 4. Cabina del operador (lado izquierdo = +X viendo hacia +Z frente, exacto a las fotos 03 y 05)
  const cabin = new THREE.Group();
  cabin.name = "cabin";
  cabin.position.set(tW * 0.26, tH, 0.025);
  turretPivot.add(cabin);

  const cabBody = new THREE.Mesh(
    new THREE.BoxGeometry(VEHICLE_SPECS.cabinWidth, VEHICLE_SPECS.cabinHeight, VEHICLE_SPECS.cabinLength),
    materials.craneYellow
  );
  cabBody.position.set(0, VEHICLE_SPECS.cabinHeight / 2 - 0.008, 0);
  cabBody.castShadow = true;
  cabin.add(cabBody);

  // Ventanas negras polarizadas (frontal, lateral izquierda, trasera)
  const frontWin = new THREE.Mesh(new THREE.BoxGeometry(VEHICLE_SPECS.cabinWidth * 0.82, 0.036, 0.004), materials.glassBlack);
  frontWin.position.set(0, 0.028, VEHICLE_SPECS.cabinLength / 2 + 0.001);
  const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.034, VEHICLE_SPECS.cabinLength * 0.72), materials.glassBlack);
  sideWin.position.set(VEHICLE_SPECS.cabinWidth / 2 + 0.001, 0.028, 0.002);
  const rearWin = new THREE.Mesh(new THREE.BoxGeometry(VEHICLE_SPECS.cabinWidth * 0.7, 0.024, 0.004), materials.glassBlack);
  rearWin.position.set(0, 0.028, -VEHICLE_SPECS.cabinLength / 2 - 0.001);
  cabin.add(frontWin, sideWin, rearWin);

  // Luces LED funcionales (#7 LUZ) en techo/frente de cabina + faro frontal
  const ledMeshes = [];
  const ledGeo = new THREE.BoxGeometry(0.012, 0.007, 0.005);
  for (const lx of [-0.011, 0.011]) {
    const led = new THREE.Mesh(ledGeo, materials.ledOff);
    led.position.set(lx, 0.052, VEHICLE_SPECS.cabinLength / 2 + 0.002);
    cabin.add(led);
    ledMeshes.push(led);
  }
  const headLight = new THREE.PointLight(0xffe066, 0, 0.9, 2);
  headLight.position.set(0, 0.055, VEHICLE_SPECS.cabinLength / 2 + 0.02);
  cabin.add(headLight);

  // Indicador LED sutil de grabación (#8 GRABAR_SECUENCIA)
  const recLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.0045, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0x000000 })
  );
  recLed.position.set(0, 0.059, 0);
  cabin.add(recLed);

  // 5. Cabrestante superior negro (winch_gantry) detrás del pivote de la pluma
  const gantry = new THREE.Group();
  gantry.name = "winch_gantry";
  gantry.position.set(-0.014, tH, -0.018);
  turretPivot.add(gantry);

  const gantryBase = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.038, 0.044), materials.blackGloss);
  gantryBase.position.set(0, 0.019, 0);
  gantryBase.castShadow = true;
  const winchDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.032, 14), materials.darkMetal);
  winchDrum.rotation.z = Math.PI / 2;
  winchDrum.position.set(0, 0.022, -0.004);
  gantry.add(gantryBase, winchDrum);

  // 6. Pivote real del brazo de celosía (boom_pivot en el pasador frontal-derecho)
  const boomPivot = new THREE.Group();
  boomPivot.name = "boom_pivot";
  boomPivot.position.set(-0.014, tH * 0.72, 0.038);
  turretPivot.add(boomPivot);

  const { boomGroup, tipGroup } = buildLatticeBoom(THREE, materials, boomBadgeTex);
  boomPivot.add(boomGroup);

  // 7. Pivote del gancho colgante en la punta de la pluma (se compensa ángulo para colgar vertical)
  const hookPivot = new THREE.Group();
  hookPivot.name = "hook_pivot";
  hookPivot.position.set(0, -0.012, 0.018);
  tipGroup.add(hookPivot);

  const hookCableGeo = new THREE.CylinderGeometry(0.0014, 0.0014, 1, 8);
  hookCableGeo.translate(0, -0.5, 0);
  const hookCable = new THREE.Mesh(hookCableGeo, materials.cableSteel);
  hookCable.name = "hook_cable";
  hookPivot.add(hookCable);

  const hookBlock = new THREE.Group();
  hookBlock.name = "hook_block";
  const blockMesh = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.026, 0.016), materials.blackGloss);
  blockMesh.castShadow = true;
  const hookCurve = new THREE.Mesh(new THREE.TorusGeometry(0.0075, 0.0022, 8, 14, Math.PI * 1.45), materials.chromeSilver);
  hookCurve.position.set(0, -0.018, 0);
  hookCurve.rotation.z = Math.PI * 0.75;
  hookBlock.add(blockMesh, hookCurve);
  hookPivot.add(hookBlock);

  // 8. Pistones hidráulicos inferiores (izquierdo y derecho) + cables tensores superiores
  const pistonLeft = createDynamicCylinder(THREE, 0.0046, 0.0028, materials);
  const pistonRight = createDynamicCylinder(THREE, 0.0046, 0.0028, materials);
  pistonLeft.root.name = "piston_left";
  pistonRight.root.name = "piston_right";
  turretPivot.add(pistonLeft.root, pistonRight.root);

  const cableLeft = createDynamicCable(THREE, 0.0012, materials.cableSteel);
  const cableRight = createDynamicCable(THREE, 0.0012, materials.cableSteel);
  turretPivot.add(cableLeft.mesh, cableRight.mesh);

  // Anclajes locales en turretPivot y en boomPivot
  const turretPistonL = new THREE.Vector3(-0.014 + 0.016, tH * 0.34, 0.068);
  const turretPistonR = new THREE.Vector3(-0.014 - 0.016, tH * 0.34, 0.068);
  const boomPistonLocalL = new THREE.Vector3(0.016, -0.014, VEHICLE_SPECS.boomLength * 0.36);
  const boomPistonLocalR = new THREE.Vector3(-0.016, -0.014, VEHICLE_SPECS.boomLength * 0.36);

  const gantryAnchorL = new THREE.Vector3(-0.014 + 0.014, tH + 0.036, -0.016);
  const gantryAnchorR = new THREE.Vector3(-0.014 - 0.014, tH + 0.036, -0.016);
  const boomTipAnchorLocalL = new THREE.Vector3(0.014, 0.014, VEHICLE_SPECS.boomLength * 0.96);
  const boomTipAnchorLocalR = new THREE.Vector3(-0.014, 0.014, VEHICLE_SPECS.boomLength * 0.96);

  const tmpVec = new THREE.Vector3();

  function boomLocalToTurret(localPt, targetVec) {
    // boomPivot solo rota en X (elevación negativa en Three.js = punta hacia +Y)
    targetVec.copy(localPt);
    targetVec.applyAxisAngle(new THREE.Vector3(1, 0, 0), boomPivot.rotation.x);
    targetVec.add(boomPivot.position);
    return targetVec;
  }

  /**
   * Aplica la pose cinemática calculada por twin-motion.js al modelo 3D.
   */
  function applyPose(pose) {
    root.position.set(pose.x, 0, pose.z);
    root.rotation.y = pose.headingRad;

    turretPivot.rotation.y = pose.turretRad;
    // En Three.js rotación -X levanta el brazo (+Z sube hacia +Y)
    boomPivot.rotation.x = -pose.boomRad;

    // Compensar inclinación de pluma para que el cable y gancho cuelguen siempre verticales
    hookPivot.rotation.x = pose.boomRad;

    // Actualizar cable y posición del gancho
    const drop = Math.max(VEHICLE_SPECS.hookMinDrop, pose.hookDropM);
    hookCable.scale.set(1, drop, 1);
    hookBlock.position.set(0, -drop, 0);

    // Actualizar eslabones y ruedas de orugas
    trackLeft.updateTreads(pose.trackLeftDist);
    trackRight.updateTreads(pose.trackRightDist);

    // Actualizar pistones hidráulicos y cables tensores dinámicos
    pistonLeft.alignBetween(turretPistonL, boomLocalToTurret(boomPistonLocalL, tmpVec));
    pistonRight.alignBetween(turretPistonR, boomLocalToTurret(boomPistonLocalR, tmpVec));
    cableLeft.alignBetween(gantryAnchorL, boomLocalToTurret(boomTipAnchorLocalL, tmpVec));
    cableRight.alignBetween(gantryAnchorR, boomLocalToTurret(boomTipAnchorLocalR, tmpVec));

    // Luces LED (#7) y grabación (#8)
    const ledMat = pose.lightsOn ? materials.ledOn : materials.ledOff;
    ledMeshes.forEach((m) => {
      m.material = ledMat;
    });
    headLight.intensity = pose.lightsOn ? 1.8 : 0;
    recLed.material.emissive.setHex(pose.recordingOn ? 0xef4444 : 0x000000);
    recLed.material.emissiveIntensity = pose.recordingOn ? 2.2 : 0;
  }

  return {
    root,
    nodes: {
      crane_root: root,
      chassis,
      track_left: trackLeft.group,
      track_right: trackRight.group,
      turret_pivot: turretPivot,
      cabin,
      boom_pivot: boomPivot,
      boom_tip_pulley: tipGroup,
      hook_pivot: hookPivot,
      hook_cable: hookCable,
      hook_block: hookBlock,
      piston_left: pistonLeft.root,
      piston_right: pistonRight.root,
    },
    specs: VEHICLE_SPECS,
    applyPose,
  };
}
