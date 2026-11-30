# Medición de rendimiento (herramienta interna, entrega M0)

Herramienta de desarrollo para medir Caeliscope en dispositivos reales. **No cambia el producto**: sin parámetros en la dirección no se crea nada y el costo en el bucle de dibujo es una comprobación de `null`. No forma parte de la documentación pública.

## Cómo se activa

Se añade a la dirección de la aplicación (en la demo publicada o en `npm run preview`):

| Dirección | Qué hace |
|---|---|
| `?perf=1` | Muestra el panel con fps, tiempos de fotograma, uso de JavaScript, memoria, texturas y llamadas de dibujo. Desde el panel se elige una escena y se pulsa **Medir** |
| `?bench=B1` … `?bench=B7` | Ejecuta una escena (B1 se mide desde que carga la página) y muestra el resultado |
| `?bench=all` | Ejecuta las siete escenas seguidas |
| `&dur=10` | Segundos de medición por escena (1–300, por defecto 30) |
| `?bench=custom&at=<ISO UTC>&lat=&lon=&az=&alt=&fov=` | Escena a medida: instante, lugar y cámara fijos |

Ejemplo: `https://hermeticalabs.github.io/Caeliscope/?bench=all`

## Escenas

| Id | Qué ejercita | Instante y lugar |
|---|---|---|
| B1 | Portada, globo y vuelo al cielo, medido desde la carga | Instante real |
| B2 | Cielo de día, giro completo de la cámara | 2026-06-21 16:00 UTC, Santiago |
| B3 | Noche con Vía Láctea y estrellas, giro completo | 2026-06-22 02:00 UTC, Santiago |
| B4 | Zoom a un planeta con lunas (el primero sobre el horizonte, por orden Júpiter, Saturno, Marte, Urano, Neptuno) | 2026-06-22 02:00 UTC en adelante, Santiago |
| B5 | Eclipse solar total del 2-jul-2019 en el norte de Chile | 2019-07-02 20:39 UTC, lat −29,26 lon −70,74 |
| B6 | Estelas de estrellas (mitad en vivo, mitad ciclo completo) | Como B3 |
| B7 | Reposo: la imagen no cambia | Como B3 |

Cada escena espera a llegar al cielo, aplica su instante, lugar y cámara, calienta 2 s sin medir y mide durante la duración pedida. Al terminar, restaura el lugar del observador, el tiempo real y las lunas.

> B5 está pensada para tener totalidad; el informe guarda `eclipse` para comprobarlo. Si no la hay, hay que ajustar el instante con `bench=custom`.

## Protocolo en un teléfono

1. Misma versión desplegada. Batería sobre el 50 %, ahorro de batería apagado, brillo fijo, sin otras aplicaciones abiertas.
2. Para una medición limpia, borrar los datos del sitio (Ajustes de Chrome → Configuración del sitio) y abrir `?bench=all`.
3. No tocar la pantalla durante el banco. Dejar que termine (≈ 4 min con 30 s por escena).
4. Pulsar **Copiar JSON** o **Descargar** y enviar el informe.
5. Repetir tres veces. La primera suele ser más lenta (arranque en frío); anotar si el equipo se calienta.
6. Hacer lo mismo en el equipo de escritorio, que es la referencia.

## Qué contiene el informe (`caeliscope-perf/1`)

- **`env`**: navegador y versión, GPU (si el navegador la expone), WebGL 2, texturas de coma flotante, suavizado de bordes y muestras, tamaño del lienzo y densidad de píxeles usada, tiempos de carga y peso de lo descargado por tipo, y los 8 recursos más pesados.
- **`app`**: versión, preferencias de interfaz, lugar y proyección.
- **`runs[]`**, uno por escena:
  - `summary`: fotogramas, fps, intervalo medio, p50, p95, p99 y máximo (ms), fotogramas por encima de 33 ms y de 50 ms, tiempo de JavaScript y porcentaje ocupado, estimación de la frecuencia de la pantalla.
  - `longTasks`: bloqueos del hilo principal (≥ 50 ms).
  - `heapMB`: memoria de JavaScript (solo Chrome).
  - `battery`: nivel al inicio y al final (si el navegador lo expone).
  - `gpu`: texturas y geometrías vivas y llamadas de dibujo.
  - B1: `phases` (cuándo pasó de portada a globo y a cielo). B4: `target`. B5: `eclipse`.

## Cómo leer los números

- **p95 del intervalo** es la cifra que mejor refleja la fluidez: si es 16,7 ms, el 95 % de los fotogramas llega a 60 fps.
- **`jsBusyPct` bajo con intervalos largos** indica que el límite no está en el código de la página sino en la GPU, la composición o la frecuencia de la pantalla. No es una medida de GPU.
- **B7 (reposo)** mide el redibujado innecesario: hoy el bucle dibuja siempre; tras la optimización debería bajar de forma clara.
- Las memorias de GPU no las expone el navegador: se estiman con el tamaño de las texturas (ver el plan de optimización).

## Pruebas

`npm test` ejecuta `test/perf.test.mjs` (estadísticas, parámetros, escenas, cámara determinista, selección de planeta) y `test/perf-hook.test.mjs` (el enganche en `main.mjs` y que el panel solo use lo que `window.__sky` expone).
