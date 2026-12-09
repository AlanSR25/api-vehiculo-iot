/**
 * twin-modalities.js - Adaptadores ligeros integrados para las 4 modalidades en CONTROL (Práctica 5.4):
 *  1) JOYSTICK (ya existente en CONTROL)
 *  2) CV_CAMARA (gestos rápidos con webcam + MediaPipe Hands)
 *  3) GIROSCOPIO (DeviceOrientation + habilitación mantenida)
 *  4) VOZ_IA (Web Speech API + Gemini/Groq /iot-ia/voice/interpret CON confirmación explícita)
 *
 * Todas las modalidades envían comandos exclusivamente a través de TwinSyncController.submitCommand().
 */

import { InputModality, resolveCommandCode } from "./twin-sync.js?v=20261209a";

const AI_INTERPRET_URL = "https://impulsatuweb.com.mx/iot-ia/voice/interpret";

/**
 * 1) Adaptador de Giroscopio (DeviceOrientation + dead-man switch)
 */
export class TwinGyroModality {
  constructor({ onCommand, onTelemetry }) {
    this.onCommand = onCommand;
    this.onTelemetry = onTelemetry;
    this.active = false;
    this.holding = false;
    this.baseBeta = null;
    this.baseGamma = null;
    this.lastCode = 9;
    this._handler = this._onOrientation.bind(this);
  }

  async start() {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== "granted") throw new Error("Permiso de giroscopio denegado.");
    }
    this.baseBeta = null;
    this.baseGamma = null;
    this.active = true;
    window.addEventListener("deviceorientation", this._handler, true);
  }

  stop() {
    this.active = false;
    this.holding = false;
    this.lastCode = 9;
    window.removeEventListener("deviceorientation", this._handler, true);
  }

  calibrate() {
    this.baseBeta = null;
    this.baseGamma = null;
  }

  setHolding(isHolding) {
    this.holding = Boolean(isHolding);
    if (!this.holding && this.lastCode !== 9) {
      this.lastCode = 9;
      this.onCommand({ modality: InputModality.GIROSCOPIO, code: 9, origen: "TWIN_GIRO_SOLTAR" });
    }
  }

  _onOrientation(ev) {
    if (!this.active || !Number.isFinite(ev.beta) || !Number.isFinite(ev.gamma)) return;
    if (this.baseBeta === null) {
      this.baseBeta = ev.beta;
      this.baseGamma = ev.gamma;
    }
    const dBeta = ev.beta - this.baseBeta;
    const dGamma = ev.gamma - this.baseGamma;
    let code = 9;
    let label = "NEUTRAL";
    if (Math.abs(dBeta) > 12 && Math.abs(dBeta) >= Math.abs(dGamma)) {
      code = dBeta < 0 ? 1 : 2;
      label = code === 1 ? "AVANZAR" : "ATRÁS";
    } else if (Math.abs(dGamma) > 12) {
      code = dGamma < 0 ? 3 : 4;
      label = code === 3 ? "IZQ" : "DER";
    }
    this.onTelemetry?.({ dBeta: Math.round(dBeta), dGamma: Math.round(dGamma), label });
    if (this.holding && code !== this.lastCode) {
      this.lastCode = code;
      this.onCommand({ modality: InputModality.GIROSCOPIO, code, origen: `TWIN_GIRO_${label}` });
    }
  }
}

/**
 * 2) Adaptador de IA por Voz (conserva confirmación explícita obligatoria - Requisito 2.2 y 9.3)
 */
export class TwinVoiceModality {
  constructor({ getToken, onProposal, onStatus }) {
    this.getToken = getToken;
    this.onProposal = onProposal;
    this.onStatus = onStatus;
    this.pendingProposal = null;
    this.rec = null;
  }

  startListening() {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      this.onStatus?.("Usa la caja de texto inferior (tu navegador no soporta Web Speech).");
      return;
    }
    this.stopListening();
    const rec = new Ctor();
    rec.lang = "es-MX";
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    this.rec = rec;

