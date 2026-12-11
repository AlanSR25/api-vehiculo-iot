/**
 * twin-sync.js - Controlador unificado de sincronización WSS, DEMO/REAL y arbitraje de 4 modalidades (Práctica 5.4).
 * Módulo puro ES6+ (sin dependencias DOM/Three.js) para pruebas unitarias determinísticas.
 *
 * Reglas de seguridad (Secciones 8, 9 y 10):
 *  - DEMO es el modo predeterminado: cero tráfico REST de movimiento físico.
 *  - REAL requiere autorización explícita, sesión activa, API y WSS disponibles.
 *  - En REAL, el gemelo 3D se anima ÚNICAMENTE a partir de eventos WSS válidos (nunca por clic ni HTTP 200 solo).
 *  - Filtra por id_vehiculo, ignora duplicados y eventos obsoletos, y nunca reproduce órdenes antiguas al reconectar.
 *  - Solo una modalidad de entrada activa a la vez (JOYSTICK | CV_CAMARA | GIROSCOPIO | VOZ_IA), con STOP al cambiar.
 *  - Pérdida de WSS desarma REAL inmediatamente, detiene la animación y exige rearmado manual.
 */

export const TwinMode = Object.freeze({
  DEMO: "DEMO",
  REAL: "REAL",
});

export const InputModality = Object.freeze({
  JOYSTICK: "JOYSTICK",
  CV_CAMARA: "CV_CAMARA",
  GIROSCOPIO: "GIROSCOPIO",
  VOZ_IA: "VOZ_IA",
});

const NAME_TO_CODE = Object.freeze({
  AVANZAR: 1,
  RETROCEDER: 2,
  GIRAR_IZQUIERDA: 3,
  IZQUIERDA: 3,
  GIRAR_DERECHA: 4,
  DERECHA: 4,
  SUBIR: 5,
  SUBIR_BRAZO: 5,
  SUBIR_PALA: 5,
  BAJAR: 6,
  BAJAR_BRAZO: 6,
  BAJAR_PALA: 6,
  LUZ: 7,
  LUCES: 7,
  GRABAR: 8,
  GRABAR_SECUENCIA: 8,
  DETENER: 9,
  STOP: 9,
  NEUTRAL: 9,
});

export function resolveCommandCode(raw) {
  if (raw === null || raw === undefined) return null;
  const asNum = Number(raw);
  if (Number.isInteger(asNum) && asNum >= 1 && asNum <= 9) return asNum;
  const key = String(raw).trim().toUpperCase();
  return NAME_TO_CODE[key] ?? null;
}

