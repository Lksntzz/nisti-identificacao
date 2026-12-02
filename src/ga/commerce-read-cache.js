// Cache curto (5 min) das leituras pesadas do GA (dashboard e comparações), por servidor de borda.
// O cache é zerado a cada alteração bem-sucedida (importação, vínculo, estado), e o botão "Atualizar dados"
// força uma leitura nova (?fresh=1). Somente leitura de dados do próprio GA, já autenticada antes de chegar aqui.
export const READ_CACHE_TTL_SECONDS = 300;
const ORIGIN = 'https://ga-read-cache.invalid';
const GEN_KEY = ORIGIN + '/__generation';

export function isCacheableReadPath(method, pathname, basePath) {
  if (String(method || '').toUpperCase() !== 'GET') return false;
  return pathname === basePath + '/sales-dashboard'
    || pathname.startsWith(basePath + '/sales-dashboard/')
    || pathname.startsWith(basePath + '/sales-compare/');
}

// Telas pesadas que só leem (Visão estratégica, Central de decisões, Evolução ABC). Só GET; o histórico mensal da ABC (POST) fica de fora.
export function isCacheableViewPath(method, pathname, basePath) {
  if (String(method || '').toUpperCase() !== 'GET') return false;
  return pathname === basePath + '/strategic-view'
    || pathname === basePath + '/decision-center'
    || pathname === basePath + '/abc-evolution'
    || pathname === basePath + '/ads-actions';
}

// Só guarda resposta COMPLETA: status OK, sem consulta que falhou e sem parte indisponível. Resposta parcial seria repetida por 5 min.
export function isHealthyViewBody(body) {
  if (!body || typeof body !== 'object') return false;
  if (body.status !== undefined && body.status !== 'OK') return false;
  if (Array.isArray(body.failed) && body.failed.length) return false;
  const m = body.metrics;
  if (m && typeof m === 'object') {
    if (Number(m.failed_count) > 0) return false;
    if (Array.isArray(m.failed) && m.failed.length) return false;
    if (Array.isArray(m.failed_windows) && m.failed_windows.length) return false;
  }
  if (body.parts && typeof body.parts === 'object' && Object.values(body.parts).some(v => v === 'INDISPONIVEL')) return false;
  return true;
}

function defaultCache() {
  try { return typeof caches !== 'undefined' ? caches.default : null; } catch { return null; }
}

async function readGeneration(cache) {
  const hit = await cache.match(new Request(GEN_KEY));
  return hit ? String(await hit.text()) : '0';
}

export async function bumpReadCacheGeneration(cache = defaultCache()) {
  if (!cache) return;
  try {
    await cache.put(new Request(GEN_KEY), new Response(String(Date.now()), {
      headers: { 'cache-control': 'public, max-age=86400' }
    }));
  } catch { /* cache indisponível: as leituras seguem sem cache */ }
}

export async function cachedRead(request, produce, { cache = defaultCache(), ttl = READ_CACHE_TTL_SECONDS, shouldStore = null } = {}) {
  if (!cache) return produce();
  const url = new URL(request.url);
  const fresh = url.searchParams.get('fresh') === '1';
  url.searchParams.delete('fresh');
  try {
    const generation = await readGeneration(cache);
    const key = new Request(ORIGIN + url.pathname + url.search + (url.search ? '&' : '?') + 'g=' + generation);
    if (!fresh) {
      const hit = await cache.match(key);
      if (hit) {
        const body = await hit.text();
        return new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-ga-cache': 'HIT' }
        });
      }
    }
    const response = await produce();
    if (response && response.status === 200) {
      const body = await response.clone().text();
      if (shouldStore) {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch { parsed = null; }
        if (!shouldStore(parsed)) return response;
      }
      await cache.put(key, new Response(body, {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=' + ttl }
      }));
    }
    return response;
  } catch {
    return produce();
  }
}
