// RugShield token.js — GoPlus Security (primary, free, no auth)
// + RugCheck fallback with browser headers
const https = require('https');
const cache = new Map();

function get(url, headers) {
  return new Promise(resolve => {
    const req = https.get(url, {
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        ...headers
      },
      timeout: 15000
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => {
        try { resolve({ ok: res.statusCode === 200, status: res.statusCode, data: JSON.parse(d) }); }
        catch { resolve({ ok: false, status: res.statusCode, data: null }); }
      });
    });
    req.on('error', () => resolve({ ok: false, status: 0, data: null }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, status: 0, data: null }); });
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const ca = req.query.ca;
  if (!ca || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(ca)) {
    return res.status(400).json({ error: 'Invalid CA' });
  }

  const hit = cache.get(ca);
  if (hit && Date.now() - hit.ts < 90000) {
    return res.json(hit.payload);
  }

  // ── SOURCE 1: GoPlus Security — free, no auth, works from Vercel ──────────
  const gp = await get(`https://api.gopluslabs.io/api/v1/solana/token_security?contract_addresses=${ca}`);
  const gpData = gp.ok && gp.data && gp.data.result && gp.data.result[ca]
    ? gp.data.result[ca]
    : null;

  // ── SOURCE 2: RugCheck — try with browser headers ─────────────────────────
  const rc = await get(`https://api.rugcheck.xyz/v1/tokens/${ca}/report`, {
    'Origin': 'https://rugcheck.xyz',
    'Referer': 'https://rugcheck.xyz/',
    'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'cors',
    'Cache-Control': 'no-cache',
  });
  const rcData = rc.ok && rc.data && rc.data.mint ? rc.data : null;

  console.log(`[token] CA=${ca.slice(0,8)} GoPlus=${gp.status}/${!!gpData} RC=${rc.status}/${!!rcData}`);

  const payload = {
    goplus: gpData,
    rugcheck: rcData,
    hasGoPlus: !!gpData,
    hasRC: !!rcData,
    ca
  };

  if (gpData || rcData) {
    cache.set(ca, { payload, ts: Date.now() });
    res.setHeader('Cache-Control', 's-maxage=90');
  }

  res.json(payload);
};
