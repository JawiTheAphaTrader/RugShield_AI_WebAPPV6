const https = require('https');

function get(url) {
  return new Promise(resolve => {
    const req = https.get(url, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0' },
      timeout: 10000
    }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

function bestPairForToken(pairs, addr) {
  if (!pairs || !Array.isArray(pairs)) return null;
  const matches = pairs.filter(p =>
    p.chainId === 'solana' &&
    p.baseToken &&
    p.baseToken.address &&
    p.baseToken.address.toLowerCase() === addr.toLowerCase()
  );
  if (!matches.length) {
    // fallback: any Solana pair from this response
    const any = pairs.filter(p => p.chainId === 'solana');
    return any.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0] || null;
  }
  return matches.sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))[0];
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60');

  // Step 1: get boosted tokens list
  const boosted = await get('https://api.dexscreener.com/token-boosts/top/v1');
  const boostArr = Array.isArray(boosted) ? boosted : [];
  const solBoosts = boostArr.filter(t => t && t.chainId === 'solana').slice(0, 12);

  console.log('boosts total:', boostArr.length, 'solana:', solBoosts.length);

  if (!solBoosts.length) {
    // Fallback: search for popular Solana memecoins
    const search = await get('https://api.dexscreener.com/latest/dex/search?q=solana+meme');
    const fallbackPairs = (search?.pairs || [])
      .filter(p => p.chainId === 'solana' && p.baseToken?.symbol && p.baseToken.symbol !== 'SOL')
      .sort((a, b) => (b.volume?.h24 || 0) - (a.volume?.h24 || 0))
      .slice(0, 12);

    return res.json({
      tokens: fallbackPairs.map(p => ({
        address: p.baseToken.address,
        symbol: p.baseToken.symbol,
        name: p.baseToken.name || p.baseToken.symbol,
        price: parseFloat(p.priceUsd) || 0,
        priceChange24h: p.priceChange?.h24 || 0,
        volume24h: p.volume?.h24 || 0,
        liquidity: p.liquidity?.usd || 0,
        mcap: p.marketCap || 0,
        boostAmount: 0,
        dexUrl: p.url || 'https://dexscreener.com/solana/' + p.baseToken.address
      })),
      source: 'search_fallback'
    });
  }

  // Step 2: fetch each token individually — guarantees correct address→pair mapping
  const tokens = await Promise.all(solBoosts.map(async boost => {
    const addr = boost.tokenAddress;
    if (!addr) return null;

    const pairData = await get('https://api.dexscreener.com/latest/dex/tokens/' + addr);
    const best = bestPairForToken(pairData?.pairs, addr);

    if (!best || !best.baseToken?.symbol || best.baseToken.symbol === 'undefined') {
      // No DEX data — use boost description
      const rawDesc = boost.description || '';
      const sym = rawDesc.replace(/\s+.*/, '').toUpperCase() || addr.slice(0, 6).toUpperCase();
      return {
        address: addr,
        symbol: sym,
        name: rawDesc || sym,
        price: 0,
        priceChange24h: 0,
        volume24h: 0,
        liquidity: 0,
        mcap: 0,
        boostAmount: boost.totalAmount || 0,
        icon: boost.icon || '',
        dexUrl: 'https://dexscreener.com/solana/' + addr
      };
    }

    return {
      address: addr,
      symbol: best.baseToken.symbol,
      name: best.baseToken.name || best.baseToken.symbol,
      price: parseFloat(best.priceUsd) || 0,
      priceChange24h: best.priceChange?.h24 || 0,
      priceChange1h: best.priceChange?.h1 || 0,
      volume24h: best.volume?.h24 || 0,
      liquidity: best.liquidity?.usd || 0,
      mcap: best.marketCap || 0,
      txnsBuys: best.txns?.h24?.buys || 0,
      txnsSells: best.txns?.h24?.sells || 0,
      boostAmount: boost.totalAmount || 0,
      icon: boost.icon || '',
      dexUrl: best.url || 'https://dexscreener.com/solana/' + addr
    };
  }));

  res.json({ tokens: tokens.filter(Boolean), source: 'boosts' });
};
