/**
 * twin-controller.js - Puente UI del Gemelo Digital 5.4 integrado en CONTROL existente.
 * Une TwinViewer3D + TwinMotionController + TwinSyncController + 4 modalidades (Joystick, CV, Giroscopio, Voz IA).
 */

import { TwinMotionController } from "./twin-motion.js?v=20261209a";
import { TwinSyncController, TwinMode, InputModality } from "./twin-sync.js?v=20261209a";
import { TwinViewer3D } from "./twin-viewer.js?v=20261209b";
import { TwinGyroModality, TwinVoiceModality, TwinCvModality } from "./twin-modalities.js?v=20261209a";
import { VirtualJoystick } from "../components/joystick.js?v=20261206a";

const DIR_TO_CODE = {
  AVANZAR: 1,
  RETROCEDER: 2,
  IZQUIERDA: 3,
  DERECHA: 4,
  NEUTRAL: 9,
};

export class DigitalTwinApp {
  constructor({ sendRestCommand, getToken, onRequireLogin }) {
    this.sendRestCommand = sendRestCommand;
    this.getToken = getToken;
    this.onRequireLogin = onRequireLogin;

    this.motion = new TwinMotionController();
    this.sync = new TwinSyncController({
      motionController: this.motion,
      sendRestCommand,
      onEvent: (ev) => this._onSyncEvent(ev),
    });

    this.viewer = null;
    this.viewerInitialized = false;
    this.gyro = null;
    this.voice = null;
    this.cv = null;
    this.dom = {};
  }

  init() {
    this.dom = {
      viewport: document.getElementById("twinViewport3d"),
      loadingBadge: document.getElementById("twinLoadingBadge"),
      fpsBadge: document.getElementById("twinFpsBadge"),
      modeBadge: document.getElementById("twinModeBadge"),
      poseSourceBadge: document.getElementById("twinPoseSourceBadge"),
      modalityBadge: document.getElementById("twinModalityBadge"),
      latencyText: document.getElementById("twinLatencyText"),
      lastCmdText: document.getElementById("twinLastCmdText"),
      httpText: document.getElementById("twinHttpText"),
      wssText: document.getElementById("twinWssText"),
      poseCoordsText: document.getElementById("twinPoseCoordsText"),
      feedbackBanner: document.getElementById("twinFeedbackBanner"),

      btnModeDemo: document.getElementById("btnTwinModeDemo"),
      btnModeReal: document.getElementById("btnTwinModeReal"),
      btnStop: document.getElementById("btnTwinStop"),
      btnZoomIn: document.getElementById("btnTwinZoomIn"),
      btnZoomOut: document.getElementById("btnTwinZoomOut"),
      btnResetView: document.getElementById("btnTwinResetView"),
      btnResetPose: document.getElementById("btnTwinResetPose"),
      btnFullscreen: document.getElementById("btnTwinFullscreen"),
      cargoBadge: document.getElementById("twinCargoBadge"),
      btnReleaseCargo: document.getElementById("btnTwinReleaseCargo"),
      btnResetCargos: document.getElementById("btnTwinResetCargos"),
      camButtons: Array.from(document.querySelectorAll("[data-twin-cam]")),

      // Controles de prueba articular DEMO
      demoJointsCard: document.getElementById("twinDemoJointsCard"),
      sliderTurret: document.getElementById("twinSliderTurret"),
      sliderBoom: document.getElementById("twinSliderBoom"),
      sliderHook: document.getElementById("twinSliderHook"),
      valTurret: document.getElementById("twinValTurret"),
      valBoom: document.getElementById("twinValBoom"),
      valHook: document.getElementById("twinValHook"),

      // Selector de 4 modalidades
      modButtons: Array.from(document.querySelectorAll("[data-twin-modality]")),
      panelJoystick: document.getElementById("twinPanelJoystick"),
      panelCv: document.getElementById("twinPanelCv"),
      panelGyro: document.getElementById("twinPanelGyro"),
      panelVoice: document.getElementById("twinPanelVoice"),

      // Joystick del gemelo + botones mecanismos
      twinJoystick: document.getElementById("twinJoystickContainer"),
      twinJoystickDir: document.getElementById("twinJoystickDir"),
      cmdButtons: Array.from(document.querySelectorAll("[data-twin-cmd]")),

      // CV
      cvVideo: document.getElementById("twinCvVideo"),
      btnCvStart: document.getElementById("btnTwinCvStart"),
      btnCvStop: document.getElementById("btnTwinCvStop"),
      cvStatus: document.getElementById("twinCvStatus"),

      // Giroscopio
      btnGyroStart: document.getElementById("btnTwinGyroStart"),
      btnGyroCal: document.getElementById("btnTwinGyroCal"),
      btnGyroHold: document.getElementById("btnTwinGyroHold"),
      gyroStatus: document.getElementById("twinGyroStatus"),

      // Voz IA (con confirmación explícita obligatoria)
      btnVoiceListen: document.getElementById("btnTwinVoiceListen"),
      inputVoiceText: document.getElementById("inputTwinVoiceText"),
      btnVoiceInterpret: document.getElementById("btnTwinVoiceInterpret"),
      voiceProposalText: document.getElementById("twinVoiceProposalText"),
      btnVoiceConfirm: document.getElementById("btnTwinVoiceConfirm"),
      btnVoiceReject: document.getElementById("btnTwinVoiceReject"),
    };

    this._initModalities();
    this._bindEvents();
    this._renderModeUI();
  }

