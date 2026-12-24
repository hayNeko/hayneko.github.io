/**
 * ch1-heat-capacity.js — 01 比熱容量與電熱器
 *
 * 浸入式電熱器加熱燒杯／金屬塊，右圖即時繪製 T–t 曲線與離散描點，並以虛線
 * 畫出無熱損失時的理想直線 Pt = mcΔT 供對照。打開熱損失開關後，以牛頓冷卻
 * dT/dt = (P - k(T - T_env))/(mc) 進行 RK4 數值積分，曲線向下彎曲、表觀 c 偏大。
 */
(function () {
	'use strict';

	window.DSELab.define('heat-capacity', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var T_ENV = 25.0;
		var T_MAX = 100.0;
		var T_MIN_PLOT = 20.0;
		var K_LOSS = 8.0;          /* 牛頓冷卻熱損失係數 W K⁻¹ */
		var SUB_DT = 0.2;          /* RK4 最大積分步長 s */
		var MAX_PTS = 400;         /* 固定長度緩衝區, 避免每幀配置陣列 */
		var MAX_BUBBLES = 18;
		var NO_DASH = [];

		var MATERIALS = [
			{ id: 'water', name: '水', c: 4200, tint: 'rgba(52, 120, 178, 0.24)', rim: '#2c6496', solid: false },
			{ id: 'oil',   name: '油', c: 2000, tint: 'rgba(196, 152, 54, 0.28)', rim: '#a37722', solid: false },
			{ id: 'al',    name: '鋁', c: 900,  tint: 'rgba(155, 166, 176, 0.48)', rim: '#68737d', solid: true },
			{ id: 'cu',    name: '銅', c: 385,  tint: 'rgba(186, 114, 72, 0.45)', rim: '#99532b', solid: true }
		];

		var state = {
			matIdx: 0,
			m: 1.0,
			P: 1000,
			heatLoss: false,
			running: !ctx.reduced,
			t: ctx.reduced ? 42.0 : 0.0,
			T: T_ENV
		};

		/* 曲線歷史 (固定 Float32Array) */
		var histT = new Float32Array(MAX_PTS);
		var histTemp = new Float32Array(MAX_PTS);
		var histLen = 0;

		/* 氣泡粒子 (固定 Float32Array) */
		var bubX = new Float32Array(MAX_BUBBLES);
		var bubY = new Float32Array(MAX_BUBBLES);
		var bubV = new Float32Array(MAX_BUBBLES);
		var bubR = new Float32Array(MAX_BUBBLES);

		var view = null;
		var lastTexTime = -1;
		var phaseT = 0;
		var stopRaf = null;

		var geo = {
			bLeft: 0, bTop: 0, bW: 0, bH: 0,
			pX: 0, pY: 0, pW: 0, pH: 0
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
		function setTex(node, src) {
			if (!node) return;
			if (ctx.katex) { ctx.katex(node, src, false); return; }
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex && window.katex.render) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); return; } catch (e) {}
			}
			node.textContent = src;
		}
		function curMat() { return MATERIALS[state.matIdx]; }

		/* 溫度色階: 藍(冷) → 琥珀 → 紅(熱) */
		function tempColor(T) {
			var u = clamp((T - 20) / 80, 0, 1);
			var r, g, b;
			if (u < 0.5) {
				var k = u * 2;
				r = Math.round(44 + (196 - 44) * k);
				g = Math.round(100 + (128 - 100) * k);
				b = Math.round(150 + (42 - 150) * k);
			} else {
				var k2 = (u - 0.5) * 2;
				r = Math.round(196 + (176 - 196) * k2);
				g = Math.round(128 + (38 - 128) * k2);
				b = Math.round(42 + (32 - 42) * k2);
			}
			return 'rgb(' + r + ',' + g + ',' + b + ')';
		}

		/* 牛頓冷卻微分方程 RK4 */
		function dTdt(T, P, mc, loss) {
			if (!loss) return P / mc;
			return (P - K_LOSS * (T - T_ENV)) / mc;
		}
		function rk4Step(T, h, P, mc, loss) {
			var k1 = dTdt(T, P, mc, loss);
			var k2 = dTdt(T + 0.5 * h * k1, P, mc, loss);
			var k3 = dTdt(T + 0.5 * h * k2, P, mc, loss);
			var k4 = dTdt(T + h * k3, P, mc, loss);
			return T + (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
		}
		function integrateTo(tTarget, m, c, P, loss) {
			if (tTarget <= 0) return T_ENV;
			var mc = m * c;
			var T = T_ENV;
			var tCur = 0;
			while (tCur < tTarget - 1e-9) {
				var h = Math.min(SUB_DT, tTarget - tCur);
				T = rk4Step(T, h, P, mc, loss);
				tCur += h;
				if (T >= T_MAX) return T_MAX;
			}
			return T;
		}

		function niceTimeMax(tCur, mc, P) {
			var idealFull = ((T_MAX - T_ENV) * mc) / Math.max(1, P);
			var raw = Math.max(tCur * 1.15, Math.min(idealFull * 1.05, 180));
			if (raw < 10) raw = 10;
			var steps = [10, 20, 30, 40, 60, 80, 100, 120, 160, 200, 300, 400, 600, 900, 1200, 1800, 3600];
			for (var i = 0; i < steps.length; i++) {
				if (steps[i] >= raw) return steps[i];
			}
			return Math.ceil(raw / 600) * 600;
		}

		function resetBubbles() {
			for (var i = 0; i < MAX_BUBBLES; i++) {
				bubX[i] = 0.22 + ((i * 37) % 100) / 180;
				bubY[i] = (i / MAX_BUBBLES);
				bubV[i] = 0.35 + ((i * 19) % 10) * 0.06;
				bubR[i] = 1.4 + (i % 3) * 0.8;
			}
		}

		function rebuildHistory() {
			var mat = curMat();
			var mc = state.m * mat.c;
			var tEnd = state.t;
			if (tEnd <= 0) {
				histT[0] = 0;
				histTemp[0] = T_ENV;
				histLen = 1;
				state.T = T_ENV;
				return;
			}
			var n = Math.min(MAX_PTS - 1, Math.max(20, Math.round(tEnd * 2)));
			var T = T_ENV;
			var tCur = 0;
			histT[0] = 0;
			histTemp[0] = T_ENV;
			histLen = 1;
			var dtSample = tEnd / n;
			for (var i = 1; i <= n; i++) {
				var target = i * dtSample;
				while (tCur < target - 1e-9) {
					var h = Math.min(SUB_DT, target - tCur);
					T = rk4Step(T, h, state.P, mc, state.heatLoss);
					tCur += h;
					if (T >= T_MAX) { T = T_MAX; break; }
				}
				histT[histLen] = tCur;
				histTemp[histLen] = T;
				histLen++;
				if (T >= T_MAX) {
					state.t = tCur;
					break;
				}
			}
			state.T = T;
		}

		function advanceSim(dt) {
			if (!state.running) return;
			if (state.T >= T_MAX) {
				state.running = false;
				syncRunBtn();
				return;
			}
			var mat = curMat();
			var mc = state.m * mat.c;
			var rem = dt;
			while (rem > 1e-9 && state.T < T_MAX) {
				var h = Math.min(SUB_DT, rem);
				var nextT = rk4Step(state.T, h, state.P, mc, state.heatLoss);
				if (nextT >= T_MAX) {
					var frac = (T_MAX - state.T) / Math.max(1e-9, nextT - state.T);
					state.t += h * clamp(frac, 0, 1);
					state.T = T_MAX;
					state.running = false;
					syncRunBtn();
					break;
				}
				state.T = nextT;
				state.t += h;
				rem -= h;
			}
			/* 以固定容量儲存軌跡, 若滿了就抽稀一半 */
			var lastT = histLen > 0 ? histT[histLen - 1] : -1;
			if (histLen === 0 || state.t - lastT >= 0.08 || state.T >= T_MAX) {
				if (histLen >= MAX_PTS) {
					var w = 0;
					for (var i = 0; i < histLen; i += 2) {
						histT[w] = histT[i];
						histTemp[w] = histTemp[i];
						w++;
					}
					histLen = w;
				}
				histT[histLen] = state.t;
				histTemp[histLen] = state.T;
				histLen++;
			}
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '比熱容量與電熱器實驗：左側為燒杯、電熱器與溫度計，右側為即時 T–t 加熱曲線');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);

		var legend = mk('div', 'ht-legend');
		var l1 = mk('span', 'ht-legend__item');
		l1.appendChild(mk('span', 'ht-swatch ht-swatch--hot'));
		l1.appendChild(document.createTextNode('實測曲線 T(t)'));
		var l2 = mk('span', 'ht-legend__item');
		l2.appendChild(mk('span', 'ht-swatch ht-swatch--ideal'));
		l2.appendChild(document.createTextNode('理想直線 Pt = mcΔT'));
		legend.appendChild(l1);
		legend.appendChild(l2);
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

		var gMat = fieldGroup('物質');
		var matSeg = mk('div', 'dl-seg');
		var matBtns = [];
		for (var i = 0; i < MATERIALS.length; i++) {
			(function (idx) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (idx === state.matIdx ? ' is-on' : ''), MATERIALS[idx].name);
				btn.type = 'button';
				btn.setAttribute('aria-pressed', idx === state.matIdx ? 'true' : 'false');
				matBtns.push(btn);
				matSeg.appendChild(btn);
			})(i);
		}
		gMat.appendChild(matSeg);

		var gParam = fieldGroup('實驗參數');
		var mF = sliderField(gParam, 'hc-m', '質量 m', 0.2, 2.0, 0.1, state.m);
		var pF = sliderField(gParam, 'hc-p', '功率 P', 100, 2000, 50, state.P);

		var gCtrl = fieldGroup('控制');
		var ctrlRow = mk('div', 'dl-seg');
		var runBtn = mk('button', 'dl-btn ht-btn-compact', '加熱');
		runBtn.type = 'button';
		var resetBtn = mk('button', 'dl-btn ht-btn-compact', '重設');
		resetBtn.type = 'button';
		var lossBtn = mk('button', 'dl-btn ht-btn-compact', '熱損失：關');
		lossBtn.type = 'button';
		lossBtn.setAttribute('aria-pressed', 'false');
		ctrlRow.appendChild(runBtn);
		ctrlRow.appendChild(resetBtn);
		ctrlRow.appendChild(lossBtn);
		gCtrl.appendChild(ctrlRow);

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
		var outQ = readout('Q', true);
		var outDT = readout('ΔT', true);
		var outC = readout('c', false);
		var outT = readout('t', false);
		var outCapp = readout('表觀 c', true);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		row1.appendChild(tex1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		row2.appendChild(tex2);
		var liveSub = mk('p', 'dl-live__sub', '—');
		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		liveBox.appendChild(liveSub);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '燒杯尺寸與氣泡為示意比例；溫度範圍 25–100 °C（未計相變），時間為真實 1 s = 1 s。開啟熱損失時採牛頓冷卻 k = 8 W K⁻¹ 數值積分。');
		if (ctx.reduced) note.textContent += ' 已依系統設定顯示 42 s 靜態快照。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncRunBtn() {
			runBtn.textContent = state.running ? '暫停' : '加熱';
			runBtn.classList.toggle('is-on', state.running);
			runBtn.setAttribute('aria-pressed', state.running ? 'true' : 'false');
		}
		function syncLossBtn() {
			lossBtn.textContent = state.heatLoss ? '熱損失：開' : '熱損失：關';
			lossBtn.classList.toggle('is-on', state.heatLoss);
			lossBtn.setAttribute('aria-pressed', state.heatLoss ? 'true' : 'false');
		}
		function syncMatBtns() {
			for (var i = 0; i < matBtns.length; i++) {
				var on = i === state.matIdx;
				matBtns[i].classList.toggle('is-on', on);
				matBtns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		}

		function updateReadoutsAndTex(forceTex) {
			var mat = curMat();
			var Q = state.P * state.t;
			var dT = state.T - T_ENV;
			var mc = state.m * mat.c;
			var slopeIdeal = state.P / mc;
			var cApp = dT > 0.05 ? Q / (state.m * dT) : mat.c;

			mF.out.textContent = num(state.m, 1) + ' kg';
			pF.out.textContent = Math.round(state.P) + ' W';
			outQ.textContent = Q >= 10000 ? num(Q / 1000, 1) + ' kJ' : Math.round(Q) + ' J';
			outDT.textContent = num(dT, 1) + ' °C';
			outC.textContent = mat.c + ' J/kg·K';
			outT.textContent = num(state.t, 1) + ' s';
			outCapp.textContent = dT > 0.05 ? Math.round(cApp) + ' J/kg·K' : '—';

			if (forceTex || lastTexTime < 0 || Math.abs(phaseT - lastTexTime) >= 0.1) {
				lastTexTime = phaseT;
				var qStr = Q >= 10000 ? num(Q / 1000, 1) + '\\text{ kJ}' : Math.round(Q) + '\\text{ J}';
				setTex(tex1,
					'Pt = mc\\Delta T \\;\\Rightarrow\\; ' +
					Math.round(state.P) + ' \\times ' + num(state.t, 1) + ' = ' + qStr
				);
				var dTideal = Q / mc;
				setTex(tex2,
					'\\frac{\\Delta T}{t} = \\frac{P}{mc} = \\frac{' +
					Math.round(state.P) + '}{' + num(state.m, 1) + '\\times ' + mat.c + '} = ' +
					num(slopeIdeal, 3) + '\\;\\text{K s}^{-1}'
				);
				if (state.heatLoss) {
					var curRate = dTdt(state.T, state.P, mc, true);
					liveSub.textContent =
						'牛頓冷卻：dT/dt = (' + Math.round(state.P) + ' − 8×' + num(dT, 1) +
						') / ' + Math.round(mc) + ' = ' + num(curRate, 3) +
						' K/s（理想 ΔT = ' + num(dTideal, 1) + ' °C）';
				} else {
					liveSub.textContent =
						'無熱損失：ΔT = ' + num(dT, 1) + ' °C · 目前 T = ' + num(state.T, 1) + ' °C';
				}
			}
		}

		/* ------------------------------------------------------------- 幾何與繪製 */

		function layout(W, H) {
			var pad = Math.max(10, W * 0.03);
			var leftW = clamp(W * 0.36, 120, 220);
			geo.bLeft = pad;
			geo.bTop = Math.max(24, H * 0.14);
			geo.bW = leftW;
			geo.bH = Math.max(90, H - geo.bTop - Math.max(24, H * 0.12));

			var gap = Math.max(28, W * 0.06);
			geo.pX = geo.bLeft + geo.bW + gap;
			geo.pY = Math.max(24, H * 0.11);
			geo.pW = Math.max(100, W - geo.pX - Math.max(14, W * 0.035));
			geo.pH = Math.max(90, H - geo.pY - Math.max(32, H * 0.13));
		}

		function drawApparatus(g) {
			var mat = curMat();
			var x = geo.bLeft;
			var y = geo.bTop;
			var w = geo.bW;
			var h = geo.bH;

			/* 燒杯比例: 主體佔左 72%, 溫度計放在右側 */
			var bkW = w * 0.68;
			var bkX = x + 4;
			var bkTop = y + 12;
			var bkBot = y + h;
			var bkH = bkBot - bkTop;
			var fillFrac = clamp(0.32 + state.m * 0.28, 0.38, 0.86);
			var liqH = bkH * fillFrac;
			var liqTop = bkBot - liqH;
			var tColor = tempColor(state.T);

			/* 頂部標題（留空高於電熱器頂蓋 htrTop - 5 = y - 3） */
			D.label(g, mat.name + ' · ' + num(state.m, 1) + ' kg', bkX + bkW / 2, y - 14, {
				size: 11, mono: true, color: C.ink, align: 'center'
			});

			/* 物質區域 (液體 / 金屬塊) */
			g.save();
			if (mat.solid) {
				var blkPad = 6;
				g.fillStyle = mat.tint;
				g.fillRect(bkX + blkPad, liqTop, bkW - blkPad * 2, liqH - 2);
				g.strokeStyle = mat.rim;
				g.lineWidth = 1.2;
				g.strokeRect(bkX + blkPad, liqTop, bkW - blkPad * 2, liqH - 2);
				/* 溫度微光覆層 */
				var warmAlpha = clamp((state.T - T_ENV) / 75, 0, 1) * 0.22;
				if (warmAlpha > 0.01) {
					g.fillStyle = 'rgba(184, 50, 39,' + warmAlpha.toFixed(3) + ')';
					g.fillRect(bkX + blkPad, liqTop, bkW - blkPad * 2, liqH - 2);
				}
			} else {
				g.fillStyle = mat.tint;
				g.fillRect(bkX + 2, liqTop, bkW - 4, liqH - 2);
				var warmAlphaL = clamp((state.T - T_ENV) / 75, 0, 1) * 0.26;
				if (warmAlphaL > 0.01) {
					g.fillStyle = 'rgba(184, 50, 39,' + warmAlphaL.toFixed(3) + ')';
					g.fillRect(bkX + 2, liqTop, bkW - 4, liqH - 2);
				}
				/* 液面微線 */
				D.line(g, bkX + 2, liqTop, bkX + bkW - 2, liqTop, { color: tColor, width: 1.5 });
			}
			g.restore();

			/* 氣泡 (液體且加熱中) */
			if (!mat.solid && state.running && state.T < T_MAX) {
				var pFrac = clamp(state.P / 2000, 0.15, 1);
				var activeN = Math.round(MAX_BUBBLES * (0.25 + 0.75 * pFrac));
				g.save();
				g.strokeStyle = 'rgba(255,255,255,0.75)';
				g.fillStyle = 'rgba(255,255,255,0.35)';
				g.lineWidth = 1;
				for (var i = 0; i < activeN; i++) {
					var bx = bkX + 8 + bubX[i] * (bkW - 16);
					var by = bkBot - 14 - bubY[i] * Math.max(8, liqH - 16);
					if (by < liqTop + 3) continue;
					g.beginPath();
					g.arc(bx, by, bubR[i], 0, Math.PI * 2);
					g.fill();
					g.stroke();
				}
				g.restore();
			}

			/* 浸入式電熱器 */
			var htrX = bkX + bkW * 0.36;
			var htrTop = bkTop - 10;
			var htrBot = bkBot - 14;
			var coilTop = Math.max(liqTop + 8, bkBot - 44);
			var coilGlow = state.running ? clamp(state.P / 2000, 0.25, 1) : 0;
			var coilCol = state.running
				? 'rgb(' + Math.round(140 + 85 * coilGlow) + ',' + Math.round(60 + 25 * (1 - coilGlow)) + ',36)'
				: C.inkDim;

			D.line(g, htrX - 4, htrTop, htrX - 4, coilTop, { color: C.inkDim, width: 2 });
			D.line(g, htrX + 4, htrTop, htrX + 4, coilTop, { color: C.inkDim, width: 2 });
			/* 發熱線圈 */
			g.save();
			g.strokeStyle = coilCol;
			g.lineWidth = state.running ? 2.6 : 2;
			g.lineJoin = 'round';
			g.beginPath();
			var zig = 5;
			for (var z = 0; z <= zig; z++) {
				var zy = coilTop + (z / zig) * (htrBot - coilTop);
				var zx = htrX + (z % 2 === 0 ? -7 : 7);
				if (z === 0) g.moveTo(htrX - 4, zy);
				else g.lineTo(zx, zy);
			}
			g.lineTo(htrX + 4, htrBot);
			g.stroke();
			g.restore();
			/* 電熱器頂端端子 */
			g.fillStyle = state.running ? '#b83227' : C.inkFaint;
			g.fillRect(htrX - 8, htrTop - 5, 16, 6);

			/* 燒杯外框 (玻璃) */
			g.save();
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.6;
			g.beginPath();
			g.moveTo(bkX - 4, bkTop);
			g.lineTo(bkX, bkTop + 3);
			g.lineTo(bkX, bkBot);
			g.lineTo(bkX + bkW, bkBot);
			g.lineTo(bkX + bkW, bkTop + 3);
			g.lineTo(bkX + bkW + 4, bkTop);
			g.stroke();
			/* 刻度線 */
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			for (var tk = 1; tk <= 4; tk++) {
				var ty = bkBot - (tk / 5) * bkH;
				g.beginPath();
				g.moveTo(bkX, ty);
				g.lineTo(bkX + 6, ty);
				g.stroke();
			}
			g.restore();

			/* 保溫套示意 (熱損失關閉時畫虛線外殼) */
			if (!state.heatLoss) {
				D.dashed(g, bkX - 5, bkBot + 3, bkX - 5, liqTop, { color: C.inkFaint, dash: [3, 3] });
				D.dashed(g, bkX + bkW + 5, bkBot + 3, bkX + bkW + 5, liqTop, { color: C.inkFaint, dash: [3, 3] });
				D.label(g, '隔熱理想', bkX + bkW / 2, bkBot + 11, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });
			} else {
				/* 熱散失箭頭 */
				D.arrow(g, bkX - 2, liqTop + liqH * 0.4, bkX - 14, liqTop + liqH * 0.4 - 6, { color: C.accent, width: 1.1, head: 4.5 });
				D.label(g, '散熱', bkX + bkW / 2, bkBot + 11, { size: 9.5, mono: true, color: C.accent, align: 'center' });
			}

			/* 右側溫度計 */
			var thX = bkX + bkW + Math.max(16, w * 0.14);
			var thTop = bkTop + 4;
			var thBot = bkBot - 16;
			var thH = thBot - thTop;
			var thFrac = clamp(state.T / 100, 0, 1);
			var colTop = thBot - thFrac * thH;

			/* 玻璃管 */
			g.save();
			g.fillStyle = C.paper1;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.2;
			g.fillRect(thX - 3.5, thTop, 7, thH);
			g.strokeRect(thX - 3.5, thTop, 7, thH);
			/* 液柱 */
			g.fillStyle = tColor;
			g.fillRect(thX - 2, colTop, 4, thBot - colTop + 4);
			/* 液球 */
			D.dot(g, thX, thBot + 5, 6.5, { color: C.lineStrong, fill: tColor, width: 1.2 });
			g.restore();

			/* 溫度計刻度 */
			for (var tc = 0; tc <= 100; tc += 25) {
				var tky = thBot - (tc / 100) * thH;
				D.line(g, thX + 4, tky, thX + 8, tky, { color: C.lineStrong, width: 1 });
				if (tc === 0 || tc === 50 || tc === 100) {
					D.label(g, String(tc), thX + 10, tky, { size: 9, mono: true, color: C.inkFaint });
				}
			}
			D.label(g, num(state.T, 1) + '°C', thX, thTop - 9, {
				size: 10, mono: true, color: tColor, align: 'center'
			});
		}

		function drawGraph(g) {
			var x = geo.pX;
			var y = geo.pY;
			var w = geo.pW;
			var h = geo.pH;
			var mat = curMat();
			var mc = state.m * mat.c;
			var tMax = niceTimeMax(state.t, mc, state.P);
			var tSpan = T_MAX - T_MIN_PLOT;

			function gx(t) { return x + (t / tMax) * w; }
			function gy(T) { return y + h - ((T - T_MIN_PLOT) / tSpan) * h; }

			/* 格線 */
			D.frame(g, x, y, w, h, { color: C.line, width: 1 });
			g.save();
			g.strokeStyle = C.line;
			g.globalAlpha = 0.55;
			g.lineWidth = 0.7;
			for (var tempTick = 20; tempTick <= 100; tempTick += 20) {
				var py = gy(tempTick);
				g.beginPath();
				g.moveTo(x, py);
				g.lineTo(x + w, py);
				g.stroke();
			}
			var nTimeTicks = 4;
			for (var tt = 1; tt < nTimeTicks; tt++) {
				var px = x + (tt / nTimeTicks) * w;
				g.beginPath();
				g.moveTo(px, y);
				g.lineTo(px, y + h);
				g.stroke();
			}
			g.restore();

			/* 刻度標籤 */
			for (var tl = 20; tl <= 100; tl += 20) {
				D.label(g, String(tl), x - 6, gy(tl), { size: 9.5, mono: true, color: C.inkFaint, align: 'right' });
			}
			for (var ti = 0; ti <= nTimeTicks; ti++) {
				var tv = (ti / nTimeTicks) * tMax;
				D.label(g, String(Math.round(tv)), x + (ti / nTimeTicks) * w, y + h + 11, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			D.label(g, 'T (°C)', x - 4, y - 10, { size: 10, mono: true, color: C.inkDim, align: 'left' });
			D.label(g, 't (s)', x + w, y + h + 22, { size: 10, mono: true, color: C.inkDim, align: 'right' });

			/* 環境溫度虛線 */
			var yEnv = gy(T_ENV);
			D.dashed(g, x, yEnv, x + w, yEnv, { color: C.lineStrong, width: 0.8, dash: [2, 3] });

			/* 理想直線 Pt = mcΔT */
			var tIdealEnd = Math.min(tMax, ((T_MAX - T_ENV) * mc) / Math.max(1, state.P));
			var TIdealEnd = Math.min(T_MAX, T_ENV + (state.P / mc) * tIdealEnd);
			D.dashed(g, gx(0), gy(T_ENV), gx(tIdealEnd), gy(TIdealEnd), { color: C.inkDim, width: 1.3, dash: [5, 4] });

			/* 實測曲線 */
			if (histLen > 1) {
				g.save();
				g.strokeStyle = '#b83227';
				g.lineWidth = 2.1;
				g.lineJoin = 'round';
				g.setLineDash(NO_DASH);
				g.beginPath();
				for (var i = 0; i < histLen; i++) {
					var cx = gx(Math.min(histT[i], tMax));
					var cy = gy(clamp(histTemp[i], T_MIN_PLOT, T_MAX));
					if (i === 0) g.moveTo(cx, cy);
					else g.lineTo(cx, cy);
				}
				g.stroke();
				g.restore();

				/* 描點 (均勻選取最多 ~10 個) */
				var stride = Math.max(1, Math.floor(histLen / 9));
				for (var j = 0; j < histLen; j += stride) {
					D.dot(g, gx(Math.min(histT[j], tMax)), gy(clamp(histTemp[j], T_MIN_PLOT, T_MAX)), 2.8, {
						color: '#b83227', fill: C.paper0, width: 1.4
					});
				}
			}

			/* 目前位置遊標 */
			var curX = gx(Math.min(state.t, tMax));
			var curY = gy(clamp(state.T, T_MIN_PLOT, T_MAX));
			D.dashed(g, curX, curY, curX, y + h, { color: C.accent, width: 0.9, dash: [3, 3] });
			D.dot(g, curX, curY, 4.2, { color: '#b83227', fill: '#b83227', stroke: false });

			/* 提示已達 100 °C */
			if (state.T >= T_MAX - 0.01) {
				D.label(g, '已達 100 °C 上限', x + w - 6, y + 12, {
					size: 10, mono: true, color: C.accent, align: 'right', bg: C.paper0
				});
			}

			/* 圖內斜率標籤 */
			var slopeLabel = '理想斜率 ' + num(state.P / mc, 2) + ' K/s';
			D.label(g, slopeLabel, x + 6, y + 12, { size: 9.5, mono: true, color: C.inkDim, bg: C.paper0 });
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawApparatus(g);
			drawGraph(g);
		}

		/* ------------------------------------------------------------ 事件 */

		function restartFromZero() {
			state.t = 0;
			state.T = T_ENV;
			histT[0] = 0;
			histTemp[0] = T_ENV;
			histLen = 1;
			resetBubbles();
			updateReadoutsAndTex(true);
			draw();
		}

		for (var b = 0; b < matBtns.length; b++) {
			(function (idx) {
				matBtns[idx].addEventListener('click', function () {
					state.matIdx = idx;
					syncMatBtns();
					if (ctx.reduced) {
						state.t = 42.0;
						rebuildHistory();
						updateReadoutsAndTex(true);
						draw();
					} else {
						state.running = true;
						syncRunBtn();
						restartFromZero();
					}
				});
			})(b);
		}

		function onMInput() {
			state.m = clamp(parseFloat(mF.input.value), 0.2, 2.0);
			if (ctx.reduced) {
				state.t = 42.0;
				rebuildHistory();
				updateReadoutsAndTex(true);
				draw();
			} else {
				restartFromZero();
			}
		}
		function onPInput() {
			state.P = clamp(parseFloat(pF.input.value), 100, 2000);
			if (ctx.reduced) {
				state.t = 42.0;
				rebuildHistory();
				updateReadoutsAndTex(true);
				draw();
			} else {
				restartFromZero();
			}
		}
		function onRunClick() {
			if (state.T >= T_MAX - 0.01) {
				restartFromZero();
				state.running = true;
			} else {
				state.running = !state.running;
			}
			syncRunBtn();
			if (state.running && ctx.reduced) {
				/* reduced 模式下按加熱仍推進 10 s 以便手動觀察 */
				state.t += 10;
				rebuildHistory();
				state.running = false;
				syncRunBtn();
			}
			updateReadoutsAndTex(true);
			draw();
		}
		function onResetClick() {
			state.running = false;
			syncRunBtn();
			state.t = 0;
			state.T = T_ENV;
			histT[0] = 0;
			histTemp[0] = T_ENV;
			histLen = 1;
			resetBubbles();
			updateReadoutsAndTex(true);
			draw();
		}
		function onLossClick() {
			state.heatLoss = !state.heatLoss;
			syncLossBtn();
			rebuildHistory();
			updateReadoutsAndTex(true);
			draw();
		}

		mF.input.addEventListener('input', onMInput);
		pF.input.addEventListener('input', onPInput);
		runBtn.addEventListener('click', onRunClick);
		resetBtn.addEventListener('click', onResetClick);
		lossBtn.addEventListener('click', onLossClick);

		var offResize = ctx.onResize(draw);

		/* 自檢: 1 kg 水、1000 W、42 s → ΔT = 10.0 °C; 並驗證牛頓冷卻 RK4 積分精度 */
		(function selfCheck() {
			var worst = 0;
			var dT1 = (1000 * 42) / (1.0 * 4200);
			worst = Math.max(worst, Math.abs(dT1 - 10.0));
			var Tnum = integrateTo(42, 1.0, 4200, 1000, true);
			var Texact = T_ENV + (1000 / K_LOSS) * (1 - Math.exp(-(K_LOSS / 4200) * 42));
			worst = Math.max(worst, Math.abs(Tnum - Texact));
			mount.setAttribute('data-hc-check', worst < 1e-6 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetBubbles();
		rebuildHistory();
		syncMatBtns();
		syncLossBtn();
		syncRunBtn();
		updateReadoutsAndTex(true);
		draw();

		if (!ctx.reduced) {
			stopRaf = ctx.raf(function (dt, elapsed) {
				phaseT = elapsed;
				if (state.running && dt > 0) {
					advanceSim(dt);
					for (var i = 0; i < MAX_BUBBLES; i++) {
						bubY[i] += bubV[i] * dt * (0.6 + 0.8 * state.P / 2000);
						if (bubY[i] > 1) bubY[i] -= 1;
					}
					updateReadoutsAndTex(false);
				}
				draw();
			});
		}

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				mF.input.removeEventListener('input', onMInput);
				pF.input.removeEventListener('input', onPInput);
				runBtn.removeEventListener('click', onRunClick);
				resetBtn.removeEventListener('click', onResetClick);
				lossBtn.removeEventListener('click', onLossClick);
				offResize();
			}
		};
	});
})();
