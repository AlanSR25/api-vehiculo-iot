/**
 * twin-viewer.js - Visor 3D Three.js interactivo para la Grúa WZY CRANE (Práctica 5.4).
 * - Escenario de obra de construcción 3D: montañas en el horizonte, terreno texturizado, conos,
 *   vallas de seguridad, zona de descarga y cargas interactivas que el gancho puede izar y soltar.
 * - Iluminación PBR, sombras suaves, órbita 360°, zoom, pantalla completa, 6 vistas y medición de FPS.
 */

import * as THREE from "https://esm.sh/three@0.170.0";
import { OrbitControls } from "https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js";
import { createWzyCraneModel } from "./twin-model.js?v=20261209b";

const CAMERA_PRESETS = Object.freeze({
  iso45: { pos: [0.48, 0.34, 0.48], target: [0.0, 0.12, 0.08] },
  front: { pos: [0.0, 0.18, 0.60], target: [0.0, 0.12, 0.06] },
  back: { pos: [0.0, 0.18, -0.50], target: [0.0, 0.11, 0.02] },
  left: { pos: [0.56, 0.20, 0.08], target: [0.0, 0.12, 0.08] },
  right: { pos: [-0.56, 0.20, 0.08], target: [0.0, 0.12, 0.08] },
  top: { pos: [0.0, 0.72, 0.10], target: [0.0, 0.06, 0.08] },
});

function createGroundTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");

  // Tierra compactada cálida de obra
  ctx.fillStyle = "#5c4a38";
  ctx.fillRect(0, 0, 512, 512);

  // Grano de grava/tierra ligero
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 1 + Math.random() * 2.2;
    ctx.fillStyle = i % 2 === 0 ? "rgba(180,145,105,0.18)" : "rgba(40,30,22,0.22)";
    ctx.fillRect(x, y, r, r);
  }

  // Cuadrícula métrica sutil de referencia
  ctx.strokeStyle = "rgba(255,255,255,0.07)";
  ctx.lineWidth = 1;
  for (let k = 0; k <= 512; k += 64) {
    ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k, 512); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, k); ctx.lineTo(512, k); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDropZoneTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(22, 163, 74, 0.35)";
  ctx.fillRect(0, 0, 256, 256);

  // Borde rayado verde/amarillo
  ctx.strokeStyle = "#4ade80";
  ctx.lineWidth = 14;
  ctx.strokeRect(8, 8, 240, 240);

  ctx.fillStyle = "#dcfce7";
  ctx.font = "900 26px Arial Black, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("ZONA DE", 128, 114);
  ctx.fillText("DESCARGA", 128, 148);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildConstructionEnvironment(scene) {
  // 1. Suelo texturizado de obra
  const groundTex = createGroundTexture();
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 48),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.92, metalness: 0.04 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // 2. Montañas y cerros low-poly en el horizonte
  const mountainMat1 = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.92, flatShading: true });
  const mountainMat2 = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.88, flatShading: true });
  const mountainMat3 = new THREE.MeshStandardMaterial({ color: 0x5b4c3e, roughness: 0.94, flatShading: true });

  const peaks = [
    [-3.6, -4.4, 1.8, 1.5, mountainMat1],
    [-1.4, -5.2, 2.3, 2.1, mountainMat2],
    [1.6, -4.9, 2.0, 1.8, mountainMat1],
    [4.1, -3.8, 1.7, 1.4, mountainMat3],
    [4.9, -0.5, 1.6, 1.3, mountainMat2],
    [4.4, 3.2, 1.9, 1.6, mountainMat1],
    [1.2, 5.0, 2.2, 1.9, mountainMat3],
    [-2.4, 4.7, 1.8, 1.5, mountainMat2],
    [-4.8, 2.0, 1.7, 1.4, mountainMat1],
    [-4.9, -1.6, 1.9, 1.6, mountainMat3],
  ];
  for (const [x, z, r, h, mat] of peaks) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), mat);
    cone.position.set(x, h / 2 - 0.05, z);
    cone.rotation.y = x * 0.7;
    scene.add(cone);
  }

  // 3. Montículos de tierra/grava en la obra
  const dirtMat = new THREE.MeshStandardMaterial({ color: 0x7c5c3e, roughness: 0.95, flatShading: true });
  for (const [x, z, r, h] of [[-0.85, -0.75, 0.24, 0.11], [0.92, -0.68, 0.28, 0.13], [-0.95, 0.82, 0.22, 0.10]]) {
    const mound = new THREE.Mesh(new THREE.ConeGeometry(r, h, 9), dirtMat);
    mound.position.set(x, h / 2, z);
    mound.receiveShadow = true;
    mound.castShadow = true;
    scene.add(mound);
  }

  // 4. Conos de seguridad naranjas con franja blanca
  const coneOrange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.45 });
  const coneWhite = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });

  const makeCone = (x, z) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.006, 0.044), coneBaseMat);
    base.position.y = 0.003;
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.017, 0.055, 10), coneOrange);
    body.position.y = 0.032;
    body.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.012, 0.014, 10), coneWhite);
    stripe.position.y = 0.034;
    g.add(base, body, stripe);
    scene.add(g);
  };
  for (const [cx, cz] of [[-0.55, 0.55], [0.55, 0.55], [-0.55, -0.45], [0.55, -0.45]]) {
    makeCone(cx, cz);
  }

  // 5. Barrera de obra amarillo/negro detrás
  const barrierMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4 });
  const legMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.4 });
  const barrier = new THREE.Group();
  barrier.position.set(0, 0, -0.62);
  const plank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.038, 0.012), barrierMat);
  plank.position.y = 0.068;
  plank.castShadow = true;
  const legL = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.085, 0.014), legMat);
  legL.position.set(-0.18, 0.042, 0);
  const legR = legL.clone();
  legR.position.x = 0.18;
  barrier.add(plank, legL, legR);
  scene.add(barrier);

  // 6. Zona de Descarga interactiva (a la izquierda-frente de la grúa)
  const dropZonePos = new THREE.Vector3(-0.32, 0.002, 0.28);
  const dropZoneMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.24, 0.24),
    new THREE.MeshStandardMaterial({ map: createDropZoneTexture(), transparent: true, roughness: 0.8 })
  );
  dropZoneMesh.rotation.x = -Math.PI / 2;
  dropZoneMesh.position.copy(dropZonePos);
  dropZoneMesh.receiveShadow = true;
  scene.add(dropZoneMesh);

  return { dropZonePos, dropZoneRadius: 0.13 };
}

