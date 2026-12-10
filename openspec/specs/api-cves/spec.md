# api-cves Specification

## Purpose
TBD - created by archiving change pagina-web-local-con-el-listado-de-todos. Update Purpose after archive.
## Requirements
### Requirement: Servidor local
`bun run start` SHALL levantar un servidor HTTP en `http://localhost:3000` (puerto configurable con `PORT`) que sirve la interfaz estática desde `public/` en `/` y la API bajo `/api/`, y SHALL arrancar la carga de la línea base o la sincronización en segundo plano sin bloquear las respuestas. Rutas desconocidas SHALL responder 404.

#### Scenario: Sirve la página
- **WHEN** se pide `GET /`
- **THEN** responde 200 con `text/html` y el contenido de `public/index.html`

#### Scenario: Ruta desconocida
- **WHEN** se pide `GET /api/no-existe`
- **THEN** responde 404

### Requirement: Listado paginado de CVEs
`GET /api/cves` SHALL responder JSON `{ total, pagina, tamano, items }`, donde `total` es la cantidad que cumple los filtros e `items` son resúmenes con `id`, `estado`, `titulo`, `cvss`, `severidad`, `proveedor`, `producto`, `fecha_publicacion`, `fecha_actualizacion`. Parámetros:
- `pagina` (desde 1, por defecto 1) y `tamano` (por defecto 50, máximo 100; valores fuera de rango se ajustan al límite).
- `q`: si tiene forma de id (`CVE-AAAA-N…` o un prefijo de ello, sin importar mayúsculas) filtra por prefijo de id; si no, busca el texto (sin importar mayúsculas) en título, proveedor y producto.
- `severidad`: uno o varios valores separados por coma entre `CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `NONE` y `SIN` (sin severidad).
- `anio`: año del id.
El orden SHALL ser por fecha de publicación descendente (los sin fecha al final) y luego por id descendente.

#### Scenario: Paginación y orden
- **WHEN** la base tiene 5 CVEs con distintas fechas de publicación y se pide `?tamano=2&pagina=2`
- **THEN** `total` es 5 e `items` trae el tercero y el cuarto más recientes

#### Scenario: Búsqueda por id
- **WHEN** se pide `?q=cve-2024-12`
- **THEN** solo vienen CVEs cuyo id empieza con `CVE-2024-12`

#### Scenario: Búsqueda por texto
- **WHEN** se pide `?q=openssl`
- **THEN** vienen los CVEs con "OpenSSL" en título, proveedor o producto

#### Scenario: Filtros de severidad y año
- **WHEN** se pide `?severidad=CRITICAL,HIGH&anio=2024`
- **THEN** solo vienen CVEs de 2024 con severidad CRITICAL o HIGH y `total` coincide

#### Scenario: Tamaño fuera de rango
- **WHEN** se pide `?tamano=1000`
- **THEN** la respuesta usa `tamano` 100

### Requirement: Estado de sincronización
`GET /api/estado` SHALL responder JSON con `total` (filas en la base), `ultimaSincronizacion` (ISO 8601 o null), `fase` (`linea-base`, `al-dia` o `error`) y `progreso` (`{ procesados, total }` durante la línea base, null en otro caso).

#### Scenario: Estado con base vacía cargando
- **WHEN** la línea base está en curso con 10 de 100 entradas procesadas
- **THEN** responde `fase` "linea-base", `progreso` `{ procesados: 10, total: 100 }` y `ultimaSincronizacion` null

### Requirement: Eventos en vivo por SSE
`GET /api/eventos` SHALL responder `text/event-stream` y mantener la conexión abierta, enviando:
- evento `estado` al conectarse y cada vez que cambie la fase, el avance o la hora de última sincronización, con el mismo cuerpo que `/api/estado`;
- evento `cves` cuando la sincronización guarda registros, con `{ items: [{ id, nuevo }] }`;
- un comentario de keep-alive periódico.
Al cerrarse el cliente, el servidor SHALL dejar de enviarle eventos.

#### Scenario: Recibe estado al conectar y CVEs nuevos
- **WHEN** un cliente se conecta a `/api/eventos` y luego la sincronización emite un cambio de `CVE-2026-0001` como nuevo
- **THEN** el cliente recibe primero un evento `estado` y después un evento `cves` con `{ id: "CVE-2026-0001", nuevo: true }`

