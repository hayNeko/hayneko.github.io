/**
 * ch1-kinetic-3d.js — 07 分子運動論（3D · I.d）
 *
 * 透明立方體箱內含 N 個分子球（InstancedMesh，零每幀物件配置），依真實 3D
 * 馬克士威分佈抽樣速率並對箱壁彈性反彈。滑動時間窗累計撞牆衝量 Δp = 2m|v_⊥|，
 * 由 p_sim = ΣΔp / (A Δt) 得出模擬壓強，與公式壓強 p_th = nRT/V 並排對照。
 * 教學比例尺：每顆模擬球代表 0.01 mol（6.02×10²¹ 個）分子，時間軸以
 * 1 ms 物理時間對應 1 s 觀看時間播放，使 He / N₂ / CO₂ 的速率差異清晰可見。
 */
(function () {
	'use strict';

	var R = 8.31;                  /* J mol⁻¹ K⁻¹ */
	var N_A = 6.02e23;             /* mol⁻¹ */
	var MOLES_PER_SIM = 0.01;      /* 每顆模擬球代表的物質的量 (mol) */
	var TIME_SCALE = 0.0010;       /* 物理秒 / 觀看秒 */
	var WIN_WALL = 4.0;            /* 滑動時間窗（觀看秒） */
	var MAX_N = 120;
	var RING_MAX = 2048;
	var N_BINS = 24;
	var V_MAX_HIST = 2800;         /* m/s */

	var GASES = {
		He: { name: 'He', label: 'He (4)', M: 0.004, color: '#38bdf8', radius: 0.055 },
		N2: { name: 'N₂', label: 'N₂ (28)', M: 0.028, color: '#f59e0b', radius: 0.068 },
		CO2: { name: 'CO₂', label: 'CO₂ (44)', M: 0.044, color: '#e05a47', radius: 0.078 }
	};

	window.DSELab.define('kinetic-3d', function (mount, ctx) {
		var D3 = window.DSEThree;
		var D2 = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		var state = {
			T: 300,
			N: 60,
			gas: 'N2',
			L: 1.0
		};

		var seed = 20260707;
		function rand() {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 4294967296;
		}
		function gauss() {
			var u1 = Math.max(1e-7, rand());
			var u2 = rand();
			return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
		}

		/* 固定長度陣列：每幀零配置 */
		var px = new Float32Array(MAX_N);
		var py = new Float32Array(MAX_N);
		var pz = new Float32Array(MAX_N);
		var vx = new Float32Array(MAX_N);
		var vy = new Float32Array(MAX_N);
		var vz = new Float32Array(MAX_N);
		var bins = new Float32Array(N_BINS);

		/* 撞牆衝量環形緩衝（記錄物理時刻與動量變化） */
		var hitT = new Float32Array(RING_MAX);
		var hitImp = new Float32Array(RING_MAX);
		var hitHead = 0;
		var hitCount = 0;
		var physClock = 0;
		var simP = 0;
		var wallFlash = new Float32Array(6); /* +x, -x, +y, -y, +z, -z */
		var lastTexAt = -1;
		var lastHistAt = -1;
		var wallElapsed = 0;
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
		function liveTex(node, src, display) {
			if (!node) return;
			if (ctx.katex) {
				ctx.katex(node, src, display);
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

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stageBox = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas');
		canvas.setAttribute('role', 'img');
		canvas.setAttribute('aria-label', '3D 分子運動論立方體氣體箱：可拖動旋轉視角，觀察氣體分子彈性撞牆產生壓強');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動可旋轉 3D 視角'));
		stageBox.appendChild(wrap);

		/* 附掛在 3D 舞台下方的 2D 馬克士威速率分佈圖（延伸） */
		var mbWrap = mk('div', 'gs-mb-wrap');
		var mbHead = mk('div', 'gs-mb-head');
		mbHead.appendChild(mk('span', 'gs-mb-title', '馬克士威速率分佈（模擬直方＋理論曲線）'));
		mbHead.appendChild(mk('span', 'dl-lab__tag dl-lab__tag--ext', '延伸'));
		var mbCanvas = mk('canvas', 'gs-mb-canvas');
		mbCanvas.setAttribute('role', 'img');
		mbCanvas.setAttribute('aria-label', '馬克士威速率分佈直方圖與理論曲線，垂直虛線標示方均根速率 c_rms');
		mbWrap.appendChild(mbHead);
		mbWrap.appendChild(mbCanvas);
		stageBox.appendChild(mbWrap);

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
			var out = mk('output', 'dl-field__val gs-out');
			out.setAttribute('for', id);
			row.appendChild(lab);
			row.appendChild(input);
			row.appendChild(out);
			parent.appendChild(row);
			return { row: row, input: input, out: out };
		}

		var gGas = fieldGroup('氣體種類');
		var gasSeg = mk('div', 'dl-seg');
		var gasBtns = {};
		['He', 'N2', 'CO2'].forEach(function (key) {
			var btn = mk('button', 'dl-btn' + (state.gas === key ? ' is-on' : ''), GASES[key].label);
			btn.type = 'button';
			btn.setAttribute('aria-pressed', state.gas === key ? 'true' : 'false');
			gasSeg.appendChild(btn);
			gasBtns[key] = btn;
		});
		gGas.appendChild(gasSeg);

		var gCtrl = fieldGroup('箱體與狀態');
		var fT = sliderField(gCtrl, 'kt-t', '溫度 T', 100, 900, 10, state.T);
		var fN = sliderField(gCtrl, 'kt-n', '分子球數 N', 20, 120, 5, state.N);
		var fL = sliderField(gCtrl, 'kt-l', '箱長 L', 0.5, 2.0, 0.1, state.L);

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
		var outCrms = readout('c_rms', true);
		var outPsim = readout('模擬壓強 p_sim', true);
		var outPth = readout('公式壓強 p_th', true);
		var outEk = readout('平均 E_k', true);

		var gLive = fieldGroup('即時公式');
		var liveBox = mk('div', 'dl-live');

		var row1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '—');
		row1.appendChild(tex1);
		row1.appendChild(sub1);

		var row2 = mk('div', 'dl-live__row');
		var tex2 = mk('span', 'dl-live__tex');
		row2.appendChild(tex2);

		var row3 = mk('div', 'dl-live__row');
		var tex3 = mk('span', 'dl-live__tex');
		row3.appendChild(tex3);

		liveBox.appendChild(row1);
		liveBox.appendChild(row2);
		liveBox.appendChild(row3);
		gLive.appendChild(liveBox);

		var noteText = '教學比例尺：每顆模擬球代表 0.01 mol（6.02×10²¹ 個）分子，箱體顯示邊長隨 L 等比縮放，時間以 1 ms 物理時間 = 1 s 觀看時間播放。撞牆時箱面會閃亮，代表動量傳遞產生壓強。';
		if (ctx.reduced) noteText += ' 已依系統設定暫停動態。';
		panel.appendChild(mk('p', 'dl-note', noteText));

		grid.appendChild(stageBox);
		grid.appendChild(panel);
		mount.appendChild(grid);

		/* 2D 馬克士威直方圖使用 setupCanvas；3D canvas 直接交給 DSEThree.createStage */
		var mbView = ctx.setupCanvas(mbCanvas, { aspect: '16 / 6' });

		/* ------------------------------------------------------------ 物理 */

		function currentGas() { return GASES[state.gas]; }
		function cRmsTheory(TK, M) { return Math.sqrt((3 * R * TK) / M); }
		function meanEkTheory(TK) { return (3 * R * TK) / (2 * N_A); }
		function pressureTheory(N, TK, L) {
			var V = L * L * L;
			var n = N * MOLES_PER_SIM;
			return (n * R * TK) / V; /* Pa */
		}
		function boxVis(L) {
			/* L in [0.5, 2.0] -> visual side in [1.15, 2.45] */
			return 1.15 + ((L - 0.5) / 1.5) * 1.3;
		}

		function recordHit(imp, faceIdx) {
			hitT[hitHead] = physClock;
			hitImp[hitHead] = imp;
			hitHead = (hitHead + 1) % RING_MAX;
			if (hitCount < RING_MAX) hitCount++;
			wallFlash[faceIdx] = 1.0;
		}

		function clearHits() {
			hitHead = 0;
			hitCount = 0;
			physClock = 0;
			simP = 0;
			for (var i = 0; i < 6; i++) wallFlash[i] = 0;
		}

		function sampleVelocities() {
			var g = currentGas();
			var sig = Math.sqrt((R * state.T) / g.M);
			var targetC2 = (3 * R * state.T) / g.M;
			var i, sumC2 = 0, scale;
			for (i = 0; i < MAX_N; i++) {
				vx[i] = gauss() * sig;
				vy[i] = gauss() * sig;
				vz[i] = gauss() * sig;
			}
			/* 讓前 state.N 顆分子的實際 c_rms 對齊理論值，兼顧馬克士威形狀與精確能量 */
			for (i = 0; i < state.N; i++) {
				sumC2 += vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
			}
			if (sumC2 > 0) {
				scale = Math.sqrt(targetC2 / (sumC2 / state.N));
				for (i = 0; i < state.N; i++) {
					vx[i] *= scale;
					vy[i] *= scale;
					vz[i] *= scale;
				}
			}
		}

		function initParticles() {
			var half = state.L * 0.45;
			for (var i = 0; i < MAX_N; i++) {
				px[i] = (rand() * 2 - 1) * half;
				py[i] = (rand() * 2 - 1) * half;
				pz[i] = (rand() * 2 - 1) * half;
			}
			sampleVelocities();
			resetAndWarmup();
		}

		function stepPhysics(dtPhys, recordVisualFlash) {
			var L = state.L;
			var half = L * 0.5;
			var mEff = MOLES_PER_SIM * currentGas().M; /* kg / 模擬球 */
			var i, steps = 1;
			var cMax = cRmsTheory(state.T, currentGas().M) * 2.5;
			if (cMax * dtPhys > 0.25 * L) {
				steps = Math.min(8, Math.ceil((cMax * dtPhys) / (0.25 * L)));
			}
			var subDt = dtPhys / steps;
			var s;

			for (s = 0; s < steps; s++) {
				physClock += subDt;
				for (i = 0; i < state.N; i++) {
					px[i] += vx[i] * subDt;
					py[i] += vy[i] * subDt;
					pz[i] += vz[i] * subDt;

					if (px[i] > half) {
						px[i] = half - (px[i] - half);
						vx[i] = -Math.abs(vx[i]);
						recordHit(2 * mEff * Math.abs(vx[i]), 0);
					} else if (px[i] < -half) {
						px[i] = -half + (-half - px[i]);
						vx[i] = Math.abs(vx[i]);
						recordHit(2 * mEff * Math.abs(vx[i]), 1);
					}
					if (py[i] > half) {
						py[i] = half - (py[i] - half);
						vy[i] = -Math.abs(vy[i]);
						recordHit(2 * mEff * Math.abs(vy[i]), 2);
					} else if (py[i] < -half) {
						py[i] = -half + (-half - py[i]);
						vy[i] = Math.abs(vy[i]);
						recordHit(2 * mEff * Math.abs(vy[i]), 3);
					}
					if (pz[i] > half) {
						pz[i] = half - (pz[i] - half);
						vz[i] = -Math.abs(vz[i]);
						recordHit(2 * mEff * Math.abs(vz[i]), 4);
					} else if (pz[i] < -half) {
						pz[i] = -half + (-half - pz[i]);
						vz[i] = Math.abs(vz[i]);
						recordHit(2 * mEff * Math.abs(vz[i]), 5);
					}
				}
			}

			if (!recordVisualFlash) {
				for (i = 0; i < 6; i++) wallFlash[i] = 0;
			}

			/* 由滑動時間窗 Δt_phys 計算模擬壓強 ΣΔp / (A Δt) */
			var winPhys = WIN_WALL * TIME_SCALE;
			var cutT = physClock - winPhys;
			var sumImp = 0;
			var idx;
			for (i = 0; i < hitCount; i++) {
				idx = (hitHead - 1 - i + RING_MAX) % RING_MAX;
				if (hitT[idx] < cutT) break;
				sumImp += hitImp[idx];
			}
			var effWin = Math.min(physClock, winPhys);
			var area = 6 * L * L;
			if (effWin > 1e-6) {
				simP = sumImp / (area * effWin);
			}
		}

		function resetAndWarmup() {
			clearHits();
			/* 靜默預跑約 2 秒等效物理時間，讓 p_sim 一開始就貼近 p_th */
			var warmSteps = 80;
			var dtPhys = (WIN_WALL * TIME_SCALE) / warmSteps;
			for (var k = 0; k < warmSteps; k++) {
				stepPhysics(dtPhys, false);
			}
		}

		/* ------------------------------------------------------------ 3D 場景 */

		var stage = D3.createStage(canvas, ctx, {
			aspect: '16 / 10',
			fov: 42,
			camera: { yaw: -0.68, pitch: 0.34, dist: 5.0, target: [0, 0, 0] },
			background: '#0e1623'
		});

		var THREE = window.THREE;
		var boxGroup = null;
		var faceMeshes = [];
		var sphereMesh = null;
		var dummyMat = null;
		var dummyPos = null;
		var dummyScl = null;
		var dummyQuat = null;
		var edgeMat = null;
		var sizeLabel = null;

		function buildScene() {
			if (!stage || !THREE) return;
			stage.orbit({ minDist: 2.6, maxDist: 10, minPitch: -1.1, maxPitch: 1.25 });
			stage.add(new THREE.AmbientLight(0xdce8f8, 0.72));
			var key = new THREE.DirectionalLight(0xffffff, 0.95);
			key.position.set(5, 8, 6);
			stage.add(key);
			var fill = new THREE.DirectionalLight(0x8bb4e8, 0.38);
			fill.position.set(-5, -3, -4);
			stage.add(fill);

			boxGroup = new THREE.Group();
			stage.add(boxGroup);

			/* 透明箱邊框（基準邊長 1，隨 L 縮放） */
			var unitBox = new THREE.BoxGeometry(1, 1, 1);
			var edgesGeo = new THREE.EdgesGeometry(unitBox);
			edgeMat = new THREE.LineBasicMaterial({ color: 0x93b4d8, transparent: true, opacity: 0.85 });
			var edges = new THREE.LineSegments(edgesGeo, edgeMat);
			boxGroup.add(edges);
			unitBox.dispose();

			/* 6 個透明箱面（撞擊時微亮閃爍） */
			var faceDefs = [
				{ pos: [0.5, 0, 0], rot: [0, Math.PI / 2, 0] },   /* +x */
				{ pos: [-0.5, 0, 0], rot: [0, -Math.PI / 2, 0] }, /* -x */
				{ pos: [0, 0.5, 0], rot: [-Math.PI / 2, 0, 0] },  /* +y */
				{ pos: [0, -0.5, 0], rot: [Math.PI / 2, 0, 0] },  /* -y */
				{ pos: [0, 0, 0.5], rot: [0, 0, 0] },             /* +z */
				{ pos: [0, 0, -0.5], rot: [0, Math.PI, 0] }       /* -z */
			];
			var faceGeo = new THREE.PlaneGeometry(1, 1);
			for (var i = 0; i < 6; i++) {
				var fMat = new THREE.MeshBasicMaterial({
					color: 0xc0392b,
					transparent: true,
					opacity: 0.04,
					depthWrite: false,
					side: THREE.DoubleSide
				});
				var fMesh = new THREE.Mesh(faceGeo, fMat);
				fMesh.position.set(faceDefs[i].pos[0], faceDefs[i].pos[1], faceDefs[i].pos[2]);
				fMesh.rotation.set(faceDefs[i].rot[0], faceDefs[i].rot[1], faceDefs[i].rot[2]);
				boxGroup.add(fMesh);
				faceMeshes.push(fMesh);
			}

			/* 分子球 InstancedMesh（最多 120 顆，單次 draw call） */
			var sphGeo = new THREE.SphereGeometry(1, 16, 12);
			var sphMat = new THREE.MeshStandardMaterial({
				color: new THREE.Color(currentGas().color),
				roughness: 0.34,
				metalness: 0.08
			});
			sphereMesh = new THREE.InstancedMesh(sphGeo, sphMat, MAX_N);
			sphereMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
			stage.add(sphereMesh);

			dummyMat = new THREE.Matrix4();
			dummyPos = new THREE.Vector3();
			dummyScl = new THREE.Vector3();
			dummyQuat = new THREE.Quaternion();

			/* 角落邊長標籤 */
			sizeLabel = D3.label('L = ' + num(state.L, 1) + ' m', '#dce8f8', { size: 0.24, bg: 'rgba(11,18,32,.65)' });
			stage.add(sizeLabel);
		}

		function rebuildLabel() {
			if (!stage || !THREE) return;
			if (sizeLabel) {
				stage.remove(sizeLabel);
				if (sizeLabel.material && sizeLabel.material.map) sizeLabel.material.map.dispose();
				if (sizeLabel.material) sizeLabel.material.dispose();
			}
			var bv = boxVis(state.L);
			sizeLabel = D3.label('L = ' + num(state.L, 1) + ' m', '#dce8f8', { size: 0.22, bg: 'rgba(11,18,32,.68)' });
			sizeLabel.position.set(0, -bv * 0.5 - 0.24, bv * 0.5);
			stage.add(sizeLabel);
		}

		function syncVisuals(dt) {
			if (!stage || !sphereMesh || !boxGroup) return;
			var g = currentGas();
			var bv = boxVis(state.L);
			var physToVis = bv / state.L;
			var rVis = g.radius;
			var i;

			boxGroup.scale.set(bv, bv, bv);
			sphereMesh.material.color.set(g.color);
			sphereMesh.count = state.N;

			dummyScl.set(rVis, rVis, rVis);
			for (i = 0; i < state.N; i++) {
				dummyPos.set(px[i] * physToVis, py[i] * physToVis, pz[i] * physToVis);
				dummyMat.compose(dummyPos, dummyQuat, dummyScl);
				sphereMesh.setMatrixAt(i, dummyMat);
			}
			sphereMesh.instanceMatrix.needsUpdate = true;

			for (i = 0; i < 6; i++) {
				wallFlash[i] = Math.max(0, wallFlash[i] - dt * 3.8);
				faceMeshes[i].material.opacity = 0.035 + 0.16 * wallFlash[i];
			}
		}

		/* ------------------------------------------------------------ 2D 馬克士威直方圖 */

		function drawMaxwell() {
			if (!mbView) return;
			var W = mbView.w, H = mbView.h;
			if (W < 80 || H < 60) return;
			var g = mbView.ctx2d;
			var gas = currentGas();
			var TK = state.T;
			var cRms = cRmsTheory(TK, gas.M);
			var padL = 34, padR = 14, padT = 14, padB = 22;
			var gw = Math.max(40, W - padL - padR);
			var gh = Math.max(30, H - padT - padB);
			var binW = V_MAX_HIST / N_BINS;
			var i, spd, bi, bh, bw, vVal, pdf, peakTheory;

			g.clearRect(0, 0, W, H);
			for (i = 0; i < N_BINS; i++) bins[i] = 0;
			for (i = 0; i < state.N; i++) {
				spd = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i]);
				bi = Math.floor((spd / V_MAX_HIST) * N_BINS);
				if (bi >= 0 && bi < N_BINS) bins[bi] += 1;
			}
			var a = gas.M / (2 * R * TK); /* m / (2 k_B T) = M / (2 R T) */
			var pref = 4 * Math.PI * Math.pow(a / Math.PI, 1.5);
			var vmp = Math.sqrt(1 / a); /* 最概然速率 */
			peakTheory = pref * vmp * vmp * Math.exp(-1);
			var yScale = Math.max(peakTheory * 1.25, 1e-4);

			for (i = 0; i < N_BINS; i++) {
				bins[i] = (bins[i] / state.N) / binW;
				if (bins[i] > yScale) yScale = bins[i] * 1.08;
			}

			D2.line(g, padL, padT, padL, padT + gh, { color: C.lineStrong, width: 1 });
			D2.line(g, padL, padT + gh, padL + gw, padT + gh, { color: C.lineStrong, width: 1 });

			bw = gw / N_BINS;
			for (i = 0; i < N_BINS; i++) {
				bh = Math.min(gh - 1, (bins[i] / yScale) * (gh - 3));
				g.fillStyle = 'rgba(120, 140, 165, 0.34)';
				g.fillRect(padL + i * bw + 1, padT + gh - bh, Math.max(1, bw - 2), bh);
			}

			/* 理論 3D 馬克士威曲線 */
			g.save();
			g.strokeStyle = C.ink;
			g.lineWidth = 1.5;
			g.setLineDash(NO_DASH);
			g.beginPath();
			var steps = 72;
			for (i = 0; i <= steps; i++) {
				vVal = (i / steps) * V_MAX_HIST;
				pdf = pref * vVal * vVal * Math.exp(-a * vVal * vVal);
				var sx = padL + (i / steps) * gw;
				var sy = padT + gh - Math.min(gh - 1, (pdf / yScale) * (gh - 3));
				if (i === 0) g.moveTo(sx, sy);
				else g.lineTo(sx, sy);
			}
			g.stroke();
			g.restore();

			/* c_rms 垂直虛線 */
			if (cRms <= V_MAX_HIST) {
				var cx = padL + (cRms / V_MAX_HIST) * gw;
				D2.dashed(g, cx, padT, cx, padT + gh, { color: C.accent, width: 1.3, dash: [4, 3] });
				D2.label(g, 'c_rms ' + Math.round(cRms) + ' m/s', clamp(cx, padL + 42, padL + gw - 42), padT + 7, {
					size: 9.5, mono: true, color: C.accent, align: 'center', bg: C.paper0
				});
			}

			/* x 軸刻度 */
			for (vVal = 0; vVal <= 2800; vVal += 700) {
				var tx = padL + (vVal / V_MAX_HIST) * gw;
				D2.line(g, tx, padT + gh, tx, padT + gh + 3, { color: C.lineStrong, width: 1 });
				D2.label(g, String(vVal), tx, padT + gh + 12, {
					size: 9, mono: true, color: C.inkFaint, align: 'center'
				});
			}
			D2.label(g, 'm/s', padL - 6, padT + gh + 12, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
			D2.label(g, 'f(v)', padL - 6, padT + gh * 0.5, {
				size: 9, mono: true, color: C.inkFaint, align: 'right'
			});
		}

		/* ------------------------------------------------------------ 讀數 */

		function syncUI(forceTex) {
			var gas = currentGas();
			var cRms = cRmsTheory(state.T, gas.M);
			var pTh = pressureTheory(state.N, state.T, state.L);
			var ek = meanEkTheory(state.T);
			var V = state.L * state.L * state.L;
			var mOne = gas.M / N_A; /* 單個真實分子質量 */
			var nReal = state.N * MOLES_PER_SIM;

			fT.out.textContent = Math.round(state.T) + ' K';
			fN.out.textContent = state.N + ' 球';
			fL.out.textContent = num(state.L, 1) + ' m';

			outCrms.textContent = num(cRms, 0) + ' m/s';
			outPsim.textContent = num(simP / 1000, 2) + ' kPa';
			outPth.textContent = num(pTh / 1000, 2) + ' kPa';
			outEk.textContent = num(ek * 1e21, 2) + '×10⁻²¹ J';

			if (forceTex || wallElapsed - lastTexAt >= 0.14) {
				lastTexAt = wallElapsed;
				var mEff = MOLES_PER_SIM * gas.M;
				var lhs = (pTh * V) / 1000;
				var rhs = ((state.N * mEff * cRms * cRms) / 3) / 1000;
				liveTex(
					tex1,
					'pV = \\tfrac{1}{3}Nm\\overline{c^2} \\Rightarrow ' + num(lhs, 2) + ' = ' + num(rhs, 2) + '\\ \\mathrm{kPa\\cdot m^3}',
					false
				);
				sub1.textContent = gas.name + ' · n = ' + num(nReal, 2) + ' mol · V = ' + num(V, 2) + ' m³ · m單 = ' + num(mOne * 1e26, 2) + '×10⁻²⁶ kg';
				liveTex(
					tex2,
					'c_{\\text{rms}} = \\sqrt{\\tfrac{3RT}{M}} = \\sqrt{\\tfrac{3(8.31)(' + Math.round(state.T) + ')}{' + num(gas.M, 3) + '}} = ' + num(cRms, 0) + '\\ \\mathrm{m\\,s^{-1}}',
					false
				);
				liveTex(
					tex3,
					'\\overline{E_k} = \\tfrac{3RT}{2N_A} = ' + num(ek * 1e21, 2) + '\\times 10^{-21}\\ \\mathrm{J}',
					false
				);
			}
		}

		/* ------------------------------------------------------------ 事件 */

		function onTemp() {
			var nextT = clamp(parseFloat(fT.input.value), 100, 900);
			var ratio = Math.sqrt(nextT / state.T);
			state.T = nextT;
			for (var i = 0; i < MAX_N; i++) {
				vx[i] *= ratio;
				vy[i] *= ratio;
				vz[i] *= ratio;
			}
			resetAndWarmup();
			syncVisuals(0);
			syncUI(true);
			drawMaxwell();
			if (stage) stage.render();
		}
		function onCount() {
			state.N = Math.round(clamp(parseFloat(fN.input.value), 20, 120));
			sampleVelocities();
			resetAndWarmup();
			syncVisuals(0);
			syncUI(true);
			drawMaxwell();
			if (stage) stage.render();
		}
		function onLength() {
			var oldL = state.L;
			state.L = clamp(parseFloat(fL.input.value), 0.5, 2.0);
			var s = state.L / oldL;
			for (var i = 0; i < MAX_N; i++) {
				px[i] *= s;
				py[i] *= s;
				pz[i] *= s;
			}
			rebuildLabel();
			resetAndWarmup();
			syncVisuals(0);
			syncUI(true);
			if (stage) stage.render();
		}
		function setGas(key) {
			if (key === state.gas) return;
			state.gas = key;
			['He', 'N2', 'CO2'].forEach(function (k) {
				var on = k === key;
				gasBtns[k].classList.toggle('is-on', on);
				gasBtns[k].setAttribute('aria-pressed', on ? 'true' : 'false');
			});
			sampleVelocities();
			resetAndWarmup();
			syncVisuals(0);
			syncUI(true);
			drawMaxwell();
			if (stage) stage.render();
		}

		function onGasHe() { setGas('He'); }
		function onGasN2() { setGas('N2'); }
		function onGasCO2() { setGas('CO2'); }
		fT.input.addEventListener('input', onTemp);
		fN.input.addEventListener('input', onCount);
		fL.input.addEventListener('input', onLength);
		gasBtns.He.addEventListener('click', onGasHe);
		gasBtns.N2.addEventListener('click', onGasN2);
		gasBtns.CO2.addEventListener('click', onGasCO2);

		var offResize = ctx.onResize(function () {
			drawMaxwell();
			if (stage) stage.render();
		});

		/* 自檢：驗算 He/N₂/CO₂ 在 300 K 的 c_rms 與 pV = (1/3)Nm<c²> 嚴格一致 */
		(function selfCheck() {
			var worst = 0;
			var keys = ['He', 'N2', 'CO2'];
			var Ntest = 60, Vtest = 1.0, Ttest = 300;
			for (var i = 0; i < keys.length; i++) {
				var M = GASES[keys[i]].M;
				var c2 = (3 * R * Ttest) / M;
				var mEff = MOLES_PER_SIM * M;
				var pFromKT = (Ntest * mEff * c2) / (3 * Vtest);
				var pFromIG = (Ntest * MOLES_PER_SIM * R * Ttest) / Vtest;
				var relErr = Math.abs(pFromKT - pFromIG) / pFromIG;
				if (relErr > worst) worst = relErr;
				var cErr = Math.abs(cRmsTheory(Ttest, M) - Math.sqrt(c2)) / Math.sqrt(c2);
				if (cErr > worst) worst = cErr;
			}
			mount.setAttribute('data-kt-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		initParticles();
		buildScene();
		rebuildLabel();
		syncVisuals(0);
		syncUI(true);
		drawMaxwell();

		if (stage) {
			if (ctx.reduced) {
				stage.render();
			} else {
				stage.animate(function (dt) {
					wallElapsed += dt;
					stepPhysics(dt * TIME_SCALE, true);
					syncVisuals(dt);
					syncUI(false);
					if (wallElapsed - lastHistAt >= 0.15) {
						lastHistAt = wallElapsed;
						drawMaxwell();
					}
				});
			}
		}

		return {
			destroy: function () {
				fT.input.removeEventListener('input', onTemp);
				fN.input.removeEventListener('input', onCount);
				fL.input.removeEventListener('input', onLength);
				gasBtns.He.removeEventListener('click', onGasHe);
				gasBtns.N2.removeEventListener('click', onGasN2);
				gasBtns.CO2.removeEventListener('click', onGasCO2);
				offResize();
			}
		};
	});
})();
