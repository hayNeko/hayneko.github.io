/**
 * ch4-domestic.js — 06 家居用電與安全 (IV.b)
 *
 * 香港 220 V 家居配線：火線 L（棕／紅）、中性線 N（藍）、地線 E（黃綠）、
 * RCD 漏電斷路器、保險絲／MCB 與設於火線上的開關。
 * 模擬過載熔斷、外殼漏電時「有地線（RCD 跳掣斷電）」與「無地線（觸電危險）」，
 * 以及按 kW·h × HK$1.2 估算每月電費。
 */
(function () {
	'use strict';

	window.DSELab.define('domestic', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var V_MAINS = 220;
		var RATE = 1.2; /* HK$ / kW·h */
		var DAYS = 30;

		var APPS = [
			{ id: 'kettle', name: '電水壺', short: '水壺', watt: 2200, metal: true },
			{ id: 'cooker', name: '電飯煲', short: '飯煲', watt: 900, metal: true },
			{ id: 'light',  name: '照明',   short: '照明', watt: 100, metal: false },
			{ id: 'ac',     name: '冷氣機', short: '冷氣', watt: 1800, metal: true },
			{ id: 'micro',  name: '微波爐', short: '微波', watt: 1200, metal: true }
		];

		var COL_LIVE = '#a83c2b';   /* 火線 L 棕紅 */
		var COL_NEUT = '#256099';   /* 中性線 N 藍 */
		var COL_EARTH = '#5c8f1f';  /* 地線 E 黃綠 */
		var COL_DANGER = '#c02b20';
		var COL_WARN = '#b06508';
		var COL_OK = '#1f6f43';

		var state = {
			on: { kettle: true, cooker: false, light: false, ac: false, micro: false },
			fuseRating: 13,
			hasEarth: true,
			fault: false,
			fuseBlown: false,
			rcdTripped: false,
			hours: 2.0
		};

		var view = null;
		var dotPhase = 0;
		var faultPhase = 0;
		var NO_DASH = [];
		var appBtns = [];

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		function demandPower() {
			var p = 0;
			for (var i = 0; i < APPS.length; i++) {
				if (state.on[APPS[i].id]) p += APPS[i].watt;
			}
			return p;
		}

		function evaluateProtections() {
			var P = demandPower();
			var I = P / V_MAINS;
			/* 有地線且發生外殼漏電 → RCD 立刻跳掣斷電 */
			if (state.fault && state.hasEarth && !state.fuseBlown) {
				state.rcdTripped = true;
			}
			/* 電源仍然接通時超過保險絲額定值 → 熔斷 */
			if (!state.rcdTripped && !state.fuseBlown && I > state.fuseRating + 1e-9) {
				state.fuseBlown = true;
			}
			var energized = !state.fuseBlown && !state.rcdTripped;
			var status = 'ok';
			var statusText = '正常供電';
			if (state.rcdTripped) {
				status = 'rcd';
				statusText = 'RCD 跳掣（已斷電）';
			} else if (state.fuseBlown) {
				status = 'fuse';
				statusText = '保險絲熔斷（過載）';
			} else if (state.fault && !state.hasEarth) {
				status = 'shock';
				statusText = '觸電危險！外殼帶電';
			}
			var kwhMonth = (P / 1000) * state.hours * DAYS;
			var costMonth = kwhMonth * RATE;
			return {
				P: P,
				I: I,
				actualI: energized ? I : 0,
				energized: energized,
				status: status,
				statusText: statusText,
				kwhMonth: kwhMonth,
				costMonth: costMonth
			};
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '香港 220V 家居配線示意圖：含火線 L、中性線 N、地線 E、RCD、保險絲與五組並聯家電');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '開關與保險絲皆接在火線（L）上'));
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		var gApps = fieldGroup('家電開關（並聯 · 220 V）');
		var checks = mk('div', 'ci-checks');
		for (var i = 0; i < APPS.length; i++) {
			(function (app) {
				var btn = mk('button', 'ci-app' + (state.on[app.id] ? ' is-on' : ''));
				btn.type = 'button';
				btn.setAttribute('aria-pressed', state.on[app.id] ? 'true' : 'false');
				btn.appendChild(mk('span', 'ci-app__name', app.name));
				btn.appendChild(mk('span', 'ci-app__watt', app.watt + ' W'));
				btn.addEventListener('click', function () {
					state.on[app.id] = !state.on[app.id];
					btn.classList.toggle('is-on', state.on[app.id]);
					btn.setAttribute('aria-pressed', state.on[app.id] ? 'true' : 'false');
					sync();
				});
				checks.appendChild(btn);
				appBtns.push({ app: app, btn: btn });
			})(APPS[i]);
		}
		gApps.appendChild(checks);

		var gFuse = fieldGroup('保險絲額定值');
		var segFuse = mk('div', 'dl-seg');
		var fuseRatings = [3, 5, 13];
		var fuseBtns = [];
		for (var j = 0; j < fuseRatings.length; j++) {
			(function (rating) {
				var b = mk('button', 'dl-btn' + (rating === state.fuseRating ? ' is-on' : ''), rating + ' A');
				b.type = 'button';
				b.setAttribute('aria-pressed', rating === state.fuseRating ? 'true' : 'false');
				b.addEventListener('click', function () {
					state.fuseRating = rating;
					for (var k = 0; k < fuseBtns.length; k++) {
						var on = fuseBtns[k].rating === rating;
						fuseBtns[k].el.classList.toggle('is-on', on);
						fuseBtns[k].el.setAttribute('aria-pressed', on ? 'true' : 'false');
					}
					sync();
				});
				segFuse.appendChild(b);
				fuseBtns.push({ rating: rating, el: b });
			})(fuseRatings[j]);
		}
		gFuse.appendChild(segFuse);

		var gSafe = fieldGroup('接地與外殼漏電模擬');
		var segEarth = mk('div', 'dl-seg');
		var btnEarthOn = mk('button', 'dl-btn is-on', '有地線');
		var btnEarthOff = mk('button', 'dl-btn', '無地線');
		btnEarthOn.type = 'button';
		btnEarthOff.type = 'button';
		btnEarthOn.setAttribute('aria-pressed', 'true');
		btnEarthOff.setAttribute('aria-pressed', 'false');
		segEarth.appendChild(btnEarthOn);
		segEarth.appendChild(btnEarthOff);
		gSafe.appendChild(segEarth);

		var segFault = mk('div', 'dl-seg');
		var btnFault = mk('button', 'dl-btn ci-btn--danger', '觸發外殼漏電');
		var btnReset = mk('button', 'dl-btn', '重設保險絲／RCD');
		btnFault.type = 'button';
		btnReset.type = 'button';
		btnFault.setAttribute('aria-pressed', 'false');
		segFault.appendChild(btnFault);
		segFault.appendChild(btnReset);
		gSafe.appendChild(segFault);

		var gTime = fieldGroup('電費估算（HK$1.2 / kW·h）');
		var fRow = mk('div', 'dl-field');
		var fLab = mk('label', 'dl-field__label', '每日使用');
		fLab.setAttribute('for', 'dm-hrs');
		var fHrs = mk('input', 'dl-range');
		fHrs.type = 'range';
		fHrs.id = 'dm-hrs';
		fHrs.min = '0.5';
		fHrs.max = '12';
		fHrs.step = '0.5';
		fHrs.value = String(state.hours);
		var fHrsOut = mk('output', 'dl-field__val');
		fHrsOut.setAttribute('for', 'dm-hrs');
		fRow.appendChild(fLab);
		fRow.appendChild(fHrs);
		fRow.appendChild(fHrsOut);
		gTime.appendChild(fRow);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', 'dl-readout' + (extraCls ? ' ' + extraCls : ''));
			var kEl = mk('span', 'dl-readout__k', key);
			var vEl = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(kEl);
			box.appendChild(vEl);
			readouts.appendChild(box);
			return vEl;
		}
		var outP = readout('需求功率 P', true);
		var outI = readout('需求電流 I', true);
		var outStatus = readout('電路狀態', false, 'ci-wide');
		var outKwh = readout('月用電量 E', true);
		var outCost = readout('估計月費', true);

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var texI = mk('div', 'dl-live__tex');
		var texE = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '—');
		var r1 = mk('div', 'dl-live__row'); r1.appendChild(texI); live.appendChild(r1);
		var r2 = mk('div', 'dl-live__row'); r2.appendChild(texE); live.appendChild(r2);
		live.appendChild(liveSub);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '真實家電在無地線且外殼漏電時，直到人體觸碰外殼才產生漏電回路；此圖直接示範觸碰時的危險電流路徑。保險絲與 RCD 狀態皆需手動重設。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function renderTex(node, src) {
			if (ctx.katex) ctx.katex(node, src, false);
			else if (window.katex) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); }
				catch (e) { node.textContent = src; }
			} else node.textContent = src;
		}

		/* ------------------------------------------------------------ 繪製輔助 */

		function drawDotsOnSeg(g, x1, y1, x2, y2, n, phase, color, rad) {
			var i, u, x, y;
			g.save();
			g.fillStyle = color;
			for (i = 0; i < n; i++) {
				u = ((i / n) + phase) % 1;
				if (u < 0) u += 1;
				x = x1 + (x2 - x1) * u;
				y = y1 + (y2 - y1) * u;
				g.beginPath();
				g.arc(x, y, rad, 0, Math.PI * 2);
				g.fill();
			}
			g.restore();
		}

		function drawPerson(g, cx, topY, h, danger) {
			var col = danger ? COL_DANGER : C.inkFaint;
			var headR = Math.max(4, h * 0.14);
			var neckY = topY + headR * 2;
			var hipY = topY + h * 0.65;
			var botY = topY + h;
			g.save();
			g.strokeStyle = col;
			g.lineWidth = danger ? 2 : 1.3;
			g.beginPath();
			g.arc(cx, topY + headR, headR, 0, Math.PI * 2);
			g.moveTo(cx, neckY);
			g.lineTo(cx, hipY);
			g.moveTo(cx, hipY);
			g.lineTo(cx - h * 0.16, botY);
			g.moveTo(cx, hipY);
			g.lineTo(cx + h * 0.16, botY);
			g.moveTo(cx, neckY + h * 0.12);
			g.lineTo(cx - h * 0.28, neckY + h * 0.04); /* 觸碰金屬外殼的手 */
			g.moveTo(cx, neckY + h * 0.12);
			g.lineTo(cx + h * 0.18, neckY + h * 0.24);
			g.stroke();
			g.restore();
			/* 地面接地符號 */
			D.line(g, cx - 10, botY + 2, cx + 10, botY + 2, { color: col, width: 1.4 });
			D.line(g, cx - 6, botY + 5, cx + 6, botY + 5, { color: col, width: 1.1 });
			D.line(g, cx - 3, botY + 8, cx + 3, botY + 8, { color: col, width: 0.9 });
		}

		/* ------------------------------------------------------------- 繪製 */

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 100 || H < 80) return;
			var g = view.ctx2d;
			var ev = evaluateProtections();

			g.clearRect(0, 0, W, H);
			g.setLineDash(NO_DASH);

			/* 電源與保護裝置排在頂列, 五組並聯家電得以使用全寬 (360px 亦不重疊) */
			var topY = Math.round(H * 0.12);
			var supX = 12;
			var supW = clamp(W * 0.13, 46, 72);
			var rcdX = supX + supW + clamp(W * 0.05, 16, 36);
			var rcdW = clamp(W * 0.13, 44, 68);
			var fuseX = rcdX + rcdW + clamp(W * 0.05, 16, 36);
			var fuseW = clamp(W * 0.13, 44, 68);
			var lStart = supX + supW;
			var dropX = fuseX + fuseW + clamp(W * 0.06, 16, 36);
			var yL = Math.round(H * 0.28);
			var yN = Math.round(H * 0.35);
			var yE = Math.round(H * 0.42);
			var railL = 14;
			var railEnd = W - 14;

			/* 220 V 市電標誌 */
			D.frame(g, supX, topY - 12, supW, 28, { color: C.lineStrong, width: 1 });
			D.label(g, '220 V AC', supX + supW / 2, topY + 2, { size: 9, mono: true, color: C.ink, align: 'center' });

			/* 頂列連線: 電源 → RCD → 保險絲 → 下接 L 母線 */
			D.line(g, lStart, topY - 4, rcdX, topY - 4, { color: COL_LIVE, width: 1.8 });
			D.line(g, lStart, topY + 8, rcdX, topY + 8, { color: COL_NEUT, width: 1.8 });

			/* RCD 漏電斷路器 */
			g.save();
			g.fillStyle = state.rcdTripped ? 'rgba(192,43,32,0.12)' : C.paper0;
			g.strokeStyle = state.rcdTripped ? COL_DANGER : C.lineStrong;
			g.lineWidth = 1.3;
			g.fillRect(rcdX, topY - 12, rcdW, 28);
			g.strokeRect(rcdX, topY - 12, rcdW, 28);
			g.restore();
			D.label(g, 'RCD', rcdX + rcdW / 2, topY - 3, { size: 8.5, mono: true, color: state.rcdTripped ? COL_DANGER : C.ink, align: 'center' });
			D.label(g, state.rcdTripped ? '跳掣' : 'ON', rcdX + rcdW / 2, topY + 8, { size: 8, mono: true, color: state.rcdTripped ? COL_DANGER : COL_OK, align: 'center' });

			/* RCD → 保險絲 (L) 及 RCD → N 母線 */
			var lColorAfterRcd = state.rcdTripped ? C.lineStrong : COL_LIVE;
			var nColorAfterRcd = state.rcdTripped ? C.lineStrong : COL_NEUT;
			D.line(g, rcdX + rcdW, topY - 4, fuseX, topY - 4, { color: lColorAfterRcd, width: 1.8 });

			/* N 線自 RCD 出發折下至 N 母線 */
			var nDropX = rcdX + rcdW + Math.max(8, (fuseX - (rcdX + rcdW)) * 0.45);
			D.line(g, rcdX + rcdW, topY + 8, nDropX, topY + 8, { color: nColorAfterRcd, width: 1.6 });
			D.line(g, nDropX, topY + 8, nDropX, yN, { color: nColorAfterRcd, width: 1.6 });
			D.line(g, railL, yN, railEnd, yN, { color: nColorAfterRcd, width: 1.8 });

			/* 保險絲 / MCB (必須接在 L 線上) */
			g.save();
			g.fillStyle = state.fuseBlown ? 'rgba(176,101,8,0.14)' : C.paper0;
			g.strokeStyle = state.fuseBlown ? COL_WARN : C.ink;
			g.lineWidth = 1.3;
			g.fillRect(fuseX, topY - 12, fuseW, 18);
			g.strokeRect(fuseX, topY - 12, fuseW, 18);
			g.restore();
			if (state.fuseBlown) {
				D.line(g, fuseX + 2, topY - 3, fuseX + fuseW * 0.38, topY - 6, { color: COL_DANGER, width: 1.4 });
				D.line(g, fuseX + fuseW * 0.62, topY, fuseX + fuseW - 2, topY - 3, { color: COL_DANGER, width: 1.4 });
				D.label(g, '熔斷', fuseX + fuseW / 2, topY + 14, { size: 8.5, mono: true, color: COL_DANGER, align: 'center' });
			} else {
				D.line(g, fuseX + 2, topY - 3, fuseX + fuseW - 2, topY - 3, { color: COL_LIVE, width: 1.3 });
				D.label(g, state.fuseRating + 'A', fuseX + fuseW / 2, topY + 14, { size: 8.5, mono: true, color: C.inkDim, align: 'center' });
			}

			/* 保險絲後下接到火線母線 L */
			var lColorLive = ev.energized ? COL_LIVE : C.lineStrong;
			D.line(g, fuseX + fuseW, topY - 3, dropX, topY - 3, { color: lColorLive, width: 1.6 });
			D.line(g, dropX, topY - 3, dropX, yL, { color: lColorLive, width: 1.6 });
			D.line(g, railL, yL, railEnd, yL, { color: lColorLive, width: 1.8 });

			/* 地線 E */
			if (state.hasEarth) {
				D.line(g, railL, yE, railEnd, yE, { color: COL_EARTH, width: 1.6, dash: [6, 3] });
			} else {
				D.line(g, railL, yE, railL + 22, yE, { color: C.inkFaint, width: 1.2, dash: [3, 3] });
				D.label(g, '未接地 ×', railL + 28, yE, { size: 8.5, mono: true, color: COL_DANGER, align: 'left', bg: C.paper0, pad: 2 });
			}

			/* 母線左側標籤 */
			D.label(g, 'L', railL + 2, yL - 8, { size: 9, mono: true, color: COL_LIVE });
			D.label(g, 'N', railL + 2, yN - 8, { size: 9, mono: true, color: COL_NEUT });
			D.label(g, 'E', railL + 2, yE - 8, { size: 9, mono: true, color: state.hasEarth ? COL_EARTH : C.inkFaint });

			/* 右上角圖例 */
			if (W >= 390) {
				D.label(g, 'L 火　N 中　E 地', W - 12, topY + 2, { size: 9, mono: true, color: C.inkFaint, align: 'right' });
			}

			/* 五組並聯家電 (全寬均分) */
			var brStart = 20;
			var brEnd = W - 14;
			var cols = APPS.length;
			var span = Math.max(120, brEnd - brStart);
			var step = span / cols;
			var swTop = yE + 10;
			var swBot = swTop + 13;
			var appY = Math.round(H * 0.62);
			var appW = clamp(step * 0.78, 36, 72);
			var appH = 34;

			var kettleCx = brStart + step * 0.5;
			var kettleRight = kettleCx + appW / 2;

			var i;
			for (i = 0; i < cols; i++) {
				var app = APPS[i];
				var isOn = state.on[app.id];
				var cx = brStart + step * (i + 0.5);
				var lx = cx - 8;
				var nx = cx + 8;

				/* 火線分支與開關 (開關在火線上!) */
				D.dot(g, lx, yL, 2.3, { color: lColorLive, fill: lColorLive, stroke: false });
				D.line(g, lx, yL, lx, swTop, { color: lColorLive, width: 1.2 });
				/* 開關 */
				D.dot(g, lx, swTop, 2, { color: C.ink, fill: C.paper0, width: 1.1 });
				D.dot(g, lx, swBot, 2, { color: C.ink, fill: C.paper0, width: 1.1 });
				if (isOn) {
					D.line(g, lx, swTop, lx, swBot, { color: lColorLive, width: 1.6 });
				} else {
					D.line(g, lx, swBot, lx - 9, swTop + 2, { color: C.inkDim, width: 1.4 });
				}
				var brLiveCol = (isOn && ev.energized) ? COL_LIVE : C.lineStrong;
				D.line(g, lx, swBot, lx, appY - appH / 2, { color: brLiveCol, width: 1.2 });

				/* 中性線分支 */
				var brNeutCol = (isOn && ev.energized) ? COL_NEUT : C.lineStrong;
				D.dot(g, nx, yN, 2.3, { color: nColorAfterRcd, fill: nColorAfterRcd, stroke: false });
				D.line(g, nx, yN, nx, appY - appH / 2, { color: brNeutCol, width: 1.2 });

				/* 金屬外殼接地 */
				if (app.metal && state.hasEarth) {
					var ex = cx + appW / 2 - 4;
					D.dot(g, ex, yE, 2.1, { color: COL_EARTH, fill: COL_EARTH, stroke: false });
					D.line(g, ex, yE, ex, appY - appH / 2, { color: COL_EARTH, width: 1, dash: [3, 2] });
				}

				/* 家電箱 */
				var faultHere = (app.id === 'kettle' && state.fault);
				g.save();
				g.fillStyle = faultHere && !state.hasEarth
					? 'rgba(192,43,32,0.16)'
					: (isOn && ev.energized ? C.paper2 || C.paper1 : C.paper0);
				g.strokeStyle = faultHere ? COL_DANGER : (isOn && ev.energized ? C.ink : C.lineStrong);
				g.lineWidth = faultHere ? 2 : 1.3;
				g.fillRect(cx - appW / 2, appY - appH / 2, appW, appH);
				g.strokeRect(cx - appW / 2, appY - appH / 2, appW, appH);
				g.restore();

				D.label(g, app.short, cx, appY - 5, { size: 9.5, mono: true, color: isOn ? C.ink : C.inkFaint, align: 'center' });
				D.label(g, (app.watt >= 1000 ? num(app.watt / 1000, 1) + 'kW' : app.watt + 'W'), cx, appY + 7, {
					size: 8.5, mono: true, color: isOn && ev.energized ? C.accent : C.inkFaint, align: 'center'
				});

				/* 正常電流動畫點 */
				if (isOn && ev.energized) {
					drawDotsOnSeg(g, lx, yL, lx, appY - appH / 2, 2, dotPhase, COL_LIVE, 1.9);
					drawDotsOnSeg(g, nx, appY - appH / 2, nx, yN, 2, dotPhase, COL_NEUT, 1.9);
				}
			}

			/* 主幹流動點 */
			if (ev.energized && ev.actualI > 0.05) {
				drawDotsOnSeg(g, lStart, topY - 4, fuseX, topY - 4, 2, dotPhase, COL_LIVE, 2.0);
				drawDotsOnSeg(g, railL, yL, railEnd, yL, 7, dotPhase, COL_LIVE, 2.1);
				drawDotsOnSeg(g, railEnd, yN, railL, yN, 7, dotPhase, COL_NEUT, 2.1);
			}

			/* 底部安全／故障模擬說明區 */
			var botTop = Math.round(H * 0.74);
			var botBot = H - 26; /* 留 24px 給 .dl-hint */
			var botH = Math.max(36, botBot - botTop);

			if (state.fault) {
				/* 電水壺外殼漏電路徑 */
				var kx = kettleCx;
				var kTop = appY - appH / 2;
				var kBot = appY + appH / 2;
				D.label(g, '⚡漏電', kx, kBot + 9, { size: 8.5, mono: true, color: COL_DANGER, align: 'center', bg: C.paper0, pad: 1 });

				if (state.hasEarth) {
					/* 有地線: 漏電電流走地線回大地 → RCD 跳掣 */
					var eLineX = kx + appW / 2 - 4;
					D.line(g, eLineX, kTop, eLineX, yE, { color: COL_EARTH, width: 2.5 });
					D.line(g, railL, yE, eLineX, yE, { color: COL_EARTH, width: 2.5 });
					drawDotsOnSeg(g, eLineX, kTop, eLineX, yE, 3, faultPhase, '#88d420', 2.4);
					drawDotsOnSeg(g, eLineX, yE, railL, yE, 4, faultPhase, '#88d420', 2.4);

					var bX = 14;
					var bW = W - 28;
					g.save();
					g.fillStyle = 'rgba(31,111,67,0.09)';
					g.strokeStyle = COL_OK;
					g.lineWidth = 1.2;
					g.fillRect(bX, botTop + 2, bW, botH - 4);
					g.strokeRect(bX, botTop + 2, bW, botH - 4);
					g.restore();
					D.label(g, '有地線保護：漏電電流改走地線 E', bX + 8, botTop + botH * 0.36, { size: 9.5, mono: true, color: COL_OK });
					D.label(g, 'L/N 電流失衡 → RCD 立刻跳掣斷電（安全）', bX + 8, botTop + botH * 0.72, { size: 9, mono: true, color: C.inkDim });
				} else {
					/* 無地線: 外殼帶電 → 經人體導向地面 */
					var pX = Math.min(W - 30, kettleRight + Math.max(18, W * 0.05));
					var pH = Math.max(30, Math.min(44, H - botTop + 6));
					drawPerson(g, pX, appY - 12, pH, true);
					D.line(g, kettleRight, appY + 2, pX - pH * 0.28, appY - 12 + pH * 0.44, { color: COL_DANGER, width: 1.6, dash: [3, 2] });
					drawDotsOnSeg(g, kettleRight, appY + 2, pX - pH * 0.28, appY - 12 + pH * 0.44, 2, faultPhase, COL_DANGER, 2.2);
					drawDotsOnSeg(g, pX, appY, pX, appY - 12 + pH, 3, faultPhase, COL_DANGER, 2.2);

					var dX = Math.min(W * 0.34, pX + 24);
					var dW = Math.max(140, W - dX - 12);
					if (W < 420) { dX = 14; dW = W - 28; }
					g.save();
					g.fillStyle = 'rgba(192,43,32,0.1)';
					g.strokeStyle = COL_DANGER;
					g.lineWidth = 1.4;
					g.fillRect(dX, botTop + 2, dW, botH - 4);
					g.strokeRect(dX, botTop + 2, dW, botH - 4);
					g.restore();
					D.label(g, '⚠ 無地線：觸電危險！', dX + 8, botTop + botH * 0.36, { size: 9.5, mono: true, color: COL_DANGER });
					D.label(g, '外殼帶 220 V，漏電電流經人體入地', dX + 8, botTop + botH * 0.72, { size: 9, mono: true, color: C.inkDim });
				}
			} else if (state.fuseBlown) {
				var fbX = 14;
				var fbW = W - 28;
				g.save();
				g.fillStyle = 'rgba(176,101,8,0.1)';
				g.strokeStyle = COL_WARN;
				g.lineWidth = 1.2;
				g.fillRect(fbX, botTop + 4, fbW, botH - 6);
				g.strokeRect(fbX, botTop + 4, fbW, botH - 6);
				g.restore();
				D.label(g, '保險絲熔斷：需求電流 ' + num(ev.I, 2) + ' A 超過額定值 ' + state.fuseRating + ' A', fbX + 10, botTop + botH * 0.38, { size: 10, mono: true, color: COL_WARN });
				D.label(g, '先關掉部分家電，再按「重設保險絲／RCD」恢復供電', fbX + 10, botTop + botH * 0.7, { size: 9.5, mono: true, color: C.inkDim });
			} else if (state.rcdTripped) {
				var rtX = 14;
				var rtW = W - 28;
				g.save();
				g.fillStyle = 'rgba(31,111,67,0.08)';
				g.strokeStyle = COL_OK;
				g.lineWidth = 1.2;
				g.fillRect(rtX, botTop + 4, rtW, botH - 6);
				g.strokeRect(rtX, botTop + 4, rtW, botH - 6);
				g.restore();
				D.label(g, 'RCD 仍處於跳掣斷電狀態', rtX + 10, botTop + botH * 0.38, { size: 10, mono: true, color: COL_OK });
				D.label(g, '排除漏電故障後按「重設保險絲／RCD」恢復供電', rtX + 10, botTop + botH * 0.7, { size: 9.5, mono: true, color: C.inkDim });
			} else {
				/* 正常圖例與負載條 */
				var barX = 14;
				var barW = W - 28;
				var barY = botTop + 18;
				var ratio = clamp(ev.I / state.fuseRating, 0, 1.2);
				D.label(g, '保險絲負載：' + num(ev.I, 2) + ' / ' + state.fuseRating + ' A', barX, botTop + 8, { size: 9.5, mono: true, color: C.inkDim });
				g.save();
				g.fillStyle = C.paper2 || C.paper1;
				g.fillRect(barX, barY, barW, 10);
				g.fillStyle = ratio > 0.85 ? COL_WARN : COL_OK;
				g.fillRect(barX, barY, Math.min(barW, barW * (ev.I / state.fuseRating)), 10);
				g.strokeStyle = C.lineStrong;
				g.lineWidth = 1;
				g.strokeRect(barX, barY, barW, 10);
				g.restore();
				D.label(g, 'L 火線（棕紅）　N 中性線（藍）　E 地線（黃綠）', barX, barY + 22, { size: 9, mono: true, color: C.inkFaint });
			}
		}

		/* ------------------------------------------------------------ 同步 */

		function sync(redraw) {
			var ev = evaluateProtections();

			fHrsOut.textContent = num(state.hours, 1) + ' h/日';
			outP.textContent = num(ev.P, 0) + ' W';
			outI.textContent = num(ev.I, 2) + ' A';
			outKwh.textContent = num(ev.kwhMonth, 1) + ' 度';
			outCost.textContent = 'HK$' + num(ev.costMonth, 1);

			outStatus.textContent = ev.statusText;
			outStatus.classList.remove('ci-status--ok', 'ci-status--warn', 'ci-status--danger');
			if (ev.status === 'ok') outStatus.classList.add('ci-status--ok');
			else if (ev.status === 'shock') outStatus.classList.add('ci-status--danger');
			else outStatus.classList.add('ci-status--warn');

			btnFault.classList.toggle('is-on', state.fault);
			btnFault.setAttribute('aria-pressed', state.fault ? 'true' : 'false');
			btnFault.textContent = state.fault ? '解除外殼漏電' : '觸發外殼漏電';

			btnEarthOn.classList.toggle('is-on', state.hasEarth);
			btnEarthOff.classList.toggle('is-on', !state.hasEarth);
			btnEarthOn.setAttribute('aria-pressed', state.hasEarth ? 'true' : 'false');
			btnEarthOff.setAttribute('aria-pressed', !state.hasEarth ? 'true' : 'false');

			renderTex(texI, 'I = \\frac{P}{V} = \\frac{' + Math.round(ev.P) + '}{220} = ' + num(ev.I, 2) + '\\,\\mathrm{A}');
			renderTex(texE, 'E = Pt = ' + num(ev.P / 1000, 2) + ' \\times ' + num(state.hours, 1) + ' \\times 30 = ' + num(ev.kwhMonth, 1) + '\\,\\mathrm{kW\\cdot h}');
			liveSub.textContent = '月電費 = ' + num(ev.kwhMonth, 1) + ' × HK$1.2 = HK$' + num(ev.costMonth, 2) + ' · 實際電流 = ' + num(ev.actualI, 2) + ' A';

			if (redraw !== false) draw();
		}

		/* ------------------------------------------------------------ 事件 */

		btnEarthOn.addEventListener('click', function () {
			state.hasEarth = true;
			sync();
		});
		btnEarthOff.addEventListener('click', function () {
			state.hasEarth = false;
			sync();
		});
		btnFault.addEventListener('click', function () {
			state.fault = !state.fault;
			sync();
		});
		btnReset.addEventListener('click', function () {
			state.fuseBlown = false;
			state.rcdTripped = false;
			sync();
		});
		fHrs.addEventListener('input', function () {
			state.hours = clamp(parseFloat(fHrs.value), 0.5, 12);
			sync();
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: 2200 W / 220 V = 10.0 A 及月電費計算 */
		(function selfCheck() {
			var iKettle = 2200 / V_MAINS;
			var kwh = (2200 / 1000) * 2 * DAYS;
			var cost = kwh * RATE;
			var worst = Math.max(
				Math.abs(iKettle - 10.0),
				Math.abs(kwh - 132.0),
				Math.abs(cost - 158.4)
			);
			mount.setAttribute('data-dm-check', worst < 1e-10 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		sync(false);
		if (ctx.reduced) {
			draw();
		} else {
			ctx.raf(function (dt) {
				var ev = evaluateProtections();
				if (ev.energized && ev.actualI > 0.05) {
					dotPhase = (dotPhase + dt * Math.min(0.65, 0.04 * ev.actualI + 0.08)) % 1;
				}
				if (state.fault) {
					faultPhase = (faultPhase + dt * 0.9) % 1;
				}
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
