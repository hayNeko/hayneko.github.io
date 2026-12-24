/**
 * ch5-half-life.js — 02 半衰期與隨機衰變
 *
 * 左半邊顯示 20×20 (N₀ = 400) 顆獨立原子核，每步嚴格以
 *   p = 1 - 2^(-Δt / T₁/₂)
 * 進行隨機衰變，衰變瞬間閃爍提示；右半邊同步繪製 N–t 模擬階梯點與
 * 理論指數衰減曲線 N₀(1/2)^(t/T₁/₂)。另附碳-14 定年計算器 (T₁/₂ = 5730 年)。
 */
(function () {
	'use strict';

	window.DSELab.define('half-life', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var GRID_DIM = 20;
		var N0 = GRID_DIM * GRID_DIM;   /* 400 */
		var C14_HALF = 5730;            /* 年 */
		var C14_K = Math.LN2 / C14_HALF;
		var SPAN_HL = 5;                /* N–t 圖橫軸顯示 5 個半衰期 */
		var MAX_HIST = 240;

		var state = {
			mode: 'sim',                /* 'sim' | 'dating' */
			tHalf: 5.0,                 /* 2–20 s */
			playing: !ctx.reduced,
			t: 0,
			aliveCount: N0,
			c14Pct: 50                  /* 5–95% */
		};

		/* 預分配定長緩衝 (每幀零配置) */
		var alive = new Uint8Array(N0);
		var flash = new Float32Array(N0);
		var histT = new Float32Array(MAX_HIST);
		var histN = new Int16Array(MAX_HIST);
		var histLen = 0;
		var sampleAccum = 0;
		var texAccum = 0;
		var view = null;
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

		function resetSim(keepPlay) {
			for (var i = 0; i < N0; i++) {
				alive[i] = 1;
				flash[i] = 0;
			}
			state.t = 0;
			state.aliveCount = N0;
			histT[0] = 0;
			histN[0] = N0;
			histLen = 1;
			sampleAccum = 0;
			if (!keepPlay && ctx.reduced) state.playing = false;
			syncPlayBtn();
		}

		function c14AgeYears(pct) {
			var frac = clamp(pct / 100, 0.01, 0.999);
			return -Math.log(frac) / C14_K;
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '400 顆原子核隨機衰變網格與 N–t 理論指數衰減曲線對比');
		wrap.appendChild(canvas);
		var hint = mk('p', 'dl-hint', '重跑可比較不同隨機樣本與理論曲線的漲落');
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		/* 模式切換 */
		var gMode = fieldGroup('顯示模式');
		var modeSeg = mk('div', 'dl-seg ra-seg-compact');
		var btnSim = mk('button', 'dl-btn is-on', '隨機衰變模擬');
		var btnDat = mk('button', 'dl-btn', '碳-14 定年');
		btnSim.type = 'button';
		btnDat.type = 'button';
		btnSim.setAttribute('aria-pressed', 'true');
		btnDat.setAttribute('aria-pressed', 'false');
		modeSeg.appendChild(btnSim);
		modeSeg.appendChild(btnDat);
		gMode.appendChild(modeSeg);

		/* 模擬參數 */
		var gParam = fieldGroup('衰變控制');
		var thRow = mk('div', 'dl-field');
		var thLab = mk('label', 'dl-field__label', '半衰期 T₁/₂');
		thLab.setAttribute('for', 'hl-th');
		var thInp = mk('input', 'dl-range');
		thInp.type = 'range';
		thInp.id = 'hl-th';
		thInp.min = '2';
		thInp.max = '20';
		thInp.step = '0.5';
		thInp.value = String(state.tHalf);
		var thOut = mk('output', 'dl-field__val', num(state.tHalf, 1) + ' s');
		thOut.setAttribute('for', 'hl-th');
		thRow.appendChild(thLab);
		thRow.appendChild(thInp);
		thRow.appendChild(thOut);
		gParam.appendChild(thRow);

		var actRow = mk('div', 'ra-btn-row');
		var playBtn = mk('button', 'dl-btn ra-btn-accent', state.playing ? '暫停' : '播放');
		var resetBtn = mk('button', 'dl-btn', '重跑');
		playBtn.type = 'button';
		resetBtn.type = 'button';
		actRow.appendChild(playBtn);
		actRow.appendChild(resetBtn);
		gParam.appendChild(actRow);

		/* 碳-14 定年計算器 (常駐於面板，拖動即同步顯示定年曲線) */
		var gC14 = fieldGroup('碳-14 定年（T₁/₂ = 5730 年）');
		var c14Box = mk('div', 'ra-c14-box');
		var c14Head = mk('div', 'ra-c14-head');
		c14Head.appendChild(mk('span', 'ra-c14-title', '反推樣本年代'));
		var c14AgeInline = mk('span', 'ra-c14-age', '5730 年');
		c14Head.appendChild(c14AgeInline);
		c14Box.appendChild(c14Head);

		var c14Row = mk('div', 'dl-field');
		var c14Lab = mk('label', 'dl-field__label', '剩餘比例');
		c14Lab.setAttribute('for', 'hl-c14');
		var c14Inp = mk('input', 'dl-range');
		c14Inp.type = 'range';
		c14Inp.id = 'hl-c14';
		c14Inp.min = '5';
		c14Inp.max = '95';
		c14Inp.step = '1';
		c14Inp.value = String(state.c14Pct);
		var c14Out = mk('output', 'dl-field__val', state.c14Pct + '%');
		c14Out.setAttribute('for', 'hl-c14');
		c14Row.appendChild(c14Lab);
		c14Row.appendChild(c14Inp);
		c14Row.appendChild(c14Out);
		c14Box.appendChild(c14Row);
		gC14.appendChild(c14Box);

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
		var outN = readout('剩餘 N', false);
		var outDec = readout('已衰變 N₀−N', true);
		var outA = readout('活度 A (=kN)', true);
		var outK = readout('衰變常數 k', true);
		var outT = readout('時間 t', false);
		var outAge = readout('C-14 年代', true);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		row1.appendChild(tex1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		row2.appendChild(tex2);
		var row3 = mk('div', 'dl-live__row');
		var tex3 = mk('span', 'dl-live__tex');
		var sub3 = mk('p', 'dl-live__sub', '');
		row3.appendChild(tex3);
		row3.appendChild(sub3);
		liveWrap.appendChild(row1);
		liveWrap.appendChild(row2);
		liveWrap.appendChild(row3);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '模擬時間尺度為數秒以利觀察（真實核素半衰期可由微秒至數十億年）；深紅方格為未衰變核，淡灰為已衰變核，衰變瞬間閃爍。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停自動播放，可按「播放」或「重跑」。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncPlayBtn() {
			playBtn.textContent = state.playing ? '暫停' : '播放';
			playBtn.classList.toggle('is-on', state.playing);
			playBtn.setAttribute('aria-pressed', state.playing ? 'true' : 'false');
		}

		function syncModeUI() {
			var isSim = state.mode === 'sim';
			btnSim.classList.toggle('is-on', isSim);
			btnDat.classList.toggle('is-on', !isSim);
			btnSim.setAttribute('aria-pressed', isSim ? 'true' : 'false');
			btnDat.setAttribute('aria-pressed', !isSim ? 'true' : 'false');
			row3.style.display = isSim ? '' : 'none';
			hint.textContent = isSim ? '重跑可比較不同隨機樣本與理論曲線的漲落' : '拖動「剩餘比例」沿曲線反推碳-14 年代';
		}

		function updateUI() {
			var k = Math.LN2 / state.tHalf;
			var A = k * state.aliveCount;
			var dec = N0 - state.aliveCount;
			var nTheo = N0 * Math.pow(0.5, state.t / state.tHalf);
			var age = c14AgeYears(state.c14Pct);

			thOut.textContent = num(state.tHalf, 1) + ' s';
			c14Out.textContent = state.c14Pct + '%';
			c14AgeInline.textContent = Math.round(age).toLocaleString('en-US') + ' 年';

			outN.textContent = String(state.aliveCount);
			outDec.textContent = String(dec);
			outA.textContent = num(A, 1) + ' s⁻¹';
			outK.textContent = num(k, 3) + ' s⁻¹';
			outT.textContent = num(state.t, 2) + ' s';
			outAge.textContent = Math.round(age).toLocaleString('en-US') + ' 年';

			if (state.mode === 'sim') {
				liveTex(tex1, 'N = N_0\\left(\\tfrac{1}{2}\\right)^{t/T_{1/2}} = 400\\left(\\tfrac{1}{2}\\right)^{' + num(state.t, 1) + '/' + num(state.tHalf, 1) + '} = ' + num(nTheo, 1));
				liveTex(tex2, 'k = \\frac{\\ln 2}{T_{1/2}} = \\frac{0.693}{' + num(state.tHalf, 1) + '} = ' + num(k, 3) + '\\ \\text{s}^{-1}');
				liveTex(tex3, 'A = kN = ' + num(k, 3) + ' \\times ' + state.aliveCount + ' = ' + num(A, 1) + '\\ \\text{s}^{-1}');
				sub3.textContent = '模擬 N = ' + state.aliveCount + ' · 理論 N = ' + num(nTheo, 1) + ' · 差值 ' + (state.aliveCount - Math.round(nTheo));
			} else {
				var fracStr = num(state.c14Pct / 100, 2);
				liveTex(tex1, 't = -\\frac{\\ln(N/N_0)}{k} = -\\frac{\\ln(' + fracStr + ')}{1.21\\times 10^{-4}} \\approx ' + Math.round(age) + '\\ \\text{yr}');
				liveTex(tex2, 'k = \\frac{\\ln 2}{5730\\ \\text{yr}} = 1.21 \\times 10^{-4}\\ \\text{yr}^{-1}');
			}
		}

		/* ------------------------------------------------------------- 繪製 */

		function drawSim(g, W, H) {
			var stack = W < 440;
			var pad = 12;
			var gx, gy, gSize, px, py, pw, ph;

			if (stack) {
				gSize = Math.min(W - pad * 2, H * 0.44);
				gx = (W - gSize) * 0.5;
				gy = 18;
				px = pad + 26;
				py = gy + gSize + 24;
				pw = W - px - pad;
				ph = Math.max(60, H - py - 42);
			} else {
				gSize = Math.min(W * 0.42, H - 54);
				gx = pad + 4;
				gy = Math.max(24, (H - 26 - gSize) * 0.5 + 8);
				px = gx + gSize + 44;
				py = gy + 6;
				pw = Math.max(80, W - px - pad - 8);
				ph = Math.max(80, gSize - 12);
			}

			/* 左側 20×20 原子核網格 */
			D.label(g, 'N = ' + state.aliveCount + ' / ' + N0 + ' 未衰變', gx + gSize * 0.5, gy - 11, {
				size: 10.5, mono: true, color: C.ink, align: 'center'
			});
			var cell = gSize / GRID_DIM;
			var gap = Math.max(1, cell * 0.14);
			var box = cell - gap;
			for (var i = 0; i < N0; i++) {
				var r = (i / GRID_DIM) | 0;
				var c = i % GRID_DIM;
				var cx = gx + c * cell + gap * 0.5;
				var cy = gy + r * cell + gap * 0.5;
				if (alive[i]) {
					g.fillStyle = C.accent;
					g.fillRect(cx, cy, box, box);
				} else {
					g.fillStyle = C.paper2;
					g.fillRect(cx, cy, box, box);
					if (flash[i] > 0.02) {
						g.save();
						g.globalAlpha = clamp(flash[i], 0, 1);
						g.strokeStyle = C.accent;
						g.lineWidth = 1.6;
						var padF = (1 - flash[i]) * 2.5;
						g.strokeRect(cx - padF, cy - padF, box + padF * 2, box + padF * 2);
						g.fillStyle = '#f59e0b';
						g.fillRect(cx, cy, box, box);
						g.restore();
					}
				}
			}

			/* 右側 N–t 圖 */
			var tMax = SPAN_HL * state.tHalf;
			D.frame(g, px, py, pw, ph, { color: C.line, width: 1 });
			D.label(g, 'N–t（實線模擬 · 虛線理論）', px + 6, py - 10, {
				size: 10, mono: true, color: C.inkDim
			});

			/* 半衰期垂直虛線與 N₀/2, N₀/4, N₀/8 水平參考線 */
			var hl;
			for (hl = 1; hl <= SPAN_HL; hl++) {
				var tx = px + (hl / SPAN_HL) * pw;
				D.dashed(g, tx, py, tx, py + ph, { color: C.line, dash: [2, 4] });
				D.label(g, hl + 'T½', tx, py + ph + 11, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			var levels = [
				{ v: N0, label: '400' },
				{ v: N0 * 0.5, label: '200' },
				{ v: N0 * 0.25, label: '100' },
				{ v: N0 * 0.125, label: '50' },
				{ v: 0, label: '0' }
			];
			for (var li = 0; li < levels.length; li++) {
				var ly = py + (1 - levels[li].v / N0) * ph;
				if (li > 0 && li < levels.length - 1) {
					D.dashed(g, px, ly, px + pw, ly, { color: C.line, dash: [2, 4] });
				}
				D.label(g, levels[li].label, px - 5, ly, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'right'
				});
			}

			/* 理論曲線 N₀(1/2)^(t/T₁/₂) */
			g.save();
			g.strokeStyle = C.inkDim;
			g.lineWidth = 1.4;
			g.setLineDash([5, 4]);
			g.beginPath();
			var steps = 80;
			for (var s = 0; s <= steps; s++) {
				var ts = (s / steps) * tMax;
				var ns = N0 * Math.pow(0.5, ts / state.tHalf);
				var sx = px + (s / steps) * pw;
				var sy = py + (1 - ns / N0) * ph;
				if (s === 0) g.moveTo(sx, sy);
				else g.lineTo(sx, sy);
			}
			g.stroke();
			g.restore();

			/* 模擬階梯線 */
			if (histLen > 0) {
				g.save();
				g.strokeStyle = C.accent;
				g.lineWidth = 1.9;
				g.setLineDash(NO_DASH);
				g.beginPath();
				for (var hi = 0; hi < histLen; hi++) {
					var hx = px + clamp(histT[hi] / tMax, 0, 1) * pw;
					var hy = py + (1 - histN[hi] / N0) * ph;
					if (hi === 0) g.moveTo(hx, hy);
					else {
						var prevY = py + (1 - histN[hi - 1] / N0) * ph;
						g.lineTo(hx, prevY);
						g.lineTo(hx, hy);
					}
				}
				g.stroke();
				g.restore();

				var lastX = px + clamp(state.t / tMax, 0, 1) * pw;
				var lastY = py + (1 - state.aliveCount / N0) * ph;
				D.dot(g, lastX, lastY, 3.6, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1 });
			}
		}

		function drawDating(g, W, H) {
			var padL = 48;
			var padR = 24;
			var padT = 36;
			var padB = 54;
			var pw = Math.max(80, W - padL - padR);
			var ph = Math.max(80, H - padT - padB);
			var maxYr = 30000;

			D.label(g, '碳-14 放射性定年曲線（T₁/₂ = 5730 年）', padL + pw * 0.5, 18, {
				size: 12, mono: true, color: C.ink, align: 'center'
			});
			D.frame(g, padL, padT, pw, ph, { color: C.lineStrong, width: 1 });

			/* 網格 */
			for (var yTick = 0; yTick <= 100; yTick += 25) {
				var yy = padT + (1 - yTick / 100) * ph;
				if (yTick > 0 && yTick < 100) D.dashed(g, padL, yy, padL + pw, yy, { color: C.line, dash: [2, 4] });
				D.label(g, yTick + '%', padL - 7, yy, { size: 10, mono: true, color: C.inkFaint, align: 'right' });
			}
			for (var xYr = 0; xYr <= maxYr; xYr += 5730) {
				var xx = padL + (xYr / maxYr) * pw;
				if (xYr > 0) D.dashed(g, xx, padT, xx, padT + ph, { color: C.line, dash: [2, 4] });
				D.label(g, Math.round(xYr / 1000 * 10) / 10 + 'k 年', xx, padT + ph + 14, {
					size: 9.5, mono: true, color: C.inkFaint, align: 'center'
				});
			}

			/* 指數衰減曲線 */
			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 2;
			g.beginPath();
			for (var i = 0; i <= 120; i++) {
				var yr = (i / 120) * maxYr;
				var pct = 100 * Math.pow(0.5, yr / C14_HALF);
				var cx = padL + (yr / maxYr) * pw;
				var cy = padT + (1 - pct / 100) * ph;
				if (i === 0) g.moveTo(cx, cy);
				else g.lineTo(cx, cy);
			}
			g.stroke();
			g.restore();

			/* 當前樣本投影 */
			var age = c14AgeYears(state.c14Pct);
			var sx = padL + clamp(age / maxYr, 0, 1) * pw;
			var sy = padT + (1 - state.c14Pct / 100) * ph;
			D.dashed(g, padL, sy, sx, sy, { color: C.accent, dash: [4, 3] });
			D.dashed(g, sx, sy, sx, padT + ph, { color: C.accent, dash: [4, 3] });
			D.dot(g, sx, sy, 5, { color: C.accent, fill: C.accent, stroke: C.paper0, width: 1.4 });
			D.label(g, state.c14Pct + '% → ' + Math.round(age).toLocaleString('en-US') + ' 年', clamp(sx + 8, padL + 10, padL + pw - 130), Math.max(padT + 14, sy - 14), {
				size: 11, mono: true, color: C.accent, bg: C.paper0
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			if (state.mode === 'sim') drawSim(g, W, H);
			else drawDating(g, W, H);
		}

		/* ------------------------------------------------------------ 迴圈 */

		function stepSim(dt) {
			/* 衰變閃爍淡出 */
			for (var f = 0; f < N0; f++) {
				if (flash[f] > 0) flash[f] = Math.max(0, flash[f] - dt * 2.4);
			}
			if (state.mode !== 'sim' || !state.playing) return;
			var tMax = SPAN_HL * state.tHalf;
			if (state.t >= tMax || state.aliveCount <= 0) {
				state.playing = false;
				syncPlayBtn();
				updateUI();
				return;
			}
			var stepDt = Math.min(dt, tMax - state.t);
			state.t += stepDt;
			/* 嚴格每步衰變機率 p = 1 - 2^(-Δt / T₁/₂) */
			var p = 1 - Math.pow(2, -stepDt / state.tHalf);
			var count = 0;
			for (var i = 0; i < N0; i++) {
				if (alive[i]) {
					if (Math.random() < p) {
						alive[i] = 0;
						flash[i] = 1.0;
					} else {
						count++;
					}
				}
			}
			state.aliveCount = count;

			sampleAccum += stepDt;
			var sampleGap = tMax / (MAX_HIST - 2);
			if (sampleAccum >= sampleGap && histLen < MAX_HIST) {
				sampleAccum = 0;
				histT[histLen] = state.t;
				histN[histLen] = state.aliveCount;
				histLen++;
			}

			texAccum += dt;
			if (texAccum >= 0.14) {
				texAccum = 0;
				updateUI();
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onModeSim() {
			state.mode = 'sim';
			syncModeUI();
			updateUI();
			draw();
		}
		function onModeDat() {
			state.mode = 'dating';
			syncModeUI();
			updateUI();
			draw();
		}
		function onThInput() {
			state.tHalf = clamp(parseFloat(thInp.value) || 5.0, 2, 20);
			resetSim(true);
			updateUI();
			draw();
		}
		function onPlay() {
			if (state.mode !== 'sim') {
				state.mode = 'sim';
				syncModeUI();
			}
			if (state.t >= SPAN_HL * state.tHalf || state.aliveCount === 0) {
				resetSim(true);
			}
			state.playing = !state.playing;
			syncPlayBtn();
			updateUI();
		}
		function onReset() {
			state.mode = 'sim';
			syncModeUI();
			resetSim(false);
			if (!ctx.reduced) state.playing = true;
			syncPlayBtn();
			updateUI();
			draw();
		}
		function onC14Input() {
			state.c14Pct = clamp(parseInt(c14Inp.value, 10) || 50, 5, 95);
			state.mode = 'dating';
			syncModeUI();
			updateUI();
			draw();
		}

		btnSim.addEventListener('click', onModeSim);
		btnDat.addEventListener('click', onModeDat);
		thInp.addEventListener('input', onThInput);
		playBtn.addEventListener('click', onPlay);
		resetBtn.addEventListener('click', onReset);
		c14Inp.addEventListener('input', onC14Input);

		var offResize = ctx.onResize(draw);

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var T = 5.0;
			var k = Math.LN2 / T;
			var ratio3 = Math.pow(0.5, (3 * T) / T);
			var p1 = 1 - Math.pow(2, -0.05 / T);
			var p2 = 1 - Math.exp(-k * 0.05);
			var age50 = c14AgeYears(50);
			var worst = 0;
			worst = Math.max(worst, Math.abs(ratio3 - 0.125));
			worst = Math.max(worst, Math.abs(k * T - Math.LN2));
			worst = Math.max(worst, Math.abs(p1 - p2));
			worst = Math.max(worst, Math.abs(age50 - C14_HALF) / C14_HALF);
			mount.setAttribute('data-hl-check', worst < 1e-10 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		resetSim(true);
		syncModeUI();
		syncPlayBtn();
		updateUI();
		draw();

		ctx.raf(function (dt) {
			stepSim(dt);
			draw();
		});

		return {
			destroy: function () {
				btnSim.removeEventListener('click', onModeSim);
				btnDat.removeEventListener('click', onModeDat);
				thInp.removeEventListener('input', onThInput);
				playBtn.removeEventListener('click', onPlay);
				resetBtn.removeEventListener('click', onReset);
				c14Inp.removeEventListener('input', onC14Input);
				offResize();
			}
		};
	});
})();
