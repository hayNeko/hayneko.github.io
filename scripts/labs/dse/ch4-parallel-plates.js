/**
 * ch4-parallel-plates.js — 03 平行板勻強電場
 *
 * 雙模式：
 * 1. 粒子偏轉：水平射入電子或質子，於上下平行板間作真實拋物線運動（類比拋體），
 *    標示邊緣微彎提示、是否撞擊極板、出口偏移量 y 與偏轉角 θ。
 * 2. 密立根油滴（延伸）：油滴受 mg 與 qE，調整 V 使 qE = mg 時懸浮靜止。
 */
(function () {
	'use strict';

	window.DSELab.define('parallel-plates', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var E_CHARGE = 1.602176634e-19;
		var M_E = 9.1093837015e-31;
		var M_P = 1.67262192369e-27;
		var G = 9.81;
		var L_PLATE = 0.08; /* 8.0 cm */
		var M_DROP = 3.20e-16; /* 典型微米級油滴質量，平衡電壓落在 0–500 V 內 */
		var POS_COL = '#c8372d';
		var NEG_COL = '#235f9e';
		var TRAJ_N = 90;
		var NO_DASH = [];
		var FRINGE_DASH = [3, 3];
		var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

		/* 對數初速滑桿：log10(v0) 在 [5.0, 7.3] → 1.0×10^5 到 2.0×10^7 m/s */
		var LOG_V_MIN = 5.0;
		var LOG_V_MAX = 7.301;

		var state = {
			mode: 'deflect',   /* 'deflect' | 'millikan' */
			V: 100,            /* V */
			dCm: 5.0,          /* cm */
			logV0: 7.0,        /* 1.0e7 m/s */
			particle: 'e',     /* 'e' | 'p' */
			topPos: true,      /* true: 上正下負，E 向下 */
			nDrop: 2           /* 油滴帶 −n·e */
		};

		var animPhase = 0;     /* 0..1 粒子沿軌跡推進比例 */
		var dropYFrac = 0;     /* 油滴垂直偏移 (-1..+1 相對半間距，+1 為頂板) */
		var dropVel = 0;       /* 油滴視覺速度 */
		var lastTexT = -1;
		var view = null;

		var trajX = new Float32Array(TRAJ_N);
		var trajY = new Float32Array(TRAJ_N);
		var sim = {
			E: 0, Ey: 0, q: 0, m: M_E, F: 0, Fy: 0, ay: 0,
			v0: 1e7, tExit: 0, yExit: 0, hit: false, xHit: 0, yHit: 0,
			angleDeg: 0, hitPlate: '',
			mg: M_DROP * G, Fdrop: 0, Fnet: 0, dropState: '懸浮', vBal: 0
		};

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
		function fmtSci(v, d) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var av = Math.abs(v);
			var sign = v < 0 ? '−' : '';
			var dg = d == null ? 2 : d;
			if (av >= 0.01 && av < 10000) return sign + av.toFixed(av >= 100 ? 0 : dg);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) { m /= 10; e += 1; }
			return sign + m.toFixed(dg) + ' × 10' + toSup(e);
		}
		function fmtTexSci(v, d) {
			if (!isFinite(v)) return '—';
			if (v === 0) return '0';
			var av = Math.abs(v);
			var sign = v < 0 ? '-' : '';
			var dg = d == null ? 2 : d;
			if (av >= 0.01 && av < 10000) return sign + av.toFixed(av >= 100 ? 0 : dg);
			var e = Math.floor(Math.log(av) / Math.LN10);
			var m = av / Math.pow(10, e);
			if (m >= 9.995) { m /= 10; e += 1; }
			return sign + m.toFixed(dg) + '\\times 10^{' + e + '}';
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

		/* ------------------------------------------------------------ 物理計算 */

		function computePhysics() {
			var d = state.dCm * 0.01;
			sim.E = state.V / d;
			sim.Ey = state.topPos ? -sim.E : sim.E; /* +y 向上 */

			if (state.mode === 'deflect') {
				sim.v0 = Math.pow(10, state.logV0);
				if (state.particle === 'e') {
					sim.q = -E_CHARGE;
					sim.m = M_E;
				} else {
					sim.q = E_CHARGE;
					sim.m = M_P;
				}
				sim.Fy = sim.q * sim.Ey;
				sim.F = Math.abs(sim.Fy);
				sim.ay = sim.Fy / sim.m;
				sim.tExit = L_PLATE / sim.v0;
				var yEnd = 0.5 * sim.ay * sim.tExit * sim.tExit;
				var halfD = d * 0.5;

				if (Math.abs(yEnd) > halfD && Math.abs(sim.ay) > 1e-12) {
					sim.hit = true;
					var tHit = Math.sqrt(d / Math.abs(sim.ay));
					sim.xHit = sim.v0 * tHit;
					sim.yHit = sim.ay > 0 ? halfD : -halfD;
					sim.yExit = sim.yHit;
					sim.angleDeg = Math.atan((sim.ay * tHit) / sim.v0) * (180 / Math.PI);
					if (sim.yHit > 0) sim.hitPlate = state.topPos ? '撞擊正極板' : '撞擊負極板';
					else sim.hitPlate = state.topPos ? '撞擊負極板' : '撞擊正極板';
				} else {
					sim.hit = false;
					sim.xHit = L_PLATE;
					sim.yHit = yEnd;
					sim.yExit = yEnd;
					sim.angleDeg = Math.atan((sim.ay * sim.tExit) / sim.v0) * (180 / Math.PI);
					sim.hitPlate = '';
				}
			} else {
				/* 密立根油滴：帶 −n·e */
				sim.q = -state.nDrop * E_CHARGE;
				sim.m = M_DROP;
				sim.mg = M_DROP * G;
				sim.Fy = sim.q * sim.Ey; /* 上正下負時向上為正 */
				sim.F = Math.abs(sim.Fy);
				sim.ay = (sim.Fy - sim.mg) / sim.m;
				sim.Fnet = sim.Fy - sim.mg;
				sim.vBal = (sim.mg * d) / (state.nDrop * E_CHARGE);
				if (Math.abs(sim.Fnet) / sim.mg < 0.025) {
					sim.dropState = '懸浮靜止';
				} else if (sim.Fnet > 0) {
					sim.dropState = '向上加速';
				} else {
					sim.dropState = '向下加速';
				}
			}
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '平行板勻強電場實驗：電子或質子拋物線偏轉，及密立根油滴懸浮延伸模式');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '調整 V、d 或翻轉極性觀察偏轉與受力'));
		stage.appendChild(wrap);

		var legend = mk('div', 'es-legend');
		var lPos = mk('span', 'es-legend__item');
		lPos.appendChild(mk('span', 'es-swatch es-swatch--pos'));
		lPos.appendChild(mk('span', '', '正極板 / 質子 (+)'));
		var lNeg = mk('span', 'es-legend__item');
		lNeg.appendChild(mk('span', 'es-swatch es-swatch--neg'));
		lNeg.appendChild(mk('span', '', '負極板 / 電子 (−)'));
		legend.appendChild(lPos);
		legend.appendChild(lNeg);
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

		var gMode = fieldGroup('模式');
		var segMode = mk('div', 'dl-seg');
		var btnDeflect = mk('button', 'dl-btn is-on', '粒子偏轉');
		btnDeflect.type = 'button';
		btnDeflect.setAttribute('aria-pressed', 'true');
		var btnMillikan = mk('button', 'dl-btn');
		btnMillikan.type = 'button';
		btnMillikan.setAttribute('aria-pressed', 'false');
		btnMillikan.appendChild(mk('span', '', '密立根油滴'));
		btnMillikan.appendChild(mk('span', 'es-tag-ext', '延伸'));
		segMode.appendChild(btnDeflect);
		segMode.appendChild(btnMillikan);
		gMode.appendChild(segMode);

		var gField = fieldGroup('電場參數');
		var vF = sliderField(gField, 'pp-v', '電壓 V', 0, 500, 1, state.V);
		var dF = sliderField(gField, 'pp-d', '間距 d', 1.0, 10.0, 0.2, state.dCm);
		var segPol = mk('div', 'dl-seg');
		var btnFlip = mk('button', 'dl-btn', '極性翻轉（目前上 + 下 −）');
		btnFlip.type = 'button';
		segPol.appendChild(btnFlip);
		gField.appendChild(segPol);

		var gDeflect = fieldGroup('射入粒子');
		var v0F = sliderField(gDeflect, 'pp-v0', '初速 v₀', LOG_V_MIN, LOG_V_MAX, 0.02, state.logV0);
		var segPart = mk('div', 'dl-seg');
		var btnElec = mk('button', 'dl-btn is-on', '電子 (−e)');
		btnElec.type = 'button';
		btnElec.setAttribute('aria-pressed', 'true');
		var btnProt = mk('button', 'dl-btn', '質子 (+e)');
		btnProt.type = 'button';
		btnProt.setAttribute('aria-pressed', 'false');
		segPart.appendChild(btnElec);
		segPart.appendChild(btnProt);
		gDeflect.appendChild(segPart);

		var gMil = fieldGroup('油滴電荷');
		gMil.classList.add('es-hide');
		var nF = sliderField(gMil, 'pp-n', '電荷倍數 n', 1, 8, 1, state.nDrop);
		var segMil = mk('div', 'dl-seg');
		var btnAutoBal = mk('button', 'dl-btn', '自動調至懸浮');
		btnAutoBal.type = 'button';
		segMil.appendChild(btnAutoBal);
		gMil.appendChild(segMil);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, wide) {
			var box = mk('span', wide ? 'dl-readout es-wide' : 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return { box: box, k: box.firstChild, v: val };
		}
		var outE = readout('E (V/m)', true, false);
		var outF = readout('F = |qE| (N)', true, false);
		var outA = readout('a (m/s²)', true, false);
		var outLast = readout('出口偏移 y', true, false);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var liveRow1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex', '');
		liveRow1.appendChild(tex1);
		var liveRow2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex', '');
		var subBox = mk('p', 'dl-live__sub', '—');
		liveRow2.appendChild(tex2);
		liveRow2.appendChild(subBox);
		live.appendChild(liveRow1);
		live.appendChild(liveRow2);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '板長 L = 8.0 cm；真實電子渡越時間僅數納秒，畫布粒子推進為放慢示意，但軌跡、偏轉角與所有讀數均按真實 SI 計算。極板重力對電子／質子可忽略；質子質量 mₚ ≈ 1836 mₑ。');
		if (ctx.reduced) note.textContent += ' 已依系統設定顯示靜態軌跡。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 繪製 */

		function drawPlates(g, pX, pW, topY, botY, W, H) {
			var plateH = 11;
			var topCol = state.topPos ? POS_COL : NEG_COL;
			var botCol = state.topPos ? NEG_COL : POS_COL;
			var topSym = state.topPos ? '+' : '−';
			var botSym = state.topPos ? '−' : '+';
			var i, fx, nSym, sx;

			/* 邊緣微彎提示（虛線弧，提醒非理想無限大板） */
			g.save();
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 0.9;
			g.setLineDash(FRINGE_DASH);
			var bow = Math.min(22, Math.max(10, (botY - topY) * 0.16));
			g.beginPath();
			g.moveTo(pX, topY);
			g.quadraticCurveTo(pX - bow, (topY + botY) * 0.5, pX, botY);
			g.moveTo(pX + pW, topY);
			g.quadraticCurveTo(pX + pW + bow, (topY + botY) * 0.5, pX + pW, botY);
			g.stroke();
			g.restore();

			/* 板間均勻電場線 */
			var nLines = Math.max(4, Math.min(8, Math.round(pW / 44)));
			var arrowDir = state.topPos ? 1 : -1;
			var alpha = state.V > 0 ? clamp(0.28 + (sim.E / 15000) * 0.65, 0.28, 0.92) : 0.14;
			g.save();
			g.globalAlpha = alpha;
			for (i = 0; i < nLines; i++) {
				fx = pX + ((i + 0.5) / nLines) * pW;
				if (arrowDir > 0) {
					D.arrow(g, fx, topY + 6, fx, botY - 6, { color: C.inkFaint, width: 1.0, head: 5.5 });
				} else {
					D.arrow(g, fx, botY - 6, fx, topY + 6, { color: C.inkFaint, width: 1.0, head: 5.5 });
				}
			}
			g.restore();

			/* 上下金屬板 */
			g.save();
			g.fillStyle = topCol;
			g.fillRect(pX, topY - plateH, pW, plateH);
			g.fillStyle = botCol;
			g.fillRect(pX, botY, pW, plateH);
			g.restore();

			/* 極板符號 */
			nSym = Math.max(4, Math.round(pW / 54));
			for (i = 0; i < nSym; i++) {
				sx = pX + ((i + 0.5) / nSym) * pW;
				D.label(g, topSym, sx, topY - plateH * 0.5 + 0.5, { size: 10, mono: true, color: '#ffffff', align: 'center' });
				D.label(g, botSym, sx, botY + plateH * 0.5 + 0.5, { size: 10, mono: true, color: '#ffffff', align: 'center' });
			}

			/* 間距標示 d */
			var dimX = pX - Math.max(18, bow + 12);
			D.dashed(g, dimX, topY, pX, topY, { color: C.line, dash: [2, 2] });
			D.dashed(g, dimX, botY, pX, botY, { color: C.line, dash: [2, 2] });
			D.arrow(g, dimX, (topY + botY) * 0.5, dimX, topY + 1, { color: C.inkDim, width: 1, head: 4.5 });
			D.arrow(g, dimX, (topY + botY) * 0.5, dimX, botY - 1, { color: C.inkDim, width: 1, head: 4.5 });
			D.label(g, 'd=' + state.dCm.toFixed(1) + 'cm', dimX, (topY + botY) * 0.5, {
				size: 9.5, mono: true, color: C.inkDim, align: 'center', bg: C.paper0, pad: 2
			});

			/* 電場標記 */
			if (state.V > 0) {
				D.label(g, 'E ' + (state.topPos ? '↓' : '↑'), pX + pW + bow + 10, (topY + botY) * 0.5, {
					size: 10, mono: true, color: C.inkDim, align: 'left', bg: C.paper0, pad: 2
				});
			}
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			var cy = H * 0.48;
			/* 視覺板間距隨 d (1..10 cm) 平滑變化，同時保證最小可讀高度 */
			var maxGap = Math.max(88, H * 0.62);
			var minGap = Math.max(54, H * 0.24);
			var gapPx = minGap + ((state.dCm - 1.0) / 9.0) * (maxGap - minGap);
			var topY = cy - gapPx * 0.5;
			var botY = cy + gapPx * 0.5;
			var halfD = state.dCm * 0.005;
			var pyPerM = (gapPx * 0.5) / halfD;

			var pX = state.mode === 'deflect' ? Math.max(66, W * 0.20) : Math.max(66, W * 0.22);
			var pW = state.mode === 'deflect' ? Math.max(120, W * 0.50) : Math.max(140, W * 0.56);

			drawPlates(g, pX, pW, topY, botY, W, H);

			if (state.mode === 'deflect') {
				drawDeflection(g, W, H, pX, pW, cy, topY, botY, pyPerM);
			} else {
				drawMillikan(g, W, H, pX, pW, cy, topY, botY);
			}
		}

		function drawDeflection(g, W, H, pX, pW, cy, topY, botY, pyPerM) {
			var pCol = state.particle === 'e' ? NEG_COL : POS_COL;
			var pSym = state.particle === 'e' ? 'e⁻' : 'p⁺';
			var xEnd = sim.hit ? sim.xHit : L_PLATE;
			var pxPerMX = pW / L_PLATE;
			var i, frac, tx, tt, yy;

			/* 水平中心參考線 */
			D.dashed(g, 16, cy, W - 16, cy, { color: C.line, dash: [4, 4] });
			/* 入射箭頭 */
			D.arrow(g, pX - 42, cy, pX - 6, cy, { color: pCol, width: 1.5, head: 6 });
			D.label(g, 'v₀', pX - 24, cy - 12, { size: 10, mono: true, color: pCol, align: 'center' });

			/* 板長尺寸標示 */
			D.label(g, 'L = 8.0 cm', pX + pW * 0.5, botY + 26, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'center'
			});

			/* 取樣真實拋物線（預配置 Float32Array） */
			for (i = 0; i < TRAJ_N; i++) {
				frac = i / (TRAJ_N - 1);
				tx = frac * xEnd;
				tt = tx / sim.v0;
				yy = 0.5 * sim.ay * tt * tt;
				trajX[i] = pX + tx * pxPerMX;
				trajY[i] = cy - yy * pyPerM;
			}

			/* 畫拋物線軌跡 */
			g.save();
			g.strokeStyle = pCol;
			g.lineWidth = 2.0;
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (i = 0; i < TRAJ_N; i++) {
				if (i === 0) g.moveTo(trajX[i], trajY[i]);
				else g.lineTo(trajX[i], trajY[i]);
			}
			g.stroke();
			g.restore();

			var lastX = trajX[TRAJ_N - 1];
			var lastY = trajY[TRAJ_N - 1];

			if (sim.hit) {
				/* 撞擊極板標記 */
				D.dot(g, lastX, lastY, 6, { color: C.accent, fill: false, width: 1.8 });
				D.label(g, sim.hitPlate + ' (x=' + (sim.xHit * 100).toFixed(1) + 'cm)', clamp(lastX, 78, W - 78), lastY < cy ? topY - 22 : botY + 24, {
					size: 10, mono: true, color: C.accent, align: 'center', bg: C.paper0, pad: 2
				});
			} else {
				/* 出口後切線直線漂移段 */
				var slopeScreen = -Math.tan(sim.angleDeg * (Math.PI / 180)) * (pyPerM / pxPerMX);
				var driftEndX = W - 18;
				var driftEndY = lastY + (driftEndX - lastX) * slopeScreen;
				D.dashed(g, lastX, lastY, driftEndX, clamp(driftEndY, 10, H - 22), { color: pCol, width: 1.5, dash: [5, 4] });
				/* 出口偏移 y 標示 */
				if (Math.abs(lastY - cy) > 4) {
					D.line(g, lastX + 4, cy, lastX + 4, lastY, { color: C.accent, width: 1.3 });
					D.label(g, 'y=' + (sim.yExit * 100).toFixed(2) + 'cm', clamp(lastX + 8, 40, W - 46), (cy + lastY) * 0.5, {
						size: 9.5, mono: true, color: C.accent, align: 'left', bg: C.paper0, pad: 2
					});
				}
				D.dot(g, lastX, lastY, 3, { color: pCol, fill: pCol, stroke: false });
			}

			/* 運動中的粒子圓點 */
			var idx = ctx.reduced ? TRAJ_N - 1 : Math.floor(animPhase * (TRAJ_N - 1));
			idx = clamp(idx, 0, TRAJ_N - 1);
			var dotX = trajX[idx];
			var dotY = trajY[idx];
			D.dot(g, dotX, dotY, 6.5, { color: pCol, fill: pCol, stroke: C.paper0, width: 1.5 });
			D.label(g, pSym, dotX, dotY - 12, { size: 9.5, mono: true, color: pCol, align: 'center', bg: C.paper0, pad: 1 });
		}

		function drawMillikan(g, W, H, pX, pW, cy, topY, botY) {
			var cx = pX + pW * 0.5;
			var gapHalf = (botY - topY) * 0.5 - 12;
			var dy = cy - dropYFrac * gapHalf;
			var rDrop = 10;

			/* 受力箭頭長度（相對於 mg 正規化） */
			var baseLen = Math.min(54, Math.max(28, (botY - topY) * 0.34));
			var mgLen = baseLen;
			var qeLen = sim.mg > 0 ? clamp((sim.F / sim.mg) * baseLen, 0, baseLen * 2.1) : 0;

			/* 重力 mg 永遠向下 */
			D.arrow(g, cx, dy + rDrop + 2, cx, dy + rDrop + 2 + mgLen, { color: C.inkDim, width: 1.8, head: 6 });
			D.label(g, 'mg', cx + 10, dy + rDrop + mgLen * 0.65, { size: 10.5, mono: true, color: C.inkDim, align: 'left', bg: C.paper0, pad: 2 });

			/* 電場力 qE（上正下負時向上） */
			if (qeLen > 2) {
				var qeDir = sim.Fy >= 0 ? -1 : 1;
				var qeStart = dy + qeDir * (rDrop + 2);
				var qeEnd = qeStart + qeDir * qeLen;
				D.arrow(g, cx, qeStart, cx, qeEnd, { color: C.accent, width: 1.8, head: 6 });
				D.label(g, 'qE', cx - 10, (qeStart + qeEnd) * 0.5, { size: 10.5, mono: true, color: C.accent, align: 'right', bg: C.paper0, pad: 2 });
			}

			/* 油滴本體（帶負電，琥珀金邊藍芯） */
			D.dot(g, cx, dy, rDrop, { color: NEG_COL, fill: '#b8860b', stroke: NEG_COL, width: 2 });
			D.label(g, '−' + state.nDrop + 'e', cx, dy + 0.5, { size: 8.5, mono: true, color: '#ffffff', align: 'center' });

			/* 狀態徽章 */
			var stColor = sim.dropState === '懸浮靜止' ? C.accent : C.inkDim;
			D.label(g, sim.dropState, cx, topY - 22, {
				size: 11, mono: true, color: stColor, align: 'center', bg: C.paper0, pad: 3
			});
			D.label(g, 'm = 3.20 × 10⁻¹⁶ kg（負電油滴）', pX + pW * 0.5, botY + 26, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'center'
			});
		}

		/* ------------------------------------------------------------ 同步 */

		function syncUI() {
			var isDef = state.mode === 'deflect';
			btnDeflect.classList.toggle('is-on', isDef);
			btnDeflect.setAttribute('aria-pressed', isDef ? 'true' : 'false');
			btnMillikan.classList.toggle('is-on', !isDef);
			btnMillikan.setAttribute('aria-pressed', !isDef ? 'true' : 'false');

			gDeflect.classList.toggle('es-hide', !isDef);
			gMil.classList.toggle('es-hide', isDef);

			btnElec.classList.toggle('is-on', state.particle === 'e');
			btnElec.setAttribute('aria-pressed', state.particle === 'e' ? 'true' : 'false');
			btnProt.classList.toggle('is-on', state.particle === 'p');
			btnProt.setAttribute('aria-pressed', state.particle === 'p' ? 'true' : 'false');

			btnFlip.textContent = state.topPos ? '極性翻轉（目前上 + 下 −）' : '極性翻轉（目前上 − 下 +）';
		}

		function syncReadouts(redraw) {
			computePhysics();
			vF.out.textContent = state.V.toFixed(0) + ' V';
			dF.out.textContent = state.dCm.toFixed(1) + ' cm';
			v0F.out.textContent = fmtSci(Math.pow(10, state.logV0), 1) + ' m/s';
			nF.out.textContent = state.nDrop + ' e';

			outE.v.textContent = fmtSci(sim.E, 2);
			outF.v.textContent = fmtSci(sim.F, 2);
			outA.v.textContent = fmtSci(sim.ay, 2);

			outLast.v.classList.remove('es-eq', 'es-pos', 'es-neg');
			if (state.mode === 'deflect') {
				outLast.k.textContent = sim.hit ? '打板位置 x' : '出口偏移 y';
				if (sim.hit) {
					outLast.v.textContent = (sim.xHit * 100).toFixed(2) + ' cm（打板）';
					outLast.v.classList.add('es-pos');
				} else {
					outLast.v.textContent = (sim.yExit * 100).toFixed(2) + ' cm';
				}
				var t1 = 'E = \\frac{V}{d} = \\frac{' + state.V.toFixed(0) + '}{' + (state.dCm * 0.01).toFixed(3) + '} = ' + fmtTexSci(sim.E, 2) + '\\,\\text{V/m}';
				var t2 = 'a = \\frac{qE}{m} = ' + fmtTexSci(sim.ay, 2) + '\\,\\text{m/s}^2,\\quad y = \\tfrac{1}{2}at^2';
				renderTex(tex1, t1, false);
				renderTex(tex2, t2, false);
				subBox.textContent = sim.hit
					? sim.hitPlate + '，偏轉角 θ = ' + Math.abs(sim.angleDeg).toFixed(1) + '°'
					: '出口偏轉角 θ = ' + Math.abs(sim.angleDeg).toFixed(1) + '°，渡越時間 t = ' + fmtSci(sim.tExit, 2) + ' s';
			} else {
				outLast.k.textContent = '油滴狀態';
				outLast.v.textContent = sim.dropState;
				if (sim.dropState === '懸浮靜止') outLast.v.classList.add('es-eq');
				var m1 = 'E = \\frac{V}{d} = ' + fmtTexSci(sim.E, 2) + '\\,\\text{V/m}';
				var m2 = 'qE = ' + fmtTexSci(sim.F, 2) + '\\,\\text{N},\\quad mg = ' + fmtTexSci(sim.mg, 2) + '\\,\\text{N}';
				renderTex(tex1, m1, false);
				renderTex(tex2, m2, false);
				if (sim.vBal <= 500) {
					subBox.textContent = '平衡電壓 V ≈ ' + sim.vBal.toFixed(1) + ' V（需上正下負使 qE 向上）';
				} else {
					subBox.textContent = '平衡需 V ≈ ' + sim.vBal.toFixed(0) + ' V（超出 500 V，可減小 d 或增大 n）';
				}
			}

			if (redraw !== false) draw();
		}

		/* ------------------------------------------------------------ 事件 */

		function onModeDeflect() {
			state.mode = 'deflect';
			animPhase = 0;
			syncUI();
			syncReadouts();
		}
		function onModeMillikan() {
			state.mode = 'millikan';
			state.dCm = Math.min(state.dCm, 2.0);
			dF.input.value = state.dCm.toFixed(1);
			state.topPos = true;
			dropYFrac = 0;
			dropVel = 0;
			syncUI();
			syncReadouts();
		}
		function onV() {
			state.V = parseFloat(vF.input.value);
			syncReadouts();
		}
		function onD() {
			state.dCm = parseFloat(dF.input.value);
			syncReadouts();
		}
		function onV0() {
			state.logV0 = parseFloat(v0F.input.value);
			syncReadouts();
		}
		function onN() {
			state.nDrop = parseInt(nF.input.value, 10);
			syncReadouts();
		}
		function onFlip() {
			state.topPos = !state.topPos;
			syncUI();
			syncReadouts();
		}
		function onElec() {
			state.particle = 'e';
			animPhase = 0;
			syncUI();
			syncReadouts();
		}
		function onProt() {
			state.particle = 'p';
			animPhase = 0;
			syncUI();
			syncReadouts();
		}
		function onAutoBal() {
			computePhysics();
			state.topPos = true;
			state.V = clamp(Math.round(sim.vBal), 0, 500);
			vF.input.value = String(state.V);
			dropYFrac = 0;
			dropVel = 0;
			syncUI();
			syncReadouts();
		}

		btnDeflect.addEventListener('click', onModeDeflect);
		btnMillikan.addEventListener('click', onModeMillikan);
		vF.input.addEventListener('input', onV);
		dF.input.addEventListener('input', onD);
		v0F.input.addEventListener('input', onV0);
		nF.input.addEventListener('input', onN);
		btnFlip.addEventListener('click', onFlip);
		btnElec.addEventListener('click', onElec);
		btnProt.addEventListener('click', onProt);
		btnAutoBal.addEventListener('click', onAutoBal);

		var offResize = ctx.onResize(draw);

		/* 自檢：V = 100 V、d = 0.05 m → E = 2000 V/m */
		(function selfCheck() {
			var eVal = 100 / 0.05;
			var fVal = E_CHARGE * eVal;
			var err = Math.max(Math.abs(eVal - 2000), Math.abs(fVal - 3.20435e-16) / 1e-16);
			mount.setAttribute('data-pp-check', err < 1e-4 ? 'ok' : 'drift ' + err.toExponential(2));
		})();

		syncUI();
		syncReadouts(false);

		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt, elapsed) {
				if (state.mode === 'deflect') {
					animPhase += dt * 0.75;
					if (animPhase >= 1) animPhase -= 1;
				} else {
					if (sim.dropState === '懸浮靜止') {
						dropVel *= 0.85;
						dropYFrac += (0 - dropYFrac) * Math.min(1, dt * 4);
					} else {
						var normA = clamp(sim.Fnet / sim.mg, -2.5, 2.5);
						dropVel = clamp(dropVel + normA * dt * 1.4, -1.8, 1.8);
						dropYFrac += dropVel * dt;
						if (dropYFrac > 0.92) { dropYFrac = 0.92; dropVel = 0; }
						if (dropYFrac < -0.92) { dropYFrac = -0.92; dropVel = 0; }
					}
				}
				if (elapsed - lastTexT >= 0.1) lastTexT = elapsed;
				draw();
			});
		}

		return {
			destroy: function () {
				btnDeflect.removeEventListener('click', onModeDeflect);
				btnMillikan.removeEventListener('click', onModeMillikan);
				vF.input.removeEventListener('input', onV);
				dF.input.removeEventListener('input', onD);
				v0F.input.removeEventListener('input', onV0);
				nF.input.removeEventListener('input', onN);
				btnFlip.removeEventListener('click', onFlip);
				btnElec.removeEventListener('click', onElec);
				btnProt.removeEventListener('click', onProt);
				btnAutoBal.removeEventListener('click', onAutoBal);
				offResize();
			}
		};
	});
})();
