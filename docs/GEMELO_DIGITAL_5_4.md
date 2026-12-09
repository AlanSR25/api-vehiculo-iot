# Práctica 5.4 · Gemelo Digital (Grúa de Orugas WZY CRANE · SUPER POWER)

Integración del gemelo digital 3D articulado mediante **Three.js + OrbitControls + WSS** dentro de la aplicación web **CONTROL** existente (`frontend/`), reutilizando las 21 APIs FastAPI, MySQL RDS, WebSocket WSS y las cuatro modalidades de control (Joystick, Cámara CV, Giroscopio e IA por Voz con confirmación).

## 1. Referencias Fotográficas de la Unidad Física
Las 6 fotografías reales de la grúa física se conservan en `frontend/assets/ref_vehiculo/`:
- `01_lateral_derecho.jpg` (calcomanía `CRANE` + ajedrez rojo/negro + `WZY CONSTRUCTION TEAM` + flecha roja)
- `02_vista_45.jpg` (pluma de celosía negra `SUPER POWER` + doble polea + gancho colgante)
- `03_vista_trasera.jpg` (contrapeso trasero `WZY · COME AND JOIN OUR TEAM` + tapa motor negra + cabina izquierda)
- `04_pluma_celosia.jpg` (detalle de celosía reticulada negra, pistones hidráulicos y doble polea)
- `05_lateral_izquierdo.jpg` (cabina del operador con ventanas polarizadas + oruga izquierda)
- `06_caja_especificaciones.jpg` (`DIE CAST METAL CRANE · 8 CHANNEL · 360° cab · boom & hook`)

## 2. Tabla de Dimensiones Físicas vs. Modelo 3D Virtual (Escala en metros)

| Componente | Medida física de referencia (cm) | Modelo 3D `VEHICLE_SPECS` (m) | Desviación relativa |
| :--- | :---: | :---: | :---: |
| Largo de oruga (`track_left/right`) | 18.0 cm | `0.180 m` | 0.0 % |
| Ancho de cada oruga | 3.2 cm | `0.032 m` | 0.0 % |
| Altura de oruga | 4.4 cm | `0.044 m` | 0.0 % |
| Separación entre centros de orugas | 8.8 cm | `0.088 m` | 0.0 % |
| Largo de plataforma + contrapeso | 17.5 cm | `0.175 m` | 0.0 % |
| Ancho de plataforma | 11.2 cm | `0.112 m` | 0.0 % |
| Altura de cuerpo amarillo | 5.6 cm | `0.056 m` | 0.0 % |
| Cabina izquierda (L × A × H) | 7.2 × 4.6 × 6.4 cm | `0.072 × 0.046 × 0.064 m` | 0.0 % |
| Largo de pluma de celosía (`boom_pivot`) | 35.0 cm | `0.350 m` | 0.0 % |
| Recorrido vertical del gancho (`hook_cable`) | 4.5 – 24.0 cm | `0.045 – 0.240 m` | 0.0 % |

*(Todas las constantes están centralizadas en `VEHICLE_SPECS` dentro de `frontend/assets/js/twin/twin-model.js`.)*

## 3. Jerarquía Cinemática y Límites Seguros
```text
crane_root
 └─ chassis
     ├─ track_left  (eje diferencial izquierdo, eslabones + ruedas animadas)
     ├─ track_right (eje diferencial derecho, eslabones + ruedas animadas)
     └─ turret_pivot (eje Y local, ±360°; pose inicial 0°)
         ├─ cabin (lado izquierdo + LEDs funcionales #7 + indicador #8)
         ├─ winch_gantry (cabrestante superior)
         ├─ boom_pivot (pasador frontal-derecho, eje X local, límites 14°–66°, inicial 32°)
         │   ├─ lattice_boom (celosía negra + placas SUPER POWER)
         │   └─ boom_tip_pulley
         │       └─ hook_pivot (compensa ángulo para colgar vertical)
         │           ├─ hook_cable (4.5 cm – 24.0 cm, acotado al suelo y ≥ 2.5 cm)
         │           └─ hook_block (gancho metálico)
         ├─ piston_left / piston_right (pistones hidráulicos dinámicos entre anclajes reales)
         └─ tension_cables (cables tensores dinámicos)
```

## 4. Mapeo Real del Catálogo RDS (Códigos 1..9)

| Código RDS | Comando | Efecto Cinemático en Gemelo 3D |
| :---: | :--- | :--- |
| `1` | `AVANZAR` | Orugas `vL = +0.14 m/s, vR = +0.14 m/s` (traslación `+Z`) |
| `2` | `RETROCEDER` | Orugas `vL = -0.14 m/s, vR = -0.14 m/s` (traslación `-Z`) |
| `3` | `GIRAR_IZQUIERDA` | Giro diferencial `vL < 0, vR > 0` (`+Y`) |
| `4` | `GIRAR_DERECHA` | Giro diferencial `vL > 0, vR < 0` (`-Y`) |
| `5` | `SUBIR` | Retrae cable del gancho + eleva pluma dentro de `[14°, 66°]` |
| `6` | `BAJAR` | Extiende cable del gancho + baja pluma sin atravesar el suelo |
| `7` | `LUZ` | Enciende/apaga LEDs frontales + `PointLight` en cabina |
| `8` | `GRABAR_SECUENCIA` | Conmuta indicador LED de grabación/secuencia |
| `9` | `DETENER` | Parada inmediata de todas las articulaciones y orugas |

## 5. Pruebas Unitarias
```bash
node tests/test_twin_5_4.mjs
```
Valida cinemática diferencial, límites angulares y de suelo, cota de delta (`dt <= 0.05 s`), aislamiento DEMO, modo REAL estrictamente dirigido por eventos WSS válidos, filtrado de vehículo, deduplicación, rechazo de eventos pre-reconexión, arbitraje de 4 modalidades y desarme automático ante pérdida WSS.
