/**
 * ch4-magnetic-field-3d.js — 07 載流導體的磁場（3D · IV.c）
 *
 * 三個模式共用同一個 WebGL 舞台：
 *   1. wire（長直導線）：右手握拳法則方向、三層同心環狀磁感線 + 切線 arrow3 箭頭場、探針讀 B = μ₀I/(2πr)
 *   2. loop（圓線圈）：單圈載流線圈 + 偶極形磁場線 + 軸上探針讀 B = μ₀IR²/(2(R²+x²)^(3/2))
 *   3. solenoid（長螺線管）：螺旋線圈 + 內部均勻平行 arrow3 + N/S 端 + 探針讀 B = μ₀NI/l
 *
 * 注意：3D <canvas> 不經 ctx.setupCanvas，直接交給 DSEThree.createStage。
 */
(function () {
	'use strict';

	var MU0 = 4 * Math.PI * 1e-7;
	var TAU = Math.PI * 2;
	var LOOP_R_M = 0.05;     /* 圓線圈物理半徑 0.05 m */
	var SOL_LEN_M = 0.20;    /* 螺線管物理長度 0.20 m */

	var COL_BG = '#0d1522';
	var COL_COPPER = '#d67b45';
	var COL_FIELD = '#4da3e8';
	var COL_FIELD_DIM = '#2c6da6';
	var COL_CURR = '#f2b84b';
	var COL_NORTH = '#d44d42';
	var COL_SOUTH = '#3c73b8';
	var COL_PROBE = '#ff5a76';

	window.DSELab.define('magnetic-field-3d', function (mount, ctx) {
		var D = window.DSEThree;
		var clamp = ctx.clamp;
		var THREE = null;

		var state = {
			mode: 'wire',
			I: 5.0,
			dir: 1,       /* +1 或 -1 */
			N: 200,       /* 螺線管匝數 50–500 */
			r: 0.02       /* 探針位置 0.01–0.15 m */
		};

		var animPhase = 0;
		var beads = [];      /* 電流載流小珠引用 (重設模式時清空) */
		var beadCurve = null;

		function mk(tag, cls, text) {
			var n = document.createElement(tag);
			if (cls) n.className = cls;
			if (text != null) n.textContent = text;
			return n;
		}
		function num(v, d) {
			return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '—';
		}

		function calcB(mode, I, r, N) {
			if (mode === 'wire') {
				return (MU0 * I) / (2 * Math.PI * r);
			}
			if (mode === 'loop') {
				var rr = LOOP_R_M;
				return (MU0 * I * rr * rr) / (2 * Math.pow(rr * rr + r * r, 1.5));
			}
			return (MU0 * N * I) / SOL_LEN_M;
		}

		function fmtB(B) {
			if (B >= 1e-3) return num(B * 1e3, 3) + ' mT';
			return num(B * 1e6, 1) + ' μT';
		}

		/* ---------------------------------------------------------------- DOM */

		var grid = mk('div', 'dl-lab__grid');
		var stageBox = mk('div', 'dl-lab__stage');
		var wrap = mk('div', 'dl-lab__canvaswrap');
		var canvas = mk('canvas');
		canvas.setAttribute('aria-label', '載流導體磁場 3D 模擬：拖動旋轉視角，可切換直導線、圓線圈與螺線管');
		wrap.appendChild(canvas);
		wrap.appendChild(mk('p', 'dl-hint', '拖動旋轉視角 · 藍線＝磁場 B · 黃箭頭＝電流 I · 紅球＝探針'));
		stageBox.appendChild(wrap);

		var panel = mk('div', 'dl-lab__panel');

		function fieldGroup(labelText) {
			var g = mk('div', 'dl-panel__group');
			g.appendChild(mk('span', 'dl-panel__label', labelText));
			panel.appendChild(g);
			return g;
		}

		var gMode = fieldGroup('導體幾何');
		var segMode = mk('div', 'dl-seg');
		var btnWire = mk('button', 'dl-btn is-on', '直導線');
		var btnLoop = mk('button', 'dl-btn', '圓線圈');
		var btnSol = mk('button', 'dl-btn', '螺線管');
		btnWire.type = 'button'; btnLoop.type = 'button'; btnSol.type = 'button';
		btnWire.setAttribute('aria-pressed', 'true');
		btnLoop.setAttribute('aria-pressed', 'false');
		btnSol.setAttribute('aria-pressed', 'false');
		segMode.appendChild(btnWire);
		segMode.appendChild(btnLoop);
		segMode.appendChild(btnSol);
		gMode.appendChild(segMode);

		var gCtrl = fieldGroup('電流與探針');
		function sliderField(parent, id, labelText, min, max, step, value) {
			var row = mk('div', 'dl-field ci-field-short');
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
			return { row: row, lab: lab, input: input, out: out };
		}

		var fI = sliderField(gCtrl, 'mf-i', '電流 I', 0.5, 10, 0.5, state.I);
		var fN = sliderField(gCtrl, 'mf-n', '匝數 N', 50, 500, 10, state.N);
		var fR = sliderField(gCtrl, 'mf-r', '探針 r', 0.01, 0.15, 0.005, state.r);

		var segDir = mk('div', 'dl-seg');
		var btnDir = mk('button', 'dl-btn is-on', '方向：向上 (+y)');
		btnDir.type = 'button';
		segDir.appendChild(btnDir);
		gCtrl.appendChild(segDir);

		var readouts = mk('div', 'dl-readouts');
		panel.appendChild(readouts);
		function readout(key, derived, extraCls) {
			var box = mk('span', 'dl-readout' + (extraCls ? ' ' + extraCls : ''));
			var kEl = mk('span', 'dl-readout__k', key);
			var vEl = mk('span', 'dl-readout__v' + (derived ? ' is-derived' : ''), '—');
			box.appendChild(kEl);
			box.appendChild(vEl);
			readouts.appendChild(box);
			return { k: kEl, v: vEl };
		}
		var outB = readout('探針磁場 B', true);
		var outPos = readout('探針位置', false);
		var outDir = readout('磁場方向', true, 'ci-wide');

		var gLive = fieldGroup('即時公式');
		var live = mk('div', 'dl-live');
		var texB = mk('div', 'dl-live__tex');
		var liveSub = mk('p', 'dl-live__sub', '—');
		var r1 = mk('div', 'dl-live__row'); r1.appendChild(texB); live.appendChild(r1);
		live.appendChild(liveSub);
		gLive.appendChild(live);

		var note = mk('p', 'dl-note', '右手握拳法則：拇指指電流方向，四指彎向即磁場方向。3D 尺寸為示意比例；螺線管假設理想長直管（長度 l = 0.20 m 固定），圓線圈半徑 R = 0.05 m。');
		if (ctx.reduced) note.textContent += ' 已依系統設定暫停動態。';
		panel.appendChild(note);

		grid.appendChild(stageBox);
		grid.appendChild(panel);
		mount.appendChild(grid);

		function renderTex(node, src) {
			if (ctx.katex) ctx.katex(node, src, false);
			else if (window.katex) {
				try { window.katex.render(src, node, { throwOnError: false, displayMode: false }); }
				catch (e) { node.textContent = src; }
			} else node.textContent = src;
		}

		/* 自檢: 先寫入屬性, 即使裝置不支援 WebGL 也能驗算物理公式 */
		(function selfCheck() {
			var bWire = calcB('wire', 5, 0.02, 200);
			var bSol = calcB('solenoid', 5, 0.02, 200);
			var worst = Math.max(
				Math.abs(bWire - 50e-6),
				Math.abs(bSol - MU0 * 200 * 5 / SOL_LEN_M)
			);
			mount.setAttribute('data-mf-check', worst < 1e-12 ? 'ok' : 'drift ' + worst.toExponential(2));
		})();

		/* 3D 舞台 (不經過 ctx.setupCanvas) */
		var stage = D.createStage(canvas, ctx, {
			background: COL_BG,
			camera: { yaw: -0.62, pitch: 0.36, dist: 6.2, target: [0, 0, 0] }
		});
		if (!stage) {
			syncUI();
			return { destroy: function () {} };
		}

		THREE = window.THREE;
		stage.add(new THREE.AmbientLight(0xdce8f8, 0.72));
		var keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
		keyLight.position.set(6, 10, 8);
		stage.add(keyLight);
		var fillLight = new THREE.DirectionalLight(0x88b4e6, 0.38);
		fillLight.position.set(-7, -4, -6);
		stage.add(fillLight);

		/* 微弱參考格線 */
		var gridRef = new THREE.GridHelper(6, 12, 0x263850, 0x182538);
		gridRef.position.y = -2.25;
		stage.add(gridRef);

		var root = new THREE.Group();
		stage.add(root);

		/* ------------------------------------------------------------ 場景清理 */

		function clearGroup(g) {
			for (var i = g.children.length - 1; i >= 0; i--) {
				var c = g.children[i];
				if (c.children && c.children.length) clearGroup(c);
				if (c.geometry && c.geometry.dispose) c.geometry.dispose();
				var mats = c.material ? (Array.isArray(c.material) ? c.material : [c.material]) : [];
				for (var j = 0; j < mats.length; j++) {
					var mt = mats[j];
					if (!mt) continue;
					if (mt.isSpriteMaterial && mt.map && mt.map.dispose) mt.map.dispose();
					if (mt.dispose) mt.dispose();
				}
				g.remove(c);
			}
		}

		function makeTag(text, color, size) {
			var sp = D.label(text, color || '#f2f6fb', { size: size || 0.36, bg: 'rgba(13,21,34,0.72)' });
			sp.material.depthTest = false;
			sp.renderOrder = 40;
			return sp;
		}

		function addBeads(count, color, radius) {
			beads.length = 0;
			for (var i = 0; i < count; i++) {
				var b = D.sphere(radius || 0.065, color || '#ffe28a', { emissive: COL_CURR, emissiveIntensity: 0.75, segments: 12 });
				root.add(b);
				beads.push(b);
			}
		}

		/* ------------------------------------------------------------ 建構三模式 */

		function buildWire() {
			var dir = state.dir;
			var Bval = calcB('wire', state.I, state.r, state.N);

			/* 豎直長直導線 */
			var wire = D.cylinder(0.085, 0.085, 4.5, COL_COPPER, { roughness: 0.35, metalness: 0.65, segments: 24 });
			root.add(wire);

			/* 電流方向箭頭 */
			var ay0 = dir > 0 ? -0.55 : 0.55;
			var ay1 = dir > 0 ? 0.55 : -0.55;
			root.add(D.arrow3([0.24, ay0, 0], [0.24, ay1, 0], COL_CURR, { width: 0.042, emissive: '#6e4e0d' }));
			var lI = makeTag('I ' + (dir > 0 ? '↑' : '↓'), '#ffe399', 0.38);
			lI.position.set(0.55, dir > 0 ? 0.72 : -0.72, 0);
			root.add(lI);

			/* 右手握拳提示 */
			var lGrip = makeTag(dir > 0 ? '俯視：逆時針 B' : '俯視：順時針 B', '#9ed1ff', 0.28);
			lGrip.position.set(0, 2.05, 0);
			root.add(lGrip);

			/* 三層 × 三半徑同心磁感線圓環 */
			var radii = [0.68, 1.25, 1.85];
			var ys = [-1.05, 0, 1.05];
			var i, j, k;
			for (j = 0; j < ys.length; j++) {
				for (i = 0; i < radii.length; i++) {
					var rad = radii[i];
					var op = i === 0 ? 0.85 : (i === 1 ? 0.6 : 0.42);
					var tube = new THREE.Mesh(
						new THREE.TorusGeometry(rad, 0.016, 8, 64),
						new THREE.MeshBasicMaterial({ color: COL_FIELD, transparent: true, opacity: op })
					);
					tube.rotation.x = Math.PI / 2;
					tube.position.y = ys[j];
					root.add(tube);

					/* 切線小箭頭場: +Y 電流時, (cos θ, 0, sin θ) 切線 = (sin θ, 0, -cos θ) */
					var nArr = i === 0 ? 3 : 4;
					if (j === 1 || i === 1) {
						var aLen = 0.28 + 0.16 * (state.I / 10) * (1 / (i * 0.55 + 1));
						for (k = 0; k < nArr; k++) {
							var th = (k / nArr) * TAU + (j * 0.5);
							var px = Math.cos(th) * rad;
							var pz = Math.sin(th) * rad;
							var tx = Math.sin(th) * dir;
							var tz = -Math.cos(th) * dir;
							root.add(D.arrow3(
								[px - tx * aLen * 0.5, ys[j], pz - tz * aLen * 0.5],
								[px + tx * aLen * 0.5, ys[j], pz + tz * aLen * 0.5],
								COL_FIELD, { width: 0.028, emissive: '#14406b' }
							));
						}
					}
				}
			}

			/* 探針 (沿 +X 軸, y=0) */
			var probeR = 0.28 + ((state.r - 0.01) / 0.14) * 1.95;
			var guide = new THREE.Mesh(
				new THREE.CylinderGeometry(0.012, 0.012, probeR, 8),
				new THREE.MeshBasicMaterial({ color: COL_PROBE, transparent: true, opacity: 0.7 })
			);
			guide.rotation.z = Math.PI / 2;
			guide.position.set(probeR / 2, 0, 0);
			root.add(guide);

			var probe = D.sphere(0.11, COL_PROBE, { emissive: '#781428', emissiveIntensity: 0.65 });
			probe.position.set(probeR, 0, 0);
			root.add(probe);

			/* 探針處 B 向量 (沿 ±Z) */
			var bLen = clamp(0.32 + Math.log10(Math.max(Bval * 1e6, 1)) * 0.28, 0.35, 1.15);
			root.add(D.arrow3([probeR, 0, 0], [probeR, 0, -dir * bLen], '#7ec9ff', { width: 0.04, emissive: '#175085' }));

			var lP = makeTag('探針 ' + fmtB(Bval), '#ffc7d1', 0.31);
			lP.position.set(probeR + 0.15, 0.34, 0);
			root.add(lP);

			/* 載流小珠路徑 */
			beadCurve = { type: 'line', dir: dir };
			addBeads(5, '#ffe89e', 0.06);
		}

		function buildLoop() {
			var dir = state.dir;
			var R = 1.25;
			var Bval = calcB('loop', state.I, state.r, state.N);

			/* 水平圓線圈 (XZ 平面) */
			var coilMat = new THREE.MeshStandardMaterial({ color: COL_COPPER, roughness: 0.32, metalness: 0.7 });
			var coil = new THREE.Mesh(new THREE.TorusGeometry(R, 0.075, 16, 72), coilMat);
			coil.rotation.x = Math.PI / 2;
			root.add(coil);

			/* 4 個電流方向箭頭 (dir=+1 為俯視逆時針, 中央 B 向上 +Y) */
			var k;
			for (k = 0; k < 4; k++) {
				var th = k * (Math.PI / 2) + 0.35;
				var cx = Math.cos(th) * R;
				var cz = Math.sin(th) * R;
				var tx = Math.sin(th) * dir;
				var tz = -Math.cos(th) * dir;
				root.add(D.arrow3(
					[cx - tx * 0.22, 0.14, cz - tz * 0.22],
					[cx + tx * 0.22, 0.14, cz + tz * 0.22],
					COL_CURR, { width: 0.036, emissive: '#6e4e0d' }
				));
			}

			/* 中央軸場箭頭 */
			var axLen = 1.7;
			root.add(D.arrow3([0, -axLen * 0.45 * dir, 0], [0, axLen * 0.45 * dir, 0], COL_FIELD, { width: 0.044, emissive: '#14406b' }));

			/* N / S 面標記 */
			var lTop = makeTag(dir > 0 ? 'N 極（出）' : 'S 極（入）', dir > 0 ? '#ffb5af' : '#b2d2ff', 0.34);
			lTop.position.set(0, 1.55, 0);
			root.add(lTop);
			var lBot = makeTag(dir > 0 ? 'S 極（入）' : 'N 極（出）', dir > 0 ? '#b2d2ff' : '#ffb5af', 0.34);
			lBot.position.set(0, -1.55, 0);
			root.add(lBot);

			/* 偶極形磁場線 (6 個方位角平面: 內側穿過線圈向上, 外側向下繞回) */
			var planes = 6;
			var p;
			for (p = 0; p < planes; p++) {
				var phi = (p / planes) * Math.PI * 2;
				var cp = Math.cos(phi);
				var sp = Math.sin(phi);
				var loopsCfg = [
					{ aR: 0.56 * R, bY: 0.92, col: COL_FIELD, op: 0.75, tr: 0.016 },
					{ aR: 0.86 * R, bY: 1.42, col: COL_FIELD_DIM, op: 0.48, tr: 0.013 }
				];
				for (var s = 0; s < loopsCfg.length; s++) {
					var lc = loopsCfg[s];
					var pts = [];
					var nPts = 28;
					for (var m = 0; m < nPts; m++) {
						var a = (m / nPts) * TAU;
						var radC = R + lc.aR * Math.cos(a);
						var radY = -lc.bY * Math.sin(a);
						pts.push(new THREE.Vector3(radC * cp, radY, radC * sp));
					}
					var curve = new THREE.CatmullRomCurve3(pts, true);
					var tube = new THREE.Mesh(
						new THREE.TubeGeometry(curve, 44, lc.tr, 6, true),
						new THREE.MeshBasicMaterial({ color: lc.col, transparent: true, opacity: lc.op })
					);
					root.add(tube);

					/* 在偶極最外側 (a ≈ 0) 放方向小箭頭: dir=+1 時外側向下 (-Y) */
					if (s === 0) {
						var ptA = curve.getPoint(dir > 0 ? 0.97 : 0.03);
						var ptB = curve.getPoint(dir > 0 ? 0.03 : 0.97);
						root.add(D.arrow3([ptA.x, ptA.y, ptA.z], [ptB.x, ptB.y, ptB.z], COL_FIELD, { width: 0.026, emissive: '#14406b' }));
					}
				}
			}

			/* 探針沿中央 Y 軸 (x = r) */
			var probeY = ((state.r - 0.01) / 0.14) * 1.45;
			var probe = D.sphere(0.11, COL_PROBE, { emissive: '#781428', emissiveIntensity: 0.65 });
			probe.position.set(0, probeY, 0);
			root.add(probe);
			var lP = makeTag('探針 ' + fmtB(Bval), '#ffc7d1', 0.30);
			lP.position.set(0.62, probeY, 0);
			root.add(lP);

			beadCurve = { type: 'circle', R: R, dir: dir };
			addBeads(6, '#ffe89e', 0.062);
		}

		function buildSolenoid() {
			var dir = state.dir;
			var Bval = calcB('solenoid', state.I, state.r, state.N);
			var len = 3.2;
			var R = 0.78;
			var turns = Math.round(7 + ((state.N - 50) / 450) * 13);

			/* 半透明絕緣管芯 */
			var core = D.cylinder(R * 0.94, R * 0.94, len, '#1d324d', { opacity: 0.22, roughness: 0.3, metalness: 0.1, segments: 32, open: true });
			core.rotation.z = Math.PI / 2;
			root.add(core);

			/* 螺旋銅線 */
			var pts = [];
			var steps = turns * 18;
			var i;
			for (i = 0; i <= steps; i++) {
				var u = i / steps;
				var x = -len / 2 + u * len;
				var ang = u * turns * TAU;
				pts.push(new THREE.Vector3(x, Math.cos(ang) * R, Math.sin(ang) * R));
			}
			var helix = new THREE.CatmullRomCurve3(pts);
			var coilMesh = new THREE.Mesh(
				new THREE.TubeGeometry(helix, Math.min(480, steps * 2), 0.042, 8, false),
				new THREE.MeshStandardMaterial({ color: COL_COPPER, roughness: 0.34, metalness: 0.68 })
			);
			root.add(coilMesh);

			/* 內部均勻平行 arrow3 磁場箭頭 */
			var offsets = [
				[0, 0],
				[0, 0.36],
				[0, -0.36],
				[0.36, 0],
				[-0.36, 0]
			];
			var aCol = Bval > 0.008 ? '#7ec9ff' : COL_FIELD;
			for (i = 0; i < offsets.length; i++) {
				var oy = offsets[i][0];
				var oz = offsets[i][1];
				root.add(D.arrow3([-1.25 * dir, oy, oz], [1.25 * dir, oy, oz], aCol, { width: 0.032, emissive: '#14406b' }));
			}

			/* 外部返回磁場線 (4條) */
			var angs = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
			for (i = 0; i < angs.length; i++) {
				var ca = Math.cos(angs[i]);
				var sa = Math.sin(angs[i]);
				var retPts = [
					new THREE.Vector3(1.55 * dir, ca * 0.25, sa * 0.25),
					new THREE.Vector3(2.25 * dir, ca * 0.85, sa * 0.85),
					new THREE.Vector3(0.9 * dir, ca * 1.55, sa * 1.55),
					new THREE.Vector3(-0.9 * dir, ca * 1.55, sa * 1.55),
					new THREE.Vector3(-2.25 * dir, ca * 0.85, sa * 0.85),
					new THREE.Vector3(-1.55 * dir, ca * 0.25, sa * 0.25)
				];
				var rc = new THREE.CatmullRomCurve3(retPts);
				var rt = new THREE.Mesh(
					new THREE.TubeGeometry(rc, 40, 0.015, 6, false),
					new THREE.MeshBasicMaterial({ color: COL_FIELD_DIM, transparent: true, opacity: 0.55 })
				);
				root.add(rt);
				var pA = rc.getPoint(0.46);
				var pB = rc.getPoint(0.54);
				root.add(D.arrow3([pA.x, pA.y, pA.z], [pB.x, pB.y, pB.z], COL_FIELD, { width: 0.025, emissive: '#14406b' }));
			}

			/* N / S 端標籤 */
			var lRight = makeTag(dir > 0 ? 'N 極' : 'S 極', dir > 0 ? '#ffb5af' : '#b2d2ff', 0.44);
			lRight.position.set(2.05, 0, 0);
			root.add(lRight);
			var lLeft = makeTag(dir > 0 ? 'S 極' : 'N 極', dir > 0 ? '#b2d2ff' : '#ffb5af', 0.44);
			lLeft.position.set(-2.05, 0, 0);
			root.add(lLeft);

			/* 管內探針 (隨滑桿沿管軸移動, B 讀數保持均勻!) */
			var px = -1.1 + ((state.r - 0.01) / 0.14) * 2.2;
			var probe = D.sphere(0.11, COL_PROBE, { emissive: '#781428', emissiveIntensity: 0.65 });
			probe.position.set(px, 0.14, 0);
			root.add(probe);
			var lP = makeTag('管內探針 ' + fmtB(Bval), '#ffc7d1', 0.30);
			lP.position.set(px, 1.08, 0);
			root.add(lP);

			beadCurve = { type: 'helix', curve: helix, dir: dir };
			addBeads(7, '#ffe89e', 0.055);
		}

		function rebuild() {
			clearGroup(root);
			if (state.mode === 'wire') buildWire();
			else if (state.mode === 'loop') buildLoop();
			else buildSolenoid();
			syncUI();
			stage.render();
		}

		function fitCamera() {
			stage.orbit({ minDist: 3.4, maxDist: 16, minPitch: -1.1, maxPitch: 1.25 });
			if (state.mode === 'wire') {
				stage.look({ yaw: -0.62, pitch: 0.36, dist: 6.2, target: [0, 0, 0] });
			} else if (state.mode === 'loop') {
				stage.look({ yaw: -0.58, pitch: 0.38, dist: 6.4, target: [0, 0, 0] });
			} else {
				stage.look({ yaw: -0.45, pitch: 0.30, dist: 6.6, target: [0, 0, 0] });
			}
		}

		function syncUI() {
			var Bval = calcB(state.mode, state.I, state.r, state.N);
			fI.out.textContent = num(state.I, 1) + ' A';
			fN.out.textContent = String(state.N) + ' 匝';
			fR.out.textContent = num(state.r, 3) + ' m';

			fN.row.classList.toggle('ci-hidden', state.mode !== 'solenoid');
			fR.lab.textContent = state.mode === 'wire' ? '距離 r' : (state.mode === 'loop' ? '軸距 x' : '管內位置');

			if (state.mode === 'wire') {
				btnDir.textContent = state.dir > 0 ? '方向：向上 (+y)' : '方向：向下 (−y)';
				outPos.v.textContent = 'r = ' + num(state.r, 3) + ' m';
				outDir.v.textContent = state.dir > 0 ? '逆時針（俯視 · 右手握拳）' : '順時針（俯視 · 右手握拳）';
				renderTex(texB, 'B = \\frac{\\mu_0 I}{2\\pi r} = \\frac{4\\pi\\times 10^{-7}\\times ' + num(state.I, 1) + '}{2\\pi\\times ' + num(state.r, 3) + '} = ' + fmtB(Bval).replace('μT', '\\,\\mu\\mathrm{T}').replace('mT', '\\,\\mathrm{mT}'));
				liveSub.textContent = 'μ₀ = 4π×10⁻⁷ T·m/A · B ∝ 1/r';
			} else if (state.mode === 'loop') {
				btnDir.textContent = state.dir > 0 ? '方向：逆時針（上 N）' : '方向：順時針（上 S）';
				outPos.v.textContent = 'x = ' + num(state.r, 3) + ' m';
				outDir.v.textContent = state.dir > 0 ? '軸心向上 (+y，上方 N 極)' : '軸心向下 (−y，下方 N 極)';
				renderTex(texB, 'B = \\frac{\\mu_0 I R^2}{2(R^2+x^2)^{3/2}} = ' + fmtB(Bval).replace('μT', '\\,\\mu\\mathrm{T}').replace('mT', '\\,\\mathrm{mT}'));
				liveSub.textContent = 'R = 0.05 m · 圓心處 B₀ = μ₀I/(2R) = ' + fmtB(MU0 * state.I / (2 * LOOP_R_M));
			} else {
				btnDir.textContent = state.dir > 0 ? '極性：右 N / 左 S' : '極性：左 N / 右 S';
				outPos.v.textContent = '管內均勻區';
				outDir.v.textContent = state.dir > 0 ? '管內向右 (+x → N 極)' : '管內向左 (−x → N 極)';
				renderTex(texB, 'B = \\frac{\\mu_0 N I}{l} = \\frac{4\\pi\\times 10^{-7}\\times ' + state.N + '\\times ' + num(state.I, 1) + '}{0.20} = ' + fmtB(Bval).replace('μT', '\\,\\mu\\mathrm{T}').replace('mT', '\\,\\mathrm{mT}'));
				liveSub.textContent = '匝密度 n = N/l = ' + Math.round(state.N / SOL_LEN_M) + ' m⁻¹ · 內部場均勻平行';
			}
			outB.v.textContent = fmtB(Bval);
		}

		function setMode(next) {
			if (next === state.mode) return;
			state.mode = next;
			btnWire.classList.toggle('is-on', next === 'wire');
			btnLoop.classList.toggle('is-on', next === 'loop');
			btnSol.classList.toggle('is-on', next === 'solenoid');
			btnWire.setAttribute('aria-pressed', next === 'wire' ? 'true' : 'false');
			btnLoop.setAttribute('aria-pressed', next === 'loop' ? 'true' : 'false');
			btnSol.setAttribute('aria-pressed', next === 'solenoid' ? 'true' : 'false');
			fitCamera();
			rebuild();
		}

		btnWire.addEventListener('click', function () { setMode('wire'); });
		btnLoop.addEventListener('click', function () { setMode('loop'); });
		btnSol.addEventListener('click', function () { setMode('solenoid'); });

		btnDir.addEventListener('click', function () {
			state.dir = -state.dir;
			rebuild();
		});
		fI.input.addEventListener('input', function () {
			state.I = clamp(parseFloat(fI.input.value), 0.5, 10);
			rebuild();
		});
		fN.input.addEventListener('input', function () {
			state.N = Math.round(clamp(parseFloat(fN.input.value), 50, 500));
			rebuild();
		});
		fR.input.addEventListener('input', function () {
			state.r = clamp(parseFloat(fR.input.value), 0.01, 0.15);
			rebuild();
		});

		var tmpVec = null;
		function updateBeads(dt) {
			if (!beadCurve || !beads.length) return;
			if (!tmpVec && THREE) tmpVec = new THREE.Vector3();
			var speed = 0.14 + 0.032 * state.I;
			animPhase = (animPhase + dt * speed) % 1;
			var i, u;
			if (beadCurve.type === 'line') {
				for (i = 0; i < beads.length; i++) {
					u = (i / beads.length + animPhase) % 1;
					var y = beadCurve.dir > 0 ? (-2.1 + u * 4.2) : (2.1 - u * 4.2);
					beads[i].position.set(0, y, 0);
				}
			} else if (beadCurve.type === 'circle') {
				for (i = 0; i < beads.length; i++) {
					u = (i / beads.length + animPhase) % 1;
					var ang = u * TAU * (-beadCurve.dir);
					beads[i].position.set(Math.cos(ang) * beadCurve.R, 0, Math.sin(ang) * beadCurve.R);
				}
			} else if (beadCurve.type === 'helix' && beadCurve.curve && tmpVec) {
				for (i = 0; i < beads.length; i++) {
					u = (i / beads.length + animPhase) % 1;
					if (beadCurve.dir < 0) u = 1 - u;
					beadCurve.curve.getPoint(u, tmpVec);
					beads[i].position.copy(tmpVec);
				}
			}
		}

		fitCamera();
		rebuild();
		updateBeads(0);

		if (ctx.reduced) {
			stage.render();
		} else {
			stage.animate(function (dt) {
				updateBeads(dt);
			});
		}

		return {
			destroy: function () { /* three-kit & dse-labs 負責收線 */ }
		};
	});
})();
