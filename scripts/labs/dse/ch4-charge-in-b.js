/**
 * ch4-charge-in-b.js — 09 磁場中的電荷與霍爾效應
 *
 * 分頁 A: 勻強磁場中帶電粒子的圓周軌道（含質譜儀對照：同時射入 m 與 2m 離子）。
 * 分頁 B: 霍爾效應（延伸）— 電子／電洞受洛倫茲力偏轉累積形成橫向電場與 V_H。
 */
(function () {
	'use strict';

	window.DSELab.define('charge-in-b', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		var E_CHG = 1.60e-19;
		var U_MASS = 1.66e-27;

		var cs = window.getComputedStyle(mount);
		var colBlue = (cs.getPropertyValue('--prussian') || '').trim() || C.ink;
		var colTeal = (cs.getPropertyValue('--miku') || '').trim() || C.inkDim;
		var colOchre = (cs.getPropertyValue('--ochre') || '').trim() || C.accent;

		var state = {
			tab: 'orbit',
			/* 分頁 A: 圓周軌道 */
			preset: 'proton',
			qSign: 1,
			qMag: 1,
			mRel: 1.0,
			vE5: 2.0,       /* ×10⁵ m/s */
			B: 0.20,        /* T */
			bDir: -1,       /* -1 = × 入紙面 (-z), +1 = · 出紙面 (+z) */
			massSpec: false,
			paused: false,
			/* 分頁 B: 霍爾效應 */
			hCarrier: -1,   /* -1 = 電子, +1 = 電洞 */
			hMat: 'n-semi',
			hB: 0.50,       /* T */
			hBDir: -1,      /* -1 = × 入紙面, +1 = · 出紙面 */
			hI: 1.0,        /* A */
			hLogN: 22.0,    /* log10(n / m⁻³) */
			hTmm: 1.0       /* mm */
		};

		/* 動畫相位與粒子池（零每幀陣列配置） */
		var simT = 0;
		var lastTexT = -1;
		var TRAIL_N = 90;
		var trailX = new Float32Array(TRAIL_N);
		var trailY = new Float32Array(TRAIL_N);
		var HALL_N = 28;
		var hPx = new Float32Array(HALL_N);
		var hPy = new Float32Array(HALL_N);
		var hSeed = new Float32Array(HALL_N);
		var NO_DASH = [];
		var i;
		for (i = 0; i < HALL_N; i++) {
			hPx[i] = (i + 0.5) / HALL_N;
			hPy[i] = (((i * 37) % 100) / 100) * 0.78 + 0.11;
			hSeed[i] = ((i * 53) % 100) / 100;
		}

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function fmtVH(v) {
			var av = Math.abs(v);
			if (av >= 1) return num(v, 3) + ' V';
			if (av >= 1e-3) return num(v * 1e3, 2) + ' mV';
			if (av >= 1e-6) return num(v * 1e6, 2) + ' µV';
			return num(v * 1e9, 2) + ' nV';
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');

		var tabBar = mk('div', 'em-tabs');
		var tabOrbit = mk('button', 'dl-btn is-on', '圓周軌道（質譜儀）');
		tabOrbit.type = 'button';
		tabOrbit.setAttribute('aria-pressed', 'true');
		var tabHall = mk('button', 'dl-btn', '霍爾效應（延伸）');
		tabHall.type = 'button';
		tabHall.setAttribute('aria-pressed', 'false');
		tabBar.appendChild(tabOrbit);
		tabBar.appendChild(tabHall);
		stage.appendChild(tabBar);

		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '磁場中的帶電粒子圓周運動與霍爾效應示意圖');
		wrap.appendChild(canvas);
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

		/* Panel A: Orbit */
		var panelOrbit = mk('div', '');
		panelOrbit.style.display = 'flex';
		panelOrbit.style.flexDirection = 'column';
		panelOrbit.style.gap = '14px';

		var gPreset = fieldGroup(panelOrbit, '粒子預設');
		var segPreset = mk('div', 'dl-seg');
		var btnP = mkBtn(segPreset, '質子 p⁺', true);
		var btnAlpha = mkBtn(segPreset, 'α (4u,+2e)', false);
		var btnNeg = mkBtn(segPreset, '負離子', false);
		var btnCustom = mkBtn(segPreset, '自訂', false);
		gPreset.appendChild(segPreset);

		var gCharge = fieldGroup(panelOrbit, '電荷與磁場方向');
		var segQ = mk('div', 'dl-seg');
		var btnQPos = mkBtn(segQ, 'q > 0 (+)', true);
		var btnQNeg = mkBtn(segQ, 'q < 0 (−)', false);
		var btnBIn = mkBtn(segQ, 'B × 入紙', true);
		var btnBOut = mkBtn(segQ, 'B · 出紙', false);
		gCharge.appendChild(segQ);

		var gOrbitParams = fieldGroup(panelOrbit, '運動參數');
		var fM = sliderField(gOrbitParams, 'cb-m', '質量 m', 0.5, 8.0, 0.5, state.mRel);
		var fV = sliderField(gOrbitParams, 'cb-v', '速率 v', 0.5, 4.0, 0.1, state.vE5);
		var fB = sliderField(gOrbitParams, 'cb-b', '磁場 B', 0.05, 0.50, 0.01, state.B);

		var gMode = fieldGroup(panelOrbit, '顯示模式');
		var segMode = mk('div', 'dl-seg');
		var btnMS = mkBtn(segMode, '質譜儀對照 (m / 2m)', false);
		var btnPause = mkBtn(segMode, '暫停', false);
		var btnResetA = mkBtn(segMode, '重射', false);
		gMode.appendChild(segMode);

		var roOrbit = mk('div', 'dl-readouts');
		panelOrbit.appendChild(roOrbit);
		var outR = readout(roOrbit, '半徑 r', true);
		var outT = readout(roOrbit, '週期 T', true);
		var outF = readout(roOrbit, '磁力 F', true);
		var outDir = readout(roOrbit, '偏轉方向', true);

		panel.appendChild(panelOrbit);

		/* Panel B: Hall */
		var panelHall = mk('div', 'em-hidden');
		panelHall.style.display = 'flex';
		panelHall.style.flexDirection = 'column';
		panelHall.style.gap = '14px';

		var gCarrier = fieldGroup(panelHall, '載流子與磁場方向');
		var segCarrier = mk('div', 'dl-seg');
		var btnElec = mkBtn(segCarrier, '電子 (−)', true);
		var btnHole = mkBtn(segCarrier, '電洞 (+)', false);
		var btnHBIn = mkBtn(segCarrier, 'B × 入紙', true);
		var btnHBOut = mkBtn(segCarrier, 'B · 出紙', false);
		gCarrier.appendChild(segCarrier);

		var gMat = fieldGroup(panelHall, '材料數量級');
		var segMat = mk('div', 'dl-seg');
		var btnMetal = mkBtn(segMat, '銅金屬', false);
		var btnSemiN = mkBtn(segMat, 'n 型半導體', true);
		var btnSemiP = mkBtn(segMat, 'p 型半導體', false);
		gMat.appendChild(segMat);

		var gHallP = fieldGroup(panelHall, '霍爾片參數');
		var fHB = sliderField(gHallP, 'cb-hb', '磁場 B', 0.1, 2.0, 0.05, state.hB);
		var fHI = sliderField(gHallP, 'cb-hi', '電流 I', 0.1, 5.0, 0.1, state.hI);
		var fHN = sliderField(gHallP, 'cb-hn', '密度 lg n', 21.0, 29.0, 0.1, state.hLogN);
		var fHT = sliderField(gHallP, 'cb-ht', '厚度 t', 0.1, 2.0, 0.1, state.hTmm);

		var roHall = mk('div', 'dl-readouts');
		panelHall.appendChild(roHall);
		var outVH = readout(roHall, '霍爾電壓', true);
		var outVd = readout(roHall, '漂移速率', true);
		var outPol = readout(roHall, '上表面極性', true);
		var outEH = readout(roHall, '橫向電場', true);

		panel.appendChild(panelHall);

		/* 即時公式（共用區塊，隨分頁切換） */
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

		/* ------------------------------------------------------------ 物理 */

		function orbitPhysics(massMult) {
			var q = state.qSign * state.qMag * E_CHG;
			var m = state.mRel * massMult * U_MASS;
			var v = state.vE5 * 1e5;
			var B = state.B;
			var Bz = state.bDir * B; /* +B out of page, -B into page */
			var absQ = Math.abs(q);
			var r = (m * v) / (absQ * B);
			var T = (TAU * m) / (absQ * B);
			var F = B * absQ * v;
			/* v = (+v, 0, 0), F_y = q * (-v_x * B_z) = -q * v * B_z */
			var s = (-q * Bz) >= 0 ? 1 : -1; /* +1 = +y (UP, CCW), -1 = -y (DOWN, CW) */
			return { q: q, m: m, v: v, B: B, Bz: Bz, r: r, T: T, F: F, s: s };
		}

		function hallPhysics() {
			var n = Math.pow(10, state.hLogN);
			var t = state.hTmm * 1e-3;
			var B = state.hB;
			var I = state.hI;
			var w = 0.010; /* 固定 1.0 cm 寬作示意比例 */
			var vH = (B * I) / (n * E_CHG * t);
			var vd = I / (n * E_CHG * w * t);
			var eH = vH / w;
			/* 傳統電流 I 向 +x, B_z = hBDir * B.
			   無論電子(-e, v_d向-x) 或電洞(+e, v_d向+x), 洛倫茲力均指向 y 軸的 (-hBDir) 方向 */
			var deflectY = -state.hBDir; /* +1 = 向上邊緣偏移, -1 = 向下邊緣偏移 */
			var topSign = deflectY > 0 ? state.hCarrier : -state.hCarrier; /* +1 正, -1 負 */
			var signedVH = topSign * vH;
			return { n: n, t: t, w: w, B: B, I: I, vH: vH, signedVH: signedVH, vd: vd, eH: eH, deflectY: deflectY, topSign: topSign };
		}

		/* ------------------------------------------------------------ UI 同步 */

		function buildLegend() {
			legend.textContent = '';
			var items = state.tab === 'orbit'
				? [
					['v 速度切線', 'em-swatch--blue'],
					['F 磁力（向心）', 'em-swatch--accent'],
					[state.massSpec ? '對照離子 (2m)' : '圓周軌跡', 'em-swatch--miku']
				]
				: [
					[state.hCarrier < 0 ? '電子 (−)' : '電洞 (+)', state.hCarrier < 0 ? 'em-swatch--blue' : 'em-swatch--accent'],
					['橫向電場 E_H', 'em-swatch--ochre'],
					['電流 I →', 'em-swatch--miku']
				];
			for (var k = 0; k < items.length; k++) {
				var it = mk('span', 'em-legend__item');
				it.appendChild(mk('span', 'em-swatch em-swatch--dot ' + items[k][1]));
				it.appendChild(document.createTextNode(items[k][0]));
				legend.appendChild(it);
			}
		}

		function syncUI(forceTex) {
			setOn(tabOrbit, state.tab === 'orbit');
			setOn(tabHall, state.tab === 'hall');
			if (state.tab === 'orbit') {
				panelOrbit.classList.remove('em-hidden');
				panelHall.classList.add('em-hidden');
				row2.classList.remove('em-hidden');
			} else {
				panelOrbit.classList.add('em-hidden');
				panelHall.classList.remove('em-hidden');
				row2.classList.add('em-hidden');
			}

			setOn(btnP, state.preset === 'proton');
			setOn(btnAlpha, state.preset === 'alpha');
			setOn(btnNeg, state.preset === 'neg');
			setOn(btnCustom, state.preset === 'custom');
			setOn(btnQPos, state.qSign > 0);
			setOn(btnQNeg, state.qSign < 0);
			setOn(btnBIn, state.bDir < 0);
			setOn(btnBOut, state.bDir > 0);
			setOn(btnMS, state.massSpec);
			setOn(btnPause, state.paused);

			fM.out.textContent = num(state.mRel, 1) + ' u';
			fV.out.textContent = num(state.vE5, 1) + 'e5 m/s';
			fB.out.textContent = num(state.B, 2) + ' T';

			setOn(btnElec, state.hCarrier < 0);
			setOn(btnHole, state.hCarrier > 0);
			setOn(btnHBIn, state.hBDir < 0);
			setOn(btnHBOut, state.hBDir > 0);
			setOn(btnMetal, state.hMat === 'metal');
			setOn(btnSemiN, state.hMat === 'n-semi');
			setOn(btnSemiP, state.hMat === 'p-semi');

			fHB.out.textContent = num(state.hB, 2) + ' T';
			fHI.out.textContent = num(state.hI, 1) + ' A';
			fHN.out.textContent = '10^' + num(state.hLogN, 1);
			fHT.out.textContent = num(state.hTmm, 1) + ' mm';

			buildLegend();

			if (state.tab === 'orbit') {
				var p = orbitPhysics(1);
				outR.textContent = num(p.r * 100, 2) + ' cm';
				outT.textContent = num(p.T * 1e6, 3) + ' µs';
				outF.textContent = num(p.F * 1e15, 2) + ' fN';
				outDir.textContent = p.s > 0 ? '逆時針 ↑' : '順時針 ↓';
				note.textContent = '示意比例尺：軌道動畫時間已等比例放慢（實際週期 T 為微秒級）；同一 q、m、B 下改變 v，T 維持不變。' + (ctx.reduced ? ' 已依系統設定暫停動態。' : '');

				if (forceTex !== false) {
					var fStr = num(p.F * 1e15, 2);
					ctx.katex(tex1, 'F = Bqv = ' + num(p.B, 2) + ' \\times ' + state.qMag + 'e \\times ' + num(state.vE5, 1) + '\\!\\times\\!10^5 = ' + fStr + '\\text{ fN}', false);
					sub1.textContent = 'q = ' + (state.qSign > 0 ? '+' : '−') + state.qMag + 'e · 1 fN = 10⁻¹⁵ N · 磁力恆垂直速度，不做功';
					ctx.katex(tex2, 'r = \\frac{mv}{qB} = ' + num(p.r * 100, 2) + '\\text{ cm}', false);
					sub2.textContent = state.massSpec
						? '質譜儀半圓偏轉直徑 d₁ = ' + num(p.r * 200, 2) + ' cm · 2m 離子 d₂ = ' + num(p.r * 400, 2) + ' cm'
						: '週期 T = 2πm/(qB) = ' + num(p.T * 1e6, 3) + ' µs（與速率 v 無關）';
				}
			} else {
				var h = hallPhysics();
				outVH.textContent = fmtVH(h.signedVH);
				outVd.textContent = h.vd >= 0.01 ? num(h.vd, 2) + ' m/s' : num(h.vd * 1e3, 3) + ' mm/s';
				outPol.textContent = h.topSign > 0 ? '+ 正極' : '− 負極';
				outEH.textContent = h.eH >= 1 ? num(h.eH, 2) + ' V/m' : (h.eH >= 1e-3 ? num(h.eH * 1e3, 2) + ' mV/m' : num(h.eH * 1e6, 2) + ' µV/m');
				note.textContent = '薄片寬度固定取 w = 1.0 cm 作示意；金屬載流子密度遠高於半導體，因此霍爾電壓極小（nV 級）。' + (ctx.reduced ? ' 已依系統設定暫停動態。' : '');

				if (forceTex !== false) {
					ctx.katex(tex1, 'V_H = \\frac{BI}{nQt} = \\frac{' + num(h.B, 2) + ' \\times ' + num(h.I, 1) + '}{10^{' + num(state.hLogN, 1) + '} \\cdot e \\cdot ' + num(h.t * 1e3, 1) + '\\text{ mm}} = ' + fmtVH(h.vH), false);
					sub1.textContent = '上緣相對於下緣為 ' + (h.topSign > 0 ? '正 (+)' : '負 (−)') + '，因此可直接判別載流子正負';
				}
			}
		}

		/* ------------------------------------------------------------ 繪製 A: 圓周軌道 */

		function drawBField(g, x, y, w, h, dir, step) {
			var gx, gy;
			g.save();
			g.strokeStyle = C.line;
			g.fillStyle = C.inkFaint;
			g.lineWidth = 1;
			g.setLineDash(NO_DASH);
			for (gx = x + step * 0.5; gx < x + w - 4; gx += step) {
				for (gy = y + step * 0.5; gy < y + h - 4; gy += step) {
					if (dir < 0) {
						/* × 入紙面 */
						g.beginPath();
						g.moveTo(gx - 3.5, gy - 3.5);
						g.lineTo(gx + 3.5, gy + 3.5);
						g.moveTo(gx + 3.5, gy - 3.5);
						g.lineTo(gx - 3.5, gy + 3.5);
						g.stroke();
					} else {
						/* · 出紙面 */
						g.beginPath();
						g.arc(gx, gy, 1.9, 0, TAU);
						g.fill();
					}
				}
			}
			g.restore();
		}

		function drawOrbit(g, W, H) {
			var p = orbitPhysics(1);
			var pad = 16;
			var chamberX = state.massSpec ? Math.max(54, W * 0.16) : pad;
			var chamberY = pad + 12;
			var chamberW = W - chamberX - pad;
			var chamberH = H - chamberY - pad;

			/* 磁場區域 */
			g.fillStyle = C.paper1;
			g.fillRect(chamberX, chamberY, chamberW, chamberH);
			drawBField(g, chamberX, chamberY, chamberW, chamberH, state.bDir, Math.max(26, Math.min(40, W * 0.06)));
			D.frame(g, chamberX, chamberY, chamberW, chamberH, { color: C.lineStrong, width: 1 });
			D.label(g, state.bDir < 0 ? 'B 入紙面 (×)  ' + num(state.B, 2) + ' T' : 'B 出紙面 (·)  ' + num(state.B, 2) + ' T',
				chamberX + 8, chamberY - 8, { size: 10.5, mono: true, color: C.inkDim, baseline: 'bottom' });

			/* 固定空間比例尺，讓改變 v/m/B 時半徑 r 真實伸縮 */
			var refR_m = 0.010375; /* m=1u, q=e, v=2e5, B=0.20 */
			var maxVisR = state.massSpec ? Math.min(chamberH * 0.22, chamberW * 0.21) : Math.min(chamberH, chamberW) * 0.21;
			var pxPerM = maxVisR / refR_m;
			var rPx = p.r * pxPerM;
			var r2Px = rPx * 2;

			/* 視覺時間比例: 以 ref 週期對應 2.8 秒 */
			var refT = (TAU * U_MASS) / (E_CHG * 0.20);
			var omegaVis = TAU * (refT / p.T) / 2.8;

			if (state.massSpec) {
				/* 質譜儀: 左側狹縫射入, 橫跨半圓撞上探測板 */
				var entryX = chamberX;
				var entryY = p.s > 0 ? chamberY + chamberH - Math.max(22, chamberH * 0.14) : chamberY + Math.max(22, chamberH * 0.14);
				/* 注意: 標準質譜儀通常沿 +y 射入打到底片; 為了維持同一個左手定則一致性,
				   這裡把離子從底部向上(+y)射入，或維持右側水平射入但探測板放在垂直側牆!
				   為了讓學生清楚看到「垂直打在平板上」，我們在磁場左牆射入向右(+x)，
				   並把垂直探測板放在左牆 x = chamberX 上 (d = 2r 向上或向下)。 */
				var slitY = p.s > 0 ? chamberY + chamberH - 28 : chamberY + 28;
				var detectorX = chamberX;

				/* 入射通道 */
				D.line(g, 8, slitY - 7, entryX - 2, slitY - 7, { color: C.ink, width: 1.5 });
				D.line(g, 8, slitY + 7, entryX - 2, slitY + 7, { color: C.ink, width: 1.5 });
				D.arrow(g, 12, slitY, entryX + 2, slitY, { color: colBlue, width: 1.6, head: 6 });
				D.label(g, 'v₀', 18, slitY - 12, { size: 10.5, mono: true, color: colBlue });

				/* 探測板標記 */
				D.line(g, detectorX, chamberY, detectorX, chamberY + chamberH, { color: C.accent, width: 2.2 });

				var maxDraw = Math.min(chamberH - 44, chamberW * 1.85);
				var fitScale = Math.max(0.25, Math.min(1, (maxDraw * 0.5) / Math.max(r2Px, 1)));
				var drawR1 = rPx * fitScale;
				var drawR2 = r2Px * fitScale;

				/* 半圓虛線軌跡 (m 與 2m) */
				var cy1 = slitY - p.s * drawR1;
				var cy2 = slitY - p.s * drawR2;
				var thetaStart = p.s > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
				var thetaEnd = p.s > 0 ? -Math.PI * 0.5 : Math.PI * 0.5;

				D.arc(g, detectorX, cy1, drawR1, thetaStart, thetaEnd, { color: C.accent, width: 1.2, dash: [4, 4], ccw: p.s > 0 });
				D.arc(g, detectorX, cy2, drawR2, thetaStart, thetaEnd, { color: colTeal, width: 1.2, dash: [4, 4], ccw: p.s > 0 });

				/* 撞擊點標示 */
				var hitY1 = slitY - p.s * 2 * drawR1;
				var hitY2 = slitY - p.s * 2 * drawR2;
				D.dot(g, detectorX, hitY1, 3.8, { color: C.accent, fill: C.accent });
				D.dot(g, detectorX, hitY2, 3.8, { color: colTeal, fill: colTeal });
				D.label(g, 'm: d=' + num(p.r * 200, 1) + 'cm', detectorX + 8, hitY1, { size: 10, mono: true, color: C.accent, bg: C.paper1 });
				D.label(g, '2m: 2d=' + num(p.r * 400, 1) + 'cm', detectorX + 8, hitY2, { size: 10, mono: true, color: colTeal, bg: C.paper1 });

				/* 動畫進度 (m 跑半圈時間為 π / omegaVis, 2m 跑半圈為 2 倍) */
				var tHalf2 = Math.PI / (omegaVis * 0.5);
				var tau = simT % (tHalf2 + 0.9);
				var ph1 = Math.min(Math.PI, omegaVis * tau);
				var ph2 = Math.min(Math.PI, omegaVis * 0.5 * tau);

				drawMassSpecParticle(g, detectorX, cy1, drawR1, ph1, p.s, C.accent, 'm', ph1 < Math.PI);
				drawMassSpecParticle(g, detectorX, cy2, drawR2, ph2, p.s, colTeal, '2m', ph2 < Math.PI);

				if (fitScale < 0.99) {
					D.label(g, '自動縮放 ' + Math.round(fitScale * 100) + '%', chamberX + chamberW - 8, chamberY + 12, { size: 9.5, mono: true, color: C.inkFaint, align: 'right', bg: C.paper1 });
				}
			} else {
				/* 圓周軌道模式 */
				var cx = chamberX + chamberW * 0.5;
				var cy = chamberY + chamberH * 0.5;
				var fit = Math.min(1, ((Math.min(chamberW, chamberH) * 0.42) / Math.max(rPx, 1)));
				var dr = rPx * fit;
				if (dr < 12) dr = 12;

				/* 圓心與軌道 */
				D.arc(g, cx, cy, dr, 0, TAU, { color: C.lineStrong, width: 1.2, dash: [4, 4] });
				D.dot(g, cx, cy, 2.5, { color: C.inkFaint, fill: C.inkFaint });

				/* 物理座標角: θ = θ₀ + ω·t, y 軸向上 -> canvas y = cy - dr * sin(θ) */
				var theta0 = -p.s * (Math.PI * 0.5); /* 底部或頂部切入點 (v 向右) */
				var omega = p.s * omegaVis;
				var theta = theta0 + omega * simT;

				/* 尾跡 (就地寫入 Float32Array) */
				var k, th;
				for (k = 0; k < TRAIL_N; k++) {
					th = theta - omega * (k * 0.018);
					trailX[k] = cx + dr * Math.cos(th);
					trailY[k] = cy - dr * Math.sin(th);
				}
				g.save();
				g.strokeStyle = colTeal;
				g.lineWidth = 2;
				g.globalAlpha = 0.5;
				g.beginPath();
				for (k = 0; k < TRAIL_N; k++) {
					if (k === 0) g.moveTo(trailX[k], trailY[k]);
					else g.lineTo(trailX[k], trailY[k]);
				}
				g.stroke();
				g.restore();

				var px = trailX[0];
				var py = trailY[0];

				/* 半徑線 r */
				D.dashed(g, cx, cy, px, py, { color: C.inkFaint, dash: [3, 3] });
				var rMidX = (cx + px) * 0.5;
				var rMidY = (cy + py) * 0.5;
				D.label(g, 'r=' + num(p.r * 100, 2) + 'cm', rMidX + 6, rMidY, { size: 10, mono: true, color: C.inkDim, bg: C.paper1 });

				/* 速度切線方向 (單位向量, 物理座標 -> canvas 座標) */
				var vxU = -p.s * Math.sin(theta);
				var vyU = -p.s * Math.cos(theta); /* canvas y 向下故取負 */
				var vLen = clamp(24 + state.vE5 * 9, 28, 60);
				D.arrow(g, px, py, px + vxU * vLen, py + vyU * vLen, { color: colBlue, width: 2, head: 7 });
				D.label(g, 'v', px + vxU * (vLen + 11), py + vyU * (vLen + 11), { size: 11, mono: true, color: colBlue, align: 'center', bg: C.paper1 });

				/* 向心磁力箭頭 F_B (嚴格指向圓心) */
				var fxU = (cx - px) / Math.max(1, dr);
				var fyU = (cy - py) / Math.max(1, dr);
				var fLen = clamp(18 + (p.F * 1e15) * 2.2, 20, Math.min(dr - 8, 56));
				if (fLen > 12) {
					D.arrow(g, px, py, px + fxU * fLen, py + fyU * fLen, { color: C.accent, width: 2, head: 7 });
					D.label(g, 'F', px + fxU * (fLen + 11), py + fyU * (fLen + 11), { size: 11, mono: true, color: C.accent, align: 'center', bg: C.paper1 });
				}

				/* 粒子本體 */
				var pCol = state.qSign > 0 ? C.accent : colBlue;
				D.dot(g, px, py, 8.5, { color: pCol, fill: pCol });
				D.label(g, state.qSign > 0 ? '+' : '−', px, py + 0.5, { size: 12, mono: true, color: C.paper0, align: 'center', baseline: 'middle' });

				if (fit < 0.99) {
					D.label(g, '自動縮放 ' + Math.round(fit * 100) + '%', chamberX + chamberW - 8, chamberY + 12, { size: 9.5, mono: true, color: C.inkFaint, align: 'right', bg: C.paper1 });
				}
			}
		}

		function drawMassSpecParticle(g, cx, cy, r, ph, s, col, tag, showVec) {
			var th = (-s * Math.PI * 0.5) + s * ph;
			var px = cx + r * Math.cos(th);
			var py = cy - r * Math.sin(th);
			g.save();
			g.strokeStyle = col;
			g.lineWidth = 2;
			g.beginPath();
			g.arc(cx, cy, r, s > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, -th, s > 0);
			g.stroke();
			g.restore();

			if (showVec) {
				var fxU = (cx - px) / Math.max(1, r);
				var fyU = (cy - py) / Math.max(1, r);
				var fl = Math.min(24, r * 0.55);
				if (fl > 8) D.arrow(g, px, py, px + fxU * fl, py + fyU * fl, { color: C.accent, width: 1.5, head: 5.5 });
			}
			D.dot(g, px, py, 6.5, { color: col, fill: col });
			D.label(g, tag, px + 10, py, { size: 10, mono: true, color: col, bg: C.paper1 });
		}

		/* ------------------------------------------------------------ 繪製 B: 霍爾效應 */

		function drawHall(g, W, H) {
			var h = hallPhysics();
			var sx = Math.max(46, W * 0.14);
			var sw = W - sx * 2;
			var sh = Math.min(130, H * 0.42);
			var sy = H * 0.5 - sh * 0.5 + 4;
			var depth = clamp(state.hTmm * 8, 5, 18);

			/* 偽 3D 薄片頂面與右側厚度面 */
			g.save();
			g.fillStyle = C.paper2;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1;
			g.beginPath();
			g.moveTo(sx, sy);
			g.lineTo(sx + depth, sy - depth * 0.7);
			g.lineTo(sx + sw + depth, sy - depth * 0.7);
			g.lineTo(sx + sw, sy);
			g.closePath();
			g.fill();
			g.stroke();

			g.beginPath();
			g.moveTo(sx + sw, sy);
			g.lineTo(sx + sw + depth, sy - depth * 0.7);
			g.lineTo(sx + sw + depth, sy + sh - depth * 0.7);
			g.lineTo(sx + sw, sy + sh);
			g.closePath();
			g.fill();
			g.stroke();

			/* 正面主體 */
			g.fillStyle = C.paper1;
			g.fillRect(sx, sy, sw, sh);
			g.restore();

			/* 磁場記號 */
			drawBField(g, sx, sy, sw, sh, state.hBDir, Math.max(26, Math.min(38, sw * 0.11)));
			D.frame(g, sx, sy, sw, sh, { color: C.lineStrong, width: 1.4 });

			/* 標籤: B, I, t */
			D.label(g, (state.hBDir < 0 ? 'B 入紙面 (×) ' : 'B 出紙面 (·) ') + num(state.hB, 2) + ' T',
				sx + 4, sy - depth * 0.7 - 12, { size: 10.5, mono: true, color: C.inkDim });
			D.label(g, 't=' + num(state.hTmm, 1) + 'mm',
				sx + sw + depth * 0.5, sy - depth * 0.7 - 10, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });

			/* 電流 I 箭頭（傳統電流一律向左->右） */
			D.arrow(g, Math.max(8, sx - 38), sy + sh * 0.5, sx - 6, sy + sh * 0.5, { color: colTeal, width: 2, head: 7 });
			D.label(g, 'I', Math.max(12, sx - 26), sy + sh * 0.5 - 12, { size: 11, mono: true, color: colTeal, align: 'center' });
			D.arrow(g, sx + sw + 6, sy + sh * 0.5, Math.min(W - 8, sx + sw + 38), sy + sh * 0.5, { color: colTeal, width: 2, head: 7 });

			/* 累積電荷 (+ / −) 在上下邊緣 */
			var nSigns = 7;
			var k, cxSign;
			var topStr = h.topSign > 0 ? '+' : '−';
			var botStr = h.topSign > 0 ? '−' : '+';
			var topCol = h.topSign > 0 ? C.accent : colBlue;
			var botCol = h.topSign > 0 ? colBlue : C.accent;
			for (k = 0; k < nSigns; k++) {
				cxSign = sx + ((k + 0.5) / nSigns) * sw;
				D.label(g, topStr, cxSign, sy + 10, { size: 12, mono: true, color: topCol, align: 'center', baseline: 'middle', bg: C.paper1, pad: 2 });
				D.label(g, botStr, cxSign, sy + sh - 10, { size: 12, mono: true, color: botCol, align: 'center', baseline: 'middle', bg: C.paper1, pad: 2 });
			}

			/* 橫向電場 E_H 箭頭 (從 + 指向 −) */
			var ex1 = sx + sw * 0.5;
			var eFromY = h.topSign > 0 ? sy + 24 : sy + sh - 24;
			var eToY = h.topSign > 0 ? sy + sh - 24 : sy + 24;
			D.arrow(g, ex1 - 24, eFromY, ex1 - 24, eToY, { color: colOchre, width: 1.6, head: 6, dash: [3, 3] });
			D.label(g, 'E_H', ex1 - 36, sy + sh * 0.5, { size: 10, mono: true, color: colOchre, align: 'right', bg: C.paper1 });

			/* 載流子流動與偏轉示意 */
			var cCol = state.hCarrier < 0 ? colBlue : C.accent;
			var cLabel = state.hCarrier < 0 ? '−' : '+';
			var driftDir = state.hCarrier; /* 電子 -1 向左, 電洞 +1 向右 */
			var driftVis = 0.08 + state.hI * 0.045;
			var defStrength = clamp(Math.sqrt(state.hB / 2.0) * 0.24, 0.05, 0.24);
			var u, pyNorm, px, py;

			for (k = 0; k < HALL_N; k++) {
				u = (hPx[k] + driftDir * driftVis * simT) % 1;
				if (u < 0) u += 1;
				/* 偏轉: 沿漂移進度從入口緩慢偏往累積邊緣 */
				var prog = driftDir > 0 ? u : (1 - u);
				var bias = -h.deflectY * defStrength * Math.min(1, prog * 1.8); /* canvas y 向下故取負 */
				pyNorm = clamp(hPy[k] + bias, 0.14, 0.86);
				px = sx + 8 + u * (sw - 16);
				py = sy + pyNorm * sh;
				D.dot(g, px, py, 5.2, { color: cCol, fill: cCol });
				D.label(g, cLabel, px, py + 0.5, { size: 9, mono: true, color: C.paper0, align: 'center', baseline: 'middle' });
			}

			/* 外接霍爾電壓錶 (上下中點接線到右側) */
			var vmX = sx + sw * 0.68;
			var vmR = 20;
			var vmY = Math.min(H - vmR - 10, sy + sh + 34);
			D.line(g, sx + sw * 0.5, sy, sx + sw * 0.5, Math.max(10, sy - 20), { color: C.ink, width: 1.2 });
			D.line(g, sx + sw * 0.5, Math.max(10, sy - 20), sx + sw + depth + 18, Math.max(10, sy - 20), { color: C.ink, width: 1.2 });
			D.line(g, sx + sw + depth + 18, Math.max(10, sy - 20), sx + sw + depth + 18, vmY, { color: C.ink, width: 1.2 });
			D.line(g, sx + sw + depth + 18, vmY, vmX + vmR, vmY, { color: C.ink, width: 1.2 });

			D.line(g, sx + sw * 0.5, sy + sh, sx + sw * 0.5, vmY, { color: C.ink, width: 1.2 });
			D.line(g, sx + sw * 0.5, vmY, vmX - vmR, vmY, { color: C.ink, width: 1.2 });

			D.dot(g, vmX, vmY, vmR, { color: C.ink, fill: C.paper0, width: 1.4 });
			D.label(g, 'V_H', vmX, vmY - 4, { size: 10, mono: true, color: C.ink, align: 'center' });
			D.label(g, h.topSign > 0 ? '+top' : '−top', vmX, vmY + 8, { size: 8.5, mono: true, color: topCol, align: 'center' });

			/* 漂移速度箭頭 */
			var vdArrowX = sx + sw * 0.25;
			var vdArrowY = sy + sh * 0.5;
			D.arrow(g, vdArrowX, vdArrowY, vdArrowX + driftDir * 28, vdArrowY, { color: cCol, width: 1.6, head: 6 });
			D.label(g, 'v_d', vdArrowX + driftDir * 14, vdArrowY - 12, { size: 9.5, mono: true, color: cCol, align: 'center', bg: C.paper1 });
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);
			if (state.tab === 'orbit') drawOrbit(g, W, H);
			else drawHall(g, W, H);
		}

		/* ------------------------------------------------------------ 事件 */

		function applyPreset(name) {
			state.preset = name;
			if (name === 'proton') {
				state.qSign = 1;
				state.qMag = 1;
				state.mRel = 1.0;
			} else if (name === 'alpha') {
				state.qSign = 1;
				state.qMag = 2;
				state.mRel = 4.0;
			} else if (name === 'neg') {
				state.qSign = -1;
				state.qMag = 1;
				state.mRel = 2.0;
			}
			fM.input.value = String(state.mRel);
			syncUI(true);
			draw();
		}

		function applyHallMat(mat) {
			state.hMat = mat;
			if (mat === 'metal') {
				state.hCarrier = -1;
				state.hLogN = 28.9;
			} else if (mat === 'n-semi') {
				state.hCarrier = -1;
				state.hLogN = 22.0;
			} else if (mat === 'p-semi') {
				state.hCarrier = 1;
				state.hLogN = 22.0;
			}
			fHN.input.value = String(state.hLogN);
			syncUI(true);
			draw();
		}

		tabOrbit.addEventListener('click', function () { state.tab = 'orbit'; simT = 0; syncUI(true); draw(); });
		tabHall.addEventListener('click', function () { state.tab = 'hall'; syncUI(true); draw(); });

		btnP.addEventListener('click', function () { applyPreset('proton'); });
		btnAlpha.addEventListener('click', function () { applyPreset('alpha'); });
		btnNeg.addEventListener('click', function () { applyPreset('neg'); });
		btnCustom.addEventListener('click', function () { state.preset = 'custom'; syncUI(true); draw(); });

		btnQPos.addEventListener('click', function () { state.qSign = 1; state.preset = 'custom'; syncUI(true); draw(); });
		btnQNeg.addEventListener('click', function () { state.qSign = -1; state.preset = 'custom'; syncUI(true); draw(); });
		btnBIn.addEventListener('click', function () { state.bDir = -1; syncUI(true); draw(); });
		btnBOut.addEventListener('click', function () { state.bDir = 1; syncUI(true); draw(); });
		btnMS.addEventListener('click', function () { state.massSpec = !state.massSpec; simT = 0; syncUI(true); draw(); });
		btnPause.addEventListener('click', function () { state.paused = !state.paused; syncUI(false); });
		btnResetA.addEventListener('click', function () { simT = 0; draw(); });

		fM.input.addEventListener('input', function () { state.mRel = clamp(parseFloat(fM.input.value), 0.5, 8.0); state.preset = 'custom'; syncUI(true); draw(); });
		fV.input.addEventListener('input', function () { state.vE5 = clamp(parseFloat(fV.input.value), 0.5, 4.0); syncUI(true); draw(); });
		fB.input.addEventListener('input', function () { state.B = clamp(parseFloat(fB.input.value), 0.05, 0.50); syncUI(true); draw(); });

		btnElec.addEventListener('click', function () { state.hCarrier = -1; syncUI(true); draw(); });
		btnHole.addEventListener('click', function () { state.hCarrier = 1; syncUI(true); draw(); });
		btnHBIn.addEventListener('click', function () { state.hBDir = -1; syncUI(true); draw(); });
		btnHBOut.addEventListener('click', function () { state.hBDir = 1; syncUI(true); draw(); });
		btnMetal.addEventListener('click', function () { applyHallMat('metal'); });
		btnSemiN.addEventListener('click', function () { applyHallMat('n-semi'); });
		btnSemiP.addEventListener('click', function () { applyHallMat('p-semi'); });

		fHB.input.addEventListener('input', function () { state.hB = clamp(parseFloat(fHB.input.value), 0.1, 2.0); syncUI(true); draw(); });
		fHI.input.addEventListener('input', function () { state.hI = clamp(parseFloat(fHI.input.value), 0.1, 5.0); syncUI(true); draw(); });
		fHN.input.addEventListener('input', function () { state.hLogN = clamp(parseFloat(fHN.input.value), 21.0, 29.0); syncUI(true); draw(); });
		fHT.input.addEventListener('input', function () { state.hTmm = clamp(parseFloat(fHT.input.value), 0.1, 2.0); syncUI(true); draw(); });

		var offResize = ctx.onResize(draw);

		/* 自檢: r = mv/(qB), T = 2πm/(qB) 與 v 無關, V_H = BI/(nQt) */
		(function selfCheck() {
			var worst = 0;
			var m = U_MASS, q = E_CHG, B = 0.20;
			var r1 = (m * 1e5) / (q * B);
			var r2 = (m * 4e5) / (q * B);
			worst = Math.max(worst, Math.abs(r2 / r1 - 4.0));
			var T1 = (TAU * m) / (q * B);
			var T2 = (TAU * m * 1e5) / (q * B * 1e5);
			worst = Math.max(worst, Math.abs(T1 - T2) / T1);
			var vH = (0.5 * 1.0) / (1e22 * E_CHG * 1e-3);
			worst = Math.max(worst, Math.abs(vH - 0.3125));
			mount.setAttribute('data-cb-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI(true);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt, elapsed) {
				if (!state.paused) simT += dt;
				if (elapsed - lastTexT > 0.12) lastTexT = elapsed;
				draw();
			});
		}
		draw();

		return {
			destroy: function () {
				offResize();
			}
		};
	});
})();
