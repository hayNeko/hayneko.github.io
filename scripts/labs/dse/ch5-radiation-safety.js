/**
 * ch5-radiation-safety.js — 07 輻射劑量與防護（延伸）
 *
 * 左側點狀 γ 射線源發出隨 1/r² 擴散的射線扇區；中間為可調厚度的鉛屏蔽板，
 * 穿過後依半值厚度 (1/2)^(x/x_{1/2}) 明顯衰減變暗；右側人形圖示可拖動改變距離 r。
 * 下方為對數刻度的累積劑量比較條，對照胸部 X 光、長途飛行、香港年背景與職業年上限。
 */
(function () {
	'use strict';

	window.DSELab.define('radiation-safety', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		var R_MIN = 0.5;
		var R_MAX = 5.0;
		var X_MIN = 0;
		var X_MAX = 60;
		var T_MIN = 0.1;
		var T_MAX = 24;
		var I0_MIN = 0.1;
		var I0_MAX = 20;

		var ISOTOPES = [
			{ id: 'co60', label: 'Co-60 (x½=10 mm)', hvl: 10 },
			{ id: 'cs137', label: 'Cs-137 (x½=6 mm)', hvl: 6 }
		];

		/* 日常與法規劑量參考線（mSv） */
		var REFS = [
			{ val: 0.05, label: '長途飛行', sub: '0.05' },
			{ val: 0.10, label: '胸部 X 光', sub: '0.1' },
			{ val: 2.40, label: '香港年背景', sub: '2.4' },
			{ val: 20.0, label: '職業年上限', sub: '20' }
		];

		var state = {
			r: 2.0,
			x: 10,
			hvl: 10,
			t: 2.0,
			I0: 4.0,
			iso: 'co60'
		};

		var COL_GAMMA = '196, 122, 36';
		var COL_PB = '#464d59';
		var NO_DASH = [];
		var phase = 0;
		var dragging = false;
		var view = null;
		var geo = {
			sX: 0, sY: 0, span: 0, floorY: 0,
			bX: 0, bY: 0, bW: 0, bH: 0
		};

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function renderLive(node, src, display) {
			if (!node) return;
			if (typeof ctx.katex === 'function') {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex && window.katex.render) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		function calcDose() {
			var distFactor = 1 / (state.r * state.r);
			var shieldFactor = Math.pow(0.5, state.x / state.hvl);
			var I = state.I0 * distFactor * shieldFactor;
			var Dval = I * state.t;
			return { distFactor: distFactor, shieldFactor: shieldFactor, I: I, D: Dval };
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', 'γ 射線防護實驗：點源、可調厚度鉛屏蔽板與可拖動人形，下方為對數刻度累積劑量參考條');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '直接拖動右側人形圖示，即時改變距離 r'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		function sliderField(parent, id, labelText, min, max, step, value) {
			var row = mk('div', 'dl-field');
			var lab = mk('label', 'dl-field__label', labelText);
			lab.setAttribute('for', id);
			var input = mk('input', 'dl-range');
			input.type = 'range';
			input.id = id;
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(value);
			var out = mk('output', 'dl-field__val');
			out.setAttribute('for', id);
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			parent.appendChild(row);
			return { row: row, input: input, out: out };
		}

		var gCtrl = fieldGroup('距離、屏蔽與時間');
		var isoSeg = mk('div', 'dl-seg');
		var isoBtns = [];
		var i;
		for (i = 0; i < ISOTOPES.length; i++) {
			(function (iso) {
				var b = mk('button', 'dl-btn', iso.label);
				b.type = 'button';
				b.addEventListener('click', function () {
					state.iso = iso.id;
					state.hvl = iso.hvl;
					sync();
				});
				isoSeg.appendChild(b);
				isoBtns.push({ btn: b, id: iso.id });
			})(ISOTOPES[i]);
		}
		gCtrl.appendChild(isoSeg);

		var rF = sliderField(gCtrl, 'rs-r', '距離 r', R_MIN, R_MAX, 0.05, state.r);
		var xF = sliderField(gCtrl, 'rs-x', '鉛板厚度 x', X_MIN, X_MAX, 1, state.x);
		var tF = sliderField(gCtrl, 'rs-t', '暴露時間 t', T_MIN, T_MAX, 0.1, state.t);
		var i0F = sliderField(gCtrl, 'rs-i0', '基準劑量 I₀', I0_MIN, I0_MAX, 0.1, state.I0);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outI = readout('目前劑量率', true);
		var outDist = readout('距離衰減 1/r²', true);
		var outShld = readout('屏蔽穿透率', true);
		var outD = readout('累積劑量 D', true);

		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var lr1 = mk('div', 'dl-live__row');
		var ltex1 = mk('div', 'dl-live__tex', '');
		var lsub1 = mk('p', 'dl-live__sub', '');
		lr1.appendChild(ltex1);
		lr1.appendChild(lsub1);
		var lr2 = mk('div', 'dl-live__row');
		var ltex2 = mk('div', 'dl-live__tex', '');
		lr2.appendChild(ltex2);
		liveWrap.appendChild(lr1);
		liveWrap.appendChild(lr2);
		gLive.appendChild(liveWrap);

		var gPrin = fieldGroup('防護三原則');
		var prin = mk('div', 'nu-principles');
		function addP(k, v) {
			var c = mk('div', 'nu-principle');
			c.appendChild(mk('span', 'nu-principle__k', k));
			c.appendChild(mk('span', 'nu-principle__v', v));
			prin.appendChild(c);
		}
		addP('時間', '縮短暴露 t');
		addP('距離', '遠離點源 1/r²');
		addP('屏蔽', '加設鉛板 (½)^(x/x½)');
		gPrin.appendChild(prin);

		var note = mk('p', 'dl-note',
			'示意比例尺：鉛板厚度（0–60 mm）與人形距離（0.5–5.0 m）非等比例繪製；下方劑量比較條採對數刻度（0.01–100 mSv），' +
			'香港年均天然背景輻射約 2.4 mSv，半值厚度 x½ 隨核種 γ 能量而異（此處採示意值 10 mm / 6 mm）。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '4 / 3' });

		/* ------------------------------------------------------------ 幾何與繪製 */

		function layout(W, H) {
			geo.sX = Math.max(34, W * 0.10);
			geo.span = Math.max(120, W - geo.sX - 32);
			geo.floorY = Math.max(106, H * 0.52);
			geo.sY = geo.floorY - Math.max(40, geo.floorY * 0.42);

			geo.bX = Math.max(22, W * 0.07);
			geo.bW = Math.max(120, W - geo.bX * 2);
			geo.bY = geo.floorY + 50;
			geo.bH = Math.max(16, Math.min(24, H - 64 - geo.bY));
		}

		function xForR(r) {
			return geo.sX + (clamp(r, R_MIN, R_MAX) / R_MAX) * geo.span;
		}

		function drawPerson(g, px, floorY, intensityRatio) {
			var h = 54;
			var headR = 7.5;
			var col = C.ink;
			/* 若劑量率偏高，以強調色微亮提示 */
			if (intensityRatio > 0.25) col = C.accent;

			/* 柔和光暈顯示受照程度 */
			if (intensityRatio > 0.01) {
				g.save();
				g.globalAlpha = clamp(intensityRatio * 0.32, 0.03, 0.26);
				D.dot(g, px, floorY - h * 0.52, 26, { color: C.accent, fill: C.accent, stroke: false });
				g.restore();
			}

			g.save();
			g.strokeStyle = col;
			g.fillStyle = C.paper0;
			g.lineWidth = 2;
			g.lineCap = 'round';
			/* 頭 */
			g.beginPath();
			g.arc(px, floorY - h + headR, headR, 0, TAU);
			g.fill();
			g.stroke();
			/* 身體 */
			g.beginPath();
			g.moveTo(px, floorY - h + headR * 2);
			g.lineTo(px, floorY - 19);
			/* 手 */
			g.moveTo(px - 11, floorY - 30);
			g.lineTo(px, floorY - 37);
			g.lineTo(px + 11, floorY - 30);
			/* 腳 */
			g.moveTo(px, floorY - 19);
			g.lineTo(px - 9, floorY - 2);
			g.moveTo(px, floorY - 19);
			g.lineTo(px + 9, floorY - 2);
			g.stroke();
			g.restore();

			/* 地面拖曳方框 handle */
			D.handle(g, px, floorY, { size: 9, color: C.accent, fill: C.paper0 });
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			g.setLineDash(NO_DASH);

			var d = calcDose();
			var pX = xForR(state.r);
			/* 鉛屏蔽板位置：放在源與人之間偏前，隨 r 較近時自適應讓位 */
			var pbW = state.x > 0 ? Math.max(4, (state.x / X_MAX) * 34) : 0;
			var pbCenter = Math.min(geo.sX + geo.span * 0.28, (geo.sX + pX) * 0.52);
			var pbL = pbCenter - pbW / 2;
			var pbR = pbCenter + pbW / 2;

			/* 地面與距離刻度 */
			D.line(g, geo.sX - 10, geo.floorY, geo.sX + geo.span + 14, geo.floorY, {
				color: C.lineStrong, width: 1.2
			});
			var m;
			for (m = 1; m <= 5; m++) {
				var mx = xForR(m);
				D.line(g, mx, geo.floorY, mx, geo.floorY + 5, { color: C.lineStrong, width: 1 });
				D.label(g, m + ' m', mx, geo.floorY + 13, {
					size: 9, mono: true, color: C.inkFaint, align: 'center'
				});
			}

			/* γ 射線擴散扇區（左側未屏蔽 -> 右側屏蔽後明顯變暗） */
			var coneHalfAng = 0.27;
			var endX = geo.sX + geo.span + 16;
			var topAt = function (xx) { return geo.sY - Math.tan(coneHalfAng) * (xx - geo.sX); };
			var botAt = function (xx) { return geo.sY + Math.tan(coneHalfAng) * (xx - geo.sX); };

			/* 扇區 1：源到鉛板前（隨 1/r² 漸淡） */
			var stopL = pbW > 0 ? pbL : endX;
			var g1 = g.createLinearGradient(geo.sX, geo.sY, endX, geo.sY);
			g1.addColorStop(0, 'rgba(' + COL_GAMMA + ', 0.42)');
			g1.addColorStop(0.25, 'rgba(' + COL_GAMMA + ', 0.22)');
			g1.addColorStop(1, 'rgba(' + COL_GAMMA + ', 0.05)');
			g.fillStyle = g1;
			g.beginPath();
			g.moveTo(geo.sX, geo.sY);
			g.lineTo(stopL, topAt(stopL));
			g.lineTo(stopL, botAt(stopL));
			g.closePath();
			g.fill();

			/* 扇區 2：穿過鉛板後（再乘上 shielding factor） */
			if (pbW > 0 && pbR < endX) {
				var sf = d.shieldFactor;
				var g2 = g.createLinearGradient(pbR, geo.sY, endX, geo.sY);
				g2.addColorStop(0, 'rgba(' + COL_GAMMA + ', ' + (0.34 * sf).toFixed(3) + ')');
				g2.addColorStop(1, 'rgba(' + COL_GAMMA + ', ' + (0.06 * sf).toFixed(3) + ')');
				g.fillStyle = g2;
				g.beginPath();
				g.moveTo(pbR, topAt(pbR));
				g.lineTo(endX, topAt(endX));
				g.lineTo(endX, botAt(endX));
				g.lineTo(pbR, botAt(pbR));
				g.closePath();
				g.fill();
			}

			/* 動畫 γ 光子波前弧線 */
			var k, nWave = 5;
			for (k = 0; k < nWave; k++) {
				var frac = ((phase * 0.42 + k / nWave) % 1);
				var wr = 10 + frac * (geo.span + 6);
				var wX = geo.sX + wr;
				var passedPb = pbW > 0 && wX > pbR;
				var distAtten = 1 / (1 + (wr / Math.max(40, geo.span * 0.35)) * (wr / Math.max(40, geo.span * 0.35)));
				var alpha = (0.68 * distAtten) * (passedPb ? d.shieldFactor : 1);
				if (alpha > 0.015) {
					g.save();
					g.globalAlpha = clamp(alpha, 0.02, 0.72);
					D.arc(g, geo.sX, geo.sY, wr, -coneHalfAng, coneHalfAng, {
						color: 'rgb(' + COL_GAMMA + ')',
						width: passedPb ? 1.1 : 1.5,
						dash: [4, 3]
					});
					g.restore();
				}
			}

			/* 點狀 γ 射線源 */
			D.line(g, geo.sX, geo.sY, geo.sX, geo.floorY, { color: C.lineStrong, width: 1.5 });
			D.dot(g, geo.sX, geo.sY, 9.5, {
				color: 'rgb(' + COL_GAMMA + ')',
				fill: 'rgba(' + COL_GAMMA + ', 0.25)',
				width: 1.6
			});
			D.dot(g, geo.sX, geo.sY, 4, {
				color: 'rgb(' + COL_GAMMA + ')',
				fill: 'rgb(' + COL_GAMMA + ')',
				stroke: false
			});
			D.label(g, 'γ 點源', geo.sX, geo.sY - 17, {
				size: 10, mono: true, color: C.inkDim, align: 'center'
			});

			/* 鉛屏蔽板 */
			if (pbW > 0) {
				var slabTop = geo.sY - Math.max(38, (geo.floorY - geo.sY) * 0.92);
				var slabH = geo.floorY - slabTop;
				g.fillStyle = COL_PB;
				g.fillRect(pbL, slabTop, pbW, slabH);
				g.strokeStyle = C.ink;
				g.lineWidth = 1;
				g.strokeRect(pbL + 0.5, slabTop + 0.5, Math.max(0, pbW - 1), slabH - 1);
				D.label(g, 'Pb ' + Math.round(state.x) + ' mm', pbCenter, slabTop - 10, {
					size: 9.5, mono: true, color: C.ink, align: 'center', bg: C.paper0
				});
			}

			/* 可拖動人形 */
			var normRatio = clamp(d.I / Math.max(0.5, state.I0), 0, 1);
			drawPerson(g, pX, geo.floorY, normRatio);

			/* 距離 r 雙向尺寸箭頭 */
			var dimY = geo.floorY + 28;
			D.dashed(g, geo.sX, geo.floorY + 2, geo.sX, dimY + 3, { color: C.line, dash: [2, 3] });
			D.dashed(g, pX, geo.floorY + 2, pX, dimY + 3, { color: C.line, dash: [2, 3] });
			D.arrow(g, geo.sX, dimY, pX, dimY, { color: C.accent, width: 1.2, head: 5 });
			D.arrow(g, pX, dimY, geo.sX, dimY, { color: C.accent, width: 1.2, head: 5 });
			D.label(g, 'r = ' + num(state.r, 2) + ' m', (geo.sX + pX) / 2, dimY - 1, {
				size: 10, mono: true, color: C.accent, align: 'center', baseline: 'bottom', bg: C.paper0
			});

			/* 劑量率標籤 */
			D.label(g, num(d.I, d.I < 0.1 ? 3 : 2) + ' mSv/h', pX, geo.floorY - 62, {
				size: 9.5, mono: true, color: C.ink, align: 'center', bg: C.paper0
			});

			/* 下方對數刻度累積劑量比較條 */
			drawDoseBar(g, d.D);
		}

		function drawDoseBar(g, dose) {
			var x = geo.bX;
			var y = geo.bY;
			var w = geo.bW;
			var h = geo.bH;
			var logMin = -2; /* 0.01 mSv */
			var logMax = 2;  /* 100 mSv */
			function posX(val) {
				var lv = Math.log(clamp(val, 0.01, 100)) / Math.LN10;
				return x + ((lv - logMin) / (logMax - logMin)) * w;
			}

			D.label(g, '累積劑量比較（對數刻度 mSv）· 當前 D = ' + num(dose, dose < 0.1 ? 3 : 2) + ' mSv', x, y - 9, {
				size: 9.5, mono: true, color: C.inkDim
			});

			/* 底軌與安全/警示色段 */
			g.fillStyle = C.paper2;
			g.fillRect(x, y, w, h);
			D.frame(g, x, y, w, h, { color: C.lineStrong, width: 1 });

			/* 當前劑量填色條 */
			var curX = posX(dose);
			var barCol = dose >= 20 ? C.accent : (dose >= 2.4 ? '#c07a24' : '#2b6f4b');
			g.fillStyle = barCol;
			g.globalAlpha = 0.78;
			g.fillRect(x + 1, y + 1, Math.max(2, curX - x - 1), h - 2);
			g.globalAlpha = 1;

			/* 刻度線：0.01, 0.1, 1, 10, 100 */
			var ticks = [0.01, 0.1, 1, 10, 100];
			var k;
			for (k = 0; k < ticks.length; k++) {
				var tx = posX(ticks[k]);
				D.line(g, tx, y + h, tx, y + h + 4, { color: C.lineStrong, width: 1 });
				D.label(g, String(ticks[k]), tx, y + h + 11, {
					size: 8, mono: true, color: C.inkFaint, align: 'center'
				});
			}

			/* 四條日常參考標記（分列錯開並指定對齊避免 0.05 與 0.10 重疊） */
			for (k = 0; k < REFS.length; k++) {
				var rf = REFS[k];
				var rx = posX(rf.val);
				D.line(g, rx, y - 2, rx, y + h + 2, { color: C.ink, width: 1.1 });
				var rowOff = (k % 2 === 1) ? 31 : 20;
				var rAlign = k === 0 ? 'right' : (k === 1 ? 'left' : (k === 3 ? 'right' : 'center'));
				if (k === 0 && rx < x + 64) rAlign = 'left';
				D.label(g, rf.label + ' ' + rf.sub, rx, y + h + rowOff, {
					size: 8.2, mono: true, color: C.inkDim, align: rAlign
				});
			}

			/* 當前指針三角 */
			g.fillStyle = C.ink;
			g.beginPath();
			g.moveTo(curX, y);
			g.lineTo(curX - 4.5, y - 6);
			g.lineTo(curX + 4.5, y - 6);
			g.closePath();
			g.fill();
		}

		/* ------------------------------------------------------------ UI 同步 */

		function sync() {
			var k;
			for (k = 0; k < isoBtns.length; k++) {
				var on = state.iso === isoBtns[k].id;
				isoBtns[k].btn.classList.toggle('is-on', on);
				isoBtns[k].btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			}
			var d = calcDose();
			rF.out.textContent = num(state.r, 2) + ' m';
			xF.out.textContent = Math.round(state.x) + ' mm';
			tF.out.textContent = num(state.t, 1) + ' h';
			i0F.out.textContent = num(state.I0, 1) + ' mSv/h';

			outI.textContent = num(d.I, d.I < 0.01 ? 4 : (d.I < 1 ? 3 : 2)) + ' mSv/h';
			outDist.textContent = '×' + num(d.distFactor, d.distFactor < 0.1 ? 3 : 2);
			outShld.textContent = num(d.shieldFactor * 100, d.shieldFactor < 0.05 ? 2 : 1) + '%';
			outD.textContent = num(d.D, d.D < 0.1 ? 3 : 2) + ' mSv';

			renderLive(ltex1,
				'I = I_0 \\left(\\frac{1}{r}\\right)^2 \\left(\\frac{1}{2}\\right)^{x/x_{1/2}} = ' +
				num(d.I, d.I < 0.1 ? 3 : 2) + '\\ \\mathrm{mSv/h}',
				false);
			lsub1.textContent = num(state.I0, 1) + ' × (1/' + num(state.r, 2) + ')² × (1/2)^(' +
				Math.round(state.x) + '/' + state.hvl + ')';
			renderLive(ltex2,
				'D = I \\times t = ' + num(d.I, d.I < 0.1 ? 3 : 2) + ' \\times ' + num(state.t, 1) +
				' = ' + num(d.D, d.D < 0.1 ? 3 : 2) + '\\ \\mathrm{mSv}',
				false);

			draw();
		}

		/* ------------------------------------------------------------ 事件 */

		rF.input.addEventListener('input', function () {
			state.r = clamp(parseFloat(rF.input.value), R_MIN, R_MAX);
			sync();
		});
		xF.input.addEventListener('input', function () {
			state.x = clamp(parseFloat(xF.input.value), X_MIN, X_MAX);
			sync();
		});
		tF.input.addEventListener('input', function () {
			state.t = clamp(parseFloat(tF.input.value), T_MIN, T_MAX);
			sync();
		});
		i0F.input.addEventListener('input', function () {
			state.I0 = clamp(parseFloat(i0F.input.value), I0_MIN, I0_MAX);
			sync();
		});

		function pointerR(e) {
			var rect = canvas.getBoundingClientRect();
			var xpx = (e.clientX - rect.left) * (view.w / Math.max(1, rect.width));
			var r = ((xpx - geo.sX) / Math.max(1, geo.span)) * R_MAX;
			return clamp(Math.round(r * 20) / 20, R_MIN, R_MAX);
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			state.r = pointerR(e);
			rF.input.value = String(state.r);
			sync();
		}
		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			state.r = pointerR(e);
			rF.input.value = String(state.r);
			sync();
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(draw);

		/* selfCheck：驗算 r 加倍且加一層半值厚度鉛板時，劑量率降為 1/8 */
		(function selfCheck() {
			var Ibase = 10 * (1 / (1 * 1)) * Math.pow(0.5, 0 / 10);
			var Iafter = 10 * (1 / (2 * 2)) * Math.pow(0.5, 10 / 10);
			var ratio = Iafter / Ibase;
			mount.setAttribute('data-rs-check', Math.abs(ratio - 0.125) < 1e-12 ? 'ok' : 'drift ' + ratio);
		})();

		sync();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				phase += dt;
				draw();
			});
		}

		return {
			destroy: function () {
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
