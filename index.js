const SYMBOLS = ["BTC-USDT", "ETH-USDT"];
const INTERVAL = "5m";
const STARTING_CASH = 10000;
const TRADE_FRACTION = 0.10;
const STOP_LOSS = 0.025;
const TAKE_PROFIT = 0.05;

const json = (data, status = 200) => new Response(JSON.stringify(data, null, 2), {
  status, headers: { "content-type": "application/json; charset=utf-8" }
});

async function getJson(url) {
  const res = await fetch(url, { headers: { "User-Agent": "CryptoSentinel6/0.1" } });
  if (!res.ok) throw new Error(`Market data HTTP ${res.status}`);
  return res.json();
}

async function getMarket(symbol) {
  const base = "https://openapi.okx.com/api/v5/market";

  const [candleResult, tickerResult] = await Promise.all([
    getJson(`${base}/candles?instId=${symbol}&bar=${INTERVAL}&limit=100`),
    getJson(`${base}/ticker?instId=${symbol}`)
  ]);

  if (candleResult.code !== "0" || !candleResult.data?.length) {
    throw new Error(`OKX candles error: ${candleResult.msg || candleResult.code}`);
  }

  if (tickerResult.code !== "0" || !tickerResult.data?.length) {
    throw new Error(`OKX ticker error: ${tickerResult.msg || tickerResult.code}`);
  }

  const bars = candleResult.data.slice().reverse().map(k => ({
    time: Number(k[0]),
    open: Number(k[1]),
    high: Number(k[2]),
    low: Number(k[3]),
    close: Number(k[4]),
    volume: Number(k[5])
  }));

  const ticker = tickerResult.data[0];
  const last = Number(ticker.last);
  const open24h = Number(ticker.open24h);
  const priceChangePercent =
    open24h > 0 ? ((last / open24h) - 1) * 100 : 0;

  return {
    symbol,
    bars,
    ticker: {
      ...ticker,
      priceChangePercent: String(priceChangePercent)
    }
  };
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let out = values[0];
  for (let i = 1; i < values.length; i++) out = values[i] * k + out * (1 - k);
  return out;
}
function rsi(values, period = 14) {
  if (values.length <= period) return 50;
  let gains = 0, losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    if (diff > 0) gains += diff; else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = (gains / period) / (losses / period);
  return 100 - 100 / (1 + rs);
}

function runAgents(m) {
  const closes = m.bars.map(b => b.close);
  const volumes = m.bars.map(b => b.volume);
  const last = closes.at(-1);
  const prev = closes.at(-2);
  const ema20 = ema(closes.slice(-40), 20);
  const ema50 = ema(closes.slice(-80), 50);
  const rsi14 = rsi(closes);
  const avgVol = volumes.slice(-21, -1).reduce((a,b)=>a+b,0) / 20;
  const volRatio = avgVol ? volumes.at(-1) / avgVol : 1;
  const change24 = Number(m.ticker.priceChangePercent);
  const agents = [
    { name: "行情监控", verdict: "数据正常", detail: `${m.symbol} 最新价 ${last}; 24h ${change24.toFixed(2)}%` },
    { name: "技术分析", verdict: last > ema20 && ema20 > ema50 ? "偏多" : last < ema20 && ema20 < ema50 ? "偏空" : "震荡", detail: `EMA20 ${ema20.toFixed(4)}, EMA50 ${ema50.toFixed(4)}, RSI14 ${rsi14.toFixed(1)}` },
    { name: "新闻情报", verdict: "未接入新闻源", detail: "本版本不伪造新闻结论；新闻因子暂不参与交易决策。" },
    { name: "市场情绪", verdict: change24 > 2 ? "短线偏热" : change24 < -2 ? "短线偏弱" : "中性", detail: `24h涨跌 ${change24.toFixed(2)}%，当前K线量能为近20根均量的 ${volRatio.toFixed(2)} 倍（仅作情绪代理指标）` },
    { name: "风险控制", verdict: rsi14 > 75 ? "禁止追多" : rsi14 < 25 ? "禁止追空" : "风险可评估", detail: "仅做多模拟；单笔使用虚拟现金10%，止损2.5%，止盈5%，不使用杠杆。" }
  ];
  const trend = last > ema20 && ema20 > ema50;
  const momentum = rsi14 >= 48 && rsi14 <= 68;
  const volumeOk = volRatio >= 0.7;
  const signal = trend && momentum && volumeOk ? "BUY" : "HOLD";
  const confidence = Math.max(0, Math.min(100,
    35 + (trend ? 25 : 0) + (momentum ? 20 : 0) + (volumeOk ? 10 : 0) - (rsi14 > 75 ? 20 : 0)
  ));
  agents.push({
    name: "总指挥",
    verdict: signal === "BUY" ? "允许模拟买入" : "观望",
    detail: `规则交叉验证：趋势=${trend ? "通过" : "未通过"}，动量=${momentum ? "通过" : "未通过"}，量能=${volumeOk ? "通过" : "未通过"}；信号置信评分 ${confidence}/100（非概率）。`
  });
  return { symbol: m.symbol, price: last, previousClose: prev, rsi14, ema20, ema50, volumeRatio: volRatio, change24, signal, confidence, agents };
}

