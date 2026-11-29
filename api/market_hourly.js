/**
 * Serverless API Route: /api/market_hourly
 * Fetches 1-hour Gold (GC=F) & Silver (SI=F) candles from Yahoo Finance server-to-server.
 * Bypasses browser CORS restrictions completely for Web and PWA clients.
 */

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const range = req.query.range || '1mo';

  try {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json'
    };

    const [goldRes, silverRes] = await Promise.all([
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1h&range=${range}`, { headers })
        .then(r => r.json()),
      fetch(`https://query1.finance.yahoo.com/v8/finance/chart/SI=F?interval=1h&range=${range}`, { headers })
        .then(r => r.json())
    ]);

    const gResult = goldRes?.chart?.result?.[0];
    const sResult = silverRes?.chart?.result?.[0];

    if (!gResult || !sResult) {
      return res.status(200).json([]);
    }

    const gTs = gResult.timestamp || [];
    const gCloses = gResult.indicators?.quote?.[0]?.close || [];
    const sTs = sResult.timestamp || [];
    const sCloses = sResult.indicators?.quote?.[0]?.close || [];

    const sMap = {};
    for (let i = 0; i < sTs.length; i++) {
      if (sCloses[i] != null && sCloses[i] > 0) {
        sMap[sTs[i]] = sCloses[i];
      }
    }

    const points = [];
    for (let i = 0; i < gTs.length; i++) {
      const t = gTs[i];
      const gClose = gCloses[i];
      const sClose = sMap[t];

      if (gClose != null && gClose > 0 && sClose != null && sClose > 0) {
        const ratio = parseFloat((gClose / sClose).toFixed(2));
        const dt = new Date(t * 1000);
        const pad = (n) => String(n).padStart(2, '0');
        const dateStr = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
        const dtStr = `${dateStr} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:00`;

        points.push({
          datetime: dtStr,
          date: dateStr,
          gold_close: parseFloat(gClose.toFixed(2)),
          silver_close: parseFloat(sClose.toFixed(2)),
          ratio: ratio
        });
      }
    }

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(points);
  } catch (err) {
    console.error('Error proxying market data:', err);
    return res.status(500).json({ error: err.message });
  }
}