function buildInteractiveCargoItems(scene) {
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.85, roughness: 0.2 });

  const makeCargo = ({ id, name, initPos, meshBuilder, halfH }) => {
    const group = new THREE.Group();
    group.name = id;
    const body = meshBuilder();
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    // Argolla metálica superior para el gancho
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0022, 8, 14), ringMat);
    ring.position.y = halfH + 0.006;
    group.add(ring);

    group.position.set(initPos[0], halfH, initPos[2]);
    scene.add(group);
    return {
      id,
      name,
      group,
      halfH,
      initPos: [...initPos],
      delivered: false,
      attached: false,
    };
  };

  // 1) Tronco / Viga de madera (frente al gancho inicial para probar subir/bajar al instante!)
  const woodItem = makeCargo({
    id: "cargo_wood",
    name: "Viga de madera",
    initPos: [-0.015, 0, 0.35],
    halfH: 0.018,
    meshBuilder: () => {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.11, 14),
        new THREE.MeshStandardMaterial({ color: 0xa16207, roughness: 0.82 })
      );
      m.rotation.z = Math.PI / 2;
      return m;
    },
  });

  // 2) Caja de suministros roja/amarilla
  const crateItem = makeCargo({
    id: "cargo_crate",
    name: "Caja de obra",
    initPos: [0.22, 0, 0.32],
    halfH: 0.022,
    meshBuilder: () =>
      new THREE.Mesh(
        new THREE.BoxGeometry(0.056, 0.044, 0.056),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5, metalness: 0.2 })
      ),
  });

  // 3) Barril metálico azul
  const barrelItem = makeCargo({
    id: "cargo_barrel",
    name: "Barril metálico",
    initPos: [0.16, 0, 0.44],
    halfH: 0.026,
    meshBuilder: () =>
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.052, 16),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.55 })
      ),
  });

  return [woodItem, crateItem, barrelItem];
}

