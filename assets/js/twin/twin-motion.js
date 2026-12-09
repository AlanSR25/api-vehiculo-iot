/**
 * twin-motion.js - Motor cinemático puro (ES6+, sin dependencias DOM/Three.js) para el Gemelo Digital 5.4.
 * - Integración continua por delta de tiempo acotado (dt <= 0.05 s).
 * - Orugas diferenciales: v = (vR + vL) / 2, omega = (vR - vL) / separacion.
 * - Mapeo estricto al catálogo real RDS (códigos 1..9) de la Grúa WZY CRANE.
 * - Límites angulares y de altura seguros (sin atravesar el suelo ni piezas).
 * - Distingue explícitamente "POSE_ESTIMADA" de telemetría medida.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export const MOTION_LIMITS = Object.freeze({
  trackSeparationM: 0.088,       // 8.8 cm entre centros de orugas
  trackSpeedMs: 0.14,            // 14 cm/s velocidad lineal calibrable
  turretSpeedRadS: 1.15,         // rad/s giro plataforma (solo DEMO / pruebas articulares)
  boomMinRad: 14 * DEG2RAD,      // 14° mínimo seguro sobre cabina
  boomMaxRad: 66 * DEG2RAD,      // 66° máximo seguro antes de tope superior
  boomSpeedRadS: 0.52,           // rad/s elevación de pluma
  hookMinDropM: 0.045,           // 4.5 cm arriba
  hookMaxDropM: 0.240,           // 24.0 cm abajo (acotado también al suelo y >= 0.015 m)
  hookSpeedMs: 0.11,             // 11 cm/s velocidad de cable
  boomPivotHeightM: 0.096,       // altura aproximada del pasador boom_pivot sobre el suelo
  boomLengthM: 0.350,            // 35 cm largo de pluma
  maxDtSeconds: 0.05,            // límite contra saltos tras pausas de pestaña
  defaultMaxDurationMs: 4000,    // tope de seguridad si no llega STOP
});

export const INITIAL_POSE = Object.freeze({
  x: 0,
  z: 0,
  headingRad: 0,
  turretRad: 0,
  boomRad: 32 * DEG2RAD,
  hookDropM: 0.11,
  trackLeftDist: 0,
  trackRightDist: 0,
  lightsOn: false,
  recordingOn: false,
});

export class TwinMotionController {
  constructor(limits = {}) {
    this.limits = { ...MOTION_LIMITS, ...limits };
    this.pose = { ...INITIAL_POSE };
    this.poseSource = "POSE_ESTIMADA"; // Sin encoders físicos
    this.activeCode = 9;
    this.activeCommandName = "DETENER";
    this.remainingMs = 0;

    // Velocidades instantáneas
    this.vLeft = 0;
    this.vRight = 0;
    this.omegaTurret = 0;
    this.omegaBoom = 0;
    this.vHook = 0;
  }

  /**
   * Restablece únicamente la pose visual estimada del gemelo (NO realiza reset físico).
   */
  resetVisualPose() {
    this.pose = { ...INITIAL_POSE };
    this.stop();
  }

  /**
   * Marca la pose como desconocida tras reconexión sin telemetría de sensores.
   */
  markPoseUnknown() {
    this.stop();
    this.poseSource = "POSE_DESCONOCIDA_SIN_SENSORES";
  }

  /**
   * Detiene inmediatamente todas las velocidades y temporizadores.
   */
  stop() {
    this.vLeft = 0;
    this.vRight = 0;
    this.omegaTurret = 0;
    this.omegaBoom = 0;
    this.vHook = 0;
    this.activeCode = 9;
    this.activeCommandName = "DETENER";
    this.remainingMs = 0;
  }

  /**
   * Aplica un comando real del catálogo RDS (1..9) con duración autorizada acotada.
   */
  applyCommandCode(code, { durationMs = null, commandName = null } = {}) {
    const num = Number(code);
    if (!Number.isInteger(num) || num < 1 || num > 9) {
      return false;
    }

    const dur =
      durationMs !== null && durationMs !== undefined && Number(durationMs) > 0
        ? Math.min(Number(durationMs), this.limits.defaultMaxDurationMs)
        : this.limits.defaultMaxDurationMs;

    // Reset velocidades antes de aplicar el nuevo estado
    this.vLeft = 0;
    this.vRight = 0;
    this.omegaTurret = 0;
    this.omegaBoom = 0;
    this.vHook = 0;
    this.poseSource = "POSE_ESTIMADA";

    const v = this.limits.trackSpeedMs;
    switch (num) {
      case 1: // AVANZAR
        this.vLeft = v;
        this.vRight = v;
        this.activeCode = 1;
        this.activeCommandName = commandName || "AVANZAR";
        this.remainingMs = dur;
        return true;

      case 2: // RETROCEDER
        this.vLeft = -v;
        this.vRight = -v;
        this.activeCode = 2;
        this.activeCommandName = commandName || "RETROCEDER";
        this.remainingMs = dur;
        return true;

      case 3: // GIRAR_IZQUIERDA (oruga derecha adelante, izquierda atrás -> +Y en Three.js)
        this.vLeft = -v * 0.85;
        this.vRight = v * 0.85;
        this.activeCode = 3;
        this.activeCommandName = commandName || "GIRAR_IZQUIERDA";
        this.remainingMs = dur;
        return true;

      case 4: // GIRAR_DERECHA (oruga izquierda adelante, derecha atrás -> -Y en Three.js)
        this.vLeft = v * 0.85;
        this.vRight = -v * 0.85;
        this.activeCode = 4;
        this.activeCommandName = commandName || "GIRAR_DERECHA";
        this.remainingMs = dur;
        return true;

      case 5: // SUBIR (sube gancho + eleva pluma suavemente dentro de límites)
        this.vHook = -this.limits.hookSpeedMs;
        this.omegaBoom = this.limits.boomSpeedRadS * 0.65;
        this.activeCode = 5;
        this.activeCommandName = commandName || "SUBIR";
        this.remainingMs = dur;
        return true;

      case 6: // BAJAR (baja gancho + desciende pluma sin atravesar suelo)
        this.vHook = this.limits.hookSpeedMs;
        this.omegaBoom = -this.limits.boomSpeedRadS * 0.65;
        this.activeCode = 6;
        this.activeCommandName = commandName || "BAJAR";
        this.remainingMs = dur;
        return true;

      case 7: // LUZ (toggle LEDs)
        this.pose.lightsOn = !this.pose.lightsOn;
        this.activeCode = 7;
        this.activeCommandName = commandName || "LUZ";
        this.remainingMs = 0;
        return true;

      case 8: // GRABAR_SECUENCIA (toggle indicador visual)
        this.pose.recordingOn = !this.pose.recordingOn;
        this.activeCode = 8;
        this.activeCommandName = commandName || "GRABAR_SECUENCIA";
        this.remainingMs = 0;
        return true;

      case 9: // DETENER
      default:
        this.stop();
        return true;
    }
  }

  /**
   * Ajuste directo de articulaciones para pruebas individuales en modo DEMO (Requisito 6.3).
   */
  setDemoJoints({ turretDeg = null, boomDeg = null, hookDropM = null } = {}) {
    if (turretDeg !== null && Number.isFinite(Number(turretDeg))) {
      this.pose.turretRad = Number(turretDeg) * DEG2RAD;
    }
    if (boomDeg !== null && Number.isFinite(Number(boomDeg))) {
      const r = Number(boomDeg) * DEG2RAD;
      this.pose.boomRad = Math.max(this.limits.boomMinRad, Math.min(this.limits.boomMaxRad, r));
    }
    if (hookDropM !== null && Number.isFinite(Number(hookDropM))) {
      this.pose.hookDropM = this._clampHookDrop(Number(hookDropM), this.pose.boomRad);
    }
  }

  _clampHookDrop(dropM, boomRad) {
    const tipY = this.limits.boomPivotHeightM + Math.sin(boomRad) * this.limits.boomLengthM;
    const maxAboveFloor = Math.max(this.limits.hookMinDropM, tipY - 0.025);
    const upper = Math.min(this.limits.hookMaxDropM, maxAboveFloor);
    return Math.max(this.limits.hookMinDropM, Math.min(upper, dropM));
  }

  /**
   * Integra la cinemática de manera continua por delta de tiempo (segundos).
   * @param {number} rawDtSeconds - Delta de tiempo desde el cuadro anterior.
   */
  step(rawDtSeconds) {
    if (!Number.isFinite(rawDtSeconds) || rawDtSeconds <= 0) {
      return this.getSnapshot();
    }
    const dt = Math.min(rawDtSeconds, this.limits.maxDtSeconds);

    if (this.remainingMs > 0) {
      this.remainingMs -= dt * 1000;
      if (this.remainingMs <= 0) {
        this.stop();
        return this.getSnapshot();
      }
    }

    // 1. Cinemática diferencial de orugas: v = (vR + vL) / 2, omega = (vR - vL) / separacion
    const vLinear = (this.vRight + this.vLeft) / 2;
    const omegaHeading = (this.vRight - this.vLeft) / this.limits.trackSeparationM;

    if (omegaHeading !== 0) {
      this.pose.headingRad += omegaHeading * dt;
      // Normalizar ángulo para evitar deriva numérica
      if (this.pose.headingRad > Math.PI) this.pose.headingRad -= Math.PI * 2;
      if (this.pose.headingRad < -Math.PI) this.pose.headingRad += Math.PI * 2;
    }

    if (vLinear !== 0) {
      this.pose.x += Math.sin(this.pose.headingRad) * vLinear * dt;
      this.pose.z += Math.cos(this.pose.headingRad) * vLinear * dt;
      // Mantener dentro del área visible de la plataforma de prueba (±1.8 m)
      this.pose.x = Math.max(-1.8, Math.min(1.8, this.pose.x));
      this.pose.z = Math.max(-1.8, Math.min(1.8, this.pose.z));
    }

    this.pose.trackLeftDist += this.vLeft * dt;
    this.pose.trackRightDist += this.vRight * dt;

    // 2. Articulaciones de plataforma, pluma y gancho con límites seguros
    if (this.omegaTurret !== 0) {
      this.pose.turretRad += this.omegaTurret * dt;
    }

    let boomHitLimit = false;
    if (this.omegaBoom !== 0) {
      const nextBoom = this.pose.boomRad + this.omegaBoom * dt;
      if (nextBoom <= this.limits.boomMinRad) {
        this.pose.boomRad = this.limits.boomMinRad;
        boomHitLimit = true;
      } else if (nextBoom >= this.limits.boomMaxRad) {
        this.pose.boomRad = this.limits.boomMaxRad;
        boomHitLimit = true;
      } else {
        this.pose.boomRad = nextBoom;
      }
    }

    let hookHitLimit = false;
    if (this.vHook !== 0) {
      const nextDrop = this.pose.hookDropM + this.vHook * dt;
      const clamped = this._clampHookDrop(nextDrop, this.pose.boomRad);
      if (clamped !== nextDrop) hookHitLimit = true;
      this.pose.hookDropM = clamped;
    } else {
      // Asegurar siempre que el gancho no atraviese el suelo al bajar la pluma
      this.pose.hookDropM = this._clampHookDrop(this.pose.hookDropM, this.pose.boomRad);
    }

    // Si tanto la pluma como el gancho alcanzaron su límite seguro, detener la acción
    if ((this.activeCode === 5 || this.activeCode === 6) && boomHitLimit && hookHitLimit) {
      this.stop();
    }

    return this.getSnapshot();
  }

  getSnapshot() {
    return {
      pose: { ...this.pose },
      poseSource: this.poseSource,
      activeCode: this.activeCode,
      activeCommandName: this.activeCommandName,
      remainingMs: Math.max(0, Math.round(this.remainingMs)),
      boomDeg: Math.round(this.pose.boomRad * RAD2DEG * 10) / 10,
      turretDeg: Math.round(this.pose.turretRad * RAD2DEG * 10) / 10,
      headingDeg: Math.round(this.pose.headingRad * RAD2DEG * 10) / 10,
      hookDropCm: Math.round(this.pose.hookDropM * 1000) / 10,
    };
  }
}
