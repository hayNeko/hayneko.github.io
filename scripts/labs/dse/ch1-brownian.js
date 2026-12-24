/**
 * ch1-brownian.js — 08 布朗運動（延伸 · I.d）
 *
 * 方形觀察窗中央一顆大煙粒，受到大量小氣體分子不均勻的彈性撞擊而作隨機
 * 折線運動。可切換顯示／隱藏小分子以對照顯微鏡真實視野。右側即時繪製
 * 均方位移 ⟨x²⟩–t 圖，並以虛線對照理論比例 ⟨x²⟩ = 2Dt（其中 D ∝ T/r）。
 */
(function () {
	'use strict';

	var D_REF = 1.2;        /* 基準擴散係數 (µm²/s，於 T = 300 K、r = 12) */
	var T_MIN = 100;
	var T_MAX = 800;
	var R_MIN = 6;
	var R_MAX = 24;
	var N_GAS = 110;
	var MAX_TRAIL = 1200;
	var MAX_PLOT = 160;
	var PX_TO_UM = 0.10;    /* 示意比例：1% 箱寬 ≈ 0.10 µm */

	window.DSELab.define('brownian', function (mount, ctx) {
		var D2 = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var state = {
			T: 300,
			r: 12,
			showGas: true,
			paused: false
		};

		var seed = 20260808;
		function rand() {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		}

		/* 煙粒狀態：視覺座標 [0, 1]，另保留連續位移 (ux, uy) 供 ⟨x²⟩ 計算 */
		var sx = 0.5, sy = 0.5;
		var svx = 0, svy = 0;
		var ux = 0, uy = 0;
		var elapsedT = 0;
		var hitCount = 0;
		var lastPlotT = -1;
		var lastTexAt = -1;
		var lastTrailT = -1;

		/* 固定長度小分子與軌跡緩衝（零每幀配置） */
		var gx = new Float32Array(N_GAS);
		var gy = new Float32Array(N_GAS);
		var gvx = new Float32Array(N_GAS);
		var gvy = new Float32Array(N_GAS);

		var trailX = new Float32Array(MAX_TRAIL);
		var trailY = new Float32Array(MAX_TRAIL);
		var trailLen = 0;

		var plotT = new Float32Array(MAX_PLOT);
		var plotMSD = new Float32Array(MAX_PLOT);
		var plotLen = 0;

		var NO_DASH = [];
		var geo = {
			bx: 0, by: 0, bs: 140,
			px: 0, py: 0, pw: 100, ph: 100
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
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '布朗運動模擬：左側方形觀察窗內大煙粒受氣體分子撞擊作隨機折線運動，右側繪製均方位移隨時間變化');
		wrap.appendChild(canvas);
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

		var gCtrl = fieldGroup('實驗參數');
		var fT = sliderField(gCtrl, 'br-t', '溫度 T', T_MIN, T_MAX, 20, state.T);
		var fR = sliderField(gCtrl, 'br-r', '煙粒半徑 r', R_MIN, R_MAX, 1, state.r);

		var seg = mk('div', 'dl-seg');
		var btnGas = mk('button', 'dl-btn is-on', '隱藏小分子');
		var btnPause = mk('button', 'dl-btn', '暫停');
		var btnClear = mk('button', 'dl-btn', '清除軌跡');
		btnGas.type = 'button';
		btnPause.type = 'button';
		btnClear.type = 'button';
		btnGas.setAttribute('aria-pressed', 'true');
		btnPause.setAttribute('aria-pressed', 'false');
		seg.appendChild(btnGas);
		seg.appendChild(btnPause);
		seg.appendChild(btnClear);
		gCtrl.appendChild(seg);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return val;
		}
		var outDist = readout('位移 |r|', true);
		var outMSD = readout('均方位移 ⟨x²⟩', true);
		var outTime = readout('時間 t', false);
		var outHits = readout('撞擊次數', false);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');

		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '—');
		row1.appendChild(tex1);
		row1.appendChild(sub1);

		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		row2.appendChild(tex2);

		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		gLive.appendChild(liveBox);

		var noteText = '延伸課題：愛因斯坦–史托克斯關係指出擴散係數 D ∝ T/r。畫面中位移、微粒大小與撞擊頻率均為教學比例示意；實際顯微鏡下無法直接看見小氣體分子。';
		if (ctx.reduced) noteText += ' 已依系統設定暫停動態。';
		panel.appendChild(mk('p', 'dl-note', noteText));

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 物理 */

		function diffCoeff(T, r) {
			return D_REF * (T / 300) / (r / 12);
		}
		function gasSpeedScale(T) {
			return Math.sqrt(T / 300) * 0.42;
		}
		function smokeRadNorm() {
			return (state.r / 240); /* r=12 -> 0.05 箱寬 */
		}
		function currentDispUm() {
			var dx = ux * 100 * PX_TO_UM;
			var dy = uy * 100 * PX_TO_UM;
			return Math.sqrt(dx * dx + dy * dy);
		}
		function currentMsdUm2() {
			/* 1D 等效均方位移 (Δx² + Δy²)/2，期望值等於 2Dt */
			var dx = ux * 100 * PX_TO_UM;
			var dy = uy * 100 * PX_TO_UM;
			return 0.5 * (dx * dx + dy * dy);
		}

		function pushTrail(x, y) {
			if (trailLen < MAX_TRAIL) {
				trailX[trailLen] = x;
				trailY[trailLen] = y;
				trailLen++;
			} else {
				for (var i = 1; i < MAX_TRAIL; i++) {
					trailX[i - 1] = trailX[i];
					trailY[i - 1] = trailY[i];
				}
				trailX[MAX_TRAIL - 1] = x;
				trailY[MAX_TRAIL - 1] = y;
			}
		}

		function pushPlot(t, msd) {
			if (plotLen < MAX_PLOT) {
				plotT[plotLen] = t;
				plotMSD[plotLen] = msd;
				plotLen++;
			} else {
				/* 超過容量時每隔一筆下取樣，保留完整時間歷程 */
				var half = Math.floor(MAX_PLOT / 2);
				for (var i = 0; i < half; i++) {
					plotT[i] = plotT[i * 2];
					plotMSD[i] = plotMSD[i * 2];
				}
				plotLen = half;
				plotT[plotLen] = t;
				plotMSD[plotLen] = msd;
				plotLen++;
			}
		}

		function initGas() {
			var spd = gasSpeedScale(state.T);
			var sr = smokeRadNorm() + 0.02;
			var i, x, y, ang;
			for (i = 0; i < N_GAS; i++) {
				do {
					x = 0.03 + rand() * 0.94;
					y = 0.03 + rand() * 0.94;
				} while ((x - sx) * (x - sx) + (y - sy) * (y - sy) < sr * sr);
				gx[i] = x;
				gy[i] = y;
				ang = rand() * Math.PI * 2;
				gvx[i] = Math.cos(ang) * spd * (0.7 + rand() * 0.6);
				gvy[i] = Math.sin(ang) * spd * (0.7 + rand() * 0.6);
			}
		}

		function resetTrail() {
			sx = 0.5;
			sy = 0.5;
			svx = 0;
			svy = 0;
			ux = 0;
			uy = 0;
			elapsedT = 0;
			hitCount = 0;
			trailLen = 0;
			plotLen = 0;
			lastPlotT = -1;
			lastTrailT = -1;
			pushTrail(sx, sy);
			pushPlot(0, 0);
		}

		function stepPhysics(dt) {
			var sr = smokeRadNorm();
			var gr = 0.008;
			var minDist = sr + gr;
			var mSmoke = Math.pow(state.r / 6, 2) * 14; /* 煙粒質量隨半徑增大 */
			var mGas = 1.0;
			var invMsum = 1 / (mSmoke + mGas);
			var i, dx, dy, dist2, dist, nx, ny, rvx, rvy, vn, imp;

			/* 推進小分子與牆壁反彈 */
			for (i = 0; i < N_GAS; i++) {
				gx[i] += gvx[i] * dt;
				gy[i] += gvy[i] * dt;
				if (gx[i] < 0.015) { gx[i] = 0.015; gvx[i] = Math.abs(gvx[i]); }
				else if (gx[i] > 0.985) { gx[i] = 0.985; gvx[i] = -Math.abs(gvx[i]); }
				if (gy[i] < 0.015) { gy[i] = 0.015; gvy[i] = Math.abs(gvy[i]); }
				else if (gy[i] > 0.985) { gy[i] = 0.985; gvy[i] = -Math.abs(gvy[i]); }

				/* 與大煙粒 2D 彈性碰撞 */
				dx = gx[i] - sx;
				dy = gy[i] - sy;
				dist2 = dx * dx + dy * dy;
				if (dist2 < minDist * minDist && dist2 > 1e-10) {
					dist = Math.sqrt(dist2);
					nx = dx / dist;
					ny = dy / dist;
					/* 推離重疊 */
					gx[i] = sx + nx * (minDist + 0.001);
					gy[i] = sy + ny * (minDist + 0.001);
					rvx = gvx[i] - svx;
					rvy = gvy[i] - svy;
					vn = rvx * nx + rvy * ny;
					if (vn < 0) {
						imp = -(2 * mGas * mSmoke * vn) * invMsum;
						gvx[i] += (imp / mGas) * nx;
						gvy[i] += (imp / mGas) * ny;
						svx -= (imp / mSmoke) * nx;
						svy -= (imp / mSmoke) * ny;
						hitCount++;
					}
				}
			}

			/* 微弱史托克斯阻尼，使煙粒表現為擴散型布朗隨機遊走 */
			var drag = Math.exp(-dt * (2.6 + 0.08 * state.r));
			svx *= drag;
			svy *= drag;

			var stepX = svx * dt;
			var stepY = svy * dt;
			ux += stepX;
			uy += stepY;
			sx += stepX;
			sy += stepY;

			/* 視覺位置保留在觀察窗內（撞邊界僅反彈視覺速度） */
			var pad = sr + 0.01;
			if (sx < pad) { sx = pad; svx = Math.abs(svx); }
			else if (sx > 1 - pad) { sx = 1 - pad; svx = -Math.abs(svx); }
			if (sy < pad) { sy = pad; svy = Math.abs(svy); }
			else if (sy > 1 - pad) { sy = 1 - pad; svy = -Math.abs(svy); }

			elapsedT += dt;
			if (elapsedT - lastTrailT >= 0.05) {
				lastTrailT = elapsedT;
				pushTrail(sx, sy);
			}
			if (elapsedT - lastPlotT >= 0.25) {
				lastPlotT = elapsedT;
				pushPlot(elapsedT, currentMsdUm2());
			}
		}

		/* ------------------------------------------------------------ 幾何 */

		function layout(W, H) {
			var mx = 10, my = 10;
			if (W < 420) {
				/* 窄螢幕：上方觀察窗，下方小圖 */
				geo.bs = Math.max(90, Math.min(W - mx * 2, H * 0.56));
				geo.bx = (W - geo.bs) * 0.5;
				geo.by = my + 12;
				geo.px = mx + 26;
				geo.py = geo.by + geo.bs + 24;
				geo.pw = Math.max(60, W - geo.px - mx - 6);
				geo.ph = Math.max(46, H - geo.py - 20);
			} else {
				geo.bs = Math.max(110, Math.min(W * 0.50, H - 40));
				geo.bx = mx + 4;
				geo.by = (H - geo.bs) * 0.5 + 4;
				geo.px = geo.bx + geo.bs + 44;
				geo.py = geo.by + 12;
				geo.pw = Math.max(80, W - geo.px - mx - 8);
				geo.ph = Math.max(80, geo.bs - 28);
			}
		}

		/* ------------------------------------------------------------ 繪製 */

		function drawWindow(g) {
			var bx = geo.bx, by = geo.by, bs = geo.bs;
			var i;

			D2.label(g, '觀察窗（顯微鏡視野）', bx, by - 10, {
				size: 10, mono: true, color: C.inkDim
			});
			D2.frame(g, bx, by, bs, bs, { color: C.lineStrong, width: 1.2 });

			/* 起點十字標記 */
			var ox = bx + 0.5 * bs;
			var oy = by + 0.5 * bs;
			D2.line(g, ox - 5, oy, ox + 5, oy, { color: C.line, width: 1 });
			D2.line(g, ox, oy - 5, ox, oy + 5, { color: C.line, width: 1 });

			/* 小氣體分子 */
			if (state.showGas) {
				g.fillStyle = C.inkFaint;
				for (i = 0; i < N_GAS; i++) {
					g.beginPath();
					g.arc(bx + gx[i] * bs, by + gy[i] * bs, 1.9, 0, Math.PI * 2);
					g.fill();
				}
			}

			/* 煙粒折線隨機軌跡 */
			if (trailLen > 1) {
				g.save();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.2;
				g.setLineDash(NO_DASH);
				g.globalAlpha = 0.72;
				g.beginPath();
				g.moveTo(bx + trailX[0] * bs, by + trailY[0] * bs);
				for (i = 1; i < trailLen; i++) {
					g.lineTo(bx + trailX[i] * bs, by + trailY[i] * bs);
				}
				g.stroke();
				g.restore();
			}

			/* 大煙粒 */
			var srPx = Math.max(4, smokeRadNorm() * bs);
			D2.dot(g, bx + sx * bs, by + sy * bs, srPx, {
				color: C.ink, fill: C.accent, width: 1.5
			});
		}

		function drawPlot(g) {
			var px0 = geo.px, py0 = geo.py, pw = geo.pw, ph = geo.ph;
			var Dval = diffCoeff(state.T, state.r);
			var maxT = Math.max(10, Math.ceil(elapsedT / 10) * 10);
			var maxMSD = Math.max(4, 2 * Dval * maxT * 1.15);
			var i, sx0, sy0;

			for (i = 0; i < plotLen; i++) {
				if (plotMSD[i] * 1.15 > maxMSD) maxMSD = plotMSD[i] * 1.15;
			}

			D2.label(g, '均方位移 ⟨x²⟩–t', px0, py0 - 11, {
				size: 10, mono: true, color: C.inkDim
			});
			D2.line(g, px0, py0, px0, py0 + ph, { color: C.lineStrong, width: 1 });
			D2.line(g, px0, py0 + ph, px0 + pw, py0 + ph, { color: C.lineStrong, width: 1 });

			/* 理論參考虛線 ⟨x²⟩ = 2Dt */
			var yEnd = Math.min(maxMSD, 2 * Dval * maxT);
			D2.dashed(
				g,
				px0, py0 + ph,
				px0 + (yEnd / (2 * Dval * maxT || 1)) * pw,
				py0 + ph - (yEnd / maxMSD) * ph,
				{ color: C.inkDim, width: 1.2, dash: [4, 3] }
			);
			D2.label(g, '2Dt', px0 + pw - 2, py0 + 8, {
				size: 9, mono: true, color: C.inkDim, align: 'right'
			});

			/* 模擬軌跡曲線 */
			if (plotLen > 1) {
				g.save();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.5;
				g.setLineDash(NO_DASH);
				g.beginPath();
				for (i = 0; i < plotLen; i++) {
					sx0 = px0 + (plotT[i] / maxT) * pw;
					sy0 = py0 + ph - Math.min(1, plotMSD[i] / maxMSD) * ph;
					if (i === 0) g.moveTo(sx0, sy0);
					else g.lineTo(sx0, sy0);
				}
				g.stroke();
				g.restore();
			}

			D2.label(g, 't / s', px0 + pw - 22, py0 + ph + 14, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D2.label(g, num(maxT, 0), px0 + pw, py0 + ph + 14, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D2.label(g, '0', px0, py0 + ph + 13, {
				size: 9, mono: true, color: C.inkFaint, align: 'left'
			});
			D2.label(g, num(maxMSD, 0), px0 - 5, py0 + 4, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w, H = view.h;
			if (W < 80 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawWindow(g);
			drawPlot(g);
		}

		/* ------------------------------------------------------------ 讀數 */

		function syncUI(forceTex) {
			var Dval = diffCoeff(state.T, state.r);
			var disp = currentDispUm();
			var msd = currentMsdUm2();

			fT.out.textContent = Math.round(state.T) + ' K';
			fR.out.textContent = Math.round(state.r) + ' µm';

			outDist.textContent = num(disp, 2) + ' µm';
			outMSD.textContent = num(msd, 2) + ' µm²';
			outTime.textContent = num(elapsedT, 1) + ' s';
			outHits.textContent = hitCount + ' 次';

			btnGas.textContent = state.showGas ? '隱藏小分子' : '顯示小分子';
			btnGas.classList.toggle('is-on', state.showGas);
			btnGas.setAttribute('aria-pressed', state.showGas ? 'true' : 'false');

			btnPause.textContent = state.paused ? '繼續' : '暫停';
			btnPause.classList.toggle('is-on', state.paused);
			btnPause.setAttribute('aria-pressed', state.paused ? 'true' : 'false');

			if (forceTex || elapsedT - lastTexAt >= 0.14) {
				lastTexAt = elapsedT;
				liveTex(
					tex1,
					'\\langle x^2 \\rangle = 2Dt = 2(' + num(Dval, 2) + ')(' + num(elapsedT, 1) + ') = ' + num(2 * Dval * elapsedT, 2) + '\\ \\mu\\mathrm{m^2}',
					false
				);
				sub1.textContent = '目前模擬 ⟨x²⟩ = ' + num(msd, 2) + ' µm²（隨時間正比增長）';
				liveTex(
					tex2,
					'D \\propto \\frac{T}{r} \\Rightarrow D = ' + num(Dval, 2) + '\\ \\mu\\mathrm{m^2\\,s^{-1}}',
					false
				);
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onTemp() {
			var nextT = clamp(parseFloat(fT.input.value), T_MIN, T_MAX);
			var ratio = Math.sqrt(nextT / state.T);
			state.T = nextT;
			for (var i = 0; i < N_GAS; i++) {
				gvx[i] *= ratio;
				gvy[i] *= ratio;
			}
			syncUI(true);
			draw();
		}
		function onRadius() {
			state.r = clamp(parseFloat(fR.input.value), R_MIN, R_MAX);
			syncUI(true);
			draw();
		}
		function onToggleGas() {
			state.showGas = !state.showGas;
			syncUI(true);
			draw();
		}
		function onPause() {
			state.paused = !state.paused;
			syncUI(true);
		}
		function onClear() {
			resetTrail();
			initGas();
			syncUI(true);
			draw();
		}

		fT.input.addEventListener('input', onTemp);
		fR.input.addEventListener('input', onRadius);
		btnGas.addEventListener('click', onToggleGas);
		btnPause.addEventListener('click', onPause);
		btnClear.addEventListener('click', onClear);

		var offResize = ctx.onResize(draw);

		/* 自檢：確認 D ∝ T/r 的正反比關係 */
		(function selfCheck() {
			var d0 = diffCoeff(300, 12);
			var d2T = diffCoeff(600, 12);
			var d2r = diffCoeff(300, 24);
			var worst = Math.max(Math.abs(d2T / d0 - 2), Math.abs(d2r / d0 - 0.5));
			mount.setAttribute('data-br-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetTrail();
		initGas();
		syncUI(true);
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				if (state.paused) return;
				stepPhysics(dt);
				syncUI(false);
				draw();
			});
		}

		return {
			destroy: function () {
				fT.input.removeEventListener('input', onTemp);
				fR.input.removeEventListener('input', onRadius);
				btnGas.removeEventListener('click', onToggleGas);
				btnPause.removeEventListener('click', onPause);
				btnClear.removeEventListener('click', onClear);
				offResize();
			}
		};
	});
})();
