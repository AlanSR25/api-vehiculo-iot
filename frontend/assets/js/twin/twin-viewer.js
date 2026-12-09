/**
 * twin-viewer.js - Visor 3D Three.js para el Gemelo Digital de la Grúa WZY CRANE (Práctica 5.4).
 * - Carga Three.js y OrbitControls por ESM CDN (sin build step, compatible con GitHub Pages).
 * - Iluminación PBR, sombras suaves, suelo con cuadrícula métrica, zoom, órbita 360°, pantalla completa y 6 vistas.
 * - Un solo bucle requestAnimationFrame con delta acotado y medición real de FPS.
 */

import * as THREE from "https://esm.sh/three@0.170.0";
import { OrbitControls } from "https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js";
import { createWzyCraneModel } from "./twin-model.js?v=20261209a";

const CAMERA_PRESETS = Object.freeze({
  iso45: { pos: [0.42, 0.30, 0.42], target: [0.0, 0.12, 0.08] },
  front: { pos: [0.0, 0.16, 0.56], target: [0.0, 0.12, 0.06] },
  back: { pos: [0.0, 0.16, -0.46], target: [0.0, 0.11, 0.02] },
  left: { pos: [0.52, 0.18, 0.08], target: [0.0, 0.12, 0.08] },
  right: { pos: [-0.52, 0.18, 0.08], target: [0.0, 0.12, 0.08] },
  top: { pos: [0.0, 0.65, 0.09], target: [0.0, 0.06, 0.08] },
});

export class TwinViewer3D {
  constructor({ container, motionController, onFrameStats = null, onError = null }) {
    this.container = container;
    this.motion = motionController;
    this.onFrameStats = onFrameStats;
    this.onError = onError;

    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;
    this.crane = null;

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
    if (this.rafId) return; // evitar bucles duplicados

    try {
      const width = Math.max(280, this.container.clientWidth || 640);
      const height = Math.max(260, this.container.clientHeight || 400);

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x0b1220);
      this.scene.fog = new THREE.Fog(0x0b1220, 1.8, 4.5);

      this.camera = new THREE.PerspectiveCamera(42, width / height, 0.01, 20);
      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;

      this.container.innerHTML = "";
      this.container.appendChild(this.renderer.domElement);

      // Iluminación PBR de estudio
      const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95);
      this.scene.add(hemi);

      const dirLight = new THREE.DirectionalLight(0xffffff, 1.55);
      dirLight.position.set(0.8, 1.4, 0.9);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(1024, 1024);
      dirLight.shadow.camera.near = 0.1;
      dirLight.shadow.camera.far = 4.5;
      const d = 1.2;
      dirLight.shadow.camera.left = -d;
      dirLight.shadow.camera.right = d;
      dirLight.shadow.camera.top = d;
      dirLight.shadow.camera.bottom = -d;
      dirLight.shadow.bias = -0.0005;
      this.scene.add(dirLight);

      const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.5);
      rimLight.position.set(-0.9, 0.6, -0.8);
      this.scene.add(rimLight);

      // Suelo y cuadrícula métrica (cada cuadro = 10 cm)
      const floorGeo = new THREE.PlaneGeometry(5, 5);
      const floorMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.85,
        metalness: 0.1,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this.scene.add(floor);

      const grid = new THREE.GridHelper(4, 40, 0x38bdf8, 0x1e293b);
      grid.position.y = 0.0008;
      this.scene.add(grid);

      // Modelo 3D articulado fiel de la Grúa WZY CRANE
      this.crane = createWzyCraneModel(THREE);
      this.scene.add(this.crane.root);
      this.crane.applyPose(this.motion.pose);

      // OrbitControls 360° + Zoom
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.08;
      this.controls.minDistance = 0.22;
      this.controls.maxDistance = 2.6;
      this.controls.maxPolarAngle = Math.PI * 0.49;

      this.setCameraPreset("iso45");

      // Adaptación responsiva al contenedor
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
      window.addEventListener("resize", () => this.resize());

      // Iniciar único bucle requestAnimationFrame
      this.lastFrameTime = performance.now();
      this._loop(this.lastFrameTime);
    } catch (err) {
      this.onError?.(err);
      throw err;
    }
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
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    // Medición real de FPS (cada 500 ms)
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
