# CVE List

Página web local con el listado de todos los CVEs de [CVEProject/cvelistV5](https://github.com/CVEProject/cvelistV5), al día cada 5 minutos, con búsqueda, filtros y modo claro/oscuro.

## Requisitos

- [Bun](https://bun.sh) 1.3 o superior.
- ~2 GB libres en disco para la primera carga y conexión a `api.github.com`, `github.com` y `*.githubusercontent.com`.

## Uso

```sh
bun install
bun run start        # http://localhost:3000
```

**Primera carga.** Si no existe `data/cves.sqlite`, la app descarga el asset `*_all_CVEs_at_midnight.zip` de la última release (~700 MB) a `data/tmp/`, lo recorre en streaming (zip dentro de zip) y guarda un resumen de cada CVE en SQLite por lotes. Tarda unos minutos según la red; el avance se ve en la consola y en la página. Al terminar, `data/tmp/` se borra y la base queda en ~150 MB.

**Al día.** Después lee `cves/deltaLog.json` cada 5 minutos, descarga solo los CVEs nuevos o actualizados y los empuja a la página por SSE (marca «nuevo» / «actualizado»).

## Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `PORT` | `3000` | Puerto del servidor |
| `INTERVALO_MS` | `300000` | Intervalo de sincronización |
| `DATA_DIR` | `data` | Carpeta de la base y temporales |

## Recargar desde cero

El deltaLog solo cubre los últimos días. Si la app estuvo apagada más tiempo (la consola lo advierte), detenla, borra `data/` y vuelve a `bun run start`.

## API

- `GET /api/cves?pagina=1&tamano=50&q=openssl&severidad=CRITICAL,HIGH&anio=2024` — `q` busca prefijo de id (`CVE-2024-12`) o texto en título, proveedor y producto; `severidad` acepta `CRITICAL,HIGH,MEDIUM,LOW,NONE,SIN`.
- `GET /api/estado` — total, última sincronización, fase y avance.
- `GET /api/eventos` — Server-Sent Events `estado` y `cves`.

## Tests

```sh
bun test                                                # sin red
bun test --reporter=junit --reporter-outfile=junit.xml  # verificación
```