export class TwinSyncController {
  constructor({
    motionController,
    sendRestCommand = null,
    onEvent = null,
    nowMs = () => Date.now(),
  }) {
    if (!motionController) throw new Error("TwinSyncController requiere motionController.");
    this.motion = motionController;
    this.sendRestCommand = sendRestCommand;
    this.onEvent = onEvent;
    this.nowMs = nowMs;

    this.mode = TwinMode.DEMO;
    this.activeModality = InputModality.JOYSTICK;
    this.activeVehicleId = 2;
    this.enabledCodes = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9]);

    this.apiOnline = false;
    this.wsOnline = false;
    this.hasSession = false;

    this.connectedAtMs = 0;
    this.lastEventKey = "";
    this.lastEventSeq = -1;
    this.lastEventTsMs = 0;
    this.lastLatencyMs = null;

    this.telemetry = {
      requested: "Ninguna",
      httpStatus: "—",
      wssEvent: "—",
      eventClassification: "Sin eventos",
    };
  }

  setVehicleId(vehicleId) {
    const nextId = Number(vehicleId);
    if (!Number.isInteger(nextId) || nextId <= 0) return;
    if (this.activeVehicleId !== nextId) {
      this.activeVehicleId = nextId;
      this.resetDeduplication();
      if (this.mode === TwinMode.REAL) {
        this.disarm("Cambio de vehículo objetivo", { requestRemoteStop: false });
      }
      this.motion.markPoseUnknown();
    }
  }

  setEnabledCodes(codes) {
    if (Array.isArray(codes) && codes.length > 0) {
      this.enabledCodes = new Set(codes.map(Number));
      this.enabledCodes.add(9); // STOP siempre permitido
    }
  }

  setConnectivity({ apiOnline = this.apiOnline, wsOnline = this.wsOnline, hasSession = this.hasSession } = {}) {
    const wasWsOnline = this.wsOnline;
    this.apiOnline = Boolean(apiOnline);
    this.wsOnline = Boolean(wsOnline);
    this.hasSession = Boolean(hasSession);

    if (!wasWsOnline && this.wsOnline) {
      // Al reconectar: registrar instante para evitar replay de eventos viejos y marcar pose desconocida
      this.connectedAtMs = this.nowMs();
      this.resetDeduplication();
      this.motion.markPoseUnknown();
      this._emit("WS_RECONNECTED", "WSS reconectado: pose marcada como desconocida sin replay.");
    }

    if (this.mode === TwinMode.REAL && (!this.wsOnline || !this.apiOnline || !this.hasSession)) {
      const reason = !this.wsOnline
        ? "Pérdida de conexión WSS"
        : !this.apiOnline
        ? "API AWS no disponible"
        : "Sesión expirada";
      this.disarm(reason, { requestRemoteStop: false });
    }
  }

  resetDeduplication() {
    this.lastEventKey = "";
    this.lastEventSeq = -1;
    this.lastEventTsMs = 0;
  }

  /**
   * Cambia a modo DEMO (siempre permitido, desarma REAL y detiene movimiento).
   */
  setDemoMode(reason = "Modo DEMO local activado") {
    const wasReal = this.mode === TwinMode.REAL;
    this.mode = TwinMode.DEMO;
    this.motion.stop();
    if (wasReal && this.apiOnline && this.hasSession && this.sendRestCommand) {
      this.sendRestCommand(9, this.activeVehicleId, "TWIN_SWITCH_TO_DEMO").catch(() => {});
    }
    this._emit("MODE_CHANGED", reason);
  }

  /**
   * Habilita modo REAL exigiendo sesión, API y WSS disponibles.
   */
  armRealMode() {
    if (!this.hasSession) {
      throw new Error("Inicia sesión antes de habilitar el modo REAL.");
    }
    if (!this.apiOnline) {
      throw new Error("No se puede habilitar REAL mientras API AWS no esté disponible.");
    }
    if (!this.wsOnline) {
      throw new Error("No se puede habilitar REAL mientras WebSocket WSS esté desconectado.");
    }
    this.mode = TwinMode.REAL;
    this.motion.stop();
    this._emit("MODE_CHANGED", `Modo REAL ARMADO para Unidad #${this.activeVehicleId}.`);
  }

  /**
   * Desarma REAL, detiene animación y exige rearmado manual.
   */
  async disarm(reason = "Desarmado por seguridad", { requestRemoteStop = true } = {}) {
    const wasReal = this.mode === TwinMode.REAL;
    this.mode = TwinMode.DEMO;
    this.motion.stop();
    this._emit("DISARMED", reason);

    if (wasReal && requestRemoteStop && this.apiOnline && this.hasSession && this.sendRestCommand) {
      try {
        await this.sendRestCommand(9, this.activeVehicleId, `TWIN_SAFETY_STOP`);
      } catch {
        this._emit("STOP_UNCONFIRMED", "No se pudo confirmar STOP físico por desconexión.");
      }
    }
  }

  /**
   * Cambia la modalidad de entrada activa (solo 1 activa a la vez, STOP obligatorio al cambiar).
   */
  async setActiveModality(nextModality) {
    if (!Object.values(InputModality).includes(nextModality)) {
      throw new Error(`Modalidad no soportada: ${nextModality}`);
    }
    if (this.activeModality === nextModality) return;
    await this.emergencyStop(`CAMBIO_MODALIDAD_${nextModality}`);
    this.activeModality = nextModality;
    this._emit("MODALITY_CHANGED", `Modalidad activa: ${nextModality}`);
  }

  /**
   * STOP prioritario: detiene animación local inmediatamente y solicita parada física si REAL/conectado.
   */
  async emergencyStop(origen = "TWIN_STOP_PRIORITARIO") {
    this.motion.stop();
    this.telemetry.requested = `DETENER (#9) · ${origen}`;

    if (this.mode === TwinMode.REAL) {
      if (!this.apiOnline || !this.hasSession || !this.sendRestCommand) {
        this.telemetry.httpStatus = "Sin red (STOP local)";
        this._emit("STOP_UNCONFIRMED", "Animación detenida, pero sin conectividad para confirmar STOP físico.");
        return { localStopped: true, remoteConfirmed: false };
      }
      try {
        await this.sendRestCommand(9, this.activeVehicleId, origen);
        this.telemetry.httpStatus = "HTTP 200 STOP solicitado";
        this._emit("STOP_REQUESTED", "STOP físico solicitado vía REST.");
        return { localStopped: true, remoteConfirmed: true };
      } catch (err) {
        this.telemetry.httpStatus = `Error STOP: ${err.message}`;
        await this.disarm("Error al solicitar STOP remoto", { requestRemoteStop: false });
        return { localStopped: true, remoteConfirmed: false };
      }
    }

    this.telemetry.httpStatus = "DEMO (sin HTTP)";
    this._emit("DEMO_COMMAND", "DETENER (#9) aplicado en simulación local.");
    return { localStopped: true, remoteConfirmed: false };
  }

  /**
   * Punto único de entrada para las 4 modalidades.
   * Rechaza comandos de modalidades inactivas (arbitraje estricto).
   */
  async submitCommand({ modality, code, origen = "TWIN", durationMs = null } = {}) {
    const resolved = resolveCommandCode(code);
    if (!resolved) {
      this._emit("REJECTED", `Código de comando desconocido: ${code}`);
      return { accepted: false, reason: "UNKNOWN_CODE" };
    }

    // STOP siempre pasa desde cualquier fuente
    if (resolved === 9) {
      return this.emergencyStop(origen);
    }

    if (modality && modality !== this.activeModality) {
      this._emit("IGNORED_MODALITY", `Comando ignorado: modalidad ${modality} no está activa (${this.activeModality}).`);
      return { accepted: false, reason: "INACTIVE_MODALITY" };
    }

    if (!this.enabledCodes.has(resolved)) {
      this._emit("BLOCKED_CATALOG", `Comando #${resolved} deshabilitado en catálogo de Unidad #${this.activeVehicleId}.`);
      return { accepted: false, reason: "CATALOG_BLOCKED" };
    }

    this.telemetry.requested = `Cmd #${resolved} (${origen})`;

    // Modo DEMO: simulación estrictamente local sin peticiones de movimiento físico
    if (this.mode === TwinMode.DEMO) {
      this.motion.applyCommandCode(resolved, { durationMs });
      this.telemetry.httpStatus = "DEMO local (sin tráfico REST)";
      this._emit("DEMO_COMMAND", `DEMO ejecutó Cmd #${resolved} [${origen}]`);
      return { accepted: true, mode: TwinMode.DEMO, code: resolved };
    }

    // Modo REAL: enviar REST y NO animar todavía (el gemelo se actualiza SOLO por evento WSS válido)
    if (!this.apiOnline || !this.wsOnline || !this.hasSession || !this.sendRestCommand) {
      await this.disarm("Conectividad insuficiente en modo REAL", { requestRemoteStop: false });
      return { accepted: false, reason: "DISCONNECTED" };
    }

    this.telemetry.httpStatus = "Enviando POST...";
    try {
      const res = await this.sendRestCommand(resolved, this.activeVehicleId, origen);
      this.telemetry.httpStatus = `HTTP 200 Aceptado (${res?.comando || resolved})`;
      this._emit("REST_ACCEPTED", `HTTP aceptó #${resolved}. Esperando evento WSS para animar gemelo.`);
      return { accepted: true, mode: TwinMode.REAL, code: resolved, response: res };
    } catch (err) {
      this.telemetry.httpStatus = `Error ${err.status || "RED"}: ${err.message}`;
      await this.disarm(`Fallo REST: ${err.message}`, { requestRemoteStop: false });
      return { accepted: false, reason: "REST_ERROR", error: err };
    }
  }

  /**
   * Procesa un evento WSS entrante: filtra vehículo, valida tipo, descarta duplicados/obsoletos
   * y actualiza la cinemática del gemelo en modo REAL.
   */
  handleWssEvent(msg) {
    if (!msg || typeof msg !== "object") return { applied: false, reason: "INVALID_PAYLOAD" };

    // 1. Filtrar vehículo
    if (msg.id_vehiculo !== undefined && Number(msg.id_vehiculo) !== Number(this.activeVehicleId)) {
      return { applied: false, reason: "OTHER_VEHICLE" };
    }

    const evento = String(msg.evento || "").toUpperCase();
    const validEvents = new Set([
      "MOVIMIENTO",
      "MOVIMIENTO_INDIVIDUAL",
      "MOVIMIENTO_REGISTRADO",
      "COMANDO",
      "MOVIMIENTO_DEMO",
      "DEMO_FINALIZADA",
      "DEMO_CANCELADA",
      "GRABACION_INICIADA",
      "SECUENCIA_INICIADA",
      "SECUENCIA_FINALIZADA",
      "SESION_INVITADO_EXPIRADA",
    ]);

    const rawCode =
      msg.codigo ??
      msg.estado?.codigo ??
      msg.comando ??
      msg.estado?.comando ??
      (evento === "GRABACION_INICIADA" || evento === "SECUENCIA_INICIADA"
        ? 8
        : evento === "DEMO_FINALIZADA" || evento === "DEMO_CANCELADA" || evento === "SECUENCIA_FINALIZADA" || evento === "SESION_INVITADO_EXPIRADA"
        ? 9
        : null);

    const code = resolveCommandCode(rawCode);
    if (!code || (evento && !validEvents.has(evento) && !evento.includes("MOVIMIENTO") && !evento.includes("COMANDO"))) {
      return { applied: false, reason: "IGNORED_EVENT_TYPE" };
    }

    // 2. Descartar eventos obsoletos (anteriores a la reconexión o fuera de orden)
    // Nota: solo se compara eventTsMs vs connectedAtMs si ambos relojes están sincronizados (desfase < 30 s)
    // para evitar falsos descartes cuando el reloj del PC/móvil difiere del reloj UTC del servidor.
    const seq = msg.secuencia !== undefined ? Number(msg.secuencia) : msg.id_historial !== undefined ? Number(msg.id_historial) : null;
    const eventTsMs = msg.timestamp ? Date.parse(msg.timestamp) : NaN;
    const clockSkewMs = Number.isFinite(eventTsMs) && this.connectedAtMs > 0 ? Math.abs(eventTsMs - this.connectedAtMs) : 0;

    if (
      Number.isFinite(eventTsMs) &&
      this.connectedAtMs > 0 &&
      clockSkewMs < 30000 &&
      eventTsMs < this.connectedAtMs - 1500
    ) {
      return { applied: false, reason: "STALE_PRE_RECONNECT" };
    }
    if (seq !== null && Number.isFinite(seq) && this.lastEventSeq >= 0 && seq <= this.lastEventSeq) {
      return { applied: false, reason: "DUPLICATE_OR_OLD_SEQ" };
    }
    if (Number.isFinite(eventTsMs) && this.lastEventTsMs > 0 && eventTsMs < this.lastEventTsMs) {
      return { applied: false, reason: "OUT_OF_ORDER_TIMESTAMP" };
    }

    // 3. Deduplicación por llave (id/seq/evento/código/timestamp)
    const eventKey = `${msg.id_historial ?? msg.id ?? seq ?? ""}|${evento}|${code}|${msg.timestamp ?? ""}`;
    if (eventKey === this.lastEventKey && this.lastEventKey !== "") {
      return { applied: false, reason: "DUPLICATE_KEY" };
    }

    this.lastEventKey = eventKey;
    if (seq !== null && Number.isFinite(seq)) this.lastEventSeq = seq;
    if (Number.isFinite(eventTsMs)) this.lastEventTsMs = eventTsMs;

    const receivedAt = this.nowMs();
    const rawLat = Number.isFinite(eventTsMs) ? Math.round(receivedAt - eventTsMs) : 0;
    this.lastLatencyMs = rawLat >= 0 && rawLat < 15000 ? rawLat : 1;

    // Clasificar significado del evento (Requisito 1.5)
    const classification = msg.telemetria_medida
      ? "Telemetría medida"
      : evento.includes("EJECUTADO")
      ? "Ejecución reportada"
      : "Aceptación servidor (Pose estimada)";

    this.telemetry.wssEvent = `${evento || "WSS"} · #${code}`;
    this.telemetry.eventClassification = classification;

    // En modo DEMO, registramos telemetría WSS pero NO interferimos con la simulación local
    if (this.mode !== TwinMode.REAL) {
      return { applied: false, reason: "DEMO_MODE_ISOLATED", code };
    }

    const durationMs = msg.duracion_ms ? Number(msg.duracion_ms) : null;
    this.motion.applyCommandCode(code, { durationMs, commandName: msg.comando || null });
    this._emit("WSS_APPLIED", `Gemelo sincronizado vía WSS: #${code} (${classification})`);
    return { applied: true, code, latencyMs: this.lastLatencyMs, classification };
  }

  _emit(type, message) {
    this.onEvent?.({
      type,
      message,
      mode: this.mode,
      activeModality: this.activeModality,
      vehicleId: this.activeVehicleId,
      latencyMs: this.lastLatencyMs,
      telemetry: { ...this.telemetry },
    });
  }
}
