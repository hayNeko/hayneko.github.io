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

// 1. Simulate 3 different seeds for 30 simulated years each (7,560 days/seed across 186 instruments via fast-day) + 1-year full minute-by-minute tick stress test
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

  for (let d = 0; d < DAYS_PER_SEED; d++) {
    const res = market.stepDayFast();
    if (res.events && res.events.length > 0) {
      for (let e = 0; e < res.events.length; e++) {
        const ev = res.events[e];
        if (ev.type === 'news' && ev.news && ev.news.severity >= 4) {
          severeNewsCount++;
        }
      }
    }
    for (let i = 0; i < market.instruments.length; i++) {
      const p = market._price[i];
      if (!Number.isFinite(p) || p <= 0) {
        allFinitePositive = false;
      }
    }
  }

  check(`种子 ${seed} (${YEARS}年/${DAYS_PER_SEED}交易日): 所有186品种价格有限且 > 0，无 NaN`, allFinitePositive);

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
  check(`种子 ${seed}: 各指数30年年化波动率严格在目标 ±50% 范围内`, volWithinRange, volSummary.join(', '));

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

// 1b. Minute-by-minute tick-level engine stress test (252 trading days × 1440 ticks = 362,880 ticks across all 186 instruments)
{
  const mTick = new SIM.Market(new SIM.RNG(20270104), { recordIntraday: false, trackTape: false });
  let tickPricesOk = true;
  let tickHkyOk = true;
  let tickNews = 0;
  const hkyIdx = mTick.instrumentMap['FDU/HKY'] ? mTick.instruments.indexOf(mTick.instrumentMap['FDU/HKY']) : -1;
  for (let t = 0; t < 252 * TICKS_PER_DAY; t++) {
    const res = mTick.step();
    if (res.events.length > 0) {
      for (let e = 0; e < res.events.length; e++) {
        if (res.events[e].type === 'news') tickNews++;
      }
    }
    if (res.isDayEnd) {
      for (let i = 0; i < mTick.instruments.length; i++) {
        const p = mTick._price[i];
        if (!Number.isFinite(p) || p <= 0) tickPricesOk = false;
      }
      if (hkyIdx >= 0 && (mTick._price[hkyIdx] < 7.75 - 1e-9 || mTick._price[hkyIdx] > 7.85 + 1e-9)) {
        tickHkyOk = false;
      }
    }
  }
  const nqxC = mTick.history('NQX', '1d').map((b) => b.close);
  const sprC = mTick.history('SPR', '1d').map((b) => b.close);
  const nR = [], sR = [];
  for (let i = 1; i < nqxC.length; i++) {
    nR.push(Math.log(nqxC[i] / nqxC[i - 1]));
    sR.push(Math.log(sprC[i] / sprC[i - 1]));
  }
  const cTick = pearson(nR, sR);
  check(
    '分钟级全tick压测 (186品种 × 1年/362,880 ticks): 零NaN、FDU/HKY严守联汇、美指相关>0.6且新闻正常触发',
    tickPricesOk && tickHkyOk && cTick > 0.6 && tickNews > 20,
    `NQX-SPR=${cTick.toFixed(3)}, 新闻=${tickNews}条`
  );
}

console.log(`\n(3种子×30年统计 + 1年全tick压测耗时: ${((Date.now() - t0) / 1000).toFixed(2)}s)\n`);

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

// 4. Multi-resolution 20-year history pregeneration & K-line aggregation tests
{
  const HIST_DAYS = 5220; // 2007-01-01 ~ 2027-01-04
  const tStart = Date.now();
  const m1 = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -HIST_DAYS });
  m1.pregenerateHistory(HIST_DAYS);
  m1.step();
  const elapsedMs = Date.now() - tStart;

  check('多尺度20年历史生成速度 < 2000ms', elapsedMs < 2000, `耗时 ${elapsedMs}ms`);

  const clk = m1.getClock();
  check('20年预生成后准时在 2027-01-04 开盘', clk.dateStr === '2027-01-04', `${clk.dateStr} ${clk.timeStr}`);

  const allTfs = ['intraday', '1m', '5m', '15m', '60m', '1d', '1w', '1M', '1Y', 'all'];
  let allBarsValid = true;
  const barCounts = [];
  for (const tf of allTfs) {
    const bars = m1.history('NQX', tf);
    barCounts.push(`${tf}=${bars.length}`);
    if (bars.length === 0) allBarsValid = false;
    for (let k = 0; k < bars.length; k++) {
      const b = bars[k];
      if (
        !Number.isFinite(b.open) ||
        !Number.isFinite(b.high) ||
        !Number.isFinite(b.low) ||
        !Number.isFinite(b.close) ||
        b.low <= 0 ||
        b.high + 1e-9 < Math.max(b.open, b.close) ||
        b.low - 1e-9 > Math.min(b.open, b.close) ||
        b.volume < 0
      ) {
        allBarsValid = false;
        break;
      }
    }
  }
  check('全部10种K线周期 OHLCV 合法且非空', allBarsValid, barCounts.join(', '));

  // Verify 1M & 1Y aggregation exactness against 1d
  const dBars = m1.history('NQX', '1d');
  const mBars = m1.history('NQX', '1M');
  const yBars = m1.history('NQX', '1Y');
  const allBars = m1.history('NQX', 'all');

  let ymExact = yBars.length === 21 && yBars[0].label === '2007' && yBars[yBars.length - 1].label === '2027';
  const y2015Days = dBars.filter((b) => b.dateStr.startsWith('2015-'));
  const y2015Bar = yBars.find((b) => b.label === '2015');
  if (!y2015Bar || y2015Days.length === 0) {
    ymExact = false;
  } else {
    const expH = Math.max(...y2015Days.map((b) => b.high));
    const expL = Math.min(...y2015Days.map((b) => b.low));
    const expV = y2015Days.reduce((s, b) => s + b.volume, 0);
    if (
      Math.abs(y2015Bar.open - y2015Days[0].open) > 1e-9 ||
      Math.abs(y2015Bar.close - y2015Days[y2015Days.length - 1].close) > 1e-9 ||
      Math.abs(y2015Bar.high - expH) > 1e-9 ||
      Math.abs(y2015Bar.low - expL) > 1e-9 ||
      Math.abs(y2015Bar.volume - expV) > 1e-6
    ) {
      ymExact = false;
    }
  }
  const m202003Days = dBars.filter((b) => b.dateStr.startsWith('2020-03'));
  const m202003Bar = mBars.find((b) => b.label === '2020-03');
  if (!m202003Bar || m202003Days.length === 0) {
    ymExact = false;
  } else {
    const expH = Math.max(...m202003Days.map((b) => b.high));
    const expL = Math.min(...m202003Days.map((b) => b.low));
    const expV = m202003Days.reduce((s, b) => s + b.volume, 0);
    if (
      Math.abs(m202003Bar.open - m202003Days[0].open) > 1e-9 ||
      Math.abs(m202003Bar.close - m202003Days[m202003Days.length - 1].close) > 1e-9 ||
      Math.abs(m202003Bar.high - expH) > 1e-9 ||
      Math.abs(m202003Bar.low - expL) > 1e-9 ||
      Math.abs(m202003Bar.volume - expV) > 1e-6
    ) {
      ymExact = false;
    }
  }
  const allCoversSpan =
    allBars.length > 0 &&
    allBars[0].label === '2007-01' &&
    allBars[allBars.length - 1].label === '2027-01' &&
    Math.abs(allBars[allBars.length - 1].close - dBars[dBars.length - 1].close) < 1e-9;
  check('月K / 年K / 全部历史 与日K聚合逐项精确一致', ymExact && allCoversSpan, `1M=${mBars.length}, 1Y=${yBars.length} (2007~2027)`);

  // Verify HKY peg & price anchoring & long-term major news markers
  const hkyAll = m1.history('FDU/HKY', '1d');
  let hkyOk = hkyAll.length === HIST_DAYS + 1;
  for (let k = 0; k < hkyAll.length; k++) {
    if (hkyAll[k].low < 7.75 - 1e-9 || hkyAll[k].high > 7.85 + 1e-9) {
      hkyOk = false;
      break;
    }
  }
  const nqxOpen = m1.getQuote('NQX').price;
  const nqxBase = m1.instrumentMap.NQX.basePrice;
  const anchorOk = nqxOpen >= nqxBase * 0.94 && nqxOpen <= nqxBase * 1.06;
  const chartNews1Y = m1.getChartNews('1Y');
  check('20年预生成价格锚定与FDU/HKY联汇区间严格成立', hkyOk && anchorOk && chartNews1Y.length > 20, `NQX开盘=${nqxOpen.toFixed(2)} (基准${nqxBase}), 历史重大事件=${chartNews1Y.length}条`);

  // Determinism of hybrid 20-year pregeneration
  const m2 = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -HIST_DAYS });
  m2.pregenerateHistory(HIST_DAYS);
  m2.step();
  const detOk =
    JSON.stringify(m1.history('NQX', '1Y')) === JSON.stringify(m2.history('NQX', '1Y')) &&
    JSON.stringify(m1.history('NQX', '15m').slice(-30)) === JSON.stringify(m2.history('NQX', '15m').slice(-30)) &&
    JSON.stringify(m1.getChartNews('1Y').map((n) => n.headline)) === JSON.stringify(m2.getChartNews('1Y').map((n) => n.headline));
  check('多尺度20年历史生成确定性: 相同种子完全一致', detOk);
}

