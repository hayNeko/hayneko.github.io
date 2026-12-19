/**
 * app.js — 杂志主页与全量交互标本页控制器
 * 驱动顶栏坞、四图版切换、目次浮窗、分段器、游标滑块、动力学轨道、自定义下拉、
 * 机械拨动开关、单复选组、弹窗灯箱、Toast 栈、排序数据表与 itnsmk-sh 终端。
 */
(function (global) {
	'use strict';

	var doc = global.document;
	var root = doc.documentElement;

	var PLATES = [
		{
			src: 'assets/plate-balcony.jpg',
			tag: 'FIG. 01 // URBAN BALCONY',
			title: 'Urban Balcony Overlook',
			caption: 'Afternoon balcony over Tokyo — desaturated celadon & concrete.',
			meta: '39.01 // CLICK TO ZOOM'
		},
		{
			src: 'assets/plate-circle.jpg',
			tag: 'FIG. 02 // ENSO & PLUM',
			title: 'Enso Circle & Red Plum',
			caption: 'Geometric ink circle, ivory rice paper, crimson plum & celadon Miku.',
			meta: '39.02 // CLICK TO ZOOM'
		},
		{
			src: 'assets/plate-plum.jpg',
			tag: 'FIG. 03 // TIMBER GRID',
			title: 'White Plum & Timber Grid',
			caption: 'Minimalist architectural lines and quiet negative space.',
			meta: '39.03 // CLICK TO ZOOM'
		},
		{
			src: 'assets/plate-eclipse.jpg',
			tag: 'FIG. 04 // ECLIPSE INK',
			title: 'Eclipse Ring & Night Ink',
			caption: 'High-contrast carbon nocturne plate with luminous Miku twin-tails.',
			meta: '39.04 // CLICK TO ZOOM'
		}
	];

	var INK_RGB_MAP = {
		bordeaux: '128, 0, 32',
		miku: '19, 122, 119',
		prussian: '0, 49, 83',
		ochre: '150, 107, 27'
	};

	var currentPlateIdx = 0;
	var floatPreviewEnabled = true;

	/* =========================================================================
	   1. Toast 消息发生器 (右侧高速 Smear 飞入)
	   ======================================================================= */
	function spawnToast(message, tone, title) {
		var stack = doc.getElementById('toast-stack');
		if (!stack) return;
		var inkTone = tone || root.getAttribute('data-accent') || 'bordeaux';
		var labelMap = {
			bordeaux: 'BORDEAUX // DISPATCH',
			miku: '01 MIKU // CONFIRMED',
			prussian: 'PRUSSIAN // SYSTEM',
			ochre: 'OCHRE // MARGINALIA'
		};

		var el = doc.createElement('div');
		el.className = 'ed-toast ed-toast--' + inkTone;
		el.innerHTML =
			'<div class="ed-toast__top">' +
				'<span>' + (title || labelMap[inkTone] || 'EDITORIAL // NOTE') + '</span>' +
				'<button type="button" style="font-family:var(--font-mono);font-size:11px;color:var(--ink-3)">×</button>' +
			'</div>' +
			'<p class="ed-toast__msg"></p>' +
			'<span class="ed-toast__bar"></span>';
		el.querySelector('.ed-toast__msg').textContent = message;

		stack.appendChild(el);
		if (global.SmearEngine) {
			global.SmearEngine.launchIn(el, 'right', { duration: 480 });
		}

		var removed = false;
		function dismiss() {
			if (removed) return;
			removed = true;
			if (el.animate) {
				var out = el.animate(
					[
						{ opacity: 1, transform: 'none', filter: 'none' },
						{ opacity: 0, transform: 'translateX(36px) scaleX(1.16)', filter: 'blur(5px)' }
					],
					{ duration: 240, easing: 'cubic-bezier(0.68, 0, 0.86, 0.12)', fill: 'forwards' }
				);
				out.finished.then(function () { el.remove(); }).catch(function () { el.remove(); });
			} else {
				el.remove();
			}
		}

		el.querySelector('button').addEventListener('click', dismiss);
		setTimeout(dismiss, 3450);
	}

	/* =========================================================================
	   2. 实时时钟 + 顶栏坞交互 + 主题斜带擦除切换 + 主强调色切换
	   ======================================================================= */
	function initClock() {
		var folioClock = doc.getElementById('folio-live-clock');
		var miniClock = doc.getElementById('dock-clock-mini');
		function tick() {
			var d = new Date();
			var pad = function (n) { return n < 10 ? '0' + n : String(n); };
			var hms = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
			if (miniClock) miniClock.textContent = hms;
			if (folioClock) {
				folioClock.textContent = d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + ' · ' + hms;
			}
		}
		tick();
		setInterval(tick, 1000);
	}

	function setAccent(ink, silent) {
		if (!INK_RGB_MAP[ink]) return;
		root.setAttribute('data-accent', ink);
		Array.prototype.forEach.call(doc.querySelectorAll('.ink-dot'), function (dot) {
			dot.classList.toggle('is-active', dot.getAttribute('data-ink') === ink);
		});
		if (!silent) {
			var names = {
				bordeaux: '勃艮第红 Bordeaux (#800020)',
				miku: '初音青 Miku Teal (#137A77)',
				prussian: '普鲁士蓝 Prussian (#003153)',
				ochre: '暖赭金 Ochre Gold (#966B1B)'
			};
			spawnToast('主强调油墨已切换为 ' + names[ink], ink);
		}
	}

	var wipeBusy = false;
	function setTheme(nextTheme, withWipe) {
		var current = root.getAttribute('data-theme') || 'light';
		if (nextTheme === 'toggle') nextTheme = current === 'dark' ? 'light' : 'dark';
		if (nextTheme === current) return;

		function applyTheme() {
			root.setAttribute('data-theme', nextTheme);
			/* 清除纸色内联覆盖以便暗色模式生效 */
			if (nextTheme === 'dark') {
				root.style.removeProperty('--paper-0');
				root.style.removeProperty('--paper-1');
				root.style.removeProperty('--paper-2');
			}
			var label = doc.getElementById('theme-label-txt');
			if (label) label.textContent = nextTheme === 'dark' ? 'Paper' : 'Night';
			var swDark = doc.getElementById('sw-dark');
			if (swDark) swDark.setAttribute('aria-checked', nextTheme === 'dark' ? 'true' : 'false');
		}

		if (!withWipe || wipeBusy) {
			applyTheme();
			return;
		}

		wipeBusy = true;
		var wipe = doc.createElement('div');
		wipe.className = 'theme-diagonal-wipe';
		wipe.style.setProperty('--wipe-bg', nextTheme === 'dark' ? '#13161d' : '#faf8f3');
		wipe.innerHTML =
			'<div class="theme-diagonal-wipe__body"></div>' +
			'<div class="theme-diagonal-wipe__b1"></div>' +
			'<div class="theme-diagonal-wipe__b2"></div>' +
			'<div class="theme-diagonal-wipe__b3"></div>';
		doc.body.appendChild(wipe);

		global.requestAnimationFrame(function () {
			wipe.classList.add('is-sweeping');
			setTimeout(function () {
				applyTheme();
				wipe.classList.add('is-leaving');
				setTimeout(function () {
					wipe.remove();
					wipeBusy = false;
				}, 480);
			}, 340);
		});
	}

	function initDock() {
		var dock = doc.getElementById('top-dock');
		var nav = doc.getElementById('dock-nav');
		var indicator = doc.getElementById('dock-indicator');
		var links = Array.prototype.slice.call(doc.querySelectorAll('.dock__link'));

		function moveDockIndicator(targetLink, animate) {
			if (!nav || !indicator || !targetLink) return;
			var oldRect = indicator.getBoundingClientRect();
			links.forEach(function (l) { l.classList.toggle('is-active', l === targetLink); });

			var navRect = nav.getBoundingClientRect();
			var linkRect = targetLink.getBoundingClientRect();
			indicator.style.left = (linkRect.left - navRect.left + nav.scrollLeft + 12) + 'px';
			indicator.style.width = Math.max(24, linkRect.width - 24) + 'px';

			if (animate && global.SmearEngine) {
				var newRect = indicator.getBoundingClientRect();
				global.SmearEngine.glideBetween(indicator, oldRect, newRect, { duration: 460 });
			}
		}

		links.forEach(function (link) {
			link.addEventListener('click', function () {
				moveDockIndicator(link, true);
			});
		});

		/* 初始对齐 */
		setTimeout(function () {
			var active = doc.querySelector('.dock__link.is-active') || links[0];
			moveDockIndicator(active, false);
		}, 60);

		global.addEventListener('resize', function () {
			var active = doc.querySelector('.dock__link.is-active');
			if (active) moveDockIndicator(active, false);
		});

		/* 滚动监听自动移动顶栏指示条 */
		if ('IntersectionObserver' in global) {
			var secMap = {};
			links.forEach(function (l) {
				var id = l.getAttribute('data-nav');
				if (id) secMap[id] = l;
			});
			var spy = new IntersectionObserver(function (entries) {
				entries.forEach(function (en) {
					if (!en.isIntersecting) return;
					var matched = secMap[en.target.id];
					if (matched && !matched.classList.contains('is-active')) {
						moveDockIndicator(matched, true);
					}
				});
			}, { rootMargin: '-28% 0px -55% 0px', threshold: 0.02 });

			Object.keys(secMap).forEach(function (id) {
				var el = doc.getElementById(id);
				if (el) spy.observe(el);
			});
		}

		/* 头像切换 (杂志肖像 vs 青蛙帽 Q 版初音) */
		var avatarBtn = doc.getElementById('avatar-switch-btn');
		var avatarImg = doc.getElementById('dock-avatar-img');
		var isChibi = false;
		if (avatarBtn && avatarImg) {
			avatarBtn.addEventListener('click', function () {
				isChibi = !isChibi;
				avatarImg.src = isChibi ? 'assets/avatar-miku-chibi.jpg' : 'assets/avatar-miku.jpg';
				spawnToast(isChibi ? '已切换为原站青蛙帽 Q 版初音头像' : '已切换为杂志特辑版初音肖像', 'miku');
			});
		}

		/* 四色油墨圆点 */
		Array.prototype.forEach.call(doc.querySelectorAll('.ink-dot'), function (dot) {
			dot.addEventListener('click', function () {
				setAccent(dot.getAttribute('data-ink'), false);
			});
		});

		/* 昼夜切换 & 顶栏折叠 */
		var themeBtn = doc.getElementById('theme-toggle-btn');
		if (themeBtn) {
			themeBtn.addEventListener('click', function () { setTheme('toggle', true); });
		}

		var collapseBtn = doc.getElementById('dock-collapse-btn');
		if (collapseBtn && dock) {
			collapseBtn.addEventListener('click', function () {
				dock.classList.toggle('is-collapsed');
			});
		}

		/* 整屏目录抽屉 */
		var drawer = doc.getElementById('index-drawer');
		var openDrawerBtn = doc.getElementById('open-drawer-btn');
		var closeDrawerBtn = doc.getElementById('close-drawer-btn');

		function toggleDrawer(force) {
			if (!drawer) return;
			var next = typeof force === 'boolean' ? force : !drawer.classList.contains('is-open');
			drawer.classList.toggle('is-open', next);
			drawer.setAttribute('aria-hidden', next ? 'false' : 'true');
			if (openDrawerBtn) openDrawerBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
		}

		if (openDrawerBtn) openDrawerBtn.addEventListener('click', function () { toggleDrawer(); });
		if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', function () { toggleDrawer(false); });
		Array.prototype.forEach.call(doc.querySelectorAll('[data-drawer-link]'), function (a) {
			a.addEventListener('click', function () { toggleDrawer(false); });
		});

		var topBtn = doc.getElementById('back-to-top-btn');
		if (topBtn) {
			topBtn.addEventListener('click', function () {
				global.scrollTo({ top: 0, behavior: 'smooth' });
			});
		}
	}

	/* =========================================================================
	   3. 扉页 4 幅初音图版切换器 + 高清图版灯箱
	   ======================================================================= */
	function initHeroPlatesAndLightbox() {
		var stage = doc.getElementById('hero-plate-stage');
		var img = doc.getElementById('hero-plate-img');
		var tag = doc.getElementById('hero-plate-tag');
		var cap = doc.getElementById('hero-plate-caption');
		var meta = doc.getElementById('hero-plate-meta');
		var swIndicator = doc.getElementById('plate-sw-indicator');
		var swBtns = Array.prototype.slice.call(doc.querySelectorAll('[data-plate-idx]'));

		function selectHeroPlate(idx, animate) {
			var p = PLATES[idx];
			if (!p || !img) return;
			currentPlateIdx = idx;

			var targetBtn = swBtns[idx];
			if (targetBtn && swIndicator) {
				var oldRect = swIndicator.getBoundingClientRect();
				swBtns.forEach(function (b, i) {
					b.classList.toggle('is-active', i === idx);
					b.setAttribute('aria-selected', i === idx ? 'true' : 'false');
				});
				swIndicator.style.left = (idx * 25) + '%';
				if (animate && global.SmearEngine) {
					global.SmearEngine.glideBetween(swIndicator, oldRect, swIndicator.getBoundingClientRect(), { duration: 440 });
				}
			}

			if (animate && stage) {
				stage.classList.remove('is-switching');
				void stage.offsetWidth;
				stage.classList.add('is-switching');
				setTimeout(function () {
					img.src = p.src;
					img.alt = p.title;
					if (tag) tag.textContent = p.tag;
					if (cap) cap.textContent = p.caption;
					if (meta) meta.textContent = p.meta;
				}, 180);
			} else {
				img.src = p.src;
				img.alt = p.title;
				if (tag) tag.textContent = p.tag;
				if (cap) cap.textContent = p.caption;
				if (meta) meta.textContent = p.meta;
			}
		}

		swBtns.forEach(function (btn) {
			btn.addEventListener('click', function () {
				var idx = parseInt(btn.getAttribute('data-plate-idx'), 10) || 0;
				if (idx !== currentPlateIdx) selectHeroPlate(idx, true);
			});
		});

		/* 灯箱检视 */
		var lbModal = doc.getElementById('lightbox-modal');
		var lbImg = doc.getElementById('lightbox-img');
		var lbCode = doc.getElementById('lightbox-code');
		var lbTitle = doc.getElementById('lightbox-title');
		var lbIdx = 0;

		function showLightbox(idx) {
			lbIdx = (idx + PLATES.length) % PLATES.length;
			var p = PLATES[lbIdx];
			if (lbImg) lbImg.src = p.src;
			if (lbCode) lbCode.textContent = p.tag;
			if (lbTitle) lbTitle.textContent = p.title;
			openModal('lightbox-modal');
		}

		if (stage) {
			stage.addEventListener('click', function () { showLightbox(currentPlateIdx); });
		}
		Array.prototype.forEach.call(doc.querySelectorAll('[data-lightbox-idx]'), function (card) {
			card.addEventListener('click', function () {
				showLightbox(parseInt(card.getAttribute('data-lightbox-idx'), 10) || 0);
			});
		});

		var prevBtn = doc.getElementById('lightbox-prev');
		var nextBtn = doc.getElementById('lightbox-next');
		if (prevBtn) prevBtn.addEventListener('click', function () { showLightbox(lbIdx - 1); });
		if (nextBtn) nextBtn.addEventListener('click', function () { showLightbox(lbIdx + 1); });
	}

	/* =========================================================================
	   4. 通用分段滑动器 (Segmented Controls) + 目次过滤 + 指针速度倾斜悬浮图卡
	   ======================================================================= */
	function bindSegmented(container, onSelect) {
		if (!container) return;
		var indicator = container.querySelector('.seg__indicator');
		var btns = Array.prototype.slice.call(container.querySelectorAll('.seg__btn'));

		function positionTo(btn, animate) {
			if (!indicator || !btn) return;
			var oldRect = indicator.getBoundingClientRect();
			btns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });

			var cRect = container.getBoundingClientRect();
			var bRect = btn.getBoundingClientRect();
			indicator.style.left = (bRect.left - cRect.left + container.scrollLeft) + 'px';
			indicator.style.width = bRect.width + 'px';

			if (animate && global.SmearEngine) {
				global.SmearEngine.glideBetween(indicator, oldRect, indicator.getBoundingClientRect(), { duration: 480 });
			}
		}

		btns.forEach(function (btn) {
			btn.addEventListener('click', function () {
				var wasActive = btn.classList.contains('is-active');
				positionTo(btn, !wasActive);
				if (onSelect) onSelect(btn);
			});
		});

		setTimeout(function () {
			positionTo(container.querySelector('.seg__btn.is-active') || btns[0], false);
		}, 50);

		global.addEventListener('resize', function () {
			var active = container.querySelector('.seg__btn.is-active');
			if (active) positionTo(active, false);
		});
	}

	function initTocAndSegmented() {
		/* 目次分类过滤 */
		var tocSeg = doc.getElementById('toc-filter-seg');
		var tocItems = Array.prototype.slice.call(doc.querySelectorAll('.toc-item'));
		var countOut = doc.getElementById('toc-count-readout');

		bindSegmented(tocSeg, function (btn) {
			var cat = btn.getAttribute('data-toc-cat') || 'all';
			var shown = 0;
			tocItems.forEach(function (li) {
				var match = cat === 'all' || li.getAttribute('data-cat') === cat;
				li.classList.toggle('is-hidden', !match);
				if (match) {
					shown++;
					if (global.SmearEngine) {
						global.SmearEngine.launchIn(li, 'left', { duration: 420, delay: shown * 38 });
					}
				}
			});
			if (countOut) {
				countOut.textContent = 'SHOWING 0' + shown + ' OF 06 ENTRIES';
			}
		});

		/* 指针跟随的速度倾斜缩略图浮卡 */
		var tocList = doc.getElementById('toc-list');
		var floatCard = doc.getElementById('toc-float-preview');
		var floatImg = doc.getElementById('toc-float-img');
		var floatLbl = doc.getElementById('toc-float-label');
		var fx = 0, fy = 0, tx = 0, ty = 0, rafFloat = 0;

		function stepFloat() {
			var vx = (tx - fx) * 0.22;
			var vy = (ty - fy) * 0.22;
			fx += vx;
			fy += vy;
			var gain = global.SmearEngine ? global.SmearEngine.gain : 1;
			var skew = Math.max(-14, Math.min(14, -vx * 0.72 * gain));
			var scaleX = 1 + Math.min(0.14, Math.abs(vx) * 0.008 * gain);
			if (floatCard) {
				floatCard.style.transform =
					'translate3d(' + fx.toFixed(1) + 'px,' + fy.toFixed(1) + 'px,0) ' +
					'skewX(' + skew.toFixed(2) + 'deg) scaleX(' + scaleX.toFixed(3) + ')';
			}
			if (Math.hypot(tx - fx, ty - fy) > 0.4) {
				rafFloat = global.requestAnimationFrame(stepFloat);
			} else {
				rafFloat = 0;
			}
		}

		if (tocList && floatCard) {
			tocItems.forEach(function (item) {
				item.addEventListener('pointerenter', function (e) {
					if (!floatPreviewEnabled) return;
					var src = item.getAttribute('data-preview');
					var lbl = item.getAttribute('data-preview-label');
					if (src && floatImg) floatImg.src = src;
					if (lbl && floatLbl) floatLbl.textContent = lbl;
					tx = e.clientX + 24;
					ty = e.clientY - 56;
					if (!floatCard.classList.contains('is-shown')) {
						fx = tx;
						fy = ty;
					}
					floatCard.classList.add('is-shown');
				});
			});

			tocList.addEventListener('pointermove', function (e) {
				if (!floatPreviewEnabled) return;
				tx = Math.min(global.innerWidth - 245, e.clientX + 24);
				ty = Math.max(70, e.clientY - 64);
				if (!rafFloat) rafFloat = global.requestAnimationFrame(stepFloat);
			});

			tocList.addEventListener('pointerleave', function () {
				floatCard.classList.remove('is-shown');
			});
		}

		/* §A-2 排印标本分段切换器 */
		var specSeg = doc.getElementById('specimen-mode-seg');
		var tabPanel = doc.getElementById('spec-tab-panel');
		var tabKicker = doc.getElementById('spec-tab-kicker');
		var tabBody = doc.getElementById('spec-tab-body');

		var TAB_DATA = {
			serif: {
				kicker: 'MODE 01 // HIGH-CONTRAST EDITORIAL SERIF',
				body: '“Typography is two-dimensional architecture, based on experience and imagination, and guided by rules and readability.”',
				mono: false
			},
			mono: {
				kicker: 'MODE 02 // TABULAR TECHNICAL MONOSPACE',
				body: '0x00401000: MOV EAX, 0x3901  ; MIKU_ISSUE_01 // VELOCITY=2.84px/ms // BLUR_STD=(11.4, 0.0)',
				mono: true
			},
			overprint: {
				kicker: 'MODE 03 // FOUR-COLOR RISOGRAPH OVERPRINT',
				body: '勃艮第红 (#800020) × 初音青 (#137A77) × 普鲁士深蓝 (#003153) 在象牙暖纸上以 -31° 斜带层层叠压，复刻独立艺术期刊的套印层次。',
				mono: false
			},
			bezier: {
				kicker: 'MODE 04 // CUBIC-BEZIER(0, 1, 0.15, 1) LAUNCH',
				body: '零延迟瞬时满速弹射 + 漫长丝滑阻尼收束：运动初段激活最大方向性拉伸与 SVG 高斯模糊，静止瞬间滤镜清零，字口如刀刻般锐利。',
				mono: false
			}
		};

		bindSegmented(specSeg, function (btn) {
			var key = btn.getAttribute('data-spec-tab') || 'serif';
			var info = TAB_DATA[key];
			if (!info || !tabPanel) return;
			tabKicker.textContent = info.kicker;
			tabBody.textContent = info.body;
			tabBody.style.fontFamily = info.mono ? 'var(--font-mono)' : 'var(--font-serif)';
			tabBody.style.fontSize = info.mono ? '13.5px' : '18px';
			if (global.SmearEngine) {
				global.SmearEngine.launchIn(tabPanel, 'right', { duration: 420 });
			}
		});
	}

	/* =========================================================================
	   5. 按钮动作、异步排印、工具图标与游标滑块 + Smear 弹射轨道
	   ======================================================================= */
	var sliderControllers = [];

	function initButtonsAndSliders() {
		/* 通用按钮 Toast 反馈 */
		Array.prototype.forEach.call(doc.querySelectorAll('[data-toast-trigger]'), function (btn) {
			btn.addEventListener('click', function () {
				spawnToast(btn.getAttribute('data-toast-trigger'));
			});
		});

		/* 异步排印加载按钮 */
		var asyncBtn = doc.getElementById('async-compile-btn');
		var asyncTxt = doc.getElementById('async-compile-txt');
		if (asyncBtn && asyncTxt) {
			asyncBtn.addEventListener('click', function () {
				if (asyncBtn.classList.contains('is-loading')) return;
				asyncBtn.classList.add('is-loading');
				asyncTxt.textContent = 'Typesetting...';
				setTimeout(function () {
					asyncBtn.classList.remove('is-loading');
					asyncTxt.textContent = '✓ Compiled 39ms';
					spawnToast('Arch32S 字节码与版面校样编译完成。', 'miku');
					setTimeout(function () { asyncTxt.textContent = 'Async Typeset'; }, 2200);
				}, 920);
			});
		}

		/* 工具图标按钮 */
		var toolBtns = Array.prototype.slice.call(doc.querySelectorAll('[data-tool-toggle]'));
		var toolOut = doc.getElementById('tool-state-readout');
		toolBtns.forEach(function (btn) {
			btn.addEventListener('click', function () {
				if (btn.id === 'copy-cite-btn') {
					spawnToast('已复制刊物引用标头: ICHINOSE MIKU VOL.04 NO.01 (2026)', 'prussian');
					return;
				}
				btn.classList.toggle('is-toggled');
				var count = doc.querySelectorAll('[data-tool-toggle].is-toggled').length;
				if (toolOut) toolOut.textContent = 'ACTIVE TOOLS: 0' + count;
			});
		});

		/* 游标连续滑块初始化 + 拖拽 Smear 绑定 */
		Array.prototype.forEach.call(doc.querySelectorAll('[data-ed-slider]'), function (wrap) {
			var input = wrap.querySelector('.ed-slider__input');
			var out = wrap.querySelector('.ed-slider__val');
			var flag = wrap.querySelector('.ed-slider__flag');
			var thumbVis = wrap.querySelector('.ed-slider__thumb-visual');
			if (!input) return;

			var dragSmear = global.SmearEngine
				? global.SmearEngine.createDragSmear(thumbVis, { deformTarget: flag })
				: null;

			function sync(fromUser) {
				var min = parseFloat(input.min) || 0;
				var max = parseFloat(input.max) || 100;
				var val = parseFloat(input.value);
				var pct = ((val - min) / Math.max(1e-6, max - min)) * 100;
				var dec = parseInt(input.getAttribute('data-decimals'), 10);
				var unit = input.getAttribute('data-unit') || '';
				var txt = (isFinite(dec) ? val.toFixed(dec) : String(val)) + unit;

				wrap.style.setProperty('--pct', pct.toFixed(2) + '%');
				if (out) out.textContent = txt;
				if (flag) flag.textContent = txt;

				/* 实时映射页面设计令牌 */
				if (input.id === 'slider-angle') {
					root.style.setProperty('--ribbon-angle', val + 'deg');
				} else if (input.id === 'slider-smear' && global.SmearEngine) {
					global.SmearEngine.setGain(val);
				} else if (input.id === 'slider-density') {
					root.style.setProperty('--ribbon-opacity', (val / 100).toFixed(2));
				} else if (input.id === 'slider-track') {
					root.style.setProperty('--display-track', val.toFixed(3) + 'em');
				}

				if (fromUser && dragSmear && thumbVis) {
					var r = thumbVis.getBoundingClientRect();
					dragSmear.pulse(r.left + r.width * 0.5, r.top + r.height * 0.5);
				}
			}

			input.addEventListener('pointerdown', function () { wrap.classList.add('is-dragging'); });
			global.addEventListener('pointerup', function () {
				if (wrap.classList.contains('is-dragging')) {
					wrap.classList.remove('is-dragging');
					if (dragSmear) dragSmear.rest();
				}
			});
			input.addEventListener('input', function () { sync(true); });

			sync(false);
			sliderControllers.push({ input: input, sync: sync });
		});

		/* 一键恢复默认参数 */
		var resetBtn = doc.getElementById('reset-all-btn');
		if (resetBtn) {
			resetBtn.addEventListener('click', function () {
				var defaults = {
					'slider-angle': '-31',
					'slider-smear': '1',
					'slider-density': '100',
					'slider-track': '-0.042'
				};
				sliderControllers.forEach(function (c) {
					if (defaults[c.input.id] != null) {
						c.input.value = defaults[c.input.id];
						c.sync(false);
					}
				});
				setAccent('bordeaux', true);
				spawnToast('全部版式参数、斜带倾角与 Smear 倍率已复位。', 'bordeaux');
			});
		}
	}

	/* =========================================================================
	   6. Smear 动力学直观校准滑轨 (Kinetic Smear Stage)
	   ======================================================================= */
	function initKineticStage() {
		var stage = doc.getElementById('kinetic-stage');
		var puck = doc.getElementById('kinetic-puck');
		var telemetry = doc.getElementById('kinetic-telemetry');
		if (!stage || !puck) return;

		function maxTravel() {
			return Math.max(0, stage.clientWidth - puck.offsetWidth - 48);
		}

		function launchPuckToRatio(ratio) {
			var clamped = Math.max(0, Math.min(1, ratio));
			var oldRect = puck.getBoundingClientRect();
			var targetLeft = 24 + maxTravel() * clamped;
			puck.style.left = targetLeft.toFixed(1) + 'px';
			var newRect = puck.getBoundingClientRect();

			var dist = Math.abs(newRect.left - oldRect.left);
			var peakVel = (dist / 135).toFixed(2);
			var gain = global.SmearEngine ? global.SmearEngine.gain : 1;
			var peakBlur = Math.min(16, parseFloat(peakVel) * 6.2 * gain).toFixed(1);

			if (telemetry) {
				telemetry.textContent = 'PEAK VELOCITY: ' + peakVel + ' px/ms · SVG BLUR-X: ' + peakBlur + 'px';
				setTimeout(function () {
					telemetry.textContent = 'VELOCITY: 0.00 px/ms · RESTING SHARP (FILTER CLEARED)';
				}, 520);
			}

			if (global.SmearEngine) {
				global.SmearEngine.glideBetween(puck, oldRect, newRect, { duration: 500 });
			}
		}

		Array.prototype.forEach.call(doc.querySelectorAll('[data-puck-pos]'), function (btn) {
			btn.addEventListener('click', function () {
				launchPuckToRatio(parseFloat(btn.getAttribute('data-puck-pos')) || 0);
			});
		});

		/* 拖拽滑块试件 + 点击轨道直达 */
		var dragging = false;
		var dragOffsetX = 0;
		var dragSmear = global.SmearEngine
			? global.SmearEngine.createDragSmear(puck, { deformTarget: puck })
			: null;

		puck.addEventListener('pointerdown', function (e) {
			dragging = true;
			e.stopPropagation();
			puck.setPointerCapture(e.pointerId);
			dragOffsetX = e.clientX - puck.getBoundingClientRect().left;
		});

		puck.addEventListener('pointermove', function (e) {
			if (!dragging) return;
			var sRect = stage.getBoundingClientRect();
			var x = Math.max(24, Math.min(24 + maxTravel(), e.clientX - sRect.left - dragOffsetX));
			puck.style.left = x.toFixed(1) + 'px';
			if (dragSmear) dragSmear.pulse(e.clientX, e.clientY);
			if (telemetry) telemetry.textContent = 'LIVE DRAG SMEAR · X=' + Math.round(x) + 'px';
		});

		function endDrag() {
			if (!dragging) return;
			dragging = false;
			if (dragSmear) dragSmear.rest();
			if (telemetry) telemetry.textContent = 'VELOCITY: 0.00 px/ms · RESTING SHARP';
		}
		puck.addEventListener('pointerup', endDrag);
		puck.addEventListener('pointercancel', endDrag);

		stage.addEventListener('click', function (e) {
			if (e.target === puck || puck.contains(e.target)) return;
			var sRect = stage.getBoundingClientRect();
			var ratio = (e.clientX - sRect.left - 24 - puck.offsetWidth * 0.5) / Math.max(1, maxTravel());
			launchPuckToRatio(ratio);
		});

		/* 自动往返演示 */
		var shuttleBtn = doc.getElementById('puck-shuttle-btn');
		var shuttling = false;
		if (shuttleBtn) {
			shuttleBtn.addEventListener('click', function () {
				if (shuttling) return;
				shuttling = true;
				var stops = [0.96, 0.04, 0.88, 0.22, 0.5];
				stops.forEach(function (pos, i) {
					setTimeout(function () {
						launchPuckToRatio(pos);
						if (i === stops.length - 1) shuttling = false;
					}, i * 560);
				});
			});
		}

		/* 暴露给终端调用 */
		global.__launchSmearDemo = function () {
			launchPuckToRatio(puck.offsetLeft > stage.clientWidth * 0.45 ? 0.03 : 0.96);
		};
	}

	/* =========================================================================
	   7. 表单输入、实时筛选、自定义下拉、机械开关、复选与滑动单选组
	   ======================================================================= */
	function initFormsAndSelectors() {
		/* Handle 计数与清除 */
		var handleIn = doc.getElementById('input-handle');
		var handleCnt = doc.getElementById('handle-count');
		var clearBtn = doc.querySelector('[data-clear-for="input-handle"]');
		if (handleIn) {
			var syncHandle = function () {
				var len = handleIn.value.length;
				if (handleCnt) handleCnt.textContent = len + ' / 32';
				if (clearBtn) clearBtn.classList.toggle('is-visible', len > 0);
			};
			handleIn.addEventListener('input', syncHandle);
			if (clearBtn) {
				clearBtn.addEventListener('click', function () {
					handleIn.value = '';
					syncHandle();
					handleIn.focus();
				});
			}
		}

		/* Email 校验 + 错误抖动涂抹 */
		var emailIn = doc.getElementById('input-email');
		var emailWrap = doc.getElementById('email-wrap');
		var emailFb = doc.getElementById('email-feedback');
		var verifyBtn = doc.getElementById('verify-email-btn');

		function checkEmail(announce) {
			if (!emailIn || !emailWrap || !emailFb) return;
			var val = emailIn.value.trim();
			var ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
			emailWrap.classList.toggle('is-valid', ok);
			emailWrap.classList.toggle('is-invalid', !ok);
			emailFb.classList.toggle('is-ok', ok);
			emailFb.classList.toggle('is-err', !ok);
			emailFb.textContent = ok
				? '✓ VALIDATED · DISPATCH READY FOR ISSUE 02'
				: '✕ FORMAT ERROR · 请输入合法的电邮地址 (如 reader@itnsmk.jp)';

			if (!ok && announce && emailWrap.animate) {
				emailWrap.animate(
					[
						{ transform: 'translateX(0)' },
						{ transform: 'translateX(-8px) skewX(3deg)' },
						{ transform: 'translateX(7px) skewX(-3deg)' },
						{ transform: 'translateX(-4px)' },
						{ transform: 'translateX(0)' }
					],
					{ duration: 340, easing: 'cubic-bezier(0, 1, 0.15, 1)' }
				);
			} else if (ok && announce) {
				spawnToast('收件地址校验通过: ' + val, 'miku');
			}
		}
		if (emailIn) emailIn.addEventListener('input', function () { checkEmail(false); });
		if (verifyBtn) verifyBtn.addEventListener('click', function () { checkEmail(true); });

		/* 实时标签芯片筛选 */
		var chipFilter = doc.getElementById('input-chip-filter');
		var chips = Array.prototype.slice.call(doc.querySelectorAll('#specimen-chips .ed-chip'));
		var chipCount = doc.getElementById('chip-match-count');
		if (chipFilter) {
			chipFilter.addEventListener('input', function () {
				var q = chipFilter.value.trim().toLowerCase();
				var matched = 0;
				chips.forEach(function (c) {
					var hit = !q || c.textContent.toLowerCase().indexOf(q) !== -1;
					c.classList.toggle('is-filtered-out', !hit);
					if (hit) matched++;
				});
				if (chipCount) chipCount.textContent = matched + ' TAGS';
			});
		}
		chips.forEach(function (c) {
			c.addEventListener('click', function () { c.classList.toggle('is-active'); });
		});

		/* 稿纸文本域字数统计 */
		var notesIn = doc.getElementById('input-notes');
		var notesCnt = doc.getElementById('notes-count');
		if (notesIn && notesCnt) {
			notesIn.addEventListener('input', function () {
				notesCnt.textContent = notesIn.value.length + ' CHARS';
			});
		}

		/* 自定义纸张下拉选择框 */
		var paperSelect = doc.getElementById('paper-select');
		var paperLabel = doc.getElementById('paper-select-label');
		if (paperSelect) {
			var trigger = paperSelect.querySelector('.ed-select__trigger');
			var opts = Array.prototype.slice.call(paperSelect.querySelectorAll('.ed-select__opt'));

			trigger.addEventListener('click', function (e) {
				e.stopPropagation();
				var open = paperSelect.classList.toggle('is-open');
				trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
			});

			opts.forEach(function (opt) {
				opt.addEventListener('click', function () {
					opts.forEach(function (o) { o.classList.toggle('is-selected', o === opt); });
					var key = opt.getAttribute('data-paper');
					if (paperLabel) paperLabel.textContent = opt.querySelector('span').textContent;
					paperSelect.classList.remove('is-open');
					trigger.setAttribute('aria-expanded', 'false');

					if (key === 'dark') {
						setTheme('dark', true);
					} else {
						setTheme('light', false);
						var stocks = {
							ivory: ['#faf8f3', '#f4f0e8', '#eae4d8'],
							sand: ['#f6efe2', '#ece3d3', '#dfd4c0'],
							celadon: ['#f1f7f6', '#e6f0ee', '#d6e5e2']
						};
						var pal = stocks[key] || stocks.ivory;
						root.style.setProperty('--paper-0', pal[0]);
						root.style.setProperty('--paper-1', pal[1]);
						root.style.setProperty('--paper-2', pal[2]);
						spawnToast('已切换纸张基底: ' + opt.querySelector('span').textContent, key === 'celadon' ? 'miku' : 'ochre');
					}
				});
			});

			doc.addEventListener('click', function (e) {
				if (!paperSelect.contains(e.target)) {
					paperSelect.classList.remove('is-open');
					trigger.setAttribute('aria-expanded', 'false');
				}
			});
		}

		/* 机械方框拨动开关 (带水平 FLIP Smear!) */
		Array.prototype.forEach.call(doc.querySelectorAll('[data-switch-row]'), function (row) {
			var sw = row.querySelector('.ed-switch');
			var thumb = row.querySelector('.ed-switch__thumb');
			var kind = row.getAttribute('data-switch-row');
			if (!sw || !thumb) return;

			row.addEventListener('click', function () {
				var oldRect = thumb.getBoundingClientRect();
				var next = sw.getAttribute('aria-checked') !== 'true';

				if (kind === 'dark') {
					setTheme(next ? 'dark' : 'light', true);
				} else {
					sw.setAttribute('aria-checked', next ? 'true' : 'false');
					if (kind === 'grid') {
						var gridEl = doc.getElementById('backdrop-grid');
						if (gridEl) gridEl.style.display = next ? '' : 'none';
					} else if (kind === 'geo') {
						var geoEl = doc.getElementById('backdrop-geo');
						if (geoEl) geoEl.style.display = next ? '' : 'none';
					}
				}

				if (global.SmearEngine) {
					var newRect = thumb.getBoundingClientRect();
					global.SmearEngine.glideBetween(thumb, oldRect, newRect, { duration: 360 });
				}
			});
		});

		/* 复选框实时开关 */
		var chkRibbons = doc.getElementById('chk-ribbons');
		if (chkRibbons) {
			chkRibbons.addEventListener('change', function () {
				var rc = doc.getElementById('ribbon-cluster');
				if (rc) rc.style.display = chkRibbons.checked ? '' : 'none';
			});
		}
		var chkPreview = doc.getElementById('chk-float-preview');
		if (chkPreview) {
			chkPreview.addEventListener('change', function () {
				floatPreviewEnabled = chkPreview.checked;
			});
		}
		var chkRuler = doc.getElementById('chk-ruler');
		if (chkRuler) {
			chkRuler.addEventListener('change', function () {
				var ruler = doc.querySelector('.backdrop__ruler-y');
				if (ruler) ruler.style.display = chkRuler.checked ? '' : 'none';
			});
		}
		var chkHighSmear = doc.getElementById('chk-high-smear');
		if (chkHighSmear) {
			chkHighSmear.addEventListener('change', function () {
				var val = chkHighSmear.checked ? '1.85' : '1';
				var sl = doc.getElementById('slider-smear');
				if (sl) {
					sl.value = val;
					sl.dispatchEvent(new Event('input'));
				}
			});
		}

		/* 垂直滑动指示条单选组 */
		var radioWrap = doc.getElementById('curve-radios');
		var radioBar = doc.getElementById('curve-radio-bar');
		var radios = Array.prototype.slice.call(doc.querySelectorAll('#curve-radios .ed-radio'));

		function selectRadio(el, animate) {
			if (!radioWrap || !radioBar || !el) return;
			var oldRect = radioBar.getBoundingClientRect();
			radios.forEach(function (r) {
				var active = r === el;
				r.classList.toggle('is-active', active);
				r.setAttribute('aria-checked', active ? 'true' : 'false');
			});
			var wRect = radioWrap.getBoundingClientRect();
			var eRect = el.getBoundingClientRect();
			radioBar.style.top = (eRect.top - wRect.top) + 'px';
			radioBar.style.height = eRect.height + 'px';
			root.style.setProperty('--ease-launch', el.getAttribute('data-curve'));

			if (animate && global.SmearEngine) {
				global.SmearEngine.glideBetween(radioBar, oldRect, radioBar.getBoundingClientRect(), { duration: 420 });
			}
		}

		radios.forEach(function (r) {
			r.addEventListener('click', function () { selectRadio(r, true); });
			r.addEventListener('keydown', function (e) {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					selectRadio(r, true);
				}
			});
		});
		setTimeout(function () { selectRadio(radios[0], false); }, 60);
	}

	/* =========================================================================
	   8. 模态框、快捷键面板 (⌘K)、进度刻度条、可排序表与实时终端
	   ======================================================================= */
	function openModal(id) {
		var backdrop = doc.getElementById(id);
		if (!backdrop) return;
		backdrop.classList.add('is-open');
		backdrop.setAttribute('aria-hidden', 'false');
		var box = backdrop.querySelector('.ed-modal');
		if (box && global.SmearEngine) {
			global.SmearEngine.launchIn(box, 'up', { duration: 460 });
		}
		var firstInput = backdrop.querySelector('input');
		if (firstInput) setTimeout(function () { firstInput.focus(); }, 60);
	}

	function closeAllModals() {
		Array.prototype.forEach.call(doc.querySelectorAll('.ed-modal-backdrop.is-open'), function (m) {
			m.classList.remove('is-open');
			m.setAttribute('aria-hidden', 'true');
		});
	}

	function initOverlaysAndShell() {
		/* 四色 Toast 按钮 */
		var toastMessages = {
			bordeaux: '勃艮第红校样印记 — Editorial Bordeaux (#800020) 油墨浓度正常。',
			miku: '01 Hatsune Miku Teal — 初音青套印层同步就绪。',
			prussian: 'Prussian Blue — 瑞士十二栏网格与几何圆规校准完毕。',
			ochre: 'Ochre Marginalia — 夜间手记草稿已自动保存至本地缓冲区。'
		};
		Array.prototype.forEach.call(doc.querySelectorAll('[data-spawn-toast]'), function (btn) {
			btn.addEventListener('click', function () {
				var tone = btn.getAttribute('data-spawn-toast');
				spawnToast(toastMessages[tone] || 'Editorial Notification', tone);
			});
		});

		/* 模态弹窗触发与关闭 */
		['hero-modal-btn', 'open-imprint-modal-btn'].forEach(function (id) {
			var b = doc.getElementById(id);
			if (b) b.addEventListener('click', function () { openModal('imprint-modal'); });
		});
		['open-cmd-btn', 'open-cmd-btn-2'].forEach(function (id) {
			var b = doc.getElementById(id);
			if (b) b.addEventListener('click', function () { openModal('cmd-modal'); });
		});

		Array.prototype.forEach.call(doc.querySelectorAll('[data-close-modal]'), function (b) {
			b.addEventListener('click', closeAllModals);
		});
		Array.prototype.forEach.call(doc.querySelectorAll('.ed-modal-backdrop'), function (bd) {
			bd.addEventListener('click', function (e) {
				if (e.target === bd) closeAllModals();
			});
		});

		var modalConfirm = doc.getElementById('modal-confirm-btn');
		if (modalConfirm) {
			modalConfirm.addEventListener('click', function () {
				var subIn = doc.getElementById('modal-sub-input');
				var txt = (subIn && subIn.value.trim()) || 'Issue 01 Reader Stamp';
				closeAllModals();
				spawnToast('已登记读者印记: ' + txt, 'miku');
			});
		}

		/* 全局键盘快捷键 Ctrl/Cmd + K 与 Esc */
		doc.addEventListener('keydown', function (e) {
			if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault();
				openModal('cmd-modal');
			} else if (e.key === 'Escape') {
				closeAllModals();
				var dr = doc.getElementById('index-drawer');
				if (dr && dr.classList.contains('is-open')) {
					dr.classList.remove('is-open');
					dr.setAttribute('aria-hidden', 'true');
				}
			}
		});

		/* ⌘K 搜索与指令执行 */
		var cmdSearch = doc.getElementById('cmd-search-input');
		var cmdBtns = Array.prototype.slice.call(doc.querySelectorAll('[data-cmd-act]'));
		if (cmdSearch) {
			cmdSearch.addEventListener('input', function () {
				var q = cmdSearch.value.trim().toLowerCase();
				cmdBtns.forEach(function (b) {
					b.style.display = !q || b.textContent.toLowerCase().indexOf(q) !== -1 ? '' : 'none';
				});
			});
		}
		cmdBtns.forEach(function (b) {
			b.addEventListener('click', function () {
				var act = b.getAttribute('data-cmd-act') || '';
				closeAllModals();
				if (act.indexOf('goto:') === 0) {
					var target = doc.querySelector(act.slice(5));
					if (target) target.scrollIntoView({ behavior: 'smooth' });
				} else if (act.indexOf('accent:') === 0) {
					setAccent(act.slice(7), false);
				} else if (act === 'theme:toggle') {
					setTheme('toggle', true);
				}
			});
		});

		/* 进度刻度条 */
		var meterVal = 68;
		var meterBar = doc.getElementById('demo-meter-bar');
		var meterTxt = doc.getElementById('meter-val-txt');
		function setMeter(v) {
			meterVal = Math.max(4, Math.min(100, Math.round(v)));
			if (meterBar) meterBar.style.setProperty('--w', meterVal + '%');
			if (meterTxt) meterTxt.textContent = meterVal + '%';
		}
		Array.prototype.forEach.call(doc.querySelectorAll('[data-meter-delta]'), function (b) {
			b.addEventListener('click', function () {
				setMeter(meterVal + parseInt(b.getAttribute('data-meter-delta'), 10));
			});
		});
		var meterRand = doc.getElementById('meter-rand-btn');
		if (meterRand) {
			meterRand.addEventListener('click', function () {
				setMeter(12 + Math.random() * 88);
			});
		}

		/* 可排序规格表 */
		var table = doc.getElementById('spec-table');
		if (table) {
			var sortAsc = true;
			var lastCol = -1;
			Array.prototype.forEach.call(table.querySelectorAll('[data-sort-col]'), function (th) {
				th.addEventListener('click', function () {
					var col = parseInt(th.getAttribute('data-sort-col'), 10);
					sortAsc = lastCol === col ? !sortAsc : true;
					lastCol = col;
					var tbody = table.querySelector('tbody');
					var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
					rows.sort(function (a, b) {
						var ta = a.children[col].textContent.trim();
						var tb = b.children[col].textContent.trim();
						return sortAsc ? ta.localeCompare(tb) : tb.localeCompare(ta);
					});
					rows.forEach(function (r, idx) {
						tbody.appendChild(r);
						if (global.SmearEngine) {
							global.SmearEngine.launchIn(r, 'left', { duration: 360, delay: idx * 35 });
						}
					});
				});
			});
		}

		/* 实时迷你终端 itnsmk-sh */
		initTerminal();
	}

	function initTerminal() {
		var out = doc.getElementById('term-output');
		var form = doc.getElementById('term-form');
		var input = doc.getElementById('term-input');
		if (!out || !form || !input) return;

		var history = [];
		var histIdx = -1;

		function printLine(text, cls, isPrompt) {
			var div = doc.createElement('div');
			div.className = 'ed-term__line' + (cls ? ' ' + cls : '');
			if (isPrompt) {
				div.innerHTML = '<span class="ps">itnsmk@issue01:~$</span> ';
				div.appendChild(doc.createTextNode(text));
			} else {
				div.textContent = text;
			}
			out.appendChild(div);
			out.scrollTop = out.scrollHeight;
			if (global.SmearEngine) {
				global.SmearEngine.launchIn(div, 'left', { duration: 280 });
			}
		}

		printLine('ITNSMK EDITORIAL SHELL v1.0 — SERIF × MONOSPACE EDITION', 'is-accent');
		printLine('Type `help` or click any command chip below to control the page live.', 'is-dim');

		function exec(raw) {
			var cmd = String(raw || '').trim();
			if (!cmd) return;
			history.push(cmd);
			histIdx = history.length;
			printLine(cmd, '', true);

			var parts = cmd.split(/\s+/);
			var head = parts[0].toLowerCase();
			var arg = parts.slice(1).join(' ');

			if (head === 'help') {
				printLine('Available commands: help · neofetch · miku · theme · accent <bordeaux|miku|prussian|ochre> · smear <0..2.4> · ribbon <-48..-12> · calc <expr> · launch · clear');
			} else if (head === 'clear') {
				out.innerHTML = '';
			} else if (head === 'neofetch') {
				printLine('┌── ICHINOSE MIKU // ISSUE NO. 01 ────────────────────┐', 'is-accent');
				printLine('│ Layout   : 12-Col Swiss Grid + Diagonal Overprint   │');
				printLine('│ Fonts    : Editorial Serif × Tabular Monospace      │');
				printLine('│ Curve    : cubic-bezier(0, 1, 0.15, 1)              │');
				printLine('│ Smear    : Gain ' + (global.SmearEngine ? global.SmearEngine.gain.toFixed(2) : '1.00') + 'x (SVG Axis Blur + Riso Wake)   │');
				printLine('└─────────────────────────────────────────────────────┘', 'is-accent');
			} else if (head === 'miku') {
				setAccent('miku', false);
				printLine('♪ 01 // HATSUNE MIKU TEAL (#137A77) ACTIVATED — VOCALOID EDITORIAL HARMONY.', 'is-accent');
			} else if (head === 'theme') {
				setTheme('toggle', true);
				printLine('Toggled Day Paper / Nocturne Ink edition with 4-ribbon diagonal wipe.');
			} else if (head === 'accent') {
				var targetInk = arg.toLowerCase();
				if (INK_RGB_MAP[targetInk]) {
					setAccent(targetInk, false);
					printLine('Primary ink switched to `' + targetInk + '`.');
				} else {
					printLine('Usage: accent <bordeaux | miku | prussian | ochre>', 'is-accent');
				}
			} else if (head === 'smear') {
				var g = parseFloat(arg);
				if (isFinite(g)) {
					var sl = doc.getElementById('slider-smear');
					if (sl) { sl.value = String(Math.max(0, Math.min(2.4, g))); sl.dispatchEvent(new Event('input')); }
					printLine('Global Smear gain updated to ' + g.toFixed(2) + 'x.');
				} else {
					printLine('Usage: smear <0.0 .. 2.4>');
				}
			} else if (head === 'ribbon') {
				var deg = parseFloat(arg);
				if (isFinite(deg)) {
					var sa = doc.getElementById('slider-angle');
					if (sa) { sa.value = String(Math.max(-48, Math.min(-12, deg))); sa.dispatchEvent(new Event('input')); }
					printLine('Overprint diagonal ribbon angle set to ' + deg + 'deg.');
				} else {
					printLine('Usage: ribbon <-48 .. -12>');
				}
			} else if (head === 'launch') {
				if (global.__launchSmearDemo) global.__launchSmearDemo();
				printLine('Launched kinetic smear puck with cubic-bezier(0, 1, 0.15, 1).');
			} else if (head === 'calc') {
				if (/^[0-9+\-*/().\s%^]+$/.test(arg) && arg) {
					try {
						var expr = arg.replace(/\^/g, '**');
						/* eslint-disable-next-line no-new-func */
						var res = Function('"use strict"; return (' + expr + ');')();
						printLine('= ' + res, 'is-accent');
					} catch (err) {
						printLine('Syntax error in expression.', 'is-accent');
					}
				} else {
					printLine('Usage: calc (39*100)+1');
				}
			} else {
				printLine('Unknown command `' + head + '`. Type `help` for available commands.', 'is-dim');
			}
		}

		form.addEventListener('submit', function (e) {
			e.preventDefault();
			var v = input.value;
			input.value = '';
			exec(v);
		});

		input.addEventListener('keydown', function (e) {
			if (e.key === 'ArrowUp' && history.length) {
				e.preventDefault();
				histIdx = Math.max(0, histIdx - 1);
				input.value = history[histIdx] || '';
			} else if (e.key === 'ArrowDown' && history.length) {
				e.preventDefault();
				histIdx = Math.min(history.length, histIdx + 1);
				input.value = history[histIdx] || '';
			}
		});

		Array.prototype.forEach.call(doc.querySelectorAll('[data-term-cmd]'), function (chip) {
			chip.addEventListener('click', function () {
				exec(chip.getAttribute('data-term-cmd'));
			});
		});
	}

	/* =========================================================================
	   启动总入口
	   ======================================================================= */
	function bootApp() {
		initClock();
		initDock();
		initHeroPlatesAndLightbox();
		initTocAndSegmented();
		initButtonsAndSliders();
		initKineticStage();
		initFormsAndSelectors();
		initOverlaysAndShell();
	}

	if (doc.readyState === 'loading') {
		doc.addEventListener('DOMContentLoaded', bootApp, { once: true });
	} else {
		bootApp();
	}
})(window);
