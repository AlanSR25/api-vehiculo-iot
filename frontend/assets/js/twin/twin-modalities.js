/**
 * twin-modalities.js - Adaptadores completos de las 4 modalidades integradas en CONTROL (Práctica 5.4):
 *  1) JOYSTICK (ya existente en CONTROL)
 *  2) CV_CAMARA: Motor completo de Práctica 5.1 (MediaPipe Tasks Vision 2 manos, 21 landmarks dibujados
 *     en Canvas, vector 0->9, espejo, calibración neutral, gesto-engine.js, estabilidad 250ms, pérdida 200ms).
 *  3) GIROSCOPIO: Motor completo de Práctica 5.2 (OrientationFilter EMA + circular alpha + screen transform +
 *     ShakeDetector vertical para SUBIR #5 y BAJAR #6 + hold-to-enable).
 *  4) VOZ_IA: Motor completo de Práctica 5.3 (Web Speech API es-MX maxAlternatives=3 + diccionario tolerante
 *     al ruido + escucha 1 orden / escucha continua + Gemini/Groq /iot-ia/voice/interpret + confirmación explícita).
 */

import { InputModality, resolveCommandCode } from "./twin-sync.js?v=20261211e";
import {
  evaluateHandsGesture,
  buildNeutralCalibration,
} from "./gesture-engine.js?v=20261209e";
import {
  OrientationFilter,
  buildOrientationCalibration,
  evaluateOrientation,
} from "./orientation-engine.js?v=20261209e";
import { ShakeDetector } from "./shake-engine.js?v=20261209e";

const AI_INTERPRET_URL = "https://impulsatuweb.com.mx/iot-ia/voice/interpret";

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

const GESTURE_TO_CODE = Object.freeze({
  AVANZAR: 1,
  RETROCEDER: 2,
  GIRAR_IZQUIERDA: 3,
  GIRAR_DERECHA: 4,
  SUBIR_BRAZO: 5,
  SUBIR: 5,
  BAJAR_BRAZO: 6,
  BAJAR: 6,
  LUCES: 7,
  LUZ: 7,
  GRABAR_SECUENCIA: 8,
  GRABAR: 8,
  DETENER: 9,
});

function getScreenAngle() {
  if (typeof window === "undefined") return 0;
  return Number(window.screen?.orientation?.angle ?? window.orientation ?? 0) || 0;
}

/**
 * 1) Adaptador Completo de Visión por Computadora (Práctica 5.1 -> 21 landmarks, 2 manos, Canvas)
 */
export class TwinCvModality {
  constructor({ videoEl, canvasEl, stageEl, onCommand, onStatus, onGestureHighlight }) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.stageEl = stageEl;
    this.onCommand = onCommand;
    this.onStatus = onStatus;
    this.onGestureHighlight = onGestureHighlight;

    this.active = false;
    this.mirrored = true;
    this.calibration = null;
    this.stream = null;
    this.landmarker = null;
    this.rafId = null;
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;
    this.lastHands = [];

