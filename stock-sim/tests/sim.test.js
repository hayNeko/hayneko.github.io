'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function loadEngine() {
  globalThis.SIM = {};
  const files = ['js/rng.js', 'js/news.js', 'js/market.js', 'js/account.js'];
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInThisContext(code, { filename: rel });
  }
  return globalThis.SIM;
}

const SIM = loadEngine();

let passCount = 0;
let failCount = 0;

function check(name, condition, detail) {
  if (condition) {
    passCount++;
    console.log(`[PASS] ${name}${detail ? ' — ' + detail : ''}`);
  } else {
    failCount++;
    console.log(`[FAIL] ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return NaN;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 > 0 && dy2 > 0 ? num / Math.sqrt(dx2 * dy2) : 0;
}

function stdDev(arr) {
  const n = arr.length;
  if (n < 2) return 0;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += arr[i];
  mean /= n;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - mean;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / (n - 1));
}

function maxDrawdown(closes) {
  let peak = -Infinity;
  let maxDD = 0;
  for (let i = 0; i < closes.length; i++) {
    if (closes[i] > peak) peak = closes[i];
    if (peak > 0) {
      const dd = (peak - closes[i]) / peak;
      if (dd > maxDD) maxDD = dd;
    }
  }
  return maxDD;
}

console.log('=== 股票大盘模拟交易平台 引擎统计与单元测试 ===\n');

// 0. News template count check
const tplCount = SIM.NewsEngine.getTemplateCount();
check('新闻模板库数量 >= 40', tplCount >= 40, `实际模板数: ${tplCount}`);

// 1. Simulate 3 different seeds for 30 simulated years each
const SEEDS = [20270104, 888888, 133742];
const YEARS = 30;
const DAYS_PER_SEED = YEARS * 252; // 7560 trading days
const TICKS_PER_DAY = SIM.Market.TICKS_PER_DAY;
const INDEX_TARGETS = {
  NQX: 0.24,
  DJW: 0.15,
  SPR: 0.17,
  TKX: 0.20,
  HSX: 0.26
};
const INDEX_SYMS = Object.keys(INDEX_TARGETS);

const t0 = Date.now();
for (const seed of SEEDS) {
  const rng = new SIM.RNG(seed);
  const market = new SIM.Market(rng, { recordIntraday: false, trackTape: false });

  let allFinitePositive = true;
  let severeNewsCount = 0;

  const totalTicks = DAYS_PER_SEED * TICKS_PER_DAY;
  for (let t = 0; t < totalTicks; t++) {
    const res = market.step();
    if (res.events.length > 0) {
      for (let e = 0; e < res.events.length; e++) {
        const ev = res.events[e];
        if (ev.type === 'news' && ev.news && ev.news.severity >= 4) {
          severeNewsCount++;
        }
      }
    }
    // Spot-check all instrument prices at each day close
    if (res.isDayEnd) {
      for (let i = 0; i < market.instruments.length; i++) {
        const p = market._price[i];
        if (!Number.isFinite(p) || p <= 0) {
          allFinitePositive = false;
        }
      }
    }
  }

  check(`种子 ${seed} (30年/${DAYS_PER_SEED}交易日): 所有价格有限且 > 0，无 NaN`, allFinitePositive);

  // Extract daily close & daily log returns for the 5 indices
  const dailyRets = {};
  const realizedVol = {};
  const indexMaxDD = {};

  for (const sym of INDEX_SYMS) {
    const hist = market.history(sym, '1d');
    const closes = hist.map((b) => b.close);
    const rets = [];
    for (let i = 1; i < closes.length; i++) {
      if (!Number.isFinite(closes[i]) || closes[i] <= 0) allFinitePositive = false;
      rets.push(Math.log(closes[i] / closes[i - 1]));
    }
    dailyRets[sym] = rets;
    realizedVol[sym] = stdDev(rets) * Math.sqrt(252);
    indexMaxDD[sym] = maxDrawdown(closes);
  }

  // Realized annualized daily volatility within ±50% of target
  let volWithinRange = true;
  const volSummary = [];
  for (const sym of INDEX_SYMS) {
    const target = INDEX_TARGETS[sym];
    const rv = realizedVol[sym];
    const lo = target * 0.5;
    const hi = target * 1.5;
    if (!(rv >= lo && rv <= hi)) volWithinRange = false;
    volSummary.push(`${sym}=${(rv * 100).toFixed(1)}%(目标${(target * 100).toFixed(0)}%)`);
  }
  check(`种子 ${seed}: 各指数年化波动率在目标 ±50% 范围内`, volWithinRange, volSummary.join(', '));

  // NQX & HSX vol > DJW vol
  const highVolCheck = realizedVol.NQX > realizedVol.DJW && realizedVol.HSX > realizedVol.DJW;
  check(
    `种子 ${seed}: NQX 与 HSX 波动率高于 DJW`,
    highVolCheck,
    `NQX=${(realizedVol.NQX * 100).toFixed(1)}%, HSX=${(realizedVol.HSX * 100).toFixed(1)}%, DJW=${(realizedVol.DJW * 100).toFixed(1)}%`
  );

  // At least one >15% drawdown & severity>=4 news occurred
  const maxDDAll = Math.max(...INDEX_SYMS.map((s) => indexMaxDD[s]));
  const ddDetail = INDEX_SYMS.map((s) => `${s}=${(indexMaxDD[s] * 100).toFixed(1)}%`).join(', ');
  check(`种子 ${seed}: 出现过 >15% 回撤`, maxDDAll > 0.15, ddDetail);
  check(`种子 ${seed}: 出现过严重度 >= 4 的突发新闻`, severeNewsCount > 0, `共 ${severeNewsCount} 条`);

  // Correlations: US-US > 0.6; US-ASIA in [0.2, 0.8]
  const cNqxSpr = pearson(dailyRets.NQX, dailyRets.SPR);
  const cNqxDjw = pearson(dailyRets.NQX, dailyRets.DJW);
  const cDjwSpr = pearson(dailyRets.DJW, dailyRets.SPR);
  const usCorrOk = cNqxSpr > 0.6 && cNqxDjw > 0.6 && cDjwSpr > 0.6;
  check(
    `种子 ${seed}: 美国指数间日收益相关性 > 0.6`,
    usCorrOk,
    `NQX-SPR=${cNqxSpr.toFixed(3)}, NQX-DJW=${cNqxDjw.toFixed(3)}, DJW-SPR=${cDjwSpr.toFixed(3)}`
  );

  const usSyms = ['NQX', 'DJW', 'SPR'];
  const asiaSyms = ['TKX', 'HSX'];
  let crossOk = true;
  const crossPairs = [];
  for (const u of usSyms) {
    for (const a of asiaSyms) {
      const c = pearson(dailyRets[u], dailyRets[a]);
      if (!(c >= 0.2 && c <= 0.8)) crossOk = false;
      crossPairs.push(`${u}-${a}=${c.toFixed(3)}`);
    }
  }
  check(`种子 ${seed}: 美国与亚洲指数相关性在 0.2–0.8 之间`, crossOk, crossPairs.join(', '));
}

console.log(`\n(3种子 × 30年全tick模拟耗时: ${((Date.now() - t0) / 1000).toFixed(2)}s)\n`);

// 2. Determinism check: identical seed => bit-for-bit identical prices, news & history
{
  function runShort(seed) {
    const rng = new SIM.RNG(seed);
    const m = new SIM.Market(rng);
    for (let t = 0; t < TICKS_PER_DAY * 10; t++) {
      m.step();
    }
    return {
      quotes: INDEX_SYMS.map((s) => m.getQuote(s).price),
      newsHeadlines: m.getNews().map((n) => n.headline),
      sprHist: m.history('SPR', '1d').map((b) => b.close)
    };
  }
  const r1 = runShort(999123);
  const r2 = runShort(999123);
  const same = JSON.stringify(r1) === JSON.stringify(r2);
  check('确定性测试: 相同种子产生完全一致的结果', same);
}

// 3. Account unit tests: margin, fees, 100x liquidation on -5% shock, freeze on step, 1x survives -5%
{
  // 3a. Margin & Fee math check
  const rng = new SIM.RNG(101);
  const market = new SIM.Market(rng, { enableNews: false });
  const account = new SIM.Account(100000);
  market.bindAccount(account);
  market.step();

  const qBefore = market.getQuote('SPR');
  const orderNotional = 50000;
  const qty = orderNotional / qBefore.ask;
  const res = account.placeOrder(market, {
    symbol: 'SPR',
    side: 'long',
    qty: qty,
    leverage: 10
  });
  const expectedMargin = orderNotional / 10; // 5000
  const expectedFee = orderNotional * 0.0005; // 25
  const sum = account.getSummary(market);

  const marginFeeOk =
    res.ok &&
    Math.abs(res.position.initialMargin - expectedMargin) < 1e-6 &&
    Math.abs(res.position.maintenanceMargin - expectedMargin * 0.5) < 1e-6 &&
    Math.abs(res.fee - expectedFee) < 1e-6 &&
    Math.abs(account.cash - (100000 - expectedFee)) < 1e-6 &&
    Math.abs(sum.usedMargin - expectedMargin) < 1e-6;
  check(
    '账户单元检查: 初始保证金 / 维持保证金(50%) / 手续费(0.05%) 计算准确',
    marginFeeOk,
    `保证金=${res.position.initialMargin.toFixed(2)}, 维持=${res.position.maintenanceMargin.toFixed(2)}, 手续费=${res.fee.toFixed(2)}`
  );

  // Reject order exceeding available margin
  const tooBig = account.placeOrder(market, {
    symbol: 'SPR',
    side: 'long',
    notional: 5000000,
    leverage: 1
  });
  check('账户单元检查: 超出可用保证金的下单被拒绝', !tooBig.ok, tooBig.error);
}

{
  // 3b. 100x long + -5% shock => liquidation, liquidated===true, further orders rejected, step() frozen
  const rng = new SIM.RNG(202);
  const market = new SIM.Market(rng, { enableNews: false });
  const account = new SIM.Account(100000);
  market.bindAccount(account);
  market.step();

  const q = market.getQuote('NQX');
  // Use ~90% of cash as margin at 100x => notional ~9,000,000 (fee 4,500, margin 90,000 <= 100,000)
  const openRes = account.placeOrder(market, {
    symbol: 'NQX',
    side: 'long',
    notional: 9000000,
    leverage: 100
  });
  check('100x 做多开仓成功', openRes.ok);

  // Inject -5% shock
  market.injectShock('NQX', -0.05);

  const liqTriggered = account.liquidated === true && account.positions.length === 0;
  check(
    '100x 做多后注入 -5% 冲击触发爆仓 (liquidated === true)',
    liqTriggered,
    `最终权益=${account.cash.toFixed(2)}, 穿仓=${account.bankrupt}`
  );

  // Further order rejected
  const afterOrder = account.placeOrder(market, {
    symbol: 'SPR',
    side: 'long',
    notional: 1000,
    leverage: 1
  });
  check('爆仓后再下单被拒绝', !afterOrder.ok, afterOrder.error);

  // Clock and account frozen after step()
  const tickBefore = market.totalTicks;
  const priceBefore = market.getQuote('NQX').price;
  const cashBefore = account.cash;
  const stepRes = market.step();
  const frozenOk =
    stepRes.frozen === true &&
    market.totalTicks === tickBefore &&
    market.getQuote('NQX').price === priceBefore &&
    account.cash === cashBefore;
  check('爆仓后调用 step() 时钟与账户永久冻结', frozenOk);
}

{
  // 3c. 1x unleveraged long + -5% shock => does NOT liquidate
  const rng = new SIM.RNG(303);
  const market = new SIM.Market(rng, { enableNews: false });
  const account = new SIM.Account(100000);
  market.bindAccount(account);
  market.step();

  const openRes = account.placeOrder(market, {
    symbol: 'NQX',
    side: 'long',
    notional: 95000,
    leverage: 1
  });
  market.injectShock('NQX', -0.05);
  const sum = account.getSummary(market);
  const survived = openRes.ok && account.liquidated === false && account.positions.length === 1 && sum.equity > 85000;
  check(
    '1x 无杠杆仓位在 -5% 冲击下不爆仓',
    survived,
    `剩余权益=${sum.equity.toFixed(2)}, 保证金水平=${(sum.marginLevel * 100).toFixed(1)}%`
  );
}

console.log(`\n总计: ${passCount} PASS, ${failCount} FAIL`);
process.exit(failCount === 0 ? 0 : 1);