// 5. Sub-second (1s/5s/30s) & live fast-day (5d/15d/30d/60d) stepping tests
{
  const m = new SIM.Market(new SIM.RNG(5150));
  const acc = new SIM.Account(100000);
  m.bindAccount(acc);
  m.step(); // tick 1 -> 09:31

  const p0 = m.getQuote('NQX').price;
  for (let s = 0; s < 20; s++) m.stepSubSecond(1); // +20 sim seconds
  const clkSub = m.getClock();
  const pSub = m.getQuote('NQX').price;
  const subOk = clkSub.subSeconds === 20 && clkSub.timeStrFull.endsWith(':20') && Number.isFinite(pSub) && pSub > 0 && pSub !== p0;
  check('秒级模拟 stepSubSecond(): 时钟秒针推进且报价实时微动', subOk, `${clkSub.timeStrFull}, NQX ${p0.toFixed(2)} -> ${pSub.toFixed(2)}`);

  // Cross minute boundary (45s more -> 65s total => tick advances & subSeconds wraps to 5)
  const tickBeforeWrap = m.tickOfDay;
  m.stepSubSecond(45);
  const wrapOk = m.tickOfDay === tickBeforeWrap + 1 && m.getClock().subSeconds === 5;
  check('秒级跨分钟边界无缝切换至规范分钟步进', wrapOk, `tick ${tickBeforeWrap} -> ${m.tickOfDay}, subSec=${m.getClock().subSeconds}`);

  // Fast-day live stepping (5d~60d): open 2x position, run 60 fast days, verify daysSurvived, financing, HKY peg, and daily bars
  const openPos = acc.placeOrder(m, { symbol: 'SPR', side: 'long', notional: 80000, leverage: 2 });
  const dayStart = m.dayIndex;
  const tFast0 = Date.now();
  for (let d = 0; d < 60; d++) {
    const r = m.stepDayFast();
    if (r.frozen) break;
  }
  const fastMs = Date.now() - tFast0;
  const hkyFast = m.history('FDU/HKY', '1d');
  let hkyFastOk = true;
  for (let i = 0; i < hkyFast.length; i++) {
    if (hkyFast[i].low < 7.75 - 1e-9 || hkyFast[i].high > 7.85 + 1e-9) {
      hkyFastOk = false;
      break;
    }
  }
  const fastDayOk =
    openPos.ok &&
    m.dayIndex === dayStart + 60 &&
    acc.daysSurvived >= 60 &&
    acc.totalFinancing > 0 &&
    hkyFastOk &&
    fastMs < 500;
  check(
    '日级快进 stepDayFast() (60交易日): 速度、隔夜融资、联汇与日K完整一致',
    fastDayOk,
    `60日耗时=${fastMs}ms, 存活=${acc.daysSurvived}日, 融资息=${acc.totalFinancing.toFixed(2)}`
  );

  // Regression check: after stepDayFast(), getQuote() must reflect the completed day's real change & changePct (not 0.00!)
  const qFastNqx = m.getQuote('NQX');
  const dHistNqx = m.history('NQX', '1d');
  const lastDay = dHistNqx[dHistNqx.length - 1];
  const prevDay = dHistNqx[dHistNqx.length - 2];
  const expectedChg = lastDay.close - prevDay.close;
  const expectedPct = expectedChg / prevDay.close;
  const fastQuoteOk =
    Math.abs(qFastNqx.prevClose - prevDay.close) < 1e-6 &&
    Math.abs(qFastNqx.change - expectedChg) < 1e-6 &&
    Math.abs(qFastNqx.changePct - expectedPct) < 1e-9 &&
    Math.abs(qFastNqx.change) > 1e-6;
  check(
    '日级快进报价涨跌幅回归检查: stepDayFast() 后 getQuote() 正确显示当日真实涨跌与涨跌幅',
    fastQuoteOk,
    `NQX price=${qFastNqx.price.toFixed(2)}, prevClose=${qFastNqx.prevClose.toFixed(2)}, chg=${qFastNqx.change.toFixed(2)} (${(qFastNqx.changePct * 100).toFixed(2)}%)`
  );
}

