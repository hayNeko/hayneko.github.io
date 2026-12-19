(function () {
  'use strict';

  var STORAGE_KEY = 'fortune-ledger-v1';
  var THEME_KEY = 'fortune-ledger-theme';
  var DEFAULT_HKD_RATE = 0.8515;

  var CURRENCIES = {
    CNY: { code: 'CNY', name: '人民币', symbol: '¥', badge: '¥' },
    HKD: { code: 'HKD', name: '港币', symbol: 'HK$', badge: 'HK$' }
  };

  var CATEGORIES = [
    { id: 'food', name: '餐饮', emoji: '🍜', type: 'expense', color: '#c96f3b' },
    { id: 'transport', name: '交通', emoji: '🚇', type: 'expense', color: '#4b7f9e' },
    { id: 'shopping', name: '购物', emoji: '🛍️', type: 'expense', color: '#a06b93' },
    { id: 'housing', name: '居住', emoji: '🏠', type: 'expense', color: '#7f8f4e' },
    { id: 'fun', name: '娱乐', emoji: '🎬', type: 'expense', color: '#b2873f' },
    { id: 'health', name: '医疗', emoji: '💊', type: 'expense', color: '#6a8f7d' },
    { id: 'learning', name: '学习', emoji: '📚', type: 'expense', color: '#6f7bb0' },
    { id: 'social', name: '人情', emoji: '🎁', type: 'expense', color: '#b0636a' },
    { id: 'other-expense', name: '其他', emoji: '✨', type: 'expense', color: '#8b8577' },
    { id: 'salary', name: '工资', emoji: '💼', type: 'income', color: '#3d8a63' },
    { id: 'bonus', name: '奖金', emoji: '🏆', type: 'income', color: '#7a9a4e' },
    { id: 'invest', name: '理财', emoji: '📈', type: 'income', color: '#4b7f9e' },
    { id: 'side', name: '兼职', emoji: '🧩', type: 'income', color: '#a06b93' },
    { id: 'gift', name: '红包', emoji: '🧧', type: 'income', color: '#c96f3b' },
    { id: 'other-income', name: '其他', emoji: '✨', type: 'income', color: '#8b8577' }
  ];

  var BALANCE_CATEGORY = { id: 'balance', name: '余额校准', emoji: '🏦', type: 'balance', color: '#8b8577' };
  var TYPE_LABELS = { expense: '支出', income: '收入', balance: '余额' };
  var ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  var REDUCED_MOTION = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var numberFmt = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var integerFmt = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });

  function pad2(value) {
    return value < 10 ? '0' + value : String(value);
  }

  function todayISO() {
    var now = new Date();
    return now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate());
  }

  function isoToDate(iso) {
    var parts = String(iso).split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function dateToISO(date) {
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  function addDaysISO(iso, days) {
    var d = isoToDate(iso);
    d.setDate(d.getDate() + days);
    return dateToISO(d);
  }

  function startOfMonthISO(iso) {
    return iso.slice(0, 7) + '-01';
  }

  function prevMonthEndISO(iso) {
    var d = isoToDate(iso);
    var prev = new Date(d.getFullYear(), d.getMonth(), 0);
    return dateToISO(prev);
  }

  function isValidISODate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return false;
    var d = isoToDate(iso);
    return !isNaN(d.getTime()) && dateToISO(d) === iso;
  }

  function weekdayCN(iso) {
    var names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return names[isoToDate(iso).getDay()];
  }

  function monthDayCN(iso) {
    var d = isoToDate(iso);
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  function fullDateCN(iso) {
    return monthDayCN(iso) + ' · ' + weekdayCN(iso);
  }

  function monthCN(iso) {
    return (isoToDate(iso).getMonth() + 1) + '月';
  }

  function formatDateTime(value) {
    var d = new Date(value);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function escapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ESC_MAP[ch];
    });
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function uid() {
    return 'r_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function getCategory(id) {
    if (id === 'balance') return BALANCE_CATEGORY;
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i];
    }
    return null;
  }

  function categoriesFor(type) {
    return CATEGORIES.filter(function (item) { return item.type === type; });
  }

  function fallbackCategory(type) {
    return type === 'income' ? getCategory('other-income') : getCategory('other-expense');
  }

  function hexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var num = parseInt(h, 16);
    if (isNaN(num)) return 'rgba(139, 133, 119, ' + alpha + ')';
    return 'rgba(' + ((num >> 16) & 255) + ', ' + ((num >> 8) & 255) + ', ' + (num & 255) + ', ' + alpha + ')';
  }

  function trimZero(text) {
    var s = String(text);
    if (s.indexOf('.') < 0) return s;
    return s.replace(/0+$/, '').replace(/\.$/, '');
  }

  function formatNumber(minor) {
    return numberFmt.format(Math.abs(minor) / 100);
  }

  function formatMoney(minor, code) {
    var currency = CURRENCIES[code] || CURRENCIES.CNY;
    return currency.symbol + formatNumber(minor);
  }

  function formatSignedMoney(minor, code) {
    var sign = minor < 0 ? '−' : (minor > 0 ? '+' : '');
    return sign + formatMoney(minor, code);
  }

  function baseCurrencyInfo() {
    return CURRENCIES[state.settings.baseCurrency] || CURRENCIES.CNY;
  }

  function formatBase(minor) {
    return formatMoney(minor, state.settings.baseCurrency);
  }

  function formatSignedBase(minor) {
    return formatSignedMoney(minor, state.settings.baseCurrency);
  }

  function formatCompactNumber(value) {
    var abs = Math.abs(value);
    if (abs >= 100000000) return trimZero((value / 100000000).toFixed(2)) + '亿';
    if (abs >= 10000) return trimZero((value / 10000).toFixed(2)) + '万';
    if (abs >= 1000) return integerFmt.format(Math.round(value));
    if (abs >= 100) return String(Math.round(value));
    if (abs >= 10) return trimZero(value.toFixed(1));
    if (abs > 0) return trimZero(value.toFixed(2));
    return '0';
  }

  function formatRate(rate) {
    return trimZero((Math.round(Number(rate) * 10000) / 10000).toFixed(4));
  }

  function parseAmount(raw, allowNegative) {
    var text = String(raw == null ? '' : raw).trim();
    if (!text) return null;
    text = text.replace(/,/g, '').replace(/，/g, '').replace(/\s/g, '');
    text = text.replace(/^HK\$/i, '').replace(/^[¥￥$]/, '');
    if (!text) return null;
    var re = allowNegative ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
    if (!re.test(text)) return null;
    var value = Number(text);
    if (!isFinite(value)) return null;
    var minor = Math.round(value * 100);
    if (Math.abs(minor) > 99999999999999) return null;
    return minor;
  }

  function rateToBase(currency) {
    var base = state.settings.baseCurrency;
    var rates = state.settings.rates;
    var current = Number(rates[currency]);
    var baseRate = Number(rates[base]);
    if (!isFinite(current) || current <= 0) current = 1;
    if (!isFinite(baseRate) || baseRate <= 0) baseRate = 1;
    return current / baseRate;
  }

  function convertToBase(minor, currency) {
    return Math.round(Number(minor) * rateToBase(currency));
  }

  function totalInBase(balances) {
    var total = 0;
    Object.keys(CURRENCIES).forEach(function (code) {
      total += Math.round((Number(balances[code]) || 0) * rateToBase(code));
    });
    return total;
  }

  function createDefaultState() {
    return {
      version: 1,
      settings: {
        baseCurrency: 'CNY',
        rates: { CNY: 1, HKD: DEFAULT_HKD_RATE },
        ratesUpdatedAt: null,
        ratesSource: '默认参考汇率'
      },
      opening: { balances: { CNY: 0, HKD: 0 } },
      records: []
    };
  }

  function normalizeRecord(rec, index) {
    if (!rec || typeof rec !== 'object') return null;
    var kind = rec.kind;
    if (kind !== 'expense' && kind !== 'income' && kind !== 'balance') return null;
    if (!CURRENCIES[rec.currency]) return null;
    var amount = Math.round(Number(rec.amount));
    if (!isFinite(amount)) return null;
    if (kind === 'balance' && amount < 0) return null;
    if (kind !== 'balance' && amount <= 0) return null;
    var date = String(rec.date || '').slice(0, 10);
    if (!isValidISODate(date)) return null;
    var categoryId = kind === 'balance' ? 'balance' : String(rec.category || '');
    var category = getCategory(categoryId);
    if (kind !== 'balance' && (!category || category.type !== kind)) {
      category = fallbackCategory(kind);
      categoryId = category.id;
    }
    var note = typeof rec.note === 'string' ? rec.note.slice(0, 40) : '';
    var createdAt = Number(rec.createdAt);
    if (!isFinite(createdAt)) createdAt = isoToDate(date).getTime() + index;
    return {
      id: typeof rec.id === 'string' && rec.id ? rec.id : uid(),
      date: date,
      kind: kind,
      currency: rec.currency,
      amount: amount,
      category: categoryId,
      note: note,
      createdAt: createdAt
    };
  }

  function normalizeState(raw) {
    var next = createDefaultState();
    if (!raw || typeof raw !== 'object') return next;
    var settings = raw.settings || {};
    if (settings.baseCurrency === 'HKD') next.settings.baseCurrency = 'HKD';
    var rates = settings.rates || {};
    var hkdRate = Number(rates.HKD);
    if (isFinite(hkdRate) && hkdRate > 0) next.settings.rates.HKD = hkdRate;
    if (typeof settings.ratesUpdatedAt === 'string' && settings.ratesUpdatedAt) {
      next.settings.ratesUpdatedAt = settings.ratesUpdatedAt;
    }
    if (typeof settings.ratesSource === 'string' && settings.ratesSource) {
      next.settings.ratesSource = settings.ratesSource;
    }
    var opening = raw.opening && raw.opening.balances ? raw.opening.balances : {};
    ['CNY', 'HKD'].forEach(function (code) {
      var value = Number(opening[code]);
      if (isFinite(value)) next.opening.balances[code] = Math.round(value);
    });
    var seen = Object.create(null);
    var list = Array.isArray(raw.records) ? raw.records : [];
    for (var i = 0; i < list.length; i++) {
      var record = normalizeRecord(list[i], i);
      if (!record) continue;
      if (seen[record.id]) record.id = uid();
      seen[record.id] = true;
      next.records.push(record);
    }
    return next;
  }

  function testStorage() {
    try {
      var key = '__fortune_test__';
      localStorage.setItem(key, '1');
      localStorage.removeItem(key);
      return true;
    } catch (e) {
      return false;
    }
  }

  var storageOK = testStorage();

  function loadState() {
    if (!storageOK) return createDefaultState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      try {
        var corrupt = localStorage.getItem(STORAGE_KEY);
        if (corrupt) localStorage.setItem(STORAGE_KEY + '-corrupt-' + Date.now(), corrupt);
      } catch (ignore) {}
      return createDefaultState();
    }
  }

  function persistState() {
    if (!storageOK) return false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      storageOK = false;
      return false;
    }
  }

  var state = loadState();

  function recordCompare(a, b) {
    if (a.date < b.date) return -1;
    if (a.date > b.date) return 1;
    if (a.createdAt < b.createdAt) return -1;
    if (a.createdAt > b.createdAt) return 1;
    if (a.id < b.id) return -1;
    if (a.id > b.id) return 1;
    return 0;
  }

  function computeLedger() {
    var today = todayISO();
    var balances = {
      CNY: Number(state.opening.balances.CNY) || 0,
      HKD: Number(state.opening.balances.HKD) || 0
    };
    var openingTotal = totalInBase(balances);
    var records = state.records.filter(function (record) {
      return record.date <= today;
    }).slice().sort(recordCompare);
    var byDate = Object.create(null);
    for (var i = 0; i < records.length; i++) {
      var currentRecord = records[i];
      if (!byDate[currentRecord.date]) byDate[currentRecord.date] = [];
      byDate[currentRecord.date].push(currentRecord);
    }
    var monthStart = startOfMonthISO(today);
    var prevMonthEnd = prevMonthEndISO(today);
    var monthIncome = 0;
    var monthExpense = 0;
    var monthCount = 0;
    var expenseMap = Object.create(null);
    var days = [];
    var prevTotal = openingTotal;
    var dayIncome = 0;
    var dayExpense = 0;
    var dayAdjust = 0;

    if (records.length) {
      var cursor = records[0].date;
      var guard = 0;
      while (cursor <= today && guard < 20000) {
        var dayRecords = byDate[cursor] || [];
        dayIncome = 0;
        dayExpense = 0;
        dayAdjust = 0;
        for (i = 0; i < dayRecords.length; i++) {
          var record = dayRecords[i];
          var converted;
          if (record.kind === 'expense') {
            balances[record.currency] -= record.amount;
            converted = convertToBase(record.amount, record.currency);
            dayExpense += converted;
            if (record.date >= monthStart) {
              monthExpense += converted;
              monthCount += 1;
              var category = getCategory(record.category) || fallbackCategory('expense');
              if (!expenseMap[category.id]) {
                expenseMap[category.id] = {
                  id: category.id,
                  name: category.name,
                  emoji: category.emoji,
                  color: category.color,
                  amount: 0
                };
              }
              expenseMap[category.id].amount += converted;
            }
          } else if (record.kind === 'income') {
            balances[record.currency] += record.amount;
            converted = convertToBase(record.amount, record.currency);
            dayIncome += converted;
            if (record.date >= monthStart) {
              monthIncome += converted;
              monthCount += 1;
            }
          } else {
            var before = balances[record.currency];
            dayAdjust += convertToBase(record.amount - before, record.currency);
            balances[record.currency] = record.amount;
            if (record.date >= monthStart) monthCount += 1;
          }
        }
        var total = totalInBase(balances);
        days.push({
          date: cursor,
          total: total,
          delta: total - prevTotal,
          income: dayIncome,
          expense: dayExpense,
          adjust: dayAdjust,
          count: dayRecords.length,
          hasRecords: dayRecords.length > 0
        });
        prevTotal = total;
        cursor = addDaysISO(cursor, 1);
        guard += 1;
      }
    }

    var currentTotal = totalInBase(balances);
    var todayDelta = days.length ? days[days.length - 1].delta : 0;
    var totalBeforeMonth = openingTotal;
    for (i = 0; i < days.length; i++) {
      if (days[i].date <= prevMonthEnd) totalBeforeMonth = days[i].total;
      else break;
    }
    var monthDelta = currentTotal - totalBeforeMonth;
    var expenseList = Object.keys(expenseMap).map(function (key) {
      return expenseMap[key];
    }).sort(function (a, b) { return b.amount - a.amount; });

    return {
      today: today,
      days: days,
      currentBalances: { CNY: balances.CNY, HKD: balances.HKD },
      currentTotal: currentTotal,
      openingTotal: openingTotal,
      todayDelta: todayDelta,
      monthDelta: monthDelta,
      totalBeforeMonth: totalBeforeMonth,
      monthIncome: monthIncome,
      monthExpense: monthExpense,
      monthCount: monthCount,
      expenseList: expenseList,
      recordCount: state.records.length,
      todayRecordCount: (byDate[today] || []).length,
      firstDate: records.length ? records[0].date : null,
      lastDate: records.length ? records[records.length - 1].date : null
    };
  }

  var cachedLedger = computeLedger();

