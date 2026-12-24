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

  // FX & Crypto statistical checks (30 years)
  const FX_TARGETS = {
    FDX: 0.07,
    'ERO/FDU': 0.075,
    'SLP/FDU': 0.085,
    'FDU/TKY': 0.10
  };
  const fxRets = {};
  const fxVol = {};
  let fxVolOk = true;
  const fxVolSummary = [];
  for (const sym of Object.keys(FX_TARGETS)) {
    const closes = market.history(sym, '1d').map((b) => b.close);
    const rets = [];
    for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - 1]));
    fxRets[sym] = rets;
    fxVol[sym] = stdDev(rets) * Math.sqrt(252);
    const target = FX_TARGETS[sym];
    if (!(fxVol[sym] >= target * 0.5 && fxVol[sym] <= target * 1.5)) fxVolOk = false;
    fxVolSummary.push(`${sym}=${(fxVol[sym] * 100).toFixed(2)}%(目标${(target * 100).toFixed(1)}%)`);
  }
  check(`种子 ${seed}: 外汇主要品种年化波动率在目标 ±50% 范围内`, fxVolOk, fxVolSummary.join(', '));

  const hkyCloses = market.history('FDU/HKY', '1d').map((b) => b.close);
  let hkyMin = Infinity, hkyMax = -Infinity;
  for (let i = 0; i < hkyCloses.length; i++) {
    if (hkyCloses[i] < hkyMin) hkyMin = hkyCloses[i];
    if (hkyCloses[i] > hkyMax) hkyMax = hkyCloses[i];
  }
  const hkyPegOk = hkyCloses.length > 0 && hkyMin >= 7.75 - 1e-9 && hkyMax <= 7.85 + 1e-9;
  check(`种子 ${seed}: FDU/HKY 30年日收盘严格在 [7.75, 7.85] 内`, hkyPegOk, `min=${hkyMin.toFixed(4)}, max=${hkyMax.toFixed(4)}`);

  const crxCloses = market.history('CRX', '1d').map((b) => b.close);
  const crxRets = [];
  for (let i = 1; i < crxCloses.length; i++) crxRets.push(Math.log(crxCloses[i] / crxCloses[i - 1]));
  const crxVol = stdDev(crxRets) * Math.sqrt(252);
  const crxVolOk = crxVol >= 0.40 && crxVol <= 1.10;
  check(`种子 ${seed}: CRX 年化波动率在 40%–110% 范围内`, crxVolOk, `CRX=${(crxVol * 100).toFixed(1)}%`);

  const boardOrderOk = crxVol > realizedVol.NQX && realizedVol.NQX > fxVol.FDX;
  check(
    `种子 ${seed}: 波动率层级满足 vol(CRX) > vol(NQX) > vol(FDX)`,
    boardOrderOk,
    `CRX=${(crxVol * 100).toFixed(1)}%, NQX=${(realizedVol.NQX * 100).toFixed(1)}%, FDX=${(fxVol.FDX * 100).toFixed(2)}%`
  );

  const cEroFdx = pearson(fxRets['ERO/FDU'], fxRets.FDX);
  const cEroSpr = pearson(fxRets['ERO/FDU'], dailyRets.SPR);
  check(
    `种子 ${seed}: 外汇相关性 corr(ERO/FDU, FDX) < -0.5 且 |corr(ERO/FDU, SPR)| < 0.5`,
    cEroFdx < -0.5 && Math.abs(cEroSpr) < 0.5,
    `ERO/FDU-FDX=${cEroFdx.toFixed(3)}, ERO/FDU-SPR=${cEroSpr.toFixed(3)}`
  );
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

{
  // 3d. Multi-market account checks: BTX leverage cap (max 20x) & ERO/FDU 0.01% fee
  const rng = new SIM.RNG(404);
  const market = new SIM.Market(rng, { enableNews: false });
  const account = new SIM.Account(100000);
  market.bindAccount(account);
  market.step();

  const btx50 = account.placeOrder(market, {
    symbol: 'BTX',
    side: 'long',
    notional: 20000,
    leverage: 50
  });
  check(
    '账户单元检查: BTX 下 50x 杠杆被拒绝（含“最高杠杆”）',
    !btx50.ok && String(btx50.error || '').includes('最高杠杆'),
    btx50.error
  );

  const btx20 = account.placeOrder(market, {
    symbol: 'BTX',
    side: 'long',
    notional: 20000,
    leverage: 20
  });
  check('账户单元检查: BTX 下 20x 杠杆可正常成交', btx20.ok, btx20.ok ? `fee=${btx20.fee.toFixed(2)}` : btx20.error);

  const fxRes = account.placeOrder(market, {
    symbol: 'ERO/FDU',
    side: 'long',
    notional: 100000,
    leverage: 10
  });
  const fxFeeOk = fxRes.ok && Math.abs(fxRes.fee - 10.0) < 1e-6;
  check(
    '账户单元检查: ERO/FDU 名义 100000 手续费 = 10.00 (0.01%)',
    fxFeeOk,
    fxRes.ok ? `fee=${fxRes.fee.toFixed(4)}` : fxRes.error
  );
}

console.log(`\n总计: ${passCount} PASS, ${failCount} FAIL`);
process.exit(failCount === 0 ? 0 : 1);