// 6. Expanded Global Indices (KR/UK/DE/FR/CN), Expanded FX, Bubble/Crash regimes & Bidirectional Circuit Breakers
{
  // 6a. Direct downward (-7%) and upward (+8%) circuit breaker trigger checks
  const mDn = new SIM.Market(new SIM.RNG(6101), { enableNews: false });
  mDn.step();
  mDn.injectShock('KSX', -0.085);
  const qDn = mDn.getQuote('KSX');
  check(
    '双向熔断检查: 汉城综合指数 KSX 单日跌 -8.5% 触发下跌一级熔断',
    qDn.halted && qDn.cbDir === -1 && qDn.cbLevel === 1,
    `halted=${qDn.halted}, cbDir=${qDn.cbDir}, cbLevel=${qDn.cbLevel}, rem=${qDn.haltTicksRemaining}m`
  );

  const mUp = new SIM.Market(new SIM.RNG(6102), { enableNews: false });
  mUp.step();
  mUp.injectShock('KSX', 0.095);
  const qUp = mUp.getQuote('KSX');
  check(
    '双向熔断检查: 汉城综合指数 KSX 单日涨 +9.5% 触发向上暴涨熔断',
    qUp.halted && qUp.cbDir === 1 && qUp.upCbLevel === 1,
    `halted=${qUp.halted}, cbDir=${qUp.cbDir}, upCbLevel=${qUp.upCbLevel}, rem=${qUp.haltTicksRemaining}m`
  );

  // 6b. 20-year historical multi-market verification of new indices & FX, plus forward 20-year Bubble/Crash & crisis-elevated CB rate
  const mExt = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -5220 });
  mExt.pregenerateHistory(5220);
  mExt.step();

  const NEW_IDX_TARGETS = { KSX: 0.22, FTS: 0.14, DXG: 0.19, PRX: 0.18, SHX: 0.25 };
  const NEW_FX_TARGETS = {
    'FDU/HNW': 0.095,
    'FDU/RMN': 0.052,
    'FDU/SWF': 0.080,
    'AOD/FDU': 0.105,
    'FDU/MPD': 0.075,
    'ERO/TKY': 0.115
  };
  const retMap = {};
  const allNewSyms = [...Object.keys(NEW_IDX_TARGETS), ...Object.keys(NEW_FX_TARGETS), 'TKX', 'FDX'];
  for (const sym of allNewSyms) {
    const cs = mExt.history(sym, '1d').map((b) => b.close);
    const rs = [];
    for (let i = 1; i < cs.length; i++) rs.push(Math.log(cs[i] / cs[i - 1]));
    retMap[sym] = rs;
  }

  let newIdxVolOk = true;
  const idxVolDetails = [];
  for (const [sym, tgt] of Object.entries(NEW_IDX_TARGETS)) {
    const rv = stdDev(retMap[sym]) * Math.sqrt(252);
    if (!(rv >= tgt * 0.5 && rv <= tgt * 1.5)) newIdxVolOk = false;
    idxVolDetails.push(`${sym}=${(rv * 100).toFixed(1)}%`);
  }
  check('新增全球指数 (韩/英/德/法/沪申) 20年波动率合理', newIdxVolOk, idxVolDetails.join(', '));

  let newFxVolOk = true;
  const fxVolDetails = [];
  for (const [sym, tgt] of Object.entries(NEW_FX_TARGETS)) {
    const rv = stdDev(retMap[sym]) * Math.sqrt(252);
    if (!(rv >= tgt * 0.5 && rv <= tgt * 1.5)) newFxVolOk = false;
    fxVolDetails.push(`${sym}=${(rv * 100).toFixed(2)}%`);
  }
  check('新增6组外汇 (韩元/人明币/瑞朗/澳元/加元/欧日) 20年波动率合理', newFxVolOk, fxVolDetails.join(', '));

  const cEu = pearson(retMap.FTS, retMap.DXG);
  const cEu2 = pearson(retMap.DXG, retMap.PRX);
  const cKrJp = pearson(retMap.KSX, retMap.TKX);
  const cSwf = pearson(retMap['FDU/SWF'], retMap.FDX);
  const cAud = pearson(retMap['AOD/FDU'], retMap.FDX);
  const newCorrOk = cEu > 0.65 && cEu2 > 0.65 && cKrJp > 0.35 && cSwf > 0.50 && cAud < -0.50;
  check(
    '新增指数与外汇跨市场相关性符合现实结构',
    newCorrOk,
    `FTS-DXG=${cEu.toFixed(2)}, DXG-PRX=${cEu2.toFixed(2)}, KSX-TKX=${cKrJp.toFixed(2)}, SWF-FDX=${cSwf.toFixed(2)}, AOD-FDX=${cAud.toFixed(2)}`
  );

  // Forward 20-year live fast-day run for 6-state Markov Bubble/Crash regimes & stress-elevated CB rate
  const mFwd20 = new SIM.Market(new SIM.RNG(888888), { recordIntraday: false, trackTape: false });
  const regCounts = [0, 0, 0, 0, 0, 0];
  let cbStress = 0, stressDays = 0, cbCalm = 0, calmDays = 0;
  for (let d = 0; d < 5220; d++) {
    const r = mFwd20.regime;
    regCounts[r]++;
    const prevNqx = mFwd20._price[0];
    mFwd20.stepDayFast();
    if (mFwd20.dayIndex > 1 && prevNqx > 0) {
      const hitCb = (mFwd20._dayLow[0] - prevNqx) / prevNqx <= -0.07 || (mFwd20._dayHigh[0] - prevNqx) / prevNqx >= 0.08;
      if (mFwd20.regime >= 3) {
        stressDays++;
        if (hitCb) cbStress++;
      } else {
        calmDays++;
        if (hitCb) cbCalm++;
      }
    }
  }
  const totalRegDays = regCounts.reduce((s, x) => s + x, 0);
  const bubbleShare = regCounts[4] / totalRegDays;
  const crashShare = regCounts[5] / totalRegDays;
  const bubbleCrashOk = regCounts[4] > 0 && regCounts[5] > 0 && bubbleShare < 0.12 && crashShare < 0.05;
  check(
    '小概率泡沫与股灾机制成立 (前瞻20年间偶发且不占主导)',
    bubbleCrashOk,
    `泡沫=${regCounts[4]}日(${(bubbleShare * 100).toFixed(1)}%), 股灾=${regCounts[5]}日(${(crashShare * 100).toFixed(2)}%)`
  );

  const stressRate = stressDays > 0 ? cbStress / stressDays : 0;
  const calmRate = calmDays > 0 ? cbCalm / calmDays : 0;
  check(
    '危机/泡沫/股灾期熔断触发概率显著高于平稳期',
    stressRate > calmRate * 3 && cbStress > 0,
    `压力期=${(stressRate * 100).toFixed(2)}%/日(${cbStress}/${stressDays}), 平稳期=${(calmRate * 100).toFixed(2)}%/日(${cbCalm}/${calmDays})`
  );

  // 7. Stock daily price limits (uncapped US/HK/EU vs capped CN ±10%/±20%, JP ±20%, KR ±30%) & single-stock extreme moves
  const mLim = new SIM.Market(new SIM.RNG(7007), { enableNews: false });
  mLim.step();
  mLim.injectShock('SLSC', 0.65);  // US uncapped -> should surge +65% cleanly!
  mLim.injectShock('HKNT', -0.48); // HK uncapped -> should drop -48% cleanly!
  mLim.injectShock('MTAI', 0.45);  // CN mainboard ±10% -> must clamp strictly to +10% (limitState === 'up')!
  mLim.injectShock('CATB', -0.45); // CN ChiNext ±20% -> must clamp strictly to -20% (limitState === 'down')!
  mLim.injectShock('SKMT', 0.45);  // JP ±20% -> clamp strictly to +20%!
  mLim.injectShock('SMEL', -0.50); // KR ±30% -> clamp strictly to -30%!

  const qSlsc = mLim.getQuote('SLSC');
  const qHknt = mLim.getQuote('HKNT');
  const qMtai = mLim.getQuote('MTAI');
  const qCatb = mLim.getQuote('CATB');
  const qSkmt = mLim.getQuote('SKMT');
  const qSmel = mLim.getQuote('SMEL');

  const uncappedOk = qSlsc.dailyLimit === null && qSlsc.changePct > 0.55 && qHknt.dailyLimit === null && qHknt.changePct < -0.42;
  const cappedOk =
    qMtai.limitState === 'up' && Math.abs(qMtai.changePct - 0.10) < 1e-4 &&
    qCatb.limitState === 'down' && Math.abs(qCatb.changePct + 0.20) < 1e-4 &&
    qSkmt.limitState === 'up' && Math.abs(qSkmt.changePct - 0.20) < 1e-4 &&
    qSmel.limitState === 'down' && Math.abs(qSmel.changePct + 0.30) < 1e-4;
  check(
    '个股涨跌幅制度: 美/港股无涨跌幅限制可单日暴涨暴跌，沪申/日/韩股严格触发涨跌停板',
    uncappedOk && cappedOk,
    `SLSC=${(qSlsc.changePct * 100).toFixed(1)}%, HKNT=${(qHknt.changePct * 100).toFixed(1)}%, MTAI=${(qMtai.changePct * 100).toFixed(1)}%(${qMtai.limitState}), CATB=${(qCatb.changePct * 100).toFixed(1)}%(${qCatb.limitState}), SMEL=${(qSmel.changePct * 100).toFixed(1)}%(${qSmel.limitState})`
  );

  // Check over 30-year forward fast-day simulation: at least one secular regional bubble/lost-decade cycle & >25% single-day uncapped stock move occur, while MTAI stays within ±10% every single day!
  const m30 = new SIM.Market(new SIM.RNG(888888), { recordIntraday: false, trackTape: false });
  let secularEvents = 0;
  const origSecEmit = m30.newsEngine.emitSecularCycleNews.bind(m30.newsEngine);
  m30.newsEngine.emitSecularCycleNews = function (meta, phase, det, clk, rec) {
    secularEvents++;
    return origSecEmit(meta, phase, det, clk, rec);
  };
  for (let d = 0; d < 7825; d++) m30.stepDayFast();

  let maxUncappedMove = 0;
  for (const sym of ['SLSC', 'NRAI', 'PXEV', 'NVDX', 'HKNT', 'LVMX']) {
    const d = m30.history(sym, '1d');
    for (let k = 1; k < d.length; k++) {
      const pct = Math.abs((d[k].close - d[k - 1].close) / d[k - 1].close);
      if (pct > maxUncappedMove) maxUncappedMove = pct;
    }
  }
  const mtaiHist = m30.history('MTAI', '1d');
  let mtaiMaxPct = 0;
  for (let k = 1; k < mtaiHist.length; k++) {
    const pct = Math.abs((mtaiHist[k].close - mtaiHist[k - 1].close) / mtaiHist[k - 1].close);
    if (pct > mtaiMaxPct) mtaiMaxPct = pct;
  }
  check(
    '30年前瞻结构周期与个股极端催化验证: 出现跨年泡沫/崩盘周期、无限制个股单日剧烈飙升/急挫且A股严格受±10%约束',
    secularEvents > 0 && maxUncappedMove > 0.25 && mtaiMaxPct <= 0.1005,
    `结构周期事件=${secularEvents}次, 无限制个股最大单日波幅=${(maxUncappedMove * 100).toFixed(1)}%, MTAI最大单日波幅=${(mtaiMaxPct * 100).toFixed(2)}%`
  );
}