    this.confirmMs = 150;
    this.lossMs = 180;
    this.lastCommittedGesture = "DETENER";
    this.candidateGesture = "DETENER";
    this.candidateSince = 0;
    this.noHandSince = 0;
  }

  setMirrored(mirrored) {
    this.mirrored = Boolean(mirrored);
    this.stageEl?.classList.toggle("mirrored", this.mirrored);
  }

  calibrate() {
    if (!this.lastHands || this.lastHands.length === 0) {
      this.onStatus?.("Muestra tu mano abierta frente a la cámara para calibrar.");
      return null;
    }
    this.calibration = buildNeutralCalibration(this.lastHands, this.mirrored);
    this.onStatus?.(`Calibrado (inclinación base: ${this.calibration.neutralTiltDeg}°).`);
    return this.calibration;
  }

  async start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Cámara no disponible en este navegador.");
    }
    this.onStatus?.("Iniciando cámara y MediaPipe Hand Landmarker (21 puntos, 2 manos)...");
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    this.videoEl.srcObject = this.stream;
    await this.videoEl.play();

    if (this.canvasEl) {
      this.canvasEl.width = this.videoEl.videoWidth || 640;
      this.canvasEl.height = this.videoEl.videoHeight || 480;
    }

    if (!this.landmarker) {
      const vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
      );
      try {
        this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      } catch {
        // Fallback CPU si GPU WebGL no está disponible
        this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          },
          runningMode: "VIDEO",
          numHands: 2,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        });
      }
    }

    this.active = true;
    this.lastVideoTime = -1;
    this.lastCommittedGesture = "DETENER";
    this.candidateGesture = "DETENER";
    this.candidateSince = performance.now();
    this.noHandSince = 0;
    this.setMirrored(this.mirrored);
    this.onStatus?.("Cámara CV activa (21 landmarks · 2 manos). Mira la guía de manos abajo.");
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
    if (this.canvasEl) {
      const ctx = this.canvasEl.getContext("2d");
      ctx?.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }
    this.lastHands = [];
    this.lastCommittedGesture = "DETENER";
    this.onGestureHighlight?.(null);
  }

  _drawLandmarks(hands) {
    if (!this.canvasEl) return;
    const ctx = this.canvasEl.getContext("2d");
    if (!ctx) return;

    if (
      this.videoEl.videoWidth > 0 &&
      (this.canvasEl.width !== this.videoEl.videoWidth || this.canvasEl.height !== this.videoEl.videoHeight)
    ) {
      this.canvasEl.width = this.videoEl.videoWidth;
      this.canvasEl.height = this.videoEl.videoHeight;
    }

    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    ctx.clearRect(0, 0, w, h);
    if (!hands || hands.length === 0) return;

    hands.forEach((hand) => {
      const pts = hand.landmarks;
      if (!pts || pts.length < 21) return;

      const visualSide = this.mirrored
        ? hand.handedness === "Left"
          ? "Right"
          : hand.handedness === "Right"
          ? "Left"
          : "Unknown"
        : hand.handedness;

      const isLeft = visualSide === "Left";
      const lineColor = isLeft ? "#38bdf8" : "#f59e0b";
      const dotColor = isLeft ? "#22c55e" : "#fbbf24";

      // 1. Conexiones anatómicas
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(2, w / 220);
      ctx.beginPath();
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(pts[a].x * w, pts[a].y * h);
        ctx.lineTo(pts[b].x * w, pts[b].y * h);
      }
      ctx.stroke();

      // 2. Vector 0 -> 9 destacado
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2.5, w / 190);
      ctx.beginPath();
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      ctx.lineTo(pts[9].x * w, pts[9].y * h);
      ctx.stroke();

      // 3. Los 21 puntos
      const radius = Math.max(3, w / 160);
      for (let i = 0; i < 21; i++) {
        const p = pts[i];
        ctx.beginPath();
        ctx.arc(
          p.x * w,
          p.y * h,
          i === 0 || i === 4 || i === 8 || i === 9 ? radius * 1.45 : radius,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = i === 0 || i === 9 ? "#ffffff" : i === 4 || i === 8 ? "#f43f5e" : dotColor;
        ctx.fill();
        ctx.strokeStyle = "#020617";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    });
  }

  _emitGesture(gesture, reason) {
    const code = GESTURE_TO_CODE[gesture] ?? 9;
    this.lastCommittedGesture = gesture;
    this.onGestureHighlight?.(gesture);
    this.onStatus?.(`${gesture} (#${code}) · ${reason}`);
    this.onCommand?.({
      modality: InputModality.CV_CAMARA,
      code,
      origen: `TWIN_CV_${gesture}`,
    });
  }

  _tick() {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this._tick());
    if (!this.landmarker || !this.videoEl || this.videoEl.readyState < 2) return;
    if (this.videoEl.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.videoEl.currentTime;

    const now = performance.now();
    const monotonicMs = Math.max(Math.round(now), this.lastTimestampMs + 1);
    this.lastTimestampMs = monotonicMs;

    const raw = this.landmarker.detectForVideo(this.videoEl, monotonicMs);
    const landmarksList = raw?.landmarks || [];
    const handednessList = raw?.handednesses || [];

    const hands = landmarksList.map((landmarks, idx) => {
      const cat = handednessList[idx]?.[0];
      return {
        landmarks,
        handedness: cat?.categoryName || "Unknown",
        handednessScore: Number(cat?.score ?? 0),
      };
    });

    this.lastHands = hands;
    this._drawLandmarks(hands);

    const evalRes = evaluateHandsGesture(
      hands,
      this.calibration,
      { mirrored: this.mirrored, tiltDeadzoneDeg: 18, tiltHysteresisDeg: 4 },
      this.lastCommittedGesture
    );

    // 1. Parada inmediata (ambos puños, conflicto simultáneo o cualquier puño cerrado DETENER)
    if (evalRes.immediateStop || evalRes.gesture === "DETENER") {
      this.noHandSince = 0;
      this.candidateGesture = "DETENER";
      this.candidateSince = now;
      if (this.lastCommittedGesture !== "DETENER") {
        this._emitGesture("DETENER", evalRes.reason);
      } else {
        this.onGestureHighlight?.("DETENER");
        this.onStatus?.(`DETENER (#9) · ${evalRes.reason}`);
      }
      return;
    }

    // 2. Pérdida de manos -> DETENER automático tras lossMs (200 ms)
    if (evalRes.gesture === "NO_HAND") {
      if (!this.noHandSince) this.noHandSince = now;
      if (now - this.noHandSince >= this.lossMs && this.lastCommittedGesture !== "DETENER") {
        this._emitGesture("DETENER", "Sin manos detectadas (seguridad)");
      }
      this.onGestureHighlight?.(null);
      return;
    }
    this.noHandSince = 0;

    // 3. Neutral (reposo) -> detener si estaba en movimiento; Ambiguo -> no disparar comandos falsos
    if (evalRes.gesture === "NEUTRAL") {
      this.candidateGesture = "DETENER";
      this.candidateSince = now;
      if (this.lastCommittedGesture !== "DETENER") {
        this._emitGesture("DETENER", evalRes.reason);
      } else {
        this.onStatus?.(evalRes.reason);
      }
      this.onGestureHighlight?.(null);
      return;
    }
    if (evalRes.gesture === "AMBIGUOUS") {
      this.candidateGesture = evalRes.gesture;
      this.candidateSince = now;
      this.onStatus?.(`${evalRes.reason}`);
      this.onGestureHighlight?.(null);
      return;
    }

    // 4. Estabilidad temporal (250 ms) antes de emitir transición
    if (evalRes.gesture !== this.candidateGesture) {
      this.candidateGesture = evalRes.gesture;
      this.candidateSince = now;
      this.onStatus?.(`Detectando ${evalRes.gesture}... (${evalRes.reason})`);
      return;
    }

    if (now - this.candidateSince >= this.confirmMs && evalRes.gesture !== this.lastCommittedGesture) {
      this._emitGesture(evalRes.gesture, evalRes.reason);
    } else if (evalRes.gesture === this.lastCommittedGesture) {
      this.onGestureHighlight?.(evalRes.gesture);
    }
  }
}