  ensureViewerStarted() {
    if (this.viewerInitialized || !this.dom.viewport) return;
    this.viewerInitialized = true;
    this.viewer = new TwinViewer3D({
      container: this.dom.viewport,
      motionController: this.motion,
      onFrameStats: ({ fps, snapshot }) => this._renderFrameStats(fps, snapshot),
      onCargoEvent: ({ delivered, total, attachedName, message }) => {
        if (this.dom.cargoBadge) {
          this.dom.cargoBadge.textContent = attachedName
            ? `Carga: ${attachedName} (${delivered}/${total})`
            : `Cargas: ${delivered}/${total}`;
        }
        if (this.dom.btnReleaseCargo) this.dom.btnReleaseCargo.disabled = !attachedName;
        if (message && delivered > 0) this._showBanner(message, "success");
      },
      onError: (err) => this._showBanner(`Error cargando WebGL/Three.js: ${err.message}`, "danger"),
    });
    try {
      this.viewer.init();
      this.dom.loadingBadge?.classList.add("d-none");
    } catch {
      if (this.dom.loadingBadge) this.dom.loadingBadge.textContent = "Error WebGL";
    }
  }

  onTabShown() {
    this.ensureViewerStarted();
    setTimeout(() => this.viewer?.resize(), 60);
  }

  setConnectivity(status) {
    this.sync.setConnectivity(status);
    this._renderModeUI();
  }

  setVehicleId(id) {
    this.sync.setVehicleId(id);
  }

  setEnabledCodes(codes) {
    this.sync.setEnabledCodes(codes);
  }

  handleWssEvent(msg) {
    const res = this.sync.handleWssEvent(msg);
    this._renderTelemetry();
    return res;
  }