// 8. Trading hours verification: Equity (indices & stocks) 09:30–16:30 vs FX & Crypto 24/7
{
  const m = new SIM.Market(new SIM.RNG(8080), { enableNews: false });
  const acc = new SIM.Account(100000);
  m.bindAccount(acc);

  // Initial state at 09:30 -> open
  const clkStart = m.getClock();
  check(
    '交易时段检查: 默认开盘时钟位于 09:30 且股市处于开盘状态',
    clkStart.timeStr === '09:30' && clkStart.equityOpen === true && m.isEquityOpen() === true,
    `${clkStart.dateStr} ${clkStart.timeStr}, equityOpen=${clkStart.equityOpen}`
  );

  // Step 1 tick (09:30 -> 09:31), open an equity position (NQX) & a stock position (SLSC)
  m.step();
  const eqOpenRes = acc.placeOrder(m, { symbol: 'NQX', side: 'long', notional: 20000, leverage: 5 });
  const stkOpenRes = acc.placeOrder(m, { symbol: 'SLSC', side: 'long', notional: 10000, leverage: 2 });
  check('股市开盘时段 (09:31): 指数与个股可正常开仓', eqOpenRes.ok && stkOpenRes.ok);

  // Step until 16:29 (tick 989) -> still open
  while (m.tickOfDay < SIM.Market.EQUITY_CLOSE_TICK - 1) m.step();
  const clk1629 = m.getClock();
  const openAt1629 = clk1629.timeStr === '16:29' && m.isEquityOpen() === true && m.getQuote('NQX').marketOpen === true;
  check('交易时段边界: 16:29 股市仍处于开盘状态', openAt1629, `${clk1629.timeStr}, open=${m.isEquityOpen()}`);

  // Step 1 tick (16:29 -> 16:30) -> equity closes!
  const closeStep = m.step();
  const clk1630 = m.getClock();
  const closedAt1630 =
    closeStep.isEquityClose === true &&
    clk1630.timeStr === '16:30' &&
    m.isEquityOpen() === false &&
    m.getQuote('NQX').marketClosed === true &&
    m.getQuote('SLSC').marketClosed === true &&
    m.getQuote('ERO/FDU').marketOpen === true &&
    m.getQuote('BTX').marketOpen === true;
  check(
    '交易时段边界: 16:30 股市闭市，同时外汇与加密货币保持开放',
    closedAt1630,
    `${clk1630.timeStr}, NQX.closed=${m.getQuote('NQX').marketClosed}, FX.open=${m.getQuote('ERO/FDU').marketOpen}, BTX.open=${m.getQuote('BTX').marketOpen}`
  );

  // During stock closed hours (16:30): equity market/limit orders & manual close MUST fail; FX & Crypto MUST succeed!
  const rejIdxMkt = acc.placeOrder(m, { symbol: 'NQX', side: 'long', notional: 10000, leverage: 2 });
  const rejStkLim = acc.placeOrder(m, { symbol: 'SLSC', side: 'short', orderType: 'limit', limitPrice: 400, notional: 5000, leverage: 2 });
  const prevEq = acc.previewOrder(m, { symbol: 'NQX', side: 'long', notional: 10000, leverage: 2 });
  const rejEqClose = acc.closePosition(m, eqOpenRes.position.id);
  const eqLockedOk =
    !rejIdxMkt.ok &&
    String(rejIdxMkt.error || '').includes('闭市') &&
    !rejStkLim.ok &&
    prevEq.valid === false &&
    !rejEqClose.ok &&
    String(rejEqClose.error || '').includes('闭市');
  check(
    '闭市锁定检查: 股市闭市时指数/个股市价单、限价单、预览与手动平仓均被阻止',
    eqLockedOk,
    `下单拒因=${rejIdxMkt.error}, 平仓拒因=${rejEqClose.error}`
  );

  // FX & Crypto trading during stock closed hours
  const fxOpenClosed = acc.placeOrder(m, { symbol: 'ERO/FDU', side: 'long', notional: 30000, leverage: 10 });
  const cryptoOpenClosed = acc.placeOrder(m, { symbol: 'BTX', side: 'short', notional: 20000, leverage: 5 });
  check(
    '闭市时段全天候品种: 股市闭市时外汇(ERO/FDU)与加密货币(BTX)可照常开仓',
    fxOpenClosed.ok && cryptoOpenClosed.ok
  );

  // Step 60 minutes (16:30 -> 17:30) + sub-second stepping: equity prices stay frozen while FX & Crypto keep moving!
  const nqxAtClose = m.getQuote('NQX').price;
  const slscAtClose = m.getQuote('SLSC').price;
  const fxAtClose = m.getQuote('ERO/FDU').price;
  const btxAtClose = m.getQuote('BTX').price;
  for (let k = 0; k < 60; k++) m.step();
  m.stepSubSecond(15);
  const nqxAfter = m.getQuote('NQX').price;
  const slscAfter = m.getQuote('SLSC').price;
  const fxAfter = m.getQuote('ERO/FDU').price;
  const btxAfter = m.getQuote('BTX').price;
  check(
    '闭市行情验证: 16:30–17:30 期间股指与个股价格冻结，外汇与加密货币继续实时波动',
    nqxAfter === nqxAtClose && slscAfter === slscAtClose && fxAfter !== fxAtClose && btxAfter !== btxAtClose,
    `NQX:${nqxAtClose.toFixed(2)}->${nqxAfter.toFixed(2)}, BTX:${btxAtClose.toFixed(2)}->${btxAfter.toFixed(2)}, FX:${fxAtClose.toFixed(5)}->${fxAfter.toFixed(5)}`
  );

  // closeAllPositions during stock closed hours closes FX & Crypto but leaves Equity positions intact
  const closeAllRes = acc.closeAllPositions(m, '闭市一键平仓');
  const closeAllOk = closeAllRes.ok && closeAllRes.closedCount === 2 && acc.positions.length === 2;
  check(
    '闭市一键平仓: 正常平掉外汇与加密货币持仓，自动跳过闭市的股市持仓',
    closeAllOk,
    `已平=${closeAllRes.closedCount}笔, 剩余股市持仓=${acc.positions.length}笔`
  );

  // Advance across midnight (23:59 -> 00:00 next day) to 09:29 -> still closed; then 1 step -> 09:30 reopens!
  const dayBefore = m.dayIndex;
  while (m.dayIndex === dayBefore) m.step();
  const clk0000 = m.getClock();
  const closedAt0000 = clk0000.timeStr === '00:00' && !m.isEquityOpen() && !acc.placeOrder(m, { symbol: 'SPR', side: 'long', notional: 5000, leverage: 1 }).ok;
  while (m.tickOfDay < SIM.Market.EQUITY_OPEN_TICK - 1) m.step();
  const closedAt0929 = m.getClock().timeStr === '09:29' && !m.isEquityOpen();
  const reopenStep = m.step();
  const clk0930 = m.getClock();
  const reopenCloseRes = acc.closePosition(m, eqOpenRes.position.id);
  check(
    '跨日开盘验证: 00:00 与 09:29 仍闭市，次日 09:30 准时重新开盘并恢复股市交易与平仓',
    closedAt0000 && closedAt0929 && reopenStep.isEquityOpen === true && clk0930.timeStr === '09:30' && m.isEquityOpen() === true && reopenCloseRes.ok,
    `次日=${clk0930.dateStr} ${clk0930.timeStr}, 平仓=${reopenCloseRes.ok}`
  );
}

