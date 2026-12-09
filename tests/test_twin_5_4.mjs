/**
 * test_twin_5_4.mjs - Pruebas unitarias de cinemática, límites, arbitraje y sincronización WSS (Práctica 5.4).
 * Ejecutar con: node tests/test_twin_5_4.mjs
 */

import assert from "node:assert/strict";
import { TwinMotionController, DEG2RAD, MOTION_LIMITS } from "../frontend/assets/js/twin/twin-motion.js";
import { TwinSyncController, TwinMode, InputModality } from "../frontend/assets/js/twin/twin-sync.js";

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

test("M01: Cinemática diferencial AVANZAR (#1) desplaza en +Z y ambas orugas igual", () => {
  const m = new TwinMotionController();
  m.applyCommandCode(1, { durationMs: 1000 });
  for (let i = 0; i < 20; i++) m.step(0.05); // 1.0 s exacto
  const snap = m.getSnapshot();
  assert.ok(snap.pose.z > 0.12 && snap.pose.z < 0.16, `Esperado ~0.14m, obtenido ${snap.pose.z}`);
  assert.equal(Math.round(snap.pose.x * 1000), 0);
  assert.equal(snap.activeCode, 9, "Debe detenerse al vencer duración autorizada");
});

test("M02: Cinemática diferencial GIRAR_IZQUIERDA (#3) rota +Y sin traslación", () => {
  const m = new TwinMotionController();
  m.applyCommandCode(3, { durationMs: 500 });
  for (let i = 0; i < 10; i++) m.step(0.05);
  const snap = m.getSnapshot();
  assert.ok(snap.pose.headingRad > 0.5, "Debe rotar positivamente en Y");
  assert.equal(Math.round(snap.pose.x * 1000), 0);
  assert.equal(Math.round(snap.pose.z * 1000), 0);
});

test("M03: Límites seguros en SUBIR (#5) y BAJAR (#6) sin atravesar suelo ni tope superior", () => {
  const m = new TwinMotionController();
  m.applyCommandCode(5, { durationMs: 4000 });
  for (let i = 0; i < 100; i++) m.step(0.05);
  assert.ok(m.pose.boomRad <= MOTION_LIMITS.boomMaxRad + 1e-6);
  assert.ok(m.pose.hookDropM >= MOTION_LIMITS.hookMinDropM - 1e-6);

  m.applyCommandCode(6, { durationMs: 4000 });
  for (let i = 0; i < 100; i++) m.step(0.05);
  assert.ok(m.pose.boomRad >= MOTION_LIMITS.boomMinRad - 1e-6);
  const tipY = MOTION_LIMITS.boomPivotHeightM + Math.sin(m.pose.boomRad) * MOTION_LIMITS.boomLengthM;
  assert.ok(tipY - m.pose.hookDropM >= 0.02, "El gancho nunca debe atravesar el suelo");
});

test("M04: Delta grande tras pausa de pestaña se acota a maxDtSeconds (0.05s)", () => {
  const m = new TwinMotionController();
  m.applyCommandCode(1, { durationMs: 2000 });
  m.step(5.0); // pausa simulada de 5 segundos
  assert.ok(m.pose.z <= MOTION_LIMITS.trackSpeedMs * 0.051, "No debe dar saltos grandes tras pausa");
});

test("M05: LUZ (#7) y GRABAR (#8) conmutan estado visual sin mover orugas", () => {
  const m = new TwinMotionController();
  assert.equal(m.pose.lightsOn, false);
  m.applyCommandCode(7);
  assert.equal(m.pose.lightsOn, true);
  m.applyCommandCode(8);
  assert.equal(m.pose.recordingOn, true);
  assert.equal(m.vLeft, 0);
  assert.equal(m.vRight, 0);
});

test("S01: Modo DEMO por defecto ejecuta localmente sin enviar tráfico REST", async () => {
  const restCalls = [];
  const m = new TwinMotionController();
  const s = new TwinSyncController({
    motionController: m,
    sendRestCommand: async (code, vid) => {
      restCalls.push({ code, vid });
      return { comando: "AVANZAR" };
    },
  });
  assert.equal(s.mode, TwinMode.DEMO);
  const r = await s.submitCommand({ modality: InputModality.JOYSTICK, code: 1, origen: "TEST" });
  assert.equal(r.accepted, true);
  assert.equal(restCalls.length, 0, "DEMO no debe enviar tráfico físico REST");
  assert.equal(m.activeCode, 1);
});

