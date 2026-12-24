/**
 * ch1-heat-transfer.js — 03 傳導、對流與輻射
 *
 * 三個模式分頁：
 *   1. 傳導：橫向棒體溫度色帶 + 晶格原子原地振動（振幅 ∝ √T_K），傅立葉定律
 *            Q/t = kAΔT/d（延伸）
 *   2. 對流：解析流函數 ψ(x,y) = -sin(πx)sin(πy) 的無散速度場驅動 180 粒流體
 *            形成左側上升、右側下降的環流，顏色反映局部溫度
 *   3. 輻射：萊斯利立方體雙面輻射對照兩支溫度計曲線，P = eσAT⁴（延伸），
 *            下方附真空瓶（保溫瓶）剖面示意圖標示各項阻熱構造
 */
(function () {
	'use strict';

	window.DSELab.define('heat-transfer', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var PI = Math.PI;
		var TAU = PI * 2;

		/* 傳導常數 */
		var AREA_ROD = 2.0e-4;     /* 棒截面積 2.0 cm² = 2.0×10⁻⁴ m² */
		var T_COLD = 20;           /* 冷端溫度 °C */
		var COND_MATS = [
			{ id: 'cu',    name: '銅',   k: 401,  metal: true },
			{ id: 'al',    name: '鋁',   k: 237,  metal: true },
			{ id: 'glass', name: '玻璃', k: 1.0,  metal: false },
			{ id: 'wood',  name: '木',   k: 0.15, metal: false }
		];
		var ATOM_COLS = 14;
		var ATOM_ROWS = 3;
		var ATOM_N = ATOM_COLS * ATOM_ROWS;
		var atomPhase = new Float32Array(ATOM_N);
		var ELEC_N = 18;
		var elecX = new Float32Array(ELEC_N);
		var elecY = new Float32Array(ELEC_N);
		var elecV = new Float32Array(ELEC_N);

		/* 對流常數 */
		var CONV_N = 180;
		var STREAM_LEVELS = [0.22, 0.45, 0.70, 0.88];
		var cpX = new Float32Array(CONV_N);
		var cpY = new Float32Array(CONV_N);
		var cpT = new Float32Array(CONV_N);

		/* 輻射常數 */
		var SIGMA = 5.67e-8;       /* Stefan–Boltzmann W m⁻² K⁻⁴ */
		var AREA_FACE = 0.01;      /* 萊斯利立方體單面 10 cm × 10 cm */
		var T_ENV_RAD = 25;        /* 環境溫度 °C */
		var RAD_PLOT_T = 30.0;     /* 溫度計升溫圖時間窗 s */
		var SURFACES = [
			{ id: 'black',  name: '黑啞', e: 0.95, fill: '#2a2826', stroke: '#11100f' },
			{ id: 'white',  name: '白',   e: 0.35, fill: '#e8e4dc', stroke: '#8c867b' },
			{ id: 'silver', name: '銀亮', e: 0.05, fill: '#cfd5db', stroke: '#7a848e' }
		];
		var RAD_PTS = 80;
		var radHistA = new Float32Array(RAD_PTS);
		var radHistB = new Float32Array(RAD_PTS);
		var radHistT = new Float32Array(RAD_PTS);
		var radHistLen = 0;

		var state = {
			mode: 'cond',          /* 'cond' | 'conv' | 'rad' */
			/* 傳導 */
			matIdx: 0,
			dT: 60,
			rodD: 0.40,
			/* 對流 */
			convPower: 0.7,
			showStream: true,
			convPaused: false,
			/* 輻射 */
			surfA: 0,              /* 黑啞 */
			surfB: 2,              /* 銀亮 */
			cubeT: 80,
			radTime: ctx.reduced ? 18.0 : 0.0,
			thAT: T_ENV_RAD,
			thBT: T_ENV_RAD
		};

		var view = null;
		var stopRaf = null;
		var simTime = 0;
		var lastTexTime = -1;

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

		function tempColor(T, tMin, tMax) {
			var u = clamp((T - tMin) / Math.max(1, tMax - tMin), 0, 1);
			var r, g, b;
			if (u < 0.5) {
				var k = u * 2;
				r = Math.round(44 + (198 - 44) * k);
				g = Math.round(100 + (134 - 100) * k);
				b = Math.round(156 + (48 - 156) * k);
			} else {
				var k2 = (u - 0.5) * 2;
				r = Math.round(198 + (182 - 198) * k2);
				g = Math.round(134 + (44 - 134) * k2);
				b = Math.round(48 + (35 - 48) * k2);
			}
			return 'rgb(' + r + ',' + g + ',' + b + ')';
		}

		/* 解析流函數 ψ(x,y) = -sin(πx)sin(πy), 物理 y 向上 (0=底, 1=頂) */
		function flowU(x, y) { return -PI * Math.sin(PI * x) * Math.cos(PI * y); }
		function flowV(x, y) { return  PI * Math.cos(PI * x) * Math.sin(PI * y); }

		function initCondParticles() {
			var i;
			for (i = 0; i < ATOM_N; i++) {
				atomPhase[i] = (i * 2.399963) % TAU;
			}
			for (i = 0; i < ELEC_N; i++) {
				elecX[i] = (i + 0.5) / ELEC_N;
				elecY[i] = 0.2 + ((i * 37) % 100) / 166;
				elecV[i] = 0.14 + (i % 4) * 0.04;
			}
		}

		function initConvParticles() {
			for (var i = 0; i < CONV_N; i++) {
				/* 均勻偽隨機佈點, 避開正中心靜滯點 */
				var u = 0.06 + ((i * 61 + 17) % 1000) / 1136;
				var v = 0.06 + ((i * 137 + 43) % 1000) / 1136;
				if (Math.abs(u - 0.5) < 0.08 && Math.abs(v - 0.5) < 0.08) u += 0.14;
				cpX[i] = clamp(u, 0.04, 0.96);
				cpY[i] = clamp(v, 0.04, 0.96);
				cpT[i] = 22 + (1 - cpX[i]) * 26;
			}
		}

		function radTempAt(t, e) {
			/* 簡化溫度計模型: 溫升正比於發射率 e × (T_cube⁴ - T_env⁴), 按指數趨於平衡 */
			var TK = state.cubeT + 273.15;
			var TE = T_ENV_RAD + 273.15;
			var scale = (TK * TK * TK * TK - TE * TE * TE * TE) / (353.15 * 353.15 * 353.15 * 353.15 - TE * TE * TE * TE);
			var dTmax = 18.0 * e * scale;
			return T_ENV_RAD + dTmax * (1 - Math.exp(-t / 9.0));
		}

		function rebuildRadHist() {
			var eA = SURFACES[state.surfA].e;
			var eB = SURFACES[state.surfB].e;
			var tEnd = Math.min(state.radTime, RAD_PLOT_T);
			var n = tEnd <= 0 ? 1 : Math.min(RAD_PTS, Math.max(2, Math.round((tEnd / RAD_PLOT_T) * RAD_PTS)));
			radHistLen = n;
			for (var i = 0; i < n; i++) {
				var tp = n === 1 ? 0 : (i / (n - 1)) * tEnd;
				radHistT[i] = tp;
				radHistA[i] = radTempAt(tp, eA);
				radHistB[i] = radTempAt(tp, eB);
			}
			state.thAT = radTempAt(tEnd, eA);
			state.thBT = radTempAt(tEnd, eB);
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '三種熱轉移模擬：傳導、對流與輻射');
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
			var out = mk('output', 'dl-field__val');
			out.setAttribute('for', id);
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			parent.appendChild(row);
			return { row: row, input: input, out: out };
		}

		/* 模式分頁 */
		var gMode = fieldGroup('熱轉移方式');
		var modeSeg = mk('div', 'dl-seg');
		var modeList = [
			{ id: 'cond', label: '傳導' },
			{ id: 'conv', label: '對流' },
			{ id: 'rad',  label: '輻射' }
		];
		var modeBtns = [];
		for (var m = 0; m < modeList.length; m++) {
			(function (item) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (item.id === state.mode ? ' is-on' : ''), item.label);
				btn.type = 'button';
				btn.setAttribute('aria-pressed', item.id === state.mode ? 'true' : 'false');
				btn.addEventListener('click', function () { setMode(item.id); });
				modeBtns.push({ id: item.id, el: btn });
				modeSeg.appendChild(btn);
			})(modeList[m]);
		}
		gMode.appendChild(modeSeg);

		/* --- 傳導控制面板 --- */
		var condPanel = mk('div', 'dl-panel__group');
		condPanel.appendChild(mk('span', 'dl-panel__label', '傳導參數'));
		var matSeg = mk('div', 'dl-seg');
		var matBtns = [];
		for (var i = 0; i < COND_MATS.length; i++) {
			(function (idx) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (idx === state.matIdx ? ' is-on' : ''), COND_MATS[idx].name);
				btn.type = 'button';
				btn.setAttribute('aria-pressed', idx === state.matIdx ? 'true' : 'false');
				btn.addEventListener('click', function () {
					state.matIdx = idx;
					syncGroupBtns(matBtns, idx);
					updateReadoutsAndTex(true);
					draw();
				});
				matBtns.push(btn);
				matSeg.appendChild(btn);
			})(i);
		}
		condPanel.appendChild(matSeg);
		var dTF = sliderField(condPanel, 'ht-dt', '溫差 ΔT', 10, 100, 5, state.dT);
		var dF = sliderField(condPanel, 'ht-d', '棒長 d', 0.1, 1.0, 0.05, state.rodD);
		panel.appendChild(condPanel);

		/* --- 對流控制面板 --- */
		var convPanel = mk('div', 'dl-panel__group');
		convPanel.appendChild(mk('span', 'dl-panel__label', '對流參數'));
		var cpF = sliderField(convPanel, 'ht-cp', '加熱強度', 0.2, 1.0, 0.1, state.convPower);
		var convBtns = mk('div', 'dl-seg');
		var streamBtn = mk('button', 'dl-btn ht-btn-compact is-on', '流線：開');
		streamBtn.type = 'button';
		streamBtn.setAttribute('aria-pressed', 'true');
		var convPauseBtn = mk('button', 'dl-btn ht-btn-compact', '暫停');
		convPauseBtn.type = 'button';
		convBtns.appendChild(streamBtn);
		convBtns.appendChild(convPauseBtn);
		convPanel.appendChild(convBtns);
		panel.appendChild(convPanel);

		/* --- 輻射控制面板 --- */
		var radPanel = mk('div', 'dl-panel__group');
		radPanel.appendChild(mk('span', 'dl-panel__label', '萊斯利立方體表面'));
		radPanel.appendChild(mk('span', 'ht-sublabel', '左面 A'));
		var sASeg = mk('div', 'dl-seg');
		var sABtns = [];
		for (var a = 0; a < SURFACES.length; a++) {
			(function (idx) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (idx === state.surfA ? ' is-on' : ''), SURFACES[idx].name + ' ' + SURFACES[idx].e);
				btn.type = 'button';
				btn.setAttribute('aria-pressed', idx === state.surfA ? 'true' : 'false');
				btn.addEventListener('click', function () {
					state.surfA = idx;
					syncGroupBtns(sABtns, idx);
					resetRadCurve();
				});
				sABtns.push(btn);
				sASeg.appendChild(btn);
			})(a);
		}
		radPanel.appendChild(sASeg);
		radPanel.appendChild(mk('span', 'ht-sublabel', '右面 B'));
		var sBSeg = mk('div', 'dl-seg');
		var sBBtns = [];
		for (var b = 0; b < SURFACES.length; b++) {
			(function (idx) {
				var btn = mk('button', 'dl-btn ht-btn-compact' + (idx === state.surfB ? ' is-on' : ''), SURFACES[idx].name + ' ' + SURFACES[idx].e);
				btn.type = 'button';
				btn.setAttribute('aria-pressed', idx === state.surfB ? 'true' : 'false');
				btn.addEventListener('click', function () {
					state.surfB = idx;
					syncGroupBtns(sBBtns, idx);
					resetRadCurve();
				});
				sBBtns.push(btn);
				sBSeg.appendChild(btn);
			})(b);
		}
		radPanel.appendChild(sBSeg);
		var cubeTF = sliderField(radPanel, 'ht-ct', '立方體 T', 40, 100, 5, state.cubeT);
		var radResetBtn = mk('button', 'dl-btn ht-btn-compact', '重置升溫曲線');
		radResetBtn.type = 'button';
		radPanel.appendChild(radResetBtn);
		panel.appendChild(radPanel);

		/* 讀數 */
		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		var rCells = [];
		for (var rc = 0; rc < 4; rc++) {
			var box = mk('span', 'dl-readout');
			var kk = mk('span', 'dl-readout__k', '—');
			var vv = mk('span', 'dl-readout__v', '—');
			box.appendChild(kk);
			box.appendChild(vv);
			readouts.appendChild(box);
			rCells.push({ k: kk, v: vv });
		}
		function setReadout(i, key, val, derived) {
			rCells[i].k.textContent = key;
			rCells[i].v.textContent = val;
			rCells[i].v.classList.toggle('is-derived', !!derived);
		}

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var lr1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		lr1.appendChild(tex1);
		var liveSub = mk('p', 'dl-live__sub', '—');
		liveBox.appendChild(lr1);
		liveBox.appendChild(liveSub);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', '傳導棒截面積固定 A = 2.0×10⁻⁴ m²，冷端 T_C = 20 °C。原子振幅與粒子速率均為示意比例；輻射單面 A = 0.01 m²。');
		if (ctx.reduced) note.textContent += ' 已依系統設定顯示靜態示意。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncGroupBtns(btns, active) {
			for (var i = 0; i < btns.length; i++) {
				var on = i === active;
				btns[i].classList.toggle('is-on', on);
				btns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		}

		function setMode(mId) {
			state.mode = mId;
			for (var i = 0; i < modeBtns.length; i++) {
				var on = modeBtns[i].id === mId;
				modeBtns[i].el.classList.toggle('is-on', on);
				modeBtns[i].el.setAttribute('aria-pressed', on ? 'true' : 'false');
			}
			condPanel.style.display = mId === 'cond' ? '' : 'none';
			convPanel.style.display = mId === 'conv' ? '' : 'none';
			radPanel.style.display  = mId === 'rad'  ? '' : 'none';
			if (mId === 'rad' && ctx.reduced) {
				state.radTime = 18.0;
				rebuildRadHist();
			}
			updateReadoutsAndTex(true);
			draw();
		}

		function resetRadCurve() {
			state.radTime = ctx.reduced ? 18.0 : 0.0;
			rebuildRadHist();
			updateReadoutsAndTex(true);
			draw();
		}

		function updateReadoutsAndTex(forceTex) {
			if (state.mode === 'cond') {
				var mat = COND_MATS[state.matIdx];
				var TH = T_COLD + state.dT;
				var Qdot = (mat.k * AREA_ROD * state.dT) / state.rodD;
				var grad = state.dT / state.rodD;
				dTF.out.textContent = Math.round(state.dT) + ' °C';
				dF.out.textContent = num(state.rodD, 2) + ' m';
				setReadout(0, 'k', mat.k + ' W/m·K', false);
				setReadout(1, 'Q/t', Qdot >= 0.1 ? num(Qdot, 2) + ' W' : num(Qdot, 3) + ' W', true);
				setReadout(2, 'ΔT/d', num(grad, 1) + ' K/m', true);
				setReadout(3, 'T_H', Math.round(TH) + ' °C', false);
				if (forceTex || lastTexTime < 0 || Math.abs(simTime - lastTexTime) >= 0.1) {
					lastTexTime = simTime;
					setTex(tex1,
						'\\frac{Q}{t} = \\frac{kA\\Delta T}{d} = \\frac{' +
						mat.k + '\\times 2.0\\!\\times\\!10^{-4}\\times ' + Math.round(state.dT) +
						'}{' + num(state.rodD, 2) + '} = ' +
						(Qdot >= 0.1 ? num(Qdot, 2) : num(Qdot, 3)) + '\\;\\text{W}'
					);
					liveSub.textContent = mat.name + (mat.metal ? '（含自由電子協助傳導）' : '（主要靠晶格振動傳導）') + ' · 延伸公式';
				}
			} else if (state.mode === 'conv') {
				cpF.out.textContent = Math.round(state.convPower * 100) + '%';
				var sumHot = 0, nHot = 0, sumCold = 0, nCold = 0;
				for (var i = 0; i < CONV_N; i++) {
					if (cpX[i] < 0.35 && cpY[i] < 0.4) { sumHot += cpT[i]; nHot++; }
					if (cpX[i] > 0.65) { sumCold += cpT[i]; nCold++; }
				}
				var tHot = nHot ? sumHot / nHot : 50;
				var tCold = nCold ? sumCold / nCold : 25;
				setReadout(0, 'T_熱區', num(tHot, 1) + ' °C', true);
				setReadout(1, 'T_冷區', num(tCold, 1) + ' °C', true);
				setReadout(2, '環流速度', num(state.convPower * 3.1, 1) + ' ×', true);
				setReadout(3, '流體粒子', String(CONV_N), false);
				if (forceTex || lastTexTime < 0 || Math.abs(simTime - lastTexTime) >= 0.1) {
					lastTexTime = simTime;
					setTex(tex1, '\\psi(x,y) = -\\sin(\\pi x)\\sin(\\pi y)');
					liveSub.textContent = '解析無散速度場：u = ∂ψ/∂y，v = −∂ψ/∂x（左側受熱上升、右側冷卻下沉）';
				}
			} else {
				var sA = SURFACES[state.surfA];
				var sB = SURFACES[state.surfB];
				var TK = state.cubeT + 273.15;
				var TE = T_ENV_RAD + 273.15;
				var T4 = TK * TK * TK * TK;
				var PA = sA.e * SIGMA * AREA_FACE * T4;
				var PB = sB.e * SIGMA * AREA_FACE * T4;
				var PnetA = sA.e * SIGMA * AREA_FACE * (T4 - TE * TE * TE * TE);
				cubeTF.out.textContent = Math.round(state.cubeT) + ' °C';
				setReadout(0, 'P_A (' + sA.name + ')', num(PA, 2) + ' W', true);
				setReadout(1, 'P_B (' + sB.name + ')', num(PB, 2) + ' W', true);
				setReadout(2, 'P_A / P_B', num(sA.e / sB.e, 1) + '×', true);
				setReadout(3, 'T（K）', num(TK, 1) + ' K', true);
				if (forceTex || lastTexTime < 0 || Math.abs(simTime - lastTexTime) >= 0.1) {
					lastTexTime = simTime;
					setTex(tex1,
						'P_A = e\\sigma A T^4 = ' + sA.e + '\\times 5.67\\!\\times\\!10^{-8}\\times 0.01\\times (' +
						num(TK, 1) + ')^4 = ' + num(PA, 2) + '\\;\\text{W}'
					);
					liveSub.textContent =
						'淨輻射 P_net,A = ' + num(PnetA, 2) + ' W（相對 25 °C 環境）· 注意須用絕對溫度 K';
				}
			}
		}

		/* ------------------------------------------------------------- 繪製：傳導 */

		function drawConduction(g, W, H) {
			var mat = COND_MATS[state.matIdx];
			var TH = T_COLD + state.dT;
			var Qdot = (mat.k * AREA_ROD * state.dT) / state.rodD;
			var padX = Math.max(22, W * 0.08);
			var maxRodW = Math.max(120, W - padX * 2 - 56);
			var rodW = maxRodW * (0.48 + 0.52 * state.rodD);
			var rodH = clamp(H * 0.25, 58, 92);
			var rodX = (W - rodW) / 2;
			var rodY = H * 0.42 - rodH / 2;
			var blkW = 28;

			/* 標題 */
			D.label(g, mat.name + '棒傳導 · k = ' + mat.k + ' W m⁻¹ K⁻¹', W / 2, 18, {
				size: 11.5, mono: true, color: C.ink, align: 'center'
			});

			/* 熱流箭頭 (Q/t) */
			var qFrac = clamp(Math.log10(Math.max(0.01, Qdot) * 10) / 3.5, 0.12, 1);
			var arrLen = rodW * (0.28 + 0.52 * qFrac);
			var arrY = rodY - 26;
			D.arrow(g, W / 2 - arrLen / 2, arrY, W / 2 + arrLen / 2, arrY, {
				color: '#b83227', width: 1.4 + 2.8 * qFrac, head: 7
			});
			D.label(g, 'Q/t = ' + (Qdot >= 0.1 ? num(Qdot, 2) : num(Qdot, 3)) + ' W', W / 2, arrY - 12, {
				size: 10.5, mono: true, color: '#b83227', align: 'center'
			});

			/* 溫度漸層棒體 */
			var grad = g.createLinearGradient(rodX, 0, rodX + rodW, 0);
			grad.addColorStop(0, tempColor(TH, 15, 120));
			grad.addColorStop(0.5, tempColor((TH + T_COLD) / 2, 15, 120));
			grad.addColorStop(1, tempColor(T_COLD, 15, 120));
			g.save();
			g.fillStyle = grad;
			g.globalAlpha = 0.28;
			g.fillRect(rodX, rodY, rodW, rodH);
			g.globalAlpha = 1;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.4;
			g.strokeRect(rodX, rodY, rodW, rodH);
			g.restore();

			/* 左端熱源 & 右端冷源 */
			g.save();
			g.fillStyle = '#b83227';
			g.fillRect(rodX - blkW, rodY - 6, blkW, rodH + 12);
			g.fillStyle = '#2c6496';
			g.fillRect(rodX + rodW, rodY - 6, blkW, rodH + 12);
			g.restore();
			D.label(g, '熱端', rodX - blkW / 2, rodY + rodH / 2 - 8, { size: 9.5, mono: true, color: '#fff', align: 'center' });
			D.label(g, Math.round(TH) + '°', rodX - blkW / 2, rodY + rodH / 2 + 8, { size: 10, mono: true, color: '#fff', align: 'center' });
			D.label(g, '冷端', rodX + rodW + blkW / 2, rodY + rodH / 2 - 8, { size: 9.5, mono: true, color: '#fff', align: 'center' });
			D.label(g, T_COLD + '°', rodX + rodW + blkW / 2, rodY + rodH / 2 + 8, { size: 10, mono: true, color: '#fff', align: 'center' });

			/* 晶格原子振動 (振幅 ∝ √T_K) */
			var i, j, idx, fx, Tloc, amp, bx, by, ax, ay, col;
			for (j = 0; j < ATOM_ROWS; j++) {
				for (i = 0; i < ATOM_COLS; i++) {
					idx = j * ATOM_COLS + i;
					fx = (i + 0.5) / ATOM_COLS;
					Tloc = TH - state.dT * fx;
					amp = 1.5 + 4.8 * (Math.sqrt((Tloc + 273.15) / 293.15) - 0.92);
					amp = clamp(amp, 0.8, 6.2);
					bx = rodX + fx * rodW;
					by = rodY + ((j + 0.5) / ATOM_ROWS) * rodH;
					var freq = 5.5 + 12 * ((Tloc - T_COLD) / 100);
					ax = bx + amp * Math.sin(simTime * freq + atomPhase[idx]);
					ay = by + amp * 0.7 * Math.cos(simTime * freq * 1.13 + atomPhase[idx]);
					col = tempColor(Tloc, 15, 120);
					D.dot(g, ax, ay, mat.metal ? 4.4 : 4.0, { color: col, fill: col, stroke: false });
				}
			}

			/* 金屬自由電子示意 */
			if (mat.metal) {
				g.save();
				g.fillStyle = '#222';
				for (i = 0; i < ELEC_N; i++) {
					var ex = rodX + elecX[i] * rodW;
					var ey = rodY + elecY[i] * rodH;
					g.beginPath();
					g.arc(ex, ey, 1.5, 0, TAU);
					g.fill();
				}
				g.restore();
			}

			/* 棒長 d 尺寸線 */
			var dimY = rodY + rodH + 18;
			D.dashed(g, rodX, rodY + rodH + 4, rodX, dimY + 4, { color: C.lineStrong, dash: [2, 3] });
			D.dashed(g, rodX + rodW, rodY + rodH + 4, rodX + rodW, dimY + 4, { color: C.lineStrong, dash: [2, 3] });
			D.arrow(g, W / 2, dimY, rodX + 2, dimY, { color: C.inkDim, width: 1, head: 5 });
			D.arrow(g, W / 2, dimY, rodX + rodW - 2, dimY, { color: C.inkDim, width: 1, head: 5 });
			D.label(g, 'd = ' + num(state.rodD, 2) + ' m', W / 2, dimY - 1, {
				size: 10, mono: true, color: C.ink, align: 'center', baseline: 'bottom', bg: C.paper0
			});

			/* 下方線性溫度分佈小圖 T(x) */
			var pTop = dimY + 22;
			var pH = Math.max(44, H - pTop - 22);
			if (pH >= 38) {
				D.frame(g, rodX, pTop, rodW, pH, { color: C.line, width: 1 });
				var yH = pTop + pH - ((TH - 15) / 110) * pH;
				var yC = pTop + pH - ((T_COLD - 15) / 110) * pH;
				D.line(g, rodX, yH, rodX + rodW, yC, { color: '#b83227', width: 1.8 });
				D.label(g, '穩態溫度分佈 T(x)', rodX + 6, pTop + 10, { size: 9.5, mono: true, color: C.inkFaint });
				D.label(g, '線性斜率 −ΔT/d = −' + num(state.dT / state.rodD, 1) + ' K/m', rodX + rodW - 6, pTop + 10, {
					size: 9.5, mono: true, color: C.inkDim, align: 'right'
				});
			}
		}

		/* ------------------------------------------------------------- 繪製：對流 */

		function drawConvection(g, W, H) {
			var padX = Math.max(32, W * 0.12);
			var bx = padX;
			var bw = Math.max(160, W - padX * 2);
			var by = 28;
			var bh = Math.max(120, H - 72);

			/* 畫布座標: y 向下, 所以物理 y=0(底) → by+bh, y=1(頂) → by */
			function pxOf(x) { return bx + x * bw; }
			function pyOf(y) { return by + (1 - y) * bh; }

			/* 燒杯底色 */
			g.save();
			g.fillStyle = 'rgba(52, 120, 178, 0.08)';
			g.fillRect(bx, by, bw, bh);
			g.restore();

			/* 解析流線 (ψ = const 等值線, 用參數追蹤或簡單網格等高線) */
			if (state.showStream) {
				g.save();
				g.strokeStyle = C.lineStrong;
				g.globalAlpha = 0.28;
				g.lineWidth = 1;
				for (var li = 0; li < STREAM_LEVELS.length; li++) {
					var c = STREAM_LEVELS[li];
					var a = Math.asin(c) / PI;
					var b = 1 - a;
					var steps = 40;
					g.beginPath();
					/* 上支 */
					for (var s = 0; s <= steps; s++) {
						var xx = a + (s / steps) * (b - a);
						var sv = clamp(c / Math.sin(PI * xx), -1, 1);
						var yy = 1 - Math.asin(sv) / PI;
						if (s === 0) g.moveTo(pxOf(xx), pyOf(yy));
						else g.lineTo(pxOf(xx), pyOf(yy));
					}
					/* 下支 */
					for (var s2 = steps; s2 >= 0; s2--) {
						var xx2 = a + (s2 / steps) * (b - a);
						var sv2 = clamp(c / Math.sin(PI * xx2), -1, 1);
						var yy2 = Math.asin(sv2) / PI;
						g.lineTo(pxOf(xx2), pyOf(yy2));
					}
					g.closePath();
					g.stroke();
				}
				g.restore();
			}

			/* 流體粒子 */
			for (var i = 0; i < CONV_N; i++) {
				var col = tempColor(cpT[i], 20, 68);
				D.dot(g, pxOf(cpX[i]), pyOf(cpY[i]), 3.1, { color: col, fill: col, stroke: false });
			}

			/* 方向提示箭頭 */
			D.arrow(g, pxOf(0.11), pyOf(0.32), pxOf(0.11), pyOf(0.70), { color: '#b83227', width: 1.6, head: 6 });
			D.label(g, '受熱上升', pxOf(0.13), pyOf(0.50), { size: 9.5, mono: true, color: '#b83227', bg: C.paper0 });
			D.arrow(g, pxOf(0.89), pyOf(0.70), pxOf(0.89), pyOf(0.32), { color: '#2c6496', width: 1.6, head: 6 });
			D.label(g, '冷卻下沉', pxOf(0.87), pyOf(0.50), { size: 9.5, mono: true, color: '#2c6496', align: 'right', bg: C.paper0 });

			/* 燒杯外框 */
			g.save();
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.8;
			g.beginPath();
			g.moveTo(bx, by);
			g.lineTo(bx, by + bh);
			g.lineTo(bx + bw, by + bh);
			g.lineTo(bx + bw, by);
			g.stroke();
			g.restore();

			/* 左側底部熱源 */
			var htrW = bw * 0.36;
			var glow = 0.35 + 0.65 * state.convPower;
			g.save();
			g.fillStyle = 'rgba(184, 50, 39, ' + glow.toFixed(2) + ')';
			g.fillRect(bx + 4, by + bh + 4, htrW, 12);
			g.strokeStyle = '#8f1d24';
			g.lineWidth = 1.2;
			g.strokeRect(bx + 4, by + bh + 4, htrW, 12);
			g.restore();
			D.label(g, '底部熱源', bx + 4 + htrW / 2, by + bh + 26, { size: 10, mono: true, color: '#b83227', align: 'center' });
			D.label(g, '液面散熱', bx + bw * 0.5, by - 11, { size: 10, mono: true, color: C.inkDim, align: 'center' });
		}

		/* ------------------------------------------------------------- 繪製：輻射 */

		function drawRadiation(g, W, H) {
			var sA = SURFACES[state.surfA];
			var sB = SURFACES[state.surfB];
			var topH = H * 0.56;
			var midX = W / 2;
			var cubeS = clamp(Math.min(W * 0.14, topH * 0.44), 42, 68);
			var cubeY = topH * 0.48 - cubeS / 2;

			D.label(g, '萊斯利立方體 · T = ' + Math.round(state.cubeT) + ' °C（' + num(state.cubeT + 273.15, 1) + ' K）', midX, 15, {
				size: 10.5, mono: true, color: C.ink, align: 'center'
			});

			/* 立方體主體 (左面 A, 右面 B) */
			g.save();
			g.fillStyle = 'rgba(184, 50, 39, 0.18)';
			g.fillRect(midX - cubeS / 2, cubeY, cubeS, cubeS);
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.2;
			g.strokeRect(midX - cubeS / 2, cubeY, cubeS, cubeS);
			/* 左面 A 色條 */
			g.fillStyle = sA.fill;
			g.fillRect(midX - cubeS / 2 - 5, cubeY, 7, cubeS);
			g.strokeStyle = sA.stroke;
			g.strokeRect(midX - cubeS / 2 - 5, cubeY, 7, cubeS);
			/* 右面 B 色條 */
			g.fillStyle = sB.fill;
			g.fillRect(midX + cubeS / 2 - 2, cubeY, 7, cubeS);
			g.strokeStyle = sB.stroke;
			g.strokeRect(midX + cubeS / 2 - 2, cubeY, 7, cubeS);
			g.restore();

			D.label(g, '熱水', midX, cubeY + cubeS / 2 - 6, { size: 9.5, mono: true, color: C.ink, align: 'center' });
			D.label(g, Math.round(state.cubeT) + '°C', midX, cubeY + cubeS / 2 + 8, { size: 10, mono: true, color: '#b83227', align: 'center' });
			D.label(g, 'A:' + sA.name, midX - cubeS / 2 - 4, cubeY + cubeS + 11, { size: 9.5, mono: true, color: C.ink, align: 'right' });
			D.label(g, 'B:' + sB.name, midX + cubeS / 2 + 4, cubeY + cubeS + 11, { size: 9.5, mono: true, color: C.ink, align: 'left' });

			/* 左右輻射波紋 (數量與不透明度隨 e 比例變化) */
			function drawWaves(dir, e) {
				var nRays = 3;
				var startX = midX + dir * (cubeS / 2 + 9);
				var maxLen = clamp(W * 0.16, 40, 86);
				var alpha = clamp(0.16 + 0.78 * e, 0.16, 0.94);
				g.save();
				g.strokeStyle = '#b83227';
				g.globalAlpha = alpha;
				g.lineWidth = 1.0 + 1.1 * e;
				for (var r = 0; r < nRays; r++) {
					var ry = cubeY + ((r + 0.5) / nRays) * cubeS;
					g.beginPath();
					var steps = 20;
					for (var k = 0; k <= steps; k++) {
						var u = k / steps;
						var wx = startX + dir * u * maxLen;
						var wy = ry + Math.sin(u * 16 - simTime * 7) * (2.5 + 1.5 * e);
						if (k === 0) g.moveTo(wx, wy);
						else g.lineTo(wx, wy);
					}
					g.stroke();
				}
				g.restore();
			}
			drawWaves(-1, sA.e);
			drawWaves(1, sB.e);

			/* 左右迷你溫度計曲線 */
			function drawMiniGraph(gx, gy, gw, gh, title, hist, curT, col) {
				D.frame(g, gx, gy, gw, gh, { color: C.line, width: 1 });
				D.label(g, title + ' ' + num(curT, 1) + '°C', gx + gw / 2, gy - 8, {
					size: 9.5, mono: true, color: col, align: 'center'
				});
				if (radHistLen > 1) {
					g.save();
					g.strokeStyle = col;
					g.lineWidth = 1.8;
					g.beginPath();
					for (var i = 0; i < radHistLen; i++) {
						var x = gx + (radHistT[i] / RAD_PLOT_T) * gw;
						var y = gy + gh - clamp((hist[i] - T_ENV_RAD) / 20, 0, 1) * (gh - 6) - 2;
						if (i === 0) g.moveTo(x, y);
						else g.lineTo(x, y);
					}
					g.stroke();
					g.restore();
				}
			}
			var mgW = clamp(W * 0.24, 72, 130);
			var mgH = clamp(topH * 0.48, 46, 72);
			var mgY = cubeY + cubeS / 2 - mgH / 2;
			drawMiniGraph(12, mgY, mgW, mgH, 'T_A', radHistA, state.thAT, '#b83227');
			drawMiniGraph(W - mgW - 12, mgY, mgW, mgH, 'T_B', radHistB, state.thBT, '#2c6496');

			/* --- 下方：真空瓶（保溫瓶）剖面示意圖 --- */
			var sepY = topH + 6;
			D.line(g, 12, sepY, W - 12, sepY, { color: C.line, width: 1 });
			D.label(g, '真空瓶（保溫瓶）剖面與阻熱機制', 14, sepY + 13, { size: 10, mono: true, color: C.inkDim });

			var fy = sepY + 26;
			var fh = Math.max(66, H - fy - 12);
			var fw = clamp(W * 0.22, 68, 108);
			var fx = Math.max(20, W * 0.08);
			var gapW = 8;

			g.save();
			/* 外殼 */
			g.fillStyle = C.paper2;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.4;
			g.fillRect(fx, fy + 10, fw, fh - 10);
			g.strokeRect(fx, fy + 10, fw, fh - 10);
			/* 真空夾層 */
			g.fillStyle = C.paper0;
			g.fillRect(fx + 3, fy + 12, fw - 6, fh - 16);
			/* 內層銀色反射壁 */
			g.fillStyle = '#dde3e8';
			g.strokeStyle = '#6c7782';
			g.lineWidth = 2;
			g.fillRect(fx + gapW + 2, fy + 12, fw - (gapW + 2) * 2, fh - gapW - 15);
			g.strokeRect(fx + gapW + 2, fy + 12, fw - (gapW + 2) * 2, fh - gapW - 15);
			/* 熱液 */
			g.fillStyle = 'rgba(184, 50, 39, 0.22)';
			g.fillRect(fx + gapW + 4, fy + fh * 0.36, fw - (gapW + 4) * 2, fh * 0.64 - gapW - 4);
			/* 瓶塞 */
			g.fillStyle = '#9c7853';
			g.strokeStyle = '#5c442c';
			g.lineWidth = 1.1;
			g.fillRect(fx + fw * 0.24, fy, fw * 0.52, 16);
			g.strokeRect(fx + fw * 0.24, fy, fw * 0.52, 16);
			g.restore();

			/* 標註線與文字 */
			var lx = fx + fw + 18;
			var rowH = fh / 3;
			function callout(tx, ty, labelY, text, color) {
				D.line(g, tx, ty, lx - 6, labelY, { color: color, width: 1 });
				D.dot(g, tx, ty, 2.2, { color: color, fill: color, stroke: false });
				D.label(g, text, lx, labelY, { size: 9.8, mono: false, color: C.ink });
			}
			callout(fx + fw * 0.72, fy + 8, fy + rowH * 0.4, '瓶塞（絕熱）：阻隔對流、蒸發與少量傳導', '#9c7853');
			callout(fx + fw - 5, fy + fh * 0.48, fy + rowH * 1.45, '真空夾層：無介質，阻隔傳導與對流', C.inkDim);
			callout(fx + fw - gapW - 2, fy + fh * 0.74, fy + rowH * 2.5, '銀色內壁：低發射率，減少熱輻射', '#b83227');
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			if (state.mode === 'cond') drawConduction(g, W, H);
			else if (state.mode === 'conv') drawConvection(g, W, H);
			else drawRadiation(g, W, H);
		}

		/* ------------------------------------------------------------ 動畫步進 */

		function stepSim(dt) {
			var i;
			if (state.mode === 'cond') {
				if (COND_MATS[state.matIdx].metal) {
					for (i = 0; i < ELEC_N; i++) {
						elecX[i] += elecV[i] * dt * (0.6 + state.dT / 100);
						if (elecX[i] > 0.98) elecX[i] -= 0.96;
					}
				}
			} else if (state.mode === 'conv' && !state.convPaused) {
				var spd = 0.08 + 0.16 * state.convPower;
				for (i = 0; i < CONV_N; i++) {
					var x0 = cpX[i], y0 = cpY[i];
					/* RK2 中點積分 */
					var u1 = flowU(x0, y0) * spd;
					var v1 = flowV(x0, y0) * spd;
					var xm = clamp(x0 + 0.5 * dt * u1, 0.02, 0.98);
					var ym = clamp(y0 + 0.5 * dt * v1, 0.02, 0.98);
					var u2 = flowU(xm, ym) * spd;
					var v2 = flowV(xm, ym) * spd;
					cpX[i] = clamp(x0 + dt * u2, 0.02, 0.98);
					cpY[i] = clamp(y0 + dt * v2, 0.02, 0.98);
					/* 局部溫度演化: 左下加熱、頂部/右側冷卻 */
					var T = cpT[i];
					if (cpY[i] < 0.14 && cpX[i] < 0.42) {
						T += (28 + 42 * state.convPower - T) * dt * 1.9;
					} else if (cpY[i] > 0.86 || cpX[i] > 0.86) {
						T += (20 - T) * dt * 0.95;
					} else {
						T += (34 - T) * dt * 0.08;
					}
					cpT[i] = clamp(T, 18, 72);
				}
			} else if (state.mode === 'rad') {
				if (state.radTime < RAD_PLOT_T) {
					state.radTime = Math.min(RAD_PLOT_T, state.radTime + dt);
					rebuildRadHist();
				}
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onDT() {
			state.dT = clamp(parseFloat(dTF.input.value), 10, 100);
			updateReadoutsAndTex(true);
			draw();
		}
		function onD() {
			state.rodD = clamp(parseFloat(dF.input.value), 0.1, 1.0);
			updateReadoutsAndTex(true);
			draw();
		}
		function onCP() {
			state.convPower = clamp(parseFloat(cpF.input.value), 0.2, 1.0);
			updateReadoutsAndTex(true);
			draw();
		}
		function onStream() {
			state.showStream = !state.showStream;
			streamBtn.textContent = state.showStream ? '流線：開' : '流線：關';
			streamBtn.classList.toggle('is-on', state.showStream);
			streamBtn.setAttribute('aria-pressed', state.showStream ? 'true' : 'false');
			draw();
		}
		function onConvPause() {
			state.convPaused = !state.convPaused;
			convPauseBtn.textContent = state.convPaused ? '繼續' : '暫停';
			convPauseBtn.classList.toggle('is-on', state.convPaused);
		}
		function onCubeT() {
			state.cubeT = clamp(parseFloat(cubeTF.input.value), 40, 100);
			resetRadCurve();
		}

		dTF.input.addEventListener('input', onDT);
		dF.input.addEventListener('input', onD);
		cpF.input.addEventListener('input', onCP);
		streamBtn.addEventListener('click', onStream);
		convPauseBtn.addEventListener('click', onConvPause);
		cubeTF.input.addEventListener('input', onCubeT);
		radResetBtn.addEventListener('click', resetRadCurve);

		var offResize = ctx.onResize(draw);

		/* 自檢: 傅立葉定律 + Stefan–Boltzmann 定律 + 流函數無散度 */
		(function selfCheck() {
			var worst = 0;
			var qDot = (401 * AREA_ROD * 60) / 0.4;
			worst = Math.max(worst, Math.abs(qDot - 12.03));
			var TK = 353.15;
			var pBlack = 0.95 * SIGMA * AREA_FACE * Math.pow(TK, 4);
			var pSilver = 0.05 * SIGMA * AREA_FACE * Math.pow(TK, 4);
			worst = Math.max(worst, Math.abs(pBlack / pSilver - 19.0));
			/* 數值檢查 ψ 無散: ∂u/∂x + ∂v/∂y = 0 */
			var eps = 1e-5;
			var div = (flowU(0.3 + eps, 0.7) - flowU(0.3 - eps, 0.7)) / (2 * eps) +
			          (flowV(0.3, 0.7 + eps) - flowV(0.3, 0.7 - eps)) / (2 * eps);
			worst = Math.max(worst, Math.abs(div));
			mount.setAttribute('data-ht-check', worst < 1e-6 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initCondParticles();
		initConvParticles();
		rebuildRadHist();
		setMode('cond');

		if (!ctx.reduced) {
			stopRaf = ctx.raf(function (dt, elapsed) {
				simTime = elapsed;
				stepSim(dt);
				updateReadoutsAndTex(false);
				draw();
			});
		}

		return {
			destroy: function () {
				if (stopRaf) stopRaf();
				dTF.input.removeEventListener('input', onDT);
				dF.input.removeEventListener('input', onD);
				cpF.input.removeEventListener('input', onCP);
				streamBtn.removeEventListener('click', onStream);
				convPauseBtn.removeEventListener('click', onConvPause);
				cubeTF.input.removeEventListener('input', onCubeT);
				radResetBtn.removeEventListener('click', resetRadCurve);
				offResize();
			}
		};
	});
})();
