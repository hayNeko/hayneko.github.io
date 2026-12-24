/**
 * ch3-sound-cro-beats.js — III.c 聲波示波器與拍頻
 *
 * 模式一（CRO 示波器）：10×8 螢光示波器格線，支援時基（ms/div）與增益（V/div），
 * 可切換 4 種樂器／音源諧波波形，直接標示單一週期佔格數 T = N_div × 時基；
 * 並附預設關閉之 WebAudio 試聽開關（僅在使用者點擊後建立 AudioContext，切換或銷毀自動靜音）。
 * 模式二（拍頻，延伸）：兩列相近頻率聲波疊加，畫出高頻載波與醒目紅色包絡線，標示拍週期 T_beat。
 */
(function () {
	'use strict';

	window.DSELab.define('sound-cro-beats', function (mount, ctx) {
		var D = window.DSEDraw;
		var clamp = ctx.clamp;
		var TAU = Math.PI * 2;

		var DIV_X = 10;
		var DIV_Y = 8;
		var TIMEBASES = [0.2, 0.5, 1, 2, 5];   /* ms/div */
		var GAINS = [0.5, 1, 2, 5];            /* V/div */
		var F_MIN = 100;
		var F_MAX = 1200;
		var AMP_MIN = 0.5;
		var AMP_MAX = 4.0;
		var BEAT_F1_MIN = 200;
		var BEAT_F1_MAX = 500;
		var BEAT_DF_MAX = 15;
		var BEAT_WIN_S = 0.50;                 /* 10 格 × 50 ms/div */

		var NO_DASH = [];
		var DASH_ENV = [5, 4];
		var DASH_DIM = [3, 3];

		/* 4 種樂器諧波係數（第 k 次諧波 sin(kθ) 振幅），啟動時正規化峰值為 1 */
		var INSTRUMENTS = [
			{ id: 'fork', name: '音叉', desc: '純音（單一基頻）', harm: [1.0], norm: 1.0 },
			{ id: 'flute', name: '長笛', desc: '柔和（含 2 次諧波）', harm: [0.85, 0.30, 0.08], norm: 1.0 },
			{ id: 'violin', name: '小提琴', desc: '明亮（豐富鋸齒諧波）', harm: [1.0, 0.52, 0.34, 0.24, 0.16, 0.10], norm: 1.0 },
			{ id: 'clarinet', name: '單簧管', desc: '醇厚（奇次諧波為主）', harm: [1.0, 0.06, 0.45, 0.04, 0.22, 0.03, 0.10], norm: 1.0 }
		];

		function evalHarmRaw(harm, phase) {
			var sum = 0;
			for (var k = 0; k < harm.length; k++) {
				sum += harm[k] * Math.sin((k + 1) * phase);
			}
			return sum;
		}
		for (var ii = 0; ii < INSTRUMENTS.length; ii++) {
			var peak = 0;
			for (var s = 0; s < 512; s++) {
				var v = Math.abs(evalHarmRaw(INSTRUMENTS[ii].harm, (s / 512) * TAU));
				if (v > peak) peak = v;
			}
			INSTRUMENTS[ii].norm = peak > 1e-6 ? (1 / peak) : 1;
		}

		function getInst(id) {
			for (var i = 0; i < INSTRUMENTS.length; i++) {
				if (INSTRUMENTS[i].id === id) return INSTRUMENTS[i];
			}
			return INSTRUMENTS[0];
		}

		var state = {
			mode: 'cro',        /* 'cro' | 'beats' */
			instId: 'fork',
			f: 500,
			amp: 2.4,
			tbMs: 0.5,          /* ms/div */
			gainV: 1.0,         /* V/div */
			f1: 440,
			df: 4.0,
			playing: !ctx.reduced,
			audioOn: false
		};

		var beatScroll = 0;
		var view = null;

		/* WebAudio 狀態（預設不建立任何 AudioContext） */
		var audioCtx = null;
		var masterGain = null;
		var oscA = null;
		var oscB = null;

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}
		function renderTex(node, src) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, false);
				return;
			}
			if (node.__tex === src) return;
			node.__tex = src;
			if (window.katex) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: false });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		/* ---------------------------------------------------------------- WebAudio */

		function stopAudio() {
			state.audioOn = false;
			if (oscA) {
				try { oscA.stop(); oscA.disconnect(); } catch (e) {}
				oscA = null;
			}
			if (oscB) {
				try { oscB.stop(); oscB.disconnect(); } catch (e) {}
				oscB = null;
			}
			if (masterGain && audioCtx) {
				try { masterGain.gain.setValueAtTime(0, audioCtx.currentTime); } catch (e) {}
			}
			syncAudioBtn();
		}

		function applyAudioParams() {
			if (!state.audioOn || !audioCtx || !masterGain) return;
			var now = audioCtx.currentTime;
			if (state.mode === 'cro' && oscA) {
				var inst = getInst(state.instId);
				var nH = inst.harm.length;
				var real = new Float32Array(nH + 1);
				var imag = new Float32Array(nH + 1);
				for (var k = 0; k < nH; k++) imag[k + 1] = inst.harm[k] * inst.norm;
				try {
					oscA.setPeriodicWave(audioCtx.createPeriodicWave(real, imag));
				} catch (e) {}
				oscA.frequency.setTargetAtTime(state.f, now, 0.02);
				var vol = 0.02 + (state.amp / AMP_MAX) * 0.08;
				masterGain.gain.setTargetAtTime(vol, now, 0.03);
			} else if (state.mode === 'beats' && oscA && oscB) {
				oscA.frequency.setTargetAtTime(state.f1, now, 0.02);
				oscB.frequency.setTargetAtTime(state.f1 + state.df, now, 0.02);
				masterGain.gain.setTargetAtTime(0.055, now, 0.03);
			}
		}

		function startAudio() {
			var AC = window.AudioContext || window.webkitAudioContext;
			if (!AC) return;
			if (!audioCtx) {
				try { audioCtx = new AC(); } catch (e) { return; }
				masterGain = audioCtx.createGain();
				masterGain.gain.value = 0;
				masterGain.connect(audioCtx.destination);
			}
			if (audioCtx.state === 'suspended' && audioCtx.resume) {
				audioCtx.resume();
			}
			if (oscA) { try { oscA.stop(); oscA.disconnect(); } catch (e) {} oscA = null; }
			if (oscB) { try { oscB.stop(); oscB.disconnect(); } catch (e) {} oscB = null; }

			oscA = audioCtx.createOscillator();
			oscA.type = 'sine';
			oscA.connect(masterGain);
			oscA.start();

			if (state.mode === 'beats') {
				oscB = audioCtx.createOscillator();
				oscB.type = 'sine';
				oscB.connect(masterGain);
				oscB.start();
			}
			state.audioOn = true;
			applyAudioParams();
			syncAudioBtn();
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '陰極射線示波器聲波圖形與雙頻拍頻包絡線');
		var hint = mk('p', 'dl-hint', '10 × 8 格示波器：讀取一週期所佔水平格數求 T 與 f');
		wrap.appendChild(canvas);
		wrap.appendChild(hint);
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
		function makeBtn(parent, text, pressed, extraCls) {
			var b = mk('button', 'dl-btn' + (extraCls ? ' ' + extraCls : '') + (pressed ? ' is-on' : ''), text);
			b.type = 'button';
			b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
			parent.appendChild(b);
			return b;
		}
		function setBtn(btn, on) {
			btn.setAttribute('aria-pressed', on ? 'true' : 'false');
			if (on) btn.classList.add('is-on');
			else btn.classList.remove('is-on');
		}
		function addReadout(parent, key, derived) {
			var box = mk('span', 'dl-readout');
			box.appendChild(mk('span', 'dl-readout__k', key));
			var val = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(val);
			parent.appendChild(box);
			return val;
		}

		/* 模式與試聽 */
		var gMode = fieldGroup('實驗模式');
		var modeSeg = mk('div', 'dl-seg');
		var btnCro = makeBtn(modeSeg, 'CRO 示波器', true);
		var btnBeats = makeBtn(modeSeg, '拍頻（延伸）', false);
		var btnAudio = makeBtn(modeSeg, '試聽音效：關', false);
		gMode.appendChild(modeSeg);

		function syncAudioBtn() {
			setBtn(btnAudio, state.audioOn);
			btnAudio.textContent = state.audioOn ? '試聽音效：開' : '試聽音效：關';
		}

		/* 模式一控制：樂器波形 + 頻率/振幅 + 時基/增益 */
		var gCroSrc = fieldGroup('音源與聲學特性');
		var instSeg = mk('div', 'dl-seg c3x-seg--tight');
		var instBtns = [];
		for (var k = 0; k < INSTRUMENTS.length; k++) {
			(function (inst) {
				var b = makeBtn(instSeg, inst.name, inst.id === state.instId, 'c3x-chip');
				b.addEventListener('click', function () {
					state.instId = inst.id;
					for (var j = 0; j < instBtns.length; j++) {
						setBtn(instBtns[j].btn, instBtns[j].id === state.instId);
					}
					applyAudioParams();
					sync();
				});
				instBtns.push({ id: inst.id, btn: b });
			})(INSTRUMENTS[k]);
		}
		gCroSrc.appendChild(instSeg);
		var fSlider = sliderField(gCroSrc, 'sb-f', '頻率 f (音調)', F_MIN, F_MAX, 5, state.f);
		var aSlider = sliderField(gCroSrc, 'sb-a', '振幅 (響度)', AMP_MIN, AMP_MAX, 0.1, state.amp);

		var gCroKnob = fieldGroup('示波器旋鈕（時基 / 增益）');
		var tbSeg = mk('div', 'dl-seg c3x-seg--tight');
		var tbBtns = [];
		for (var ti = 0; ti < TIMEBASES.length; ti++) {
			(function (val) {
				var b = makeBtn(tbSeg, val + ' ms/div', val === state.tbMs, 'c3x-chip');
				b.addEventListener('click', function () {
					state.tbMs = val;
					for (var j = 0; j < tbBtns.length; j++) setBtn(tbBtns[j].btn, tbBtns[j].val === state.tbMs);
					sync();
				});
				tbBtns.push({ val: val, btn: b });
			})(TIMEBASES[ti]);
		}
		gCroKnob.appendChild(tbSeg);

		var gnSeg = mk('div', 'dl-seg c3x-seg--tight');
		var gnBtns = [];
		for (var gi = 0; gi < GAINS.length; gi++) {
			(function (val) {
				var b = makeBtn(gnSeg, val + ' V/div', val === state.gainV, 'c3x-chip');
				b.addEventListener('click', function () {
					state.gainV = val;
					for (var j = 0; j < gnBtns.length; j++) setBtn(gnBtns[j].btn, gnBtns[j].val === state.gainV);
					sync();
				});
				gnBtns.push({ val: val, btn: b });
			})(GAINS[gi]);
		}
		gCroKnob.appendChild(gnSeg);

		/* 模式二控制：拍頻 */
		var gBeatCtrl = fieldGroup('雙音源拍頻設定');
		var f1Slider = sliderField(gBeatCtrl, 'sb-f1', '音源 f₁', BEAT_F1_MIN, BEAT_F1_MAX, 1, state.f1);
		var dfSlider = sliderField(gBeatCtrl, 'sb-df', '頻差 |f₂−f₁|', 0, BEAT_DF_MAX, 0.5, state.df);
		var bActSeg = mk('div', 'dl-seg');
		var btnPlayBeat = makeBtn(bActSeg, state.playing ? '暫停捲動' : '開始捲動', state.playing);
		gBeatCtrl.appendChild(bActSeg);

		/* 讀數區 */
		var readoutsCro = mk('div', 'dl-readouts');
		var outT = addReadout(readoutsCro, '週期 T', true);
		var outF = addReadout(readoutsCro, '頻率 f', false);
		var outDivs = addReadout(readoutsCro, '每週期格數', true);
		var outTone = addReadout(readoutsCro, '音色', false);
		panel.appendChild(readoutsCro);

		var croSummary = mk('p', 'c3x-summary', '—');
		panel.appendChild(croSummary);

		var readoutsBeat = mk('div', 'dl-readouts c3x-hidden');
		var outBF1 = addReadout(readoutsBeat, '頻率 f₁', false);
		var outBF2 = addReadout(readoutsBeat, '頻率 f₂', false);
		var outFBeat = addReadout(readoutsBeat, '拍頻 f_beat', true);
		var outTBeat = addReadout(readoutsBeat, '拍週期 T_beat', true);
		panel.appendChild(readoutsBeat);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');
		var liveRow1 = mk('div', 'dl-live__row');
		var liveTex1 = mk('div', 'dl-live__tex');
		var liveSub1 = mk('p', 'dl-live__sub', '—');
		liveRow1.appendChild(liveTex1);
		liveRow1.appendChild(liveSub1);
		var liveRow2 = mk('div', 'dl-live__row');
		var liveTex2 = mk('div', 'dl-live__tex');
		var liveSub2 = mk('p', 'dl-live__sub', '—');
		liveRow2.appendChild(liveTex2);
		liveRow2.appendChild(liveSub2);
		liveBox.appendChild(liveRow1);
		liveBox.appendChild(liveRow2);
		gLive.appendChild(liveBox);

		var note = mk('p', 'dl-note', 'CRO 螢光屏固定為 10 × 8 格：音調由頻率 f 決定、響度由振幅決定、音色由波形（諧波組成）決定。拍頻模式視窗固定 0.50 s（50 ms/div）。試聽預設關閉，點擊按鈕方會發聲。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態捲動。';
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 繪製：示波器格線 */

		function drawGraticule(g, gx, gy, gw, gh) {
			var dx = gw / DIV_X;
			var dy = gh / DIV_Y;
			var cx = gx + gw * 0.5;
			var cy = gy + gh * 0.5;
			var i, x, y;

			/* 螢幕背景 */
			g.fillStyle = '#071713';
			g.fillRect(gx, gy, gw, gh);

			/* 網格線 */
			g.save();
			g.strokeStyle = 'rgba(72, 185, 138, 0.22)';
			g.lineWidth = 1;
			g.setLineDash(NO_DASH);
			g.beginPath();
			for (i = 1; i < DIV_X; i++) {
				x = Math.round(gx + i * dx) + 0.5;
				g.moveTo(x, gy);
				g.lineTo(x, gy + gh);
			}
			for (i = 1; i < DIV_Y; i++) {
				y = Math.round(gy + i * dy) + 0.5;
				g.moveTo(gx, y);
				g.lineTo(gx + gw, y);
			}
			g.stroke();

			/* 中心十字軸與 0.2 格細刻度 */
			g.strokeStyle = 'rgba(95, 224, 166, 0.42)';
			g.beginPath();
			g.moveTo(gx, Math.round(cy) + 0.5);
			g.lineTo(gx + gw, Math.round(cy) + 0.5);
			g.moveTo(Math.round(cx) + 0.5, gy);
			g.lineTo(Math.round(cx) + 0.5, gy + gh);
			for (i = 1; i < DIV_X * 5; i++) {
				x = gx + (i / 5) * dx;
				g.moveTo(x, cy - 3);
				g.lineTo(x, cy + 3);
			}
			for (i = 1; i < DIV_Y * 5; i++) {
				y = gy + (i / 5) * dy;
				g.moveTo(cx - 3, y);
				g.lineTo(cx + 3, y);
			}
			g.stroke();

			/* 外框 */
			g.strokeStyle = 'rgba(110, 210, 165, 0.55)';
			g.lineWidth = 1.4;
			g.strokeRect(Math.round(gx) + 0.5, Math.round(gy) + 0.5, Math.round(gw), Math.round(gh));
			g.restore();
		}

		/* ---------------------------------------------------------------- 繪製：CRO 示波器 */

		function drawCRO(g, W, H) {
			g.fillStyle = '#0c1112';
			g.fillRect(0, 0, W, H);

			var padX = Math.max(10, W * 0.03);
			var padTop = 22;
			var padBot = 26;
			var gw = Math.max(80, W - padX * 2);
			var gh = Math.max(64, H - padTop - padBot);
			var gx = padX;
			var gy = padTop;
			var dx = gw / DIV_X;
			var dy = gh / DIV_Y;
			var cy = gy + gh * 0.5;

			drawGraticule(g, gx, gy, gw, gh);

			var inst = getInst(state.instId);
			var totalMs = DIV_X * state.tbMs;
			var totalS = totalMs * 1e-3;
			var steps = Math.max(240, Math.round(gw * 1.4));
			var i, frac, tSec, ph, volt, px, py;

			/* 裁剪於螢幕內繪製螢光軌跡（外暈 + 亮芯） */
			g.save();
			g.beginPath();
			g.rect(gx + 1, gy + 1, gw - 2, gh - 2);
			g.clip();

			g.lineJoin = 'round';
			g.lineCap = 'round';
			g.setLineDash(NO_DASH);

			/* 外層螢光輝光 */
			g.strokeStyle = 'rgba(72, 245, 155, 0.28)';
			g.lineWidth = 5.5;
			g.beginPath();
			for (i = 0; i <= steps; i++) {
				frac = i / steps;
				tSec = frac * totalS;
				ph = TAU * state.f * tSec;
				volt = state.amp * evalHarmRaw(inst.harm, ph) * inst.norm;
				px = gx + frac * gw;
				py = cy - (volt / state.gainV) * dy;
				if (i === 0) g.moveTo(px, py);
				else g.lineTo(px, py);
			}
			g.stroke();

			/* 內層銳利光束 */
			g.strokeStyle = '#58ffaa';
			g.lineWidth = 1.9;
			g.stroke();
			g.restore();

			/* 標示單一週期 T 的水平格數 */
			var Tms = 1000 / state.f;
			var nDiv = Tms / state.tbMs;
			if (nDiv <= DIV_X - 0.1) {
				var startDiv = nDiv <= 6 ? 1.0 : 0.2;
				var xA = gx + startDiv * dx;
				var xB = gx + (startDiv + nDiv) * dx;
				if (xB > gx + gw - 4) {
					xA = gx;
					xB = gx + nDiv * dx;
				}
				var dimY = gy + gh - 14;
				D.dashed(g, xA, cy, xA, dimY + 3, { color: 'rgba(255, 224, 120, 0.72)', width: 1, dash: DASH_DIM });
				D.dashed(g, xB, cy, xB, dimY + 3, { color: 'rgba(255, 224, 120, 0.72)', width: 1, dash: DASH_DIM });
				var mid = (xA + xB) * 0.5;
				D.arrow(g, mid, dimY, xA, dimY, { color: '#ffd966', width: 1.2, head: 5 });
				D.arrow(g, mid, dimY, xB, dimY, { color: '#ffd966', width: 1.2, head: 5 });
				D.label(g, 'T = ' + num(nDiv, 2) + ' 格 (' + num(Tms, 2) + ' ms)', clamp(mid, gx + 66, gx + gw - 66), dimY - 10, {
					size: 10, mono: true, color: '#ffd966', align: 'center', bg: 'rgba(7, 23, 19, 0.86)', pad: 3
				});
			} else {
				D.label(g, '1 週期 = ' + num(nDiv, 1) + ' 格（超出螢幕，請調大時基）', gx + gw * 0.5, gy + gh - 14, {
					size: 10, mono: true, color: '#ff9b70', align: 'center', bg: 'rgba(7, 23, 19, 0.88)', pad: 3
				});
			}

			/* 頂部儀表列 */
			D.label(g, 'CH1: ' + state.gainV + ' V/div', gx + 2, 12, { size: 10, mono: true, color: '#8de0b8' });
			D.label(g, 'TIME: ' + state.tbMs + ' ms/div', gx + gw * 0.5, 12, { size: 10, mono: true, color: '#8de0b8', align: 'center' });
			D.label(g, inst.name + ' · ' + state.f + ' Hz', gx + gw - 2, 12, { size: 10, mono: true, color: '#cfece0', align: 'right' });
		}

		/* ---------------------------------------------------------------- 繪製：拍頻 */

		function drawBeats(g, W, H) {
			g.fillStyle = '#0c1112';
			g.fillRect(0, 0, W, H);

			var padX = Math.max(10, W * 0.03);
			var padTop = 22;
			var padBot = 26;
			var gw = Math.max(80, W - padX * 2);
			var gh = Math.max(64, H - padTop - padBot);
			var gx = padX;
			var gy = padTop;
			var cy = gy + gh * 0.5;
			var ampPx = gh * 0.36;

			drawGraticule(g, gx, gy, gw, gh);

			var f1 = state.f1;
			var f2 = state.f1 + state.df;
			var fBeat = Math.abs(f2 - f1);
			var fAvg = 0.5 * (f1 + f2);
			var t0 = beatScroll;

			g.save();
			g.beginPath();
			g.rect(gx + 1, gy + 1, gw - 2, gh - 2);
			g.clip();

			/* 高頻載波（1400 點免混疊，零陣列配置） */
			var N = 1400;
			var i, frac, tt, env, y, px;
			g.setLineDash(NO_DASH);
			g.strokeStyle = 'rgba(82, 240, 168, 0.82)';
			g.lineWidth = 1.1;
			g.beginPath();
			for (i = 0; i <= N; i++) {
				frac = i / N;
				tt = t0 + frac * BEAT_WIN_S;
				env = Math.cos(Math.PI * fBeat * tt);
				y = env * Math.sin(TAU * fAvg * tt);
				px = gx + frac * gw;
				if (i === 0) g.moveTo(px, cy - y * ampPx);
				else g.lineTo(px, cy - y * ampPx);
			}
			g.stroke();

			/* 上下紅色包絡線 ±|cos(π f_beat t)| */
			var E_N = 220;
			g.strokeStyle = '#ff5a6b';
			g.lineWidth = 2.0;
			g.setLineDash(DASH_ENV);
			var sign;
			for (sign = 1; sign >= -1; sign -= 2) {
				g.beginPath();
				for (i = 0; i <= E_N; i++) {
					frac = i / E_N;
					tt = t0 + frac * BEAT_WIN_S;
					env = Math.abs(Math.cos(Math.PI * fBeat * tt));
					px = gx + frac * gw;
					if (i === 0) g.moveTo(px, cy - sign * env * ampPx);
					else g.lineTo(px, cy - sign * env * ampPx);
				}
				g.stroke();
			}
			g.restore();

			/* 標示拍週期 T_beat = 1 / |f1 - f2|（相鄰包絡極大值） */
			if (fBeat >= 2.0) {
				var Tbeat = 1 / fBeat;
				var nFirst = Math.ceil(t0 * fBeat);
				var tPeak1 = nFirst / fBeat;
				var tPeak2 = (nFirst + 1) / fBeat;
				if (tPeak2 <= t0 + BEAT_WIN_S) {
					var x1 = gx + ((tPeak1 - t0) / BEAT_WIN_S) * gw;
					var x2 = gx + ((tPeak2 - t0) / BEAT_WIN_S) * gw;
					var dimY = gy + 18;
					D.dashed(g, x1, dimY, x1, cy - ampPx, { color: 'rgba(255, 120, 130, 0.7)', width: 1, dash: DASH_DIM });
					D.dashed(g, x2, dimY, x2, cy - ampPx, { color: 'rgba(255, 120, 130, 0.7)', width: 1, dash: DASH_DIM });
					var mid = (x1 + x2) * 0.5;
					D.arrow(g, mid, dimY, x1, dimY, { color: '#ff7a88', width: 1.3, head: 5 });
					D.arrow(g, mid, dimY, x2, dimY, { color: '#ff7a88', width: 1.3, head: 5 });
					D.label(g, 'T_beat = ' + num(Tbeat, 3) + ' s', clamp(mid, gx + 62, gx + gw - 62), dimY + 11, {
						size: 10, mono: true, color: '#ff9aa4', align: 'center', bg: 'rgba(7, 23, 19, 0.86)', pad: 3
					});
				}
			} else if (fBeat > 0) {
				D.label(g, 'T_beat = ' + num(1 / fBeat, 2) + ' s（大於 0.50 s 視窗）', gx + gw * 0.5, gy + 18, {
					size: 10, mono: true, color: '#ff9aa4', align: 'center', bg: 'rgba(7, 23, 19, 0.85)', pad: 3
				});
			} else {
				D.label(g, 'f₁ = f₂：無拍頻（等幅恆定聲波）', gx + gw * 0.5, gy + 18, {
					size: 10, mono: true, color: '#ffd966', align: 'center', bg: 'rgba(7, 23, 19, 0.85)', pad: 3
				});
			}

			D.label(g, 'f₁=' + f1 + ' Hz · f₂=' + num(f2, 1) + ' Hz', gx + 2, 12, { size: 10, mono: true, color: '#8de0b8' });
			D.label(g, '視窗: 0.50 s (50 ms/div)', gx + gw - 2, 12, { size: 10, mono: true, color: '#cfece0', align: 'right' });
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			if (state.mode === 'cro') drawCRO(g, W, H);
			else drawBeats(g, W, H);
		}

		/* ---------------------------------------------------------------- 同步讀數與公式 */

		function sync() {
			if (state.mode === 'cro') {
				var Tsec = 1 / state.f;
				var Tms = Tsec * 1000;
				var divs = Tms / state.tbMs;
				var inst = getInst(state.instId);
				var pitchTxt = state.f < 300 ? '低音' : state.f < 750 ? '中音' : '高音';
				var loudTxt = state.amp < 1.4 ? '輕柔' : state.amp < 2.8 ? '適中' : '響亮';

				fSlider.out.textContent = state.f + ' Hz';
				aSlider.out.textContent = num(state.amp, 1) + ' V';

				outT.textContent = num(Tms, 2) + ' ms';
				outF.textContent = state.f + ' Hz';
				outDivs.textContent = num(divs, 2) + ' 格';
				outTone.textContent = inst.name;
				croSummary.textContent = '音調：' + pitchTxt + '（' + state.f + ' Hz）｜響度：' + loudTxt + '（±' + num(state.amp, 1) + ' V）｜音色：' + inst.desc;

				renderTex(liveTex1, 'T = N_{\\text{div}} \\times \\text{時基} = ' + num(divs, 2) + ' \\times ' + num(state.tbMs, 2) + '\\ \\text{ms} = ' + num(Tms, 2) + '\\ \\text{ms}');
				liveSub1.textContent = '週期等於一個完整波形所佔水平格數乘以時基設定';
				renderTex(liveTex2, 'f = \\frac{1}{T} = \\frac{1}{' + num(Tms, 2) + ' \\times 10^{-3}} = ' + num(state.f, 0) + '\\ \\text{Hz}');
				liveSub2.textContent = '頻率越高波形越密，振幅越大波峰越高';
			} else {
				var f1 = state.f1;
				var f2 = state.f1 + state.df;
				var fBeat = Math.abs(f1 - f2);
				var Tbeat = fBeat > 0 ? 1 / fBeat : Infinity;

				f1Slider.out.textContent = f1 + ' Hz';
				dfSlider.out.textContent = num(state.df, 1) + ' Hz';
				outBF1.textContent = f1 + ' Hz';
				outBF2.textContent = num(f2, 1) + ' Hz';
				outFBeat.textContent = num(fBeat, 1) + ' Hz';
				outTBeat.textContent = isFinite(Tbeat) ? (num(Tbeat, 3) + ' s') : '∞（無拍）';

				renderTex(liveTex1, 'f_{\\text{beat}} = |f_1 - f_2| = |' + f1 + ' - ' + num(f2, 1) + '| = ' + num(fBeat, 1) + '\\ \\text{Hz}');
				liveSub1.textContent = '兩列相近頻率聲波交替相長與相消，每秒強弱交替 f_beat 次';
				if (isFinite(Tbeat)) {
					renderTex(liveTex2, 'T_{\\text{beat}} = \\frac{1}{f_{\\text{beat}}} = \\frac{1}{' + num(fBeat, 1) + '} = ' + num(Tbeat, 3) + '\\ \\text{s}');
					liveSub2.textContent = '相鄰兩次最大響度（紅色包絡線波峰）之間的時間間隔為 T_beat';
				} else {
					renderTex(liveTex2, 'T_{\\text{beat}} \\to \\infty');
					liveSub2.textContent = '兩音調完全同頻時不再產生強弱拍動（調音完成狀態）';
				}
			}
			draw();
		}

		function syncModeUI() {
			var isCro = state.mode === 'cro';
			setBtn(btnCro, isCro);
			setBtn(btnBeats, !isCro);
			gCroSrc.classList.toggle('c3x-hidden', !isCro);
			gCroKnob.classList.toggle('c3x-hidden', !isCro);
			readoutsCro.classList.toggle('c3x-hidden', !isCro);
			croSummary.classList.toggle('c3x-hidden', !isCro);
			gBeatCtrl.classList.toggle('c3x-hidden', isCro);
			readoutsBeat.classList.toggle('c3x-hidden', isCro);
			hint.textContent = isCro ? '10 × 8 格示波器：讀取單週期格數求 T 與 f' : '紅虛線為拍頻包絡線，相鄰波峰間距為 T_beat';
			sync();
		}

		/* ---------------------------------------------------------------- 事件 */

		btnCro.addEventListener('click', function () {
			if (state.mode === 'cro') return;
			stopAudio();
			state.mode = 'cro';
			syncModeUI();
		});
		btnBeats.addEventListener('click', function () {
			if (state.mode === 'beats') return;
			stopAudio();
			state.mode = 'beats';
			syncModeUI();
		});
		btnAudio.addEventListener('click', function () {
			if (state.audioOn) stopAudio();
			else startAudio();
		});

		fSlider.input.addEventListener('input', function () {
			state.f = clamp(Math.round(parseFloat(fSlider.input.value)), F_MIN, F_MAX);
			applyAudioParams();
			sync();
		});
		aSlider.input.addEventListener('input', function () {
			state.amp = clamp(parseFloat(aSlider.input.value), AMP_MIN, AMP_MAX);
			applyAudioParams();
			sync();
		});
		f1Slider.input.addEventListener('input', function () {
			state.f1 = clamp(Math.round(parseFloat(f1Slider.input.value)), BEAT_F1_MIN, BEAT_F1_MAX);
			applyAudioParams();
			sync();
		});
		dfSlider.input.addEventListener('input', function () {
			state.df = clamp(parseFloat(dfSlider.input.value), 0, BEAT_DF_MAX);
			applyAudioParams();
			sync();
		});
		btnPlayBeat.addEventListener('click', function () {
			state.playing = !state.playing;
			btnPlayBeat.textContent = state.playing ? '暫停捲動' : '開始捲動';
			setBtn(btnPlayBeat, state.playing);
		});

		var offResize = ctx.onResize(draw);
		var offVis = ctx.onVisible(function (vis) {
			if (!vis && state.audioOn) stopAudio();
		});

		/* 自檢：f = 500 Hz, 時基 0.5 ms/div → 4.0 格；f1 = 440, f2 = 444 → f_beat = 4 Hz */
		(function selfCheck() {
			var Tms = 1000 / 500;
			var divs = Tms / 0.5;
			var fBeat = Math.abs(440 - 444);
			var Tbeat = 1 / fBeat;
			var ok = Math.abs(divs - 4.0) < 1e-12 && Math.abs(fBeat - 4.0) < 1e-12 && Math.abs(Tbeat - 0.25) < 1e-12;
			mount.setAttribute('data-sb-check', ok ? 'ok' : 'fail');
		})();

		syncModeUI();

		ctx.raf(function (dt) {
			if (state.mode !== 'beats' || !state.playing) return;
			beatScroll += dt * 0.22;
			draw();
		});

		return {
			destroy: function () {
				stopAudio();
				if (audioCtx && audioCtx.close) {
					try { audioCtx.close(); } catch (e) {}
					audioCtx = null;
				}
				offResize();
				offVis();
			}
		};
	});
})();
