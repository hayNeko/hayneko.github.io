/**
 * ch5-nuclide-chart.js — 04 核素圖與衰變方程
 *
 * 互動 N–Z 圖（N 橫軸、Z 縱軸）：
 *   - 標出 N = Z 虛線與 β 穩定帶
 *   - 同位素（Z 相同、N 不同）以水平列高亮
 *   - α 衰變往左下 (ΔN=−2, ΔZ=−2)；β⁻ 往左上 (ΔN=−1, ΔZ=+1)；
 *     β⁺ (延伸) 往右下 (ΔN=+1, ΔZ=−1)；γ 留在原地去激發
 *   - 支援一鍵播放 U-238 → Pb-206 完整 14 步衰變系列 (8α + 6β⁻)
 */
(function () {
	'use strict';

	window.DSELab.define('nuclide-chart', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var SYM = [
			'n', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne',
			'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar', 'K', 'Ca',
			'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn',
			'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr', 'Rb', 'Sr', 'Y', 'Zr',
			'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn',
			'Sb', 'Te', 'I', 'Xe', 'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd',
			'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb',
			'Lu', 'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg',
			'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn', 'Fr', 'Ra', 'Ac', 'Th',
			'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm'
		];

		var PRESETS = [
			{ id: 'U-238',  z: 92, n: 146 },
			{ id: 'Ra-226', z: 88, n: 138 },
			{ id: 'Po-210', z: 84, n: 126 },
			{ id: 'I-131',  z: 53, n: 78 },
			{ id: 'Co-60',  z: 27, n: 33 },
			{ id: 'Na-22',  z: 11, n: 11 },
			{ id: 'F-18',   z: 9,  n: 9 },
			{ id: 'C-14',   z: 6,  n: 8 }
		];

		/* U-238 → Pb-206 標準 14 步衰變鏈 (8α + 6β⁻) */
		var U238_SERIES = [
			'alpha', 'betam', 'betam', 'alpha', 'alpha', 'alpha', 'alpha',
			'alpha', 'betam', 'betam', 'alpha', 'betam', 'betam', 'alpha'
		];

		/* 預計算 β 穩定帶 (液滴模型近似，用於背景視覺帶) */
		var BAND_N = [];
		var BAND_Z = [];
		(function buildStabilityBand() {
			for (var a = 1; a <= 210; a++) {
				var zStable = Math.round(a / (2 + 0.0157 * Math.pow(a, 2 / 3)));
				if (zStable < 1 || zStable > 83) continue;
				for (var dz = -1; dz <= 1; dz++) {
					var zz = zStable + dz;
					var nn = a - zz;
					if (zz >= 1 && zz <= 83 && nn >= 0 && nn <= 128) {
						if (dz === 0 || (a > 16 && a < 180 && (a + zz) % 2 === 0)) {
							BAND_Z.push(zz);
							BAND_N.push(nn);
						}
					}
				}
			}
		})();

		var DECAY_DELTA = {
			alpha: { dn: -2, dz: -2, label: 'α' },
			betam: { dn: -1, dz: 1,  label: 'β⁻' },
			betap: { dn: 1,  dz: -1, label: 'β⁺' },
			gamma: { dn: 0,  dz: 0,  label: 'γ' }
		};

		var state = {
			zoom: 'full',            /* 'full' | 'focus' */
			z: 92,
			n: 146,
			steps: [],               /* { z0, n0, z1, n1, type } */
			seriesIdx: -1,           /* -1 = 非自動播放 */
			seriesTimer: 0,
			pulse: 1
		};
		var view = null;
		var NO_DASH = [];

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function symOf(z) {
			return (z >= 0 && z < SYM.length) ? SYM[z] : '?';
		}
		function nameOf(z, n) {
			return symOf(z) + '-' + (z + n);
		}
		function liveTex(node, src) {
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

		function getRange() {
			if (state.zoom === 'focus') {
				/* 顯示 U-238 鏈時鎖定在 120–150 / 79–95，否則以當前核素為中心 */
				if (state.seriesIdx >= 0 || (state.z >= 80 && state.n >= 122)) {
					return { nMin: 120, nMax: 150, zMin: 79, zMax: 95 };
				}
				var nMin = clamp(state.n - 12, 0, 124);
				var zMin = clamp(state.z - 8, 0, 80);
				return { nMin: nMin, nMax: nMin + 24, zMin: zMin, zMax: zMin + 16 };
			}
			return { nMin: 0, nMax: 152, zMin: 0, zMax: 96 };
		}

		function applyDecay(type, keepSeries) {
			var d = DECAY_DELTA[type];
			if (!d) return false;
			var nz = state.z + d.dz;
			var nn = state.n + d.dn;
			if (nz < 0 || nz >= SYM.length || nn < 0 || nn > 156) return false;
			if (!keepSeries) stopSeries();
			state.steps.push({ z0: state.z, n0: state.n, z1: nz, n1: nn, type: type });
			if (state.steps.length > 40) state.steps.shift();
			state.z = nz;
			state.n = nn;
			state.pulse = 0;
			updateUI();
			draw();
			return true;
		}

		function selectPreset(p) {
			stopSeries();
			state.z = p.z;
			state.n = p.n;
			state.steps.length = 0;
			state.pulse = 1;
			updateUI();
			draw();
		}

		function undoStep() {
			stopSeries();
			if (!state.steps.length) return;
			var last = state.steps.pop();
			state.z = last.z0;
			state.n = last.n0;
			state.pulse = 1;
			updateUI();
			draw();
		}

		function startSeries() {
			state.z = 92;
			state.n = 146;
			state.steps.length = 0;
			state.zoom = 'focus';
			state.seriesIdx = 0;
			state.seriesTimer = 0.25;
			syncZoomBtns();
			seriesBtn.textContent = '停止系列';
			seriesBtn.classList.add('is-on');
			seriesBtn.setAttribute('aria-pressed', 'true');
			if (ctx.reduced) {
				/* 減少動態模式：直接展開完整 14 步 */
				for (var i = 0; i < U238_SERIES.length; i++) {
					applyDecay(U238_SERIES[i], true);
				}
				stopSeries();
				seriesStatus.textContent = 'U-238 → Pb-206 完成（8α + 6β⁻）';
			}
			updateUI();
			draw();
		}

		function stopSeries() {
			state.seriesIdx = -1;
			seriesBtn.textContent = '播放 U-238 系列';
			seriesBtn.classList.remove('is-on');
			seriesBtn.setAttribute('aria-pressed', 'false');
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', 'N–Z 核素圖，顯示 N = Z 線、β 穩定帶、同位素列與 α / β⁻ / β⁺ / γ 衰變路徑');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '點選預置核素或點擊圖上核素後觸發衰變'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		var gView = fieldGroup('視圖與衰變系列');
		var viewSeg = mk('div', 'dl-seg ra-seg-compact');
		var btnFull = mk('button', 'dl-btn is-on', '全圖');
		var btnFocus = mk('button', 'dl-btn', '放大區域');
		btnFull.type = 'button';
		btnFocus.type = 'button';
		btnFull.setAttribute('aria-pressed', 'true');
		btnFocus.setAttribute('aria-pressed', 'false');
		viewSeg.appendChild(btnFull);
		viewSeg.appendChild(btnFocus);
		gView.appendChild(viewSeg);

		var seriesBtn = mk('button', 'dl-btn ra-btn-accent', '播放 U-238 系列');
		seriesBtn.type = 'button';
		seriesBtn.setAttribute('aria-pressed', 'false');
		gView.appendChild(seriesBtn);

		var seriesStatus = mk('div', 'ra-series-bar', '準備就緒 · 點選核素或啟動系列');
		gView.appendChild(seriesStatus);

		var gPre = fieldGroup('預置核素');
		var preGrid = mk('div', 'ra-preset-grid');
		for (var pi = 0; pi < PRESETS.length; pi++) {
			(function (preset) {
				var b = mk('button', 'dl-btn', preset.id);
				b.type = 'button';
				b.addEventListener('click', function () { selectPreset(preset); });
				preGrid.appendChild(b);
			})(PRESETS[pi]);
		}
		gPre.appendChild(preGrid);

		var gDec = fieldGroup('觸發衰變');
		var decGrid = mk('div', 'ra-decay-grid');
		var btnAlpha = mk('button', 'dl-btn', 'α (−4, −2)');
		var btnBetaM = mk('button', 'dl-btn', 'β⁻ (0, +1)');
		var btnBetaP = mk('button', 'dl-btn', 'β⁺ 延伸 (0, −1)');
		var btnGamma = mk('button', 'dl-btn', 'γ (0, 0)');
		btnAlpha.type = 'button';
		btnBetaM.type = 'button';
		btnBetaP.type = 'button';
		btnGamma.type = 'button';
		decGrid.appendChild(btnAlpha);
		decGrid.appendChild(btnBetaM);
		decGrid.appendChild(btnBetaP);
		decGrid.appendChild(btnGamma);
		gDec.appendChild(decGrid);

		var utilRow = mk('div', 'ra-btn-row');
		var undoBtn = mk('button', 'dl-btn', '撤銷一步');
		var resetBtn = mk('button', 'dl-btn', '重設 U-238');
		undoBtn.type = 'button';
		resetBtn.type = 'button';
		utilRow.appendChild(undoBtn);
		utilRow.appendChild(resetBtn);
		gDec.appendChild(utilRow);

		/* 讀數 */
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
		var outNuc = readout('目前核素', false);
		var outAZN = readout('A / Z / N', false);
		var outSteps = readout('步驟數', true);
		var outType = readout('衰變類型', true);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var r1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '');
		r1.appendChild(tex1);
		r1.appendChild(sub1);
		liveWrap.appendChild(r1);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '本圖橫軸為中子數 N、縱軸為質子數 Z：α 衰變往左下移、β⁻ 往左上移，同位素（Z 相同）落在同一水平列；淡色帶為近似 β 穩定帶。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncZoomBtns() {
			var isFull = state.zoom === 'full';
			btnFull.classList.toggle('is-on', isFull);
			btnFocus.classList.toggle('is-on', !isFull);
			btnFull.setAttribute('aria-pressed', isFull ? 'true' : 'false');
			btnFocus.setAttribute('aria-pressed', !isFull ? 'true' : 'false');
		}

		function countByType() {
			var a = 0, bm = 0, bp = 0, gm = 0;
			for (var i = 0; i < state.steps.length; i++) {
				var tp = state.steps[i].type;
				if (tp === 'alpha') a++;
				else if (tp === 'betam') bm++;
				else if (tp === 'betap') bp++;
				else gm++;
			}
			return { a: a, bm: bm, bp: bp, gm: gm };
		}

		function equationForStep(st) {
			var A0 = st.z0 + st.n0;
			var A1 = st.z1 + st.n1;
			var X = '\\mathrm{' + symOf(st.z0) + '}';
			var Y = '\\mathrm{' + symOf(st.z1) + '}';
			if (st.type === 'alpha') {
				return {
					tex: '{}^{' + A0 + '}_{' + st.z0 + '}' + X + ' \\to {}^{' + A1 + '}_{' + st.z1 + '}' + Y + ' + {}^{4}_{2}\\alpha',
					check: 'A: ' + A0 + ' = ' + A1 + ' + 4 ✓ · Z: ' + st.z0 + ' = ' + st.z1 + ' + 2 ✓'
				};
			}
			if (st.type === 'betam') {
				return {
					tex: '{}^{' + A0 + '}_{' + st.z0 + '}' + X + ' \\to {}^{' + A1 + '}_{' + st.z1 + '}' + Y + ' + {}^{0}_{-1}\\mathrm{e} + \\bar{\\nu}',
					check: 'A: ' + A0 + ' = ' + A1 + ' + 0 ✓ · Z: ' + st.z0 + ' = ' + st.z1 + ' + (−1) ✓'
				};
			}
			if (st.type === 'betap') {
				return {
					tex: '{}^{' + A0 + '}_{' + st.z0 + '}' + X + ' \\to {}^{' + A1 + '}_{' + st.z1 + '}' + Y + ' + {}^{0}_{+1}\\mathrm{e} + \\nu',
					check: 'A: ' + A0 + ' = ' + A1 + ' + 0 ✓ · Z: ' + st.z0 + ' = ' + st.z1 + ' + 1 ✓'
				};
			}
			return {
				tex: '{}^{' + A0 + '}_{' + st.z0 + '}' + X + '^{*} \\to {}^{' + A1 + '}_{' + st.z1 + '}' + Y + ' + {}^{0}_{0}\\gamma',
				check: 'A: ' + A0 + ' = ' + A1 + ' + 0 ✓ · Z: ' + st.z0 + ' = ' + st.z1 + ' + 0 ✓'
			};
		}

		function updateUI() {
			var A = state.z + state.n;
			outNuc.textContent = nameOf(state.z, state.n);
			outAZN.textContent = A + ' / ' + state.z + ' / ' + state.n;
			outSteps.textContent = String(state.steps.length);

			var cnt = countByType();
			if (state.steps.length > 0) {
				var last = state.steps[state.steps.length - 1];
				outType.textContent = DECAY_DELTA[last.type].label;
				var eq = equationForStep(last);
				liveTex(tex1, eq.tex);
				sub1.textContent = eq.check;
				seriesStatus.textContent = '累計：' + cnt.a + 'α · ' + cnt.bm + 'β⁻ · ' + cnt.bp + 'β⁺ · ' + cnt.gm + 'γ';
			} else {
				outType.textContent = '起點';
				liveTex(tex1, '{}^{' + A + '}_{' + state.z + '}\\mathrm{' + symOf(state.z) + '}');
				sub1.textContent = '點選下方衰變按鈕或啟動 U-238 14 步衰變系列';
				seriesStatus.textContent = '準備就緒 · 尚未衰變';
			}
		}

		/* ------------------------------------------------------------- 繪製 */

		var plotGeo = { px: 42, py: 18, pw: 200, ph: 160, r: null };

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);

			var rg = getRange();
			var px = 42;
			var py = 18;
			var pw = Math.max(80, W - px - 14);
			var ph = Math.max(70, H - py - 42);
			plotGeo.px = px; plotGeo.py = py; plotGeo.pw = pw; plotGeo.ph = ph; plotGeo.r = rg;

			function mapX(n) { return px + ((n - rg.nMin) / (rg.nMax - rg.nMin)) * pw; }
			function mapY(z) { return py + ph - ((z - rg.zMin) / (rg.zMax - rg.zMin)) * ph; }

			/* 框與底網格 */
			g.save();
			g.fillStyle = C.paper0;
			g.fillRect(px, py, pw, ph);
			g.beginPath();
			g.rect(px, py, pw, ph);
			g.clip();

			var stepN = state.zoom === 'full' ? 20 : 5;
			var stepZ = state.zoom === 'full' ? 20 : 5;
			for (var gn = Math.ceil(rg.nMin / stepN) * stepN; gn <= rg.nMax; gn += stepN) {
				D.line(g, mapX(gn), py, mapX(gn), py + ph, { color: C.line, width: 0.7 });
			}
			for (var gz = Math.ceil(rg.zMin / stepZ) * stepZ; gz <= rg.zMax; gz += stepZ) {
				D.line(g, mapX(rg.nMin), mapY(gz), mapX(rg.nMax), mapY(gz), { color: C.line, width: 0.7 });
			}

			/* 同位素水平高亮列 (Z 相同, N 不同) */
			var isoY = mapY(state.z);
			var bandH = Math.max(6, (ph / (rg.zMax - rg.zMin)) * 0.9);
			g.fillStyle = C.accentSoft;
			g.fillRect(px, isoY - bandH * 0.5, pw, bandH);
			D.dashed(g, px, isoY, px + pw, isoY, { color: C.accent, dash: [3, 3], width: 0.9 });

			/* N = Z 虛線 */
			D.dashed(g, mapX(0), mapY(0), mapX(100), mapY(100), { color: C.inkDim, dash: [5, 4], width: 1.1 });
			if (rg.zMin < 55 && rg.nMax > 55) {
				D.label(g, 'N = Z', mapX(42), mapY(46), { size: 10, mono: true, color: C.inkDim, bg: C.paper0 });
			}

			/* β 穩定帶 */
			var cellW = Math.max(2.6, (pw / (rg.nMax - rg.nMin)) * 0.85);
			var cellH = Math.max(2.6, (ph / (rg.zMax - rg.zMin)) * 0.85);
			g.fillStyle = 'rgba(71, 85, 105, 0.28)';
			for (var bi = 0; bi < BAND_N.length; bi++) {
				var bn = BAND_N[bi];
				var bz = BAND_Z[bi];
				if (bn < rg.nMin - 1 || bn > rg.nMax + 1 || bz < rg.zMin - 1 || bz > rg.zMax + 1) continue;
				g.fillRect(mapX(bn) - cellW * 0.5, mapY(bz) - cellH * 0.5, cellW, cellH);
			}

			/* 預置核素小點 */
			for (var pi = 0; pi < PRESETS.length; pi++) {
				var pr = PRESETS[pi];
				if (pr.n < rg.nMin || pr.n > rg.nMax || pr.z < rg.zMin || pr.z > rg.zMax) continue;
				D.dot(g, mapX(pr.n), mapY(pr.z), state.zoom === 'focus' ? 4.5 : 3.2, {
					color: C.ink, fill: C.paper0, stroke: C.ink, width: 1.2
				});
				if (state.zoom === 'focus') {
					D.label(g, pr.id, mapX(pr.n) + 7, mapY(pr.z) + 1, { size: 9.5, mono: true, color: C.inkDim });
				}
			}

			/* 衰變路徑箭頭 */
			for (var si = 0; si < state.steps.length; si++) {
				var st = state.steps[si];
				var x0 = mapX(st.n0);
				var y0 = mapY(st.z0);
				var x1 = mapX(st.n1);
				var y1 = mapY(st.z1);
				var isLast = si === state.steps.length - 1;
				var col = st.type === 'alpha' ? C.accent : st.type === 'betam' ? '#2b6cb0' : st.type === 'betap' ? '#0f766e' : '#6b7280';
				if (st.type === 'gamma') {
					D.arc(g, x0, y0, 9, 0, Math.PI * 1.75, { color: col, width: 1.6 });
				} else {
					var tx = isLast ? x0 + (x1 - x0) * state.pulse : x1;
					var ty = isLast ? y0 + (y1 - y0) * state.pulse : y1;
					D.arrow(g, x0, y0, tx, ty, { color: col, width: isLast ? 2.1 : 1.5, head: isLast ? 7 : 5 });
					if (state.zoom === 'focus' || state.steps.length <= 6) {
						D.label(g, DECAY_DELTA[st.type].label, (x0 + x1) * 0.5, (y0 + y1) * 0.5 - 6, {
							size: 9, mono: true, color: col, align: 'center', bg: C.paper0, pad: 1
						});
					}
				}
				D.dot(g, x0, y0, 2.6, { color: col, fill: col, stroke: false });
			}

			/* 目前核素標記 */
			var curX = mapX(state.n);
			var curY = mapY(state.z);
			D.dot(g, curX, curY, 6, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1.5 });
			var lblAlign = curX > px + pw * 0.72 ? 'right' : 'left';
			var lblOx = lblAlign === 'right' ? -9 : 9;
			D.label(g, nameOf(state.z, state.n), curX + lblOx, curY - 10, {
				size: 10.5, mono: true, color: C.accent, align: lblAlign, bg: C.paper0
			});

			/* 同位素標籤 */
			D.label(g, '同位素 Z=' + state.z, px + 6, clamp(isoY - 11, py + 12, py + ph - 12), {
				size: 9.5, mono: true, color: C.accent, bg: C.paper0
			});

			g.restore();
			D.frame(g, px, py, pw, ph, { color: C.lineStrong, width: 1 });

			/* 座標軸刻度與名稱 */
			for (var tn = Math.ceil(rg.nMin / stepN) * stepN; tn <= rg.nMax; tn += stepN) {
				D.label(g, String(tn), mapX(tn), py + ph + 11, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			for (var tz = Math.ceil(rg.zMin / stepZ) * stepZ; tz <= rg.zMax; tz += stepZ) {
				D.label(g, String(tz), px - 6, mapY(tz), {
					size: 9.5, mono: true, color: C.inkFaint, align: 'right'
				});
			}
			D.label(g, '中子數 N', px + pw * 0.5, py + ph + 24, {
				size: 10, mono: true, color: C.inkDim, align: 'center'
			});
			D.label(g, '質子數 Z', Math.max(8, px - 2), py - 11, {
				size: 9.5, mono: true, color: C.inkDim, align: 'left'
			});

			void NO_DASH;
		}

		/* ------------------------------------------------------------ 點擊選核素 */

		function onCanvasClick(e) {
			if (!plotGeo.r || !view) return;
			var rect = canvas.getBoundingClientRect();
			var x = (e.clientX - rect.left) * (view.w / Math.max(1, rect.width));
			var y = (e.clientY - rect.top) * (view.h / Math.max(1, rect.height));
			if (x < plotGeo.px || x > plotGeo.px + plotGeo.pw || y < plotGeo.py || y > plotGeo.py + plotGeo.ph) return;
			var rg = plotGeo.r;
			var nClick = Math.round(rg.nMin + ((x - plotGeo.px) / plotGeo.pw) * (rg.nMax - rg.nMin));
			var zClick = Math.round(rg.zMax - ((y - plotGeo.py) / plotGeo.ph) * (rg.zMax - rg.zMin));
			/* 優先吸附到附近預置核素 */
			var best = null;
			var bestD = 5;
			for (var i = 0; i < PRESETS.length; i++) {
				var d = Math.hypot(PRESETS[i].n - nClick, PRESETS[i].z - zClick);
				if (d < bestD) { bestD = d; best = PRESETS[i]; }
			}
			if (best) selectPreset(best);
			else {
				stopSeries();
				state.n = clamp(nClick, 0, 152);
				state.z = clamp(zClick, 0, 96);
				state.steps.length = 0;
				state.pulse = 1;
				updateUI();
				draw();
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onFull() { state.zoom = 'full'; syncZoomBtns(); draw(); }
		function onFocus() { state.zoom = 'focus'; syncZoomBtns(); draw(); }
		function onSeries() {
			if (state.seriesIdx >= 0) stopSeries();
			else startSeries();
		}
		function onAlpha() { applyDecay('alpha', false); }
		function onBetaM() { applyDecay('betam', false); }
		function onBetaP() { applyDecay('betap', false); }
		function onGamma() { applyDecay('gamma', false); }
		function onUndo() { undoStep(); }
		function onReset() { selectPreset(PRESETS[0]); }

		btnFull.addEventListener('click', onFull);
		btnFocus.addEventListener('click', onFocus);
		seriesBtn.addEventListener('click', onSeries);
		btnAlpha.addEventListener('click', onAlpha);
		btnBetaM.addEventListener('click', onBetaM);
		btnBetaP.addEventListener('click', onBetaP);
		btnGamma.addEventListener('click', onGamma);
		undoBtn.addEventListener('click', onUndo);
		resetBtn.addEventListener('click', onReset);
		canvas.addEventListener('click', onCanvasClick);

		var offResize = ctx.onResize(draw);

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var z = 92, n = 146, aCnt = 0, bCnt = 0;
			var ok = true;
			for (var i = 0; i < U238_SERIES.length; i++) {
				var t = U238_SERIES[i];
				var d = DECAY_DELTA[t];
				var a0 = z + n;
				z += d.dz;
				n += d.dn;
				var a1 = z + n;
				if (t === 'alpha') {
					aCnt++;
					if (a0 !== a1 + 4) ok = false;
				} else if (t === 'betam') {
					bCnt++;
					if (a0 !== a1) ok = false;
				}
			}
			if (aCnt !== 8 || bCnt !== 6 || z !== 82 || (z + n) !== 206 || n !== 124) ok = false;
			mount.setAttribute('data-nc-check', ok ? 'ok' : 'fail Z=' + z + ' A=' + (z + n));
		})();

		syncZoomBtns();
		updateUI();
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				var dirty = false;
				if (state.pulse < 1) {
					state.pulse = Math.min(1, state.pulse + dt * 3.4);
					dirty = true;
				}
				if (state.seriesIdx >= 0) {
					state.seriesTimer -= dt;
					if (state.seriesTimer <= 0) {
						if (state.seriesIdx < U238_SERIES.length) {
							applyDecay(U238_SERIES[state.seriesIdx], true);
							state.seriesIdx++;
							state.seriesTimer = 0.62;
						} else {
							stopSeries();
							seriesStatus.textContent = 'U-238 → Pb-206 完成（8α + 6β⁻）';
						}
					}
				}
				if (dirty) draw();
			});
		}

		return {
			destroy: function () {
				btnFull.removeEventListener('click', onFull);
				btnFocus.removeEventListener('click', onFocus);
				seriesBtn.removeEventListener('click', onSeries);
				btnAlpha.removeEventListener('click', onAlpha);
				btnBetaM.removeEventListener('click', onBetaM);
				btnBetaP.removeEventListener('click', onBetaP);
				btnGamma.removeEventListener('click', onGamma);
				undoBtn.removeEventListener('click', onUndo);
				resetBtn.removeEventListener('click', onReset);
				canvas.removeEventListener('click', onCanvasClick);
				offResize();
			}
		};
	});
})();
