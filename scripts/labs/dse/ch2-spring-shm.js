/**
 * ch2-spring-shm.js — 彈性勢能與簡諧運動 (DSE 物理 · II.d · 延伸)
 *
 * 左半為光滑水平軌道上的螺旋彈簧與可直接拖動的方塊 m，即時繪出回復力
 * F = −kx 與速度 v 箭頭；右上同步捲動 x–t（實線）與 v–t（虛線）呈現
 * 90° 相位差；右下即時顯示彈性勢能 E_pe、動能 E_k 與總機械能條狀圖。
 * 無阻尼與輕阻尼皆採精確解析步進矩陣，確保無阻尼時總機械能零漂移。
 */
(function () {
	'use strict';

	var TAU = Math.PI * 2;
	var K_MIN = 10;
	var K_MAX = 200;
	var M_MIN = 0.2;
	var M_MAX = 5.0;
	var A_MIN = 0.05;
	var A_MAX = 0.40;
	var ZETA_DAMP = 0.075;
	var WIN_T = 4.0;
	var HIST_N = 240;
	var SAMPLE_DT = 0.018;

	window.DSELab.define('spring-shm', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var doc = document;

		var state = {
			k: 100,
			m: 1.0,
			A: 0.25,
			damped: false,
			playing: !ctx.reduced,
			t: 0,
			x: 0.25,
			v: 0
		};

		var view = null;
		var stopRaf = null;
		var dragging = false;
		var wasPlaying = false;
		var sampleAcc = 0;
		var uiAcc = 0;

		/* 預配置波形環形緩衝，每幀不配置任何陣列 */
		var histT = new Float32Array(HIST_N);
		var histX = new Float32Array(HIST_N);
		var histV = new Float32Array(HIST_N);
		var histCount = 0;
		var histHead = 0;

		var NO_DASH = [];
		var DASH_4 = [4, 4];
		var DASH_2 = [2, 3];

		var geo = {
			simX: 0, simY: 0, simW: 0, simH: 0,
			wallX: 0, trackY: 0, eqX: 0, pxPerM: 100, blockW: 34, blockH: 28,
			plotX: 0, plotW: 0,
			wavTop: 0, wavH: 0,
			barTop: 0, barH: 0
		};

		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.5, head: 6.5, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oFrame = { color: '', width: 1, dash: null };
		var oDot = { color: '', fill: '', stroke: false, width: 1 };
		var oHandle = { color: '', fill: '', size: 8, width: 1.2 };

		/* ---------------------------------------------------------------- 小工具 */

		function mk(tag, cls, text) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}

		function num(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			if (Math.abs(v) < 5e-5) v = 0;
			return v.toFixed(d);
		}

		function renderTex(node, src) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, false);
				return;
			}
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex && window.katex.render) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: false });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width == null ? 1 : width;
			oLine.dash = dash || NO_DASH;
			D.line(g, x1, y1, x2, y2, oLine);
		}

		function arw(g, x1, y1, x2, y2, color, width, head) {
			oArrow.color = color;
			oArrow.width = width == null ? 1.6 : width;
			oArrow.head = head == null ? 6.5 : head;
			oArrow.dash = NO_DASH;
			D.arrow(g, x1, y1, x2, y2, oArrow);
		}

		function lbl(g, text, x, y, color, size, align, baseline, bg) {
			oLabel.color = color;
			oLabel.size = size == null ? 10 : size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.bg = bg || null;
			D.label(g, text, x, y, oLabel);
		}

		function frm(g, x, y, w, h, color) {
			oFrame.color = color;
			oFrame.width = 1;
			oFrame.dash = NO_DASH;
			D.frame(g, x, y, w, h, oFrame);
		}

		function dot(g, x, y, r, color) {
			oDot.color = color;
			oDot.fill = color;
			oDot.stroke = false;
			D.dot(g, x, y, r, oDot);
		}

		/* ---------------------------------------------------------------- 物理 */

		function omegaOf(k, m) {
			return Math.sqrt(k / m);
		}

		function periodOf(k, m) {
			return TAU * Math.sqrt(m / k);
		}

		/* 精確解析步進：對任意 (x0, v0) 在 dt 後的值，無阻尼時能量守恆至機器精度 */
		function advanceOscillator(x0, v0, k, m, damped, dt, out) {
			var w = omegaOf(k, m);
			if (!damped) {
				var cs = Math.cos(w * dt);
				var sn = Math.sin(w * dt);
				out.x = x0 * cs + (v0 / w) * sn;
				out.v = -x0 * w * sn + v0 * cs;
			} else {
				var gamma = ZETA_DAMP * w;
				var wd = w * Math.sqrt(1 - ZETA_DAMP * ZETA_DAMP);
				var dec = Math.exp(-gamma * dt);
				var csd = Math.cos(wd * dt);
				var snd = Math.sin(wd * dt);
				out.x = dec * (x0 * csd + ((v0 + gamma * x0) / wd) * snd);
				out.v = dec * (v0 * csd - ((gamma * v0 + w * w * x0) / wd) * snd);
			}
			return out;
		}

		var stepBuf = { x: 0, v: 0 };

		function pushSample() {
			histT[histHead] = state.t;
			histX[histHead] = state.x;
			histV[histHead] = state.v;
			histHead = (histHead + 1) % HIST_N;
			if (histCount < HIST_N) histCount++;
		}

		function resetSim(keepPlay) {
			state.t = 0;
			state.x = state.A;
			state.v = 0;
			histCount = 0;
			histHead = 0;
			sampleAcc = 0;
			if (!keepPlay) state.playing = !ctx.reduced;
			pushSample();
			if (ctx.reduced) {
				/* 減少動態模式下預先填充一個半週期波形供對照相位與能量 */
				var i, dtStep = SAMPLE_DT;
				var totalSteps = Math.min(HIST_N - 2, Math.ceil((periodOf(state.k, state.m) * 1.5) / dtStep));
				for (i = 0; i < totalSteps; i++) {
					advanceOscillator(state.x, state.v, state.k, state.m, state.damped, dtStep, stepBuf);
					state.x = stepBuf.x;
					state.v = stepBuf.v;
					state.t += dtStep;
					pushSample();
				}
			}
			syncControls();
			syncLive();
			draw();
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.style.touchAction = 'none';
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '水平彈簧簡諧運動模擬：左半可拖動方塊拉伸或壓縮彈簧，右上為 x–t 與 v–t 波形，右下為彈性勢能與動能條狀圖');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '左右拖動方塊 m，直接拉伸或壓縮彈簧'));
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

		var gParam = fieldGroup('彈簧與振子');
		var kF = sliderField(gParam, 'sh-k', '彈簧常數 k', K_MIN, K_MAX, 1, state.k);
		var mF = sliderField(gParam, 'sh-m', '質量 m', M_MIN, M_MAX, 0.1, state.m);
		var aF = sliderField(gParam, 'sh-a', '初始振幅 A', A_MIN, A_MAX, 0.01, state.A);

		var gDamp = fieldGroup('阻尼與控制');
		var segDamp = mk('div', 'dl-seg');
		var btnUndamp = mk('button', 'dl-btn is-on', '無阻尼');
		var btnDamp = mk('button', 'dl-btn', '輕阻尼');
		btnUndamp.type = 'button';
		btnDamp.type = 'button';
		btnUndamp.setAttribute('aria-pressed', 'true');
		btnDamp.setAttribute('aria-pressed', 'false');
		segDamp.appendChild(btnUndamp);
		segDamp.appendChild(btnDamp);
		gDamp.appendChild(segDamp);

		var segCtrl = mk('div', 'dl-seg');
		var playBtn = mk('button', 'dl-btn', '暫停');
		playBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn', '重設');
		resetBtn.type = 'button';
		segCtrl.appendChild(playBtn);
		segCtrl.appendChild(resetBtn);
		gDamp.appendChild(segCtrl);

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
		var outX = readout('位移 x', true);
		var outF = readout('回復力 F', true);
		var outT = readout('週期 T', true);
		var outEpe = readout('彈性勢能 E_pe', true);
		var outEk = readout('動能 E_k', true);
		var outEtot = readout('總機械能 E', true);

		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var liveRow1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '—');
		liveRow1.appendChild(tex1);
		liveRow1.appendChild(sub1);

		var liveRow2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		var sub2 = mk('p', 'dl-live__sub', '—');
		liveRow2.appendChild(tex2);
		liveRow2.appendChild(sub2);

		var liveRow3 = mk('div', 'dl-live__row');
		var tex3 = mk('span', 'dl-live__tex');
		var sub3 = mk('p', 'dl-live__sub', '—');
		liveRow3.appendChild(tex3);
		liveRow3.appendChild(sub3);

		liveWrap.appendChild(liveRow1);
		liveWrap.appendChild(liveRow2);
		liveWrap.appendChild(liveRow3);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '水平光滑軌道無重力偏移，時間按實時 1:1 步進；位移、回復力 F 與速度 v 箭頭採示意比例尺，右上 v–t 虛線按最大速率 ωA 歸一化以突顯 90° 相位差。');
		if (ctx.reduced) note.textContent += ' 已依系統減少動態設定靜態展示波形，仍可拖動方塊或按「播放」檢視動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 版面 */

		function layout(W, H) {
			var pad = Math.max(8, Math.round(W * 0.02));
			var botPad = 24;
			var gap = Math.max(8, Math.round(W * 0.022));
			var usableW = Math.max(120, W - pad * 2);
			var usableH = Math.max(80, H - pad - botPad);

			geo.simX = pad;
			geo.simY = pad;
			geo.simW = Math.max(110, Math.round(usableW * 0.50));
			geo.simH = usableH;

			geo.wallX = geo.simX + Math.max(14, Math.round(geo.simW * 0.09));
			geo.trackY = geo.simY + Math.round(geo.simH * 0.62);
			geo.blockW = clamp(Math.round(geo.simW * 0.14), 24, 38);
			geo.blockH = clamp(Math.round(geo.simH * 0.16), 22, 34);

			var rightLim = geo.simX + geo.simW - 14 - geo.blockW * 0.5;
			var leftLim = geo.wallX + 34 + geo.blockW * 0.5;
			var spanPx = Math.max(40, rightLim - leftLim);
			geo.eqX = leftLim + spanPx * 0.5;
			geo.pxPerM = (spanPx * 0.5) / A_MAX;

			geo.plotX = geo.simX + geo.simW + gap;
			geo.plotW = Math.max(90, usableW - geo.simW - gap);

			var pGap = Math.max(6, Math.round(usableH * 0.04));
			geo.wavTop = pad;
			geo.wavH = Math.max(40, Math.round((usableH - pGap) * 0.54));
			geo.barTop = geo.wavTop + geo.wavH + pGap;
			geo.barH = Math.max(36, usableH - geo.wavH - pGap);
		}

		/* ---------------------------------------------------------------- 繪製 */

		function drawSpring(g, x0, x1, y, coils, amp) {
			var len = x1 - x0;
			if (len < 8) len = 8;
			var lead = Math.min(8, len * 0.12);
			var body = Math.max(4, len - lead * 2);
			var segs = coils * 2;
			var i, px, py;

			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.5;
			g.lineJoin = 'round';
			g.lineCap = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			g.moveTo(x0, y);
			g.lineTo(x0 + lead, y);
			for (i = 1; i < segs; i++) {
				px = x0 + lead + (i / segs) * body;
				py = y + (i % 2 === 1 ? -amp : amp);
				g.lineTo(px, py);
			}
			g.lineTo(x0 + lead + body, y);
			g.lineTo(x1, y);
			g.stroke();
			g.restore();
		}

		function drawSimPane(g) {
			var x = geo.simX;
			var y = geo.simY;
			var w = geo.simW;
			var h = geo.simH;
			var wx = geo.wallX;
			var ty = geo.trackY;
			var bw = geo.blockW;
			var bh = geo.blockH;

			frm(g, x, y, w, h, C.line);
			lbl(g, '水平彈簧振子（光滑軌道）', x + 7, y + 10, C.inkDim, 10, 'left', 'middle');

			/* 光滑軌道與固定牆 */
			ln(g, wx, ty, x + w - 8, ty, C.lineStrong, 1.4, NO_DASH);
			ln(g, wx, ty - bh * 1.45, wx, ty, C.ink, 1.8, NO_DASH);
			g.save();
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.beginPath();
			var hy;
			for (hy = ty - bh * 1.35; hy <= ty - 2; hy += 7) {
				g.moveTo(wx, hy);
				g.lineTo(wx - 7, hy + 5);
			}
			g.stroke();
			g.restore();

			/* 平衡線 x = 0 與振幅刻度 */
			ln(g, geo.eqX, y + 24, geo.eqX, ty + 20, C.lineStrong, 1, DASH_4);
			lbl(g, 'x = 0', geo.eqX, ty + 29, C.inkDim, 9, 'center', 'middle');

			var aPx = state.A * geo.pxPerM;
			ln(g, geo.eqX - aPx, ty - 4, geo.eqX - aPx, ty + 6, C.line, 1, NO_DASH);
			ln(g, geo.eqX + aPx, ty - 4, geo.eqX + aPx, ty + 6, C.line, 1, NO_DASH);
			lbl(g, '-A', geo.eqX - aPx, ty + 14, C.inkFaint, 8.5, 'center', 'middle');
			lbl(g, '+A', geo.eqX + aPx, ty + 14, C.inkFaint, 8.5, 'center', 'middle');

			/* 方塊位置 */
			var bx = geo.eqX + state.x * geo.pxPerM;
			var by = ty - bh * 0.5;
			var springY = by;

			/* 螺旋彈簧 */
			drawSpring(g, wx, bx - bw * 0.5, springY, 10, Math.min(8, bh * 0.3));

			/* 方塊本體 */
			g.save();
			g.fillStyle = dragging ? (C.accentSoft || C.paper1) : (C.paper1 || C.paper0);
			g.strokeStyle = dragging ? C.accent : C.ink;
			g.lineWidth = 1.6;
			g.beginPath();
			g.rect(Math.round(bx - bw * 0.5) + 0.5, Math.round(by - bh * 0.5) + 0.5, Math.round(bw), Math.round(bh));
			g.fill();
			g.stroke();
			g.restore();

			lbl(g, 'm', bx, by, C.ink, 11, 'center', 'middle');
			oHandle.color = C.accent;
			oHandle.fill = C.paper0;
			oHandle.size = 7;
			D.handle(g, bx, ty, oHandle);

			/* 回復力箭頭 F = -kx（方向與位移 x 相反） */
			var Fval = -state.k * state.x;
			var FmaxRef = Math.max(state.k * state.A, 5);
			var maxArrow = Math.min(geo.simW * 0.28, 56);
			if (Math.abs(Fval) > 0.05) {
				var fLen = clamp((Math.abs(Fval) / FmaxRef) * maxArrow, 10, maxArrow);
				var fDir = Fval > 0 ? 1 : -1;
				var fStartX = bx + fDir * (bw * 0.5 + 2);
				var fEndX = clamp(fStartX + fDir * fLen, x + 8, x + w - 8);
				arw(g, fStartX, by, fEndX, by, C.accent, 1.8, 6.5);
				lbl(
					g,
					'F',
					fEndX + fDir * 6,
					by - 10,
					C.accent,
					9.5,
					fDir > 0 ? 'left' : 'right',
					'middle',
					C.paper0
				);
			}

			/* 速度箭頭 v（置於方塊上方） */
			var vmaxRef = Math.max(state.A * omegaOf(state.k, state.m), 0.2);
			if (Math.abs(state.v) > 0.02) {
				var vLen = clamp((Math.abs(state.v) / vmaxRef) * maxArrow, 10, maxArrow);
				var vDir = state.v > 0 ? 1 : -1;
				var vy = by - bh * 0.5 - 14;
				var vEndX = clamp(bx + vDir * vLen, x + 8, x + w - 8);
				arw(g, bx, vy, vEndX, vy, C.ink, 1.5, 6);
				lbl(
					g,
					'v',
					vEndX + vDir * 5,
					vy,
					C.ink,
					9.5,
					vDir > 0 ? 'left' : 'right',
					'middle',
					C.paper0
				);
			}

			/* 位移數值標記 */
			lbl(g, 'x = ' + (state.x >= 0 ? '+' : '') + num(state.x, 2) + ' m', x + w - 7, y + 10, C.inkDim, 9.5, 'right', 'middle');
		}

		function drawWavePane(g) {
			var x = geo.plotX;
			var y = geo.wavTop;
			var w = geo.plotW;
			var h = geo.wavH;
			var pL = x + 10;
			var pR = x + w - 10;
			var pT = y + 20;
			var pB = y + h - 12;
			var pW = Math.max(20, pR - pL);
			var pH = Math.max(18, pB - pT);
			var midY = (pT + pB) * 0.5;
			var halfH = pH * 0.44;

			frm(g, x, y, w, h, C.line);
			lbl(g, 'x–t / v–t', x + 6, y + 9, C.inkDim, 9.5, 'left', 'middle');
			lbl(g, '— x  -- v', x + w - 6, y + 9, C.inkFaint, 8.5, 'right', 'middle');

			ln(g, pL, midY, pR, midY, C.line, 1, NO_DASH);
			ln(g, pL, pT, pL, pB, C.line, 1, DASH_2);

			if (histCount < 2) return;

			var tEnd = state.t > WIN_T ? state.t : WIN_T;
			var tStart = tEnd - WIN_T;
			var xScale = Math.max(state.A, 0.08);
			var vScale = Math.max(xScale * omegaOf(state.k, state.m), 0.2);
			var startIdx = (histHead - histCount + HIST_N) % HIST_N;
			var i, idx, px, py;

			g.save();
			g.beginPath();
			g.rect(pL, pT, pW, pH);
			g.clip();

			/* v–t 虛線 */
			g.strokeStyle = C.accent;
			g.lineWidth = 1.2;
			g.lineJoin = 'round';
			g.setLineDash(DASH_4);
			g.beginPath();
			var lastX = pL, lastVy = midY;
			for (i = 0; i < histCount; i++) {
				idx = (startIdx + i) % HIST_N;
				px = pL + ((histT[idx] - tStart) / WIN_T) * pW;
				py = midY - (histV[idx] / vScale) * halfH;
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
				lastX = px;
				lastVy = py;
			}
			g.stroke();

			/* x–t 實線 */
			g.strokeStyle = C.ink;
			g.lineWidth = 1.6;
			g.setLineDash(NO_DASH);
			g.beginPath();
			var lastXy = midY;
			for (i = 0; i < histCount; i++) {
				idx = (startIdx + i) % HIST_N;
				px = pL + ((histT[idx] - tStart) / WIN_T) * pW;
				py = midY - (histX[idx] / xScale) * halfH;
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
				lastXy = py;
			}
			g.stroke();
			g.restore();

			dot(g, clamp(lastX, pL, pR), clamp(lastXy, pT, pB), 2.6, C.ink);
			dot(g, clamp(lastX, pL, pR), clamp(lastVy, pT, pB), 2.4, C.accent);
		}

		function drawEnergyPane(g) {
			var x = geo.plotX;
			var y = geo.barTop;
			var w = geo.plotW;
			var h = geo.barH;

			frm(g, x, y, w, h, C.line);
			lbl(g, '即時能量（J）', x + 6, y + 9, C.inkDim, 9.5, 'left', 'middle');

			var Epe = 0.5 * state.k * state.x * state.x;
			var Ek = 0.5 * state.m * state.v * state.v;
			var Etot = Epe + Ek;
			var Eref = Math.max(0.5 * state.k * state.A * state.A, Etot, 0.05);

			var labW = 36;
			var valW = 42;
			var barX = x + labW + 4;
			var barMaxW = Math.max(20, w - labW - valW - 14);
			var rowTop = y + 20;
			var rowH = Math.max(12, (h - 24) / 3);
			var barH = clamp(rowH * 0.58, 7, 13);

			function drawRow(idx, labelText, val, color) {
				var cy = rowTop + (idx + 0.5) * rowH;
				var bw = clamp((val / Eref) * barMaxW, 0, barMaxW);
				lbl(g, labelText, x + 6, cy, C.inkDim, 9, 'left', 'middle');
				g.save();
				g.fillStyle = C.paper1 || C.paper0;
				g.strokeStyle = C.line;
				g.lineWidth = 1;
				g.fillRect(barX, cy - barH * 0.5, barMaxW, barH);
				g.strokeRect(Math.round(barX) + 0.5, Math.round(cy - barH * 0.5) + 0.5, Math.round(barMaxW), Math.round(barH));
				if (bw > 0.5) {
					g.fillStyle = color;
					g.fillRect(barX, cy - barH * 0.5, bw, barH);
				}
				g.restore();
				lbl(g, num(val, 2), x + w - 6, cy, C.ink, 9, 'right', 'middle');
			}

			drawRow(0, 'E_pe', Epe, C.accent);
			drawRow(1, 'E_k', Ek, C.ink);
			drawRow(2, 'E_tot', Etot, C.inkDim);
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawSimPane(g);
			drawWavePane(g);
			drawEnergyPane(g);
		}

		/* ---------------------------------------------------------------- 讀數與公式 */

		function syncControls() {
			kF.out.textContent = num(state.k, 0) + ' N/m';
			mF.out.textContent = num(state.m, 1) + ' kg';
			aF.out.textContent = num(state.A, 2) + ' m';

			btnUndamp.setAttribute('aria-pressed', state.damped ? 'false' : 'true');
			btnDamp.setAttribute('aria-pressed', state.damped ? 'true' : 'false');
			if (state.damped) {
				btnUndamp.classList.remove('is-on');
				btnDamp.classList.add('is-on');
			} else {
				btnUndamp.classList.add('is-on');
				btnDamp.classList.remove('is-on');
			}

			playBtn.textContent = state.playing ? '暫停' : '播放';
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
			if (state.playing) playBtn.classList.add('is-on');
			else playBtn.classList.remove('is-on');
		}

		function syncLive() {
			var F = -state.k * state.x;
			var T = periodOf(state.k, state.m);
			var w = omegaOf(state.k, state.m);
			var Epe = 0.5 * state.k * state.x * state.x;
			var Ek = 0.5 * state.m * state.v * state.v;
			var Etot = Epe + Ek;

			outX.textContent = (state.x >= 0 ? '+' : '') + num(state.x, 3) + ' m';
			outF.textContent = num(F, 2) + ' N';
			outT.textContent = num(T, 3) + ' s';
			outEpe.textContent = num(Epe, 3) + ' J';
			outEk.textContent = num(Ek, 3) + ' J';
			outEtot.textContent = num(Etot, 3) + ' J';

			renderTex(
				tex1,
				'F = -kx = -(' + num(state.k, 0) + ')(' + num(state.x, 2) + ') = ' + num(F, 2) + '\\ \\text{N}'
			);
			sub1.textContent = '速度 v = ' + num(state.v, 2) + ' m/s · 加速度 a = F/m = ' + num(F / state.m, 2) + ' m/s²';

			renderTex(
				tex2,
				'E_{pe} = \\tfrac{1}{2}kx^2 = \\tfrac{1}{2}(' + num(state.k, 0) + ')(' + num(state.x, 2) + ')^2 = ' + num(Epe, 3) + '\\ \\text{J}'
			);
			sub2.textContent = 'E_k = ' + num(Ek, 3) + ' J · E_total = ' + num(Etot, 3) + ' J' + (state.damped ? '（阻尼耗散）' : '（機械能守恆）');

			renderTex(
				tex3,
				'T = 2\\pi\\sqrt{\\frac{m}{k}} = 2\\pi\\sqrt{\\frac{' + num(state.m, 1) + '}{' + num(state.k, 0) + '}} = ' + num(T, 3) + '\\ \\text{s}'
			);
			sub3.textContent = 'ω = √(k/m) = ' + num(w, 2) + ' rad/s · 頻率 f = ' + num(1 / T, 2) + ' Hz（與振幅 A 無關）';
		}

		/* ---------------------------------------------------------------- 步進與拖曳 */

		function step(dt) {
			if (!state.playing || dragging || dt <= 0) return;
			advanceOscillator(state.x, state.v, state.k, state.m, state.damped, dt, stepBuf);
			state.x = stepBuf.x;
			state.v = stepBuf.v;
			state.t += dt;

			sampleAcc += dt;
			if (sampleAcc >= SAMPLE_DT) {
				sampleAcc = sampleAcc % SAMPLE_DT;
				pushSample();
			}

			uiAcc += dt;
			if (uiAcc >= 0.1) {
				uiAcc = 0;
				syncLive();
			}
			draw();
		}

		function pointerToX(e) {
			var r = canvas.getBoundingClientRect();
			var px = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			var xm = (px - geo.eqX) / Math.max(1, geo.pxPerM);
			return clamp(xm, -A_MAX, A_MAX);
		}

		function inSimArea(e) {
			var r = canvas.getBoundingClientRect();
			var px = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			return px <= geo.simX + geo.simW + 10;
		}

		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			if (!inSimArea(e)) return;
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			wasPlaying = state.playing;
			state.x = pointerToX(e);
			state.v = 0;
			state.A = clamp(Math.abs(state.x), A_MIN, A_MAX);
			aF.input.value = String(state.A);
			syncControls();
			syncLive();
			draw();
		}

		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			state.x = pointerToX(e);
			state.v = 0;
			state.A = clamp(Math.abs(state.x), A_MIN, A_MAX);
			aF.input.value = String(state.A);
			syncControls();
			syncLive();
			draw();
		}

		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
			pushSample();
			state.playing = wasPlaying;
			syncControls();
			syncLive();
			draw();
		}

		/* ---------------------------------------------------------------- 控制事件 */

		function onKInput() {
			state.k = clamp(parseFloat(kF.input.value), K_MIN, K_MAX);
			syncControls();
			syncLive();
			draw();
		}

		function onMInput() {
			state.m = clamp(parseFloat(mF.input.value), M_MIN, M_MAX);
			syncControls();
			syncLive();
			draw();
		}

		function onAInput() {
			state.A = clamp(parseFloat(aF.input.value), A_MIN, A_MAX);
			state.x = state.A;
			state.v = 0;
			state.t = 0;
			histCount = 0;
			histHead = 0;
			pushSample();
			syncControls();
			syncLive();
			draw();
		}

		function setDamped(flag) {
			if (state.damped === flag) return;
			state.damped = flag;
			resetSim(true);
		}

		function onUndamp() { setDamped(false); }
		function onDamp() { setDamped(true); }

		function onPlayClick() {
			state.playing = !state.playing;
			syncControls();
			if (state.playing) draw();
		}

		function onResetClick() {
			resetSim(false);
		}

		kF.input.addEventListener('input', onKInput);
		mF.input.addEventListener('input', onMInput);
		aF.input.addEventListener('input', onAInput);
		btnUndamp.addEventListener('click', onUndamp);
		btnDamp.addEventListener('click', onDamp);
		playBtn.addEventListener('click', onPlayClick);
		resetBtn.addEventListener('click', onResetClick);
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(draw);

		/* 自檢：k=100, m=1 → T = 2π/10 ≈ 0.62832 s，無阻尼時 ½kx² + ½mv² = ½kA² */
		(function selfCheck() {
			var worst = 0;
			var T = periodOf(100, 1);
			worst = Math.max(worst, Math.abs(T - TAU / 10));
			var A0 = 0.25;
			var E0 = 0.5 * 100 * A0 * A0;
			var probe = { x: A0, v: 0 };
			var ts = [0.09, 0.21, 0.37, T];
			var i, E;
			for (i = 0; i < ts.length; i++) {
				advanceOscillator(A0, 0, 100, 1, false, ts[i], probe);
				E = 0.5 * 100 * probe.x * probe.x + 0.5 * 1 * probe.v * probe.v;
				worst = Math.max(worst, Math.abs(E - E0));
			}
			mount.setAttribute('data-sh-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetSim(false);
		stopRaf = ctx.raf(function (dt) {
			step(dt);
		});

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				kF.input.removeEventListener('input', onKInput);
				mF.input.removeEventListener('input', onMInput);
				aF.input.removeEventListener('input', onAInput);
				btnUndamp.removeEventListener('click', onUndamp);
				btnDamp.removeEventListener('click', onDamp);
				playBtn.removeEventListener('click', onPlayClick);
				resetBtn.removeEventListener('click', onResetClick);
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