/**
 * 2) Adaptador Completo de Giroscopio y Acelerómetro (Práctica 5.2 -> EMA + circular alpha + sacudida vertical)
 */
export class TwinGyroModality {
  constructor({ onCommand, onTelemetry, onGestureHighlight }) {
    this.onCommand = onCommand;
    this.onTelemetry = onTelemetry;
    this.onGestureHighlight = onGestureHighlight;

    this.active = false;
    this.holding = false;
    this.filter = new OrientationFilter(0.35);
    this.shake = new ShakeDetector({ thresholdMs2: 4.0 });
    this.calibration = null;
    this.lastFiltered = null;
    this.lastGesture = "NEUTRAL";
    this.lastCode = 9;

    this._onOriBound = this._onOrientation.bind(this);
    this._onMotBound = this._onMotion.bind(this);
  }

  async start() {
    if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
      const res = await DeviceOrientationEvent.requestPermission();
      if (res !== "granted") throw new Error("Permiso de giroscopio denegado.");
    }
    if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
      try {
        await DeviceMotionEvent.requestPermission();
      } catch {
        // Si se deniega motion, orientación sigue funcionando
      }
    }
    this.filter.reset();
    this.shake.reset();
    this.calibration = null;
    this.lastFiltered = null;
    this.lastGesture = "NEUTRAL";
    this.lastCode = 9;
    this.active = true;
    window.addEventListener("deviceorientation", this._onOriBound, true);
    window.addEventListener("devicemotion", this._onMotBound, true);
  }

  stop() {
    this.active = false;
    this.holding = false;
    this.lastGesture = "NEUTRAL";
    this.lastCode = 9;
    window.removeEventListener("deviceorientation", this._onOriBound, true);
    window.removeEventListener("devicemotion", this._onMotBound, true);
    this.onGestureHighlight?.(null);
  }

  calibrate() {
    if (this.lastFiltered) {
      this.calibration = {
        alpha: this.lastFiltered.alpha,
        beta: this.lastFiltered.beta,
        gamma: this.lastFiltered.gamma,
        calibratedAt: Date.now(),
      };
    } else {
      this.calibration = null;
    }
  }

  setHolding(isHolding) {
    this.holding = Boolean(isHolding);
    if (!this.holding) {
      if (this.lastCode !== 9) {
        this.lastCode = 9;
        this.lastGesture = "DETENER";
        this.onGestureHighlight?.("DETENER");
        this.onCommand?.({ modality: InputModality.GIROSCOPIO, code: 9, origen: "TWIN_GIRO_SOLTAR" });
      }
    } else if (this.lastFiltered && !this.calibration) {
      this.calibrate();
    }
  }

  triggerSimulatedShake(direction) {
    const gesture = direction === "UP" ? "SUBIR" : "BAJAR";
    const code = direction === "UP" ? 5 : 6;
    this.onGestureHighlight?.(gesture);
    this.onCommand?.({ modality: InputModality.GIROSCOPIO, code, origen: `TWIN_GIRO_SACUDIDA_${gesture}` });
  }

  _onOrientation(ev) {
    if (!this.active) return;
    const raw = {
      valid: Number.isFinite(ev.beta) && Number.isFinite(ev.gamma),
      alpha: Number.isFinite(ev.alpha) ? ev.alpha : 0,
      beta: ev.beta,
      gamma: ev.gamma,
      screenAngle: getScreenAngle(),
      timestampMs: performance.now(),
    };
    const filtered = this.filter.update(raw);
    if (!filtered.valid) return;
    this.lastFiltered = filtered;

    if (!this.calibration) {
      this.calibration = buildOrientationCalibration(raw);
    }

    const nowMs = filtered.timestampMs;
    if (this.shake.isSuspendingOrientation(nowMs)) return;

    const res = evaluateOrientation(
      filtered,
      this.calibration,
      { trackDeadzoneDeg: 10, cabinDeadzoneDeg: 15, hysteresisDeg: 3 },
      this.lastGesture
    );

    const gesture = res.gesture === "CONFLICT" || res.gesture === "INVALID" ? "DETENER" : res.gesture;
    const code = gesture === "NEUTRAL" ? 9 : GESTURE_TO_CODE[gesture] ?? 9;

    this.onTelemetry?.({
      dBeta: Math.round(res.relBeta),
      dGamma: Math.round(res.relGamma),
      dAlpha: Math.round(res.relAlpha),
      label: gesture,
      holding: this.holding,
    });

    if (this.holding) {
      this.onGestureHighlight?.(gesture === "NEUTRAL" ? "DETENER" : gesture);
      if (code !== this.lastCode) {
        this.lastCode = code;
        this.lastGesture = gesture;
        this.onCommand?.({
          modality: InputModality.GIROSCOPIO,
          code,
          origen: `TWIN_GIRO_${gesture}`,
        });
      }
    }
  }

  _onMotion(ev) {
    if (!this.active || !this.holding || !this.lastFiltered) return;
    const acc = ev.acceleration;
    const hasLinear = acc && Number.isFinite(acc.x) && Number.isFinite(acc.y) && Number.isFinite(acc.z);
    if (!hasLinear) return;

    const shakeRes = this.shake.update({
      linear: { x: acc.x, y: acc.y, z: acc.z },
      orientation: this.lastFiltered,
      shakeReliable: true,
      timestampMs: performance.now(),
    });

    if (shakeRes.detected) {
      const code = GESTURE_TO_CODE[shakeRes.gesture] ?? 9;
      this.lastCode = code;
      this.lastGesture = shakeRes.gesture;
      this.onGestureHighlight?.(shakeRes.gesture);
      this.onTelemetry?.({
        dBeta: 0,
        dGamma: 0,
        dAlpha: 0,
        label: `${shakeRes.gesture} (Sacudida)`,
        holding: true,
      });
      this.onCommand?.({
        modality: InputModality.GIROSCOPIO,
        code,
        origen: `TWIN_GIRO_SHAKE_${shakeRes.gesture}`,
      });
    }
  }
}

