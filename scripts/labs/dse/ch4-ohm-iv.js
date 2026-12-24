/**
 * ch4-ohm-iv.js — 04 I–V 特性與電阻率
 *
 * 分頁 A（元件 I–V）：歐姆導體、燈絲燈泡、二極管（延伸）、熱敏電阻（NTC），
 *   上方同步導線動畫對照傳統電流與電子流方向，下方即時繪出 I–V 曲線與割線 R = V/I。
 * 分頁 B（電阻絲電阻率）：銅、鋁、鎳鉻、石墨，導線外觀隨 l 與 √A 即時伸縮，
 *   並附電阻色帶與發熱示意。
 */
(function () {
	'use strict';

	window.DSELab.define('ohm-iv', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var POS_COL = '#c8372d';
		var NEG_COL = '#235f9e';
		var CURVE_N = 120;
		var CARRIER_N = 9;
		var NO_DASH = [];
		var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

		/* IEC 60062 色碼 */
		var BAND_COLS = ['#1a1a1a', '#7c4728', '#c8372d', '#e07a16', '#d8b41c', '#2e7d32', '#235f9e', '#6d3b8e', '#757575', '#d8d8d4'];
		var MULT_GOLD = '#b8942d';
		var MULT_SILVER = '#9ea4a8';

		var MATERIALS = {
			cu: { name: '銅', rho: 1.68e-8, color: '#b8734b', stroke: '#7d4a2d' },
			al: { name: '鋁', rho: 2.82e-8, color: '#a8b0b8', stroke: '#6c757d' },
			ni: { name: '鎳鉻', rho: 1.10e-6, color: '#7a7e85', stroke: '#45494f' },
			gr: { name: '石墨', rho: 1.00e-5, color: '#3b3e42', stroke: '#1f2226' }
		};
		var MAT_KEYS = ['cu', 'al', 'ni', 'gr'];

		var state = {
			tab: 'iv',         /* 'iv' | 'res' */
			comp: 'ohmic',     /* 'ohmic' | 'bulb' | 'diode' | 'ntc' */
			V: 6.0,
			mat: 'ni',
			len: 1.0,          /* m */
			area: 0.5          /* mm^2 */
		};

		var flowPhase = 0;
		var lastTexT = -1;
		var view = null;
		var curveX = new Float32Array(CURVE_N);
		var curveY = new Float32Array(CURVE_N);
		var matRes = new Float32Array(4);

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
			if (av >= 0.01 && av < 1000) return sign + av.toFixed(av >= 100 ? 1 : dg);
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
			if (av >= 0.01 && av < 1000) return sign + av.toFixed(av >= 100 ? 1 : dg);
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

		/* ------------------------------------------------------------ 物理模型 */

		function vBounds(comp) {
			if (comp === 'diode') return { min: -2.0, max: 0.85, step: 0.01, iMax: 1.55, iMin: -0.22 };
			return { min: -12, max: 12, step: 0.2, iMax: 1.4, iMin: -1.4 };
		}

		function currentAt(comp, V) {
			if (comp === 'ohmic') {
				return V / 10.0;
			}
			if (comp === 'bulb') {
				/* 燈絲升溫電阻增大：R(V) = 4.0 + 3.2 √|V| */
				return V / (4.0 + 3.2 * Math.sqrt(Math.abs(V)));
			}
			if (comp === 'diode') {
				/* 矽二極管近似：門檻 ~0.7 V，反向微漏 ~0.25 mA */
				return 0.00025 * (Math.exp(clamp(V, -3, 1.0) / 0.098) - 1);
			}
			/* NTC 熱敏電阻：隨 |V|（功率）升高電阻下降 */
			var rNtc = 6.0 + 24.0 / (1.0 + 0.04 * V * V);
			return V / rNtc;
		}

		function wireResistance(rho, lenM, areaMm2) {
			return (rho * lenM) / (areaMm2 * 1e-6);
		}

		function colorBands(R) {
			/* 回傳 4 色碼陣列（僅在 0.1 Ω .. 99 MΩ 有效顯示） */
			if (!(R > 0) || R < 0.01) return null;
			var exp = Math.floor(Math.log(R) / Math.LN10);
			var sig = R / Math.pow(10, exp);
			if (sig >= 9.95) { sig /= 10; exp += 1; }
			var two = Math.round(sig * 10);
			var d1 = Math.floor(two / 10);
			var d2 = two % 10;
			var multExp = exp - 1;
			var multCol = MULT_GOLD;
			if (multExp >= 0 && multExp <= 9) multCol = BAND_COLS[multExp];
			else if (multExp === -1) multCol = MULT_GOLD;
			else if (multExp === -2) multCol = MULT_SILVER;
			return [BAND_COLS[clamp(d1, 0, 9)], BAND_COLS[clamp(d2, 0, 9)], multCol, MULT_GOLD];
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', 'I–V 特性與電阻率實驗：對照元件 I–V 曲線與導線內傳統電流及電子流，或調整電阻絲長度截面積與材料');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '切換分頁比較 I–V 特性與電阻絲電阻率'));
		stage.appendChild(wrap);

		var legend = mk('div', 'es-legend');
		var lConv = mk('span', 'es-legend__item');
		lConv.appendChild(mk('span', 'es-swatch es-swatch--pos'));
		lConv.appendChild(mk('span', '', '傳統電流 I (+ → −)'));
		var lElec = mk('span', 'es-legend__item');
		lElec.appendChild(mk('span', 'es-swatch es-swatch--neg'));
		lElec.appendChild(mk('span', '', '電子流 e⁻ (− → +)'));
		legend.appendChild(lConv);
		legend.appendChild(lElec);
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

		var gTab = fieldGroup('分頁');
		var segTab = mk('div', 'dl-seg');
		var btnTabIV = mk('button', 'dl-btn is-on', '元件 I–V');
		btnTabIV.type = 'button';
		btnTabIV.setAttribute('aria-pressed', 'true');
		var btnTabRes = mk('button', 'dl-btn', '電阻絲電阻率');
		btnTabRes.type = 'button';
		btnTabRes.setAttribute('aria-pressed', 'false');
		segTab.appendChild(btnTabIV);
		segTab.appendChild(btnTabRes);
		gTab.appendChild(segTab);

		/* 分頁 A 控制 */
		var gComp = fieldGroup('元件選擇');
		var segComp = mk('div', 'dl-seg');
		var compBtns = {
			ohmic: mk('button', 'dl-btn is-on', '歐姆導體'),
			bulb: mk('button', 'dl-btn', '燈絲燈泡'),
			diode: mk('button', 'dl-btn'),
			ntc: mk('button', 'dl-btn', '熱敏 NTC')
		};
		compBtns.ohmic.type = 'button';
		compBtns.bulb.type = 'button';
		compBtns.diode.type = 'button';
		compBtns.diode.appendChild(mk('span', '', '二極管'));
		compBtns.diode.appendChild(mk('span', 'es-tag-ext', '延伸'));
		compBtns.ntc.type = 'button';
		segComp.appendChild(compBtns.ohmic);
		segComp.appendChild(compBtns.bulb);
		segComp.appendChild(compBtns.diode);
		segComp.appendChild(compBtns.ntc);
		gComp.appendChild(segComp);
		var vF = sliderField(gComp, 'oi-v', '電壓 V', -12, 12, 0.2, state.V);

		/* 分頁 B 控制 */
		var gRes = fieldGroup('材料與尺寸');
		gRes.classList.add('es-hide');
		var segMat = mk('div', 'dl-seg');
		var matBtns = {};
		for (var mi = 0; mi < MAT_KEYS.length; mi++) {
			var mkKey = MAT_KEYS[mi];
			var mb = mk('button', 'dl-btn', MATERIALS[mkKey].name);
			mb.type = 'button';
			segMat.appendChild(mb);
			matBtns[mkKey] = mb;
		}
		gRes.appendChild(segMat);
		var lF = sliderField(gRes, 'oi-l', '長度 l', 0.2, 2.0, 0.05, state.len);
		var aF = sliderField(gRes, 'oi-a', '截面積 A', 0.1, 2.0, 0.05, state.area);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', derived ? 'dl-readout__v is-derived' : 'dl-readout__v', '—');
			box.appendChild(val);
			readouts.appendChild(box);
			return { k: box.firstChild, v: val };
		}
		var out1 = readout('V (V)', false);
		var out2 = readout('I (A)', true);
		var out3 = readout('R = V/I (Ω)', true);
		var out4 = readout('P = VI (W)', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex', '');
		row1.appendChild(tex1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex', '');
		var subBox = mk('p', 'dl-live__sub', '—');
		row2.appendChild(tex2);
		row2.appendChild(subBox);
		live.appendChild(row1);
		live.appendChild(row2);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '非歐姆元件的電阻定義為 R = V/I（原點割線斜率倒數），並非切線斜率倒數。載流子移動速度與 |I| 成正比，方向僅作教學示意。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停載流子動畫。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ------------------------------------------------------------ 繪製分頁 A */

		function drawIVTab(g, W, H) {
			var b = vBounds(state.comp);
			var V = clamp(state.V, b.min, b.max);
			var I = currentAt(state.comp, V);
			var P = Math.abs(V * I);

			/* 上半導線動畫 */
			var wTop = 14;
			var wH = Math.max(46, H * 0.23);
			var wX = Math.max(36, W * 0.11);
			var wW = Math.max(120, W - wX * 2);
			var wCy = wTop + wH * 0.5;
			var tubeH = Math.min(34, wH * 0.64);
			var tubeTop = wCy - tubeH * 0.5;

			/* 若發熱元件（燈泡/NTC），在導線後加上溫和發熱暈 */
			if ((state.comp === 'bulb' || state.comp === 'ntc') && P > 0.2) {
				var heat = clamp(P / 12, 0, 1);
				g.save();
				g.fillStyle = 'rgba(224, 122, 22, ' + (heat * 0.26).toFixed(3) + ')';
				g.fillRect(wX - 4, tubeTop - 6, wW + 8, tubeH + 12);
				g.restore();
			}

			/* 導線管 */
			g.save();
			g.fillStyle = C.paper1;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.2;
			g.fillRect(wX, tubeTop, wW, tubeH);
			g.strokeRect(wX + 0.5, tubeTop + 0.5, wW - 1, tubeH - 1);
			g.restore();

			/* 端點極性 */
			var leftPos = V >= 0;
			var leftCol = V === 0 ? C.inkFaint : (leftPos ? POS_COL : NEG_COL);
			var rightCol = V === 0 ? C.inkFaint : (leftPos ? NEG_COL : POS_COL);
			D.dot(g, wX - 14, wCy, 9, { color: leftCol, fill: leftCol, stroke: false });
			D.label(g, V === 0 ? '0' : (leftPos ? '+' : '−'), wX - 14, wCy + 0.5, { size: 10.5, mono: true, color: '#ffffff', align: 'center' });
			D.dot(g, wX + wW + 14, wCy, 9, { color: rightCol, fill: rightCol, stroke: false });
			D.label(g, V === 0 ? '0' : (leftPos ? '−' : '+'), wX + wW + 14, wCy + 0.5, { size: 10.5, mono: true, color: '#ffffff', align: 'center' });

			/* 上排：傳統電流 I（紅），下排：電子流 e-（藍，反向） */
			var yConv = wCy - tubeH * 0.23;
			var yElec = wCy + tubeH * 0.23;
			var dir = I >= 0 ? 1 : -1;
			var i, frac, pxC, pxE;

			for (i = 0; i < CARRIER_N; i++) {
				frac = (i / CARRIER_N + (dir * flowPhase)) % 1;
				if (frac < 0) frac += 1;
				pxC = wX + 8 + frac * (wW - 16);
				D.dot(g, pxC, yConv, 3.0, { color: POS_COL, fill: POS_COL, stroke: false });

				frac = (i / CARRIER_N - (dir * flowPhase)) % 1;
				if (frac < 0) frac += 1;
				pxE = wX + 8 + frac * (wW - 16);
				D.dot(g, pxE, yElec, 3.0, { color: NEG_COL, fill: NEG_COL, stroke: false });
			}

			if (Math.abs(I) > 0.002) {
				var axMid = wX + wW * 0.5;
				D.arrow(g, axMid - dir * 16, tubeTop - 7, axMid + dir * 16, tubeTop - 7, { color: POS_COL, width: 1.2, head: 4.5 });
				D.label(g, 'I 傳統', axMid + dir * 22, tubeTop - 7, { size: 9, mono: true, color: POS_COL, align: dir > 0 ? 'left' : 'right' });
				D.arrow(g, axMid + dir * 16, tubeTop + tubeH + 8, axMid - dir * 16, tubeTop + tubeH + 8, { color: NEG_COL, width: 1.2, head: 4.5 });
				D.label(g, 'e⁻ 電子流', axMid - dir * 22, tubeTop + tubeH + 8, { size: 9, mono: true, color: NEG_COL, align: dir > 0 ? 'right' : 'left' });
			} else {
				D.label(g, 'I ≈ 0（無淨流動）', wX + wW * 0.5, tubeTop + tubeH + 8, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });
			}

			/* 下半 I–V 圖 */
			var pX = Math.max(44, W * 0.11);
			var pY = wTop + wH + 18;
			var pW = Math.max(90, W - pX - 18);
			var pH = Math.max(66, H - pY - 26);

			D.frame(g, pX, pY, pW, pH, { color: C.line, width: 1 });
			D.grid(g, pX, pY, pW, pH, Math.max(28, pW / 8), { color: C.line, width: 0.4 });

			function mapX(vVal) { return pX + ((vVal - b.min) / (b.max - b.min)) * pW; }
			function mapY(iVal) { return pY + pH - ((iVal - b.iMin) / (b.iMax - b.iMin)) * pH; }

			var ox = mapX(0);
			var oy = mapY(0);
			D.line(g, pX, oy, pX + pW, oy, { color: C.lineStrong, width: 1.1 });
			D.line(g, ox, pY, ox, pY + pH, { color: C.lineStrong, width: 1.1 });
			D.label(g, 'V (V)', pX + pW - 4, oy + 11, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });
			D.label(g, 'I (A)', ox + 6, pY + 9, { size: 9.5, mono: true, color: C.inkDim, align: 'left' });

			/* 軸端刻度 */
			D.label(g, b.min.toFixed(b.max < 2 ? 1 : 0), pX + 3, oy + 11, { size: 8.5, mono: true, color: C.inkFaint, align: 'left' });
			D.label(g, b.max.toFixed(b.max < 2 ? 2 : 0), pX + pW - 3, oy - 7, { size: 8.5, mono: true, color: C.inkFaint, align: 'right' });
			D.label(g, b.iMax.toFixed(1), pX - 4, pY + 5, { size: 8.5, mono: true, color: C.inkFaint, align: 'right' });
			D.label(g, b.iMin.toFixed(1), pX - 4, pY + pH - 2, { size: 8.5, mono: true, color: C.inkFaint, align: 'right' });

			/* 二極管 0.7 V 門檻標線 */
			if (state.comp === 'diode') {
				var tx07 = mapX(0.7);
				D.dashed(g, tx07, pY, tx07, pY + pH, { color: C.inkFaint, dash: [3, 3] });
				D.label(g, '≈0.7 V', tx07 - 4, pY + 18, { size: 9, mono: true, color: C.inkDim, align: 'right', bg: C.paper0, pad: 2 });
			}

			/* I–V 曲線 */
			g.save();
			g.beginPath();
			g.rect(pX + 0.5, pY + 0.5, pW - 1, pH - 1);
			g.clip();
			var sv, si;
			for (i = 0; i < CURVE_N; i++) {
				sv = b.min + (i / (CURVE_N - 1)) * (b.max - b.min);
				si = currentAt(state.comp, sv);
				curveX[i] = mapX(sv);
				curveY[i] = mapY(si);
			}
			g.strokeStyle = C.ink;
			g.lineWidth = 1.9;
			g.lineJoin = 'round';
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (i = 0; i < CURVE_N; i++) {
				if (i === 0) g.moveTo(curveX[i], curveY[i]);
				else g.lineTo(curveX[i], curveY[i]);
			}
			g.stroke();

			/* 原點到當前點割線（R = V/I） */
			var sx = mapX(V);
			var sy = mapY(I);
			D.dashed(g, ox, oy, sx, sy, { color: C.accent, width: 1.2, dash: [4, 3] });
			D.dashed(g, sx, sy, sx, oy, { color: C.inkFaint, width: 0.9, dash: [2, 3] });
			D.dashed(g, ox, sy, sx, sy, { color: C.inkFaint, width: 0.9, dash: [2, 3] });
			D.dot(g, sx, sy, 4.5, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1.3 });
			g.restore();

			/* 曲線標題 */
			var cTitle = state.comp === 'ohmic' ? '歐姆導體（R = 10 Ω）'
				: state.comp === 'bulb' ? '燈絲燈泡（非線性，R 隨 |V| 上升）'
				: state.comp === 'diode' ? '矽二極管（延伸，反向微漏 ~0.25 mA）'
				: '熱敏電阻 NTC（R 隨發熱下降）';
			D.label(g, cTitle, pX + 6, pY + 10, { size: 9.5, mono: true, color: C.inkDim, bg: C.paper0, pad: 2 });
		}

		/* ------------------------------------------------------------ 繪製分頁 B */

		function drawResTab(g, W, H) {
			var mat = MATERIALS[state.mat];
			var R = wireResistance(mat.rho, state.len, state.area);
			var P6 = Math.min(200, 36 / Math.max(0.05, R)); /* 若接 6 V 的發熱示意 */

			var cx = W * 0.5;
			var wireCy = H * 0.32;
			var maxLenPx = Math.max(120, W * 0.68);
			var lenPx = clamp((state.len / 2.0) * maxLenPx, maxLenPx * 0.14, maxLenPx);
			/* 直徑 ∝ √A */
			var maxRad = Math.min(26, H * 0.11);
			var radPx = clamp(Math.sqrt(state.area / 2.0) * maxRad, 5, maxRad);
			var x0 = cx - lenPx * 0.5;
			var x1 = cx + lenPx * 0.5;

			/* 發熱光暈示意（接 6 V 時） */
			var heat = clamp(Math.log(1 + P6) / Math.log(1 + 120), 0, 1);
			if (heat > 0.08) {
				g.save();
				g.fillStyle = 'rgba(224, 96, 22, ' + (heat * 0.25).toFixed(3) + ')';
				g.fillRect(x0 - 6, wireCy - radPx - 10, lenPx + 12, radPx * 2 + 20);
				g.restore();
			}

			/* 圓柱導線本體 */
			g.save();
			g.fillStyle = mat.color;
			g.strokeStyle = mat.stroke;
			g.lineWidth = 1.4;
			g.beginPath();
			g.rect(x0, wireCy - radPx, lenPx, radPx * 2);
			g.fill();
			g.stroke();

			/* 左右端面橢圓 */
			var exR = Math.max(3, radPx * 0.36);
			g.beginPath();
			g.ellipse(x0, wireCy, exR, radPx, 0, 0, Math.PI * 2);
			g.fill();
			g.stroke();
			g.fillStyle = C.paper2;
			g.beginPath();
			g.ellipse(x1, wireCy, exR, radPx, 0, 0, Math.PI * 2);
			g.fill();
			g.stroke();
			g.restore();

			/* 長度 l 尺寸線 */
			var dimY = wireCy - radPx - 18;
			D.dashed(g, x0, wireCy - radPx, x0, dimY - 4, { color: C.line, dash: [2, 2] });
			D.dashed(g, x1, wireCy - radPx, x1, dimY - 4, { color: C.line, dash: [2, 2] });
			D.arrow(g, cx, dimY, x0 + 1, dimY, { color: C.inkDim, width: 1, head: 4.5 });
			D.arrow(g, cx, dimY, x1 - 1, dimY, { color: C.inkDim, width: 1, head: 4.5 });
			D.label(g, 'l = ' + state.len.toFixed(2) + ' m', cx, dimY - 1, {
				size: 10, mono: true, color: C.ink, align: 'center', baseline: 'bottom', bg: C.paper0, pad: 2
			});

			/* 截面積 A 標示 */
			D.label(g, 'A = ' + state.area.toFixed(2) + ' mm²', x1 + exR + 10, wireCy, {
				size: 9.5, mono: true, color: C.inkDim, align: 'left', bg: C.paper0, pad: 2
			});
			D.label(g, mat.name + '  R = ' + fmtSci(R, 2) + ' Ω（示意：若接 6 V 發熱）', cx, wireCy + radPx + 18, {
				size: 10, mono: true, color: C.inkDim, align: 'center'
			});

			/* 色帶電阻示意晶片 */
			var chipW = Math.min(120, W * 0.34);
			var chipH = 22;
			var chipX = cx - chipW * 0.5;
			var chipY = H * 0.52;
			var bands = colorBands(R);
			D.line(g, chipX - 24, chipY + chipH * 0.5, chipX + chipW + 24, chipY + chipH * 0.5, { color: C.inkFaint, width: 1.8 });
			g.save();
			g.fillStyle = '#d9c8a9';
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.2;
			g.fillRect(chipX, chipY, chipW, chipH);
			g.strokeRect(chipX + 0.5, chipY + 0.5, chipW - 1, chipH - 1);
			if (bands) {
				var bPos = [0.2, 0.36, 0.52, 0.78];
				for (var bi = 0; bi < 4; bi++) {
					g.fillStyle = bands[bi];
					g.fillRect(chipX + chipW * bPos[bi], chipY + 1, 7, chipH - 2);
				}
			}
			g.restore();
			D.label(g, bands ? '色碼示意（近似 2 位有效數字）' : '阻值低於 0.01 Ω 色碼範圍', cx, chipY + chipH + 10, {
				size: 9, mono: true, color: C.inkFaint, align: 'center'
			});

			/* 底部：四種材料在當前 l、A 下之對數阻值條形對照 */
			var barTop = H * 0.70;
			var barH = Math.max(48, H - barTop - 28);
			var bX = Math.max(54, W * 0.14);
			var bW = Math.max(100, W - bX - 24);
			var rowH = barH / 4;
			var logMin = -3;
			var logMax = 2.5;
			var i, k, rv, tBar, yRow;

			for (i = 0; i < 4; i++) {
				k = MAT_KEYS[i];
				rv = wireResistance(MATERIALS[k].rho, state.len, state.area);
				matRes[i] = rv;
				yRow = barTop + i * rowH;
				tBar = clamp((Math.log(Math.max(rv, 1e-4)) / Math.LN10 - logMin) / (logMax - logMin), 0.04, 1);

				D.label(g, MATERIALS[k].name, bX - 8, yRow + rowH * 0.45, {
					size: 9.5, mono: true, color: k === state.mat ? C.accent : C.inkDim, align: 'right'
				});
				g.save();
				g.fillStyle = k === state.mat ? C.accent : C.lineStrong;
				g.fillRect(bX, yRow + 2, tBar * bW, Math.max(5, rowH - 6));
				g.restore();
				D.label(g, fmtSci(rv, 2) + ' Ω', bX + tBar * bW + 5, yRow + rowH * 0.45, {
					size: 9, mono: true, color: k === state.mat ? C.accent : C.inkFaint, align: 'left'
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

			if (state.tab === 'iv') drawIVTab(g, W, H);
			else drawResTab(g, W, H);
		}

		/* ------------------------------------------------------------ 同步 */

		function syncUI() {
			var isIV = state.tab === 'iv';
			btnTabIV.classList.toggle('is-on', isIV);
			btnTabIV.setAttribute('aria-pressed', isIV ? 'true' : 'false');
			btnTabRes.classList.toggle('is-on', !isIV);
			btnTabRes.setAttribute('aria-pressed', !isIV ? 'true' : 'false');

			gComp.classList.toggle('es-hide', !isIV);
			gRes.classList.toggle('es-hide', isIV);
			legend.classList.toggle('es-hide', !isIV);

			var k;
			for (k in compBtns) {
				if (Object.prototype.hasOwnProperty.call(compBtns, k)) {
					compBtns[k].classList.toggle('is-on', state.comp === k);
					compBtns[k].setAttribute('aria-pressed', state.comp === k ? 'true' : 'false');
				}
			}
			for (k in matBtns) {
				if (Object.prototype.hasOwnProperty.call(matBtns, k)) {
					matBtns[k].classList.toggle('is-on', state.mat === k);
					matBtns[k].setAttribute('aria-pressed', state.mat === k ? 'true' : 'false');
				}
			}

			var b = vBounds(state.comp);
			vF.input.min = String(b.min);
			vF.input.max = String(b.max);
			vF.input.step = String(b.step);
			state.V = clamp(state.V, b.min, b.max);
			vF.input.value = String(state.V);
		}

		function syncReadouts(redraw) {
			if (state.tab === 'iv') {
				var b = vBounds(state.comp);
				var V = clamp(state.V, b.min, b.max);
				var I = currentAt(state.comp, V);
				var R = Math.abs(I) > 1e-6 ? Math.abs(V / I) : Infinity;
				var P = Math.abs(V * I);

				vF.out.textContent = V.toFixed(b.max < 2 ? 2 : 1) + ' V';
				out1.k.textContent = 'V (V)';
				out1.v.textContent = V.toFixed(b.max < 2 ? 2 : 1);
				out2.k.textContent = 'I (A)';
				out2.v.textContent = Math.abs(I) < 0.01 && I !== 0 ? fmtSci(I, 2) : I.toFixed(3);
				out3.k.textContent = 'R = V/I (Ω)';
				out3.v.textContent = isFinite(R) ? (R > 999 ? fmtSci(R, 2) : R.toFixed(2)) : '∞';
				out4.k.textContent = 'P = VI (W)';
				out4.v.textContent = P < 0.01 && P !== 0 ? fmtSci(P, 2) : P.toFixed(2);

				var rTex = isFinite(R) ? (R > 999 ? fmtTexSci(R, 2) : R.toFixed(2)) : '\\infty';
				renderTex(tex1, 'V = IR \\Rightarrow ' + V.toFixed(b.max < 2 ? 2 : 1) + ' = (' + fmtTexSci(I, 2) + ')(' + rTex + ')', false);
				renderTex(tex2, 'I = \\frac{Q}{t} \\Rightarrow Q = ' + fmtTexSci(Math.abs(I), 2) + '\\,\\text{C/s}', false);
				subBox.textContent = state.comp === 'ohmic'
					? '歐姆導體：I ∝ V，R 恆定 10 Ω'
					: '非歐姆元件：R = V/I 取原點割線，非切線斜率';
			} else {
				var mat = MATERIALS[state.mat];
				var Rw = wireResistance(mat.rho, state.len, state.area);
				lF.out.textContent = state.len.toFixed(2) + ' m';
				aF.out.textContent = state.area.toFixed(2) + ' mm²';

				out1.k.textContent = 'ρ (Ω·m)';
				out1.v.textContent = fmtSci(mat.rho, 2);
				out2.k.textContent = 'l (m)';
				out2.v.textContent = state.len.toFixed(2);
				out3.k.textContent = 'A (mm²)';
				out3.v.textContent = state.area.toFixed(2);
				out4.k.textContent = 'R (Ω)';
				out4.v.textContent = fmtSci(Rw, 2);

				renderTex(tex1, 'R = \\frac{\\rho l}{A} = \\frac{(' + fmtTexSci(mat.rho, 2) + ')(' + state.len.toFixed(2) + ')}{' + state.area.toFixed(2) + '\\times 10^{-6}}', false);
				renderTex(tex2, 'R = ' + fmtTexSci(Rw, 2) + '\\,\\Omega', false);
				subBox.textContent = 'l 加倍 → R 加倍；A 加倍 → R 減半';
			}
			if (redraw !== false) draw();
		}

		/* ------------------------------------------------------------ 事件 */

		function onTabIV() { state.tab = 'iv'; syncUI(); syncReadouts(); }
		function onTabRes() { state.tab = 'res'; syncUI(); syncReadouts(); }

		function selectComp(c) {
			state.comp = c;
			state.V = c === 'diode' ? 0.72 : 6.0;
			syncUI();
			syncReadouts();
		}
		var onCompOhmic = function () { selectComp('ohmic'); };
		var onCompBulb = function () { selectComp('bulb'); };
		var onCompDiode = function () { selectComp('diode'); };
		var onCompNtc = function () { selectComp('ntc'); };

		function selectMat(m) {
			state.mat = m;
			syncUI();
			syncReadouts();
		}
		var onMatCu = function () { selectMat('cu'); };
		var onMatAl = function () { selectMat('al'); };
		var onMatNi = function () { selectMat('ni'); };
		var onMatGr = function () { selectMat('gr'); };

		var onV = function () { state.V = parseFloat(vF.input.value); syncReadouts(); };
		var onL = function () { state.len = parseFloat(lF.input.value); syncReadouts(); };
		var onA = function () { state.area = parseFloat(aF.input.value); syncReadouts(); };

		btnTabIV.addEventListener('click', onTabIV);
		btnTabRes.addEventListener('click', onTabRes);
		compBtns.ohmic.addEventListener('click', onCompOhmic);
		compBtns.bulb.addEventListener('click', onCompBulb);
		compBtns.diode.addEventListener('click', onCompDiode);
		compBtns.ntc.addEventListener('click', onCompNtc);
		matBtns.cu.addEventListener('click', onMatCu);
		matBtns.al.addEventListener('click', onMatAl);
		matBtns.ni.addEventListener('click', onMatNi);
		matBtns.gr.addEventListener('click', onMatGr);
		vF.input.addEventListener('input', onV);
		lF.input.addEventListener('input', onL);
		aF.input.addEventListener('input', onA);

		var offResize = ctx.onResize(draw);

		/* 自檢：歐姆 10 Ω 在 6 V → 0.6 A；鎳鉻 l = 1.0 m、A = 0.5 mm² → 2.2 Ω */
		(function selfCheck() {
			var i6 = currentAt('ohmic', 6.0);
			var rNi = wireResistance(MATERIALS.ni.rho, 1.0, 0.5);
			var worst = Math.max(Math.abs(i6 - 0.6), Math.abs(rNi - 2.2));
			mount.setAttribute('data-oi-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI();
		syncReadouts(false);

		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt, elapsed) {
				if (state.tab === 'iv') {
					var I = currentAt(state.comp, state.V);
					var speed = Math.min(0.65, Math.abs(I) * 0.38);
					flowPhase = (flowPhase + dt * speed) % 1;
					if (elapsed - lastTexT >= 0.1) lastTexT = elapsed;
					draw();
				}
			});
		}

		return {
			destroy: function () {
				btnTabIV.removeEventListener('click', onTabIV);
				btnTabRes.removeEventListener('click', onTabRes);
				compBtns.ohmic.removeEventListener('click', onCompOhmic);
				compBtns.bulb.removeEventListener('click', onCompBulb);
				compBtns.diode.removeEventListener('click', onCompDiode);
				compBtns.ntc.removeEventListener('click', onCompNtc);
				matBtns.cu.removeEventListener('click', onMatCu);
				matBtns.al.removeEventListener('click', onMatAl);
				matBtns.ni.removeEventListener('click', onMatNi);
				matBtns.gr.removeEventListener('click', onMatGr);
				vF.input.removeEventListener('input', onV);
				lF.input.removeEventListener('input', onL);
				aF.input.removeEventListener('input', onA);
				offResize();
			}
		};
	});
})();
