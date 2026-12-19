/**
 * motion.js — 全站入场编排、四色斜带换版擦除、背景微视差与页面级杂志交互绑定
 *
 * 自动接管每次路由渲染后的交互增强:
 *   - 首页 6 幅初音主视觉图版 Smear 切换器
 *   - 首页目次分类分段过滤 + 指针速度倾斜悬浮预览图卡
 *   - 全站 13 幅高清插画分类画廊与灯箱检视器 (#ed-lightbox)
 *   - 首页实时游标滑块 (控制背景斜带倾角、油墨浓度、Smear 增益) 与动力学校准滑轨
 */
(function (global) {
	'use strict';

	var doc = global.document;
	var root = doc.documentElement;
	var mq = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

	function reduced() {
		if (global.MotionPref) return !!global.MotionPref.reduced;
		return !!(mq && mq.matches);
	}

	/* ------------------------------------------------------------ 1. 按压墨迹涟漪 */
	var RIPPLE_SELECTOR = '.btn, .term-suggest button, .dock-menu__item, .seg__btn';

	function spawnRipple(el, clientX, clientY) {
		var rect = el.getBoundingClientRect();
		if (!rect.width || !rect.height) return;
		var size = Math.max(rect.width, rect.height) * 2.15;
		var span = doc.createElement('span');
		span.className = 'fx-ripple';
		span.style.width = size + 'px';
		span.style.height = size + 'px';
		span.style.left = (clientX - rect.left - size * 0.5) + 'px';
		span.style.top = (clientY - rect.top - size * 0.5) + 'px';
		el.appendChild(span);
		span.addEventListener('animationend', function () { span.remove(); });
		setTimeout(function () { if (span.isConnected) span.remove(); }, 750);
	}

	function initRipple() {
		doc.addEventListener('pointerdown', function (e) {
			if (e.button !== 0 || reduced()) return;
			var el = e.target.closest ? e.target.closest(RIPPLE_SELECTOR) : null;
			if (!el || el.hasAttribute('disabled')) return;
			spawnRipple(el, e.clientX, e.clientY);
		}, { passive: true });
	}

	/* ------------------------------------------------------------ 2. 逐字落版与入场编排 */
	function splitChars(el, force) {
		var target = el.querySelector('[data-fx-text]') || el;
		var chars = Array.prototype.slice.call(target.querySelectorAll('.fx-char'));

		var directText = '';
		for (var n = 0; n < target.childNodes.length; n++) {
			var node = target.childNodes[n];
			if (node.nodeType === 3 && node.nodeValue.trim()) directText += node.nodeValue;
		}
		directText = directText.replace(/\s+/g, ' ').trim();
		if (!directText && chars.length && !force) return;

		var text = directText || (target.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
		if (!text) return;

		target.textContent = '';
		var frag = doc.createDocumentFragment();
		var words = text.split(' ');
		var ci = 0;
		for (var w = 0; w < words.length; w++) {
			if (w > 0) {
				frag.appendChild(doc.createTextNode(' '));
				ci++;
			}
			var wordSpan = doc.createElement('span');
			wordSpan.className = 'fx-word';
			wordSpan.style.display = 'inline-block';
			wordSpan.style.whiteSpace = 'nowrap';
			var word = words[w];
			for (var i = 0; i < word.length; i++) {
				var s = doc.createElement('span');
				s.className = 'fx-char';
				s.style.setProperty('--ci', String(ci++));
				s.textContent = word.charAt(i);
				wordSpan.appendChild(s);
			}
			frag.appendChild(wordSpan);
		}
		target.appendChild(frag);
	}

	function splitAll(scope) {
		if (reduced()) return;
		Array.prototype.forEach.call((scope || doc).querySelectorAll('[data-fx-split]'), function (el) {
			splitChars(el, false);
		});
	}

	var revealObserver = null;
	var revealTimer = 0;

	function revealNow(el, delay) {
		if (el.classList.contains('is-revealed')) return;
		el.classList.add('is-revealed');

		if (el.hasAttribute('data-fx-split')) splitChars(el, true);
		if (!global.Smear || reduced()) return;

		var mode = el.getAttribute('data-smear') || 'pop';
		var opts = { duration: 480, delay: delay };
		var handle;
		if (mode === 'drop') handle = global.Smear.dropIn(el, opts);
		else if (mode === 'slide') handle = global.Smear.slideIn(el, opts);
		else handle = global.Smear.popIn(el, opts);

		if (handle && handle.main && handle.main.finished) {
			handle.main.finished.then(function () { handle.dispose(); }).catch(function () {});
		}
		setTimeout(function () { if (handle && handle.dispose) handle.dispose(); }, delay + 620);
	}

	function entrance(page) {
		if (!page) return;
		bindPageApparatus(page);

		var head = page.querySelector('.page-head');
		if (head) head.classList.add('is-revealed');

		var targets = Array.prototype.slice.call(page.querySelectorAll('[data-smear]'));
		splitAll(page);
		if (!targets.length) return;

		if (reduced() || !global.Smear) {
			targets.forEach(function (el) { el.classList.add('is-revealed'); });
			return;
		}

		root.classList.add('fx-ready');
		if (revealObserver) { revealObserver.disconnect(); revealObserver = null; }

		var vh = global.innerHeight || 800;
		var inView = [];
		var later = [];

		targets.forEach(function (el) {
			if (el.classList.contains('is-revealed')) return;
			var r = el.getBoundingClientRect();
			if (r.top < vh * 0.94 && r.bottom > -60) inView.push(el);
			else later.push(el);
		});

		inView.forEach(function (el, i) { revealNow(el, Math.min(i * 52, 340)); });

		if (later.length && 'IntersectionObserver' in global) {
			revealObserver = new IntersectionObserver(function (entries) {
				var k = 0;
				entries.forEach(function (en) {
					if (!en.isIntersecting) return;
					revealObserver.unobserve(en.target);
					revealNow(en.target, Math.min(k++ * 64, 260));
				});
			}, { rootMargin: '0px 0px -5% 0px', threshold: 0.05 });
			later.forEach(function (el) { revealObserver.observe(el); });
		} else {
			later.forEach(function (el) { revealNow(el, 0); });
		}

		clearTimeout(revealTimer);
		revealTimer = setTimeout(function () {
			Array.prototype.forEach.call(page.querySelectorAll('[data-smear]:not(.is-revealed)'), function (el) {
				revealNow(el, 0);
			});
		}, 6000);
	}

	/* ------------------------------------------------------------ 3. 四色斜带换版擦除 & 翻页扫光 */
	var wipeBusy = false;
	function themeWipe(toTheme, apply) {
		if (reduced() || wipeBusy || typeof apply !== 'function') {
			if (apply) apply();
			return;
		}
		wipeBusy = true;
		var toLight = toTheme === 'light';
		var wipe = doc.createElement('div');
		wipe.className = 'theme-diagonal-wipe';
		wipe.style.setProperty('--wipe-bg', toLight ? '#faf8f3' : '#13161d');
		wipe.innerHTML =
			'<div class="theme-diagonal-wipe__body"></div>' +
			'<div class="theme-diagonal-wipe__b1"></div>' +
			'<div class="theme-diagonal-wipe__b2"></div>' +
			'<div class="theme-diagonal-wipe__b3"></div>';
		doc.body.appendChild(wipe);

		global.requestAnimationFrame(function () {
			wipe.classList.add('is-sweeping');
			setTimeout(function () {
				apply();
				wipe.classList.add('is-leaving');
				setTimeout(function () {
					wipe.remove();
					wipeBusy = false;
				}, 460);
			}, 330);
		});
	}

	var sweepEl = null;
	function routeSweep() {
		if (reduced()) return;
		if (sweepEl) { sweepEl.remove(); sweepEl = null; }
		sweepEl = doc.createElement('div');
		sweepEl.className = 'fx-sweep';
		doc.body.appendChild(sweepEl);
		sweepEl.addEventListener('animationend', function () {
			if (sweepEl) { sweepEl.remove(); sweepEl = null; }
		});
	}

	function spin(el) {
		if (!el || reduced()) return;
		el.classList.remove('is-spinning');
		void el.offsetWidth;
		el.classList.add('is-spinning');
		setTimeout(function () { el.classList.remove('is-spinning'); }, 480);
	}

	/* ------------------------------------------------------------ 4. 背景斜带滚动与鼠标微视差 */
	function initParallax() {
		var tx = 0, ty = 0, cx = 0, cy = 0, running = false;
		function onScroll() {
			root.style.setProperty('--scroll-y', (global.scrollY || 0).toFixed(1) + 'px');
		}
		function tick() {
			cx += (tx - cx) * 0.12;
			cy += (ty - cy) * 0.12;
			root.style.setProperty('--px', cx.toFixed(2) + 'px');
			root.style.setProperty('--py', cy.toFixed(2) + 'px');
			if (Math.abs(tx - cx) > 0.15 || Math.abs(ty - cy) > 0.15) {
				global.requestAnimationFrame(tick);
			} else {
				running = false;
			}
		}
		global.addEventListener('scroll', onScroll, { passive: true });
		global.addEventListener('pointermove', function (e) {
			if (reduced()) return;
			tx = (e.clientX / Math.max(1, global.innerWidth) - 0.5) * -26;
			ty = (e.clientY / Math.max(1, global.innerHeight) - 0.5) * -20;
			if (!running) {
				running = true;
				global.requestAnimationFrame(tick);
			}
		}, { passive: true });
		onScroll();
	}

	/* ------------------------------------------------------------ 5. 全站 13 幅初音图版清单与灯箱 */
	var EDITORIAL_PLATES = [
		{ src: 'medias/editorial/plate-01-balcony.jpg', code: 'FIG. 01 // URBAN BALCONY', title: 'Afternoon Balcony Over Tokyo', desc: 'Desaturated celadon twin-tails & architectural concrete.' },
		{ src: 'medias/editorial/plate-02-enso.jpg',    code: 'FIG. 02 // ENSO & PLUM',   title: 'Ink Circle & Crimson Plum',    desc: 'Warm rice-paper negative space with Bordeaux seal chop.' },
		{ src: 'medias/editorial/plate-03-plum.jpg',    code: 'FIG. 03 // TIMBER GRID',   title: 'White Plum & Timber Frame',    desc: 'Quiet architectural wood joinery on ivory stock.' },
		{ src: 'medias/editorial/plate-04-halo.jpg',    code: 'FIG. 04 // GOLDEN HALO',   title: 'Daylight Halo & 01 Imprint',   desc: 'Silver paper ground paired with ochre geometric ring.' },
		{ src: 'medias/editorial/plate-05-eclipse.jpg', code: 'FIG. 05 // NOCTURNE RING', title: 'Eclipse Ring in Carbon Ink',   desc: 'High-contrast night edition companion plate.' },
		{ src: 'medias/editorial/plate-06-winter.jpg',  code: 'FIG. 06 // WINTER LIGHT',  title: 'Ivory Blouse & First Snow',    desc: 'Soft winter daylight and celadon braids.' },
		{ src: 'medias/editorial/plate-07-win95.jpg',   code: 'FIG. 07 // RETRO SHELL',   title: 'Win95 Paint & Glass Archive',  desc: 'Classic desktop dialogs mirrored in teal glass.' },
		{ src: 'medias/editorial/plate-08-dyson.jpg',   code: 'FIG. 08 // DYSON SPHERE',  title: 'Orbital Mechanics & Stardust', desc: 'Atomic trajectory study for the physics laboratory.' },
		{ src: 'medias/editorial/plate-09-studio.jpg',  code: 'FIG. 09 // READY STEADY',  title: 'Vocaloid Trio Studio Spread',  desc: 'Miku, Rin & Len editorial cyclorama photography.' },
		{ src: 'medias/editorial/plate-10-dome.jpg',    code: 'FIG. 10 // TURBINE DOME',  title: 'Concrete Rotunda & White Doves', desc: 'Wide-angle brutalist concrete and ivory couture.' },
		{ src: 'medias/editorial/plate-11-dusk.jpg',    code: 'FIG. 11 // INDIE ZINE',    title: 'Suburban Dusk Mixed-Media',    desc: '2D line-art superposed on evening Japanese street photo.' },
		{ src: 'medias/editorial/plate-12-harbor.jpg',  code: 'FIG. 12 // DAWN HARBOR',   title: 'Prussian Sky & Morning Harbor', desc: 'Luminous dawn horizon above the waterfront.' },
		{ src: 'medias/editorial/plate-13-desk.jpg',    code: 'FIG. 13 // NIGHT DESK',    title: 'Headphones, Laptop & 7-Seg',   desc: 'Sunlit study corner after late-night coding.' }
	];

	var lbIdx = 0;
	function openLightboxByIndex(idx) {
		var modal = doc.getElementById('ed-lightbox');
		if (!modal) return;
		lbIdx = ((idx % EDITORIAL_PLATES.length) + EDITORIAL_PLATES.length) % EDITORIAL_PLATES.length;
		var p = EDITORIAL_PLATES[lbIdx];
		var img = doc.getElementById('ed-lb-img');
		var meta = doc.getElementById('ed-lb-meta');
		var title = doc.getElementById('ed-lb-title');
		if (img) { img.src = p.src; img.alt = p.title; }
		if (meta) meta.textContent = p.code;
		if (title) title.textContent = p.title;
		modal.classList.add('is-open');
		modal.setAttribute('aria-hidden', 'false');
		var box = modal.querySelector('.ed-lightbox__box');
		if (box && global.Smear) global.Smear.launchIn(box, 'up', { duration: 440 });
	}

	function openLightboxBySrc(src) {
		for (var i = 0; i < EDITORIAL_PLATES.length; i++) {
			if (src && src.indexOf(EDITORIAL_PLATES[i].src) !== -1) {
				openLightboxByIndex(i);
				return;
			}
		}
		openLightboxByIndex(0);
	}

	function closeLightbox() {
		var modal = doc.getElementById('ed-lightbox');
		if (!modal) return;
		modal.classList.remove('is-open');
		modal.setAttribute('aria-hidden', 'true');
	}

	function initGlobalLightbox() {
		doc.addEventListener('click', function (e) {
			var trigger = e.target.closest ? e.target.closest('[data-plate-open]') : null;
			if (trigger) {
				var raw = trigger.getAttribute('data-plate-open');
				if (/^\d+$/.test(raw)) openLightboxByIndex(parseInt(raw, 10));
				else openLightboxBySrc(raw);
				return;
			}
			if (e.target.id === 'ed-lb-close' || e.target.id === 'ed-lightbox') closeLightbox();
			else if (e.target.id === 'ed-lb-prev') openLightboxByIndex(lbIdx - 1);
			else if (e.target.id === 'ed-lb-next') openLightboxByIndex(lbIdx + 1);
		});

		doc.addEventListener('keydown', function (e) {
			var modal = doc.getElementById('ed-lightbox');
			if (!modal || !modal.classList.contains('is-open')) return;
			if (e.key === 'Escape') closeLightbox();
			else if (e.key === 'ArrowLeft') openLightboxByIndex(lbIdx - 1);
			else if (e.key === 'ArrowRight') openLightboxByIndex(lbIdx + 1);
		});
	}

	/* ------------------------------------------------------------ 6. 页面级杂志交互控件自动挂载 */
	function bindSegmented(seg, onPick) {
		if (!seg || seg.dataset.segBound === '1') return;
		seg.dataset.segBound = '1';
		var ind = seg.querySelector('.seg__indicator');
		var btns = Array.prototype.slice.call(seg.querySelectorAll('.seg__btn'));

		function move(btn, animate) {
			if (!ind || !btn) return;
			var oldRect = ind.getBoundingClientRect();
			btns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
			var sRect = seg.getBoundingClientRect();
			var bRect = btn.getBoundingClientRect();
			ind.style.left = (bRect.left - sRect.left + seg.scrollLeft) + 'px';
			ind.style.width = bRect.width + 'px';
			if (animate && global.Smear && global.Smear.glideBetween) {
				global.Smear.glideBetween(ind, oldRect, ind.getBoundingClientRect(), { duration: 460 });
			}
		}

		btns.forEach(function (b) {
			b.addEventListener('click', function () {
				var already = b.classList.contains('is-active');
				move(b, !already);
				if (onPick) onPick(b);
			});
		});
		setTimeout(function () {
			move(seg.querySelector('.seg__btn.is-active') || btns[0], false);
		}, 40);
	}

	function bindPageApparatus(page) {
		/* A) 首页 6 幅封面主视觉图版切换器 */
		var heroStage = page.querySelector('#home-plate-stage');
		var heroImg = page.querySelector('#home-plate-img');
		var heroTag = page.querySelector('#home-plate-tag');
		var heroCap = page.querySelector('#home-plate-cap');
		var heroSwInd = page.querySelector('#home-plate-ind');
		var heroSwBtns = Array.prototype.slice.call(page.querySelectorAll('[data-hero-plate]'));

		if (heroStage && heroImg && heroSwBtns.length) {
			var curHero = 0;
			heroSwBtns.forEach(function (btn, idx) {
				btn.addEventListener('click', function () {
					var pIdx = parseInt(btn.getAttribute('data-hero-plate'), 10) || 0;
					if (pIdx === curHero) return;
					curHero = pIdx;
					var p = EDITORIAL_PLATES[pIdx] || EDITORIAL_PLATES[0];

					if (heroSwInd) {
						var oldR = heroSwInd.getBoundingClientRect();
						heroSwBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
						heroSwInd.style.left = (idx * (100 / heroSwBtns.length)) + '%';
						heroSwInd.style.width = (100 / heroSwBtns.length) + '%';
						if (global.Smear) global.Smear.glideBetween(heroSwInd, oldR, heroSwInd.getBoundingClientRect(), { duration: 440 });
					}

					heroStage.classList.remove('is-switching');
					void heroStage.offsetWidth;
					heroStage.classList.add('is-switching');
					heroStage.setAttribute('data-plate-open', String(pIdx));
					setTimeout(function () {
						heroImg.src = p.src;
						heroImg.alt = p.title;
						if (heroTag) heroTag.textContent = p.code;
						if (heroCap) heroCap.textContent = p.desc;
					}, 175);
				});
			});
		}

		/* B) 首页目次分类分段过滤 + 零CLS指针跟随预览浮卡 */
		var tocSeg = page.querySelector('#home-toc-seg');
		var tocItems = Array.prototype.slice.call(page.querySelectorAll('.ed-toc__item'));
		if (tocSeg && tocItems.length) {
			bindSegmented(tocSeg, function (btn) {
				var cat = btn.getAttribute('data-cat-filter') || 'all';
				var n = 0;
				tocItems.forEach(function (li) {
					var show = cat === 'all' || li.getAttribute('data-cat') === cat;
					li.classList.toggle('is-hidden', !show);
					if (show && global.Smear) {
						global.Smear.launchIn(li, 'left', { duration: 380, delay: (n++) * 32 });
					}
				});
			});
		}

		var tocList = page.querySelector('#home-toc-list');
		var floatBox = page.querySelector('#home-toc-float');
		if (tocList && floatBox) {
			var fImg = floatBox.querySelector('img');
			var fCap = floatBox.querySelector('[data-float-cap]');
			var fx = 0, fy = 0, tx = 0, ty = 0, fRaf = 0;
			var stepFloat = function () {
				var vx = (tx - fx) * 0.22;
				var vy = (ty - fy) * 0.22;
				fx += vx; fy += vy;
				var g = global.Smear ? global.Smear.gain : 1;
				var sk = Math.max(-13, Math.min(13, -vx * 0.68 * g));
				floatBox.style.transform = 'translate3d(' + fx.toFixed(1) + 'px,' + fy.toFixed(1) + 'px,0) skewX(' + sk.toFixed(2) + 'deg)';
				fRaf = Math.hypot(tx - fx, ty - fy) > 0.4 ? global.requestAnimationFrame(stepFloat) : 0;
			};

			tocItems.forEach(function (li) {
				li.addEventListener('pointerenter', function (e) {
					var pIdx = parseInt(li.getAttribute('data-preview-idx'), 10);
					var p = EDITORIAL_PLATES[isFinite(pIdx) ? pIdx : 0];
					if (p && fImg) fImg.src = p.src;
					if (p && fCap) fCap.textContent = p.code;
					tx = Math.min(global.innerWidth - 244, e.clientX + 24);
					ty = Math.max(72, e.clientY - 60);
					if (!floatBox.classList.contains('is-shown')) { fx = tx; fy = ty; }
					floatBox.classList.add('is-shown');
				});
			});
			tocList.addEventListener('pointermove', function (e) {
				tx = Math.min(global.innerWidth - 244, e.clientX + 24);
				ty = Math.max(72, e.clientY - 60);
				if (!fRaf) fRaf = global.requestAnimationFrame(stepFloat);
			});
			tocList.addEventListener('pointerleave', function () {
				floatBox.classList.remove('is-shown');
			});
		}

		/* C) 首页 10+ 幅初音图版特辑画廊分类切换 */
		var galSeg = page.querySelector('#home-gallery-seg');
		var galCards = Array.prototype.slice.call(page.querySelectorAll('.folio-gallery__card'));
		if (galSeg && galCards.length) {
			bindSegmented(galSeg, function (btn) {
				var mood = btn.getAttribute('data-gal-filter') || 'all';
				var k = 0;
				galCards.forEach(function (c) {
					var ok = mood === 'all' || c.getAttribute('data-mood') === mood;
					c.classList.toggle('is-hidden', !ok);
					if (ok && global.Smear) global.Smear.launchIn(c, 'up', { duration: 400, delay: (k++) * 28 });
				});
			});
		}

		/* D) 首页版面控制游标滑块 (背景斜带角度 / 油墨浓度 / Smear 倍率) */
		Array.prototype.forEach.call(page.querySelectorAll('[data-ed-slider]'), function (wrap) {
			if (wrap.dataset.sliderBound === '1') return;
			wrap.dataset.sliderBound = '1';
			var input = wrap.querySelector('.ed-slider__input');
			var out = wrap.querySelector('.ed-slider__val');
			var flag = wrap.querySelector('.ed-slider__flag');
			var thumb = wrap.querySelector('.ed-slider__thumb-visual');
			if (!input) return;

			var dragSmear = (global.Smear && global.Smear.createDragSmear)
				? global.Smear.createDragSmear(thumb, { deformTarget: flag })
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

				var targetToken = input.getAttribute('data-css-var');
				if (targetToken === '--smear-gain' && global.Smear) {
					global.Smear.setGain(val);
				} else if (targetToken === '--ribbon-opacity') {
					root.style.setProperty('--ribbon-opacity', (val / 100).toFixed(2));
				} else if (targetToken) {
					root.style.setProperty(targetToken, val + unit);
				}
				if (fromUser && dragSmear) dragSmear.pulse();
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
		});

		var resetBtn = page.querySelector('#home-tuner-reset');
		if (resetBtn) {
			resetBtn.addEventListener('click', function () {
				Array.prototype.forEach.call(page.querySelectorAll('[data-ed-slider] .ed-slider__input'), function (inp) {
					var def = inp.getAttribute('data-default');
					if (def != null) {
						inp.value = def;
						inp.dispatchEvent(new Event('input'));
					}
				});
				if (global.Toast) global.Toast.show('Editorial parameters reset to issue defaults', 'ok');
			});
		}
	}

	/* ------------------------------------------------------------ 初始化 */
	function init() {
		initRipple();
		initParallax();
		initGlobalLightbox();
		doc.addEventListener('route:changed', routeSweep);
		doc.addEventListener('i18n:applied', function () { splitAll(doc); });
		if (reduced()) root.classList.add('fx-no-motion');
	}

	if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init, { once: true });
	else init();

	global.Motion = {
		entrance: entrance,
		reveal: revealNow,
		splitChars: splitChars,
		ripple: spawnRipple,
		themeWipe: themeWipe,
		routeSweep: routeSweep,
		spin: spin,
		plates: EDITORIAL_PLATES,
		openLightbox: openLightboxByIndex,
		get reduced() { return reduced(); }
	};
})(window);