/**
 * 3) Adaptador Completo de IA por Voz (Práctica 5.3 -> Web Speech rápido + Escucha Continua + Gemini/Groq)
 * Conserva confirmación explícita por defecto para cumplir 5.4 (con switch opcional de envío directo).
 */
export class TwinVoiceModality {
  constructor({ getToken, onProposal, onDirectCommand, onStatus, onListeningChange, onCommandHighlight }) {
    this.getToken = getToken;
    this.onProposal = onProposal;
    this.onDirectCommand = onDirectCommand;
    this.onStatus = onStatus;
    this.onListeningChange = onListeningChange;
    this.onCommandHighlight = onCommandHighlight;

    this.pendingProposal = null;
    this.provider = "gemini";
    this.directSend = false; // En 5.4 confirmación explícita obligatoria por defecto
    this.continuousMode = false;
    this.isListening = false;
    this.lastInterimFiredAt = 0;
    this.lastInterimCode = null;
    this.lastExecutedCode = 1; // Para resolver "haz lo contrario" / "al revés"
    this.rec = null;
  }

  setLastCommandCode(code) {
    const c = Number(code);
    if (c >= 1 && c <= 8) this.lastExecutedCode = c;
  }

  setProvider(provider) {
    this.provider = provider === "groq" ? "groq" : "gemini";
  }

