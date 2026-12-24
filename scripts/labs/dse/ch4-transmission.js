/**
 * ch4-transmission.js — 12 變壓器與高壓輸電
 *
 * 完整系統圖: 電廠 (11 kV) → 升壓變壓器 → 長距離輸電纜 (R_line) → 降壓變壓器 → 用戶 (220 V)。
 * 上方一鍵比較 11 kV 低壓輸電 vs 400 kV 高壓輸電, 下方以能量條圖對照用戶功率與線纜 I²R 損耗。
 */
(function () {
	'use strict';

	window.DSELab.define('transmission', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var VP_BASE = 11000; /* 11 kV 發電廠輸出基準 */
		var V_HOME = 220;    /* 香港市電 220 V */

		var cs = window.getComputedStyle(mount);
		var colBlue = (cs.getPropertyValue('--prussian') || '').trim() || C.ink;
		var colTeal = (cs.getPropertyValue('--miku') || '').trim() || C.inkDim;
		var colOchre = (cs.getPropertyValue('--ochre') || '').trim() || C.accent;

		var state = {
			mode: '400k',     /* '11k' | '400k' | 'custom' */
			P_MW: 100,        /* 10–200 MW */
			ratio: 400 / 11,  /* N_s1 / N_p1 (以 11 kV 為原邊基準) */
			R_line: 10        /* 1–50 Ω */
		};

		var phase = 0;
		var NO_DASH = [];

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');

		/* 上方 11 kV vs 400 kV 一鍵比較欄 */
		var cmp = mk('div', 'em-cmp');
		var cmpLow = mk('button', 'em-cmp__col');
		cmpLow.type = 'button';
		cmpLow.appendChild(mk('span', 'em-cmp__head', '11 kV 低壓直輸（點擊切換）'));
		var cmpLowMain = mk('span', 'em-cmp__main', '—');
		var cmpLowSub = mk('span', 'em-cmp__sub', '—');
		cmpLow.appendChild(cmpLowMain);
		cmpLow.appendChild(cmpLowSub);

		var cmpHigh = mk('button', 'em-cmp__col');
		cmpHigh.type = 'button';
		cmpHigh.appendChild(mk('span', 'em-cmp__head', '400 kV 高壓輸電（點擊切換）'));
		var cmpHighMain = mk('span', 'em-cmp__main', '—');
		var cmpHighSub = mk('span', 'em-cmp__sub', '—');
		cmpHigh.appendChild(cmpHighMain);
		cmpHigh.appendChild(cmpHighSub);

		cmp.appendChild(cmpLow);
		cmp.appendChild(cmpHigh);
		stage.appendChild(cmp);

		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '發電廠經升壓變壓器、輸電纜、降壓變壓器送至用戶的系統示意圖');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);

		/* 能量條圖: 用戶獲得 vs 線纜損耗 */
		var bars = mk('div', 'em-bars');
		var barUser = mk('div', 'em-bar');
		var bh1 = mk('div', 'em-bar__head');
		bh1.appendChild(mk('span', '', '用戶獲得功率 P_user'));
		var barUserVal = mk('span', 'em-bar__val', '—');
		bh1.appendChild(barUserVal);
		var tr1 = mk('div', 'em-bar__track');
		var barUserFill = mk('div', 'em-bar__fill');
		tr1.appendChild(barUserFill);
		barUser.appendChild(bh1);
		barUser.appendChild(tr1);

		var barLoss = mk('div', 'em-bar');
		var bh2 = mk('div', 'em-bar__head');
		bh2.appendChild(mk('span', '', '線纜損耗 P_loss = I²R'));
		var barLossVal = mk('span', 'em-bar__val', '—');
		bh2.appendChild(barLossVal);
		var tr2 = mk('div', 'em-bar__track');
		var barLossFill = mk('div', 'em-bar__fill em-bar__fill--loss');
		tr2.appendChild(barLossFill);
		barLoss.appendChild(bh2);
		barLoss.appendChild(tr2);

		bars.appendChild(barUser);
		bars.appendChild(barLoss);
		stage.appendChild(bars);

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

		var gMode = fieldGroup('輸電模式預設');
		var segMode = mk('div', 'dl-seg');
		var btn11k = mkBtn(segMode, '11 kV', false);
		var btn400k = mkBtn(segMode, '400 kV', true);
		var btnCustom = mkBtn(segMode, '自訂', false);
		gMode.appendChild(segMode);

		var gParams = fieldGroup('輸電參數');
		var fP = sliderField(gParams, 'tr-p', '發電功率 P', 10, 200, 5, state.P_MW);
		var fRatio = sliderField(gParams, 'tr-r', '匝數比 N_s/N_p', 1, 40, 0.5, Math.round(state.ratio * 2) / 2);
		var fRline = sliderField(gParams, 'tr-rl', '纜線電阻 R', 1, 50, 1, state.R_line);

		var ro = mk('div', 'dl-readouts');
		panel.appendChild(ro);
		var outI = readout(ro, '輸電電流 I', true);
		var outLoss = readout(ro, '線損 P_loss', true);
		var outDV = readout(ro, '壓降 ΔV', true);
		var outEta = readout(ro, '效率 η', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var r1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex', '');
		var sub1 = mk('p', 'dl-live__sub', '');
		r1.appendChild(tex1);
		r1.appendChild(sub1);
		var r2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex', '');
		var sub2 = mk('p', 'dl-live__sub', '');
		r2.appendChild(tex2);
		r2.appendChild(sub2);
		var r3 = mk('div', 'dl-live__row');
		var tex3 = mk('span', 'dl-live__tex', '');
		var sub3 = mk('p', 'dl-live__sub', '');
		r3.appendChild(tex3);
		r3.appendChild(sub3);
		live.appendChild(r1);
		live.appendChild(r2);
		live.appendChild(r3);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '以電廠輸出 11 kV 為原邊基準（假設理想變壓器）。當公式計算 I²R > P 時代表線路嚴重超載，無法實際送達功率。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var view = ctx.setupCanvas(canvas, { aspect: '16 / 9' });

		/* ------------------------------------------------------------ 物理 */

		function calc(P_MW, V_kV, R_line) {
			var P = P_MW * 1e6;
			var V = V_kV * 1e3;
			var I = P / V;
			var Ploss = I * I * R_line;
			var PlossMW = Ploss / 1e6;
			var dV = I * R_line;
			var dVkV = dV / 1e3;
			var overload = Ploss >= P;
			var PuserMW = overload ? 0 : (P_MW - PlossMW);
			var eta = overload ? 0 : (PuserMW / P_MW) * 100;
			return { P_MW: P_MW, V_kV: V_kV, I: I, PlossMW: PlossMW, dVkV: dVkV, PuserMW: PuserMW, eta: eta, overload: overload };
		}

		function currentV() {
			if (state.mode === '11k') return 11;
			if (state.mode === '400k') return 400;
			return (VP_BASE * state.ratio) / 1000;
		}

		function syncUI() {
			var VkV = currentV();
			var ratio = (VkV * 1000) / VP_BASE;
			var c = calc(state.P_MW, VkV, state.R_line);
			var c11 = calc(state.P_MW, 11, state.R_line);
			var c400 = calc(state.P_MW, 400, state.R_line);

			setOn(btn11k, state.mode === '11k');
			setOn(btn400k, state.mode === '400k');
			setOn(btnCustom, state.mode === 'custom');

			fP.out.textContent = state.P_MW + ' MW';
			fRatio.out.textContent = '×' + num(ratio, 1);
			fRline.out.textContent = state.R_line + ' Ω';

			/* 比較卡 */
			cmpLow.className = 'em-cmp__col' + (state.mode === '11k' ? ' is-active' : '') + (c11.overload ? ' is-warn' : '');
			cmpLowMain.textContent = '線損 ' + num(c11.PlossMW, 1) + ' MW' + (c11.overload ? '（超載）' : '');
			cmpLowSub.textContent = 'I = ' + Math.round(c11.I) + ' A · η = ' + num(c11.eta, 1) + '%';

			cmpHigh.className = 'em-cmp__col' + (state.mode === '400k' ? ' is-active' : '');
			cmpHighMain.textContent = '線損 ' + num(c400.PlossMW, 2) + ' MW';
			cmpHighSub.textContent = 'I = ' + num(c400.I, 1) + ' A · η = ' + num(c400.eta, 2) + '%';

			/* 能量條 */
			barUserVal.textContent = num(c.PuserMW, 2) + ' MW (' + num(c.eta, 1) + '%)';
			barUserFill.style.width = clamp(c.eta, 0, 100) + '%';
			var lossPct = (c.PlossMW / state.P_MW) * 100;
			barLossVal.textContent = num(c.PlossMW, 2) + ' MW (' + (c.overload ? '超載 ' + Math.round(lossPct) + '%' : num(lossPct, 1) + '%') + ')';
			barLossFill.style.width = clamp(lossPct, 0, 100) + '%';

			/* 讀數 */
			outI.textContent = c.I >= 1000 ? num(c.I, 0) + ' A' : num(c.I, 1) + ' A';
			outLoss.textContent = c.PlossMW >= 10 ? num(c.PlossMW, 1) + ' MW' : num(c.PlossMW, 3) + ' MW';
			outDV.textContent = c.dVkV >= 10 ? num(c.dVkV, 1) + ' kV' : num(c.dVkV, 2) + ' kV';
			outEta.textContent = c.overload ? '0% (超載)' : num(c.eta, 2) + '%';

			/* 即時公式 */
			ctx.katex(tex1, '\\frac{V_s}{V_p} = \\frac{N_s}{N_p} \\Rightarrow V_s = 11\\times' + num(ratio, 1) + ' = ' + num(VkV, 0) + '\\text{ kV}', false);
			sub1.textContent = '降壓端匝數比 N_p2 : N_s2 ≈ ' + Math.round((VkV * 1000) / V_HOME) + ' : 1（輸出 220 V）';
			ctx.katex(tex2, 'I = \\frac{P}{V} = \\frac{' + state.P_MW + '\\text{ MW}}{' + num(VkV, 0) + '\\text{ kV}} = ' + (c.I >= 1000 ? Math.round(c.I) : num(c.I, 1)) + '\\text{ A}', false);
			sub2.textContent = '升壓 10 倍令電流變為 1/10，損耗降至 1/100';
			ctx.katex(tex3, 'P_{\\text{loss}} = I^2 R_{\\text{line}} = ' + num(c.PlossMW, 2) + '\\text{ MW}', false);
			var saveRatio = c11.PlossMW / Math.max(1e-9, c.PlossMW);
			sub3.textContent = saveRatio > 1.05
				? '相比 11 kV 直輸，線損縮小為 1/' + (saveRatio >= 100 ? Math.round(saveRatio) : num(saveRatio, 1))
				: '目前為低壓基準：可點「400 kV」看高壓優勢';
		}

		/* ------------------------------------------------------------ 繪製 */

		function drawTransformer(g, cx, cy, w, h, ratioLeft, ratioRight, title, sub) {
			/* 鐵芯 */
			g.fillStyle = C.paper2;
			g.fillRect(cx - w * 0.5, cy - h * 0.5, w, h);
			D.frame(g, cx - w * 0.5, cy - h * 0.5, w, h, { color: C.ink, width: 1.4 });
			g.fillStyle = C.paper0;
			g.fillRect(cx - w * 0.22, cy - h * 0.26, w * 0.44, h * 0.52);
			D.frame(g, cx - w * 0.22, cy - h * 0.26, w * 0.44, h * 0.52, { color: C.lineStrong, width: 1 });

			/* 左右線圈匝數示意 */
			var k, ly;
			var nL = Math.round(clamp(ratioLeft, 3, 9));
			var nR = Math.round(clamp(ratioRight, 3, 9));
			g.save();
			g.strokeStyle = colOchre;
			g.lineWidth = 2;
			for (k = 0; k < nL; k++) {
				ly = cy - h * 0.36 + (k / (nL - 1)) * (h * 0.72);
				g.beginPath();
				g.moveTo(cx - w * 0.5 - 4, ly);
				g.lineTo(cx - w * 0.22 + 3, ly);
				g.stroke();
			}
			g.strokeStyle = colBlue;
			for (k = 0; k < nR; k++) {
				ly = cy - h * 0.36 + (k / (nR - 1)) * (h * 0.72);
				g.beginPath();
				g.moveTo(cx + w * 0.22 - 3, ly);
				g.lineTo(cx + w * 0.5 + 4, ly);
				g.stroke();
			}
			g.restore();

			D.label(g, title, cx, cy - h * 0.5 - 12, { size: 9.5, mono: true, color: C.inkDim, align: 'center' });
			D.label(g, sub, cx, cy + h * 0.5 + 12, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			var VkV = currentV();
			var c = calc(state.P_MW, VkV, state.R_line);
			var heat = clamp(c.PlossMW / state.P_MW, 0, 1); /* 0..1 發熱程度 */

			var cy = H * 0.52;
			var pad = Math.max(14, W * 0.04);
			var plantX = pad + 26;
			var t1X = W * 0.26;
			var t2X = W * 0.74;
			var homeX = W - pad - 26;
			var tw = clamp(W * 0.11, 38, 60);
			var th = clamp(H * 0.38, 52, 78);

			/* 1. 電廠 */
			var pw = 36, ph = 38;
			g.fillStyle = C.paper1;
			g.fillRect(plantX - pw * 0.5, cy - ph * 0.5, pw, ph);
			D.frame(g, plantX - pw * 0.5, cy - ph * 0.5, pw, ph, { color: C.ink, width: 1.4 });
			/* 煙囪 / 交流波 */
			D.arc(g, plantX - 5, cy, 4.5, Math.PI, 0, { color: C.accent, width: 1.5 });
			D.arc(g, plantX + 4, cy, 4.5, 0, Math.PI, { color: C.accent, width: 1.5 });
			D.label(g, '電廠', plantX, cy - ph * 0.5 - 12, { size: 9.5, mono: true, color: C.ink, align: 'center' });
			D.label(g, state.P_MW + 'MW', plantX, cy + ph * 0.5 + 11, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
			D.label(g, '11kV', plantX, cy + ph * 0.5 + 22, { size: 9, mono: true, color: colOchre, align: 'center' });

			/* 電廠 -> 升壓變壓器導線 */
			D.line(g, plantX + pw * 0.5, cy - 10, t1X - tw * 0.5 - 4, cy - 10, { color: C.ink, width: 1.4 });
			D.line(g, plantX + pw * 0.5, cy + 10, t1X - tw * 0.5 - 4, cy + 10, { color: C.ink, width: 1.4 });

			/* 2. 升壓變壓器 */
			var nUp = clamp(3 + (VkV / 400) * 6, 3, 9);
			drawTransformer(g, t1X, cy, tw, th, 3, nUp, '升壓變壓器', '11→' + Math.round(VkV) + 'kV');

			/* 3. 長距離輸電纜 (含鐵塔與發熱變紅) */
			var lineL = t1X + tw * 0.5 + 4;
			var lineR = t2X - tw * 0.5 - 4;
			var lineMid = (lineL + lineR) * 0.5;
			var lineColor = heat > 0.08 ? C.accent : C.ink;
			var lineW = 1.6 + heat * 2.2;

			/* 簡易電塔 */
			var pylXs = [lineL + (lineR - lineL) * 0.25, lineL + (lineR - lineL) * 0.75];
			for (var p = 0; p < pylXs.length; p++) {
				var px = pylXs[p];
				D.line(g, px, cy - 22, px - 10, cy + 36, { color: C.lineStrong, width: 1.1 });
				D.line(g, px, cy - 22, px + 10, cy + 36, { color: C.lineStrong, width: 1.1 });
				D.line(g, px - 12, cy - 14, px + 12, cy - 14, { color: C.lineStrong, width: 1.2 });
				D.line(g, px - 10, cy + 8, px + 10, cy + 8, { color: C.lineStrong, width: 1.2 });
			}

			/* 下垂輸電纜 */
			g.save();
			if (heat > 0.12) {
				g.strokeStyle = C.accent;
				g.lineWidth = lineW + 6;
				g.globalAlpha = heat * 0.22;
				g.beginPath();
				g.moveTo(lineL, cy - 14);
				g.quadraticCurveTo(lineMid, cy + 2, lineR, cy - 14);
				g.moveTo(lineL, cy + 8);
				g.quadraticCurveTo(lineMid, cy + 24, lineR, cy + 8);
				g.stroke();
			}
			g.globalAlpha = 1;
			g.strokeStyle = lineColor;
			g.lineWidth = lineW;
			g.beginPath();
			g.moveTo(lineL, cy - 14);
			g.quadraticCurveTo(lineMid, cy + 2, lineR, cy - 14);
			g.moveTo(lineL, cy + 8);
			g.quadraticCurveTo(lineMid, cy + 24, lineR, cy + 8);
			g.stroke();
			g.restore();

			/* 電流脈衝小點（速度與密度隨 I 增加） */
			var nPulses = Math.round(clamp(3 + Math.sqrt(c.I) * 0.12, 3, 12));
			var spd = clamp(0.15 + Math.sqrt(c.I) * 0.008, 0.15, 0.9);
			for (var k = 0; k < nPulses; k++) {
				var u = ((k / nPulses) + phase * spd) % 1;
				var qx = lineL + u * (lineR - lineL);
				var sag = 4 * u * (1 - u) * 16;
				D.dot(g, qx, cy - 14 + sag, 2.6, { color: heat > 0.08 ? C.accent : colTeal, fill: heat > 0.08 ? C.accent : colTeal });
			}

			/* 發熱波浪提示 */
			if (heat > 0.05) {
				var nHeat = heat > 0.4 ? 5 : 3;
				g.save();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.2;
				g.globalAlpha = clamp(heat * 1.4, 0.3, 0.95);
				for (var hIdx = 0; hIdx < nHeat; hIdx++) {
					var hx = lineMid + (hIdx - (nHeat - 1) * 0.5) * 18;
					var hy = cy - 22 - Math.sin(phase * 4 + hIdx) * 3;
					g.beginPath();
					g.moveTo(hx, hy);
					g.quadraticCurveTo(hx - 4, hy - 6, hx, hy - 12);
					g.quadraticCurveTo(hx + 4, hy - 18, hx, hy - 22);
					g.stroke();
				}
				g.restore();
				D.label(g, '線損發熱 ' + num(c.PlossMW, 1) + ' MW', lineMid, cy - 52, { size: 9.5, mono: true, color: C.accent, align: 'center', bg: C.paper0 });
			} else {
				D.label(g, '線損極低 ' + num(c.PlossMW, 2) + ' MW', lineMid, cy - 34, { size: 9.5, mono: true, color: colTeal, align: 'center', bg: C.paper0 });
			}
			D.label(g, 'R=' + state.R_line + 'Ω · I=' + (c.I >= 1000 ? Math.round(c.I) : num(c.I, 1)) + 'A', lineMid, cy + 44, { size: 9.5, mono: true, color: C.inkDim, align: 'center' });

			/* 4. 降壓變壓器 */
			drawTransformer(g, t2X, cy, tw, th, nUp, 3, '降壓變壓器', Math.round(VkV) + 'kV→220V');

			/* 降壓變壓器 -> 用戶 */
			D.line(g, t2X + tw * 0.5 + 4, cy - 10, homeX - 18, cy - 10, { color: C.ink, width: 1.4 });
			D.line(g, t2X + tw * 0.5 + 4, cy + 10, homeX - 18, cy + 10, { color: C.ink, width: 1.4 });

			/* 5. 用戶小屋（亮度隨 η 變化） */
			var lit = clamp(c.eta / 100, 0, 1);
			g.fillStyle = C.paper1;
			g.fillRect(homeX - 17, cy - 8, 34, 28);
			D.frame(g, homeX - 17, cy - 8, 34, 28, { color: C.ink, width: 1.4 });
			g.beginPath();
			g.moveTo(homeX - 21, cy - 8);
			g.lineTo(homeX, cy - 26);
			g.lineTo(homeX + 21, cy - 8);
			g.closePath();
			g.fillStyle = C.paper2;
			g.fill();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.4;
			g.stroke();

			/* 窗戶燈光 */
			g.fillStyle = lit > 0.1 ? colOchre : C.paper2;
			g.globalAlpha = lit > 0.1 ? (0.25 + lit * 0.75) : 1;
			g.fillRect(homeX - 9, cy + 1, 7, 7);
			g.fillRect(homeX + 2, cy + 1, 7, 7);
			g.globalAlpha = 1;
			D.frame(g, homeX - 9, cy + 1, 7, 7, { color: C.ink, width: 0.9 });
			D.frame(g, homeX + 2, cy + 1, 7, 7, { color: C.ink, width: 0.9 });

			D.label(g, '用戶', homeX, cy - 34, { size: 9.5, mono: true, color: C.ink, align: 'center' });
			D.label(g, num(c.PuserMW, 1) + 'MW', homeX, cy + 31, { size: 9, mono: true, color: lit > 0.5 ? colTeal : C.accent, align: 'center' });
			D.label(g, '220V', homeX, cy + 42, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
		}

		/* ------------------------------------------------------------ 事件 */

		function selectMode(mode) {
			state.mode = mode;
			if (mode === '11k') {
				state.ratio = 1;
				fRatio.input.value = '1';
			} else if (mode === '400k') {
				state.ratio = 400 / 11;
				fRatio.input.value = String(Math.round(state.ratio * 2) / 2);
			}
			syncUI();
			draw();
		}

		cmpLow.addEventListener('click', function () { selectMode('11k'); });
		cmpHigh.addEventListener('click', function () { selectMode('400k'); });
		btn11k.addEventListener('click', function () { selectMode('11k'); });
		btn400k.addEventListener('click', function () { selectMode('400k'); });
		btnCustom.addEventListener('click', function () { selectMode('custom'); });

		fP.input.addEventListener('input', function () {
			state.P_MW = Math.round(clamp(parseFloat(fP.input.value), 10, 200));
			syncUI();
			draw();
		});
		fRatio.input.addEventListener('input', function () {
			state.ratio = clamp(parseFloat(fRatio.input.value), 1, 40);
			state.mode = 'custom';
			syncUI();
			draw();
		});
		fRline.input.addEventListener('input', function () {
			state.R_line = Math.round(clamp(parseFloat(fRline.input.value), 1, 50));
			syncUI();
			draw();
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: 100 MW, R=10 Ω 時 11 kV 與 110 kV 的損耗比例為 100:1 */
		(function selfCheck() {
			var c1 = calc(100, 11, 10);
			var c2 = calc(100, 110, 10);
			var ratio = c1.PlossMW / c2.PlossMW;
			var worst = Math.abs(ratio - 100.0);
			mount.setAttribute('data-tr-check', worst < 1e-10 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		syncUI();
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt) {
				phase += dt;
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
