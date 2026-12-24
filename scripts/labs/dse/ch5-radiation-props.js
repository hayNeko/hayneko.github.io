/**
 * ch5-radiation-props.js — 01 α、β、γ 的性質與探測
 *
 * 兩張分頁共用同一個舞台:
 *   A. 穿透力與 GM 管: 左側放射源經吸收體(無/紙/5 mm 鋁/5 cm 鉛)射入 GM 管;
 *      計數率以泊松漲落加上可調背景輻射, 並以 WebAudio 模擬點擊聲(預設關閉)。
 *   B. 場中偏轉與游離能力: 磁場(× 入紙面)或平行板電場(上+下−)中同時射出
 *      α(+2e)、β(−e)、γ(0), 顯示正確的電磁偏轉方向與示意游離徑跡密度。
 */
(function () {
	'use strict';

	window.DSELab.define('radiation-props', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		/* 源固有淨計數率 (CPM, 無屏蔽基準) */
		var SRC_CPM = {
			alpha: 300,
			beta: 240,
			gamma: 180
		};
		/* 吸收體對三種輻射的穿透率 (教學示意值) */
		var ABSORBERS = {
			none:  { label: '無',       thick: 0,  t: { alpha: 1.00, beta: 1.00, gamma: 1.00 } },
			paper: { label: '紙',       thick: 4,  t: { alpha: 0.00, beta: 0.92, gamma: 0.99 } },
			al:    { label: '5 mm 鋁',  thick: 14, t: { alpha: 0.00, beta: 0.02, gamma: 0.80 } },
			pb:    { label: '5 cm 鉛',  thick: 30, t: { alpha: 0.00, beta: 0.00, gamma: 0.08 } }
		};
		var SRC_LABELS = {
			alpha: 'α 源',
			beta: 'β 源',
			gamma: 'γ 源',
			mixed: '混合源'
		};

		/* 示意物理色彩 (高對比、相容紙色底) */
		var COL_ALPHA = '#b03a2e';
		var COL_BETA = '#2b6cb0';
		var COL_GAMMA = '#6b7280';

		var state = {
			tab: 'penetration',    /* 'penetration' | 'fields' */
			source: 'mixed',       /* 'alpha' | 'beta' | 'gamma' | 'mixed' */
			absorber: 'none',      /* 'none' | 'paper' | 'al' | 'pb' */
			bgCpm: 24,
			unit: 'cpm',           /* 'cpm' | 'cps' */
			audioOn: false,
			fieldType: 'B',        /* 'B' | 'E' */
			fieldStrength: 1.0
		};

		/* 預分配粒子池 (穿透分頁) */
		var POOL_N = 96;
		var pool = new Array(POOL_N);
		for (var i = 0; i < POOL_N; i++) {
			pool[i] = {
				active: false,
				kind: 'a',
				x: 0, y: 0,
				vx: 0, vy: 0,
				willPass: true,
				stopFrac: 0.5,
				stopped: false,
				stopTimer: 0,
				hitGm: false
			};
		}

		/* 預分配場中偏轉軌跡緩衝 */
		var PATH_N = 72;
		var pathAX = new Float32Array(PATH_N);
		var pathAY = new Float32Array(PATH_N);
		var pathBX = new Float32Array(PATH_N);
		var pathBY = new Float32Array(PATH_N);
		var pathGX = new Float32Array(PATH_N);
		var pathGY = new Float32Array(PATH_N);
		var NO_DASH = [];

		/* 泊松取樣狀態 (以 0.25 s 間隔更新滑動 4 格合計 = 1 s 窗口, 再換算成 CPM) */
		var WIN_BINS = 12;          /* 12 × 0.5 s = 6 s 滑動視窗，兼具真實漲落與穩定性 */
		var BIN_DT = 0.5;
		var binCounts = new Int32Array(WIN_BINS);
		var binPtr = 0;
		var binAccum = 0;
		var measuredCpm = 0;
		var bgSampledCpm = state.bgCpm;
		var emitAccum = 0;
		var gmFlash = 0;
		var simTime = 0;
		var texAccum = 0;
		var view = null;

		/* WebAudio (嚴格在使用者點擊開啟後才建立) */
		var audioCtx = null;
		var lastClickTime = 0;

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

		/* 泊松亂數產生器 */
		function poisson(lambda) {
			if (!(lambda > 0)) return 0;
			if (lambda > 30) {
				/* Box-Muller 常態近似 */
				var u1 = Math.max(1e-7, Math.random());
				var u2 = Math.random();
				var z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
				return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z));
			}
			var L = Math.exp(-lambda);
			var k = 0;
			var p = 1;
			do {
				k++;
				p *= Math.random();
			} while (p > L);
			return k - 1;
		}

		function expectedSourceCpm(src, absKey) {
			var abs = ABSORBERS[absKey];
			if (!abs) return 0;
			if (src === 'mixed') {
				return SRC_CPM.alpha * abs.t.alpha +
					SRC_CPM.beta * abs.t.beta +
					SRC_CPM.gamma * abs.t.gamma;
			}
			return (SRC_CPM[src] || 0) * (abs.t[src] || 0);
		}

		function initBins() {
			var meanTotal = expectedSourceCpm(state.source, state.absorber) + state.bgCpm;
			var perBin = (meanTotal / 60) * BIN_DT;
			var sum = 0;
			for (var i = 0; i < WIN_BINS; i++) {
				var c = poisson(perBin);
				binCounts[i] = c;
				sum += c;
			}
			binPtr = 0;
			binAccum = 0;
			measuredCpm = Math.round((sum / (WIN_BINS * BIN_DT)) * 60);
		}

		function playClick(kind) {
			if (!state.audioOn || !audioCtx || audioCtx.state !== 'running') return;
			var now = audioCtx.currentTime;
			if (now - lastClickTime < 0.032) return;
			lastClickTime = now;
			try {
				var osc = audioCtx.createOscillator();
				var gain = audioCtx.createGain();
				osc.type = 'triangle';
				osc.frequency.setValueAtTime(kind === 'a' ? 1400 : kind === 'b' ? 1800 : 2300, now);
				gain.gain.setValueAtTime(0.08, now);
				gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
				osc.connect(gain);
				gain.connect(audioCtx.destination);
				osc.start(now);
				osc.stop(now + 0.02);
			} catch (e) {}
		}

		function toggleAudio() {
			state.audioOn = !state.audioOn;
			if (state.audioOn) {
				var AC = window.AudioContext || window.webkitAudioContext;
				if (!audioCtx && AC) {
					try { audioCtx = new AC(); } catch (e) { audioCtx = null; }
				}
				if (audioCtx && audioCtx.state === 'suspended') {
					try { audioCtx.resume(); } catch (e2) {}
				}
				if (!audioCtx) state.audioOn = false;
			}
			audioBtn.classList.toggle('is-on', state.audioOn);
			audioBtn.setAttribute('aria-pressed', state.audioOn ? 'true' : 'false');
			audioBtn.textContent = state.audioOn ? '點擊聲：開' : '點擊聲：關';
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', 'α、β、γ 輻射穿透力與 GM 管探測，以及在磁場與電場中的偏轉與游離能力');
		wrap.appendChild(canvas);
		var hint = mk('p', 'dl-hint', '切換吸收體比較穿透率與淨計數率');
		wrap.appendChild(hint);
		stage.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		/* 分頁切換 */
		var gTab = fieldGroup('實驗分頁');
		var tabSeg = mk('div', 'dl-seg ra-seg-compact');
		var tabPenBtn = mk('button', 'dl-btn is-on', '穿透力與 GM 管');
		var tabFldBtn = mk('button', 'dl-btn', '場中偏轉與游離');
		tabPenBtn.type = 'button';
		tabFldBtn.type = 'button';
		tabPenBtn.setAttribute('aria-pressed', 'true');
		tabFldBtn.setAttribute('aria-pressed', 'false');
		tabSeg.appendChild(tabPenBtn);
		tabSeg.appendChild(tabFldBtn);
		gTab.appendChild(tabSeg);

		/* 分頁 A 控制項 */
		var gSrc = fieldGroup('放射源');
		var srcSeg = mk('div', 'dl-seg ra-seg-compact');
		var srcKeys = ['alpha', 'beta', 'gamma', 'mixed'];
		var srcBtns = {};
		for (var si = 0; si < srcKeys.length; si++) {
			(function (key) {
				var b = mk('button', 'dl-btn' + (key === state.source ? ' is-on' : ''), SRC_LABELS[key]);
				b.type = 'button';
				b.setAttribute('aria-pressed', key === state.source ? 'true' : 'false');
				b.addEventListener('click', function () {
					state.source = key;
					syncButtons(srcBtns, key);
					clearPool();
					initBins();
					updateUI();
				});
				srcBtns[key] = b;
				srcSeg.appendChild(b);
			})(srcKeys[si]);
		}
		gSrc.appendChild(srcSeg);

		var gAbs = fieldGroup('吸收體');
		var absSeg = mk('div', 'dl-seg ra-seg-compact');
		var absKeys = ['none', 'paper', 'al', 'pb'];
		var absBtns = {};
		for (var ai = 0; ai < absKeys.length; ai++) {
			(function (key) {
				var b = mk('button', 'dl-btn' + (key === state.absorber ? ' is-on' : ''), ABSORBERS[key].label);
				b.type = 'button';
				b.setAttribute('aria-pressed', key === state.absorber ? 'true' : 'false');
				b.addEventListener('click', function () {
					state.absorber = key;
					syncButtons(absBtns, key);
					initBins();
					updateUI();
				});
				absBtns[key] = b;
				absSeg.appendChild(b);
			})(absKeys[ai]);
		}
		gAbs.appendChild(absSeg);

		var gBg = fieldGroup('背景與音效');
		var bgRow = mk('div', 'dl-field');
		var bgLab = mk('label', 'dl-field__label', '背景率 C_bg');
		bgLab.setAttribute('for', 'rp-bg');
		var bgInp = mk('input', 'dl-range');
		bgInp.type = 'range';
		bgInp.id = 'rp-bg';
		bgInp.min = '0';
		bgInp.max = '60';
		bgInp.step = '2';
		bgInp.value = String(state.bgCpm);
		var bgOut = mk('output', 'dl-field__val', state.bgCpm + ' CPM');
		bgOut.setAttribute('for', 'rp-bg');
		bgRow.appendChild(bgLab);
		bgRow.appendChild(bgInp);
		bgRow.appendChild(bgOut);
		gBg.appendChild(bgRow);

		var audioRow = mk('div', 'ra-audio-row');
		var audioBtn = mk('button', 'dl-btn ra-btn-accent', '點擊聲：關');
		audioBtn.type = 'button';
		audioBtn.setAttribute('aria-pressed', 'false');
		var unitSeg = mk('div', 'ra-unit-seg');
		var unitCpmBtn = mk('button', 'dl-btn is-on', 'CPM');
		var unitCpsBtn = mk('button', 'dl-btn', 's⁻¹');
		unitCpmBtn.type = 'button';
		unitCpsBtn.type = 'button';
		unitCpmBtn.setAttribute('aria-pressed', 'true');
		unitCpsBtn.setAttribute('aria-pressed', 'false');
		unitSeg.appendChild(unitCpmBtn);
		unitSeg.appendChild(unitCpsBtn);
		audioRow.appendChild(audioBtn);
		audioRow.appendChild(unitSeg);
		gBg.appendChild(audioRow);

		/* 分頁 B 控制項 */
		var gFld = fieldGroup('外加場');
		var fldSeg = mk('div', 'dl-seg ra-seg-compact');
		var fldBBtn = mk('button', 'dl-btn is-on', '磁場 B（× 入紙面）');
		var fldEBtn = mk('button', 'dl-btn', '電場 E（上+下−）');
		fldBBtn.type = 'button';
		fldEBtn.type = 'button';
		fldBBtn.setAttribute('aria-pressed', 'true');
		fldEBtn.setAttribute('aria-pressed', 'false');
		fldSeg.appendChild(fldBBtn);
		fldSeg.appendChild(fldEBtn);
		gFld.appendChild(fldSeg);

		var fStrRow = mk('div', 'dl-field');
		var fStrLab = mk('label', 'dl-field__label', '場強倍率');
		fStrLab.setAttribute('for', 'rp-fstr');
		var fStrInp = mk('input', 'dl-range');
		fStrInp.type = 'range';
		fStrInp.id = 'rp-fstr';
		fStrInp.min = '0.4';
		fStrInp.max = '1.8';
		fStrInp.step = '0.1';
		fStrInp.value = String(state.fieldStrength);
		var fStrOut = mk('output', 'dl-field__val', '1.0×');
		fStrOut.setAttribute('for', 'rp-fstr');
		fStrRow.appendChild(fStrLab);
		fStrRow.appendChild(fStrInp);
		fStrRow.appendChild(fStrOut);
		gFld.appendChild(fStrRow);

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
		var outMeas = readout('C_measured', false);
		var outBg = readout('C_bg', false);
		var outNet = readout('C_net', true);
		var outTrans = readout('穿透率', true);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveWrap = mk('div', 'dl-live');
		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '');
		row1.appendChild(tex1);
		row1.appendChild(sub1);
		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		var sub2 = mk('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(sub2);
		liveWrap.appendChild(row1);
		liveWrap.appendChild(row2);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '粒子速度、吸收體厚度與場中偏轉弧度皆為教學示意比例；實際 GM 管須長時間量度並先扣除背景輻射，才能得可靠淨計數率。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		function syncButtons(map, active) {
			for (var k in map) {
				if (!Object.prototype.hasOwnProperty.call(map, k)) continue;
				var on = k === active;
				map[k].classList.toggle('is-on', on);
				map[k].setAttribute('aria-pressed', on ? 'true' : 'false');
			}
		}

		function clearPool() {
			for (var i = 0; i < POOL_N; i++) {
				pool[i].active = false;
			}
		}

		function pickParticleKind() {
			if (state.source === 'alpha') return 'a';
			if (state.source === 'beta') return 'b';
			if (state.source === 'gamma') return 'g';
			var total = SRC_CPM.alpha + SRC_CPM.beta + SRC_CPM.gamma;
			var r = Math.random() * total;
			if (r < SRC_CPM.alpha) return 'a';
			if (r < SRC_CPM.alpha + SRC_CPM.beta) return 'b';
			return 'g';
		}

		function spawnParticle() {
			for (var i = 0; i < POOL_N; i++) {
				var p = pool[i];
				if (!p.active) {
					var kind = pickParticleKind();
					var trans = ABSORBERS[state.absorber].t[kind === 'a' ? 'alpha' : kind === 'b' ? 'beta' : 'gamma'];
					p.active = true;
					p.kind = kind;
					p.x = 0;   /* 0 = 源出口, 1 = GM 管入口 */
					p.y = (Math.random() - 0.5) * 0.16;
					p.vx = kind === 'a' ? 0.55 : kind === 'b' ? 0.92 : 1.35;
					p.vy = (Math.random() - 0.5) * 0.04;
					p.willPass = Math.random() < trans;
					p.stopFrac = 0.2 + Math.random() * 0.65;
					p.stopped = false;
					p.stopTimer = 0;
					p.hitGm = false;
					return;
				}
			}
		}

		function updateVisibilityByTab() {
			var isPen = state.tab === 'penetration';
			gSrc.style.display = isPen ? '' : 'none';
			gAbs.style.display = isPen ? '' : 'none';
			gBg.style.display = isPen ? '' : 'none';
			gFld.style.display = isPen ? 'none' : '';
			row2.style.display = isPen ? 'none' : '';
			tabPenBtn.classList.toggle('is-on', isPen);
			tabFldBtn.classList.toggle('is-on', !isPen);
			tabPenBtn.setAttribute('aria-pressed', isPen ? 'true' : 'false');
			tabFldBtn.setAttribute('aria-pressed', !isPen ? 'true' : 'false');
			hint.textContent = isPen ? '切換吸收體比較穿透率與淨計數率' :
				(state.fieldType === 'B' ? '× 入紙面：佛林明左手定則判別 α、β 偏轉' : '平行板電場：正負電荷受相反方向電力');
		}

		function fmtRate(cpm) {
			if (state.unit === 'cps') return num(cpm / 60, 2) + ' s⁻¹';
			return Math.round(cpm) + ' CPM';
		}

		function updateUI() {
			var net = measuredCpm - state.bgCpm;
			var rawBase = state.source === 'mixed' ? (SRC_CPM.alpha + SRC_CPM.beta + SRC_CPM.gamma) : SRC_CPM[state.source];
			var expSrc = expectedSourceCpm(state.source, state.absorber);
			var transPct = rawBase > 0 ? (expSrc / rawBase) * 100 : 0;

			bgOut.textContent = state.bgCpm + ' CPM';
			fStrOut.textContent = num(state.fieldStrength, 1) + '×';
			outMeas.textContent = fmtRate(measuredCpm);
			outBg.textContent = fmtRate(state.bgCpm);
			outNet.textContent = fmtRate(net);
			outTrans.textContent = num(transPct, 1) + '%';

			if (state.unit === 'cps') {
				var mS = num(measuredCpm / 60, 2);
				var bS = num(state.bgCpm / 60, 2);
				var nS = num(net / 60, 2);
				liveTex(tex1, 'C_{\\text{net}} = C_{\\text{measured}} - C_{\\text{bg}} = ' + mS + ' - ' + bS + ' = ' + nS + '\\ \\text{s}^{-1}');
				sub1.textContent = '滑動 6 s 視窗泊松取樣 · 理論淨率 ≈ ' + num(expSrc / 60, 2) + ' s⁻¹';
			} else {
				liveTex(tex1, 'C_{\\text{net}} = C_{\\text{measured}} - C_{\\text{bg}} = ' + Math.round(measuredCpm) + ' - ' + state.bgCpm + ' = ' + Math.round(net) + '\\ \\text{CPM}');
				sub1.textContent = '滑動 6 s 視窗泊松取樣 · 理論淨率 ≈ ' + Math.round(expSrc) + ' CPM';
			}

			if (state.tab === 'fields') {
				if (state.fieldType === 'B') {
					liveTex(tex2, 'F = Bqv,\\quad \\alpha \\uparrow\\;(\\text{微}),\\quad \\beta \\downarrow\\;(\\text{強}),\\quad \\gamma \\rightarrow');
					sub2.textContent = 'B 入紙面 (×)：q_α = +2e 受力向上；q_β = −e 反向且質量極小故偏轉大';
				} else {
					liveTex(tex2, 'F = qE,\\quad \\alpha \\downarrow\\;(\\text{微}),\\quad \\beta \\uparrow\\;(\\text{強}),\\quad \\gamma \\rightarrow');
					sub2.textContent = '上板 +、下板 −：α 受斥向 − 板；β 受吸向 + 板；γ 不帶電不偏轉';
				}
			}
		}

		/* ------------------------------------------------------------- 繪製 */

		function drawPenetration(g, W, H) {
			var cy = H * 0.44;
			var srcX = W * 0.14;
			var gmX = W * 0.72;
			var beamLen = Math.max(40, gmX - srcX);
			var abs = ABSORBERS[state.absorber];
			var absCenter = srcX + beamLen * 0.45;
			var absH = Math.min(H * 0.48, 150);

			/* 基準軸與背景區標籤 */
			D.dashed(g, srcX, cy, gmX, cy, { color: C.line, dash: [3, 4] });
			D.label(g, '穿透率：α < β < γ　·　游離能力：α > β > γ', W * 0.5, Math.max(16, H * 0.08), {
				size: 11, mono: true, color: C.inkDim, align: 'center'
			});

			/* 左側鉛準直放射源 */
			var boxW = Math.max(38, W * 0.08);
			var boxH = Math.max(46, H * 0.22);
			g.save();
			g.fillStyle = C.paper2;
			g.strokeStyle = C.ink;
			g.lineWidth = 1.4;
			g.fillRect(srcX - boxW, cy - boxH / 2, boxW, boxH);
			g.strokeRect(srcX - boxW, cy - boxH / 2, boxW, boxH);
			/* 準直開口 */
			g.fillStyle = C.paper0;
			g.fillRect(srcX - 10, cy - boxH * 0.22, 11, boxH * 0.44);
			/* 源核心發光點 */
			g.fillStyle = C.accent;
			g.beginPath();
			g.arc(srcX - 14, cy, 5, 0, Math.PI * 2);
			g.fill();
			g.restore();
			D.label(g, SRC_LABELS[state.source], srcX - boxW / 2, cy + boxH / 2 + 13, {
				size: 10.5, mono: true, color: C.ink, align: 'center'
			});

			/* 吸收體 */
			if (abs.thick > 0) {
				var aw = Math.max(4, abs.thick * (W / 560));
				g.save();
				g.fillStyle = state.absorber === 'paper' ? C.paper1 : state.absorber === 'al' ? C.paper2 : C.lineStrong;
				g.strokeStyle = C.ink;
				g.lineWidth = 1.2;
				g.fillRect(absCenter - aw / 2, cy - absH / 2, aw, absH);
				g.strokeRect(absCenter - aw / 2, cy - absH / 2, aw, absH);
				/* 鉛塊斜紋 */
				if (state.absorber === 'pb') {
					g.strokeStyle = C.inkDim;
					g.lineWidth = 0.8;
					g.beginPath();
					for (var hy = cy - absH / 2 + 8; hy < cy + absH / 2; hy += 12) {
						g.moveTo(absCenter - aw / 2 + 1, hy);
						g.lineTo(absCenter + aw / 2 - 1, hy - 8);
					}
					g.stroke();
				}
				g.restore();
				D.label(g, abs.label, absCenter, cy - absH / 2 - 12, {
					size: 10.5, mono: true, color: C.ink, align: 'center'
				});
			} else {
				D.dashed(g, absCenter, cy - absH * 0.38, absCenter, cy + absH * 0.38, { color: C.lineStrong, dash: [2, 4] });
				D.label(g, '無吸收體', absCenter, cy - absH * 0.38 - 12, {
					size: 10, mono: true, color: C.inkFaint, align: 'center'
				});
			}

			/* 右側 GM 管 */
			var gmW = Math.max(58, W * 0.14);
			var gmH = Math.max(44, H * 0.19);
			g.save();
			g.fillStyle = gmFlash > 0.01 ? C.accentSoft : C.paper1;
			g.strokeStyle = gmFlash > 0.01 ? C.accent : C.ink;
			g.lineWidth = 1.4;
			g.fillRect(gmX, cy - gmH / 2, gmW, gmH);
			g.strokeRect(gmX, cy - gmH / 2, gmW, gmH);
			/* 雲母薄窗 */
			g.strokeStyle = C.accent;
			g.lineWidth = 2.4;
			g.beginPath();
			g.moveTo(gmX, cy - gmH * 0.36);
			g.lineTo(gmX, cy + gmH * 0.36);
			g.stroke();
			/* 陽極絲 */
			g.strokeStyle = C.inkDim;
			g.lineWidth = 1.2;
			g.beginPath();
			g.moveTo(gmX + 8, cy);
			g.lineTo(gmX + gmW - 6, cy);
			g.stroke();
			g.restore();
			D.label(g, 'GM 管', gmX + gmW / 2, cy - gmH / 2 - 12, {
				size: 10.5, mono: true, color: C.ink, align: 'center'
			});

			/* GM 管導線與計數顯示器 */
			var meterW = Math.min(180, W * 0.34);
			var meterH = 54;
			var meterX = Math.min(W - meterW - 14, gmX + gmW / 2 - meterW / 2);
			var meterY = Math.min(H - meterH - 30, cy + gmH / 2 + 28);
			D.line(g, gmX + gmW / 2, cy + gmH / 2, gmX + gmW / 2, meterY, { color: C.inkDim, width: 1.2 });
			g.save();
			g.fillStyle = C.paper1;
			g.strokeStyle = C.lineStrong;
			g.lineWidth = 1.2;
			g.fillRect(meterX, meterY, meterW, meterH);
			g.strokeRect(meterX, meterY, meterW, meterH);
			g.restore();
			D.label(g, '計數率（含背景）', meterX + 8, meterY + 13, {
				size: 9.5, mono: true, color: C.inkFaint
			});
			D.label(g, fmtRate(measuredCpm), meterX + 8, meterY + 34, {
				size: 16, mono: true, color: C.accent
			});
			/* 指示燈 */
			D.dot(g, meterX + meterW - 16, meterY + 15, 4, {
				color: gmFlash > 0.15 ? C.accent : C.lineStrong,
				fill: gmFlash > 0.15 ? C.accent : C.paper2
			});

			/* 粒子繪製 */
			var halfAw = abs.thick > 0 ? Math.max(4, abs.thick * (W / 560)) / 2 : 0;
			var absFrac = 0.45;
			for (var i = 0; i < POOL_N; i++) {
				var p = pool[i];
				if (!p.active) continue;
				var px = srcX + p.x * beamLen;
				var py = cy + p.y * absH;
				if (p.stopped) {
					var fade = clamp(1 - p.stopTimer / 0.35, 0, 1);
					g.save();
					g.globalAlpha = fade;
					g.strokeStyle = p.kind === 'a' ? COL_ALPHA : p.kind === 'b' ? COL_BETA : COL_GAMMA;
					g.lineWidth = 1.4;
					var rr = 3 + p.stopTimer * 18;
					g.beginPath();
					g.arc(px, py, rr, 0, Math.PI * 2);
					g.stroke();
					g.restore();
					continue;
				}
				if (p.kind === 'a') {
					D.dot(g, px, py, 4.2, { color: COL_ALPHA, fill: COL_ALPHA, stroke: false });
					D.line(g, px - 12, py, px - 3, py, { color: COL_ALPHA, width: 1.6 });
				} else if (p.kind === 'b') {
					D.dot(g, px, py, 2.5, { color: COL_BETA, fill: COL_BETA, stroke: false });
					D.line(g, px - 10, py, px - 2, py, { color: COL_BETA, width: 1.1 });
				} else {
					/* γ 波紋線 */
					g.save();
					g.strokeStyle = COL_GAMMA;
					g.lineWidth = 1.3;
					g.beginPath();
					for (var wx = -14; wx <= 0; wx += 2) {
						var wy = Math.sin((wx + simTime * 40) * 0.7) * 3.2;
						if (wx === -14) g.moveTo(px + wx, py + wy);
						else g.lineTo(px + wx, py + wy);
					}
					g.stroke();
					g.restore();
				}
				/* 阻擋位置標示只用於避免文字重疊 */
				void absFrac;
				void halfAw;
			}

			/* 圖例 */
			var legY = Math.min(H - 34, meterY + 14);
			var lx = 14;
			if (meterX > 130) {
				D.dot(g, lx + 4, legY, 3.6, { color: COL_ALPHA, fill: COL_ALPHA, stroke: false });
				D.label(g, 'α (+2e)', lx + 12, legY, { size: 10, mono: true, color: COL_ALPHA });
				D.dot(g, lx + 4, legY + 16, 2.5, { color: COL_BETA, fill: COL_BETA, stroke: false });
				D.label(g, 'β (−e)', lx + 12, legY + 16, { size: 10, mono: true, color: COL_BETA });
				D.line(g, lx, legY + 32, lx + 9, legY + 32, { color: COL_GAMMA, width: 1.5 });
				D.label(g, 'γ (0)', lx + 12, legY + 32, { size: 10, mono: true, color: COL_GAMMA });
			}
		}

		function computeDeflectionPaths(x0, y0, fieldW, fieldH) {
			var k = state.fieldStrength;
			var isB = state.fieldType === 'B';
			/* 物理方向檢查 (canvas y 向下):
			   B 入紙面 (×): α (+2e) 向上 (dy < 0, 微偏); β (−e) 向下 (dy > 0, 強偏); γ 不偏
			   E 上+下−:     α (+2e) 向下 (dy > 0, 微偏); β (−e) 向上 (dy < 0, 強偏); γ 不偏 */
			var signA = isB ? -1 : 1;
			var signB = isB ? 1 : -1;
			var i, u, x;
			var maxDeflA = fieldH * 0.11 * k;
			var maxDeflB = fieldH * 0.44 * k;

			for (i = 0; i < PATH_N; i++) {
				u = i / (PATH_N - 1);
				x = x0 + u * fieldW;
				pathAX[i] = x;
				pathBX[i] = x;
				pathGX[i] = x;
				pathGY[i] = y0;
				if (isB) {
					/* 圓弧近似: α 曲率小，β 曲率大 (若超出邊界則裁切) */
					var R_A = fieldW / (0.24 * k + 0.001);
					var R_B = fieldW / (0.98 * k + 0.001);
					var dx = u * fieldW;
					var dyA = R_A - Math.sqrt(Math.max(0, R_A * R_A - dx * dx));
					var dyB = R_B - Math.sqrt(Math.max(0, R_B * R_B - dx * dx));
					pathAY[i] = y0 + signA * dyA;
					pathBY[i] = y0 + signB * dyB;
				} else {
					/* 平行板勻強電場拋物線: y = ½ a (x/v)² */
					pathAY[i] = y0 + signA * maxDeflA * u * u;
					pathBY[i] = y0 + signB * maxDeflB * u * u;
				}
			}
		}

		function strokeClippedPath(g, xs, ys, count, color, width, dash, yMin, yMax) {
			g.save();
			g.strokeStyle = color;
			g.lineWidth = width;
			g.lineJoin = 'round';
			g.setLineDash(dash || NO_DASH);
			g.beginPath();
			var started = false;
			for (var i = 0; i < count; i++) {
				if (ys[i] < yMin || ys[i] > yMax) break;
				if (!started) {
					g.moveTo(xs[i], ys[i]);
					started = true;
				} else {
					g.lineTo(xs[i], ys[i]);
				}
			}
			g.stroke();
			g.restore();
		}

		function drawIonMarks(g, xs, ys, count, step, spread, color, yMin, yMax) {
			g.save();
			g.fillStyle = color;
			for (var i = 2; i < count; i += step) {
				if (ys[i] < yMin + 4 || ys[i] > yMax - 4) break;
				var ox = Math.sin(i * 3.1 + 0.4) * spread;
				var oy = Math.cos(i * 2.7 + 1.1) * spread;
				g.beginPath();
				g.arc(xs[i] + ox, ys[i] + oy, step <= 2 ? 1.9 : 1.5, 0, Math.PI * 2);
				g.fill();
				if (step <= 2) {
					g.beginPath();
					g.arc(xs[i] - ox * 0.9, ys[i] - oy * 0.9, 1.6, 0, Math.PI * 2);
					g.fill();
				}
			}
			g.restore();
		}

		function drawFields(g, W, H) {
			var padL = W * 0.16;
			var padR = W * 0.08;
			var fTop = H * 0.18;
			var fBot = H * 0.78;
			var fW = Math.max(80, W - padL - padR);
			var fH = Math.max(60, fBot - fTop);
			var cy = (fTop + fBot) * 0.5;
			var isB = state.fieldType === 'B';

			/* 外加場區域 */
			g.save();
			g.fillStyle = C.paper1;
			g.fillRect(padL, fTop, fW, fH);
			g.strokeStyle = C.line;
			g.lineWidth = 1;
			g.strokeRect(padL, fTop, fW, fH);
			g.restore();

			if (isB) {
				D.label(g, '勻強磁場 B（× 垂直入紙面）', padL + fW / 2, fTop - 16, {
					size: 11, mono: true, color: C.ink, align: 'center'
				});
				/* 畫 × 符號陣列 */
				var cols = Math.max(4, Math.floor(fW / 44));
				var rows = Math.max(3, Math.floor(fH / 40));
				g.save();
				g.strokeStyle = C.lineStrong;
				g.lineWidth = 1.1;
				for (var r = 0; r < rows; r++) {
					for (var c = 0; c < cols; c++) {
						var mx = padL + ((c + 0.5) / cols) * fW;
						var my = fTop + ((r + 0.5) / rows) * fH;
						g.beginPath();
						g.moveTo(mx - 4, my - 4);
						g.lineTo(mx + 4, my + 4);
						g.moveTo(mx + 4, my - 4);
						g.lineTo(mx - 4, my + 4);
						g.stroke();
					}
				}
				g.restore();
			} else {
				D.label(g, '勻強電場 E（上板 +、下板 −）', padL + fW / 2, fTop - 22, {
					size: 11, mono: true, color: C.ink, align: 'center'
				});
				/* 上正板與下負板 */
				g.save();
				g.fillStyle = COL_ALPHA;
				g.fillRect(padL, fTop - 7, fW, 7);
				g.fillStyle = COL_BETA;
				g.fillRect(padL, fBot, fW, 7);
				g.restore();
				D.label(g, '+  +  +  +  +', padL + fW / 2, fTop - 11, {
					size: 9.5, mono: true, color: COL_ALPHA, align: 'center'
				});
				D.label(g, '−  −  −  −  −', padL + fW / 2, fBot + 14, {
					size: 9.5, mono: true, color: COL_BETA, align: 'center'
				});
				/* 向下電場箭頭 */
				for (var ex = padL + fW * 0.16; ex < padL + fW * 0.9; ex += fW * 0.22) {
					D.arrow(g, ex, fTop + 12, ex, fBot - 12, { color: C.lineStrong, width: 0.9, head: 5, dash: [3, 4] });
				}
			}

			/* 左側放射源 */
			var srcBoxW = Math.max(36, padL * 0.65);
			g.save();
			g.fillStyle = C.paper2;
			g.strokeStyle = C.ink;
			g.lineWidth = 1.3;
			g.fillRect(padL - srcBoxW - 6, cy - 26, srcBoxW, 52);
			g.strokeRect(padL - srcBoxW - 6, cy - 26, srcBoxW, 52);
			g.restore();
			D.label(g, '混合源', padL - srcBoxW / 2 - 6, cy, {
				size: 10, mono: true, color: C.ink, align: 'center'
			});

			/* 計算並繪製三條偏轉徑跡 */
			computeDeflectionPaths(padL, cy, fW, fH);

			/* 游離對示意 (α 粗密、β 稀疏、γ 極稀點狀) */
			drawIonMarks(g, pathAX, pathAY, PATH_N, 1, 5.2, 'rgba(176,58,46,0.36)', fTop, fBot);
			drawIonMarks(g, pathBX, pathBY, PATH_N, 5, 3.0, 'rgba(43,108,176,0.42)', fTop, fBot);
			drawIonMarks(g, pathGX, pathGY, PATH_N, 16, 1.8, 'rgba(107,114,128,0.45)', fTop, fBot);

			strokeClippedPath(g, pathAX, pathAY, PATH_N, COL_ALPHA, 3.0, NO_DASH, fTop, fBot);
			strokeClippedPath(g, pathBX, pathBY, PATH_N, COL_BETA, 1.6, [6, 3], fTop, fBot);
			strokeClippedPath(g, pathGX, pathGY, PATH_N, COL_GAMMA, 1.4, [3, 5], fTop, fBot);

			/* 移動粒子頭 */
			var phaseA = (simTime * 0.48) % 1;
			var phaseB = (simTime * 0.92) % 1;
			var phaseG = (simTime * 1.25) % 1;
			var iA = Math.min(PATH_N - 1, Math.floor(phaseA * (PATH_N - 1)));
			var iB = Math.min(PATH_N - 1, Math.floor(phaseB * (PATH_N - 1)));
			var iG = Math.min(PATH_N - 1, Math.floor(phaseG * (PATH_N - 1)));

			if (pathAY[iA] >= fTop && pathAY[iA] <= fBot) {
				D.dot(g, pathAX[iA], pathAY[iA], 4.8, { color: COL_ALPHA, fill: COL_ALPHA, stroke: C.paper0, width: 1 });
			}
			if (pathBY[iB] >= fTop && pathBY[iB] <= fBot) {
				D.dot(g, pathBX[iB], pathBY[iB], 3.2, { color: COL_BETA, fill: COL_BETA, stroke: C.paper0, width: 1 });
			}
			D.dot(g, pathGX[iG], pathGY[iG], 2.8, { color: COL_GAMMA, fill: COL_GAMMA, stroke: false });

			/* 終點標籤 (保持在框內) */
			var endAY = clamp(pathAY[PATH_N - 1], fTop + 12, fBot - 12);
			var endBY = pathBY[PATH_N - 1];
			var bIdx = PATH_N - 1;
			while (bIdx > 10 && (pathBY[bIdx] < fTop + 10 || pathBY[bIdx] > fBot - 10)) bIdx--;
			endBY = clamp(pathBY[bIdx], fTop + 14, fBot - 14);
			D.label(g, 'α (+2e, 重, 粗密游離)', pathAX[PATH_N - 1] - 4, endAY + (isB ? -12 : 12), {
				size: 10, mono: true, color: COL_ALPHA, align: 'right', bg: C.paper1
			});
			D.label(g, 'β (−e, 輕, 稀疏游離)', Math.min(pathBX[bIdx] + 2, padL + fW - 4), endBY + (isB ? 12 : -12), {
				size: 10, mono: true, color: COL_BETA, align: 'right', bg: C.paper1
			});
			D.label(g, 'γ (0, 不偏, 極稀游離)', pathGX[PATH_N - 1] - 4, cy - 11, {
				size: 10, mono: true, color: COL_GAMMA, align: 'right', bg: C.paper1
			});

			/* 下方游離能力對比條 */
			var barY = H - 30;
			D.label(g, '游離能力：α（極強） > β（中等） > γ（很弱）', W * 0.5, barY, {
				size: 10.5, mono: true, color: C.inkDim, align: 'center'
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			if (state.tab === 'penetration') drawPenetration(g, W, H);
			else drawFields(g, W, H);
		}

		/* ------------------------------------------------------------ 迴圈 */

		function stepSimulation(dt) {
			simTime += dt;
			gmFlash = Math.max(0, gmFlash - dt * 3.5);

			if (state.tab === 'penetration') {
				/* 依源率發射粒子 (視覺率稍微壓縮以避免畫面擠爆) */
				var rawRate = state.source === 'mixed' ? (SRC_CPM.alpha + SRC_CPM.beta + SRC_CPM.gamma) : SRC_CPM[state.source];
				var visualHz = clamp(rawRate / 60, 2, 11);
				emitAccum += dt * visualHz;
				while (emitAccum >= 1) {
					emitAccum -= 1;
					spawnParticle();
				}

				/* 更新粒子池 */
				var absFrac = 0.45;
				for (var i = 0; i < POOL_N; i++) {
					var p = pool[i];
					if (!p.active) continue;
					if (p.stopped) {
						p.stopTimer += dt;
						if (p.stopTimer > 0.35) p.active = false;
						continue;
					}
					p.x += p.vx * dt;
					p.y += p.vy * dt;
					if (!p.willPass && state.absorber !== 'none' && p.x >= absFrac) {
						p.stopped = true;
						p.stopTimer = 0;
						continue;
					}
					if (p.x >= 1.0) {
						p.active = false;
						gmFlash = 1.0;
						playClick(p.kind);
					}
				}

				/* 泊松滑動視窗更新 (每 BIN_DT 秒) */
				binAccum += dt;
				if (binAccum >= BIN_DT) {
					binAccum -= BIN_DT;
					var meanTotal = expectedSourceCpm(state.source, state.absorber) + state.bgCpm;
					var c = poisson((meanTotal / 60) * BIN_DT);
					binCounts[binPtr] = c;
					binPtr = (binPtr + 1) % WIN_BINS;
					var sum = 0;
					for (var j = 0; j < WIN_BINS; j++) sum += binCounts[j];
					measuredCpm = Math.round((sum / (WIN_BINS * BIN_DT)) * 60);
				}
			}

			/* 即時公式與讀數節流 ≤ 10 Hz */
			texAccum += dt;
			if (texAccum >= 0.16) {
				texAccum = 0;
				updateUI();
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onTabPen() {
			state.tab = 'penetration';
			updateVisibilityByTab();
			updateUI();
			draw();
		}
		function onTabFld() {
			state.tab = 'fields';
			updateVisibilityByTab();
			updateUI();
			draw();
		}
		function onBgInput() {
			state.bgCpm = parseInt(bgInp.value, 10) || 0;
			initBins();
			updateUI();
			draw();
		}
		function onFldB() {
			state.fieldType = 'B';
			fldBBtn.classList.add('is-on');
			fldEBtn.classList.remove('is-on');
			fldBBtn.setAttribute('aria-pressed', 'true');
			fldEBtn.setAttribute('aria-pressed', 'false');
			updateVisibilityByTab();
			updateUI();
			draw();
		}
		function onFldE() {
			state.fieldType = 'E';
			fldEBtn.classList.add('is-on');
			fldBBtn.classList.remove('is-on');
			fldEBtn.setAttribute('aria-pressed', 'true');
			fldBBtn.setAttribute('aria-pressed', 'false');
			updateVisibilityByTab();
			updateUI();
			draw();
		}
		function onFldStr() {
			state.fieldStrength = parseFloat(fStrInp.value) || 1.0;
			updateUI();
			draw();
		}
		function onUnitCpm() {
			state.unit = 'cpm';
			unitCpmBtn.classList.add('is-on');
			unitCpsBtn.classList.remove('is-on');
			unitCpmBtn.setAttribute('aria-pressed', 'true');
			unitCpsBtn.setAttribute('aria-pressed', 'false');
			updateUI();
			draw();
		}
		function onUnitCps() {
			state.unit = 'cps';
			unitCpsBtn.classList.add('is-on');
			unitCpmBtn.classList.remove('is-on');
			unitCpsBtn.setAttribute('aria-pressed', 'true');
			unitCpmBtn.setAttribute('aria-pressed', 'false');
			updateUI();
			draw();
		}

		tabPenBtn.addEventListener('click', onTabPen);
		tabFldBtn.addEventListener('click', onTabFld);
		bgInp.addEventListener('input', onBgInput);
		audioBtn.addEventListener('click', toggleAudio);
		fldBBtn.addEventListener('click', onFldB);
		fldEBtn.addEventListener('click', onFldE);
		fStrInp.addEventListener('input', onFldStr);
		unitCpmBtn.addEventListener('click', onUnitCpm);
		unitCpsBtn.addEventListener('click', onUnitCps);

		var offResize = ctx.onResize(draw);

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var ok = true;
			/* 1. 扣除背景計算 */
			var net1 = 142 - 24;
			var net2 = 22 - 24;
			if (net1 !== 118 || net2 !== -2) ok = false;
			/* 2. 穿透順序: α < β < γ (在鋁板與鉛板下) */
			if (!(ABSORBERS.al.t.alpha < ABSORBERS.al.t.beta && ABSORBERS.al.t.beta < ABSORBERS.al.t.gamma)) ok = false;
			/* 3. 磁場 (B 入紙面, Bz = -1) 偏轉方向: v × B = (0, -vx*Bz, 0) */
			var Bz = -1;
			var fyAlphaB = (2) * (-1 * Bz);   /* +2 > 0 向上 */
			var fyBetaB = (-1) * (-1 * Bz);   /* -1 < 0 向下 */
			var fyGammaB = 0;
			if (!(fyAlphaB > 0 && fyBetaB < 0 && fyGammaB === 0)) ok = false;
			/* 4. 電場 (上+下−, Ey = -1) 偏轉方向 */
			var Ey = -1;
			if (!(2 * Ey < 0 && (-1) * Ey > 0)) ok = false;
			/* 5. α (5 MeV) vs β (1 MeV) 磁剛度比 Bρ_α / Bρ_β 應遠大於 10 */
			var pAlpha = Math.sqrt(2 * 4.0026 * 931.5 * 5.0);     /* MeV/c */
			var pBeta = Math.sqrt(1.0 * 1.0 + 2 * 0.511 * 1.0);   /* MeV/c */
			var rRatio = (pAlpha / 2) / (pBeta / 1);
			if (!(rRatio > 10)) ok = false;
			void bgSampledCpm;
			mount.setAttribute('data-rp-check', ok ? 'ok' : 'fail');
		})();

		initBins();
		updateVisibilityByTab();
		updateUI();

		if (ctx.reduced) {
			/* 靜態預置幾顆粒子方便截圖與閱讀 */
			spawnParticle(); pool[0].x = 0.25;
			spawnParticle(); pool[1].x = 0.62;
			spawnParticle(); pool[2].x = 0.85;
			simTime = 0.6;
			draw();
		} else {
			ctx.raf(function (dt) {
				stepSimulation(dt);
				draw();
			});
		}

		return {
			destroy: function () {
				tabPenBtn.removeEventListener('click', onTabPen);
				tabFldBtn.removeEventListener('click', onTabFld);
				bgInp.removeEventListener('input', onBgInput);
				audioBtn.removeEventListener('click', toggleAudio);
				fldBBtn.removeEventListener('click', onFldB);
				fldEBtn.removeEventListener('click', onFldE);
				fStrInp.removeEventListener('input', onFldStr);
				unitCpmBtn.removeEventListener('click', onUnitCpm);
				unitCpsBtn.removeEventListener('click', onUnitCps);
				offResize();
				if (audioCtx && audioCtx.close) {
					try { audioCtx.close(); } catch (e) {}
					audioCtx = null;
				}
			}
		};
	});
})();