// 9. 186-Instrument Data Integrity, Real Waypoints (116) & Fictional Schema Validation (70)
{
  const mMeta = new SIM.Market(new SIM.RNG(20270104));
  const insts = mMeta.instruments;
  const byType = { index: 0, stock: 0, fx: 0, crypto: 0 };
  const symSet = new Set();
  const dupSyms = [];
  const realInsts = [];
  const ficInsts = [];
  const idxBySym = Object.create(null);
  for (const ins of insts) {
    if (symSet.has(ins.symbol)) dupSyms.push(ins.symbol);
    symSet.add(ins.symbol);
    if (byType[ins.type] !== undefined) byType[ins.type]++;
    if (ins.type === 'index') idxBySym[ins.symbol] = ins;
    if (ins.isFictional) ficInsts.push(ins);
    else realInsts.push(ins);
  }
  check(
    '品种数量完整性: 186个品种 (11指数 + 149个股 + 16外汇 + 10加密; 116现实 + 70纯虚构) 且无重码',
    insts.length === 186 &&
      byType.index === 11 &&
      byType.stock === 149 &&
      byType.fx === 16 &&
      byType.crypto === 10 &&
      realInsts.length === 116 &&
      ficInsts.length === 70 &&
      dupSyms.length === 0,
    `总计=${insts.length}, 指数=${byType.index}, 个股=${byType.stock}, 外汇=${byType.fx}, 加密=${byType.crypto}, 虚构=${ficInsts.length}`
  );

  const ORIG_27 = [
    'SLSC', 'QCLD', 'NRAI', 'PXEV', 'NCST', 'ATLN', 'VGBK', 'HMED', 'OMRT', 'ARDF',
    'SKMT', 'FJRB', 'KYEL', 'HKNT', 'LION', 'DRGN', 'SMEL', 'HKYN', 'HYDM', 'MTAI', 'CATB',
    'BPOG', 'AZPH', 'VWMG', 'SMNS', 'LVMX', 'AIRB'
  ];
  const missingOrig = ORIG_27.filter((s) => !symSet.has(s));
  check('历史兼容检查: 全部27只原有股票代码完整保留', missingOrig.length === 0, missingOrig.length ? `缺失: ${missingOrig.join(',')}` : '27/27');

  const expectedFicPerIdx = { NQX: 5, DJW: 4, SPR: 4, TKX: 5, HSX: 5, KSX: 4, FTS: 4, DXG: 4, PRX: 5, SHX: 5, VNX: 14 };
  const actualFicPerIdx = {};
  for (const ins of ficInsts) {
    if (ins.type === 'stock') {
      actualFicPerIdx[ins.parentIndex] = (actualFicPerIdx[ins.parentIndex] || 0) + 1;
    }
  }
  const ficCountMismatches = [];
  for (const [idxSym, expCnt] of Object.entries(expectedFicPerIdx)) {
    if ((actualFicPerIdx[idxSym] || 0) !== expCnt) {
      ficCountMismatches.push(`${idxSym}:${actualFicPerIdx[idxSym] || 0}!=${expCnt}`);
    }
  }
  check(
    '虚构个股分布检查: 10大既有指数各含4–5只纯虚构股(共45只) + VNX幻界综合指数含14只虚构股(共59只)',
    ficCountMismatches.length === 0 && !!idxBySym.VNX && idxBySym.VNX.isFictional === true,
    ficCountMismatches.length === 0 ? JSON.stringify(actualFicPerIdx) : ficCountMismatches.join(', ')
  );

  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const schemaErrors = [];
  let hkyWpOk = true;
  for (const ins of realInsts) {
    if (!ins.listedDate || !dateRe.test(ins.listedDate)) {
      schemaErrors.push(`${ins.symbol}:bad listedDate`);
      continue;
    }
    if (!ins.realCounterpart) schemaErrors.push(`${ins.symbol}:missing realCounterpart`);
    const wps = ins.waypoints;
    if (!Array.isArray(wps) || wps.length < 2) {
      schemaErrors.push(`${ins.symbol}:short waypoints`);
      continue;
    }
    if (wps[0][0] !== ins.listedDate) schemaErrors.push(`${ins.symbol}:wp[0]!=listedDate`);
    const last = wps[wps.length - 1];
    if (last[0] !== '2026-12-31' || Math.abs(last[1] - ins.basePrice) > 1e-9) {
      schemaErrors.push(`${ins.symbol}:last wp mismatch`);
    }
    let prev = '';
    for (let i = 0; i < wps.length; i++) {
      const d = wps[i][0];
      const p = wps[i][1];
      if (!dateRe.test(d) || (prev && d <= prev) || !Number.isFinite(p) || p <= 0) {
        schemaErrors.push(`${ins.symbol}:bad wp[${i}]`);
        break;
      }
      if (ins.symbol === 'FDU/HKY' && (p < 7.75 || p > 7.85)) hkyWpOk = false;
      prev = d;
    }
  }
  check(
    '现实历史路标数据校验: 116个现实品种均含合法 listedDate、严格递增 waypoints(起点=listedDate, 终点=2026-12-31=basePrice) 且价格>0',
    schemaErrors.length === 0 && hkyWpOk,
    schemaErrors.length === 0 ? `全部116现实品种通过, FDU/HKY联汇路标合规=${hkyWpOk}` : schemaErrors.slice(0, 5).join('; ')
  );

  const ficSchemaErrs = [];
  for (const ins of ficInsts) {
    if (ins.isFictional !== true) ficSchemaErrs.push(`${ins.symbol}:isFictional!=true`);
    if (ins.waypoints !== null && ins.waypoints !== undefined) ficSchemaErrs.push(`${ins.symbol}:waypoints!=null`);
    if (!ins.listedDate || !dateRe.test(ins.listedDate)) {
      ficSchemaErrs.push(`${ins.symbol}:bad listedDate`);
    } else {
      const dow = new Date(ins.listedDate + 'T00:00:00Z').getUTCDay();
      if (dow === 0 || dow === 6) ficSchemaErrs.push(`${ins.symbol}:weekend listedDate`);
    }
    if (ins.type === 'stock' && idxBySym[ins.parentIndex] && ins.listedDate < idxBySym[ins.parentIndex].listedDate) {
      ficSchemaErrs.push(`${ins.symbol}:listed<parent`);
    }
    if (mMeta.getQuote(ins.symbol).isFictional !== true) ficSchemaErrs.push(`${ins.symbol}:quote.isFictional!=true`);
  }
  check(
    '纯虚构品种元数据校验: 全部70个虚构品种均满足 isFictional=true、waypoints=null、工作日 listedDate >= 所属指数基准日',
    ficSchemaErrs.length === 0,
    ficSchemaErrs.length === 0 ? '70/70 全部通过' : ficSchemaErrs.slice(0, 5).join('; ')
  );
}

