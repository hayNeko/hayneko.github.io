/**
 * ch1-evaporation.js — 05 蒸發的分子觀點 (I.c)
 *
 * 上半部繪製液面與蒸氣區：粒子顏色依速率變化，超過逃逸門檻 v_esc 的高速分子
 * 離開液面進入蒸氣區；濕度越高越多蒸氣分子回落凝結；吹風時上方氣流帶走蒸氣，
 * 抑制回落從而加快淨蒸發。下半部即時繪製分子速率分佈直方圖，並標示 v_esc
 * 與高速尾部。由於高動能分子離開，留下的液體平均動能下降，呈現蒸發致冷。
 */
(function () {
	'use strict';

	var K_B = 1.380649e-23; /* J K⁻¹ */
	var T_C_MIN = 10;
	var T_C_MAX = 80;
	var A_MIN = 0.5;
	var A_MAX = 2.0;
	var WIND_MIN = 0;
	var WIND_MAX = 10;
	var HUM_MIN = 0;
	var HUM_MAX = 100;

	var V_ESC = 1.62;       /* 歸一化逃逸門檻速率（相對 300 K 特徵速率） */
	var V_MAX_HIST = 3.2;   /* 直方圖橫軸上限 */
	var N_BINS = 24;
	var MAX_P = 180;
	var MAX_COOL = -12;     /* 示意蒸發致冷溫降上限 (°C) */

	window.DSELab.define('evaporation', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var state = {
			tempC: 35,
			area: 1.0,
			wind: 2.0,
			humidity: 30
		};

		/* 蒸發致冷造成的溫差 dT (<= 0) */
		var coolDT = 0;
		var simT = 0;
		var lastTexAt = -1;
		var seed = 20261223;

		function rand() {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		}
		function gauss() {
			var u1 = Math.max(1e-7, rand());
			var u2 = rand();
			return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
		}

		/* 固定長度粒子陣列：每幀零配置 */
		var px = new Float32Array(MAX_P);    /* [0, 1] 相對觀察箱寬 */
		var py = new Float32Array(MAX_P);    /* [0, 1] 相對觀察箱高（向下增大） */
		var vx = new Float32Array(MAX_P);    /* 歸一化速度 */
		var vy = new Float32Array(MAX_P);
		var phase = new Uint8Array(MAX_P);   /* 0 = 液體，1 = 蒸氣 */
		var bins = new Float32Array(N_BINS);
		var NO_DASH = [];

		/* 滑動時間窗統計（1.5 秒指數平滑） */
		var escAccum = 0;
		var condAccum = 0;
		var winDt = 0;
		var measEscRate = 0;
		var measCondRate = 0;

		var geo = {
			x0: 0, y0: 0, w: 100, h: 100,
			surfY: 0, dishL: 0, dishR: 0, dishBot: 0,
			hx: 0, hy: 0, hw: 100, hh: 60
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
		canvas.setAttribute('aria-label', '蒸發的分子觀點：上方顯示液面分子逃逸與蒸氣回落，下方即時繪製速率分佈直方圖與逃逸門檻');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);
		stage.appendChild(mk('p', 'gs-legend', '粒子色階：藍（慢）→ 灰（中）→ 橙（近門檻）→ 紅（v ≥ v_esc，可逃逸）'));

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

		var gCtrl = fieldGroup('環境條件');
		var fT = sliderField(gCtrl, 'ev-temp', '溫度 T', T_C_MIN, T_C_MAX, 1, state.tempC);
		var fA = sliderField(gCtrl, 'ev-area', '表面積 A', A_MIN, A_MAX, 0.1, state.area);
		var fW = sliderField(gCtrl, 'ev-wind', '風速 w', WIND_MIN, WIND_MAX, 0.5, state.wind);
		var fH = sliderField(gCtrl, 'ev-hum', '濕度 RH', HUM_MIN, HUM_MAX, 5, state.humidity);

		var seg = mk('div', 'dl-seg');
		var btnReset = mk('button', 'dl-btn', '重設');
		btnReset.type = 'button';
		seg.appendChild(btnReset);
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
		var outEk = readout('平均 E_k', true);
		var outDT = readout('液溫 ΔT', true);
		var outEsc = readout('逃逸率', true);
		var outNet = readout('淨蒸發率', true);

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

		var noteText = '蒸發只於液面發生且任何溫度皆可進行；沸騰則在固定沸點於液體內部發生。畫面為分子比例示意（粒子數、速率比例與蒸發致冷溫降皆經教學放大以利觀察）。';
		if (ctx.reduced) noteText += ' 已依系統設定暫停動態。';
		panel.appendChild(mk('p', 'dl-note', noteText));

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 11' });

		/* ------------------------------------------------------------ 物理 */

		function effTempC() {
			return clamp(state.tempC + coolDT, 0, 99);
		}
		function effTempK() {
			return effTempC() + 273.15;
		}
		function sigmaFor(TK) {
			/* 2D 分量標準差：使 sqrt(2)*sigma 對應 300 K 時約 1.0 */
			return Math.sqrt(TK / 300) * 0.71;
		}
		function meanEk(TK) {
			return 1.5 * K_B * TK;
		}
		function tailFraction(TK) {
			/* 2D Rayleigh 尾端機率 P(v >= v_esc) = exp(-v_esc^2 / (2 sigma^2)) */
			var sig = sigmaFor(TK);
			return Math.exp(-(V_ESC * V_ESC) / (2 * sig * sig));
		}
		function dishBoundsNorm() {
			/* 表面積 0.5–2.0× 線性對應開口寬度 0.34–0.86 */
			var frac = 0.34 + ((state.area - A_MIN) / (A_MAX - A_MIN)) * 0.52;
			var half = frac * 0.5;
			return { left: 0.5 - half, right: 0.5 + half, surf: 0.46 };
		}
		function theoreticalRates() {
			var TK = effTempK();
			var fTail = tailFraction(TK);
			/* 與表面積和逃逸分子比例成正比 */
			var esc = 48 * state.area * fTail;
			/* 濕度越高回落比例越高，吹風帶走上方蒸氣會大幅削弱回落 */
			var windClear = 1 / (1 + 0.16 * state.wind);
			var cond = esc * (state.humidity / 100) * windClear * 0.92;
			return { esc: esc, cond: cond, net: Math.max(0, esc - cond), fTail: fTail };
		}

		function speedColor(spd) {
			var r = spd / V_ESC;
			if (r >= 1.0) return '#c0392b';
			if (r >= 0.78) return '#d97706';
			if (r >= 0.48) return C.inkDim || '#55606e';
			return '#2b6cb0';
		}

		function respawnLiquid(i) {
			var b = dishBoundsNorm();
			var sig = sigmaFor(effTempK());
			px[i] = b.left + 0.03 + rand() * Math.max(0.05, b.right - b.left - 0.06);
			py[i] = b.surf + 0.06 + rand() * 0.40;
			vx[i] = gauss() * sig;
			vy[i] = gauss() * sig;
			phase[i] = 0;
		}

		function respawnVapor(i) {
			var b = dishBoundsNorm();
			var sig = sigmaFor(effTempK());
			px[i] = b.left + rand() * (b.right - b.left);
			py[i] = 0.05 + rand() * (b.surf - 0.10);
			vx[i] = gauss() * sig * 0.8 + state.wind * 0.06;
			vy[i] = Math.abs(gauss() * sig * 0.7) + 0.12;
			phase[i] = 1;
		}

		function initParticles() {
			var i;
			var targetVapor = Math.round(6 + (state.humidity / 100) * 32);
			for (i = 0; i < MAX_P; i++) {
				if (i < MAX_P - targetVapor) respawnLiquid(i);
				else respawnVapor(i);
			}
		}

		function stepPhysics(dt) {
			var b = dishBoundsNorm();
			var TK = effTempK();
			var sig = sigmaFor(TK);
			var speedScale = 0.38; /* 畫面跨距 / 秒 */
			var windPush = state.wind * 0.048;
			var activeLiq = Math.round(60 + (state.area / A_MAX) * (MAX_P - 98));
			var maxVapor = Math.round(8 + (state.humidity / 100) * 44 * (1 / (1 + 0.1 * state.wind)));
			var i, spd, targetY, vaporCount = 0;

			for (i = 0; i < MAX_P; i++) {
				if (phase[i] === 1) vaporCount++;
			}

			for (i = 0; i < MAX_P; i++) {
				if (phase[i] === 0) {
					px[i] += vx[i] * speedScale * dt;
					py[i] += vy[i] * speedScale * dt;

					/* 液體容器左右壁與底部彈性反彈 */
					if (px[i] < b.left + 0.015) {
						px[i] = b.left + 0.015;
						vx[i] = Math.abs(vx[i]);
					} else if (px[i] > b.right - 0.015) {
						px[i] = b.right - 0.015;
						vx[i] = -Math.abs(vx[i]);
					}
					if (py[i] > 0.96) {
						py[i] = 0.96;
						vy[i] = -Math.abs(vy[i]);
					}

					/* 偶爾熱擾動重抽速度，模擬液體內部碰撞維持熱分佈 */
					if (rand() < dt * 0.55) {
						vx[i] = gauss() * sig;
						vy[i] = gauss() * sig;
					}

					/* 到達液面 */
					if (py[i] <= b.surf) {
						spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
						if (vy[i] < 0 && spd >= V_ESC) {
							/* 高速分子逃逸：轉為蒸氣並帶來微小冷卻 */
							phase[i] = 1;
							py[i] = b.surf - 0.015;
							vy[i] = Math.min(-0.22, vy[i] * 0.65);
							escAccum += 1;
							coolDT = clamp(coolDT - 0.055 * (1 - 0.45 * state.humidity / 100), MAX_COOL, 0);
							vaporCount++;
						} else {
							py[i] = b.surf + 0.01;
							vy[i] = Math.abs(vy[i]);
						}
					}
				} else {
					/* 蒸氣區：受風速向右吹拂與微弱重力回落 */
					vx[i] += windPush * dt * 2.2;
					vy[i] += (0.14 + 0.22 * state.humidity / 100) * dt;
					px[i] += vx[i] * speedScale * dt;
					py[i] += vy[i] * speedScale * dt;

					/* 離開上方或左右邊界 */
					if (px[i] > 1.02 || px[i] < -0.02 || py[i] < -0.02) {
						if (vaporCount > maxVapor && rand() < 0.72) {
							respawnLiquid(i);
							vaporCount--;
						} else if (state.humidity > 5 && rand() < state.humidity / 100) {
							/* 環境濕度補充蒸氣分子 */
							px[i] = px[i] > 1.02 ? 0.02 : (px[i] < -0.02 ? 0.98 : b.left + rand() * (b.right - b.left));
							py[i] = 0.06 + rand() * (b.surf - 0.14);
							vx[i] = gauss() * sig * 0.7 + state.wind * 0.04;
							vy[i] = Math.abs(gauss() * sig * 0.5) + 0.1;
						} else {
							respawnLiquid(i);
							vaporCount--;
						}
						continue;
					}

					/* 撞回液面 */
					targetY = b.surf;
					if (py[i] >= targetY) {
						if (px[i] >= b.left && px[i] <= b.right) {
							/* 回落凝結的概率隨濕度上升 */
							if (rand() < 0.25 + 0.65 * (state.humidity / 100)) {
								respawnLiquid(i);
								condAccum += 1;
								vaporCount--;
							} else {
								py[i] = targetY - 0.01;
								vy[i] = -Math.abs(vy[i]) * 0.6;
							}
						} else {
							/* 落在液體開口外側，直接重置 */
							respawnLiquid(i);
							vaporCount--;
						}
					}
				}
			}

			/* 保持熱平衡緩慢回暖（環境對液體的熱傳入），避免無止境降到 0°C */
			coolDT += (-coolDT) * Math.min(1, dt * 0.08);
			if (coolDT > -0.005) coolDT = 0;

			/* 若液體分子數不足，補回蒸氣中 */
			if (activeLiq > 0 && vaporCount < Math.round((state.humidity / 100) * 14)) {
				if (rand() < dt * 4) respawnVapor(Math.floor(rand() * MAX_P));
			}

			/* 更新逃逸/凝結率滑動估計 */
			winDt += dt;
			if (winDt >= 0.4) {
				var rEsc = escAccum / winDt;
				var rCond = condAccum / winDt;
				measEscRate = measEscRate * 0.62 + rEsc * 0.38;
				measCondRate = measCondRate * 0.62 + rCond * 0.38;
				escAccum = 0;
				condAccum = 0;
				winDt = 0;
			}
		}

		/* ------------------------------------------------------------ 幾何 */

		function layout(W, H) {
			var mx = Math.max(12, W * 0.055);
			geo.x0 = mx;
			geo.y0 = 10;
			geo.w = Math.max(60, W - mx * 2);
			geo.h = Math.max(90, H * 0.56);
			var b = dishBoundsNorm();
			geo.surfY = geo.y0 + b.surf * geo.h;
			geo.dishL = geo.x0 + b.left * geo.w;
			geo.dishR = geo.x0 + b.right * geo.w;
			geo.dishBot = geo.y0 + 0.965 * geo.h;

			geo.hx = geo.x0 + 26;
			geo.hy = geo.y0 + geo.h + 26;
			geo.hw = Math.max(60, geo.w - 34);
			geo.hh = Math.max(52, H - geo.hy - 22);
		}

		/* ------------------------------------------------------------ 繪製 */

		function drawChamber(g) {
			var x0 = geo.x0, y0 = geo.y0, w = geo.w, h = geo.h;
			var i, spd, pxScreen, pyScreen;

			/* 觀察框與液體底色 */
			D.frame(g, x0, y0, w, h, { color: C.line, width: 1 });

			g.save();
			g.fillStyle = 'rgba(56, 130, 190, 0.10)';
			g.fillRect(geo.dishL, geo.surfY, geo.dishR - geo.dishL, geo.dishBot - geo.surfY);
			g.restore();

			/* 氣流箭頭（有風時顯示） */
			if (state.wind > 0.2) {
				var nArrows = Math.min(4, Math.max(1, Math.ceil(state.wind / 2.8)));
				var aLen = 22 + state.wind * 3.8;
				var drift = ctx.reduced ? 0 : (simT * (18 + state.wind * 8)) % (w * 0.45);
				for (i = 0; i < nArrows; i++) {
					var ay = y0 + 18 + i * ((geo.surfY - y0 - 28) / Math.max(1, nArrows));
					var ax = x0 + 14 + ((i * 57 + drift) % Math.max(30, w - aLen - 28));
					D.arrow(g, ax, ay, Math.min(x0 + w - 10, ax + aLen), ay, {
						color: C.inkFaint, width: 1, head: 5
					});
				}
				D.label(g, '氣流 ' + num(state.wind, 1) + ' m/s', x0 + w - 8, y0 + 12, {
					size: 10, mono: true, color: C.inkDim, align: 'right'
				});
			}

			/* 容器開口與液面線 */
			D.line(g, geo.dishL, geo.surfY - 8, geo.dishL, geo.dishBot, { color: C.lineStrong, width: 1.5 });
			D.line(g, geo.dishR, geo.surfY - 8, geo.dishR, geo.dishBot, { color: C.lineStrong, width: 1.5 });
			D.line(g, geo.dishL, geo.dishBot, geo.dishR, geo.dishBot, { color: C.lineStrong, width: 1.5 });
			D.dashed(g, geo.dishL, geo.surfY, geo.dishR, geo.surfY, { color: '#2b6cb0', width: 1.2, dash: [5, 4] });

			D.label(g, '蒸氣區（RH ' + Math.round(state.humidity) + '%）', x0 + 8, y0 + 12, {
				size: 10, mono: true, color: C.inkFaint
			});
			D.label(g, '液體 ' + num(effTempC(), 1) + ' °C', geo.dishL + 6, geo.dishBot - 10, {
				size: 10, mono: true, color: C.inkDim
			});

			/* 粒子繪製 */
			var rad;
			for (i = 0; i < MAX_P; i++) {
				spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
				pxScreen = x0 + px[i] * w;
				pyScreen = y0 + py[i] * h;
				rad = phase[i] === 1 ? 2.6 : 2.9;
				g.beginPath();
				g.arc(pxScreen, pyScreen, rad, 0, Math.PI * 2);
				g.fillStyle = speedColor(spd);
				g.fill();
			}
		}

		function drawHistogram(g) {
			var hx = geo.hx, hy = geo.hy, hw = geo.hw, hh = geo.hh;
			var TK = effTempK();
			var sig = sigmaFor(TK);
			var i, spd, bi, maxBin = 0, bw, bh, vxNorm, theo, scaleY;

			/* 重置並統計目前液體分子的速率直方 */
			for (i = 0; i < N_BINS; i++) bins[i] = 0;
			var count = 0;
			for (i = 0; i < MAX_P; i++) {
				if (phase[i] !== 0) continue;
				spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
				bi = Math.floor((spd / V_MAX_HIST) * N_BINS);
				if (bi >= 0 && bi < N_BINS) {
					bins[bi] += 1;
					count++;
				}
			}
			var binW = V_MAX_HIST / N_BINS;
			var peakTheo = (1 / (sig * Math.sqrt(Math.E))); /* Rayleigh 最大值 */
			scaleY = Math.max(peakTheo * 1.18, 0.25);

			for (i = 0; i < N_BINS; i++) {
				if (count > 0) bins[i] = (bins[i] / count) / binW;
				if (bins[i] > maxBin) maxBin = bins[i];
			}
			if (maxBin > scaleY) scaleY = maxBin * 1.08;

			/* 軸與標題 */
			D.label(g, '液體分子速率分佈（相對速率 v）', hx, hy - 11, {
				size: 10.5, mono: true, color: C.inkDim
			});
			D.line(g, hx, hy, hx, hy + hh, { color: C.lineStrong, width: 1 });
			D.line(g, hx, hy + hh, hx + hw, hy + hh, { color: C.lineStrong, width: 1 });

			/* 直方圖長條：v >= v_esc 高亮為強調色 */
			bw = hw / N_BINS;
			for (i = 0; i < N_BINS; i++) {
				vxNorm = (i + 0.5) * binW;
				bh = Math.min(hh - 2, (bins[i] / scaleY) * (hh - 4));
				g.fillStyle = vxNorm >= V_ESC ? C.accent : 'rgba(90, 108, 128, 0.35)';
				g.fillRect(hx + i * bw + 1, hy + hh - bh, Math.max(1, bw - 2), bh);
			}

			/* 理論曲線（平滑 Rayleigh 曲線） */
			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.4;
			g.setLineDash(NO_DASH);
			g.beginPath();
			var steps = 64;
			for (i = 0; i <= steps; i++) {
				vxNorm = (i / steps) * V_MAX_HIST;
				theo = (vxNorm / (sig * sig)) * Math.exp(-(vxNorm * vxNorm) / (2 * sig * sig));
				var sx = hx + (i / steps) * hw;
				var sy = hy + hh - Math.min(hh - 2, (theo / scaleY) * (hh - 4));
				if (i === 0) g.moveTo(sx, sy);
				else g.lineTo(sx, sy);
			}
			g.stroke();
			g.restore();

			/* 逃逸門檻垂直虛線 v_esc */
			var escX = hx + (V_ESC / V_MAX_HIST) * hw;
			D.dashed(g, escX, hy - 2, escX, hy + hh, { color: C.accent, width: 1.4, dash: [4, 3] });
			D.label(g, 'v_esc（高速尾部可逃逸）', escX + 5, hy + 8, {
				size: 9.5, mono: true, color: C.accent, bg: C.paper0
			});

			/* 刻度 */
			for (i = 0; i <= 3; i++) {
				var tx = hx + (i / V_MAX_HIST) * hw;
				D.line(g, tx, hy + hh, tx, hy + hh + 3, { color: C.lineStrong, width: 1 });
				D.label(g, String(i), tx, hy + hh + 12, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			D.label(g, '相對頻數', hx - 6, hy + hh * 0.5, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'right'
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w, H = view.h;
			if (W < 80 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			drawChamber(g);
			drawHistogram(g);
		}

		/* ------------------------------------------------------------ 讀數 */

		function syncReadouts(forceTex) {
			var TK = effTempK();
			var ekJ = meanEk(TK);
			var rates = theoreticalRates();
			var shownEsc = ctx.reduced || simT < 0.8 ? rates.esc : (rates.esc * 0.7 + measEscRate * 0.3);
			var shownCond = ctx.reduced || simT < 0.8 ? rates.cond : (rates.cond * 0.7 + measCondRate * 0.3);
			var shownNet = Math.max(0, shownEsc - shownCond);

			fT.out.textContent = Math.round(state.tempC) + ' °C';
			fA.out.textContent = num(state.area, 1) + '×';
			fW.out.textContent = num(state.wind, 1) + ' m/s';
			fH.out.textContent = Math.round(state.humidity) + '%';

			outEk.textContent = num(ekJ * 1e21, 2) + '×10⁻²¹ J';
			outDT.textContent = (coolDT < -0.05 ? num(coolDT, 1) : '0.0') + ' °C';
			outEsc.textContent = num(shownEsc, 1) + ' 顆/s';
			outNet.textContent = num(shownNet, 1) + ' 顆/s';

			if (forceTex || simT - lastTexAt >= 0.12) {
				lastTexAt = simT;
				liveTex(
					tex1,
					'\\overline{E_k} = \\tfrac{3}{2}k_BT = \\tfrac{3}{2}k_B(' + num(TK, 1) + ') = ' + num(ekJ * 1e21, 2) + '\\times 10^{-21}\\ \\mathrm{J}',
					false
				);
				sub1.textContent = '液溫 T_eff = ' + num(effTempC(), 1) + ' °C（' + num(TK, 1) + ' K） · 高速尾部比例 ≈ ' + num(rates.fTail * 100, 1) + '%';
				liveTex(
					tex2,
					'R_{\\text{net}} = R_{\\text{esc}} - R_{\\text{cond}} = ' + num(shownEsc, 1) + ' - ' + num(shownCond, 1) + ' = ' + num(shownNet, 1) + '\\ \\mathrm{s^{-1}}',
					false
				);
				sub2.textContent = '面積 ' + num(state.area, 1) + '× · 風速 ' + num(state.wind, 1) + ' m/s · 濕度 ' + Math.round(state.humidity) + '%';
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onTemp() {
			state.tempC = clamp(parseFloat(fT.input.value), T_C_MIN, T_C_MAX);
			coolDT = 0;
			syncReadouts(true);
			draw();
		}
		function onArea() {
			state.area = clamp(parseFloat(fA.input.value), A_MIN, A_MAX);
			syncReadouts(true);
			draw();
		}
		function onWind() {
			state.wind = clamp(parseFloat(fW.input.value), WIND_MIN, WIND_MAX);
			syncReadouts(true);
			draw();
		}
		function onHum() {
			state.humidity = clamp(parseFloat(fH.input.value), HUM_MIN, HUM_MAX);
			syncReadouts(true);
			draw();
		}
		function onReset() {
			state.tempC = 35;
			state.area = 1.0;
			state.wind = 2.0;
			state.humidity = 30;
			coolDT = 0;
			escAccum = 0;
			condAccum = 0;
			winDt = 0;
			measEscRate = 0;
			measCondRate = 0;
			fT.input.value = String(state.tempC);
			fA.input.value = String(state.area);
			fW.input.value = String(state.wind);
			fH.input.value = String(state.humidity);
			initParticles();
			syncReadouts(true);
			draw();
		}

		fT.input.addEventListener('input', onTemp);
		fA.input.addEventListener('input', onArea);
		fW.input.addEventListener('input', onWind);
		fH.input.addEventListener('input', onHum);
		btnReset.addEventListener('click', onReset);

		var offResize = ctx.onResize(draw);

		/* 自檢：T 由 300 K 升至 600 K 時平均動能必須正好加倍 */
		(function selfCheck() {
			var e300 = meanEk(300);
			var e600 = meanEk(600);
			var ratio = e600 / e300;
			var worst = Math.abs(ratio - 2);
			mount.setAttribute('data-ev-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initParticles();
		syncReadouts(true);
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				simT += dt;
				stepPhysics(dt);
				syncReadouts(false);
				draw();
			});
		}

		return {
			destroy: function () {
				fT.input.removeEventListener('input', onTemp);
				fA.input.removeEventListener('input', onArea);
				fW.input.removeEventListener('input', onWind);
				fH.input.removeEventListener('input', onHum);
				btnReset.removeEventListener('click', onReset);
				offResize();
			}
		};
	});
})();
