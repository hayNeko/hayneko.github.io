/**
 * ch5-binding-energy.js — 06 結合能曲線與核聚變
 *
 * 以半經驗質量公式（SEMF）配合已知實測點（²H、³H、⁴He、¹²C、¹⁶O、⁵⁶Fe、²³⁵U 等）
 * 繪製每核子結合能 B/A 對質量數 A 的曲線。標出選定反應前後位置與箭頭，
 * 並內建互動 D–T 聚變計算器（ fuel mass mg/g → MJ 與相當於多少噸煤）。
 */
(function () {
	'use strict';

	window.DSELab.define('binding-energy', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		/* 物理常數 */
		var U_TO_MEV = 931.5;
		var MEV_TO_J = 1.602176634e-13;
		var U_TO_KG = 1.6605390666e-27;
		var C_LIGHT = 2.99792458e8;
		var N_A = 6.02214076e23;
		var COAL_J_PER_TON = 2.93e10; /* 1 公噸標準煤約 29.3 GJ */

		var M_N = 1.008665;
		var M_H1 = 1.007825;

		/* 已知核素精確原子質量（u）與實測 B/A */
		var NUCLIDES = {
			'H2':   { sym: '²H',    tex: '{}^{2}_{1}\\mathrm{H}',     A: 2,   Z: 1,  m: 2.014102,   label: '²H (D)' },
			'H3':   { sym: '³H',    tex: '{}^{3}_{1}\\mathrm{H}',     A: 3,   Z: 1,  m: 3.016049,   label: '³H (T)' },
			'He3':  { sym: '³He',   tex: '{}^{3}_{2}\\mathrm{He}',    A: 3,   Z: 2,  m: 3.016029,   label: '³He' },
			'He4':  { sym: '⁴He',   tex: '{}^{4}_{2}\\mathrm{He}',    A: 4,   Z: 2,  m: 4.002603,   label: '⁴He' },
			'C12':  { sym: '¹²C',   tex: '{}^{12}_{6}\\mathrm{C}',    A: 12,  Z: 6,  m: 12.000000,  label: '¹²C' },
			'O16':  { sym: '¹⁶O',   tex: '{}^{16}_{8}\\mathrm{O}',    A: 16,  Z: 8,  m: 15.994915,  label: '¹⁶O' },
			'Fe56': { sym: '⁵⁶Fe',  tex: '{}^{56}_{26}\\mathrm{Fe}',  A: 56,  Z: 26, m: 55.934937,  label: '⁵⁶Fe' },
			'Kr92': { sym: '⁹²Kr',  tex: '{}^{92}_{36}\\mathrm{Kr}',  A: 92,  Z: 36, m: 91.926156,  label: '⁹²Kr' },
			'Ba141':{ sym: '¹⁴¹Ba', tex: '{}^{141}_{56}\\mathrm{Ba}', A: 141, Z: 56, m: 140.914411, label: '¹⁴¹Ba' },
			'U235': { sym: '²³⁵U',  tex: '{}^{235}_{92}\\mathrm{U}',  A: 235, Z: 92, m: 235.043930, label: '²³⁵U' }
		};
		var CUSTOM_KEYS = ['H2', 'H3', 'He4', 'C12', 'O16', 'Fe56', 'Kr92', 'Ba141', 'U235'];
		var KEY_POINTS = ['H2', 'H3', 'He4', 'C12', 'O16', 'Fe56', 'U235'];

		function bindingPerNucleon(nuc) {
			var B = ((nuc.Z * M_H1 + (nuc.A - nuc.Z) * M_N) - nuc.m) * U_TO_MEV;
			return B / nuc.A;
		}
		var k;
		for (k in NUCLIDES) {
			if (Object.prototype.hasOwnProperty.call(NUCLIDES, k)) {
				NUCLIDES[k].ba = bindingPerNucleon(NUCLIDES[k]);
			}
		}

		/* 半經驗質量公式（Bethe–Weizsäcker SEMF） */
		function semfBA(A) {
			if (A < 2) return 0;
			var aV = 15.8, aS = 18.3, aC = 0.714, aA = 23.2, aP = 12.0;
			var A13 = Math.pow(A, 1 / 3);
			var A23 = A13 * A13;
			var Z = A / (2 + 0.015 * A23);
			var termV = aV * A;
			var termS = aS * A23;
			var termC = aC * Z * (Z - 1) / A13;
			var termA = aA * Math.pow(A - 2 * Z, 2) / A;
			var termP = (A % 2 === 0) ? aP / Math.sqrt(A) * 0.35 : 0;
			return Math.max(0, (termV - termS - termC - termA + termP) / A);
		}

		/* 預先取樣曲線（零每幀配置） */
		var CURVE_N = 120;
		var curveA = new Float32Array(CURVE_N);
		var curveBA = new Float32Array(CURVE_N);
		var i;
		for (i = 0; i < CURVE_N; i++) {
			var aVal = 5 + (i / (CURVE_N - 1)) * 235;
			curveA[i] = aVal;
			curveBA[i] = semfBA(aVal);
		}

		var MODES = [
			{ id: 'dt', label: 'D–T 聚變' },
			{ id: 'dd', label: 'D–D 聚變' },
			{ id: 'fission', label: 'U-235 裂變' },
			{ id: 'custom', label: '自訂比較' }
		];

		var state = {
			mode: 'dt',
			customA: 'H2',
			customB: 'Fe56',
			fuelMg: 1000   /* 預設 1000 mg = 1 g */
		};

		/* 燃料質量滑桿採對數映射：0..100 -> 0.1 mg .. 5000 mg */
		var FUEL_MIN = 0.1;
		var FUEL_MAX = 5000;
		var FUEL_LOG = Math.log(FUEL_MAX / FUEL_MIN);
		function fuelToSlider(mg) {
			return clamp(Math.round((Math.log(clamp(mg, FUEL_MIN, FUEL_MAX) / FUEL_MIN) / FUEL_LOG) * 100), 0, 100);
		}
		function sliderToFuel(s) {
			return FUEL_MIN * Math.exp((clamp(s, 0, 100) / 100) * FUEL_LOG);
		}

		var COL_FUSION = '#2b6f4b';
		var COL_CURVE = '#2c5e8a';
		var NO_DASH = [];
		var geo = { pX: 0, pY: 0, pW: 0, pH: 0, bX: 0, bY: 0, bW: 0, bH: 0 };
		var view = null;

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function renderLive(node, src, display) {
			if (!node) return;
			if (typeof ctx.katex === 'function') {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex && window.katex.render) {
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
		canvas.setAttribute('aria-label', '每核子結合能 B/A 對質量數 A 曲線，標出 ⁴He 尖峰、⁵⁶Fe 峰值與所選反應箭頭');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '曲線朝 ⁵⁶Fe 上升的方向代表每核子更穩定、釋放能量'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		var gMode = fieldGroup('核反應模式');
		var modeSeg = mk('div', 'dl-seg');
		var modeBtns = [];
		for (i = 0; i < MODES.length; i++) {
			(function (m) {
				var b = mk('button', 'dl-btn', m.label);
				b.type = 'button';
				b.addEventListener('click', function () {
					state.mode = m.id;
					sync();
				});
				modeSeg.appendChild(b);
				modeBtns.push({ btn: b, id: m.id });
			})(MODES[i]);
		}
		gMode.appendChild(modeSeg);

		/* 自訂雙核選單（僅自訂模式顯示） */
		var customBox = mk('div', 'nu-calc');
		function makeSelect(labelText, defaultKey) {
			var row = mk('div', 'nu-select-row');
			var lab = mk('span', 'nu-select-label', labelText);
			var sel = mk('select', 'nu-select');
			for (var j = 0; j < CUSTOM_KEYS.length; j++) {
				var key = CUSTOM_KEYS[j];
				var opt = mk('option', '', NUCLIDES[key].label + '  (' + num(NUCLIDES[key].ba, 2) + ' MeV)');
				opt.value = key;
				if (key === defaultKey) opt.selected = true;
				sel.appendChild(opt);
			}
			row.appendChild(lab);
			row.appendChild(sel);
			customBox.appendChild(row);
			return sel;
		}
		var selA = makeSelect('反應前核', state.customA);
		var selB = makeSelect('反應後核', state.customB);
		gMode.appendChild(customBox);

		/* 互動 D–T 聚變計算器 */
		var gCalc = fieldGroup('D–T 聚變計算器');
		var calcCard = mk('div', 'nu-calc');
		var fuelRow = mk('div', 'dl-field');
		var fuelLab = mk('label', 'dl-field__label', 'D–T 燃料');
		fuelLab.setAttribute('for', 'be-fuel');
		var fuelInput = mk('input', 'dl-range');
		fuelInput.type = 'range';
		fuelInput.id = 'be-fuel';
		fuelInput.min = '0';
		fuelInput.max = '100';
		fuelInput.step = '1';
		fuelInput.value = String(fuelToSlider(state.fuelMg));
		var fuelOut = mk('output', 'dl-field__val', '1.00 g');
		fuelOut.setAttribute('for', 'be-fuel');
		fuelRow.appendChild(fuelLab);
		fuelRow.appendChild(fuelInput);
		fuelRow.appendChild(fuelOut);
		calcCard.appendChild(fuelRow);

		var calcStats = mk('div', 'nu-calc__grid');
		var sE = mk('div', 'nu-calc__stat');
		sE.appendChild(mk('span', 'nu-calc__k', '總釋放能量'));
		var calcMJ = mk('span', 'nu-calc__v', '—');
		sE.appendChild(calcMJ);
		var sC = mk('div', 'nu-calc__stat');
		sC.appendChild(mk('span', 'nu-calc__k', '相當於標準煤'));
		var calcCoal = mk('span', 'nu-calc__v', '—');
		sC.appendChild(calcCoal);
		calcStats.appendChild(sE);
		calcStats.appendChild(sC);
		calcCard.appendChild(calcStats);
		gCalc.appendChild(calcCard);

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
		var outDm = readout('Δm', true);
		var outEMeV = readout('單次 (MeV)', true);
		var outEJ = readout('單次 (J)', true);
		var outDba = readout('Δ(B/A)', true);
		var outFuelTotal = readout('D–T 總釋能', true);

		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var lr1 = mk('div', 'dl-live__row');
		var ltex1 = mk('div', 'dl-live__tex', '');
		var lsub1 = mk('p', 'dl-live__sub', '');
		lr1.appendChild(ltex1);
		lr1.appendChild(lsub1);
		var lr2 = mk('div', 'dl-live__row');
		var ltex2 = mk('div', 'dl-live__tex', '');
		var lsub2 = mk('p', 'dl-live__sub', '');
		lr2.appendChild(ltex2);
		lr2.appendChild(lsub2);
		var lr3 = mk('div', 'dl-live__row');
		var ltex3 = mk('div', 'dl-live__tex', '');
		lr3.appendChild(ltex3);
		liveWrap.appendChild(lr1);
		liveWrap.appendChild(lr2);
		liveWrap.appendChild(lr3);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note',
			'示意比例尺：橫軸採非線性壓縮刻度（∝ A⁰·⁴⁵）以清晰展示 ²H、³H、⁴He 尖峰與 ⁵⁶Fe 峰值。' +
			'本模組採精確換算 1 u = 931.5 MeV（HKEAA 卷面常取整數 931 MeV/u），標準煤熱值取 1 噸 ≈ 29.3 GJ。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '4 / 3' });

		/* ------------------------------------------------------------ 計算 */

		function currentReaction() {
			if (state.mode === 'dt') {
				var mBefore = NUCLIDES.H2.m + NUCLIDES.H3.m;
				var mAfter = NUCLIDES.He4.m + M_N;
				var dm = mBefore - mAfter;
				var eMeV = dm * U_TO_MEV;
				return {
					eq: '{}^{2}_{1}\\mathrm{H} + {}^{3}_{1}\\mathrm{H} \\to {}^{4}_{2}\\mathrm{He} + {}^{1}_{0}n',
					mBefore: mBefore, mAfter: mAfter, dm: dm, eMeV: eMeV,
					eJ: eMeV * MEV_TO_J,
					dBA: eMeV / 5,
					arrows: [
						{ from: NUCLIDES.H2, to: NUCLIDES.He4 },
						{ from: NUCLIDES.H3, to: NUCLIDES.He4 }
					],
					isCustom: false
				};
			}
			if (state.mode === 'dd') {
				var mB = 2 * NUCLIDES.H2.m;
				var mA = NUCLIDES.He3.m + M_N;
				var dmD = mB - mA;
				var eD = dmD * U_TO_MEV;
				return {
					eq: '{}^{2}_{1}\\mathrm{H} + {}^{2}_{1}\\mathrm{H} \\to {}^{3}_{2}\\mathrm{He} + {}^{1}_{0}n',
					mBefore: mB, mAfter: mA, dm: dmD, eMeV: eD,
					eJ: eD * MEV_TO_J,
					dBA: eD / 4,
					arrows: [{ from: NUCLIDES.H2, to: NUCLIDES.He3 }],
					isCustom: false
				};
			}
			if (state.mode === 'fission') {
				var mBf = NUCLIDES.U235.m + M_N;
				var mAf = NUCLIDES.Ba141.m + NUCLIDES.Kr92.m + 3 * M_N;
				var dmF = mBf - mAf;
				var eF = dmF * U_TO_MEV;
				return {
					eq: '{}^{235}_{92}\\mathrm{U} + {}^{1}_{0}n \\to {}^{141}_{56}\\mathrm{Ba} + {}^{92}_{36}\\mathrm{Kr} + 3{}^{1}_{0}n',
					mBefore: mBf, mAfter: mAf, dm: dmF, eMeV: eF,
					eJ: eF * MEV_TO_J,
					dBA: eF / 236,
					arrows: [
						{ from: NUCLIDES.U235, to: NUCLIDES.Ba141 },
						{ from: NUCLIDES.U235, to: NUCLIDES.Kr92 }
					],
					isCustom: false
				};
			}
			/* 自訂比較 */
			var nA = NUCLIDES[state.customA];
			var nB = NUCLIDES[state.customB];
			var diffBA = nB.ba - nA.ba;
			var dmPerN = diffBA / U_TO_MEV;
			return {
				eq: nA.tex + ' \\longrightarrow ' + nB.tex,
				mBefore: nA.m / nA.A, mAfter: nB.m / nB.A,
				dm: dmPerN, eMeV: diffBA,
				eJ: diffBA * MEV_TO_J,
				dBA: diffBA,
				arrows: [{ from: nA, to: nB }],
				isCustom: true
			};
		}

		function dtCalc(mg) {
			var g = mg / 1000;
			var mMol = NUCLIDES.H2.m + NUCLIDES.H3.m; /* g/mol 化學計量混合燃料 */
			var rxns = (g / mMol) * N_A;
			var eRxnJ = (mMol - (NUCLIDES.He4.m + M_N)) * U_TO_MEV * MEV_TO_J;
			var totalJ = rxns * eRxnJ;
			return {
				totalMJ: totalJ / 1e6,
				coalTons: totalJ / COAL_J_PER_TON
			};
		}

		/* ------------------------------------------------------------ 繪製 */

		function xForA(A) {
			var u = Math.pow(clamp(A, 1, 250) / 250, 0.45);
			return geo.pX + u * geo.pW;
		}
		function yForBA(ba) {
			/* B/A 範圍 0 .. 9.6 MeV */
			return geo.pY + geo.pH - (clamp(ba, 0, 9.6) / 9.6) * geo.pH;
		}

		function layout(W, H) {
			geo.pX = Math.max(38, W * 0.10);
			geo.pW = Math.max(120, W - geo.pX - 18);
			geo.pY = Math.max(22, H * 0.075);
			geo.pH = Math.max(96, H * 0.56);

			geo.bX = geo.pX;
			geo.bW = geo.pW;
			geo.bY = geo.pY + geo.pH + 34;
			geo.bH = Math.max(24, H - 30 - geo.bY);
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 80) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			layout(W, H);
			g.setLineDash(NO_DASH);

			var rxn = currentReaction();

			/* 繪製座標網格 */
			D.frame(g, geo.pX, geo.pY, geo.pW, geo.pH, { color: C.lineStrong, width: 1 });
			var baTick;
			for (baTick = 2; baTick <= 8; baTick += 2) {
				var ty = yForBA(baTick);
				D.dashed(g, geo.pX, ty, geo.pX + geo.pW, ty, { color: C.line, dash: [2, 4], width: 0.7 });
				D.label(g, String(baTick), geo.pX - 6, ty, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'right'
				});
			}
			var aTicks = [2, 4, 12, 16, 56, 100, 141, 235];
			var ti;
			for (ti = 0; ti < aTicks.length; ti++) {
				var tx = xForA(aTicks[ti]);
				D.line(g, tx, geo.pY + geo.pH, tx, geo.pY + geo.pH + 4, { color: C.lineStrong, width: 1 });
				D.label(g, String(aTicks[ti]), tx, geo.pY + geo.pH + 12, {
					size: 8.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			D.label(g, '每核子結合能 B/A (MeV)', geo.pX, geo.pY - 11, {
				size: 10, mono: true, color: C.inkDim
			});
			D.label(g, '質量數 A（非線性刻度）', geo.pX + geo.pW, geo.pY + geo.pH + 22, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});

			/* Fe-56 穩定峰值垂直參考線 */
			var feX = xForA(56);
			D.dashed(g, feX, geo.pY, feX, geo.pY + geo.pH, {
				color: 'rgba(154, 42, 42, 0.35)', dash: [3, 3], width: 1
			});
			D.label(g, '聚變釋能 →', feX - 8, geo.pY + 12, {
				size: 9, mono: true, color: COL_FUSION, align: 'right'
			});
			D.label(g, '← 裂變釋能', feX + 8, geo.pY + 12, {
				size: 9, mono: true, color: C.accent, align: 'left'
			});

			/* 曲線主體：輕核尖峰（實測點）＋ SEMF 平滑曲線 */
			g.save();
			g.strokeStyle = COL_CURVE;
			g.lineWidth = 2;
			g.lineJoin = 'round';
			g.beginPath();
			g.moveTo(xForA(NUCLIDES.H2.A), yForBA(NUCLIDES.H2.ba));
			g.lineTo(xForA(NUCLIDES.H3.A), yForBA(NUCLIDES.H3.ba));
			g.lineTo(xForA(NUCLIDES.He4.A), yForBA(NUCLIDES.He4.ba));
			g.lineTo(xForA(NUCLIDES.C12.A), yForBA(NUCLIDES.C12.ba));
			g.lineTo(xForA(NUCLIDES.O16.A), yForBA(NUCLIDES.O16.ba));
			var j;
			for (j = 0; j < CURVE_N; j++) {
				if (curveA[j] < 16) continue;
				g.lineTo(xForA(curveA[j]), yForBA(curveBA[j]));
			}
			g.stroke();
			g.restore();

			/* 已知實測點 */
			for (j = 0; j < KEY_POINTS.length; j++) {
				var kn = NUCLIDES[KEY_POINTS[j]];
				var px = xForA(kn.A);
				var py = yForBA(kn.ba);
				D.dot(g, px, py, kn.A === 56 ? 4.2 : 3.2, {
					color: kn.A === 56 ? C.accent : COL_CURVE,
					fill: C.paper0,
					width: 1.5
				});
				var ox = 0, oy = -10, al = 'center';
				if (kn.A === 2) { ox = 6; oy = 12; al = 'left'; }
				else if (kn.A === 3) { ox = -4; oy = -9; al = 'right'; }
				else if (kn.A === 4) { ox = 0; oy = -11; al = 'center'; }
				else if (kn.A === 12) { ox = -5; oy = 12; al = 'right'; }
				else if (kn.A === 16) { ox = 6; oy = -10; al = 'left'; }
				else if (kn.A === 56) { ox = 0; oy = -11; al = 'center'; }
				else if (kn.A === 235) { ox = -6; oy = 13; al = 'right'; }
				D.label(g, kn.sym, px + ox, py + oy, {
					size: 9, mono: true, color: C.inkDim, align: al
				});
			}

			/* 高亮當前反應前後核與箭頭 */
			var arrowCol = rxn.dBA >= 0 ? COL_FUSION : C.accent;
			for (j = 0; j < rxn.arrows.length; j++) {
				var ar = rxn.arrows[j];
				var x1 = xForA(ar.from.A), y1 = yForBA(ar.from.ba);
				var x2 = xForA(ar.to.A), y2 = yForBA(ar.to.ba);
				D.dot(g, x1, y1, 5.2, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1.2 });
				D.dot(g, x2, y2, 5.2, { color: arrowCol, fill: arrowCol, stroke: C.paper0, width: 1.2 });
				if (Math.hypot(x2 - x1, y2 - y1) > 10) {
					D.arrow(g, x1, y1, x2, y2, { color: arrowCol, width: 2.1, head: 7.5 });
				}
			}

			/* 下方質量對比示意條（誇大 Δm） */
			var bTop = geo.bY;
			var bH = geo.bH;
			var barH = Math.min(11, bH * 0.36);
			var yB = bTop + 11;
			var yA = yB + barH + 5;
			var barFull = geo.bW * 0.86;
			/* 讓 Δm 在條上清晰可見，並標明「差異誇大示意」 */
			var lossFrac = clamp(Math.abs(rxn.dm) / Math.max(0.001, rxn.mBefore) * 45, 0.04, 0.32);
			if (Math.abs(rxn.dm) < 1e-9) lossFrac = 0;
			var afterW = rxn.dm >= 0 ? barFull * (1 - lossFrac) : barFull;
			var beforeW = rxn.dm >= 0 ? barFull : barFull * (1 - lossFrac);

			g.fillStyle = C.inkDim;
			g.fillRect(geo.bX, yB, beforeW, barH);
			g.fillStyle = arrowCol;
			g.fillRect(geo.bX, yA, afterW, barH);
			if (lossFrac > 0) {
				D.frame(g, geo.bX + Math.min(beforeW, afterW), rxn.dm >= 0 ? yA : yB,
					Math.abs(beforeW - afterW), barH, { color: C.accent, dash: [3, 2], width: 1 });
			}
			D.label(g, 'm前', geo.bX - 6, yB + barH / 2, {
				size: 9, mono: true, color: C.inkDim, align: 'right'
			});
			D.label(g, 'm後', geo.bX - 6, yA + barH / 2, {
				size: 9, mono: true, color: arrowCol, align: 'right'
			});
			var tagTxt = rxn.dm >= 0
				? ('Δm = ' + num(rxn.dm, 5) + ' u（放能，差異誇大示意）')
				: ('Δm = ' + num(rxn.dm, 5) + ' u（吸能，差異誇大示意）');
			D.label(g, tagTxt, geo.bX, bTop + 2, {
				size: 9.2, mono: true, color: C.inkFaint
			});
		}

		/* ------------------------------------------------------------ UI 同步 */

		function sync() {
			var j;
			for (j = 0; j < modeBtns.length; j++) {
				var on = state.mode === modeBtns[j].id;
				modeBtns[j].btn.classList.toggle('is-on', on);
				modeBtns[j].btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			}
			customBox.style.display = state.mode === 'custom' ? 'grid' : 'none';

			var rxn = currentReaction();
			var calc = dtCalc(state.fuelMg);

			fuelOut.textContent = state.fuelMg >= 1000
				? num(state.fuelMg / 1000, 2) + ' g'
				: (state.fuelMg >= 10 ? Math.round(state.fuelMg) + ' mg' : num(state.fuelMg, 1) + ' mg');
			calcMJ.textContent = calc.totalMJ >= 1000
				? num(calc.totalMJ / 1000, 2) + ' GJ'
				: num(calc.totalMJ, 1) + ' MJ';
			calcCoal.textContent = calc.coalTons >= 1
				? num(calc.coalTons, 2) + ' 噸'
				: num(calc.coalTons * 1000, 1) + ' kg';

			if (rxn.isCustom) {
				outDm.textContent = num(rxn.dm, 5) + ' u/核子';
				outEMeV.textContent = (rxn.eMeV >= 0 ? '+' : '') + num(rxn.eMeV, 2) + ' MeV/核子';
			} else {
				outDm.textContent = num(rxn.dm, 5) + ' u';
				outEMeV.textContent = num(rxn.eMeV, 2) + ' MeV';
			}
			outEJ.textContent = rxn.eJ.toExponential(2) + ' J';
			outDba.textContent = (rxn.dBA >= 0 ? '+' : '') + num(rxn.dBA, 2) + ' MeV';
			outFuelTotal.textContent = calc.totalMJ >= 1000
				? num(calc.totalMJ / 1000, 2) + ' GJ'
				: num(calc.totalMJ, 1) + ' MJ';

			renderLive(ltex1, rxn.eq, false);
			if (rxn.isCustom) {
				lsub1.textContent = '兩核每核子結合能差 Δ(B/A) = ' + (rxn.dBA >= 0 ? '+' : '') + num(rxn.dBA, 3) + ' MeV';
				renderLive(ltex2, '\\Delta m = \\dfrac{\\Delta(B/A)}{931.5} = ' + num(rxn.dm, 5) + '\\ \\mathrm{u/\\text{核子}}', false);
			} else {
				lsub1.textContent = 'm前 = ' + num(rxn.mBefore, 6) + ' u · m後 = ' + num(rxn.mAfter, 6) + ' u';
				renderLive(ltex2, '\\Delta m = m_{\\text{前}} - m_{\\text{後}} = ' + num(rxn.dm, 5) + '\\ \\mathrm{u}', false);
			}
			lsub2.textContent = 'E = ' + num(rxn.dm, 5) + ' × 931.5 = ' + num(rxn.eMeV, 2) + ' MeV';
			renderLive(ltex3, 'E = \\Delta m c^2 = ' + rxn.eJ.toExponential(2) + '\\ \\mathrm{J}', false);

			draw();
		}

		/* ------------------------------------------------------------ 事件 */

		selA.addEventListener('change', function () {
			state.customA = selA.value;
			sync();
		});
		selB.addEventListener('change', function () {
			state.customB = selB.value;
			sync();
		});
		fuelInput.addEventListener('input', function () {
			state.fuelMg = sliderToFuel(parseFloat(fuelInput.value));
			sync();
		});

		var offResize = ctx.onResize(draw);

		/* selfCheck：驗算 D–T 聚變 (2.014102 + 3.016049) − (4.002603 + 1.008665) ≈ 0.01888 u → ~17.6 MeV */
		(function selfCheck() {
			var dm = (2.014102 + 3.016049) - (4.002603 + 1.008665);
			var eMeV = dm * 931.5;
			var ok = Math.abs(dm - 0.018883) < 1e-5 && Math.abs(eMeV - 17.59) < 0.05;
			mount.setAttribute('data-be-check', ok ? 'ok' : 'drift dm=' + num(dm, 6) + ' E=' + num(eMeV, 3));
		})();

		sync();

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