// 10. Full-History Pregeneration (186 instruments), Per-Asset Inception, Trajectory Fidelity & Procedural Fictional History
{
  const fullDays = SIM.Market.FULL_HISTORY_DAYS;
  const tFull0 = Date.now();
  const mFull = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -fullDays });
  mFull.pregenerateHistory(fullDays);
  mFull.step();
  const fullMs = Date.now() - tFull0;

  const mFull2 = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -fullDays });
  mFull2.pregenerateHistory(fullDays);
  mFull2.step();

  const mFullSeedB = new SIM.Market(new SIM.RNG(98765432), { startDayOffset: -fullDays });
  mFullSeedB.pregenerateHistory(fullDays);
  mFullSeedB.step();

  check(
    '全历史预生成性能与起点 (186品种): FULL_HISTORY_DAYS 生成耗时 < 1200ms 且准时在 2027-01-04 开盘',
    fullMs < 1200 && SIM.Market.EARLIEST_DATE === '1896-05-26' && mFull.getClock().dateStr === '2027-01-04',
    `耗时=${fullMs}ms, 跨度=${fullDays}交易日 (${SIM.Market.EARLIEST_DATE}~2027-01-04)`
  );

  let fullDetOk = true;
  for (const sym of ['DJW', 'NQX', 'TKX', 'NVDX', 'APPL', 'CATB', 'BTX', 'FDU/HKY', 'VNX', 'ORBT', 'VORT', 'KAZE', 'FDU/ATL', 'QNTX', 'NEKO']) {
    const h1 = mFull.history(sym, '1d');
    const h2 = mFull2.history(sym, '1d');
    if (h1.length !== h2.length) {
      fullDetOk = false;
      break;
    }
    if (h1[0].close !== h2[0].close || h1[h1.length - 1].close !== h2[h2.length - 1].close || h1[Math.floor(h1.length / 2)].close !== h2[Math.floor(h2.length / 2)].close) {
      fullDetOk = false;
      break;
    }
  }
  check('全历史预生成确定性: 相同种子在 1896–2027 跨度上现实与虚构品种均完全一致', fullDetOk);

  // Seed diversity for purely fictional assets across two different seeds
  const keyFicSyms = ['VNX', 'ORBT', 'VORT', 'KAZE', 'FDU/ATL', 'QNTX', 'NEKO'];
  let ficDivOk = true;
  const ficDivDetails = [];
  for (const sym of keyFicSyms) {
    const hA = mFull.history(sym, '1d');
    const hB = mFullSeedB.history(sym, '1d');
    const pA = hA[hA.length - 1].close;
    const pB = hB[hB.length - 1].close;
    const rel = Math.abs(pA - pB) / Math.max(pA, pB);
    if (rel < 0.01) ficDivOk = false;
    ficDivDetails.push(`${sym}:${pA.toFixed(2)}/${pB.toFixed(2)}`);
  }
  check(
    '纯虚构品种种子多样性: 不同随机种子生成截然不同的历史价格路径 (程序化生成而非静态路标)',
    ficDivOk,
    ficDivDetails.join(', ')
  );

  // Per-asset inception, OHLC validity, fictional dailyLimit & realistic range across ALL 186 instruments
  let preIpoViolations = 0;
  let ohlcBad = 0;
  let hkyFullPegOk = true;
  let ficLimitErrs = 0;
  let ficRangeErrs = 0;
  for (const ins of mFull.instruments) {
    const bars = mFull.history(ins.symbol, '1d');
    if (bars.length === 0 || bars[0].dateStr < ins.listedDate) preIpoViolations++;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      if (!Number.isFinite(b.open) || !Number.isFinite(b.high) || !Number.isFinite(b.low) || !Number.isFinite(b.close) || b.low <= 0 || b.high < b.low) {
        ohlcBad++;
        break;
      }
      if (ins.isFictional && ins.dailyLimit > 0 && i > 0) {
        const prevC = bars[i - 1].close;
        if ((b.high - prevC) / prevC > ins.dailyLimit + 0.002 || (b.low - prevC) / prevC < -ins.dailyLimit - 0.002) {
          ficLimitErrs++;
          break;
        }
      }
      if (ins.symbol === 'FDU/HKY' && (b.low < 7.75 - 1e-9 || b.high > 7.85 + 1e-9)) {
        hkyFullPegOk = false;
      }
    }
    if (ins.isFictional && bars.length > 0) {
      const lastC = bars[bars.length - 1].close;
      const ratio = lastC / ins.basePrice;
      if (!Number.isFinite(lastC) || lastC <= 0 || ratio < 0.005 || ratio > 200) ficRangeErrs++;
    }
  }
  const keyInceptions = {
    DJW: '1896-05-26',
    TKX: '1949-05-16',
    SPR: '1957-03-04',
    NQX: '1971-02-08',
    VNX: '1995-01-03',
    NVDX: '1999-01-22',
    APPL: '1980-12-12',
    PXEV: '2010-06-29',
    CATB: '2018-06-11',
    BTX: '2010-07-19',
    SOLX: '2020-04-10',
    STRC: '2024-03-18'
  };
  let keyIpoOk = true;
  const ipoDetails = [];
  for (const [sym, expDate] of Object.entries(keyInceptions)) {
    const firstDate = mFull.history(sym, '1d')[0].dateStr;
    if (firstDate !== expDate) keyIpoOk = false;
    ipoDetails.push(`${sym}=${firstDate}`);
  }
  check(
    '全186品种上市日隔离、涨跌停板与价格边界检查: 0幽灵K线、虚构日/韩/A股严格遵守涨跌停、无极端溢出',
    preIpoViolations === 0 && ohlcBad === 0 && keyIpoOk && hkyFullPegOk && ficLimitErrs === 0 && ficRangeErrs === 0,
    ipoDetails.slice(0, 6).join(', ') + ` (虚构涨跌停违例=${ficLimitErrs}, 极端价=${ficRangeErrs})`
  );

  // Historical trajectory fidelity across iconic real-world milestones
  function yearRange(sym, yearStr) {
    const bars = mFull.history(sym, '1d').filter((b) => b.dateStr.startsWith(yearStr + '-'));
    let min = Infinity, max = -Infinity;
    for (const b of bars) {
      if (b.low < min) min = b.low;
      if (b.high > max) max = b.high;
    }
    return { first: bars[0] ? bars[0].close : NaN, last: bars.length ? bars[bars.length - 1].close : NaN, min, max };
  }
  const nvdx1999 = mFull.history('NVDX', '1d')[0].close;
  const nvdx2002 = yearRange('NVDX', '2002');
  const nvdx2021 = yearRange('NVDX', '2021');
  const nvdx2022 = yearRange('NVDX', '2022');
  const nvdx2024 = yearRange('NVDX', '2024');
  const nvdx2026 = yearRange('NVDX', '2026').last;
  const nvdxOk =
    nvdx1999 > 0.025 && nvdx1999 < 0.065 &&
    nvdx2002.min < 0.12 &&
    nvdx2021.max > 26 && nvdx2021.max < 42 &&
    nvdx2022.min > 8 && nvdx2022.min < 15 &&
    nvdx2024.max > 130 &&
    nvdx2026 > 175 && nvdx2026 < 215;
  check(
    '历史走势保真度 (NVDX 英伟智算 1999–2026): 精准还原4500倍成长与各轮牛熊高低点',
    nvdxOk,
    `1999=$${nvdx1999.toFixed(3)}, 2002低=$${nvdx2002.min.toFixed(3)}, 2021高=$${nvdx2021.max.toFixed(1)}, 2022低=$${nvdx2022.min.toFixed(1)}, 2024高=$${nvdx2024.max.toFixed(1)}, 2026收=$${nvdx2026.toFixed(1)}`
  );

  const djw1929 = yearRange('DJW', '1929');
  const djw1932 = yearRange('DJW', '1932');
  const djw2009 = yearRange('DJW', '2009');
  const djw2026 = yearRange('DJW', '2026').last;
  const djwOk = djw1929.max > 330 && djw1929.max < 460 && djw1932.min > 30 && djw1932.min < 55 && djw2009.min > 5500 && djw2009.min < 7600 && djw2026 > 45000 && djw2026 < 52000;
  check(
    '历史走势保真度 (DJW 大西洋工业30 1896–2026): 1929见顶/1932大萧条/2009底部/2026新高吻合',
    djwOk,
    `1929高=${djw1929.max.toFixed(0)}, 1932低=${djw1932.min.toFixed(1)}, 2009低=${djw2009.min.toFixed(0)}, 2026收=${djw2026.toFixed(0)}`
  );

  const tkx1989 = yearRange('TKX', '1989');
  const tkx2024 = yearRange('TKX', '2024');
  const nqx2000 = yearRange('NQX', '2000');
  const nqx2002 = yearRange('NQX', '2002');
  const shx2007 = yearRange('SHX', '2007');
  const shx2015 = yearRange('SHX', '2015');
  const btx2010 = mFull.history('BTX', '1d')[0].close;
  const btx2017 = yearRange('BTX', '2017');
  const btx2021 = yearRange('BTX', '2021');
  const btx2025 = yearRange('BTX', '2025');
  const macroFidelityOk =
    tkx1989.max > 34000 && tkx1989.max < 44000 && tkx2024.max > 39000 &&
    nqx2000.max > 4400 && nqx2000.max < 5900 && nqx2002.min > 850 && nqx2002.min < 1350 &&
    shx2007.max > 5200 && shx2007.max < 6800 && shx2015.max > 4700 && shx2015.max < 6400 &&
    btx2010 > 0.04 && btx2010 < 0.14 && btx2017.max > 15000 && btx2021.max > 58000 && btx2025.max > 110000;
  check(
    '历史走势保真度 (TKX 1989/2024, NQX 2000/2002, SHX 2007/2015, BTX 2010/2017/2021/2025)',
    macroFidelityOk,
    `TKX89=${tkx1989.max.toFixed(0)}/24=${tkx2024.max.toFixed(0)}, NQX00=${nqx2000.max.toFixed(0)}/02=${nqx2002.min.toFixed(0)}, SHX07=${shx2007.max.toFixed(0)}/15=${shx2015.max.toFixed(0)}, BTX10=$${btx2010.toFixed(3)}/25=$${btx2025.max.toFixed(0)}`
  );

  // Live trading & VNX/VIRTUAL news check after full-history pregeneration
  const liveAcc = new SIM.Account(100000);
  mFull.bindAccount(liveAcc);
  const oNvdx = liveAcc.placeOrder(mFull, { symbol: 'NVDX', side: 'long', notional: 25000, leverage: 5 });
  const oVnx = liveAcc.placeOrder(mFull, { symbol: 'VNX', side: 'long', notional: 25000, leverage: 5 });
  const oOrbt = liveAcc.placeOrder(mFull, { symbol: 'ORBT', side: 'long', notional: 15000, leverage: 2 });
  const oAtl = liveAcc.placeOrder(mFull, { symbol: 'FDU/ATL', side: 'short', notional: 20000, leverage: 10 });
  const oQntx = liveAcc.placeOrder(mFull, { symbol: 'QNTX', side: 'long', notional: 10000, leverage: 5 });
  const oNekoBad = liveAcc.placeOrder(mFull, { symbol: 'NEKO', side: 'long', notional: 5000, leverage: 20 });
  for (let t = 0; t < 90; t++) mFull.step();
  let vnxNewsCount = 0;
  for (let d = 0; d < 252; d++) {
    const sr = mFull.stepDayFast();
    if (sr.events) {
      for (const ev of sr.events) {
        if (ev.type === 'news' && ev.news && ev.news.impacts) {
          const imp = ev.news.impacts;
          if (imp.VNX || imp.virtual_space || imp.virtual_energy || imp.virtual_bio || imp.virtual_quantum || imp.virtual_media || imp.fx_virtual || imp.crypto_virtual) {
            vnxNewsCount++;
          }
        }
      }
    }
    if (sr.frozen) break;
  }
  let allLiveFinite = true;
  for (const ins of mFull.instruments) {
    const q = mFull.getQuote(ins.symbol);
    if (!Number.isFinite(q.price) || q.price <= 0) allLiveFinite = false;
  }
  const liveSum = liveAcc.getSummary(mFull);
  check(
    '全历史开盘后实盘模拟 (186品种, 2027-01-04+): 现实与虚构标的下单、NEKO 10x杠杆限制、VNX/幻界新闻及步进无异常',
    oNvdx.ok && oVnx.ok && oOrbt.ok && oAtl.ok && oQntx.ok && !oNekoBad.ok && allLiveFinite && Number.isFinite(liveSum.equity) && vnxNewsCount > 0,
    `日期=${mFull.getClock().dateStr}, 权益=${liveSum.equity.toFixed(2)}, 幻界相关新闻=${vnxNewsCount}条`
  );
}

