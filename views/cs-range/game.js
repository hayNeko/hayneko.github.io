/**
 * views/cs-range/game.js — DUST RANGE
 *
 * The match layer: pointer-lock FPS controller, hitscan weapons, round economy,
 * five-vs-five team AI with A* navigation and C4 duty, kill feed, radar and HUD.
 * Content (map, textures, models, audio) lives in content.js; this file is the
 * state machine that turns them into a game.
 */
(function (global) {
	'use strict';

	var doc = global.document;
	var THREE = global.THREE;
	var C = global.CSRangeContent;
	var ROUTE = 'range';
	var SETTINGS_KEY = 'hayneko.range.settings.v1';
	var RECORDS_KEY = 'hayneko.range.records.v1';
	var AI_KEY = 'hayneko.range.ai.v1';
	var MATCH_TARGET = 13;

	var current = null;

	/* ======================================================================
	   tiny utilities
	   ====================================================================== */
	function $(host, name) { return host.querySelector('[data-csr-' + name + ']'); }
	function $$(host, name) {
		return Array.prototype.slice.call(host.querySelectorAll('[data-csr-' + name + ']'));
	}
	function text(node, value) {
		if (!node) return;
		var source = String(value);
		if (global.CSRangeI18n) {
			global.CSRangeI18n.remember(node, source);
			value = global.CSRangeI18n.t(source);
		} else {
			value = source;
		}
		if (node.textContent !== value) node.textContent = value;
	}
	function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
	var LEGACY_TIER_MAP = {
		recruit: 'silver',
		regular: 'mg',
		veteran: 'le',
		elite: 'global',
		ace: 'pro'
	};
	var FALLBACK_TIERS = {
		silver: { id: 'silver', label: 'SILVER', short: 'S', rank: 1, color: '#8e9aa6', summary: 'Slow reactions, wide spray, basic movement' },
		nova:   { id: 'nova',   label: 'GOLD NOVA', short: 'GN', rank: 2, color: '#d4a64a', summary: 'Basic angles, simple buys & utility' },
		mg:     { id: 'mg',     label: 'MASTER GUARDIAN', short: 'MG', rank: 3, color: '#4ea8de', summary: 'Head-level pre-aim, bursts, trades' },
		le:     { id: 'le',     label: 'LEGENDARY EAGLE', short: 'LE', rank: 4, color: '#7b6cf6', summary: 'Counter-strafing, jiggle peeks, executes' },
		global: { id: 'global', label: 'GLOBAL ELITE', short: 'GE', rank: 5, color: '#f06543', summary: 'Sharp pre-aim, anti-flash, crossfires' },
		pro:    { id: 'pro',    label: 'PRO', short: 'PRO', rank: 6, color: '#f4c430', summary: 'Pro human reactions, strats & clutch IQ' }
	};
	function normalizeTier(key) {
		if (global.CSRangeBotAI && typeof global.CSRangeBotAI.normalizeTier === 'function') {
			return global.CSRangeBotAI.normalizeTier(key);
		}
		var k = String(key || '').toLowerCase();
		if (LEGACY_TIER_MAP[k]) return LEGACY_TIER_MAP[k];
		if (FALLBACK_TIERS[k]) return k;
		return 'mg';
	}
	function getTierMeta(key) {
		var id = normalizeTier(key);
		if (global.CSRangeBotAI && typeof global.CSRangeBotAI.getTier === 'function') {
			var t = global.CSRangeBotAI.getTier(id);
			if (t) return t;
		}
		return FALLBACK_TIERS[id] || FALLBACK_TIERS.mg;
	}

	RangeGame.prototype.tierIdFor = function (team) {
		var raw = team === this.playerTeam ? this.settings.difficultyAlly : this.settings.difficultyEnemy;
		return normalizeTier(raw);
	};

	RangeGame.prototype.difficultyFor = function (team) {
		var id = this.tierIdFor(team);
		return (C.DIFFICULTY && C.DIFFICULTY[id]) || getTierMeta(id);
	};

	RangeGame.prototype.floorYAt = function (x, z, refY) {
		if (this.world && typeof this.world.getFloorY === 'function') {
			var v = this.world.getFloorY(x, z, refY);
			if (typeof v === 'number' && isFinite(v)) return v;
		}
		return 0;
	};

	RangeGame.prototype.emitSoundEvent = function (type, x, y, z, radius, team, sourceId) {
		if (!this.botAI || typeof this.botAI.onSoundEvent !== 'function') return;
		this.botAI.onSoundEvent({
			type: type, x: x, y: y, z: z,
			radius: radius || 18, team: team || null,
			sourceId: sourceId != null ? sourceId : null, now: this.now
		});
	};

	RangeGame.prototype.emitFlashEvent = function (phase, x, y, z, vx, vy, vz, fuseLeft, radius, team, owner) {
		if (!this.botAI) return;
		var ownerId = owner === 'player' ? 'player' : (owner && owner.id != null ? owner.id : null);
		var ev = { phase: phase, x: x, y: y, z: z, vx: vx || 0, vy: vy || 0, vz: vz || 0, fuseLeft: fuseLeft || 0, radius: radius || 12, team: team || null, ownerId: ownerId, now: this.now };
		if (typeof this.botAI.onFlashEvent === 'function') this.botAI.onFlashEvent(ev);
		else if (phase === 'thrown' && typeof this.botAI.onFlashThrown === 'function') this.botAI.onFlashThrown(ev);
	};

	RangeGame.prototype.emitBombEvent = function (type, x, y, z, site, actor) {
		if (!this.botAI || typeof this.botAI.onBombEvent !== 'function') return;
		var actorId = actor === 'player' || actor === this.player ? 'player' : (actor && actor.id != null ? actor.id : null);
		this.botAI.onBombEvent({ type: type, x: x, y: y, z: z, site: site || null, actorId: actorId, now: this.now });
	};

	function circleHitsBox(x, z, r, c) {
		var nx = x < c.minX ? c.minX : (x > c.maxX ? c.maxX : x);
		var nz = z < c.minZ ? c.minZ : (z > c.maxZ ? c.maxZ : z);
		var dx = x - nx, dz = z - nz;
		return dx * dx + dz * dz < r * r;
	}
	function pad(n) { return n < 10 ? '0' + n : String(n); }
	function fmtTime(seconds) {
		seconds = Math.max(0, Math.ceil(seconds));
		return Math.floor(seconds / 60) + ':' + pad(seconds % 60);
	}
	function fmtMoney(n) {
		return '$' + Math.max(0, Math.round(n)).toLocaleString('en-US');
	}
	function escapeHTML(s) {
		return String(s).replace(/[&<>"']/g, function (c) {
			return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
		});
	}
	function loadJSON(key, fallback) {
		try {
			var raw = global.localStorage.getItem(key);
			if (!raw) return fallback;
			var v = JSON.parse(raw);
			return v && typeof v === 'object' ? v : fallback;
		} catch (e) { return fallback; }
	}
	function saveJSON(key, value) {
		try { global.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
	}
	function dampAngle(a, b, lambda, dt) {
		return a + C.angleDelta(a, b) * (1 - Math.exp(-lambda * dt));
	}
	function smoothstep(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
	function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }

	var WALL_PENETRATION_MAX = 0.5;
	/* Only one wall may be punched. A second layer always stops the round, so
	   no sightline can carve through the whole map from one spawn to the other. */
	var WALL_PENETRATION_LAYERS = 1;
	var WALL_PENETRATION_DAMAGE = 0.68;

	/* ======================================================================
	   the game
	   ====================================================================== */
	function RangeGame(host) {
		this.host = host;
		this.state = 'boot';
		this.el = {};
		this.listeners = [];
		this.locked = false;
		this.fallbackLook = false;
		this.ignoreUnlockUntil = 0;
		this.settings = Object.assign({
			difficultyAlly: 'mg', difficultyEnemy: 'mg',
			quality: 'balanced', sens: 1, volume: 0.7, muted: false
		}, loadJSON(SETTINGS_KEY, {}));
		/* migrate legacy single-difficulty or old tier keys (recruit..ace -> silver..pro) */
		this.settings.difficultyAlly = normalizeTier(this.settings.difficultyAlly || this.settings.difficulty || 'mg');
		this.settings.difficultyEnemy = normalizeTier(this.settings.difficultyEnemy || this.settings.difficulty || 'mg');
		this.botAI = null;
		this.records = Object.assign({
			bestWins: 0, bestRounds: 0, bestKills: 0, matches: 0
		}, loadJSON(RECORDS_KEY, {}));

		this.bots = [];
		this.botHitMeshes = [];
		this.botSeq = 0;
		this.bomb = null;
		this.bombGroup = null;
		this.bombModel = null;
		this.bombCarryMesh = null;
		this.defuseKit = false;
		this.playerDefusing = false;
		this.spectating = false;
		this.spectateTarget = null;
		this.tSite = 'A';
		this.carrier = null;
		this.teamAlerts = { CT: null, T: null };
		this.alertSeq = 0;
		this.contactAlert = null;
		this.playerContactTimer = 0;
		this.tracers = [];
		this.sparks = [];
		this.debris = [];
		this.shells = [];
		this.decals = [];
		this.drops = [];
		this.dropSeq = 0;
		this.chickens = [];
		this.targets = [];
		this.targetSeq = 0;
		this.playerTeam = 'CT';
		this.enemyTeam = 'T';
		this.playerHasBomb = false;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		this.pendingTeam = 'CT';
		this.practice = false;
		this.practiceStats = { score: 0, hits: 0, targets: 0, centers: 0 };
		this.playerBody = null;
		this.deathInfo = null;
		this.nearestDrop = null;
		this._pickupKey = 0;
		this._overlayDrawn = false;
		this.killFeed = [];
		this.roundHistory = [];
		this.raycaster = THREE ? new THREE.Raycaster() : null;
		this.tmpA = THREE ? new THREE.Vector3() : null;
		this.tmpB = THREE ? new THREE.Vector3() : null;
		this.tmpC = THREE ? new THREE.Vector3() : null;
		this.menuT = 0;
		this.radarTimer = 0;
		this.now = 0;
		this.lastTime = 0;
		this.fps = 0;
		this.fpsFrames = 0;
		this.fpsAccum = 0;
		this.reduceMotion = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
		this.isTouch = !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches) ||
			(('ontouchstart' in global) && (global.navigator.maxTouchPoints || 0) > 0);
		this.supportsLock = 'pointerLockElement' in doc && !!this.host.querySelector('[data-csr-canvas]').requestPointerLock;

		this.player = {
			x: C.PLAYER_SPAWN ? C.PLAYER_SPAWN.x : 0,
			z: C.PLAYER_SPAWN ? C.PLAYER_SPAWN.z : 31,
			feetY: 0, vy: 0, yaw: 0, pitch: 0,
			eye: 1.62, eyeTarget: 1.62, height: 1.78,
			alive: true, health: 100, armor: 0, onGround: true,
			speed: 0, vx: 0, vz: 0, bobPhase: 0, stepTimer: 0,
			deathRoll: 0, deathT: 0, damageContributors: {}
		};
		this.input = {
			forward: 0, strafe: 0, fire: false, defuse: false,
			jumpQueued: false, crouch: false,
			touchMoveX: 0, touchMoveY: 0, touchCrouch: false
		};
		this.keys = { w: false, a: false, s: false, d: false, shift: false, ctrl: false, space: false };
		this.recoilState = C && C.createRecoilState ? C.createRecoilState('usp') : {
			weaponId: 'usp', shotsFired: 0, sprayIndex: 0,
			aimPunchPitch: 0, aimPunchYaw: 0, viewPunchPitch: 0, viewPunchYaw: 0,
			fireInaccuracy: 0, landInaccuracy: 0, lastShotAt: 0
		};
		this.recoilPitch = 0;
		this.recoilYaw = 0;
		this.weaponClimb = 0;
		this.weaponRoll = 0;
		this.shake = 0;
		this.swayX = 0;
		this.swayY = 0;
		this.weaponKick = 0;
		this.weaponKickRot = 0;
		this.reloading = false;
		this.reloadEnd = 0;
		this.reloadStart = 0;
		this.switching = 0;
		this.switchTo = null;
		this.nextFire = 0;
		this.semiQueued = false;
		this.currentWeapon = 'usp';
		this.currentSlot = 'secondary';
		this.loadout = { primary: null, secondary: 'usp', melee: 'knife', equipment: null };
		this.ammo = {};
		this.grenades = {};
		this.selectedGrenade = null;
		this.grenadeIndex = 0;
		this.thrown = [];
		this.smokes = [];
		this.fires = [];
		this.decoys = [];
		this.playerFlashUntil = 0;
		this.grenadeThrowAt = 0;
		this.scoped = false;
		this.scopeT = 0;
		this.sniperRescope = false;
		this.sniperScopeAt = 0;
		this.sniperWeapon = null;
		this.flashUntil = 0;
		this.resultTimer = 0;
		this.resultReward = 0;
		this.deathTimer = 0;
		this.buyOpen = false;
		this.controlsFrom = 'menu';
		this.scoreboardOpen = false;
		this.gameTime = 0;
		this.spectatorMode = false;
		this.specFollow = null;
		this.specCam = null;
		this._specLookInit = false;
	}

	RangeGame.prototype.init = function () {
		var self = this;
		this.el = this.cacheEls();
		this.sound = new C.SoundEngine();
		this.sound.volume = clamp(Number(this.settings.volume), 0, 1);
		this.sound.muted = !!this.settings.muted;
		this.bindUI();

		if (!this.createRenderer()) return;
		try {
			this.createWorld();
			this.createView();
			this.applyQuality(this.settings.quality, true);
			this.buildRadarBase();
			this.drawMapPreview();
			this.syncSettingsUI();
			this.updateMenuStats();
			this.resetMatch();
			this.showMenu();
			this.applyLanguage();
			this.loadingDone();
			this.beginLoop();
		} catch (err) {
			console.error('[dust range] boot failed', err);
			this.fail('BOOT FAILED — ' + (err && err.message ? err.message : 'unknown error'));
		}
	};

	RangeGame.prototype.cacheEls = function () {
		var h = this.host;
		var e = {
			canvas: $(h, 'canvas'),
			loading: $(h, 'loading'),
			loadingHint: $(h, 'loading-hint'),
			menu: $(h, 'menu'),
			team: $(h, 'team'),
			joinCt: $(h, 'join-ct'),
			joinT: $(h, 'join-t'),
			joinSpec: $(h, 'join-spec'),
			sharedKills: $(h, 'sharedkills'),
			spectator: $(h, 'spectator'),
			spectatorMode: $(h, 'spectator-mode'),
			spectatorInfo: $(h, 'spectator-info'),
			spectatorTier: $(h, 'spectator-tier'),
			spectatorRole: $(h, 'spectator-role'),
			spectatorAction: $(h, 'spectator-action'),
			spectatorStrat: $(h, 'spectator-strat'),
			spectatorUtil: $(h, 'spectator-util'),
			spectatorMoney: $(h, 'spectator-money'),
			callout: $(h, 'callout'),
			teamBack: $(h, 'team-back'),
			deploy: $(h, 'deploy'),
			menuExit: $(h, 'menu-exit'),
			openControls: $(h, 'open-controls'),
			openSettings: $(h, 'open-settings'),
			settingsPanel: $(h, 'settings-panel'),
			mapPreview: $(h, 'map-preview'),
			menuHostiles: $(h, 'menu-hostiles'),
			language: $(h, 'language'),
			practice: $(h, 'practice'),
			practiceHud: $(h, 'practice-hud'),
			practiceScore: $(h, 'practice-score'),
			practiceHits: $(h, 'practice-hits'),
			practiceAcc: $(h, 'practice-acc'),
			practiceTargets: $(h, 'practice-targets'),
			difficultyAlly: $(h, 'difficulty-ally'),
			difficultyEnemy: $(h, 'difficulty-enemy'),
			difficultyAllyDesc: $(h, 'difficulty-ally-desc'),
			difficultyEnemyDesc: $(h, 'difficulty-enemy-desc'),
			quality: $(h, 'quality'),
			sens: $(h, 'sens'),
			sensValue: $(h, 'sens-value'),
			vol: $(h, 'vol'),
			volValue: $(h, 'vol-value'),
			best: $(h, 'best'),
			bestRounds: $(h, 'best-rounds'),
			bestKills: $(h, 'best-kills'),
			hud: $(h, 'hud'),
			radar: $(h, 'radar'),
			roundTimer: $(h, 'round-timer'),
			roundNo: $(h, 'round-no'),
			roundWord: $(h, 'round-word'),
			scoreCt: $(h, 'score-ct'),
			scoreT: $(h, 'score-t'),
			phaseLabel: $(h, 'phase-label'),
			pips: $(h, 'pips'),
			hostiles: $(h, 'hostiles'),
			hostileDots: $(h, 'hostile-dots'),
			hostileLabel: $(h, 'hostile-label'),
			allies: $(h, 'allies'),
			allyDots: $(h, 'ally-dots'),
			allyLabel: $(h, 'ally-label'),
			c4tag: $(h, 'c4tag'),
			kit: $(h, 'kit'),
			bombhud: $(h, 'bombhud'),
			bombTimer: $(h, 'bomb-timer'),
			bombSite: $(h, 'bomb-site'),
			bombBar: $(h, 'bomb-bar'),
			defuse: $(h, 'defuse'),
			defuseText: $(h, 'defuse-text'),
			defuseKitLabel: $(h, 'defuse-kit'),
			defuseBar: $(h, 'defuse-bar'),
			spectate: $(h, 'spectate'),
			spectateName: $(h, 'spectate-name'),
			spectateAlive: $(h, 'spectate-alive'),
			spectateHp: $(h, 'spectate-hp'),
			spectateAmmo: $(h, 'spectate-ammo'),
			spectateTier: $(h, 'spectate-tier'),
			spectateRole: $(h, 'spectate-role'),
			spectateAction: $(h, 'spectate-action'),
			contact: $(h, 'contact'),
			contactLabel: $(h, 'contact-label'),
			contactNote: $(h, 'contact-note'),
			killfeed: $(h, 'killfeed'),
			crosshair: $(h, 'crosshair'),
			hitmarker: $(h, 'hitmarker'),
			headshot: $(h, 'headshot'),
			headshotBonus: $(h, 'headshot-bonus'),
			deathcam: $(h, 'deathcam'),
			killer: $(h, 'killer'),
			deathType: $(h, 'death-type'),
			killerWeapon: $(h, 'killer-weapon'),
			deathTimerEl: $(h, 'death-timer'),
			dmgdir: $(h, 'dmgdir'),
			scope: $(h, 'scope'),
			scopeLabel: $(h, 'scope-label'),
			health: $(h, 'health'),
			healthbar: $(h, 'healthbar'),
			armor: $(h, 'armor'),
			money: $(h, 'money'),
			slot: $(h, 'slot'),
			weapon: $(h, 'weapon'),
			ammo: $(h, 'ammo'),
			reserve: $(h, 'reserve'),
			slotInds: [$(h, 'slot-ind'), h.querySelectorAll('[data-csr-slot-ind]')],
			announce: $(h, 'announce'),
			hintbar: $(h, 'hintbar'),
			useHint: $(h, 'use-hint'),
			buyhint: $(h, 'buyhint'),
			pickup: $(h, 'pickup'),
			pickupName: $(h, 'pickup-name'),
			pickupAmmo: $(h, 'pickup-ammo'),
			pickupHint: $(h, 'pickup-hint'),
			debug: $(h, 'debug'),
			flash: $(h, 'flash'),
			blind: $(h, 'blind'),
			utils: $(h, 'utils'),
			damage: $(h, 'damage'),
			toast: $(h, 'toast'),
			touch: $(h, 'touch'),
			stick: $(h, 'stick'),
			touchFire: $(h, 'touch-fire'),
			touchReload: $(h, 'touch-reload'),
			touchJump: $(h, 'touch-jump'),
			touchCrouch: $(h, 'touch-crouch'),
			touchUse: $(h, 'touch-use'),
			touchBuy: $(h, 'touch-buy'),
			touchPause: $(h, 'touch-pause'),
			touchScore: $(h, 'touch-score'),
			scoreClose: $(h, 'score-close'),
			buy: $(h, 'buy'),
			buyGrid: $(h, 'buy-grid'),
			buyMoney: $(h, 'buy-money'),
			buyKicker: $(h, 'buy-kicker'),
			buyTitle: $(h, 'buy-title'),
			buyNote: $(h, 'buy-note'),
			pause: $(h, 'pause'),
			resume: $(h, 'resume'),
			pauseControls: $(h, 'pause-controls'),
			pauseMute: $(h, 'pause-mute'),
			pauseExit: $(h, 'exit'),
			pauseRound: $(h, 'pause-round'),
			pauseKills: $(h, 'pause-kills'),
			pauseScore: $(h, 'pause-score'),
			result: $(h, 'result'),
			resultPanel: $(h, 'result-panel'),
			resultKicker: $(h, 'result-kicker'),
			resultTitle: $(h, 'result-title'),
			resultReason: $(h, 'result-reason'),
			resultScore: $(h, 'result-score'),
			resultKills: $(h, 'result-kills'),
			resultHs: $(h, 'result-hs'),
			resultAcc: $(h, 'result-acc'),
			resultReward: $(h, 'result-reward'),
			resultNext: $(h, 'result-next'),
			resultSkip: $(h, 'result-skip'),
			banner: $(h, 'banner'),
			bannerKicker: $(h, 'banner-kicker'),
			bannerTitle: $(h, 'banner-title'),
			bannerReason: $(h, 'banner-reason'),
			bannerScore: $(h, 'banner-score'),
			bannerReward: $(h, 'banner-reward'),
			bannerNext: $(h, 'banner-next'),
			scoreboard: $(h, 'scoreboard'),
			boardRound: $(h, 'board-round'),
			boardCt: $(h, 'board-ct'),
			boardT: $(h, 'board-t'),
			boardCtRows: $(h, 'board-ct-rows'),
			boardTRows: $(h, 'board-t-rows'),
			controls: $(h, 'controls'),
			match: $(h, 'match'),
			matchPanel: $(h, 'match-panel'),
			matchTitle: $(h, 'match-title'),
			matchCopy: $(h, 'match-copy'),
			matchCt: $(h, 'match-ct'),
			matchT: $(h, 'match-t'),
			matchRounds: $(h, 'match-rounds'),
			matchKills: $(h, 'match-kills'),
			matchHs: $(h, 'match-hs'),
			matchAcc: $(h, 'match-acc'),
			again: $(h, 'again'),
			matchExit: $(h, 'exit-match'),
			matchExitFallback: null,
			rotate: $(h, 'rotate')
		};
		e.buyCloses = $$(h, 'buy-close');
		e.controlsCloses = $$(h, 'controls-close');
		e.deploy = e.deploy || h.querySelector('[data-csr-deploy]');
		e.menuExit = e.menuExit || h.querySelector('[data-csr-menu-exit]');
		e.again = e.again || h.querySelector('[data-csr-again]');
		e.matchExit = e.matchExit || h.querySelector('[data-csr-exit-match]');
		e.pauseExit = e.pauseExit || h.querySelector('[data-csr-exit]');
		e.touchScope = h.querySelector('[data-csr-touch-scope]');
		e.touchGrenade = h.querySelector('[data-csr-touch-grenade]');
		return e;
	};

	RangeGame.prototype.on = function (target, type, fn, opts) {
		if (!target) return;
		target.addEventListener(type, fn, opts);
		this.listeners.push([target, type, fn, opts]);
	};
	RangeGame.prototype.offAll = function () {
		this.listeners.forEach(function (l) {
			try { l[0].removeEventListener(l[1], l[2], l[3]); } catch (e) { /* ignore */ }
		});
		this.listeners.length = 0;
	};

	/* ======================================================================
	   UI wiring
	   ====================================================================== */
	RangeGame.prototype.bindUI = function () {
		var self = this;
		var e = this.el;

		this.on(e.deploy, 'click', function () { self.openTeamSelect(); });
		this.on(e.joinCt, 'click', function () { self.chooseTeam('CT'); });
		this.on(e.joinT, 'click', function () { self.chooseTeam('T'); });
		if (e.joinSpec) this.on(e.joinSpec, 'click', function () { self.chooseSpectate(); });
		this.on(e.teamBack, 'click', function () { self.closeTeamSelect(); });
		this.on(e.practice, 'click', function () { self.startPractice(); });
		this.on(e.menuExit, 'click', function () { self.exitToGames(); });
		this.on(e.openControls, 'click', function () { self.openControls('menu'); });
		this.on(e.openSettings, 'click', function () {
			if (!e.settingsPanel) return;
			e.settingsPanel.scrollIntoView({ behavior: self.reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
			e.settingsPanel.classList.add('is-pulse');
			setTimeout(function () { e.settingsPanel.classList.remove('is-pulse'); }, 700);
		});

		[['difficultyAlly', e.difficultyAlly], ['difficultyEnemy', e.difficultyEnemy]].forEach(function (pair) {
			var key = pair[0], host = pair[1];
			if (!host) return;
			host.addEventListener('click', function (ev) {
				var b = ev.target.closest ? ev.target.closest('button[data-value]') : null;
				if (!b) return;
				self.settings[key] = normalizeTier(b.getAttribute('data-value'));
				self.syncSettingsUI();
				self.saveSettings();
			});
		});
		if (e.quality) {
			e.quality.addEventListener('click', function (ev) {
				var b = ev.target.closest ? ev.target.closest('button[data-value]') : null;
				if (!b) return;
				self.settings.quality = b.getAttribute('data-value');
				self.syncSettingsUI();
				self.saveSettings();
				self.applyQuality(self.settings.quality);
			});
		}
		if (e.sens) {
			e.sens.addEventListener('input', function () {
				self.settings.sens = Number(e.sens.value) || 1;
				if (e.sensValue) text(e.sensValue, self.settings.sens.toFixed(2));
				self.saveSettings();
			});
		}
		if (e.vol) {
			e.vol.addEventListener('input', function () {
				self.settings.volume = Number(e.vol.value);
				if (e.volValue) text(e.volValue, Math.round(self.settings.volume * 100) + '%');
				self.sound.ensure();
				self.sound.setVolume(self.settings.volume);
				self.saveSettings();
			});
		}

		/* close buttons (there are two in the buy overlay) */
		e.buyCloses.forEach(function (b) { self.on(b, 'click', function () { self.closeBuy(); }); });
		e.controlsCloses.forEach(function (b) { self.on(b, 'click', function () { self.closeControls(); }); });
		this.on(e.buyhint, 'click', function () { if (!self.buyOpen) self.openBuy(); });
		this.on(e.pickup, 'click', function () { self.pickupNearest(); });
		this.on(e.scoreClose, 'click', function () { self.closeScoreboard(); });

		if (e.buyGrid) {
			e.buyGrid.addEventListener('click', function (ev) {
				var item = ev.target.closest ? ev.target.closest('[data-buy-id]') : null;
				if (!item) return;
				self.buyItem(item.getAttribute('data-buy-id'));
			});
		}

		this.on(e.resume, 'click', function () { self.resume(); });
		this.on(e.pauseControls, 'click', function () { self.openControls('pause'); });
		this.on(e.pauseMute, 'click', function () { self.toggleMute(); });
		this.on(e.pauseExit, 'click', function () { self.exitToGames(); });
		this.on(e.resultSkip, 'click', function () { self.nextRound(true); });
		this.on(e.banner, 'click', function () { if (self.state === 'roundover') self.nextRound(true); });
		this.on(e.again, 'click', function () { self.playAgain(); });
		this.on(e.matchExit, 'click', function () { self.exitToGames(); });

		this.on(e.canvas, 'click', function () {
			if (self.state === 'playing' && !self.isTouch && !self.locked) self.requestLock();
		});
		this.on(e.canvas, 'contextmenu', function (ev) { ev.preventDefault(); });
		this.on(e.canvas, 'mousedown', function (ev) { self.onCanvasMouseDown(ev); });
		this.on(e.canvas, 'wheel', function (ev) { self.onWheel(ev); }, { passive: false });

		this.on(doc, 'mousemove', function (ev) { self.onMouseMove(ev); });
		this.on(doc, 'mouseup', function (ev) { self.onMouseUp(ev); });
		this.on(doc, 'pointerlockchange', function () { self.onPointerLockChange(); });
		this.on(doc, 'pointerlockerror', function () {
			self.enableFallbackLook();
		});
		this.on(global, 'keydown', function (ev) { self.onKeyDown(ev); }, true);
		this.on(global, 'keyup', function (ev) { self.onKeyUp(ev); }, true);
		this.on(global, 'resize', function () { self.onResize(); });
		this.on(global, 'blur', function () { if (self.state === 'playing') self.pause(); });
		this.on(doc, 'visibilitychange', function () {
			if (doc.hidden && self.state === 'playing') self.pause();
		});
		if (e.language) {
			this.on(e.language, 'change', function () {
				var loc = e.language.value;
				if (global.i18n && typeof global.i18n.setLocale === 'function') {
					global.i18n.setLocale(loc).then(function () { self.applyLanguage(); }, function () {
						if (global.CSRangeI18n) global.CSRangeI18n.setLocale(loc);
						self.applyLanguage();
					});
				} else if (global.CSRangeI18n) {
					global.CSRangeI18n.setLocale(loc);
					self.applyLanguage();
				}
			});
		}
		this.on(doc, 'i18n:applied', function () { self.applyLanguage(); });
		if (this.isTouch) this.setupTouch();
	};

	RangeGame.prototype.syncSettingsUI = function () {
		var s = this.settings;
		var e = this.el;
		s.difficultyAlly = normalizeTier(s.difficultyAlly);
		s.difficultyEnemy = normalizeTier(s.difficultyEnemy);
		[['difficultyAlly', e.difficultyAlly, e.difficultyAllyDesc], ['difficultyEnemy', e.difficultyEnemy, e.difficultyEnemyDesc]].forEach(function (triple) {
			var key = triple[0], host = triple[1], desc = triple[2];
			if (host) {
				Array.prototype.forEach.call(host.querySelectorAll('button'), function (b) {
					b.classList.toggle('is-active', normalizeTier(b.getAttribute('data-value')) === s[key]);
				});
			}
			if (desc) {
				var meta = getTierMeta(s[key]);
				var lbl = this.tr(meta.label || s[key].toUpperCase());
				var sum = meta.summary ? this.tr(meta.summary) : '';
				desc.textContent = sum ? (lbl + ' — ' + sum) : lbl;
			}
		}, this);
		if (e.quality) {
			Array.prototype.forEach.call(e.quality.querySelectorAll('button'), function (b) {
				b.classList.toggle('is-active', b.getAttribute('data-value') === s.quality);
			});
		}
		if (e.sens) e.sens.value = String(s.sens);
		if (e.sensValue) text(e.sensValue, Number(s.sens).toFixed(2));
		if (e.vol) e.vol.value = String(s.volume);
		if (e.volValue) text(e.volValue, Math.round(Number(s.volume) * 100) + '%');
		if (e.menuHostiles) text(e.menuHostiles, '5 v 5');
	};

	RangeGame.prototype.saveSettings = function () {
		saveJSON(SETTINGS_KEY, this.settings);
	};

	RangeGame.prototype.updateMenuStats = function () {
		var r = this.records;
		if (this.el.best) text(this.el.best, r.bestWins ? r.bestWins + ' WINS' : '—');
		if (this.el.bestRounds) text(this.el.bestRounds, String(r.totalRounds || r.bestRounds || 0));
		if (this.el.bestKills) text(this.el.bestKills, String(r.bestKills || 0));
	};

	RangeGame.prototype.loadingDone = function () {
		var self = this;
		if (this.el.loading) {
			this.el.loading.classList.add('is-done');
			setTimeout(function () {
				if (self.el.loading) self.el.loading.hidden = true;
			}, 520);
		}
	};

	RangeGame.prototype.showMenu = function () {
		this.clearPractice();
		this.clearSharedKills();
		this.spectatorMode = false;
		this.specFollow = null;
		if (this.el.hud) this.el.hud.classList.remove('is-spectator');
		if (this.el.spectator) this.el.spectator.hidden = true;
		this.state = 'menu';
		doc.documentElement.classList.add('csr-lock');
		if (this.el.hud) this.el.hud.hidden = true;
		if (this.el.menu) this.el.menu.hidden = false;
		if (this.el.team) this.el.team.hidden = true;
		if (this.el.banner) this.el.banner.hidden = true;
		this.hideOverlays();
		if (this.el.loading) this.el.loading.hidden = true;
		this.releaseLock(true);
	};

	RangeGame.prototype.openTeamSelect = function () {
		if (!this.renderer) return;
		this.hideMenu();
		this.state = 'menu';
		if (this.el.team) this.el.team.hidden = false;
		if (this.el.loading) this.el.loading.hidden = true;
		this.releaseLock(true);
	};

	RangeGame.prototype.closeTeamSelect = function () {
		if (this.el.team) this.el.team.hidden = true;
		if (this.el.menu) this.el.menu.hidden = false;
		this.state = 'menu';
	};

	RangeGame.prototype.chooseTeam = function (team) {
		this.spectatorMode = false;
		this.specFollow = null;
		this.playerTeam = team === 'T' ? 'T' : 'CT';
		this.enemyTeam = this.playerTeam === 'CT' ? 'T' : 'CT';
		this.pendingTeam = this.playerTeam;
		if (this.el.team) this.el.team.hidden = true;
		this.startMatch();
	};

	RangeGame.prototype.chooseSpectate = function () {
		this.spectatorMode = true;
		this.specFollow = null;
		this.playerTeam = 'CT';
		this.enemyTeam = 'T';
		this.pendingTeam = 'SPEC';
		this.specCam = { x: 0, y: 18, z: 18, yaw: 0, pitch: -0.22 };
		this._specLookInit = false;
		if (this.el.team) this.el.team.hidden = true;
		if (this.fallbackLook) this.toast('Spectator free look: drag to look; E or click a robot to watch.');
		this.startMatch();
	};

	RangeGame.prototype.hideMenu = function () {
		if (this.el.menu) this.el.menu.hidden = true;
	};

	RangeGame.prototype.hideOverlays = function () {
		var e = this.el;
		[e.buy, e.pause, e.result, e.scoreboard, e.controls, e.match, e.team, e.banner].forEach(function (n) {
			if (n) n.hidden = true;
		});
	};

	RangeGame.prototype.fail = function (message) {
		this.state = 'error';
		if (this.el.loadingHint) text(this.el.loadingHint, message);
		if (this.el.loading) {
			this.el.loading.hidden = false;
			this.el.loading.classList.remove('is-done');
			var btn = doc.createElement('a');
			btn.href = '#/games';
			btn.setAttribute('data-route', 'games');
			btn.className = 'csr-btn csr-btn--sm';
			btn.style.marginTop = '18px';
			btn.textContent = 'BACK TO GAMES';
			this.el.loading.appendChild(btn);
		}
	};

	/* ======================================================================
	   renderer / scenes
	   ====================================================================== */
	RangeGame.prototype.createRenderer = function () {
		if (!THREE || !C) {
			this.fail('THREE.JS OR GAME CONTENT FAILED TO LOAD');
			return false;
		}
		try {
			this.renderer = new THREE.WebGLRenderer({
				canvas: this.el.canvas,
				antialias: true,
				alpha: false,
				powerPreference: 'high-performance',
				stencil: false
			});
		} catch (err) {
			this.fail('WEBGL IS NOT AVAILABLE IN THIS BROWSER');
			return false;
		}
		this.renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.5));
		this.renderer.outputColorSpace = THREE.SRGBColorSpace;
		this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
		this.renderer.toneMappingExposure = 1.06;
		this.renderer.shadowMap.enabled = true;
		this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		this.renderer.autoClear = false;

		var w = global.innerWidth, h = global.innerHeight;
		this.scene = new THREE.Scene();
		this.camera = new THREE.PerspectiveCamera(74, w / h, 0.035, 420);
		this.camera.rotation.order = 'YXZ';
		this.menuCamera = new THREE.PerspectiveCamera(55, w / h, 0.08, 520);
		this.renderer.setSize(w, h, false);
		this.el.canvas.tabIndex = -1;
		return true;
	};

	RangeGame.prototype.hardenMapRendering = function () {
		var w = this.world;
		if (!w) return;
		/* Enforce opaque depth-writing state on all solid Dust 2 map materials */
		if (w.materials) {
			Object.keys(w.materials).forEach(function (k) {
				var m = w.materials[k];
				if (!m) return;
				m.transparent = false;
				m.opacity = 1;
				m.depthWrite = true;
				m.depthTest = true;
				m.needsUpdate = true;
			});
		}
		/* Refresh bounds & disable frustum culling on merged static map geometry
		   so turning the camera can never pop out an entire wall/floor batch. */
		function hardenList(list, disableCull) {
			if (!Array.isArray(list)) return;
			for (var i = 0; i < list.length; i++) {
				var obj = list[i];
				if (!obj) continue;
				obj.traverse(function (node) {
					if (!node.isMesh) return;
					if (node.geometry) {
						node.geometry.computeBoundingBox();
						node.geometry.computeBoundingSphere();
					}
					if (disableCull) node.frustumCulled = false;
					var mat = node.material;
					if (mat && !mat.transparent) {
						mat.depthWrite = true;
						mat.depthTest = true;
					}
				});
			}
		}
		hardenList(w.meshes, true);
		hardenList(w.deco, false);
		if (w.ground) {
			if (w.ground.geometry) {
				w.ground.geometry.computeBoundingBox();
				w.ground.geometry.computeBoundingSphere();
			}
			w.ground.frustumCulled = false;
			if (w.ground.material) {
				w.ground.material.transparent = false;
				w.ground.material.opacity = 1;
				w.ground.material.depthWrite = true;
				w.ground.material.depthTest = true;
			}
		}
	};

	RangeGame.prototype.createWorld = function () {
		var self = this;
		this.tex = C.makeTextures(this.renderer);
		this.world = C.createMap(this.scene, this.tex, this.renderer);
		this.hardenMapRendering();
		this.nav = C.buildNav(this.world, this.world.bounds, 0.42);
		this.hitWorld = this.world.meshes.slice();
		this.ensureBotAI();
		if (C.buildPlayerBody) {
			this.playerBody = C.buildPlayerBody();
			this.playerBody.visible = false;
			this.scene.add(this.playerBody);
		}
		this.fxGroup = new THREE.Group();
		this.scene.add(this.fxGroup);
		this.decalGroup = new THREE.Group();
		this.scene.add(this.decalGroup);
		this.decalIndex = 0;
		this.tracerIndex = 0;
		this.sparkIndex = 0;
		this.shellIndex = 0;

		/* shared geometry for shells */
		this.shellGeo = new THREE.BoxGeometry(0.018, 0.018, 0.045);
		this.shellMat = new THREE.MeshStandardMaterial({ color: 0xc8a14f, roughness: 0.35, metalness: 0.9 });
		for (var i = 0; i < 18; i++) {
			var shell = new THREE.Mesh(this.shellGeo, this.shellMat);
			shell.visible = false;
			shell.castShadow = false;
			this.scene.add(shell);
			this.shells.push({ mesh: shell, life: 0, vx: 0, vy: 0, vz: 0, spin: 0 });
		}
		/* decal pool (90 decals so a full 30-round AK spray pattern stays visible on walls) */
		var decalMat = new THREE.MeshBasicMaterial({
			map: this.tex.hole, transparent: true, opacity: 0.94,
			depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4
		});
		for (var d = 0; d < 90; d++) {
			var dec = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.13), decalMat);
			dec.visible = false;
			this.decalGroup.add(dec);
			this.decals.push(dec);
		}
		this.updateMenuCamera(0);
	};

	RangeGame.prototype.createView = function () {
		var w = global.innerWidth, h = global.innerHeight;
		this.viewScene = new THREE.Scene();
		this.viewCamera = new THREE.PerspectiveCamera(62, w / h, 0.01, 12);
		this.viewScene.add(new THREE.HemisphereLight(0xfff1da, 0x5a5248, 2.2));
		this.viewScene.add(new THREE.AmbientLight(0xfff6e8, 1.15));
		var key = new THREE.DirectionalLight(0xfff2dd, 2.8);
		key.position.set(-1.4, 2.4, 1.2);
		this.viewScene.add(key);
		var rim = new THREE.DirectionalLight(0xb9d2ec, 0.8);
		rim.position.set(1.6, 0.2, -1);
		this.viewScene.add(rim);
		this.flashLight = new THREE.PointLight(0xffb060, 0, 2.4, 2);
		this.viewScene.add(this.flashLight);

		this.viewWeapons = C.buildViewWeapons();
		this.weaponBase = {};
		var self = this;
		Object.keys(this.viewWeapons).forEach(function (id) {
			var m = self.viewWeapons[id];
			m.group.visible = false;
			/* Camera-space rig: the gun sits low and right, yawed toward the
			   centre so the side of the receiver and the muzzle are readable. */
			/* Camera-space rigs keep the weapon readable without filling the
			   lower-right quadrant. The models are detailed enough that they can
			   sit a little further away than the old blockout guns. */
			var pistolRig = { s: 0.35, x: 0.18, y: -0.23, z: -0.62, ry: 0.11, rx: 0.05, rz: 0.012 };
			var longRig = { s: 0.29, x: 0.19, y: -0.27, z: -0.65, ry: 0.09, rx: 0.06, rz: 0.008 };
			var sniperRig = { s: 0.27, x: 0.19, y: -0.26, z: -0.67, ry: 0.09, rx: 0.06, rz: 0.008 };
			var smgRig = { s: 0.32, x: 0.18, y: -0.25, z: -0.63, ry: 0.1, rx: 0.05, rz: 0.008 };
			var mgRig = { s: 0.28, x: 0.19, y: -0.27, z: -0.66, ry: 0.09, rx: 0.06, rz: 0.008 };
			var grenadeRig = { s: 0.4, x: 0.17, y: -0.22, z: -0.58, ry: 0.16, rx: 0.06, rz: 0.025 };
			var rigMap = {
				usp: pistolRig, glock: pistolRig, p2000: pistolRig, p250: pistolRig,
				deagle: pistolRig, r8: pistolRig, fiveseven: pistolRig, tec9: pistolRig,
				cz75: pistolRig, dualies: { s: 0.36, x: 0.18, y: -0.23, z: -0.62, ry: 0.1, rx: 0.05, rz: 0.012 },
				mac10: smgRig, mp9: smgRig, mp7: smgRig, mp5sd: smgRig, ump45: smgRig, p90: smgRig, bizon: smgRig,
				ak47: longRig, m4a4: longRig, m4a1s: longRig, galil: longRig, famas: longRig, sg553: longRig, aug: longRig,
				awp: sniperRig, ssg08: sniperRig, scar20: sniperRig, g3sg1: sniperRig,
				nova: longRig, xm1014: longRig, mag7: smgRig, sawedoff: smgRig,
				m249: mgRig, negev: mgRig, zeus: pistolRig, knife: { s: 0.38, x: 0.17, y: -0.22, z: -0.58, ry: 0.16, rx: 0.05, rz: 0.03 },
				he: grenadeRig, flash: grenadeRig, smoke: grenadeRig, molotov: grenadeRig, decoy: grenadeRig
			};
			var isUtility = !!(C.UTILITIES && C.UTILITIES[id]);
			var rig = rigMap[id] || (isUtility ? grenadeRig : longRig);
			if (rig) {
				m.group.scale.setScalar(rig.s);
				m.group.position.set(rig.x, rig.y, rig.z);
				m.group.rotation.set(rig.rx, rig.ry, rig.rz);
			} else {
				m.group.scale.setScalar(0.52);
			}
			self.weaponBase[id] = {
				pos: m.group.position.clone(),
				rot: m.group.rotation.clone(),
				scale: m.group.scale.x
			};
			self.viewScene.add(m.group);
		});
		this.flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({
			map: this.tex.glow, color: 0xffd07a, transparent: true,
			blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false
		}));
		this.flashSprite.scale.set(0.34, 0.34, 1);
		this.flashSprite.visible = false;
		this.flashSprite.renderOrder = 10;
		this.viewScene.add(this.flashSprite);

		this.equipWeapon('usp', true);
	};

	RangeGame.prototype.applyQuality = function (q, initial) {
		if (!this.renderer) return;
		var dpr = Math.min(global.devicePixelRatio || 1, q === 'high' ? 2 : q === 'balanced' ? 1.4 : 1);
		this.renderer.setPixelRatio(dpr);
		var shadows = q !== 'low';
		this.renderer.shadowMap.enabled = shadows;
		if (this.world && this.world.lights) {
			var sun = this.world.lights.sun;
			sun.castShadow = shadows;
			var size = q === 'high' ? 2048 : 1024;
			sun.shadow.mapSize.set(size, size);
			if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
			this.renderer.shadowMap.needsUpdate = true;
		}
		this.onResize();
	};

	RangeGame.prototype.onResize = function () {
		if (!this.renderer) return;
		this._overlayDrawn = false;
		var w = global.innerWidth || this.host.clientWidth || 1280;
		var h = global.innerHeight || this.host.clientHeight || 720;
		this.renderer.setSize(w, h, false);
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		this.menuCamera.aspect = w / h;
		this.menuCamera.updateProjectionMatrix();
		if (this.viewCamera) {
			this.viewCamera.aspect = w / h;
			this.viewCamera.updateProjectionMatrix();
		}
	};

	/* ======================================================================
	   menu camera + map preview / radar
	   ====================================================================== */
	RangeGame.prototype.updateMenuCamera = function (dt) {
		if (!this.menuCamera) return;
		this.menuT += dt;
		var t = this.menuT * 0.035 + 0.6;
		var radius = 33;
		var cam = this.menuCamera;
		cam.position.set(Math.cos(t) * radius, 13.2 + Math.sin(this.menuT * 0.22) * 0.5, Math.sin(t) * radius);
		cam.lookAt(0, 1.2, -2);
	};

	RangeGame.prototype.topDownLayout = function (w, h) {
		var bounds = this.world ? this.world.bounds : 38;
		var size = Math.min(w, h) - 16;
		var scale = size / (bounds * 2);
		return { size: size, scale: scale, ox: (w - size) / 2, oy: (h - size) / 2, bounds: bounds };
	};

	RangeGame.prototype.paintTopDown = function (ctx, w, h, detailed) {
		var lay = this.topDownLayout(w, h);
		var s = lay.scale, ox = lay.ox, oy = lay.oy, B = lay.bounds;
		function X(x) { return ox + (x + B) * s; }
		function Y(z) { return oy + (z + B) * s; }

		ctx.clearRect(0, 0, w, h);
		var bg = ctx.createLinearGradient(0, 0, 0, h);
		bg.addColorStop(0, '#0a1118');
		bg.addColorStop(1, '#06090c');
		ctx.fillStyle = bg;
		ctx.fillRect(0, 0, w, h);

		/* grid */
		ctx.strokeStyle = detailed ? 'rgba(215,162,74,0.09)' : 'rgba(215,162,74,0.07)';
		ctx.lineWidth = 1;
		for (var gx = -B; gx <= B; gx += 8) {
			ctx.beginPath(); ctx.moveTo(X(gx), Y(-B)); ctx.lineTo(X(gx), Y(B)); ctx.stroke();
			ctx.beginPath(); ctx.moveTo(X(-B), Y(gx)); ctx.lineTo(X(B), Y(gx)); ctx.stroke();
		}

		var world = this.world;
		var rad = world && world.radar;
		function drawPolyList(list, fill, stroke, lw) {
			if (!list || !list.length) return;
			for (var p = 0; p < list.length; p++) {
				var item = list[p];
				var pts = item.pts || item.points || item;
				if (Array.isArray(pts) && pts.length >= 3) {
					ctx.beginPath();
					for (var k = 0; k < pts.length; k++) {
						var pt = pts[k];
						var px = X(Array.isArray(pt) ? pt[0] : pt.x);
						var py = Y(Array.isArray(pt) ? pt[1] : pt.z);
						if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
					}
					ctx.closePath();
					if (fill) { ctx.fillStyle = typeof fill === 'function' ? fill(item) : fill; ctx.fill(); }
					if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
				} else if (item && item.x0 != null && item.z0 != null && item.x1 != null && item.z1 != null) {
					if (fill) { ctx.fillStyle = typeof fill === 'function' ? fill(item) : fill; ctx.fillRect(X(item.x0), Y(item.z0), (item.x1 - item.x0) * s, (item.z1 - item.z0) * s); }
					if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.strokeRect(X(item.x0), Y(item.z0), (item.x1 - item.x0) * s, (item.z1 - item.z0) * s); }
				}
			}
		}

		if (rad && (rad.floorPolygons || rad.floors)) {
			var floors = rad.floorPolygons || rad.floors;
			drawPolyList(floors, function (f) {
				var y = Number(f.y) || 0;
				var shade = clamp((y + 1.0) / 4.5, 0, 1);
				var r = Math.round(145 + shade * 68);
				var g = Math.round(122 + shade * 58);
				var b = Math.round(88 + shade * 42);
				return 'rgba(' + r + ',' + g + ',' + b + ',' + (detailed ? 0.42 : 0.36) + ')';
			}, detailed ? 'rgba(215,162,74,0.45)' : 'rgba(215,162,74,0.34)', detailed ? 1.1 : 0.9);
			if (rad.ramps && rad.ramps.length) {
				drawPolyList(rad.ramps, 'rgba(215,176,112,0.36)', 'rgba(235,198,128,0.5)', 0.9);
			}
			if (rad.upperPolygons && rad.upperPolygons.length) {
				drawPolyList(rad.upperPolygons, 'rgba(222,194,148,0.52)', 'rgba(242,202,126,0.75)', 1.2);
			}
			if (rad.doors && rad.doors.length) {
				drawPolyList(rad.doors, 'rgba(156,102,52,0.88)', 'rgba(235,186,110,0.85)', 1.1);
			}
		} else if (world && world.grid) {
			var grid = world.grid, GS = grid.size, gm = grid.min, cell = grid.cell || 1;
			var hasH = !!grid.heights;
			for (var gz = 0; gz < GS; gz++) {
				for (var gx = 0; gx < GS; gx++) {
					var idx = gz * GS + gx;
					if (!grid.cells[idx]) continue;
					if (hasH) {
						var sh = clamp((grid.heights[idx] + 0.5) / 3.8, 0, 1);
						ctx.fillStyle = 'rgba(' + Math.round(145 + sh * 65) + ',' + Math.round(124 + sh * 54) + ',' + Math.round(92 + sh * 38) + ',' + (detailed ? 0.42 : 0.36) + ')';
					} else {
						ctx.fillStyle = detailed ? 'rgba(196,168,124,0.34)' : 'rgba(186,160,120,0.30)';
					}
					ctx.fillRect(X(gm + gx * cell), Y(gm + gz * cell), cell * s + 0.4, cell * s + 0.4);
				}
			}
			/* crisp outline along every footprint edge */
			ctx.strokeStyle = detailed ? 'rgba(215,162,74,0.5)' : 'rgba(215,162,74,0.4)';
			ctx.lineWidth = detailed ? 1.2 : 1;
			ctx.beginPath();
			for (var oz = 0; oz < GS; oz++) {
				for (var ox = 0; ox < GS; ox++) {
					if (!grid.cells[oz * GS + ox]) continue;
					var wx0 = gm + ox * cell, wz0 = gm + oz * cell;
					if (ox === 0 || !grid.cells[oz * GS + ox - 1]) { ctx.moveTo(X(wx0), Y(wz0)); ctx.lineTo(X(wx0), Y(wz0 + cell)); }
					if (ox === GS - 1 || !grid.cells[oz * GS + ox + 1]) { ctx.moveTo(X(wx0 + cell), Y(wz0)); ctx.lineTo(X(wx0 + cell), Y(wz0 + cell)); }
					if (oz === 0 || !grid.cells[(oz - 1) * GS + ox]) { ctx.moveTo(X(wx0), Y(wz0)); ctx.lineTo(X(wx0 + cell), Y(wz0)); }
					if (oz === GS - 1 || !grid.cells[(oz + 1) * GS + ox]) { ctx.moveTo(X(wx0), Y(wz0 + cell)); ctx.lineTo(X(wx0 + cell), Y(wz0 + cell)); }
				}
			}
			ctx.stroke();
		}

		/* solid cover and building edges (respect elevation so overpasses don't black out CT spawn) */
		var cols = world ? world.colliders : [];
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			var hgt = c.maxY - c.minY;
			if (hgt < 0.35) continue;
			if (c.tag === 'floor' || c.tag === 'ramp' || c.tag === 'overpass' || c.tag === 'roof') continue;
			if (c.wallbang) {
				ctx.fillStyle = 'rgba(176,120,62,0.86)';
			} else {
				ctx.fillStyle = hgt > 2.6 ? 'rgba(6,10,13,0.78)' : hgt > 1.3 ? 'rgba(34,46,50,0.86)' : 'rgba(215,162,74,0.48)';
			}
			ctx.fillRect(X(c.minX), Y(c.minZ), Math.max(1, (c.maxX - c.minX) * s), Math.max(1, (c.maxZ - c.minZ) * s));
		}

		/* bomb sites */
		if (world && world.sites) {
			world.sites.forEach(function (site) {
				ctx.fillStyle = 'rgba(212,89,67,0.14)';
				ctx.strokeStyle = 'rgba(212,89,67,0.85)';
				ctx.lineWidth = detailed ? 2 : 1.3;
				ctx.beginPath();
				ctx.arc(X(site.x), Y(site.z), (site.r || 6) * s, 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
				ctx.fillStyle = 'rgba(235,105,82,0.95)';
				ctx.font = '700 ' + Math.max(11, Math.round(18 * s / 4.0)) + 'px Bahnschrift, Arial Narrow, sans-serif';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText(site.id, X(site.x), Y(site.z));
			});
		}

		/* spawn markers */
		if (world && world.spawns) {
			var ct = world.spawns.ct && world.spawns.ct[0];
			var t = world.spawns.t && world.spawns.t[0];
			if (ct) {
				ctx.fillStyle = 'rgba(111,159,216,0.92)';
				ctx.beginPath();
				ctx.arc(X(ct.x), Y(ct.z), 4.2, 0, Math.PI * 2);
				ctx.fill();
			}
			if (t) {
				ctx.fillStyle = 'rgba(217,164,65,0.92)';
				ctx.beginPath();
				ctx.arc(X(t.x), Y(t.z), 4.2, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		/* callouts on the large map card (major landmarks only to avoid overlap) */
		if (detailed && world && world.callouts) {
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = 'rgba(238,232,216,0.84)';
			ctx.font = '700 10px Bahnschrift, Arial Narrow, sans-serif';
			for (var k = 0; k < world.callouts.length; k++) {
				var co = world.callouts[k];
				if (!co.big) continue;
				ctx.fillText(co.name, X(co.x), Y(co.z));
			}
		}

		/* compass */
		ctx.fillStyle = 'rgba(232,226,212,0.45)';
		ctx.font = '9px Consolas, monospace';
		ctx.textAlign = 'center';
		ctx.fillText('N', X(0), Y(-B) - 4);
	};

	RangeGame.prototype.drawMapPreview = function () {
		var c = this.el.mapPreview;
		if (!c) return;
		var ctx = c.getContext('2d');
		this.paintTopDown(ctx, c.width, c.height, true);
		var dim = (this.world && this.world.bounds) ? (this.world.bounds * 2) : 88;
		ctx.fillStyle = 'rgba(232,226,212,0.38)';
		ctx.font = '9px Consolas, monospace';
		ctx.textAlign = 'right';
		ctx.fillText(dim + ' × ' + dim + ' M · CS2 DE_DUST2', c.width - 16, 24);
	};

	RangeGame.prototype.buildRadarBase = function () {
		var c = doc.createElement('canvas');
		c.width = this.el.radar ? this.el.radar.width : 360;
		c.height = this.el.radar ? this.el.radar.height : 360;
		this.radarBase = c;
		this.paintTopDown(c.getContext('2d'), c.width, c.height, false);
	};

	RangeGame.prototype.drawRadar = function () {
		var canvas = this.el.radar;
		if (!canvas || !this.radarBase) return;
		var ctx = canvas.getContext('2d');
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(this.radarBase, 0, 0);
		var lay = this.topDownLayout(canvas.width, canvas.height);
		var B = lay.bounds, s = lay.scale, ox = lay.ox, oy = lay.oy;
		var now = this.now;
		var px = ox + (this.player.x + B) * s;
		var py = oy + (this.player.z + B) * s;

		/* view cone */
		var coneX = px, coneY = py, coneYaw = this.player.yaw;
		if (this.spectatorMode) {
			var sc = this.specCam || { x: 0, z: 0, yaw: 0 };
			coneX = ox + ((this.specFollow ? this.specFollow.x : sc.x) + B) * s;
			coneY = oy + ((this.specFollow ? this.specFollow.z : sc.z) + B) * s;
			coneYaw = sc.yaw;
			ctx.save();
			ctx.translate(coneX, coneY);
			ctx.rotate(-coneYaw);
			var sgrad = ctx.createLinearGradient(0, 0, 0, -78);
			sgrad.addColorStop(0, 'rgba(215,162,74,0.28)');
			sgrad.addColorStop(1, 'rgba(215,162,74,0)');
			ctx.fillStyle = sgrad;
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(-42, -80);
			ctx.lineTo(42, -80);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
			ctx.strokeStyle = 'rgba(232,226,212,0.8)';
			ctx.lineWidth = 1;
			ctx.beginPath();
			ctx.arc(coneX, coneY, 2.6, 0, Math.PI * 2);
			ctx.stroke();
		} else if (this.player.alive) {
			ctx.save();
			ctx.translate(px, py);
			ctx.rotate(-this.player.yaw);
			var grad = ctx.createLinearGradient(0, 0, 0, -70);
			grad.addColorStop(0, 'rgba(232,226,212,0.22)');
			grad.addColorStop(1, 'rgba(232,226,212,0)');
			ctx.fillStyle = grad;
			ctx.beginPath();
			ctx.moveTo(0, 0);
			ctx.lineTo(-38, -72);
			ctx.lineTo(38, -72);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
		}

		/* Active smoke clouds & molotov fires on radar */
		if (this.smokes && this.smokes.length) {
			for (var smi = 0; smi < this.smokes.length; smi++) {
				var sm = this.smokes[smi];
				ctx.fillStyle = 'rgba(205,214,210,0.42)';
				ctx.strokeStyle = 'rgba(230,236,232,0.55)';
				ctx.lineWidth = 1;
				ctx.beginPath();
				ctx.arc(ox + (sm.x + B) * s, oy + (sm.z + B) * s, Math.max(4, sm.radius * s), 0, Math.PI * 2);
				ctx.fill();
				ctx.stroke();
			}
		}
		if (this.fires && this.fires.length) {
			for (var fi = 0; fi < this.fires.length; fi++) {
				var fr = this.fires[fi];
				ctx.fillStyle = 'rgba(255,112,48,0.38)';
				ctx.beginPath();
				ctx.arc(ox + (fr.x + B) * s, oy + (fr.z + B) * s, Math.max(3, fr.radius * s), 0, Math.PI * 2);
				ctx.fill();
			}
		}

		/* In a normal match only teammates are drawn; a spectator gets both
		   squads because there is no team to protect. */
		var refY = this.spectatorMode ? (this.specFollow ? (this.specFollow.y || 0) : 1.5) : (this.player.feetY || 0);
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (!b || (!b.alive && b.deathT > 0.8)) continue;
			if (!this.spectatorMode && b.team !== this.playerTeam) continue;
			var bx = ox + (b.x + B) * s;
			var by = oy + (b.z + B) * s;
			var dot = b.team === 'CT' ? '104,178,255' : '255,106,85';
			ctx.fillStyle = b.alive ? 'rgba(' + dot + ',0.95)' : 'rgba(' + dot + ',0.3)';
			ctx.beginPath();
			ctx.arc(bx, by, b.alive ? 3.2 : 2, 0, Math.PI * 2);
			ctx.fill();
			/* Elevation chevron if significantly above/below viewer */
			if (b.alive && !this.spectatorMode) {
				var dy = (b.y || 0) - refY;
				if (Math.abs(dy) > 1.2) {
					ctx.fillStyle = 'rgba(242,234,216,0.9)';
					ctx.beginPath();
					if (dy > 0) { ctx.moveTo(bx, by - 7); ctx.lineTo(bx - 3, by - 3.5); ctx.lineTo(bx + 3, by - 3.5); }
					else { ctx.moveTo(bx, by + 7); ctx.lineTo(bx - 3, by + 3.5); ctx.lineTo(bx + 3, by + 3.5); }
					ctx.closePath();
					ctx.fill();
				}
			}
			if (this.spectatorMode && b === this.specFollow) {
				ctx.strokeStyle = 'rgba(215,162,74,0.95)';
				ctx.lineWidth = 1.4;
				ctx.beginPath();
				ctx.arc(bx, by, 6.5, 0, Math.PI * 2);
				ctx.stroke();
			}
		}

		/* the objective */
		var bomb = this.bomb;
		if (bomb && (bomb.state === 'planted' || bomb.state === 'dropped')) {
			var mx = ox + (bomb.x + B) * s;
			var my = oy + (bomb.z + B) * s;
			var pulse = 0.5 + 0.5 * Math.sin(now * 0.012);
			ctx.fillStyle = bomb.state === 'planted' ? 'rgba(255,72,42,' + (0.55 + pulse * 0.45) + ')' : 'rgba(255,196,90,0.9)';
			ctx.fillRect(mx - 3.5, my - 3.5, 7, 7);
			ctx.strokeStyle = 'rgba(255,92,52,0.55)';
			ctx.lineWidth = 1;
			ctx.strokeRect(mx - 6, my - 6, 12, 12);
			if (bomb.state === 'planted') {
				ctx.font = '700 9px Consolas, monospace';
				ctx.textAlign = 'center';
				ctx.fillStyle = 'rgba(255,120,90,0.9)';
				ctx.fillText('C4', mx, my - 9);
			}
		}

		var alert = !this.spectatorMode && this.teamAlerts && this.teamAlerts[this.playerTeam];
		if (alert && now - alert.seenAt < 6000) {
			var ax = ox + (alert.x + B) * s;
			var ay = oy + (alert.z + B) * s;
			var pulse = 0.5 + 0.5 * Math.sin(now * 0.01);
			ctx.strokeStyle = 'rgba(255, 196, 90, ' + (0.35 + pulse * 0.45) + ')';
			ctx.lineWidth = 1.4;
			ctx.beginPath();
			ctx.arc(ax, ay, 6 + pulse * 5, 0, Math.PI * 2);
			ctx.stroke();
			ctx.fillStyle = 'rgba(255, 210, 122, 0.9)';
			ctx.beginPath();
			ctx.arc(ax, ay, 2.2, 0, Math.PI * 2);
			ctx.fill();
		}

		/* weapon drops */
		for (var di = 0; di < this.drops.length; di++) {
			var dr = this.drops[di];
			var dxp = ox + (dr.x + B) * s;
			var dzp = oy + (dr.z + B) * s;
			ctx.fillStyle = 'rgba(255,205,110,0.95)';
			ctx.fillRect(dxp - 2, dzp - 2, 4, 4);
			ctx.strokeStyle = 'rgba(255,205,110,0.3)';
			ctx.strokeRect(dxp - 4, dzp - 4, 8, 8);
		}

		/* player arrow */
		if (this.player.alive) {
			ctx.save();
			ctx.translate(px, py);
			ctx.rotate(-this.player.yaw);
			ctx.fillStyle = '#f2ead8';
			ctx.beginPath();
			ctx.moveTo(0, -7);
			ctx.lineTo(5, 5);
			ctx.lineTo(0, 2.5);
			ctx.lineTo(-5, 5);
			ctx.closePath();
			ctx.fill();
			ctx.restore();
		}
	};

	/* ======================================================================
	   match / round lifecycle
	   ====================================================================== */
	RangeGame.prototype.focusField = function () {
		if (!this.el.canvas) return;
		try { this.el.canvas.focus({ preventScroll: true }); } catch (e) { try { this.el.canvas.focus(); } catch (e2) {} }
	};

	RangeGame.prototype.resetMatch = function () {
		this.match = {
			round: 1, ct: 0, t: 0, kills: 0, deaths: 0, hs: 0,
			shots: 0, hits: 0, money: 800, started: 0, lossStreak: 0
		};
		this.roundHistory = [];
		this.loadout = { primary: null, secondary: this.defaultSecondary(), melee: 'knife', equipment: null };
		this.ammo = {};
		this.clearUtilities();
		this.grenades = {};
		this.selectedGrenade = null;
		this.playerFlashUntil = 0;
		Object.keys(C.WEAPONS).forEach(function (id) { this.ammo[id] = { mag: C.WEAPONS[id].mag, reserve: C.WEAPONS[id].reserve }; }, this);
		this.player.health = 100;
		this.player.armor = 0;
		this.player.alive = true;
		this.playerDiedLastRound = false;
		this.playerWasKilledLastRound = false;
		this.defuseKit = false;
		this.spectating = false;
		this.playerDefusing = false;
		this.bomb = null;
		this.hideSpectate();
		this.matchStartedAt = this.now;
		this.initBotEconomy();
		var ai = this.ensureBotAI();
		if (ai) {
			if (typeof ai.onMatchStart === 'function') ai.onMatchStart({ ctTier: this.tierIdFor('CT'), tTier: this.tierIdFor('T') });
			else if (typeof ai.onMatchReset === 'function') ai.onMatchReset();
		}
		this.equipWeapon(this.defaultSecondary(), true);
		this.updateScoreHUD();
	};

	RangeGame.prototype.startMatch = function () {
		if (!this.renderer) return;
		this.clearPractice();
		this.sound.ensure();
		this.sound.setVolume(this.settings.volume);
		this.hideMenu();
		if (this.el.team) this.el.team.hidden = true;
		this.hideOverlays();
		if (this.el.hud) this.el.hud.hidden = false;
		this.resetMatch();
		this.startRound(true);
		this.focusField();
		if (!this.isTouch) this.requestLock();
		if (this.isTouch && this.el.touch) this.el.touch.hidden = false;
	};

	RangeGame.prototype.setPracticeChrome = function (on) {
		this.practice = !!on;
		if (this.el.hud) this.el.hud.classList.toggle('is-practice', !!on);
		if (this.el.practiceHud) this.el.practiceHud.hidden = !on;
		text(this.el.buyKicker, on ? 'ARMORY // PRACTICE RANGE' : 'ARMORY // BUY PHASE');
		text(this.el.buyTitle, on ? 'FREE ARMORY' : 'BUY MENU');
		text(this.el.buyNote, on ? 'FREE SWAP · INFINITE RESERVE' : 'PURCHASES ARE FINAL FOR THIS ROUND');
	};

	RangeGame.prototype.clearPractice = function () {
		this.practice = false;
		this.setPracticeChrome(false);
		this.clearTargets();
		this.clearChickens();
		this.clearUtilities();
		this.hideDeathCam();
		this.hideSpectate();
		if (this.el.hud) this.el.hud.classList.remove('is-dead', 'is-spectating');
	};

	RangeGame.prototype.startPractice = function () {
		if (!this.renderer) return;
		this.spectatorMode = false;
		this.specFollow = null;
		this.clearSharedKills();
		if (this.el.hud) this.el.hud.classList.remove('is-spectator');
		if (this.el.spectator) this.el.spectator.hidden = true;
		this.clearPractice();
		this.sound.ensure();
		this.sound.setVolume(this.settings.volume);
		this.hideMenu();
		this.hideOverlays();
		this.clearBots();
		this.clearDrops();
		this.clearBomb();
		this.clearFx();
		this.clearUtilities();
		this.bomb = null;
		this.defuseKit = false;
		this.playerDefusing = false;
		this.spectating = false;
		this.teamAlerts = { CT: null, T: null };
		this.contactAlert = null;
		if (this.el.contact) this.el.contact.hidden = true;
		if (this.el.kit) this.el.kit.hidden = true;
		if (this.el.hud) this.el.hud.classList.remove('is-dead', 'is-spectating');
		if (this.el.killfeed) { this.el.killfeed.innerHTML = ''; this.killFeed.length = 0; }
		this.state = 'playing';
		this.buyOpen = false;
		this.scoreboardOpen = false;
		this.match = {
			round: 1, ct: 0, t: 0, kills: 0, deaths: 0, hs: 0,
			shots: 0, hits: 0, money: 16000, started: this.now
		};
		this.round = { phase: 'live', timer: 9999, freezeLeft: 0, ended: false };
		this.roundStats = { kills: 0, hs: 0, shots: 0, hits: 0 };
		this.practiceStats = { score: 0, hits: 0, targets: 0, centers: 0 };
		this.loadout = { primary: null, secondary: 'usp', melee: 'knife', equipment: null };
		this.ammo = {};
		this.grenades = {};
		this.selectedGrenade = null;
		this.playerFlashUntil = 0;
		Object.keys(C.WEAPONS).forEach(function (id) {
			this.ammo[id] = { mag: C.WEAPONS[id].mag, reserve: 999 };
		}, this);
		var p = this.player;
		var pSpawn = (this.world && this.world.practiceSpawn) || C.PRACTICE_SPAWN || C.PLAYER_SPAWN;
		p.x = pSpawn.x;
		p.z = pSpawn.z;
		p.feetY = pSpawn.y != null ? pSpawn.y : this.floorYAt(pSpawn.x, pSpawn.z);
		p.vy = 0; p.vx = 0; p.vz = 0;
		p.yaw = pSpawn.yaw != null ? pSpawn.yaw : 0; p.pitch = 0;
		p.alive = true; p.health = 100; p.armor = 100; p.onGround = true;
		p.eye = 1.62; p.eyeTarget = 1.62; p.height = 1.78;
		p.deathT = 0; p.deathRoll = 0;
		this.deathInfo = null;
		this.deathTimer = 0;
		this.recoilPitch = 0; this.recoilYaw = 0; this.weaponClimb = 0; this.weaponRoll = 0; this.shake = 0;
		if (C.resetRecoilState) C.resetRecoilState(this.recoilState, this.currentWeapon);
		this.reloading = false; this.scoped = false; this.scopeT = 0; this.sniperRescope = false; this.sniperScopeAt = 0; this.sniperWeapon = null;
		this.input.fire = false; this.semiQueued = false;
		this.keys.ctrl = false;
		this.currentWeapon = 'usp';
		this.currentSlot = 'secondary';
		this.equipWeapon('usp', true);
		this.setPracticeChrome(true);
		if (this.el.hud) this.el.hud.hidden = false;
		if (this.el.touch && this.isTouch) this.el.touch.hidden = false;
		this.hideDeathCam();
		this.spawnTargets();
		this.spawnChickens(6);
		this.updateRoundNo();
		this.updateScoreHUD();
		this.updateHostiles();
		this.updateVitalsHUD();
		this.updateAmmoHUD();
		this.updateHUD();
		this.updatePracticeHUD();
		this.updateBuyHint();
		this.announce('PRACTICE RANGE', 'SHOOT THE TARGETS — B OPENS THE FREE ARMORY');
		this.sound.roundStart();
		this.focusField();
		if (!this.isTouch) this.requestLock();
	};

	/* ======================================================================
	   spectator mode: free-fly camera plus first-person robot follows
	   ====================================================================== */
	RangeGame.prototype.initSpectatorCamera = function () {
		if (!this.specCam) this.specCam = { x: 0, y: 18, z: 18, yaw: 0, pitch: -0.22 };
		return this.specCam;
	};

	RangeGame.prototype.updateSpectator = function (dt) {
		if (!this.spectatorMode) return;
		var cam = this.initSpectatorCamera();
		if (this.specFollow) {
			var fb = this.specFollow;
			if (!fb.alive || fb.dead) {
				this.exitSpecFollow(true);
			} else {
				this.player.x = fb.x;
				this.player.z = fb.z;
				this.player.yaw = cam.yaw;
				this.player.pitch = cam.pitch;
				return;
			}
		}
		if (this.state !== 'playing' && this.state !== 'roundover') return;
		var forward = (this.keys.w ? 1 : 0) - (this.keys.s ? 1 : 0) + (this.input.touchMoveY || 0);
		var strafe = (this.keys.d ? 1 : 0) - (this.keys.a ? 1 : 0) + (this.input.touchMoveX || 0);
		forward = clamp(forward, -1, 1);
		strafe = clamp(strafe, -1, 1);
		var len = Math.hypot(forward, strafe);
		if (len > 1) { forward /= len; strafe /= len; }
		var speed = this.keys.shift ? 14 : 6.5;
		var sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
		cam.x += (-sin * forward + cos * strafe) * speed * dt;
		cam.z += (-cos * forward - sin * strafe) * speed * dt;
		var vertical = (this.keys.space ? 1 : 0) - (this.keys.ctrl ? 1 : 0);
		cam.y += vertical * speed * 0.8 * dt;
		var bounds = (this.world && this.world.bounds) ? this.world.bounds : 36;
		cam.x = clamp(cam.x, -bounds + 0.8, bounds - 0.8);
		cam.z = clamp(cam.z, -bounds + 0.8, bounds - 0.8);
		cam.y = clamp(cam.y, 0.6, 38);
		this.player.x = cam.x;
		this.player.z = cam.z;
		this.player.yaw = cam.yaw;
		this.player.pitch = cam.pitch;
	};

	RangeGame.prototype.updateSpectatorCamera = function () {
		var cam = this.initSpectatorCamera();
		if (this.specFollow && this.specFollow.alive && !this.specFollow.dead) {
			var b = this.specFollow;
			var eyeY = this.botEyeY(b);
			this.camera.position.set(b.x, eyeY, b.z);
			/* Show the bot's actual human-like crosshair placement & flicks! */
			var aimY = b.aimYaw != null ? b.aimYaw : (b.yaw || 0);
			var viewYaw = Math.atan2(-Math.sin(aimY), -Math.cos(aimY));
			var viewPitch = clamp(b.aimPitch || 0, -1.42, 1.42);
			this.camera.rotation.set(viewPitch, viewYaw, 0);
			var wantFov = b.scoped && b.weaponDef && b.weaponDef.scope ? (b.weaponDef.scopeFov || 34) : 74;
			if (Math.abs(this.camera.fov - wantFov) > 0.05) {
				this.camera.fov = wantFov;
				this.camera.updateProjectionMatrix();
			}
			return;
		}
		this.camera.position.set(cam.x, cam.y, cam.z);
		this.camera.rotation.set(cam.pitch, cam.yaw, 0);
		if (Math.abs(this.camera.fov - 74) > 0.01) {
			this.camera.fov = 74;
			this.camera.updateProjectionMatrix();
		}
	};

	RangeGame.prototype.specFollowBot = function (bot) {
		if (!bot || !bot.alive || bot.dead) return false;
		if (this.specFollow && this.specFollow !== bot && this.specFollow.root) this.specFollow.root.visible = true;
		var cam = this.initSpectatorCamera();
		var aimY = bot.aimYaw != null ? bot.aimYaw : (bot.yaw || 0);
		cam.yaw = Math.atan2(-Math.sin(aimY), -Math.cos(aimY));
		cam.pitch = clamp(bot.aimPitch || 0, -1.4, 1.4);
		cam.x = bot.x;
		cam.z = bot.z;
		cam.y = this.botEyeY(bot);
		this.specFollow = bot;
		if (bot.root) bot.root.visible = false;
		this.scoped = false;
		this.reloading = false;
		this.player.x = bot.x;
		this.player.z = bot.z;
		this.player.feetY = bot.y || 0;
		if (this.camera) {
			this.camera.fov = 74;
			this.camera.updateProjectionMatrix();
		}
		if (this.el.spectator) this.el.spectator.style.borderLeftColor = bot.team === 'CT' ? '#6fb7ff' : '#ff6a55';
		this.sound.tone({ freq: 760, to: 1040, dur: 0.06, gain: 0.05, type: 'triangle' });
		this.updateSpectatorHUD();
		return true;
	};

	RangeGame.prototype.exitSpecFollow = function (keepPosition) {
		var bot = this.specFollow;
		if (bot && bot.root) bot.root.visible = true;
		if (bot && keepPosition !== false) {
			var cam = this.initSpectatorCamera();
			cam.x = bot.x;
			cam.z = bot.z;
			cam.y = Math.max(1.6, this.botEyeY(bot) + 0.15);
		}
		this.specFollow = null;
		if (this.el.spectator) this.el.spectator.style.borderLeftColor = '';
		this.sound.tone({ freq: 520, to: 360, dur: 0.06, gain: 0.035, type: 'triangle' });
		this.updateSpectatorHUD();
	};

	RangeGame.prototype.specNextBot = function () {
		var list = this.bots.filter(function (b) { return b && b.alive && !b.dead; });
		if (!list.length) {
			this.exitSpecFollow(true);
			this.toast('No robots left to watch.');
			return false;
		}
		var idx = list.indexOf(this.specFollow);
		var next = list[(idx + 1 + list.length) % list.length];
		return this.specFollowBot(next);
	};

	RangeGame.prototype.specSelectBot = function () {
		if (this.specFollow) { this.specNextBot(); return; }
		this.updateSpectatorCamera();
		var origin = this.camera.position.clone();
		var dir = this.getAimDirection();
		this.raycaster.set(origin, dir);
		this.raycaster.far = 160;
		var hits = this.raycaster.intersectObjects(this.hitTargets(), false);
		this.raycaster.far = Infinity;
		for (var i = 0; i < hits.length; i++) {
			var obj = hits[i].object;
			var data = obj.userData;
			if (data && data.bot) {
				this.specFollowBot(data.bot);
				return;
			}
			/* the first world surface hides anything behind it */
			if (this.hitWorld && this.hitWorld.indexOf(obj) !== -1) break;
		}
		this.toast('Aim at a robot and press E or click to watch it.');
	};

	RangeGame.prototype.formatBotUtility = function (bot) {
		if (!bot || !bot.grenades) return '—';
		var labels = { smoke: 'SMOKE', flash: 'FLASH', molotov: 'MOLLY', he: 'HE', decoy: 'DECOY' };
		var parts = [];
		['smoke', 'flash', 'molotov', 'he', 'decoy'].forEach(function (k) {
			var n = bot.grenades[k] || 0;
			if (n > 0) parts.push(labels[k] + (n > 1 ? ' ×' + n : ''));
		});
		if (bot.kit) parts.push('KIT');
		return parts.length ? parts.join(' · ') : '—';
	};

	RangeGame.prototype.botTelemetryFor = function (bot) {
		if (!bot) return null;
		var tierId = this.tierIdFor(bot.team);
		var meta = getTierMeta(tierId);
		var t = (this.botAI && typeof this.botAI.getBotTelemetry === 'function')
			? (this.botAI.getBotTelemetry(bot.id) || this.botAI.getBotTelemetry(bot)) : null;
		return {
			tierId: (t && t.tierId) || tierId,
			tierLabel: (t && t.tierLabel) || meta.label,
			tierColor: (t && t.tierColor) || meta.color,
			role: (t && t.role) || bot.role || bot.type.label,
			strat: (t && t.strat) || '',
			action: (t && (t.action || t.tactic || t.intent)) || (bot.mode ? bot.mode.toUpperCase() : 'HOLDING'),
			targetCallout: (t && t.targetCallout) || this.calloutAt(bot.x, bot.z, bot.y),
			money: (t && t.money != null) ? t.money : (bot.botMoney || 0)
		};
	};

	RangeGame.prototype.updateSpectatorHUD = function () {
		if (!this.spectatorMode || this.state === 'matchover') {
			if (this.el.spectator) this.el.spectator.hidden = true;
			if (this.el.hud) this.el.hud.classList.remove('is-spectator');
			return;
		}
		if (this.el.hud) this.el.hud.classList.add('is-spectator');
		if (!this.el.spectator) return;
		this.el.spectator.hidden = false;
		var mode, info;
		if (this.specFollow && this.specFollow.alive && !this.specFollow.dead) {
			var b = this.specFollow;
			var wname = b.weaponDef ? b.weaponDef.name : 'WEAPON';
			var tel = this.botTelemetryFor(b);
			var teamTel = (this.botAI && typeof this.botAI.getTeamTelemetry === 'function') ? this.botAI.getTeamTelemetry(b.team) : null;
			mode = 'WATCHING ' + b.name + ' · ' + b.team + ' [' + tel.tierLabel + ']';
			info = 'HP ' + Math.round(b.hp) + ' · AP ' + Math.round(b.armor || 0) + ' · ' + wname + ' ' + b.ammo + '/' + (b.reserve || 0) +
				' · ' + tel.role + ' · ' + tel.action + ' · LMB NEXT · E FREE CAM';
			if (this.el.spectatorTier) {
				text(this.el.spectatorTier, tel.tierLabel);
				this.el.spectatorTier.setAttribute('data-tier', tel.tierId);
			}
			if (this.el.spectatorRole) text(this.el.spectatorRole, tel.role);
			if (this.el.spectatorAction) text(this.el.spectatorAction, tel.action);
			if (this.el.spectatorStrat) {
				var stratTxt = (teamTel && (teamTel.strat || teamTel.stratName)) || tel.strat || '—';
				var ecoTxt = (teamTel && (teamTel.econMode || teamTel.buyType)) || '';
				text(this.el.spectatorStrat, ecoTxt ? (stratTxt + ' · ' + ecoTxt) : stratTxt);
			}
			if (this.el.spectatorUtil) text(this.el.spectatorUtil, this.formatBotUtility(b));
			if (this.el.spectatorMoney) text(this.el.spectatorMoney, fmtMoney(tel.money));
		} else {
			mode = 'FREE CAMERA';
			info = 'WASD FLY · SPACE UP · CTRL DOWN · SHIFT BOOST · E ENTER ROBOT · LMB SELECT · TAB SCORE';
			if (this.el.spectatorTier) { text(this.el.spectatorTier, 'SPEC'); this.el.spectatorTier.removeAttribute('data-tier'); }
			if (this.el.spectatorRole) text(this.el.spectatorRole, 'OBSERVER');
			if (this.el.spectatorAction) text(this.el.spectatorAction, 'FREE CAMERA');
			if (this.el.spectatorStrat) text(this.el.spectatorStrat, 'CT [' + getTierMeta(this.tierIdFor('CT')).label + '] vs T [' + getTierMeta(this.tierIdFor('T')).label + ']');
			if (this.el.spectatorUtil) text(this.el.spectatorUtil, '—');
			if (this.el.spectatorMoney) text(this.el.spectatorMoney, '—');
		}
		text(this.el.spectatorMode, mode);
		text(this.el.spectatorInfo, info);
		if (!this.specFollow) this.el.spectator.style.borderLeftColor = '';
	};

	RangeGame.prototype.handleSpectatorKey = function (ev, code) {
		var repeat = ev && ev.repeat;
		switch (code) {
			case 'w': this.keys.w = true; this.sound.ensure(); break;
			case 'a': this.keys.a = true; this.sound.ensure(); break;
			case 's': this.keys.s = true; this.sound.ensure(); break;
			case 'd': this.keys.d = true; this.sound.ensure(); break;
			case 'shift': this.keys.shift = true; break;
			case 'control': this.keys.ctrl = true; break;
			case ' ': this.keys.space = true; break;
			case 'e':
				if (!repeat) {
					if (this.specFollow) this.exitSpecFollow();
					else this.specSelectBot();
				}
				break;
			case 'f':
				if (!repeat) this.exitSpecFollow();
				break;
			case 'tab':
				if (!repeat) this.openScoreboard();
				break;
			case 'escape':
				this.pause();
				break;
			case 'm':
				if (!repeat) this.toggleMute();
				break;
			case 'h':
				if (!repeat) this.openControls('pause');
				break;
			case 'enter':
				if (this.state === 'roundover') this.nextRound(true);
				break;
		}
	};

	RangeGame.prototype.updatePractice = function (dt) {
		this.updatePlayer(dt);
		this.updateWeapon(dt);
		this.updateChickens(dt);
		this.updateTargets(dt);
		this.updateFx(dt);
		this.updateUtilities(dt);
		this.updateRoundTimer();
		this.updateVitalsHUD();
		this.updateAmmoHUD();
		this.updateCrosshair();
		this.updatePracticeHUD();
		this.updateBuyHint();
	};

	RangeGame.prototype.updatePracticeHUD = function () {
		if (!this.el.practiceHud) return;
		var s = this.practiceStats || {};
		var shots = this.match ? this.match.shots : 0;
		var hits = this.match ? this.match.hits : 0;
		var acc = shots > 0 ? Math.round(hits / shots * 100) : 0;
		text(this.el.practiceScore, s.score || 0);
		text(this.el.practiceHits, hits);
		text(this.el.practiceAcc, acc + '%');
		text(this.el.practiceTargets, s.targets || 0);
	};

	RangeGame.prototype.teamBots = function (team, aliveOnly) {
		var out = [];
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.team !== team) continue;
			if (aliveOnly && (!b.alive || b.dead)) continue;
			out.push(b);
		}
		return out;
	};

	RangeGame.prototype.aliveTeamCount = function (team) {
		var n = 0;
		if (team === this.playerTeam && this.player && this.player.alive) n++;
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.team === team && b.alive && !b.dead) n++;
		}
		return n;
	};

	RangeGame.prototype.teamAdvantage = function (team) {
		var enemyTeam = team === 'CT' ? 'T' : 'CT';
		var allies = this.aliveTeamCount(team);
		var enemies = this.aliveTeamCount(enemyTeam);
		return enemies > 0 && allies > enemies && (enemies <= 2 || allies - enemies >= 2);
	};

	/* ======================================================================
	   robot economy: every robot owns a wallet, a saved loadout and a buy plan
	   ====================================================================== */
	RangeGame.prototype.initBotEconomy = function () {
		this.botEconomy = { CT: [], T: [] };
		this.teamLossStreak = { CT: 0, T: 0 };
		['CT', 'T'].forEach(function (team) {
			for (var i = 0; i < 5; i++) {
				this.botEconomy[team].push({
					name: null, money: 800, loadout: null, armor: 0, kit: false,
					survived: false, revenge: null, kills: 0, deaths: 0, hs: 0
				});
			}
		}, this);
	};

	RangeGame.prototype.botSlot = function (team, index) {
		if (!this.botEconomy) this.initBotEconomy();
		var list = this.botEconomy[team] || (this.botEconomy[team] = []);
		while (list.length <= index) {
			list.push({ name: null, money: 800, loadout: null, armor: 0, kit: false, survived: false, revenge: null, kills: 0, deaths: 0, hs: 0 });
		}
		return list[index];
	};

	RangeGame.prototype.botAward = function (team, amount, index) {
		if (!amount) return;
		if (index == null) {
			var list = this.botEconomy && this.botEconomy[team];
			if (!list) return;
			for (var i = 0; i < list.length; i++) list[i].money = clamp(list[i].money + amount, 0, 16000);
		} else {
			var slot = this.botSlot(team, index);
			slot.money = clamp(slot.money + amount, 0, 16000);
		}
	};

	RangeGame.prototype.botPriceOf = function (id) {
		var def = C.WEAPONS[id];
		if (def) return def.price || 0;
		var util = C.UTILITIES && C.UTILITIES[id];
		return util ? (util.price || 0) : 0;
	};

	RangeGame.prototype.botBuyLoadout = function (team, index, type) {
		var slot = this.botSlot(team, index);
		var money = clamp(slot.money || 800, 0, 16000);
		var saved = slot.loadout;
		var primary = null, secondary = team === 'CT' ? 'usp' : 'glock';
		var armor = slot.armor || 0;
		var kit = !!slot.kit;
		var grenades = {};
		var kept = !!(saved && slot.survived && saved.primary);
		if (kept) {
			primary = saved.primary;
			secondary = saved.secondary || secondary;
			grenades = Object.assign({}, saved.grenades || {});
			/* refill only what the survivor did not already own */
			if (armor < 100 && money >= 1000) { armor = 100; money -= 1000; }
			if (team === 'CT' && !kit && money >= 400 && Math.random() < 0.4) { kit = true; money -= 400; }
		} else {
			armor = 0;
			kit = false;
			var sniperType = type && type.id === 'sniper';
			if (sniperType && money >= 4750) {
				primary = 'awp';
				money -= 4750;
			} else if (sniperType && money >= 1700) {
				primary = 'ssg08';
				money -= 1700;
			} else if (type && type.id === 'heavy' && money >= 1700 && Math.random() < 0.2) {
				primary = 'negev';
				money -= 1700;
			} else {
				var rifles = team === 'CT'
					? ['m4a4', 'm4a1s', 'aug', 'famas']
					: ['ak47', 'sg553', 'galil'];
				var affordable = rifles.filter(function (id) { return money >= this.botPriceOf(id); }, this);
				if (affordable.length) {
					primary = this.botEconomyPick(affordable, money);
					money -= this.botPriceOf(primary);
				} else {
					var eco = team === 'CT'
						? ['mp9', 'mp7', 'mp5sd', 'ump45', 'p90', 'bizon', 'xm1014', 'mag7', 'nova']
						: ['mac10', 'mp7', 'mp5sd', 'ump45', 'p90', 'bizon', 'xm1014', 'sawedoff', 'nova'];
					var ecoAffordable = eco.filter(function (id) { return money >= this.botPriceOf(id); }, this);
					if (ecoAffordable.length) {
						primary = this.botEconomyPick(ecoAffordable, money);
						money -= this.botPriceOf(primary);
					} else if (money >= 900 && Math.random() < 0.3) {
						secondary = 'deagle';
						money -= 700;
					} else if (money >= 300) {
						secondary = 'p250';
						money -= 300;
					}
				}
			}
			if (armor < 100 && money >= 1000) { armor = 100; money -= 1000; }
			if (team === 'CT' && !kit && money >= 400 && Math.random() < 0.35) { kit = true; money -= 400; }
		}
		/* utility buys: keep the total at four, flash capped at two */
		var utilOrder = ['he', 'flash', 'smoke', 'molotov'];
		var total = 0;
		Object.keys(grenades).forEach(function (k) { total += grenades[k] || 0; });
		for (var u = 0; u < utilOrder.length && total < 4; u++) {
			var id = utilOrder[u];
			var util = C.UTILITIES[id];
			var uprice = util ? util.price : 0;
			if (id === 'molotov' && team === 'CT') uprice = 500;
			if (!util || money < uprice) continue;
			var want = id === 'he' ? 0.5 : id === 'flash' ? 0.45 : id === 'smoke' ? 0.3 : 0.15;
			if (Math.random() > want) continue;
			if (id === 'flash' && (grenades.flash || 0) >= 2) continue;
			grenades[id] = (grenades[id] || 0) + 1;
			money -= uprice;
			total++;
		}
		slot.money = clamp(money, 0, 16000);
		slot.loadout = { primary: primary, secondary: secondary, grenades: grenades };
		slot.armor = armor;
		slot.kit = kit;
		return { primary: primary, secondary: secondary, armor: armor, kit: kit, grenades: grenades, money: slot.money };
	};

	RangeGame.prototype.botEconomyPick = function (list, money) {
		/* Prefer the strongest weapon the wallet can actually cover, with a
		   little eco variety so bot squads are not five identical clones. */
		var self = this;
		var sorted = list.slice().sort(function (a, b) { return self.botPriceOf(b) - self.botPriceOf(a); });
		var top = sorted.filter(function (id) { return self.botPriceOf(id) <= money; });
		if (!top.length) return list[0];
		return top[Math.floor(Math.random() * Math.min(top.length, 2))];
	};

	RangeGame.prototype.criticalRole = function (bot) {
		var b = this.bomb;
		if (!b) return false;
		if (b.state === 'planted' && b.defuser === bot) return true;
		if (b.state === 'planting' && b.planter === bot) return true;
		if (bot.planting) return true;
		return false;
	};

	RangeGame.prototype.bombRecoveryRank = function (bot) {
		var b = this.bomb;
		if (!b || b.state !== 'dropped' || bot.team !== 'T') return -1;
		var list = this.teamBots('T', true).slice();
		list.sort(function (a, c) {
			return Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z);
		});
		return list.indexOf(bot);
	};

	RangeGame.prototype.teamTypes = function (team) {
		return team === 'CT'
			? ['trooper', 'heavy', 'scout', 'sniper']
			: ['trooper', 'trooper', 'scout', 'heavy', 'sniper'];
	};

	RangeGame.prototype.findOpenSpawn = function (pos, seed) {
		var baseY = pos.y != null ? pos.y : this.floorYAt(pos.x, pos.z);
		if (!this.collidesBot(pos.x, pos.z, 0.42, baseY)) return { x: pos.x, y: baseY, z: pos.z, yaw: pos.yaw || 0 };
		for (var r = 1; r <= 4; r++) {
			for (var a = 0; a < 12; a++) {
				var ang = (a / 12) * Math.PI * 2 + (seed || 0);
				var x = pos.x + Math.cos(ang) * r;
				var z = pos.z + Math.sin(ang) * r;
				var fy = this.floorYAt(x, z, baseY);
				if (Math.abs(fy - baseY) > 1.0) continue;
				if (this.world.walkableAt ? this.world.walkableAt(x, z, fy) : true) {
					if (!this.collidesBot(x, z, 0.42, fy)) return { x: x, y: fy, z: z, yaw: pos.yaw || 0 };
				}
			}
		}
		return { x: pos.x, y: baseY, z: pos.z, yaw: pos.yaw || 0 };
	};

	RangeGame.prototype.snapFreePoint = function (x, z, r, refY) {
		r = r || 0.42;
		var fy0 = this.floorYAt(x, z, refY);
		if ((!this.world.walkableAt || this.world.walkableAt(x, z, fy0)) && !this.collidesBot(x, z, r, fy0)) {
			return { x: x, y: fy0, z: z };
		}
		for (var ring = 1; ring <= 14; ring++) {
			var rad = ring * 0.5;
			for (var a = 0; a < 16; a++) {
				var ang = (a / 16) * Math.PI * 2 + (ring % 2 ? 0.19 : 0);
				var px = x + Math.cos(ang) * rad;
				var pz = z + Math.sin(ang) * rad;
				var fy = this.floorYAt(px, pz, refY != null ? refY : fy0);
				if ((!this.world.walkableAt || this.world.walkableAt(px, pz, fy)) && !this.collidesBot(px, pz, r, fy)) {
					return { x: px, y: fy, z: pz };
				}
			}
		}
		return { x: x, y: fy0, z: z };
	};

	RangeGame.prototype.spawnTeam = function (team, count) {
		var spawnList = this.world.spawns[team === 'CT' ? 'ct' : 't'] || [];
		var types = this.teamTypes(team);
		var startAt = (!this.spectatorMode && team === this.playerTeam) ? 1 : 0;
		for (var i = 0; i < count; i++) {
			var raw = spawnList[(startAt + i) % spawnList.length] || { x: 0, z: 0 };
			var pos = this.findOpenSpawn(raw, i * 0.7);
			var typeId = types[i % types.length];
			if (team === 'T' && i === 0) typeId = 'trooper';
			var bot = this.spawnBot(typeId, pos, team, i);
			bot.spawnIndex = i;
		}
	};

	RangeGame.prototype.startRound = function (first) {
		var self = this;
		this.practice = false;
		this.setPracticeChrome(false);
		this.clearTargets();
		this.hideDeathCam();
		this.hideSpectate();
		if (!first) this.match.round++;
		this.clearBots();
		this.clearDrops();
		this.clearBomb();
		this.clearFx();
		this.clearUtilities();
		this.clearChickens();
		this.bomb = {
			state: 'carried', carrier: null, planter: null, defuser: null,
			x: 0, z: 0, site: null, fuse: 0, plantProgress: 0,
			defuseProgress: 0, playerDefuseProgress: 0,
			beepTimer: 0, ledPhase: 0, teamDefuseTime: 7
		};
		this.round = {
			phase: 'freeze', timer: 115, freezeLeft: 10.0,
			ended: false
		};
		this.roundStartAt = this.now;
		this.roundLiveAt = 0;
		this.roundStats = { kills: 0, hs: 0, shots: 0, hits: 0 };
		this.state = 'playing';
		this.resultReward = 0;
		this.playerHasBomb = false;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		this.playerDefusing = false;
		this.spectating = false;
		this.spectateTarget = null;
		this.teamAlerts = { CT: null, T: null };
		this.contactAlert = null;
		if (this.el.contact) this.el.contact.hidden = true;
		this.playerDiedLastRound = false;
		var lostLoadout = !first && this.playerWasKilledLastRound;
		this.playerWasKilledLastRound = false;
		this.updateRoundNo();
		this.updateScoreHUD();
		this.updatePips();
		if (this.el.hud) {
			this.el.hud.hidden = false;
			this.el.hud.classList.remove('is-dead', 'is-spectating');
		}

		/* player respawn at true elevation */
		var p = this.player;
		var mySpawns = this.world.spawns[this.playerTeam === 'T' ? 't' : 'ct'] || [];
		var spawn = mySpawns[0] || C.PLAYER_SPAWN || { x: 0, z: 0 };
		p.x = spawn.x; p.z = spawn.z;
		p.yaw = (spawn.yaw || 0) + Math.PI;
		p.feetY = spawn.y != null ? spawn.y : this.floorYAt(spawn.x, spawn.z);
		p.vy = 0; p.vx = 0; p.vz = 0;
		p.pitch = 0;
		p.alive = true; p.health = 100; p.onGround = true;
		p.deathRoll = 0; p.deathT = 0;
		p.eye = 1.62; p.eyeTarget = 1.62; p.height = 1.78;
		this.recoilPitch = 0; this.recoilYaw = 0; this.weaponClimb = 0; this.weaponRoll = 0; this.shake = 0;
		if (C.resetRecoilState) C.resetRecoilState(this.recoilState, this.currentWeapon);
		this.reloading = false; this.scoped = false; this.scopeT = 0;
		this.sniperRescope = false; this.sniperScopeAt = 0; this.sniperWeapon = null;
		this.input.fire = false; this.input.crouch = false; this.input.defuse = false; this.semiQueued = false;
		this.playerHasBomb = false;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		this.keys.ctrl = false;
		this.deathTimer = 0;
		this.hideOverlays();
		if (this.el.hud) this.el.hud.hidden = false;

		/* dying loses the loadout; surviving keeps weapons, armour and the kit */
		this.grenades = {};
		this.selectedGrenade = null;
		if (first || lostLoadout || !this.loadout.secondary) {
			this.loadout = { primary: null, secondary: this.defaultSecondary(), melee: 'knife', equipment: null };
			Object.keys(C.WEAPONS).forEach(function (id) {
				this.ammo[id] = { mag: C.WEAPONS[id].mag, reserve: C.WEAPONS[id].reserve };
			}, this);
			p.armor = 0;
			this.defuseKit = false;
			this.equipWeapon(this.defaultSecondary(), true);
		} else {
			var spent = this.ammo[this.currentWeapon];
			var curDef = this.weaponDef(this.currentWeapon);
			var invalid = !curDef || curDef.slot === 'grenade' || !this.canHave(this.currentWeapon);
			if (invalid || (spent && spent.mag <= 0 && spent.reserve <= 0)) {
				this.equipWeapon(this.loadout.primary || this.loadout.secondary || 'knife', true);
			} else {
				this.equipWeapon(this.currentWeapon, true);
			}
		}
		this.player.damageContributors = {};
		this.clearSharedKills();
		if (this.spectatorMode) {
			/* The spectator owns no slot and no body: the camera flies free
			   while both squads are five robots. */
			p.alive = false; p.health = 0; p.armor = 0; p.deathT = 0; p.deathRoll = 0;
			this.playerHasBomb = false;
			this.playerPlanting = false;
			this.playerDefusing = false;
			this.spectating = false;
			this.spectateTarget = null;
			this.specFollow = null;
			if (!this.specCam) this.specCam = { x: 0, y: 18, z: 18, yaw: 0, pitch: -0.22 };
			p.x = this.specCam.x; p.z = this.specCam.z;
			this.reloading = false; this.scoped = false; this.scopeT = 0;
			this.input.fire = false; this.input.defuse = false; this.semiQueued = false;
			this.keys.w = false; this.keys.a = false; this.keys.s = false; this.keys.d = false;
			this.keys.space = false; this.keys.ctrl = false; this.keys.shift = false;
			this.input.touchMoveX = 0; this.input.touchMoveY = 0;
			if (this.camera) { this.camera.fov = 74; this.camera.updateProjectionMatrix(); }
			if (this.playerBody) this.playerBody.visible = false;
			this.hideDeathCam();
		}
		this.updateAmmoHUD();
		this.updateVitalsHUD();

		/* 5 v 5: the player fills one slot on the chosen side; a spectator
		   watches a full five-versus-five. */
		this.usedBotNames = {};
		this.botSeq = this.botSeq || 0;
		this.spawnTeam('CT', this.spectatorMode ? 5 : (this.playerTeam === 'CT' ? 4 : 5));
		this.spawnTeam('T', this.spectatorMode ? 5 : (this.playerTeam === 'T' ? 4 : 5));
		this.setupRoundPlans();

		this.spawnChickens(5);
		this.updateHostiles();
		this.updateBuyHint();
		this.updateScoreHUD();
		this.updatePips();
		this.updateBombHUD();
		if (this.el.killfeed) { this.el.killfeed.innerHTML = ''; this.killFeed.length = 0; }
		this.announce('ROUND ' + this.match.round, this.spectatorMode ? 'SPECTATING — FREE CAMERA' : (this.playerTeam === 'T' ? 'TAKE A SITE — PRESS B TO OPEN THE ARMORY' : 'BUY TIME — PRESS B TO OPEN THE ARMORY'));
		this.sound.roundStart();
		this.updateHUD();
		this.focusField();
	};

	RangeGame.prototype.setupRoundPlans = function () {
		var tBots = this.teamBots('T', true);
		var playerOnT = !this.spectatorMode && this.playerTeam === 'T';
		var playerGetsBomb = false;
		var carrier = null;
		if (playerOnT) {
			playerGetsBomb = Math.random() < 1 / (tBots.length + 1);
			if (!playerGetsBomb && tBots.length) {
				carrier = tBots[Math.floor(Math.random() * tBots.length)];
			}
		} else if (tBots.length) {
			carrier = tBots[Math.floor(Math.random() * tBots.length)];
		}
		this.carrier = carrier;
		if (playerOnT && playerGetsBomb) this.givePlayerBomb();
		else if (carrier) this.attachBombCarrier(carrier);

		var ai = this.ensureBotAI();
		if (ai && typeof ai.onRoundStart === 'function') {
			ai.onRoundStart({
				round: this.match ? this.match.round : 1,
				scoreCT: this.match ? this.match.ct : 0,
				scoreT: this.match ? this.match.t : 0,
				ctTier: this.tierIdFor('CT'),
				tTier: this.tierIdFor('T'),
				ctLossStreak: (this.teamLossStreak && this.teamLossStreak.CT) || 0,
				tLossStreak: (this.teamLossStreak && this.teamLossStreak.T) || 0,
				bots: this.bots.map(function (b) { return this.actorViewForBot(b); }, this),
				bombCarrierId: playerGetsBomb ? 'player' : (carrier ? carrier.id : null),
				playerTeam: this.playerTeam,
				spectatorMode: !!this.spectatorMode
			});
		}
	};

	RangeGame.prototype.spawnBot = function (typeId, pos, team, index) {
		var type = C.BOT_TYPES[typeId] || C.BOT_TYPES.trooper;
		var torsos = team === 'CT'
			? ['#6f7f8b', '#7d8b96', '#5e6f7c', '#86939b']
			: ['#b9b0a0', '#a69783', '#8b9690', '#9d7d61', '#d2c3a6'];
		var accents = team === 'CT'
			? ['#5aa9e6', '#7cc4ff', '#4f8fc4', '#9fd7ff']
			: ['#e2603b', '#f2a23c', '#d84b36', '#ff5f45'];
		var slotState = this.botSlot(team, index || 0);
		var name = slotState.name || C.robotName();
		if (!slotState.name) {
			for (var attempt = 0; attempt < 24 && this.usedBotNames && this.usedBotNames[name]; attempt++) name = C.robotName();
			slotState.name = name;
		}
		if (this.usedBotNames) this.usedBotNames[name] = true;
		var torsoColor = type.torso && team === 'T' ? type.torso : C.choice(torsos);
		if (team === 'T' && Math.random() < 0.5) torsoColor = C.choice(torsos);
		/* Buy first so the held-weapon silhouette matches what the robot carries. */
		var ai = this.ensureBotAI();
		var plan = null;
		if (ai && typeof ai.planBotBuy === 'function') {
			var teamSlots = (this.botEconomy && this.botEconomy[team]) || [];
			var sumMoney = 0;
			for (var mi = 0; mi < teamSlots.length; mi++) sumMoney += (teamSlots[mi].money || 0);
			var avgMoney = teamSlots.length ? Math.round(sumMoney / teamSlots.length) : (slotState.money || 800);
			var teamEco = {
				lossStreak: (this.teamLossStreak && this.teamLossStreak[team]) || 0,
				round: this.match ? this.match.round : 1,
				avgMoney: avgMoney,
				slots: teamSlots
			};
			var aiPlan = ai.planBotBuy(team, index || 0, slotState, teamEco);
			if (aiPlan) {
				plan = this.botExecuteSpawnBuy(team, index || 0, aiPlan);
			}
		}
		if (!plan) plan = this.botBuyLoadout(team, index, type);
		var heldDef = plan.primary ? C.WEAPONS[plan.primary] : C.WEAPONS[plan.secondary];
		var robot = C.buildRobot({
			type: type, name: name,
			torso: torsoColor, accent: C.choice(accents),
			weaponDef: heldDef
		});
		robot.baseScale = 1.0;
		/* Normal play: friendly readouts only (enemy HP is never drawn).
		   Spectator: both squads show bars, CT blue and T red. */
		robot.healthFriendly = this.spectatorMode ? true : (team === this.playerTeam);
		robot.healthColor = this.spectatorMode
			? (team === 'CT' ? '#4f9edb' : '#d94a35')
			: (robot.healthFriendly ? '#4f9edb' : '#d94a35');
		robot.healthVisible = robot.healthFriendly;
		C.drawHealthSprite(robot);
		if (robot.healthSprite) robot.healthSprite.visible = robot.healthVisible;
		var spawnY = pos.y != null ? pos.y : this.floorYAt(pos.x, pos.z);
		robot.root.scale.setScalar(robot.baseScale * 0.05);
		robot.root.position.set(pos.x, spawnY, pos.z);
		robot.root.rotation.y = pos.yaw || 0;
		robot.root.traverse(function (o) {
			if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
		});
		this.scene.add(robot.root);
		robot.flash = new THREE.Sprite(new THREE.SpriteMaterial({
			map: this.tex.glow, color: 0xffc070, transparent: true,
			blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true
		}));
		robot.flash.scale.set(0.52, 0.52, 1);
		robot.flash.visible = false;
		robot.muzzle.add(robot.flash);

		var primary = plan.primary;
		var secondary = plan.secondary;
		var loadout = [];
		if (primary) loadout.push(primary);
		if (secondary) loadout.push(secondary);
		var weapons = [];
		for (var wi = 0; wi < loadout.length; wi++) {
			var wDef = C.WEAPONS[loadout[wi]];
			if (!wDef) continue;
			var wMag = Math.max(1, wDef.mag || 1);
			weapons.push({
				id: loadout[wi], def: wDef, magSize: wMag, ammo: wMag,
				reserve: wDef.reserve || 0, reloading: false, reloadEnd: 0, melee: false
			});
		}
		weapons.push({ id: 'knife', def: C.WEAPONS.knife, magSize: 1, ammo: 1, reserve: 0, reloading: false, reloadEnd: 0, melee: true });
		var currentWeapon = weapons[0];
		var sniperWeapon = weapons.filter(function (w) { return w.def.category === 'SNIPER'; })[0] || null;
		var hasRifle = weapons.some(function (w) { return w.def.category === 'RIFLE'; });
		var hasSmg = weapons.some(function (w) { return w.def.category === 'SMG'; });

		var spawnDiff = this.difficultyFor(team);
		var baseSpeed = 5.0;
		var bot = {
			id: ++this.botSeq,
			team: team,
			diff: spawnDiff,
			baseSpeed: baseSpeed,
			robot: robot,
			root: robot.root,
			x: pos.x, z: pos.z, y: spawnY,
			vx: 0, vy: 0, vz: 0, onGround: true,
			baseScale: robot.baseScale,
			hp: 100, maxHp: 100,
			alive: true, dead: false,
			roundKills: 0, sprayShots: 0, lastShotAt: 0,
			recoilPitch: 0, recoilYaw: 0,
			recoilState: C.createRecoilState ? C.createRecoilState(currentWeapon.id) : null,
			aimYaw: pos.yaw || 0, aimPitch: 0,
			crouch: false, walk: false, scoped: false,
			ctrl: null,
			type: type, name: name,
			role: '',
			site: '',
			speed: baseSpeed,
			accuracy: type.accuracy,
			damage: type.damage,
			weapons: weapons,
			weaponIndex: 0,
			weaponId: currentWeapon.id,
			weaponDef: currentWeapon.def,
			magSize: currentWeapon.magSize,
			ammo: currentWeapon.ammo,
			reserve: currentWeapon.reserve || 0,
			armor: plan.armor || 0,
			hasHelmet: !!(plan.helmet || (plan.armor || 0) >= 100),
			kit: !!plan.kit,
			grenades: Object.assign({}, plan.grenades || {}),
			slotIndex: index || 0,
			botMoney: plan.money || 0,
			reloading: false,
			reloadEnd: 0,
			hasRifle: hasRifle,
			hasSmg: hasSmg,
			hasSniper: !!sniperWeapon,
			meleeUntil: 0,
			mode: 'advance',
			nextShot: this.now + 400,
			damageContributors: {},
			stuck: 0,
			yaw: pos.yaw || 0,
			walkPhase: Math.random() * 6,
			spawnT: 0,
			deathT: 0,
			deathSpin: C.rand(-2.4, 2.4),
			headshotDeath: false,
			kills: slotState.kills || 0, deaths: slotState.deaths || 0, hs: slotState.hs || 0,
			ping: C.randi(12, 42),
			flashUntil: 0,
			muzzleUntil: 0,
			footTimer: 0,
			moveX: 0, moveZ: 0, moveSpeed: 0,
			hasBomb: false, bombPack: null,
			planting: false, plantProgress: 0,
			defuseTime: plan.kit ? ((C.BOMB && C.BOMB.defuseKit) || 5) : ((C.BOMB && C.BOMB.defuse) || 10)
		};
		robot.head.userData = { bot: bot, part: 'head', hit: true };
		robot.torso.userData = { bot: bot, part: 'body', hit: true };
		if (robot.bodyHit) robot.bodyHit.userData = { bot: bot, part: 'body', hit: true };
		robot.hp = bot.hp;
		robot.maxHp = bot.maxHp;
		robot.reloading = false;
		C.drawHealthSprite(robot);
		this.bots.push(bot);
		if (team === 'T') {
			this.botHitMeshes.push(robot.head, robot.torso);
			if (robot.bodyHit) this.botHitMeshes.push(robot.bodyHit);
		}
		if (ai && typeof ai.onBotSpawn === 'function') ai.onBotSpawn(this.actorViewForBot(bot));
		return bot;
	};

	RangeGame.prototype.botExecuteSpawnBuy = function (team, index, plan) {
		var slot = this.botSlot(team, index);
		var money = clamp(slot.money || 800, 0, 16000);
		var defSec = team === 'CT' ? 'usp' : 'glock';
		var primary = (slot.survived && slot.loadout && slot.loadout.primary) ? slot.loadout.primary : null;
		var secondary = (slot.survived && slot.loadout && slot.loadout.secondary) ? slot.loadout.secondary : defSec;
		var armor = slot.survived ? (slot.armor || 0) : 0;
		var helmet = slot.survived ? (armor >= 100) : false;
		var kit = slot.survived ? !!slot.kit : false;
		var grenades = slot.survived && slot.loadout && slot.loadout.grenades ? Object.assign({}, slot.loadout.grenades) : {};
		if (plan.primary && C.WEAPONS[plan.primary] && plan.primary !== primary) {
			var pdef = C.WEAPONS[plan.primary];
			if ((!pdef.teams || pdef.teams.indexOf(team) !== -1) && money >= pdef.price) {
				money -= pdef.price;
				primary = plan.primary;
			}
		}
		if (plan.secondary && C.WEAPONS[plan.secondary] && plan.secondary !== secondary) {
			var sdef = C.WEAPONS[plan.secondary];
			if ((!sdef.teams || sdef.teams.indexOf(team) !== -1) && money >= sdef.price) {
				money -= sdef.price;
				secondary = plan.secondary;
			}
		}
		if (plan.helmet && (!helmet || armor < 100) && money >= 1000) { armor = 100; helmet = true; money -= 1000; }
		else if (plan.armor && armor < 100 && money >= 650) { armor = 100; money -= 650; }
		if (plan.kit && team === 'CT' && !kit && money >= 400) { kit = true; money -= 400; }
		var totalUtil = 0;
		Object.keys(grenades).forEach(function (k) { totalUtil += grenades[k] || 0; });
		var wantMap = {};
		if (Array.isArray(plan.grenades)) plan.grenades.forEach(function (g) { wantMap[g] = (wantMap[g] || 0) + 1; });
		else if (plan.grenades && typeof plan.grenades === 'object') wantMap = plan.grenades;
		Object.keys(wantMap).forEach(function (gid) {
			var udef = C.UTILITIES[gid];
			if (!udef) return;
			var price = (gid === 'molotov' && team === 'CT') ? 500 : udef.price;
			var cap = Math.min(udef.max || 1, wantMap[gid] || 0);
			while ((grenades[gid] || 0) < cap && totalUtil < 4 && money >= price) {
				grenades[gid] = (grenades[gid] || 0) + 1;
				money -= price;
				totalUtil++;
			}
		});
		slot.money = clamp(money, 0, 16000);
		slot.armor = armor;
		slot.kit = kit;
		slot.loadout = { primary: primary, secondary: secondary, grenades: grenades };
		return { primary: primary, secondary: secondary, armor: armor, helmet: helmet, kit: kit, grenades: grenades, money: slot.money };
	};

	RangeGame.prototype.saveBotWeapon = function (bot) {
		var rec = bot.weapons && bot.weapons[bot.weaponIndex];
		if (!rec) return;
		rec.ammo = bot.ammo;
		rec.reserve = bot.reserve || 0;
		rec.reloading = bot.reloading;
		rec.reloadEnd = bot.reloadEnd;
	};

	RangeGame.prototype.setBotWeapon = function (bot, index, silent) {
		if (!bot || !bot.weapons || index === bot.weaponIndex) return false;
		var rec = bot.weapons[index];
		if (!rec) return false;
		this.saveBotWeapon(bot);
		bot.weaponIndex = index;
		bot.weaponId = rec.id;
		bot.weaponDef = rec.def;
		bot.magSize = rec.magSize;
		bot.ammo = rec.ammo;
		bot.reserve = rec.reserve || 0;
		bot.reloading = false;
		bot.reloadEnd = 0;
		rec.reloading = false;
		rec.reloadEnd = 0;
		bot.robot.reloading = false;
		bot.burstLeft = 0;
		bot.sprayShots = 0;
		bot.recoilPitch = 0;
		bot.recoilYaw = 0;
		if (bot.recoilState && C.resetRecoilState) C.resetRecoilState(bot.recoilState, rec.id);
		bot.reactionDone = false;
		bot.reaction = 0;
		bot.nextShot = Math.max(bot.nextShot, this.now + 240);
		bot.weaponSwitchAt = this.now;
		bot.stationaryUntil = Math.max(bot.stationaryUntil || 0, this.now + 180);
		if (bot.behavior === 'sniperCover' && rec.def.category !== 'SNIPER') {
			bot.behavior = 'hunt';
			bot.behaviorUntil = 0;
			bot.tacTarget = null;
			bot.tacPath = null;
		}
		if (!silent) {
			var dist = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
			if (dist < 15) this.sound.burst({ dur: 0.05, type: 'bandpass', freq: 1700, q: 0.9, gain: 0.035 * (1 - dist / 20), pan: this.panFor(bot.x, bot.z) });
		}
		return true;
	};

	RangeGame.prototype.botGuns = function (bot) {
		return (bot.weapons || []).filter(function (w) { return !w.melee; });
	};

	RangeGame.prototype.botLoadedGuns = function (bot) {
		return this.botGuns(bot).filter(function (w) { return w.ammo > 0; });
	};

	RangeGame.prototype.botWeaponScore = function (bot, rec, dist) {
		var def = rec.def;
		var score = 1;
		if (def.category === 'SNIPER') {
			score = dist > 14 ? 3.2 : dist < 9 ? 0.2 : 1.7;
		} else if (def.category === 'SHOTGUN') {
			score = dist < 10 ? 2.4 : 0.5;
		} else if (def.category === 'SMG') {
			score = dist < 14 ? 2.0 : 1.0;
		} else if (def.category === 'RIFLE') {
			score = dist >= 8 && dist <= 34 ? 1.8 : 1.2;
		} else {
			score = 1.0;
		}
		if (rec === bot.weapons[bot.weaponIndex]) score += 0.35;
		return score;
	};

	RangeGame.prototype.bestBotGun = function (bot, dist, loadedOnly) {
		var list = loadedOnly ? this.botLoadedGuns(bot) : this.botGuns(bot);
		var best = null, bestScore = -1;
		for (var i = 0; i < list.length; i++) {
			var score = this.botWeaponScore(bot, list[i], dist);
			if (score > bestScore) { bestScore = score; best = list[i]; }
		}
		return best;
	};

	RangeGame.prototype.updateBotWeaponChoice = function (bot, dist) {
		if (!bot || bot.reloading) return;
		if (bot.weaponThink > 0) return;
		bot.weaponThink = C.rand(0.42, 0.72);
		var current = bot.weapons[bot.weaponIndex];
		var loaded = this.botLoadedGuns(bot);
		if (!current) return;
		var knife = bot.weapons.filter(function (w) { return w.melee; })[0] || null;
		if (current.melee) {
			if (loaded.length && dist > 2.4) {
				var back = this.bestBotGun(bot, dist, true);
				if (back) this.setBotWeapon(bot, bot.weapons.indexOf(back));
			} else if (!loaded.length) {
				var empty = this.bestBotGun(bot, dist, false);
				if (empty) {
					this.setBotWeapon(bot, bot.weapons.indexOf(empty));
					this.startBotReload(bot, this.player.x, this.player.feetY + this.player.eye, this.player.z);
				}
			}
			return;
		}
		if (bot.ammo <= 0) {
			if (loaded.length) {
				var swap = this.bestBotGun(bot, dist, true);
				if (swap) this.setBotWeapon(bot, bot.weapons.indexOf(swap));
				return;
			}
			/* Empty magazine and no loaded gun: reload if reserve is left,
			   otherwise take whatever secondary still has rounds or the knife. */
			if ((bot.reserve || 0) > 0) {
				this.startBotReload(bot, this.player.x, this.player.feetY + this.player.eye, this.player.z);
				return;
			}
			var reserveGun = this.botGuns(bot).filter(function (w) { return (w.reserve || 0) > 0; })[0];
			if (reserveGun) {
				this.setBotWeapon(bot, bot.weapons.indexOf(reserveGun));
				this.startBotReload(bot, this.player.x, this.player.feetY + this.player.eye, this.player.z);
				return;
			}
			if (knife) this.setBotWeapon(bot, bot.weapons.indexOf(knife));
			return;
		}
		/* keep the most appropriate loaded weapon in hand */
		var best = this.bestBotGun(bot, dist, true);
		if (!best) return;
		var bestScore = this.botWeaponScore(bot, best, dist);
		var currentScore = this.botWeaponScore(bot, current, dist);
		var mustSwap = false;
		if (best !== current && bestScore > currentScore + 0.55) mustSwap = true;
		if (current.def.category === 'SNIPER' && dist < 9 && best !== current) mustSwap = true;
		if (current.def.category !== 'SNIPER' && bot.hasSniper && dist > 17 && best.def.category === 'SNIPER') mustSwap = true;
		if (current.def.category === 'RIFLE' && dist < 9 && best.def.category === 'SMG') mustSwap = true;
		if (current.def.category === 'SMG' && dist > 16 && best.def.category === 'RIFLE') mustSwap = true;
		if (mustSwap) this.setBotWeapon(bot, bot.weapons.indexOf(best));
	};


	RangeGame.prototype.botPickupDrop = function (bot, drop) {
		if (!drop || !drop.def || drop.def.slot === 'melee') return false;
		var def = drop.def;
		var existing = null;
		for (var i = 0; i < bot.weapons.length; i++) {
			if (!bot.weapons[i].melee && bot.weapons[i].id === drop.weaponId) { existing = bot.weapons[i]; break; }
		}
		if (existing) {
			existing.ammo = Math.min(def.mag, (existing.ammo || 0) + (drop.ammo.mag || 0));
			existing.reserve = Math.min((def.reserve || 0) * 2, (existing.reserve || 0) + (drop.ammo.reserve || 0));
			if (existing === bot.weapons[bot.weaponIndex]) {
				bot.ammo = existing.ammo;
				bot.reserve = existing.reserve;
			}
		} else {
			var rec = {
				id: drop.weaponId, def: def, magSize: def.mag,
				ammo: Math.min(def.mag, drop.ammo.mag || def.mag),
				reserve: drop.ammo.reserve || 0,
				reloading: false, reloadEnd: 0, melee: false
			};
			var next = [rec];
			var knife = null;
			for (var w = 0; w < bot.weapons.length; w++) {
				var old = bot.weapons[w];
				if (old.melee) { knife = old; continue; }
				if (old.def && old.def.slot === def.slot) continue;
				if (old !== bot.weapons[bot.weaponIndex]) next.push(old);
			}
			if (bot.weapons[bot.weaponIndex] && bot.weapons[bot.weaponIndex].def && bot.weapons[bot.weaponIndex].def.slot !== def.slot) {
				/* keep the gun in hand, replace the other slot */
				next = [];
				var kept = bot.weapons[bot.weaponIndex];
				if (kept && !kept.melee) next.push(kept);
				next.push(rec);
				for (var w2 = 0; w2 < bot.weapons.length; w2++) {
					var o2 = bot.weapons[w2];
					if (o2.melee || o2 === kept || (o2.def && o2.def.slot === def.slot)) continue;
					next.push(o2);
				}
			}
			if (knife) next.push(knife);
			bot.weapons = next;
			var idx = Math.max(0, bot.weapons.indexOf(rec));
			bot.weaponIndex = idx;
			bot.weaponId = rec.id;
			bot.weaponDef = rec.def;
			bot.magSize = rec.magSize;
			bot.ammo = rec.ammo;
			bot.reserve = rec.reserve;
			bot.reloading = false;
			bot.reloadEnd = 0;
			bot.reactionDone = false;
			bot.reaction = 0;
			bot.robot.reloading = false;
			bot.burstLeft = 0;
			bot.sprayShots = 0;
			bot.hasRifle = bot.weapons.some(function (w) { return w.def && w.def.category === 'RIFLE'; });
			bot.hasSmg = bot.weapons.some(function (w) { return w.def && w.def.category === 'SMG'; });
			bot.hasSniper = bot.weapons.some(function (w) { return w.def && w.def.category === 'SNIPER'; });
			bot.burstMode = !!(bot.hasRifle || bot.hasSmg);
		}
		var closeToPlayer = this.player.alive && Math.hypot(this.player.x - bot.x, this.player.z - bot.z) < 18;
		if (closeToPlayer) this.sound.burst({ dur: 0.05, type: 'bandpass', freq: 1500, q: 1, gain: 0.03, pan: this.panFor(bot.x, bot.z) });
		bot.mode = 'pickup';
		bot.nextShot = Math.max(bot.nextShot || 0, this.now + 260);
		this.removeDrop(drop);
		return true;
	};

	RangeGame.prototype.botTryPickupWeapon = function (bot, dt) {
		if (!bot || !bot.alive || bot.dead) return false;
		if (bot.planting || this.criticalRole(bot) || bot.hasBomb) return false;
		if (this.now < (bot.pickupCheckAt || 0)) return false;
		bot.pickupCheckAt = this.now + 650;
		if (!this.drops.length) return false;
		var current = bot.weapons && bot.weapons[bot.weaponIndex];
		var currentUsable = current && !current.melee && (bot.ammo > 0 || (bot.reserve || 0) > 0);
		var best = null, bestD = 1e9, bestGain = 0;
		for (var i = 0; i < this.drops.length; i++) {
			var d = this.drops[i];
			if (!d.def || d.def.slot === 'melee') continue;
			var dist = Math.hypot(d.x - bot.x, d.z - bot.z);
			if (dist > (currentUsable ? 8 : 15)) continue;
			var fake = { id: d.weaponId, def: d.def, ammo: d.ammo.mag, reserve: d.ammo.reserve };
			var score = this.botWeaponScore(bot, fake, Math.max(3, dist));
			var currentScore = current ? this.botWeaponScore(bot, current, Math.max(3, dist)) : 0;
			var hasPrimary = this.botGuns(bot).some(function (w) { return w.def.slot === 'primary'; });
			var want = !currentUsable || (score > currentScore + 0.7 && (bot.ammo + (bot.reserve || 0)) < bot.magSize * 1.6);
			/* A pistol-only robot always wants a real primary, even if its
			   pistol is fully loaded. */
			if (!want && d.def.slot === 'primary' && !hasPrimary) want = true;
			if (!want) continue;
			if (dist < bestD && score >= bestGain) {
				best = d; bestD = dist; bestGain = score;
			}
		}
		if (!best) return false;
		if (bestD <= 1.45) return this.botPickupDrop(bot, best);
		var path = C.findPath(this.nav, bot.x, bot.z, best.x, best.z);
		if (!path || !path.length) return false;
		this.botPathTo(bot, best.x, best.z, bot.speed * 0.95, dt);
		bot.mode = 'pickup';
		bot.face = { x: best.x, z: best.z };
		return true;
	};

	RangeGame.prototype.clearBots = function () {
		this.bots.forEach(function (b) {
			if (b.root) {
				b.root.traverse(function (o) {
					if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				});
			}
			if (b.root && b.root.parent) b.root.parent.remove(b.root);
			if (b.robot && b.robot.materials) {
				b.robot.materials.forEach(function (m) { try { m.dispose(); } catch (e) {} });
			}
			if (b.robot && b.robot.healthTex) b.robot.healthTex.dispose();
			if (b.robot && b.robot.healthSprite && b.robot.healthSprite.material) b.robot.healthSprite.material.dispose();
			if (b.flash && b.flash.material) b.flash.material.dispose();
		});
		this.bots.length = 0;
		this.botHitMeshes.length = 0;
	};

	RangeGame.prototype.clearFx = function () {
		var self = this;
		this.tracers.forEach(function (t) { self.scene.remove(t.line); t.line.geometry.dispose(); t.line.material.dispose(); });
		this.tracers.length = 0;
		this.sparks.forEach(function (s) { self.fxGroup.remove(s.points); s.points.geometry.dispose(); s.points.material.dispose(); });
		this.sparks.length = 0;
		this.debris.forEach(function (d) { self.scene.remove(d.mesh); d.mesh.geometry.dispose(); });
		this.debris.length = 0;
		this.decals.forEach(function (d) { d.visible = false; });
		this.shells.forEach(function (s) { s.mesh.visible = false; s.life = 0; });
	};

	RangeGame.prototype.spawnChickens = function (count) {
		this.clearChickens();
		var spots = C.shuffle(((this.world && this.world.chickenSpawns) || C.CHICKEN_SPAWNS || []).slice());
		var colors = [0xe8dfca, 0xc7a77a, 0x9a7d5c, 0xd9c7a2, 0x7b5a3d];
		var n = count == null ? 5 : count;
		for (var i = 0; i < spots.length && this.chickens.length < n; i++) {
			var s = spots[i];
			var cy = s.y != null ? s.y : this.floorYAt(s.x, s.z);
			if (this.collidesBot(s.x, s.z, 0.3, cy)) continue;
			var model = C.buildChicken({ color: colors[Math.floor(Math.random() * colors.length)] });
			model.root.scale.setScalar(0.92 + Math.random() * 0.12);
			model.root.position.set(s.x, cy, s.z);
			var yaw = Math.random() * Math.PI * 2;
			model.root.rotation.y = yaw;
			var hitbox = new THREE.Mesh(
				new THREE.SphereGeometry(0.34, 8, 6),
				new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
			);
			hitbox.position.y = 0.36;
			model.root.add(hitbox);
			this.scene.add(model.root);
			var chicken = {
				root: model.root, body: model.body, head: model.head, hitbox: hitbox,
				wingL: model.wingL, wingR: model.wingR, legL: model.legL, legR: model.legR,
				x: s.x, y: cy, z: s.z, yaw: yaw, targetYaw: yaw,
				alive: true, deadT: 0, phase: Math.random() * 8,
				speed: 0, walkTimer: C.rand(0.8, 2.6), pecking: false,
				cluckTimer: C.rand(2, 7), flee: false, wingPhase: Math.random() * 6
			};
			hitbox.userData = { chicken: chicken, part: 'body' };
			model.body.userData = { chicken: chicken, part: 'body' };
			model.head.userData = { chicken: chicken, part: 'head' };
			model.root.userData = { chicken: chicken };
			this.chickens.push(chicken);
		}
	};

	RangeGame.prototype.clearChickens = function () {
		for (var i = 0; i < this.chickens.length; i++) {
			var ch = this.chickens[i];
			if (!ch.root) continue;
			ch.root.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
			});
			if (ch.root.parent) ch.root.parent.remove(ch.root);
			if (ch.materials) ch.materials.forEach(function (m) { try { m.dispose(); } catch (e) {} });
		}
		this.chickens.length = 0;
	};

	RangeGame.prototype.updateChickens = function (dt) {
		var p = this.player;
		for (var i = 0; i < this.chickens.length; i++) {
			var ch = this.chickens[i];
			if (!ch.alive) {
				ch.deadT += dt;
				ch.root.rotation.z = Math.min(1.35, ch.deadT * 4.5);
				ch.root.position.y = Math.max(0, 0.2 - ch.deadT * 0.3);
				if (ch.deadT > 7) ch.root.visible = false;
				continue;
			}
			ch.cluckTimer -= dt;
			if (ch.cluckTimer <= 0) {
				ch.cluckTimer = C.rand(4.5, 11);
				this.sound.cluck(this.panFor(ch.x, ch.z));
			}
			var threatX = p.x, threatZ = p.z;
			var near = p.alive && Math.hypot(p.x - ch.x, p.z - ch.z) < 3.2;
			if (!near) {
				for (var bi = 0; bi < this.bots.length; bi++) {
					var bb = this.bots[bi];
					if (!bb.alive) continue;
					if (Math.hypot(bb.x - ch.x, bb.z - ch.z) < 2.9) {
						threatX = bb.x; threatZ = bb.z; near = true; break;
					}
				}
			}
			ch.flee = near;
			if (ch.flee) {
				var dx = ch.x - threatX, dz = ch.z - threatZ;
				var len = Math.hypot(dx, dz) || 1;
				ch.targetYaw = Math.atan2(-dx / len, -dz / len);
				ch.speed = 1.9;
				ch.walkTimer = 0.35;
			} else {
				ch.walkTimer -= dt;
				if (ch.walkTimer <= 0) {
					if (Math.random() < 0.32) {
						ch.speed = 0;
						ch.walkTimer = C.rand(0.9, 2.4);
					} else {
						ch.targetYaw = Math.random() * Math.PI * 2;
						ch.speed = C.rand(0.45, 0.9);
						ch.walkTimer = C.rand(1.2, 3.4);
					}
				}
			}
			var turn = 1 - Math.exp(-6 * dt);
			ch.yaw += Math.atan2(Math.sin(ch.targetYaw - ch.yaw), Math.cos(ch.targetYaw - ch.yaw)) * turn;
			var spd = ch.speed;
			if (spd > 0) {
				var wx = ch.x - Math.sin(ch.yaw) * spd * dt;
				var wz = ch.z - Math.cos(ch.yaw) * spd * dt;
				var chy = ch.y != null ? ch.y : this.floorYAt(ch.x, ch.z);
				var nyX = this.floorYAt(wx, ch.z, chy);
				if (Math.abs(nyX - chy) <= 0.55 && !this.collidesBot(wx, ch.z, 0.24, nyX)) { ch.x = wx; chy = nyX; }
				else { ch.targetYaw += Math.PI * 0.7; ch.speed = 0; }
				var nyZ = this.floorYAt(ch.x, wz, chy);
				if (Math.abs(nyZ - chy) <= 0.55 && !this.collidesBot(ch.x, wz, 0.24, nyZ)) { ch.z = wz; chy = nyZ; }
				else { ch.targetYaw += Math.PI * 0.7; ch.speed = 0; }
				ch.y = chy;
				ch.phase += dt * (7 + spd * 7);
			} else {
				ch.phase += dt * 1.2;
			}
			ch.root.position.set(ch.x, (ch.y || 0) + Math.abs(Math.sin(ch.phase * 0.7)) * 0.018 * (ch.speed > 0 ? 2 : 1), ch.z);
			ch.root.rotation.y = ch.yaw;
			var leg = Math.sin(ch.phase) * (ch.speed > 0 ? 0.55 : 0.03);
			if (ch.legL) ch.legL.rotation.x = leg;
			if (ch.legR) ch.legR.rotation.x = -leg;
			var flap = Math.sin(ch.phase * 2.2) * (ch.speed > 1 ? 0.16 : 0.04);
			if (ch.wingL) ch.wingL.rotation.z = flap;
			if (ch.wingR) ch.wingR.rotation.z = -flap;
			if (ch.head) ch.head.position.y = 0.59 + Math.sin(ch.phase * 2.3) * 0.008;
		}
	};

	RangeGame.prototype.killChicken = function (ch, point) {
		if (!ch || !ch.alive) return;
		ch.alive = false;
		ch.deadT = 0;
		this.sound.squawk(this.panFor(ch.x, ch.z));
		this.spawnSparks(point || new THREE.Vector3(ch.x, 0.4, ch.z), 0xf0e6d0, 18, 2.6);
	};

	RangeGame.prototype.spawnTargets = function () {
		this.clearTargets();
		var spawn = (this.world && this.world.practiceSpawn) || C.PRACTICE_SPAWN || C.PLAYER_SPAWN;
		var list = (this.world && this.world.practiceTargets) || C.PRACTICE_TARGETS || [];
		for (var i = 0; i < list.length; i++) {
			var s = list[i];
			var ty = s.y != null ? s.y : this.floorYAt(s.x, s.z);
			if (this.collidesBot(s.x, s.z, 0.42, ty)) continue;
			var scale = s.scale || 1;
			var built = C.buildPracticeTarget(s.type, scale);
			var yaw = Math.atan2(spawn.x - s.x, spawn.z - s.z);
			built.root.position.set(s.x, ty, s.z);
			built.root.rotation.y = yaw;
			built.face.userData = { target: null, part: 'target' };
			this.scene.add(built.root);
			var target = {
				root: built.root, pivot: built.pivot, hitMesh: built.face,
				x: s.x, z: s.z, baseX: s.x, baseZ: s.z,
				baseYaw: yaw, scale: scale, kind: s.type,
				move: s.move || 0, phase: Math.random() * Math.PI * 2,
				down: false, downT: 0, hits: 0,
				materials: built.materials
			};
			built.face.userData.target = target;
			this.targets.push(target);
		}
	};

	RangeGame.prototype.clearTargets = function () {
		for (var i = 0; i < this.targets.length; i++) {
			var t = this.targets[i];
			if (!t.root) continue;
			t.root.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
			});
			if (t.root.parent) t.root.parent.remove(t.root);
			(t.materials || []).forEach(function (m) {
				if (m.map) { try { m.map.dispose(); } catch (e) {} }
				try { m.dispose(); } catch (e2) {}
			});
		}
		this.targets.length = 0;
	};

	RangeGame.prototype.updateTargets = function (dt) {
		for (var i = 0; i < this.targets.length; i++) {
			var t = this.targets[i];
			if (t.down) {
				t.downT += dt;
				t.pivot.rotation.x = -1.28 * Math.min(1, t.downT * 4.5);
				if (t.downT >= 2.4) {
					t.down = false;
					t.downT = 0;
					t.pivot.rotation.x = 0;
					t.root.visible = true;
					t.x = t.baseX;
					t.root.position.x = t.x;
				}
			} else {
				if (t.move) {
					t.phase += dt * 0.9;
					t.x = t.baseX + Math.sin(t.phase) * t.move;
					t.root.position.x = t.x;
				}
				t.pivot.rotation.x = Math.sin(t.phase * 0.7) * 0.006;
			}
		}
	};

	RangeGame.prototype.hitPracticeTarget = function (target, hit) {
		if (!target || target.down) return false;
		target.down = true;
		target.downT = 0;
		target.hits++;
		var points = 10;
		var center = false;
		if (hit && hit.uv) {
			var d = Math.hypot(hit.uv.x - 0.5, hit.uv.y - 0.5);
			center = d < 0.11;
			points = center ? 25 : d < 0.23 ? 15 : 10;
		}
		this.practiceStats.score += points;
		this.practiceStats.hits++;
		this.practiceStats.targets++;
		if (center) this.practiceStats.centers++;
		this.sound.target(center);
		this.spawnSparks(hit && hit.point ? hit.point : new THREE.Vector3(target.x, 1.3, target.z), center ? 0xffd05a : 0xffb36b, center ? 16 : 10, 3.2);
		this.updatePracticeHUD();
		return true;
	};

	/* ======================================================================
	   the C4 objective and the spectator camera
	   ====================================================================== */
	RangeGame.prototype.nearestSite = function (x, z) {
		var best = null, bestD = 1e9;
		for (var i = 0; i < this.world.sites.length; i++) {
			var s = this.world.sites[i];
			var d = Math.hypot(x - s.x, z - s.z);
			if (d < bestD) { bestD = d; best = s; }
		}
		return best;
	};

	RangeGame.prototype.clearBomb = function () {
		this.detachBombCarrier();
		if (this.bombGroup) {
			this.scene.remove(this.bombGroup);
			this.bombGroup.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				if (o.material) { try { o.material.dispose(); } catch (e2) {} }
			});
			this.bombGroup = null;
			this.bombModel = null;
		}
		this.bomb = null;
		this.playerDefusing = false;
		this.bombCarryMesh = null;
		if (this.el.bombhud) this.el.bombhud.hidden = true;
		if (this.el.defuse) this.el.defuse.hidden = true;
	};

	RangeGame.prototype.detachBombCarrier = function () {
		if (this.bombCarryMesh) {
			var parent = this.bombCarryMesh.parent;
			if (parent) parent.remove(this.bombCarryMesh);
			this.bombCarryMesh.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				if (o.material) { try { o.material.dispose(); } catch (e2) {} }
			});
			this.bombCarryMesh = null;
		}
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.bombPack) { b.bombPack = null; }
			b.hasBomb = false;
		}
		if (this.bomb) this.bomb.carrier = null;
		this.playerHasBomb = false;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
	};

	RangeGame.prototype.attachBombCarrier = function (bot) {
		if (!bot || !this.bomb) return;
		this.detachBombCarrier();
		var g = new THREE.Group();
		var caseMat = new THREE.MeshStandardMaterial({ color: 0x39402f, roughness: 0.6, metalness: 0.32 });
		var ledMat = new THREE.MeshBasicMaterial({ color: 0xff3b22 });
		var body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.3, 0.18), caseMat);
		body.castShadow = true;
		g.add(body);
		var led = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.02), ledMat);
		led.position.set(0.12, 0.06, 0.095);
		g.add(led);
		var strap = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.22), new THREE.MeshStandardMaterial({ color: 0x2a2b25, roughness: 0.9 }));
		strap.position.y = 0.14;
		g.add(strap);
		g.position.set(0, 1.25, -0.34);
		g.rotation.x = 0.08;
		bot.root.add(g);
		bot.bombPack = g;
		bot.hasBomb = true;
		this.bombCarryMesh = g;
		this.bomb.carrier = bot;
		this.bomb.state = 'carried';
		this.playerHasBomb = false;
	};

	RangeGame.prototype.givePlayerBomb = function () {
		if (!this.bomb) return;
		this.detachBombCarrier();
		this.bomb.state = 'carried';
		this.bomb.carrier = this.player;
		this.bomb.x = this.player.x;
		this.bomb.z = this.player.z;
		this.bomb.plantProgress = 0;
		this.playerHasBomb = true;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		if (this.el.c4tag) this.el.c4tag.hidden = false;
	};

	RangeGame.prototype.createBombWorldModel = function (x, z, dropped, y) {
		if (this.bombGroup) {
			this.scene.remove(this.bombGroup);
			this.bombGroup.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				if (o.material) { try { o.material.dispose(); } catch (e2) {} }
			});
			this.bombGroup = null;
		}
		var model = C.buildBomb();
		var by = y != null ? y : this.floorYAt(x, z);
		model.group.position.set(x, by, z);
		model.group.rotation.y = dropped ? C.rand(0, 6.28) : -0.2;
		this.scene.add(model.group);
		var glow = new THREE.Sprite(new THREE.SpriteMaterial({
			map: this.tex.glow, color: 0xff4a2a, transparent: true, opacity: 0.5,
			blending: THREE.AdditiveBlending, depthWrite: false
		}));
		glow.scale.set(1.35, 1.35, 1);
		glow.position.y = 0.3;
		model.group.add(glow);
		model.glow = glow;
		this.bombGroup = model.group;
		this.bombModel = model;
		return model;
	};

	RangeGame.prototype.choosePlantSpot = function (bot, site) {
		if (!site) site = this.nearestSite(bot.x, bot.z);
		var spots = (site && site.plantSpots) || [];
		var best = null, bestD = 1e9;
		for (var i = 0; i < spots.length; i++) {
			var s = spots[i];
			if (this.collidesBot(s.x, s.z, 0.34)) continue;
			var d = Math.hypot(s.x - bot.x, s.z - bot.z);
			if (d < bestD) { bestD = d; best = s; }
		}
		return best || { x: site ? site.x : bot.x, z: site ? site.z : bot.z, name: 'DEFAULT' };
	};

	RangeGame.prototype.plantBomb = function (bot) {
		if (!this.bomb || (this.bomb.state !== 'carried' && this.bomb.state !== 'planting')) return;
		var site = this.nearestSite(bot.x, bot.z);
		if (!site) return;
		var spot = this.choosePlantSpot(bot, site);
		var b = this.bomb;
		b.state = 'planted';
		b.site = site.id;
		b.x = spot.x; b.z = spot.z;
		b.y = spot.y != null ? spot.y : this.floorYAt(spot.x, spot.z, bot.y);
		b.fuse = C.BOMB ? C.BOMB.fuse : 40;
		b.plantProgress = 0;
		b.beepTimer = 0.15;
		b.ledPhase = 0;
		b.planter = null;
		bot.hasBomb = false;
		bot.planting = false;
		bot.plantProgress = 0;
		bot.role = 'guard';
		this.detachBombCarrier();
		b.carrier = null;
		this.createBombWorldModel(spot.x, spot.z, false, b.y);
		this.emitBombEvent('planted', b.x, b.y, b.z, site.id, bot);
		this.emitSoundEvent('plant', b.x, b.y, b.z, 35, 'T', bot.id);
		for (var si = 0; si < this.bots.length; si++) {
			var sb = this.bots[si];
			sb.supportTarget = null;
			sb.supportUntil = 0;
			sb.supportAlertId = 0;
		}
		this.announce('BOMB PLANTED', 'SITE ' + site.id + ' — ' + this.tr('DEFUSE IT') + ' (' + (spot.name || 'C4') + ')');
		this.sound.tone({ freq: 620, to: 940, dur: 0.16, gain: 0.18, type: 'square' });
		this.sound.tone({ freq: 1240, dur: 0.1, gain: 0.09, type: 'sine', delay: 0.12 });
		this.updateHostiles();
	};

	RangeGame.prototype.dropBomb = function (bot) {
		if (!this.bomb) return;
		if (this.bomb.state !== 'carried' && this.bomb.state !== 'planting') return;
		var b = this.bomb;
		b.state = 'dropped';
		b.x = bot.x;
		b.y = bot.feetY != null ? bot.feetY : (bot.y != null ? bot.y : this.floorYAt(bot.x, bot.z));
		b.z = bot.z;
		b.plantProgress = 0;
		b.defuseProgress = 0;
		b.playerDefuseProgress = 0;
		b.planter = null;
		bot.planting = false;
		bot.plantProgress = 0;
		this.detachBombCarrier();
		b.carrier = null;
		this.createBombWorldModel(bot.x, bot.z, true, b.y);
		this.emitBombEvent('dropped', b.x, b.y, b.z, b.site, bot);
		this.announce('BOMB DROPPED', 'RECOVER THE C4');
	};

	RangeGame.prototype.prepareBombCarrier = function (bot) {
		if (!bot) return;
		var site = this.nearestSite(bot.x, bot.z) || this.siteById(this.tSite) || this.world.sites[0];
		if (!site) return;
		bot.role = 'carrier';
		bot.site = site.id;
		bot.atSite = false;
		bot.plantSpot = null;
		bot.planting = false;
		bot.plantProgress = 0;
		bot.routeIndex = 0;
		bot.path = null;
		bot.pathGoal = null;
		bot.think = 0;
		bot.route = [this.snapFreePoint(site.x, site.z, 0.46)];
		/* The rest of the squad regroups on the same site for the deployment. */
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b === bot || b.team !== 'T' || !b.alive || b.dead || b.planting) continue;
			b.site = site.id;
			b.atSite = false;
			b.plantSpot = null;
			b.route = [this.snapFreePoint(site.x, site.z, 0.46)];
			b.routeIndex = 0;
			b.path = null;
			b.pathGoal = null;
			b.think = 0;
		}
	};

	RangeGame.prototype.pickupBomb = function (bot) {
		if (!this.bomb || this.bomb.state !== 'dropped') return;
		if (Math.hypot(bot.x - this.bomb.x, bot.z - this.bomb.z) > 1.7) return;
		if (this.bombGroup) {
			this.scene.remove(this.bombGroup);
			this.bombGroup.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				if (o.material) { try { o.material.dispose(); } catch (e2) {} }
			});
			this.bombGroup = null;
			this.bombModel = null;
		}
		this.bomb.state = 'carried';
		this.attachBombCarrier(bot);
		this.prepareBombCarrier(bot);
		this.emitBombEvent('picked', bot.x, bot.y || 0, bot.z, null, bot);
	};

	RangeGame.prototype.defuseTime = function () {
		return this.defuseKit ? (C.BOMB ? C.BOMB.defuseKit : 5) : (C.BOMB ? C.BOMB.defuse : 10);
	};

	RangeGame.prototype.defuseBomb = function (by) {
		if (!this.bomb || this.bomb.state !== 'planted') return;
		this.bomb.state = 'defused';
		this.bomb.playerDefuseProgress = this.defuseTime();
		this.playerDefusing = false;
		if (this.bombModel) {
			try {
				this.bombModel.ledMat.color.setHex(0x7dffb0);
				this.bombModel.glow.material.color.setHex(0x7dffb0);
			} catch (e) {}
		}
		var name = (by === 'player') ? 'YOU' : (by && by.name ? by.name : 'CT');
		this.emitBombEvent('defused', this.bomb.x, this.bomb.y || 0, this.bomb.z, this.bomb.site, by);
		this.announce('BOMB DEFUSED', this.tr(name) + ' — COUNTER-TERRORISTS WIN');
		this.sound.tone({ freq: 880, to: 440, dur: 0.4, gain: 0.2, type: 'triangle' });
		this.addKillFeed(name, 'C4', 'DEFUSE', false, by === 'player');
		this.endRound(true, 'The bomb was defused.', 'defuse');
	};

	RangeGame.prototype.explodeBomb = function () {
		if (!this.bomb || this.bomb.state === 'exploded' || this.bomb.state === 'defused') return;
		this.bomb.state = 'exploded';
		var bx = this.bomb.x, bz = this.bomb.z;
		this.sound.explode();
		this.shake = 1.3;
		this.flashDamage();
		if (this.el.flash) {
			var self = this;
			this.el.flash.classList.add('is-head');
			setTimeout(function () { if (self.el.flash) self.el.flash.classList.remove('is-head'); }, 420);
		}
		this.spawnSparks(new THREE.Vector3(bx, (this.bomb.y || 0) + 1.2, bz), 0xffb060, 46, 9);
		if (this.bombGroup) this.bombGroup.visible = false;
		this.emitBombEvent('exploded', bx, this.bomb.y || 0, bz, this.bomb.site, null);
		this.announce('BOMB DETONATED', 'SITE ' + (this.bomb.site || '?') + ' — TERRORISTS WIN');
		if (this.player.alive && Math.hypot(this.player.x - bx, this.player.z - bz) < 18) {
			this.player.health = 0;
			this.player.alive = false;
			this.playerWasKilledLastRound = true;
			this.playerDiedLastRound = true;
			this.el.hud && this.el.hud.classList.add('is-dead');
		}
		this.endRound(false, 'The bomb detonated.', 'explode');
	};

	RangeGame.prototype.nearestCTBotToBomb = function () {
		if (!this.bomb) return null;
		var best = null, bestD = 1e9;
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.team !== 'CT' || !b.alive || b.dead) continue;
			var d = Math.hypot(b.x - this.bomb.x, b.z - this.bomb.z);
			if (d < bestD) { bestD = d; best = b; }
		}
		return best;
	};

	RangeGame.prototype.pickupBombPlayer = function () {
		var b = this.bomb;
		if (!b || b.state !== 'dropped' || this.playerTeam !== 'T') return;
		if (Math.hypot(this.player.x - b.x, this.player.z - b.z) > 1.8) return;
		if (this.bombGroup) {
			this.scene.remove(this.bombGroup);
			this.bombGroup.traverse(function (o) {
				if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
				if (o.material) { try { o.material.dispose(); } catch (e2) {} }
			});
			this.bombGroup = null;
			this.bombModel = null;
		}
		b.state = 'carried';
		b.carrier = this.player;
		b.x = this.player.x;
		b.z = this.player.z;
		this.playerHasBomb = true;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		this.announce('C4 RECOVERED', 'HOLD E AT A SITE TO PLANT');
		this.sound.tone({ freq: 520, to: 760, dur: 0.12, gain: 0.12, type: 'triangle' });
	};

	RangeGame.prototype.plantPlayerBomb = function (site) {
		var b = this.bomb;
		if (!b || b.state !== 'carried' || !this.playerHasBomb) return;
		if (!site) site = this.nearestSite(this.player.x, this.player.z);
		if (!site) return;
		b.state = 'planted';
		b.site = site.id;
		b.x = this.player.x;
		b.y = this.player.feetY != null ? this.player.feetY : this.floorYAt(this.player.x, this.player.z);
		b.z = this.player.z;
		b.fuse = C.BOMB ? C.BOMB.fuse : 40;
		b.plantProgress = 0;
		b.playerPlantProgress = 0;
		b.playerDefuseProgress = 0;
		b.beepTimer = 0.15;
		b.ledPhase = 0;
		b.planter = this.player;
		this.playerHasBomb = false;
		this.playerPlanting = false;
		this.playerPlantProgress = 0;
		this.detachBombCarrier();
		this.createBombWorldModel(b.x, b.z, false, b.y);
		this.emitBombEvent('planted', b.x, b.y, b.z, site.id, 'player');
		this.emitSoundEvent('plant', b.x, b.y, b.z, 35, 'T', 'player');
		for (var si = 0; si < this.bots.length; si++) {
			var sb = this.bots[si];
			sb.supportTarget = null;
			sb.supportUntil = 0;
			sb.supportAlertId = 0;
		}
		this.announce('BOMB PLANTED', 'SITE ' + site.id + ' — DEFEND THE C4');
		this.sound.tone({ freq: 620, to: 940, dur: 0.16, gain: 0.18, type: 'square' });
		this.sound.tone({ freq: 1240, dur: 0.1, gain: 0.09, type: 'sine', delay: 0.12 });
		this.updateHostiles();
		this.updateBombHUD();
	};

	RangeGame.prototype.updatePlayerPlant = function (dt) {
		var b = this.bomb;
		var p = this.player;
		if (!b || !this.playerHasBomb || b.state !== 'carried') {
			this.playerPlanting = false;
			this.playerPlantProgress = Math.max(0, this.playerPlantProgress - dt * 2);
			return;
		}
		if (this.playerTeam !== 'T' || !p.alive || this.state !== 'playing' || !this.round || this.round.phase !== 'live') return;
		var site = this.nearestSite(p.x, p.z);
		var onSite = !!site && Math.hypot(p.x - site.x, p.z - site.z) <= site.r + 0.6;
		var moving = this.keys.w || this.keys.a || this.keys.s || this.keys.d || p.speed > 0.7 || this.input.fire;
		if (!onSite) {
			this.playerPlanting = false;
			this.playerPlantProgress = Math.max(0, this.playerPlantProgress - dt * 1.6);
			return;
		}
		if (this.input.defuse && !moving) {
			if (!this.playerPlanting) {
				this.playerPlanting = true;
				this.playerPlantProgress = 0;
				this.announce('PLANTING C4', 'HOLD E — STAY STILL');
				this.emitSoundEvent('plant', p.x, p.feetY || 0, p.z, 22, 'T', 'player');
				this.emitBombEvent('planting', p.x, p.feetY || 0, p.z, site.id, 'player');
			}
			this.playerPlantProgress += dt;
			if (this.playerPlantProgress >= (C.BOMB ? C.BOMB.plantTime : 3.2)) {
				this.plantPlayerBomb(site);
			}
		} else {
			this.playerPlanting = false;
			this.playerPlantProgress = Math.max(0, this.playerPlantProgress - dt * 2.2);
		}
	};

	RangeGame.prototype.updatePlayerDefuse = function (dt) {
		var b = this.bomb;
		var p = this.player;
		if (!b) return;
		if (this.playerTeam !== 'CT') { b.playerDefuseProgress = 0; this.playerDefusing = false; return; }
		if (b.state !== 'planted') { b.playerDefuseProgress = 0; this.playerDefusing = false; return; }
		var dist = Math.hypot(p.x - b.x, p.z - b.z);
		var near = p.alive && this.state === 'playing' && dist < 2.2 && this.round && this.round.phase === 'live';
		var moving = this.keys.w || this.keys.a || this.keys.s || this.keys.d || p.speed > 0.7 || this.input.fire;
		if (near && this.input.defuse && !moving) {
			if (!this.playerDefusing) {
				this.emitSoundEvent('defuse', b.x, b.y || 0, b.z, 22, 'CT', 'player');
				this.emitBombEvent('defusing', b.x, b.y || 0, b.z, b.site, 'player');
			}
			this.playerDefusing = true;
			b.playerDefuseProgress += dt;
			if (b.playerDefuseProgress >= this.defuseTime()) {
				b.playerDefuseProgress = this.defuseTime();
				this.defuseBomb('player');
			}
		} else {
			this.playerDefusing = false;
			b.playerDefuseProgress = Math.max(0, b.playerDefuseProgress - dt * 2.2);
		}
	};

	RangeGame.prototype.updateBomb = function (dt) {
		var b = this.bomb;
		if (!b) return;
		var now = this.now;
		if (b.state === 'carried' || b.state === 'planting') {
			if (b.carrier) {
				b.x = b.carrier.x; b.z = b.carrier.z;
				b.y = b.carrier === this.player ? (this.player.feetY || 0) : (b.carrier.y || 0);
			}
			if (b.state === 'planting' && b.planter && (!b.planter.alive || b.planter.dead)) {
				this.dropBomb(b.planter);
			}
			if (b.carrier === this.player) this.updatePlayerPlant(dt);
		} else if (b.state === 'dropped') {
			/* a terrorist close enough picks the C4 back up */
			var ts = this.teamBots('T', true);
			for (var i = 0; i < ts.length; i++) {
				var t = ts[i];
				if (Math.hypot(t.x - b.x, t.z - b.z) < 1.55 && Math.abs((t.y || 0) - (b.y || 0)) < 1.4) { this.pickupBomb(t); break; }
			}
			if (this.playerTeam === 'T' && this.player.alive &&
				Math.hypot(this.player.x - b.x, this.player.z - b.z) < 1.7 &&
				this.input.defuse && this.round && this.round.phase === 'live') {
				this.pickupBombPlayer();
			}
			if (this.bombGroup) {
				this.bombGroup.position.y = (b.y != null ? b.y : this.floorYAt(b.x, b.z)) + Math.sin(this.gameTime * 2.4) * 0.02;
			}
		} else if (b.state === 'planted') {
			b.fuse -= dt;
			b.ledPhase += dt;
			var interval = b.fuse > 22 ? 1.15 : b.fuse > 11 ? 0.62 : 0.3;
			b.beepTimer -= dt;
			if (b.beepTimer <= 0) {
				b.beepTimer = interval;
				var distP = Math.hypot(this.player.x - b.x, this.player.z - b.z);
				var att = C.clamp(1 - distP / 80, 0.1, 1);
				this.sound.tone({ freq: b.fuse < 11 ? 1400 : 1050, dur: 0.05, gain: 0.09 * att, type: 'square', pan: this.panFor(b.x, b.z) });
				if (b.fuse < 8) this.sound.tone({ freq: 1800, dur: 0.04, gain: 0.05, type: 'sine' });
				this.emitSoundEvent('bomb_beep', b.x, b.y || 0, b.z, 36, 'T', null);
			}
			if (this.bombModel) {
				var on = Math.sin(b.ledPhase * (b.fuse < 11 ? 22 : 10)) > 0;
				this.bombModel.ledMat.color.setHex(on ? 0xff3b22 : 0x4a1208);
				if (this.bombModel.glow) this.bombModel.glow.material.opacity = on ? 0.62 : 0.16;
				this.bombModel.group.rotation.y += dt * 0.12;
			}
			/* bot defuser: botAI explicitly starts/stops defuse (allowing fake-defuses!) */
			if (this.playerDefusing) {
				b.defuser = null;
				b.defuseProgress = 0;
			} else {
				if (!this.botAI && (!b.defuser || !b.defuser.alive || b.defuser.dead)) {
					var best = this.nearestCTBotToBomb();
					if (best && Math.hypot(best.x - b.x, best.z - b.z) < 38) b.defuser = best;
				}
				if (b.defuser) {
					var d = b.defuser;
					if (!d.alive || d.dead || Math.hypot(d.x - b.x, d.z - b.z) > 2.2) {
						b.defuseProgress = Math.max(0, b.defuseProgress - dt * 2.5);
						if (!d.alive || d.dead) b.defuser = null;
					} else {
						b.defuseProgress += dt;
						if (b.defuseProgress >= (d.defuseTime || 10)) {
							b.defuseProgress = d.defuseTime || 10;
							this.defuseBomb(d);
						}
					}
				}
			}
			this.updatePlayerDefuse(dt);
			if (b.fuse <= 0) { b.fuse = 0; this.explodeBomb(); }
		}
		this.updateBombHUD();
	};

	RangeGame.prototype.updateBombHUD = function () {
		var e = this.el;
		var b = this.bomb;
		if (!e) return;
		var planted = !!(b && b.state === 'planted');
		if (e.bombhud) {
			e.bombhud.hidden = !planted;
			if (planted) {
				var fuseTxt = Math.max(0, b.fuse).toFixed(1);
				text(e.bombTimer, fuseTxt);
				text(e.bombSite, 'SITE ' + (b.site || '?'));
				e.bombhud.classList.toggle('is-critical', b.fuse < 10);
				var prog = Math.max(b.playerDefuseProgress || 0, b.defuseProgress || 0);
				var total = this.defuseTime();
				var pct = C.clamp(prog / total, 0, 1) * 100;
				if (e.bombBar) e.bombBar.style.width = pct + '%';
			}
		}
		if (e.c4tag) e.c4tag.hidden = !this.playerHasBomb;
		if (e.defuse) {
			var showDefuse = false, defuseOn = false;
			var plantSite = null;
			if (this.playerTeam === 'T' && this.player.alive) {
				if (this.playerHasBomb && b && b.state === 'carried') {
					plantSite = this.nearestSite(this.player.x, this.player.z);
					var onSite = !!plantSite && Math.hypot(this.player.x - plantSite.x, this.player.z - plantSite.z) <= plantSite.r + 0.6;
					if (onSite && this.round && this.round.phase === 'live' && this.state === 'playing') {
						showDefuse = true;
						defuseOn = !!this.playerPlanting;
						var plantTotal = C.BOMB ? C.BOMB.plantTime : 3.2;
						if (e.defuseText) text(e.defuseText, this.playerPlanting ? 'PLANTING C4' : (this.isTouch ? 'HOLD USE TO PLANT' : 'HOLD E TO PLANT'));
						if (e.defuseKitLabel) text(e.defuseKitLabel, 'C4 · SITE ' + plantSite.id + ' · ' + plantTotal.toFixed(1) + 's');
						if (e.defuseBar) e.defuseBar.style.width = C.clamp((this.playerPlantProgress || 0) / plantTotal, 0, 1) * 100 + '%';
					}
				} else if (b && b.state === 'dropped' && Math.hypot(this.player.x - b.x, this.player.z - b.z) < 1.8) {
					showDefuse = true;
					if (e.defuseText) text(e.defuseText, 'PRESS E TO RECOVER THE C4');
					if (e.defuseKitLabel) text(e.defuseKitLabel, 'BOMB DROPPED');
					if (e.defuseBar) e.defuseBar.style.width = '0%';
				}
			} else if (this.playerTeam === 'CT') {
				var near = planted && this.player.alive && Math.hypot(this.player.x - b.x, this.player.z - b.z) < 2.2;
				showDefuse = near;
				if (near) {
					defuseOn = !!this.playerDefusing;
					var canKit = this.defuseKit;
					var seconds = this.defuseTime();
					if (e.defuseText) {
						text(e.defuseText, this.playerDefusing ? 'DEFUSING' : (this.isTouch ? 'HOLD USE TO DEFUSE' : 'HOLD E TO DEFUSE'));
					}
					if (e.defuseKitLabel) text(e.defuseKitLabel, this.tr(canKit ? 'KIT' : 'NO KIT') + ' · ' + seconds.toFixed(0) + 's');
					if (e.defuseBar) e.defuseBar.style.width = C.clamp((b.playerDefuseProgress || 0) / seconds, 0, 1) * 100 + '%';
				}
			}
			e.defuse.hidden = !showDefuse;
			e.defuse.classList.toggle('is-on', defuseOn);
		}
		if (e.kit) {
			e.kit.hidden = !(this.defuseKit && this.playerTeam === 'CT');
		}
	};

	RangeGame.prototype.selectSpectateTarget = function () {
		var best = null, bestD = 1e9;
		var p = this.player;
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.team !== this.playerTeam || !b.alive || b.dead) continue;
			var d = Math.hypot(b.x - p.x, b.z - p.z);
			if (d < bestD) { bestD = d; best = b; }
		}
		this.spectateTarget = best;
		return best;
	};

	RangeGame.prototype.restoreSpectateBody = function () {
		if (this._specHiddenBot && this._specHiddenBot.root) this._specHiddenBot.root.visible = true;
		this._specHiddenBot = null;
	};

	RangeGame.prototype.hideSpectateBody = function (t) {
		this.restoreSpectateBody();
		if (t && t.root) {
			t.root.visible = false;
			this._specHiddenBot = t;
		}
		if (this.playerBody) this.playerBody.visible = false;
	};

	RangeGame.prototype.beginSpectate = function () {
		if (this.spectating) return;
		this.spectating = true;
		this.selectSpectateTarget();
		if (this.spectateTarget) {
			this.hideDeathCam();
			this.hideSpectateBody(this.spectateTarget);
		}
		if (this.el.spectate) this.el.spectate.hidden = false;
		if (this.el.hud) {
			this.el.hud.classList.remove('is-dead');
			this.el.hud.classList.add('is-spectating');
		}
		this.updateSpectateHUD();
	};

	RangeGame.prototype.cycleSpectateTarget = function (dir) {
		var list = [];
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.team === this.playerTeam && b.alive && !b.dead) list.push(b);
		}
		if (!list.length) { this.restoreSpectateBody(); this.spectateTarget = null; this.updateSpectateHUD(); return; }
		var idx = list.indexOf(this.spectateTarget);
		idx = (idx + (dir || 1) + list.length) % list.length;
		this.spectateTarget = list[idx];
		this.hideSpectateBody(this.spectateTarget);
		if (this.el.spectate) this.el.spectate.hidden = false;
		if (this.el.hud) this.el.hud.classList.add('is-spectating');
		this.updateSpectateHUD();
		this.sound.tone({ freq: 620, to: 860, dur: 0.06, gain: 0.05, type: 'square' });
	};

	RangeGame.prototype.hideSpectate = function () {
		this.spectating = false;
		this.spectateTarget = null;
		this.restoreSpectateBody();
		if (this.el.spectate) this.el.spectate.hidden = true;
		if (this.el.hud) this.el.hud.classList.remove('is-spectating');
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.root) b.root.visible = true;
		}
	};

	RangeGame.prototype.updateSpectateHUD = function () {
		if (!this.spectating) return;
		var t = this.spectateTarget;
		if (!t || !t.alive || t.dead) t = this.selectSpectateTarget();
		if (!t) {
			if (this.el.spectateName) text(this.el.spectateName, 'NO ROBOTS LEFT');
			if (this.el.spectateHp) text(this.el.spectateHp, '0');
			if (this.el.spectateAmmo) text(this.el.spectateAmmo, '0');
			return;
		}
		this.spectateTarget = t;
		if (this._specHiddenBot !== t) this.hideSpectateBody(t);
		var hp = Math.max(0, Math.round(t.hp));
		var tel = this.botTelemetryFor(t);
		if (this.el.spectateName) text(this.el.spectateName, t.name);
		if (this.el.spectateTier) {
			text(this.el.spectateTier, tel.tierLabel);
			this.el.spectateTier.setAttribute('data-tier', tel.tierId);
		}
		if (this.el.spectateRole) text(this.el.spectateRole, tel.role);
		if (this.el.spectateAction) text(this.el.spectateAction, tel.action);
		if (this.el.spectateAlive) text(this.el.spectateAlive, String(this.aliveTeamCount(this.playerTeam)));
		if (this.el.spectateHp) text(this.el.spectateHp, hp);
		if (this.el.spectateAmmo) text(this.el.spectateAmmo, t.ammo != null ? t.ammo : '—');
		if (this.el.health) text(this.el.health, hp);
		if (this.el.armor) text(this.el.armor, t.armor != null ? Math.max(0, Math.round(t.armor)) : '0');
		var hbar = this.el.healthbar ? this.el.healthbar.querySelector('em') : null;
		if (hbar) hbar.style.width = clamp(hp / Math.max(1, t.maxHp) * 100, 0, 100) + '%';
		var hpar = this.el.health && this.el.health.parentNode;
		if (hpar) hpar.classList.toggle('is-low', hp <= 25);
		var def = t.weaponDef || (t.weapons && t.weapons[t.weaponIndex] && t.weapons[t.weaponIndex].def);
		if (def) {
			if (this.el.weapon) text(this.el.weapon, def.name);
			if (this.el.slot) text(this.el.slot, def.category || def.slot);
			if (this.el.ammo) text(this.el.ammo, t.ammo != null ? t.ammo : '—');
			if (this.el.reserve) text(this.el.reserve, '—');
			if (this.el.ammo && this.el.ammo.parentNode) {
				this.el.ammo.parentNode.classList.toggle('is-low', t.ammo != null && t.magSize && t.ammo <= Math.max(1, Math.floor(t.magSize * 0.2)));
			}
		}
	};

	RangeGame.prototype.updateSpectateCamera = function () {
		var t = this.spectateTarget;
		if (!t || !t.alive || t.dead) t = this.selectSpectateTarget();
		if (!t) {
			this.restoreSpectateBody();
			if (this.playerBody) this.playerBody.visible = true;
			this.updateDeathCamera();
			return;
		}
		this.spectateTarget = t;
		if (this._specHiddenBot !== t) this.hideSpectateBody(t);
		var cam = this.camera;
		var eye = this.botEyeY(t) + Math.sin(t.walkPhase || 0) * 0.012;
		var aimY = t.aimYaw != null ? t.aimYaw : (t.yaw || 0);
		var yaw = Math.atan2(-Math.sin(aimY), -Math.cos(aimY));
		var pitch = clamp(t.aimPitch || 0, -1.42, 1.42);
		cam.fov = (t.scoped && t.weaponDef && t.weaponDef.scope) ? (t.weaponDef.scopeFov || 34) : 74;
		cam.position.set(t.x, eye, t.z);
		cam.rotation.set(pitch, yaw, 0);
		cam.updateProjectionMatrix();
		this.updateSpectateHUD();
	};

	RangeGame.prototype.updateRoundNo = function () {
		text(this.el.roundWord, this.practice ? 'PRACTICE' : 'ROUND');
		text(this.el.roundNo, this.practice ? '' : this.match.round);
		text(this.el.pauseRound, this.match.round);
		text(this.el.boardRound, this.match.round);
	};

	RangeGame.prototype.updateScoreHUD = function () {
		text(this.el.scoreCt, this.match.ct);
		text(this.el.scoreT, this.match.t);
		text(this.el.boardCt, this.match.ct);
		text(this.el.boardT, this.match.t);
		if (this.el.pauseScore) text(this.el.pauseScore, this.match.ct + ' — ' + this.match.t);
		this.updatePips();
	};

	RangeGame.prototype.updatePips = function () {
		if (!this.el.pips) return;
		var history = this.roundHistory.slice(-13);
		var html = '';
		for (var i = 0; i < 13; i++) {
			if (history[i]) html += '<i class="is-' + history[i] + '"></i>';
			else html += '<i></i>';
		}
		this.el.pips.innerHTML = html;
	};

	RangeGame.prototype.updateHostiles = function () {
		var enemyAlive = 0, allyAlive = this.player.alive ? 1 : 0;
		for (var i = 0; i < this.bots.length; i++) {
			if (!this.bots[i].alive) continue;
			if (this.bots[i].team === this.playerTeam) allyAlive++;
			else enemyAlive++;
		}
		text(this.el.hostiles, enemyAlive);
		if (this.el.hostileLabel) text(this.el.hostileLabel, this.enemyTeam === 'T' ? 'TERRORISTS' : 'COUNTER-TERRORISTS');
		if (this.el.hostileDots) {
			var html = '';
			for (var d = 0; d < enemyAlive; d++) html += '<span></span>';
			this.el.hostileDots.innerHTML = html;
		}
		if (this.el.allies) text(this.el.allies, allyAlive);
		if (this.el.allyLabel) text(this.el.allyLabel, this.playerTeam === 'CT' ? 'CT ALIVE' : 'T ALIVE');
		if (this.el.allyDots) {
			var html2 = '';
			for (var a = 0; a < allyAlive; a++) html2 += '<span></span>';
			this.el.allyDots.innerHTML = html2;
		}
	};

	RangeGame.prototype.updateRoundTimer = function () {
		if (this.practice) {
			text(this.el.roundTimer, '∞');
			if (this.el.phaseLabel) text(this.el.phaseLabel, 'PRACTICE');
			return;
		}
		var val;
		var bomb = this.bomb;
		var planted = bomb && bomb.state === 'planted';
		if (this.state === 'roundover' || this.state === 'matchover') val = '0:00';
		else if (this.round && this.round.phase === 'freeze') val = fmtTime(this.round.freezeLeft);
		else if (planted) val = fmtTime(Math.max(0, bomb.fuse));
		else if (this.round) val = fmtTime(this.round.timer);
		else val = '1:55';
		text(this.el.roundTimer, val);
		if (this.el.roundTimer) this.el.roundTimer.classList.toggle('is-bomb', !!planted);
		if (this.el.phaseLabel) {
			var label = 'BUY TIME';
			if (this.state === 'roundover') label = 'ROUND OVER';
			else if (this.state === 'matchover') label = 'MATCH OVER';
			else if (planted) label = this.playerDefusing ? 'DEFUSING' : 'BOMB PLANTED';
			else if (this.round && this.round.phase === 'live') label = 'LIVE';
			text(this.el.phaseLabel, label);
		}
	};

	RangeGame.prototype.updateBuyHint = function () {
		if (!this.el.buyhint) return;
		var show = !this.spectatorMode && this.state === 'playing' && (this.practice || (this.round && this.round.phase === 'freeze'));
		this.el.buyhint.classList.toggle('is-hidden', !show);
		var mode = this.practice ? 'practice' : 'live';
		if (this._buyHintMode !== mode) {
			this._buyHintMode = mode;
			var tag = this.el.buyhint.querySelector('span');
			var line = this.el.buyhint.querySelector('b');
			if (tag) text(tag, this.practice ? 'FREE ARMORY' : 'BUY PHASE');
			if (line) line.innerHTML = '<kbd>B</kbd> ' + escapeHTML(this.tr(this.practice ? 'TRY ANY WEAPON' : 'OPEN BUY MENU'));
		}
	};

	RangeGame.prototype.announce = function (main, sub) {
		var a = this.el.announce;
		if (!a) return;
		main = this.tr(main);
		sub = sub ? this.tr(sub) : '';
		a.innerHTML = escapeHTML(main) + (sub ? '<small>' + escapeHTML(sub) + '</small>' : '');
		a.classList.remove('is-show', 'is-stay');
		void a.offsetWidth;
		a.classList.add('is-show');
	};

	/* ======================================================================
	   the loop
	   ====================================================================== */
	RangeGame.prototype.beginLoop = function () {
		var self = this;
		this.lastTime = performance.now();
		function frame(now) {
			self.raf = global.requestAnimationFrame(frame);
			var dt = Math.min((now - self.lastTime) / 1000, 0.05);
			if (dt < 0) dt = 0;
			self.lastTime = now;
			self.now = now;
			self.gameTime += dt;
			try {
				self.update(dt);
				self.render();
			} catch (err) {
				if (!self._loopError) {
					self._loopError = true;
					console.error('[dust range] frame error', err);
				}
			}
		}
		this.raf = global.requestAnimationFrame(frame);
	};

	RangeGame.prototype.update = function (dt) {
		this.fpsFrames++;
		this.fpsAccum += dt;
		if (this.fpsAccum >= 0.5) {
			this.fps = Math.round(this.fpsFrames / this.fpsAccum);
			this.fpsFrames = 0;
			this.fpsAccum = 0;
			if (this.el.debug) text(this.el.debug, this.fps + ' FPS · ' + (this.bots ? this.bots.filter(function (b) { return b.alive; }).length : 0) + ' BOTS');
		}

		if (this.state === 'menu' || this.state === 'boot' || this.state === 'error') {
			this.updateMenuCamera(dt);
			this.updateFx(dt);
			return;
		}
		if (this.state === 'playing') {
			if (this.practice) this.updatePractice(dt);
			else this.updateMatch(dt);
		} else if (this.state === 'buy') {
			/* The armory does not stop the clock: buy time keeps draining
			   while the player is shopping, and the menu closes itself. */
			this.updateBuyClock(dt);
			this.updateFx(dt);
			this.updateViewWeapon(dt);
		} else if (this.state === 'roundover') {
			if (this.spectatorMode) this.updateSpectator(dt);
			this.updateResult(dt);
			this.updateBotsDeath(dt);
			this.updateFx(dt);
			this.updateViewWeapon(dt);
		} else if (this.state === 'matchover') {
			this.updateFx(dt);
			this.updateViewWeapon(dt);
		} else {
			this.updateFx(dt);
			this.updateViewWeapon(dt);
		}
		this.updateHUD();
		this.updateCrosshair();
		this.updateScopeVisual();
		if (this.state === 'playing' || this.state === 'roundover' || this.state === 'buy' || this.state === 'paused') {
			this.radarTimer -= dt;
			if (this.radarTimer <= 0) {
				this.radarTimer = 0.1;
				this.drawRadar();
			}
		}
	};

	RangeGame.prototype.updateBuyClock = function (dt) {
		if (this.practice) return;
		if (!this.round || !this.match) { this.closeBuy(); return; }
		if (this.round.phase === 'freeze') {
			this.round.freezeLeft = Math.max(0, this.round.freezeLeft - dt);
			if (this.round.freezeLeft <= 0) {
				this.round.phase = 'live';
				this.markRoundLive();
				this.announce('ROUND START', this.playerTeam === 'T' ? 'PLANT THE C4 — CLEAR THE SITE' : 'DEFEND THE SITES — STOP THE C4');
				this.sound.roundStart();
				this.updateBuyHint();
				this.closeBuy();
			}
		} else {
			this.closeBuy();
		}
		this.updateRoundTimer();
		this.updateBuyHint();
	};

	RangeGame.prototype.markRoundLive = function () {
		this.roundLiveAt = this.now;
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			bot.stuck = 0;
		}
		if (this.botAI && typeof this.botAI.onRoundLive === 'function') {
			this.botAI.onRoundLive(this.now);
		}
	};

	RangeGame.prototype.updateMatch = function (dt) {
		var round = this.round;
		if (!round) return;
		if (round.phase === 'freeze') {
			round.freezeLeft -= dt;
			if (round.freezeLeft <= 0) {
				round.freezeLeft = 0;
				round.phase = 'live';
				this.markRoundLive();
				this.announce('ROUND START', this.playerTeam === 'T' ? 'PLANT THE C4 — CLEAR THE SITE' : 'DEFEND THE SITES — STOP THE C4');
				this.sound.roundStart();
				this.updateBuyHint();
				if (this.buyOpen) this.closeBuy();
			}
		}
		if (round.phase === 'live') {
			var planted = this.bomb && this.bomb.state === 'planted';
			if (!planted) {
				round.timer -= dt;
				if (round.timer <= 0) {
					round.timer = 0;
					this.endRound(true, 'Time expired before the bomb was planted.', 'time');
					return;
				}
			}
		}

		if (this.spectatorMode) {
			this.updateSpectator(dt);
			this.updateBots(dt);
			this.updateBomb(dt);
			this.updateChickens(dt);
			this.updateFx(dt);
			this.updateUtilities(dt);
			this.updateRoundTimer();
			this.updateHUD();
			this.updateCrosshair();
			this.updateBuyHint();
			this.updateBombHUD();
			this.checkRoundEnd();
			return;
		}

		this.updatePlayer(dt);
		this.checkPlayerContact(dt);
		this.updateWeapon(dt);
		this.updateBots(dt);
		this.updateBomb(dt);
		this.updateChickens(dt);
		this.updateFx(dt);
		this.updateUtilities(dt);
		this.updateRoundTimer();
		this.updateVitalsHUD();
		this.updateAmmoHUD();
		this.updateCrosshair();

		if (!this.player.alive) {
			this.deathTimer -= dt;
			this.updateDeathHUD();
			if (this.deathTimer <= 0 && !this.spectating) this.beginSpectate();
			if (this.spectating) this.updateSpectateHUD();
		}
		this.checkRoundEnd();
		this.updateBuyHint();
		this.updateBombHUD();
		this.updateContactHUD();
	};

	RangeGame.prototype.updateResult = function (dt) {
		this.resultTimer -= dt;
		if (this.el.bannerNext) {
			text(this.el.bannerNext, 'NEXT ROUND IN ' + Math.max(1, Math.ceil(this.resultTimer)));
		}
		this.updateFx(dt);
		this.updateBotsDeath(dt);
		this.updateViewWeapon(dt);
		if (this.resultTimer <= 0) this.nextRound(false);
	};

	RangeGame.prototype.nextRound = function (manual) {
		if (this.state !== 'roundover') return;
		this.hideRoundBanner();
		if (this.match.ct >= MATCH_TARGET || this.match.t >= MATCH_TARGET) {
			this.showMatch();
			return;
		}
		if (this.el.result) this.el.result.hidden = true;
		this.startRound(false);
	};

	RangeGame.prototype.endRound = function (win, reason, cause) {
		if (!this.round || this.round.ended) return;
		this.round.ended = true;
		this.round.phase = 'over';
		this.state = 'roundover';
		this.closeScoreboard();
		if (this.spectatorMode && this.specFollow) this.exitSpecFollow(true);
		this.input.fire = false;
		this.input.defuse = false;
		this.semiQueued = false;
		this.reloading = false;
		this.scoped = false;
		this.playerPlanting = false;
		if (!this.spectatorMode) this.keys.w = this.keys.a = this.keys.s = this.keys.d = false;
		this.updateBuyHint();
		this.playerDefusing = false;
		if (this.el.defuse) this.el.defuse.hidden = true;
		if (this.el.bombhud) this.el.bombhud.hidden = true;
		if (this.el.contact) this.el.contact.hidden = true;
		if (this.el.c4tag) this.el.c4tag.hidden = true;
		this.playerFlashUntil = 0;
		this.updateBlindness();
		if (this.el.announce) {
			this.el.announce.classList.remove('is-show', 'is-stay');
			this.el.announce.textContent = '';
		}

		var winner = win ? 'CT' : 'T';
		var playerWin = this.spectatorMode ? true : (winner === this.playerTeam);
		if (this.botAI && typeof this.botAI.onRoundEnd === 'function') {
			this.botAI.onRoundEnd({
				winner: winner, cause: cause || 'elim',
				round: this.match ? this.match.round : 1,
				scoreCT: (this.match ? this.match.ct : 0) + (win ? 1 : 0),
				scoreT: (this.match ? this.match.t : 0) + (win ? 0 : 1)
			});
		}
		this.roundPlayerWin = playerWin;
		var reward;
		if (this.spectatorMode) {
			reward = 0;
			this.match.lossStreak = 0;
		} else if (playerWin) {
			reward = cause === 'defuse' ? 3500 : 3250;
			this.match.lossStreak = 0;
		} else {
			reward = clamp(1400 + this.match.lossStreak * 500, 1400, 3400);
			this.match.lossStreak++;
		}
		if (win) this.match.ct++; else this.match.t++;
		this.resultReward = reward;
		this.match.money = clamp(this.match.money + reward, 0, 16000);
		/* robots run their own economy: team win/loss income, then keep the
		   loadout only if they survived the round. */
		['CT', 'T'].forEach(function (team) {
			var teamWin = team === winner;
			var teamReward;
			if (teamWin) {
				teamReward = cause === 'defuse' ? 3500 : 3250;
				this.teamLossStreak[team] = 0;
			} else {
				teamReward = clamp(1400 + (this.teamLossStreak[team] || 0) * 500, 1400, 3400);
				this.teamLossStreak[team] = (this.teamLossStreak[team] || 0) + 1;
			}
			this.botAward(team, teamReward);
			this.teamBots(team).forEach(function (bot) {
				var slot = this.botSlot(team, bot.slotIndex || 0);
				if (bot.alive && !bot.dead) {
					slot.survived = true;
					slot.armor = bot.armor || 0;
					slot.kit = !!bot.kit;
					if (slot.loadout) slot.loadout.grenades = Object.assign({}, bot.grenades || slot.loadout.grenades || {});
				}
			}, this);
		}, this);
		this.roundHistory.push(win ? 'ct' : 't');
		if (this.spectatorMode) this.sound.tone({ freq: 420, to: 620, dur: 0.18, gain: 0.07, type: 'triangle' });
		else if (playerWin) this.sound.win(); else this.sound.lose();
		this.updateScoreHUD();
		this.updatePips();
		this.updateHostiles();
		this.updateHUD();

		/* The round result is a banner, not a modal page. The next round starts
		   on its own a few seconds later (Space skips). */
		if (this.el.result) this.el.result.hidden = true;
		this.showRoundBanner(playerWin, winner, reason || '', reward);
		this.resultTimer = 3.2;
	};

	RangeGame.prototype.showRoundBanner = function (playerWin, winner, reason, reward) {
		var e = this.el;
		if (!e || !e.banner) return;
		e.banner.hidden = false;
		var bannerSide = this.spectatorMode ? winner : this.playerTeam;
		e.banner.classList.toggle('is-win', !!playerWin);
		e.banner.classList.toggle('is-loss', !playerWin);
		e.banner.classList.toggle('is-ct', bannerSide === 'CT');
		e.banner.classList.toggle('is-t', bannerSide === 'T');
		e.banner.classList.toggle('is-spectator', !!this.spectatorMode);
		if (e.bannerKicker) e.bannerKicker.textContent = this.tr('ROUND') + ' ' + this.match.round + ' · ' + (this.spectatorMode ? 'SPECTATOR' : this.tr(this.playerTeam === 'CT' ? 'COUNTER-TERRORISTS' : 'TERRORISTS'));
		text(e.bannerTitle, winner === 'CT' ? 'COUNTER-TERRORISTS WIN' : 'TERRORISTS WIN');
		text(e.bannerReason, reason || '');
		text(e.bannerScore, 'CT ' + this.match.ct + ' — ' + this.match.t + ' T');
		text(e.bannerReward, this.spectatorMode ? 'SPECTATOR' : '+' + fmtMoney(reward));
		text(e.bannerNext, 'NEXT ROUND IN 3');
	};

	RangeGame.prototype.hideRoundBanner = function () {
		if (this.el.banner) this.el.banner.hidden = true;
	};

	RangeGame.prototype.showMatch = function () {
		this.closeScoreboard();
		this.state = 'matchover';
		this.hideSpectate();
		this.clearSharedKills();
		this.hideRoundBanner();
		var myScore = this.playerTeam === 'CT' ? this.match.ct : this.match.t;
		var won = myScore >= MATCH_TARGET;
		var spect = this.spectatorMode;
		var e = this.el;
		if (e.result) e.result.hidden = true;
		if (e.banner) e.banner.hidden = true;
		if (e.pause) e.pause.hidden = true;
		if (e.buy) e.buy.hidden = true;
		if (e.spectator) e.spectator.hidden = true;
		if (e.scoreboard) e.scoreboard.hidden = true;
		if (e.matchPanel) e.matchPanel.dataset.outcome = spect ? 'spectated' : (won ? 'won' : 'lost');
		text(e.matchTitle, spect ? 'MATCH COMPLETE' : (won ? 'VICTORY' : 'DEFEAT'));
		text(e.matchCopy, spect
			? 'The match is over. CT ' + this.match.ct + ' — ' + this.match.t + ' T. Watch the final scoreboard or return to the games page.'
			: (won
				? (this.playerTeam === 'CT' ? 'The sites held. Operation complete.' : 'The sites fell. Operation complete.')
				: (this.playerTeam === 'CT' ? 'The terrorist squad took the sites. Regroup and try again.' : 'The defence held. Regroup and try again.')));
		text(e.matchCt, this.match.ct);
		text(e.matchT, this.match.t);
		text(e.matchRounds, this.match.round);
		text(e.matchKills, this.match.kills);
		text(e.matchHs, this.match.hs);
		text(e.matchAcc, (this.match.shots ? Math.round(this.match.hits / this.match.shots * 100) : 0) + '%');
		if (e.match) e.match.hidden = false;
		this.releaseLock();

		if (!spect) {
			var r = this.records;
			r.matches = (r.matches || 0) + 1;
			r.bestWins = Math.max(r.bestWins || 0, myScore);
			r.totalRounds = (r.totalRounds || 0) + myScore;
			r.bestRounds = Math.max(r.bestRounds || 0, myScore);
			r.bestKills = Math.max(r.bestKills || 0, this.match.kills);
			saveJSON(RECORDS_KEY, r);
			this.updateMenuStats();
			if (won) this.sound.win(); else this.sound.lose();
		} else {
			this.sound.tone({ freq: 420, to: 620, dur: 0.2, gain: 0.07, type: 'triangle' });
		}
	};

	RangeGame.prototype.playAgain = function () {
		if (this.state !== 'matchover') return;
		if (this.el.match) this.el.match.hidden = true;
		this.sound.ensure();
		this.resetMatch();
		this.startRound(true);
		this.focusField();
		if (!this.isTouch) this.requestLock();
	};

	RangeGame.prototype.exitToGames = function () {
		this.releaseLock();
		if (global.Router && global.Router.navigate) global.Router.navigate('games');
		else global.location.hash = '#/games';
	};

	/* ======================================================================
	   player controller
	   ====================================================================== */
	RangeGame.prototype.updatePlayer = function (dt) {
		var p = this.player;
		var input = this.input;
		if (!p.alive) {
			p.deathT += dt;
			p.deathRoll = dampAngle(p.deathRoll, 0.9, 3, dt);
			return;
		}

		var frozen = this.round && this.round.phase === 'freeze';
		var speed = 0;
		var forward = 0, strafe = 0;
		if (!frozen) {
			forward = (this.keys.w ? 1 : 0) - (this.keys.s ? 1 : 0) + input.touchMoveY;
			strafe = (this.keys.d ? 1 : 0) - (this.keys.a ? 1 : 0) + input.touchMoveX;
			forward = clamp(forward, -1, 1);
			strafe = clamp(strafe, -1, 1);
		}
		var crouch = !!(this.keys.ctrl || input.touchCrouch);
		var walk = !!this.keys.shift;
		var curDef = this.weaponDef(this.currentWeapon);
		var spdInfo = C.getWeaponMaxSpeed
			? C.getWeaponMaxSpeed(curDef, { crouch: crouch, walk: walk, scoped: this.scoped })
			: { maxSpeed: crouch ? 2.25 : walk ? 2.65 : 5.0 };
		var maxSpeed = spdInfo.maxSpeed;

		/* desired velocity in world space + crisp CS2 counter-strafe braking */
		var len = Math.hypot(forward, strafe);
		if (len > 1) { forward /= len; strafe /= len; }
		var sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
		var wishX = (-sin * forward + cos * strafe) * maxSpeed;
		var wishZ = (-cos * forward - sin * strafe) * maxSpeed;
		var curDotWish = p.vx * wishX + p.vz * wishZ;
		var counterBraking = (len < 0.05) || (curDotWish < -0.15);
		var accel = p.onGround ? (counterBraking ? 23 : 14) : 3.4;
		p.vx = C.damp(p.vx, wishX, accel, dt);
		p.vz = C.damp(p.vz, wishZ, accel, dt);
		if (p.onGround && len < 0.05 && Math.hypot(p.vx, p.vz) < 0.08) { p.vx = 0; p.vz = 0; }
		p.speed = Math.hypot(p.vx, p.vz);

		/* crouch / eye height */
		var wantCrouch = crouch;
		if (!wantCrouch && Math.abs(p.eyeTarget - 1.62) > 0.01) {
			/* only stand up when there is room */
			if (this.collidesAt(p.x, p.z, p.feetY, 1.78)) wantCrouch = true;
		}
		p.eyeTarget = wantCrouch ? 1.18 : 1.62;
		p.eye = C.damp(p.eye, p.eyeTarget, 12, dt);
		p.height = C.damp(p.height, wantCrouch ? 1.28 : 1.78, 12, dt);

		/* horizontal collision, axis separated for wall sliding + smooth ramp/stair tracking */
		var nx = p.x + p.vx * dt;
		var supX = this.supportY(nx, p.z, p.feetY, 0.24);
		if (supX <= p.feetY + 0.56 && !this.collidesAt(nx, p.z, Math.max(p.feetY, supX), p.height) && !this.collidesChicken(nx, p.z, 0.34, p.feetY)) {
			p.x = nx;
			if (p.onGround && supX >= p.feetY - 0.52) p.feetY = supX;
		} else if (this.tryStepUp(nx, p.z)) {
			p.x = nx;
		} else {
			p.vx = 0;
		}
		var nz = p.z + p.vz * dt;
		var supZ = this.supportY(p.x, nz, p.feetY, 0.24);
		if (supZ <= p.feetY + 0.56 && !this.collidesAt(p.x, nz, Math.max(p.feetY, supZ), p.height) && !this.collidesChicken(p.x, nz, 0.34, p.feetY)) {
			p.z = nz;
			if (p.onGround && supZ >= p.feetY - 0.52) p.feetY = supZ;
		} else if (this.tryStepUp(p.x, nz)) {
			p.z = nz;
		} else {
			p.vz = 0;
		}

		/* jump / gravity (jump vy=6.2 clears Xbox self-boost onto Catwalk & B Window!) */
		if ((input.jumpQueued || this.keys.space) && p.onGround && !frozen) {
			p.vy = 6.2;
			p.onGround = false;
			this.sound.jump();
			this.emitSoundEvent('footstep', p.x, p.feetY, p.z, 18, this.playerTeam, 'player');
		}
		input.jumpQueued = false;
		if (!frozen) {
			p.vy -= 18 * dt;
			p.feetY += p.vy * dt;
			var support = this.supportY(p.x, p.z, p.feetY, 0.24);
			if (p.vy <= 0 && p.feetY <= support + 0.08) {
				if (!p.onGround && p.vy < -1.2) {
					var hardLand = p.vy < -3;
					this.sound.land(hardLand);
					this.emitSoundEvent('footstep', p.x, support, p.z, hardLand ? 22 : 15, this.playerTeam, 'player');
					if (this.recoilState && curDef) {
						var landScale = clamp(Math.abs(p.vy) / 6.2, 0.35, 1.25);
						this.recoilState.landInaccuracy = Math.max(this.recoilState.landInaccuracy || 0, (curDef.inaccuracyLand || 0.025) * landScale);
					}
				}
				p.feetY = support;
				p.vy = 0;
				p.onGround = true;
			} else {
				p.onGround = false;
			}
			/* Safety void floor only — allow negative elevations like Pit (-1.0m) */
			if (p.feetY < -8) { p.feetY = this.floorYAt(p.x, p.z, 0); p.vy = 0; p.onGround = true; }
		}

		/* footsteps (silent when shift-walking or crouching) */
		if (p.onGround && p.speed > 1.2 && !frozen) {
			p.stepTimer -= dt;
			if (p.stepTimer <= 0) {
				p.stepTimer = walk ? 0.62 : crouch ? 0.72 : 0.38;
				this.sound.footstep(p.speed > 3.6);
				if (!walk && !crouch && p.speed > 2.2) {
					this.emitSoundEvent('footstep', p.x, p.feetY, p.z, 20, this.playerTeam, 'player');
				}
			}
			p.bobPhase += dt * (6 + p.speed * 0.8);
		} else {
			p.bobPhase += dt * 1.4;
		}

		/* CS2 exponential recoil & viewPunch recovery */
		if (C.stepRecoilState && this.recoilState) {
			C.stepRecoilState(this.recoilState, curDef, dt, this.now, { crouch: wantCrouch, scoped: this.scoped });
			this.recoilPitch = this.recoilState.viewPunchPitch;
			this.recoilYaw = -this.recoilState.viewPunchYaw;
		} else {
			this.recoilPitch = C.damp(this.recoilPitch, 0, 8, dt);
			this.recoilYaw = C.damp(this.recoilYaw, 0, 8, dt);
		}
		this.weaponClimb = C.damp(this.weaponClimb || 0, 0, 12, dt);
		this.weaponRoll = C.damp(this.weaponRoll || 0, 0, 12, dt);
		this.shake = C.damp(this.shake, 0, 9, dt);
		this.swayX = C.damp(this.swayX, 0, 7, dt);
		this.swayY = C.damp(this.swayY, 0, 7, dt);

		/* FOV */
		var def = curDef;
		var targetFov = this.scoped ? (def.scopeFov || 30) : 74;
		this.camera.fov = C.damp(this.camera.fov, targetFov, 16, dt);
		this.camera.updateProjectionMatrix();
	};

	RangeGame.prototype.updateCamera = function () {
		var p = this.player;
		if (this.spectatorMode) { this.updateSpectatorCamera(); return; }
		if (!p.alive) {
			if (this.spectating) this.updateSpectateCamera();
			else this.updateDeathCamera();
			return;
		}
		var bob = 0, bobX = 0;
		if (!this.reduceMotion && p.onGround && p.speed > 1.2) {
			bob = Math.sin(p.bobPhase * 2.1) * 0.012 * Math.min(p.speed / 5, 1);
			bobX = Math.cos(p.bobPhase * 1.05) * 0.008 * Math.min(p.speed / 5, 1);
		}
		var shake = this.shake;
		var sx = (Math.random() - 0.5) * shake * 0.04;
		var sy = (Math.random() - 0.5) * shake * 0.04;
		var roll = this.reduceMotion ? 0 : clamp((this.weaponRoll || 0) * 0.35, -0.025, 0.025);
		this.camera.position.set(p.x + bobX + sx, p.feetY + p.eye + bob + sy, p.z);
		var pitch = clamp(p.pitch + this.recoilPitch, -1.48, 1.48);
		var yaw = p.yaw + this.recoilYaw;
		this.camera.rotation.set(pitch, yaw, roll);
	};

	RangeGame.prototype.showDeathCam = function (fromBot, headshot) {
		var p = this.player;
		var weapon = fromBot && fromBot.weaponDef ? fromBot.weaponDef.name : 'UNKNOWN';
		this.deathInfo = {
			killer: fromBot || null,
			name: fromBot ? fromBot.name : 'THE RANGE',
			weapon: weapon,
			headshot: !!headshot
		};
		this.deathTimer = 1.4;
		if (this.el.announce) this.el.announce.classList.remove('is-show', 'is-stay');
		if (this.playerBody) {
			this.playerBody.visible = true;
			this.playerBody.position.set(p.x, p.feetY, p.z);
			this.playerBody.rotation.set(0, p.yaw, 0);
		}
		if (this.el.deathcam) this.el.deathcam.hidden = true;
		if (this.el.specHint) {
			this.el.specHint.hidden = false;
			text(this.el.specHint, (headshot ? 'HEADSHOT · ' : '') + 'ELIMINATED BY ' + this.deathInfo.name + ' · ' + this.deathInfo.weapon);
		}
		this.camera.fov = 74;
		this.camera.updateProjectionMatrix();
	};

	RangeGame.prototype.hideDeathCam = function () {
		if (this.playerBody) this.playerBody.visible = false;
		if (this.el.deathcam) this.el.deathcam.hidden = true;
		if (this.el.specHint) this.el.specHint.hidden = true;
		this.deathInfo = null;
	};

	RangeGame.prototype.updateDeathHUD = function () {
		if (this.el.deathTimerEl) text(this.el.deathTimerEl, String(Math.max(0, Math.ceil(this.deathTimer))));
	};

	RangeGame.prototype.updateDeathCamera = function () {
		var p = this.player;
		var info = this.deathInfo;
		var killer = info && info.killer;
		if (this.playerBody) {
			var fall = Math.min(1, p.deathT / 0.62);
			var e = 1 - Math.pow(1 - fall, 3);
			this.playerBody.position.set(p.x, p.feetY, p.z);
			this.playerBody.rotation.set(0, p.yaw, 1.36 * e);
		}
		var dx = killer ? killer.x - p.x : -Math.sin(p.yaw) * 4;
		var dz = killer ? killer.z - p.z : -Math.cos(p.yaw) * 4;
		var len = Math.hypot(dx, dz) || 1;
		dx /= len; dz /= len;
		var orbit = Math.sin(p.deathT * 0.45) * 0.24;
		var ox = dx * Math.cos(orbit) - dz * Math.sin(orbit);
		var oz = dx * Math.sin(orbit) + dz * Math.cos(orbit);
		var height = 2.35 + Math.sin(p.deathT * 0.8) * 0.05;
		var dist = 3.8;
		var camX = p.x - ox * dist, camZ = p.z - oz * dist;
		var camBound = ((this.world && this.world.bounds) ? this.world.bounds : 44) - 1.5;
		for (var d = dist; d > 1.35; d -= 0.42) {
			camX = p.x - ox * d;
			camZ = p.z - oz * d;
			if (Math.abs(camX) < camBound && Math.abs(camZ) < camBound && !this.collidesAt(camX, camZ, p.feetY, height + 0.2)) break;
		}
		this.camera.position.set(camX, p.feetY + height, camZ);
		var lookX = p.x + dx * 1.55;
		var lookZ = p.z + dz * 1.55;
		this.camera.lookAt(lookX, p.feetY + 1.08, lookZ);
	};

	RangeGame.prototype.collidesAt = function (x, z, feetY, height) {
		var r = 0.32;
		var cols = this.world.colliders;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (feetY + 0.14 >= c.maxY) continue;
			if (feetY + height <= c.minY + 0.04) continue;
			if (circleHitsBox(x, z, r, c)) return true;
		}
		return false;
	};

	RangeGame.prototype.collidesBot = function (x, z, r, feetY, height) {
		if (feetY == null) feetY = this.floorYAt(x, z);
		height = height || 1.72;
		var cols = this.world.colliders;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (c.maxY <= feetY + 0.44) continue;
			if (c.minY >= feetY + height - 0.04) continue;
			if (circleHitsBox(x, z, r, c)) return true;
		}
		return false;
	};

	RangeGame.prototype.supportY = function (x, z, feetY, radius) {
		var best = this.floorYAt(x, z, feetY);
		var r = radius != null ? radius : 0.22;
		var cols = this.world.colliders;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (c.maxY > feetY + 0.56) continue;
			if (c.maxY <= best) continue;
			if (circleHitsBox(x, z, r, c)) best = c.maxY;
		}
		return best;
	};

	RangeGame.prototype.collidesChicken = function (x, z, r, feetY) {
		for (var i = 0; i < this.chickens.length; i++) {
			var ch = this.chickens[i];
			if (!ch.alive) continue;
			var chy = ch.y || 0;
			if (feetY > chy + 0.45 || feetY + 1.4 < chy) continue;
			if (Math.hypot(x - ch.x, z - ch.z) < r + 0.27) return true;
		}
		return false;
	};

	RangeGame.prototype.tryStepUp = function (nx, nz) {
		var p = this.player;
		if (!p.onGround || p.vy > 0.2) return false;
		var r = 0.32, maxStep = 0.56;
		var best = this.floorYAt(nx, nz, p.feetY);
		if (best > p.feetY + maxStep) best = p.feetY;
		var cols = this.world.colliders;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (!circleHitsBox(nx, nz, r, c)) continue;
			if (c.maxY <= p.feetY + 0.04) continue;
			if (c.maxY > p.feetY + maxStep) return false;
			if (c.maxY > best) best = c.maxY;
		}
		if (best <= p.feetY + 0.02) return false;
		if (this.collidesAt(nx, nz, best, p.height)) return false;
		if (this.collidesChicken(nx, nz, r, best)) return false;
		p.feetY = best;
		p.vy = 0;
		p.onGround = true;
		return true;
	};

	/* ======================================================================
	   weapons
	   ====================================================================== */
	RangeGame.prototype.defaultSecondary = function () {
		return this.playerTeam === 'T' ? 'glock' : 'usp';
	};

	RangeGame.prototype.weaponDef = function (id) {
		return C.WEAPONS[id] || (C.UTILITIES && C.UTILITIES[id]) || C.WEAPONS.usp;
	};

	RangeGame.prototype.equipWeapon = function (id, silent) {
		var def = this.weaponDef(id);
		if (!def) return;
		if (id === 'knife' || this.canHave(id)) {
			this.currentWeapon = id;
			this.currentSlot = def.slot;
			this.reloading = false;
			this.scoped = false;
			this.scopeT = 0;
			this.sniperRescope = false;
			this.sniperScopeAt = 0;
			this.sniperWeapon = null;
			this.switching = silent ? 0 : 0.34;
			this.recoilPitch = 0;
			this.recoilYaw = 0;
			this.weaponClimb = 0;
			this.weaponRoll = 0;
			if (C.resetRecoilState) C.resetRecoilState(this.recoilState, id);
			Object.keys(this.viewWeapons || {}).forEach(function (k) {
				var m = this.viewWeapons[k];
				if (m) m.group.visible = (k === id);
			}, this);
			if (!silent && this.sound) this.sound.switchWeapon();
			this.updateAmmoHUD();
		}
	};

	RangeGame.prototype.canHave = function (id) {
		var def = this.weaponDef(id);
		if (def.slot === 'primary') return this.loadout.primary === id;
		if (def.slot === 'secondary') return !!this.loadout.secondary;
		if (def.slot === 'equipment') return this.loadout.equipment === id;
		if (def.slot === 'grenade') return (this.grenades[id] || 0) > 0;
		return true;
	};

	RangeGame.prototype.cycleWeapon = function (dir) {
		var order = ['secondary', 'primary', 'melee', 'equipment'];
		var ids = [this.loadout.secondary, this.loadout.primary, this.loadout.melee, this.loadout.equipment];
		var idx = order.indexOf(this.currentSlot);
		if (idx < 0) idx = 0;
		for (var i = 1; i <= order.length; i++) {
			var n = (idx + dir * i + order.length * 2) % order.length;
			if (ids[n]) { this.equipWeapon(ids[n]); return; }
		}
	};

	RangeGame.prototype.startReload = function () {
		if (this.spectatorMode || !this.player.alive) return;
		var def = this.weaponDef(this.currentWeapon);
		var ammo = this.ammo[this.currentWeapon];
		if (!def || !ammo || def.slot === 'melee' || def.slot === 'grenade' || def.slot === 'equipment' || this.reloading) return;
		if (ammo.mag >= def.mag || ammo.reserve <= 0) return;
		this.reloading = true;
		this.reloadStart = this.now;
		this.reloadEnd = this.now + def.reload * 1000;
		if (def.category === 'SNIPER' && this.scoped) {
			this.sniperRescope = true;
			this.sniperWeapon = this.currentWeapon;
		}
		this.scoped = false;
		this.spawnReloadMag();
		this.sound.reload();
		this.emitSoundEvent('reload', this.player.x, this.player.feetY || 0, this.player.z, 16, this.playerTeam, 'player');
	};

	RangeGame.prototype.spawnReloadMag = function () {
		if (!this.player.alive || !this.camera) return;
		var dir = this.getAimDirection();
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
		var pos = this.camera.position.clone().addScaledVector(dir, 0.58).addScaledVector(right, 0.16);
		pos.y -= 0.28;
		var mesh = new THREE.Mesh(
			new THREE.BoxGeometry(0.085, 0.23, 0.13),
			new THREE.MeshStandardMaterial({ color: 0x272d31, roughness: 0.48, metalness: 0.4 })
		);
		mesh.position.copy(pos);
		mesh.rotation.set(C.rand(-0.6, 0.6), C.rand(0, Math.PI * 2), C.rand(-0.5, 0.5));
		mesh.castShadow = true;
		this.scene.add(mesh);
		this.debris.push({
			mesh: mesh, life: 2.8,
			vx: dir.x * 3.2 + right.x * 0.8,
			vy: 1.55,
			vz: dir.z * 3.2 + right.z * 0.8,
			spin: C.rand(7, 14)
		});
	};

	RangeGame.prototype.finishReload = function () {
		var def = this.weaponDef(this.currentWeapon);
		var ammo = this.ammo[this.currentWeapon];
		if (!def || !ammo) { this.reloading = false; return; }
		var need = def.mag - ammo.mag;
		var take = this.practice ? need : Math.min(need, ammo.reserve);
		ammo.mag += take;
		if (!this.practice) ammo.reserve -= take;
		this.reloading = false;
		this.updateAmmoHUD();
		if (this.sniperRescope && this.currentWeapon === this.sniperWeapon && def.category === 'SNIPER' && this.player.alive) {
			this.sniperRescope = false;
			this.scoped = true;
			if (this.sound) this.sound.scope();
		}
	};

	RangeGame.prototype.updateWeapon = function (dt) {
		if (this.reloading && this.now >= this.reloadEnd) this.finishReload();
		if (this.sniperRescope && !this.reloading && this.now >= this.sniperScopeAt && this.player.alive) {
			var sdef = this.weaponDef(this.currentWeapon);
			if (this.currentWeapon === this.sniperWeapon && sdef && sdef.category === 'SNIPER') {
				this.sniperRescope = false;
				this.scoped = true;
				if (this.sound) this.sound.scope();
			}
		}
		if (this.switching > 0) {
			this.switching = Math.max(0, this.switching - dt);
		}
		if (this.semiQueued) {
			this.semiQueued = false;
			this.tryFire();
		}
		var def = this.weaponDef(this.currentWeapon);
		if (def && def.auto && this.input.fire) this.tryFire();
		this.updateViewWeapon(dt);
	};

	RangeGame.prototype.currentInaccuracy = function () {
		var def = this.weaponDef(this.currentWeapon);
		var p = this.player;
		var crouch = !!(this.keys.ctrl || this.input.touchCrouch);
		if (C.computeWeaponInaccuracy) {
			return C.computeWeaponInaccuracy(def, {
				crouch: crouch,
				scoped: this.scoped,
				onGround: p.onGround,
				speed: p.speed || 0,
				recoilState: this.recoilState
			});
		}
		return { totalRad: def.spread || 0.003, baseRad: def.spread || 0.003, moveRad: 0, airRad: 0, fireRad: 0, landRad: 0, accurateSpeed: 1.5, isMovingInaccurate: false };
	};

	RangeGame.prototype.currentSpread = function () {
		return this.currentInaccuracy().totalRad;
	};

	RangeGame.prototype.tryFire = function () {
		if (this.spectatorMode) return;
		if (this.state !== 'playing' || !this.player.alive) return;
		if (this.round && this.round.phase === 'freeze') return;
		if (this.reloading) return;
		if (this.now < this.nextFire) return;
		var def = this.weaponDef(this.currentWeapon);
		var ammo = this.ammo[this.currentWeapon];
		if (!def) return;
		if (this.currentSlot === 'grenade') {
			this.throwGrenade(this.currentWeapon);
			return;
		}
		if (def.oneShot) {
			if (!ammo || ammo.mag <= 0) {
				this.sound.dry();
				this.nextFire = this.now + 260;
				this.loadout.equipment = null;
				this.equipWeapon(this.loadout.primary || this.loadout.secondary || 'knife', true);
				return;
			}
			ammo.mag--;
			this.nextFire = this.now + 620;
			this.weaponKick = 1.2;
			this.weaponKickRot = 0.9;
			this.shake = Math.min(1, this.shake + 0.25);
			this.sound.shot('zeus', 0);
			this.spawnSparks(this.camera.position.clone(), 0x88ddff, 18, 3.6);
			var zres = this.resolvePlayerShot(def, 0, 0, def.spread || 0.04, null);
			if (zres.hit) {
				this.match.hits++;
				this.roundStats.hits++;
				this.showHitmarker(zres.head, zres.killed);
				this.sound.hit(zres.head, zres.killed);
			}
			this.loadout.equipment = null;
			this.equipWeapon(this.loadout.primary || this.loadout.secondary || 'knife', true);
			this.updateAmmoHUD();
			this.renderUtilityHUD();
			return;
		}
		if (def.slot === 'melee') {
			this.nextFire = this.now + 1000 * 60 / def.rpm;
			this.fireMelee(def);
			return;
		}
		if (!ammo || ammo.mag <= 0) {
			this.sound.dry();
			this.nextFire = this.now + 260;
			if (ammo && ammo.reserve > 0) this.startReload();
			this.semiQueued = false;
			return;
		}
		if (!def.auto && this.input.fire === false && !this.semiQueued) {
			/* handled by click, but keep safe */
		}
		ammo.mag--;
		this.nextFire = this.now + (60000 / def.rpm);
		this.match.shots++;
		this.roundStats.shots++;

		/* CS2 authentic ballistics: sample live inaccuracy + current recoil offset BEFORE advancing pattern */
		var crouch = !!(this.keys.ctrl || this.input.touchCrouch);
		var inacc = this.currentInaccuracy();
		var recoilShot = C.applyRecoilShot
			? C.applyRecoilShot(this.recoilState, def, this.now, { crouch: crouch, scoped: this.scoped })
			: { bulletPitch: 0, bulletYaw: 0, dPitchRad: 0.015, dYawRad: 0, shotIndex: 0 };

		this.recoilPitch = this.recoilState.viewPunchPitch;
		this.recoilYaw = -this.recoilState.viewPunchYaw;

		/* Crisp per-weapon viewmodel kick, climb & horizontal roll */
		var kickScale = def.category === 'SNIPER' ? 1.45 : def.category === 'SHOTGUN' ? 1.35 : (def.id === 'deagle' || def.id === 'r8') ? 1.30 : def.category === 'SMG' ? 0.55 : 0.85;
		this.weaponKick = Math.min(1.5, this.weaponKick + 0.78 * kickScale);
		this.weaponKickRot = Math.min(1.4, this.weaponKickRot + 0.58 * kickScale);
		this.weaponClimb = clamp((this.weaponClimb || 0) + Math.abs(recoilShot.dPitchRad || 0.012) * 2.2, 0, 0.14);
		this.weaponRoll = clamp((this.weaponRoll || 0) + (recoilShot.dYawRad || 0) * 3.5 + (Math.random() - 0.5) * 0.012, -0.075, 0.075);
		this.shake = Math.min(0.65, this.shake + 0.045 * kickScale);
		this.flashUntil = this.now + 45;
		this.sound.shot(def.sound, 0);
		this.emitSoundEvent('gunshot', this.player.x, this.player.feetY || 0, this.player.z, def.suppressed ? 18 : 54, this.playerTeam, 'player');
		this.ejectShell();

		var pellets = def.pellets || 1;
		var buckshot = (pellets > 1 && C.generateBuckshotOffsets)
			? C.generateBuckshotOffsets(pellets, Math.max(def.buckshotSpread || 0.036, inacc.totalRad))
			: null;
		var anyHit = false, anyHead = false, anyKill = false;
		for (var pi = 0; pi < pellets; pi++) {
			var res = this.resolvePlayerShot(def, recoilShot.bulletPitch, recoilShot.bulletYaw, inacc.totalRad, buckshot ? buckshot[pi] : null);
			if (res.hit) {
				anyHit = true;
				if (res.head) anyHead = true;
				if (res.killed) anyKill = true;
			}
		}
		if (anyHit) {
			this.match.hits++;
			this.roundStats.hits++;
			this.showHitmarker(anyHead, anyKill);
			this.sound.hit(anyHead, anyKill);
			if (anyHead) this.showHeadshot(anyKill);
		}
		if (def.category === 'SNIPER' && this.scoped) {
			this.scoped = false;
			this.sniperRescope = true;
			this.sniperWeapon = this.currentWeapon;
			this.sniperScopeAt = this.now + Math.max(360, (60000 / Math.max(20, def.rpm)) * 0.55 + 180);
		}
		this.updateAmmoHUD();
		this.semiQueued = false;
	};

	RangeGame.prototype.fireMelee = function (def) {
		if (this.sound) this.sound.shot('knife', 0);
		this.weaponKick = 1.1;
		this.weaponKickRot = 0.9;
		var origin = this.camera.position.clone();
		var dir = this.getAimDirection();
		this.raycaster.set(origin, dir);
		this.raycaster.far = def.range;
		var targets = this.hitTargets();
		var hits = this.raycaster.intersectObjects(targets, false);
		if (hits.length) {
			var hit = hits[0];
			var data = hit.object.userData;
			if (data && data.bot && data.bot.alive) {
				this.damageBot(data.bot, def.damage * (data.part === 'head' ? def.head : 1), data.part === 'head', 'KNIFE', def.armorPen);
			} else {
				this.spawnImpact(hit.point, hit.face ? hit.face.normal : new THREE.Vector3(0, 1, 0), hit.object);
			}
		}
		this.raycaster.far = Infinity;
	};

	RangeGame.prototype.getAimDirection = function () {
		var dir = new THREE.Vector3(0, 0, -1);
		dir.applyQuaternion(this.camera.quaternion);
		return dir.normalize();
	};

	RangeGame.prototype.updateAimDirection = function (spread, out) {
		var camDir = this.getAimDirection();
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
		var up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
		var a = Math.random() * Math.PI * 2;
		var r = Math.sqrt(Math.random()) * spread;
		out.copy(camDir).addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
		return out;
	};

	RangeGame.prototype.hitTargets = function () {
		var out = this.hitWorld.slice();
		for (var i = 0; i < this.bots.length; i++) {
			if (this.bots[i].alive) {
				out.push(this.bots[i].robot.head, this.bots[i].robot.torso);
				if (this.bots[i].robot.bodyHit) out.push(this.bots[i].robot.bodyHit);
			}
		}
		for (var c = 0; c < this.chickens.length; c++) {
			var ch = this.chickens[c];
			if (ch && ch.alive) out.push(ch.hitbox);
		}
		for (var t = 0; t < this.targets.length; t++) {
			var tg = this.targets[t];
			if (tg && !tg.down && tg.hitMesh) out.push(tg.hitMesh);
		}
		return out;
	};

	RangeGame.prototype.rayBoxExit = function (origin, dir, c) {
		var lo = [c.minX, c.minY, c.minZ];
		var hi = [c.maxX, c.maxY, c.maxZ];
		var o = [origin.x, origin.y, origin.z];
		var d = [dir.x, dir.y, dir.z];
		var tmin = -Infinity, tmax = Infinity;
		for (var i = 0; i < 3; i++) {
			if (Math.abs(d[i]) < 1e-8) {
				if (o[i] < lo[i] || o[i] > hi[i]) return null;
			} else {
				var a = (lo[i] - o[i]) / d[i];
				var b = (hi[i] - o[i]) / d[i];
				if (a > b) { var tmp = a; a = b; b = tmp; }
				if (a > tmin) tmin = a;
				if (b < tmax) tmax = b;
				if (tmin > tmax) return null;
			}
		}
		return tmax >= 0 ? tmax : null;
	};

	RangeGame.prototype.wallPenetrationAt = function (origin, dir, hit) {
		var probe = hit.point.clone().addScaledVector(dir, 0.035);
		var bestExit = -1;
		var hitCol = null;
		var cols = this.world.colliders;
		var eps = 0.05;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (probe.x < c.minX - eps || probe.x > c.maxX + eps) continue;
			if (probe.y < c.minY - eps || probe.y > c.maxY + eps) continue;
			if (probe.z < c.minZ - eps || probe.z > c.maxZ + eps) continue;
			var exit = this.rayBoxExit(origin, dir, c);
			if (exit != null && exit > hit.distance && exit > bestExit) {
				bestExit = exit;
				hitCol = c;
			}
		}
		if (bestExit < 0) return null;
		var thickness = bestExit - hit.distance;
		var isWallbang = !!(hitCol && (hitCol.wallbang || hitCol.material === 'wood'));
		var maxThick = isWallbang ? (hitCol.penThickness || hitCol.thickness || 0.9) : WALL_PENETRATION_MAX;
		var canPenetrate = isWallbang ? (thickness <= maxThick) : (thickness <= WALL_PENETRATION_MAX);
		var penFactor = (hitCol && hitCol.penFactor) ? hitCol.penFactor : (isWallbang ? 0.72 : WALL_PENETRATION_DAMAGE);
		return {
			thickness: thickness,
			canPenetrate: canPenetrate,
			penFactor: penFactor,
			wallbang: isWallbang,
			exitPoint: origin.clone().addScaledVector(dir, bestExit)
		};
	};

	RangeGame.prototype.computePlayerBulletDir = function (bulletPitch, bulletYaw, spreadRad, pelletOffset, out) {
		/* Real CS2 bullet trajectory: starts from player's true mouse aim angle
		   (player.pitch, player.yaw), adds aimPunch * recoilScale (bulletPitch UP,
		   -bulletYaw RIGHT), then adds the random circular inaccuracy cone.
		   Pulling the mouse DOWN & counter-steering pulls the spray stream onto target! */
		var p = this.player;
		var finalPitch = clamp(p.pitch + (bulletPitch || 0), -1.48, 1.48);
		var finalYaw = p.yaw - (bulletYaw || 0);
		var euler = new THREE.Euler(finalPitch, finalYaw, 0, 'YXZ');
		var quat = new THREE.Quaternion().setFromEuler(euler);
		var baseDir = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
		var up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
		var offX, offY;
		if (pelletOffset) {
			offX = pelletOffset.x;
			offY = pelletOffset.y;
		} else {
			var a = Math.random() * Math.PI * 2;
			/* Gaussian-like center-weighted CS2 spread distribution */
			var r = Math.sqrt(Math.random()) * (spreadRad || 0);
			offX = Math.cos(a) * r;
			offY = Math.sin(a) * r;
		}
		out.copy(baseDir).addScaledVector(right, offX).addScaledVector(up, offY).normalize();
		return out;
	};

	RangeGame.prototype.resolvePlayerShot = function (def, bulletPitch, bulletYaw, spreadRad, pelletOffset) {
		/* The ray leaves the camera eye along the true CS2 recoil + spread vector. */
		var origin = this.camera.position.clone();
		var dir = new THREE.Vector3();
		this.computePlayerBulletDir(bulletPitch || 0, bulletYaw || 0, spreadRad != null ? spreadRad : this.currentSpread(), pelletOffset || null, dir);
		this.raycaster.set(origin, dir);
		this.raycaster.far = def.range;
		var hits = this.raycaster.intersectObjects(this.hitTargets(), false);
		this.raycaster.far = Infinity;
		var result = { hit: false, head: false, killed: false, penetrations: 0 };
		var damageScale = 1;
		var walls = 0;
		var end = origin.clone().addScaledVector(dir, def.range);

		for (var hi = 0; hi < hits.length; hi++) {
			var hit = hits[hi];
			var data = hit.object.userData;
			if (data && data.bot && data.bot.alive) {
				if (data.bot.team === this.playerTeam) {
					this.spawnSparks(hit.point.clone(), 0x6fb2ff, 5, 1.7);
					end = hit.point.clone();
					break;
				}
				this.raiseAlert(data.bot.team, data.bot.x, data.bot.z, 'player');
				var dmg = def.damage * damageScale * (data.part === 'head' ? def.head : 1);
				if (def.pellets && hit.distance > 16) dmg *= clamp(1 - (hit.distance - 16) / 45, 0.32, 1);
				var killed = this.damageBot(data.bot, dmg, data.part === 'head', def.name, def.armorPen);
				this.spawnSparks(hit.point.clone(), data.part === 'head' ? 0xffe478 : 0xffb86a, data.part === 'head' ? 14 : (def.pellets ? 4 : 8), data.part === 'head' ? 4.2 : 3.2);
				result.hit = true;
				result.head = data.part === 'head';
				result.killed = !!killed;
				end = hit.point.clone();
				break;
			}
			if (data && data.chicken && data.chicken.alive) {
				this.killChicken(data.chicken, hit.point);
				result.hit = true;
				end = hit.point.clone();
				break;
			}
			if (data && data.target && !data.target.down) {
				this.hitPracticeTarget(data.target, hit);
				result.hit = true;
				end = hit.point.clone();
				break;
			}

			/* world geometry: wallbangable wooden doors/crates or thin panels pass */
			var pen = this.wallPenetrationAt(origin, dir, hit);
			if (pen && pen.canPenetrate && walls < WALL_PENETRATION_LAYERS) {
				walls++;
				result.penetrations++;
				damageScale *= pen.penFactor;
				var pn = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
				this.spawnImpact(hit.point.clone().addScaledVector(dir, -0.012), pn, hit.object);
				this.spawnSparks(pen.exitPoint || hit.point, 0xd8c09a, 5, 2.0);
				continue;
			}
			var n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
			this.spawnImpact(hit.point, n, hit.object);
			end = hit.point.clone();
			break;
		}

		/* Visible tracer matching the actual deviated bullet ray so players can read & control spray! */
		if (!def.suppressed || def.category === 'SNIPER') {
			var rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
			var upVec = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
			var traceStart = origin.clone()
				.addScaledVector(dir, 0.55)
				.addScaledVector(rightVec, this.scoped ? 0 : 0.08)
				.addScaledVector(upVec, this.scoped ? -0.04 : -0.07);
			var tracerColor = def.category === 'SNIPER' ? 0xfff3c4 : 0xffdc8a;
			var tracerLife = def.category === 'SNIPER' ? 0.14 : (def.pellets ? 0.07 : 0.095);
			this.spawnTracer(traceStart, end, tracerColor, tracerLife);
		}
		return result;
	};

	RangeGame.prototype.spawnTracer = function (from, to, color, life) {
		var geo = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
		var mat = new THREE.LineBasicMaterial({
			color: color, transparent: true, opacity: 0.8, depthWrite: false
		});
		var line = new THREE.Line(geo, mat);
		line.frustumCulled = false;
		this.scene.add(line);
		this.tracers.push({ line: line, life: life || 0.08, max: life || 0.08 });
		if (this.tracers.length > 40) {
			var old = this.tracers.shift();
			this.scene.remove(old.line);
			old.line.geometry.dispose();
			old.line.material.dispose();
		}
	};

	RangeGame.prototype.spawnSparks = function (point, color, count, speed) {
		var n = count || 8;
		var pos = new Float32Array(n * 3);
		var vel = [];
		for (var i = 0; i < n; i++) {
			pos[i * 3] = point.x;
			pos[i * 3 + 1] = point.y;
			pos[i * 3 + 2] = point.z;
			var a = Math.random() * Math.PI * 2;
			var b = Math.random() * Math.PI - Math.PI / 2;
			var s = (speed || 3) * (0.4 + Math.random() * 0.8);
			vel.push(new THREE.Vector3(Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s + 1.2, Math.sin(a) * Math.cos(b) * s));
		}
		var geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		var mat = new THREE.PointsMaterial({
			color: color || 0xffc060, size: 0.055, transparent: true,
			opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending
		});
		var points = new THREE.Points(geo, mat);
		this.fxGroup.add(points);
		this.sparks.push({ points: points, vel: vel, life: 0.55, max: 0.55 });
	};

	RangeGame.prototype.spawnImpact = function (point, normal, object) {
		this.spawnSparks(point, 0xd8c09a, 6, 2.0);
		var n = normal.clone().normalize();
		var decal = this.decals[this.decalIndex % this.decals.length];
		this.decalIndex++;
		decal.visible = true;
		decal.position.copy(point).addScaledVector(n, 0.012);
		decal.lookAt(this.tmpA.copy(decal.position).add(n));
		var scale = 0.8 + Math.random() * 0.5;
		decal.scale.set(scale, scale, 1);
	};

	RangeGame.prototype.ejectShell = function () {
		var shell = this.shells[this.shellIndex % this.shells.length];
		this.shellIndex++;
		if (!shell) return;
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
		var up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
		shell.mesh.position.copy(this.camera.position)
			.addScaledVector(right, 0.22).addScaledVector(up, -0.14);
		shell.mesh.visible = true;
		shell.life = 1.2;
		shell.vx = right.x * C.rand(1.2, 2.6) + C.rand(-0.4, 0.4);
		shell.vy = C.rand(1.4, 2.6);
		shell.vz = right.z * C.rand(1.2, 2.6) + C.rand(-0.4, 0.4);
		shell.spin = C.rand(-12, 12);
	};

	RangeGame.prototype.updateFx = function (dt) {
		var i, self = this;
		this.updateDrops(dt);
		/* tracers */
		for (i = this.tracers.length - 1; i >= 0; i--) {
			var tr = this.tracers[i];
			tr.life -= dt;
			if (tr.life <= 0) {
				this.scene.remove(tr.line);
				tr.line.geometry.dispose();
				tr.line.material.dispose();
				this.tracers.splice(i, 1);
			} else {
				tr.line.material.opacity = clamp(tr.life / tr.max, 0, 1) * 0.8;
			}
		}
		/* sparks */
		for (i = this.sparks.length - 1; i >= 0; i--) {
			var sp = this.sparks[i];
			sp.life -= dt;
			if (sp.life <= 0) {
				this.fxGroup.remove(sp.points);
				sp.points.geometry.dispose();
				sp.points.material.dispose();
				this.sparks.splice(i, 1);
				continue;
			}
			var attr = sp.points.geometry.attributes.position;
			for (var j = 0; j < sp.vel.length; j++) {
				var v = sp.vel[j];
				v.y -= 9 * dt;
				attr.array[j * 3] += v.x * dt;
				attr.array[j * 3 + 1] += v.y * dt;
				attr.array[j * 3 + 2] += v.z * dt;
			}
			attr.needsUpdate = true;
			sp.points.material.opacity = clamp(sp.life / sp.max, 0, 1);
		}
		/* shells */
		for (i = 0; i < this.shells.length; i++) {
			var sh = this.shells[i];
			if (sh.life <= 0) continue;
			sh.life -= dt;
			sh.vy -= 14 * dt;
			sh.mesh.position.x += sh.vx * dt;
			sh.mesh.position.y += sh.vy * dt;
			sh.mesh.position.z += sh.vz * dt;
			sh.mesh.rotation.x += sh.spin * dt;
			sh.mesh.rotation.z += sh.spin * 0.7 * dt;
			if (sh.life <= 0 || sh.mesh.position.y < 0.01) {
				sh.mesh.visible = false;
				sh.life = 0;
			}
		}
		/* debris (robot heads) */
		for (i = this.debris.length - 1; i >= 0; i--) {
			var db = this.debris[i];
			db.life -= dt;
			db.vy -= 12 * dt;
			db.mesh.position.x += db.vx * dt;
			db.mesh.position.y += db.vy * dt;
			db.mesh.position.z += db.vz * dt;
			db.mesh.rotation.x += db.spin * dt;
			db.mesh.rotation.y += db.spin * 0.6 * dt;
			if (db.mesh.position.y < 0.12) { db.mesh.position.y = 0.12; db.vy *= -0.35; db.vx *= 0.65; db.vz *= 0.65; }
			if (db.life <= 0) {
				this.scene.remove(db.mesh);
				db.mesh.geometry.dispose();
				if (db.mesh.material) db.mesh.material.dispose();
				this.debris.splice(i, 1);
			}
		}
		/* dust drift */
		if (this.world && this.world.dust) {
			var dust = this.world.dust;
			var arr = dust.geometry.attributes.position.array;
			for (i = 0; i < arr.length; i += 3) {
				arr[i] += Math.sin(this.gameTime * 0.2 + i) * 0.002;
				arr[i + 1] += Math.cos(this.gameTime * 0.12 + i) * 0.001;
			}
			dust.geometry.attributes.position.needsUpdate = true;
		}
		/* muzzle flash */
		if (this.now > this.flashUntil) {
			if (this.flashSprite) this.flashSprite.visible = false;
			if (this.flashLight) this.flashLight.intensity = 0;
		}
		for (i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			if (b.flash && b.flash.visible && this.now > b.flashUntil) b.flash.visible = false;
		}
	};

	/* ======================================================================
	   view-model animation
	   ====================================================================== */
	RangeGame.prototype.updateViewWeapon = function (dt) {
		if (!this.viewWeapons) return;
		var id = this.currentWeapon;
		var def = this.weaponDef(id);
		var model = this.viewWeapons[id];
		if (!model) return;
		Object.keys(this.viewWeapons).forEach(function (k) {
			this.viewWeapons[k].group.visible = (k === id) && !this.scoped;
		}, this);
		if (this.scoped) return;
		var base = this.weaponBase[id];
		var g = model.group;
		var p = this.player;
		var portrait = this.camera.aspect < 0.9;
		g.scale.setScalar(base.scale * (portrait ? 0.72 : 1));

		this.weaponKick = C.damp(this.weaponKick, 0, 12, dt);
		this.weaponKickRot = C.damp(this.weaponKickRot, 0, 10, dt);
		var move = Math.min(p.speed / 5, 1);
		var t = this.gameTime;
		var breathe = this.reduceMotion ? 0 : Math.sin(t * 1.7) * 0.0025;
		var bobX = this.reduceMotion ? 0 : Math.sin(p.bobPhase * 1.05) * 0.008 * move;
		var bobY = this.reduceMotion ? 0 : Math.abs(Math.cos(p.bobPhase * 1.05)) * 0.006 * move;
		var reloadP = 0;
		if (this.reloading) {
			var total = Math.max(1, this.reloadEnd - this.reloadStart);
			reloadP = clamp((this.now - this.reloadStart) / total, 0, 1);
		}
		var reloadT = Math.sin(reloadP * Math.PI);
		var reloadDrop = reloadT * 0.31;
		var reloadRot = reloadT * 0.92;
		var switchDrop = this.switching > 0 ? Math.sin((this.switching / 0.34) * Math.PI) * 0.32 : 0;

		var swayTargetX = clamp(this.swayX, -0.02, 0.02);
		var swayTargetY = clamp(this.swayY, -0.02, 0.02);
		var climb = this.weaponClimb || 0;
		var rollKick = this.weaponRoll || 0;
		var vpYaw = this.recoilState ? (this.recoilState.viewPunchYaw || 0) : 0;

		g.position.set(
			base.pos.x * (portrait ? 0.36 : 1) + bobX + swayTargetX + vpYaw * 0.14,
			base.pos.y + (portrait ? 0.045 : 0) + bobY + breathe - reloadDrop - switchDrop + climb * 0.16,
			base.pos.z + (portrait ? 0.035 : 0) + this.weaponKick * 0.042
		);
		g.rotation.set(
			base.rot.x + this.weaponKickRot * 0.13 + climb * 0.75 + reloadRot * 0.35,
			base.rot.y + swayTargetX * 1.4 - vpYaw * 0.55,
			base.rot.z + swayTargetX * 2.2 + rollKick * 1.8 + reloadRot * 0.5
		);
		/* grenade throw: drop the hand out of frame and snap back */
		if (this.currentSlot === 'grenade' && this.grenadeThrowAt) {
			var throwT = clamp(1 - (this.now - this.grenadeThrowAt) / 320, 0, 1);
			if (throwT > 0) {
				g.position.y -= throwT * 0.24;
				g.position.z -= throwT * 0.06;
				g.rotation.x += throwT * 0.55;
			}
		}
		/* magazine drop during reload */
		if (model.mag && Array.isArray(model.mag)) {
			model.mag.forEach(function (m, i) {
				if (!m) return;
				if (!m.userData.base) m.userData.base = m.position.clone();
				var bp = m.userData.base;
				var drop = Math.sin(reloadP * Math.PI) * 0.27;
				m.position.y = bp.y - drop;
				m.position.z = bp.z + drop * 0.75;
				m.rotation.x = -drop * 0.8;
			});
		}
		/* muzzle flash */
		if (this.now <= this.flashUntil && this.flashSprite) {
			model.muzzle.updateWorldMatrix(true, false);
			model.muzzle.getWorldPosition(this.tmpA);
			this.flashSprite.position.copy(this.tmpA);
			this.flashSprite.visible = true;
			this.flashSprite.material.opacity = 1;
			if (this.flashLight) {
				this.flashLight.position.copy(this.tmpA);
				this.flashLight.intensity = 2.6;
			}
		}
		/* weapon scale with view aspect? keep base */
	};

	RangeGame.prototype.updateCrosshair = function () {
		if (!this.el.crosshair) return;
		var scoped = this.scoped || (!this.player.alive && !this.spectatorMode);
		this.el.crosshair.classList.toggle('is-hidden', scoped);
		if (scoped) return;
		var inacc = this.currentInaccuracy();
		/* Map LIVE CS2 total inaccuracy (base + movement + jump + landing + firing bloom)
		   directly to crosshair gap so counter-strafing snaps the crosshair razor-tight! */
		var gap = 2.4 + inacc.totalRad * 470;
		gap = clamp(gap, 2.4, 34);
		this.el.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
		var low = this.el.health && this.el.health.parentNode;
		if (low) low.classList.toggle('is-low', this.player.health <= 25);
	};

	RangeGame.prototype.updateScopeVisual = function () {
		if (!this.el.scope) return;
		var def = this.weaponDef(this.currentWeapon);
		var want = this.scoped && !!def.scope && this.player.alive;
		this.el.scope.hidden = !want;
		if (want) {
			if (this.el.scopeLabel) text(this.el.scopeLabel, def.name + ' // SCOPED');
			/* Authentic CS2 scope crosshair blur when moving above 34% speed */
			var cross = this.el.scope.querySelector('.csr-scope__cross');
			if (cross) {
				var inacc = this.currentInaccuracy();
				var blurPx = inacc.isMovingInaccurate ? clamp((inacc.moveRad + inacc.airRad) * 32, 0.6, 3.5) : 0;
				cross.style.filter = blurPx > 0.1 ? ('blur(' + blurPx.toFixed(2) + 'px)') : '';
				cross.style.opacity = blurPx > 0.1 ? String(clamp(1 - blurPx * 0.14, 0.52, 1)) : '1';
			}
			Object.keys(this.viewWeapons || {}).forEach(function (k) {
				this.viewWeapons[k].group.visible = false;
			}, this);
		}
	};

	RangeGame.prototype.toggleScope = function () {
		if (this.spectatorMode || !this.player.alive) return;
		var def = this.weaponDef(this.currentWeapon);
		if (!def.scope) return;
		if (this.reloading) return;
		if (this.sniperRescope && this.now < this.sniperScopeAt) return;
		this.scoped = !this.scoped;
		this.sniperRescope = false;
		if (this.sound) this.sound.scope();
		this.emitSoundEvent('scope', this.player.x, this.player.feetY || 0, this.player.z, 14, this.playerTeam, 'player');
		this.updateScopeVisual();
	};

	/* ======================================================================
	   robot AI
	   ====================================================================== */
	/* ======================================================================
	   robot AI — two teams, C4 duty, holds and covering fire
	   ====================================================================== */
	/* --- team alerts, spectator-style info and idle relocation --------------- */
	RangeGame.prototype.calloutAt = function (x, z, y) {
		if (this.world && typeof this.world.getCallout === 'function') {
			return this.world.getCallout(x, z, y);
		}
		if (!this.world || !this.world.callouts) return 'MID';
		var sites = this.world.sites || [];
		for (var i = 0; i < sites.length; i++) {
			var s = sites[i];
			if (Math.hypot(x - s.x, z - s.z) < (s.r || 6) + 2.5) return s.id + ' SITE';
		}
		var best = null, bestD = 1e9;
		for (var c = 0; c < this.world.callouts.length; c++) {
			var co = this.world.callouts[c];
			var d = Math.hypot(x - co.x, z - co.z);
			if (d < bestD) { bestD = d; best = co; }
		}
		return best ? best.name : 'MID';
	};

	RangeGame.prototype.assignSupporters = function (team, alert) {
		var b = this.bomb;
		if (b && (b.state === 'planted' || b.state === 'planting')) return 0;
		var now = this.now;
		var list = [];
		var bots = this.teamBots(team, true);
		for (var i = 0; i < bots.length; i++) {
			var bot = bots[i];
			if (bot.hasBomb || bot.planting) continue;
			if (b && b.defuser === bot) continue;
			if (Math.hypot(bot.x - alert.x, bot.z - alert.z) < 9) continue;
			list.push(bot);
		}
		list.sort(function (a, c) {
			return Math.hypot(a.x - alert.x, a.z - alert.z) - Math.hypot(c.x - alert.x, c.z - alert.z);
		});
		var max = team === 'T' ? 2 : 1;
		var n = 0;
		for (var j = 0; j < list.length && n < max; j++) {
			var bot2 = list[j];
			bot2.supportUntil = now + 6500;
			bot2.supportTarget = { x: alert.x, z: alert.z };
			bot2.supportAlertId = alert.id;
			bot2.roamTarget = null;
			bot2.roamWaitUntil = 0;
			bot2.path = null;
			bot2.pathGoal = null;
			n++;
		}
		return n;
	};

	RangeGame.prototype.raiseAlert = function (team, x, z, source) {
		if (this.state !== 'playing' || !this.round || this.round.phase !== 'live') return null;
		if (!this.teamAlerts) this.teamAlerts = { CT: null, T: null };
		var now = this.now;
		var prev = this.teamAlerts[team];
		if (prev) {
			prev.seenAt = now;
			if (Math.hypot(prev.x - x, prev.z - z) < 10 && now - prev.raisedAt < 9000) {
				if (team === this.playerTeam) this.updateContactHUD();
				return prev;
			}
		}
		var alert = {
			id: ++this.alertSeq,
			team: team, x: x, z: z,
			label: this.calloutAt(x, z),
			raisedAt: now, seenAt: now,
			source: (source && source.name) ? source.name : (source || null),
			supporters: 0
		};
		this.teamAlerts[team] = alert;
		alert.supporters = this.assignSupporters(team, alert);
		if (team === this.playerTeam) {
			this.contactAlert = alert;
			this.updateContactHUD();
			this.sound.tone({ freq: 940, to: 1280, dur: 0.07, gain: 0.07, type: 'square' });
			this.sound.tone({ freq: 560, dur: 0.05, gain: 0.035, type: 'sine', delay: 0.08 });
		}
		return alert;
	};

	RangeGame.prototype.updateContactHUD = function () {
		if (!this.el || !this.el.contact) return;
		var a = this.teamAlerts && this.teamAlerts[this.playerTeam];
		if (!a || this.now - a.seenAt > 5000 || this.state === 'roundover' || this.state === 'matchover') {
			this.el.contact.hidden = true;
			return;
		}
		this.el.contact.hidden = false;
		text(this.el.contactLabel, a.label || 'CONTACT');
		text(this.el.contactNote, a.supporters > 0 ? 'ALLY ROTATING' : 'ENEMY SPOTTED');
	};

	RangeGame.prototype.checkPlayerContact = function (dt) {
		this.playerContactTimer = (this.playerContactTimer || 0) - dt;
		if (this.playerContactTimer > 0) return;
		this.playerContactTimer = 0.22;
		var p = this.player;
		if (!p.alive || this.state !== 'playing' || !this.round || this.round.phase !== 'live') return;
		var dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
		var fl = Math.hypot(dir.x, dir.z) || 1;
		var ts = this.teamBots(this.enemyTeam, true);
		for (var i = 0; i < ts.length; i++) {
			var t = ts[i];
			var dx = t.x - p.x, dz = t.z - p.z;
			var dist = Math.hypot(dx, dz);
			if (dist > 42 || dist < 0.5) continue;
			var dot = (dir.x * (dx / dist) + dir.z * (dz / dist)) / fl;
			if (dist > 7 && dot < 0.25) continue;
			if (this.pointHasLos(p.x, p.feetY + p.eye, p.z, t.x, this.botEyeY(t), t.z)) {
				this.raiseAlert(this.playerTeam, t.x, t.z, 'player');
				break;
			}
		}
	};

	/* ======================================================================
	   Bot AI engine integration (delegates intelligence to window.CSRangeBotAI,
	   enforces fair CS2 physics, counter-strafing, 3D elevation & gunplay here)
	   ====================================================================== */
	RangeGame.prototype.findBotById = function (botId) {
		if (!botId) return null;
		if (typeof botId === 'object' && botId.robot) return botId;
		for (var i = 0; i < this.bots.length; i++) {
			if (this.bots[i].id === botId) return this.bots[i];
		}
		return null;
	};

	RangeGame.prototype.botEyeY = function (bot) {
		return (bot.y || 0) + (bot.crouch ? 1.18 : 1.56) * (bot.baseScale || 1);
	};

	RangeGame.prototype.actorViewForPlayer = function () {
		var p = this.player;
		var flashLeft = Math.max(0, (this.playerFlashUntil || 0) - this.now);
		var def = this.weaponDef(this.currentWeapon);
		var ammoRec = this.ammo[this.currentWeapon] || { mag: def ? def.mag : 0, reserve: 0 };
		return {
			id: 'player', isPlayer: true, kind: 'player', name: 'YOU', team: this.playerTeam,
			alive: !!p.alive, x: p.x, y: p.feetY || 0, z: p.z,
			eyeY: (p.feetY || 0) + (p.eye || 1.62),
			headY: (p.feetY || 0) + (p.eye || 1.62),
			chestY: (p.feetY || 0) + ((this.keys.ctrl || this.input.touchCrouch) ? 0.72 : 1.12),
			vx: p.vx || 0, vy: p.vy || 0, vz: p.vz || 0, speed: p.speed || 0,
			yaw: p.yaw + Math.PI, pitch: p.pitch || 0,
			forwardX: -Math.sin(p.yaw), forwardZ: -Math.cos(p.yaw),
			hp: p.health, maxHp: 100, armor: p.armor || 0, hasHelmet: p.armor > 0, kit: !!this.defuseKit,
			weaponId: this.currentWeapon, weaponDef: def, weapons: null,
			ammo: ammoRec.mag, magSize: def ? def.mag : 0, reserve: ammoRec.reserve,
			reloading: !!this.reloading, scoped: !!this.scoped,
			crouch: !!(this.keys.ctrl || this.input.touchCrouch), walk: !!this.keys.shift, onGround: !!p.onGround,
			hasBomb: !!this.playerHasBomb, grenades: Object.assign({}, this.grenades || {}),
			flashUntil: this.playerFlashUntil || 0, flashedPct: clamp(flashLeft / 2600, 0, 1),
			money: this.match ? this.match.money : 0, slotIndex: -1, role: 'HUMAN', site: ''
		};
	};

	RangeGame.prototype.actorViewForBot = function (b) {
		var flashLeft = Math.max(0, (b.flashUntil || 0) - this.now);
		var yaw = b.aimYaw != null ? b.aimYaw : (b.yaw || 0);
		var rs = b.recoilState;
		var def = b.weaponDef || C.WEAPONS[b.weaponId] || C.WEAPONS.ak47;
		var off = C.getCurrentBulletOffset ? C.getCurrentBulletOffset(rs, def) : { aimPunchPitch: b.recoilPitch || 0, aimPunchYaw: b.recoilYaw || 0, bulletPitch: b.recoilPitch || 0, bulletYaw: b.recoilYaw || 0 };
		var spd = C.getWeaponMaxSpeed ? C.getWeaponMaxSpeed(def, { crouch: b.crouch, walk: b.walk, scoped: b.scoped }) : { maxSpeed: 4.5, accurateSpeed: 1.53 };
		return {
			id: b.id, isPlayer: false, kind: 'bot', name: b.name, team: b.team,
			alive: !!(b.alive && !b.dead), x: b.x, y: b.y || 0, z: b.z,
			eyeY: this.botEyeY(b),
			headY: (b.y || 0) + (b.crouch ? 1.53 : 1.87) * (b.baseScale || 1),
			chestY: (b.y || 0) + (b.crouch ? 0.94 : 1.28) * (b.baseScale || 1),
			vx: b.vx || 0, vy: b.vy || 0, vz: b.vz || 0, speed: b.moveSpeed || 0,
			maxSpeed: spd.maxSpeed, accurateSpeed: spd.accurateSpeed,
			yaw: yaw, pitch: b.aimPitch || 0,
			forwardX: Math.sin(yaw), forwardZ: Math.cos(yaw),
			hp: b.hp, maxHp: b.maxHp, armor: b.armor || 0, hasHelmet: !!b.hasHelmet, kit: !!b.kit,
			weaponId: b.weaponId, weaponDef: b.weaponDef, weapons: b.weapons,
			ammo: b.ammo, magSize: b.magSize, reserve: b.reserve || 0,
			reloading: !!b.reloading, scoped: !!b.scoped,
			crouch: !!b.crouch, walk: !!b.walk, onGround: b.onGround !== false,
			recoilPitch: off.aimPunchPitch, recoilYaw: off.aimPunchYaw,
			bulletPitch: off.bulletPitch, bulletYaw: off.bulletYaw,
			shotsFired: rs ? rs.shotsFired : (b.sprayShots || 0),
			sprayIndex: rs ? rs.sprayIndex : (b.sprayShots || 0),
			fireInaccuracy: rs ? rs.fireInaccuracy : 0,
			landInaccuracy: rs ? rs.landInaccuracy : 0,
			lastShotAt: rs ? rs.lastShotAt : (b.lastShotAt || 0),
			hasBomb: !!b.hasBomb, grenades: Object.assign({}, b.grenades || {}),
			flashUntil: b.flashUntil || 0, flashedPct: clamp(flashLeft / 2600, 0, 1),
			money: b.botMoney || 0, slotIndex: b.slotIndex || 0, role: b.role || '', site: b.site || '',
			botRef: b
		};
	};

	RangeGame.prototype.pointHasLos = function (fx, fy, fz, px, py, pz, opts) {
		var from = this.tmpB.set(fx, fy, fz);
		var to = this.tmpC.set(px, py, pz);
		var dir = new THREE.Vector3().subVectors(to, from);
		var dist = dir.length();
		if (dist < 0.12) return true;
		if (!(opts && opts.ignoreSmoke) && this.smokes && this.smokes.length) {
			for (var si = 0; si < this.smokes.length; si++) {
				var sm = this.smokes[si];
				if (this.segmentHitsSphere(fx, fy, fz, px, py, pz, sm.x, sm.y, sm.z, sm.radius)) return false;
			}
		}
		dir.normalize();
		this.raycaster.set(from, dir);
		this.raycaster.far = dist - 0.14;
		var hits = this.raycaster.intersectObjects(this.hitWorld, false);
		this.raycaster.far = Infinity;
		return hits.length === 0;
	};

	RangeGame.prototype.raycastWorld = function (ox, oy, oz, dx, dy, dz, maxDist) {
		var dir = new THREE.Vector3(dx, dy, dz);
		var len = dir.length();
		if (len < 1e-6) return { hit: false, dist: 0, x: ox, y: oy, z: oz, wallbang: false };
		dir.divideScalar(len);
		var origin = this.tmpB.set(ox, oy, oz);
		this.raycaster.set(origin, dir);
		this.raycaster.far = maxDist || 160;
		var hits = this.raycaster.intersectObjects(this.hitWorld, false);
		this.raycaster.far = Infinity;
		if (!hits.length) return { hit: false, dist: maxDist || 160, x: ox + dir.x * (maxDist || 160), y: oy + dir.y * (maxDist || 160), z: oz + dir.z * (maxDist || 160), wallbang: false };
		var h = hits[0];
		var pen = this.wallPenetrationAt(origin, dir, h);
		return { hit: true, dist: h.distance, x: h.point.x, y: h.point.y, z: h.point.z, wallbang: !!(pen && pen.canPenetrate) };
	};

	RangeGame.prototype.panFor = function (x, z) {
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
		var dir = new THREE.Vector3(x - this.player.x, 0, z - this.player.z);
		if (dir.lengthSq() < 0.001) return 0;
		dir.normalize();
		return clamp(dir.dot(right), -1, 1) * 0.65;
	};

	RangeGame.prototype.botLineOfSight = function (bot, px, py, pz) {
		return this.pointHasLos(bot.x, this.botEyeY(bot), bot.z, px, py, pz);
	};

	RangeGame.prototype.ensureBotAI = function () {
		if (this.botAI) return this.botAI;
		var mod = global.CSRangeBotAI;
		if (!mod) return null;
		var factory = typeof mod.createMatchController === 'function' ? mod.createMatchController
			: (typeof mod.createController === 'function' ? mod.createController : null);
		if (!factory) return null;
		this.botAI = factory.call(mod, this.createBotAIEngineContext());
		return this.botAI;
	};

	RangeGame.prototype.createBotAIEngineContext = function () {
		var self = this;
		return {
			get world() { return self.world; },
			getFloorY: function (x, z, refY) { return self.floorYAt(x, z, refY); },
			walkableAt: function (x, z, refY) { return self.world && self.world.walkableAt ? self.world.walkableAt(x, z, refY) : true; },
			getCallout: function (x, z, y) { return self.calloutAt(x, z, y); },
			calloutAt: function (x, z, y) { return self.calloutAt(x, z, y); },
			findPath: function (ax, ay, az, bx, by, bz) {
				/* Support both 6-arg (ax,ay,az,bx,by,bz) and 4-arg (ax,az,bx,bz) calls */
				if (by == null && bz == null) {
					return C.findPath3D(self.world, self.nav, ax, self.floorYAt(ax, ay), ay, az, self.floorYAt(az, bx), bx);
				}
				return C.findPath3D(self.world, self.nav, ax, ay, az, bx, by, bz);
			},
			snapFreePoint: function (x, z, r, refY) { return self.snapFreePoint(x, z, r, refY); },
			hasLOS: function (ax, ay, az, bx, by, bz, opts) { return self.pointHasLos(ax, ay, az, bx, by, bz, opts); },
			hasLos: function (ax, ay, az, bx, by, bz, opts) { return self.pointHasLos(ax, ay, az, bx, by, bz, opts); },
			raycastWorld: function (ox, oy, oz, dx, dy, dz, maxDist) { return self.raycastWorld(ox, oy, oz, dx, dy, dz, maxDist); },
			getNow: function () { return self.now; },
			getRoundState: function () {
				return {
					phase: self.round ? self.round.phase : 'freeze',
					timer: self.round ? self.round.timer : 115,
					freezeLeft: self.round ? self.round.freezeLeft : 0,
					round: self.match ? self.match.round : 1,
					scoreCT: self.match ? self.match.ct : 0,
					scoreT: self.match ? self.match.t : 0,
					liveAt: self.roundLiveAt || 0
				};
			},
			getBombState: function () {
				var b = self.bomb;
				if (!b) return null;
				var cid = b.carrier === self.player ? 'player' : (b.carrier && b.carrier.id != null ? b.carrier.id : null);
				var pid = b.planter === self.player ? 'player' : (b.planter && b.planter.id != null ? b.planter.id : null);
				var did = self.playerDefusing ? 'player' : (b.defuser && b.defuser.id != null ? b.defuser.id : null);
				return {
					state: b.state, x: b.x, y: b.y != null ? b.y : self.floorYAt(b.x, b.z), z: b.z,
					site: b.site, fuse: b.fuse, carrierId: cid, planterId: pid, defuserId: did,
					plantProgress: b.plantProgress || 0, defuseProgress: Math.max(b.defuseProgress || 0, b.playerDefuseProgress || 0)
				};
			},
			getAllActors: function () {
				var out = [];
				if (!self.spectatorMode && self.player) out.push(self.actorViewForPlayer());
				for (var i = 0; i < self.bots.length; i++) out.push(self.actorViewForBot(self.bots[i]));
				return out;
			},
			getSmokes: function () {
				return (self.smokes || []).map(function (s) { return { x: s.x, y: s.y, z: s.z, radius: s.radius, until: s.until }; });
			},
			getFires: function () {
				return (self.fires || []).map(function (f) { return { x: f.x, y: f.y || 0, z: f.z, radius: f.radius, until: f.until }; });
			},
			getDroppedWeapons: function () {
				return (self.drops || []).map(function (d) { return { id: d.id, weaponId: d.weaponId, def: d.def, x: d.x, y: d.y || self.floorYAt(d.x, d.z), z: d.z, mag: d.ammo.mag, reserve: d.ammo.reserve }; });
			},
			getWeaponDef: function (id) { return C.WEAPONS[id] || null; },
			getUtilityDef: function (id) { return C.UTILITIES[id] || null; },
			getSprayOffset: function (weaponId, shotIndex, opts) { return C.getSprayOffset ? C.getSprayOffset(weaponId, shotIndex, opts) : { yawDeg: 0, pitchDeg: 0, aimPunchYaw: 0, aimPunchPitch: 0, bulletYaw: 0, bulletPitch: 0, recoilScale: 2.0 }; },
			getWeaponRecoilOffset: function (weaponId, shotIndex, opts) { return C.getSprayOffset ? C.getSprayOffset(weaponId, shotIndex, opts) : { yawDeg: 0, pitchDeg: 0, aimPunchYaw: 0, aimPunchPitch: 0, bulletYaw: 0, bulletPitch: 0, recoilScale: 2.0 }; },
			getWeaponMaxSpeed: function (weaponId, opts) { return C.getWeaponMaxSpeed ? C.getWeaponMaxSpeed(weaponId, opts) : { maxSpeed: 4.5, accurateSpeed: 1.53 }; },
			getMoveAccuracyThreshold: function (weaponId, opts) {
				var sp = C.getWeaponMaxSpeed ? C.getWeaponMaxSpeed(weaponId, opts) : { accurateSpeed: 1.53 };
				return sp.accurateSpeed;
			},
			computeWeaponInaccuracy: function (weaponId, state) { return C.computeWeaponInaccuracy ? C.computeWeaponInaccuracy(weaponId, state) : { totalRad: 0.004, baseRad: 0.004, moveRad: 0, airRad: 0, fireRad: 0, landRad: 0, isMovingInaccurate: false }; },
			getBotRecoilState: function (botId) {
				var b = self.findBotById(botId);
				if (!b) return null;
				var def = b.weaponDef || C.WEAPONS[b.weaponId] || C.WEAPONS.ak47;
				var rs = b.recoilState;
				var off = C.getCurrentBulletOffset ? C.getCurrentBulletOffset(rs, def) : { aimPunchPitch: 0, aimPunchYaw: 0, bulletPitch: 0, bulletYaw: 0 };
				var inacc = C.computeWeaponInaccuracy ? C.computeWeaponInaccuracy(def, { crouch: b.crouch, scoped: b.scoped, onGround: b.onGround !== false, speed: b.moveSpeed || 0, recoilState: rs }) : { totalRad: 0.004, accurateSpeed: 1.53 };
				return {
					weaponId: def.id,
					shotsFired: rs ? rs.shotsFired : 0,
					sprayIndex: rs ? rs.sprayIndex : 0,
					aimPunchPitch: off.aimPunchPitch,
					aimPunchYaw: off.aimPunchYaw,
					bulletPitch: off.bulletPitch,
					bulletYaw: off.bulletYaw,
					fireInaccuracy: rs ? rs.fireInaccuracy : 0,
					landInaccuracy: rs ? rs.landInaccuracy : 0,
					lastShotAt: rs ? rs.lastShotAt : 0,
					totalInaccuracyRad: inacc.totalRad,
					accurateSpeed: inacc.accurateSpeed
				};
			},
			getTierForTeam: function (team) { return self.tierIdFor(team); },
			getTeamEconomy: function (team) {
				var slots = (self.botEconomy && self.botEconomy[team]) || [];
				var total = 0;
				for (var i = 0; i < slots.length; i++) total += (slots[i].money || 0);
				var avg = slots.length ? Math.round(total / slots.length) : 800;
				return {
					round: self.match ? self.match.round : 1,
					lossStreak: (self.teamLossStreak && self.teamLossStreak[team]) || 0,
					avgMoney: avg,
					slots: slots.map(function (s, idx) { return { slotIndex: idx, money: s.money, survived: !!s.survived, loadout: s.loadout, armor: s.armor, kit: !!s.kit }; })
				};
			},
			setBotControl: function (botId, cmd) { self.applyBotControl(botId, cmd); },
			fireBotWeapon: function (botId, aimYaw, aimPitch, opts) { return self.fireBotWeapon(self.findBotById(botId), aimYaw, aimPitch, opts); },
			throwBotGrenade: function (botId, type, tx, ty, tz, opts) { return self.botThrowGrenade(botId, type, tx, ty, tz, opts); },
			botThrowGrenade: function (botId, type, tx, ty, tz, opts) { return self.botThrowGrenade(botId, type, tx, ty, tz, opts); },
			tapDefuse: function (botId) { return self.botTapDefuse(botId); },
			startPlant: function (botId) { return self.botStartPlant(botId); },
			startDefuse: function (botId) { return self.botStartDefuse(botId); },
			stopDefuse: function (botId) { return self.botStopDefuse(botId); },
			botBuyLoadout: function (botId, plan) { return self.botApplyBuyPlan(botId, plan); },
			botDropWeaponToAlly: function (donorId, receiverId, weaponId) { return self.botDropWeaponToAlly(donorId, receiverId, weaponId); },
			botPickupWeapon: function (botId, dropId) { return self.botPickupWeaponById(botId, dropId); },
			botTeamCallout: function (team, x, y, z, callout, sourceId) {
				var src = self.findBotById(sourceId) || sourceId;
				var a = self.raiseAlert(team, x, z, src);
				if (a && callout) a.label = callout;
				return a;
			}
		};
	};

	RangeGame.prototype.applyBotControl = function (botId, cmd) {
		var bot = this.findBotById(botId);
		if (!bot || !bot.alive || bot.dead || !cmd) return;
		bot.ctrl = cmd;
		if (cmd.role) bot.role = cmd.role;
		if (cmd.site) bot.site = cmd.site;
		if (cmd.mode) bot.mode = cmd.mode;
		if (cmd.switchWeapon) this.switchBotWeaponByIdOrSlot(bot, cmd.switchWeapon);
		if (cmd.reload && !bot.reloading && bot.ammo < bot.magSize && (bot.reserve || 0) > 0) {
			this.startBotReload(bot);
		}
		if (cmd.scope != null && bot.weaponDef && bot.weaponDef.scope && !bot.reloading) {
			var wantScope = !!cmd.scope;
			if (wantScope !== !!bot.scoped) {
				bot.scoped = wantScope;
				var sd = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
				if (sd < 16) this.sound.burst({ dur: 0.03, type: 'highpass', freq: 1850, gain: 0.03 * (1 - sd / 18), pan: this.panFor(bot.x, bot.z) });
				this.emitSoundEvent('scope', bot.x, bot.y, bot.z, 14, bot.team, bot.id);
			}
		}
	};

	RangeGame.prototype.switchBotWeaponByIdOrSlot = function (bot, idOrSlot) {
		if (!bot || !bot.weapons || !idOrSlot) return false;
		for (var i = 0; i < bot.weapons.length; i++) {
			var w = bot.weapons[i];
			if (w.id === idOrSlot || (w.def && w.def.slot === idOrSlot)) {
				return this.setBotWeapon(bot, i);
			}
		}
		return false;
	};

	RangeGame.prototype.startBotReload = function (bot) {
		if (!bot || bot.reloading) return false;
		if (!bot.weaponDef || bot.weaponDef.slot === 'melee') return false;
		if ((bot.reserve || 0) <= 0 || bot.ammo >= bot.magSize) return false;
		bot.reloading = true;
		bot.scoped = false;
		var def = bot.weaponDef || C.WEAPONS.ak47;
		bot.reloadEnd = this.now + def.reload * 1000;
		var rec = bot.weapons && bot.weapons[bot.weaponIndex];
		if (rec) { rec.reloading = true; rec.reloadEnd = bot.reloadEnd; }
		bot.sprayShots = 0;
		bot.robot.reloading = true;
		var dist = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
		if (dist < 22) {
			this.sound.burst({ dur: 0.06, type: 'bandpass', freq: 920, q: 1.2, gain: 0.04 * (1 - dist / 26), pan: this.panFor(bot.x, bot.z) });
		}
		this.emitSoundEvent('reload', bot.x, bot.y, bot.z, 16, bot.team, bot.id);
		return true;
	};

	RangeGame.prototype.finishBotReload = function (bot) {
		bot.reloading = false;
		var need = Math.max(0, bot.magSize - bot.ammo);
		var take = Math.min(need, bot.reserve || 0);
		bot.ammo += take;
		bot.reserve = Math.max(0, (bot.reserve || 0) - take);
		var rec = bot.weapons && bot.weapons[bot.weaponIndex];
		if (rec) { rec.ammo = bot.ammo; rec.reserve = bot.reserve; rec.reloading = false; rec.reloadEnd = 0; }
		bot.sprayShots = 0;
		bot.recoilPitch = 0;
		bot.recoilYaw = 0;
		if (bot.recoilState && C.resetRecoilState) C.resetRecoilState(bot.recoilState, bot.weaponId);
		bot.robot.reloading = false;
		C.drawHealthSprite(bot.robot);
		var dist = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
		if (dist < 22) {
			this.sound.burst({ dur: 0.04, type: 'bandpass', freq: 1500, q: 1.1, gain: 0.035 * (1 - dist / 26), pan: this.panFor(bot.x, bot.z) });
		}
	};

	/* Analytical ray vs player capsule/head so bots shoot at real 3D player geometry */
	RangeGame.prototype.rayHitsPlayer = function (origin, dir, maxDist) {
		var p = this.player;
		if (!p || !p.alive || this.spectatorMode) return null;
		/* 1. Head sphere centered at (p.x, p.feetY + p.eye, p.z), r = 0.21 */
		var hx = p.x, hy = (p.feetY || 0) + (p.eye || 1.62), hz = p.z, hr = 0.22;
		var fx = origin.x - hx, fy = origin.y - hy, fz = origin.z - hz;
		var hb = 2 * (fx * dir.x + fy * dir.y + fz * dir.z);
		var hc = fx * fx + fy * fy + fz * fz - hr * hr;
		var hdisc = hb * hb - 4 * hc;
		var headT = Infinity;
		if (hdisc >= 0) {
			var t0 = (-hb - Math.sqrt(hdisc)) * 0.5;
			if (t0 > 0.1 && t0 < maxDist) headT = t0;
		}
		/* 2. Body cylinder radius 0.30, y in [feetY, feetY + height - 0.18] */
		var bodyT = Infinity;
		var ox = origin.x - p.x, oz = origin.z - p.z;
		var a = dir.x * dir.x + dir.z * dir.z;
		var r = 0.30;
		if (a > 1e-6) {
			var b = 2 * (ox * dir.x + oz * dir.z);
			var c = ox * ox + oz * oz - r * r;
			var disc = b * b - 4 * a * c;
			if (disc >= 0) {
				var tb = (-b - Math.sqrt(disc)) / (2 * a);
				if (tb > 0.1 && tb < maxDist) {
					var hitY = origin.y + dir.y * tb;
					if (hitY >= (p.feetY || 0) && hitY <= (p.feetY || 0) + (p.height || 1.78) - 0.14) {
						bodyT = tb;
					}
				}
			}
		}
		if (headT < Infinity && headT <= bodyT + 0.08) {
			return { dist: headT, head: true, point: origin.clone().addScaledVector(dir, headT) };
		}
		if (bodyT < Infinity) {
			return { dist: bodyT, head: false, point: origin.clone().addScaledVector(dir, bodyT) };
		}
		return null;
	};

	/* Fair CS2 weapon firing for bots: exact same spread, movement inaccuracy,
	   recoil bloom, wallbang rules, RPM and weapon damage as the human player. */
	RangeGame.prototype.fireBotWeapon = function (bot, aimYaw, aimPitch, opts) {
		if (!bot || !bot.alive || bot.dead) return false;
		if (!this.round || this.round.phase !== 'live' || this.state !== 'playing') return false;
		if (bot.reloading || this.now < (bot.nextShot || 0)) return false;
		var def = bot.weaponDef;
		if (!def) return false;
		if (aimYaw != null) bot.aimYaw = aimYaw;
		if (aimPitch != null) bot.aimPitch = clamp(aimPitch, -1.42, 1.42);
		var yaw = bot.aimYaw != null ? bot.aimYaw : bot.yaw;
		var pitch = bot.aimPitch || 0;
		var now = this.now;

		/* Melee knife slash */
		if (def.slot === 'melee') {
			bot.nextShot = now + (60000 / Math.max(40, def.rpm || 100));
			bot.meleeUntil = now + 280;
			var kd = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
			this.sound.shot('knife', this.panFor(bot.x, bot.z), Math.min(kd, 16));
			var eyeM = this.botEyeY(bot);
			var cpM = Math.cos(pitch);
			var dirM = new THREE.Vector3(Math.sin(yaw) * cpM, Math.sin(pitch), Math.cos(yaw) * cpM).normalize();
			var orgM = new THREE.Vector3(bot.x, eyeM, bot.z);
			if (this.player.alive && this.playerTeam !== bot.team) {
				var phM = this.rayHitsPlayer(orgM, dirM, def.range || 2.3);
				if (phM) { this.applyPlayerDamage(def.damage, bot, phM.head); return true; }
			}
			this.raycaster.set(orgM, dirM);
			this.raycaster.far = def.range || 2.3;
			var mTargets = [];
			for (var mi = 0; mi < this.bots.length; mi++) {
				var mb = this.bots[mi];
				if (!mb.alive || mb.dead || mb.team === bot.team) continue;
				mTargets.push(mb.robot.head, mb.robot.torso);
				if (mb.robot.bodyHit) mTargets.push(mb.robot.bodyHit);
			}
			var mHits = this.raycaster.intersectObjects(mTargets, false);
			this.raycaster.far = Infinity;
			if (mHits.length && mHits[0].object.userData && mHits[0].object.userData.bot) {
				var md = mHits[0].object.userData;
				this.damageBotByBot(md.bot, def.damage * (md.part === 'head' ? def.head : 1), bot, md.part === 'head', def.name, 1);
			}
			return true;
		}

		if (bot.ammo <= 0) {
			if ((bot.reserve || 0) > 0) this.startBotReload(bot);
			return false;
		}

		bot.ammo--;
		var rec = bot.weapons && bot.weapons[bot.weaponIndex];
		if (rec) rec.ammo = bot.ammo;
		bot.nextShot = now + (60000 / Math.max(25, def.rpm || 300));
		if (!bot.recoilState && C.createRecoilState) bot.recoilState = C.createRecoilState(def.id);
		bot.lastShotAt = now;

		/* Exact same CS2 inaccuracy & deterministic spray-pattern physics as human player!
		   ZERO recoil-immunity hacks: bots compensate authentically by pulling aimPitch/aimYaw. */
		var inacc = C.computeWeaponInaccuracy
			? C.computeWeaponInaccuracy(def, {
				crouch: !!bot.crouch,
				scoped: !!(bot.scoped && def.scope),
				onGround: bot.onGround !== false,
				speed: bot.moveSpeed || 0,
				recoilState: bot.recoilState
			})
			: { totalRad: def.spread || 0.004 };
		var spread = inacc.totalRad + ((opts && opts.extraSpread) ? opts.extraSpread : 0);

		var rShot = C.applyRecoilShot
			? C.applyRecoilShot(bot.recoilState, def, now, { crouch: !!bot.crouch, scoped: !!(bot.scoped && def.scope) })
			: { bulletPitch: 0, bulletYaw: 0, shotIndex: 0 };
		bot.sprayShots = bot.recoilState ? bot.recoilState.shotsFired : ((bot.sprayShots || 0) + 1);
		bot.recoilPitch = bot.recoilState ? bot.recoilState.aimPunchPitch : 0;
		bot.recoilYaw = bot.recoilState ? bot.recoilState.aimPunchYaw : 0;

		/* Optional legacy recoilCompensation support (default 0; bot-ai.js pulls aimPitch/aimYaw!) */
		var comp = opts && opts.recoilCompensation != null ? clamp(opts.recoilCompensation, 0, 0.92) : 0;
		var bulletPitch = rShot.bulletPitch * (1 - comp);
		var bulletYaw = rShot.bulletYaw * (1 - comp);

		/* Apply actual CS2 bullet recoil offset (+pitch = UP, -yaw = RIGHT in bot & player space) */
		var shotPitch = clamp(pitch + bulletPitch, -1.48, 1.48);
		var shotYaw = yaw - bulletYaw;

		/* Sniper auto-unscope after shot just like CS2 */
		if (def.category === 'SNIPER' && bot.scoped) bot.scoped = false;

		var origin = new THREE.Vector3(bot.x, this.botEyeY(bot), bot.z);
		var cp = Math.cos(shotPitch);
		var baseDir = new THREE.Vector3(Math.sin(shotYaw) * cp, Math.sin(shotPitch), Math.cos(shotYaw) * cp).normalize();
		var trueRight = new THREE.Vector3(-Math.cos(shotYaw), 0, Math.sin(shotYaw));
		var up = new THREE.Vector3().crossVectors(trueRight, baseDir).normalize();

		var enemyTargets = this.hitWorld.slice();
		for (var bi = 0; bi < this.bots.length; bi++) {
			var eb = this.bots[bi];
			if (!eb.alive || eb.dead || eb.team === bot.team) continue;
			enemyTargets.push(eb.robot.head, eb.robot.torso);
			if (eb.robot.bodyHit) enemyTargets.push(eb.robot.bodyHit);
		}

		var pellets = def.pellets || 1;
		var buckshot = (pellets > 1 && C.generateBuckshotOffsets)
			? C.generateBuckshotOffsets(pellets, Math.max(def.buckshotSpread || 0.036, spread))
			: null;
		var range = def.range || 160;
		var lastEnd = origin.clone().addScaledVector(baseDir, 24);
		for (var pi = 0; pi < pellets; pi++) {
			var oxS, oyS;
			if (buckshot) {
				oxS = buckshot[pi].x;
				oyS = buckshot[pi].y;
			} else {
				var a = Math.random() * Math.PI * 2;
				var rad = Math.sqrt(Math.random()) * spread;
				oxS = Math.cos(a) * rad;
				oyS = Math.sin(a) * rad;
			}
			var dir = baseDir.clone().addScaledVector(trueRight, oxS).addScaledVector(up, oyS).normalize();
			this.raycaster.set(origin, dir);
			this.raycaster.far = range;
			var hits = this.raycaster.intersectObjects(enemyTargets, false);
			this.raycaster.far = Infinity;

			var playerHit = (!this.spectatorMode && this.player.alive && this.playerTeam !== bot.team)
				? this.rayHitsPlayer(origin, dir, range) : null;
			var damageScale = 1;
			var walls = 0;
			var end = origin.clone().addScaledVector(dir, range);
			var resolved = false;

			for (var hi = 0; hi < hits.length; hi++) {
				var hit = hits[hi];
				if (playerHit && playerHit.dist < hit.distance) {
					var pdmg = def.damage * damageScale * (playerHit.head ? def.head : 1);
					if (def.pellets && playerHit.dist > 16) pdmg *= clamp(1 - (playerHit.dist - 16) / 45, 0.32, 1);
					this.applyPlayerDamage(pdmg, bot, playerHit.head, def.armorPen);
					this.spawnSparks(playerHit.point, 0xff6a4a, 4, 1.8);
					end = playerHit.point;
					resolved = true;
					break;
				}
				var ud = hit.object.userData;
				if (ud && ud.bot && ud.bot.alive) {
					var hs = ud.part === 'head';
					var bdmg = def.damage * damageScale * (hs ? def.head : 1);
					if (def.pellets && hit.distance > 16) bdmg *= clamp(1 - (hit.distance - 16) / 45, 0.32, 1);
					this.damageBotByBot(ud.bot, bdmg, bot, hs, def.name, def.armorPen);
					this.spawnSparks(hit.point.clone(), hs ? 0xffd27a : 0xff8b52, pellets > 1 ? 3 : 6, 2.2);
					end = hit.point.clone();
					resolved = true;
					break;
				}
				/* World geometry: check wallbang penetration */
				var pen = this.wallPenetrationAt(origin, dir, hit);
				if (pen && pen.canPenetrate && walls < WALL_PENETRATION_LAYERS) {
					walls++;
					damageScale *= pen.penFactor;
					this.spawnSparks(pen.exitPoint || hit.point, 0xd8c09a, 3, 1.5);
					continue;
				}
				if (pi === 0 && hit.distance < 34) {
					this.spawnSparks(hit.point, 0xd8c09a, 4, 1.6);
				}
				end = hit.point.clone();
				resolved = true;
				break;
			}
			if (!resolved && playerHit) {
				var pdmg2 = def.damage * damageScale * (playerHit.head ? def.head : 1);
				if (def.pellets && playerHit.dist > 16) pdmg2 *= clamp(1 - (playerHit.dist - 16) / 45, 0.32, 1);
				this.applyPlayerDamage(pdmg2, bot, playerHit.head, def.armorPen);
				this.spawnSparks(playerHit.point, 0xff6a4a, 4, 1.8);
				end = playerHit.point;
			}
			lastEnd = end;
		}

		if (bot.flash) {
			bot.muzzle.updateWorldMatrix(true, false);
			bot.flash.visible = true;
			bot.muzzleUntil = now + 45;
			bot.flash.material.rotation = Math.random() * Math.PI * 2;
		}
		this.spawnTracer(origin.clone().addScaledVector(baseDir, 0.45), lastEnd, 0xff9a50, 0.085);
		var pdist = Math.hypot(this.player.x - bot.x, this.player.z - bot.z);
		this.sound.shot(def.sound || 'rifle', this.panFor(bot.x, bot.z), pdist);
		this.emitSoundEvent('gunshot', bot.x, bot.y, bot.z, def.suppressed ? 18 : 54, bot.team, bot.id);
		return true;
	};

	RangeGame.prototype.botThrowGrenade = function (botId, type, tx, ty, tz, opts) {
		var bot = this.findBotById(botId);
		if (!bot || !bot.alive || bot.dead || !C.UTILITIES[type]) return false;
		if (!bot.grenades || !(bot.grenades[type] > 0)) return false;
		if (this.round && this.round.phase !== 'live') return false;
		var eyeY = this.botEyeY(bot) - 0.12;
		if (ty == null) ty = this.floorYAt(tx, tz, bot.y);
		var dx = tx - bot.x, dz = tz - bot.z;
		var dist = Math.hypot(dx, dz);
		var flightT = (opts && opts.lob) ? clamp(dist / 9, 0.4, 1.1) : clamp(dist / 15.5, 0.45, 1.65);
		var vx = dx / flightT;
		var vz = dz / flightT;
		var targetArcY = ty + (type === 'flash' ? 2.1 : 0.22);
		var vy = (targetArcY - eyeY + 0.5 * 9.8 * flightT * flightT) / flightT;
		if (opts && opts.jumpThrow) vy += 1.4;
		vy = clamp(vy, 1.0, 14.5);
		var proj = this.spawnGrenadeProjectile(type, bot.x, eyeY, bot.z, vx, vy, vz, bot, bot.team);
		if (!proj) return false;
		bot.grenades[type] = Math.max(0, bot.grenades[type] - 1);
		if (bot.grenades[type] <= 0) delete bot.grenades[type];
		bot.nextShot = Math.max(bot.nextShot || 0, this.now + 450);
		return true;
	};

	RangeGame.prototype.botTapDefuse = function (botId) {
		var bot = this.findBotById(botId);
		var b = this.bomb;
		if (!bot || !bot.alive || bot.team !== 'CT' || !b || b.state !== 'planted') return false;
		if (Math.hypot(bot.x - b.x, bot.z - b.z) > 2.3) return false;
		var pd = Math.hypot(this.player.x - b.x, this.player.z - b.z);
		if (pd < 28) {
			this.sound.tone({ freq: 920, to: 1180, dur: 0.08, gain: 0.07 * clamp(1 - pd / 28, 0.1, 1), type: 'square', pan: this.panFor(b.x, b.z) });
		}
		this.emitSoundEvent('defuse', b.x, b.y || this.floorYAt(b.x, b.z), b.z, 22, 'CT', bot.id);
		return true;
	};

	RangeGame.prototype.botStartPlant = function (botId) {
		var bot = this.findBotById(botId);
		var b = this.bomb;
		if (!bot || !bot.alive || !b || b.carrier !== bot) return false;
		if (b.state !== 'carried' && b.state !== 'planting') return false;
		var site = this.nearestSite(bot.x, bot.z);
		if (!site || Math.hypot(bot.x - site.x, bot.z - site.z) > (site.r || 6.5) + 0.8) return false;
		if (!bot.planting) {
			bot.planting = true;
			bot.plantProgress = 0;
			b.state = 'planting';
			b.planter = bot;
			b.site = site.id;
			b.plantAnnounced = false;
			this.emitSoundEvent('plant', bot.x, bot.y, bot.z, 20, 'T', bot.id);
			this.emitBombEvent('planting', bot.x, bot.y, bot.z, site.id, bot);
		}
		return true;
	};

	RangeGame.prototype.botStartDefuse = function (botId) {
		var bot = this.findBotById(botId);
		var b = this.bomb;
		if (!bot || !bot.alive || bot.team !== 'CT' || !b || b.state !== 'planted') return false;
		if (this.playerDefusing) return false;
		if (Math.hypot(bot.x - b.x, bot.z - b.z) > 2.2) return false;
		if (b.defuser !== bot) {
			b.defuser = bot;
			b.defuseProgress = 0;
			this.botTapDefuse(bot.id);
			this.emitBombEvent('defusing', b.x, b.y || 0, b.z, b.site, bot);
		}
		return true;
	};

	RangeGame.prototype.botStopDefuse = function (botId) {
		var bot = this.findBotById(botId);
		var b = this.bomb;
		if (b && b.defuser && (!bot || b.defuser === bot)) {
			b.defuser = null;
			b.defuseProgress = 0;
		}
	};

	RangeGame.prototype.botPickupWeaponById = function (botId, dropId) {
		var bot = this.findBotById(botId);
		if (!bot || !bot.alive || bot.dead) return false;
		for (var i = 0; i < this.drops.length; i++) {
			if (this.drops[i].id === dropId && Math.hypot(this.drops[i].x - bot.x, this.drops[i].z - bot.z) <= 2.2) {
				return this.botPickupDrop(bot, this.drops[i]);
			}
		}
		return false;
	};

	RangeGame.prototype.botApplyBuyPlan = function (botId, plan) {
		var bot = this.findBotById(botId);
		if (!bot || !plan) return null;
		var slot = this.botSlot(bot.team, bot.slotIndex || 0);
		var money = clamp(slot.money || 0, 0, 16000);
		var team = bot.team;
		var defSec = team === 'CT' ? 'usp' : 'glock';
		var primary = bot.weapons.reduce(function (acc, w) { return (!w.melee && w.def && w.def.slot === 'primary') ? w.id : acc; }, null);
		var secondary = bot.weapons.reduce(function (acc, w) { return (!w.melee && w.def && w.def.slot === 'secondary') ? w.id : acc; }, defSec);
		if (plan.primary && C.WEAPONS[plan.primary] && plan.primary !== primary) {
			var pdef = C.WEAPONS[plan.primary];
			if ((!pdef.teams || pdef.teams.indexOf(team) !== -1) && money >= pdef.price) {
				money -= pdef.price;
				primary = plan.primary;
			}
		}
		if (plan.secondary && C.WEAPONS[plan.secondary] && plan.secondary !== secondary) {
			var sdef = C.WEAPONS[plan.secondary];
			if ((!sdef.teams || sdef.teams.indexOf(team) !== -1) && money >= sdef.price) {
				money -= sdef.price;
				secondary = plan.secondary;
			}
		}
		var armor = bot.armor || 0;
		var helmet = !!bot.hasHelmet;
		if (plan.helmet && (!helmet || armor < 100) && money >= 1000) { armor = 100; helmet = true; money -= 1000; }
		else if (plan.armor && armor < 100 && money >= 650) { armor = 100; money -= 650; }
		var kit = !!bot.kit;
		if (plan.kit && team === 'CT' && !kit && money >= 400) { kit = true; money -= 400; }
		var grenades = Object.assign({}, bot.grenades || {});
		var totalUtil = 0;
		Object.keys(grenades).forEach(function (k) { totalUtil += grenades[k] || 0; });
		var wantMap = {};
		if (Array.isArray(plan.grenades)) {
			plan.grenades.forEach(function (g) { wantMap[g] = (wantMap[g] || 0) + 1; });
		} else if (plan.grenades && typeof plan.grenades === 'object') {
			wantMap = plan.grenades;
		}
		Object.keys(wantMap).forEach(function (gid) {
			var udef = C.UTILITIES[gid];
			if (!udef) return;
			var price = (gid === 'molotov' && team === 'CT') ? 500 : udef.price;
			var wantCount = Math.min(udef.max || 1, wantMap[gid] || 0);
			while ((grenades[gid] || 0) < wantCount && totalUtil < 4 && money >= price) {
				grenades[gid] = (grenades[gid] || 0) + 1;
				money -= price;
				totalUtil++;
			}
		});
		/* Rebuild bot weapons array cleanly */
		var weapons = [];
		if (primary && C.WEAPONS[primary]) {
			var pd = C.WEAPONS[primary];
			weapons.push({ id: primary, def: pd, magSize: pd.mag, ammo: pd.mag, reserve: pd.reserve || 0, reloading: false, reloadEnd: 0, melee: false });
		}
		if (secondary && C.WEAPONS[secondary]) {
			var sd = C.WEAPONS[secondary];
			weapons.push({ id: secondary, def: sd, magSize: sd.mag, ammo: sd.mag, reserve: sd.reserve || 0, reloading: false, reloadEnd: 0, melee: false });
		}
		weapons.push({ id: 'knife', def: C.WEAPONS.knife, magSize: 1, ammo: 1, reserve: 0, reloading: false, reloadEnd: 0, melee: true });
		bot.weapons = weapons;
		bot.weaponIndex = 0;
		bot.weaponId = weapons[0].id;
		bot.weaponDef = weapons[0].def;
		bot.magSize = weapons[0].magSize;
		bot.ammo = weapons[0].ammo;
		bot.reserve = weapons[0].reserve;
		bot.hasRifle = weapons.some(function (w) { return w.def && w.def.category === 'RIFLE'; });
		bot.hasSmg = weapons.some(function (w) { return w.def && w.def.category === 'SMG'; });
		bot.hasSniper = weapons.some(function (w) { return w.def && w.def.category === 'SNIPER'; });
		bot.armor = armor;
		bot.hasHelmet = helmet;
		bot.kit = kit;
		bot.defuseTime = kit ? ((C.BOMB && C.BOMB.defuseKit) || 5) : ((C.BOMB && C.BOMB.defuse) || 10);
		bot.grenades = grenades;
		bot.botMoney = money;
		slot.money = money;
		slot.armor = armor;
		slot.kit = kit;
		slot.loadout = { primary: primary, secondary: secondary, grenades: grenades };
		return { primary: primary, secondary: secondary, armor: armor, helmet: helmet, kit: kit, grenades: grenades, moneyLeft: money };
	};

	RangeGame.prototype.botDropWeaponToAlly = function (donorId, receiverId, weaponId) {
		var donor = this.findBotById(donorId);
		var receiver = this.findBotById(receiverId);
		var def = C.WEAPONS[weaponId];
		if (!donor || !receiver || !def || donor.team !== receiver.team) return false;
		var dSlot = this.botSlot(donor.team, donor.slotIndex || 0);
		if ((dSlot.money || 0) < def.price) return false;
		dSlot.money -= def.price;
		donor.botMoney = dSlot.money;
		var rSlot = this.botSlot(receiver.team, receiver.slotIndex || 0);
		var savedMoney = rSlot.money;
		rSlot.money += def.price;
		this.botApplyBuyPlan(receiver.id, { primary: weaponId });
		rSlot.money = savedMoney;
		receiver.botMoney = savedMoney;
		return true;
	};

	RangeGame.prototype.updateBots = function (dt) {
		var live = !!(this.round && this.round.phase === 'live' && this.state === 'playing');
		if (live) {
			var ai = this.ensureBotAI();
			if (ai && typeof ai.update === 'function') {
				ai.update(dt, this.now);
			} else {
				this.fallbackUpdateBots(dt);
			}
		} else if (this.round && this.round.phase === 'freeze' && this.botAI && typeof this.botAI.onBuyPhaseTick === 'function') {
			this.botAI.onBuyPhaseTick(dt, this.now);
		}
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			if (!bot) continue;
			if (bot.dead) { this.updateBotsDeathOne(bot, dt); continue; }
			this.stepBotPhysics(bot, dt, live);
		}
	};

	RangeGame.prototype.fallbackUpdateBots = function (dt) {
		/* Minimal safety fallback if window.CSRangeBotAI is unavailable */
		var b = this.bomb;
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			if (!bot.alive || bot.dead) continue;
			var site = this.world.sites[0] || { x: 0, z: 0 };
			var dx = site.x - bot.x, dz = site.z - bot.z;
			var d = Math.hypot(dx, dz);
			bot.ctrl = {
				moveX: d > 3 ? dx / d : 0, moveZ: d > 3 ? dz / d : 0,
				aimYaw: Math.atan2(dx, dz), aimPitch: 0, fire: false
			};
		}
	};

	RangeGame.prototype.stepBotPhysics = function (bot, dt, live) {
		var now = this.now;
		var root = bot.root;
		bot.spawnT = Math.min(1, bot.spawnT + dt * 2.8);
		root.scale.setScalar((bot.baseScale || 1) * (0.35 + 0.65 * easeOut(bot.spawnT)));
		if (bot.y == null) bot.y = this.floorYAt(bot.x, bot.z);

		/* CS2 recoil & bloom recovery every frame (identical to human player!) */
		if (!bot.recoilState && C.createRecoilState) bot.recoilState = C.createRecoilState(bot.weaponId);
		if (C.stepRecoilState && bot.recoilState) {
			C.stepRecoilState(bot.recoilState, bot.weaponDef || C.WEAPONS.ak47, dt, now, { crouch: !!bot.crouch, scoped: !!bot.scoped });
			bot.recoilPitch = bot.recoilState.aimPunchPitch;
			bot.recoilYaw = bot.recoilState.aimPunchYaw;
			bot.sprayShots = bot.recoilState.shotsFired;
		} else {
			bot.recoilPitch = C.damp(bot.recoilPitch || 0, 0, 8.5, dt);
			bot.recoilYaw = C.damp(bot.recoilYaw || 0, 0, 8.5, dt);
		}

		if (!live) {
			bot.vx = 0; bot.vz = 0; bot.moveSpeed = 0;
			this.animateBotIdle(bot, dt);
			root.position.set(bot.x, bot.y, bot.z);
			return;
		}

		/* Finish active reload */
		if (bot.reloading && now >= bot.reloadEnd) {
			this.finishBotReload(bot);
		}

		var ctrl = bot.ctrl || {};
		bot.walk = !!ctrl.walk;
		bot.crouch = !!ctrl.crouch;

		/* Handle bomb plant progress when bot is planting */
		if (ctrl.usePlant && bot.hasBomb) this.botStartPlant(bot.id);
		if (bot.planting) {
			var b = this.bomb;
			if (!b || b.planter !== bot || (ctrl.usePlant === false)) {
				bot.planting = false;
				bot.plantProgress = 0;
				if (b && b.planter === bot) { b.state = 'carried'; b.planter = null; b.plantProgress = 0; }
			} else {
				bot.vx = 0; bot.vz = 0; bot.moveSpeed = 0;
				bot.plantProgress += dt;
				b.plantProgress = bot.plantProgress;
				b.x = bot.x; b.y = bot.y; b.z = bot.z;
				if (!b.plantAnnounced) {
					b.plantAnnounced = true;
					this.announce('C4 BEING PLANTED', this.tr('COVER THE CARRIER'));
				}
				if (bot.plantProgress >= (C.BOMB ? C.BOMB.plantTime : 3.2)) {
					this.plantBomb(bot);
				}
			}
		}

		if (ctrl.useDefuse) this.botStartDefuse(bot.id);
		else if (ctrl.useDefuse === false && this.bomb && this.bomb.defuser === bot) this.botStopDefuse(bot.id);

		/* Wish direction & CS2 counter-strafing acceleration/braking */
		var def = bot.weaponDef || C.WEAPONS.ak47;
		var botSpd = C.getWeaponMaxSpeed
			? C.getWeaponMaxSpeed(def, { crouch: !!bot.crouch, walk: !!bot.walk, scoped: !!bot.scoped })
			: { maxSpeed: 5.0 * clamp((def.moveSpeed || 220) / 250, 0.72, 1.0) };
		var maxSpeed = botSpd.maxSpeed;

		var wx = ctrl.stopMove || bot.planting ? 0 : (ctrl.moveX || 0);
		var wz = ctrl.stopMove || bot.planting ? 0 : (ctrl.moveZ || 0);
		var wlen = Math.hypot(wx, wz);
		if (wlen > 1) { wx /= wlen; wz /= wlen; wlen = 1; }
		var wishVx = wx * maxSpeed;
		var wishVz = wz * maxSpeed;

		/* Subtle ally spacing so teammates do not clip into each other in doorways */
		if (!bot.planting) {
			for (var si = 0; si < this.bots.length; si++) {
				var other = this.bots[si];
				if (other === bot || !other.alive || other.dead) continue;
				if (Math.abs((other.y || 0) - bot.y) > 1.5) continue;
				var ox = bot.x - other.x, oz = bot.z - other.z;
				var od = Math.hypot(ox, oz);
				if (od > 0.01 && od < 1.05) {
					var push = (1.05 - od) * 2.2;
					wishVx += (ox / od) * push;
					wishVz += (oz / od) * push;
				}
			}
		}

		/* Counter-strafe braking: reversing direction or stopping decelerates crisply */
		var curDotWish = (bot.vx || 0) * wishVx + (bot.vz || 0) * wishVz;
		var accel = bot.onGround ? (wlen < 0.05 || curDotWish < 0 ? 18 : 13) : 3.2;
		bot.vx = C.damp(bot.vx || 0, wishVx, accel, dt);
		bot.vz = C.damp(bot.vz || 0, wishVz, accel, dt);
		if (Math.hypot(bot.vx, bot.vz) < 0.06 && wlen < 0.05) { bot.vx = 0; bot.vz = 0; }
		bot.moveSpeed = Math.hypot(bot.vx, bot.vz);

		/* Jump (for Xbox self-boost, B Window, ledges) */
		if (ctrl.jump && bot.onGround && !bot.planting) {
			bot.vy = 6.2;
			bot.onGround = false;
			this.emitSoundEvent('footstep', bot.x, bot.y, bot.z, 18, bot.team, bot.id);
		}

		/* Horizontal movement with smooth ramp/stair climbing & tangential corner slide */
		var preX = bot.x, preZ = bot.z;
		var botHeight = bot.crouch ? 1.28 : 1.72;
		var stepX = bot.vx * dt, stepZ = bot.vz * dt;
		if (Math.abs(stepX) > 1e-5 || Math.abs(stepZ) > 1e-5) {
			var nx = bot.x + stepX;
			var supX = this.supportY(nx, bot.z, bot.y, 0.28);
			if (supX <= bot.y + 0.56 && !this.collidesBot(nx, bot.z, 0.36, Math.max(bot.y, supX), botHeight)) {
				bot.x = nx;
				if (bot.onGround && supX >= bot.y - 0.52) bot.y = supX;
			} else { bot.vx *= 0.2; }
			var nz = bot.z + stepZ;
			var supZ = this.supportY(bot.x, nz, bot.y, 0.28);
			if (supZ <= bot.y + 0.56 && !this.collidesBot(bot.x, nz, 0.36, Math.max(bot.y, supZ), botHeight)) {
				bot.z = nz;
				if (bot.onGround && supZ >= bot.y - 0.52) bot.y = supZ;
			} else { bot.vz *= 0.2; }
			var moved = Math.hypot(bot.x - preX, bot.z - preZ);
			if (moved < 0.004 && wlen > 0.25 && !bot.planting) {
				bot.stuck = (bot.stuck || 0) + dt;
				if (bot.stuck > 0.12) {
					var baseAng = Math.atan2(wz, wx);
					var slide = Math.min(0.24, Math.max(0.08, maxSpeed * dt * 1.8));
					var tryAngles = [0.65, -0.65, 1.2, -1.2, 1.7, -1.7];
					for (var ta = 0; ta < tryAngles.length; ta++) {
						var sx = bot.x + Math.cos(baseAng + tryAngles[ta]) * slide;
						var sz = bot.z + Math.sin(baseAng + tryAngles[ta]) * slide;
						var sSup = this.supportY(sx, sz, bot.y, 0.28);
						if (sSup <= bot.y + 0.56 && !this.collidesBot(sx, sz, 0.36, Math.max(bot.y, sSup), botHeight)) {
							bot.x = sx; bot.z = sz;
							if (bot.onGround && sSup >= bot.y - 0.52) bot.y = sSup;
							break;
						}
					}
				}
			} else {
				bot.stuck = Math.max(0, (bot.stuck || 0) - dt * 3);
			}
		}

		/* Gravity & vertical landing */
		bot.vy = (bot.vy || 0) - 18 * dt;
		bot.y += bot.vy * dt;
		var groundSup = this.supportY(bot.x, bot.z, bot.y, 0.28);
		if (bot.vy <= 0 && bot.y <= groundSup + 0.08) {
			if (!bot.onGround && bot.vy < -1.5) {
				if (bot.vy < -3.5) this.emitSoundEvent('footstep', bot.x, groundSup, bot.z, 20, bot.team, bot.id);
				if (bot.recoilState && def) {
					var bLandScale = clamp(Math.abs(bot.vy) / 6.2, 0.35, 1.25);
					bot.recoilState.landInaccuracy = Math.max(bot.recoilState.landInaccuracy || 0, (def.inaccuracyLand || 0.025) * bLandScale);
				}
			}
			bot.y = groundSup;
			bot.vy = 0;
			bot.onGround = true;
		} else {
			bot.onGround = false;
		}
		if (bot.y < -8) { bot.y = this.floorYAt(bot.x, bot.z, 0); bot.vy = 0; bot.onGround = true; }

		/* Aim orientation */
		if (ctrl.aimYaw != null) {
			bot.aimYaw = ctrl.aimYaw;
			bot.yaw = dampAngle(bot.yaw, ctrl.aimYaw, 18, dt);
		} else if (bot.moveSpeed > 0.3) {
			var moveYaw = Math.atan2(bot.vx, bot.vz);
			bot.aimYaw = moveYaw;
			bot.yaw = dampAngle(bot.yaw, moveYaw, 10, dt);
		}
		if (ctrl.aimPitch != null) bot.aimPitch = clamp(ctrl.aimPitch, -1.42, 1.42);
		else bot.aimPitch = C.damp(bot.aimPitch || 0, 0, 8, dt);

		/* Fire if AI pulls trigger */
		if (ctrl.fire && !bot.planting) {
			this.fireBotWeapon(bot, bot.aimYaw, bot.aimPitch, ctrl.fireOpts || null);
		}

		/* Update mesh transform & posture */
		root.position.set(bot.x, bot.y, bot.z);
		root.rotation.y = bot.yaw;
		var crouchDrop = bot.crouch ? -0.34 : 0;
		var walkRatio = clamp(bot.moveSpeed / Math.max(0.5, maxSpeed), 0, 1);
		bot.walkPhase += dt * (4 + bot.moveSpeed * 1.4);
		var swing = Math.sin(bot.walkPhase) * 0.6 * walkRatio;
		bot.robot.legL.rotation.x = bot.crouch ? 0.45 + swing * 0.4 : swing;
		bot.robot.legR.rotation.x = bot.crouch ? 0.45 - swing * 0.4 : -swing;
		bot.robot.armL.rotation.x = -0.8 + swing * 0.2;
		bot.robot.armR.rotation.x = -0.55 - swing * 0.12;
		if (now < (bot.meleeUntil || 0)) { bot.robot.armR.rotation.x = -1.35; bot.robot.armL.rotation.x = -0.55; }
		if (bot.planting) { bot.robot.armR.rotation.x = -1.1; bot.robot.armL.rotation.x = -1.1; }
		bot.robot.torso.position.y = 1.28 + crouchDrop + Math.abs(Math.sin(bot.walkPhase)) * 0.012 * walkRatio;
		if (bot.robot.head) bot.robot.head.position.y = 1.87 + crouchDrop;
		if (bot.robot.gun) bot.robot.gun.rotation.x = C.damp(bot.robot.gun.rotation.x, -0.04 - (bot.aimPitch || 0) * 0.75, 12, dt);
		root.updateMatrixWorld(true);

		/* Audible footsteps (silent when shift-walking or crouching!) */
		bot.footTimer = (bot.footTimer || 0) - dt;
		if (bot.onGround && bot.moveSpeed > 2.25 && !bot.walk && !bot.crouch && bot.footTimer <= 0) {
			bot.footTimer = 0.40;
			var fd = Math.hypot(bot.x - this.player.x, bot.z - this.player.z);
			if (fd < 26) this.sound.burst({ dur: 0.05, type: 'lowpass', freq: 310, gain: 0.036 * (1 - fd / 28), pan: this.panFor(bot.x, bot.z) });
			this.emitSoundEvent('footstep', bot.x, bot.y, bot.z, 20, bot.team, bot.id);
		}
		if (bot.flash && bot.flash.visible && now > (bot.muzzleUntil || 0)) bot.flash.visible = false;
	};

	RangeGame.prototype.animateBotIdle = function (bot, dt) {
		bot.walkPhase += dt * 1.2;
		bot.robot.legL.rotation.x = C.damp(bot.robot.legL.rotation.x, 0, 4, dt);
		bot.robot.legR.rotation.x = C.damp(bot.robot.legR.rotation.x, 0, 4, dt);
		bot.robot.torso.position.y = 1.28 + Math.sin(bot.walkPhase) * 0.008;
	};

	RangeGame.prototype.updateBotsDeath = function (dt) {
		for (var i = 0; i < this.bots.length; i++) this.updateBotsDeathOne(this.bots[i], dt);
	};

	RangeGame.prototype.updateBotsDeathOne = function (bot, dt) {
		if (!bot.dead) return;
		bot.deathT += dt;
		var t = Math.min(1, bot.deathT / 0.7);
		var e = easeOut(t);
		bot.root.rotation.x = -1.35 * e;
		bot.root.rotation.z = bot.deathSpin * 0.1 * e;
		bot.root.position.y = (bot.y || 0) - 0.18 * e;
		if (bot.deathT > 2.0) {
			bot.root.visible = false;
		}
	};

	RangeGame.prototype.applyPlayerDamage = function (amount, fromBot, headshot, armorPen) {
		var p = this.player;
		if (!p.alive || this.state !== 'playing') return;
		if (fromBot && fromBot.name) this.recordKillContribution(p, 'bot_' + fromBot.id, fromBot.name, fromBot.team, amount);
		if (p.armor > 0) {
			var pen = armorPen == null ? 0.65 : clamp(armorPen, 0, 1);
			var armorPart = Math.min(p.armor, amount * 0.5 * (1 - pen));
			p.armor = Math.max(0, p.armor - armorPart);
			amount = Math.max(0, amount - armorPart);
		}
		p.health -= amount;
		this.shake = Math.min(1.3, this.shake + 0.35);
		this.sound.hurt();
		this.flashDamage();
		this.showDamageDirection(fromBot ? fromBot.x : p.x, fromBot ? fromBot.z : p.z);
		this.updateVitalsHUD();
		if (fromBot) this.raiseAlert(this.playerTeam, fromBot.x, fromBot.z, fromBot);
		if (this.botAI && typeof this.botAI.onDamageEvent === 'function') {
			this.botAI.onDamageEvent({
				victimId: 'player', victimTeam: this.playerTeam,
				attackerId: fromBot ? fromBot.id : null, attackerTeam: fromBot ? fromBot.team : null,
				damage: amount, headshot: !!headshot, weaponId: fromBot ? fromBot.weaponId : null,
				fromX: fromBot ? fromBot.x : p.x, fromY: fromBot ? (fromBot.y || 0) : (p.feetY || 0), fromZ: fromBot ? fromBot.z : p.z,
				now: this.now
			});
		}
		if (p.health <= 0) {
			p.health = 0;
			p.alive = false;
			p.deathT = 0;
			p.deathRoll = 0;
			this.match.deaths++;
			this.playerDiedLastRound = true;
			this.playerWasKilledLastRound = true;
			this.playerDefusing = false;
			this.playerHasBomb = false;
			this.playerPlanting = false;
			if (this.bomb && this.bomb.carrier === this.player) this.dropBomb(this.player);
			if (this.botAI && typeof this.botAI.onKillEvent === 'function') {
				this.botAI.onKillEvent({
					victimId: 'player', victimTeam: this.playerTeam,
					victimX: p.x, victimY: p.feetY || 0, victimZ: p.z,
					killerId: fromBot ? fromBot.id : null, killerTeam: fromBot ? fromBot.team : null,
					weaponId: fromBot ? fromBot.weaponId : null, headshot: !!headshot, now: this.now
				});
			}
			this.deathTimer = 1.6;
			this.spectating = false;
			this.showDeathCam(fromBot, !!headshot);
			if (this.el.hud) this.el.hud.classList.add('is-dead');
			this.player.damageContributors = {};
			if (fromBot) {
				var fromSlot = this.botSlot(fromBot.team, fromBot.slotIndex || 0);
				fromSlot.kills = (fromSlot.kills || 0) + 1;
				fromBot.kills = fromSlot.kills;
				fromBot.roundKills = (fromBot.roundKills || 0) + 1;
				if (headshot) { fromSlot.hs = (fromSlot.hs || 0) + 1; fromBot.hs = fromSlot.hs; }
				var reward = (fromBot.weaponDef && fromBot.weaponDef.killReward) || 300;
				this.botAward(fromBot.team, reward, fromBot.slotIndex);
				this.addKillFeed(fromBot.name, 'YOU', fromBot.weaponDef ? fromBot.weaponDef.name : 'RIFLE', !!headshot, false);
			}
			this.input.fire = false;
			this.semiQueued = false;
			this.reloading = false;
			this.scoped = false;
			this.sniperRescope = false;
			this.camera.fov = 74;
			this.camera.updateProjectionMatrix();
			this.updateVitalsHUD();
			this.updateHostiles();
			this.checkRoundEnd();
		}
	};

	RangeGame.prototype.applyBotArmor = function (bot, amount, armorPen) {
		if (!bot || !(bot.armor > 0)) return amount;
		var pen = armorPen == null ? 0.6 : clamp(armorPen, 0, 1);
		var absorbed = Math.min(bot.armor, amount * 0.5 * (1 - pen));
		bot.armor = Math.max(0, bot.armor - absorbed);
		return Math.max(0, amount - absorbed);
	};

	RangeGame.prototype.damageBot = function (bot, amount, headshot, weaponName, armorPen) {
		if (!bot || !bot.alive || bot.team === this.playerTeam) return false;
		var killed = false;
		this.recordKillContribution(bot, 'player', 'YOU', this.playerTeam, amount);
		amount = this.applyBotArmor(bot, amount, armorPen);
		bot.hp -= amount;
		bot.robot.hp = Math.max(0, bot.hp);
		bot.robot.maxHp = bot.maxHp;
		bot.hitFlash = 0.08;
		bot.lastAttacker = 'player';
		this.raiseAlert(bot.team, this.player.x, this.player.z, 'player');
		if (this.botAI) {
			if (typeof this.botAI.onDamageEvent === 'function') {
				this.botAI.onDamageEvent({
					victimId: bot.id, victimTeam: bot.team, attackerId: 'player', attackerTeam: this.playerTeam,
					damage: amount, headshot: !!headshot, weaponId: this.currentWeapon,
					fromX: this.player.x, fromY: this.player.feetY || 0, fromZ: this.player.z, now: this.now
				});
			} else if (typeof this.botAI.onBotDamaged === 'function') {
				this.botAI.onBotDamaged(bot, this.actorViewForPlayer(), amount, !!headshot);
			}
		}
		C.drawHealthSprite(bot.robot);
		bot.robot.healthSprite.visible = bot.robot.healthFriendly && bot.hp > 0;
		if (bot.hp <= 0) {
			this.killBot(bot, headshot, weaponName, 'player');
			killed = true;
		} else {
			bot.root.position.x += C.rand(-0.04, 0.04);
			bot.root.position.z += C.rand(-0.04, 0.04);
		}
		return killed;
	};

	RangeGame.prototype.damageBotByBot = function (bot, amount, attacker, headshot, weaponName, armorPen) {
		if (!bot || !bot.alive || bot.dead) return false;
		if (attacker && attacker.team === bot.team) return false;
		if (attacker && attacker.name) this.recordKillContribution(bot, 'bot_' + attacker.id, attacker.name, attacker.team, amount);
		amount = this.applyBotArmor(bot, amount, armorPen);
		bot.hp -= amount;
		bot.robot.hp = Math.max(0, bot.hp);
		bot.robot.maxHp = bot.maxHp;
		bot.hitFlash = 0.08;
		bot.lastAttacker = attacker || null;
		bot.lastHitAt = this.now;
		if (attacker) this.raiseAlert(bot.team, attacker.x, attacker.z, attacker);
		if (this.botAI) {
			if (typeof this.botAI.onDamageEvent === 'function') {
				this.botAI.onDamageEvent({
					victimId: bot.id, victimTeam: bot.team,
					attackerId: attacker ? attacker.id : null, attackerTeam: attacker ? attacker.team : null,
					damage: amount, headshot: !!headshot, weaponId: attacker ? attacker.weaponId : null,
					fromX: attacker ? attacker.x : bot.x, fromY: attacker ? (attacker.y || 0) : (bot.y || 0), fromZ: attacker ? attacker.z : bot.z,
					now: this.now
				});
			} else if (typeof this.botAI.onBotDamaged === 'function') {
				this.botAI.onBotDamaged(bot, attacker ? this.actorViewForBot(attacker) : null, amount, !!headshot);
			}
		}
		C.drawHealthSprite(bot.robot);
		bot.robot.healthSprite.visible = bot.robot.healthFriendly && bot.hp > 0;
		if (bot.hp <= 0) {
			this.killBot(bot, headshot, weaponName || 'RIFLE', attacker);
			return true;
		}
		bot.root.position.x += C.rand(-0.04, 0.04);
		bot.root.position.z += C.rand(-0.04, 0.04);
		return false;
	};

	RangeGame.prototype.killBot = function (bot, headshot, weaponName, killer) {
		if (!bot || bot.dead) return;
		bot.dead = true;
		bot.alive = false;
		bot.hp = 0;
		bot.headshotDeath = !!headshot;
		bot.robot.healthSprite.visible = false;
		bot.planting = false;
		/* A dead robot loses the loadout it carried; its wallet & match stats survive. */
		var victimSlot = this.botSlot(bot.team, bot.slotIndex || 0);
		victimSlot.deaths = (victimSlot.deaths || 0) + 1;
		bot.deaths = victimSlot.deaths;
		victimSlot.loadout = null;
		victimSlot.armor = 0;
		victimSlot.kit = false;
		victimSlot.survived = false;
		if (headshot && bot.robot.head) {
			bot.robot.head.visible = false;
			this.spawnRobotHead(bot);
		}
		if (this.bomb && (this.bomb.carrier === bot || this.bomb.planter === bot) &&
			(this.bomb.state === 'carried' || this.bomb.state === 'planting')) {
			this.dropBomb(bot);
		}
		if (this.bomb && this.bomb.defuser === bot) {
			this.bomb.defuser = null;
			this.bomb.defuseProgress = 0;
		}
		this.dropBotWeapon(bot);
		var byPlayer = (killer === 'player' || killer == null || killer === this.player);
		if (!byPlayer && killer && killer.team && killer.name) {
			var rewardBot = (killer.weaponDef && killer.weaponDef.killReward) || 300;
			this.botAward(killer.team, rewardBot, killer.slotIndex);
		}
		if (this.botAI) {
			if (typeof this.botAI.onKillEvent === 'function') {
				this.botAI.onKillEvent({
					victimId: bot.id, victimTeam: bot.team,
					victimX: bot.x, victimY: bot.y || 0, victimZ: bot.z,
					killerId: byPlayer ? 'player' : (killer ? killer.id : null),
					killerTeam: byPlayer ? this.playerTeam : (killer ? killer.team : null),
					weaponId: byPlayer ? this.currentWeapon : (killer ? killer.weaponId : null),
					headshot: !!headshot, now: this.now
				});
			} else if (typeof this.botAI.onBotKilled === 'function') {
				this.botAI.onBotKilled(bot, killer, weaponName, !!headshot);
			}
		}
		/* Shared-kill bookkeeping */
		var contributors = [];
		var contribSeen = {};
		var dc = bot.damageContributors || {};
		Object.keys(dc).forEach(function (key) {
			var rec = dc[key];
			if (!rec || !(rec.damage > 0)) return;
			var sig = rec.team + '|' + rec.name;
			if (contribSeen[sig]) return;
			contribSeen[sig] = true;
			contributors.push({ name: rec.name, team: rec.team, damage: rec.damage });
		});
		var finalName = byPlayer ? 'YOU' : (killer && killer.name);
		var finalTeam = byPlayer ? this.playerTeam : (killer && killer.team);
		if (finalName) {
			var fsig = finalTeam + '|' + finalName;
			if (!contribSeen[fsig]) contributors.push({ name: finalName, team: finalTeam, damage: 1 });
		}
		if (contributors.length >= 2 && (this.spectatorMode || bot.team === this.enemyTeam)) {
			this.showSharedKill(contributors, bot.name, bot.team, weaponName || 'RIFLE', headshot, finalName);
		}
		bot.damageContributors = {};
		if (byPlayer) {
			this.match.kills++;
			this.roundStats.kills++;
			if (headshot) { this.match.hs++; this.roundStats.hs++; }
			var killDef = this.weaponDef(this.currentWeapon);
			var reward = (killDef && killDef.killReward ? killDef.killReward : 300) + (headshot ? 100 : 0);
			this.match.money = clamp(this.match.money + reward, 0, 16000);
			this.addKillFeed('YOU', bot.name, weaponName || 'RIFLE', headshot, true);
		} else if (killer) {
			var killerSlot = this.botSlot(killer.team, killer.slotIndex || 0);
			killerSlot.kills = (killerSlot.kills || 0) + 1;
			killer.kills = killerSlot.kills;
			killer.roundKills = (killer.roundKills || 0) + 1;
			if (headshot) { killerSlot.hs = (killerSlot.hs || 0) + 1; killer.hs = killerSlot.hs; }
			this.addKillFeed(killer.name, bot.name, weaponName || 'RIFLE', headshot, false);
		}
		this.sound.explode();
		this.spawnSparks(new THREE.Vector3(bot.x, (bot.y || 0) + 1.3, bot.z), headshot ? 0xffd66a : 0xff8b52, 20, 4.4);
		this.updateHostiles();
		this.updateVitalsHUD();
		this.updateBombHUD();
		this.checkRoundEnd();
	};

	RangeGame.prototype.checkRoundEnd = function () {
		if (!this.round || this.round.ended || this.round.phase !== 'live' || this.state !== 'playing') return;
		var ctAlive = this.aliveTeamCount('CT');
		var tAlive = this.aliveTeamCount('T');
		if (ctAlive === 0) {
			this.endRound(false, 'All counter-terrorists eliminated.', 'elim');
			return;
		}
		if (tAlive === 0 && (!this.bomb || (this.bomb.state !== 'planted' && this.bomb.state !== 'defused' && this.bomb.state !== 'exploded'))) {
			this.endRound(true, 'All terrorists eliminated.', 'elim');
		}
	};

	RangeGame.prototype.createWeaponDrop = function (weaponId, def, ammo, x, z, spark, y) {
		if (!def || !C.buildWeaponPickup || def.slot === 'melee') return null;
		var pickup = C.buildWeaponPickup(weaponId, def, ammo);
		var dy = y != null ? y : this.floorYAt(x, z);
		pickup.group.position.set(x, dy + 0.02, z);
		this.scene.add(pickup.group);
		var drop = {
			id: ++this.dropSeq,
			group: pickup.group,
			body: pickup.body,
			ring: pickup.ring,
			label: pickup.label,
			labelTex: pickup.labelTex,
			materials: pickup.materials,
			weaponId: weaponId,
			def: def,
			ammo: ammo,
			x: x,
			y: dy,
			z: z,
			life: 35,
			phase: C.rand(0, 6.28)
		};
		this.drops.push(drop);
		if (spark) this.spawnSparks(new THREE.Vector3(x, dy + 0.55, z), 0xffd58a, 7, 2.2);
		return drop;
	};

	RangeGame.prototype.dropBotWeapon = function (bot) {
		if (!C.buildWeaponPickup || !bot.weapons) return;
		this.saveBotWeapon(bot);
		var made = [];
		var guns = bot.weapons.filter(function (w) { return w && !w.melee && w.def; });
		for (var i = 0; i < guns.length; i++) {
			var rec = guns[i];
			if (!rec.def || rec.def.slot === 'melee') continue;
			var ammo = {
				mag: Math.max(0, rec.ammo || 0),
				reserve: Math.max(0, rec.reserve || 0)
			};
			if (ammo.mag + ammo.reserve <= 0) continue;
			var ox = bot.x + C.rand(-0.24, 0.24);
			var oz = bot.z + C.rand(-0.24, 0.24);
			made.push(this.createWeaponDrop(rec.id, rec.def, ammo, ox, oz, true, bot.y));
		}
		/* If every magazine was already empty, still leave the primary on the
		   floor so the model is visible and another robot can swap to it. */
		if (!made.length && bot.weaponId && C.WEAPONS[bot.weaponId] && C.WEAPONS[bot.weaponId].slot !== 'melee') {
			made.push(this.createWeaponDrop(bot.weaponId, C.WEAPONS[bot.weaponId],
				{ mag: 0, reserve: 0 }, bot.x, bot.z, true, bot.y));
		}
		return made[0] || null;
	};

	RangeGame.prototype.removeDrop = function (drop) {
		var idx = this.drops.indexOf(drop);
		if (idx === -1) return;
		this.drops.splice(idx, 1);
		if (drop.group.parent) drop.group.parent.remove(drop.group);
		drop.group.traverse(function (o) {
			if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
		});
		drop.materials.forEach(function (m) { try { m.dispose(); } catch (e) {} });
		if (drop.labelTex) { try { drop.labelTex.dispose(); } catch (e2) {} }
		if (this.nearestDrop === drop) this.nearestDrop = null;
		this._pickupKey = -1;
	};

	RangeGame.prototype.clearDrops = function () {
		var list = this.drops.slice();
		for (var i = 0; i < list.length; i++) this.removeDrop(list[i]);
		this.drops.length = 0;
		this.nearestDrop = null;
		this._pickupKey = 0;
		if (this.el.pickup) this.el.pickup.hidden = true;
	};

	RangeGame.prototype.updateDrops = function (dt) {
		for (var i = this.drops.length - 1; i >= 0; i--) {
			var d = this.drops[i];
			d.life -= dt;
			if (d.life <= 0) { this.removeDrop(d); continue; }
			var bob = Math.sin(this.gameTime * 2.1 + d.phase) * 0.045;
			if (d.body) {
				d.body.position.y = 0.62 + bob;
				d.body.rotation.y += dt * 0.9;
			}
			if (d.ring) {
				var s = 1 + Math.sin(this.gameTime * 2.6 + d.phase) * 0.06;
				d.ring.scale.set(s, s, 1);
			}
			if (d.label) d.label.visible = Math.hypot(d.x - this.player.x, d.z - this.player.z) > 3.2;
			if (d.life < 4 && d.ring) d.ring.material.opacity = 0.2 + Math.abs(Math.sin(this.gameTime * 8)) * 0.4;
		}
	};

	RangeGame.prototype.updatePickupPrompt = function () {
		var p = this.player;
		var best = null;
		var bestDist = 2.8;
		if (this.state === 'playing' && p.alive) {
			for (var i = 0; i < this.drops.length; i++) {
				var d = this.drops[i];
				var dist = Math.hypot(d.x - p.x, d.z - p.z);
				if (dist < bestDist && this.pointHasLos(p.x, p.feetY + p.eye, p.z, d.x, (d.y || 0) + 0.7, d.z)) {
					bestDist = dist;
					best = d;
				}
			}
		}
		var key = best ? best.id : 0;
		if (key === this._pickupKey) return;
		this._pickupKey = key;
		this.nearestDrop = best;
		if (!this.el.pickup) return;
		if (!best) { this.el.pickup.hidden = true; return; }
		this.el.pickup.hidden = false;
		text(this.el.pickupName, best.def.name);
		text(this.el.pickupAmmo, best.ammo.mag + ' / ' + best.ammo.reserve);
		if (this.el.pickupHint) {
			this.el.pickupHint.innerHTML = this.isTouch
				? escapeHTML(this.tr('TAP TO PICK UP'))
				: escapeHTML(this.tr('PRESS')) + ' <kbd>E</kbd> ' + escapeHTML(this.tr('TO PICK UP'));
		}
	};

	RangeGame.prototype.pickupNearest = function () {
		var drop = this.nearestDrop;
		if (!drop) return;
		var def = drop.def;
		if (!def || (def.slot !== 'primary' && def.slot !== 'secondary')) return;
		var slot = def.slot;
		var oldId = this.loadout[slot];
		if (oldId === drop.weaponId) {
			var ammo = this.ammo[drop.weaponId];
			if (!ammo) ammo = this.ammo[drop.weaponId] = { mag: 0, reserve: 0 };
			ammo.mag = Math.min(def.mag, ammo.mag + drop.ammo.mag);
			ammo.reserve = Math.min(def.reserve * 2, ammo.reserve + drop.ammo.reserve);
			this.toast('Picked up ' + def.name + ' ammo.');
		} else {
			/* Swap, not teleport: the replaced gun is thrown onto the floor
			   as a real pickup with its current magazine and reserve. */
			var droppedName = null;
			if (oldId) {
				var oldDef = C.WEAPONS[oldId];
				if (oldDef) {
					var oldAmmo = this.ammo[oldId] || { mag: oldDef.mag, reserve: oldDef.reserve };
					this.createWeaponDrop(oldId, oldDef, { mag: oldAmmo.mag, reserve: oldAmmo.reserve },
						this.player.x, this.player.z, true);
					droppedName = oldDef.name;
				}
				delete this.ammo[oldId];
			}
			this.loadout[slot] = drop.weaponId;
			this.ammo[drop.weaponId] = { mag: drop.ammo.mag, reserve: drop.ammo.reserve };
			this.equipWeapon(drop.weaponId, true);
			this.toast(droppedName ? ('Swapped ' + droppedName + ' for ' + def.name + '.') : ('Picked up ' + def.name + '.'));
		}
		this.sound.buy();
		this.updateAmmoHUD();
		this.updateVitalsHUD();
		this.removeDrop(drop);
		this._pickupKey = -1;
		this.updatePickupPrompt();
	};

	/* ======================================================================
	   thrown utility: grenades, smoke, fire and flash
	   ====================================================================== */
	RangeGame.prototype.renderUtilityHUD = function () {
		if (!this.el.utils) return;
		var html = '';
		var sig = '';
		var list = C.UTIL_ORDER || ['he', 'flash', 'smoke', 'molotov', 'decoy'];
		var short = { he: 'HE', flash: 'FLASH', smoke: 'SMOKE', molotov: 'FIRE', decoy: 'DECOY' };
		for (var i = 0; i < list.length; i++) {
			var type = list[i];
			var count = (this.grenades && this.grenades[type]) || 0;
			if (!count) continue;
			sig += type + count;
			html += '<span class="csr-util' + (this.currentSlot === 'grenade' && this.currentWeapon === type ? ' is-active' : '') + '" data-util="' + type + '">' +
				'<i></i><b>' + count + '</b><small>' + escapeHTML(short[type] || type) + '</small></span>';
		}
		if (this.loadout && this.loadout.equipment === 'zeus') {
			sig += 'zeus';
			html += '<span class="csr-util' + (this.currentSlot === 'equipment' ? ' is-active' : '') + '" data-util="zeus"><i></i><b>1</b><small>ZEUS</small></span>';
		}
		if (sig === this._utilSig) return;
		this._utilSig = sig;
		this.el.utils.innerHTML = html;
		this.el.utils.hidden = !html;
	};

	RangeGame.prototype.equipGrenade = function (type) {
		if (!type || !(this.grenades && this.grenades[type] > 0)) return false;
		this.selectedGrenade = type;
		this.currentWeapon = type;
		this.currentSlot = 'grenade';
		this.reloading = false;
		this.scoped = false;
		this.scopeT = 0;
		this.sniperRescope = false;
		this.switching = 0.28;
		this.weaponKick = 0;
		this.weaponKickRot = 0;
		Object.keys(this.viewWeapons || {}).forEach(function (k) {
			var m = this.viewWeapons[k];
			if (m) m.group.visible = (k === type);
		}, this);
		this.updateAmmoHUD();
		this.renderUtilityHUD();
		this.sound.switchWeapon();
		return true;
	};

	RangeGame.prototype.cycleGrenade = function () {
		var list = (C.UTIL_ORDER || []).filter(function (type) {
			return (this.grenades && this.grenades[type] > 0);
		}, this);
		if (!list.length) { this.toast('No grenades — buy utility during buy time.'); return false; }
		var idx = list.indexOf(this.currentWeapon);
		var next = list[(idx + 1 + list.length) % list.length];
		return this.equipGrenade(next);
	};

	RangeGame.prototype.firstGrenade = function () {
		var list = (C.UTIL_ORDER || []).filter(function (type) {
			return (this.grenades && this.grenades[type] > 0);
		}, this);
		return list[0] || null;
	};

	RangeGame.prototype.throwGrenade = function (type) {
		if (!this.player.alive || this.state !== 'playing') return false;
		if (this.round && this.round.phase === 'freeze') return false;
		if (this.reloading) return false;
		type = type || (this.currentSlot === 'grenade' ? this.currentWeapon : (this.selectedGrenade || this.firstGrenade()));
		if (!type || !(this.grenades[type] > 0)) {
			this.toast('No grenade selected.');
			return false;
		}
		if (this.now < (this.nextFire || 0)) return false;
		var def = C.UTILITIES[type];
		if (!def) return false;
		var origin = this.camera.position.clone();
		var dir = this.getAimDirection();
		var speed = type === 'flash' ? 18.5 : type === 'smoke' ? 16.5 : 17.5;
		var vel = dir.clone().multiplyScalar(speed);
		vel.y += 2.5;
		this.grenades[type]--;
		if (this.grenades[type] <= 0) delete this.grenades[type];
		this.spawnGrenadeProjectile(type, origin.x, origin.y - 0.06, origin.z, vel.x, vel.y, vel.z, 'player', this.playerTeam);
		this.nextFire = this.now + 620;
		this.grenadeThrowAt = this.now;
		this.weaponKick = 0.9;
		this.weaponKickRot = 0.7;
		this.sound.burst({ dur: 0.06, type: 'bandpass', freq: 700, q: 0.8, gain: 0.05 });
		if (!this.grenades[type] && this.currentSlot === 'grenade') {
			this.selectedGrenade = this.firstGrenade();
			this.equipWeapon(this.loadout.primary || this.loadout.secondary || 'knife', true);
		}
		this.updateAmmoHUD();
		this.renderUtilityHUD();
		return true;
	};

	RangeGame.prototype.spawnGrenadeProjectile = function (type, x, y, z, vx, vy, vz, owner, team) {
		var def = C.UTILITIES[type];
		if (!def || !C.buildGrenadeProjectile) return null;
		var model = C.buildGrenadeProjectile(type);
		model.group.position.set(x, y, z);
		this.scene.add(model.group);
		var p = {
			type: type, def: def, x: x, y: y, z: z,
			vx: vx, vy: vy, vz: vz,
			owner: owner || 'player', team: team || this.playerTeam,
			fuseAt: this.now + def.fuse * 1000,
			age: 0, bounces: 0, group: model.group, materials: model.materials,
			spin: C.rand(-6, 6)
		};
		this.thrown.push(p);
		if (type === 'flash') {
			this.emitFlashEvent('thrown', x, y, z, vx, vy, vz, def.fuse || 1.5, def.radius || 12, p.team, p.owner);
		}
		return p;
	};

	RangeGame.prototype.removeThrown = function (p) {
		var idx = this.thrown.indexOf(p);
		if (idx >= 0) this.thrown.splice(idx, 1);
		if (p.group && p.group.parent) p.group.parent.remove(p.group);
		p.group.traverse(function (o) { if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} } });
		(p.materials || []).forEach(function (m) { try { m.dispose(); } catch (e2) {} });
	};

	RangeGame.prototype.grenadeBlockedAt = function (x, y, z) {
		var r = 0.075;
		var cols = this.world.colliders;
		for (var i = 0; i < cols.length; i++) {
			var c = cols[i];
			if (x < c.minX - r || x > c.maxX + r) continue;
			if (z < c.minZ - r || z > c.maxZ + r) continue;
			if (y < c.minY - r || y > c.maxY + r) continue;
			return true;
		}
		return false;
	};

	RangeGame.prototype.updateUtilities = function (dt) {
		var now = this.now;
		/* projectiles */
		for (var i = this.thrown.length - 1; i >= 0; i--) {
			var p = this.thrown[i];
			p.age += dt;
			p.vy -= 9.8 * dt;
			var nx = p.x + p.vx * dt;
			var ny = p.y + p.vy * dt;
			var nz = p.z + p.vz * dt;
			var bounced = false;
			if (this.grenadeBlockedAt(nx, p.y, p.z)) { p.vx *= -0.36; nx = p.x; bounced = true; }
			if (this.grenadeBlockedAt(p.x, ny, p.z)) { p.vy *= -0.36; ny = p.y; bounced = true; }
			if (this.grenadeBlockedAt(p.x, p.y, nz)) { p.vz *= -0.36; nz = p.z; bounced = true; }
			p.x = nx; p.y = ny; p.z = nz;
			var floorH = this.floorYAt(p.x, p.z, p.y);
			if (p.y <= floorH + 0.12) {
				p.y = floorH + 0.12;
				if (p.type === 'molotov' && p.age > 0.14) {
					this.detonateGrenade(p);
					continue;
				}
				if (Math.abs(p.vy) > 0.8) bounced = true;
				p.vy = Math.abs(p.vy) * 0.34;
				p.vx *= 0.7;
				p.vz *= 0.7;
				if (p.vy < 0.3) p.vy = 0;
			}
			if (bounced && (p.bounces || 0) < 3) {
				p.bounces = (p.bounces || 0) + 1;
				var oid = p.owner === 'player' ? 'player' : (p.owner && p.owner.id != null ? p.owner.id : null);
				this.emitSoundEvent('grenade_bounce', p.x, p.y, p.z, 18, p.team, oid);
				if (p.type === 'flash') {
					this.emitFlashEvent('bounce', p.x, p.y, p.z, p.vx, p.vy, p.vz, Math.max(0, (p.fuseAt - now) / 1000), p.def.radius || 12, p.team, p.owner);
				}
			}
			if (p.group) {
				p.group.position.set(p.x, p.y, p.z);
				p.group.rotation.x += p.spin * dt;
				p.group.rotation.z += p.spin * 0.7 * dt;
			}
			if (now >= p.fuseAt || p.y < -12) {
				if (now >= p.fuseAt) this.detonateGrenade(p);
				else this.removeThrown(p);
			}
		}
		/* smoke clouds */
		for (var s = this.smokes.length - 1; s >= 0; s--) {
			var sm = this.smokes[s];
			sm.age += dt;
			if (now >= sm.until) { this.removeSmoke(sm); continue; }
			var grow = Math.min(1, sm.age / 0.55);
			for (var q = 0; q < sm.puffs.length; q++) {
				var puff = sm.puffs[q];
				var base = puff.userData.base;
				var wobble = Math.sin(now * 0.0009 + q * 1.7) * 0.16;
				puff.position.set(base.x + wobble, base.y + Math.cos(now * 0.0007 + q) * 0.1, base.z + wobble * 0.7);
				var sc = (base.scale || 2.4) * (0.35 + 0.65 * grow);
				puff.scale.set(sc, sc, 1);
				if (puff.material) puff.material.opacity = 0.92;
			}
		}
		/* fire pools */
		for (var f = this.fires.length - 1; f >= 0; f--) {
			var fire = this.fires[f];
			if (now >= fire.until) { this.removeFire(fire); continue; }
			for (var qf = 0; qf < fire.puffs.length; qf++) {
				var fp = fire.puffs[qf];
				var fbase = fp.userData.base;
				var flick = 0.75 + 0.25 * Math.abs(Math.sin(now * 0.006 + qf * 2.1));
				fp.scale.set(fbase.scale * flick, fbase.scale * (1.2 - flick * 0.2), 1);
				fp.position.y = fbase.y + Math.sin(now * 0.004 + qf) * 0.08;
			}
			if (fire.light) fire.light.intensity = 1.5 + Math.sin(now * 0.02) * 0.5;
			if (now >= fire.nextTick) {
				fire.nextTick = now + 260;
				this.burnAt(fire);
			}
			/* a smoke resting on the flames puts them out */
			for (var smi = 0; smi < this.smokes.length; smi++) {
				var smk = this.smokes[smi];
				if (Math.hypot(smk.x - fire.x, smk.z - fire.z) < smk.radius * 0.8) {
					fire.until = Math.min(fire.until, now);
					break;
				}
			}
		}
		/* decoys */
		for (var d = this.decoys.length - 1; d >= 0; d--) {
			var dec = this.decoys[d];
			if (now >= dec.until) {
				this.grenadeBlast(dec.x, 0.6, dec.z, 2.2, 5, dec.team, dec.owner);
				this.removeDecoy(dec);
				continue;
			}
			if (now >= dec.nextShot) {
				dec.nextShot = now + C.rand(520, 1300);
				var dist = Math.hypot(this.player.x - dec.x, this.player.z - dec.z);
				if (dist < 46) this.sound.shot('rifle', this.panFor(dec.x, dec.z), Math.min(30, dist));
				this.raiseAlert(dec.team === 'CT' ? 'T' : 'CT', dec.x, dec.z, 'decoy');
			}
		}
		this.updateBlindness();
	};

	RangeGame.prototype.updateBlindness = function () {
		var left = Math.max(0, (this.playerFlashUntil || 0) - this.now);
		if (!this.el.blind) return;
		if (left <= 0) {
			this.el.blind.style.opacity = '0';
			this.el.blind.classList.remove('is-on');
			return;
		}
		var t = clamp(left / 1000, 0, 1);
		this.el.blind.style.opacity = String(clamp(0.45 + 0.55 * t, 0, 0.94));
		this.el.blind.classList.add('is-on');
	};

	RangeGame.prototype.detonateGrenade = function (p) {
		var def = p.def;
		var x = p.x, floorH = this.floorYAt(x, p.z, p.y), y = Math.max(floorH + 0.2, p.y), z = p.z;
		this.removeThrown(p);
		if (p.type === 'he') {
			this.spawnSparks(new THREE.Vector3(x, y + 0.2, z), 0xffa84a, 26, 5.2);
			this.spawnSparks(new THREE.Vector3(x, y + 0.2, z), 0xffe0a0, 10, 2.8);
			this.sound.explode();
			var pdist = Math.hypot(this.player.x - x, this.player.z - z);
			if (pdist < 18) this.shake = Math.min(1.5, this.shake + (1 - pdist / 18) * 0.5);
			this.grenadeBlast(x, y, z, def.radius || 8, def.damage || 98, p.team, p.owner);
		} else if (p.type === 'flash') {
			this.spawnSparks(new THREE.Vector3(x, y + 0.3, z), 0xffffff, 30, 4.2);
			this.sound.burst({ dur: 0.2, type: 'highpass', freq: 2400, gain: 0.18 });
			this.flashBurst(x, y, z, def, p.team, p.owner);
		} else if (p.type === 'smoke') {
			this.deploySmoke(x, z, p.team, p.owner, floorH);
			this.sound.burst({ dur: 0.35, type: 'lowpass', freq: 900, gain: 0.07 });
		} else if (p.type === 'molotov') {
			this.deployFire(x, z, p.team, p.owner, floorH);
			this.sound.burst({ dur: 0.22, type: 'lowpass', freq: 1200, gain: 0.1 });
		} else {
			this.deployDecoy(x, z, p.team, p.owner, floorH);
			this.sound.burst({ dur: 0.08, type: 'bandpass', freq: 1000, gain: 0.05 });
		}
	};

	RangeGame.prototype.grenadeBlast = function (x, y, z, radius, damage, team, owner) {
		var ownerBot = owner && owner !== 'player' && owner.team ? owner : null;
		var falloff = function (d) { return clamp(1 - d / radius, 0, 1); };
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			if (!bot.alive || bot.dead || bot.team === team) continue;
			var d = Math.hypot(bot.x - x, (bot.y || 0) + 1.0 - y, bot.z - z);
			if (d > radius) continue;
			if (!this.pointHasLos(x, y + 0.35, z, bot.x, this.botEyeY(bot) - 0.3, bot.z, { ignoreSmoke: true })) continue;
			var dmg = damage * falloff(d);
			if (dmg <= 0) continue;
			if (ownerBot) this.damageBotByBot(bot, dmg, ownerBot, false, 'HE GRENADE', 0.5);
			else this.damageBot(bot, dmg, false, 'HE GRENADE', 0.5);
		}
		if (this.player.alive && this.playerTeam !== team) {
			var pd = Math.hypot(this.player.x - x, (this.player.feetY || 0) + 1.0 - y, this.player.z - z);
			if (pd <= radius && this.pointHasLos(x, y + 0.35, z, this.player.x, (this.player.feetY || 0) + this.player.eye, this.player.z, { ignoreSmoke: true })) {
				this.applyPlayerDamage(damage * falloff(pd), ownerBot, false, 0.5);
			}
		}
	};

	RangeGame.prototype.flashBurst = function (x, y, z, def, team, owner) {
		var radius = def.radius || 14;
		var blind = (def.blind || 3.2) * 1000;
		var p = this.player;
		if (p.alive) {
			var peY = (p.feetY || 0) + p.eye;
			var d = Math.hypot(p.x - x, peY - y, p.z - z);
			if (d <= radius && this.pointHasLos(x, y + 0.25, z, p.x, peY, p.z, { ignoreSmoke: true })) {
				var to = new THREE.Vector3(x - p.x, y - peY, z - p.z).normalize();
				var facing = this.getAimDirection().dot(to);
				var distScale = clamp(1.15 - (d / radius) * 0.55, 0.35, 1);
				/* Directional CS2 flashbang: turning away dramatically cuts blind duration */
				var factor = facing > 0.55 ? 1.0 : facing > 0.05 ? 0.48 : 0.16;
				this.playerFlashUntil = Math.max(this.playerFlashUntil || 0, this.now + blind * factor * distScale);
				this.shake = Math.min(1.2, this.shake + 0.25 * factor);
			}
		}
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			if (!bot.alive || bot.dead) continue;
			var beY = this.botEyeY(bot);
			var bd = Math.hypot(bot.x - x, beY - y, bot.z - z);
			if (bd > radius) continue;
			if (!this.pointHasLos(x, y + 0.25, z, bot.x, beY, bot.z, { ignoreSmoke: true })) continue;
			var bYaw = bot.aimYaw != null ? bot.aimYaw : (bot.yaw || 0);
			var bPitch = bot.aimPitch || 0;
			var cp = Math.cos(bPitch);
			var lookX = Math.sin(bYaw) * cp, lookY = Math.sin(bPitch), lookZ = Math.cos(bYaw) * cp;
			var tx = (x - bot.x) / Math.max(0.01, bd), ty = (y - beY) / Math.max(0.01, bd), tz = (z - bot.z) / Math.max(0.01, bd);
			var dot = lookX * tx + lookY * ty + lookZ * tz;
			var bDistScale = clamp(1.15 - (bd / radius) * 0.55, 0.35, 1);
			var bFactor = dot > 0.55 ? 1.0 : dot > 0.05 ? 0.48 : 0.16;
			bot.flashUntil = Math.max(bot.flashUntil || 0, this.now + blind * bFactor * bDistScale);
		}
		this.emitFlashEvent('detonate', x, y, z, 0, 0, 0, 0, radius, team, owner);
	};

	RangeGame.prototype.deploySmoke = function (x, z, team, owner, baseY) {
		var def = C.UTILITIES.smoke;
		var fy = baseY != null ? baseY : this.floorYAt(x, z);
		var group = new THREE.Group();
		group.position.set(x, fy, z);
		var puffs = [];
		for (var i = 0; i < 28; i++) {
			var mat = new THREE.SpriteMaterial({
				map: this.tex.smoke, color: i % 3 === 0 ? 0xd8ded9 : 0xb7c1bc,
				transparent: true, opacity: 0.92, depthWrite: false, depthTest: true
			});
			var sprite = new THREE.Sprite(mat);
			var a = C.rand(0, Math.PI * 2), r = C.rand(0.1, 3.3);
			sprite.position.set(Math.cos(a) * r, C.rand(0.35, 2.9), Math.sin(a) * r);
			var scale = C.rand(3.4, 5.8);
			sprite.scale.set(scale, scale, 1);
			sprite.userData.base = { x: sprite.position.x, y: sprite.position.y, z: sprite.position.z, scale: scale };
			group.add(sprite);
			puffs.push(sprite);
		}
		this.scene.add(group);
		this.smokes.push({
			x: x, z: z, y: fy + 1.5, radius: def.radius || 3.6,
			until: this.now + (def.duration || 18) * 1000,
			age: 0, group: group, puffs: puffs, team: team, owner: owner
		});
	};

	RangeGame.prototype.removeSmoke = function (sm) {
		var idx = this.smokes.indexOf(sm);
		if (idx >= 0) this.smokes.splice(idx, 1);
		if (sm.group && sm.group.parent) sm.group.parent.remove(sm.group);
		sm.puffs.forEach(function (p) { if (p.material) p.material.dispose(); });
	};

	RangeGame.prototype.deployFire = function (x, z, team, owner, baseY) {
		var def = C.UTILITIES.molotov;
		var fy = baseY != null ? baseY : this.floorYAt(x, z);
		var group = new THREE.Group();
		group.position.set(x, fy + 0.02, z);
		var puffs = [];
		for (var i = 0; i < 14; i++) {
			var mat = new THREE.SpriteMaterial({
				map: this.tex.glow, color: i % 4 === 0 ? 0xffe08a : i % 3 === 0 ? 0xff8a3c : 0xff5a2a,
				transparent: true, opacity: 0.62, depthWrite: false, blending: THREE.AdditiveBlending
			});
			var sprite = new THREE.Sprite(mat);
			var a = C.rand(0, Math.PI * 2), r = C.rand(0.2, (def.radius || 4.2) * 0.78);
			sprite.position.set(Math.cos(a) * r, C.rand(0.15, 0.55), Math.sin(a) * r);
			var scale = C.rand(0.9, 1.9);
			sprite.scale.set(scale, scale, 1);
			sprite.userData.base = { x: sprite.position.x, y: sprite.position.y, z: sprite.position.z, scale: scale };
			group.add(sprite);
			puffs.push(sprite);
		}
		var light = new THREE.PointLight(0xff7a30, 1.8, 10, 2);
		light.position.set(0, 1.1, 0);
		group.add(light);
		this.scene.add(group);
		this.fires.push({
			x: x, y: fy, z: z, radius: def.radius || 4.2, until: this.now + (def.duration || 7) * 1000,
			nextTick: 0, group: group, puffs: puffs, light: light, team: team, owner: owner,
			dps: def.dps || 40
		});
	};

	RangeGame.prototype.removeFire = function (fire) {
		var idx = this.fires.indexOf(fire);
		if (idx >= 0) this.fires.splice(idx, 1);
		if (fire.group && fire.group.parent) fire.group.parent.remove(fire.group);
		fire.puffs.forEach(function (p) { if (p.material) p.material.dispose(); });
	};

	RangeGame.prototype.burnAt = function (fire) {
		var ownerBot = fire.owner && fire.owner !== 'player' && fire.owner.team ? fire.owner : null;
		var fy = fire.y || 0;
		for (var i = 0; i < this.bots.length; i++) {
			var bot = this.bots[i];
			if (!bot.alive || bot.dead || bot.team === fire.team) continue;
			if (Math.abs((bot.y || 0) - fy) > 1.5) continue;
			if (Math.hypot(bot.x - fire.x, bot.z - fire.z) > fire.radius) continue;
			if (ownerBot) this.damageBotByBot(bot, fire.dps * 0.26, ownerBot, false, 'MOLOTOV', 0.9);
			else this.damageBot(bot, fire.dps * 0.26, false, 'MOLOTOV', 0.9);
		}
		if (this.player.alive && this.playerTeam !== fire.team &&
			Math.abs((this.player.feetY || 0) - fy) <= 1.5 &&
			Math.hypot(this.player.x - fire.x, this.player.z - fire.z) <= fire.radius) {
			this.applyPlayerDamage(fire.dps * 0.26, ownerBot, false, 0.9);
		}
	};

	RangeGame.prototype.deployDecoy = function (x, z, team, owner, baseY) {
		var model = C.buildGrenadeProjectile('decoy');
		var fy = baseY != null ? baseY : this.floorYAt(x, z);
		model.group.position.set(x, fy + 0.18, z);
		this.scene.add(model.group);
		this.decoys.push({
			x: x, y: fy, z: z, until: this.now + (C.UTILITIES.decoy.duration || 15) * 1000,
			nextShot: this.now + 600, group: model.group, materials: model.materials,
			team: team, owner: owner
		});
	};

	RangeGame.prototype.removeDecoy = function (dec) {
		var idx = this.decoys.indexOf(dec);
		if (idx >= 0) this.decoys.splice(idx, 1);
		if (dec.group && dec.group.parent) dec.group.parent.remove(dec.group);
		dec.group.traverse(function (o) { if (o.isMesh && o.geometry) { try { o.geometry.dispose(); } catch (e) {} } });
		(dec.materials || []).forEach(function (m) { try { m.dispose(); } catch (e2) {} });
	};

	RangeGame.prototype.clearUtilities = function () {
		while (this.thrown.length) this.removeThrown(this.thrown[0]);
		while (this.smokes.length) this.removeSmoke(this.smokes[0]);
		while (this.fires.length) this.removeFire(this.fires[0]);
		while (this.decoys.length) this.removeDecoy(this.decoys[0]);
		this.playerFlashUntil = 0;
		this._utilSig = null;
		if (this.el.blind) { this.el.blind.style.opacity = '0'; this.el.blind.classList.remove('is-on'); }
	};

	RangeGame.prototype.segmentHitsSphere = function (ax, ay, az, bx, by, bz, cx, cy, cz, r) {
		var dx = bx - ax, dy = by - ay, dz = bz - az;
		var fx = ax - cx, fy = ay - cy, fz = az - cz;
		var a = dx * dx + dy * dy + dz * dz;
		if (a < 1e-6) return (fx * fx + fy * fy + fz * fz) <= r * r;
		var b = 2 * (fx * dx + fy * dy + fz * dz);
		var c = fx * fx + fy * fy + fz * fz - r * r;
		/* Either endpoint inside the cloud means the segment is obscured even
		   if it never crosses the sphere's surface. */
		if (c <= 0) return true;
		var gx = bx - cx, gy = by - cy, gz = bz - cz;
		if (gx * gx + gy * gy + gz * gz <= r * r) return true;
		var disc = b * b - 4 * a * c;
		if (disc < 0) return false;
		var t = (-b - Math.sqrt(disc)) / (2 * a);
		var t2 = (-b + Math.sqrt(disc)) / (2 * a);
		return t2 >= 0 && t <= 1;
	};

	RangeGame.prototype.spawnRobotHead = function (bot) {
		var geo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
		var mat = new THREE.MeshStandardMaterial({
			color: new THREE.Color(bot.robot.torsoColor).multiplyScalar(0.8),
			roughness: 0.55, metalness: 0.4
		});
		var mesh = new THREE.Mesh(geo, mat);
		mesh.position.set(bot.x, (bot.y || 0) + 1.9, bot.z);
		mesh.castShadow = true;
		this.scene.add(mesh);
		this.debris.push({
			mesh: mesh, life: 2.2,
			vx: C.rand(-2.2, 2.2), vy: C.rand(2.2, 4.2), vz: C.rand(-2.2, 2.2),
			spin: C.rand(-8, 8)
		});
	};

	/* ======================================================================
	   HUD
	   ====================================================================== */
	RangeGame.prototype.updateHUD = function () {
		if (this.el.callout) {
			var cx = this.player.x, cy = this.player.feetY || 0, cz = this.player.z;
			if (this.spectatorMode && this.specFollow && this.specFollow.alive) {
				cx = this.specFollow.x; cy = this.specFollow.y || 0; cz = this.specFollow.z;
			} else if (this.spectatorMode && this.specCam) {
				cx = this.specCam.x; cy = this.floorYAt(cx, this.specCam.z); cz = this.specCam.z;
			} else if (this.spectating && this.spectateTarget && this.spectateTarget.alive) {
				cx = this.spectateTarget.x; cy = this.spectateTarget.y || 0; cz = this.spectateTarget.z;
			}
			text(this.el.callout, this.calloutAt(cx, cz, cy));
		}
		if (this.spectatorMode) {
			if (this.el.roundNo) text(this.el.roundNo, this.match ? this.match.round : 1);
			this.updateRoundTimer();
			this.updateBuyHint();
			this.updateSpectatorHUD();
			return;
		}
		if (this.el.hud) this.el.hud.classList.remove('is-spectator');
		this.updateSpectatorHUD();
		if (this.el.useHint) {
			var hint = 'PICK UP / DEFUSE';
			if (this.playerTeam === 'T' && !this.practice) {
				hint = this.playerHasBomb ? 'PLANT C4' : (this.bomb && this.bomb.state === 'dropped' ? 'PICK UP C4' : 'SUPPORT C4');
			}
			text(this.el.useHint, hint);
		}
		if (this.el.roundNo) text(this.el.roundNo, this.practice ? '' : (this.match ? this.match.round : 1));
		if (this.match) {
			text(this.el.health, Math.max(0, Math.round(this.player.health)));
			text(this.el.armor, Math.max(0, Math.round(this.player.armor)));
			text(this.el.money, this.practice ? '∞' : Math.max(0, Math.round(this.match.money)));
			var hp = this.el.health && this.el.health.parentNode;
			if (hp) hp.classList.toggle('is-low', this.player.health <= 25);
			var bar = this.el.healthbar ? this.el.healthbar.querySelector('em') : null;
			if (bar) bar.style.width = clamp(this.player.health, 0, 100) + '%';
		}
		this.updateRoundTimer();
		this.updateBuyHint();
		this.updatePickupPrompt();
		if (this.spectating) this.updateSpectateHUD();
	};

	RangeGame.prototype.updateVitalsHUD = function () {
		if (this.spectating) { this.updateSpectateHUD(); return; }
		text(this.el.health, Math.max(0, Math.round(this.player.health)));
		text(this.el.armor, Math.max(0, Math.round(this.player.armor)));
		if (this.match) text(this.el.money, this.practice ? '∞' : Math.max(0, Math.round(this.match.money)));
		var bar = this.el.healthbar ? this.el.healthbar.querySelector('em') : null;
		if (bar) bar.style.width = clamp(this.player.health, 0, 100) + '%';
		var hp = this.el.health && this.el.health.parentNode;
		if (hp) hp.classList.toggle('is-low', this.player.health <= 25);
	};

	RangeGame.prototype.updateAmmoHUD = function () {
		if (this.spectating) { this.updateSpectateHUD(); return; }
		var def = this.weaponDef(this.currentWeapon);
		var ammo = this.ammo[this.currentWeapon];
		if (this.currentSlot === 'grenade') {
			var util = C.UTILITIES[this.currentWeapon] || { name: 'GRENADE', category: 'UTILITY' };
			text(this.el.weapon, util.name);
			text(this.el.slot, 'UTILITY');
			text(this.el.ammo, this.grenades[this.currentWeapon] || 0);
			text(this.el.reserve, '—');
			if (this.el.ammo && this.el.ammo.parentNode) this.el.ammo.parentNode.classList.remove('is-low');
		} else {
			text(this.el.weapon, def.name);
			text(this.el.slot, def.category || def.slot);
			if (def.slot === 'melee') {
				text(this.el.ammo, '—');
				text(this.el.reserve, '—');
			} else {
				text(this.el.ammo, ammo ? ammo.mag : def.mag);
				text(this.el.reserve, this.practice ? '∞' : (ammo ? ammo.reserve : def.reserve));
			}
			if (this.el.ammo && this.el.ammo.parentNode) {
				this.el.ammo.parentNode.classList.toggle('is-low', !!ammo && def.mag && ammo.mag <= Math.max(1, Math.floor(def.mag * 0.2)));
			}
		}
		var inds = this.el.slotInds || [];
		var slots = inds[1] || [];
		Array.prototype.forEach.call(slots, function (s) {
			var n = Number(s.getAttribute('data-csr-slot-ind'));
			var has = n === 1 ? !!this.loadout.secondary : n === 2 ? !!this.loadout.primary : !!this.loadout.melee;
			var active = (n === 1 && this.currentSlot === 'secondary') || (n === 2 && this.currentSlot === 'primary') || (n === 3 && this.currentSlot === 'melee');
			s.classList.toggle('is-empty', !has);
			s.classList.toggle('is-active', active);
		}.bind(this));
		this.renderUtilityHUD();
	};

	RangeGame.prototype.flashDamage = function () {
		if (!this.el.damage) return;
		this.el.damage.classList.add('is-hit');
		var self = this;
		clearTimeout(this._damageTimer);
		this._damageTimer = setTimeout(function () {
			if (self.el.damage) self.el.damage.classList.remove('is-hit');
		}, 140);
	};

	RangeGame.prototype.showDamageDirection = function (x, z) {
		if (!this.el.dmgdir) return;
		var right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
		var forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
		var dir = new THREE.Vector3(x - this.player.x, 0, z - this.player.z).normalize();
		var angle = Math.atan2(dir.dot(right), dir.dot(forward)) * 180 / Math.PI;
		this.el.dmgdir.style.transform = 'rotate(' + angle.toFixed(1) + 'deg)';
		this.el.dmgdir.classList.remove('is-on');
		void this.el.dmgdir.offsetWidth;
		this.el.dmgdir.classList.add('is-on');
	};

	RangeGame.prototype.showHitmarker = function (headshot, killed) {
		if (!this.el.hitmarker) return;
		this.el.hitmarker.classList.remove('is-on', 'is-head', 'is-kill');
		void this.el.hitmarker.offsetWidth;
		this.el.hitmarker.classList.add('is-on');
		if (headshot) this.el.hitmarker.classList.add('is-head');
		if (headshot && killed) this.el.hitmarker.classList.add('is-kill');
	};

	RangeGame.prototype.showHeadshot = function (killed) {
		if (this.el.headshot) {
			this.el.headshot.classList.remove('is-on', 'is-kill');
			if (this.el.headshotBonus) text(this.el.headshotBonus, killed ? '+$100 KILL BONUS' : '4× DAMAGE');
			if (killed) this.el.headshot.classList.add('is-kill');
			void this.el.headshot.offsetWidth;
			this.el.headshot.classList.add('is-on');
			var self = this;
			clearTimeout(this._headshotTimer);
			this._headshotTimer = setTimeout(function () {
				if (self.el.headshot) self.el.headshot.classList.remove('is-on', 'is-kill');
			}, 820);
		}
		if (this.el.flash) {
			this.el.flash.classList.remove('is-head');
			void this.el.flash.offsetWidth;
			this.el.flash.classList.add('is-head');
			var self2 = this;
			clearTimeout(this._headFlashTimer);
			this._headFlashTimer = setTimeout(function () {
				if (self2.el.flash) self2.el.flash.classList.remove('is-head');
			}, 330);
		}
	};

	RangeGame.prototype.teamOfFighter = function (name) {
		if (name === 'YOU') return this.playerTeam;
		for (var i = 0; i < this.bots.length; i++) {
			if (this.bots[i].name === name) return this.bots[i].team;
		}
		return null;
	};

	RangeGame.prototype.killColorClass = function (team) {
		if (!team) return '';
		var friendly;
		if (this.spectatorMode) friendly = team === 'CT';
		else friendly = team === this.playerTeam;
		return friendly ? 'is-friendly' : 'is-enemy';
	};

	RangeGame.prototype.recordKillContribution = function (victim, key, name, team, amount) {
		if (!victim || !(amount > 0)) return;
		if (!victim.damageContributors) victim.damageContributors = {};
		var rec = victim.damageContributors[key];
		if (!rec) {
			rec = victim.damageContributors[key] = { name: name, team: team, damage: 0 };
		}
		rec.damage += amount;
		rec.name = name;
		rec.team = team;
		rec.last = this.now;
	};

	RangeGame.prototype.clearSharedKills = function () {
		if (this.el.sharedKills) this.el.sharedKills.innerHTML = '';
	};

	RangeGame.prototype.showSharedKill = function (contributors, victimName, victimTeam, weaponName, headshot, finalKillerName) {
		if (!this.el.sharedKills || !contributors || contributors.length < 2) return;
		var list = contributors.slice();
		/* final killer first, then the biggest damage contributors */
		list.sort(function (a, b) {
			if (a.name === finalKillerName) return -1;
			if (b.name === finalKillerName) return 1;
			return (b.damage || 0) - (a.damage || 0);
		});
		var shown = list.slice(0, 3);
		var names = '';
		for (var i = 0; i < shown.length; i++) {
			if (i) names += '<i>+</i>';
			names += '<b class="' + this.killColorClass(shown[i].team) + '">' + escapeHTML(shown[i].name) + '</b>';
		}
		if (list.length > shown.length) names += '<i>+' + (list.length - shown.length) + '</i>';
		names += '<span class="csr-sharedkill__arrow">→</span>' +
			'<b class="' + this.killColorClass(victimTeam) + '">' + escapeHTML(victimName) + '</b>';
		var row = doc.createElement('div');
		row.className = 'csr-sharedkill ' + (this.killColorClass(victimTeam) === 'is-friendly' ? 'is-enemy-kill' : 'is-friendly-kill');
		row.innerHTML = '<span class="csr-sharedkill__tag">SHARED KILL</span>' +
			'<div class="csr-sharedkill__names">' + names + '</div>' +
			'<div class="csr-sharedkill__meta"><span>' + escapeHTML(weaponName || 'RIFLE') + (headshot ? ' · HS' : '') +
			'</span><b>' + list.length + ' ATTACKERS</b></div>';
		this.el.sharedKills.appendChild(row);
		while (this.el.sharedKills.children.length > 3) {
			this.el.sharedKills.removeChild(this.el.sharedKills.firstChild);
		}
		setTimeout(function () {
			row.classList.add('is-out');
			setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 300);
		}, 5600);
	};

	RangeGame.prototype.addKillFeed = function (killer, victim, weaponName, headshot, playerKill) {
		if (!this.el.killfeed) return;
		var row = doc.createElement('div');
		row.className = 'csr-kill' + (playerKill ? ' is-player' : '');
		var kTeam = this.teamOfFighter(killer);
		var vTeam = this.teamOfFighter(victim);
		row.innerHTML = '<b class="csr-kill__name ' + this.killColorClass(kTeam) + '">' + escapeHTML(killer) + '</b>' +
			'<em>[' + escapeHTML(weaponName) + ']</em>' +
			(headshot ? '<span class="csr-kill__hs">HS</span>' : '') +
			'<b class="csr-kill__name ' + this.killColorClass(vTeam) + '">' + escapeHTML(victim) + '</b>';
		this.el.killfeed.appendChild(row);
		if (global.CSRangeI18n) global.CSRangeI18n.apply(row);
		this.killFeed.push(row);
		while (this.killFeed.length > 5) {
			var old = this.killFeed.shift();
			if (old && old.parentNode) old.parentNode.removeChild(old);
		}
		setTimeout(function () {
			row.classList.add('is-out');
			setTimeout(function () { if (row.parentNode) row.parentNode.removeChild(row); }, 320);
		}, 6200);
	};

	RangeGame.prototype.toast = function (message) {
		if (!this.el.toast) return;
		this.el.toast.textContent = this.tr(message);
		this.el.toast.classList.add('is-on');
		var self = this;
		clearTimeout(this._toastTimer);
		this._toastTimer = setTimeout(function () {
			if (self.el.toast) self.el.toast.classList.remove('is-on');
		}, 2400);
	};

	/* ======================================================================
	   buy menu
	   ====================================================================== */
	RangeGame.prototype.openBuy = function () {
		if (this.spectatorMode) { this.toast('Spectators do not use the armory.'); return; }
		if (this.state !== 'playing' || !this.round) return;
		this.closeScoreboard();
		if (!this.practice && this.round.phase !== 'freeze') {
			this.toast('Buy time is over — the armory is locked.');
			return;
		}
		this.state = 'buy';
		this.buyOpen = true;
		if (this.el.buy) this.el.buy.hidden = false;
		this.renderBuy();
		this.ignoreUnlockUntil = this.now + 600;
		this.releaseLock();
		this.updateBuyHint();
	};

	RangeGame.prototype.closeBuy = function () {
		if (!this.buyOpen) return;
		this.buyOpen = false;
		if (this.el.buy) this.el.buy.hidden = true;
		if (this.state === 'buy') this.state = 'playing';
		this.updateBuyHint();
		this.focusField();
		if (!this.isTouch) this.requestLock();
	};

	RangeGame.prototype.itemPrice = function (item) {
		if (!item) return 0;
		if (item.kind === 'grenade' && item.id === 'molotov' && this.playerTeam === 'CT') return 500;
		return item.price || 0;
	};

	RangeGame.prototype.grenadeTotal = function () {
		var n = 0;
		var g = this.grenades || {};
		Object.keys(g).forEach(function (k) { n += g[k] || 0; });
		return n;
	};

	RangeGame.prototype.canBuyItem = function (item) {
		if (!item) return false;
		if (this.practice) return true;
		if (item.kind === 'kit') return this.playerTeam === 'CT';
		if (item.kind === 'armor') return true;
		if (item.kind === 'grenade') {
			var util = C.UTILITIES[item.util || item.id];
			if (!util) return false;
			if (this.grenadeTotal() >= 4) return false;
			return (this.grenades[util.id] || 0) < util.max;
		}
		var def = C.WEAPONS[item.id];
		if (!def) return false;
		if (def.slot === 'equipment') return true;
		return (def.teams || ['CT', 'T']).indexOf(this.playerTeam) !== -1;
	};

	RangeGame.prototype.buyItemStats = function (item, def) {
		if (def) {
			return '<span>DMG <b>' + def.damage + (def.pellets ? '×' + def.pellets : '') + '</b></span>' +
				'<span>RPM <b>' + def.rpm + '</b></span><span>MAG <b>' + def.mag + '</b></span>' +
				'<span>PEN <b>' + Math.round((def.armorPen || 0.5) * 100) + '%</b></span>';
		}
		if (item.kind === 'grenade') {
			var util = C.UTILITIES[item.util || item.id];
			if (!util) return '';
			if (util.id === 'he') return '<span>DMG <b>' + util.damage + '</b></span><span>RAD <b>' + util.radius + 'm</b></span><span>FUSE <b>' + util.fuse + 's</b></span>';
			if (util.id === 'flash') return '<span>BLIND <b>' + util.blind + 's</b></span><span>RAD <b>' + util.radius + 'm</b></span><span>CARRY <b>2</b></span>';
			if (util.id === 'smoke') return '<span>DURATION <b>' + util.duration + 's</b></span><span>RAD <b>' + util.radius + 'm</b></span>';
			if (util.id === 'molotov') return '<span>DPS <b>' + util.dps + '</b></span><span>DURATION <b>' + util.duration + 's</b></span><span>RAD <b>' + util.radius + 'm</b></span>';
			return '<span>LURE <b>' + util.duration + 's</b></span><span>DMG <b>' + util.damage + '</b></span>';
		}
		if (item.kind === 'kit') return '<span>DEFUSE <b>5.0s</b></span><span>KIT <b>FAST</b></span>';
		return '<span>ARMOR <b>+100</b></span><span>HEAD <b>PROTECTED</b></span>';
	};

	RangeGame.prototype.renderBuy = function () {
		if (!this.el.buyGrid) return;
		var free = this.practice;
		var money = this.match ? this.match.money : 0;
		text(this.el.buyMoney, free ? 'FREE' : fmtMoney(money));
		var groups = {};
		var order = [];
		for (var i = 0; i < C.BUY_ITEMS.length; i++) {
			var item = C.BUY_ITEMS[i];
			if (!this.canBuyItem(item)) continue;
			var section = item.section || item.category || 'GEAR';
			if (!groups[section]) { groups[section] = []; order.push(section); }
			groups[section].push(item);
		}
		var preferred = C.BUY_SECTION_ORDER || [];
		order.sort(function (a, b) {
			var ai = preferred.indexOf(a), bi = preferred.indexOf(b);
			if (ai < 0) ai = 99;
			if (bi < 0) bi = 99;
			return ai - bi;
		});
		var html = '';
		var keepScroll = this.el.buyGrid.scrollTop;
		for (var s = 0; s < order.length; s++) {
			var sectionName = order[s];
			var list = groups[sectionName];
			if (!list || !list.length) continue;
			html += '<section class="csr-buysection"><h3 class="csr-buysection__head">' + escapeHTML(sectionName) + '</h3><div class="csr-buysection__grid">';
			for (var k = 0; k < list.length; k++) {
				var it = list[k];
				var def = it.kind === 'weapon' ? C.WEAPONS[it.id] : null;
				var util = it.kind === 'grenade' ? C.UTILITIES[it.util || it.id] : null;
				var name = def ? def.name : (util ? util.name : it.name);
				var cat = def ? def.category : (util ? util.category : it.category);
				var price = this.itemPrice(it);
				var owned = false;
				if (!free) {
					if (it.kind === 'armor') owned = this.player.armor >= 100;
					else if (it.kind === 'kit') owned = !!this.defuseKit;
					else if (it.kind === 'grenade' && util) owned = (this.grenades[util.id] || 0) >= util.max;
					else if (def) {
						if (def.slot === 'primary') owned = this.loadout.primary === it.id;
						else if (def.slot === 'secondary') owned = this.loadout.secondary === it.id;
						else if (def.slot === 'equipment') owned = this.loadout.equipment === it.id;
					}
				}
				var can = free || (money >= price && !owned);
				var icon = C.weaponIcon(def ? def.icon : (it.kind === 'grenade' ? 'grenade' : it.kind === 'kit' ? 'gear' : 'armor'));
				var count = util ? (this.grenades[util.id] || 0) : 0;
				var countTag = util && count > 0 ? ' ×' + count : '';
				html += '<button type="button" class="csr-buyitem' + (owned ? ' is-owned' : '') + (!can && !owned ? ' is-locked' : '') + '" data-buy-id="' + it.id + '">' +
					'<div class="csr-buyitem__top"><div><span class="csr-buyitem__key">' + (it.key ? it.key : '·') + '</span>' +
					'<p class="csr-buyitem__name">' + escapeHTML(name) + countTag + '</p>' +
					'<p class="csr-buyitem__cat">' + escapeHTML(cat) + '</p></div>' +
					(owned ? '<span class="csr-buyitem__owned">OWNED</span>' : '<span class="csr-buyitem__price' + (!free && money < price ? ' is-short' : '') + '">' + (free ? 'FREE' : fmtMoney(price)) + '</span>') +
					'</div>' +
					'<div class="csr-buyitem__stat">' + this.buyItemStats(it, def) + '</div>' +
					'<span class="csr-buyitem__buy">' + (owned ? 'EQUIPPED' : money >= price ? (it.key ? 'BUY  [ ' + it.key + ' ]' : 'BUY') : 'NOT ENOUGH CASH') + '</span>' +
					'<div class="csr-buyitem__icon' + (def && (def.icon === 'pistol' || def.icon === 'knife') ? ' is-pistol' : '') + '">' + icon + '</div>' +
					'</button>';
			}
			html += '</div></section>';
		}
		this.el.buyGrid.innerHTML = html;
		this.el.buyGrid.scrollTop = keepScroll;
		if (global.CSRangeI18n) global.CSRangeI18n.apply(this.el.buyGrid);
	};

	RangeGame.prototype.buyItem = function (id) {
		if (!this.buyOpen || !this.match) return;
		var item = null;
		for (var i = 0; i < C.BUY_ITEMS.length; i++) if (C.BUY_ITEMS[i].id === id) item = C.BUY_ITEMS[i];
		if (!item || !this.canBuyItem(item)) return;
		var free = this.practice;
		var price = this.itemPrice(item);
		if (!free && this.match.money < price) { this.toast('Not enough cash.'); return; }
		if (item.kind === 'kit') {
			if (this.playerTeam !== 'CT') { this.toast('Terrorists cannot buy a defuse kit.'); return; }
			if (this.defuseKit && !free) { this.toast('Defuse kit already equipped.'); return; }
			this.defuseKit = true;
			if (!free) this.match.money -= price;
			this.sound.buy();
			this.toast('Defuse kit acquired.');
			this.updateBombHUD();
		} else if (item.kind === 'armor') {
			if (this.player.armor >= 100 && !free) { this.toast('Armour is already full.'); return; }
			this.player.armor = 100;
			if (!free) this.match.money -= price;
			this.sound.buy();
			this.toast(free ? 'Armour refilled.' : 'Kevlar + helmet equipped.');
		} else if (item.kind === 'grenade') {
			var util = C.UTILITIES[item.util || item.id];
			if (!util) return;
			var count = this.grenades[util.id] || 0;
			if (count >= util.max) { this.toast('Carry limit reached for ' + util.name + '.'); return; }
			if (this.grenadeTotal() >= 4) { this.toast('Four utility slots are already full.'); return; }
			if (!free) this.match.money -= price;
			this.grenades[util.id] = count + 1;
			this.sound.buy();
			this.toast(util.name + ' acquired.');
			this.renderUtilityHUD();
			this.updateAmmoHUD();
		} else {
			var def = C.WEAPONS[item.id];
			if (!def) return;
			if (!free && def.slot === 'primary' && this.loadout.primary === item.id) { this.toast('Already equipped.'); return; }
			if (!free && def.slot === 'secondary' && this.loadout.secondary === item.id) { this.toast('Already equipped.'); return; }
			if (!free && def.slot === 'equipment' && this.loadout.equipment === item.id) { this.toast('Already equipped.'); return; }
			if (!free) this.match.money -= price;
			if (def.slot === 'primary') this.loadout.primary = item.id;
			else if (def.slot === 'secondary') this.loadout.secondary = item.id;
			else if (def.slot === 'equipment') this.loadout.equipment = item.id;
			this.ammo[item.id] = { mag: def.mag, reserve: free ? 999 : (def.reserve || 0) };
			this.sound.buy();
			this.equipWeapon(item.id, true);
			this.toast(free ? def.name + ' loaded.' : def.name + ' acquired.');
		}
		this.updateVitalsHUD();
		this.updateAmmoHUD();
		this.renderBuy();
	};

	/* ======================================================================
	   scoreboard / controls
	   ====================================================================== */
	RangeGame.prototype.openScoreboard = function () {
		if (!this.el.scoreboard) return;
		if (this.practice) { this.toast('Practice session — no scoreboard.'); return; }
		this.scoreboardOpen = true;
		this.el.scoreboard.hidden = false;
		this.renderScoreboard();
	};
	RangeGame.prototype.closeScoreboard = function () {
		this.scoreboardOpen = false;
		if (this.el.scoreboard) this.el.scoreboard.hidden = true;
	};
	RangeGame.prototype.renderScoreboard = function () {
		if (!this.el.boardCtRows) return;
		var rounds = this.match ? this.match.round : 1;
		text(this.el.boardRound, rounds);
		if (this.match) {
			text(this.el.boardCt, this.match.ct);
			text(this.el.boardT, this.match.t);
		}
		var playerRow = this.spectatorMode ? '' : ('<div class="csr-board__row is-player' + (this.player.alive ? '' : ' is-dead') + '">' +
			'<span>YOU <small class="csr-board__role">' + this.playerTeam + '</small></span>' +
			'<span class="csr-board__money">' + fmtMoney(this.match ? this.match.money : 0) + '</span>' +
			'<span>' + this.match.kills + '</span><span>' + this.match.deaths + '</span><span>' + this.match.hs + '</span><span>LOCAL</span></div>');
		var ctBots = '';
		var tBots = '';
		for (var i = 0; i < this.bots.length; i++) {
			var b = this.bots[i];
			var tel = this.botTelemetryFor(b);
			var tierShort = getTierMeta(tel.tierId).short || tel.tierLabel;
			var row = '<div class="csr-board__row' + (b.alive ? '' : ' is-dead') + '">' +
				'<span><span class="csr-tier-badge" data-tier="' + escapeHTML(tel.tierId) + '">' + escapeHTML(tierShort) + '</span> ' +
				escapeHTML(b.name) + ' <small class="csr-board__role">' + escapeHTML(tel.role) + '</small></span>' +
				'<span class="csr-board__money">' + fmtMoney(tel.money) + '</span>' +
				'<span>' + b.kills + '</span><span>' + b.deaths + '</span><span>' + (b.hs || 0) + '</span><span>' + b.ping + '</span></div>';
			if (b.team === 'CT') ctBots += row; else tBots += row;
		}
		this.el.boardCtRows.innerHTML = (this.playerTeam === 'CT' ? playerRow : '') + ctBots;
		if (global.CSRangeI18n) global.CSRangeI18n.apply(this.el.boardCtRows);
		this.el.boardTRows.innerHTML = (this.playerTeam === 'T' ? playerRow : '') + tBots;
		if (global.CSRangeI18n) global.CSRangeI18n.apply(this.el.boardTRows);
	};

	RangeGame.prototype.openControls = function (from) {
		this.closeScoreboard();
		this.controlsFrom = from || 'menu';
		if (this.state === 'playing') this.pause();
		if (this.el.controls) this.el.controls.hidden = false;
		if (this.el.pause) this.el.pause.hidden = true;
		this.ignoreUnlockUntil = this.now + 500;
		if (this.locked) this.releaseLock();
	};
	RangeGame.prototype.closeControls = function () {
		if (this.el.controls) this.el.controls.hidden = true;
		if (this.controlsFrom === 'pause' && this.state === 'paused' && this.el.pause) this.el.pause.hidden = false;
		else if (this.controlsFrom === 'menu' && this.state !== 'menu' && this.el.pause) this.el.pause.hidden = false;
	};

	/* ======================================================================
	   pointer lock / pause
	   ====================================================================== */
	RangeGame.prototype.requestLock = function () {
		if (this.isTouch) return;
		if (!this.supportsLock) { this.enableFallbackLook(); return; }
		var self = this;
		try {
			var p = this.el.canvas.requestPointerLock();
			if (p && p.catch) p.catch(function () { self.enableFallbackLook(); });
		} catch (e) {
			this.enableFallbackLook();
		}
	};
	RangeGame.prototype.enableFallbackLook = function () {
		if (this.fallbackLook) return;
		this.fallbackLook = true;
		this.toast(this.spectatorMode
			? 'Mouse lock unavailable — free look is active. Drag to look; E or click a robot to watch.'
			: 'Mouse lock unavailable — free look is active. Click to fire.');
	};
	RangeGame.prototype.releaseLock = function (quiet) {
		if (doc.pointerLockElement) {
			this.ignoreUnlockUntil = this.now + (quiet ? 2000 : 600);
			try { doc.exitPointerLock(); } catch (e) { /* ignore */ }
		}
	};
	RangeGame.prototype.onPointerLockChange = function () {
		var locked = doc.pointerLockElement === this.el.canvas;
		this.locked = locked;
		if (locked) this.fallbackLook = false;
		if (!locked && this.state === 'playing' && this.now > this.ignoreUnlockUntil && !this.fallbackLook) {
			this.pause();
		}
	};
	RangeGame.prototype.pause = function () {
		if (this.state !== 'playing') return;
		this.closeScoreboard();
		this.state = 'paused';
		this.input.fire = false;
		this.semiQueued = false;
		if (this.el.pause) this.el.pause.hidden = false;
		if (this.el.pauseRound) text(this.el.pauseRound, this.match.round);
		if (this.el.pauseKills) text(this.el.pauseKills, this.match.kills);
		if (this.el.pauseScore) text(this.el.pauseScore, this.match.ct + ' — ' + this.match.t);
		this.updatePauseMute();
		this.ignoreUnlockUntil = this.now + 500;
		if (this.locked) this.releaseLock();
	};
	RangeGame.prototype.resume = function () {
		if (this.state !== 'paused') return;
		this.state = 'playing';
		if (this.el.pause) this.el.pause.hidden = true;
		this.focusField();
		if (!this.isTouch) this.requestLock();
	};
	RangeGame.prototype.toggleMute = function () {
		this.sound.ensure();
		this.settings.muted = this.sound.toggleMute();
		this.saveSettings();
		this.updatePauseMute();
		this.toast(this.settings.muted ? 'Audio muted.' : 'Audio on.');
	};
	RangeGame.prototype.updatePauseMute = function () {
		if (this.el.pauseMute) text(this.el.pauseMute, 'SOUND: ' + (this.settings.muted ? 'OFF' : 'ON'));
	};

	/* ======================================================================
	   input
	   ====================================================================== */
	RangeGame.prototype.tr = function (source, params) {
		return global.CSRangeI18n ? global.CSRangeI18n.t(source, params) : String(source);
	};

	RangeGame.prototype.applyLanguage = function () {
		if (!this.el) return;
		if (global.CSRangeI18n) global.CSRangeI18n.apply(this.host);
		if (this.el.language && global.CSRangeI18n) this.el.language.value = global.CSRangeI18n.getLocale();
		this.syncSettingsUI();
		this._buyHintMode = null;
		this._pickupKey = -1;
		this.updateHUD();
		this.updateAmmoHUD();
		this.updateVitalsHUD();
		this.updateHostiles();
		this.updatePracticeHUD();
		this.updatePauseMute();
		this.updateBuyHint();
		if (this.buyOpen) this.renderBuy();
		if (this.scoreboardOpen) this.renderScoreboard();
		if (this.deathInfo && this.el.deathType) {
			text(this.el.deathType, this.deathInfo.headshot ? 'HEADSHOT · ELIMINATED BY' : 'ELIMINATED BY');
		}
	};

	RangeGame.prototype.onKeyDown = function (ev) {
		var k = ev.key;
		var code = k.toLowerCase();
		var combo = !!(ev.ctrlKey || ev.metaKey);

		/* While the range owns the screen, stop browser shortcuts from escaping
		   the page. Gameplay keys still fall through: holding CTRL to crouch and
		   pressing S must crouch-walk backwards, not open the Save dialog. */
		if (combo) {
			var gameKeyForCombo = ['w', 'a', 's', 'd', 'shift', 'control', ' ', 'r', 'b', 'tab', 'escape', 'enter', '1', '2', '3', '4', '5', 'g', 'e', 'f', 'm', 'h', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
			var isGameKey = gameKeyForCombo.indexOf(k === ' ' ? ' ' : code) !== -1;
			ev.preventDefault();
			ev.stopPropagation();
			if (this.state === 'menu' || this.state === 'boot' || this.state === 'error' || !isGameKey) return;
			/* Ctrl+W / Ctrl+T / Ctrl+N are browser-reserved and cannot be reliably
			   cancelled; the request explicitly leaves Ctrl+W alone. */
		}

		/* F5/F3/F1/F6/F7 reload, find, help and address-bar shortcuts can be
		   cancelled in Chromium while the game is mounted. F11/F12 are left to
		   the browser because they are often intentional. */
		if (!combo && (k === 'F5' || k === 'F3' || k === 'F1' || k === 'F6' || k === 'F7')) {
			ev.preventDefault();
			ev.stopPropagation();
			return;
		}
		if (!combo && ev.altKey && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown')) {
			ev.preventDefault();
			ev.stopPropagation();
			return;
		}

		if (this.el.team && !this.el.team.hidden) {
			if (k === 'Escape') { this.closeTeamSelect(); return; }
			if (k === '1') { this.chooseTeam('CT'); return; }
			if (k === '2') { this.chooseTeam('T'); return; }
			if (k === '3') { this.chooseSpectate(); return; }
			return;
		}
		/* controls is a modal layer above menu/pause: close it with Esc / H / Enter */
		if (this.el.controls && !this.el.controls.hidden) {
			if (k === 'Escape' || code === 'h' || k === 'Enter') {
				ev.preventDefault();
				ev.stopPropagation();
				this.closeControls();
			}
			return;
		}
		if (this.state === 'menu' || this.state === 'boot' || this.state === 'error') return;
		var gameKeys = ['w', 'a', 's', 'd', 'shift', 'control', ' ', 'r', 'b', 'tab', 'escape', '1', '2', '3', '4', '5', 'g', 'e', 'f', 'm', 'h', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
		if (this.state !== 'playing' && this.state !== 'paused' && this.state !== 'roundover' && this.state !== 'buy' && this.state !== 'matchover') return;
		if (gameKeys.indexOf(k === ' ' ? ' ' : code) !== -1) {
			if (ev.target && ev.target.tagName === 'INPUT') return;
			ev.preventDefault();
			ev.stopPropagation();
		}

		if (this.state === 'buy') {
			if (code === 'b' || k === 'Escape') { this.closeBuy(); return; }
			var n = Number(k);
			if (n >= 1 && n <= 9) {
				var item = null;
				for (var bi = 0; bi < C.BUY_ITEMS.length; bi++) {
					if (C.BUY_ITEMS[bi].key === n && this.canBuyItem(C.BUY_ITEMS[bi])) item = C.BUY_ITEMS[bi];
				}
				if (item) this.buyItem(item.id);
				return;
			}
			return;
		}
		if (this.state === 'paused') {
			if (k === 'Escape' || k === 'Enter') this.resume();
			else if (code === 'h') this.openControls('pause');
			else if (code === 'm') this.toggleMute();
			return;
		}
		if (this.state === 'matchover') {
			if (k === 'Enter') this.playAgain();
			return;
		}
		if (this.spectatorMode && (this.state === 'playing' || this.state === 'roundover')) {
			this.handleSpectatorKey(ev, code);
			return;
		}
		if (this.state === 'roundover') {
			if (k === ' ' || k === 'Enter') this.nextRound(true);
			return;
		}
		if (this.state !== 'playing') return;

		switch (code) {
			case 'w': this.keys.w = true; break;
			case 'a': this.keys.a = true; break;
			case 's': this.keys.s = true; break;
			case 'd': this.keys.d = true; break;
			case 'shift': this.keys.shift = true; break;
			case 'control': this.keys.ctrl = true; break;
			case ' ':
				this.keys.space = true;
				if (!ev.repeat) this.input.jumpQueued = true;
				break;
			case 'r':
				if (!ev.repeat) this.startReload();
				break;
			case 'e':
				this.input.defuse = true;
				if (!ev.repeat) {
					var c4 = this.bomb;
					var nearC4 = c4 && c4.state === 'planted' && this.player.alive &&
						Math.hypot(this.player.x - c4.x, this.player.z - c4.z) < 2.2;
					if (!nearC4) this.pickupNearest();
				}
				break;
			case 'b':
				if (!ev.repeat) { if (this.buyOpen) this.closeBuy(); else this.openBuy(); }
				break;
			case 'tab':
				if (!ev.repeat) this.openScoreboard();
				break;
			case 'escape':
				this.pause();
				break;
			case '1': this.equipWeapon(this.loadout.secondary); break;
			case '2': this.equipWeapon(this.loadout.primary || this.loadout.secondary); break;
			case '3': this.equipWeapon(this.loadout.melee); break;
			case '4':
				if (!ev.repeat) this.cycleGrenade();
				break;
			case '5':
				if (!ev.repeat && this.loadout.equipment) this.equipWeapon(this.loadout.equipment);
				break;
			case 'g':
				if (!ev.repeat) this.throwGrenade();
				break;
			case 'm':
				if (!ev.repeat) this.toggleMute();
				break;
			case 'h':
				if (!ev.repeat) this.openControls('pause');
				break;
			case 'arrowup': this.cycleWeapon(-1); break;
			case 'arrowdown': this.cycleWeapon(1); break;
		}
		if (this.keys.w || this.keys.a || this.keys.s || this.keys.d) this.sound.ensure();
	};

	RangeGame.prototype.onKeyUp = function (ev) {
		var code = ev.key.toLowerCase();
		if (code === 'e') this.input.defuse = false;
		if (code === 'w') this.keys.w = false;
		else if (code === 'a') this.keys.a = false;
		else if (code === 's') this.keys.s = false;
		else if (code === 'd') this.keys.d = false;
		else if (code === 'shift') this.keys.shift = false;
		else if (code === 'control') this.keys.ctrl = false;
		else if (code === ' ') this.keys.space = false;
		else if (code === 'tab') { this.closeScoreboard(); }
	};

	RangeGame.prototype.onMouseMove = function (ev) {
		if (this.spectatorMode) {
			if (this.state !== 'playing' && this.state !== 'roundover') return;
			if (!this.locked && !(this.fallbackLook && !this.isTouch)) return;
			var sc = this.initSpectatorCamera();
			var cs = 0.0021 * Number(this.settings.sens || 1);
			var cmx = ev.movementX || 0, cmy = ev.movementY || 0;
			sc.yaw -= cmx * cs;
			sc.pitch = clamp(sc.pitch - cmy * cs, -1.45, 1.45);
			this.player.yaw = sc.yaw;
			this.player.pitch = sc.pitch;
			return;
		}
		if ((!this.locked && !(this.fallbackLook && !this.isTouch)) || this.state !== 'playing' || !this.player.alive) return;
		var scale = 0.0021 * Number(this.settings.sens || 1);
		if (this.scoped) scale *= 0.33;
		var mx = ev.movementX || 0, my = ev.movementY || 0;
		this.player.yaw -= mx * scale;
		this.player.pitch -= my * scale;
		this.player.pitch = clamp(this.player.pitch, -1.48, 1.48);
		this.swayX = clamp(this.swayX + mx * 0.00004, -0.02, 0.02);
		this.swayY = clamp(this.swayY + my * 0.00003, -0.02, 0.02);
	};

	RangeGame.prototype.onCanvasMouseDown = function (ev) {
		if (this.spectatorMode) {
			if (this.state !== 'playing' && this.state !== 'roundover') return;
			if (!this.isTouch && !this.locked && !this.fallbackLook) { this.requestLock(); return; }
			if (ev.button === 2) {
				ev.preventDefault();
				this.exitSpecFollow();
				return;
			}
			if (ev.button === 0) this.specSelectBot();
			return;
		}
		if (this.player && !this.player.alive) {
			if (this.state === 'playing' || this.state === 'roundover') {
				if (ev.button === 0) {
					if (this.spectating) this.cycleSpectateTarget(1);
					else this.beginSpectate();
				}
			}
			return;
		}
		if (this.state !== 'playing') return;
		if (!this.isTouch && !this.locked && !this.fallbackLook) {
			this.requestLock();
			return;
		}
		if (ev.button === 2) {
			ev.preventDefault();
			this.toggleScope();
			return;
		}
		if (ev.button !== 0) return;
		this.sound.ensure();
		this.input.fire = true;
		var def = this.weaponDef(this.currentWeapon);
		if (!def.auto || this.currentSlot === 'melee') this.semiQueued = true;
	};

	RangeGame.prototype.onMouseUp = function (ev) {
		if (ev.button === 0) this.input.fire = false;
	};

	RangeGame.prototype.onWheel = function (ev) {
		if (this.spectatorMode) {
			if (this.state !== 'playing' && this.state !== 'roundover') return;
			ev.preventDefault();
			if (this.specFollow) this.specNextBot();
			return;
		}
		if (this.state !== 'playing') return;
		ev.preventDefault();
		this.cycleWeapon(ev.deltaY > 0 ? 1 : -1);
	};

	RangeGame.prototype.setupTouch = function () {
		var self = this;
		if (this.el.touch) this.el.touch.hidden = false;
		this.on(this.el.canvas, 'pointerdown', function (ev) {
			if (!self.isTouch || self.spectatorMode) return;
			if (self.player.alive) return;
			if (self.state !== 'playing' && self.state !== 'roundover') return;
			if (self.spectating) self.cycleSpectateTarget(1);
			else self.beginSpectate();
		});
		if (this.el.stick) {
			var active = false;
			var cx = 0, cy = 0;
			var move = function (ev) {
				ev.preventDefault();
				var rect = self.el.stick.getBoundingClientRect();
				var dx = (ev.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
				var dy = (ev.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
				var len = Math.hypot(dx, dy);
				if (len > 1) { dx /= len; dy /= len; }
				self.input.touchMoveX = dx;
				self.input.touchMoveY = -dy;
				var knob = self.el.stick.querySelector('i');
				if (knob) knob.style.transform = 'translate(' + (dx * 28) + 'px,' + (dy * 28) + 'px)';
			};
			this.on(self.el.stick, 'pointerdown', function (ev) {
				active = true;
				self.el.stick.setPointerCapture(ev.pointerId);
				move(ev);
			});
			this.on(self.el.stick, 'pointermove', function (ev) { if (active) move(ev); });
			var end = function () {
				active = false;
				self.input.touchMoveX = 0;
				self.input.touchMoveY = 0;
				var knob = self.el.stick.querySelector('i');
				if (knob) knob.style.transform = '';
			};
			this.on(self.el.stick, 'pointerup', end);
			this.on(self.el.stick, 'pointercancel', end);
		}
		if (this.el.touchFire) {
			this.on(this.el.touchFire, 'pointerdown', function (ev) {
				ev.preventDefault();
				self.sound.ensure();
				if (self.spectatorMode) {
					if (self.specFollow) self.specNextBot(); else self.specSelectBot();
					return;
				}
				self.input.fire = true;
				var def = self.weaponDef(self.currentWeapon);
				if (!def.auto) self.semiQueued = true;
			});
			var stop = function () { self.input.fire = false; };
			this.on(this.el.touchFire, 'pointerup', stop);
			this.on(this.el.touchFire, 'pointercancel', stop);
			this.on(this.el.touchFire, 'pointerleave', stop);
		}
		if (this.el.touchReload) this.on(this.el.touchReload, 'click', function () { self.startReload(); });
		if (this.el.touchJump) this.on(this.el.touchJump, 'click', function () { self.input.jumpQueued = true; });
		if (this.el.touchCrouch) this.on(this.el.touchCrouch, 'click', function () {
			self.input.touchCrouch = !self.input.touchCrouch;
			self.el.touchCrouch.classList.toggle('is-active', self.input.touchCrouch);
		});
		if (this.el.touchScope) this.on(this.el.touchScope, 'click', function () { self.toggleScope(); });
		if (this.el.touchGrenade) this.on(this.el.touchGrenade, 'click', function () {
			if (self.currentSlot === 'grenade') self.throwGrenade();
			else self.cycleGrenade();
		});
		if (this.el.touchUse) {
			this.on(this.el.touchUse, 'pointerdown', function (ev) {
				ev.preventDefault();
				self.sound.ensure();
				if (self.spectatorMode) {
					if (self.specFollow) self.exitSpecFollow(); else self.specSelectBot();
					return;
				}
				var c4 = self.bomb;
				var nearC4 = c4 && c4.state === 'planted' && self.player.alive &&
					Math.hypot(self.player.x - c4.x, self.player.z - c4.z) < 2.2;
				if (!nearC4) self.pickupNearest();
				self.input.defuse = true;
			});
			var useEnd = function () { self.input.defuse = false; };
			this.on(this.el.touchUse, 'pointerup', useEnd);
			this.on(this.el.touchUse, 'pointercancel', useEnd);
			this.on(this.el.touchUse, 'pointerleave', useEnd);
		}
		if (this.el.touchBuy) this.on(this.el.touchBuy, 'click', function () {
			if (self.buyOpen) self.closeBuy(); else self.openBuy();
		});
		if (this.el.touchPause) this.on(this.el.touchPause, 'click', function () { self.pause(); });
		if (this.el.touchScore) this.on(this.el.touchScore, 'click', function () {
			if (self.scoreboardOpen) self.closeScoreboard(); else self.openScoreboard();
		});

		/* touch look on the field */
		var lookId = null, lastX = 0, lastY = 0;
		this.on(this.el.canvas, 'pointerdown', function (ev) {
			if (ev.pointerType === 'mouse') return;
			if (self.state !== 'playing') return;
			lookId = ev.pointerId;
			lastX = ev.clientX; lastY = ev.clientY;
		});
		this.on(this.el.canvas, 'pointermove', function (ev) {
			if (ev.pointerType === 'mouse' || ev.pointerId !== lookId) return;
			var scale = 0.003 * Number(self.settings.sens || 1);
			self.player.yaw -= (ev.clientX - lastX) * scale;
			self.player.pitch -= (ev.clientY - lastY) * scale;
			self.player.pitch = clamp(self.player.pitch, -1.48, 1.48);
			if (self.spectatorMode) {
				var specCam = self.initSpectatorCamera();
				specCam.yaw = self.player.yaw;
				specCam.pitch = self.player.pitch;
			}
			lastX = ev.clientX; lastY = ev.clientY;
		});
		var endLook = function (ev) { if (ev.pointerId === lookId) lookId = null; };
		this.on(this.el.canvas, 'pointerup', endLook);
		this.on(this.el.canvas, 'pointercancel', endLook);
	};

	/* ======================================================================
	   render
	   ====================================================================== */
	RangeGame.prototype.render = function () {
		if (!this.renderer) return;
		var overlayState = this.state === 'paused' || this.state === 'buy' ||
			(this.state === 'roundover' && !this.spectatorMode) || this.state === 'matchover';
		/* Freeze the 3D view under a modal overlay: the backdrop blur is static,
		   so repainting the WebGL scene behind it every frame is wasted work. */
		if (overlayState && this._overlayDrawn) return;
		if (this.state === 'menu' || this.state === 'boot' || this.state === 'error') {
			this._overlayDrawn = false;
			this.renderer.clear();
			this.renderer.render(this.scene, this.menuCamera);
			return;
		}
		this.updateCamera();
		this.renderer.clear();
		this.renderer.render(this.scene, this.camera);
		if (!this.scoped && this.currentWeapon && this.player.alive) {
			this.renderer.clearDepth();
			this.renderer.render(this.viewScene, this.viewCamera);
		}
		this._overlayDrawn = overlayState;
	};

	/* ======================================================================
	   teardown + public API
	   ====================================================================== */
	RangeGame.prototype.destroy = function () {
		if (this.raf) global.cancelAnimationFrame(this.raf);
		this.offAll();
		this.releaseLock(true);
		this.state = 'destroyed';
		doc.documentElement.classList.remove('csr-lock');
		if (this.sound) this.sound.dispose();
		if (this.renderer) {
			try { this.renderer.dispose(); } catch (e) {}
			try { this.renderer.forceContextLoss(); } catch (e2) {}
		}
		this.clearUtilities();
		this.clearDrops();
		this.clearTargets();
		this.clearChickens();
		this.bots = [];
		this.botHitMeshes = [];
	};

	RangeGame.prototype.debugBotStates = function () {
		return this.bots.map(function (b) {
			var tel = this.botTelemetryFor(b);
			return {
				id: b.id, name: b.name, team: b.team, tier: tel.tierId, role: tel.role,
				action: tel.action, callout: this.calloutAt(b.x, b.z, b.y),
				weapon: b.weaponId, ammo: b.ammo, reserve: b.reserve, reloading: !!b.reloading,
				hp: Math.round(b.hp), armor: Math.round(b.armor || 0), kit: !!b.kit,
				money: b.botMoney, grenades: b.grenades, alive: b.alive,
				crouch: !!b.crouch, walk: !!b.walk, scoped: !!b.scoped, onGround: b.onGround !== false,
				speed: +(b.moveSpeed || 0).toFixed(2),
				x: +b.x.toFixed(2), y: +(b.y || 0).toFixed(2), z: +b.z.toFixed(2),
				yaw: +(b.aimYaw != null ? b.aimYaw : b.yaw).toFixed(2), pitch: +(b.aimPitch || 0).toFixed(2),
				kills: b.kills, deaths: b.deaths, hs: b.hs
			};
		}, this);
	};

	RangeGame.prototype.debugMapInfo = function () {
		var w = this.world || {};
		return {
			id: (global.CSRangeMapDust2 && global.CSRangeMapDust2.MAP_NAME) || 'de_dust2',
			bounds: w.bounds || 44,
			colliders: (w.colliders || []).length,
			meshes: (w.meshes || []).length,
			callouts: (w.callouts || []).map(function (c) { return c.name; }),
			sites: (w.sites || []).map(function (s) { return { id: s.id, x: s.x, y: s.y || 0, z: s.z, r: s.r, plantSpots: (s.plantSpots || []).length }; }),
			spawns: w.spawns,
			navNodes: w.navGraph && w.navGraph.nodes ? w.navGraph.nodes.length : 0,
			navEdges: w.navGraph && w.navGraph.edges ? w.navGraph.edges.length : 0
		};
	};

	RangeGame.prototype.debugSetTiers = function (allyTier, enemyTier) {
		if (allyTier) this.settings.difficultyAlly = normalizeTier(allyTier);
		if (enemyTier) this.settings.difficultyEnemy = normalizeTier(enemyTier);
		this.syncSettingsUI();
		this.saveSettings();
		return { ally: this.settings.difficultyAlly, enemy: this.settings.difficultyEnemy };
	};

	RangeGame.prototype.debugState = function () {
		var aiSnap = (this.botAI && typeof this.botAI.getDebugSnapshot === 'function') ? this.botAI.getDebugSnapshot() : null;
		return {
			state: this.state,
			round: this.match ? this.match.round : 0,
			score: this.match ? [this.match.ct, this.match.t] : [0, 0],
			phase: this.round ? this.round.phase : null,
			tiers: { ally: this.settings.difficultyAlly, enemy: this.settings.difficultyEnemy },
			health: Math.round(this.player.health),
			armor: this.player.armor,
			alive: this.player.alive,
			botsAlive: this.bots.filter(function (b) { return b.alive; }).length,
			ctAlive: this.aliveTeamCount('CT'),
			tAlive: this.aliveTeamCount('T'),
			bots: this.debugBotStates(),
			ai: aiSnap,
			bomb: this.bomb ? { state: this.bomb.state, site: this.bomb.site, fuse: +this.bomb.fuse.toFixed(1), x: +this.bomb.x.toFixed(2), y: +(this.bomb.y || 0).toFixed(2), z: +this.bomb.z.toFixed(2), carrier: this.bomb.carrier ? this.bomb.carrier.name : null, defuser: this.bomb.defuser ? this.bomb.defuser.name : null, defuse: +this.bomb.defuseProgress.toFixed(2), playerDefuse: +this.bomb.playerDefuseProgress.toFixed(2) } : null,
			defuseKit: !!this.defuseKit,
			playerTeam: this.playerTeam,
			playerHasBomb: !!this.playerHasBomb,
			playerPlanting: !!this.playerPlanting,
			spectating: !!this.spectating,
			spectateTarget: this.spectateTarget ? this.spectateTarget.name : null,
			weapon: this.currentWeapon,
			ammo: this.ammo[this.currentWeapon],
			money: this.match ? this.match.money : 0,
			botEconomy: this.botEconomy, grenades: this.grenades, grenadeTotal: this.grenadeTotal ? this.grenadeTotal() : 0,
			thrown: this.thrown ? this.thrown.length : 0, smokes: this.smokes ? this.smokes.length : 0, fires: this.fires ? this.fires.length : 0, decoys: this.decoys ? this.decoys.length : 0,
			loadoutEquipment: this.loadout ? this.loadout.equipment : null,
			drops: this.drops.map(function (d) { return { weapon: d.weaponId, x: +d.x.toFixed(2), y: +(d.y || 0).toFixed(2), z: +d.z.toFixed(2), mag: d.ammo.mag, reserve: d.ammo.reserve, life: +d.life.toFixed(1) }; }),
			locked: this.locked,
			spectatorMode: !!this.spectatorMode,
			specFollow: this.specFollow ? { name: this.specFollow.name, team: this.specFollow.team, hp: Math.round(this.specFollow.hp), visible: this.specFollow.root ? this.specFollow.root.visible : null } : null,
			specCam: this.specCam ? { x: +this.specCam.x.toFixed(2), y: +this.specCam.y.toFixed(2), z: +this.specCam.z.toFixed(2), yaw: +this.specCam.yaw.toFixed(2), pitch: +this.specCam.pitch.toFixed(2) } : null,
			sharedKills: this.el && this.el.sharedKills ? this.el.sharedKills.children.length : 0,
			practice: !!this.practice,
			practiceStats: this.practiceStats,
			targets: this.targets.map(function (t) { return { x: +t.x.toFixed(2), z: +t.z.toFixed(2), down: t.down, kind: t.kind, move: t.move }; }),
			chickens: this.chickens.map(function (c) { return { x: +c.x.toFixed(2), y: +(c.y || 0).toFixed(2), z: +c.z.toFixed(2), alive: c.alive, flee: c.flee }; }),
			death: this.deathInfo ? { killedBy: this.deathInfo.name, weapon: this.deathInfo.weapon, timer: +this.deathTimer.toFixed(2), body: !!(this.playerBody && this.playerBody.visible), camera: { x: +this.camera.position.x.toFixed(2), y: +this.camera.position.y.toFixed(2), z: +this.camera.position.z.toFixed(2) } } : null,
			player: { x: +this.player.x.toFixed(2), y: +(this.player.feetY || 0).toFixed(2), z: +this.player.z.toFixed(2), yaw: +this.player.yaw.toFixed(2), pitch: +this.player.pitch.toFixed(2), speed: +(this.player.speed || 0).toFixed(2), callout: this.calloutAt(this.player.x, this.player.z, this.player.feetY) },
			recoil: (function (self) {
				var rs = self.recoilState || {};
				var def = self.weaponDef(self.currentWeapon);
				var off = C.getCurrentBulletOffset ? C.getCurrentBulletOffset(rs, def) : { aimPunchPitch: 0, aimPunchYaw: 0, bulletPitch: 0, bulletYaw: 0 };
				var inacc = self.currentInaccuracy ? self.currentInaccuracy() : { totalRad: 0, accurateSpeed: 1.5, isMovingInaccurate: false };
				var r2d = 180 / Math.PI;
				return {
					weapon: self.currentWeapon,
					shotsFired: rs.shotsFired || 0,
					sprayIndex: +(rs.sprayIndex || 0).toFixed(2),
					aimPunchPitchDeg: +(off.aimPunchPitch * r2d).toFixed(2),
					aimPunchYawDeg: +(off.aimPunchYaw * r2d).toFixed(2),
					bulletPitchDeg: +(off.bulletPitch * r2d).toFixed(2),
					bulletYawDeg: +(off.bulletYaw * r2d).toFixed(2),
					fireInaccuracyDeg: +((rs.fireInaccuracy || 0) * r2d).toFixed(3),
					totalInaccuracyDeg: +(inacc.totalRad * r2d).toFixed(3),
					accurateSpeed: +(inacc.accurateSpeed || 0).toFixed(2),
					isMovingInaccurate: !!inacc.isMovingInaccurate
				};
			})(this)
		};
	};

	RangeGame.prototype.debugSimulate = function (seconds, step) {
		if (this.raf) { global.cancelAnimationFrame(this.raf); this.raf = null; }
		step = step || 1 / 60;
		var n = Math.max(1, Math.round((seconds || 1) / step));
		for (var i = 0; i < n; i++) {
			this.now += step * 1000;
			this.gameTime += step;
			this.update(step);
		}
		this._overlayDrawn = false;
		this.render();
		return this.debugState();
	};

	RangeGame.prototype.debugSetMoney = function (n) {
		if (this.match) this.match.money = clamp(n || 0, 0, 16000);
		this.updateVitalsHUD();
		return this.debugState();
	};

	RangeGame.prototype.debugAddGrenade = function (type, count) {
		type = type || 'he';
		if (!C.UTILITIES[type]) return this.debugState();
		this.grenades[type] = clamp((this.grenades[type] || 0) + (count == null ? 1 : count), 0, C.UTILITIES[type].max);
		this.renderUtilityHUD();
		this.updateAmmoHUD();
		return this.debugState();
	};

	RangeGame.prototype.debugFear = function () {
		return this.debugState();
	};

	RangeGame.prototype.debugStartRound = function () {
		this.startRound(false);
		return this.debugState();
	};

	RangeGame.prototype.debugThrow = function (type) {
		type = type || this.currentWeapon;
		if (!this.grenades[type]) this.grenades[type] = 1;
		this.equipGrenade(type);
		this.throwGrenade(type);
		return this.debugState();
	};

	RangeGame.prototype.debugStart = function () {
		this.startMatch();
		return this.debugState();
	};

	RangeGame.prototype.debugPractice = function () {
		this.startPractice();
		return this.debugState();
	};

	RangeGame.prototype.debugSpectate = function () {
		this.chooseSpectate();
		return this.debugState();
	};

	RangeGame.prototype.debugFollow = function (index) {
		var b = this.bots[Math.max(0, Math.min(this.bots.length - 1, index || 0))];
		if (b) this.specFollowBot(b);
		this._overlayDrawn = false;
		this.render();
		return this.debugState();
	};

	RangeGame.prototype.debugKillPlayer = function (index) {
		var bot = this.bots[Math.max(0, Math.min(this.bots.length - 1, index || 0))] || null;
		this.applyPlayerDamage(999, bot);
		return this.debugState();
	};

	RangeGame.prototype.debugTeleport = function (x, z, yaw, y) {
		var fy = y != null ? y : this.floorYAt(x, z);
		if (this.spectatorMode) {
			var sc = this.initSpectatorCamera();
			this.specFollow = null;
			sc.x = x; sc.z = z; sc.y = y != null ? y : (fy + 2.2);
			if (yaw != null) sc.yaw = yaw;
		}
		this.player.x = x; this.player.z = z;
		this.player.feetY = fy; this.player.vy = 0; this.player.onGround = true;
		if (yaw != null) this.player.yaw = yaw;
		this._overlayDrawn = false;
		this.render();
		return this.debugState();
	};

	RangeGame.prototype.debugLookAt = function (x, z, y) {
		var px = this.spectatorMode && this.specCam ? this.specCam.x : this.player.x;
		var py = this.spectatorMode && this.specCam ? this.specCam.y : ((this.player.feetY || 0) + this.player.eye);
		var pz = this.spectatorMode && this.specCam ? this.specCam.z : this.player.z;
		var yaw = Math.atan2(-(x - px), -(z - pz));
		var pitch = y != null ? clamp(Math.atan2(y - py, Math.max(0.1, Math.hypot(x - px, z - pz))), -1.42, 1.42) : 0;
		this.player.yaw = yaw;
		this.player.pitch = pitch;
		if (this.spectatorMode && this.specCam) { this.specCam.yaw = yaw; this.specCam.pitch = pitch; }
		this._overlayDrawn = false;
		this.render();
		return this.debugState();
	};

	RangeGame.prototype.debugKillAll = function () {
		for (var i = 0; i < this.bots.length; i++) if (this.bots[i].alive && this.bots[i].team === this.enemyTeam) this.killBot(this.bots[i], false, 'DEBUG', 'player');
		return this.debugState();
	};

	RangeGame.prototype.debugShoot = function () {
		this.semiQueued = true;
		this.input.fire = true;
		this.nextFire = 0;
		this.tryFire();
		this.input.fire = false;
		return this.debugState();
	};

	RangeGame.prototype.debugEndRound = function (win) {
		this.endRound(!!win, 'Debug round end.');
		return this.debugState();
	};

	/* ======================================================================
	   mounting
	   ====================================================================== */
	function destroyCurrent() {
		if (current) {
			try { current.destroy(); } catch (e) { console.warn('[dust range] destroy failed', e); }
			current = null;
		}
	}

	function mountAll(scope) {
		var host = (scope || doc).querySelector('[data-cs-range]');
		if (!host && scope && scope.matches && scope.matches('[data-cs-range]')) host = scope;
		if (!host) return null;
		if (current && current.host === host) return current;
		destroyCurrent();
		if (!THREE || !C) {
			var hint = host.querySelector('[data-csr-loading-hint]');
			if (hint) hint.textContent = 'THREE.JS OR GAME CONTENT FAILED TO LOAD';
			return null;
		}
		current = new RangeGame(host);
		current.init();
		return current;
	}

	doc.addEventListener('route:changed', function (ev) {
		var route = ev.detail && ev.detail.route;
		if (route !== ROUTE && current) destroyCurrent();
	});

	global.CSRange = {
		__real: true,
		mountAll: mountAll,
		destroy: destroyCurrent,
		active: function () { return !!current; },
		get game() { return current; },
		debug: {
			state: function () { return current ? current.debugState() : null; },
			start: function () { return current ? current.debugStart() : null; },
			practice: function () { return current ? current.debugPractice() : null; },
			spectate: function () { return current ? current.debugSpectate() : null; },
			follow: function (i) { return current ? current.debugFollow(i) : null; },
			killPlayer: function (i) { return current ? current.debugKillPlayer(i) : null; },
			teleport: function (x, z, yaw, y) { return current ? current.debugTeleport(x, z, yaw, y) : null; },
			lookAt: function (x, z, y) { return current ? current.debugLookAt(x, z, y) : null; },
			killAll: function () { return current ? current.debugKillAll() : null; },
			shoot: function () { return current ? current.debugShoot() : null; },
			endRound: function (win) { return current ? current.debugEndRound(win) : null; },
			simulate: function (seconds, step) { return current ? current.debugSimulate(seconds, step) : null; },
			setTiers: function (ally, enemy) { return current ? current.debugSetTiers(ally, enemy) : null; },
			botStates: function () { return current ? current.debugBotStates() : null; },
			mapInfo: function () { return current ? current.debugMapInfo() : null; },
			setMoney: function (n) { return current ? current.debugSetMoney(n) : null; },
			addGrenade: function (type, count) { return current ? current.debugAddGrenade(type, count) : null; },
			fear: function (team, value) { return current ? current.debugFear(team, value) : null; },
			startRound: function () { return current ? current.debugStartRound() : null; },
			throwGrenade: function (type) { return current ? current.debugThrow(type) : null; }
		}
	};
})(window);
