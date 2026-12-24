/**
 * ch1-gas-laws.js — 06 三大氣體定律 (I.d)
 *
 * 左側為活塞汽缸（內含彈性碰撞粒子與圓形壓力錶，可拖動活塞把手改變體積）；
 * 右側即時繪製對應圖線：
 *   - 波義耳定律（T 固定）：p–V 雙曲線，可切換 p–1/V 直線
 *   - 查理定律（p 固定）：V–T(°C) 直線，向左虛線外推交於 −273.15 °C
 *   - 壓強定律（V 固定）：p–T(°C) 直線，向左虛線外推交於 −273.15 °C
 * 單位技巧：p (kPa) × V (L) = p (10³ Pa) × V (10⁻³ m³) = pV (J)，因此
 * p[kPa] · V[L] = n · R · T[K] 數值嚴格相等（R = 8.31 J mol⁻¹ K⁻¹）。
 */
(function () {
	'use strict';

	var R = 8.31;           /* J mol⁻¹ K⁻¹ */
	var K0 = 273.15;        /* 0 °C 對應開爾文 */
	var N_MOL = 1.0;        /* 固定 1.00 mol 理想氣體 */
	var V_MIN = 10.0;       /* L */
	var V_MAX = 50.0;       /* L */
	var TC_MIN = -150;      /* °C */
	var TC_MAX = 300;       /* °C */
	var P_FIXED_CHARLES = 100.0; /* kPa */
	var V_FIXED_PRESS = 25.0;    /* L */
	var T_FIXED_BOYLE_C = 26.85; /* 對應 300.00 K */
	var MAX_PART = 54;

	window.DSELab.define('gas-laws', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var state = {
			mode: 'boyle',     /* 'boyle' | 'charles' | 'pressure' */
			boyleInv: false,   /* true = p–1/V 直線 */
			V: 25.0,           /* L */
			tempC: T_FIXED_BOYLE_C,
			p: 0               /* kPa */
		};
		/* 狀態 1 參考點（用於即時代入 p1V1/T1 = p2V2/T2） */
		var ref1 = { p: 0, V: 20.0, TK: 300.0 };

		var dragging = false;
		var simT = 0;
		var wallFlash = 0;     /* 撞壁高光衰減 */
		var lastTexAt = -1;
		var seed = 10172026;

		function rand() {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		}

		/* 固定長度粒子陣列：[0,1] 相對氣室寬與高（h=0 為頂部活塞，h=1 為底部） */
		var px = new Float32Array(MAX_PART);
		var py = new Float32Array(MAX_PART);
		var vx = new Float32Array(MAX_PART);
		var vy = new Float32Array(MAX_PART);
		var NO_DASH = [];

		var geo = {
			cylX: 0, cylY: 0, cylW: 100, cylH: 140,
			pistonY: 0, botY: 0,
			gx: 0, gy: 0, gw: 100, gh: 100,
			gaugeX: 0, gaugeY: 0, gaugeR: 20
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
		function liveTex(node, src, display) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, display);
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

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '三大氣體定律實驗：左側為可拖動活塞汽缸與壓力錶，右側即時繪製 p–V、V–T 或 p–T 圖線');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '上下拖動活塞把手改變體積 V'));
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
			var out = mk('output', 'dl-field__val gs-out');
			out.setAttribute('for', id);
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			parent.appendChild(row);
			return { row: row, input: input, out: out };
		}

		var gMode = fieldGroup('定律模式');
		var modeSeg = mk('div', 'dl-seg');
		var btnBoyle = mk('button', 'dl-btn is-on', '波義耳');
		var btnCharles = mk('button', 'dl-btn', '查理');
		var btnPress = mk('button', 'dl-btn', '壓強定律');
		btnBoyle.type = 'button';
		btnCharles.type = 'button';
		btnPress.type = 'button';
		btnBoyle.setAttribute('aria-pressed', 'true');
		btnCharles.setAttribute('aria-pressed', 'false');
		btnPress.setAttribute('aria-pressed', 'false');
		modeSeg.appendChild(btnBoyle);
		modeSeg.appendChild(btnCharles);
		modeSeg.appendChild(btnPress);
		gMode.appendChild(modeSeg);

		var statusRow = mk('div', 'gs-status');
		var lockBadge = mk('span', 'dl-badge', 'T 固定（等溫）');
		statusRow.appendChild(lockBadge);
		gMode.appendChild(statusRow);

		var gCtrl = fieldGroup('狀態參量');
		var fV = sliderField(gCtrl, 'gl-v', '體積 V', V_MIN, V_MAX, 0.5, state.V);
		var fT = sliderField(gCtrl, 'gl-t', '溫度 T', TC_MIN, TC_MAX, 1, Math.round(state.tempC));

		var optSeg = mk('div', 'dl-seg');
		var btnInv = mk('button', 'dl-btn', '改畫 p–1/V 直線');
		var btnSet1 = mk('button', 'dl-btn', '記為狀態 1');
		btnInv.type = 'button';
		btnSet1.type = 'button';
		btnInv.setAttribute('aria-pressed', 'false');
		optSeg.appendChild(btnInv);
		optSeg.appendChild(btnSet1);
		gCtrl.appendChild(optSeg);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', 'dl-readout' + (extraCls ? ' ' + extraCls : ''));
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outP = readout('壓強 p', true);
		var outV = readout('體積 V', false);
		var outT = readout('溫度 T', false);
		var outN = readout('物質的量 n', false);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '—');
		row1.appendChild(tex1);
		row1.appendChild(sub1);

		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		var sub2 = mk('p', 'dl-live__sub', '—');
		row2.appendChild(tex2);
		row2.appendChild(sub2);

		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		gLive.appendChild(liveBox);

		var noteText = '代入氣體定律時必須使用開爾文溫度 (K) 與絕對壓強，不可直接代入 °C 或錶壓。1 kPa·L = 1 Pa·m³ = 1 J。畫面粒子數與速率為教學比例示意。';
		if (ctx.reduced) noteText += ' 已依系統設定暫停動態。';
		panel.appendChild(mk('p', 'dl-note', noteText));

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 物理 */

		function TK() {
			return state.tempC + K0;
		}

		function solveState() {
			if (state.mode === 'boyle') {
				state.tempC = T_FIXED_BOYLE_C;
				state.V = clamp(state.V, V_MIN, V_MAX);
				state.p = (N_MOL * R * TK()) / state.V;
			} else if (state.mode === 'charles') {
				state.tempC = clamp(state.tempC, TC_MIN, TC_MAX);
				state.p = P_FIXED_CHARLES;
				state.V = (N_MOL * R * TK()) / state.p;
			} else {
				state.V = V_FIXED_PRESS;
				state.tempC = clamp(state.tempC, TC_MIN, TC_MAX);
				state.p = (N_MOL * R * TK()) / state.V;
			}
		}

		function captureRef1() {
			solveState();
			ref1.p = state.p;
			ref1.V = state.V;
			ref1.TK = TK();
		}

		function initParticles() {
			var i, ang;
			for (i = 0; i < MAX_PART; i++) {
				px[i] = 0.08 + rand() * 0.84;
				py[i] = 0.08 + rand() * 0.84;
				ang = rand() * Math.PI * 2;
				vx[i] = Math.cos(ang) * (0.65 + rand() * 0.65);
				vy[i] = Math.sin(ang) * (0.65 + rand() * 0.65);
			}
		}

		function stepParticles(dt) {
			var speed = Math.sqrt(TK() / 300) * 0.92;
			/* 壓縮體積時 y 方向相對行程較短，粒子垂直撞壁頻率自然增加 */
			var hRatio = state.V / V_MAX;
			var invH = 1 / Math.max(0.2, hRatio);
			var i, hits = 0;
			for (i = 0; i < MAX_PART; i++) {
				px[i] += vx[i] * speed * dt;
				py[i] += vy[i] * speed * invH * dt;
				if (px[i] < 0.04) {
					px[i] = 0.04;
					vx[i] = Math.abs(vx[i]);
					hits++;
				} else if (px[i] > 0.96) {
					px[i] = 0.96;
					vx[i] = -Math.abs(vx[i]);
					hits++;
				}
				if (py[i] < 0.04) {
					py[i] = 0.04;
					vy[i] = Math.abs(vy[i]);
					hits++;
				} else if (py[i] > 0.96) {
					py[i] = 0.96;
					vy[i] = -Math.abs(vy[i]);
					hits++;
				}
			}
			wallFlash = Math.max(0, wallFlash - dt * 3.5);
			if (hits > 0) wallFlash = Math.min(1, wallFlash + hits * 0.08);
		}

		/* ------------------------------------------------------------ 幾何 */

		function layout(W, H) {
			var mx = Math.max(10, W * 0.045);
			var leftW = Math.min(W * 0.34, 200);
			geo.cylW = Math.max(58, leftW * 0.62);
			geo.cylX = mx + 10;
			geo.cylY = Math.max(36, H * 0.16);
			geo.cylH = Math.max(82, H - geo.cylY - 38);
			geo.botY = geo.cylY + geo.cylH;

			var vFrac = clamp(state.V / V_MAX, 0.16, 1.0);
			geo.pistonY = geo.botY - vFrac * geo.cylH;

			geo.gaugeR = clamp(W * 0.042, 16, 25);
			geo.gaugeX = geo.cylX + geo.cylW + geo.gaugeR + 10;
			geo.gaugeY = geo.botY - geo.gaugeR - 2;

			geo.gx = Math.max(geo.gaugeX + geo.gaugeR + 28, W * 0.44);
			geo.gy = Math.max(30, H * 0.14);
			geo.gw = Math.max(80, W - geo.gx - mx - 8);
			geo.gh = Math.max(80, H - geo.gy - 50);
		}

		/* ------------------------------------------------------------ 繪製 */

		function drawCylinder(g) {
			var x = geo.cylX, w = geo.cylW, yTop = geo.cylY, yBot = geo.botY, yp = geo.pistonY;
			var gasH = yBot - yp;
			var i, gx, gy, pxS, pyS;

			/* 汽缸內壁與微光（撞壁頻率高時微紅） */
			g.save();
			var glow = clamp((state.p - 40) / 220, 0, 1);
			g.fillStyle = 'rgba(192, 57, 43, ' + (0.03 + 0.08 * glow + 0.04 * wallFlash) + ')';
			g.fillRect(x, yp, w, gasH);
			g.restore();

			/* 粒子 */
			var pColor = TK() > 420 ? '#c0392b' : (TK() < 230 ? '#2b6cb0' : C.ink);
			g.fillStyle = pColor;
			for (i = 0; i < MAX_PART; i++) {
				pxS = x + px[i] * w;
				pyS = yp + py[i] * gasH;
				g.beginPath();
				g.arc(pxS, pyS, 2.3, 0, Math.PI * 2);
				g.fill();
			}

			/* 汽缸 U 形外殼 */
			D.line(g, x, yTop - 6, x, yBot, { color: C.ink, width: 2 });
			D.line(g, x + w, yTop - 6, x + w, yBot, { color: C.ink, width: 2 });
			D.line(g, x, yBot, x + w, yBot, { color: C.ink, width: 2 });

			/* 體積刻度 */
			for (i = 10; i <= 50; i += 10) {
				var ty = yBot - (i / V_MAX) * geo.cylH;
				D.line(g, x - 5, ty, x, ty, { color: C.lineStrong, width: 1 });
				if (i === 10 || i === 30 || i === 50) {
					D.label(g, String(i), x - 7, ty, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
				}
			}
			D.label(g, 'L', x - 7, yTop - 10, { size: 9, mono: true, color: C.inkFaint, align: 'right' });

			/* 活塞桿與把手 */
			var rodX = x + w * 0.5;
			var rodTop = Math.max(12, yp - 22);
			g.fillStyle = state.mode === 'pressure' ? C.lineStrong : C.ink;
			g.fillRect(x + 2, yp - 6, w - 4, 6);
			D.line(g, rodX, yp - 6, rodX, rodTop, { color: C.ink, width: 2.5 });
			if (state.mode !== 'pressure') {
				D.handle(g, rodX, rodTop, { size: 10, color: C.accent, fill: C.paper0, width: 1.5 });
			} else {
				D.dashed(g, x - 6, yp, x + w + 6, yp, { color: C.accent, width: 1.2, dash: [3, 3] });
				D.label(g, 'V 固定', rodX, Math.max(10, rodTop - 9), {
					size: 9.5, mono: true, color: C.accent, align: 'center'
				});
			}

			/* 連接管 + 壓力錶 */
			gx = geo.gaugeX;
			gy = geo.gaugeY;
			var gr = geo.gaugeR;
			D.line(g, x + w, gy, gx - gr, gy, { color: C.lineStrong, width: 2 });
			D.dot(g, gx, gy, gr, { color: C.ink, fill: C.paper0, width: 1.4 });
			D.arc(g, gx, gy, gr - 4, Math.PI * 0.78, Math.PI * 2.22, { color: C.line, width: 1.2 });
			var pNorm = clamp(state.p / 260, 0, 1);
			var ang = Math.PI * 0.78 + pNorm * (Math.PI * 1.44);
			D.line(g, gx, gy, gx + Math.cos(ang) * (gr - 6), gy + Math.sin(ang) * (gr - 6), {
				color: C.accent, width: 1.5
			});
			D.dot(g, gx, gy, 2.2, { color: C.ink, fill: C.ink, stroke: false });
			D.label(g, Math.round(state.p) + ' kPa', gx, gy + gr + 10, {
				size: 9.5, mono: true, color: C.inkDim, align: 'center'
			});
		}

		function drawGraph(g) {
			var gx = geo.gx, gy = geo.gy, gw = geo.gw, gh = geo.gh;
			var i, steps = 60, tVal, vVal, pVal, sx, sy;

			/* 背景外框與座標軸 */
			D.line(g, gx, gy, gx, gy + gh, { color: C.lineStrong, width: 1.2 });
			D.line(g, gx, gy + gh, gx + gw, gy + gh, { color: C.lineStrong, width: 1.2 });

			if (state.mode === 'boyle' && !state.boyleInv) {
				var pMax = 280;
				var vMinAx = 0, vMaxAx = 55;
				D.label(g, 'p–V 圖（T = ' + num(TK(), 0) + ' K）', gx + 4, gy - 14, {
					size: 10.5, mono: true, color: C.inkDim
				});
				/* p-V 網格 */
				for (i = 10; i <= 50; i += 10) {
					sx = gx + ((i - vMinAx) / (vMaxAx - vMinAx)) * gw;
					D.line(g, sx, gy, sx, gy + gh, { color: C.line, width: 0.7 });
					D.label(g, String(i), sx, gy + gh + 12, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
				}
				for (i = 50; i <= 250; i += 50) {
					sy = gy + gh - (i / pMax) * gh;
					D.line(g, gx, sy, gx + gw, sy, { color: C.line, width: 0.7 });
					D.label(g, String(i), gx - 5, sy, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
				}
				D.label(g, 'V / L', gx + gw, gy + gh + 24, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });
				D.label(g, 'p / kPa', gx, gy - 2, { size: 9, mono: true, color: C.inkFaint, align: 'left', baseline: 'bottom' });

				/* 雙曲線 */
				g.save();
				g.strokeStyle = C.ink;
				g.lineWidth = 1.6;
				g.setLineDash(NO_DASH);
				g.beginPath();
				var started = false;
				for (i = 0; i <= steps; i++) {
					vVal = V_MIN + (i / steps) * (V_MAX - V_MIN);
					pVal = (N_MOL * R * TK()) / vVal;
					if (pVal > pMax) continue;
					sx = gx + (vVal / vMaxAx) * gw;
					sy = gy + gh - (pVal / pMax) * gh;
					if (!started) { g.moveTo(sx, sy); started = true; }
					else g.lineTo(sx, sy);
				}
				g.stroke();
				g.restore();

				/* 狀態 1 與 2 */
				var r1x = gx + (ref1.V / vMaxAx) * gw;
				var r1y = gy + gh - (Math.min(pMax, ref1.p) / pMax) * gh;
				D.dot(g, r1x, r1y, 4, { color: C.inkDim, fill: C.paper0, width: 1.4 });
				var c2x = gx + (state.V / vMaxAx) * gw;
				var c2y = gy + gh - (Math.min(pMax, state.p) / pMax) * gh;
				D.dashed(g, c2x, c2y, c2x, gy + gh, { color: C.accent, dash: [3, 3] });
				D.dashed(g, gx, c2y, c2x, c2y, { color: C.accent, dash: [3, 3] });
				D.dot(g, c2x, c2y, 4.5, { color: C.accent, fill: C.accent, stroke: false });
			} else if (state.mode === 'boyle' && state.boyleInv) {
				var invMax = 0.11; /* L⁻¹ */
				var pMax2 = 280;
				D.label(g, 'p–1/V 圖（過原點直線）', gx + 4, gy - 14, {
					size: 10.5, mono: true, color: C.inkDim
				});
				for (i = 0.02; i <= 0.101; i += 0.02) {
					sx = gx + (i / invMax) * gw;
					D.line(g, sx, gy, sx, gy + gh, { color: C.line, width: 0.7 });
					D.label(g, i.toFixed(2), sx, gy + gh + 12, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
				}
				for (i = 50; i <= 250; i += 50) {
					sy = gy + gh - (i / pMax2) * gh;
					D.line(g, gx, sy, gx + gw, sy, { color: C.line, width: 0.7 });
					D.label(g, String(i), gx - 5, sy, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
				}
				D.label(g, '1/V / L⁻¹', gx + gw, gy + gh + 24, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });
				D.label(g, 'p / kPa', gx, gy - 2, { size: 9, mono: true, color: C.inkFaint, align: 'left', baseline: 'bottom' });

				var slope = N_MOL * R * TK();
				var invA = 1 / V_MAX;
				var invB = 1 / V_MIN;
				D.dashed(g, gx, gy + gh, gx + (invA / invMax) * gw, gy + gh - ((slope * invA) / pMax2) * gh, {
					color: C.inkFaint, dash: [3, 3]
				});
				D.line(
					g,
					gx + (invA / invMax) * gw, gy + gh - ((slope * invA) / pMax2) * gh,
					gx + (invB / invMax) * gw, gy + gh - ((slope * invB) / pMax2) * gh,
					{ color: C.ink, width: 1.6 }
				);
				var r1inv = 1 / ref1.V;
				D.dot(g, gx + (r1inv / invMax) * gw, gy + gh - (Math.min(pMax2, ref1.p) / pMax2) * gh, 4, {
					color: C.inkDim, fill: C.paper0, width: 1.4
				});
				var c2inv = 1 / state.V;
				var px2 = gx + (c2inv / invMax) * gw;
				var py2 = gy + gh - (Math.min(pMax2, state.p) / pMax2) * gh;
				D.dot(g, px2, py2, 4.5, { color: C.accent, fill: C.accent, stroke: false });
			} else {
				/* Charles (V–T°C) 或 Pressure (p–T°C)，含 −273.15 °C 外推 */
				var isCharles = state.mode === 'charles';
				var tMinAx = -300;
				var tMaxAx = 320;
				var yMax = isCharles ? 54 : 220;
				var yStep = isCharles ? 10 : 50;
				var yUnit = isCharles ? 'V / L' : 'p / kPa';
				var title = isCharles
					? 'V–T 圖（p = 100 kPa，外推至 −273.15 °C）'
					: 'p–T 圖（V = 25 L，外推至 −273.15 °C）';
				D.label(g, title, gx + 4, gy - 14, { size: 10, mono: true, color: C.inkDim });

				for (tVal = -200; tVal <= 300; tVal += 100) {
					sx = gx + ((tVal - tMinAx) / (tMaxAx - tMinAx)) * gw;
					D.line(g, sx, gy, sx, gy + gh, { color: tVal === 0 ? C.lineStrong : C.line, width: tVal === 0 ? 1 : 0.7 });
					D.label(g, String(tVal), sx, gy + gh + 12, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
				}
				for (i = yStep; i < yMax; i += yStep) {
					sy = gy + gh - (i / yMax) * gh;
					D.line(g, gx, sy, gx + gw, sy, { color: C.line, width: 0.7 });
					D.label(g, String(i), gx - 5, sy, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
				}
				D.label(g, 'T / °C', gx + gw, gy + gh + 24, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });
				D.label(g, yUnit, gx, gy - 2, { size: 9, mono: true, color: C.inkFaint, align: 'left', baseline: 'bottom' });

				var xZero = gx + ((-K0 - tMinAx) / (tMaxAx - tMinAx)) * gw;
				var xLo = gx + ((TC_MIN - tMinAx) / (tMaxAx - tMinAx)) * gw;
				var xHi = gx + ((TC_MAX - tMinAx) / (tMaxAx - tMinAx)) * gw;
				var valAt = function (tc) {
					return isCharles
						? (N_MOL * R * (tc + K0)) / P_FIXED_CHARLES
						: (N_MOL * R * (tc + K0)) / V_FIXED_PRESS;
				};
				var yLo = gy + gh - (valAt(TC_MIN) / yMax) * gh;
				var yHi = gy + gh - (valAt(TC_MAX) / yMax) * gh;

				/* 向左虛線外推到絕對零度 */
				D.dashed(g, xZero, gy + gh, xLo, yLo, { color: C.accent, width: 1.3, dash: [4, 3] });
				D.line(g, xLo, yLo, xHi, yHi, { color: C.ink, width: 1.6 });

				D.dot(g, xZero, gy + gh, 3.8, { color: C.accent, fill: C.paper0, width: 1.5 });
				D.label(g, '−273 °C', xZero + 4, gy + gh - 9, {
					size: 9, mono: true, color: C.accent, bg: C.paper0
				});

				var r1t = ref1.TK - K0;
				var r1v = isCharles ? ref1.V : ref1.p;
				D.dot(
					g,
					gx + ((r1t - tMinAx) / (tMaxAx - tMinAx)) * gw,
					gy + gh - (Math.min(yMax, r1v) / yMax) * gh,
					4, { color: C.inkDim, fill: C.paper0, width: 1.4 }
				);
				var c2v = isCharles ? state.V : state.p;
				var curX = gx + ((state.tempC - tMinAx) / (tMaxAx - tMinAx)) * gw;
				var curY = gy + gh - (Math.min(yMax, c2v) / yMax) * gh;
				D.dot(g, curX, curY, 4.5, { color: C.accent, fill: C.accent, stroke: false });
			}
		}

		function draw() {
			if (!view) return;
			var W = view.w, H = view.h;
			if (W < 100 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawCylinder(g);
			drawGraph(g);
		}

		/* ------------------------------------------------------------ 讀數 */

		function syncUI(forceTex) {
			solveState();
			fV.input.value = String(state.V);
			fT.input.value = String(Math.round(state.tempC));
			fV.out.textContent = num(state.V, 1) + ' L';
			fT.out.textContent = num(state.tempC, 0) + ' °C';

			outP.textContent = num(state.p, 1) + ' kPa';
			outV.textContent = num(state.V, 1) + ' L';
			outT.textContent = num(TK(), 1) + ' K';
			outN.textContent = num(N_MOL, 2) + ' mol';

			outP.classList.toggle('is-derived', state.mode !== 'charles');
			outV.classList.toggle('is-derived', state.mode === 'charles');
			outT.classList.toggle('is-derived', false);

			var lockV = state.mode === 'pressure';
			var lockT = state.mode === 'boyle';
			fV.input.disabled = lockV;
			fT.input.disabled = lockT;
			fV.row.classList.toggle('gs-field--locked', lockV);
			fT.row.classList.toggle('gs-field--locked', lockT);

			btnInv.classList.toggle('gs-field--off', state.mode !== 'boyle');
			btnInv.classList.toggle('is-on', state.boyleInv);
			btnInv.setAttribute('aria-pressed', state.boyleInv ? 'true' : 'false');

			if (state.mode === 'boyle') lockBadge.textContent = 'T 固定 = 300.0 K（波義耳）';
			else if (state.mode === 'charles') lockBadge.textContent = 'p 固定 = 100.0 kPa（查理）';
			else lockBadge.textContent = 'V 固定 = 25.0 L（壓強定律）';

			if (forceTex || simT - lastTexAt >= 0.12) {
				lastTexAt = simT;
				var r1 = (ref1.p * ref1.V) / ref1.TK;
				var r2 = (state.p * state.V) / TK();
				liveTex(
					tex1,
					'\\frac{p_1V_1}{T_1} = \\frac{' + num(ref1.p, 1) + '\\times ' + num(ref1.V, 1) + '}{' + num(ref1.TK, 1) + '} = ' +
					'\\frac{' + num(state.p, 1) + '\\times ' + num(state.V, 1) + '}{' + num(TK(), 1) + '} = ' + num(r2, 2),
					false
				);
				sub1.textContent = '比值恆等：狀態 1 = ' + num(r1, 2) + ' J/K · 狀態 2 = ' + num(r2, 2) + ' J/K';
				liveTex(
					tex2,
					'pV = nRT \\Rightarrow ' + num(state.p, 1) + '\\times ' + num(state.V, 1) + ' = ' + num(N_MOL, 2) + '\\times 8.31\\times ' + num(TK(), 1),
					false
				);
				sub2.textContent = '目前溫度：' + num(state.tempC, 1) + ' °C = ' + num(TK(), 2) + ' K';
			}
		}

		function setMode(next) {
			if (next === state.mode) return;
			state.mode = next;
			btnBoyle.classList.toggle('is-on', next === 'boyle');
			btnCharles.classList.toggle('is-on', next === 'charles');
			btnPress.classList.toggle('is-on', next === 'pressure');
			btnBoyle.setAttribute('aria-pressed', next === 'boyle' ? 'true' : 'false');
			btnCharles.setAttribute('aria-pressed', next === 'charles' ? 'true' : 'false');
			btnPress.setAttribute('aria-pressed', next === 'pressure' ? 'true' : 'false');

			if (next === 'boyle') {
				state.tempC = T_FIXED_BOYLE_C;
				state.V = 25.0;
			} else if (next === 'charles') {
				state.tempC = 27;
			} else {
				state.V = V_FIXED_PRESS;
				state.tempC = 27;
			}
			captureRef1();
			syncUI(true);
			draw();
		}

		/* ------------------------------------------------------------ 事件 */

		function onVInput() {
			var v = clamp(parseFloat(fV.input.value), V_MIN, V_MAX);
			state.V = v;
			if (state.mode === 'charles') {
				/* p 固定，反推 T */
				var newTK = (P_FIXED_CHARLES * v) / (N_MOL * R);
				state.tempC = clamp(newTK - K0, TC_MIN, TC_MAX);
			}
			syncUI(true);
			draw();
		}
		function onTInput() {
			state.tempC = clamp(parseFloat(fT.input.value), TC_MIN, TC_MAX);
			syncUI(true);
			draw();
		}
		function onBoyle() { setMode('boyle'); }
		function onCharles() { setMode('charles'); }
		function onPress() { setMode('pressure'); }
		function onToggleInv() {
			state.boyleInv = !state.boyleInv;
			syncUI(true);
			draw();
		}
		function onSet1() {
			captureRef1();
			syncUI(true);
			draw();
		}

		function pointerV(e) {
			var r = canvas.getBoundingClientRect();
			var ypx = (e.clientY - r.top) * (view.h / Math.max(1, r.height));
			var frac = (geo.botY - ypx) / Math.max(1, geo.cylH);
			return clamp(frac * V_MAX, V_MIN, V_MAX);
		}
		function onDown(e) {
			if (state.mode === 'pressure') return;
			if (e.button != null && e.button !== 0) return;
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			if (xpx > geo.cylX + geo.cylW + 30) return;
			e.preventDefault();
			dragging = true;
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			state.V = pointerV(e);
			if (state.mode === 'charles') {
				state.tempC = clamp((P_FIXED_CHARLES * state.V) / (N_MOL * R) - K0, TC_MIN, TC_MAX);
			}
			syncUI(true);
			draw();
		}
		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			state.V = pointerV(e);
			if (state.mode === 'charles') {
				state.tempC = clamp((P_FIXED_CHARLES * state.V) / (N_MOL * R) - K0, TC_MIN, TC_MAX);
			}
			syncUI(true);
			draw();
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}

		fV.input.addEventListener('input', onVInput);
		fT.input.addEventListener('input', onTInput);
		btnBoyle.addEventListener('click', onBoyle);
		btnCharles.addEventListener('click', onCharles);
		btnPress.addEventListener('click', onPress);
		btnInv.addEventListener('click', onToggleInv);
		btnSet1.addEventListener('click', onSet1);
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(draw);

		/* 自檢：三模式下 pV/(nT) 必須恆等於 R = 8.31 */
		(function selfCheck() {
			var worst = 0;
			var v1 = 20.0, t1 = 300.0, p1 = (N_MOL * R * t1) / v1;
			worst = Math.max(worst, Math.abs((p1 * v1) / (N_MOL * t1) - R));
			var t2 = 420.0, p2 = 100.0, v2 = (N_MOL * R * t2) / p2;
			worst = Math.max(worst, Math.abs((p2 * v2) / (N_MOL * t2) - R));
			var v3 = 25.0, t3 = 180.0, p3 = (N_MOL * R * t3) / v3;
			worst = Math.max(worst, Math.abs((p3 * v3) / (N_MOL * t3) - R));
			mount.setAttribute('data-gl-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initParticles();
		captureRef1();
		syncUI(true);
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				simT += dt;
				stepParticles(dt);
				draw();
			});
		}

		return {
			destroy: function () {
				fV.input.removeEventListener('input', onVInput);
				fT.input.removeEventListener('input', onTInput);
				btnBoyle.removeEventListener('click', onBoyle);
				btnCharles.removeEventListener('click', onCharles);
				btnPress.removeEventListener('click', onPress);
				btnInv.removeEventListener('click', onToggleInv);
				btnSet1.removeEventListener('click', onSet1);
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