// 11. Shorter History Windows (5y / 10y / 20y / 30y): Interpolated Window Start vs Post-Window IPO Start (Real + Fictional)
{
  const windows = [
    { yrs: 5, days: 1305 },
    { yrs: 10, days: 2610 },
    { yrs: 20, days: 5220 },
    { yrs: 30, days: 7825 }
  ];
  let shortWinOk = true;
  const winDetails = [];
  for (const w of windows) {
    const mw = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -w.days });
    mw.pregenerateHistory(w.days);
    mw.step();
    const djwB = mw.history('DJW', '1d');
    const armhB = mw.history('ARMH', '1d');
    const nvdxB = mw.history('NVDX', '1d');
    const vnxB = mw.history('VNX', '1d');
    const strcB = mw.history('STRC', '1d');
    if (djwB.length !== w.days + 1 || !Number.isFinite(djwB[0].close) || djwB[0].close <= 0) shortWinOk = false;
    if (vnxB.length !== w.days + 1 || !Number.isFinite(vnxB[0].close) || vnxB[0].close <= 0) shortWinOk = false;
    if (armhB[0].dateStr !== '2023-09-14') shortWinOk = false;
    if (strcB[0].dateStr !== '2024-03-18') shortWinOk = false;
    if (w.yrs === 30 && nvdxB[0].dateStr !== '1999-01-22') shortWinOk = false;
    if (w.yrs <= 20 && nvdxB.length !== w.days + 1) shortWinOk = false;
    winDetails.push(`${w.yrs}y:DJW=${djwB[0].dateStr},STRC=${strcB[0].dateStr}`);
  }
  check(
    '短周期历史窗口 (5/10/20/30年): 现实与虚构标的均遵守窗口起步与窗口后IPO日(ARMH/STRC)严格对齐',
    shortWinOk,
    winDetails.join(' | ')
  );
}