  setDirectSend(enabled) {
    this.directSend = Boolean(enabled);
  }

  startListening(continuous = false) {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      this.onStatus?.("Usa la caja de texto o toca las tarjetas de abajo (navegador sin Web Speech).");
      return;
    }
    this.stopListening();
    this.continuousMode = Boolean(continuous);

    const rec = new Ctor();
    rec.lang = "es-MX";
    rec.continuous = this.continuousMode;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    this.rec = rec;

    rec.onstart = () => {
      this.isListening = true;
      this.onListeningChange?.(true, this.continuousMode);
      this.onStatus?.(
        this.continuousMode
          ? "Escucha continua activa (ejecución automática)... di: avanza, atrás, izquierda, derecha, sube, baja, detente."
          : "Escuchando 1 instrucción en español..."
      );
    };

    rec.onresult = async (ev) => {
      const lastResult = ev.results[ev.results.length - 1];
      if (!lastResult) return;
      const isFinal = Boolean(lastResult.isFinal);
      const alternatives = [];
      for (let i = 0; i < lastResult.length; i++) {
        const t = (lastResult[i]?.transcript || "").trim();
        if (t) alternatives.push(t);
      }
      if (alternatives.length === 0) return;

      const fastMatch = this._matchSingleWordFast(alternatives);
      const now = Date.now();

      // Reacción ultra-rápida solo para comandos directos de 1 palabra (ej. "avanza", "detente")
      if (!isFinal) {
        if (fastMatch && (this.directSend || this.continuousMode)) {
          if (fastMatch.code !== this.lastInterimCode || now - this.lastInterimFiredAt > 1100) {
            this.lastInterimCode = fastMatch.code;
            this.lastInterimFiredAt = now;
            await this._deliverProposal(fastMatch);
          }
        }
        return;
      }

      // Si ya se disparó exactamente este código hace < 1.2s por interino, evitar doble envío
      if (fastMatch && fastMatch.code === this.lastInterimCode && now - this.lastInterimFiredAt < 1200) {
        return;
      }

      if (fastMatch) {
        this.lastInterimCode = fastMatch.code;
        this.lastInterimFiredAt = now;
        await this._deliverProposal(fastMatch);
      } else {
        // Frases naturales ("enciende el foco", "haz lo contrario", "está oscuro", etc.) -> Gemini / Groq IA!
        await this.interpretText(alternatives[0]);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === "no-speech" && this.continuousMode) return;
      this.onStatus?.(`Micrófono: ${ev.error}`);
    };

