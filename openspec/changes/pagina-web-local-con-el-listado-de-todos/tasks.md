## 1. Base del proyecto

- [ ] 1.1 Crear `package.json` (scripts `start: bun run src/index.ts` y `test: bun test`; dependencia `yauzl`, devDependencies `yazl`, `@types/bun`, `@types/yauzl`, `@types/yazl`), `tsconfig.json` y `.gitignore` (`data/`, `node_modules/`, `junit.xml`)
- [ ] 1.2 Crear `src/config.ts` con URLs de release y deltaLog, puerto (`PORT`, 3000), intervalo (`INTERVALO_MS`, 5 min), ruta de datos (`DATA_DIR`, `data/`), tamaño de lote y concurrencia

## 2. Resumen y almacenamiento

- [ ] 2.1 Crear fixtures CVE 5.x chicos en `test/fixtures/` (PUBLISHED con v3.1, v4.0+v3.1, solo ADP, sin título con descripciones es/en, REJECTED)
- [ ] 2.2 Implementar `src/resumen.ts` (`extraerResumen`) con las reglas de título, CVSS, severidad, proveedor/producto y año
- [ ] 2.3 Tests de los escenarios de «Resumen de un registro CVE 5.x»
- [ ] 2.4 Implementar `src/db.ts`: esquema, índices, PRAGMAs, `guardarLote` en transacción con upsert, `existe(id)`, meta get/set y `consultar(filtros)` (paginación, prefijo de id, texto, severidad incl. `SIN`, año, orden)
- [ ] 2.5 Test «Reaplicar un registro no duplica»

## 3. Sincronización

- [ ] 3.1 Implementar `src/eventos.ts` (bus) y `src/estado.ts` (fase, progreso, última sincronización; emite `estado`)
- [ ] 3.2 Implementar `src/linea-base.ts`: descubrir asset en la release, descargar a `data/tmp/` en streaming, recorrer zip (y zip interno) con `yauzl`, guardar por lotes, avance, cursor en medianoche UTC del asset, limpiar `data/tmp/`, fase `error` ante falla
- [ ] 3.3 Tests de «Carga de la línea base» (zip anidado armado con `yazl` en `$TMPDIR`, entrada corrupta, avance, base existente no recarga) con fetch mockeado
- [ ] 3.4 Implementar `src/delta.ts`: leer deltaLog, filtrar por cursor, ids únicos, descargas con concurrencia 8, marcar nuevo/actualizado, emitir `cves`, avanzar cursor solo sin fallas, evitar ciclos superpuestos, advertir si hay hueco
- [ ] 3.5 Tests de «Sincronización incremental con deltaLog» (aplica nuevos y actualizados, ignora anteriores al cursor, falla conserva el cursor)

## 4. Servidor

- [ ] 4.1 Implementar `src/servidor.ts` (`crearServidor`): estáticos de `public/`, `GET /api/cves` con validación de parámetros, `GET /api/estado`, `GET /api/eventos` (SSE con keep-alive y desuscripción), 404
- [ ] 4.2 Implementar `src/index.ts`: abrir base, levantar servidor, lanzar línea base o ciclo delta y el intervalo; log de URL y avance
- [ ] 4.3 Tests de «Servidor local», «Listado paginado de CVEs», «Estado de sincronización» y «Eventos en vivo por SSE» con el servidor en puerto 0 y base temporal

## 5. Interfaz

- [ ] 5.1 Implementar `public/tema.js` (`resolverTema`, `alternarTema`) y `public/ui.js` (`escapar`, `filaHtml`, `armarConsulta`, `textoEstado`)
- [ ] 5.2 Crear `public/index.html` (script inline de tema en `<head>`, buscador, filtros de severidad y año, listado, paginación, total, última sincronización, botón de tema), `public/estilos.css` (variables claro/oscuro, colores de severidad, marca «nuevo») y `public/app.js` (fetch con espera entre teclas, render, `EventSource`, marcas)
- [ ] 5.3 Tests de los escenarios de `interfaz-listado` importando `tema.js` y `ui.js`

## 6. Cierre

- [ ] 6.1 README corto: requisitos, `bun install`, `bun run start`, primera carga (tiempo y disco), variables de entorno, cómo recargar desde cero, `bun test`
- [ ] 6.2 Correr `bun test --reporter=junit --reporter-outfile=junit.xml` en verde y una prueba de humo de `bun run start` (servidor responde `/` y `/api/estado`) sin esperar la línea base completa