export class TwinViewer3D {
  constructor({ container, motionController, onFrameStats = null, onCargoEvent = null, onError = null }) {
    this.container = container;
    this.motion = motionController;
    this.onFrameStats = onFrameStats;
    this.onCargoEvent = onCargoEvent;
    this.onError = onError;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.crane = null;

    this.env = null;
    this.cargos = [];
    this.attachedCargo = null;
    this.releaseCooldownUntil = 0;
    this._hookWorldPos = new THREE.Vector3();

    this.rafId = null;
    this.lastFrameTime = 0;
    this.fpsAccumTime = 0;
    this.fpsFrames = 0;
    this.currentFps = 0;
    this.resizeObserver = null;
    this.disposed = false;
  }

  init() {
    if (!this.container) throw new Error("Contenedor 3D no encontrado.");
    if (this.rafId) return;

    try {
      const width = Math.max(280, this.container.clientWidth || 640);
      const height = Math.max(260, this.container.clientHeight || 400);

      this.scene = new THREE.Scene();
      // Cielo de obra al atardecer suave (mucho más vivo y con buen contraste para la grúa amarilla/negra)
      this.scene.background = new THREE.Color(0x16263d);
      this.scene.fog = new THREE.Fog(0x16263d, 2.8, 7.6);

      this.camera = new THREE.PerspectiveCamera(42, width / height, 0.01, 25);
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.18;

      this.container.innerHTML = "";
      this.container.appendChild(this.renderer.domElement);

      // Iluminación cálida de sol + cielo
      const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x453526, 1.05);
      this.scene.add(hemi);

      const sunLight = new THREE.DirectionalLight(0xfff4d6, 1.65);
      sunLight.position.set(1.1, 1.7, 1.1);
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(1024, 1024);
      sunLight.shadow.camera.near = 0.1;
      sunLight.shadow.camera.far = 5.5;
      const d = 1.5;
      sunLight.shadow.camera.left = -d;
      sunLight.shadow.camera.right = d;
      sunLight.shadow.camera.top = d;
      sunLight.shadow.camera.bottom = -d;
      sunLight.shadow.bias = -0.0005;
      this.scene.add(sunLight);

      const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
      fillLight.position.set(-1.1, 0.7, -0.9);
      this.scene.add(fillLight);

      // Entorno de obra + montañas + zona de descarga + 3 cargas interactivas
      this.env = buildConstructionEnvironment(this.scene);
      this.cargos = buildInteractiveCargoItems(this.scene);

      // Modelo 3D articulado fiel de la Grúa WZY CRANE
      this.crane = createWzyCraneModel(THREE);
      this.scene.add(this.crane.root);
      this.crane.applyPose(this.motion.pose);

      // OrbitControls 360° + Zoom
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.minDistance = 0.22;
      this.controls.maxDistance = 3.2;
      this.controls.maxPolarAngle = Math.PI * 0.485;

      this.setCameraPreset("iso45");

      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
      window.addEventListener("resize", () => this.resize());

      this.lastFrameTime = performance.now();
      this._loop(this.lastFrameTime);
      this._notifyCargoState("Baja el gancho (#6) sobre la viga de madera para engancharla.");
    } catch (err) {
      this.onError?.(err);
      throw err;
    }
  }

  releaseCargo() {
    if (!this.attachedCargo) return false;
    const item = this.attachedCargo;
    this.attachedCargo = null;
    item.attached = false;
    item.group.position.y = item.halfH;
    this.releaseCooldownUntil = performance.now() + 1800;

    // Verificar si se soltó dentro de la Zona de Descarga verde
    const dx = item.group.position.x - this.env.dropZonePos.x;
    const dz = item.group.position.z - this.env.dropZonePos.z;
    if (Math.hypot(dx, dz) <= this.env.dropZoneRadius) {
      item.delivered = true;
      this._notifyCargoState(`¡${item.name} entregada en Zona de Descarga!`);
    } else {
      this._notifyCargoState(`${item.name} soltada.`);
    }
    return true;
  }

  resetCargos() {
    this.attachedCargo = null;
    this.releaseCooldownUntil = 0;
    for (const c of this.cargos) {
      c.attached = false;
      c.delivered = false;
      c.group.position.set(c.initPos[0], c.halfH, c.initPos[2]);
      c.group.rotation.set(0, 0, 0);
    }
    this._notifyCargoState("Cargas reiniciadas en la obra.");
  }

  _updateInteractiveCargo(now) {
    if (!this.crane?.nodes?.hook_block || !this.cargos.length) return;
    this.crane.root.updateMatrixWorld(true);
    this.crane.nodes.hook_block.getWorldPosition(this._hookWorldPos);

    if (this.attachedCargo) {
      // Colgar la carga justo debajo del gancho (sin atravesar el suelo)
      const targetY = Math.max(this.attachedCargo.halfH, this._hookWorldPos.y - this.attachedCargo.halfH - 0.015);
      this.attachedCargo.group.position.set(this._hookWorldPos.x, targetY, this._hookWorldPos.z);
      this.attachedCargo.group.rotation.y = this.motion.pose.headingRad + this.motion.pose.turretRad;

      // Auto-soltar si toca el suelo DENTRO de la zona de descarga verde
      const dx = this.attachedCargo.group.position.x - this.env.dropZonePos.x;
      const dz = this.attachedCargo.group.position.z - this.env.dropZonePos.z;
      if (targetY <= this.attachedCargo.halfH + 0.004 && Math.hypot(dx, dz) <= this.env.dropZoneRadius) {
        this.releaseCargo();
      }
      return;
    }

    if (now < this.releaseCooldownUntil) return;

    // Auto-enganchar si el gancho se acerca a una carga no entregada
    for (const c of this.cargos) {
      if (c.delivered) continue;
      const dist = this._hookWorldPos.distanceTo(c.group.position);
      if (dist <= 0.075) {
        this.attachedCargo = c;
        c.attached = true;
        this._notifyCargoState(`Enganchado: ${c.name} · Usa SUBIR (#5) y llévala a la zona verde`);
        break;
      }
    }
  }

  _notifyCargoState(message) {
    const delivered = this.cargos.filter((c) => c.delivered).length;
    this.onCargoEvent?.({
      delivered,
      total: this.cargos.length,
      attachedName: this.attachedCargo?.name || null,
      message,
    });
  }

  setCameraPreset(presetName = "iso45") {
    const p = CAMERA_PRESETS[presetName] || CAMERA_PRESETS.iso45;
    if (!this.camera || !this.controls) return;
    const cx = this.motion.pose.x || 0;
    const cz = this.motion.pose.z || 0;
    this.camera.position.set(cx + p.pos[0], p.pos[1], cz + p.pos[2]);
    this.controls.target.set(cx + p.target[0], p.target[1], cz + p.target[2]);
    this.controls.update();
  }

  zoom(factor) {
    if (!this.camera || !this.controls) return;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const nextDist = Math.max(this.controls.minDistance, Math.min(this.controls.maxDistance, dir.length() * factor));
    dir.setLength(nextDist);
    this.camera.position.copy(this.controls.target).add(dir);
    this.controls.update();
  }

  toggleFullscreen() {
    const target = this.container.closest(".twin-stage-card") || this.container;
    if (!document.fullscreenElement) {
      target.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  resize() {
    if (!this.container || !this.renderer || !this.camera) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  _loop(now) {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame((t) => this._loop(t));

    const dtSec = Math.min((now - this.lastFrameTime) / 1000, 0.05);
    this.lastFrameTime = now;

    const snap = this.motion.step(dtSec);
    this.crane.applyPose(snap.pose);
    this._updateInteractiveCargo(now);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this.fpsAccumTime += dtSec;
    this.fpsFrames += 1;
    if (this.fpsAccumTime >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumTime);
      this.fpsAccumTime = 0;
      this.fpsFrames = 0;
      this.onFrameStats?.({ fps: this.currentFps, snapshot: snap });
    }
  }

  dispose() {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.resizeObserver?.disconnect();
    this.controls?.dispose();
    this.renderer?.dispose();
  }
}