    rec.onend = () => {
      if (this.continuousMode && this.rec === rec) {
        try {
          rec.start();
          return;
        } catch {
          // fall through
        }
      }
      this.isListening = false;
      this.onListeningChange?.(false, false);
    };

    rec.start();
  }

  stopListening() {
    this.continuousMode = false;
    this.isListening = false;
    if (this.rec) {
      const prev = this.rec;
      this.rec = null;
      try {
        prev.abort();
      } catch {
        // ignore
      }
    }
    this.onListeningChange?.(false, false);
  }

  _matchSingleWordFast(alternatives) {
    // Solo dispara rápido sin pasar por LLM cuando el usuario dice una orden corta literal (1-2 palabras)
    for (const raw of alternatives) {
      const words = String(raw || "").trim().split(/\s+/).filter(Boolean);
      if (words.length <= 2) {
        const parsed = this._localParse(raw, { strictShort: true });
        if (parsed && parsed.valido) return parsed;
      }
    }
    return null;
  }

  _resolveOppositeCommand(rawText) {
    const oppositeMap = {
      1: { codigo: "RETROCEDER", code: 2, dur: 900 },
      2: { codigo: "AVANZAR", code: 1, dur: 900 },
      3: { codigo: "GIRAR_DERECHA", code: 4, dur: 800 },
      4: { codigo: "GIRAR_IZQUIERDA", code: 3, dur: 800 },
      5: { codigo: "BAJAR", code: 6, dur: 850 },
      6: { codigo: "SUBIR", code: 5, dur: 850 },
      7: { codigo: "LUCES", code: 7, dur: 700 },
      8: { codigo: "DETENER", code: 9, dur: 0 },
    };
    const opp = oppositeMap[this.lastExecutedCode] || oppositeMap[1];
    return {
      valido: true,
      transcripcion: rawText,
      codigo: opp.codigo,
      code: opp.code,
      duracion_ms: opp.dur,
      proveedor: "ia-contextual",
    };
  }

  _localParse(rawText, { strictShort = false } = {}) {
    const text = String(rawText || "").trim();
    const clean = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    // Seguridad IA: rechazar negaciones explícitas ("no avances", "no gires")
    if (/\b(no|nunca|jamas|sin|ni|tampoco)\b/.test(clean)) {
      return { valido: false, motivo: `Rechazada por seguridad (negación): "${text}"` };
    }

    // Órdenes contextuales inteligentes ("haz lo contrario", "al revés", "el otro lado", "lo opuesto")
    if (!strictShort && /\b(contrario|opuesto|reves|inverso|otro lado|sentido contrario)\b/.test(clean)) {
      return this._resolveOppositeCommand(text);
    }

    const rules = [
      [/\b(detente|deten|detener|para|parar|alto|stop|frena|quieto|espera)\b/, "DETENER", 9, 0],
      [/\b(avanza|avanzar|adelante|frente|enfrente|camina|arranca|sigue)\b/, "AVANZAR", 1, 900],
      [/\b(retrocede|retroceder|atras|reversa|regresa|echate|devuelvete)\b/, "RETROCEDER", 2, 900],
      [/\b(izquierda|izq)\b/, "GIRAR_IZQUIERDA", 3, 800],
      [/\b(derecha|der)\b/, "GIRAR_DERECHA", 4, 800],
      [/\b(sube|subir|arriba|levanta|elevar|izar|alza)\b/, "SUBIR", 5, 850],
      [/\b(baja|bajar|abajo|descender|suelta|bajarla)\b/, "BAJAR", 6, 850],
      [/\b(luz|luces|faro|faros|foco|focos|lampara|linterna|oscuro|ilumina|alumbra|enciende|prende|apaga)\b/, "LUCES", 7, 700],
      [/\b(graba|grabar|secuencia|reproduce|reproducir|memoria)\b/, "GRABAR_SECUENCIA", 8, 700],
    ];

    const matches = [];
    for (const [rx, codigo, code, dur] of rules) {
      if (rx.test(clean)) matches.push({ codigo, code, dur });
    }

    if (matches.length > 1) {
      return {
        valido: false,
        motivo: `Rechazada: orden doble/ambigua (${matches.map((m) => m.codigo).join(" + ")})`,
      };
    }

    if (matches.length === 1) {
      const m = matches[0];
      return {
        valido: true,
        transcripcion: text,
        codigo: m.codigo,
        code: m.code,
        duracion_ms: m.dur,
        proveedor: strictShort ? "voz-rapida" : "ia-semantica",
      };
    }
    return null;
  }

  async _deliverProposal(prop) {
    this.setLastCommandCode(prop.code);
    this.onCommandHighlight?.(prop.codigo);
    if (this.directSend || this.continuousMode) {
      this.pendingProposal = null;
      this.onProposal?.(prop, `Ejecutado automáticamente: ${prop.codigo} (#${prop.code})`);
      await this.onDirectCommand?.(prop);
      return;
    }
    this.pendingProposal = prop;
    this.onProposal?.(prop, "Propuesta lista: presiona Confirmar para ejecutar.");
  }

  async interpretText(rawText) {
    const text = String(rawText || "").trim();
    if (!text) return;
    this.onStatus?.(`Consultando IA (${this.provider.toUpperCase()}): "${text}"...`);

    const codeNames = {
      1: "AVANZAR", 2: "RETROCEDER", 3: "GIRAR_IZQUIERDA", 4: "GIRAR_DERECHA",
      5: "SUBIR", 6: "BAJAR", 7: "LUCES", 8: "GRABAR_SECUENCIA", 9: "DETENER",
    };
    const clean = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const wantsOpposite = /\b(contrario|opuesto|reves|inverso|otro lado|sentido contrario)\b/.test(clean);

    // 1. Consultar IA real (Gemini o Groq en el servidor) enviando contexto del último movimiento
    const token = this.getToken?.() || "";
    if (token) {
      try {
        const contextualPrompt = wantsOpposite
          ? `El último movimiento ejecutado fue ${codeNames[this.lastExecutedCode] || "AVANZAR"}. El usuario pidió: "${text}". Ejecuta el movimiento opuesto.`
          : text;
        const fd = new FormData();
        fd.append("proveedor", this.provider);
        fd.append("texto_prueba", contextualPrompt);
        const res = await fetch(AI_INTERPRET_URL, {
          method: "POST",
          headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          body: fd,
        });
        if (res.ok) {
          const data = await res.json();
          const code = data.valido ? resolveCommandCode(data.codigo) : null;
          if (code) {
            const prop = {
              valido: true,
              transcripcion: text,
              codigo: data.codigo,
              code,
              duracion_ms: data.duracion_ms || 750,
              proveedor: data.proveedor || this.provider,
            };
            await this._deliverProposal(prop);
            return;
          }
          // Si Gemini rechazó por falta de contexto en "haz lo contrario" o "enciende foco", intentar fallback semántico (salvo negación)
          if (!/\b(no|nunca|jamas|sin|ni|tampoco)\b/.test(clean)) {
            const semantic = this._localParse(text, { strictShort: false });
            if (semantic && semantic.valido) {
              semantic.proveedor = `${this.provider}+semantica`;
              await this._deliverProposal(semantic);
              return;
            }
          }
          this.pendingProposal = null;
          this.onCommandHighlight?.(null);
          this.onProposal?.(null, data.motivo || "Rechazada por IA.");
          return;
        }
      } catch {
        // Fallback semántico si el servicio IA no responde
      }
    }

    // 2. Motor semántico inteligente local (DEMO sin sesión o respaldo de red)
    const local = this._localParse(text, { strictShort: false });
    if (local && local.valido) {
      await this._deliverProposal(local);
      return;
    }
    this.pendingProposal = null;
    this.onCommandHighlight?.(null);
    this.onProposal?.(null, local?.motivo || `Frase ambigua o fuera del catálogo: "${text}"`);
  }

  consumePendingProposal() {
    const prop = this.pendingProposal;
    this.pendingProposal = null;
    return prop;
  }

  clearPendingProposal() {
    this.pendingProposal = null;
    this.onCommandHighlight?.(null);
  }
}
