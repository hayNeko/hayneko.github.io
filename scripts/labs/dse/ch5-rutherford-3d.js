/**
 * ch5-rutherford-3d.js — 03 盧瑟福 α 散射（3D）
 *
 * 3D 場景直接交給 DSEThree.createStage(canvas, ctx, ...)，不經 ctx.setupCanvas；
 * 下方另開 2D <canvas> (經 ctx.setupCanvas) 繪製 0–180° 散射角直方圖。
 * 軌跡以 Velocity Verlet 數值積分無因次庫侖斥力：
 *   a = (0.5 * d_min / r³) r⃗   (v₀ = 1，正對撞擊最近距離嚴格等於 d_min)
 * 可切換「核模型」與「湯姆森葡萄乾布丁模型」對比大角度反彈 tail。
 */
(function () {
	'use strict';

	window.DSELab.define('rutherford-3d', function (mount, ctx) {
		var T3 = window.DSEThree;
		var D = window.DSEDraw;
		var C = ctx.colors;
		var clamp = ctx.clamp;

		/* 物理常數 (SI) */
		var E_CHARGE = 1.602176634e-19;
		var EPS0 = 8.8541878128e-12;
		var KE = 1 / (4 * Math.PI * EPS0);
		var UNIT_FM = 50;               /* 1 場景單位 = 50 fm */
		var R_PLUM_VISUAL = 2.4;        /* 布丁球視覺半徑 */
		var R_PLUM_EFF = 12.0;          /* 布丁模型力學等效均勻球半徑 (使全部小角度) */
		var WORLD_X = 7.2;              /* 左右邊界 */
		var MAX_PTS = 180;              /* 每條軌跡最大採樣點 */
		var MAX_SHOWN = 48;             /* 場景同時顯示軌跡數 */
		var BINS = 18;                  /* 0–180° 每 10° 一格 */

		var ELEMENTS = {
			29: { sym: 'Cu', name: '銅 Cu' },
			47: { sym: 'Ag', name: '銀 Ag' },
			79: { sym: 'Au', name: '金 Au' },
			92: { sym: 'U',  name: '鈾 U' }
		};

		var state = {
			model: 'nuclear',           /* 'nuclear' | 'thomson' */
			energyMeV: 5.0,             /* 2–10 MeV */
			z: 79,                      /* 29 / 47 / 79 / 92 */
			beamWidth: 1.5              /* 場景單位 (× 50 fm) */
		};

		var stats = {
			total: 0,
			back: 0,
			angleSum: 0,
			bins: new Int32Array(BINS)
		};

		/* 暫存軌跡緩衝 (計算時重用，零每幀配置) */
		var tmpX = new Float32Array(MAX_PTS);
		var tmpY = new Float32Array(MAX_PTS);
		var tmpZ = new Float32Array(MAX_PTS);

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

		/* 正對撞擊最近距離 (fm) */
		function dMinFm(Z, eMeV) {
			var dMeters = (2 * Z * KE * E_CHARGE) / (eMeV * 1e6);
			return dMeters * 1e15;
		}

		/* Velocity Verlet 積分單條 α 軌跡; 回傳 { n, angleDeg, energyDrift } */
		function integrate(bY, bZ, model, dUnit, outX, outY, outZ) {
			var x = -WORLD_X;
			var y = bY;
			var z = bZ;
			var isNuc = model === 'nuclear';
			var r0 = Math.sqrt(x * x + y * y + z * z);
			/* 由無窮遠動能 E_k = 0.5 反推 x = -WORLD_X 處的初速，使總力學能嚴格為 0.5 */
			var vx = isNuc ? Math.sqrt(Math.max(0.05, 1.0 - dUnit / r0)) : 1.0;
			var vy = 0.0;
			var vz = 0.0;
			var eInit = 0.5 * vx * vx + (isNuc ? 0.5 * dUnit / r0 : 0);
			var rPlum3 = R_PLUM_EFF * R_PLUM_EFF * R_PLUM_EFF;

			function accel(px, py, pz) {
				var r2 = px * px + py * py + pz * pz;
				var r = Math.sqrt(r2);
				var c;
				if (isNuc || r >= R_PLUM_EFF) {
					var rSafe = Math.max(0.015, r);
					c = (0.5 * dUnit) / (rSafe * rSafe * rSafe);
				} else {
					c = (0.5 * dUnit) / rPlum3;
				}
				return { ax: c * px, ay: c * py, az: c * pz, r: r };
			}

			var a = accel(x, y, z);
			var ptCount = 0;
			outX[ptCount] = x; outY[ptCount] = y; outZ[ptCount] = z; ptCount++;

			var stepAccum = 0;
			var maxIter = 2400;
			for (var iter = 0; iter < maxIter; iter++) {
				var rNow = a.r;
				var dt = clamp(0.032 * rNow, 0.008, 0.085);
				/* Velocity Verlet */
				var nx = x + vx * dt + 0.5 * a.ax * dt * dt;
				var ny = y + vy * dt + 0.5 * a.ay * dt * dt;
				var nz = z + vz * dt + 0.5 * a.az * dt * dt;
				var na = accel(nx, ny, nz);
				var nvx = vx + 0.5 * (a.ax + na.ax) * dt;
				var nvy = vy + 0.5 * (a.ay + na.ay) * dt;
				var nvz = vz + 0.5 * (a.az + na.az) * dt;

				x = nx; y = ny; z = nz;
				vx = nvx; vy = nvy; vz = nvz;
				a = na;

				stepAccum += dt;
				if (stepAccum >= 0.14 && ptCount < MAX_PTS - 1) {
					stepAccum = 0;
					outX[ptCount] = x; outY[ptCount] = y; outZ[ptCount] = z; ptCount++;
				}
				if (x * x + y * y + z * z > (WORLD_X + 1.0) * (WORLD_X + 1.0) &&
					(x * vx + y * vy + z * vz) > 0) {
					break;
				}
			}
			if (ptCount < MAX_PTS) {
				outX[ptCount] = x; outY[ptCount] = y; outZ[ptCount] = z; ptCount++;
			}

			var vMag = Math.sqrt(vx * vx + vy * vy + vz * vz);
			var cosT = clamp(vx / Math.max(1e-9, vMag), -1, 1);
			var angleDeg = Math.acos(cosT) * (180 / Math.PI);
			var eFinal = 0.5 * vMag * vMag + (isNuc ? 0.5 * dUnit / Math.max(0.015, a.r) : 0);
			return { n: ptCount, angleDeg: angleDeg, eFinal: eFinal, eInit: eInit };
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stageBox = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var glCanvas = mk('canvas');
		glCanvas.setAttribute('aria-label', '盧瑟福 α 散射 3D 模擬，可拖動旋轉視角');
		wrap.appendChild(glCanvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動可旋轉 3D 視角'));
		stageBox.appendChild(wrap);

		/* 下方獨立 2D 散射角直方圖 */
		var histWrap = mk('div', 'ra-rf-histwrap');
		var histHead = mk('div', 'ra-rf-histhead');
		histHead.appendChild(mk('span', '', '散射角分佈直方圖（0°–180°，每格 10°）'));
		var histLegend = mk('span', '', '紅 = >90° 大角度反彈');
		histHead.appendChild(histLegend);
		var histCanvas = mk('canvas', 'dl-canvas ra-rf-hist');
		histCanvas.setAttribute('role', 'img');
		histCanvas.setAttribute('aria-label', 'α 粒子散射角分佈直方圖');
		histWrap.appendChild(histHead);
		histWrap.appendChild(histCanvas);
		stageBox.appendChild(histWrap);

		var panel = mk('div', 'dl-lab__panel');
		grid.appendChild(stageBox);
		grid.appendChild(panel);
		mount.appendChild(grid);

		var histView = ctx.setupCanvas(histCanvas, { aspect: '16 / 6' });

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		var gModel = fieldGroup('原子模型');
		var mSeg = mk('div', 'dl-seg ra-seg-compact');
		var btnNuc = mk('button', 'dl-btn is-on', '核模型（盧瑟福）');
		var btnThom = mk('button', 'dl-btn', '布丁模型（湯姆森）');
		btnNuc.type = 'button';
		btnThom.type = 'button';
		btnNuc.setAttribute('aria-pressed', 'true');
		btnThom.setAttribute('aria-pressed', 'false');
		mSeg.appendChild(btnNuc);
		mSeg.appendChild(btnThom);
		gModel.appendChild(mSeg);

		var gParam = fieldGroup('射束與靶核');
		var eRow = mk('div', 'dl-field');
		var eLab = mk('label', 'dl-field__label', 'α 能量 E_k');
		eLab.setAttribute('for', 'rf-ek');
		var eInp = mk('input', 'dl-range');
		eInp.type = 'range';
		eInp.id = 'rf-ek';
		eInp.min = '2';
		eInp.max = '10';
		eInp.step = '0.5';
		eInp.value = String(state.energyMeV);
		var eOut = mk('output', 'dl-field__val', num(state.energyMeV, 1) + ' MeV');
		eOut.setAttribute('for', 'rf-ek');
		eRow.appendChild(eLab);
		eRow.appendChild(eInp);
		eRow.appendChild(eOut);
		gParam.appendChild(eRow);

		var bRow = mk('div', 'dl-field');
		var bLab = mk('label', 'dl-field__label', '束寬 b_max');
		bLab.setAttribute('for', 'rf-bw');
		var bInp = mk('input', 'dl-range');
		bInp.type = 'range';
		bInp.id = 'rf-bw';
		bInp.min = '0.6';
		bInp.max = '3.0';
		bInp.step = '0.1';
		bInp.value = String(state.beamWidth);
		var bOut = mk('output', 'dl-field__val', Math.round(state.beamWidth * UNIT_FM) + ' fm');
		bOut.setAttribute('for', 'rf-bw');
		bRow.appendChild(bLab);
		bRow.appendChild(bInp);
		bRow.appendChild(bOut);
		gParam.appendChild(bRow);

		var zSeg = mk('div', 'dl-seg ra-seg-compact');
		var zList = [29, 47, 79, 92];
		var zBtns = {};
		for (var zi = 0; zi < zList.length; zi++) {
			(function (zVal) {
				var b = mk('button', 'dl-btn' + (zVal === state.z ? ' is-on' : ''), ELEMENTS[zVal].sym + ' (' + zVal + ')');
				b.type = 'button';
				b.setAttribute('aria-pressed', zVal === state.z ? 'true' : 'false');
				b.addEventListener('click', function () {
					state.z = zVal;
					for (var k in zBtns) {
						if (!Object.prototype.hasOwnProperty.call(zBtns, k)) continue;
						var on = Number(k) === zVal;
						zBtns[k].classList.toggle('is-on', on);
						zBtns[k].setAttribute('aria-pressed', on ? 'true' : 'false');
					}
					resetAndFireBurst();
				});
				zBtns[zVal] = b;
				zSeg.appendChild(b);
			})(zList[zi]);
		}
		gParam.appendChild(zSeg);

		var actRow = mk('div', 'ra-btn-row');
		var fireBtn = mk('button', 'dl-btn ra-btn-accent', '發射一束 (+24)');
		var resetBtn = mk('button', 'dl-btn', '重設');
		fireBtn.type = 'button';
		resetBtn.type = 'button';
		actRow.appendChild(fireBtn);
		actRow.appendChild(resetBtn);
		gParam.appendChild(actRow);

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
		var outDmin = readout('d_min', true);
		var outBack = readout('>90° 占比', true);
		var outTotal = readout('總粒子數', false);
		var outAvg = readout('平均偏轉角', true);

		/* 即時公式 */
		var gLive = fieldGroup('即時公式（延伸）');
		var liveWrap = mk('div', 'dl-live');
		var r1 = mk('div', 'dl-live__row');
		var tex1 = mk('span', 'dl-live__tex');
		var sub1 = mk('p', 'dl-live__sub', '');
		r1.appendChild(tex1);
		r1.appendChild(sub1);
		liveWrap.appendChild(r1);
		gLive.appendChild(liveWrap);

		var note = mk('p', 'dl-note', '示意比例：為清楚顯示軌跡，射束瞄準單一靶核附近（故大角度占比遠高於真實金箔的約 1/8000）；布丁模型以等效彌散正電球計算。1 單位 = 50 fm。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停粒子飛行。';
		panel.appendChild(note);

		/* ------------------------------------------------------------ 3D 舞台 */

		var stage = T3.createStage(glCanvas, ctx, {
			background: '#0b1220',
			camera: { yaw: 0.25, pitch: 0.34, dist: 15.2, target: [0, 0, 0] }
		});
		var THREE = window.THREE;
		var trajGroup = null;
		var nucGroup = null;
		var thomGroup = null;
		var activeTrajs = [];

		function buildScene() {
			if (!stage || !THREE) return;
			stage.add(new THREE.AmbientLight(0xdbe6f2, 0.72));
			var key = new THREE.DirectionalLight(0xffffff, 1.0);
			key.position.set(8, 12, 10);
			stage.add(key);

			/* 金箔半透明薄面 (x = 0) */
			var foilMat = new THREE.MeshStandardMaterial({
				color: 0xd4a44a, roughness: 0.4, metalness: 0.5,
				transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false
			});
			var foil = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2), foilMat);
			foil.rotation.y = Math.PI / 2;
			stage.add(foil);

			/* 探測角環 (XY 平面參考) */
			var detRing = T3.ring(6.35, 6.45, '#55657d', { opacity: 0.38, segments: 96 });
			stage.add(detRing);
			var detRingXZ = T3.ring(6.35, 6.45, '#55657d', { axis: 'y', opacity: 0.22, segments: 96 });
			stage.add(detRingXZ);

			/* 角度標籤 */
			var l0 = T3.label('0°', '#b8c7dc', { size: 0.55, bg: 'rgba(11,18,32,0.55)' });
			l0.position.set(7.1, 0.5, 0);
			stage.add(l0);
			var l90 = T3.label('90°', '#f59e0b', { size: 0.5, bg: 'rgba(11,18,32,0.55)' });
			l90.position.set(0, 6.9, 0);
			stage.add(l90);
			var l180 = T3.label('180°', '#fb7185', { size: 0.55, bg: 'rgba(11,18,32,0.55)' });
			l180.position.set(-7.1, 0.5, 0);
			stage.add(l180);

			/* 核模型：中心緻密原子核 */
			nucGroup = new THREE.Group();
			var core = T3.sphere(0.32, '#ef4444', { emissive: '#b91c1c', emissiveIntensity: 0.55, roughness: 0.35 });
			nucGroup.add(core);
			/* 裝飾性核子簇 */
			var offsets = [[0.14, 0.12, 0.1], [-0.14, -0.1, 0.12], [0.12, -0.13, -0.1], [-0.12, 0.13, -0.12], [0, 0.17, -0.05]];
			for (var oi = 0; oi < offsets.length; oi++) {
				var nucleon = T3.sphere(0.14, oi % 2 === 0 ? '#f87171' : '#94a3b8', { roughness: 0.4, segments: 12 });
				nucleon.position.set(offsets[oi][0], offsets[oi][1], offsets[oi][2]);
				nucGroup.add(nucleon);
			}
			stage.add(nucGroup);

			/* 湯姆森布丁模型：彌散正電球 + 嵌入電子 */
			thomGroup = new THREE.Group();
			var pudding = T3.sphere(R_PLUM_VISUAL, '#f59e0b', {
				opacity: 0.24, roughness: 0.7, metalness: 0, segments: 28
			});
			pudding.material.depthWrite = false;
			thomGroup.add(pudding);
			for (var ei = 0; ei < 14; ei++) {
				var phi = Math.acos(1 - 2 * ((ei + 0.5) / 14));
				var th = ei * 2.39996;
				var rr = R_PLUM_VISUAL * (0.45 + (ei % 3) * 0.2);
				var elDot = T3.sphere(0.11, '#38bdf8', { emissive: '#0284c7', emissiveIntensity: 0.7, segments: 10 });
				elDot.position.set(rr * Math.sin(phi) * Math.cos(th), rr * Math.cos(phi), rr * Math.sin(phi) * Math.sin(th));
				thomGroup.add(elDot);
			}
			thomGroup.visible = false;
			stage.add(thomGroup);

			trajGroup = new THREE.Group();
			stage.add(trajGroup);
			stage.orbit({ minDist: 7, maxDist: 32, minPitch: -1.1, maxPitch: 1.25 });
		}

		function clearTrajectories() {
			if (!trajGroup) return;
			while (trajGroup.children.length) {
				var obj = trajGroup.children[0];
				if (obj.geometry && obj.geometry.dispose) obj.geometry.dispose();
				if (obj.material && obj.material.dispose) obj.material.dispose();
				trajGroup.remove(obj);
			}
			activeTrajs.length = 0;
		}

		function colorForAngle(deg) {
			if (deg > 90) return 0xf43f5e;
			if (deg >= 20) return 0xf59e0b;
			return 0x7dd3fc;
		}

		function addTrajectory(bY, bZ, dUnit) {
			var res = integrate(bY, bZ, state.model, dUnit, tmpX, tmpY, tmpZ);
			stats.total += 1;
			stats.angleSum += res.angleDeg;
			if (res.angleDeg > 90) stats.back += 1;
			var binIdx = Math.min(BINS - 1, Math.max(0, Math.floor(res.angleDeg / 10)));
			stats.bins[binIdx] += 1;

			if (!trajGroup || !THREE) return;

			/* 控制場景中同時保留的軌跡數 */
			if (activeTrajs.length >= MAX_SHOWN) {
				var old = activeTrajs.shift();
				trajGroup.remove(old.line);
				trajGroup.remove(old.dot);
				if (old.line.geometry) old.line.geometry.dispose();
				if (old.line.material) old.line.material.dispose();
				if (old.dot.geometry) old.dot.geometry.dispose();
				if (old.dot.material) old.dot.material.dispose();
			}

			var pos = new Float32Array(res.n * 3);
			for (var i = 0; i < res.n; i++) {
				pos[i * 3] = tmpX[i];
				pos[i * 3 + 1] = tmpY[i];
				pos[i * 3 + 2] = tmpZ[i];
			}
			var geo = new THREE.BufferGeometry();
			geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
			var col = colorForAngle(res.angleDeg);
			var mat = new THREE.LineBasicMaterial({
				color: col,
				transparent: true,
				opacity: res.angleDeg > 90 ? 0.96 : res.angleDeg >= 20 ? 0.8 : 0.45
			});
			var line = new THREE.Line(geo, mat);
			if (res.angleDeg > 90) line.renderOrder = 10;
			trajGroup.add(line);

			var dot = new THREE.Mesh(
				new THREE.SphereGeometry(res.angleDeg > 90 ? 0.14 : 0.09, 10, 8),
				new THREE.MeshBasicMaterial({ color: col })
			);
			dot.position.set(pos[0], pos[1], pos[2]);
			trajGroup.add(dot);

			activeTrajs.push({
				line: line,
				dot: dot,
				pos: pos,
				n: res.n,
				u: ctx.reduced ? 0.5 : Math.random() * 0.2,
				speed: 0.45 + Math.random() * 0.18
			});
		}

		function fireBurst(count, includeHeadOn) {
			var dUnit = dMinFm(state.z, state.energyMeV) / UNIT_FM;
			var bw = state.beamWidth;
			for (var i = 0; i < count; i++) {
				var bY, bZ;
				if (includeHeadOn && i === 0) {
					bY = 0.08; bZ = 0.0;
				} else if (includeHeadOn && i === 1) {
					bY = -0.22; bZ = 0.05;
				} else if (includeHeadOn && i === 2) {
					bY = 0.42; bZ = -0.1;
				} else {
					/* 均勻圓截面採樣 */
					var r = bw * Math.sqrt(Math.random());
					var ang = Math.random() * Math.PI * 2;
					bY = r * Math.sin(ang);
					bZ = r * Math.cos(ang);
				}
				addTrajectory(bY, bZ, dUnit);
			}
			updateUI();
			drawHist();
			if (stage) stage.render();
		}

		function resetAndFireBurst() {
			stats.total = 0;
			stats.back = 0;
			stats.angleSum = 0;
			for (var i = 0; i < BINS; i++) stats.bins[i] = 0;
			clearTrajectories();
			if (nucGroup) nucGroup.visible = state.model === 'nuclear';
			if (thomGroup) thomGroup.visible = state.model === 'thomson';
			fireBurst(24, true);
		}

		/* ------------------------------------------------------------- 直方圖 */

		function drawHist() {
			if (!histView) return;
			var W = histView.w;
			var H = histView.h;
			if (W < 60 || H < 40) return;
			var g = histView.ctx2d;
			g.clearRect(0, 0, W, H);

			var padL = 32;
			var padR = 12;
			var padT = 16;
			var padB = 22;
			var pw = Math.max(40, W - padL - padR);
			var ph = Math.max(20, H - padT - padB);
			var maxVal = 1;
			for (var i = 0; i < BINS; i++) {
				if (stats.bins[i] > maxVal) maxVal = stats.bins[i];
			}

			D.line(g, padL, padT + ph, padL + pw, padT + ph, { color: C.lineStrong, width: 1 });
			D.line(g, padL, padT, padL, padT + ph, { color: C.lineStrong, width: 1 });

			/* 90° 分界線 */
			var x90 = padL + pw * 0.5;
			D.dashed(g, x90, padT, x90, padT + ph, { color: C.accent, dash: [3, 3] });

			var bw = pw / BINS;
			for (var b = 0; b < BINS; b++) {
				var count = stats.bins[b];
				if (count > 0) {
					var bh = Math.max(3, (count / maxVal) * ph);
					var bx = padL + b * bw + 1.5;
					var by = padT + ph - bh;
					g.fillStyle = b >= 9 ? C.accent : C.inkDim;
					g.fillRect(bx, by, Math.max(2, bw - 3), bh);
					if (bw > 18) {
						D.label(g, String(count), bx + (bw - 3) * 0.5, by - 6, {
							size: 9, mono: true, color: b >= 9 ? C.accent : C.inkFaint, align: 'center'
						});
					}
				}
			}

			/* X 軸刻度 */
			var ticks = [0, 30, 60, 90, 120, 150, 180];
			for (var ti = 0; ti < ticks.length; ti++) {
				var tx = padL + (ticks[ti] / 180) * pw;
				D.label(g, ticks[ti] + '°', tx, padT + ph + 11, {
					size: 9.5, mono: true, color: ticks[ti] === 90 ? C.accent : C.inkFaint, align: 'center'
				});
			}
			D.label(g, String(maxVal), padL - 5, padT + 4, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'right'
			});
			D.label(g, '0', padL - 5, padT + ph, {
				size: 9.5, mono: true, color: C.inkFaint, align: 'right'
			});
		}

		/* ------------------------------------------------------------ UI */

		function updateUI() {
			var d = dMinFm(state.z, state.energyMeV);
			var backPct = stats.total > 0 ? (stats.back / stats.total) * 100 : 0;
			var avg = stats.total > 0 ? stats.angleSum / stats.total : 0;

			eOut.textContent = num(state.energyMeV, 1) + ' MeV';
			bOut.textContent = Math.round(state.beamWidth * UNIT_FM) + ' fm';
			outDmin.textContent = num(d, 1) + ' fm';
			outBack.textContent = num(backPct, 1) + '%';
			outTotal.textContent = String(stats.total);
			outAvg.textContent = num(avg, 1) + '°';

			liveTex(tex1, 'd = \\frac{2Ze^2}{4\\pi\\varepsilon_0 E_k} = \\frac{2(' + state.z + ')e^2}{4\\pi\\varepsilon_0 (' + num(state.energyMeV, 1) + '\\ \\text{MeV})} = ' + num(d, 1) + '\\ \\text{fm}');
			sub1.textContent = ELEMENTS[state.z].name + ' · ' + (state.model === 'nuclear' ? '庫侖斥力產生大角度尾端' : '布丁模型正電荷彌散，偏轉皆極小');
		}

		/* ------------------------------------------------------------ 事件 */

		function onNuc() {
			state.model = 'nuclear';
			btnNuc.classList.add('is-on');
			btnThom.classList.remove('is-on');
			btnNuc.setAttribute('aria-pressed', 'true');
			btnThom.setAttribute('aria-pressed', 'false');
			resetAndFireBurst();
		}
		function onThom() {
			state.model = 'thomson';
			btnThom.classList.add('is-on');
			btnNuc.classList.remove('is-on');
			btnThom.setAttribute('aria-pressed', 'true');
			btnNuc.setAttribute('aria-pressed', 'false');
			resetAndFireBurst();
		}
		function onEnergy() {
			state.energyMeV = parseFloat(eInp.value) || 5.0;
			resetAndFireBurst();
		}
		function onBeam() {
			state.beamWidth = parseFloat(bInp.value) || 1.5;
			resetAndFireBurst();
		}
		function onFire() { fireBurst(24, false); }
		function onReset() { resetAndFireBurst(); }

		btnNuc.addEventListener('click', onNuc);
		btnThom.addEventListener('click', onThom);
		eInp.addEventListener('input', onEnergy);
		bInp.addEventListener('input', onBeam);
		fireBtn.addEventListener('click', onFire);
		resetBtn.addEventListener('click', onReset);

		var offResize = ctx.onResize(function () {
			drawHist();
		});

		/* ------------------------------------------------------------ 自檢 */

		(function selfCheck() {
			var dAu5 = dMinFm(79, 5.0);
			var ok = Math.abs(dAu5 - 45.5) < 0.15;
			var dUnit = dAu5 / UNIT_FM;
			var headOn = integrate(0.002, 0, 'nuclear', dUnit, tmpX, tmpY, tmpZ);
			if (!(headOn.angleDeg > 170 && Math.abs(headOn.eFinal - headOn.eInit) < 0.005)) ok = false;
			var plum = integrate(0.5, 0, 'thomson', dUnit, tmpX, tmpY, tmpZ);
			if (!(plum.angleDeg < 15)) ok = false;
			mount.setAttribute('data-rf-check', ok ? 'ok' : 'drift d=' + dAu5.toFixed(2));
		})();

		buildScene();
		resetAndFireBurst();

		if (stage && !ctx.reduced) {
			stage.animate(function (dt) {
				for (var i = 0; i < activeTrajs.length; i++) {
					var tr = activeTrajs[i];
					tr.u = (tr.u + dt * tr.speed) % 1;
					var idx = Math.min(tr.n - 1, Math.floor(tr.u * (tr.n - 1)));
					tr.dot.position.set(tr.pos[idx * 3], tr.pos[idx * 3 + 1], tr.pos[idx * 3 + 2]);
				}
			});
		} else if (stage) {
			stage.render();
		}

		return {
			destroy: function () {
				btnNuc.removeEventListener('click', onNuc);
				btnThom.removeEventListener('click', onThom);
				eInp.removeEventListener('input', onEnergy);
				bInp.removeEventListener('input', onBeam);
				fireBtn.removeEventListener('click', onFire);
				resetBtn.removeEventListener('click', onReset);
				offResize();
			}
		};
	});
})();
