const entero = (valor: string | undefined, porDefecto: number) => {
  const n = Number(valor);
  return valor && Number.isFinite(n) ? n : porDefecto;
};

export const config = {
  urlRelease:
    process.env.URL_RELEASE ?? "https://api.github.com/repos/CVEProject/cvelistV5/releases/latest",
  urlDeltaLog:
    process.env.URL_DELTALOG ??
    "https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json",
  puerto: entero(process.env.PORT, 3000),
  intervaloMs: entero(process.env.INTERVALO_MS, 5 * 60 * 1000),
  dataDir: process.env.DATA_DIR ?? "data",
  tamanoLote: 2000,
  concurrencia: 8,
};
