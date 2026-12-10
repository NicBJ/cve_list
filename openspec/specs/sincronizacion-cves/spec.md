# sincronizacion-cves Specification

## Purpose
TBD - created by archiving change pagina-web-local-con-el-listado-de-todos. Update Purpose after archive.
## Requirements
### Requirement: Resumen de un registro CVE 5.x
El sistema SHALL extraer de cada registro JSON CVE 5.x un resumen con: `id` (`cveMetadata.cveId`), `estado` (`cveMetadata.state`), `anio` (tomado del id), `fecha_publicacion`, `fecha_actualizacion`, `fecha_reserva`, `titulo`, `cvss` (puntaje), `severidad`, `proveedor` y `producto`.
- El título SHALL ser `containers.cna.title`; si no existe, la primera descripción en inglés (`lang` que empiece con `en`) de `containers.cna.descriptions`; si no, la primera descripción disponible. En registros `REJECTED` SHALL usarse el primer `rejectedReasons` cuando no haya título.
- El CVSS SHALL tomarse de `containers.cna.metrics` prefiriendo la versión más alta (`cvssV4_0` > `cvssV3_1` > `cvssV3_0` > `cvssV2_0`); si el CNA no trae métricas, de `containers.adp[].metrics` con la misma preferencia.
- La severidad SHALL ser `baseSeverity` en mayúsculas (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`, `NONE`); para CVSS v2 sin `baseSeverity` SHALL derivarse del puntaje (≥7 HIGH, ≥4 MEDIUM, si no LOW). Sin métricas, `cvss` y `severidad` SHALL quedar nulos.
- Proveedor y producto SHALL ser los del primer elemento de `containers.cna.affected`, si existe.

#### Scenario: Registro publicado con CVSS 3.1
- **WHEN** se procesa un fixture PUBLISHED con título y métrica `cvssV3_1` de puntaje 9.8 y `baseSeverity` "CRITICAL"
- **THEN** el resumen trae el título, `cvss` 9.8, `severidad` "CRITICAL", proveedor, producto, fechas y `anio` del id

#### Scenario: Sin título usa la descripción en inglés
- **WHEN** el registro no tiene `title` y tiene descripciones en español e inglés
- **THEN** el título es la descripción en inglés

#### Scenario: Prefiere CVSS 4.0 y recurre al ADP
- **WHEN** un registro trae `cvssV4_0` y `cvssV3_1` en el CNA, y otro registro no trae métricas en el CNA pero sí `cvssV3_1` en un ADP
- **THEN** el primero usa el puntaje de `cvssV4_0` y el segundo usa el del ADP

#### Scenario: Registro rechazado sin métricas
- **WHEN** se procesa un fixture REJECTED sin `containers.cna.metrics` ni ADP
- **THEN** `estado` es "REJECTED", el título es el motivo de rechazo y `cvss` y `severidad` son nulos

### Requirement: Almacenamiento idempotente en SQLite
El sistema SHALL guardar los resúmenes en una base SQLite en `data/cves.sqlite` (la carpeta `data/` está ignorada por git), con una fila por id, y SHALL insertar o reemplazar por id de modo que reaplicar el mismo registro no duplique filas. Las escrituras masivas SHALL hacerse en transacciones por lotes. La base SHALL guardar también metadatos: cursor del deltaLog, hora de la última sincronización y si la línea base terminó.

#### Scenario: Reaplicar un registro no duplica
- **WHEN** se guarda dos veces el mismo id con distinto título
- **THEN** hay una sola fila para ese id y tiene el último título

### Requirement: Carga de la línea base desde la última release
Cuando la base no tiene la marca de línea base completa, el sistema SHALL consultar `https://api.github.com/repos/CVEProject/cvelistV5/releases/latest`, elegir el asset cuyo nombre contiene `_all_CVEs_at_midnight`, descargarlo a disco en streaming dentro de `data/tmp/`, y recorrer sus entradas sin cargar el zip completo en memoria. Si el zip contiene un zip interno, SHALL extraerlo a disco y recorrer el interno. Cada entrada `CVE-*.json` SHALL resumirse y guardarse en lotes; entradas que no se puedan parsear SHALL registrarse y saltarse sin abortar la carga. Al terminar SHALL marcar la línea base como completa, fijar el cursor del deltaLog en la medianoche UTC de la fecha del asset y borrar `data/tmp/`. Durante la carga SHALL publicar el avance (entradas procesadas y total) en consola y en el estado de sincronización.

#### Scenario: Carga desde un zip anidado
- **WHEN** fetch está mockeado para devolver una release con un asset `2026-01-01_all_CVEs_at_midnight.zip.zip` que contiene un zip interno con tres JSON CVE y un archivo que no es CVE
- **THEN** la base queda con tres filas, la línea base marcada como completa, el cursor en `2026-01-01T00:00:00.000Z` y sin `data/tmp/`

#### Scenario: Entrada corrupta no aborta la carga
- **WHEN** el zip incluye un `CVE-*.json` con JSON inválido junto a registros válidos
- **THEN** los registros válidos quedan guardados y la carga termina como completa

#### Scenario: Avance de la carga
- **WHEN** se procesa la línea base
- **THEN** el estado de sincronización informa la fase "linea-base" con entradas procesadas y total, y al terminar la fase pasa a "al-dia"

#### Scenario: Base existente no recarga
- **WHEN** la base ya tiene la marca de línea base completa
- **THEN** no se consulta la release ni se descarga ningún zip

### Requirement: Sincronización incremental con deltaLog
Cada 5 minutos (intervalo configurable) y una vez al terminar la línea base, el sistema SHALL leer `https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json`, tomar las entradas con `fetchTime` posterior al cursor, juntar los `cveId` de `new` y `updated` (sin repetir), descargar cada registro desde su `githubLink` con concurrencia limitada, guardarlo y emitir un evento con los ids cambiados indicando si cada uno es nuevo para la base. Si todas las descargas resultan bien, SHALL avanzar el cursor al mayor `fetchTime` procesado y registrar la hora de la última sincronización; si alguna falla, SHALL conservar el cursor y la hora anterior para reintentar en el siguiente ciclo (reaplicar es inocuo porque el guardado es idempotente). Un ciclo no SHALL empezar si el anterior sigue corriendo.

#### Scenario: Aplica nuevos y actualizados
- **WHEN** el deltaLog mockeado tiene una entrada posterior al cursor con un CVE en `new` y otro en `updated` que ya existía en la base
- **THEN** ambos quedan guardados, el evento marca al primero como nuevo y al segundo como actualizado, y el cursor avanza al `fetchTime` de esa entrada

#### Scenario: Ignora entradas anteriores al cursor
- **WHEN** el deltaLog solo tiene entradas con `fetchTime` anterior o igual al cursor
- **THEN** no se descarga ningún registro ni se emite evento de CVEs

#### Scenario: Falla de descarga conserva el cursor
- **WHEN** la descarga de uno de los registros responde 500
- **THEN** los demás se guardan, el cursor no cambia y la hora de última sincronización no se actualiza

