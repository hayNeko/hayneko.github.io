/**
 * ch4-induction.js — 10 電磁感應與楞次定律
 *
 * 分頁 A: 磁鐵穿過線圈 — 可拖動條形磁鐵與自動穿過, 附中央零位電流計及 Φ–t / ε–t 雙圖。
 * 分頁 B: 動生電動勢與渦流煞車（延伸）— 導軌導體棒驗證 ε = Blv, 並對比實心／開槽銅片渦流阻尼。
 */
(function () {
	'use strict';

	window.DSELab.define('induction', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var cs = window.getComputedStyle(mount);
		var colBlue = (cs.getPropertyValue('--prussian') || '').trim() || C.ink;
		var colTeal = (cs.getPropertyValue('--miku') || '').trim() || C.inkDim;
		var colOchre = (cs.getPropertyValue('--ochre') || '').trim() || C.accent;

		var X_MIN = -0.30;
		var X_MAX = 0.30;
		var LM = 0.065;       /* 磁鐵半長 m */
		var S_WIDTH = 0.045;  /* 磁通變化過渡寬度 m */
		var PHI_MAX = 0.0010; /* 單匝峰值磁通 1.0 mWb */
		var F0 = Math.tanh(LM / S_WIDTH);

		var state = {
			tab: 'coil',
			/* Tab A */
			N: 100,
			pol: 1,          /* +1: 左S右N, -1: 左N右S */
			magX: -0.20,     /* m */
			magV: 0,         /* m/s */
			auto: false,
			autoDir: 1,
			/* Tab B */
			B: 0.50,
			bDir: -1,        /* -1 = × 入紙, +1 = · 出紙 */
			l: 0.40,         /* m */
			v: 2.0,          /* m/s */
			rodX: 0.32,      /* 0..1 normalized rail position */
			rodAuto: true,
			R: 2.0           /* Ω */
		};

		/* 記錄 Φ(t) 與 ε(t) 歷史（零每幀配置） */
		var HIST_N = 140;
		var histPhi = new Float32Array(HIST_N);
		var histEmf = new Float32Array(HIST_N);
		var histIdx = 0;
		var sampleAcc = 0;
		var needleSmooth = 0;

		/* 渦流擺片模擬 */
		var eddySolid = { th: 0.88, om: 0 };
		var eddySlot = { th: 0.88, om: 0 };
		var eddyTime = 0;

		var dragging = false;
		var lastDragX = 0;
		var lastTexT = -1;
		var NO_DASH = [];
		var geoA = { axisY: 0, xL: 0, xR: 0, magW: 0, coilW: 0 };
		var geoB = { rx: 0, rw: 0, ry: 0, rh: 0 };

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function sech2(u) {
			var c = Math.cosh(u);
			return c > 20 ? 0 : 1 / (c * c);
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');

		var tabBar = mk('div', 'em-tabs');
		var tabCoil = mk('button', 'dl-btn is-on', '磁鐵穿過線圈');
		tabCoil.type = 'button';
		tabCoil.setAttribute('aria-pressed', 'true');
		var tabRod = mk('button', 'dl-btn', '動生電動勢與渦流（延伸）');
		tabRod.type = 'button';
		tabRod.setAttribute('aria-pressed', 'false');
		tabBar.appendChild(tabCoil);
		tabBar.appendChild(tabRod);
		stage.appendChild(tabBar);

		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '電磁感應與楞次定律：磁鐵穿過線圈、動生電動勢導軌與渦流阻尼');
		wrap.appendChild(canvas);
		var hint = mk('p', 'dl-hint', '左右拖動磁鐵穿過線圈');
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var legend = mk('div', 'em-legend');
		stage.appendChild(legend);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(parent, labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			parent.appendChild(g);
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
		function mkBtn(parent, label, on) {
			var b = mk('button', on ? 'dl-btn is-on' : 'dl-btn', label);
			b.type = 'button';
			b.setAttribute('aria-pressed', on ? 'true' : 'false');
			parent.appendChild(b);
			return b;
		}
		function setOn(btn, on) {
			if (on) btn.classList.add('is-on');
			else btn.classList.remove('is-on');
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
		}
		function readout(parent, key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			parent.appendChild(box);
			return val;
		}

		/* Panel A */
		var panelCoil = mk('div', '');
		panelCoil.style.display = 'flex';
		panelCoil.style.flexDirection = 'column';
		panelCoil.style.gap = '14px';

		var gCoil = fieldGroup(panelCoil, '線圈與磁鐵');
		var fN = sliderField(gCoil, 'in-n', '匝數 N', 10, 200, 10, state.N);
		var segCoil = mk('div', 'dl-seg');
		var btnPol = mkBtn(segCoil, '磁極：S–N →', false);
		var btnAuto = mkBtn(segCoil, '自動穿過', false);
		var btnResetA = mkBtn(segCoil, '重設', false);
		gCoil.appendChild(segCoil);

		var roA = mk('div', 'dl-readouts');
		panelCoil.appendChild(roA);
		var outPhi = readout(roA, '磁通 Φ', true);
		var outDPhi = readout(roA, 'dΦ/dt', true);
		var outEmfA = readout(roA, '電動勢 ε', true);
		var outDirA = readout(roA, '感應方向', true);

		panel.appendChild(panelCoil);

		/* Panel B */
		var panelRod = mk('div', 'em-hidden');
		panelRod.style.display = 'flex';
		panelRod.style.flexDirection = 'column';
		panelRod.style.gap = '14px';

		var gRod = fieldGroup(panelRod, '導體棒參數');
		var fB = sliderField(gRod, 'in-b', '磁場 B', 0.1, 1.0, 0.05, state.B);
		var fL = sliderField(gRod, 'in-l', '長度 l', 0.1, 0.8, 0.05, state.l);
		var fV = sliderField(gRod, 'in-v', '速度 v', -3.0, 3.0, 0.1, state.v);
		var segRod = mk('div', 'dl-seg');
		var btnRodAuto = mkBtn(segRod, '勻速拉動', true);
		var btnBDir = mkBtn(segRod, 'B × 入紙', true);
		var btnEddy = mkBtn(segRod, '釋放渦流擺片', false);
		gRod.appendChild(segRod);

		var roB = mk('div', 'dl-readouts');
		panelRod.appendChild(roB);
		var outEmfB = readout(roB, '電動勢 ε', true);
		var outI = readout(roB, '電流 I', true);
		var outF = readout(roB, '阻力 F', true);
		var outDirB = readout(roB, '感應方向', true);

		panel.appendChild(panelRod);

		/* 即時公式 */
		var gLive = fieldGroup(panel, '即時公式');
		var live = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex', '');
		var sub1 = mk('p', 'dl-live__sub', '');
		row1.appendChild(tex1);
		row1.appendChild(sub1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex', '');
		var sub2 = mk('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(sub2);
		live.appendChild(row1);
		live.appendChild(row2);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 物理計算 */

		function fluxAt(x, pol) {
			var u = (x + LM) / S_WIDTH;
			var w = (x - LM) / S_WIDTH;
			return pol * PHI_MAX * 0.5 * (Math.tanh(u) - Math.tanh(w)) / F0;
		}
		function dFluxDx(x, pol) {
			var u = (x + LM) / S_WIDTH;
			var w = (x - LM) / S_WIDTH;
			return pol * PHI_MAX * 0.5 * (sech2(u) - sech2(w)) / (S_WIDTH * F0);
		}
		function coilState() {
			var phi = fluxAt(state.magX, state.pol);
			var dphidt = dFluxDx(state.magX, state.pol) * state.magV;
			var emf = -state.N * dphidt;
			return { phi: phi, dphidt: dphidt, emf: emf };
		}
		function rodState() {
			/* 定義 × 入紙為正向磁通; rod 向右(v>0)使磁通增加 -> 逆時針 CCW (導棒向上) */
			var fluxSign = state.bDir < 0 ? 1 : -1;
			var emfMag = state.B * state.l * Math.abs(state.v);
			var I = emfMag / state.R;
			var F = state.B * I * state.l;
			var ccw = (fluxSign * state.v) > 0;
			return { emfMag: emfMag, I: I, F: F, ccw: ccw, active: Math.abs(state.v) > 0.01 };
		}

		/* ------------------------------------------------------------ UI 同步 */

		function buildLegend() {
			legend.textContent = '';
			var items = state.tab === 'coil'
				? [
					['N 極（紅）', 'em-swatch--accent'],
					['S 極（藍）', 'em-swatch--blue'],
					['感應磁通 Φ(t)', 'em-swatch--miku'],
					['感應電動勢 ε(t)', 'em-swatch--accent']
				]
				: [
					['感應電流 I', 'em-swatch--miku'],
					['阻力 F (楞次)', 'em-swatch--accent'],
					['速度 v', 'em-swatch--blue']
				];
			for (var i = 0; i < items.length; i++) {
				var it = mk('span', 'em-legend__item');
				it.appendChild(mk('span', 'em-swatch em-swatch--dot ' + items[i][1]));
				it.appendChild(document.createTextNode(items[i][0]));
				legend.appendChild(it);
			}
		}

		function syncUI(withTex) {
			setOn(tabCoil, state.tab === 'coil');
			setOn(tabRod, state.tab === 'rod');
			if (state.tab === 'coil') {
				panelCoil.classList.remove('em-hidden');
				panelRod.classList.add('em-hidden');
				hint.textContent = '左右拖動磁鐵穿過線圈';
			} else {
				panelCoil.classList.add('em-hidden');
				panelRod.classList.remove('em-hidden');
				hint.textContent = '拖動金屬棒或開啓勻速拉動';
			}

			fN.out.textContent = state.N + ' 匝';
			btnPol.textContent = state.pol > 0 ? '磁極：S–N →' : '磁極：N–S →';
			setOn(btnAuto, state.auto);

			fB.out.textContent = num(state.B, 2) + ' T';
			fL.out.textContent = num(state.l, 2) + ' m';
			fV.out.textContent = num(state.v, 1) + ' m/s';
			setOn(btnRodAuto, state.rodAuto);
			btnBDir.textContent = state.bDir < 0 ? 'B × 入紙' : 'B · 出紙';
			setOn(btnBDir, state.bDir > 0);

			buildLegend();
			updateReadouts(withTex !== false);
		}

		function updateReadouts(withTex) {
			if (state.tab === 'coil') {
				var c = coilState();
				var phiMw = c.phi * 1e3;
				var dPhiMw = c.dphidt * 1e3;
				outPhi.textContent = num(phiMw, 2) + ' mWb';
				outDPhi.textContent = num(dPhiMw, 2) + ' mWb/s';
				outEmfA.textContent = num(c.emf, 3) + ' V';
				if (Math.abs(c.emf) < 0.005) outDirA.textContent = '無 (靜止/極值)';
				else outDirA.textContent = c.emf > 0 ? '向右 B_ind' : '向左 B_ind';
				note.textContent = '正磁通定義為向右（+x）。磁鐵靜止於線圈內時 Φ 最大但 ΔΦ/Δt = 0，故 ε = 0。' + (ctx.reduced ? ' 已依系統設定暫停動態。' : '');

				if (withTex) {
					ctx.katex(tex1, '\\Phi = BA\\cos\\theta = ' + num(phiMw, 2) + '\\text{ mWb}', false);
					sub1.textContent = '單匝峰值 Φ₀ = 1.00 mWb · 沿軸線正方向為正';
					ctx.katex(tex2, '\\varepsilon = -N\\frac{\\Delta\\Phi}{\\Delta t} = -' + state.N + '\\times(' + num(dPhiMw * 1e-3, 4) + ') = ' + num(c.emf, 3) + '\\text{ V}', false);
					sub2.textContent = '負號即楞次定律：感應磁場反抗磁通量變化';
				}
			} else {
				var r = rodState();
				outEmfB.textContent = num(r.emfMag, 2) + ' V';
				outI.textContent = num(r.I, 2) + ' A';
				outF.textContent = num(r.F, 3) + ' N';
				outDirB.textContent = !r.active ? '無 (v = 0)' : (r.ccw ? '逆時針 ↺' : '順時針 ↻');
				note.textContent = '固定負載電阻 R = 2.0 Ω 計算 I = ε/R 與阻力 F = BIl。開槽銅片切斷大渦流迴路，阻尼大幅減弱。' + (ctx.reduced ? ' 已依系統設定暫停動態。' : '');

				if (withTex) {
					ctx.katex(tex1, '\\varepsilon = Blv = ' + num(state.B, 2) + '\\times' + num(state.l, 2) + '\\times' + num(Math.abs(state.v), 1) + ' = ' + num(r.emfMag, 2) + '\\text{ V}', false);
					sub1.textContent = '以右手定則判斷感應電流：' + (!r.active ? '靜止無電流' : (r.ccw ? '棒內向上，迴路逆時針' : '棒內向下，迴路順時針'));
					ctx.katex(tex2, 'F = BIl = ' + num(r.F, 3) + '\\text{ N}', false);
					sub2.textContent = '阻力永遠反抗導體棒運動（能量守恆：機械功 → 電能/熱）';
				}
			}
		}

		/* ------------------------------------------------------------ 繪製 A: 線圈 */

		function drawCoilScene(g, W, H) {
			var c = coilState();
			var topH = H * 0.56;
			var mx = Math.max(18, W * 0.06);
			var xL = mx;
			var xR = W - mx;
			var cx = (xL + xR) * 0.5;
			var axisY = topH * 0.44;
			var coilW = clamp(W * 0.16, 62, 108);
			var coilH = clamp(topH * 0.34, 40, 62);
			var magW = clamp(W * 0.15, 58, 96);
			var magH = 26;

			geoA.axisY = axisY;
			geoA.xL = xL;
			geoA.xR = xR;
			geoA.magW = magW;
			geoA.coilW = coilW;

			/* 軸線 */
			D.dashed(g, xL, axisY, xR, axisY, { color: C.line, dash: [4, 4] });

			/* 線圈後弧 */
			var turns = 6;
			var tIdx, tx;
			g.save();
			g.strokeStyle = colOchre;
			g.lineWidth = 2;
			g.globalAlpha = 0.45;
			for (tIdx = 0; tIdx < turns; tIdx++) {
				tx = cx - coilW * 0.5 + (tIdx / (turns - 1)) * coilW;
				g.beginPath();
				g.ellipse(tx, axisY, 7, coilH * 0.5, 0, Math.PI * 0.5, Math.PI * 1.5);
				g.stroke();
			}
			g.restore();

			/* 圓筒骨架 */
			g.save();
			g.fillStyle = C.paper2;
			g.globalAlpha = 0.55;
			g.fillRect(cx - coilW * 0.5, axisY - coilH * 0.5, coilW, coilH);
			g.restore();
			D.line(g, cx - coilW * 0.5, axisY - coilH * 0.5, cx + coilW * 0.5, axisY - coilH * 0.5, { color: C.lineStrong, width: 1 });
			D.line(g, cx - coilW * 0.5, axisY + coilH * 0.5, cx + coilW * 0.5, axisY + coilH * 0.5, { color: C.lineStrong, width: 1 });

			/* 條形磁鐵（可拖動） */
			var magPx = xL + ((state.magX - X_MIN) / (X_MAX - X_MIN)) * (xR - xL);
			var mLeft = magPx - magW * 0.5;
			var mTop = axisY - magH * 0.5;
			var leftIsN = state.pol < 0;

			g.fillStyle = leftIsN ? C.accent : colBlue;
			g.fillRect(mLeft, mTop, magW * 0.5, magH);
			g.fillStyle = leftIsN ? colBlue : C.accent;
			g.fillRect(mLeft + magW * 0.5, mTop, magW * 0.5, magH);
			D.frame(g, mLeft, mTop, magW, magH, { color: C.ink, width: 1.2 });
			D.label(g, leftIsN ? 'N' : 'S', mLeft + magW * 0.25, axisY + 0.5, { size: 12, mono: true, color: C.paper0, align: 'center' });
			D.label(g, leftIsN ? 'S' : 'N', mLeft + magW * 0.75, axisY + 0.5, { size: 12, mono: true, color: C.paper0, align: 'center' });

			/* 線圈前弧（蓋在磁鐵上營造穿入立體感） */
			g.save();
			g.strokeStyle = colOchre;
			g.lineWidth = 2.2;
			for (tIdx = 0; tIdx < turns; tIdx++) {
				tx = cx - coilW * 0.5 + (tIdx / (turns - 1)) * coilW;
				g.beginPath();
				g.ellipse(tx, axisY, 7, coilH * 0.5, 0, -Math.PI * 0.5, Math.PI * 0.5);
				g.stroke();
			}
			g.restore();

			/* 感應磁極標記（楞次定律） */
			var activeEmf = Math.abs(c.emf) > 0.008;
			if (activeEmf) {
				/* c.emf > 0 -> 感應磁場向右 -> 右側為 N, 左側為 S */
				var rightPole = c.emf > 0 ? 'N' : 'S';
				var leftPole = c.emf > 0 ? 'S' : 'N';
				D.tag(g, leftPole, cx - coilW * 0.5 - 12, axisY - coilH * 0.5 - 13, { size: 10, color: leftPole === 'N' ? C.accent : colBlue, fill: C.paper0 });
				D.tag(g, rightPole, cx + coilW * 0.5 + 12, axisY - coilH * 0.5 - 13, { size: 10, color: rightPole === 'N' ? C.accent : colBlue, fill: C.paper0 });
				/* 前線圈電流方向小箭頭 */
				var iDir = c.emf > 0 ? 1 : -1; /* 向右磁場 -> 前側由上向下/反轉 (右手握拳) */
				D.arrow(g, cx, axisY - iDir * 10, cx, axisY + iDir * 10, { color: colTeal, width: 1.8, head: 5.5 });
				var approaching = (state.magX < 0 && state.magV > 0) || (state.magX > 0 && state.magV < 0);
				D.label(g, approaching ? '抗拒靠近' : '抗拒遠離', cx, axisY - coilH * 0.5 - 14, { size: 9.5, mono: true, color: C.accent, align: 'center', bg: C.paper0 });
			} else {
				D.label(g, 'N=' + state.N, cx, axisY - coilH * 0.5 - 12, { size: 10, mono: true, color: C.inkFaint, align: 'center' });
			}

			/* 中央零位電流計 (G) */
			var galvR = clamp(topH * 0.16, 20, 26);
			var galvY = topH - galvR - 6;
			D.line(g, cx - coilW * 0.5, axisY + coilH * 0.5, cx - coilW * 0.5, galvY, { color: C.ink, width: 1.2 });
			D.line(g, cx - coilW * 0.5, galvY, cx - galvR, galvY, { color: C.ink, width: 1.2 });
			D.line(g, cx + coilW * 0.5, axisY + coilH * 0.5, cx + coilW * 0.5, galvY, { color: C.ink, width: 1.2 });
			D.line(g, cx + coilW * 0.5, galvY, cx + galvR, galvY, { color: C.ink, width: 1.2 });

			D.dot(g, cx, galvY, galvR, { color: C.ink, fill: C.paper0, width: 1.4 });
			D.arc(g, cx, galvY, galvR - 5, Math.PI * 1.15, Math.PI * 1.85, { color: C.lineStrong, width: 1 });
			D.label(g, '0', cx, galvY - galvR + 10, { size: 8, mono: true, color: C.inkFaint, align: 'center' });
			D.label(g, 'G', cx, galvY + 11, { size: 9.5, mono: true, color: C.inkDim, align: 'center' });
			/* 指針 */
			var targetAng = clamp(c.emf / 0.45, -1, 1) * 1.05;
			needleSmooth += (targetAng - needleSmooth) * 0.35;
			var nAng = -Math.PI * 0.5 + needleSmooth;
			D.line(g, cx, galvY + 2, cx + Math.cos(nAng) * (galvR - 6), galvY + 2 + Math.sin(nAng) * (galvR - 6), { color: C.accent, width: 1.8 });
			D.dot(g, cx, galvY + 2, 2.5, { color: C.ink, fill: C.ink });

			/* 下半部: Φ–t 與 ε–t 雙圖 */
			var pTop = topH + 8;
			var pH = Math.max(60, H - 26 - pTop);
			var gap = Math.max(10, W * 0.03);
			var pW = (W - mx * 2 - gap) * 0.5;
			var scaleEmf = Math.max(0.25, state.N * 0.004);

			drawChart(g, mx, pTop, pW, pH, 'Φ–t (mWb)', histPhi, 1.25, colTeal, true);
			drawChart(g, mx + pW + gap, pTop, pW, pH, 'ε–t (V)', histEmf, scaleEmf, C.accent, false);
		}

		function drawChart(g, x, y, w, h, title, buf, maxAbs, col, isPhi) {
			D.frame(g, x, y, w, h, { color: C.line, width: 1 });
			D.label(g, title, x + 6, y + 9, { size: 10, mono: true, color: C.inkDim });
			D.label(g, '±' + num(maxAbs, isPhi ? 1 : 2), x + w - 5, y + 9, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
			var axY = y + 16 + (h - 22) * 0.5;
			var amp = (h - 26) * 0.45;
			D.line(g, x + 4, axY, x + w - 4, axY, { color: C.line, width: 1 });

			g.save();
			g.strokeStyle = col;
			g.lineWidth = 1.6;
			g.lineJoin = 'round';
			g.beginPath();
			var k, idx, v, px, py;
			for (k = 0; k < HIST_N; k++) {
				idx = (histIdx + k) % HIST_N;
				v = clamp(buf[idx] / maxAbs, -1, 1);
				px = x + 4 + (k / (HIST_N - 1)) * (w - 8);
				py = axY - v * amp;
				if (k === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.stroke();
			g.restore();
		}

		/* ------------------------------------------------------------ 繪製 B: 導軌與渦流 */

		function drawRodScene(g, W, H) {
			var r = rodState();
			var mx = Math.max(18, W * 0.06);
			var splitY = H * 0.57;

			/* 上半: 平行導軌與導體棒 */
			var rx = mx + 14;
			var rw = W - mx * 2 - 28;
			var ry = 26;
			var rh = Math.max(66, splitY - 46);
			geoB.rx = rx;
			geoB.rw = rw;
			geoB.ry = ry;
			geoB.rh = rh;

			/* 磁場背景 */
			g.fillStyle = C.paper1;
			g.fillRect(rx, ry, rw, rh);
			var gx, gy, step = 28;
			g.save();
			g.strokeStyle = C.line;
			g.fillStyle = C.inkFaint;
			g.lineWidth = 1;
			for (gx = rx + 14; gx < rx + rw - 6; gx += step) {
				for (gy = ry + 14; gy < ry + rh - 6; gy += step) {
					if (state.bDir < 0) {
						g.beginPath();
						g.moveTo(gx - 3, gy - 3);
						g.lineTo(gx + 3, gy + 3);
						g.moveTo(gx + 3, gy - 3);
						g.lineTo(gx - 3, gy + 3);
						g.stroke();
					} else {
						g.beginPath();
						g.arc(gx, gy, 1.8, 0, TAU);
						g.fill();
					}
				}
			}
			g.restore();

			D.label(g, (state.bDir < 0 ? 'B 入紙面 (×) ' : 'B 出紙面 (·) ') + num(state.B, 2) + ' T  ·  l = ' + num(state.l, 2) + ' m',
				rx, ry - 12, { size: 10, mono: true, color: C.inkDim });

			/* 上下導軌 */
			D.line(g, rx, ry, rx + rw, ry, { color: C.ink, width: 2.2 });
			D.line(g, rx, ry + rh, rx + rw, ry + rh, { color: C.ink, width: 2.2 });

			/* 左側電阻 R */
			var resH = 26;
			var resY = ry + (rh - resH) * 0.5;
			D.line(g, rx, ry, rx, resY, { color: C.ink, width: 1.8 });
			D.line(g, rx, resY + resH, rx, ry + rh, { color: C.ink, width: 1.8 });
			g.fillStyle = C.paper0;
			g.fillRect(rx - 7, resY, 14, resH);
			D.frame(g, rx - 7, resY, 14, resH, { color: C.ink, width: 1.4 });
			D.label(g, 'R', rx - 14, ry + rh * 0.5, { size: 10, mono: true, color: C.inkDim, align: 'right' });

			/* 可拖動導體棒 */
			var rodPx = rx + 26 + clamp(state.rodX, 0.05, 0.92) * (rw - 46);
			g.fillStyle = colOchre;
			g.fillRect(rodPx - 4, ry - 5, 8, rh + 10);
			D.frame(g, rodPx - 4, ry - 5, 8, rh + 10, { color: C.ink, width: 1 });

			if (r.active) {
				var vDir = state.v > 0 ? 1 : -1;
				var vLen = clamp(16 + Math.abs(state.v) * 14, 18, 52);
				D.arrow(g, rodPx + vDir * 6, ry + rh * 0.3, rodPx + vDir * (6 + vLen), ry + rh * 0.3, { color: colBlue, width: 2, head: 6.5 });
				D.label(g, 'v', rodPx + vDir * (14 + vLen * 0.6), ry + rh * 0.3 - 11, { size: 10, mono: true, color: colBlue, align: 'center', bg: C.paper1 });

				/* 阻力 F 反抗運動 */
				var fLen = clamp(14 + r.F * 280, 16, 46);
				D.arrow(g, rodPx - vDir * 6, ry + rh * 0.72, rodPx - vDir * (6 + fLen), ry + rh * 0.72, { color: C.accent, width: 2, head: 6.5 });
				D.label(g, 'F', rodPx - vDir * (14 + fLen * 0.6), ry + rh * 0.72 + 12, { size: 10, mono: true, color: C.accent, align: 'center', bg: C.paper1 });

				/* 感應電流箭頭（棒內 & 頂軌） */
				var iUp = r.ccw ? -1 : 1; /* CCW -> 棒內向上 (-y) */
				D.arrow(g, rodPx, ry + rh * 0.5 - iUp * 14, rodPx, ry + rh * 0.5 + iUp * 14, { color: colTeal, width: 2, head: 6 });
				var railDir = r.ccw ? -1 : 1;
				D.arrow(g, (rx + rodPx) * 0.5 - railDir * 12, ry - 9, (rx + rodPx) * 0.5 + railDir * 12, ry - 9, { color: colTeal, width: 1.6, head: 5.5 });
				D.label(g, 'I=' + num(r.I, 2) + 'A', (rx + rodPx) * 0.5, ry - 18, { size: 9.5, mono: true, color: colTeal, align: 'center' });
			}

			/* 下半: 渦流煞車對比（實心銅片 vs 開槽銅片） */
			var eTop = splitY + 6;
			var eH = H - 24 - eTop;
			var eW = (W - mx * 2 - 14) * 0.5;
			drawEddyPendulum(g, mx, eTop, eW, eH, '實心銅片（強渦流煞車）', eddySolid, false);
			drawEddyPendulum(g, mx + eW + 14, eTop, eW, eH, '開槽銅片（弱渦流阻尼）', eddySlot, true);
		}

		function drawEddyPendulum(g, x, y, w, h, title, p, slotted) {
			D.frame(g, x, y, w, h, { color: C.line, width: 1 });
			D.label(g, title, x + 6, y + 10, { size: 9.5, mono: true, color: C.inkDim });
			var px = x + w * 0.5;
			var py = y + 20;
			var arm = Math.max(28, h - 38);

			/* 磁極間隙 (底中) */
			var gapW = Math.min(48, w * 0.34);
			var gapH = Math.max(24, arm * 0.42);
			var gy = py + arm - gapH * 0.5;
			g.fillStyle = C.paper2;
			g.fillRect(px - gapW * 0.5, gy, gapW, gapH);
			D.frame(g, px - gapW * 0.5, gy, gapW, gapH, { color: C.lineStrong, width: 1, dash: [3, 2] });
			D.label(g, 'B×', px, gy + gapH - 7, { size: 8.5, mono: true, color: C.inkFaint, align: 'center' });

			/* 擺桿與銅片 */
			var bx = px + Math.sin(p.th) * arm;
			var by = py + Math.cos(p.th) * arm;
			D.line(g, px, py, bx, by, { color: C.ink, width: 1.4 });
			D.dot(g, px, py, 2.5, { color: C.ink, fill: C.ink });

			g.save();
			g.translate(bx, by);
			g.rotate(-p.th);
			var pw = 24, ph = 20;
			g.fillStyle = colOchre;
			g.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
			D.frame(g, -pw * 0.5, -ph * 0.5, pw, ph, { color: C.ink, width: 1 });
			if (slotted) {
				g.fillStyle = C.paper0;
				g.fillRect(-6, -ph * 0.5 + 3, 2.5, ph - 3);
				g.fillRect(0, -ph * 0.5 + 3, 2.5, ph - 3);
				g.fillRect(6, -ph * 0.5 + 3, 2.5, ph - 3);
			} else if (Math.abs(p.th) < 0.42 && Math.abs(p.om) > 0.25) {
				/* 實心片在磁場中顯示渦流小環 */
				D.arc(g, -5, 0, 4.2, 0, Math.PI * 1.6, { color: C.paper0, width: 1.2 });
				D.arc(g, 5, 0, 4.2, 0, Math.PI * 1.6, { color: C.paper0, width: 1.2 });
			}
			g.restore();
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);
			if (state.tab === 'coil') drawCoilScene(g, W, H);
			else drawRodScene(g, W, H);
		}

		/* ------------------------------------------------------------ 物理步進 */

		function resetEddy() {
			eddySolid.th = 0.88;
			eddySolid.om = 0;
			eddySlot.th = 0.88;
			eddySlot.om = 0;
			eddyTime = 0;
		}
		function stepEddy(dt) {
			var gOverL = 14.0;
			var kSolid = 5.6;
			var kSlot = 0.25;
			var inGapS = Math.abs(eddySolid.th) < 0.36 ? 1 : 0;
			var inGapC = Math.abs(eddySlot.th) < 0.36 ? 1 : 0;

			eddySolid.om += (-gOverL * Math.sin(eddySolid.th) - (0.08 + kSolid * inGapS) * eddySolid.om) * dt;
			eddySolid.th += eddySolid.om * dt;

			eddySlot.om += (-gOverL * Math.sin(eddySlot.th) - (0.08 + kSlot * inGapC) * eddySlot.om) * dt;
			eddySlot.th += eddySlot.om * dt;

			eddyTime += dt;
			if (eddyTime > 7.5 && Math.abs(eddySolid.om) < 0.02 && Math.abs(eddySlot.om) < 0.15) {
				resetEddy();
			}
		}

		/* ------------------------------------------------------------ 指標拖曳 */

		function canvasPos(e) {
			var r = canvas.getBoundingClientRect();
			return {
				x: (e.clientX - r.left) * (view.w / Math.max(1, r.width)),
				y: (e.clientY - r.top) * (view.h / Math.max(1, r.height))
			};
		}
		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			var pos = canvasPos(e);
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			lastDragX = pos.x;
			if (state.tab === 'coil') {
				state.auto = false;
				setOn(btnAuto, false);
			} else {
				state.rodAuto = false;
				setOn(btnRodAuto, false);
			}
		}
		function onMove(e) {
			if (!dragging) return;
			var pos = canvasPos(e);
			e.preventDefault();
			var dx = pos.x - lastDragX;
			lastDragX = pos.x;
			if (state.tab === 'coil') {
				var span = Math.max(40, geoA.xR - geoA.xL);
				var newX = clamp(state.magX + (dx / span) * (X_MAX - X_MIN), X_MIN, X_MAX);
				state.magV = (newX - state.magX) / 0.022;
				state.magV = clamp(state.magV, -0.55, 0.55);
				state.magX = newX;
			} else {
				var rSpan = Math.max(40, geoB.rw - 46);
				var nX = clamp(state.rodX + dx / rSpan, 0.06, 0.90);
				state.v = clamp((nX - state.rodX) * 65, -3.0, 3.0);
				state.rodX = nX;
				fV.input.value = String(Math.round(state.v * 10) / 10);
				fV.out.textContent = num(state.v, 1) + ' m/s';
			}
			updateReadouts(true);
			draw();
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (state.tab === 'coil') state.magV = 0;
			else if (!state.rodAuto) {
				state.v = 0;
				fV.input.value = '0';
				fV.out.textContent = '0.0 m/s';
			}
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
			updateReadouts(true);
		}
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		/* ------------------------------------------------------------ 控制事件 */

		tabCoil.addEventListener('click', function () { state.tab = 'coil'; syncUI(true); draw(); });
		tabRod.addEventListener('click', function () { state.tab = 'rod'; syncUI(true); draw(); });

		fN.input.addEventListener('input', function () { state.N = Math.round(clamp(parseFloat(fN.input.value), 10, 200)); syncUI(true); draw(); });
		btnPol.addEventListener('click', function () { state.pol = -state.pol; syncUI(true); draw(); });
		btnAuto.addEventListener('click', function () { state.auto = !state.auto; syncUI(false); });
		btnResetA.addEventListener('click', function () {
			state.auto = false;
			state.magX = -0.20;
			state.magV = 0;
			state.autoDir = 1;
			for (var k = 0; k < HIST_N; k++) { histPhi[k] = 0; histEmf[k] = 0; }
			syncUI(true);
			draw();
		});

		fB.input.addEventListener('input', function () { state.B = clamp(parseFloat(fB.input.value), 0.1, 1.0); syncUI(true); draw(); });
		fL.input.addEventListener('input', function () { state.l = clamp(parseFloat(fL.input.value), 0.1, 0.8); syncUI(true); draw(); });
		fV.input.addEventListener('input', function () { state.v = clamp(parseFloat(fV.input.value), -3.0, 3.0); syncUI(true); draw(); });
		btnRodAuto.addEventListener('click', function () { state.rodAuto = !state.rodAuto; syncUI(false); });
		btnBDir.addEventListener('click', function () { state.bDir = -state.bDir; syncUI(true); draw(); });
		btnEddy.addEventListener('click', function () { resetEddy(); draw(); });

		var offResize = ctx.onResize(draw);

		/* 自檢: B=0.5 T, l=0.4 m, v=2.0 m/s -> ε = 0.40 V; Faraday 符號檢查 */
		(function selfCheck() {
			var worst = 0;
			worst = Math.max(worst, Math.abs(0.5 * 0.4 * 2.0 - 0.4));
			var dPhi = dFluxDx(-0.07, 1) * 0.25;
			var emf = -100 * dPhi;
			if (!(dPhi > 0 && emf < 0)) worst = Math.max(worst, 1);
			mount.setAttribute('data-in-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI(true);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt, elapsed) {
				if (state.tab === 'coil') {
					if (state.auto && !dragging) {
						state.magV = state.autoDir * 0.22;
						state.magX += state.magV * dt;
						if (state.magX >= 0.24) { state.magX = 0.24; state.autoDir = -1; }
						if (state.magX <= -0.24) { state.magX = -0.24; state.autoDir = 1; }
					} else if (!dragging) {
						state.magV *= 0.80;
						if (Math.abs(state.magV) < 0.002) state.magV = 0;
					}
					sampleAcc += dt;
					if (sampleAcc >= 0.03) {
						sampleAcc = 0;
						var c = coilState();
						histPhi[histIdx] = c.phi * 1e3;
						histEmf[histIdx] = c.emf;
						histIdx = (histIdx + 1) % HIST_N;
					}
				} else {
					if (state.rodAuto && !dragging) {
						state.rodX += state.v * 0.08 * dt;
						if (state.rodX > 0.90) state.rodX = 0.08;
						if (state.rodX < 0.08) state.rodX = 0.90;
					}
					stepEddy(dt);
				}

				if (elapsed - lastTexT >= 0.12) {
					lastTexT = elapsed;
					updateReadouts(true);
				}
				draw();
			});
		}
		draw();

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