async function readState(env) {
  const raw = await env.STATE.get("paper_state");
  if (raw) return JSON.parse(raw);
  return { cash: STARTING_CASH, positions: {}, trades: [], equityHistory: [], createdAt: new Date().toISOString() };
}
async function writeState(env, state) {
  await env.STATE.put("paper_state", JSON.stringify(state));
}
function executePaper(state, report) {
  const { symbol, price, signal } = report;
  const pos = state.positions[symbol];
  if (pos) {
    const pnlPct = (price - pos.entry) / pos.entry;
    if (pnlPct <= -STOP_LOSS || pnlPct >= TAKE_PROFIT) {
      const proceeds = pos.qty * price;
      state.cash += proceeds;
      state.trades.unshift({ time: new Date().toISOString(), symbol, side: "SELL", price, qty: pos.qty, pnl: (price - pos.entry) * pos.qty, reason: pnlPct <= -STOP_LOSS ? "止损" : "止盈" });
      delete state.positions[symbol];
    }
  } else if (signal === "BUY" && state.cash >= 100) {
    const spend = Math.min(state.cash, STARTING_CASH * TRADE_FRACTION);
    const qty = spend / price;
    state.cash -= spend;
    state.positions[symbol] = { entry: price, qty, openedAt: new Date().toISOString() };
    state.trades.unshift({ time: new Date().toISOString(), symbol, side: "BUY", price, qty, pnl: 0, reason: "六智能体规则确认" });
  }
  state.trades = state.trades.slice(0, 100);
  return state;
}
function portfolioSummary(state, reports) {
  let marketValue = 0;
  for (const [symbol, pos] of Object.entries(state.positions)) {
    const r = reports.find(x => x.symbol === symbol);
    if (r) marketValue += pos.qty * r.price;
  }
  return { cash: state.cash, marketValue, equity: state.cash + marketValue, positions: state.positions, recentTrades: state.trades.slice(0, 10) };
}
async function notify(env, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
  });
}
async function scan(env) {
  const market = await Promise.all(SYMBOLS.map(getMarket));
  const reports = market.map(runAgents);
  let state = await readState(env);
  for (const report of reports) state = executePaper(state, report);
  const summary = portfolioSummary(state, reports);
  state.equityHistory.push({ time: new Date().toISOString(), equity: summary.equity });
  state.equityHistory = state.equityHistory.slice(-500);
  await writeState(env, state);
  const alerts = reports.filter(r => r.signal === "BUY");
  const msg = [
    "🛰 Crypto Sentinel 6｜扫描报告",
    ...reports.map(r => `${r.symbol}: ${r.signal === "BUY" ? "🟢模拟买入" : "⚪观望"} | ${r.price} | RSI ${r.rsi14.toFixed(1)} | 24h ${r.change24.toFixed(2)}%`),
    `虚拟账户权益：${summary.equity.toFixed(2)} USDT`,
    `虚拟现金：${summary.cash.toFixed(2)} USDT`,
    "仅为规则型模拟信号，不构成投资建议。"
  ].join("\n");
  if (alerts.length) await notify(env, msg);
  return { scannedAt: new Date().toISOString(), reports, portfolio: summary, notificationSent: Boolean(alerts.length && env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) };
}

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(scan(env).catch(err => console.error("scheduled scan failed", err)));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/health") return json({ ok: true, app: "Crypto Sentinel 6", version: "0.1.0" });
      if (url.pathname === "/scan") return json(await scan(env));
      if (url.pathname === "/status") {
        const state = await readState(env);
        return json({ state, note: "Paper trading only. Not connected to exchange accounts." });
      }
      return json({ app: "Crypto Sentinel 6", endpoints: ["/health", "/scan", "/status"], mode: "paper trading only" });
    } catch (e) {
      return json({ ok: false, error: e.message }, 500);
    }
  }
};
