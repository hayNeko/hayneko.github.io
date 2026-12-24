/**
 * ch4-circuit-emf.js — 05 串並聯與電池內阻 (IV.b)
 *
 * 上半：標準電路圖（虛線框電池 ε＋內阻 r、串聯／並聯 R₁/R₂、回路電流表 A 與端電壓表 V），
 *       傳統電流電荷點依各支路實際電流大小流動。
 * 下半：端電壓 V–I 特性圖（截距 ε、斜率 −r，疊加負載線 V = I·R_eq 與工作點）。
 */
(function () {
	'use strict';

	window.DSELab.define('circuit-emf', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var state = {
			mode: 'parallel',
			eps: 6.0,
			r: 1.0,
			R1: 10,
			R2: 10
		};

		var COL_WIRE = C.ink;
		var COL_ACC = C.accent;
		var COL_AMMETER = '#22659b';
		var COL_VOLT = '#1f6f43';
		var COL_CELL_BOX = C.inkFaint;

		var view = null;
		var animPhase = 0;

		/* 預先配置循環點陣座標緩衝, 每幀不配置新陣列 */
		var DOT_MAIN = 18;
		var DOT_BR = 8;
		var dotPhaseMain = 0;
		var dotPhaseB1 = 0;
		var dotPhaseB2 = 0;
		var polyMain = [
			[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]
		];
		var polyTopRight = [[0, 0], [0, 0]];
		var polyRest = [[0, 0], [0, 0], [0, 0], [0, 0], [0, 0]];
		var polyParIn = [[0, 0], [0, 0], [0, 0]];
		var polyParOut = [[0, 0], [0, 0], [0, 0], [0, 0]];
		var polyB1 = [[0, 0], [0, 0]];
		var polyB2 = [[0, 0], [0, 0]];
		var segLens = new Float32Array(8);
		var NO_DASH = [];

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		function solve(mode, eps, r, R1, R2) {
			var Req = mode === 'series' ? (R1 + R2) : (R1 * R2) / (R1 + R2);
			var I = eps / (Req + r);
			var V = eps - I * r;
			var P = I * I * Req;
			var I1 = mode === 'series' ? I : V / R1;
			var I2 = mode === 'series' ? I : V / R2;
			var V1 = mode === 'series' ? I * R1 : V;
			var V2 = mode === 'series' ? I * R2 : V;
			return { Req: Req, I: I, V: V, P: P, I1: I1, I2: I2, V1: V1, V2: V2 };
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '串並聯電路與電池內阻實驗：上半為電路圖與即時電表，下半為端電壓 V–I 特性圖');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '電荷點方向：傳統電流（+ → −）；速率示意電流大小'));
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

		var gMode = fieldGroup('連接方式');
		var seg = mk('div', 'dl-seg');
		var btnSer = mk('button', 'dl-btn', '串聯');
		var btnPar = mk('button', 'dl-btn is-on', '並聯');
		btnSer.type = 'button';
		btnPar.type = 'button';
		btnSer.setAttribute('aria-pressed', 'false');
		btnPar.setAttribute('aria-pressed', 'true');
		seg.appendChild(btnSer);
		seg.appendChild(btnPar);
		gMode.appendChild(seg);

		var gCell = fieldGroup('電源參數');
		var fEps = sliderField(gCell, 'ce-eps', '電動勢 ε', 1.5, 12, 0.1, state.eps);
		var fR = sliderField(gCell, 'ce-r', '內阻 r', 0, 5, 0.1, state.r);

		var gLoad = fieldGroup('外電路電阻');
		var fR1 = sliderField(gLoad, 'ce-r1', '電阻 R₁', 1, 30, 0.5, state.R1);
		var fR2 = sliderField(gLoad, 'ce-r2', '電阻 R₂', 1, 30, 0.5, state.R2);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', 'dl-readout' + (extraCls ? ' ' + extraCls : ''));
			var kEl = mk('span', 'dl-readout__k', key);
			var vEl = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(kEl);
			box.appendChild(vEl);
			readouts.appendChild(box);
			return { k: kEl, v: vEl };
		}
		var outReq = readout('R_eq', true);
		var outI = readout('總電流 I', true);
		var outV = readout('端電壓 V', true);
		var outP = readout('外功率 P', true);
		var outBr = readout('支路電流', true, 'ci-wide');

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		function liveRow() {
			var row = mk('div', 'dl-live__row');
			var tex = mk('div', 'dl-live__tex');
			row.appendChild(tex);
			live.appendChild(row);
			return tex;
		}
		var texReq = liveRow();
		var texI = liveRow();
		var texV = liveRow();
		var texP = liveRow();
		var liveSub = mk('p', 'dl-live__sub', '—');
		live.appendChild(liveSub);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '虛線框內為真實電池（理想電動勢 ε 串聯內阻 r）；並聯接在電池兩端的電壓表 V 量度端電壓。電荷移動速率僅作電流強弱示意。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 11' });

		function renderTex(node, src) {
			if (ctx.katex) ctx.katex(node, src, false);
			else if (window.katex) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); }
				catch (e) { node.textContent = src; }
			} else node.textContent = src;
		}

		/* ------------------------------------------------------------ 繪圖輔助 */

		function drawResistor(g, cx, cy, w, h, label, sub, color) {
			g.save();
			g.fillStyle = C.paper0;
			g.strokeStyle = color || C.ink;
			g.lineWidth = 1.5;
			g.setLineDash(NO_DASH);
			g.beginPath();
			g.rect(cx - w / 2, cy - h / 2, w, h);
			g.fill();
			g.stroke();
			g.restore();
			D.label(g, label, cx, cy, { size: 10.5, mono: true, color: color || C.ink, align: 'center' });
			if (sub) {
				D.label(g, sub, cx, cy + h / 2 + 10, { size: 9.5, mono: true, color: C.inkFaint, align: 'center', bg: C.paper0, pad: 2 });
			}
		}

		function drawMeter(g, cx, cy, rad, sym, valText, color) {
			g.save();
			g.fillStyle = C.paper0;
			g.strokeStyle = color;
			g.lineWidth = 1.6;
			g.setLineDash(NO_DASH);
			g.beginPath();
			g.arc(cx, cy, rad, 0, Math.PI * 2);
			g.fill();
			g.stroke();
			g.restore();
			D.label(g, sym, cx, cy - 3.5, { size: 10, mono: true, color: color, align: 'center' });
			D.label(g, valText, cx, cy + 5.5, { size: 8.5, mono: true, color: color, align: 'center' });
		}

		function drawPolylineDots(g, pts, count, phase, color, rad) {
			var n = pts.length - 1;
			if (n < 1 || count < 1) return;
			var total = 0;
			var i;
			for (i = 0; i < n; i++) {
				var dx = pts[i + 1][0] - pts[i][0];
				var dy = pts[i + 1][1] - pts[i][1];
				segLens[i] = Math.sqrt(dx * dx + dy * dy);
				total += segLens[i];
			}
			if (total < 1) return;
			g.save();
			g.fillStyle = color;
			for (i = 0; i < count; i++) {
				var u = ((i / count) + phase) % 1;
				if (u < 0) u += 1;
				var target = u * total;
				var acc = 0;
				var s;
				for (s = 0; s < n; s++) {
					if (target <= acc + segLens[s] || s === n - 1) {
						var frac = segLens[s] > 0 ? (target - acc) / segLens[s] : 0;
						var x = pts[s][0] + (pts[s + 1][0] - pts[s][0]) * frac;
						var y = pts[s][1] + (pts[s + 1][1] - pts[s][1]) * frac;
						g.beginPath();
						g.arc(x, y, rad, 0, Math.PI * 2);
						g.fill();
						break;
					}
					acc += segLens[s];
				}
			}
			g.restore();
		}

		/* ------------------------------------------------------------- 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 100 || H < 100) return;
			var g = view.ctx2d;
			var res = solve(state.mode, state.eps, state.r, state.R1, state.R2);

			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			/* 分隔線: 上半電路 ~56%, 下半 V–I 圖 ~44% */
			var splitY = Math.round(H * 0.56);
			D.line(g, 10, splitY, W - 10, splitY, { color: C.line, width: 1 });

			drawCircuit(g, W, splitY, res);
			drawVIGraph(g, W, H, splitY, res);
		}

		function drawCircuit(g, W, H, res) {
			var padX = clamp(W * 0.09, 28, 56);
			var left = padX;
			var right = W - padX;
			var topY = Math.max(26, H * 0.24);
			var botY = H - Math.max(26, H * 0.19);
			var midX = (left + right) / 2;
			var meterR = clamp(Math.min(W, H) * 0.072, 15, 21);

			D.label(g, state.mode === 'series' ? '串聯電路' : '並聯電路', 10, 11, {
				size: 10.5, mono: true, color: C.inkDim
			});

			/* 上支路: 虛線框電池 ε + 內阻 r */
			var boxW = clamp((right - left) * 0.44, 116, 176);
			var boxH = Math.max(38, Math.min(50, H * 0.22));
			var boxL = midX - boxW / 2 - clamp(W * 0.06, 10, 26);
			var boxR = boxL + boxW;
			D.frame(g, boxL, topY - boxH / 2, boxW, boxH, { color: COL_CELL_BOX, dash: [4, 3], width: 1 });
			D.label(g, '真實電池', boxL + 6, topY - boxH / 2 - 7, { size: 9, mono: true, color: C.inkFaint });

			/* 外框主線 (左、上左、上右、右) */
			D.line(g, left, topY, boxL, topY, { color: COL_WIRE, width: 1.5 });
			D.line(g, boxR, topY, right, topY, { color: COL_WIRE, width: 1.5 });
			D.line(g, left, topY, left, botY, { color: COL_WIRE, width: 1.5 });
			D.line(g, right, topY, right, botY, { color: COL_WIRE, width: 1.5 });

			/* 電池內部: 左邊 - 極, 右邊 + 極 (所以傳統電流向右流出 → 順時針繞回路) */
			var cellX = boxL + boxW * 0.3;
			var rInX = boxL + boxW * 0.72;
			D.line(g, boxL, topY, cellX - 6, topY, { color: COL_WIRE, width: 1.5 });
			D.line(g, cellX + 6, topY, rInX - 20, topY, { color: COL_WIRE, width: 1.5 });
			D.line(g, rInX + 20, topY, boxR, topY, { color: COL_WIRE, width: 1.5 });

			/* 短粗 − 與長細 + */
			D.line(g, cellX - 6, topY - 8, cellX - 6, topY + 8, { color: C.ink, width: 3 });
			D.line(g, cellX + 6, topY - 14, cellX + 6, topY + 14, { color: C.ink, width: 1.6 });
			D.label(g, '+', cellX + 12, topY - 12, { size: 10, mono: true, color: COL_ACC });
			D.label(g, '−', cellX - 15, topY - 12, { size: 10, mono: true, color: C.inkDim });
			D.label(g, 'ε=' + num(state.eps, 1) + 'V', cellX, topY + 18, { size: 9.5, mono: true, color: C.ink, align: 'center', bg: C.paper0, pad: 1 });

			/* 內阻 r */
			drawResistor(g, rInX, topY, 36, 17, 'r', num(state.r, 1) + 'Ω', C.inkDim);

			/* 並聯在電池端點的電壓表 V (掛在主迴路左右兩節點之間) */
			var juncL = left;
			var juncR = right;
			var vLineY = topY + Math.min(48, (botY - topY) * 0.38);
			D.line(g, juncL, vLineY, midX - meterR - 10, vLineY, { color: COL_VOLT, width: 1.1, dash: [3, 3] });
			D.line(g, midX + meterR + 10, vLineY, juncR, vLineY, { color: COL_VOLT, width: 1.1, dash: [3, 3] });
			D.dot(g, juncL, vLineY, 2.5, { color: COL_VOLT, fill: COL_VOLT, stroke: false });
			D.dot(g, juncR, vLineY, 2.5, { color: COL_VOLT, fill: COL_VOLT, stroke: false });

			/* 電流表 A (在右邊導線上, 或空間緊湊時放在上右水平線上) */
			var aPosX = right;
			var aPosY = (topY + botY) * 0.56;
			if (Math.abs(aPosY - vLineY) < meterR * 1.9) {
				aPosY = topY;
				aPosX = (boxR + right) / 2;
			}

			polyTopRight[0][0] = boxR; polyTopRight[0][1] = topY;
			polyTopRight[1][0] = right; polyTopRight[1][1] = topY;

			if (state.mode === 'series') {
				D.line(g, left, botY, right, botY, { color: COL_WIRE, width: 1.5 });

				drawPolylineDots(g, polyTopRight, 3, dotPhaseMain, COL_ACC, 2.3);
				polyRest[0][0] = right; polyRest[0][1] = topY;
				polyRest[1][0] = right; polyRest[1][1] = botY;
				polyRest[2][0] = left; polyRest[2][1] = botY;
				polyRest[3][0] = left; polyRest[3][1] = topY;
				polyRest[4][0] = boxL; polyRest[4][1] = topY;
				drawPolylineDots(g, polyRest, DOT_MAIN - 3, dotPhaseMain, COL_ACC, 2.3);

				var rw = clamp((right - left) * 0.22, 54, 78);
				var rh = 20;
				var r1X = left + (right - left) * 0.32;
				var r2X = left + (right - left) * 0.68;
				drawResistor(g, r1X, botY, rw, rh, 'R₁=' + num(state.R1, 0) + 'Ω', 'V₁=' + num(res.V1, 2) + 'V', C.ink);
				drawResistor(g, r2X, botY, rw, rh, 'R₂=' + num(state.R2, 0) + 'Ω', 'V₂=' + num(res.V2, 2) + 'V', C.ink);

				/* 電流方向箭頭 */
				D.arrow(g, midX + 12, botY - 12, midX - 12, botY - 12, { color: COL_ACC, width: 1.1, head: 5 });
			} else {
				/* 並聯: 在 bottom 上下兩條支路 */
				var b1Y = botY - 22;
				var b2Y = botY + 14;
				var jL = left + (right - left) * 0.14;
				var jR = right - (right - left) * 0.14;

				D.line(g, left, botY, jL, botY, { color: COL_WIRE, width: 1.5 });
				D.line(g, jR, botY, right, botY, { color: COL_WIRE, width: 1.5 });
				D.line(g, jL, b1Y, jL, b2Y, { color: COL_WIRE, width: 1.5 });
				D.line(g, jR, b1Y, jR, b2Y, { color: COL_WIRE, width: 1.5 });
				D.line(g, jL, b1Y, jR, b1Y, { color: COL_WIRE, width: 1.5 });
				D.line(g, jL, b2Y, jR, b2Y, { color: COL_WIRE, width: 1.5 });

				D.dot(g, jL, botY, 3, { color: C.ink, fill: C.ink, stroke: false });
				D.dot(g, jR, botY, 3, { color: C.ink, fill: C.ink, stroke: false });

				/* 主幹電流點 */
				drawPolylineDots(g, polyTopRight, 3, dotPhaseMain, COL_ACC, 2.3);
				polyParIn[0][0] = right; polyParIn[0][1] = topY;
				polyParIn[1][0] = right; polyParIn[1][1] = botY;
				polyParIn[2][0] = jR; polyParIn[2][1] = botY;
				drawPolylineDots(g, polyParIn, 5, dotPhaseMain, COL_ACC, 2.3);
				polyParOut[0][0] = jL; polyParOut[0][1] = botY;
				polyParOut[1][0] = left; polyParOut[1][1] = botY;
				polyParOut[2][0] = left; polyParOut[2][1] = topY;
				polyParOut[3][0] = boxL; polyParOut[3][1] = topY;
				drawPolylineDots(g, polyParOut, 6, dotPhaseMain, COL_ACC, 2.3);

				/* 兩條支路各自流點 (速度 ∝ I₁, I₂) */
				polyB1[0][0] = jR; polyB1[0][1] = b1Y;
				polyB1[1][0] = jL; polyB1[1][1] = b1Y;
				drawPolylineDots(g, polyB1, DOT_BR, dotPhaseB1, COL_ACC, 2.0);

				polyB2[0][0] = jR; polyB2[0][1] = b2Y;
				polyB2[1][0] = jL; polyB2[1][1] = b2Y;
				drawPolylineDots(g, polyB2, DOT_BR, dotPhaseB2, COL_AMMETER, 2.0);

				var prw = clamp((jR - jL) * 0.44, 62, 92);
				drawResistor(g, midX, b1Y, prw, 18, 'R₁=' + num(state.R1, 0) + 'Ω', null, C.ink);
				drawResistor(g, midX, b2Y, prw, 18, 'R₂=' + num(state.R2, 0) + 'Ω', null, C.ink);

				D.label(g, 'I₁=' + num(res.I1, 2) + 'A', jR - 6, b1Y - 11, { size: 9, mono: true, color: COL_ACC, align: 'right', bg: C.paper0, pad: 1 });
				D.label(g, 'I₂=' + num(res.I2, 2) + 'A', jR - 6, b2Y + 12, { size: 9, mono: true, color: COL_AMMETER, align: 'right', bg: C.paper0, pad: 1 });
			}

			/* 繪製電表壓在流動點之上 */
			drawMeter(g, aPosX, aPosY, meterR, 'A', num(res.I, 2) + 'A', COL_AMMETER);
			drawMeter(g, midX, vLineY, meterR, 'V', num(res.V, 2) + 'V', COL_VOLT);
		}

		function drawVIGraph(g, W, H, splitY, res) {
			var gL = 46;
			var gR = W - 20;
			var gT = splitY + 36;
			var gB = H - 34; /* 留 24px 給 .dl-hint */
			var gW = Math.max(40, gR - gL);
			var gH = Math.max(30, gB - gT);

			D.label(g, '端電壓 V–I 圖（截距 ε，斜率 −r）', 10, splitY + 10, { size: 10.5, mono: true, color: C.inkDim });

			/* 座標範圍: V 固定比 ε 稍大; I 依工作電流及短路電流選取易讀刻度 */
			var vMax = Math.max(6, Math.ceil(state.eps / 2) * 2 + 1);
			var iSc = state.r > 0.01 ? state.eps / state.r : Infinity;
			var iMax = isFinite(iSc)
				? clamp(Math.ceil(Math.max(res.I * 1.35, Math.min(iSc * 1.08, 12))), 2, 14)
				: clamp(Math.ceil(res.I * 1.6), 2, 14);
			if (iMax < res.I * 1.15) iMax = Math.ceil(res.I * 1.25);

			function px(iVal) { return gL + (iVal / iMax) * gW; }
			function py(vVal) { return gB - (vVal / vMax) * gH; }

			/* 淺格線 */
			var iStep = iMax <= 4 ? 1 : (iMax <= 8 ? 2 : 3);
			var vStep = vMax <= 6 ? 2 : (vMax <= 10 ? 2 : 4);
			var iv, vv;
			for (iv = 0; iv <= iMax; iv += iStep) {
				D.line(g, px(iv), gT, px(iv), gB, { color: C.line, width: 0.7 });
				D.label(g, String(iv), px(iv), gB + 8, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
			}
			for (vv = 0; vv <= vMax; vv += vStep) {
				D.line(g, gL, py(vv), gR, py(vv), { color: C.line, width: 0.7 });
				D.label(g, String(vv), gL - 6, py(vv), { size: 9, mono: true, color: C.inkFaint, align: 'right' });
			}

			/* 軸 */
			D.arrow(g, gL, gB, gR + 8, gB, { color: C.ink, width: 1.2, head: 5 });
			D.arrow(g, gL, gB, gL, gT - 8, { color: C.ink, width: 1.2, head: 5 });
			D.label(g, 'I / A', gR + 6, gB - 9, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });
			D.label(g, 'V / V', gL + 5, gT - 6, { size: 9.5, mono: true, color: C.inkDim, align: 'left' });

			/* 負載線 V = I * R_eq */
			var iLoadEnd = Math.min(iMax, vMax / Math.max(res.Req, 0.01));
			D.dashed(g, px(0), py(0), px(iLoadEnd), py(iLoadEnd * res.Req), { color: C.inkFaint, width: 1, dash: [3, 3] });

			/* 電池特性線 V = ε - Ir (裁切在圖框內) */
			var iEnd = state.r > 0.001 ? Math.min(iMax, state.eps / state.r) : iMax;
			var vEnd = Math.max(0, state.eps - iEnd * state.r);
			D.line(g, px(0), py(state.eps), px(iEnd), py(vEnd), { color: COL_VOLT, width: 2 });

			/* y 截距點 ε */
			D.dot(g, px(0), py(state.eps), 3.2, { color: COL_VOLT, fill: C.paper0, width: 1.5 });
			D.label(g, 'ε=' + num(state.eps, 1), px(0) + 6, py(state.eps) - 6, {
				size: 9.5, mono: true, color: COL_VOLT, align: 'left', bg: C.paper0, pad: 1
			});

			/* 工作點 */
			var ox = px(res.I);
			var oy = py(res.V);
			D.dashed(g, ox, oy, ox, gB, { color: COL_ACC, width: 1, dash: [2, 3] });
			D.dashed(g, gL, oy, ox, oy, { color: COL_ACC, width: 1, dash: [2, 3] });
			D.dot(g, ox, oy, 4.2, { color: COL_ACC, fill: COL_ACC, stroke: false });

			var lblText = '(' + num(res.I, 2) + ' A, ' + num(res.V, 2) + ' V)';
			var lblAlign = ox > gL + gW * 0.62 ? 'right' : 'left';
			var lblX = lblAlign === 'right' ? ox - 8 : ox + 8;
			var lblY = oy < gT + 18 ? oy + 12 : oy - 10;
			D.label(g, lblText, lblX, lblY, {
				size: 9.5, mono: true, color: COL_ACC, align: lblAlign, bg: C.paper0, pad: 2
			});

			/* 斜率標注 */
			var slopeTxt = state.r > 0 ? '斜率 = −' + num(state.r, 1) + ' Ω' : '理想電池 (r = 0)';
			D.label(g, slopeTxt, gR - 4, gT + 8, { size: 9.5, mono: true, color: COL_VOLT, align: 'right', bg: C.paper0, pad: 1 });
		}

		/* ------------------------------------------------------------ 同步 */

		function sync(redraw) {
			var res = solve(state.mode, state.eps, state.r, state.R1, state.R2);

			fEps.out.textContent = num(state.eps, 1) + ' V';
			fR.out.textContent = num(state.r, 1) + ' Ω';
			fR1.out.textContent = num(state.R1, 1) + ' Ω';
			fR2.out.textContent = num(state.R2, 1) + ' Ω';

			outReq.v.textContent = num(res.Req, 2) + ' Ω';
			outI.v.textContent = num(res.I, 2) + ' A';
			outV.v.textContent = num(res.V, 2) + ' V';
			outP.v.textContent = num(res.P, 2) + ' W';

			if (state.mode === 'series') {
				outBr.k.textContent = '分壓 V₁ / V₂';
				outBr.v.textContent = num(res.V1, 2) + ' V / ' + num(res.V2, 2) + ' V';
				renderTex(texReq, 'R_s = R_1 + R_2 = ' + num(state.R1, 1) + ' + ' + num(state.R2, 1) + ' = ' + num(res.Req, 2) + '\\,\\Omega');
			} else {
				outBr.k.textContent = '支路 I₁ / I₂';
				outBr.v.textContent = num(res.I1, 2) + ' A / ' + num(res.I2, 2) + ' A';
				renderTex(texReq, '\\frac{1}{R_p} = \\frac{1}{' + num(state.R1, 1) + '} + \\frac{1}{' + num(state.R2, 1) + '} \\Rightarrow R_p = ' + num(res.Req, 2) + '\\,\\Omega');
			}
			renderTex(texI, 'I = \\frac{\\varepsilon}{R+r} = \\frac{' + num(state.eps, 1) + '}{' + num(res.Req, 2) + '+' + num(state.r, 1) + '} = ' + num(res.I, 2) + '\\,\\mathrm{A}');
			renderTex(texV, 'V = \\varepsilon - Ir = ' + num(state.eps, 1) + ' - ' + num(res.I, 2) + '\\times' + num(state.r, 1) + ' = ' + num(res.V, 2) + '\\,\\mathrm{V}');
			renderTex(texP, 'P = I^2 R = ' + num(res.I, 2) + '^2 \\times ' + num(res.Req, 2) + ' = ' + num(res.P, 2) + '\\,\\mathrm{W}');

			var iSc = state.r > 0 ? state.eps / state.r : Infinity;
			liveSub.textContent = isFinite(iSc)
				? '內阻耗散 I²r = ' + num(res.I * res.I * state.r, 2) + ' W · 短路電流 = ' + num(iSc, 2) + ' A'
				: '理想電源 (r = 0)：端電壓恆等於 ε = ' + num(state.eps, 1) + ' V';

			if (redraw !== false) draw();
		}

		function setMode(next) {
			if (next === state.mode) return;
			state.mode = next;
			var isSer = next === 'series';
			btnSer.classList.toggle('is-on', isSer);
			btnPar.classList.toggle('is-on', !isSer);
			btnSer.setAttribute('aria-pressed', isSer ? 'true' : 'false');
			btnPar.setAttribute('aria-pressed', !isSer ? 'true' : 'false');
			sync();
		}

		/* ------------------------------------------------------------ 事件 */

		btnSer.addEventListener('click', function () { setMode('series'); });
		btnPar.addEventListener('click', function () { setMode('parallel'); });

		fEps.input.addEventListener('input', function () {
			state.eps = clamp(parseFloat(fEps.input.value), 1.5, 12);
			sync();
		});
		fR.input.addEventListener('input', function () {
			state.r = clamp(parseFloat(fR.input.value), 0, 5);
			sync();
		});
		fR1.input.addEventListener('input', function () {
			state.R1 = clamp(parseFloat(fR1.input.value), 1, 30);
			sync();
		});
		fR2.input.addEventListener('input', function () {
			state.R2 = clamp(parseFloat(fR2.input.value), 1, 30);
			sync();
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: ε=6 V, r=1 Ω, R₁=R₂=10 Ω 並聯 → R_eq=5, I=1 A, V=5 V */
		(function selfCheck() {
			var t = solve('parallel', 6, 1, 10, 10);
			var worst = Math.max(
				Math.abs(t.Req - 5),
				Math.abs(t.I - 1),
				Math.abs(t.V - 5),
				Math.abs(t.I1 - 0.5),
				Math.abs(t.P - 5)
			);
			mount.setAttribute('data-ce-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		sync(false);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt) {
				var res = solve(state.mode, state.eps, state.r, state.R1, state.R2);
				/* 流動速率正比於各支路電流 (平滑壓縮以免超高電流閃爍) */
				var speedMain = Math.min(0.45, 0.045 * res.I);
				var speedB1 = Math.min(0.45, 0.075 * res.I1);
				var speedB2 = Math.min(0.45, 0.075 * res.I2);
				dotPhaseMain = (dotPhaseMain + dt * speedMain) % 1;
				dotPhaseB1 = (dotPhaseB1 + dt * speedB1) % 1;
				dotPhaseB2 = (dotPhaseB2 + dt * speedB2) % 1;
				animPhase += dt;
				draw();
			});
		}
		draw();

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
