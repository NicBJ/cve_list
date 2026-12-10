## Why

El repo está vacío y se necesita una forma local y liviana de mirar **todos** los CVEs publicados en [CVEProject/cvelistV5](https://github.com/CVEProject/cvelistV5) sin depender de cve.org ni clonar el repo (más de 300 mil archivos JSON). La app tiene que cargar la línea base una vez y luego mantenerse al día sola, mostrando lo nuevo en vivo.

## What Changes

- Proyecto nuevo Bun + TypeScript, sin frameworks: `bun run start` levanta `http://localhost:3000`.
- **Carga de la línea base**: si no existe `data/cves.sqlite`, descarga el asset `*_all_CVEs_at_midnight.zip*` de la última release (vía `api.github.com/repos/CVEProject/cvelistV5/releases/latest`), lo procesa **en streaming y por lotes** (la máquina tiene ~2 GB de RAM libre) y guarda un resumen por CVE en SQLite (`bun:sqlite`): id, estado, fechas, título, CVSS, severidad, proveedor y producto. El avance se informa en consola, en `/api/estado` y por SSE.
- **Sincronización incremental**: cada 5 minutos lee `cves/deltaLog.json` de raw.githubusercontent.com, descarga los CVEs nuevos o actualizados desde la última sincronización y los inserta o actualiza.
- **API HTTP**: `GET /api/cves` (paginado, búsqueda por id o texto, filtros de severidad y año, orden por fecha de publicación desc), `GET /api/estado` (total, última sincronización, fase y avance) y `GET /api/eventos` (Server-Sent Events con los CVEs nuevos o actualizados y el avance).
- **Interfaz estática** (HTML + CSS + JS sin build): listado con id enlazado a cve.org, título, severidad con color y fechas; buscador, filtros, paginación, total y hora de la última sincronización; marca «nuevo» en lo que llega por SSE; modo claro/oscuro con botón que recuerda la elección y respeta `prefers-color-scheme`.
- Tests con `bun test` sin red (fetch mockeado, fixtures chicos de JSON CVE 5.x) y README corto.

## Capabilities

### New Capabilities
- `sincronizacion-cves`: carga de la línea base desde la release, extracción del resumen de cada registro CVE 5.x, almacenamiento en SQLite y aplicación periódica del deltaLog.
- `api-cves`: contrato HTTP del servidor local: listado paginado con búsqueda y filtros, estado de sincronización y canal SSE de eventos.
- `interfaz-listado`: página web estática con el listado, búsqueda, filtros, paginación, marca «nuevo» y modo claro/oscuro.

### Modified Capabilities
<!-- Ninguna: no hay specs previos. -->

## Impact

- Código nuevo: `package.json`, `tsconfig.json`, `.gitignore`, `src/`, `public/`, `test/`, `README.md`.
- Dependencias: `yauzl` (lectura de zip por entradas, sin cargar el archivo completo); `yazl` solo como devDependency para armar zips de prueba.
- Red en ejecución: `api.github.com`, `github.com` / `*.githubusercontent.com` (descarga del asset) y `raw.githubusercontent.com` (deltaLog y JSON individuales). Los tests no usan red.
- Disco: la primera carga usa ~1,5 GB temporales en `data/tmp/` (zip externo + zip interno), que se borran al terminar; la base queda en `data/` (ignorada por git).
