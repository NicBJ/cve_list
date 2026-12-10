## Context

Repo vacío (solo OpenSpec). Se construye desde cero una app local con Bun 1.3 + TypeScript que refleja cvelistV5. Datos reales revisados el 2026-12-10:

- La release `latest` (tag tipo `cve_2026-12-10_1300Z`) trae `2026-12-10_all_CVEs_at_midnight.zip.zip` (~695 MB): un zip que contiene otro zip (`cves.zip`) con `cves/AAAA/NNxxx/CVE-*.json`. También trae un `delta_CVEs_at_*.zip` y `release_notes.md`, que no se usan.
- `cves/deltaLog.json` es un arreglo de entradas `{ fetchTime, numberOfChanges, new: [...], updated: [...], error: [...] }`; cada cambio trae `cveId`, `githubLink` (URL raw del JSON) y `dateUpdated`. Cubre una ventana de días reciente.
- Restricciones: ~2 GB de RAM libre, ~14 GB de disco libre; tests sin red.

## Goals / Non-Goals

**Goals:**
- Primera carga completa sin superar unos cientos de MB de RAM.
- Mantenerse al día cada 5 minutos y empujar lo nuevo al navegador por SSE.
- Código chico, sin frameworks, fácil de testear con `bun test`.

**Non-Goals:**
- Vista de detalle del CVE (el enlace va a cve.org).
- Guardar el JSON completo de cada registro, referencias, CWE o múltiples productos.
- Re-baseline automático si la app estuvo apagada más tiempo que la ventana del deltaLog (se documenta: borrar `data/` y reiniciar).
- Autenticación, despliegue o acceso desde otras máquinas.

## Decisions

### 1. Estructura de archivos
```
src/config.ts      URLs, puerto, intervalo, rutas (sobrescribibles por env para tests)
src/resumen.ts     extraerResumen(json) → Resumen   (puro)
src/db.ts          abrirDb(ruta), guardarLote, consultar(filtros), meta get/set
src/eventos.ts     bus en memoria: suscribir/emitir 'estado' y 'cves'
src/estado.ts      estado de sincronización en memoria (fase, progreso) + emisión
src/linea-base.ts  descubrir asset, descargar, recorrer zip(s), guardar por lotes
src/delta.ts       ciclo del deltaLog
src/servidor.ts    crearServidor({ db, ... }) con Bun.serve: estáticos + /api/*
src/index.ts       arranque: abre db, levanta servidor, lanza línea base o intervalo
public/index.html, public/estilos.css, public/app.js, public/ui.js, public/tema.js
test/fixtures/*.json, test/*.test.ts
```
`fetch` se recibe inyectado (parámetro con valor por defecto `globalThis.fetch`) en `linea-base` y `delta`, para mockearlo sin tocar globales.

### 2. Lectura del zip: `yauzl` sobre archivo en disco
- La descarga se escribe a `data/tmp/externo.zip` con `Bun.write(ruta, response)`, que copia el cuerpo en streaming.
- `yauzl` abre el zip con `lazyEntries` y entrega cada entrada como stream; nunca se carga el archivo entero. Si la única entrada relevante es un `.zip`, se extrae a `data/tmp/interno.zip` (pipe a disco) y se recorre igual. El total para el avance es `zipfile.entryCount` del zip que contiene los JSON.
- Cada `CVE-*.json` (unos KB) se junta en memoria, se parsea, se resume y se acumula en un lote de 2000 que se guarda en una transacción.
- Alternativas: `unzip -p` por subproceso (depende de una herramienta del sistema y para el zip interno igual hay que extraer a disco); `Bun.Archive`/descompresión manual del formato ZIP (más código propio, más riesgo); descargar el repo con git (300k archivos, mucho más lento). `yauzl` es puro JS, maduro y funciona en Bun.
- Costo: ~1,4 GB temporales en disco durante la carga, que se borran al final. Hay espacio.

### 3. Esquema SQLite
```sql
CREATE TABLE cves (
  id TEXT PRIMARY KEY, anio INTEGER, estado TEXT,
  fecha_publicacion TEXT, fecha_actualizacion TEXT, fecha_reserva TEXT,
  titulo TEXT, cvss REAL, severidad TEXT, proveedor TEXT, producto TEXT
);
CREATE INDEX cves_orden ON cves (fecha_publicacion DESC, id DESC);
CREATE INDEX cves_anio ON cves (anio);
CREATE INDEX cves_sev ON cves (severidad);
CREATE TABLE meta (clave TEXT PRIMARY KEY, valor TEXT);
```
`PRAGMA journal_mode=WAL` y `synchronous=NORMAL` para la carga. Guardado con `INSERT ... ON CONFLICT(id) DO UPDATE` (idempotente). Para saber si un id es nuevo en el delta se consulta su existencia antes del upsert. Fechas en ISO 8601 como texto (ordenan bien). Meta: `linea_base_completa`, `cursor_delta`, `ultima_sincronizacion`.

