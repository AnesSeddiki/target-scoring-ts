// Fictional business registry. Zero dependencies on purpose: this service only
// needs to demonstrate an external source that can be unavailable.
//
// Failure modes (deterministic, for tests/demos):
//   - REGISTRE_FORCE_FAIL=true            -> every call returns 503
//   - GET /registre/:siren?fail=1         -> 503 for that call
//   - header x-simulate-failure: 1        -> 503 for that call
//   - REGISTRE_RANDOM_FAIL_RATE=0.2       -> ~20% of calls return 503 (off by default)

const http = require('node:http');

// Fictional registry data, keyed by SIREN. Covers the sample CSV targets.
const REGISTRY = {
  '111111111': { effectif: 12, resultat_net: 85000 },
  '222222222': { effectif: 8, resultat_net: 42000 },
  '333333333': { effectif: 45, resultat_net: -20000 },
  '444444444': { effectif: 14, resultat_net: 63000 },
  '555555555': { effectif: 9, resultat_net: -5000 },
};

const PORT = Number(process.env.PORT || 4001);
const forceFail = process.env.REGISTRE_FORCE_FAIL === 'true';
const randomRate = Number(process.env.REGISTRE_RANDOM_FAIL_RATE || 0);

function shouldFail(req, url) {
  if (forceFail) return true;
  if (url.searchParams.get('fail') === '1') return true;
  if (req.headers['x-simulate-failure'] === '1') return true;
  if (randomRate > 0 && Math.random() < randomRate) return true;
  return false;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  res.setHeader('Content-Type', 'application/json');

  if (url.pathname === '/health') {
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  const match = url.pathname.match(/^\/registre\/(\d{9})$/);
  if (!match) {
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Route not found' }));
    return;
  }

  if (shouldFail(req, url)) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: 'Registre temporarily unavailable' }));
    return;
  }

  const siren = match[1];
  const record = REGISTRY[siren];
  if (!record) {
    res.statusCode = 404;
    res.end(JSON.stringify({ error: `Unknown SIREN ${siren}` }));
    return;
  }

  res.end(JSON.stringify({ siren, effectif: record.effectif, resultat_net: record.resultat_net }));
});

server.listen(PORT, () => {
  console.log(`registre mock listening on http://localhost:${PORT} (forceFail=${forceFail})`);
});
