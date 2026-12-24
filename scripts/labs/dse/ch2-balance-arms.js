/**
 * ch2-balance-arms.js — 天平與骨骼槓桿 (DSE 物理 · II.b · 實驗 06)
 *
 * 為什麼兩個模式放在同一格: 等臂天平與前臂是同一條 F₁d₁ = F₂d₂ 的兩端 ——
 * 天平把 d₁ = d₂ 鎖死, 於是「比質量」變成可能; 前臂把 d₁ 壓到幾公分,
 * 於是同一條式子的結論翻過來: 力臂短的這邊要出很大的力。
 * 切一個模式, 學生看到的是同一條公式換一組數字, 不是兩個互不相干的實驗。
 */
(function () {
	'use strict';

	var G = 9.81;
	var ARM = 0.12;            /* m, 天平兩臂等長 */
	var MAX_TILT = 12 * Math.PI / 180;
	var PULSE = 2.6;
	var DASH_DIM = [3, 3];

	function beamAngle(mLeft, mRight) {
		/* 左邊重 = 左端下沉 = canvas 負角度 (逆時針) */
		return -MAX_TILT * Math.tanh((mLeft - mRight) * 1.4);
	}

	function beamEnds(px, beamY, L, ang, hang, out) {
		var cs = Math.cos(ang);
		var sn = Math.sin(ang);
		out.x0 = px - L * cs;
		out.y0 = beamY - L * sn;
		out.py0 = out.y0 + hang;
		out.x1 = px + L * cs;
		out.y1 = beamY + L * sn;
		out.py1 = out.y1 + hang;
		return out;
	}

	window.DSELab.define('balance-arms', function (mount, ctx) {
		var C = ctx.colors;
		var D = window.DSEDraw;
		var doc = document;

		var K = {
			bench: '#a87d56',
			benchDark: '#7d593a',
			benchLit: '#c99f76',
			brass: '#b99352',
			brassDark: '#7d5f2d',
			brassLit: '#e3c993',
			steel: '#7d8690',
			steelLit: '#aeb6bf',
			steelDark: '#4f575f',
			plate: '#f4efe3',
			skin: 'rgba(224, 180, 148, 0.42)',
			skinStroke: 'rgba(168, 122, 88, 0.55)',
			muscle: '#ba5a4a',
			muscleHi: '#d47c6c',
			tendon: '#e8e0d0',
			bone: '#f3ebd8',
			boneStroke: '#9c907b',
			load: '#3d454d',
			haze: '#e5ecec',
			hazeBot: '#f1f4f2'
		};

		/* ---------------- 狀態 ---------------- */
		var mode = 0;                 /* 0 = 天平, 1 = 前臂 */
		var m1 = 3;
		var m2 = 3;
		var dMuscle = 4;              /* cm */
		var dLoad = 30;               /* cm */
		var mLoad = 5;                /* kg */
		var angBeam = 0;
		var velBeam = 0;
		var phase = 0;
		var view = null;
		var addTimer = 0;

		/* 重用物件: 零每幀配置 */
		var endBuf = { x0: 0, y0: 0, py0: 0, x1: 0, y1: 0, py1: 0 };
		var oLine = { color: '', width: 1, dash: null };
		var oArrow = { color: '', width: 1.4, head: 7, dash: null };
		var oLabel = { color: '', size: 10, align: 'left', baseline: 'middle', mono: true, bg: null, pad: 3 };
		var oDot = { color: '', fill: '', stroke: true, width: 1.4 };

		/* ---------------- 小工具 ---------------- */
		function el(tag, cls, txt) {
			var n = doc.createElement(tag);
			if (cls) n.className = cls;
			if (txt != null) n.textContent = txt;
			return n;
		}
		function cl(v, a, b) { return v < a ? a : v > b ? b : v; }
		function fix(v, d) {
			if (typeof v !== 'number' || !isFinite(v)) return '—';
			if (Math.abs(v) < 5e-4) v = 0;
			return v.toFixed(d);
		}
		function liveTex(node, src, display) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, !!display);
				return;
			}
			if (window.katex) {
				try {
					window.katex.render(src, node, { throwOnError: false, displayMode: !!display });
					return;
				} catch (e) {}
			}
			node.textContent = src;
		}

		function ln(g, x1, y1, x2, y2, color, width, dash) {
			oLine.color = color;
			oLine.width = width;
			oLine.dash = dash || null;
			D.line(g, x1, y1, x2, y2, oLine);
		}
		function arw(g, x1, y1, x2, y2, color, width, head, dash) {
			oArrow.color = color;
			oArrow.width = width;
			oArrow.head = head;
			oArrow.dash = dash || null;
			D.arrow(g, x1, y1, x2, y2, oArrow);
		}
		function lbl(g, text, x, y, color, size, align, baseline, mono, bg) {
			oLabel.color = color;
			oLabel.size = size;
			oLabel.align = align || 'left';
			oLabel.baseline = baseline || 'middle';
			oLabel.mono = mono !== false;
			oLabel.bg = bg || null;
			oLabel.pad = bg ? 3 : 2;
			D.label(g, text, x, y, oLabel);
		}

		/* ---------------- 物理 ---------------- */
		var st = { t1: 0, t2: 0, net: 0, state: '', target: 0, mg: 0, F: 0, ratio: 0, ma: 0 };

		function compute() {
			if (mode === 0) {
				st.t1 = m1 * G * ARM;
				st.t2 = m2 * G * ARM;
				st.net = st.t1 - st.t2;
				if (Math.abs(m1 - m2) < 0.005) st.state = '平衡';
				else if (m1 > m2) st.state = '左重';
				else st.state = '右重';
				st.target = beamAngle(m1, m2);
			} else {
				var dm = dMuscle / 100;
				var dl = dLoad / 100;
				st.mg = mLoad * G;
				st.F = dl > 0 && dm > 0 ? (st.mg * dl) / dm : NaN;
				st.ratio = st.mg > 0 && isFinite(st.F) ? st.F / st.mg : NaN;
				st.ma = dl > 0 ? dm / dl : NaN;
				st.state = '';
			}
			return st;
		}

		/* ---------------- DOM ---------------- */
		var grid = el('div', 'dl-lab__grid');
		var stage = el('div', 'dl-lab__stage');
		var wrap = el('div', 'dl-lab__canvaswrap');
		var canvas = el('canvas', 'dl-canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '天平與前臂骨骼槓桿：以力矩平衡 F₁d₁ = F₂d₂ 比較等臂天平與人體前臂第三類槓桿');
		wrap.appendChild(canvas);
		stage.appendChild(wrap);

		var panel = el('div', 'dl-lab__panel');

		var gMode = el('div', 'dl-panel__group');
		gMode.appendChild(el('span', 'dl-panel__label', '模式'));
		var seg = el('div', 'dl-seg');
		var btnBal = el('button', 'dl-btn is-on', '天平');
		var btnArm = el('button', 'dl-btn', '前臂');
		btnBal.type = 'button';
		btnArm.type = 'button';
		btnBal.setAttribute('aria-pressed', 'true');
		btnArm.setAttribute('aria-pressed', 'false');
		seg.appendChild(btnBal);
		seg.appendChild(btnArm);
		gMode.appendChild(seg);

		function field(group, label, min, max, step, val, aria) {
			var f = el('div', 'dl-field');
			f.appendChild(el('span', 'dl-field__label', label));
			var input = el('input', 'dl-range');
			input.type = 'range';
			input.min = String(min);
			input.max = String(max);
			input.step = String(step);
			input.value = String(val);
			input.setAttribute('aria-label', aria);
			var out = el('output', 'dl-field__val', '—');
			f.appendChild(input);
			f.appendChild(out);
			group.appendChild(f);
			return { input: input, out: out };
		}

		/* 天平: 兩個質量 + 一個 100 g 砝碼 */
		var gBal = el('div', 'dl-panel__group fc-group');
		gBal.appendChild(el('span', 'dl-panel__label', '盤上質量'));
		var fM1 = field(gBal, '左盤 m₁', 0.2, 5, 0.1, m1, '左盤質量（公斤）');
		var fM2 = field(gBal, '右盤 m₂', 0.2, 5, 0.1, m2, '右盤質量（公斤）');
		var addRow = el('div', 'dl-seg');
		var btnAdd = el('button', 'dl-btn', '右盤加 100 g');
		btnAdd.type = 'button';
		btnAdd.setAttribute('aria-pressed', 'false');
		addRow.appendChild(btnAdd);
		gBal.appendChild(addRow);

		/* 前臂: 兩個力臂 + 負載 */
		var gArm = el('div', 'dl-panel__group fc-group');
		gArm.hidden = true;
		gArm.appendChild(el('span', 'dl-panel__label', '力臂與負載'));
		var fDm = field(gArm, '肌肉力臂 d₁', 3, 6, 0.1, dMuscle, '二頭肌附著點到肘的距離（公分）');
		var fDl = field(gArm, '負載力臂 d₂', 20, 40, 0.5, dLoad, '手掌到肘的距離（公分）');
		var fMl = field(gArm, '負載質量 m', 1, 20, 0.5, mLoad, '手上負載的質量（公斤）');

		function cell(k) {
			var c = el('span', 'dl-readout');
			var kk = el('span', 'dl-readout__k', k);
			var vv = el('span', 'dl-readout__v', '—');
			c.appendChild(kk);
			c.appendChild(vv);
			return { root: c, k: kk, v: vv };
		}
		var rds = el('div', 'dl-readouts');
		var rd1 = cell('—');
		var rd2 = cell('—');
		var rd3 = cell('—');
		var rd4 = cell('—');
		rds.appendChild(rd1.root);
		rds.appendChild(rd2.root);
		rds.appendChild(rd3.root);
		rds.appendChild(rd4.root);

		var gLive = el('div', 'dl-panel__group');
		gLive.appendChild(el('span', 'dl-panel__label', '即時公式'));
		var liveBox = el('div', 'dl-live');
		var row1 = el('div', 'dl-live__row');
		var tex1 = el('span', 'dl-live__tex', '');
		row1.appendChild(tex1);
		var row2 = el('div', 'dl-live__row');
		var tex2 = el('span', 'dl-live__tex', '');
		var subLive = el('p', 'dl-live__sub', '');
		row2.appendChild(tex2);
		row2.appendChild(subLive);
		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		gLive.appendChild(liveBox);

		var note = el('p', 'dl-note', '');

		panel.appendChild(gMode);
		panel.appendChild(gBal);
		panel.appendChild(gArm);
		panel.appendChild(rds);
		panel.appendChild(gLive);
		panel.appendChild(note);

		grid.appendChild(stage);
		grid.appendChild(panel);
		mount.appendChild(grid);

		view = ctx.setupCanvas(canvas, { aspect: '16 / 10' });

		/* ---------------- 讀數 ---------------- */
		var NOTE_BAL = '等臂天平兩邊力臂相同（d₁ = d₂），平衡時力矩相等即質量相等；任一側較重時，該側橫樑與吊盤一同下沉。';
		var NOTE_ARM = '前臂是第三類槓桿：肘關節為支點，二頭肌力臂 d₁ 遠短於負載力臂 d₂，因此肌肉拉力 F₁ 遠大於負載重量 mg，換來手部更大的行程與速度。';
		var REDUCED = ' 已依系統設定暫停動態。';

		function syncUI() {
			var s = compute();
			fM1.out.textContent = fix(m1, 1) + ' kg';
			fM2.out.textContent = fix(m2, 1) + ' kg';
			fDm.out.textContent = fix(dMuscle, 1) + ' cm';
			fDl.out.textContent = fix(dLoad, 1) + ' cm';
			fMl.out.textContent = fix(mLoad, 1) + ' kg';

			if (mode === 0) {
				rd1.k.textContent = 'τ₁（左）';
				rd2.k.textContent = 'τ₂（右）';
				rd3.k.textContent = 'Δτ';
				rd4.k.textContent = '狀態';
				rd1.v.textContent = fix(s.t1, 2) + ' N·m';
				rd2.v.textContent = fix(s.t2, 2) + ' N·m';
				rd3.v.textContent = (s.net > 0.005 ? '+' : '') + fix(s.net, 2) + ' N·m';
				rd4.v.textContent = s.state;
				rd2.v.classList.remove('is-derived');
				rd3.v.classList.toggle('is-derived', Math.abs(s.net) > 0.005);
				rd4.v.classList.toggle('is-derived', s.state !== '平衡');

				liveTex(tex1, 'F_1 d_1 = F_2 d_2\\quad(d_1 = d_2 = 0.12\\ \\mathrm{m})', false);
				liveTex(tex2, '\\tau_1 = ' + fix(m1, 1) + '\\times 9.81\\times 0.12 = ' + fix(s.t1, 2) +
					',\\quad \\tau_2 = ' + fix(s.t2, 2) + '\\ \\mathrm{N\\cdot m}', false);
				subLive.textContent = 'Δτ = τ₁ − τ₂ = ' + (s.net > 0.005 ? '+' : '') + fix(s.net, 2) + ' N·m（' + s.state + '）';
			} else {
				rd1.k.textContent = '負載重量 F₂';
				rd2.k.textContent = '肌肉拉力 F₁';
				rd3.k.textContent = '力臂比 d₁:d₂';
				rd4.k.textContent = '機械優勢';
				rd1.v.textContent = fix(s.mg, 2) + ' N';
				rd2.v.textContent = fix(s.F, 1) + ' N';
				rd3.v.textContent = fix(dMuscle, 1) + ' : ' + fix(dLoad, 1) + ' cm';
				rd4.v.textContent = fix(s.ma, 2);
				rd2.v.classList.add('is-derived');
				rd3.v.classList.remove('is-derived');
				rd4.v.classList.remove('is-derived');

				liveTex(tex1, 'F_1 d_1 = F_2 d_2 \\Rightarrow F_1 = \\dfrac{mg\\,d_2}{d_1}', false);
				liveTex(tex2, 'F_1 = \\dfrac{' + fix(s.mg, 2) + '\\times ' + fix(dLoad / 100, 2) + '}{' +
					fix(dMuscle / 100, 2) + '} = ' + fix(s.F, 1) + '\\ \\mathrm{N}', false);
				subLive.textContent = '二頭肌需輸出負載重量的 ' + fix(s.ratio, 1) + ' 倍（機械優勢 ' + fix(s.ma, 2) + '）';
			}

			note.textContent = (mode === 0 ? NOTE_BAL : NOTE_ARM) + (ctx.reduced ? REDUCED : '');
		}

		/* ---------------- 繪圖: 天平 ---------------- */

		function drawBench(g, W, H, tableY) {
			var bg = g.createLinearGradient(0, 0, 0, tableY);
			bg.addColorStop(0, '#dde7e9');
			bg.addColorStop(1, '#eef3f2');
			g.fillStyle = bg;
			g.fillRect(0, 0, W, tableY);

			var wood = g.createLinearGradient(0, tableY, 0, H);
			wood.addColorStop(0, K.benchLit);
			wood.addColorStop(0.18, K.bench);
			wood.addColorStop(1, K.benchDark);
			g.fillStyle = wood;
			g.fillRect(0, tableY, W, H - tableY);

			ln(g, 0, tableY + 0.5, W, tableY + 0.5, 'rgba(65, 42, 22, 0.55)', 1.2, null);
			ln(g, 0, tableY + 3, W, tableY + 3, 'rgba(255, 244, 224, 0.25)', 1, null);
		}

		function drawWeight(g, cx, py, pw, mass, tag) {
			var frac = cl(mass / 5, 0, 1);
			var bw = pw * (0.34 + 0.36 * frac);
			var bh = Math.max(9, pw * (0.20 + 0.24 * frac));
			var knobW = Math.max(5, bw * 0.28);
			var knobH = Math.max(3, bh * 0.22);

			/* 砝碼金屬柱體漸層 */
			var wGrad = g.createLinearGradient(cx - bw * 0.5, py - bh, cx + bw * 0.5, py - bh);
			wGrad.addColorStop(0, K.steelDark);
			wGrad.addColorStop(0.35, K.steelLit);
			wGrad.addColorStop(0.75, K.steel);
			wGrad.addColorStop(1, K.steelDark);
			g.fillStyle = wGrad;
			g.fillRect(cx - bw * 0.5, py - bh, bw, bh);
			g.strokeStyle = 'rgba(30, 34, 38, 0.55)';
			g.lineWidth = 0.9;
			g.strokeRect(cx - bw * 0.5, py - bh, bw, bh);

			/* 頂部提鈕 */
			g.fillStyle = K.steelDark;
			g.fillRect(cx - knobW * 0.5, py - bh - knobH, knobW, knobH);
			g.fillStyle = K.steelLit;
			g.beginPath();
			g.arc(cx, py - bh - knobH, knobW * 0.38, 0, Math.PI * 2);
			g.fill();

			/* 砝碼正面標示 m₁ / m₂ */
			if (bh >= 12) {
				lbl(g, tag, cx, py - bh * 0.48, '#f7f5f0', 9.5, 'center', 'middle', true, null);
			}
		}

		function panShape(g, cx, py, pw) {
			/* 黃銅淺碟: 漸層填色 + 碟緣高光 */
			var pGrad = g.createLinearGradient(cx - pw * 0.5, py, cx + pw * 0.5, py);
			pGrad.addColorStop(0, K.brassDark);
			pGrad.addColorStop(0.38, K.brassLit);
			pGrad.addColorStop(0.75, K.brass);
			pGrad.addColorStop(1, K.brassDark);
			g.fillStyle = pGrad;
			g.beginPath();
			g.moveTo(cx - pw * 0.52, py);
			g.quadraticCurveTo(cx, py + pw * 0.28, cx + pw * 0.52, py);
			g.closePath();
			g.fill();
			g.strokeStyle = K.brassDark;
			g.lineWidth = 1.2;
			g.stroke();

			ln(g, cx - pw * 0.52, py, cx + pw * 0.52, py, K.brassLit, 1.5, null);
		}

		function drawBalance(g, W, H) {
			compute();
			var tableY = H * 0.86;
			var beamY = H * 0.31;
			var px = W * 0.5;
			var L = W * 0.30;
			var HANG = (tableY - beamY) * 0.38;
			var pw = Math.min(L * 0.58, W * 0.19);
			var baseH = Math.max(7, H * 0.055);
			var colW = Math.max(6, W * 0.018);

			drawBench(g, W, H, tableY);

			/* 底座陰影 */
			g.fillStyle = 'rgba(40, 26, 12, 0.22)';
			g.fillRect(px - W * 0.16, tableY - 2, W * 0.32, 4);

			/* 階梯式黃銅底座 + 立柱 */
			var baseGrad = g.createLinearGradient(px - W * 0.15, tableY - baseH, px + W * 0.15, tableY - baseH);
			baseGrad.addColorStop(0, K.brassDark);
			baseGrad.addColorStop(0.35, K.brassLit);
			baseGrad.addColorStop(0.7, K.brass);
			baseGrad.addColorStop(1, K.brassDark);
			g.fillStyle = baseGrad;
			g.fillRect(px - W * 0.15, tableY - baseH * 0.65, W * 0.30, baseH * 0.65);
			g.fillRect(px - W * 0.10, tableY - baseH, W * 0.20, baseH * 0.40);
			g.strokeStyle = K.brassDark;
			g.lineWidth = 1;
			g.strokeRect(px - W * 0.15, tableY - baseH * 0.65, W * 0.30, baseH * 0.65);

			var colGrad = g.createLinearGradient(px - colW * 0.6, beamY, px + colW * 0.6, beamY);
			colGrad.addColorStop(0, K.brassDark);
			colGrad.addColorStop(0.4, K.brassLit);
			colGrad.addColorStop(1, K.brassDark);
			g.fillStyle = colGrad;
			g.beginPath();
			g.moveTo(px - colW * 0.45, beamY + 6);
			g.lineTo(px + colW * 0.45, beamY + 6);
			g.lineTo(px + colW * 0.85, tableY - baseH);
			g.lineTo(px - colW * 0.85, tableY - baseH);
			g.closePath();
			g.fill();
			g.strokeStyle = K.brassDark;
			g.lineWidth = 0.9;
			g.stroke();

			/* 刀口支點三角座 */
			g.fillStyle = K.brassDark;
			g.beginPath();
			g.moveTo(px, beamY);
			g.lineTo(px - colW * 0.95, beamY + 11);
			g.lineTo(px + colW * 0.95, beamY + 11);
			g.closePath();
			g.fill();

			/* 指針刻度盤: 固定於立柱前方 */
			var plateY = beamY + (tableY - beamY) * 0.42;
			var plateW = Math.max(38, W * 0.14);
			var plateH = Math.max(16, H * 0.09);
			g.fillStyle = K.plate;
			g.fillRect(px - plateW * 0.5, plateY, plateW, plateH);
			g.strokeStyle = K.brassDark;
			g.lineWidth = 1.1;
			g.strokeRect(Math.round(px - plateW * 0.5) + 0.5, Math.round(plateY) + 0.5, Math.round(plateW) - 1, Math.round(plateH) - 1);
			for (var t = 0; t < 9; t++) {
				var tx = px - plateW * 0.42 + plateW * 0.84 * (t / 8);
				var centerTick = t === 4;
				var majorTick = t % 2 === 0;
				ln(g, tx, plateY + plateH - 1, tx,
					plateY + plateH - (centerTick ? plateH * 0.78 : (majorTick ? plateH * 0.52 : plateH * 0.34)),
					centerTick ? C.accent : K.steelDark, centerTick ? 1.4 : 1, null);
			}

			/* 橫樑 (黃銅漸層 + 兩端刀口掛鉤) */
			g.save();
			g.translate(px, beamY);
			g.rotate(angBeam);
			var bmH = Math.max(6, H * 0.026);
			var bmGrad = g.createLinearGradient(0, -bmH * 0.5, 0, bmH * 0.5);
			bmGrad.addColorStop(0, K.brassLit);
			bmGrad.addColorStop(0.45, K.brass);
			bmGrad.addColorStop(1, K.brassDark);
			g.fillStyle = bmGrad;
			g.beginPath();
			g.moveTo(-L - 4, -bmH * 0.30);
			g.lineTo(0, -bmH * 0.65);
			g.lineTo(L + 4, -bmH * 0.30);
			g.lineTo(L + 4, bmH * 0.30);
			g.lineTo(0, bmH * 0.55);
			g.lineTo(-L - 4, bmH * 0.30);
			g.closePath();
			g.fill();
			g.strokeStyle = K.brassDark;
			g.lineWidth = 1;
			g.stroke();

			/* 樑上方力臂量度 d₁, d₂ */
			var dy = -Math.max(13, H * 0.062);
			ln(g, -L, dy, L, dy, C.inkFaint, 1, null);
			ln(g, -L, dy - 3, -L, dy + 3, C.inkFaint, 1, null);
			ln(g, 0, dy - 3, 0, dy + 3, C.inkFaint, 1, null);
			ln(g, L, dy - 3, L, dy + 3, C.inkFaint, 1, null);
			lbl(g, 'd₁ = ' + ARM.toFixed(2) + ' m', -L * 0.5, dy - 9, C.inkDim, 10, 'center', 'middle', true, null);
			lbl(g, 'd₂ = ' + ARM.toFixed(2) + ' m', L * 0.5, dy - 9, C.inkDim, 10, 'center', 'middle', true, null);
			g.restore();

			/* BUG-02 修復: 兩盤各自以 py = e.y + HANG 隨樑端上下移動 */
			beamEnds(px, beamY, L, angBeam, HANG, endBuf);
			for (var i = 0; i < 2; i++) {
				var ex = i === 0 ? endBuf.x0 : endBuf.x1;
				var ey = i === 0 ? endBuf.y0 : endBuf.y1;
				var py = i === 0 ? endBuf.py0 : endBuf.py1;
				var mass = i === 0 ? m1 : m2;
				var tag = i === 0 ? 'm₁' : 'm₂';

				/* 樑端掛環 */
				oDot.color = K.brassDark;
				oDot.fill = K.brassLit;
				oDot.stroke = true;
				oDot.width = 1.1;
				D.dot(g, ex, ey, 2.8, oDot);

				/* 兩條吊索: 由 (ex, ey) 連到各自盤緣 (ex ± pw*0.45, py) */
				g.strokeStyle = K.steelDark;
				g.lineWidth = 1.15;
				g.beginPath();
				g.moveTo(ex - pw * 0.45, py);
				g.lineTo(ex, ey + 2.5);
				g.lineTo(ex + pw * 0.45, py);
				g.stroke();

				/* 砝碼 (座落於各自的 py 上) */
				drawWeight(g, ex, py, pw, mass, tag);

				/* 秤盤弧線 (座落於各自的 py) */
				panShape(g, ex, py, pw);

				/* 盤下重量標籤 (隨各自 py 移動, 附淡底確保清晰) */
				var labY = Math.min(tableY - 9, py + pw * 0.28 + Math.max(10, H * 0.036));
				lbl(g, tag + ' = ' + fix(mass, 1) + ' kg', ex, labY, C.ink, 10, 'center', 'middle', true, 'rgba(244, 239, 227, 0.88)');
			}

			/* 指針: 從支點往下, 指向刻度盤 */
			var plen = (plateY + plateH * 0.56) - beamY;
			var pax = px + Math.sin(angBeam) * plen;
			var pay = beamY + Math.cos(angBeam) * plen;
			ln(g, px, beamY, pax, pay, C.ink, 1.8, null);
			/* 指針尖端小菱形 */
			oDot.color = C.accent;
			oDot.fill = C.accent;
			oDot.stroke = false;
			oDot.width = 1;
			D.dot(g, pax, pay, 2.2, oDot);

			/* 支點中心圓軸 */
			oDot.color = K.brassDark;
			oDot.fill = C.paper0;
			oDot.stroke = true;
			oDot.width = 1.5;
			D.dot(g, px, beamY, Math.max(3, W * 0.008), oDot);

			/* 頂部一句話結論 */
			var top = Math.max(12, H * 0.085);
			lbl(g, W >= 380 ? '等臂 d₁ = d₂ → 力矩相等 → 平衡時 m₁ = m₂' : '等臂 → 力矩相等 → m₁ = m₂',
				px, top, C.ink, 10, 'center', 'middle', false, 'rgba(244, 239, 227, 0.78)');
		}

		/* ---------------- 繪圖: 前臂骨骼槓桿 ---------------- */

		function drawBoneSegment(g, x1, y1, x2, y2, thick) {
			var dx = x2 - x1;
			var dy = y2 - y1;
			var len = Math.sqrt(dx * dx + dy * dy) || 1;
			var nx = -dy / len;
			var ny = dx / len;
			var rEnd = thick * 0.72;
			var rMid = thick * 0.42;

			g.save();
			g.fillStyle = K.bone;
			g.strokeStyle = K.boneStroke;
			g.lineWidth = 1.1;
			g.beginPath();
			g.moveTo(x1 + nx * rEnd, y1 + ny * rEnd);
			g.quadraticCurveTo((x1 + x2) * 0.5 + nx * rMid, (y1 + y2) * 0.5 + ny * rMid, x2 + nx * rEnd, y2 + ny * rEnd);
			g.arc(x2, y2, rEnd, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
			g.quadraticCurveTo((x1 + x2) * 0.5 - nx * rMid, (y1 + y2) * 0.5 - ny * rMid, x1 - nx * rEnd, y1 - ny * rEnd);
			g.arc(x1, y1, rEnd, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
			g.closePath();
			g.fill();
			g.stroke();
			g.restore();
		}

		function drawArm(g, W, H) {
			var s = compute();
			var m = cl(Math.min(W, H) * 0.035, 8, 16);
			var ex = W * 0.16;
			var ey = H * 0.56;
			var spanX = W * 0.86 - ex;
			var handX = ex + (dLoad / 42) * spanX;
			var insX = ex + (dMuscle / 42) * spanX;
			var shX = ex - W * 0.01;
			var shY = ey - H * 0.34;
			var armT = Math.max(12, H * 0.09);

			/* 背景 */
			var bg = g.createLinearGradient(0, 0, 0, H);
			bg.addColorStop(0, K.haze);
			bg.addColorStop(1, K.hazeBot);
			g.fillStyle = bg;
			g.fillRect(0, 0, W, H);

			/* 淡膚色半透明軟組織輪廓 (上臂 + 前臂 + 手掌) */
			g.save();
			g.strokeStyle = K.skin;
			g.lineWidth = armT * 1.45;
			g.lineCap = 'round';
			g.lineJoin = 'round';
			g.beginPath();
			g.moveTo(shX, shY);
			g.lineTo(ex, ey);
			g.lineTo(handX, ey);
			g.stroke();
			g.restore();

			/* 肱骨 (上臂骨骼) */
			var boneT = Math.max(5.5, armT * 0.42);
			drawBoneSegment(g, shX, shY + 4, ex, ey - 2, boneT);

			/* 尺骨與橈骨 (前臂骨骼) */
			drawBoneSegment(g, ex - boneT * 0.4, ey + boneT * 0.25, handX - boneT * 0.5, ey + boneT * 0.25, boneT * 0.72);
			drawBoneSegment(g, ex + boneT * 0.3, ey - boneT * 0.28, handX - boneT * 0.4, ey - boneT * 0.22, boneT * 0.68);

			/* 二頭肌 (梭形肌腹 + 白色肌腱附著點) */
			var bx0 = insX;
			var by0 = ey - boneT * 0.55;
			var bx1 = shX + boneT * 0.75;
			var by1 = shY + H * 0.05;
			var midX = (bx0 + bx1) * 0.5;
			var midY = (by0 + by1) * 0.5;

			/* 肌腱 */
			ln(g, bx0, by0, bx0 + (bx1 - bx0) * 0.20, by0 + (by1 - by0) * 0.20, K.tendon, Math.max(3, boneT * 0.5), null);
			/* 肌腹 */
			var mGrad = g.createLinearGradient(midX - armT * 0.4, midY, midX + armT * 0.8, midY);
			mGrad.addColorStop(0, K.muscle);
			mGrad.addColorStop(0.5, K.muscleHi);
			mGrad.addColorStop(1, K.muscle);
			g.fillStyle = mGrad;
			g.strokeStyle = 'rgba(120, 42, 32, 0.6)';
			g.lineWidth = 1;
			g.beginPath();
			g.moveTo(bx0 + (bx1 - bx0) * 0.14, by0 + (by1 - by0) * 0.14);
			g.quadraticCurveTo(midX + armT * 0.75, midY - armT * 0.1, bx1, by1);
			g.quadraticCurveTo(midX - armT * 0.25, midY + armT * 0.15, bx0 + (bx1 - bx0) * 0.14, by0 + (by1 - by0) * 0.14);
			g.closePath();
			g.fill();
			g.stroke();

			/* 骨骼名稱標註 */
			lbl(g, '肱骨', shX - boneT - 4, (shY + ey) * 0.5, C.inkFaint, 9.5, 'right', 'middle', false, null);
			lbl(g, '二頭肌', midX + armT * 0.65, midY - 2, K.muscle, 9.5, 'left', 'middle', false, null);
			lbl(g, '尺骨 / 橈骨', (insX + handX) * 0.52, ey - armT * 0.72, C.inkFaint, 9.5, 'center', 'middle', false, null);

			/* 手掌與啞鈴負載 */
			var fistR = Math.max(7, armT * 0.52);
			g.fillStyle = '#e0b494';
			g.strokeStyle = K.skinStroke;
			g.lineWidth = 1;
			g.beginPath();
			g.arc(handX, ey, fistR, 0, Math.PI * 2);
			g.fill();
			g.stroke();

			var lw = Math.max(14, armT * 1.15);
			var lh = Math.max(12, armT * 0.90);
			var lGrad = g.createLinearGradient(handX - lw * 0.5, ey + fistR, handX + lw * 0.5, ey + fistR);
			lGrad.addColorStop(0, '#2c3238');
			lGrad.addColorStop(0.45, '#59636d');
			lGrad.addColorStop(1, '#2c3238');
			g.fillStyle = lGrad;
			g.fillRect(handX - lw * 0.5, ey + fistR, lw, lh);
			lbl(g, fix(mLoad, 1) + 'kg', handX, ey + fistR + lh * 0.5, '#f5f3ee', 8.5, 'center', 'middle', true, null);

			/* 肘關節支點 (三角支撐 + 圓軸) */
			g.fillStyle = C.accent;
			g.beginPath();
			g.moveTo(ex, ey + 4);
			g.lineTo(ex - 6, ey + 14);
			g.lineTo(ex + 6, ey + 14);
			g.closePath();
			g.fill();
			oDot.color = C.accent;
			oDot.fill = C.paper0;
			oDot.stroke = true;
			oDot.width = 1.8;
			D.dot(g, ex, ey, Math.max(4, boneT * 0.55), oDot);
			lbl(g, '支點（肘）', ex, ey + 23, C.accent, 9.5, 'center', 'middle', false, 'rgba(241, 244, 242, 0.85)');

			/* 二頭肌拉力箭頭 F₁ (同比例尺, 明顯遠長於 mg) */
			var maxLen = H * 0.34;
			var fLen = maxLen;
			var mgLen = isFinite(s.F) && s.F > 0 ? maxLen * (s.mg / s.F) : maxLen;
			mgLen = cl(mgLen, 12, maxLen);
			var ty = ey - boneT * 0.65;
			arw(g, insX, ty, insX, ty - fLen, C.accent, 2.2, 8, null);
			lbl(g, 'F₁ = ' + fix(s.F, 1) + ' N（×' + fix(s.ratio, 1) + ' mg）',
				insX + 8, Math.max(m + 14, ty - fLen + 8), C.accent, 10, 'left', 'middle', true, 'rgba(244, 246, 245, 0.9)');

			/* 負載重量箭頭 F₂ = mg */
			var wy0 = ey + fistR + lh;
			arw(g, handX, wy0, handX, wy0 + mgLen, C.ink, 1.9, 7, null);
			lbl(g, 'F₂ = mg = ' + fix(s.mg, 1) + ' N',
				Math.min(W - m - 4, handX + 6), wy0 + mgLen * 0.5 + 4,
				C.ink, 10, handX > W * 0.72 ? 'right' : 'left', 'middle', true, 'rgba(244, 246, 245, 0.88)');

			/* 力臂標示 d₁ (肌肉力臂) 與 d₂ (負載力臂): 階梯式雙層清晰對比 */
			var y1 = ey + Math.max(36, H * 0.16);
			var y2 = y1 + Math.max(20, H * 0.095);
			/* 垂直引線 */
			ln(g, ex, ey + 15, ex, y2 + 4, C.inkFaint, 0.9, DASH_DIM);
			ln(g, insX, ey + boneT, insX, y1 + 4, C.accent, 0.9, DASH_DIM);
			ln(g, handX, ey + fistR + lh + mgLen + 2, handX, y2 + 4, C.inkFaint, 0.9, DASH_DIM);

			function dim(x1, x2, y, text, col) {
				ln(g, x1, y, x2, y, col, 1.2, null);
				ln(g, x1, y - 4, x1, y + 4, col, 1.2, null);
				ln(g, x2, y - 4, x2, y + 4, col, 1.2, null);
				var mid = (x1 + x2) * 0.5;
				lbl(g, text, Math.max(x1 + 36, mid), y + 9, col, 10, 'center', 'middle', true, null);
			}
			dim(ex, insX, y1, 'd₁ = ' + fix(dMuscle, 1) + ' cm', C.accent);
			dim(ex, handX, y2, 'd₂ = ' + fix(dLoad, 1) + ' cm', C.inkDim);

			/* 肌肉張力脈衝 */
			if (!ctx.reduced) {
				var t = phase % 1;
				var pxDot = bx0 + (bx1 - bx0) * t;
				var pyDot = by0 + (by1 - by0) * t;
				oDot.color = C.paper0;
				oDot.fill = C.paper0;
				oDot.stroke = false;
				oDot.width = 1;
				D.dot(g, pxDot, pyDot, 2.2, oDot);
			}

			lbl(g, '力臂比 d₁ : d₂ = ' + fix(dMuscle, 1) + ' : ' + fix(dLoad, 1) + ' cm',
				m, m + 5, C.ink, 10, 'left', 'middle', true, 'rgba(244, 246, 245, 0.85)');
		}

		function draw() {
			var g = view.ctx2d;
			var W = view.w;
			var H = view.h;
			if (!g || W < 60 || H < 44) return;
			var s = compute();
			if (ctx.reduced) { angBeam = s.target; velBeam = 0; }
			if (mode === 0) drawBalance(g, W, H);
			else drawArm(g, W, H);
		}

		/* ---------------- 互動 ---------------- */

		var listeners = [];
		function on(target, type, fn) {
			target.addEventListener(type, fn);
			listeners.push([target, type, fn]);
		}

		function setMode(next) {
			mode = next;
			btnBal.classList.toggle('is-on', mode === 0);
			btnArm.classList.toggle('is-on', mode === 1);
			btnBal.setAttribute('aria-pressed', mode === 0 ? 'true' : 'false');
			btnArm.setAttribute('aria-pressed', mode === 1 ? 'true' : 'false');
			gBal.hidden = mode !== 0;
			gArm.hidden = mode !== 1;
			angBeam = compute().target;
			velBeam = 0;
			syncUI();
			draw();
		}

		on(btnBal, 'click', function () { setMode(0); });
		on(btnArm, 'click', function () { setMode(1); });

		on(btnAdd, 'click', function () {
			m2 = cl(Math.round((m2 + 0.1) * 10) / 10, 0.2, 5);
			fM2.input.value = String(m2);
			btnAdd.setAttribute('aria-pressed', 'true');
			if (addTimer) window.clearTimeout(addTimer);
			addTimer = window.setTimeout(function () {
				addTimer = 0;
				btnAdd.setAttribute('aria-pressed', 'false');
			}, 180);
			syncUI();
			draw();
		});

		on(fM1.input, 'input', function () {
			var v = parseFloat(fM1.input.value);
			if (!isFinite(v)) return;
			m1 = cl(Math.round(v * 10) / 10, 0.2, 5);
			syncUI();
			draw();
		});

		on(fM2.input, 'input', function () {
			var v = parseFloat(fM2.input.value);
			if (!isFinite(v)) return;
			m2 = cl(Math.round(v * 10) / 10, 0.2, 5);
			syncUI();
			draw();
		});

		on(fDm.input, 'input', function () {
			var v = parseFloat(fDm.input.value);
			if (!isFinite(v)) return;
			dMuscle = cl(Math.round(v * 10) / 10, 3, 6);
			syncUI();
			draw();
		});

		on(fDl.input, 'input', function () {
			var v = parseFloat(fDl.input.value);
			if (!isFinite(v)) return;
			dLoad = cl(Math.round(v * 2) / 2, 20, 40);
			syncUI();
			draw();
		});

		on(fMl.input, 'input', function () {
			var v = parseFloat(fMl.input.value);
			if (!isFinite(v)) return;
			mLoad = cl(Math.round(v * 2) / 2, 1, 20);
			syncUI();
			draw();
		});

		var offResize = ctx.onResize(draw);

		/* 自檢: m₁=5, m₂=3 時左端 e0.y > e1.y 且左盤 py0 > py1 (canvas y 向下, 較重一側明顯下沉) */
		(function selfCheck() {
			var chkEnds = { x0: 0, y0: 0, py0: 0, x1: 0, y1: 0, py1: 0 };
			var angHeavyLeft = beamAngle(5, 3);
			beamEnds(250, 100, 150, angHeavyLeft, 80, chkEnds);
			var sinkOk = chkEnds.y0 > chkEnds.y1 && chkEnds.py0 > chkEnds.py1 &&
				Math.abs((chkEnds.py0 - chkEnds.y0) - 80) < 1e-9 &&
				Math.abs((chkEnds.py1 - chkEnds.y1) - 80) < 1e-9;

			var eqEnds = { x0: 0, y0: 0, py0: 0, x1: 0, y1: 0, py1: 0 };
			beamEnds(250, 100, 150, beamAngle(3, 3), 80, eqEnds);
			var eqOk = Math.abs(eqEnds.py0 - eqEnds.py1) < 1e-9;

			var fArm = (5 * G * 0.30) / 0.04;
			var armErr = Math.abs(fArm * 0.04 - 5 * G * 0.30);
			mount.setAttribute('data-ba-check', (sinkOk && eqOk && armErr < 1e-9) ? 'ok' : 'fail');
		})();

		syncUI();
		draw();

		if (!ctx.reduced) {
			ctx.raf(function (dt) {
				var k = 60;
				var c = 2 * Math.sqrt(k);
				var t = compute().target;
				var acc = k * (t - angBeam) - c * velBeam;
				velBeam += acc * dt;
				angBeam += velBeam * dt;
				if (Math.abs(t - angBeam) < 2e-4 && Math.abs(velBeam) < 2e-4) { angBeam = t; velBeam = 0; }
				phase += dt / PULSE;
				draw();
			});
		}

		return {
			destroy: function () {
				var i;
				for (i = 0; i < listeners.length; i++) {
					listeners[i][0].removeEventListener(listeners[i][1], listeners[i][2]);
				}
				listeners.length = 0;
				if (addTimer) { window.clearTimeout(addTimer); addTimer = 0; }
				if (typeof offResize === 'function') offResize();
				view = null;
			}
		};
	});
})();