// 12. Static Frontend Integrity & TerminalChart Mock Canvas Render (14 Scripts, DOM IDs, Fictional Assets Linear & LOG)
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const uiSrc = fs.readFileSync(path.join(ROOT, 'js', 'ui.js'), 'utf8');
  const chartSrc = fs.readFileSync(path.join(ROOT, 'js', 'chart.js'), 'utf8');

  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const jsIds = new Set();
  for (const src of [uiSrc, chartSrc]) {
    for (const m of src.matchAll(/(?:getElementById|\$)\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      jsIds.add(m[1]);
    }
  }
  const missingIds = [...jsIds].filter((id) => !htmlIds.has(id));
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  const expectedScripts = [
    'js/rng.js',
    'js/news.js',
    'js/data/history_indices_fx_crypto.js',
    'js/data/stocks_us.js',
    'js/data/stocks_asia.js',
    'js/data/stocks_eu.js',
    'js/data/fictional_virtual_index.js',
    'js/data/fictional_stocks_us_eu.js',
    'js/data/fictional_stocks_asia.js',
    'js/market.js',
    'js/account.js',
    'js/chart.js',
    'js/ui.js',
    'js/main.js'
  ];
  const scriptsOk = JSON.stringify(scripts) === JSON.stringify(expectedScripts);
  const newGameAllOk =
    (/class="hist-btn active"[^>]*data-years="all"/.test(html) || /data-years="all"[^>]*class="hist-btn active"/.test(html)) &&
    html.includes('生成全部历史并开盘') &&
    html.includes('data-wl-filter="fictional"');
  check(
    '前端静态一致性检查: index.html 14个脚本顺序、全部DOM ID、“虚构”筛选及默认“全部历史”配置无缺失',
    missingIds.length === 0 && scriptsOk && newGameAllOk,
    `DOM ID检查=${jsIds.size}项(缺失${missingIds.length}), 脚本数=${scripts.length}`
  );

  // Mock Canvas rendering of TerminalChart for fictional + real assets in linear & LOG modes
  const drawnTexts = [];
  let nanCoordCount = 0;
  function chkNums(...vals) {
    for (const v of vals) if (typeof v === 'number' && !Number.isFinite(v)) nanCoordCount++;
  }
  const mockCtx = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, stroke() {}, fill() {}, clip() {},
    setLineDash() {}, setTransform() {}, scale() {},
    clearRect: chkNums, fillRect: chkNums, strokeRect: chkNums, moveTo: chkNums, lineTo: chkNums,
    arc: chkNums, rect: chkNums, roundRect: chkNums, strokeText: (_, x, y) => chkNums(x, y),
    fillText(txt, x, y) { chkNums(x, y); drawnTexts.push(String(txt)); },
    measureText(txt) { return { width: String(txt).length * 7 }; },
    createLinearGradient(...a) { chkNums(...a); return { addColorStop() {} }; }
  };
  function mkEl() {
    return {
      width: 1200, height: 600, clientWidth: 1200, clientHeight: 600, style: {}, className: '',
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      getContext: () => mockCtx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 600 }),
      addEventListener() {},
      parentElement: { clientWidth: 1200, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 600 }) }
    };
  }
  const mockDoc = { body: mkEl(), documentElement: mkEl() };
  const mockWin = {
    devicePixelRatio: 1,
    addEventListener() {},
    document: mockDoc,
    getComputedStyle: () => ({ getPropertyValue: (p) => (p.includes('up') ? '#26a69a' : p.includes('down') ? '#ef5350' : '#8899aa') })
  };
  const chartBox = vm.createContext({
    window: mockWin, document: mockDoc, getComputedStyle: mockWin.getComputedStyle,
    console, Math, Number, String, Array, Object, isFinite, isNaN
  });
  chartBox.window.SIM = {};
  vm.runInContext(chartSrc, chartBox, { filename: 'js/chart.js' });
  const TerminalChart = chartBox.window.SIM.TerminalChart;
  const fp = TerminalChart.fmtPrice;
  const subDollarOk = fp(0.041, 2) === '0.041' && fp(0.08, 2) === '0.080' && fp(0.0042, 2) === '0.0042' && fp(0.00056, 2) === '0.00056';
  check(
    '图表低价格式化检查: 早期低价(0.041 / 0.08 / 0.0042 / 0.00056)保留足够精度且不塌缩为0.00',
    subDollarOk,
    `0.041->${fp(0.041, 2)}, 0.08->${fp(0.08, 2)}, 0.00056->${fp(0.00056, 2)}`
  );

  const mChart = new SIM.Market(new SIM.RNG(20270104), { startDayOffset: -SIM.Market.FULL_HISTORY_DAYS });
  mChart.pregenerateHistory(SIM.Market.FULL_HISTORY_DAYS);
  mChart.step();
  const chartInst = new TerminalChart(mkEl(), mkEl(), {});
  let ficOverlayOk = true;
  for (const sym of ['VNX', 'ORBT', 'FDU/ATL', 'NEKO']) {
    for (const logScale of [false, true]) {
      drawnTexts.length = 0;
      const meta = mChart.instrumentMap[sym];
      chartInst.setTimeframe('all');
      chartInst.logScale = logScale;
      chartInst.setData({
        symbol: sym,
        symbolMeta: meta,
        bars: mChart.history(sym, 'all'),
        prevClose: mChart.getQuote(sym).prevClose,
        positions: [],
        newsItems: mChart.getChartNews('all')
      });
      chartInst.render();
      if (!logScale && !drawnTexts.some((t) => t.includes('完全虚构') && t.includes(meta.listedDate))) {
        ficOverlayOk = false;
      }
    }
  }
  check(
    '图表Canvas渲染检查 (VNX / ORBT / FDU-ATL / NEKO 线性与对数坐标): 0 NaN坐标且正确标注“完全虚构”与上市日',
    nanCoordCount === 0 && ficOverlayOk,
    `NaN坐标=${nanCoordCount}, 虚构角标合规=${ficOverlayOk}`
  );
}

console.log(`\n总计: ${passCount} PASS, ${failCount} FAIL`);
process.exit(failCount === 0 ? 0 : 1);