### 4. Búsqueda
Prefijo de id con `id LIKE 'CVE-2024-12%'` (usa la clave primaria); texto con `LIKE '%x%'` (case-insensitive en ASCII por defecto en SQLite) sobre título, proveedor y producto. Con ~300k filas un escaneo cuesta decenas a pocos cientos de ms, aceptable para uso local. Se descarta FTS5 por ahora: duplica espacio y complica el upsert; si la búsqueda se siente lenta, es el siguiente paso.

### 5. Sincronización y concurrencia
- Arranque: si falta la línea base, se corre en segundo plano; al terminar, corre un ciclo delta y se programa el intervalo (`setInterval`, 5 min, `INTERVALO_MS`). Si la base ya estaba completa, ciclo delta inmediato + intervalo.
- El cursor inicial es la medianoche UTC de la fecha del nombre del asset (`AAAA-MM-DD`), porque la línea base es «at midnight»; el primer ciclo recupera lo del día.
- Descargas de JSON individuales con concurrencia 8. Un flag evita ciclos superpuestos.
- Si la línea base falla (red, disco), la fase pasa a `error`, se informa en consola y SSE, y se reintenta en el siguiente intervalo; el zip parcial se borra.

### 6. SSE
`ReadableStream` por cliente con un `controller` registrado en el bus; al `cancel` se desuscribe. Keep-alive `: ping` cada 25 s. Formato `event: <nombre>\ndata: <json>\n\n`.

### 7. Interfaz
- Sin build: módulos ES servidos tal cual. La lógica testeable va en funciones puras exportadas: `public/tema.js` (`resolverTema(guardado, prefiereOscuro)`, `alternarTema(actual, almacen)`) y `public/ui.js` (`filaHtml(cve, marcas)`, `armarConsulta(filtros)`, `textoEstado(estado)`, `escapar`). `app.js` solo cablea DOM, fetch y `EventSource`. Los tests de interfaz importan esos módulos directamente desde `bun test`, sin navegador.
- Un `<script>` inline mínimo en `<head>` aplica el tema antes de pintar.
- Tema con variables CSS en `:root[data-tema="claro|oscuro"]`; colores de severidad: CRITICAL rojo intenso, HIGH naranja, MEDIUM amarillo, LOW verde, NONE/sin gris; contraste revisado en ambos modos.
- Paginación con anterior/siguiente (más simple y predecible que scroll infinito con el refresco por SSE).
- Al llegar `cves`, se recarga la página actual y se suman los ids a un `Map` id→«nuevo»/«actualizado» en memoria.

### 8. Tests
`bun test` sin red, con `fetch` inyectado. Fixtures chicos en `test/fixtures/` (PUBLISHED con v3.1, con v4.0+v3.1, solo ADP, sin título con descripciones es/en, REJECTED). Los zips de prueba se arman en `$TMPDIR` con `yazl` (devDependency). Base en `:memory:` o archivo temporal. El servidor se prueba con `crearServidor` en puerto 0. Cada test nombra el escenario del spec que cubre. Verificación: `bun test --reporter=junit --reporter-outfile=junit.xml`.

## Risks / Trade-offs

- [El formato del asset cambia (nombre, anidamiento)] → búsqueda por substring `_all_CVEs_at_midnight` y detección del zip interno por extensión; si no se encuentra, fase `error` con mensaje claro.
- [App apagada más tiempo que la ventana del deltaLog] → se pierde lo intermedio; se registra advertencia si la entrada más antigua del deltaLog es posterior al cursor. README indica borrar `data/` para recargar.
- [Rate limit de api.github.com sin token (60/h)] → solo se llama una vez por carga de línea base; raw.githubusercontent.com no tiene ese límite estricto.
- [Primera carga lenta (descarga de ~695 MB + ~300k inserciones)] → avance visible en consola, `/api/estado` y la UI; lotes en transacción.
- [Búsqueda de texto con LIKE no es la más rápida] → aceptable localmente; FTS5 como mejora futura.
- [Solo se guarda el primer proveedor/producto] → simplificación consciente; la búsqueda no encuentra productos secundarios.
