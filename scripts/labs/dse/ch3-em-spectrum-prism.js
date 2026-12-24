/**
 * ch3-em-spectrum-prism.js — III.b 電磁波譜與稜鏡色散
 *
 * 模式一（電磁波譜互動尺）：對數軸覆蓋 10³ m 至 10⁻¹³ m，同步放大 380–750 nm 可見光彩帶、
 * 繪製物體尺度對照示意圖，並顯示各波段來源、日常應用、潛在危害及 c = fλ、E = hf。
 * 模式二（三稜鏡色散）：依真實柯西色散公式 n(λ) = A + B/λ² 對 7 道 Bruton 物理光譜色光線
 * 執行兩次斯涅耳折射，支援冕牌／火石玻璃切換與入射角拖動調整。
 */
(function () {
	'use strict';

	window.DSELab.define('em-spectrum-prism', function (mount, ctx) {
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;
		var DEG = Math.PI / 180;
		var RAD = 180 / Math.PI;

		var C_SPEED = 3.0e8;
		var H_PLANCK = 6.63e-34;
		var EV_J = 1.60e-19;
		var LOG_MAX = 3;     /* 10³ m 無線電波 */
		var LOG_MIN = -13;   /* 10⁻¹³ m γ 射線 */
		var LOG_SPAN = LOG_MAX - LOG_MIN; /* 16 個數量級 */
		var VIS_LO = 380;    /* nm */
		var VIS_HI = 750;    /* nm */
		var LOG_VIS_HI = Math.log10(750e-9);
		var LOG_VIS_LO = Math.log10(380e-9);

		var APEX_DEG = 60;
		var APEX_RAD = APEX_DEG * DEG;
		var INC_MIN = 30;
		var INC_MAX = 75;

		var DASH_NORM = [4, 4];
		var DASH_GUIDE = [3, 3];
		var NO_DASH = [];
		var NUCLEUS_PTS = [[-0.25, -0.2], [0.25, -0.18], [0, 0.25], [-0.28, 0.22], [0.26, 0.22], [0, -0.02]];
		var BAND_COLORS = [
			'rgba(120, 145, 170, 0.16)',
			'rgba(155, 130, 110, 0.18)',
			'rgba(195, 90, 75, 0.20)',
			'rgba(255, 255, 255, 0.0)',
			'rgba(130, 90, 195, 0.22)',
			'rgba(80, 125, 195, 0.22)',
			'rgba(60, 80, 145, 0.24)'
		];

		/* 玻璃柯西常數（λ 以 μm 計） */
		var GLASSES = {
			crown: { name: '冕牌玻璃 (Crown)', A: 1.5046, B: 0.00420 },
			flint: { name: '火石玻璃 (Flint)', A: 1.6120, B: 0.01350 }
		};

		/* 7 道物理光譜光線 */
		var RAYS = [
			{ name: '紅', nm: 700, rgb: '' },
			{ name: '橙', nm: 620, rgb: '' },
			{ name: '黃', nm: 580, rgb: '' },
			{ name: '綠', nm: 530, rgb: '' },
			{ name: '青', nm: 490, rgb: '' },
			{ name: '藍', nm: 450, rgb: '' },
			{ name: '紫', nm: 400, rgb: '' }
		];

		/* 7 個 DSE 電磁波段 */
		var BANDS = [
			{
				id: 'radio', short: '無線電', name: '無線電波',
				logHi: 3, logLo: -1, preset: 1.0,
				scaleIcon: 'building', scaleLabel: '建築物／足球場 (~10² m)',
				src: '電子振盪電路、廣播發射天線',
				use: '電台與電視廣播、流動通訊、Wi-Fi、無線電天文',
				hazard: '日常強度無明顯危害；極高強度可引致組織輕微發熱'
			},
			{
				id: 'micro', short: '微波', name: '微波',
				logHi: -1, logLo: -3, preset: -2.0,
				scaleIcon: 'coin', scaleLabel: '硬幣／蝴蝶 (~10⁻² m)',
				src: '磁控管、微波發射器',
				use: '微波爐加熱食物、衛星通訊、雷達測速與氣象偵測',
				hazard: '易被水分子吸收，強微波可灼傷皮膚及深層組織'
			},
			{
				id: 'ir', short: '紅外', name: '紅外線',
				logHi: -3, logLo: LOG_VIS_HI, preset: -4.8,
				scaleIcon: 'pin', scaleLabel: '針尖／髮絲 (~10⁻⁵ m)',
				src: '一切溫熱物體、太陽、發熱絲、紅外線 LED',
				use: '電器遙控、紅外線熱成像測溫、夜視鏡、自動門感應',
				hazard: '高強度紅外線可灼傷皮膚，長期直視強熱源可損眼睛'
			},
			{
				id: 'vis', short: '可見光', name: '可見光 (380–750 nm)',
				logHi: LOG_VIS_HI, logLo: LOG_VIS_LO, preset: Math.log10(550e-9),
				scaleIcon: 'bacteria', scaleLabel: '細菌尺度 (~5×10⁻⁷ m)',
				src: '太陽、白熾燈、LED、激光器、燃燒物體',
				use: '視覺與照明、攝影、光纖通訊、植物光合作用',
				hazard: '直視太陽或強激光束會嚴重灼傷視網膜'
			},
			{
				id: 'uv', short: '紫外', name: '紫外線',
				logHi: LOG_VIS_LO, logLo: -8, preset: -7.1,
				scaleIcon: 'virus', scaleLabel: '病毒／大分子 (~10⁻⁷ m)',
				src: '太陽、水銀燈、紫外線消毒燈管',
				use: '食水與醫療殺菌消毒、防偽螢光驗鈔、促進維生素 D 合成',
				hazard: '過量曝曬導致曬傷、皮膚提早老化、白內障及皮膚癌'
			},
			{
				id: 'xray', short: 'X射線', name: 'X 射線',
				logHi: -8, logLo: -11, preset: -9.8,
				scaleIcon: 'atom', scaleLabel: '原子直徑 (~10⁻¹⁰ m)',
				src: '高速電子撞擊重金屬靶（X 光管）',
				use: '醫學骨骼與肺部透視、機場行李安檢、晶體結構分析',
				hazard: '屬電離輻射，過度照射可破壞細胞 DNA 並增加致癌風險'
			},
			{
				id: 'gamma', short: 'γ射線', name: 'γ 射線',
				logHi: -11, logLo: -13, preset: -12.2,
				scaleIcon: 'nucleus', scaleLabel: '原子核 (~10⁻¹³ m)',
				src: '放射性原子核衰變、核反應、宇宙射線',
				use: '放射治療消滅癌細胞、醫療器械高能消毒、工業金屬探傷',
				hazard: '穿透力與電離能力極強，可嚴重破壞生物細胞及誘發突變'
			}
		];

		var state = {
			mode: 'spectrum', /* 'spectrum' | 'prism' */
			logLam: Math.log10(550e-9),
			glass: 'flint',
			incDeg: 50,
			showNorm: true
		};

		var dragging = false;
		var dragTarget = 'main'; /* 'main' | 'vis' | 'prism' */
		var view = null;
		var geo = {
			barX: 0, barY: 0, barW: 1, barH: 1,
			visX: 0, visY: 0, visW: 1, visH: 1,
			p1x: 0, p1y: 0, incLen: 80
		};

		/* ---------------------------------------------------------------- 物理函式 */

		/* 精確 Bruton RGB（380–750 nm，gamma = 0.80） */
		function wavelengthToRGB(nm) {
			var r = 0, g = 0, b = 0, factor = 0;
			if (nm >= 380 && nm < 440) {
				r = -(nm - 440) / (440 - 380);
				b = 1.0;
			} else if (nm >= 440 && nm < 490) {
				g = (nm - 440) / (490 - 440);
				b = 1.0;
			} else if (nm >= 490 && nm < 510) {
				g = 1.0;
				b = -(nm - 510) / (510 - 490);
			} else if (nm >= 510 && nm < 580) {
				r = (nm - 510) / (580 - 510);
				g = 1.0;
			} else if (nm >= 580 && nm < 645) {
				r = 1.0;
				g = -(nm - 645) / (645 - 580);
			} else if (nm >= 645 && nm <= 750) {
				r = 1.0;
			}

			if (nm >= 380 && nm < 420) factor = 0.3 + 0.7 * (nm - 380) / (420 - 380);
			else if (nm >= 420 && nm <= 700) factor = 1.0;
			else if (nm > 700 && nm <= 750) factor = 0.3 + 0.7 * (750 - nm) / (750 - 700);
			else factor = 0;

			var R = r > 0 ? Math.round(255 * Math.pow(r * factor, 0.8)) : 0;
			var G = g > 0 ? Math.round(255 * Math.pow(g * factor, 0.8)) : 0;
			var B = b > 0 ? Math.round(255 * Math.pow(b * factor, 0.8)) : 0;
			return 'rgb(' + R + ',' + G + ',' + B + ')';
		}

		for (var ri = 0; ri < RAYS.length; ri++) {
			RAYS[ri].rgb = wavelengthToRGB(RAYS[ri].nm);
		}

		function cauchyN(glassKey, nm) {
			var g = GLASSES[glassKey] || GLASSES.crown;
			var um = nm * 1e-3;
			return g.A + g.B / (um * um);
		}

		/* 單道光線通過 60° 等邊三稜鏡兩次斯涅耳折射 */
		function tracePrism(incDeg, n) {
			var i1 = incDeg * DEG;
			var sinR1 = Math.sin(i1) / n;
			var r1 = Math.asin(clamp(sinR1, -1, 1));
			var r2 = APEX_RAD - r1;
			var sinI2 = n * Math.sin(r2);
			if (sinI2 >= 1) {
				return { tir: true, n: n, i1: incDeg, r1: r1 * RAD, r2: r2 * RAD, i2: NaN, dev: NaN };
			}
			var i2 = Math.asin(sinI2);
			var dev = (i1 + i2 - APEX_RAD) * RAD;
			return { tir: false, n: n, i1: incDeg, r1: r1 * RAD, r2: r2 * RAD, i2: i2 * RAD, dev: dev };
		}

		function bandForLog(logLam) {
			for (var i = 0; i < BANDS.length; i++) {
				if (logLam <= BANDS[i].logHi + 1e-9 && logLam >= BANDS[i].logLo - 1e-9) return BANDS[i];
			}
			return logLam > 0 ? BANDS[0] : BANDS[BANDS.length - 1];
		}

		function formatSci(val, sig) {
			if (!isFinite(val) || val === 0) return '0';
			var exp = Math.floor(Math.log10(Math.abs(val)));
			var mant = val / Math.pow(10, exp);
			if (mant >= 9.995) { mant /= 10; exp += 1; }
			return mant.toFixed(sig == null ? 2 : sig) + '×10^' + exp;
		}
		function formatSciTex(val, sig) {
			if (!isFinite(val) || val === 0) return '0';
			var exp = Math.floor(Math.log10(Math.abs(val)));
			var mant = val / Math.pow(10, exp);
			if (mant >= 9.995) { mant /= 10; exp += 1; }
			return mant.toFixed(sig == null ? 2 : sig) + '\\times 10^{' + exp + '}';
		}
		function formatWavelengthHuman(lamM) {
			if (lamM >= 1) return lamM.toFixed(lamM >= 100 ? 0 : 2) + ' m';
			if (lamM >= 1e-2) return (lamM * 100).toFixed(2) + ' cm';
			if (lamM >= 1e-3) return (lamM * 1e3).toFixed(2) + ' mm';
			if (lamM >= 1e-6) return (lamM * 1e6).toFixed(2) + ' μm';
			if (lamM >= 1e-9) return (lamM * 1e9).toFixed(1) + ' nm';
			if (lamM >= 1e-12) return (lamM * 1e12).toFixed(2) + ' pm';
			return formatSci(lamM, 2) + ' m';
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

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stage = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas', 'dl-canvas dl-canvas--drag');
		canvas.style.touchAction = 'none';
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '電磁波譜對數互動尺與玻璃三稜鏡色散模擬');
		var hint = mk('p', 'dl-hint', '拖動波譜游標或點選可見光彩帶');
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

		/* 模式分頁 */
		var gMode = fieldGroup('實驗模式');
		var modeSeg = mk('div', 'dl-seg');
		var btnSpec = makeBtn(modeSeg, '電磁波譜互動尺', true);
		var btnPrism = makeBtn(modeSeg, '三稜鏡色散', false);
		gMode.appendChild(modeSeg);

		/* 模式一控制：對數滑桿（u = 0..1 對應 10³..10⁻¹³ m）+ 7 波段快捷鍵 */
		var gSpecCtrl = fieldGroup('波長與波段');
		var specU0 = (LOG_MAX - state.logLam) / LOG_SPAN;
		var lamSlider = sliderField(gSpecCtrl, 'em-log', '波譜位置', 0, 1, 0.001, specU0);
		var bandSeg = mk('div', 'dl-seg c3x-seg--tight');
		var bandBtns = [];
		for (var bi = 0; bi < BANDS.length; bi++) {
			(function (band) {
				var b = makeBtn(bandSeg, band.short, false, 'c3x-chip');
				b.addEventListener('click', function () {
					state.logLam = band.preset;
					lamSlider.input.value = String((LOG_MAX - state.logLam) / LOG_SPAN);
					sync();
				});
				bandBtns.push({ id: band.id, btn: b });
			})(BANDS[bi]);
		}
		gSpecCtrl.appendChild(bandSeg);

		/* 波段 DSE 資訊卡 */
		var card = mk('div', 'c3x-card');
		var cardHead = mk('div', 'c3x-card__head');
		var cardTitle = mk('p', 'c3x-card__title', '—');
		var cardScale = mk('span', 'c3x-card__scale', '—');
		cardHead.appendChild(cardTitle);
		cardHead.appendChild(cardScale);
		card.appendChild(cardHead);

		function cardRow(kText, warn) {
			var r = mk('div', 'c3x-card__row');
			r.appendChild(mk('span', 'c3x-card__k', kText));
			var v = mk('span', 'c3x-card__v' + (warn ? ' c3x-card__v--warn' : ''), '—');
			r.appendChild(v);
			card.appendChild(r);
			return v;
		}
		var cardSrc = cardRow('來源', false);
		var cardUse = cardRow('應用', false);
		var cardHaz = cardRow('危害', true);
		panel.appendChild(card);

		/* 模式二控制：三稜鏡 */
		var gPrismCtrl = fieldGroup('稜鏡與入射角');
		var incF = sliderField(gPrismCtrl, 'em-inc', '入射角 θ₁', INC_MIN, INC_MAX, 0.5, state.incDeg);
		var glassSeg = mk('div', 'dl-seg');
		var btnCrown = makeBtn(glassSeg, '冕牌玻璃 (低色散)', false);
		var btnFlint = makeBtn(glassSeg, '火石玻璃 (高色散)', true);
		gPrismCtrl.appendChild(glassSeg);
		var normSeg = mk('div', 'dl-seg');
		var btnNorm = makeBtn(normSeg, '顯示法線', true);
		gPrismCtrl.appendChild(normSeg);

		/* 讀數區 */
		var readoutsSpec = mk('div', 'dl-readouts');
		var outLam = addReadout(readoutsSpec, '波長 λ', false);
		var outFreq = addReadout(readoutsSpec, '頻率 f', true);
		var outBand = addReadout(readoutsSpec, '波段', false);
		var outEnergy = addReadout(readoutsSpec, '光子 E (延伸)', true);
		panel.appendChild(readoutsSpec);

		var readoutsPrism = mk('div', 'dl-readouts c3x-hidden');
		var outNRed = addReadout(readoutsPrism, 'n_紅 (700 nm)', true);
		var outNVio = addReadout(readoutsPrism, 'n_紫 (400 nm)', true);
		var outDRed = addReadout(readoutsPrism, '偏向角 δ_紅', true);
		var outDVio = addReadout(readoutsPrism, '偏向角 δ_紫', true);
		var outDDisp = addReadout(readoutsPrism, '色散角 Δδ', true);
		panel.appendChild(readoutsPrism);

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

		var note = mk('p', 'dl-note', '波譜軸採對數比例尺（10³ m 至 10⁻¹³ m），可見光僅佔極窄區間故於下方放大展開；所有電磁波在真空中速率均為 c = 3.00 × 10⁸ m s⁻¹。稜鏡頂角 60°，折射率由真實柯西公式算得。');
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------------------------------------------------------- 繪製：物體尺度小圖示 */

		function drawScaleIcon(g, icon, cx, cy, r, col) {
			g.save();
			g.strokeStyle = col;
			g.fillStyle = col;
			g.lineWidth = 1.4;
			g.setLineDash(NO_DASH);
			if (icon === 'building') {
				g.strokeRect(cx - r * 0.65, cy - r * 0.7, r * 1.3, r * 1.45);
				for (var wy = -0.45; wy <= 0.35; wy += 0.35) {
					g.strokeRect(cx - r * 0.4, cy + wy * r, r * 0.25, r * 0.2);
					g.strokeRect(cx + r * 0.15, cy + wy * r, r * 0.25, r * 0.2);
				}
			} else if (icon === 'coin') {
				g.beginPath();
				g.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
				g.stroke();
				g.beginPath();
				g.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
				g.stroke();
			} else if (icon === 'pin') {
				g.beginPath();
				g.arc(cx, cy - r * 0.45, r * 0.3, 0, Math.PI * 2);
				g.stroke();
				g.beginPath();
				g.moveTo(cx, cy - r * 0.15);
				g.lineTo(cx, cy + r * 0.8);
				g.stroke();
			} else if (icon === 'bacteria') {
				g.beginPath();
				g.arc(cx - r * 0.3, cy, r * 0.32, Math.PI * 0.5, Math.PI * 1.5);
				g.arc(cx + r * 0.3, cy, r * 0.32, -Math.PI * 0.5, Math.PI * 0.5);
				g.closePath();
				g.stroke();
				g.beginPath();
				g.moveTo(cx + r * 0.62, cy);
				g.quadraticCurveTo(cx + r * 0.9, cy - r * 0.3, cx + r * 1.05, cy + r * 0.1);
				g.stroke();
			} else if (icon === 'virus') {
				g.beginPath();
				g.arc(cx, cy, r * 0.48, 0, Math.PI * 2);
				g.stroke();
				for (var a = 0; a < 8; a++) {
					var ang = (a / 8) * Math.PI * 2;
					g.beginPath();
					g.moveTo(cx + Math.cos(ang) * r * 0.48, cy + Math.sin(ang) * r * 0.48);
					g.lineTo(cx + Math.cos(ang) * r * 0.82, cy + Math.sin(ang) * r * 0.82);
					g.stroke();
				}
			} else if (icon === 'atom') {
				g.beginPath();
				g.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
				g.fill();
				for (var o = 0; o < 3; o++) {
					g.save();
					g.translate(cx, cy);
					g.rotate(o * Math.PI / 3);
					g.beginPath();
					g.ellipse(0, 0, r * 0.85, r * 0.32, 0, 0, Math.PI * 2);
					g.stroke();
					g.restore();
				}
			} else {
				/* nucleus */
				for (var k = 0; k < NUCLEUS_PTS.length; k++) {
					g.beginPath();
					g.arc(cx + NUCLEUS_PTS[k][0] * r, cy + NUCLEUS_PTS[k][1] * r, r * 0.22, 0, Math.PI * 2);
					if (k % 2 === 0) g.fill();
					else g.stroke();
				}
			}
			g.restore();
		}

		/* ---------------------------------------------------------------- 繪製：電磁波譜 */

		function logToBarX(logLam) {
			return geo.barX + ((LOG_MAX - logLam) / LOG_SPAN) * geo.barW;
		}

		function drawSpectrum(g, W, H) {
			var pad = Math.max(14, W * 0.045);
			geo.barX = pad;
			geo.barW = Math.max(80, W - pad * 2);
			geo.barY = Math.max(30, H * 0.14);
			geo.barH = Math.max(26, H * 0.13);

			/* 上方頻率趨勢與波長標註 */
			D.arrow(g, geo.barX, geo.barY - 16, geo.barX + geo.barW * 0.34, geo.barY - 16, { color: C.inkDim, width: 1, head: 5 });
			D.label(g, '頻率 f 遞增 · 能量遞增', geo.barX + geo.barW * 0.34 + 6, geo.barY - 16, { size: 10, mono: true, color: C.inkDim });
			D.label(g, '波長 λ (m)', geo.barX + geo.barW, geo.barY - 16, { size: 10, mono: true, color: C.inkFaint, align: 'right' });

			/* 波譜各波段區塊 */
			var i, b, x1, x2;
			for (i = 0; i < BANDS.length; i++) {
				b = BANDS[i];
				x1 = logToBarX(b.logHi);
				x2 = logToBarX(b.logLo);
				if (b.id === 'vis') {
					var vg = g.createLinearGradient(x1, 0, x2, 0);
					vg.addColorStop(0, wavelengthToRGB(700));
					vg.addColorStop(0.35, wavelengthToRGB(580));
					vg.addColorStop(0.65, wavelengthToRGB(500));
					vg.addColorStop(1, wavelengthToRGB(400));
					g.fillStyle = vg;
				} else {
					g.fillStyle = BAND_COLORS[i];
				}
				g.fillRect(x1, geo.barY, Math.max(2, x2 - x1), geo.barH);
				if (i > 0) {
					D.line(g, x1, geo.barY, x1, geo.barY + geo.barH, { color: C.lineStrong, width: 0.8 });
				}
				if (x2 - x1 > 26) {
					D.label(g, b.short, (x1 + x2) * 0.5, geo.barY + geo.barH * 0.5, {
						size: W < 400 ? 9 : 10, mono: true, color: C.ink, align: 'center'
					});
				}
			}
			D.frame(g, geo.barX, geo.barY, geo.barW, geo.barH, { color: C.lineStrong, width: 1 });

			/* 對數刻度 */
			var tickStep = W < 420 ? 4 : 2;
			for (var p = LOG_MAX; p >= LOG_MIN; p -= tickStep) {
				var tx = logToBarX(p);
				D.line(g, tx, geo.barY + geo.barH, tx, geo.barY + geo.barH + 5, { color: C.inkFaint, width: 1 });
				D.label(g, '10^' + p, tx, geo.barY + geo.barH + 14, { size: 9, mono: true, color: C.inkFaint, align: 'center' });
			}

			/* 可見光放大展開帶（380–750 nm，左紅右紫對應左長右短） */
			var vx1 = logToBarX(LOG_VIS_HI);
			var vx2 = logToBarX(LOG_VIS_LO);
			geo.visW = Math.min(geo.barW * 0.72, 340);
			geo.visX = clamp((vx1 + vx2) * 0.5 - geo.visW * 0.5, geo.barX, geo.barX + geo.barW - geo.visW);
			geo.visY = geo.barY + geo.barH + 34;
			geo.visH = Math.max(20, H * 0.095);

			/* 放大梯形導線 */
			D.dashed(g, vx1, geo.barY + geo.barH, geo.visX, geo.visY, { color: C.lineStrong, width: 0.9, dash: DASH_GUIDE });
			D.dashed(g, vx2, geo.barY + geo.barH, geo.visX + geo.visW, geo.visY, { color: C.lineStrong, width: 0.9, dash: DASH_GUIDE });

			/* 逐條畫精確 Bruton RGB 彩帶 */
			var slices = 74;
			var sw = geo.visW / slices;
			for (i = 0; i < slices; i++) {
				var nm = VIS_HI - (i / (slices - 1)) * (VIS_HI - VIS_LO);
				g.fillStyle = wavelengthToRGB(nm);
				g.fillRect(geo.visX + i * sw, geo.visY, Math.ceil(sw) + 0.5, geo.visH);
			}
			D.frame(g, geo.visX, geo.visY, geo.visW, geo.visH, { color: C.lineStrong, width: 1 });
			D.label(g, '750 nm (紅)', geo.visX, geo.visY + geo.visH + 11, { size: 9.5, mono: true, color: C.inkDim, align: 'left' });
			D.label(g, '可見光放大展開', geo.visX + geo.visW * 0.5, geo.visY - 9, { size: 9.5, mono: true, color: C.inkFaint, align: 'center' });
			D.label(g, '380 nm (紫)', geo.visX + geo.visW, geo.visY + geo.visH + 11, { size: 9.5, mono: true, color: C.inkDim, align: 'right' });

			/* 主游標 */
			var curX = logToBarX(state.logLam);
			var curBand = bandForLog(state.logLam);
			var lamM = Math.pow(10, state.logLam);
			var curNm = lamM * 1e9;
			var inVis = curNm >= VIS_LO && curNm <= VIS_HI;
			var curCol = inVis ? wavelengthToRGB(curNm) : C.accent;

			D.line(g, curX, geo.barY - 5, curX, geo.barY + geo.barH + 5, { color: C.accent, width: 2 });
			D.handle(g, curX, geo.barY + geo.barH * 0.5, { size: 10, color: C.accent, fill: C.paper0 });

			if (inVis) {
				var visCurX = geo.visX + ((VIS_HI - curNm) / (VIS_HI - VIS_LO)) * geo.visW;
				D.line(g, visCurX, geo.visY - 3, visCurX, geo.visY + geo.visH + 3, { color: '#ffffff', width: 2.2 });
				D.line(g, visCurX, geo.visY - 3, visCurX, geo.visY + geo.visH + 3, { color: C.ink, width: 1 });
			}

			/* 下半部：尺度對照示意圖 + 示意波形 */
			var botTop = geo.visY + geo.visH + 24;
			var botH = Math.max(46, H - 26 - botTop);
			var splitX = geo.barX + geo.barW * 0.44;
			var leftW = splitX - geo.barX - 8;
			var rightW = geo.barX + geo.barW - splitX;

			/* 左卡：物體尺度對照 */
			D.frame(g, geo.barX, botTop, leftW, botH, { color: C.line, width: 1 });
			var iconR = Math.min(18, botH * 0.32);
			var iconCx = geo.barX + iconR + 14;
			var iconCy = botTop + botH * 0.54;
			drawScaleIcon(g, curBand.scaleIcon, iconCx, iconCy, iconR, curCol);
			D.label(g, '尺度對照', geo.barX + 8, botTop + 10, { size: 9.5, mono: true, color: C.inkFaint });
			var txLeft = iconCx + iconR + 10;
			D.label(g, curBand.name, txLeft, botTop + botH * 0.42, { size: W < 400 ? 10 : 11.5, color: C.ink });
			D.label(g, curBand.scaleLabel, txLeft, botTop + botH * 0.72, { size: 9.5, mono: true, color: C.inkDim });

			/* 右卡：波長相對密疏示意波 */
			D.frame(g, splitX, botTop, rightW, botH, { color: C.line, width: 1 });
			D.label(g, '波長示意（非等比）', splitX + 8, botTop + 10, { size: 9.5, mono: true, color: C.inkFaint });
			var uFrac = (LOG_MAX - state.logLam) / LOG_SPAN;
			var cycles = 1.5 + Math.pow(uFrac, 1.35) * 14.5;
			var wL = splitX + 10;
			var wW = Math.max(20, rightW - 20);
			var wCy = botTop + botH * 0.6;
			var wAmp = Math.min(15, botH * 0.25);
			g.save();
			g.strokeStyle = curCol;
			g.lineWidth = 1.8;
			g.beginPath();
			var wSteps = 96;
			for (i = 0; i <= wSteps; i++) {
				var fx = i / wSteps;
				var wy = wCy - wAmp * Math.sin(fx * cycles * Math.PI * 2);
				if (i === 0) g.moveTo(wL + fx * wW, wy);
				else g.lineTo(wL + fx * wW, wy);
			}
			g.stroke();
			g.restore();
		}

		/* ---------------------------------------------------------------- 繪製：三稜鏡色散 */

		function intersectRaySeg(ox, oy, dx, dy, ax, ay, bx, by) {
			var sx = bx - ax;
			var sy = by - ay;
			var denom = dx * sy - dy * sx;
			if (Math.abs(denom) < 1e-9) return null;
			var t = ((ax - ox) * sy - (ay - oy) * sx) / denom;
			var u = ((ax - ox) * dy - (ay - oy) * dx) / denom;
			if (t > 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
				return { x: ox + t * dx, y: oy + t * dy, t: t, u: u };
			}
			return null;
		}

		function drawPrism(g, W, H) {
			/* 深色光學暗箱背景，凸顯白光與 7 道色散光譜 */
			g.fillStyle = '#0e1624';
			g.fillRect(0, 0, W, H);

			var side = Math.min(W * 0.34, H * 0.54);
			var triH = side * Math.sqrt(3) * 0.5;
			var cx = W * 0.43;
			var cy = H * 0.54;

			var ax = cx;
			var ay = cy - triH * 0.52;
			var blx = cx - side * 0.5;
			var bly = ay + triH;
			var brx = cx + side * 0.5;
			var bry = bly;
			var screenX = W - Math.max(24, W * 0.08);
			var screenTop = Math.max(18, H * 0.1);
			var screenBot = H - 28;

			/* 畫右方接收光屏 */
			g.fillStyle = '#1b2638';
			g.fillRect(screenX, screenTop, 8, screenBot - screenTop);
			D.line(g, screenX, screenTop, screenX, screenBot, { color: '#6b82a3', width: 1.5 });
			D.label(g, '光屏', screenX + 2, screenTop - 7, { size: 10, mono: true, color: '#9eb3cf', align: 'center' });

			/* 畫玻璃三稜鏡 */
			g.save();
			g.beginPath();
			g.moveTo(ax, ay);
			g.lineTo(brx, bry);
			g.lineTo(blx, bly);
			g.closePath();
			g.fillStyle = state.glass === 'flint' ? 'rgba(120, 175, 225, 0.22)' : 'rgba(165, 215, 245, 0.16)';
			g.fill();
			g.strokeStyle = 'rgba(205, 232, 255, 0.85)';
			g.lineWidth = 1.6;
			g.stroke();
			g.restore();

			/* 入射點 P1 在左斜面中間偏下 */
			var p1x = ax + 0.52 * (blx - ax);
			var p1y = ay + 0.52 * (bly - ay);
			geo.p1x = p1x;
			geo.p1y = p1y;

			/* 左斜面內法線方向：+30°（y 向下） */
			var inNormAng = 30 * DEG;
			var incDirAng = inNormAng - state.incDeg * DEG;
			var incLen = Math.min(p1x - 18, W * 0.32);
			geo.incLen = incLen;
			var srcX = p1x - Math.cos(incDirAng) * incLen;
			var srcY = p1y - Math.sin(incDirAng) * incLen;

			/* 左面法線 */
			if (state.showNorm) {
				var nLen = side * 0.34;
				D.dashed(g,
					p1x - Math.cos(inNormAng) * nLen, p1y - Math.sin(inNormAng) * nLen,
					p1x + Math.cos(inNormAng) * nLen * 0.7, p1y + Math.sin(inNormAng) * nLen * 0.7,
					{ color: 'rgba(180, 200, 225, 0.45)', width: 1, dash: DASH_NORM }
				);
			}

			/* 入射白光束 + 拖動柄 */
			g.save();
			g.strokeStyle = 'rgba(255, 255, 255, 0.28)';
			g.lineWidth = 6;
			g.beginPath();
			g.moveTo(srcX, srcY);
			g.lineTo(p1x, p1y);
			g.stroke();
			g.strokeStyle = '#ffffff';
			g.lineWidth = 2.2;
			g.beginPath();
			g.moveTo(srcX, srcY);
			g.lineTo(p1x, p1y);
			g.stroke();
			g.restore();

			D.handle(g, srcX, srcY, { size: 9, color: '#ffffff', fill: C.accent });
			D.label(g, '白光 θ₁=' + num(state.incDeg, 1) + '°', Math.max(8, srcX - 4), srcY - 14, {
				size: 10, mono: true, color: '#e6eef8', align: 'left', bg: 'rgba(14,22,36,0.75)', pad: 2
			});

			/* 追蹤 7 道單色光線 */
			var topHitY = Infinity;
			var botHitY = -Infinity;
			var outNormAng = -30 * DEG; /* 右斜面外法線方向 */

			for (var i = 0; i < RAYS.length; i++) {
				var ray = RAYS[i];
				var n = cauchyN(state.glass, ray.nm);
				var tr = tracePrism(state.incDeg, n);
				var innerAng = inNormAng - tr.r1 * DEG;
				var idx = Math.cos(innerAng);
				var idy = Math.sin(innerAng);
				var hit = intersectRaySeg(p1x, p1y, idx, idy, ax, ay, brx, bry);
				if (!hit) continue;

				/* 稜鏡內折射光 */
				D.line(g, p1x, p1y, hit.x, hit.y, { color: ray.rgb, width: 1.5 });

				if (i === 3 && state.showNorm) {
					var nLen2 = side * 0.26;
					D.dashed(g,
						hit.x - Math.cos(outNormAng) * nLen2 * 0.7, hit.y - Math.sin(outNormAng) * nLen2 * 0.7,
						hit.x + Math.cos(outNormAng) * nLen2, hit.y + Math.sin(outNormAng) * nLen2,
						{ color: 'rgba(180, 200, 225, 0.42)', width: 1, dash: DASH_NORM }
					);
				}

				if (tr.tir) {
					/* 全內反射 */
					var nx = Math.cos(outNormAng);
					var ny = Math.sin(outNormAng);
					var dot = idx * nx + idy * ny;
					var rx = idx - 2 * dot * nx;
					var ry = idy - 2 * dot * ny;
					var hitBase = intersectRaySeg(hit.x, hit.y, rx, ry, blx, bly, brx, bry);
					if (hitBase) D.dashed(g, hit.x, hit.y, hitBase.x, hitBase.y, { color: ray.rgb, width: 1.2, dash: DASH_GUIDE });
				} else {
					var exitAng = outNormAng + tr.i2 * DEG;
					var edx = Math.cos(exitAng);
					var edy = Math.sin(exitAng);
					if (edx > 1e-4) {
						var tScr = (screenX - hit.x) / edx;
						var hitY = hit.y + tScr * edy;
						D.line(g, hit.x, hit.y, screenX, hitY, { color: ray.rgb, width: 2.0 });
						if (hitY >= screenTop && hitY <= screenBot) {
							g.fillStyle = ray.rgb;
							g.fillRect(screenX + 1, hitY - 2, 6, 4);
							if (hitY < topHitY) topHitY = hitY;
							if (hitY > botHitY) botHitY = hitY;
						}
					}
				}
			}

			if (topHitY < Infinity) {
				D.label(g, '紅', screenX - 10, topHitY - 4, { size: 9.5, mono: true, color: RAYS[0].rgb, align: 'right' });
				D.label(g, '紫', screenX - 10, botHitY + 7, { size: 9.5, mono: true, color: RAYS[6].rgb, align: 'right' });
			}

			D.label(g, GLASSES[state.glass].name + ' · 頂角 60°', 12, 16, {
				size: 10.5, mono: true, color: '#b7c9e2'
			});
		}

		function draw() {
			if (!view) return;
			var W = view.w;
			var H = view.h;
			if (W < 80 || H < 60) return;
			var g = view.ctx2d;
			g.clearRect(0, 0, W, H);
			if (state.mode === 'spectrum') drawSpectrum(g, W, H);
			else drawPrism(g, W, H);
		}

		/* ---------------------------------------------------------------- 同步讀數與公式 */

		function sync() {
			if (state.mode === 'spectrum') {
				var lamM = Math.pow(10, state.logLam);
				var f = C_SPEED / lamM;
				var eJ = H_PLANCK * f;
				var eEv = eJ / EV_J;
				var band = bandForLog(state.logLam);

				lamSlider.out.textContent = formatWavelengthHuman(lamM);
				outLam.textContent = formatWavelengthHuman(lamM);
				outFreq.textContent = formatSci(f, 2) + ' Hz';
				outBand.textContent = band.short;
				outEnergy.textContent = (eEv >= 0.01 && eEv < 1e4) ? (num(eEv, 2) + ' eV') : (formatSci(eEv, 2) + ' eV');

				cardTitle.textContent = band.name;
				cardScale.textContent = band.scaleLabel;
				cardSrc.textContent = band.src;
				cardUse.textContent = band.use;
				cardHaz.textContent = band.hazard;

				for (var i = 0; i < bandBtns.length; i++) {
					setBtn(bandBtns[i].btn, bandBtns[i].id === band.id);
				}

				renderTex(liveTex1, 'c = f\\lambda = (' + formatSciTex(f, 2) + ')(' + formatSciTex(lamM, 2) + ') = 3.00\\times 10^8\\ \\text{m s}^{-1}');
				liveSub1.textContent = '真空中所有電磁波速率相同：λ 愈短，頻率 f 愈高';
				renderTex(liveTex2, 'E = hf = (6.63\\times 10^{-34})(' + formatSciTex(f, 2) + ') = ' + formatSciTex(eJ, 2) + '\\ \\text{J}');
				liveSub2.textContent = '延伸：光子能量 E ∝ f，故高頻 X／γ 射線電離能力最強';
			} else {
				incF.out.textContent = num(state.incDeg, 1) + '°';
				var nR = cauchyN(state.glass, 700);
				var nV = cauchyN(state.glass, 400);
				var trR = tracePrism(state.incDeg, nR);
				var trV = tracePrism(state.incDeg, nV);
				var dDisp = (!trR.tir && !trV.tir) ? (trV.dev - trR.dev) : NaN;

				outNRed.textContent = num(nR, 4);
				outNVio.textContent = num(nV, 4);
				outDRed.textContent = trR.tir ? '全內反射' : (num(trR.dev, 2) + '°');
				outDVio.textContent = trV.tir ? '全內反射' : (num(trV.dev, 2) + '°');
				outDDisp.textContent = isFinite(dDisp) ? (num(dDisp, 2) + '°') : '部分全內反射';

				renderTex(liveTex1, 'n_1\\sin\\theta_1 = n_2(\\lambda)\\sin\\theta_2\\quad\\Rightarrow\\quad \\theta_{2,\\text{紅}}=' + num(trR.r1, 1) + '^\\circ,\\;\\theta_{2,\\text{紫}}=' + num(trV.r1, 1) + '^\\circ');
				liveSub1.textContent = '玻璃中 n(紫) > n(紅)，故紫光折射偏折角大於紅光';
				if (isFinite(dDisp)) {
					renderTex(liveTex2, '\\Delta\\delta = \\delta_{\\text{紫}} - \\delta_{\\text{紅}} = ' + num(trV.dev, 2) + '^\\circ - ' + num(trR.dev, 2) + '^\\circ = ' + num(dDisp, 2) + '^\\circ');
					liveSub2.textContent = '火石玻璃柯西係數 B 較大，色散張角 Δδ 明顯闊於冕牌玻璃';
				} else {
					renderTex(liveTex2, '\\sin\\theta_c = \\frac{1}{n(\\lambda)}');
					liveSub2.textContent = '入射角過小導致第二斜面 r₂ 超過臨界角而發生全內反射，可調大 θ₁';
				}
			}
			draw();
		}

		function syncModeUI() {
			var isSpec = state.mode === 'spectrum';
			setBtn(btnSpec, isSpec);
			setBtn(btnPrism, !isSpec);
			gSpecCtrl.classList.toggle('c3x-hidden', !isSpec);
			card.classList.toggle('c3x-hidden', !isSpec);
			readoutsSpec.classList.toggle('c3x-hidden', !isSpec);
			gPrismCtrl.classList.toggle('c3x-hidden', isSpec);
			readoutsPrism.classList.toggle('c3x-hidden', isSpec);
			hint.textContent = isSpec ? '拖動波譜游標或可見光彩帶' : '拖動左側白光光束端點調整入射角 θ₁';
			sync();
		}

		/* ---------------------------------------------------------------- 事件 */

		btnSpec.addEventListener('click', function () {
			if (state.mode === 'spectrum') return;
			state.mode = 'spectrum';
			syncModeUI();
		});
		btnPrism.addEventListener('click', function () {
			if (state.mode === 'prism') return;
			state.mode = 'prism';
			syncModeUI();
		});
		lamSlider.input.addEventListener('input', function () {
			var u = clamp(parseFloat(lamSlider.input.value), 0, 1);
			state.logLam = LOG_MAX - u * LOG_SPAN;
			sync();
		});
		incF.input.addEventListener('input', function () {
			state.incDeg = clamp(parseFloat(incF.input.value), INC_MIN, INC_MAX);
			sync();
		});
		btnCrown.addEventListener('click', function () {
			state.glass = 'crown';
			setBtn(btnCrown, true);
			setBtn(btnFlint, false);
			sync();
		});
		btnFlint.addEventListener('click', function () {
			state.glass = 'flint';
			setBtn(btnCrown, false);
			setBtn(btnFlint, true);
			sync();
		});
		btnNorm.addEventListener('click', function () {
			state.showNorm = !state.showNorm;
			setBtn(btnNorm, state.showNorm);
			draw();
		});

		function pointerApply(e, isStart) {
			var r = canvas.getBoundingClientRect();
			var xpx = (e.clientX - r.left) * (view.w / Math.max(1, r.width));
			var ypx = (e.clientY - r.top) * (view.h / Math.max(1, r.height));
			if (state.mode === 'spectrum') {
				if (isStart) {
					if (ypx >= geo.visY - 8 && ypx <= geo.visY + geo.visH + 14 && xpx >= geo.visX - 6 && xpx <= geo.visX + geo.visW + 6) {
						dragTarget = 'vis';
					} else {
						dragTarget = 'main';
					}
				}
				if (dragTarget === 'vis') {
					var fv = clamp((xpx - geo.visX) / Math.max(1, geo.visW), 0, 1);
					var nm = VIS_HI - fv * (VIS_HI - VIS_LO);
					state.logLam = Math.log10(nm * 1e-9);
				} else {
					var u = clamp((xpx - geo.barX) / Math.max(1, geo.barW), 0, 1);
					state.logLam = LOG_MAX - u * LOG_SPAN;
				}
				lamSlider.input.value = String((LOG_MAX - state.logLam) / LOG_SPAN);
			} else {
				var ang = Math.atan2(geo.p1y - ypx, geo.p1x - xpx) * RAD;
				var inc = 30 - ang;
				state.incDeg = clamp(Math.round(inc * 2) / 2, INC_MIN, INC_MAX);
				incF.input.value = String(state.incDeg);
			}
			sync();
		}

		function onDown(e) {
			if (e.button != null && e.button !== 0) return;
			e.preventDefault();
			if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
			dragging = true;
			pointerApply(e, true);
		}
		function onMove(e) {
			if (!dragging) return;
			e.preventDefault();
			pointerApply(e, false);
		}
		function onUp(e) {
			if (!dragging) return;
			dragging = false;
			if (canvas.releasePointerCapture && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
				canvas.releasePointerCapture(e.pointerId);
			}
		}

		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointercancel', onUp);

		var offResize = ctx.onResize(draw);

		/* 自檢：λ = 500 nm → f = 6.00×10¹⁴ Hz；稜鏡 n(400) > n(700) 且 δ_紫 > δ_紅 */
		(function selfCheck() {
			var f500 = C_SPEED / 500e-9;
			var okF = Math.abs(f500 - 6.0e14) / 6.0e14 < 1e-12;
			var nR = cauchyN('crown', 700);
			var nV = cauchyN('crown', 400);
			var trR = tracePrism(50, nR);
			var trV = tracePrism(50, nV);
			var okP = nV > nR && !trR.tir && !trV.tir && trV.dev > trR.dev;
			mount.setAttribute('data-em-check', okF && okP ? 'ok' : 'fail');
		})();

		syncModeUI();

		return {
			destroy: function () {
				canvas.removeEventListener('pointerdown', onDown);
				canvas.removeEventListener('pointermove', onMove);
				canvas.removeEventListener('pointerup', onUp);
				canvas.removeEventListener('pointercancel', onUp);
				offResize();
			}
		};
	});
})();
