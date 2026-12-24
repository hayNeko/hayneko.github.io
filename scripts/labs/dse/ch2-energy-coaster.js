/**
 * ch2-energy-coaster.js — 過山車與滑梯的能量（DSE 物理 · II.d · 實驗 09）
 *
 * 為什麼速率要沿著弧長積分才對: 學生會把「高度差」算得很準, 卻把摩擦項寫成
 * μg·(水平距離) —— 摩擦力沿著路徑做功, 走的是弧長。所以這裡每一點都先取樣、
 * 累加弧長, 再由能量守恆反推 v:  v² = 2g(h₀ − h) − 2μg·s。
 *
 * 四條能量條（Ep、Ek、熱損、總和）呈現能量收支: 摩擦不是「消失」, 是轉成熱損。
 * 繪圖等比例 (水平 1 m 與垂直 1 m 同長), 所以高度剖面不會被視覺誇大。
 */
(function () {
	'use strict';

	var G = 9.81;
	var LEN = 40;            /* m，軌道水平總長 */
	var HMAX = 20;           /* m，畫布對應的最高點 */
	var N = 240;             /* 取樣點數 */
	var SPEED = 1.5;         /* 動畫 1.5× 實時 */
	var HOLD = 0.8;          /* 跑到終點後停留的秒數(淡出 → 從 h₀ 再放一次) */
	var REDUCED_TXT = ' 已依系統設定暫停動態。';
	var DASH_H = [3, 3];
	var DASH_CEIL = [4, 4];

	/* 能量條色票 */
	var COL_EP = '#2e6da4';       /* Ep: 普魯士藍 */
	var COL_EK = '#a33238';       /* Ek: 勃艮第紅 */
	var COL_HEAT = '#b87333';     /* 熱損: 赭石色 */
	var COL_TOT = '#6e6a63';      /* 總和: 暖灰 */

	/* 高度剖面: [水平位置 m, 佔 h₀ 的比例]。第一個山丘最高, 第二個較低,
	   谷底落在 h = 0(所以「谷底速率」與 h₀ = 10 m 的課本數字可直接對照)。 */
	var NODES = [
		[0, 1.00], [2.2, 0.93], [8.0, 0.50], [12.0, 0.00], [18.0, 0.46],
		[23.0, 0.14], [29.0, 0.32], [34.0, 0.12], [40.0, 0.20]
	];

	function fracAt(x) {
		if (x <= NODES[0][0]) return NODES[0][1];
		for (var i = 1; i < NODES.length; i++) {
			if (x <= NODES[i][0]) {
				var a = NODES[i - 1];
				var b = NODES[i];
				var u = (x - a[0]) / Math.max(1e-6, b[0] - a[0]);
				return a[1] + (b[1] - a[1]) * (1 - Math.cos(Math.PI * u)) / 2;
			}
		}
		return NODES[NODES.length - 1][1];
	}

	window.DSELab.define('energy-coaster', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;
		var fmt = ctx.fmt;

		var h0 = 10;             /* m */
		var mu = 0;              /* 摩擦係數 */
		var mass = 500;          /* kg */
		var sTrain = 0;          /* 沿軌道的弧長位置 */
		var stopKind = '';       /* '' | 'energy'(v = 0) | 'end'(還有速度, 但沒有軌道了) */
		var startS = 0;          /* 從山頂釋放的起點: 略過峰頂那一點, 否則 v = 0 開不動 */
		var fade = 1;            /* 車廂淡出 / 淡入 */
		var canStart = true;     /* 釋放點本身有沒有速度: μ 太大時車根本滑不動 */
		var hold = 0;
		var playing = !ctx.reduced;
		var dragMode = '';       /* '' | 'h0' | 'train' */
		var texTick = 0;

		var view = null;
		var canvas = null;

		/* 取樣結果與螢幕投影快取 (預配固定陣列, draw() 零配置) */
		var XS = new Array(N + 1);
		var HS = new Array(N + 1);
		var SS = new Array(N + 1);
		var VS = new Array(N + 1);
		var PX_BUF = new Array(N + 1);
		var PY_BUF = new Array(N + 1);
		var stopAt = -1;         /* 停住的取樣索引, -1 = 全程都走得完 */
		var hasPts = false;

		var map = { ox: 0, oy: 0, s: 1, hx: 0, hy: 0 };
		var stBuf = { i: 0, x: 0, h: 0, v: 0, s: 0, ep: 0, ek: 0, loss: 0, e0: 0 };
		var barNames = ['Ep', 'Ek', '熱損', '總和'];
		var barCols = [COL_EP, COL_EK, COL_HEAT, COL_TOT];
		var barVals = [0, 0, 0, 0];

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.4, head: 6, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oHandle = { color: '', fill: '', size: 10, width: 1.4 };

		/* ---------------- 小工具 ---------------- */

		function el(tag, cls, txt) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (txt != null) n.textContent = txt;
			return n;
		}
		function num(v, d) { return fmt(v, d); }
		function kJ(v) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			return (v / 1000).toFixed(1) + ' kJ';
		}
		function kJNum(v) {
			if (typeof v !== 'number' || !isFinite(v)) return '0.0';
			return (v / 1000).toFixed(1);
		}
		function liveTex(node, src, display) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}
		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width;
			oLine.dash = dash || null;
			D.line(g, x1, y1, x2, y2, oLine);
		}
		function arw(g, x1, y1, x2, y2, color, width, head) {
			oArrow.color = color;
			oArrow.width = width;
			oArrow.head = head;
			oArrow.dash = null;
			D.arrow(g, x1, y1, x2, y2, oArrow);
		}
		function lbl(g, text, x, y, color, size, align, baseline, mono, bg) {
			oLabel.color = color;
			oLabel.size = size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.mono = mono !== false;
			oLabel.bg = bg || null;
			oLabel.pad = bg ? 3 : 2;
			D.label(g, text, x, y, oLabel);
		}

		/* ---------------- 物理 ---------------- */

		function build() {
			stopAt = -1;
			var prevX = 0;
			var prevH = h0 * fracAt(0);
			var arc = 0;
			for (var i = 0; i <= N; i++) {
				var x = LEN * i / N;
				var h = h0 * fracAt(x);
				if (i > 0) arc += Math.sqrt((x - prevX) * (x - prevX) + (h - prevH) * (h - prevH));
				var raw = 2 * G * (h0 - h) - 2 * mu * G * arc;
				XS[i] = x;
				HS[i] = h;
				SS[i] = arc;
				VS[i] = raw > 0 ? Math.sqrt(raw) : 0;
				if (stopAt < 0 && i > 2 && raw <= 0) stopAt = i;
				prevX = x;
				prevH = h;
			}
			startS = SS[1] || 0;
			for (var k = 1; k <= N && k < 40; k++) {
				if (VS[k] >= 0.3) { startS = SS[k]; break; }
			}
			canStart = (VS[idxAt(startS)] || 0) > 0.001;
		}

		function idxAt(sq) {
			var best = 0;
			var bd = Infinity;
			for (var i = 0; i <= N; i++) {
				var d = Math.abs(SS[i] - sq);
				if (d < bd) { bd = d; best = i; }
			}
			return best;
		}

		function state() {
			var i = idxAt(sTrain);
			var h = HS[i];
			var v = VS[i];
			var ep = mass * G * h;
			var ek = 0.5 * mass * v * v;
			var e0 = mass * G * h0;
			var loss = ctx.clamp(mu * mass * G * SS[i], 0, Math.max(0, e0 - ep));
			stBuf.i = i;
			stBuf.x = XS[i];
			stBuf.h = h;
			stBuf.v = v;
			stBuf.s = SS[i];
			stBuf.ep = ep;
			stBuf.ek = ek;
			stBuf.loss = loss;
			stBuf.e0 = e0;
			return stBuf;
		}

		/* ---------------- DOM ---------------- */

		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrap = el('div', 'dl-lab__canvaswrap');
		canvas = el('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '過山車能量守恆實驗：顯示鋼架軌道、紅白車廂、高度標線與重力勢能、動能、熱損、總和四條能量條');

		/* 提示改用半透明紙色膠囊底與深墨字, 在深綠草地上高對比清晰可讀 */
		var hint = el('p', 'dl-hint', '拖車廂看任一點；拖 h₀ 標記改高度');
		hint.style.background = 'rgba(248, 246, 241, 0.92)';
		hint.style.color = C.ink || '#1b1917';
		hint.style.padding = '3px 9px';
		hint.style.borderRadius = '999px';
		hint.style.border = '1px solid rgba(20, 17, 13, 0.16)';
		hint.style.boxShadow = '0 1px 2px rgba(20, 17, 13, 0.10)';
		wrap.appendChild(canvas);
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = el('div', 'dl-lab__panel pe-panel');

		var gTrack = el('div', 'dl-panel__group');
		gTrack.appendChild(el('span', 'dl-panel__label', '軌道'));

		var fH = el('div', 'dl-field');
		fH.appendChild(el('span', 'dl-field__label', '釋放高度 h₀'));
		var inH = el('input', 'dl-range');
		inH.type = 'range';
		inH.min = '2';
		inH.max = '20';
		inH.step = '0.1';
		inH.value = '10';
		inH.setAttribute('aria-label', '釋放高度 h₀（米）');
		var outH = el('output', 'dl-field__val', '10.0 m');
		fH.appendChild(inH);
		fH.appendChild(outH);
		gTrack.appendChild(fH);

		var fM = el('div', 'dl-field');
		fM.appendChild(el('span', 'dl-field__label', '摩擦 μ'));
		var inM = el('input', 'dl-range');
		inM.type = 'range';
		inM.min = '0';
		inM.max = '0.15';
		inM.step = '0.002';
		inM.value = '0';
		inM.setAttribute('aria-label', '摩擦係數 μ');
		var outM = el('output', 'dl-field__val', '無摩擦');
		fM.appendChild(inM);
		fM.appendChild(outM);
		gTrack.appendChild(fM);

		var gTrain = el('div', 'dl-panel__group');
		gTrain.appendChild(el('span', 'dl-panel__label', '列車'));

		var fMass = el('div', 'dl-field');
		fMass.appendChild(el('span', 'dl-field__label', '質量 m'));
		var inMass = el('input', 'dl-range');
		inMass.type = 'range';
		inMass.min = '200';
		inMass.max = '1000';
		inMass.step = '50';
		inMass.value = '500';
		inMass.setAttribute('aria-label', '列車質量（公斤）');
		var outMass = el('output', 'dl-field__val', '500 kg');
		fMass.appendChild(inMass);
		fMass.appendChild(outMass);
		gTrain.appendChild(fMass);

		var listeners = [];
		function on(target, type, fn) {
			target.addEventListener(type, fn);
			listeners.push([target, type, fn]);
		}

		var btnPlay = null;
		var btnHold = null;
		if (!ctx.reduced) {
			var seg = el('div', 'dl-seg');
			btnPlay = el('button', 'dl-btn is-on', '動態');
			btnHold = el('button', 'dl-btn', '定格');
			btnPlay.type = 'button';
			btnHold.type = 'button';
			btnPlay.setAttribute('aria-pressed', 'true');
			btnHold.setAttribute('aria-pressed', 'false');
			var btnReplay = el('button', 'dl-btn', '重播');
			btnReplay.type = 'button';
			btnReplay.setAttribute('aria-label', '回到釋放高度 h₀ 重新開始');
			seg.appendChild(btnPlay);
			seg.appendChild(btnHold);
			seg.appendChild(btnReplay);
			gTrain.appendChild(seg);
			on(btnPlay, 'click', function () { setPlaying(true); });
			on(btnHold, 'click', function () { setPlaying(false); });
			on(btnReplay, 'click', function () { replay(); });
		}

		function cell(k, derived) {
			var c = el('span', 'dl-readout');
			var kk = el('span', 'dl-readout__k', k);
			var vv = el('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			c.appendChild(kk);
			c.appendChild(vv);
			return { root: c, k: kk, v: vv };
		}
		var rds = el('div', 'dl-readouts pe-rd');
		var rdH = cell('h', false);
		var rdV = cell('v', true);
		var rdEp = cell('Ep', false);
		var rdEk = cell('Ek', true);
		var rdTot = cell('總和', false);
		var rdLoss = cell('熱損', false);
		rds.appendChild(rdH.root);
		rds.appendChild(rdV.root);
		rds.appendChild(rdEp.root);
		rds.appendChild(rdEk.root);
		rds.appendChild(rdTot.root);
		rds.appendChild(rdLoss.root);

		var gLive = el('div', 'dl-panel__group');
		gLive.appendChild(el('span', 'dl-panel__label', '即時公式'));
		var liveBox = el('div', 'dl-live');
		var row1 = el('div', 'dl-live__row');
		var tex1 = el('span', 'dl-live__tex', '');
		row1.appendChild(tex1);
		var row2 = el('div', 'dl-live__row');
		var tex2 = el('span', 'dl-live__tex', '');
		var subLive = el('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(subLive);
		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		gLive.appendChild(liveBox);

		var note = el('p', 'dl-note', '');

		panel.appendChild(gTrack);
		panel.appendChild(gTrain);
		panel.appendChild(rds);
		panel.appendChild(gLive);
		panel.appendChild(note);
		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------- 讀數 ---------------- */

		var NOTE = '四條能量條中「Ep + Ek + 熱損」永遠等於起點的總能量 mgh₀：摩擦不是讓能量消失，而是轉化為熱損。' +
			'動畫以 1.5× 實時播放，跑完一圈稍停 0.8 s 即從 h₀ 再放一次；隨時可按「定格」或直接拖動車廂檢視任一點。';

		function syncLiveTex(st) {
			var tot = st.ep + st.ek + st.loss;
			liveTex(tex1,
				'E_p + E_k + Q = ' + kJNum(st.ep) + ' + ' + kJNum(st.ek) + ' + ' + kJNum(st.loss) + ' = ' + kJNum(tot) + '\\ \\mathrm{kJ}',
				false);
			if (mu < 0.0005) {
				liveTex(tex2,
					'v = \\sqrt{2g(h_0 - h)} = \\sqrt{2(9.81)(' + num(h0, 1) + ' - ' + num(st.h, 2) + ')} = ' + num(st.v, 2) + '\\ \\mathrm{m\\,s^{-1}}',
					false);
			} else {
				liveTex(tex2,
					'v = \\sqrt{2g(h_0 - h) - 2\\mu g s} = ' + num(st.v, 2) + '\\ \\mathrm{m\\,s^{-1}}',
					false);
			}
			subLive.textContent = '初始總能 mgh₀ = ' + kJ(st.e0) + ' · 已走弧長 s = ' + num(st.s, 1) + ' m';
		}

		function syncUI() {
			var st = state();
			outH.textContent = num(h0, 1) + ' m';
			outM.textContent = mu < 0.0005 ? '無摩擦' : num(mu, 3);
			outMass.textContent = num(mass, 0) + ' kg';
			rdH.v.textContent = num(st.h, 2) + ' m';
			rdV.v.textContent = num(st.v, 2) + ' m/s';
			rdEp.v.textContent = kJ(st.ep);
			rdEk.v.textContent = kJ(st.ek);
			rdTot.v.textContent = kJ(st.ep + st.ek + st.loss);
			rdLoss.v.textContent = kJ(st.loss);
			rdV.v.classList.toggle('pe-acc', st.v < 0.005);
			rdLoss.v.classList.toggle('pe-acc', st.loss > 0.0001 && st.loss / Math.max(1, st.e0) > 0.001);
			syncLiveTex(st);
			note.textContent = NOTE + (ctx.reduced ? REDUCED_TXT : '');
		}

		function syncFast(dt) {
			var st = state();
			rdH.v.textContent = num(st.h, 2) + ' m';
			rdV.v.textContent = num(st.v, 2) + ' m/s';
			rdEp.v.textContent = kJ(st.ep);
			rdEk.v.textContent = kJ(st.ek);
			rdTot.v.textContent = kJ(st.ep + st.ek + st.loss);
			rdLoss.v.textContent = kJ(st.loss);
			rdV.v.classList.toggle('pe-acc', st.v < 0.005);
			texTick += dt || 0;
			if (texTick >= 0.12) {
				texTick = 0;
				syncLiveTex(st);
			}
		}

		/* ---------------- 繪圖 ---------------- */

		function draw() {
			var g = view.ctx2d;
			var W = view.w;
			var H = view.h;
			if (!g || W < 40 || H < 40) return;

			var m = Math.max(10, Math.min(W, H) * 0.036);
			var band = ctx.clamp(H * 0.16, 28, 46);
			var groundY = Math.round(H - band);
			var ox = Math.round(m + 8);
			var s = Math.min((W - ox - m) / LEN, (groundY - m - 26) / HMAX);
			if (!isFinite(s) || s <= 0.0001) s = 1;
			map.ox = ox;
			map.oy = groundY;
			map.s = s;

			function PX(x) { return ox + x * s; }
			function PY(y) { return groundY - y * s; }

			/* 天空 */
			var sky = g.createLinearGradient(0, 0, 0, Math.max(1, groundY));
			sky.addColorStop(0, '#b5d2e7');
			sky.addColorStop(0.62, '#dae8f1');
			sky.addColorStop(1, '#eef2e7');
			g.fillStyle = sky;
			g.fillRect(0, 0, W, Math.max(1, groundY));

			/* 遠山層次 */
			g.fillStyle = 'rgba(120, 142, 122, 0.28)';
			g.beginPath();
			g.moveTo(0, groundY);
			g.lineTo(W * 0.17, groundY - Math.max(12, groundY * 0.18));
			g.lineTo(W * 0.35, groundY);
			g.moveTo(W * 0.52, groundY);
			g.lineTo(W * 0.72, groundY - Math.max(10, groundY * 0.14));
			g.lineTo(W * 0.92, groundY);
			g.closePath();
			g.fill();

			/* 草地與地平線 */
			var soil = g.createLinearGradient(0, groundY, 0, H);
			soil.addColorStop(0, '#7f9c5b');
			soil.addColorStop(1, '#5e7a41');
			g.fillStyle = soil;
			g.fillRect(0, groundY, W, H - groundY);
			ln(g, 0, groundY + 0.5, W, groundY + 0.5, '#4b6234', 1.2, null);

			/* 計算螢幕座標 (重用緩衝陣列) */
			for (var i = 0; i <= N; i++) {
				PX_BUF[i] = PX(XS[i]);
				PY_BUF[i] = PY(HS[i]);
			}
			hasPts = true;

			/* 過山車鋼架支撐結構 (立柱 + 交叉斜撐 + 混凝土柱腳) */
			g.save();
			var colStep = 18;
			var prevColX = -1;
			var prevColY = groundY;
			for (var ci = 0; ci <= N; ci += colStep) {
				var cxCol = PX_BUF[ci];
				var cyCol = PY_BUF[ci];
				var hCol = groundY - cyCol;
				if (hCol > 4) {
					/* 主鋼柱 */
					g.strokeStyle = 'rgba(72, 78, 84, 0.58)';
					g.lineWidth = Math.max(1.5, s * 0.11);
					g.beginPath();
					g.moveTo(cxCol, cyCol + 1);
					g.lineTo(cxCol, groundY);
					g.stroke();

					/* 混凝土柱腳 */
					g.fillStyle = '#9aa0a3';
					g.fillRect(cxCol - 3, groundY - 3, 6, 3.5);

					/* 相鄰鋼柱之間的斜撐桁架 */
					if (prevColX >= 0 && groundY - prevColY > 8 && hCol > 8) {
						var topSpan = Math.max(cyCol, prevColY);
						var midY = (topSpan + groundY) * 0.5;
						g.strokeStyle = 'rgba(84, 92, 98, 0.30)';
						g.lineWidth = 0.9;
						g.beginPath();
						g.moveTo(prevColX, topSpan + 2);
						g.lineTo(cxCol, midY);
						g.moveTo(cxCol, topSpan + 2);
						g.lineTo(prevColX, midY);
						g.moveTo(prevColX, midY);
						g.lineTo(cxCol, groundY - 2);
						g.moveTo(cxCol, midY);
						g.lineTo(prevColX, groundY - 2);
						g.moveTo(prevColX, midY);
						g.lineTo(cxCol, midY);
						g.stroke();
					}
				}
				prevColX = cxCol;
				prevColY = cyCol;
			}
			g.restore();

			/* h = h₀ 水平基準虛線 (讓學生一眼看清車廂絕不可能越過起點高度) */
			var hx = PX(0);
			var hy = PY(h0);
			ln(g, hx, hy, PX(LEN), hy, 'rgba(46, 109, 164, 0.34)', 1, DASH_CEIL);

			/* 軌道枕木 + 雙層鋼軌 */
			g.save();
			g.strokeStyle = 'rgba(62, 58, 52, 0.42)';
			g.lineWidth = Math.max(1, s * 0.09);
			g.beginPath();
			for (var q = 0; q <= N; q += 4) {
				var q0 = Math.max(0, q - 1);
				var q1 = Math.min(N, q + 1);
				var dx = PX_BUF[q1] - PX_BUF[q0];
				var dy = PY_BUF[q1] - PY_BUF[q0];
				var dd = Math.sqrt(dx * dx + dy * dy) || 1;
				var nx = -dy / dd;
				var ny = dx / dd;
				var hw = Math.max(2.2, s * 0.24);
				g.moveTo(PX_BUF[q] - nx * hw, PY_BUF[q] - ny * hw);
				g.lineTo(PX_BUF[q] + nx * hw, PY_BUF[q] + ny * hw);
			}
			g.stroke();

			/* 鋼軌主體與金屬反光 */
			g.strokeStyle = '#3d4145';
			g.lineWidth = Math.max(2.4, s * 0.19);
			g.lineJoin = 'round';
			g.beginPath();
			g.moveTo(PX_BUF[0], PY_BUF[0]);
			for (var r = 1; r <= N; r++) g.lineTo(PX_BUF[r], PY_BUF[r]);
			g.stroke();

			g.strokeStyle = '#c4cbd0';
			g.lineWidth = Math.max(1, s * 0.055);
			g.beginPath();
			g.moveTo(PX_BUF[0], PY_BUF[0] - Math.max(1, s * 0.05));
			for (var r2 = 1; r2 <= N; r2++) g.lineTo(PX_BUF[r2], PY_BUF[r2] - Math.max(1, s * 0.05));
			g.stroke();
			g.restore();

			/* 能量耗盡打叉與終點雙豎線 */
			if (stopAt > 0) {
				var spx = PX_BUF[stopAt];
				var spy = PY_BUF[stopAt];
				ln(g, spx - 5, spy - 5, spx + 5, spy + 5, C.accent, 1.6, null);
				ln(g, spx - 5, spy + 5, spx + 5, spy - 5, C.accent, 1.6, null);
				if (stopKind === 'energy') {
					lbl(g, '能量耗盡 · v = 0，停在此處',
						ctx.clamp(spx + 10, 8, Math.max(8, W - 156)),
						ctx.clamp(spy - 24, m + 12, groundY - 12),
						C.accent, 10, 'left', 'middle', false, 'rgba(248, 246, 241, 0.94)');
				}
			}

			var ex = PX_BUF[N];
			var ey = PY_BUF[N];
			ln(g, ex - 2, ey - 8, ex - 2, ey + 4, C.inkDim, 1.3, null);
			ln(g, ex + 3, ey - 8, ex + 3, ey + 4, C.inkDim, 1.3, null);
			if (SS[N] - sTrain < 0.8) {
				lbl(g, '軌道終點 · 速率 ' + num(VS[N], 2) + ' m/s', W - m - 2,
					ctx.clamp(ey - 28, m + 12, groundY - 14),
					C.inkDim, 10, 'right', 'middle', false, 'rgba(248, 246, 241, 0.94)');
			}

			/* 車廂與即時高度標線 h */
			var st = state();
			var headX = PX_BUF[st.i];
			var headY = PY_BUF[st.i];

			/* 清楚的高度標線 h (從車頭垂直到地面) */
			if (st.h > 0.5) {
				ln(g, headX, headY + 2, headX, groundY, COL_EP, 1.2, DASH_H);
				ln(g, headX - 4, groundY - 1, headX + 4, groundY - 1, COL_EP, 1.2, null);
				var hLabY = (headY + groundY) * 0.5;
				if (groundY - headY > 24) {
					lbl(g, 'h = ' + num(st.h, 1) + ' m', headX + 6, hLabY,
						COL_EP, 9.5, headX > W - 80 ? 'right' : 'left', 'middle', true, 'rgba(248, 246, 241, 0.88)');
				}
			}

			/* 紅白過山車雙節車廂 + 輪子 */
			var alpha = playing ? ctx.clamp(fade, 0, 1) : 1;
			g.save();
			g.globalAlpha = alpha;
			var lenRef = ctx.clamp(Math.min(W, H) * 0.15, 16, 40);
			var vMax = Math.sqrt(2 * G * h0);
			var carLen = Math.max(10, s * 2.3);
			var carH = Math.max(6, s * 1.12);
			var wheelR = Math.max(1.8, carH * 0.24);

			/* 兩節之間的連接桿 */
			var idxRear = idxAt(Math.max(0, st.s - carLen / Math.max(1, s) * 1.22));
			ln(g, PX_BUF[idxRear], PY_BUF[idxRear] - carH * 0.45, headX, headY - carH * 0.45, '#3b3e42', 1.6, null);

			for (var c = 1; c >= 0; c--) {
				var idx = c === 0 ? st.i : idxRear;
				var cpx = PX_BUF[idx];
				var cpy = PY_BUF[idx];
				var ia = Math.max(0, idx - 2);
				var ib = Math.min(N, idx + 2);
				var ang = Math.atan2(PY_BUF[ib] - PY_BUF[ia], PX_BUF[ib] - PX_BUF[ia]);
				g.save();
				g.translate(cpx, cpy - wheelR);
				g.rotate(ang);

				/* 輪子 (緊貼鋼軌) */
				g.fillStyle = '#252729';
				g.beginPath();
				g.arc(-carLen * 0.30, 0, wheelR, 0, Math.PI * 2);
				g.arc(carLen * 0.30, 0, wheelR, 0, Math.PI * 2);
				g.fill();
				g.fillStyle = '#d4d8dc';
				g.beginPath();
				g.arc(-carLen * 0.30, 0, wheelR * 0.42, 0, Math.PI * 2);
				g.arc(carLen * 0.30, 0, wheelR * 0.42, 0, Math.PI * 2);
				g.fill();

				/* 紅白車廂主體 */
				var bodyY = -carH - wheelR * 0.4;
				g.fillStyle = c === 0 ? '#c0392b' : '#a02f23';
				g.fillRect(-carLen * 0.5, bodyY + carH * 0.38, carLen, carH * 0.62);
				g.fillStyle = '#f8f6f1';
				g.fillRect(-carLen * 0.48, bodyY, carLen * 0.96, carH * 0.42);
				g.strokeStyle = '#5d1d15';
				g.lineWidth = 1;
				g.strokeRect(-carLen * 0.5, bodyY, carLen, carH);

				/* 車頭擋風玻璃與車窗 */
				g.fillStyle = '#2d4d66';
				g.fillRect(-carLen * 0.34, bodyY + carH * 0.08, carLen * 0.24, carH * 0.28);
				g.fillRect(carLen * 0.06, bodyY + carH * 0.08, carLen * 0.28, carH * 0.28);
				g.restore();
			}

			/* 切線速度箭頭 v */
			var ha = Math.max(0, st.i - 2);
			var hb = Math.min(N, st.i + 2);
			var tan = Math.atan2(PY_BUF[hb] - PY_BUF[ha], PX_BUF[hb] - PX_BUF[ha]);
			var vLen = vMax > 0.01 ? lenRef * (st.v / vMax) : 0;
			if (vLen > 2.5) {
				var vx0 = headX;
				var vy0 = headY - carH - wheelR - 3;
				var vx1 = vx0 + Math.cos(tan) * vLen;
				var vy1 = vy0 + Math.sin(tan) * vLen;
				arw(g, vx0, vy0, vx1, vy1, COL_EK, 1.8, 6);
				lbl(g, 'v', vx1 + Math.cos(tan) * 6, vy1 + Math.sin(tan) * 6, COL_EK, 10, 'center', 'middle', true, 'rgba(248, 246, 241, 0.8)');
			}
			g.restore();

			/* h₀ 量度與拖曳把手: 標記放在起點上方高於車頂處, 絕不被車身遮擋 */
			ln(g, hx, hy, hx, groundY, C.inkDim, 1, DASH_H);
			oHandle.color = COL_EP;
			oHandle.fill = C.paper0;
			oHandle.size = 10;
			oHandle.width = 1.6;
			D.handle(g, hx, hy, oHandle);
			map.hx = hx;
			map.hy = hy;

			var h0LabY = Math.max(m + 8, hy - carH - 18);
			ln(g, hx, hy - 6, hx, h0LabY + 7, COL_EP, 0.9, null);
			lbl(g, 'h₀ = ' + num(h0, 1) + ' m', hx - 2, h0LabY,
				COL_EP, 10, 'left', 'middle', true, 'rgba(248, 246, 241, 0.95)');

			/* 右上能量盒: 清晰四條能量條 (Ep 藍、Ek 紅、熱損 赭、總和 灰) */
			var e0 = Math.max(1e-6, st.e0);
			var blockW = ctx.clamp(W * 0.36, 134, 206);
			var labW = 28;
			var valW = 46;
			var bw = Math.max(24, blockW - labW - valW - 14);
			var bh = 7;
			var pitch = 13;
			var blockH = 18 + 4 * pitch + 5;
			var blockX = W - m - blockW;
			var blockY = m;
			var rowY0 = blockY + 18;
			var barX2 = blockX + labW + 6;

			g.save();
			g.fillStyle = 'rgba(248, 246, 241, 0.94)';
			g.strokeStyle = 'rgba(20, 17, 13, 0.22)';
			g.lineWidth = 1;
			g.fillRect(blockX + 0.5, blockY + 0.5, blockW, blockH);
			g.strokeRect(blockX + 0.5, blockY + 0.5, blockW, blockH);
			g.restore();

			lbl(g, '能量收支', blockX + 6, blockY + 9, C.inkDim, 9.5, 'left', 'middle', false, null);
			lbl(g, 'mgh₀ = ' + kJ(st.e0), blockX + blockW - 6, blockY + 9, C.inkFaint, 9.5, 'right', 'middle', true, null);

			barVals[0] = st.ep;
			barVals[1] = st.ek;
			barVals[2] = st.loss;
			barVals[3] = st.ep + st.ek + st.loss;

			for (var ri = 0; ri < 4; ri++) {
				var ry = rowY0 + ri * pitch;
				lbl(g, barNames[ri], barX2 - 5, ry + bh * 0.5,
					barCols[ri], 9.5, 'right', 'middle', ri < 2, null);
				g.save();
				g.fillStyle = 'rgba(20, 17, 13, 0.06)';
				g.fillRect(barX2, ry, bw, bh);
				g.strokeStyle = 'rgba(20, 17, 13, 0.22)';
				g.lineWidth = 0.8;
				g.strokeRect(Math.round(barX2) + 0.5, Math.round(ry) + 0.5, Math.round(bw), bh);
				var fw = bw * ctx.clamp(barVals[ri] / e0, 0, 1);
				if (fw > 0.5) {
					g.fillStyle = barCols[ri];
					g.fillRect(barX2 + 0.5, ry + 0.5, fw, bh - 0.5);
				}
				g.restore();
				lbl(g, kJ(barVals[ri]), barX2 + bw + 5, ry + bh * 0.5,
					C.ink, 9.5, 'left', 'middle', true, null);
			}
		}

		/* ---------------- 互動 ---------------- */

		function valleyS() {
			var vI = 0;
			var bestH = Infinity;
			for (var i = 0; i <= 12 * N / LEN && i <= N; i++) {
				if (HS[i] < bestH) { bestH = HS[i]; vI = i; }
			}
			return stopAt > 0 && stopAt < vI ? SS[stopAt] : SS[vI];
		}

		function place(sq) {
			sTrain = isFinite(sq) ? sq : 0;
			stopKind = (VS[idxAt(sTrain)] || 0) > 0.001 ? '' : 'energy';
			hold = 0;
			fade = playing ? 0 : 1;
		}

		function rebuildKeeping() {
			var keep = sTrain;
			build();
			if (stopAt > 0 && keep > SS[stopAt]) keep = SS[stopAt];
			sTrain = ctx.clamp(keep, 0, SS[N] || 0);
			stopKind = (VS[idxAt(sTrain)] || 0) > 0.001 ? '' : 'energy';
			hold = 0;
			fade = 1;
		}

		function replay() {
			build();
			setPlaying(true);
			place(startS);
			syncUI();
			draw();
		}

		function resetTrain() {
			build();
			sTrain = ctx.reduced ? valleyS() : startS;
			stopKind = (VS[idxAt(sTrain)] || 0) > 0.001 ? '' : 'energy';
			hold = 0;
			fade = ctx.reduced ? 1 : 0;
		}

		function setH0(v) {
			if (!isFinite(v)) return;
			var n = Math.round(ctx.clamp(v, 2, 20) * 10) / 10;
			if (n === h0) return;
			h0 = n;
			inH.value = String(n);
			rebuildKeeping();
			syncUI();
			draw();
		}

		function setMu(v) {
			if (!isFinite(v)) return;
			var n = ctx.clamp(v, 0, 0.15);
			mu = Math.round(n * 500) / 500;
			inM.value = String(mu);
			rebuildKeeping();
			syncUI();
			draw();
		}

		function setPlaying(next) {
			if (!!next === playing) return;
			playing = !!next;
			if (btnPlay && btnHold) {
				btnPlay.classList.toggle('is-on', playing);
				btnHold.classList.toggle('is-on', !playing);
				btnPlay.setAttribute('aria-pressed', playing ? 'true' : 'false');
				btnHold.setAttribute('aria-pressed', playing ? 'false' : 'true');
			}
			hold = 0;
			fade = 1;
		}

		function nearHandle(px, py) {
			var dx = px - map.hx;
			var dy = py - map.hy;
			return Math.sqrt(dx * dx + dy * dy) < 18;
		}

		function scrubTo(px) {
			if (!hasPts) return false;
			var best = 0;
			var bd = Infinity;
			for (var i = 0; i <= N; i++) {
				var d = Math.abs(PX_BUF[i] - px);
				if (d < bd) { bd = d; best = i; }
			}
			sTrain = SS[best];
			stopKind = '';
			hold = 0;
			fade = 1;
			return true;
		}

		function localPoint(e) {
			var r = canvas.getBoundingClientRect();
			return { x: e.clientX - r.left, y: e.clientY - r.top };
		}

		on(canvas, 'pointerdown', function (e) {
			var p = localPoint(e);
			if (nearHandle(p.x, p.y)) dragMode = 'h0';
			else if (hasPts) {
				var best = Infinity;
				for (var i = 0; i <= N; i++) {
					var dx = PX_BUF[i] - p.x;
					var dy = PY_BUF[i] - p.y;
					var d = dx * dx + dy * dy;
					if (d < best) best = d;
				}
				dragMode = best < 24 * 24 ? 'train' : '';
			}
			try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 沒有可捕捉的指標 */ }
			if (!dragMode) return;
			e.preventDefault();
			setPlaying(false);
			if (dragMode === 'h0') setH0((map.oy - p.y) / map.s);
			else { scrubTo(p.x); syncUI(); draw(); }
		});

		on(canvas, 'pointermove', function (e) {
			if (!dragMode) return;
			e.preventDefault();
			var p = localPoint(e);
			if (dragMode === 'h0') setH0((map.oy - p.y) / map.s);
			else { scrubTo(p.x); syncFast(0.15); draw(); }
		});

		function endDrag(e) {
			if (!dragMode) return;
			dragMode = '';
			if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}
		on(canvas, 'pointerup', endDrag);
		on(canvas, 'pointercancel', endDrag);

		on(inH, 'input', function () { setH0(parseFloat(inH.value)); });
		on(inM, 'input', function () { setMu(parseFloat(inM.value)); });
		on(inMass, 'input', function () {
			var v = parseFloat(inMass.value);
			if (!isFinite(v)) return;
			mass = ctx.clamp(v, 200, 1000);
			inMass.value = String(mass);
			syncUI();
			draw();
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: 無摩擦時 Ep + Ek = mgh₀ 守恆誤差 < 1e-9 */
		(function selfCheck() {
			var mChk = 500;
			var h0Chk = 10;
			var e0Chk = mChk * G * h0Chk;
			var worst = 0;
			for (var i = 0; i <= N; i += 6) {
				var x = LEN * i / N;
				var h = h0Chk * fracAt(x);
				var vSq = 2 * G * (h0Chk - h);
				var ep = mChk * G * h;
				var ek = 0.5 * mChk * vSq;
				var diff = Math.abs((ep + ek) - e0Chk);
				if (diff > worst) worst = diff;
			}
			mount.setAttribute('data-ec-check', worst < 1e-9 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetTrain();
		syncUI();
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				if (playing) {
					if (stopKind) {
						hold += dt;
						fade = canStart ? ctx.clamp(1 - (hold - 0.3) / 0.42, 0, 1) : 1;
						if (canStart && hold >= HOLD) {
							sTrain = startS;
							stopKind = '';
							hold = 0;
							fade = 0;
						}
					} else {
						fade = Math.min(1, fade + dt / 0.18);
						var i = idxAt(sTrain);
						if (!(VS[i] > 0.001)) {
							stopKind = 'energy';
							hold = 0;
							fade = 1;
						} else {
							sTrain += VS[i] * dt * SPEED;
							if (stopAt > 0 && sTrain >= SS[stopAt]) {
								sTrain = SS[stopAt];
								stopKind = 'energy';
								hold = 0;
							} else if (sTrain >= SS[N]) {
								sTrain = SS[N];
								stopKind = 'end';
								hold = 0;
							}
						}
					}
				}
				syncFast(dt);
				draw();
			});
		}

		return {
			destroy: function () {
				var i;
				for (i = 0; i < listeners.length; i++) {
					listeners[i][0].removeEventListener(listeners[i][1], listeners[i][2]);
				}
				listeners.length = 0;
				if (typeof offResize === 'function') offResize();
				canvas = null;
			}
		};
	});
})();
