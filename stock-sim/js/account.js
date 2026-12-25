(function (root) {
  'use strict';
  const SIM = (root.SIM = root.SIM || {});

  const COMMISSION_RATE = 0.0005; // 0.05% of notional
  const OVERNIGHT_FINANCE_ANNUAL = 0.05; // 5% annual on borrowed portion / 252
  const MAINT_MARGIN_RATIO = 0.50; // Maintenance margin = 50% of initial margin
  const MIN_LEVERAGE = 1;
  const MAX_LEVERAGE = 100;

  class Account {
    constructor(initialCash) {
      this.initialCash = initialCash > 0 ? initialCash : 100000;
      this.cash = this.initialCash;
      this.positions = []; // { id, symbol, name, side, qty, entryPrice, leverage, initialMargin, maintenanceMargin, stopLoss, takeProfit, openTimeStr, openFee }
      this.orders = []; // pending limit orders
      this.trades = []; // execution history
      this.liquidated = false;
      this.bankrupt = false;
      this.liquidationInfo = null;

      // Stats
      this.peakEquity = this.initialCash;
      this.maxDrawdown = 0;
      this.daysSurvived = 0;
      this.tradeCount = 0;
      this.winCount = 0;
      this.lossCount = 0;
      this.realizedPnL = 0;
      this.totalFees = 0;
      this.totalFinancing = 0;
      this.lastSeenNews = null;

      this._nextPosId = 1;
      this._nextOrderId = 1;
      this._nextTradeId = 1;
    }

    getPositionPnL(pos, market) {
      const q = market.getQuote(pos.symbol);
      if (!q) return 0;
      if (pos.side === 'long') {
        return (q.bid - pos.entryPrice) * pos.qty;
      } else {
        return (pos.entryPrice - q.ask) * pos.qty;
      }
    }

    getSummary(market) {
      let unrealizedPnL = 0;
      let usedMargin = 0;
      let maintenanceMargin = 0;

      for (let i = 0; i < this.positions.length; i++) {
        const pos = this.positions[i];
        unrealizedPnL += this.getPositionPnL(pos, market);
        usedMargin += pos.initialMargin;
        maintenanceMargin += pos.maintenanceMargin;
      }

      const equity = this.cash + unrealizedPnL;
      const availableMargin = equity - usedMargin;
      const marginLevel = usedMargin > 0 ? equity / usedMargin : Infinity;

      let warningLevel = 'ok';
      if (this.liquidated) {
        warningLevel = 'liquidated';
      } else if (usedMargin > 0) {
        if (marginLevel < 1.20) warningLevel = 'danger';
        else if (marginLevel < 1.50) warningLevel = 'warn';
      }

      const winRate = this.tradeCount > 0 ? this.winCount / this.tradeCount : 0;

      return {
        initialCash: this.initialCash,
        cash: this.cash,
        unrealizedPnL: unrealizedPnL,
        equity: equity,
        usedMargin: usedMargin,
        maintenanceMargin: maintenanceMargin,
        availableMargin: availableMargin,
        marginLevel: marginLevel,
        warningLevel: warningLevel,
        liquidated: this.liquidated,
        bankrupt: this.bankrupt,
        peakEquity: this.peakEquity,
        maxDrawdown: this.maxDrawdown,
        daysSurvived: this.daysSurvived,
        tradeCount: this.tradeCount,
        winCount: this.winCount,
        lossCount: this.lossCount,
        winRate: winRate,
        realizedPnL: this.realizedPnL,
        totalFees: this.totalFees,
        totalFinancing: this.totalFinancing
      };
    }

    // Cross-margin estimated liquidation price for an existing position
    estimatePositionLiquidationPrice(pos, market) {
      const q = market.getQuote(pos.symbol);
      if (!q || pos.qty <= 0) return null;
      const sum = this.getSummary(market);
      const buffer = sum.equity - sum.maintenanceMargin;
      const mark = pos.side === 'long' ? q.bid : q.ask;
      if (pos.side === 'long') {
        return Math.max(0, mark - buffer / pos.qty);
      } else {
        return Math.max(0, mark + buffer / pos.qty);
      }
    }

    // Preview order costs & estimated liquidation price before placing
    previewOrder(market, params) {
      const q = market.getQuote(params.symbol);
      if (!q) return { valid: false, reason: '标的无效' };
      const side = params.side === 'short' ? 'short' : 'long';
      const maxLev = q.maxLeverage || MAX_LEVERAGE;
      const reqLev = Number(params.leverage) || 1;
      const leverage = Math.max(MIN_LEVERAGE, Math.min(maxLev, reqLev));
      const feeRate = q.feeRate !== undefined ? q.feeRate : COMMISSION_RATE;
      const orderType = params.orderType === 'limit' ? 'limit' : 'market';
      const execPrice =
        orderType === 'limit' && Number(params.limitPrice) > 0
          ? Number(params.limitPrice)
          : side === 'long'
          ? q.ask
          : q.bid;

      let qty = Number(params.qty) || 0;
      if (params.notional && Number(params.notional) > 0 && execPrice > 0) {
        qty = Number(params.notional) / execPrice;
      }
      if (!(qty > 0) || !Number.isFinite(qty)) {
        return { valid: false, reason: '请输入有效数量', execPrice: execPrice };
      }

      const notional = execPrice * qty;
      const initialMargin = notional / leverage;
      const maintenanceMargin = initialMargin * MAINT_MARGIN_RATIO;
      const fee = notional * feeRate;
      const sum = this.getSummary(market);

      // Estimate liquidation price if this order is added to current cross-margin account
      const nextEquity = sum.equity - fee;
      const nextMaint = sum.maintenanceMargin + maintenanceMargin;
      const buffer = nextEquity - nextMaint;
      const estLiqPrice =
        side === 'long'
          ? Math.max(0, execPrice - buffer / qty)
          : Math.max(0, execPrice + buffer / qty);

      let valid = true;
      let reason = '';
      if (this.liquidated) {
        valid = false;
        reason = '账户已爆仓，模拟已结束';
      } else if (q.marketClosed) {
        valid = false;
        reason = '股市已闭市（每日 09:30–16:30 开盘），暂无法交易';
      } else if (q.halted) {
        valid = false;
        reason = '该标的处于熔断停牌状态，暂停交易';
      } else if (reqLev > maxLev) {
        valid = false;
        reason = '该品种最高杠杆 ' + maxLev + 'x';
      } else if (sum.availableMargin < initialMargin + fee) {
        valid = false;
        reason = '可用保证金不足';
      }

      return {
        valid: valid,
        reason: reason,
        symbol: params.symbol,
        side: side,
        orderType: orderType,
        execPrice: execPrice,
        qty: qty,
        notional: notional,
        leverage: leverage,
        maxLeverage: maxLev,
        initialMargin: initialMargin,
        maintenanceMargin: maintenanceMargin,
        fee: fee,
        feeRate: feeRate,
        estLiqPrice: estLiqPrice
      };
    }

    placeOrder(market, params) {
      if (this.liquidated) {
        return { ok: false, error: '账户已爆仓，模拟已永久停止' };
      }
      const q = market.getQuote(params.symbol);
      if (!q) return { ok: false, error: '未知标的' };
      if (q.marketClosed) return { ok: false, error: '股市已闭市（每日 09:30–16:30 开盘），指数与个股暂无法交易' };
      if (q.halted) return { ok: false, error: '该标的当前处于熔断停牌状态，暂停交易' };

      const side = params.side === 'short' ? 'short' : 'long';
      const orderType = params.orderType === 'limit' ? 'limit' : 'market';
      const maxLev = q.maxLeverage || MAX_LEVERAGE;
      const rawLev = Number(params.leverage) || 1;
      if (rawLev > maxLev) {
        return { ok: false, error: '该品种最高杠杆 ' + maxLev + 'x' };
      }
      const leverage = Math.max(MIN_LEVERAGE, Math.min(maxLev, rawLev));
      const feeRate = q.feeRate !== undefined ? q.feeRate : COMMISSION_RATE;
      const stopLoss = params.stopLoss !== undefined && params.stopLoss !== null && params.stopLoss !== '' && Number(params.stopLoss) > 0
        ? Number(params.stopLoss)
        : null;
      const takeProfit = params.takeProfit !== undefined && params.takeProfit !== null && params.takeProfit !== '' && Number(params.takeProfit) > 0
        ? Number(params.takeProfit)
        : null;

      if (orderType === 'limit') {
        const limitPrice = Number(params.limitPrice);
        if (!(limitPrice > 0) || !Number.isFinite(limitPrice)) {
          return { ok: false, error: '请输入有效的限价价格' };
        }
        let qty = Number(params.qty) || 0;
        if (params.notional && Number(params.notional) > 0) {
          qty = Number(params.notional) / limitPrice;
        }
        if (!(qty > 0) || !Number.isFinite(qty)) {
          return { ok: false, error: '请输入有效数量' };
        }
        const notional = limitPrice * qty;
        const reqMargin = notional / leverage;
        const fee = notional * feeRate;
        const sum = this.getSummary(market);
        if (sum.availableMargin < reqMargin + fee) {
          return { ok: false, error: '可用保证金不足' };
        }

        // If limit order is immediately marketable, fill immediately
        const immediateFill = (side === 'long' && q.ask <= limitPrice) || (side === 'short' && q.bid >= limitPrice);
        if (immediateFill) {
          return this._executeOpen(market, {
            symbol: params.symbol,
            side: side,
            qty: qty,
            leverage: leverage,
            stopLoss: stopLoss,
            takeProfit: takeProfit,
            execPrice: side === 'long' ? q.ask : q.bid,
            reason: '限价即成'
          });
        }

        const clock = market.getClock();
        const order = {
          id: this._nextOrderId++,
          symbol: params.symbol,
          name: q.name,
          side: side,
          orderType: 'limit',
          limitPrice: limitPrice,
          qty: qty,
          leverage: leverage,
          stopLoss: stopLoss,
          takeProfit: takeProfit,
          createdAt: clock.dateStr + ' ' + clock.timeStr
        };
        this.orders.push(order);
        return { ok: true, order: order };
      }

      // Market order
      const execPrice = side === 'long' ? q.ask : q.bid;
      let qty = Number(params.qty) || 0;
      if (params.notional && Number(params.notional) > 0) {
        qty = Number(params.notional) / execPrice;
      }
      if (!(qty > 0) || !Number.isFinite(qty)) {
        return { ok: false, error: '请输入有效数量' };
      }

      return this._executeOpen(market, {
        symbol: params.symbol,
        side: side,
        qty: qty,
        leverage: leverage,
        stopLoss: stopLoss,
        takeProfit: takeProfit,
        execPrice: execPrice,
        reason: '市价开仓'
      });
    }

    _executeOpen(market, spec) {
      const q = market.getQuote(spec.symbol);
      if (!q || q.marketClosed || q.halted) {
        return { ok: false, error: q && q.marketClosed ? '股市已闭市（每日 09:30–16:30 开盘），暂无法交易' : '标的不可交易' };
      }
      const feeRate = q.feeRate !== undefined ? q.feeRate : COMMISSION_RATE;
      const notional = spec.execPrice * spec.qty;
      const initialMargin = notional / spec.leverage;
      const maintenanceMargin = initialMargin * MAINT_MARGIN_RATIO;
      const fee = notional * feeRate;
      const sum = this.getSummary(market);

      if (sum.availableMargin < initialMargin + fee) {
        return { ok: false, error: '可用保证金不足' };
      }

      this.cash -= fee;
      this.totalFees += fee;

      const clock = market.getClock();
      const timeLabel = clock.dateStr + ' ' + clock.timeStr;
      const pos = {
        id: this._nextPosId++,
        symbol: spec.symbol,
        name: q.name,
        side: spec.side,
        qty: spec.qty,
        entryPrice: spec.execPrice,
        leverage: spec.leverage,
        initialMargin: initialMargin,
        maintenanceMargin: maintenanceMargin,
        stopLoss: spec.stopLoss || null,
        takeProfit: spec.takeProfit || null,
        openTime: timeLabel,
        openFee: fee
      };
      this.positions.push(pos);

      this.trades.unshift({
        id: this._nextTradeId++,
        time: timeLabel,
        symbol: spec.symbol,
        name: q.name,
        action: spec.side === 'long' ? '买入开多' : '卖出开空',
        side: spec.side,
        price: spec.execPrice,
        qty: spec.qty,
        leverage: spec.leverage,
        fee: fee,
        realizedPnL: null,
        note: spec.reason || ''
      });
      if (this.trades.length > 300) this.trades.pop();

      return { ok: true, position: pos, fee: fee };
    }

    cancelOrder(orderId) {
      const idx = this.orders.findIndex(function (o) { return o.id === orderId; });
      if (idx === -1) return { ok: false, error: '挂单不存在' };
      this.orders.splice(idx, 1);
      return { ok: true };
    }

    closePosition(market, posId, reason, forceOnHalt) {
      const idx = this.positions.findIndex(function (p) { return p.id === posId; });
      if (idx === -1) return { ok: false, error: '持仓不存在' };
      const pos = this.positions[idx];
      const q = market.getQuote(pos.symbol);
      if (!q) return { ok: false, error: '无法获取报价' };
      if (q.marketClosed && !forceOnHalt) {
        return { ok: false, error: '股市已闭市（每日 09:30–16:30 开盘），暂无法平仓' };
      }
      if (q.halted && !forceOnHalt) {
        return { ok: false, error: '该标的当前处于熔断停牌状态，无法平仓' };
      }

      const closePrice = pos.side === 'long' ? q.bid : q.ask;
      const grossPnL = pos.side === 'long'
        ? (closePrice - pos.entryPrice) * pos.qty
        : (pos.entryPrice - closePrice) * pos.qty;
      const feeRate = q.feeRate !== undefined ? q.feeRate : COMMISSION_RATE;
      const closeNotional = closePrice * pos.qty;
      const closeFee = closeNotional * feeRate;
      const netPnL = grossPnL - closeFee;
      const totalTradeNet = grossPnL - pos.openFee - closeFee;

      this.cash += netPnL;
      this.totalFees += closeFee;
      this.realizedPnL += totalTradeNet;
      this.tradeCount++;
      if (totalTradeNet >= 0) this.winCount++;
      else this.lossCount++;

      this.positions.splice(idx, 1);

      const clock = market.getClock();
      const timeLabel = clock.dateStr + ' ' + clock.timeStr;
      this.trades.unshift({
        id: this._nextTradeId++,
        time: timeLabel,
        symbol: pos.symbol,
        name: pos.name,
        action: reason || (pos.side === 'long' ? '卖出平多' : '买入平空'),
        side: pos.side,
        price: closePrice,
        qty: pos.qty,
        leverage: pos.leverage,
        fee: closeFee,
        realizedPnL: totalTradeNet,
        note: reason || ''
      });
      if (this.trades.length > 300) this.trades.pop();

      return { ok: true, realizedPnL: totalTradeNet, closePrice: closePrice, fee: closeFee };
    }

    closeAllPositions(market, reason) {
      if (this.liquidated) return { ok: false, error: '账户已爆仓' };
      const ids = this.positions.map(function (p) { return p.id; });
      let closed = 0;
      for (let i = 0; i < ids.length; i++) {
        const res = this.closePosition(market, ids[i], reason || '一键平仓', false);
        if (res.ok) closed++;
      }
      return { ok: true, closedCount: closed };
    }

    // Called at end of each trading day: charge overnight financing on borrowed notional
    onDayClose(market) {
      if (this.liquidated) return;
      this.daysSurvived++;
      let totalDailyInterest = 0;
      for (let i = 0; i < this.positions.length; i++) {
        const pos = this.positions[i];
        const q = market.getQuote(pos.symbol);
        if (!q) continue;
        const notional = q.price * pos.qty;
        // Borrowed portion: for long with leverage > 1 => notional * (1 - 1/L); for short => always borrowed (notional)
        const borrowed =
          pos.side === 'short'
            ? notional
            : pos.leverage > 1
            ? notional * (1 - 1 / pos.leverage)
            : 0;
        if (borrowed > 0) {
          const finRate = q.financeRate !== undefined ? q.financeRate : OVERNIGHT_FINANCE_ANNUAL;
          totalDailyInterest += (borrowed * finRate) / 252;
        }
      }
      if (totalDailyInterest > 0) {
        this.cash -= totalDailyInterest;
        this.totalFinancing += totalDailyInterest;
      }
      // Check liquidation after financing deduction
      this._checkLiquidation(market);
    }

    // Called on every market tick (after price updates, overnight gaps, and news jumps)
    onTick(market, marketEvents) {
      if (this.liquidated) return [];
      const acctEvents = [];

      // Track latest news for liquidation attribution
      if (marketEvents && marketEvents.length > 0) {
        for (let i = 0; i < marketEvents.length; i++) {
          if (marketEvents[i].type === 'news' && marketEvents[i].news) {
            this.lastSeenNews = marketEvents[i].news;
          }
        }
      }

      // 1. Check pending limit orders
      for (let i = this.orders.length - 1; i >= 0; i--) {
        const ord = this.orders[i];
        const q = market.getQuote(ord.symbol);
        if (!q || q.marketClosed || q.halted) continue;
        const triggered =
          (ord.side === 'long' && q.ask <= ord.limitPrice) ||
          (ord.side === 'short' && q.bid >= ord.limitPrice);
        if (triggered) {
          this.orders.splice(i, 1);
          const fillPrice = ord.side === 'long' ? Math.min(ord.limitPrice, q.ask) : Math.max(ord.limitPrice, q.bid);
          const fillRes = this._executeOpen(market, {
            symbol: ord.symbol,
            side: ord.side,
            qty: ord.qty,
            leverage: ord.leverage,
            stopLoss: ord.stopLoss,
            takeProfit: ord.takeProfit,
            execPrice: fillPrice,
            reason: '限价成交'
          });
          if (fillRes.ok) {
            acctEvents.push({ type: 'order_filled', order: ord, position: fillRes.position });
          } else {
            acctEvents.push({ type: 'order_rejected', order: ord, reason: fillRes.error });
          }
        }
      }

      // 2. Check Stop Loss / Take Profit on open positions
      for (let i = this.positions.length - 1; i >= 0; i--) {
        const pos = this.positions[i];
        const q = market.getQuote(pos.symbol);
        if (!q || q.marketClosed || q.halted) continue;
        let triggerReason = null;
        if (pos.side === 'long') {
          if (pos.stopLoss !== null && q.bid <= pos.stopLoss) triggerReason = '止损平多';
          else if (pos.takeProfit !== null && q.bid >= pos.takeProfit) triggerReason = '止盈平多';
        } else {
          if (pos.stopLoss !== null && q.ask >= pos.stopLoss) triggerReason = '止损平空';
          else if (pos.takeProfit !== null && q.ask <= pos.takeProfit) triggerReason = '止盈平空';
        }
        if (triggerReason) {
          const res = this.closePosition(market, pos.id, triggerReason, false);
          if (res.ok) {
            acctEvents.push({ type: 'sl_tp_triggered', symbol: pos.symbol, reason: triggerReason, realizedPnL: res.realizedPnL });
          }
        }
      }

      // 3. Update peak equity / max drawdown & check liquidation
      const liqEv = this._checkLiquidation(market);
      if (liqEv) acctEvents.push(liqEv);

      return acctEvents;
    }

    _checkLiquidation(market) {
      if (this.liquidated) return null;
      const sum = this.getSummary(market);
      if (sum.equity > this.peakEquity) {
        this.peakEquity = sum.equity;
      }
      if (this.peakEquity > 0) {
        const dd = (this.peakEquity - sum.equity) / this.peakEquity;
        if (dd > this.maxDrawdown) this.maxDrawdown = dd;
      }

      const shouldLiquidate =
        (this.positions.length > 0 && sum.equity <= sum.maintenanceMargin) ||
        (this.positions.length === 0 && sum.equity <= 0);

      if (!shouldLiquidate) return null;

      // Force-close ALL positions at current actual market price (even if halted or gapped)
      const closedList = [];
      while (this.positions.length > 0) {
        const p = this.positions[0];
        const res = this.closePosition(market, p.id, '爆仓强平', true);
        closedList.push({ symbol: p.symbol, name: p.name, side: p.side, qty: p.qty, leverage: p.leverage, realizedPnL: res.realizedPnL });
      }
      // Cancel all pending orders
      this.orders = [];

      const finalEquity = this.cash;
      this.liquidated = true;
      this.bankrupt = finalEquity < 0;
      if (this.peakEquity > 0) {
        const finalDd = (this.peakEquity - finalEquity) / this.peakEquity;
        if (finalDd > this.maxDrawdown) this.maxDrawdown = finalDd;
      }

      // Grab most recent news item from account tracker or market history
      let triggerNews = this.lastSeenNews;
      if (!triggerNews && market.getNews) {
        const hist = market.getNews();
        if (hist.length > 0) triggerNews = hist[hist.length - 1];
      }

      const clock = market.getClock();
      this.liquidationInfo = {
        dateStr: clock.dateStr,
        timeStr: clock.timeStr,
        finalEquity: finalEquity,
        bankrupt: this.bankrupt,
        triggerNews: triggerNews,
        closedPositions: closedList
      };

      return { type: 'liquidation', info: this.liquidationInfo };
    }
  }

  Account.COMMISSION_RATE = COMMISSION_RATE;
  Account.OVERNIGHT_FINANCE_ANNUAL = OVERNIGHT_FINANCE_ANNUAL;
  Account.MAINT_MARGIN_RATIO = MAINT_MARGIN_RATIO;

  SIM.Account = Account;
})(typeof window !== 'undefined' ? window : globalThis);
