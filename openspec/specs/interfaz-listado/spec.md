# interfaz-listado Specification

## Purpose
TBD - created by archiving change pagina-web-local-con-el-listado-de-todos. Update Purpose after archive.
## Requirements
### Requirement: Listado de CVEs
La página SHALL mostrar los CVEs de `/api/cves` como listado donde cada fila tiene: el id como enlace a `https://www.cve.org/CVERecord?id=<id>` (en pestaña nueva), el título, la severidad como etiqueta con color propio por nivel (y una etiqueta neutra cuando no hay severidad), y las fechas de publicación y actualización en formato local. El HTML de cada fila SHALL escapar los textos que vienen del registro.

#### Scenario: Fila con enlace y severidad
- **WHEN** se arma la fila de un CVE `CVE-2024-0001` con severidad "HIGH"
- **THEN** el HTML contiene un enlace a `https://www.cve.org/CVERecord?id=CVE-2024-0001` y una etiqueta con la clase de severidad alta

#### Scenario: Título con HTML se escapa
- **WHEN** el título contiene `<script>`
- **THEN** la fila lo muestra como texto escapado

### Requirement: Búsqueda, filtros y paginación
La página SHALL tener un buscador (por id o texto, con espera breve entre teclas), filtros de severidad y de año, y paginación con anterior/siguiente e indicador de página. Al cambiar búsqueda o filtros SHALL volver a la página 1. Los parámetros SHALL armarse en la URL de `/api/cves` según el contrato del API.

#### Scenario: Parámetros de consulta
- **WHEN** el usuario busca "openssl", marca severidades CRITICAL y HIGH, elige el año 2024 y está en la página 3
- **THEN** la consulta es `/api/cves` con `q=openssl`, `severidad=CRITICAL,HIGH`, `anio=2024` y `pagina=3`

### Requirement: Total y última sincronización
La página SHALL mostrar el total de resultados de la consulta actual y la hora de la última sincronización tomada del estado (o «sincronizando…» con el avance en porcentaje mientras se carga la línea base), actualizándolos con los eventos `estado` del SSE.

#### Scenario: Texto del estado durante la línea base
- **WHEN** llega un estado con fase "linea-base" y progreso 250 de 1000
- **THEN** el texto mostrado incluye «sincronizando» y «25 %»

### Requirement: Marca «nuevo» en vivo
La página SHALL suscribirse a `/api/eventos`. Al recibir un evento `cves` SHALL recargar la página actual de resultados y mostrar una marca «nuevo» en las filas cuyos ids llegaron con `nuevo: true` (y «actualizado» en las demás recibidas), manteniendo la marca hasta que el usuario recargue la página del navegador.

#### Scenario: Marca en fila recibida por SSE
- **WHEN** se arma la fila de un id que está en el conjunto de ids recibidos como nuevos
- **THEN** la fila incluye la marca «nuevo»

### Requirement: Modo claro y oscuro
La página SHALL tener un botón que alterna entre modo claro y oscuro, guardando la elección en `localStorage`. Sin elección guardada SHALL usar `prefers-color-scheme`. El tema SHALL aplicarse antes de pintar el contenido para evitar parpadeo.

#### Scenario: Sin elección respeta el sistema
- **WHEN** no hay tema guardado y el sistema prefiere oscuro
- **THEN** el tema resuelto es "oscuro"

#### Scenario: Elección guardada manda
- **WHEN** el tema guardado es "claro" y el sistema prefiere oscuro
- **THEN** el tema resuelto es "claro"

#### Scenario: Alternar guarda la elección
- **WHEN** el tema actual es "claro" y se pulsa el botón
- **THEN** el tema pasa a "oscuro" y se guarda "oscuro" en el almacenamiento

