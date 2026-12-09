/**
 * El sitio de la provincia (www.santafe.gob.ar) bloquea las consultas que salen
 * de los servidores de Vercel (EEUU). Si están definidas SF_PROXY_URL y
 * SF_PROXY_KEY, los pedidos a ese host se mandan a un reenviador con IP argentina
 * (el mismo que usa catastro-sf), indicando el destino real en x-target-url.
 * Sin esas variables se consulta directo (útil en desarrollo).
 *
 * SF_PROXY_URL puede traer una o varias URL separadas por coma: la primera es la
 * preferida y las demás son respaldo. Si un reenviador falla (no conecta, se corta
 * o responde 502/503/504) se prueba con el siguiente, y se recuerda cuál falló
 * para no esperar al caído en cada consulta.
 */

const HOST_SF = 'www.santafe.gob.ar';
const ESPERA_MS = 6000;         // por intento cuando hay otro reenviador de respaldo
const ESPERA_UNICO_MS = 20000;  // si es el único reenviador
const CAIDO_MS = 60 * 1000;     // cuánto se evita a un reenviador que falló

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));
const caidoHasta = new Map<string, number>(); // url -> hasta cuándo se lo evita

function listaProxies() {
  return (process.env.SF_PROXY_URL || '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
}

// Los que no están marcados como caídos primero, respetando el orden configurado.
function ordenar(proxies: string[]) {
  const ahora = Date.now();
  const sanos = proxies.filter((p) => (caidoHasta.get(p) ?? 0) <= ahora);
  return [...sanos, ...proxies.filter((p) => !sanos.includes(p))];
}

async function intentar(proxy: string, url: string, opts: RequestInit, esGet: boolean, espera: number, intentos: number) {
  const pedido: RequestInit = {
    ...opts,
    headers: { ...(opts.headers as Record<string, string>), 'x-target-url': url, 'x-proxy-key': process.env.SF_PROXY_KEY as string },
    signal: AbortSignal.timeout(espera),
  };
  // El enlace a veces corta la conexión antes de establecer TLS (ECONNRESET): todavía no se envió
  // nada, así que reintentar es seguro también para POST. Ante un 502/503/504 solo se reintenta en GET.
  let ultimoError: any;
  for (let intento = 1; intento <= intentos; intento++) {
    try {
      const resp = await fetch(proxy, pedido);
      if ([502, 503, 504].includes(resp.status)) {
        const e: any = new Error(`reenviador respondió ${resp.status}`);
        e.sinReintento = !esGet;
        throw e;
      }
      return resp;
    } catch (err: any) {
      ultimoError = err;
      if (err.sinReintento || err.name === 'TimeoutError' || err.name === 'AbortError') break;
      if (intento < intentos) await pausa(300);
    }
  }
  throw ultimoError;
}

export async function fetchSF(url: string, opts: RequestInit = {}): Promise<Response> {
  const proxies = listaProxies();
  if (!proxies.length || !process.env.SF_PROXY_KEY || new URL(url).hostname !== HOST_SF) return fetch(url, opts);

  const esGet = !opts.method || opts.method.toUpperCase() === 'GET';
  const varios = proxies.length > 1;
  let ultimoError: unknown;
  for (const proxy of ordenar(proxies)) {
    try {
      const resp = await intentar(proxy, url, opts, esGet, varios ? ESPERA_MS : ESPERA_UNICO_MS, varios ? 2 : 3);
      caidoHasta.set(proxy, 0);
      return resp;
    } catch (err) {
      ultimoError = err;
      caidoHasta.set(proxy, Date.now() + CAIDO_MS);
    }
  }
  throw ultimoError;
}

export function causaDelError(err: unknown) {
  const causa = (err as any)?.cause;
  return causa ? `${causa.code || ''} ${causa.message || causa}`.trim() : null;
}