test("S02: Modo REAL exige sesión, API y WSS; y NO anima por clic/HTTP solo (solo por WSS válido)", async () => {
  const restCalls = [];
  const m = new TwinMotionController();
  let fakeNow = 10000;
  const s = new TwinSyncController({
    motionController: m,
    nowMs: () => fakeNow,
    sendRestCommand: async (code, vid) => {
      restCalls.push({ code, vid });
      return { comando: "AVANZAR" };
    },
  });

  assert.throws(() => s.armRealMode(), /sesión/i);
  s.setConnectivity({ hasSession: true, apiOnline: true, wsOnline: true });
  s.armRealMode();
  assert.equal(s.mode, TwinMode.REAL);

  await s.submitCommand({ modality: InputModality.JOYSTICK, code: 1, origen: "TEST_REAL" });
  assert.equal(restCalls.length, 1);
  assert.equal(m.activeCode, 9, "En REAL no debe animarse antes de recibir evento WSS válido");

  fakeNow = 10120;
  const wsRes = s.handleWssEvent({
    id_vehiculo: 2,
    evento: "MOVIMIENTO",
    codigo: 1,
    comando: "AVANZAR",
    id_historial: 501,
    timestamp: new Date(10100).toISOString(),
  });
  assert.equal(wsRes.applied, true);
  assert.equal(wsRes.latencyMs, 20);
  assert.equal(m.activeCode, 1);
});

test("S03: Filtra otro vehículo, ignora duplicados y eventos obsoletos pre-reconexión", () => {
  const m = new TwinMotionController();
  let fakeNow = 20000;
  const s = new TwinSyncController({ motionController: m, nowMs: () => fakeNow });
  s.setVehicleId(2);
  s.setConnectivity({ hasSession: true, apiOnline: true, wsOnline: true });
  s.armRealMode();

  // Otro vehículo (#1) -> ignorado
  const other = s.handleWssEvent({ id_vehiculo: 1, evento: "MOVIMIENTO", codigo: 1, id_historial: 10 });
  assert.equal(other.applied, false);
  assert.equal(other.reason, "OTHER_VEHICLE");

  // Evento viejo previo a reconexión -> ignorado (sin replay)
  const stale = s.handleWssEvent({
    id_vehiculo: 2,
    evento: "MOVIMIENTO",
    codigo: 1,
    id_historial: 11,
    timestamp: new Date(10000).toISOString(),
  });
  assert.equal(stale.applied, false);
  assert.equal(stale.reason, "STALE_PRE_RECONNECT");

  // Evento válido + duplicado exacto
  const ok = s.handleWssEvent({
    id_vehiculo: 2,
    evento: "MOVIMIENTO",
    codigo: 3,
    id_historial: 12,
    timestamp: new Date(20050).toISOString(),
  });
  assert.equal(ok.applied, true);
  const dup = s.handleWssEvent({
    id_vehiculo: 2,
    evento: "MOVIMIENTO",
    codigo: 3,
    id_historial: 12,
    timestamp: new Date(20050).toISOString(),
  });
  assert.equal(dup.applied, false);
});

test("S04: Arbitraje estricto de 4 modalidades (solo 1 activa y STOP automático al cambiar)", async () => {
  const m = new TwinMotionController();
  const s = new TwinSyncController({ motionController: m });
  await s.submitCommand({ modality: InputModality.JOYSTICK, code: 1 });
  assert.equal(m.activeCode, 1);

  // Otra modalidad inactiva debe ser rechazada
  const ignored = await s.submitCommand({ modality: InputModality.VOZ_IA, code: 5 });
  assert.equal(ignored.accepted, false);
  assert.equal(ignored.reason, "INACTIVE_MODALITY");

  // Cambiar modalidad detiene automáticamente (STOP)
  await s.setActiveModality(InputModality.VOZ_IA);
  assert.equal(m.activeCode, 9);
  assert.equal(s.activeModality, InputModality.VOZ_IA);
});

test("S05: Pérdida de WSS desarma REAL, detiene animación y NO se reanuda sola al reconectar", () => {
  const m = new TwinMotionController();
  let fakeNow = 30000;
  const s = new TwinSyncController({ motionController: m, nowMs: () => fakeNow });
  s.setConnectivity({ hasSession: true, apiOnline: true, wsOnline: true });
  s.armRealMode();
  s.handleWssEvent({ id_vehiculo: 2, evento: "MOVIMIENTO", codigo: 1, id_historial: 100, timestamp: new Date(30010).toISOString() });
  assert.equal(m.activeCode, 1);

  // Pérdida de WSS
  s.setConnectivity({ wsOnline: false });
  assert.equal(s.mode, TwinMode.DEMO);
  assert.equal(m.activeCode, 9);

  // Reconexión WSS -> NO debe rearmarse sola
  fakeNow = 35000;
  s.setConnectivity({ wsOnline: true });
  assert.equal(s.mode, TwinMode.DEMO, "Debe exigir rearmado manual tras reconexión");
  assert.equal(m.poseSource, "POSE_DESCONOCIDA_SIN_SENSORES");
});

let passed = 0;
for (const t of tests) {
  try {
    await t.fn();
    console.log(`[PASS] ${t.name}`);
    passed += 1;
  } catch (err) {
    console.error(`[FAIL] ${t.name}:`, err.message);
    process.exitCode = 1;
  }
}
console.log(`\nResumen Gemelo Digital 5.4: ${passed}/${tests.length} pruebas unitarias aprobadas.`);