function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function monthDayShort(iso) {
    var d = isoToDate(iso);
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function getVisibleDays(range) {
    var days = cachedLedger.days;
    if (!days.length) return [];
    if (!range) return days.slice();
    var cutoff = addDaysISO(cachedLedger.today, -(range - 1));
    return days.filter(function (day) { return day.date >= cutoff; });
  }

  function pickIndices(count, maxLabels) {
    if (count <= 0) return [];
    if (count <= maxLabels) {
      var all = [];
      for (var i = 0; i < count; i++) all.push(i);
      return all;
    }
    if (maxLabels <= 1) return [count - 1];
    var result = [0];
    var gap = (count - 1) / (maxLabels - 1);
    for (var j = 1; j < maxLabels - 1; j++) {
      var idx = Math.round(gap * j);
      if (result.indexOf(idx) < 0) result.push(idx);
    }
    if (result[result.length - 1] !== count - 1) result.push(count - 1);
    return result;
  }

  function niceTicks(min, max, count) {
    if (!isFinite(min) || !isFinite(max)) return [0, 1];
    if (min === max) {
      var padValue = Math.abs(min) > 0 ? Math.abs(min) * 0.06 : 1;
      min -= padValue;
      max += padValue;
    }
    var rawStep = (max - min) / Math.max(1, count);
    var magnitude = Math.pow(10, Math.floor(Math.log(rawStep) / Math.LN10));
    var normalized = rawStep / magnitude;
    var step;
    if (normalized <= 1) step = 1;
    else if (normalized <= 2) step = 2;
    else if (normalized <= 2.5) step = 2.5;
    else if (normalized <= 5) step = 5;
    else step = 10;
    step *= magnitude;
    var start = Math.floor(min / step) * step;
    var end = Math.ceil(max / step) * step;
    var ticks = [];
    for (var value = start; value <= end + step * 0.5; value += step) {
      ticks.push(round2(value));
      if (ticks.length > 18) break;
    }
    if (ticks.length < 2) ticks = [round2(min), round2(max)];
    return ticks;
  }

  function makeChartEmpty(title, detail, showCta) {
    var wrap = document.createElement('div');
    wrap.className = 'chart-empty';
    var cta = showCta ? '<button type="button" class="link-btn" data-empty-action="focus">记第一笔 →</button>' : '';
    wrap.innerHTML = '<svg class="empty-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">' +
      '<rect x="5.5" y="7.5" width="37" height="33" rx="8" stroke="currentColor" stroke-opacity=".32"/>' +
      '<path d="M12 31l7-7 5 4 12-13" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M12 36h24" stroke="currentColor" stroke-opacity=".22" stroke-dasharray="2 4"/>' +
      '</svg>' +
      '<strong>' + escapeHTML(title) + '</strong>' +
      '<span>' + escapeHTML(detail) + '</span>' +
      cta;
    return wrap;
  }

  function makeDonutEmpty(title, detail) {
    var wrap = document.createElement('div');
    wrap.className = 'donut-empty';
    wrap.innerHTML = '<svg class="empty-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">' +
      '<circle cx="24" cy="24" r="14" stroke="currentColor" stroke-opacity=".3" stroke-width="4"/>' +
      '<path d="M24 10a14 14 0 0113.4 18" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>' +
      '</svg>' +
      '<strong>' + escapeHTML(title) + '</strong>' +
      '<span>' + escapeHTML(detail) + '</span>' +
      '<button type="button" class="link-btn" data-empty-action="focus">记一笔支出 →</button>';
    return wrap;
  }

  function updateTrendSubtitle(visible) {
    if (!els.trendSub) return;
    var baseName = baseCurrencyInfo().name;
    if (!visible.length) {
      els.trendSub.textContent = '总资产变化 · ' + baseName;
      return;
    }
    var first = visible[0];
    var last = visible[visible.length - 1];
    var baseline = first.total - first.delta;
    var change = last.total - baseline;
    var percent = baseline > 0 ? (change / baseline) * 100 : null;
    var label = ui.range ? '近' + ui.range + '天' : '全部';
    var cls = change > 0 ? 'pos' : (change < 0 ? 'neg' : '');
    var percentText = '';
    if (percent !== null && isFinite(percent)) {
      percentText = '（' + (percent >= 0 ? '+' : '−') + Math.abs(percent).toFixed(1) + '%）';
    }
    var small = window.innerWidth < 620;
    var changeText = formatSignedBase(change);
    if (small) {
      changeText = (change > 0 ? '+' : (change < 0 ? '−' : '')) + baseCurrencyInfo().symbol + formatCompactNumber(Math.abs(change) / 100);
    }
    var suffix = small ? '' : ' · ' + baseName;
    els.trendSub.innerHTML = escapeHTML(label + ' · ') +
      '<span class="' + cls + '">' + escapeHTML(changeText) + '</span>' +
      escapeHTML(percentText + suffix);
  }

  function renderTrendChart() {
    var host = els.trendChart;
    if (!host) return;
    var visible = getVisibleDays(ui.range);
    updateTrendSubtitle(visible);
    host.innerHTML = '';
    if (!visible.length) {
      host.appendChild(makeChartEmpty('还没有资产走势', '记下第一笔后，这里会画出你的资产变化。', true));
      return;
    }
    var width = Math.round(host.clientWidth);
    var height = Math.round(host.clientHeight);
    if (width < 60 || height < 60) return;

    var compact = width < 580;
    var pad = { left: compact ? 46 : 58, right: 17, top: 18, bottom: 28 };
    var innerW = width - pad.left - pad.right;
    var innerH = height - pad.top - pad.bottom;
    var values = visible.map(function (day) { return day.total / 100; });
    var rawMin = Math.min.apply(null, values);
    var rawMax = Math.max.apply(null, values);
    var span = rawMax - rawMin;
    var domainPad = span === 0 ? Math.max(1, Math.abs(rawMax) * 0.06) : span * 0.15;
    var ticks = niceTicks(rawMin - domainPad, rawMax + domainPad, compact ? 3 : 4);
    var yMin = ticks[0];
    var yMax = ticks[ticks.length - 1];
    var count = visible.length;
    var first = visible[0];
    var last = visible[count - 1];
    var baseline = first.total - first.delta;
    var overall = last.total - baseline;
    var trendClass = overall >= 0 ? 'trend-up' : 'trend-down';

    function xAt(index) {
      if (count === 1) return pad.left + innerW / 2;
      return pad.left + (innerW * index) / (count - 1);
    }
    function yAt(value) {
      if (yMax === yMin) return pad.top + innerH / 2;
      return pad.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH;
    }

    var svgParts = [];
    svgParts.push('<svg class="' + trendClass + '" viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" role="img" aria-label="' + escapeHTML('资产走势图，' + (ui.range ? '近' + ui.range + '天' : '全部') + '，当前 ' + formatBase(last.total)) + '">');
    svgParts.push('<defs><linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" class="area-top"/><stop offset="58%" class="area-mid"/><stop offset="100%" class="area-bottom"/></linearGradient></defs>');

    ticks.forEach(function (tick) {
      var y = yAt(tick);
      svgParts.push('<line class="grid-line" x1="' + pad.left + '" y1="' + round2(y) + '" x2="' + (width - pad.right) + '" y2="' + round2(y) + '"/>');
      svgParts.push('<text class="axis-text" x="' + (pad.left - 9) + '" y="' + round2(y + 3.4) + '" text-anchor="end">' + escapeHTML(formatCompactNumber(tick)) + '</text>');
    });

    var startX = count === 1 ? pad.left : xAt(0);
    var endX = count === 1 ? width - pad.right : xAt(count - 1);
    var firstY = yAt(first.total / 100);
    var lastY = yAt(last.total / 100);
    var line = '';
    if (count === 1) {
      line = 'M' + round2(startX) + ' ' + round2(firstY) + ' L' + round2(endX) + ' ' + round2(firstY);
    } else {
      for (var i = 0; i < count; i++) {
        line += (i === 0 ? 'M' : 'L') + round2(xAt(i)) + ' ' + round2(yAt(visible[i].total / 100)) + ' ';
      }
    }
    var bottomY = pad.top + innerH;
    var area = line + ' L' + round2(endX) + ' ' + round2(bottomY) + ' L' + round2(startX) + ' ' + round2(bottomY) + ' Z';
    svgParts.push('<path class="chart-area" d="' + area + '" fill="url(#trendGradient)"/>');
    svgParts.push('<path class="chart-line" d="' + line.trim() + '"/>');

    if (count <= 48) {
      for (i = 0; i < count; i++) {
        if (visible[i].hasRecords && i !== count - 1) {
          svgParts.push('<circle class="chart-dot" cx="' + round2(xAt(i)) + '" cy="' + round2(yAt(visible[i].total / 100)) + '" r="2.7"/>');
        }
      }
    }
    svgParts.push('<circle class="chart-dot chart-dot-last" cx="' + round2(xAt(count - 1)) + '" cy="' + round2(lastY) + '" r="4.1"/>');

    var labelIndices = pickIndices(count, compact ? 4 : 6);
    labelIndices.forEach(function (idx) {
      var x = xAt(idx);
      var anchor = 'middle';
      if (count > 1 && idx === 0) {
        x = pad.left;
        anchor = 'start';
      } else if (count > 1 && idx === count - 1) {
        x = width - pad.right;
        anchor = 'end';
      }
      svgParts.push('<text class="axis-text" x="' + round2(x) + '" y="' + (height - 8) + '" text-anchor="' + anchor + '">' + escapeHTML(monthDayShort(visible[idx].date)) + '</text>');
    });

    svgParts.push('<line class="hover-line" x1="' + pad.left + '" y1="' + pad.top + '" x2="' + pad.left + '" y2="' + (pad.top + innerH) + '"/>');
    svgParts.push('<circle class="hover-dot" cx="' + pad.left + '" cy="' + pad.top + '" r="4.2"/>');
    svgParts.push('</svg>');
    host.innerHTML = svgParts.join('');
    var tip = document.createElement('div');
    tip.className = 'chart-tooltip';
    host.appendChild(tip);
    var svgEl = host.querySelector('svg');
    var hoverLine = host.querySelector('.hover-line');
    var hoverDot = host.querySelector('.hover-dot');
    var n = count;

    function pointForIndex(index) {
      return {
        x: xAt(index),
        y: yAt(visible[index].total / 100)
      };
    }

    function hideHover() {
      tip.classList.remove('is-visible');
      hoverLine.classList.remove('is-visible');
      hoverDot.classList.remove('is-visible');
    }

    function showHover(index) {
      var point = pointForIndex(index);
      var day = visible[index];
      var deltaClass = day.delta > 0 ? 'up' : (day.delta < 0 ? 'down' : '');
      hoverLine.setAttribute('x1', round2(point.x));
      hoverLine.setAttribute('x2', round2(point.x));
      hoverLine.classList.add('is-visible');
      hoverDot.setAttribute('cx', round2(point.x));
      hoverDot.setAttribute('cy', round2(point.y));
      hoverDot.classList.add('is-visible');
      tip.innerHTML = '<div class="tt-date">' + escapeHTML(fullDateCN(day.date)) + '</div>' +
        '<div class="tt-value">' + escapeHTML(formatBaseAmount(day.total)) + '</div>' +
        '<div class="tt-delta ' + deltaClass + '">' + (day.delta === 0 ? '当日持平' : '当日 ' + escapeHTML(formatSignedBase(day.delta))) + '</div>';
      tip.classList.add('is-visible');
      tip.classList.toggle('below', point.y < 86);
      tip.style.left = clamp(point.x, 102, width - 102) + 'px';
      tip.style.top = point.y + 'px';
    }

    function nearestIndex(clientX) {
      var rect = svgEl.getBoundingClientRect();
      var localX = clientX - rect.left;
      if (n === 1) return 0;
      var ratio = (localX - pad.left) / innerW;
      return clamp(Math.round(ratio * (n - 1)), 0, n - 1);
    }

    svgEl.addEventListener('pointermove', function (event) {
      showHover(nearestIndex(event.clientX));
    });
    svgEl.addEventListener('pointerdown', function (event) {
      showHover(nearestIndex(event.clientX));
    });
    svgEl.addEventListener('pointerleave', hideHover);
    svgEl.addEventListener('pointercancel', hideHover);
    svgEl.style.touchAction = 'pan-y';

    if (!REDUCED_MOTION && count > 1) {
      var lineEl = svgEl.querySelector('.chart-line');
      var areaEl = svgEl.querySelector('.chart-area');
      if (lineEl && lineEl.getTotalLength) {
        var length = lineEl.getTotalLength();
        lineEl.style.strokeDasharray = length + ' ' + length;
        lineEl.style.strokeDashoffset = String(length);
        lineEl.style.transition = 'none';
        areaEl.style.opacity = '0';
        requestAnimationFrame(function () {
          lineEl.style.transition = 'stroke-dashoffset 900ms cubic-bezier(.22,.8,.26,1)';
          lineEl.style.strokeDashoffset = '0';
          areaEl.style.transition = 'opacity 700ms ease 150ms';
          areaEl.style.opacity = '1';
        });
      }
    }
  }

  function renderDeltaChart() {
    var host = els.deltaChart;
    if (!host) return;
    var visible = getVisibleDays(ui.range);
    host.innerHTML = '';
    if (!visible.length) {
      host.appendChild(makeChartEmpty('还没有每日变化', '记录一笔收入或支出，就能看到绿涨红跌的柱子。', true));
      return;
    }
    var deltas = visible.map(function (day) { return day.delta / 100; });
    var hasChange = deltas.some(function (value) { return Math.abs(value) > 0.001; });
    if (!hasChange) {
      host.appendChild(makeChartEmpty('这段时间没有变化', '记一笔新的收支后，这里会出现绿色或红色的柱子。', false));
      return;
    }
    var width = Math.round(host.clientWidth);
    var height = Math.round(host.clientHeight);
    if (width < 60 || height < 50) return;
    var compact = width < 540;
    var pad = { left: compact ? 46 : 58, right: 15, top: 15, bottom: 24 };
    var innerW = width - pad.left - pad.right;
    var innerH = height - pad.top - pad.bottom;
    var lo = Math.min.apply(null, deltas.concat([0]));
    var hi = Math.max.apply(null, deltas.concat([0]));
    var span = hi - lo;
    var domainPad = span === 0 ? 1 : span * 0.15;
    var ticks = niceTicks(lo - domainPad, hi + domainPad, compact ? 3 : 4);
    if (ticks[0] > 0) ticks.unshift(0);
    if (ticks[ticks.length - 1] < 0) ticks.push(0);
    var yMin = ticks[0];
    var yMax = ticks[ticks.length - 1];
    var count = visible.length;
    var band = innerW / count;
    var barWidth = Math.max(2, Math.min(20, band * 0.56));
    var y0 = pad.top + innerH - ((0 - yMin) / (yMax - yMin)) * innerH;

    function yAt(value) {
      if (yMax === yMin) return pad.top + innerH / 2;
      return pad.top + innerH - ((value - yMin) / (yMax - yMin)) * innerH;
    }

    var aria = '每日资产变化柱状图，' + (ui.range ? '近' + ui.range + '天' : '全部') + '，绿色表示增加，红色表示减少。';
    var svgParts = [];
    svgParts.push('<svg viewBox="0 0 ' + width + ' ' + height + '" width="' + width + '" height="' + height + '" role="img" aria-label="' + escapeHTML(aria) + '">');
    ticks.forEach(function (tick) {
      var y = yAt(tick);
      svgParts.push('<line class="grid-line" x1="' + pad.left + '" y1="' + round2(y) + '" x2="' + (width - pad.right) + '" y2="' + round2(y) + '"/>');
      if (tick !== 0) {
        svgParts.push('<text class="axis-text" x="' + (pad.left - 9) + '" y="' + round2(y + 3.2) + '" text-anchor="end">' + escapeHTML(formatCompactNumber(tick)) + '</text>');
      }
    });
    svgParts.push('<line class="zero-line" x1="' + pad.left + '" y1="' + round2(y0) + '" x2="' + (width - pad.right) + '" y2="' + round2(y0) + '"/>');
    svgParts.push('<text class="axis-text" x="' + (pad.left - 9) + '" y="' + round2(y0 + 3.2) + '" text-anchor="end">0</text>');

    for (var i = 0; i < count; i++) {
      var value = deltas[i];
      if (Math.abs(value) < 0.001) continue;
      var barX = pad.left + band * i + (band - barWidth) / 2;
      var valueY = yAt(value);
      var barY = value > 0 ? valueY : y0;
      var barH = Math.abs(valueY - y0);
      if (barH < 1.5) barH = 1.5;
      var cls = value > 0 ? 'up' : 'down';
      var delay = Math.min(i * 8, 220);
      svgParts.push('<rect class="bar ' + cls + '" data-index="' + i + '" x="' + round2(barX) + '" y="' + round2(barY) + '" width="' + round2(barWidth) + '" height="' + round2(barH) + '" rx="' + Math.min(3, barWidth / 2) + '" style="animation-delay:' + delay + 'ms"/>');
    }

    var labelIndices = pickIndices(count, compact ? 3 : 5);
    labelIndices.forEach(function (idx) {
      var x = pad.left + band * idx + band / 2;
      svgParts.push('<text class="axis-text" x="' + round2(x) + '" y="' + (height - 7) + '" text-anchor="middle">' + escapeHTML(monthDayShort(visible[idx].date)) + '</text>');
    });

    svgParts.push('<line class="hover-line" x1="' + pad.left + '" y1="' + pad.top + '" x2="' + pad.left + '" y2="' + (pad.top + innerH) + '"/>');
    svgParts.push('</svg>');
    host.innerHTML = svgParts.join('');
    var tip = document.createElement('div');
    tip.className = 'chart-tooltip';
    host.appendChild(tip);
    var svgEl = host.querySelector('svg');
    var hoverLine = host.querySelector('.hover-line');
    var bars = host.querySelectorAll('.bar');
    var n = count;

    function hideHover() {
      tip.classList.remove('is-visible');
      hoverLine.classList.remove('is-visible');
      Array.prototype.forEach.call(bars, function (bar) { bar.classList.remove('dim'); });
    }

    function showHover(index) {
      var day = visible[index];
      var value = day.delta / 100;
      var barX = pad.left + band * index + band / 2;
      var pointY = yAt(value);
      if (value >= 0) pointY = yAt(value);
      hoverLine.setAttribute('x1', round2(barX));
      hoverLine.setAttribute('x2', round2(barX));
      hoverLine.classList.add('is-visible');
      Array.prototype.forEach.call(bars, function (bar) {
        bar.classList.toggle('dim', Number(bar.getAttribute('data-index')) !== index);
      });
      var comps = [];
      if (day.income > 0) comps.push('<span class="comp-up">收入 +' + escapeHTML(formatBase(day.income)) + '</span>');
      if (day.expense > 0) comps.push('<span class="comp-down">支出 −' + escapeHTML(formatBase(day.expense)) + '</span>');
      if (Math.abs(day.adjust) >= 1) comps.push('<span>余额校准 ' + escapeHTML(formatSignedBase(day.adjust)) + '</span>');
      if (!comps.length) comps.push('<span>当日无明细</span>');
      var color = day.delta > 0 ? 'var(--up)' : (day.delta < 0 ? 'var(--down)' : 'inherit');
      tip.innerHTML = '<div class="tt-date">' + escapeHTML(fullDateCN(day.date)) + '</div>' +
        '<div class="tt-value" style="color:' + color + '">' + (day.delta === 0 ? '持平' : escapeHTML(formatSignedBase(day.delta))) + '</div>' +
        '<div class="tt-delta">较前一天</div>' +
        '<div class="tt-comps">' + comps.join('') + '</div>';
      tip.classList.add('is-visible');
      tip.classList.toggle('below', pointY < 88);
      tip.style.left = clamp(barX, 102, width - 102) + 'px';
      tip.style.top = Math.min(pointY, y0) + 'px';
    }

    function nearestIndex(clientX) {
      var rect = svgEl.getBoundingClientRect();
      var localX = clientX - rect.left;
      var ratio = (localX - pad.left) / innerW;
      return clamp(Math.floor(ratio * n), 0, n - 1);
    }

    svgEl.addEventListener('pointermove', function (event) {
      showHover(nearestIndex(event.clientX));
    });
    svgEl.addEventListener('pointerdown', function (event) {
      showHover(nearestIndex(event.clientX));
    });
    svgEl.addEventListener('pointerleave', hideHover);
    svgEl.addEventListener('pointercancel', hideHover);
    svgEl.style.touchAction = 'pan-y';
  }

  function renderDonut() {
    var host = els.donutChart;
    if (!host) return;
    host.innerHTML = '';
    var baseName = baseCurrencyInfo().name;
    if (els.donutSub) els.donutSub.textContent = monthCN(cachedLedger.today) + ' · ' + baseName;
    var list = cachedLedger.expenseList.slice();
    if (!list.length) {
      host.appendChild(makeDonutEmpty('本月还没有支出', '记一笔支出，就能看到分类占比。'));
      return;
    }
    var total = list.reduce(function (sum, item) { return sum + item.amount; }, 0);
    if (total <= 0) {
      host.appendChild(makeDonutEmpty('本月还没有支出', '记一笔支出，就能看到分类占比。'));
      return;
    }
    var top = list.slice(0, 5);
    if (list.length > 5) {
      var used = top.reduce(function (sum, item) { return sum + item.amount; }, 0);
      top.push({
        id: 'rest',
        name: '其他分类',
        color: '#8b8577',
        amount: Math.max(0, total - used)
      });
    }
    var size = 160;
    var radius = 58;
    var circumference = 2 * Math.PI * radius;
    var offset = 0;
    var segments = [];
    top.forEach(function (item, index) {
      var fraction = item.amount / total;
      var length = fraction * circumference;
      var gap = top.length > 1 ? Math.min(2.6, length * 0.35) : 0;
      var visibleLength = Math.max(1, length - gap);
      var percent = Math.round(fraction * 100);
      segments.push({
        html: '<circle class="donut-seg" data-index="' + index + '" cx="' + (size / 2) + '" cy="' + (size / 2) + '" r="' + radius + '" fill="none" stroke="' + item.color + '" stroke-width="17" stroke-dasharray="' + round2(visibleLength) + ' ' + round2(circumference - visibleLength) + '" stroke-dashoffset="' + round2(-offset) + '" transform="rotate(-90 ' + (size / 2) + ' ' + (size / 2) + ')"><title>' + escapeHTML(item.name + ' ' + formatBase(item.amount) + ' · ' + percent + '%') + '</title></circle>',
        percent: percent,
        item: item
      });
      offset += length;
    });
    var centerAmount = baseCurrencyInfo().symbol + formatCompactNumber(total / 100);
    var legend = top.map(function (item, index) {
      var percent = segments[index].percent;
      return '<li data-seg="' + index + '"><span class="swatch" style="background:' + item.color + '"></span><span class="name">' + escapeHTML(item.name) + '</span><span class="val">' + escapeHTML(formatBase(item.amount)) + ' · ' + percent + '%</span></li>';
    }).join('');

    var wrap = document.createElement('div');
    wrap.className = 'donut-layout';
    wrap.innerHTML = '<div class="donut-figure" aria-hidden="true">' +
      '<svg viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle class="donut-track" cx="' + (size / 2) + '" cy="' + (size / 2) + '" r="' + radius + '" fill="none" stroke-width="17"/>' +
      segments.map(function (segment) { return segment.html; }).join('') +
      '</svg>' +
      '<div class="donut-center"><strong title="' + escapeHTML(formatBase(total)) + '">' + escapeHTML(centerAmount) + '</strong><span>本月支出</span></div>' +
      '</div>' +
      '<ul class="donut-legend">' + legend + '</ul>';
    host.appendChild(wrap);

    var layout = wrap;
    var segEls = wrap.querySelectorAll('.donut-seg');
    var legendItems = wrap.querySelectorAll('.donut-legend li');
    Array.prototype.forEach.call(legendItems, function (item) {
      item.addEventListener('mouseenter', function () {
        var index = Number(item.getAttribute('data-seg'));
        layout.classList.add('is-hovering');
        Array.prototype.forEach.call(segEls, function (seg, segIndex) {
          seg.classList.toggle('is-hover', segIndex === index);
        });
      });
      item.addEventListener('mouseleave', function () {
        layout.classList.remove('is-hovering');
        Array.prototype.forEach.call(segEls, function (seg) { seg.classList.remove('is-hover'); });
      });
    });
  }

  function renderCharts() {
    renderTrendChart();
    renderDeltaChart();
    renderDonut();
  }

  function scheduleChartRender() {
    if (chartFrame) return;
    chartFrame = requestAnimationFrame(function () {
      chartFrame = 0;
      renderCharts();
    });
  }

var els = {};
  var ui = {
    type: 'expense',
    currency: 'CNY',
    categoryId: 'food',
    editingId: null,
    range: 30,
    filterType: 'all',
    filterCurrency: 'all',
    visibleLimit: 20,
    lastCategory: { expense: 'food', income: 'salary' },
    rateDraft: null,
    lastFocused: null,
    modalCloseTimer: 0
  };
  var heroAnimFrame = 0;
  var heroAnimBase = null;
  var heroAnimValue = 0;
  var chartFrame = 0;

  var EDIT_ICON = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M12.9 3.9l3.2 3.2M4 16l.9-4.4L13.8 2.7a1.6 1.6 0 012.2 0l1.3 1.3a1.6 1.6 0 010 2.2L8.4 15.1 4 16z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var TRASH_ICON = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 6h12M8 6V4.5h4V6m-6 0l.7 9.1a1.4 1.4 0 001.4 1.4h3.8a1.4 1.4 0 001.4-1.4L15 6M8.5 9v4.5M11.5 9v4.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function cacheElements() {
    var ids = [
      'ratePill', 'ratePillText', 'themeBtn', 'settingsBtn', 'storageWarning',
      'heroBaseName', 'heroSymbol', 'heroAmount', 'todayChip', 'monthChip', 'heroStamp',
      'balanceGrid', 'heroInsight', 'heroRateBtn', 'heroAddBtn', 'entryCard', 'entryTitle', 'cancelEditBtn',
      'entryForm', 'typeSeg', 'currencySeg', 'amountInput', 'amountPrefix', 'modeHint',
      'categoryBlock', 'categoryGrid', 'categoryAside', 'dateInput', 'noteInput', 'formError',
      'saveBtn', 'trendSub', 'rangeSeg', 'trendChart', 'deltaChart', 'donutSub', 'donutChart',
      'recordsSub', 'typeFilter', 'currencyFilter', 'monthStrip', 'recordList', 'loadMoreBtn',
      'footSettings', 'toasts', 'settingsModal', 'baseCurrency', 'hkdRate', 'rateMeta',
      'fetchRateBtn', 'openingCNY', 'openingHKD', 'exportJsonBtn', 'exportCsvBtn', 'importBtn',
      'importFile', 'demoBtn', 'clearBtn', 'storageNote', 'settingsError', 'saveSettingsBtn'
    ];
    ids.forEach(function (id) {
      els[id] = document.getElementById(id);
    });
  }

  function formatBalanceMoney(minor, code) {
    var sign = minor < 0 ? '−' : '';
    return sign + formatMoney(minor, code);
  }

  function formatBaseAmount(minor) {
    var sign = minor < 0 ? '−' : '';
    return sign + formatBase(minor);
  }

  function toast(message, options) {
    if (!els.toasts) return;
    options = options || {};
    while (els.toasts.children.length >= 4) {
      els.toasts.removeChild(els.toasts.firstChild);
    }
    var node = document.createElement('div');
    node.className = 'toast';
    var text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    node.appendChild(text);
    var timer = 0;
    var dismissed = false;
    function dismiss(runAction) {
      if (dismissed) return;
      dismissed = true;
      clearTimeout(timer);
      node.classList.remove('is-visible');
      window.setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 220);
      if (runAction && typeof options.onAction === 'function') options.onAction();
    }
    if (options.actionLabel) {
      var action = document.createElement('button');
      action.type = 'button';
      action.className = 'toast-action';
      action.textContent = options.actionLabel;
      action.addEventListener('click', function () { dismiss(true); });
      node.appendChild(action);
    }
    els.toasts.appendChild(node);
    requestAnimationFrame(function () { node.classList.add('is-visible'); });
    timer = window.setTimeout(function () { dismiss(false); }, options.duration || (options.actionLabel ? 6000 : 3200));
  }

  function updateStorageStatus() {
    if (els.storageWarning) els.storageWarning.hidden = storageOK;
    if (!els.storageNote) return;
    if (storageOK) {
      els.storageNote.classList.remove('warn');
      els.storageNote.textContent = '本地存储可用 · 当前保存 ' + state.records.length + ' 条记录。清理浏览器数据前请先导出备份。';
    } else {
      els.storageNote.classList.add('warn');
      els.storageNote.textContent = '本地存储不可用，关闭页面后数据会丢失。请检查浏览器隐私设置，并立即导出备份。';
      if (els.storageWarning) els.storageWarning.hidden = false;
    }
  }

  function saveData() {
    var ok = persistState();
    if (!ok) {
      if (els.storageWarning) els.storageWarning.hidden = false;
      toast('本地保存失败，请立即导出备份', { duration: 6000 });
    }
    updateStorageStatus();
    return ok;
  }

  function setHeroNumber(minor) {
    var value = Math.round(minor);
    var sign = value < 0 ? '−' : '';
    els.heroAmount.textContent = sign + numberFmt.format(Math.abs(value) / 100);
  }

  function animateHero(target) {
    var baseCode = state.settings.baseCurrency;
    if (heroAnimBase !== baseCode) {
      heroAnimBase = baseCode;
      heroAnimValue = 0;
      if (heroAnimFrame) cancelAnimationFrame(heroAnimFrame);
      heroAnimFrame = 0;
    }
    if (heroAnimFrame) {
      cancelAnimationFrame(heroAnimFrame);
      heroAnimFrame = 0;
    }
    var start = heroAnimValue;
    if (REDUCED_MOTION || Math.abs(target - start) < 1) {
      heroAnimValue = target;
      setHeroNumber(target);
      return;
    }
    var startedAt = 0;
    var change = target - start;
    function step(now) {
      if (!startedAt) startedAt = now;
      var progress = Math.min(1, (now - startedAt) / 540);
      var eased = 1 - Math.pow(1 - progress, 3);
      heroAnimValue = start + change * eased;
      setHeroNumber(heroAnimValue);
      if (progress < 1) {
        heroAnimFrame = requestAnimationFrame(step);
      } else {
        heroAnimValue = target;
        setHeroNumber(target);
        heroAnimFrame = 0;
      }
    }
    heroAnimFrame = requestAnimationFrame(step);
  }

  function renderHero() {
    var base = baseCurrencyInfo();
    els.heroBaseName.textContent = base.name;
    els.heroSymbol.textContent = base.symbol;
    animateHero(cachedLedger.currentTotal);

    var today = cachedLedger.todayDelta;
    var month = cachedLedger.monthDelta;
    var monthBaseline = cachedLedger.totalBeforeMonth;
    var monthPercent = monthBaseline > 0 ? (month / monthBaseline) * 100 : null;
    renderDeltaChip(els.todayChip, '今日', today, null);
    renderDeltaChip(els.monthChip, '本月变化', month, monthPercent);
    if (els.monthChip) els.monthChip.title = '本月净资产变化，包含余额校准';

    els.heroStamp.className = 'hero-stamp ' + (month > 0 ? 'up' : (month < 0 ? 'down' : 'flat'));
    els.heroStamp.textContent = month > 0 ? '↗' : (month < 0 ? '↘' : '→');

    var cells = '';
    ['CNY', 'HKD'].forEach(function (code) {
      var currency = CURRENCIES[code];
      var balance = cachedLedger.currentBalances[code] || 0;
      var isBase = state.settings.baseCurrency === code;
      var sub;
      if (isBase) {
        sub = '主币种';
      } else {
        sub = '≈ ' + formatBaseAmount(convertToBase(balance, code));
        if (code === 'HKD' && state.settings.baseCurrency === 'CNY') {
          sub += ' · 汇率 ' + formatRate(state.settings.rates.HKD);
        }
      }
      cells += '<div class="balance-cell">' +
        '<div class="bc-top"><span class="bc-badge">' + escapeHTML(currency.badge) + '</span><span>' + escapeHTML(currency.name) + ' · ' + code + '</span></div>' +
        '<strong class="bc-value" title="' + escapeHTML(formatMoney(balance, code)) + '">' + escapeHTML(formatBalanceMoney(balance, code)) + '</strong>' +
        '<span class="bc-sub">' + escapeHTML(sub) + '</span>' +
        '</div>';
    });
    els.balanceGrid.innerHTML = cells;
    renderHeroInsight();
    renderRateBits();
  }


  function renderHeroInsight() {
    if (!els.heroInsight) return;
    var cnyBase = convertToBase(cachedLedger.currentBalances.CNY, 'CNY');
    var hkdBase = convertToBase(cachedLedger.currentBalances.HKD, 'HKD');
    var total = cnyBase + hkdBase;
    var positive = total > 0;
    var cnyPct = positive ? clamp((cnyBase / total) * 100, 0, 100) : 50;
    var hkdPct = positive ? 100 - cnyPct : 50;
    var caption = '还没有资产数据';
    if (positive) {
      caption = '<span class="mix-label"><i class="mix-dot cny"></i>人民币 ' + Math.round(cnyPct) + '%</span>' +
        '<span class="mix-label"><i class="mix-dot hkd"></i>港币 ' + Math.round(hkdPct) + '%</span>';
    } else if (total < 0) {
      caption = '净资产为负';
    } else if (cachedLedger.recordCount > 0 || cachedLedger.openingTotal !== 0) {
      caption = '净资产为 0';
    }
    var income = cachedLedger.monthIncome;
    var expense = cachedLedger.monthExpense;
    var net = income - expense;
    var incomeText = income > 0 ? '+' + formatBase(income) : formatBase(0);
    var expenseText = expense > 0 ? '−' + formatBase(expense) : formatBase(0);
    var netText = net === 0 ? formatBase(0) : formatSignedBase(net);
    els.heroInsight.innerHTML = '<div class="insight-head">' +
        '<span class="insight-title">资产构成</span>' +
        '<span class="insight-caption">' + caption + '</span>' +
      '</div>' +
      '<div class="mix-bar' + (positive ? '' : ' is-empty') + '" aria-hidden="true">' +
        '<span class="mix-cny" style="width:' + round2(cnyPct) + '%"></span>' +
        '<span class="mix-hkd" style="width:' + round2(hkdPct) + '%"></span>' +
      '</div>' +
      '<div class="insight-month">' +
        '<div class="im-item"><span>本月收入</span><strong class="pos">' + escapeHTML(incomeText) + '</strong></div>' +
        '<div class="im-item"><span>本月支出</span><strong class="neg">' + escapeHTML(expenseText) + '</strong></div>' +
        '<div class="im-item"><span>本月结余</span><strong class="' + (net > 0 ? 'pos' : (net < 0 ? 'neg' : '')) + '">' + escapeHTML(netText) + '</strong></div>' +
      '</div>';
  }

  function renderDeltaChip(element, label, value, percent) {
    if (!element) return;
    element.className = 'delta-chip ' + (value > 0 ? 'up' : (value < 0 ? 'down' : 'flat'));
    var arrow = value > 0 ? '↑' : (value < 0 ? '↓' : '→');
    var amountText = value === 0 ? formatBase(0) : formatSignedBase(value);
    var percentText = '';
    if (percent !== null && isFinite(percent) && Math.abs(percent) >= 0.05) {
      var percentLabel = (percent >= 0 ? '+' : '−') + Math.abs(percent).toFixed(1) + '%';
      percentText = ' <span class="chip-pct">（' + percentLabel + '）</span>';
    }
    element.innerHTML = '<span class="arrow">' + arrow + '</span><span>' + escapeHTML(label + ' ' + amountText) + '</span>' + percentText;
  }

  function rateRelationText() {
    var rate = Number(state.settings.rates.HKD) || DEFAULT_HKD_RATE;
    if (state.settings.baseCurrency === 'HKD') {
      return '1 CNY ≈ HK$' + formatRate(1 / rate);
    }
    return '1 HKD ≈ ¥' + formatRate(rate);
  }

  function renderRateBits() {
    if (els.ratePillText) els.ratePillText.textContent = rateRelationText();
    if (els.ratePill) {
      var source = state.settings.ratesSource || '默认参考汇率';
      var updated = state.settings.ratesUpdatedAt ? formatDateTime(state.settings.ratesUpdatedAt) + ' 更新' : '默认参考值';
      els.ratePill.title = '查看汇率设置 · ' + source + ' · ' + updated;
    }
    if (els.heroRateBtn) {
      var suffix = state.settings.ratesUpdatedAt ? '已更新' : '参考汇率';
      els.heroRateBtn.textContent = rateRelationText() + ' · ' + suffix;
      els.heroRateBtn.title = '点击设置汇率 · ' + (state.settings.ratesSource || '默认参考汇率');
    }
  }

  function renderMonthStrip() {
    if (!els.monthStrip) return;
    var income = cachedLedger.monthIncome;
    var expense = cachedLedger.monthExpense;
    var net = income - expense;
    var expenseText = expense > 0 ? '−' + formatBase(expense) : formatBase(0);
    var incomeText = income > 0 ? '+' + formatBase(income) : formatBase(0);
    var netText = net === 0 ? formatBase(0) : formatSignedBase(net);
    els.monthStrip.innerHTML =
      '<div class="month-stat"><span>本月收入</span><strong class="pos">' + escapeHTML(incomeText) + '</strong></div>' +
      '<div class="month-stat"><span>本月支出</span><strong class="neg">' + escapeHTML(expenseText) + '</strong></div>' +
      '<div class="month-stat"><span>本月结余</span><strong class="' + (net > 0 ? 'pos' : (net < 0 ? 'neg' : '')) + '">' + escapeHTML(netText) + '</strong></div>' +
      '<div class="month-stat"><span>本月记账</span><strong>' + cachedLedger.monthCount + ' 笔</strong></div>';
  }

  function recordRowHTML(record) {
    var category = record.kind === 'balance' ? BALANCE_CATEGORY : (getCategory(record.category) || fallbackCategory(record.kind));
    var currency = CURRENCIES[record.currency];
    var converted = convertToBase(record.amount, record.currency);
    var foreign = record.currency !== state.settings.baseCurrency;
    var title = escapeHTML(category.name);
    var tags = '';
    if (record.kind === 'balance') tags += '<span class="balance-tag">余额</span>';
    var note;
    if (record.note) {
      note = record.note;
    } else if (record.kind === 'balance') {
      note = currency.name + '账户余额';
    } else {
      note = currency.name + (record.kind === 'income' ? '收入' : '支出');
    }
    var amountHTML;
    if (record.kind === 'balance') {
      amountHTML = '<strong class="neutral">' + escapeHTML(formatBalanceMoney(record.amount, record.currency)) + '</strong>' +
        '<small>' + (foreign ? '≈ ' + escapeHTML(formatBaseAmount(converted)) : '账户余额') + '</small>';
    } else {
      var cls = record.kind === 'income' ? 'pos' : 'neg';
      var signed = record.kind === 'income' ? record.amount : -record.amount;
      var small = '';
      if (foreign) {
        small = '≈ ' + escapeHTML(formatSignedBase(record.kind === 'income' ? converted : -converted));
      }
      amountHTML = '<strong class="' + cls + '">' + escapeHTML(formatSignedMoney(signed, record.currency)) + '</strong>' +
        (small ? '<small>' + small + '</small>' : '');
    }
    var editingClass = ui.editingId === record.id ? ' is-editing' : '';
    var safeId = escapeHTML(record.id);
    return '<div class="record-row' + editingClass + '" data-record-id="' + safeId + '">' +
      '<span class="record-icon" style="background:' + hexToRgba(category.color, 0.13) + '">' + category.emoji + '</span>' +
      '<div class="record-main">' +
        '<div class="record-title"><span>' + title + '</span>' + tags + '</div>' +
        '<div class="record-note" title="' + escapeHTML(note) + '">' + escapeHTML(note) + '</div>' +
      '</div>' +
      '<div class="record-amount">' + amountHTML + '</div>' +
      '<div class="record-actions">' +
        '<button type="button" class="icon-mini" data-action="edit" data-id="' + safeId + '" title="编辑记录" aria-label="编辑记录">' + EDIT_ICON + '</button>' +
        '<button type="button" class="icon-mini danger" data-action="delete" data-id="' + safeId + '" title="删除记录" aria-label="删除记录">' + TRASH_ICON + '</button>' +
      '</div>' +
      '</div>';
  }

  function renderRecords() {
    if (!els.recordList) return;
    var total = state.records.length;
    var list = state.records.filter(function (record) {
      if (ui.filterType !== 'all' && record.kind !== ui.filterType) return false;
      if (ui.filterCurrency !== 'all' && record.currency !== ui.filterCurrency) return false;
      return true;
    }).sort(function (a, b) { return -recordCompare(a, b); });
    if (total === 0) {
      els.recordsSub.textContent = '还没有记录';
    } else if (list.length !== total) {
      els.recordsSub.textContent = '筛选出 ' + list.length + ' / ' + total + ' 笔记录';
    } else {
      els.recordsSub.textContent = '共 ' + total + ' 笔记录';
    }

    if (!list.length) {
      if (total === 0) {
        els.recordList.innerHTML = '<div class="empty-state">' +
          '<svg class="empty-art" viewBox="0 0 148 92" fill="none" aria-hidden="true">' +
          '<ellipse cx="74" cy="82" rx="54" ry="5" fill="currentColor" fill-opacity=".08"/>' +
          '<rect x="24" y="17" width="100" height="58" rx="12" stroke="currentColor" stroke-opacity=".22"/>' +
          '<path d="M35 59l15-15 11 8 20-22 20 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".55"/>' +
          '<circle cx="105" cy="32" r="7" fill="currentColor" fill-opacity=".12"/>' +
          '<path d="M102 32h6M105 29v6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
          '</svg>' +
          '<h3>账本还是空的</h3>' +
          '<p>记下今天的第一笔支出或收入；如果已经有存款，建议先填写期初余额。也可以直接载入示例数据看看效果。</p>' +
          '<div class="empty-actions"><button type="button" class="primary-btn small" data-empty-action="focus">记第一笔</button><button type="button" class="soft-btn" data-empty-action="settings">设置期初余额</button><button type="button" class="text-btn" data-empty-action="demo">载入示例数据</button></div>' +
          '</div>';
      } else {
        els.recordList.innerHTML = '<div class="empty-state">' +
          '<h3>没有符合条件的记录</h3>' +
          '<p>换一个筛选条件试试。</p>' +
          '<div class="empty-actions"><button type="button" class="soft-btn" data-empty-action="reset-filters">重置筛选</button></div>' +
          '</div>';
      }
      els.loadMoreBtn.hidden = true;
      return;
    }

    var shown = list.slice(0, ui.visibleLimit);
    var sections = [];
    var currentSection = null;
    shown.forEach(function (record) {
      if (!currentSection || currentSection.date !== record.date) {
        currentSection = { date: record.date, records: [] };
        sections.push(currentSection);
      }
      currentSection.records.push(record);
    });
    var html = sections.map(function (section) {
      var isToday = section.date === cachedLedger.today;
      return '<section class="record-group">' +
        '<div class="record-group-head">' +
          '<div class="record-date">' + escapeHTML(monthDayCN(section.date)) +
            '<span class="weekday">' + escapeHTML(weekdayCN(section.date)) + '</span>' +
            (isToday ? '<span class="today-tag">今天</span>' : '') +
          '</div>' +
          '<span class="record-count">' + section.records.length + ' 笔</span>' +
        '</div>' +
        section.records.map(recordRowHTML).join('') +
        '</section>';
    }).join('');
    els.recordList.innerHTML = html;
    els.loadMoreBtn.hidden = shown.length >= list.length;
    if (!els.loadMoreBtn.hidden) {
      els.loadMoreBtn.textContent = '加载更多（剩余 ' + (list.length - shown.length) + ' 笔）';
    }
  }

  function syncTypeButtons() {
    Array.prototype.forEach.call(els.typeSeg.querySelectorAll('button'), function (button) {
      var active = button.getAttribute('data-type') === ui.type;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncCurrencyButtons() {
    Array.prototype.forEach.call(els.currencySeg.querySelectorAll('button'), function (button) {
      var active = button.getAttribute('data-currency') === ui.currency;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncCategorySelection() {
    if (!els.categoryGrid) return;
    Array.prototype.forEach.call(els.categoryGrid.querySelectorAll('button'), function (button) {
      var active = button.getAttribute('data-category') === ui.categoryId;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function renderCategoryGrid() {
    if (!els.categoryGrid) return;
    var type = ui.type === 'income' ? 'income' : 'expense';
    var list = categoriesFor(type);
    var hasCurrent = list.some(function (item) { return item.id === ui.categoryId; });
    if (!hasCurrent) ui.categoryId = list[0].id;
    els.categoryGrid.innerHTML = list.map(function (category) {
      var active = category.id === ui.categoryId;
      return '<button type="button" class="cat-chip' + (active ? ' is-active' : '') + '" data-category="' + category.id + '" aria-pressed="' + (active ? 'true' : 'false') + '">' +
        '<span class="emoji">' + category.emoji + '</span><span>' + escapeHTML(category.name) + '</span></button>';
    }).join('');
    els.categoryBlock.hidden = ui.type === 'balance';
    els.categoryAside.textContent = type === 'income' ? '收入分类' : '支出分类';
  }

  function updateModeHint() {
    if (!els.modeHint) return;
    var hint = '';
    var tone = '';
    var currency = CURRENCIES[ui.currency];
    if (ui.type === 'balance') {
      if (ui.editingId) {
        hint = '修改余额后，系统会自动重新计算这段期间的差额。';
      } else {
        var raw = els.amountInput.value;
        var amount = parseAmount(raw, false);
        if (amount !== null) {
          var previous = cachedLedger.currentBalances[ui.currency] || 0;
          var diff = amount - previous;
          if (diff === 0) {
            hint = '当前 ' + formatBalanceMoney(previous, ui.currency) + '，保存后余额不变。';
          } else {
            hint = '当前 ' + formatBalanceMoney(previous, ui.currency) + '，记录后' + (diff > 0 ? '增加 ' : '减少 ') + formatMoney(diff, ui.currency) + '。';
            tone = diff > 0 ? 'is-positive' : 'is-negative';
          }
        } else {
          hint = '填写该币种当前的总余额，系统会自动和上次记录对比。';
        }
      }
    } else if (ui.type === 'expense') {
      hint = '记录一笔' + currency.name + '花销，净资产会相应减少。';
    } else {
      hint = '记录一笔' + currency.name + '收入，净资产会相应增加。';
    }
    els.modeHint.textContent = hint;
    els.modeHint.className = 'field-hint' + (tone ? ' ' + tone : '');
  }

  function syncFormShell() {
    syncTypeButtons();
    syncCurrencyButtons();
    var currency = CURRENCIES[ui.currency];
    els.amountPrefix.textContent = currency.symbol;
    els.amountInput.setAttribute('aria-label', currency.name + (ui.type === 'balance' ? '账户余额' : '金额'));
    els.amountInput.placeholder = ui.type === 'balance' ? '当前总余额' : '0.00';
    els.categoryBlock.hidden = ui.type === 'balance';
    els.categoryAside.textContent = ui.type === 'income' ? '收入分类' : '支出分类';
    updateModeHint();
  }

  function focusEntry() {
    if (!els.entryCard) return;
    els.entryCard.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', block: 'center' });
    window.setTimeout(function () {
      if (els.amountInput) els.amountInput.focus({ preventScroll: true });
    }, REDUCED_MOTION ? 0 : 350);
  }

function renderAll() {
    cachedLedger = computeLedger();
    renderHero();
    renderCharts();
    renderMonthStrip();
    renderRecords();
    renderRateBits();
    updateStorageStatus();
  }

  function syncRangeButtons() {
    if (!els.rangeSeg) return;
    Array.prototype.forEach.call(els.rangeSeg.querySelectorAll('button'), function (button) {
      var active = Number(button.getAttribute('data-range')) === ui.range;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncFilterControls() {
    if (els.typeFilter) {
      Array.prototype.forEach.call(els.typeFilter.querySelectorAll('button'), function (button) {
        var active = button.getAttribute('data-filter') === ui.filterType;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
    if (els.currencyFilter) els.currencyFilter.value = ui.filterCurrency;
  }

  function resetFilters() {
    ui.filterType = 'all';
    ui.filterCurrency = 'all';
    ui.visibleLimit = 20;
    syncFilterControls();
    renderRecords();
  }

  function setType(nextType) {
    if (!TYPE_LABELS[nextType]) return;
    if (ui.type !== 'balance' && ui.categoryId) {
      ui.lastCategory[ui.type] = ui.categoryId;
    }
    ui.type = nextType;
    if (nextType !== 'balance') {
      var preferred = ui.lastCategory[nextType];
      var list = categoriesFor(nextType);
      var exists = list.some(function (category) { return category.id === preferred; });
      ui.categoryId = exists ? preferred : list[0].id;
    }
    syncFormShell();
    renderCategoryGrid();
    updateModeHint();
  }

  function setCurrency(nextCurrency) {
    if (!CURRENCIES[nextCurrency]) return;
    ui.currency = nextCurrency;
    syncFormShell();
  }

  function beginEdit(id) {
    var record = null;
    for (var i = 0; i < state.records.length; i++) {
      if (state.records[i].id === id) {
        record = state.records[i];
        break;
      }
    }
    if (!record) return;
    ui.editingId = record.id;
    ui.type = record.kind;
    ui.currency = record.currency;
    if (record.kind !== 'balance') {
      ui.categoryId = record.category;
      ui.lastCategory[record.kind] = record.category;
    }
    els.amountInput.value = (record.amount / 100).toFixed(2);
    els.dateInput.value = record.date;
    els.noteInput.value = record.note || '';
    els.entryTitle.textContent = '编辑记录';
    els.saveBtn.textContent = '保存修改';
    els.cancelEditBtn.hidden = false;
    els.formError.textContent = '';
    syncFormShell();
    renderCategoryGrid();
    updateModeHint();
    els.entryCard.classList.add('is-editing');
    els.entryCard.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth', block: 'center' });
    window.setTimeout(function () {
      els.amountInput.focus({ preventScroll: true });
      if (els.amountInput.select) els.amountInput.select();
    }, REDUCED_MOTION ? 30 : 360);
    renderRecords();
  }

  function resetForm() {
    ui.editingId = null;
    els.amountInput.value = '';
    els.noteInput.value = '';
    els.dateInput.value = todayISO();
    els.dateInput.max = todayISO();
    els.formError.textContent = '';
    els.entryTitle.textContent = '记一笔';
    els.saveBtn.textContent = '保存记录';
    els.cancelEditBtn.hidden = true;
    els.entryCard.classList.remove('is-editing');
    syncFormShell();
    renderCategoryGrid();
  }

  function submitEntry() {
    els.formError.textContent = '';
    var amount = parseAmount(els.amountInput.value, false);
    if (amount === null) {
      els.formError.textContent = '请输入有效金额，最多保留两位小数。';
      els.amountInput.focus();
      return;
    }
    if (ui.type === 'balance') {
      if (amount < 0) {
        els.formError.textContent = '余额不能为负数。';
        els.amountInput.focus();
        return;
      }
    } else if (amount <= 0) {
      els.formError.textContent = '金额需要大于 0。';
      els.amountInput.focus();
      return;
    }
    var date = els.dateInput.value;
    if (!isValidISODate(date)) {
      els.formError.textContent = '请选择有效日期。';
      els.dateInput.focus();
      return;
    }
    if (date > todayISO()) {
      els.formError.textContent = '不能记录未来的日期。';
      els.dateInput.focus();
      return;
    }
    var category = ui.type === 'balance' ? 'balance' : ui.categoryId;
    if (ui.type !== 'balance' && !getCategory(category)) {
      els.formError.textContent = '请选择一个分类。';
      return;
    }
    var note = String(els.noteInput.value || '').trim().slice(0, 40);
    var wasEditing = !!ui.editingId;
    if (wasEditing) {
      var existing = null;
      for (var i = 0; i < state.records.length; i++) {
        if (state.records[i].id === ui.editingId) {
          existing = state.records[i];
          break;
        }
      }
      if (!existing) {
        els.formError.textContent = '这条记录已经不存在了。';
        resetForm();
        renderAll();
        return;
      }
      existing.date = date;
      existing.kind = ui.type;
      existing.currency = ui.currency;
      existing.amount = amount;
      existing.category = category;
      existing.note = note;
    } else {
      state.records.push({
        id: uid(),
        date: date,
        kind: ui.type,
        currency: ui.currency,
        amount: amount,
        category: category,
        note: note,
        createdAt: Date.now()
      });
    }
    saveData();
    resetForm();
    renderAll();
    toast(wasEditing ? '记录已更新' : '已记一笔');
    if (window.innerWidth > 900) {
      window.setTimeout(function () { els.amountInput.focus(); }, 30);
    }
  }

  function deleteRecord(id) {
    var index = -1;
    for (var i = 0; i < state.records.length; i++) {
      if (state.records[i].id === id) {
        index = i;
        break;
      }
    }
    if (index < 0) return;
    var removed = state.records[index];
    var wasEditing = ui.editingId === id;
    state.records.splice(index, 1);
    if (wasEditing) resetForm();
    saveData();
    renderAll();
    var category = removed.kind === 'balance' ? BALANCE_CATEGORY : getCategory(removed.category);
    toast('已删除「' + (category ? category.name : '记录') + '」', {
      actionLabel: '撤销',
      duration: 6500,
      onAction: function () {
        state.records.splice(Math.min(index, state.records.length), 0, removed);
        saveData();
        resetForm();
        renderAll();
        toast('已恢复删除的记录');
      }
    });
  }

  function updateThemeButton() {
    if (!els.themeBtn) return;
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var label = dark ? '切换到浅色主题' : '切换到深色主题';
    els.themeBtn.title = label;
    els.themeBtn.setAttribute('aria-label', label);
  }

  function toggleTheme() {
    var dark = document.documentElement.getAttribute('data-theme') === 'dark';
    var next = dark ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    updateThemeButton();
  }

  function updateRateMeta(customText) {
    if (!els.rateMeta) return;
    if (customText) {
      els.rateMeta.textContent = customText;
      return;
    }
    if (ui.rateDraft && ui.rateDraft.updatedAt) {
      els.rateMeta.textContent = formatDateTime(ui.rateDraft.updatedAt) + ' 更新 · ' + (ui.rateDraft.source || '手动设置');
    } else {
      els.rateMeta.textContent = '当前为默认参考汇率，可手动填写或自动获取。';
    }
  }

  function populateSettingsForm() {
    els.baseCurrency.value = state.settings.baseCurrency;
    els.hkdRate.value = formatRate(state.settings.rates.HKD);
    els.openingCNY.value = (state.opening.balances.CNY / 100).toFixed(2);
    els.openingHKD.value = (state.opening.balances.HKD / 100).toFixed(2);
    ui.rateDraft = {
      value: Number(state.settings.rates.HKD) || DEFAULT_HKD_RATE,
      source: state.settings.ratesSource || '默认参考汇率',
      updatedAt: state.settings.ratesUpdatedAt || null
    };
    updateRateMeta();
    els.settingsError.textContent = '';
    els.fetchRateBtn.disabled = false;
    els.fetchRateBtn.textContent = '自动获取实时汇率';
    updateStorageStatus();
  }

  function openSettings(focusRate) {
    if (!els.settingsModal) return;
    clearTimeout(ui.modalCloseTimer);
    var wasOpen = els.settingsModal.classList.contains('is-open');
    if (!wasOpen) {
      populateSettingsForm();
      els.settingsModal.hidden = false;
      els.settingsModal.classList.remove('is-open');
      ui.lastFocused = document.activeElement;
      document.body.classList.add('modal-open');
      requestAnimationFrame(function () {
        els.settingsModal.classList.add('is-open');
      });
    }
    window.setTimeout(function () {
      if (els.settingsModal.hidden) return;
      if (focusRate) els.hkdRate.focus();
      else els.baseCurrency.focus();
    }, REDUCED_MOTION ? 20 : 250);
  }

  function closeSettings() {
    if (!els.settingsModal || els.settingsModal.hidden) return;
    els.settingsModal.classList.remove('is-open');
    document.body.classList.remove('modal-open');
    clearTimeout(ui.modalCloseTimer);
    ui.modalCloseTimer = window.setTimeout(function () {
      els.settingsModal.hidden = true;
      if (ui.lastFocused && document.contains(ui.lastFocused)) {
        ui.lastFocused.focus();
      }
    }, REDUCED_MOTION ? 0 : 220);
  }

  function updateRateDraftOnInput() {
    if (!ui.rateDraft) ui.rateDraft = {};
    ui.rateDraft.source = '手动设置';
    ui.rateDraft.updatedAt = new Date().toISOString();
    updateRateMeta('手动填写 · 保存后生效');
    if (els.settingsError) els.settingsError.textContent = '';
  }

  function fetchJSON(url, timeout) {
    return new Promise(function (resolve, reject) {
      var controller = null;
      try {
        if (typeof AbortController !== 'undefined') controller = new AbortController();
      } catch (e) {}
      var settled = false;
      var timer = window.setTimeout(function () {
        if (settled) return;
        settled = true;
        if (controller) controller.abort();
        reject(new Error('timeout'));
      }, timeout);
      fetch(url, controller ? { signal: controller.signal, cache: 'no-store' } : { cache: 'no-store' }).then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      }).then(function (data) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(data);
      }).catch(function (error) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  function fetchHkdRate() {
    if (!window.fetch) {
      els.settingsError.textContent = '当前浏览器不支持网络请求，请手动填写汇率。';
      return;
    }
    if (els.fetchRateBtn.disabled) return;
    var button = els.fetchRateBtn;
    var originalText = button.textContent;
    button.disabled = true;
    button.textContent = '获取中…';
    els.settingsError.textContent = '';
    var providers = [
      {
        name: 'Frankfurter',
        url: 'https://api.frankfurter.dev/v1/latest?base=CNY&symbols=HKD',
        parse: function (data) {
          var hkdPerCny = data && data.rates && Number(data.rates.HKD);
          if (!hkdPerCny || hkdPerCny <= 0) throw new Error('bad data');
          return { rate: 1 / hkdPerCny, date: data.date || '' };
        }
      },
      {
        name: 'ER-API',
        url: 'https://open.er-api.com/v6/latest/CNY',
        parse: function (data) {
          var hkdPerCny = data && data.rates && Number(data.rates.HKD);
          if (!hkdPerCny || hkdPerCny <= 0) throw new Error('bad data');
          return { rate: 1 / hkdPerCny, date: '' };
        }
      }
    ];

    function finish() {
      button.disabled = false;
      button.textContent = originalText;
    }

    function tryProvider(index) {
      if (index >= providers.length) {
        finish();
        els.settingsError.textContent = '获取汇率失败，请检查网络，或直接手动填写。';
        toast('没能获取汇率，请手动填写');
        return;
      }
      var provider = providers[index];
      fetchJSON(provider.url, 8000).then(function (data) {
        var parsed = provider.parse(data);
        if (!isFinite(parsed.rate) || parsed.rate <= 0.01 || parsed.rate >= 100) throw new Error('bad rate');
        finish();
        if (els.settingsModal.hidden) return;
        ui.rateDraft = {
          value: parsed.rate,
          source: provider.name + ' 自动汇率',
          updatedAt: new Date().toISOString()
        };
        els.hkdRate.value = formatRate(parsed.rate);
        els.settingsError.textContent = '';
        updateRateMeta('已获取' + (parsed.date ? ' ' + parsed.date + ' ' : '') + '汇率 · 保存后生效');
        toast('汇率已获取，记得保存设置');
      }).catch(function () {
        tryProvider(index + 1);
      });
    }

    tryProvider(0);
  }

  function saveSettings() {
    els.settingsError.textContent = '';
    var rateText = String(els.hkdRate.value || '').trim().replace(/,/g, '');
    var rate = Number(rateText);
    if (!rateText || !isFinite(rate) || rate <= 0.01 || rate >= 100) {
      els.settingsError.textContent = '汇率需要是 0.01 到 100 之间的数字。';
      els.hkdRate.focus();
      return;
    }
    function readOpening(input) {
      var raw = String(input.value || '').trim();
      if (!raw) return 0;
      return parseAmount(raw, true);
    }
    var cny = readOpening(els.openingCNY);
    var hkd = readOpening(els.openingHKD);
    if (cny === null || hkd === null) {
      els.settingsError.textContent = '期初余额格式不正确，最多保留两位小数。';
      (cny === null ? els.openingCNY : els.openingHKD).focus();
      return;
    }
    var nextBase = els.baseCurrency.value === 'HKD' ? 'HKD' : 'CNY';
    rate = Math.round(rate * 10000) / 10000;
    var oldRate = Number(state.settings.rates.HKD) || DEFAULT_HKD_RATE;
    var rateChanged = Math.abs(rate - oldRate) > 0.000000001;
    state.settings.rates = { CNY: 1, HKD: rate };
    state.settings.baseCurrency = nextBase;
    state.opening.balances = { CNY: cny, HKD: hkd };
    if (rateChanged) {
      state.settings.ratesUpdatedAt = (ui.rateDraft && ui.rateDraft.updatedAt) || new Date().toISOString();
      var source = ui.rateDraft && ui.rateDraft.source;
      state.settings.ratesSource = source && source !== '默认参考汇率' ? source : '手动设置';
    }
    saveData();
    ui.rateDraft = null;
    renderAll();
    closeSettings();
    toast('设置已保存');
  }

function downloadFile(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    window.setTimeout(function () {
      if (anchor.parentNode) anchor.parentNode.removeChild(anchor);
      URL.revokeObjectURL(url);
    }, 1200);
  }

  function exportJSON() {
    var payload = {
      app: '财产簿',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: clone(state.settings),
      opening: clone(state.opening),
      records: state.records.slice().sort(recordCompare)
    };
    downloadFile('财产簿-备份-' + todayISO() + '.json', JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    toast('完整备份已导出');
  }

  function csvEscape(value) {
    var text = String(value == null ? '' : value);
    if (/[",\n\r]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function exportCSV() {
    var base = baseCurrencyInfo();
    var rows = [['日期', '类型', '币种', '金额', '分类', '备注', '折合' + base.name]];
    state.records.slice().sort(recordCompare).forEach(function (record) {
      var category = record.kind === 'balance' ? BALANCE_CATEGORY : (getCategory(record.category) || fallbackCategory(record.kind));
      var amount = (record.amount / 100).toFixed(2);
      if (record.kind === 'expense') amount = '-' + amount;
      var converted = (convertToBase(record.amount, record.currency) / 100).toFixed(2);
      rows.push([
        record.date,
        TYPE_LABELS[record.kind],
        record.currency,
        amount,
        category.name,
        record.note || '',
        converted
      ]);
    });
    var csv = rows.map(function (row) {
      return row.map(csvEscape).join(',');
    }).join('\r\n');
    downloadFile('财产簿-明细-' + todayISO() + '.csv', String.fromCharCode(65279) + csv, 'text/csv;charset=utf-8');
    toast('CSV 明细已导出');
  }

  function handleImportFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      els.settingsError.textContent = '文件太大，请选择 8MB 以内的备份文件。';
      els.importFile.value = '';
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var payload = JSON.parse(String(reader.result || ''));
        if (!payload || typeof payload !== 'object' || !Array.isArray(payload.records)) {
          throw new Error('invalid');
        }
        var next = normalizeState(payload);
        if (payload.records.length > 0 && next.records.length === 0) {
          throw new Error('invalid records');
        }
        var hasData = state.records.length > 0 || state.opening.balances.CNY !== 0 || state.opening.balances.HKD !== 0;
        if (hasData && !window.confirm('导入会覆盖当前数据和期初余额，继续吗？')) {
          return;
        }
        var previous = clone(state);
        state = next;
        ui.editingId = null;
        saveData();
        resetForm();
        ui.filterType = 'all';
        ui.filterCurrency = 'all';
        ui.visibleLimit = 20;
        syncFilterControls();
        ui.rateDraft = null;
        renderAll();
        closeSettings();
        toast('已导入 ' + next.records.length + ' 条记录', {
          actionLabel: '撤销',
          duration: 8000,
          onAction: function () {
            state = previous;
            saveData();
            resetForm();
            renderAll();
            toast('已恢复之前的数据');
          }
        });
      } catch (error) {
        els.settingsError.textContent = '导入失败：请选择财产簿导出的 JSON 备份文件。';
        toast('导入失败，文件格式不对');
      } finally {
        els.importFile.value = '';
      }
    };
    reader.onerror = function () {
      els.settingsError.textContent = '读取文件失败，请重试。';
      els.importFile.value = '';
    };
    reader.readAsText(file, 'utf-8');
  }

  function buildDemoState() {
    var next = createDefaultState();
    next.settings.baseCurrency = state.settings.baseCurrency;
    next.settings.rates = { CNY: 1, HKD: Number(state.settings.rates.HKD) || DEFAULT_HKD_RATE };
    next.settings.ratesUpdatedAt = state.settings.ratesUpdatedAt;
    next.settings.ratesSource = state.settings.ratesSource;
    next.opening.balances = { CNY: 860000, HKD: 4200000 };
    var base = todayISO();
    var seq = 0;
    function add(offset, kind, currency, amount, category, note, minutes) {
      seq += 1;
      var date = addDaysISO(base, offset);
      var createdAt;
      if (offset === 0) {
        createdAt = Date.now() - Math.max(1, 50 - seq) * 60000;
      } else {
        createdAt = isoToDate(date).getTime() + (minutes || 600) * 60000 + seq;
      }
      next.records.push({
        id: 'demo_' + seq,
        date: date,
        kind: kind,
        currency: currency,
        amount: Math.round(amount * 100),
        category: kind === 'balance' ? 'balance' : category,
        note: note || '',
        createdAt: createdAt
      });
    }
    add(-42, 'expense', 'CNY', 38, 'food', '早餐与咖啡', 8 * 60);
    add(-41, 'income', 'CNY', 18500, 'salary', '月薪到账', 9 * 60);
    add(-40, 'expense', 'CNY', 128, 'food', '朋友聚餐', 19 * 60);
    add(-38, 'expense', 'HKD', 268, 'shopping', '书店与杂货', 15 * 60);
    add(-36, 'balance', 'HKD', 46000, 'balance', '更新港币账户余额', 21 * 60);
    add(-35, 'expense', 'CNY', 68, 'transport', '地铁与打车', 18 * 60);
    add(-33, 'income', 'HKD', 5200, 'side', '设计外快', 11 * 60);
    add(-31, 'expense', 'HKD', 1580, 'housing', '房租', 10 * 60);
    add(-29, 'expense', 'CNY', 258, 'shopping', '日用品补货', 14 * 60);
    add(-27, 'expense', 'CNY', 46, 'food', '午餐', 12 * 60);
    add(-24, 'expense', 'HKD', 320, 'food', '周末早午餐', 11 * 60);
    add(-21, 'income', 'CNY', 620, 'invest', '基金分红', 10 * 60);
    add(-18, 'expense', 'CNY', 880, 'learning', '线上课程', 20 * 60);
    add(-16, 'expense', 'HKD', 680, 'fun', '展览门票', 15 * 60);
    add(-14, 'balance', 'HKD', 52000, 'balance', '更新港币账户余额', 22 * 60);
    add(-12, 'expense', 'CNY', 1299, 'shopping', '耳机', 16 * 60);
    add(-10, 'income', 'HKD', 7600, 'side', '项目尾款', 10 * 60);
    add(-9, 'expense', 'CNY', 98, 'food', '晚餐', 19 * 60);
    add(-8, 'expense', 'CNY', 32, 'transport', '公交', 8 * 60);
    add(-7, 'income', 'CNY', 18000, 'salary', '月薪到账', 9 * 60);
    add(-6, 'expense', 'HKD', 480, 'social', '同事礼物', 18 * 60);
    add(-5, 'expense', 'CNY', 268, 'food', '超市采购', 17 * 60);
    add(-5, 'expense', 'CNY', 45, 'food', '午餐', 12 * 60);
    add(-4, 'expense', 'HKD', 96, 'transport', '过海巴士', 18 * 60);
    add(-4, 'expense', 'CNY', 28, 'food', '咖啡', 10 * 60);
    add(-3, 'expense', 'CNY', 699, 'shopping', '冬装', 15 * 60);
    add(-3, 'expense', 'CNY', 30, 'transport', '打车', 21 * 60);
    add(-2, 'income', 'HKD', 4600, 'side', '摄影兼职', 14 * 60);
    add(-2, 'expense', 'HKD', 380, 'food', '朋友聚餐', 19 * 60);
    add(-1, 'expense', 'CNY', 56, 'food', '午餐', 12 * 60);
    add(-1, 'expense', 'CNY', 168, 'fun', '电影与爆米花', 20 * 60);
    add(0, 'expense', 'CNY', 22, 'food', '早餐', 8 * 60);
    add(0, 'income', 'CNY', 1200, 'side', '周末兼职', 9 * 60);
    add(0, 'expense', 'HKD', 42, 'food', '咖啡', 10 * 60);
    add(0, 'expense', 'CNY', 48, 'food', '午餐', 12 * 60);
    add(0, 'expense', 'CNY', 186, 'shopping', '超市采购', 13 * 60);
    add(0, 'expense', 'CNY', 36, 'transport', '打车', 15 * 60);
    add(0, 'balance', 'HKD', 58500, 'balance', '更新港币账户余额', 18 * 60);
    return normalizeState(next);
  }

  function hasAnyData() {
    return state.records.length > 0 || state.opening.balances.CNY !== 0 || state.opening.balances.HKD !== 0;
  }

  function loadDemo() {
    if (hasAnyData() && !window.confirm('载入示例会覆盖当前数据和期初余额，继续吗？')) return;
    var previous = clone(state);
    state = buildDemoState();
    saveData();
    ui.range = 30;
    ui.filterType = 'all';
    ui.filterCurrency = 'all';
    ui.visibleLimit = 20;
    ui.editingId = null;
    resetForm();
    syncRangeButtons();
    syncFilterControls();
    renderAll();
    closeSettings();
    window.scrollTo({ top: 0, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
    toast('示例数据已载入', {
      actionLabel: '撤销',
      duration: 8000,
      onAction: function () {
        state = previous;
        saveData();
        resetForm();
        renderAll();
        toast('已恢复之前的数据');
      }
    });
  }

  function clearAllRecords() {
    if (!hasAnyData()) {
      toast('没有可清空的数据');
      return;
    }
    if (!window.confirm('确定清空所有记录和期初余额吗？清空后仍可在提示条中撤销。')) return;
    var previous = clone(state);
    state.records = [];
    state.opening.balances = { CNY: 0, HKD: 0 };
    ui.editingId = null;
    ui.filterType = 'all';
    ui.filterCurrency = 'all';
    ui.visibleLimit = 20;
    saveData();
    resetForm();
    syncFilterControls();
    renderAll();
    closeSettings();
    toast('已清空所有记录', {
      actionLabel: '撤销',
      duration: 8000,
      onAction: function () {
        state = previous;
        saveData();
        resetForm();
        renderAll();
        toast('已恢复之前的数据');
      }
    });
  }

  function trapFocus(event) {
    var panel = els.settingsModal.querySelector('.modal-panel');
    var nodes = panel.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])');
    var focusable = [];
    Array.prototype.forEach.call(nodes, function (node) {
      if (node.disabled || node.hidden || node.offsetParent === null) return;
      if (node.getAttribute('type') === 'file') return;
      focusable.push(node);
    });
    if (!focusable.length) return;
    var first = focusable[0];
    var last = focusable[focusable.length - 1];
    if (!panel.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function bindEvents() {
    els.typeSeg.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-type]');
      if (button) setType(button.getAttribute('data-type'));
    });

    els.currencySeg.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-currency]');
      if (button) setCurrency(button.getAttribute('data-currency'));
    });

    els.categoryGrid.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-category]');
      if (!button) return;
      ui.categoryId = button.getAttribute('data-category');
      if (ui.type !== 'balance') ui.lastCategory[ui.type] = ui.categoryId;
      syncCategorySelection();
      updateModeHint();
    });

    els.amountInput.addEventListener('input', function () {
      if (els.formError.textContent) els.formError.textContent = '';
      if (ui.type === 'balance') updateModeHint();
    });

    els.entryForm.addEventListener('submit', function (event) {
      event.preventDefault();
      submitEntry();
    });

    els.cancelEditBtn.addEventListener('click', function () {
      resetForm();
      renderRecords();
    });

    els.heroAddBtn.addEventListener('click', focusEntry);

    els.rangeSeg.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-range]');
      if (!button) return;
      ui.range = Number(button.getAttribute('data-range')) || 0;
      syncRangeButtons();
      renderCharts();
    });

    els.typeFilter.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-filter]');
      if (!button) return;
      ui.filterType = button.getAttribute('data-filter');
      ui.visibleLimit = 20;
      syncFilterControls();
      renderRecords();
    });

    els.currencyFilter.addEventListener('change', function () {
      ui.filterCurrency = els.currencyFilter.value;
      ui.visibleLimit = 20;
      renderRecords();
    });

    els.loadMoreBtn.addEventListener('click', function () {
      ui.visibleLimit += 20;
      renderRecords();
    });

    els.recordList.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var id = button.getAttribute('data-id');
      var action = button.getAttribute('data-action');
      if (action === 'edit') beginEdit(id);
      else if (action === 'delete') deleteRecord(id);
    });

    document.addEventListener('click', function (event) {
      var button = event.target.closest ? event.target.closest('[data-empty-action]') : null;
      if (!button) return;
      var action = button.getAttribute('data-empty-action');
      if (action === 'focus') focusEntry();
      else if (action === 'demo') loadDemo();
      else if (action === 'settings') openSettings(false);
      else if (action === 'reset-filters') resetFilters();
    });

    els.themeBtn.addEventListener('click', toggleTheme);
    els.settingsBtn.addEventListener('click', function () { openSettings(false); });
    els.ratePill.addEventListener('click', function () { openSettings(true); });
    els.heroRateBtn.addEventListener('click', function () { openSettings(true); });
    els.footSettings.addEventListener('click', function () { openSettings(false); });

    els.settingsModal.addEventListener('click', function (event) {
      var close = event.target.closest ? event.target.closest('[data-close-modal]') : null;
      if (close) closeSettings();
    });

    els.hkdRate.addEventListener('input', updateRateDraftOnInput);
    els.fetchRateBtn.addEventListener('click', fetchHkdRate);
    els.saveSettingsBtn.addEventListener('click', saveSettings);

    els.exportJsonBtn.addEventListener('click', exportJSON);
    els.exportCsvBtn.addEventListener('click', exportCSV);
    els.importBtn.addEventListener('click', function () { els.importFile.click(); });
    els.importFile.addEventListener('change', function () {
      var file = els.importFile.files && els.importFile.files[0];
      handleImportFile(file);
    });
    els.demoBtn.addEventListener('click', loadDemo);
    els.clearBtn.addEventListener('click', clearAllRecords);

    document.addEventListener('keydown', function (event) {
      if (!els.settingsModal.hidden) {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeSettings();
          return;
        }
        if (event.key === 'Tab') {
          trapFocus(event);
          return;
        }
      } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        submitEntry();
        return;
      } else if (event.key === 'Escape' && ui.editingId) {
        event.preventDefault();
        resetForm();
        renderRecords();
      }
    });
  }

  function setupChartResize() {
    if (typeof ResizeObserver !== 'undefined') {
      var observer = new ResizeObserver(function () { scheduleChartRender(); });
      [els.trendChart, els.deltaChart, els.donutChart].forEach(function (node) {
        if (node) observer.observe(node);
      });
    }
    window.addEventListener('resize', scheduleChartRender);
  }

  function init() {
    cacheElements();
    var today = todayISO();
    els.dateInput.value = today;
    els.dateInput.max = today;
    ui.type = 'expense';
    ui.currency = 'CNY';
    ui.categoryId = 'food';
    updateThemeButton();
    updateStorageStatus();
    syncRangeButtons();
    syncFilterControls();
    syncFormShell();
    renderCategoryGrid();
    bindEvents();
    setupChartResize();
    renderAll();
    requestAnimationFrame(function () {
      scheduleChartRender();
    });
    if (!storageOK) {
      window.setTimeout(function () {
        toast('浏览器本地存储不可用，请及时导出备份', { duration: 6000 });
      }, 700);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();