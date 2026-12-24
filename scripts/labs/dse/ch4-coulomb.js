/**
 * ch4-coulomb.js — 01 庫侖定律
 *
 * 上半部為兩個可拖動的點電荷 Q₁、Q₂（正紅負藍），畫出等大反向靜電力箭頭（長度取對數比例）
 * 與距離 r；下半部繪出 F–r 平方反比曲線，標示當前點與 2r → F/4 對照點。
 */
(function () {
	'use strict';

	window.DSELab.define('coulomb', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var EPS0 = 8.854e-12;
		var K_E = 1 / (4 * Math.PI * EPS0);
		var POS_COL = '#c8372d';
		var NEG_COL = '#235f9e';
		var NEU_COL = C.inkDim;

		var Q_MIN = -5;
		var Q_MAX = 5;
		var R_MIN = 0.2;
		var R_MAX = 2.0;
		var WORLD_W = 2.4;
		var CURVE_N = 120;
		var NO_DASH = [];
		var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

		/* 物理座標：原點在上方畫布中央，+x 向右，+y 向上（繪圖時 y 翻轉） */
		var state = {
			q1: 3.0,
			q2: -2.0,
			x1: -0.5,
			y1: 0,
			x2: 0.5,
			y2: 0
		};
		var dragIdx = -1;
		var view = null;
		var pxPerM = 100;
		var geo = {
			topH: 0, cx: 0, cy: 0, halfW: 0, halfH: 0,
			pX: 0, pY: 0, pW: 0, pH: 0
		};
		var curveX = new Float32Array(CURVE_N);
		var curveY = new Float32Array(CURVE_N);

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function toSup(n) {
			var s = String(n);
			var out = '';
			for (var i = 0; i < s.length; i++) out += SUP[s.charAt(i)] || s.charAt(i);
			return out;
		}
		function fmtSci(v, digits) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var d = digits == null ? 2 : digits;
			var av = Math.abs(v);
			var sign = v < 0 ? '−' : '';
			if (av >= 0.1 && av < 100) return sign + av.toFixed(d);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) {
				m = m / 10;
				e += 1;
			}
			return sign + m.toFixed(d) + ' × 10' + toSup(e);
		}
		function fmtTexSci(v, digits) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var d = digits == null ? 2 : digits;
			var av = Math.abs(v);
			var sign = v < 0 ? '-' : '';
			if (av >= 0.1 && av < 100) return sign + av.toFixed(d);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) {
				m = m / 10;
				e += 1;
			}
			return sign + m.toFixed(d) + '\\times 10^{' + e + '}';
		}
		function renderTex(node, src, display) {
			if (ctx.katex) {
				ctx.katex(node, src, display);
				return;
			}
			if (window.katex && node) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			if (node) node.textContent = src;
		}
		function chargeColor(q) {
			if (q > 0) return POS_COL;
			if (q < 0) return NEG_COL;
			return NEU_COL;
		}
		function chargeRadius(q) {
			return 10 + Math.abs(q) * 1.6;
		}
		function dist() {
			var dx = state.x2 - state.x1;
			var dy = state.y2 - state.y1;
			return Math.sqrt(dx * dx + dy * dy);
		}
		function forceMag(q1uC, q2uC, r) {
			if (q1uC === 0 || q2uC === 0 || r <= 0) return 0;
			return K_E * Math.abs(q1uC * 1e-6 * q2uC * 1e-6) / (r * r);
		}
		function logArrowLen(F, maxLen) {
			if (F <= 0) return 0;
			/* log10(F) 涵蓋約 1e-4 N 到 6 N */
			var logMin = -3.8;
			var logMax = 0.8;
			var t = clamp((Math.log(F) / Math.LN10 - logMin) / (logMax - logMin), 0.08, 1);
			return Math.max(14, maxLen * t);
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '庫侖定律實驗：上半部兩個可拖動點電荷與等大反向受力箭頭，下半部為 F–r 平方反比曲線');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動 Q₁ 或 Q₂ 改變距離 r'));
		stage.appendChild(wrap);

		var legend = mk('div', 'es-legend');
		var lPos = mk('span', 'es-legend__item');
		lPos.appendChild(mk('span', 'es-swatch es-swatch--pos'));
		lPos.appendChild(mk('span', '', '正電荷 (+)'));
		var lNeg = mk('span', 'es-legend__item');
		lNeg.appendChild(mk('span', 'es-swatch es-swatch--neg'));
		lNeg.appendChild(mk('span', '', '負電荷 (−)'));
		var lNote = mk('span', 'es-legend__item', '箭頭長度採對數比例');
		legend.appendChild(lPos);
		legend.appendChild(lNeg);
		legend.appendChild(lNote);
		stage.appendChild(legend);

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

		var gCtrl = fieldGroup('電荷與距離');
		var q1F = sliderField(gCtrl, 'cb-q1', '電荷 Q₁', Q_MIN, Q_MAX, 0.5, state.q1);
		var q2F = sliderField(gCtrl, 'cb-q2', '電荷 Q₂', Q_MIN, Q_MAX, 0.5, state.q2);
		var rF = sliderField(gCtrl, 'cb-r', '距離 r', R_MIN, R_MAX, 0.02, 1.0);

		var gBtn = fieldGroup('快速操作');
		var seg = mk('div', 'dl-seg');
		var btnLike = mk('button', 'dl-btn', '同號相斥');
		btnLike.type = 'button';
		var btnOpp = mk('button', 'dl-btn', '異號相吸');
		btnOpp.type = 'button';
		var btnDouble = mk('button', 'dl-btn', 'r → 2r');
		btnDouble.type = 'button';
		seg.appendChild(btnLike);
		seg.appendChild(btnOpp);
		seg.appendChild(btnDouble);
		gBtn.appendChild(seg);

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
		var outF = readout('靜電力 F', true);
		var outDir = readout('作用方向', false);
		var outR = readout('距離 r', false);
		var outF4 = readout('2r 時 F/4', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var liveRow = mk('div', 'dl-live__row');
		var texBox = mk('span', 'dl-live__tex', '');
		var subBox = mk('p', 'dl-live__sub', '—');
		liveRow.appendChild(texBox);
		liveRow.appendChild(subBox);
		live.appendChild(liveRow);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '箭頭長度採對數比例以同時呈現 mN 至 N 量級；ε₀ = 8.854 × 10⁻¹² F/m。牛頓第三定律保證兩電荷受力大小永遠相等、方向相反。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 幾何 */

		function layout(W, H) {
			geo.topH = H * 0.54;
			geo.cx = W / 2;
			geo.cy = geo.topH * 0.5;
			pxPerM = Math.max(40, (W - 36) / WORLD_W);
			geo.halfW = Math.min(1.06, (W * 0.5 - 22) / pxPerM);
			geo.halfH = Math.max(0.18, (geo.topH * 0.5 - 22) / pxPerM);

			geo.pX = Math.max(46, W * 0.11);
			geo.pY = geo.topH + 14;
			geo.pW = Math.max(80, W - geo.pX - 16);
			geo.pH = Math.max(54, H - geo.pY - 28);
		}
		function toScreenX(wx) { return geo.cx + wx * pxPerM; }
		function toScreenY(wy) { return geo.cy - wy * pxPerM; }
		function toWorldX(sx) { return (sx - geo.cx) / pxPerM; }
		function toWorldY(sy) { return (geo.cy - sy) / pxPerM; }

		function setDistance(targetR) {
			var r = clamp(targetR, R_MIN, R_MAX);
			var dx = state.x2 - state.x1;
			var dy = state.y2 - state.y1;
			var d = Math.sqrt(dx * dx + dy * dy);
			var ux = d > 1e-6 ? dx / d : 1;
			var uy = d > 1e-6 ? dy / d : 0;
			var mx = (state.x1 + state.x2) * 0.5;
			var my = (state.y1 + state.y2) * 0.5;
			/* 若水平放置不夠容納，轉回水平對稱 */
			if (Math.abs(uy * r * 0.5) > geo.halfH * 0.92 && geo.halfH > 0) {
				ux = 1;
				uy = 0;
				my = 0;
			}
			state.x1 = mx - ux * r * 0.5;
			state.y1 = my - uy * r * 0.5;
			state.x2 = mx + ux * r * 0.5;
			state.y2 = my + uy * r * 0.5;
			clampBothInBounds();
		}

		function clampBothInBounds() {
			var hw = geo.halfW > 0 ? geo.halfW : 1.05;
			var hh = geo.halfH > 0 ? geo.halfH : 0.4;
			state.x1 = clamp(state.x1, -hw, hw);
			state.x2 = clamp(state.x2, -hw, hw);
			state.y1 = clamp(state.y1, -hh, hh);
			state.y2 = clamp(state.y2, -hh, hh);
		}

		/* ------------------------------------------------------------ 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			g.setLineDash(NO_DASH);

			var r = clamp(dist(), 0.01, 10);
			var F = forceMag(state.q1, state.q2, r);
			var prod = state.q1 * state.q2;
			var sx1 = toScreenX(state.x1);
			var sy1 = toScreenY(state.y1);
			var sx2 = toScreenX(state.x2);
			var sy2 = toScreenY(state.y2);
			var r1px = chargeRadius(state.q1);
			var r2px = chargeRadius(state.q2);

			/* 上半區淡淡參考格線與分隔 */
			D.line(g, 10, geo.topH, W - 10, geo.topH, { color: C.line, width: 1 });
			D.label(g, '對數比例箭頭', W - 10, 11, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'right'
			});

			/* 連線與距離標示 */
			D.dashed(g, sx1, sy1, sx2, sy2, { color: C.lineStrong, width: 1, dash: [4, 4] });
			var dx = sx2 - sx1;
			var dy = sy2 - sy1;
			var sLen = Math.sqrt(dx * dx + dy * dy);
			if (sLen > 1) {
				var ux = dx / sLen;
				var uy = dy / sLen;
				/* 垂直法向量向上偏移標示 r */
				var nx = uy;
				var ny = -ux;
				if (ny > 0) { nx = -nx; ny = -ny; }
				var mx = (sx1 + sx2) * 0.5 + nx * 16;
				var my = (sy1 + sy2) * 0.5 + ny * 16;
				mx = clamp(mx, 36, W - 36);
				my = clamp(my, 16, geo.topH - 12);
				D.label(g, 'r = ' + r.toFixed(2) + ' m', mx, my, {
					size: 10.5, mono: true, color: C.inkDim, align: 'center', bg: C.paper0, pad: 3
				});

				/* 等大反向受力箭頭 */
				if (F > 0) {
					var maxArrow = Math.min(72, Math.max(36, W * 0.14));
					var aLen = logArrowLen(F, maxArrow);
					/* prod > 0 相斥：Q1 受向左(-u)，Q2 受向右(+u) */
					var dir1 = prod > 0 ? -1 : 1;
					var dir2 = -dir1;
					var a1x = sx1 + dir1 * ux * (r1px + 3);
					var a1y = sy1 + dir1 * uy * (r1px + 3);
					var b1x = a1x + dir1 * ux * aLen;
					var b1y = a1y + dir1 * uy * aLen;
					var a2x = sx2 + dir2 * ux * (r2px + 3);
					var a2y = sy2 + dir2 * uy * (r2px + 3);
					var b2x = a2x + dir2 * ux * aLen;
					var b2y = a2y + dir2 * uy * aLen;

					D.arrow(g, a1x, a1y, b1x, b1y, { color: C.accent, width: 1.9, head: 7 });
					D.arrow(g, a2x, a2y, b2x, b2y, { color: C.accent, width: 1.9, head: 7 });

					var fText1 = 'F₁';
					var fText2 = 'F₂';
					var off1y = b1y + (b1y < 24 ? 12 : -11);
					var off2y = b2y + (b2y < 24 ? 12 : -11);
					D.label(g, fText1, clamp(b1x, 16, W - 16), clamp(off1y, 12, geo.topH - 10), {
						size: 10.5, mono: true, color: C.accent, align: 'center', bg: C.paper0, pad: 2
					});
					D.label(g, fText2, clamp(b2x, 16, W - 16), clamp(off2y, 12, geo.topH - 10), {
						size: 10.5, mono: true, color: C.accent, align: 'center', bg: C.paper0, pad: 2
					});
				}
			}

			drawCharge(g, sx1, sy1, r1px, state.q1, 'Q₁', dragIdx === 0);
			drawCharge(g, sx2, sy2, r2px, state.q2, 'Q₂', dragIdx === 1);

			drawPlot(g, W, H, r, F);
		}

		function drawCharge(g, sx, sy, rad, q, name, active) {
			var col = chargeColor(q);
			if (active) {
				D.dot(g, sx, sy, rad + 5, { color: C.accent, fill: false, width: 1.2 });
			}
			D.dot(g, sx, sy, rad, { color: col, fill: col, stroke: C.paper0, width: 1.5 });
			var sym = q > 0 ? '+' : q < 0 ? '−' : '0';
			D.label(g, sym, sx, sy + 0.5, {
				size: Math.max(11, Math.round(rad * 0.9)), mono: true, color: '#ffffff', align: 'center'
			});
			var qLabel = name + ' (' + (q > 0 ? '+' : q < 0 ? '−' : '') + Math.abs(q).toFixed(1) + ' μC)';
			var ly = sy + rad + 13;
			if (ly > geo.topH - 8) ly = sy - rad - 11;
			D.label(g, qLabel, clamp(sx, 48, view.w - 48), ly, {
				size: 10, mono: true, color: C.ink, align: 'center', bg: C.paper0, pad: 2
			});
		}

		function drawPlot(g, W, H, rCurr, FCurr) {
			var px = geo.pX;
			var py = geo.pY;
			var pw = geo.pW;
			var ph = geo.pH;
			var pBot = py + ph;

			D.frame(g, px, py, pw, ph, { color: C.line, width: 1 });
			D.label(g, 'F–r 平方反比曲線', px + 6, py + 9, {
				size: 10, mono: true, color: C.inkDim
			});

			/* Y 軸最大值取當前電荷在 r = 0.35 m 時的力，兼顧曲線形態與 1..2 m 可讀性 */
			var qProdAbs = Math.abs(state.q1 * state.q2);
			var fRef = qProdAbs > 0 ? forceMag(state.q1, state.q2, 0.35) : 0.1;
			var yMax = fRef * 1.1;
			if (FCurr > yMax * 0.92) yMax = FCurr * 1.12;

			/* 刻度：r = 0.2, 0.5, 1.0, 1.5, 2.0 */
			var ticks = [0.2, 0.5, 1.0, 1.5, 2.0];
			var i, tx;
			for (i = 0; i < ticks.length; i++) {
				tx = px + ((ticks[i] - R_MIN) / (R_MAX - R_MIN)) * pw;
				D.line(g, tx, py, tx, pBot, { color: C.line, width: 0.7 });
				D.label(g, ticks[i].toFixed(1), tx, pBot + 9, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			D.label(g, 'r / m', px + pw, pBot + 20, {
				size: 9.5, mono: true, color: C.inkDim, align: 'right'
			});

			/* Y 軸刻度：0, 0.5 yMax, yMax */
			D.label(g, fmtSci(yMax, 1), px - 5, py + 4, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D.label(g, fmtSci(yMax * 0.5, 1), px - 5, py + ph * 0.5, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D.label(g, '0', px - 5, pBot, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D.label(g, 'F (N)', px - 5, py - 5, {
				size: 9, mono: true, color: C.inkDim, align: 'right', baseline: 'bottom'
			});

			/* 畫曲線（就地寫入 Float32Array） */
			g.save();
			g.beginPath();
			g.rect(px + 0.5, py + 0.5, pw - 1, ph - 1);
			g.clip();
			var rv, fv;
			for (i = 0; i < CURVE_N; i++) {
				rv = R_MIN + (i / (CURVE_N - 1)) * (R_MAX - R_MIN);
				fv = qProdAbs > 0 ? forceMag(state.q1, state.q2, rv) : 0;
				curveX[i] = px + ((rv - R_MIN) / (R_MAX - R_MIN)) * pw;
				curveY[i] = pBot - clamp(fv / yMax, 0, 1.4) * ph;
			}
			g.strokeStyle = C.ink;
			g.lineWidth = 1.5;
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (i = 0; i < CURVE_N; i++) {
				if (i === 0) g.moveTo(curveX[i], curveY[i]);
				else g.lineTo(curveX[i], curveY[i]);
			}
			g.stroke();

			/* 標示 2r → F/4 對照點 */
			var r2 = rCurr * 2;
			if (qProdAbs > 0 && r2 <= R_MAX + 0.001) {
				var x2p = px + ((r2 - R_MIN) / (R_MAX - R_MIN)) * pw;
				var f2p = FCurr * 0.25;
				var y2p = pBot - clamp(f2p / yMax, 0, 1) * ph;
				D.dashed(g, x2p, y2p, x2p, pBot, { color: C.inkFaint, dash: [2, 3] });
				D.dot(g, x2p, y2p, 3.2, { color: C.inkDim, fill: C.paper0, stroke: C.inkDim, width: 1.3 });
				D.label(g, '2r → F/4', clamp(x2p, px + 34, px + pw - 28), Math.max(py + 12, y2p - 10), {
					size: 9.5, mono: true, color: C.inkDim, align: 'center', bg: C.paper0, pad: 2
				});
			}

			/* 標示當前點 */
			var xc = px + ((clamp(rCurr, R_MIN, R_MAX) - R_MIN) / (R_MAX - R_MIN)) * pw;
			var yc = pBot - clamp(FCurr / yMax, 0, 1) * ph;
			D.dashed(g, xc, yc, xc, pBot, { color: C.accent, dash: [3, 3] });
			D.dashed(g, px, yc, xc, yc, { color: C.accent, dash: [3, 3] });
			D.dot(g, xc, yc, 4.2, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1.2 });
			g.restore();
		}

		/* ------------------------------------------------------------ 同步 */

		function sync(redraw) {
			var r = clamp(dist(), R_MIN, R_MAX);
			var F = forceMag(state.q1, state.q2, r);
			var prod = state.q1 * state.q2;

			q1F.out.textContent = (state.q1 > 0 ? '+' : state.q1 < 0 ? '−' : '') + Math.abs(state.q1).toFixed(1) + ' μC';
			q2F.out.textContent = (state.q2 > 0 ? '+' : state.q2 < 0 ? '−' : '') + Math.abs(state.q2).toFixed(1) + ' μC';
			rF.out.textContent = r.toFixed(2) + ' m';
			rF.input.value = r.toFixed(2);

			outF.textContent = F === 0 ? '0 N' : fmtSci(F, 2) + ' N';
			outR.textContent = r.toFixed(2) + ' m';
			outF4.textContent = F === 0 ? '0 N' : fmtSci(F * 0.25, 2) + ' N';

			outDir.classList.remove('es-pos', 'es-neg');
			if (prod === 0) {
				outDir.textContent = '無力';
			} else if (prod > 0) {
				outDir.textContent = '相斥';
				outDir.classList.add('es-pos');
			} else {
				outDir.textContent = '相吸';
				outDir.classList.add('es-neg');
			}

			var q1s = Math.abs(state.q1).toFixed(1);
			var q2s = Math.abs(state.q2).toFixed(1);
			var tex = 'F = \\frac{|Q_1 Q_2|}{4\\pi\\varepsilon_0 r^2} = \\frac{(' + q1s + ')(' + q2s + ')\\times 10^{-12}}{4\\pi\\varepsilon_0 (' + r.toFixed(2) + ')^2} = ' + fmtTexSci(F, 2) + '\\,\\text{N}';
			renderTex(texBox, tex, false);

			if (F === 0) {
				subBox.textContent = '任一電荷為 0 → 靜電力 F = 0 N';
			} else {
				subBox.textContent = 'r 加倍（' + (r * 2).toFixed(2) + ' m）→ F 變 1/4（' + fmtSci(F * 0.25, 2) + ' N）';
			}

			if (redraw !== false) draw();
		}

		/* ------------------------------------------------------------ 事件 */

		function onQ1() {
			state.q1 = parseFloat(q1F.input.value);
			sync();
		}
		function onQ2() {
			state.q2 = parseFloat(q2F.input.value);
			sync();
		}
		function onR() {
			setDistance(parseFloat(rF.input.value));
			sync();
		}
		function onLike() {
			state.q1 = Math.abs(state.q1) || 2.0;
			state.q2 = Math.abs(state.q2) || 2.0;
			q1F.input.value = String(state.q1);
			q2F.input.value = String(state.q2);
			sync();
		}
		function onOpp() {
			state.q1 = Math.abs(state.q1) || 3.0;
			state.q2 = -(Math.abs(state.q2) || 2.0);
			q1F.input.value = String(state.q1);
			q2F.input.value = String(state.q2);
			sync();
		}
		function onDouble() {
			var nr = Math.min(R_MAX, dist() * 2);
			setDistance(nr);
			sync();
		}

		q1F.input.addEventListener('input', onQ1);
		q2F.input.addEventListener('input', onQ2);
		rF.input.addEventListener('input', onR);
		btnLike.addEventListener('click', onLike);
		btnOpp.addEventListener('click', onOpp);
		btnDouble.addEventListener('click', onDouble);

		function pointerPos(e) {
			var rect = canvas.getBoundingClientRect();
			return {
				x: (e.clientX - rect.left) * (view.w / Math.max(1, rect.width)),
				y: (e.clientY - rect.top) * (view.h / Math.max(1, rect.height))
			};
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			var p = pointerPos(e);
			var d1 = Math.hypot(p.x - toScreenX(state.x1), p.y - toScreenY(state.y1));
			var d2 = Math.hypot(p.x - toScreenX(state.x2), p.y - toScreenY(state.y2));
			var hit = 28;
			if (d1 <= hit || d2 <= hit) {
				dragIdx = d1 <= d2 ? 0 : 1;
				e.preventDefault();
				if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
				draw();
			}
		}
		function onMove(e) {
			if (dragIdx < 0) return;
			e.preventDefault();
			var p = pointerPos(e);
			var wx = clamp(toWorldX(p.x), -geo.halfW, geo.halfW);
			var wy = clamp(toWorldY(p.y), -geo.halfH, geo.halfH);
			var ox = dragIdx === 0 ? state.x2 : state.x1;
			var oy = dragIdx === 0 ? state.y2 : state.y1;
			var dx = wx - ox;
			var dy = wy - oy;
			var d = Math.sqrt(dx * dx + dy * dy);
			if (d < R_MIN) {
				if (d < 1e-6) { dx = dragIdx === 0 ? -1 : 1; dy = 0; d = 1; }
				wx = ox + (dx / d) * R_MIN;
				wy = oy + (dy / d) * R_MIN;
			} else if (d > R_MAX) {
				wx = ox + (dx / d) * R_MAX;
				wy = oy + (dy / d) * R_MAX;
			}
			wx = clamp(wx, -geo.halfW, geo.halfW);
			wy = clamp(wy, -geo.halfH, geo.halfH);
			if (dragIdx === 0) { state.x1 = wx; state.y1 = wy; }
			else { state.x2 = wx; state.y2 = wy; }
			sync();
		}
		function onUp(e) {
			if (dragIdx < 0) return;
			dragIdx = -1;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
			draw();
		}

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(function () {
			if (view) layout(view.w, view.h);
			clampBothInBounds();
			draw();
		});

		/* 自檢：1 μC、1 μC、1 m → F ≈ 8.988×10⁻³ N；2r → F/4 */
		(function selfCheck() {
			var f1 = forceMag(1, 1, 1);
			var f2 = forceMag(1, 1, 2);
			var e1 = Math.abs(f1 - 8.98774e-3);
			var e2 = Math.abs(f2 / f1 - 0.25);
			var worst = Math.max(e1, e2);
			mount.setAttribute('data-cb-check', worst < 1e-5 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		if (view) layout(view.w, view.h);
		sync(false);
		draw();

		return {
			destroy: function () {
				q1F.input.removeEventListener('input', onQ1);
				q2F.input.removeEventListener('input', onQ2);
				rF.input.removeEventListener('input', onR);
				btnLike.removeEventListener('click', onLike);
				btnOpp.removeEventListener('click', onOpp);
				btnDouble.removeEventListener('click', onDouble);
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