  _initModalities() {
    if (this.dom.twinJoystick) {
      new VirtualJoystick(this.dom.twinJoystick, (dir) => {
        if (this.dom.twinJoystickDir) this.dom.twinJoystickDir.textContent = dir;
        const code = DIR_TO_CODE[dir] ?? 9;
        this.sync.submitCommand({ modality: InputModality.JOYSTICK, code, origen: `TWIN_JOY_${dir}` });
      });
    }

    this.gyro = new TwinGyroModality({
      onCommand: (payload) => this.sync.submitCommand(payload),
      onTelemetry: ({ dBeta, dGamma, label }) => {
        if (this.dom.gyroStatus) this.dom.gyroStatus.textContent = `${label} (β:${dBeta}° γ:${dGamma}°)`;
      },
    });

    this.voice = new TwinVoiceModality({
      getToken: this.getToken,
      onStatus: (txt) => {
        if (this.dom.voiceProposalText) this.dom.voiceProposalText.textContent = txt;
      },
      onProposal: (prop, motivo) => {
        if (prop) {
          if (this.dom.voiceProposalText) {
            this.dom.voiceProposalText.textContent = `Propuesta: "${prop.transcripcion}" → ${prop.codigo} (#${prop.code}, ${prop.duracion_ms} ms) [${prop.proveedor}]`;
          }
          if (this.dom.btnVoiceConfirm) this.dom.btnVoiceConfirm.disabled = false;
          if (this.dom.btnVoiceReject) this.dom.btnVoiceReject.disabled = false;
        } else {
          if (this.dom.voiceProposalText) this.dom.voiceProposalText.textContent = motivo;
          if (this.dom.btnVoiceConfirm) this.dom.btnVoiceConfirm.disabled = true;
          if (this.dom.btnVoiceReject) this.dom.btnVoiceReject.disabled = true;
        }
      },
    });

    this.cv = new TwinCvModality({
      videoEl: this.dom.cvVideo,
      onCommand: (payload) => this.sync.submitCommand(payload),
      onStatus: (txt) => {
        if (this.dom.cvStatus) this.dom.cvStatus.textContent = txt;
      },
    });
  }

  _bindEvents() {
    this.dom.btnModeDemo?.addEventListener("click", () => {
      this.sync.setDemoMode("Modo DEMO local activo (sin tráfico físico).");
      this._renderModeUI();
    });

    this.dom.btnModeReal?.addEventListener("click", () => {
      try {
        this.sync.armRealMode();
        this._showBanner(`Modo REAL ARMADO hacia Unidad #${this.sync.activeVehicleId}. El gemelo se animará solo por eventos WSS válidos.`, "success");
        this._renderModeUI();
      } catch (err) {
        this._showBanner(err.message, "warning");
        if (!this.sync.hasSession) this.onRequireLogin?.();
      }
    });

    this.dom.btnStop?.addEventListener("click", () => this.sync.emergencyStop("TWIN_BOTON_STOP"));
    window.addEventListener("keydown", (e) => {
      const tag = e.target?.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Escape") {
        this.sync.emergencyStop("TWIN_TECLADO_ESC");
      }
    });

    // Controles de cámara 3D
    this.dom.camButtons.forEach((btn) => {
      btn.addEventListener("click", () => this.viewer?.setCameraPreset(btn.dataset.twinCam));
    });
    this.dom.btnZoomIn?.addEventListener("click", () => this.viewer?.zoom(0.82));
    this.dom.btnZoomOut?.addEventListener("click", () => this.viewer?.zoom(1.22));
    this.dom.btnResetView?.addEventListener("click", () => this.viewer?.setCameraPreset("iso45"));
    this.dom.btnResetPose?.addEventListener("click", () => {
      this.motion.resetVisualPose();
      this._syncJointSliders();
      this._showBanner("Pose visual restablecida (solo simulación local, NO mueve el vehículo físico).", "info");
    });
    this.dom.btnFullscreen?.addEventListener("click", () => this.viewer?.toggleFullscreen());
    this.dom.btnReleaseCargo?.addEventListener("click", () => this.viewer?.releaseCargo());
    this.dom.btnResetCargos?.addEventListener("click", () => this.viewer?.resetCargos());

    // Sliders articulares en DEMO (validación individual de plataforma, pluma y gancho)
    const onJointSlider = () => {
      if (this.sync.mode !== TwinMode.DEMO) return;
      this.motion.setDemoJoints({
        turretDeg: Number(this.dom.sliderTurret?.value || 0),
        boomDeg: Number(this.dom.sliderBoom?.value || 32),
        hookDropM: Number(this.dom.sliderHook?.value || 11) / 100,
      });
      this._syncJointLabels();
    };
    this.dom.sliderTurret?.addEventListener("input", onJointSlider);
    this.dom.sliderBoom?.addEventListener("input", onJointSlider);
    this.dom.sliderHook?.addEventListener("input", onJointSlider);

    // Selector de 4 modalidades (1 activa a la vez, STOP al cambiar)
    this.dom.modButtons.forEach((btn) => {
      btn.addEventListener("click", async () => {
        const mod = btn.dataset.twinModality;
        if (!mod) return;
        this.cv?.stop();
        this.gyro?.stop();
        this.voice?.stopListening();
        await this.sync.setActiveModality(mod);
        this._renderModalityPanels(mod);
      });
    });

