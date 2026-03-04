const https = require('https');

function get(url, extraHeaders) {
  return new Promise(resolve => {
    const req = https.get(url, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0', ...extraHeaders },
      timeout: 7000
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');

  // SOURCE 1: Binance — always works, no rate limits
  try {
    const [sol, btc, eth, bnb] = await Promise.all([
      get('https://api.binance.com/api/v3/ticker/24hr?symbol=SOLUSDT'),
      get('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT'),
      get('https://api.binance.com/api/v3/ticker/24hr?symbol=ETHUSDT'),
      get('https://api.binance.com/api/v3/ticker/24hr?symbol=BNBUSDT'),
    ]);
    if (sol && parseFloat(sol.lastPrice) > 0) {
      return res.json({
        solana:      { usd: parseFloat(sol.lastPrice),  usd_24h_change: parseFloat(sol.priceChangePercent) },
        bitcoin:     { usd: parseFloat(btc.lastPrice),  usd_24h_change: parseFloat(btc.priceChangePercent) },
        ethereum:    { usd: parseFloat(eth.lastPrice),  usd_24h_change: parseFloat(eth.priceChangePercent) },
        binancecoin: { usd: parseFloat(bnb.lastPrice),  usd_24h_change: parseFloat(bnb.priceChangePercent) },
        _source: 'binance'
      });
    }
  } catch(e) {}

  // SOURCE 2: CoinGecko free
  try {
    const d = await get('https://api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum,binancecoin&vs_currencies=usd&include_24hr_change=true');
    if (d && d.solana && d.solana.usd > 0) { d._source = 'coingecko'; return res.json(d); }
  } catch(e) {}

  // SOURCE 3: CoinCap
  try {
    const [sol, btc, eth, bnb] = await Promise.all([
      get('https://api.coincap.io/v2/assets/solana'),
      get('https://api.coincap.io/v2/assets/bitcoin'),
      get('https://api.coincap.io/v2/assets/ethereum'),
      get('https://api.coincap.io/v2/assets/binance-coin'),
    ]);
    const n = r => ({ usd: parseFloat(r?.data?.priceUsd || 0), usd_24h_change: parseFloat(r?.data?.changePercent24Hr || 0) });
    const d = { solana: n(sol), bitcoin: n(btc), ethereum: n(eth), binancecoin: n(bnb), _source: 'coincap' };
    if (d.solana.usd > 0) return res.json(d);
  } catch(e) {}

  // SOURCE 4: Kraken (always up)
  try {
    const [sol, btc, eth] = await Promise.all([
      get('https://api.kraken.com/0/public/Ticker?pair=SOLUSD'),
      get('https://api.kraken.com/0/public/Ticker?pair=XBTUSD'),
      get('https://api.kraken.com/0/public/Ticker?pair=ETHUSD'),
    ]);
    const kPrice = r => r?.result ? parseFloat(Object.values(r.result)[0]?.c?.[0] || 0) : 0;
    const solP = kPrice(sol), btcP = kPrice(btc), ethP = kPrice(eth);
    if (solP > 0) {
      return res.json({
        solana:      { usd: solP,  usd_24h_change: 0 },
        bitcoin:     { usd: btcP,  usd_24h_change: 0 },
        ethereum:    { usd: ethP,  usd_24h_change: 0 },
        binancecoin: { usd: 600,   usd_24h_change: 0 },
        _source: 'kraken'
      });
    }
  } catch(e) {}

  res.status(500).json({ error: 'All sources failed' });
};