    rec.onstart = () => this.onStatus?.("Escuchando instrucción en español...");
    rec.onresult = async (ev) => {
      const text = (ev.results[0]?.[0]?.transcript || "").trim();
      if (text) await this.interpretText(text);
    };
    rec.onerror = (ev) => this.onStatus?.(`Micrófono: ${ev.error}`);
    rec.start();
  }

  stopListening() {
    if (this.rec) {
      try { this.rec.abort(); } catch {}
      this.rec = null;
    }
  }

  async interpretText(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return;
    this.onStatus?.(`Interpretando: "${text}"...`);

    const clean = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const hasNeg = /\b(no|nunca|jamas|sin|ni)\b/.test(clean);

    // Intentar servicio IA real en servidor si hay sesión JWT; si no (DEMO sin sesión), propuesta local segura
    const token = this.getToken?.() || "";
    if (token) {
      try {
        const fd = new FormData();
        fd.append("proveedor", "gemini");
        fd.append("texto_prueba", text);
        const res = await fetch(AI_INTERPRET_URL, {
          method: "POST",
          headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          body: fd,
        });
        if (res.ok) {
          const data = await res.json();
          const code = data.valido ? resolveCommandCode(data.codigo) : null;
          this.pendingProposal = code ? { valido: true, transcripcion: data.transcripcion || text, codigo: data.codigo, code, duracion_ms: data.duracion_ms || 700, proveedor: data.proveedor || "gemini" } : null;
          this.onProposal?.(this.pendingProposal, data.motivo || (code ? "Propuesta IA lista para confirmar" : "Rechazada por IA"));
          return;
        }
      } catch {
        // fallback local DEMO
      }
    }

    if (hasNeg) {
      this.pendingProposal = null;
      this.onProposal?.(null, "Rechazada: negación detectada.");
      return;
    }

    const rules = [
      [/\b(detente|para|alto|stop)\b/, "DETENER", 9, 0],
      [/\b(avanza|adelante)\b/, "AVANZAR", 1, 800],
      [/\b(retrocede|atras|reversa)\b/, "RETROCEDER", 2, 800],
      [/\b(izquierda)\b/, "GIRAR_IZQUIERDA", 3, 750],
      [/\b(derecha)\b/, "GIRAR_DERECHA", 4, 750],
      [/\b(sube|subir|arriba)\b/, "SUBIR", 5, 800],
      [/\b(baja|bajar|abajo)\b/, "BAJAR", 6, 800],
      [/\b(luz|luces)\b/, "LUZ", 7, 700],
      [/\b(graba|grabar)\b/, "GRABAR_SECUENCIA", 8, 700],
    ];
    for (const [rx, codigo, code, dur] of rules) {
      if (rx.test(clean)) {
        this.pendingProposal = { valido: true, transcripcion: text, codigo, code, duracion_ms: dur, proveedor: "local-demo" };
        this.onProposal?.(this.pendingProposal, "Propuesta lista: requiere confirmación explícita.");
        return;
      }
    }
    this.pendingProposal = null;
    this.onProposal?.(null, "Frase ambigua o fuera del catálogo.");
  }

  consumePendingProposal() {
    const prop = this.pendingProposal;
    this.pendingProposal = null;
    return prop;
  }

  clearPendingProposal() {
    this.pendingProposal = null;
  }
}

/**
 * 3) Adaptador de Visión por Computadora (Webcam + detección de dedos MediaPipe Tasks Vision)
 */
export class TwinCvModality {
  constructor({ videoEl, onCommand, onStatus }) {
    this.videoEl = videoEl;
    this.onCommand = onCommand;
    this.onStatus = onStatus;
    this.active = false;
    this.stream = null;
    this.landmarker = null;
    this.rafId = null;
    this.lastCode = 9;
    this.candidateCode = 9;
    this.candidateSince = 0;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Cámara no disponible en este navegador.");
    }
    this.onStatus?.("Cargando cámara y MediaPipe Hands...");
    this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 320, height: 240 }, audio: false });
    this.videoEl.srcObject = this.stream;
    await this.videoEl.play();

    const vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
    const fileset = await vision.FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm");
    this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      },
      runningMode: "VIDEO",
      numHands: 1,
    });

    this.active = true;
    this.onStatus?.("Cámara CV activa: 1 dedo=Avanzar, 2=Atrás, 3=Izq, 4=Der, 5=Subir, Puño=Detener");
    this._tick();
  }

  stop() {
    this.active = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) this.videoEl.srcObject = null;
    this.lastCode = 9;
  }

  _countExtendedFingers(lm) {
    let count = 0;
    // Índice, medio, anular, meñique (tip.y < pip.y)
    const pairs = [[8, 6], [12, 10], [16, 14], [20, 18]];
    for (const [tip, pip] of pairs) {
      if (lm[tip].y < lm[pip].y - 0.02) count += 1;
    }
    // Pulgar
    if (Math.abs(lm[4].x - lm[2].x) > 0.055) count += 1;
    return count;
  }

  _tick() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._tick());
    if (!this.landmarker || this.videoEl.readyState < 2) return;

    const now = performance.now();
    const res = this.landmarker.detectForVideo(this.videoEl, now);
    let code = 9;
    let label = "DETENER";

    if (res.landmarks?.length > 0) {
      const fingers = this._countExtendedFingers(res.landmarks[0]);
      if (fingers === 0) { code = 9; label = "DETENER (Puño)"; }
      else if (fingers === 1) { code = 1; label = "AVANZAR (1 dedo)"; }
      else if (fingers === 2) { code = 2; label = "ATRÁS (2 dedos)"; }
      else if (fingers === 3) { code = 3; label = "IZQ (3 dedos)"; }
      else if (fingers === 4) { code = 4; label = "DER (4 dedos)"; }
      else if (fingers >= 5) { code = 5; label = "SUBIR (5 dedos)"; }
    }

    if (code !== this.candidateCode) {
      this.candidateCode = code;
      this.candidateSince = now;
    } else if (now - this.candidateSince >= 250 && code !== this.lastCode) {
      this.lastCode = code;
      this.onStatus?.(`Gesto estable: ${label}`);
      this.onCommand({ modality: InputModality.CV_CAMARA, code, origen: `TWIN_CV_${code}` });
    }
  }
}