    // Botones de mecanismos (Subir 5, Bajar 6, Luz 7, Grabar 8)
    this.dom.cmdButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        const code = Number(btn.dataset.twinCmd);
        this.sync.submitCommand({
          modality: this.sync.activeModality,
          code,
          origen: `TWIN_BTN_${code}`,
        });
      });
    });

    // CV
    this.dom.btnCvStart?.addEventListener("click", async () => {
      try {
        await this.cv.start();
      } catch (err) {
        if (this.dom.cvStatus) this.dom.cvStatus.textContent = err.message;
      }
    });
    this.dom.btnCvStop?.addEventListener("click", () => {
      this.cv.stop();
      if (this.dom.cvStatus) this.dom.cvStatus.textContent = "Cámara detenida.";
    });

    // Giroscopio
    this.dom.btnGyroStart?.addEventListener("click", async () => {
      try {
        await this.gyro.start();
        if (this.dom.gyroStatus) this.dom.gyroStatus.textContent = "Giroscopio activo. Mantén presionado el botón verde.";
      } catch (err) {
        if (this.dom.gyroStatus) this.dom.gyroStatus.textContent = err.message;
      }
    });
    this.dom.btnGyroCal?.addEventListener("click", () => {
      this.gyro.calibrate();
      if (this.dom.gyroStatus) this.dom.gyroStatus.textContent = "Neutral calibrado.";
    });
    this.dom.btnGyroHold?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.gyro.setHolding(true);
      this.dom.btnGyroHold.classList.add("btn-success");
      this.dom.btnGyroHold.classList.remove("btn-outline-success");
    });
    const releaseGyro = () => {
      this.gyro.setHolding(false);
      this.dom.btnGyroHold?.classList.remove("btn-success");
      this.dom.btnGyroHold?.classList.add("btn-outline-success");
    };
    window.addEventListener("pointerup", releaseGyro);
    window.addEventListener("pointercancel", releaseGyro);

    // Voz IA (con confirmación explícita obligatoria)
    this.dom.btnVoiceListen?.addEventListener("click", () => this.voice.startListening());
    this.dom.btnVoiceInterpret?.addEventListener("click", () => {
      this.voice.interpretText(this.dom.inputVoiceText?.value || "");
    });
    this.dom.btnVoiceConfirm?.addEventListener("click", async () => {
      const prop = this.voice.consumePendingProposal();
      if (!prop) return;
      if (this.dom.btnVoiceConfirm) this.dom.btnVoiceConfirm.disabled = true;
      if (this.dom.btnVoiceReject) this.dom.btnVoiceReject.disabled = true;
      await this.sync.submitCommand({
        modality: InputModality.VOZ_IA,
        code: prop.code,
        durationMs: prop.duracion_ms || 700,
        origen: `TWIN_VOZ_${String(prop.proveedor || "IA").toUpperCase()}`,
      });
    });
    this.dom.btnVoiceReject?.addEventListener("click", () => {
      this.voice.clearPendingProposal();
      if (this.dom.voiceProposalText) this.dom.voiceProposalText.textContent = "Propuesta rechazada manualmente.";
      if (this.dom.btnVoiceConfirm) this.dom.btnVoiceConfirm.disabled = true;
      if (this.dom.btnVoiceReject) this.dom.btnVoiceReject.disabled = true;
    });

    // Seguridad al ocultar pestaña
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && this.sync.mode === TwinMode.REAL) {
        this.sync.disarm("Pestaña oculta (seguridad)", { requestRemoteStop: true });
        this._renderModeUI();
      }
    });
  }

  _onSyncEvent(ev) {
    this._renderModeUI();
    this._renderTelemetry();
    if (ev.type === "DISARMED" || ev.type === "STOP_UNCONFIRMED") {
      this._showBanner(ev.message, "danger");
    }
  }

  _renderModeUI() {
    const isReal = this.sync.mode === TwinMode.REAL;
    if (this.dom.modeBadge) {
      this.dom.modeBadge.className = isReal ? "badge bg-danger" : "badge bg-info text-dark";
      this.dom.modeBadge.textContent = isReal ? `REAL · Unidad #${this.sync.activeVehicleId}` : "DEMO (Simulación local)";
    }
    this.dom.btnModeDemo?.classList.toggle("active", !isReal);
    this.dom.btnModeReal?.classList.toggle("active", isReal);
    this.dom.demoJointsCard?.classList.toggle("opacity-50", isReal);
    if (this.dom.sliderTurret) this.dom.sliderTurret.disabled = isReal;
    if (this.dom.sliderBoom) this.dom.sliderBoom.disabled = isReal;
    if (this.dom.sliderHook) this.dom.sliderHook.disabled = isReal;
  }

  _renderModalityPanels(activeMod) {
    if (this.dom.modalityBadge) this.dom.modalityBadge.textContent = activeMod;
    this.dom.modButtons.forEach((b) => {
      const active = b.dataset.twinModality === activeMod;
      b.classList.toggle("btn-info", active);
      b.classList.toggle("text-dark", active);
      b.classList.toggle("btn-outline-secondary", !active);
    });
    this.dom.panelJoystick?.classList.toggle("d-none", activeMod !== InputModality.JOYSTICK);
    this.dom.panelCv?.classList.toggle("d-none", activeMod !== InputModality.CV_CAMARA);
    this.dom.panelGyro?.classList.toggle("d-none", activeMod !== InputModality.GIROSCOPIO);
    this.dom.panelVoice?.classList.toggle("d-none", activeMod !== InputModality.VOZ_IA);
  }

  _renderTelemetry() {
    if (this.dom.lastCmdText) this.dom.lastCmdText.textContent = this.sync.telemetry.requested;
    if (this.dom.httpText) this.dom.httpText.textContent = this.sync.telemetry.httpStatus;
    if (this.dom.wssText) this.dom.wssText.textContent = `${this.sync.telemetry.wssEvent} · ${this.sync.telemetry.eventClassification}`;
    if (this.dom.latencyText) {
      this.dom.latencyText.textContent = this.sync.lastLatencyMs !== null ? `${this.sync.lastLatencyMs} ms` : "—";
    }
  }

  _renderFrameStats(fps, snap) {
    if (this.dom.fpsBadge) this.dom.fpsBadge.textContent = `${fps} FPS`;
    if (this.dom.poseSourceBadge) {
      this.dom.poseSourceBadge.textContent = snap.poseSource === "POSE_ESTIMADA" ? "Pose estimada (sin sensores)" : "Pose desconocida";
    }
    if (this.dom.poseCoordsText) {
      this.dom.poseCoordsText.textContent = `X:${(snap.pose.x * 100).toFixed(0)}cm Z:${(snap.pose.z * 100).toFixed(0)}cm · Giro:${snap.headingDeg}° · Pluma:${snap.boomDeg}° · Gancho:${snap.hookDropCm}cm`;
    }
  }

  _syncJointSliders() {
    const snap = this.motion.getSnapshot();
    if (this.dom.sliderTurret) this.dom.sliderTurret.value = String(Math.round(snap.turretDeg));
    if (this.dom.sliderBoom) this.dom.sliderBoom.value = String(Math.round(snap.boomDeg));
    if (this.dom.sliderHook) this.dom.sliderHook.value = String(Math.round(snap.hookDropCm));
    this._syncJointLabels();
  }

  _syncJointLabels() {
    if (this.dom.valTurret && this.dom.sliderTurret) this.dom.valTurret.textContent = `${this.dom.sliderTurret.value}°`;
    if (this.dom.valBoom && this.dom.sliderBoom) this.dom.valBoom.textContent = `${this.dom.sliderBoom.value}°`;
    if (this.dom.valHook && this.dom.sliderHook) this.dom.valHook.textContent = `${this.dom.sliderHook.value} cm`;
  }

  _showBanner(msg, type = "info") {
    const el = this.dom.feedbackBanner;
    if (!el) return;
    el.className = `alert alert-${type} py-2 small mb-2`;
    el.textContent = msg;
    el.classList.remove("d-none");
  }
}
