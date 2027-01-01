/* ============================================================================
   js/app.js — ISA Studio Interactive Workbench Controller
   Standalone, offline-capable (file:// & HTTP), zero-build vanilla JS
   ========================================================================== */
(function (root) {
	'use strict';

	var STORAGE_PROJECT = 'isaStudio.project.v1';
	var STORAGE_THEME = 'hayneko.theme.v6';
	var STORAGE_ACCENT = 'hayneko.accent.v6';

	var Studio = root.ISAStudio || {};
	var I18n = Studio.I18n;
	var Schema = Studio.Schema;
	var Presets = Studio.Presets;
	var HaynekoIO = Studio.HaynekoIO;
	var Auditor = Studio.Auditor;
	var Codec = Studio.Codec;
	var Exporters = Studio.Exporters;

	var t = function (key, vars) {
		return I18n ? I18n.t(key, vars) : key;
	};

	var state = {
		isa: null,
		currentPresetId: 'rv32-mini',
		activeTab: 'hardware',
		selectedBankId: null,
		selectedFormatId: null,
		selectedInstId: null,
		instSearch: '',
		instCategory: '__ALL__',
		selectedMatrixOpcode: null,
		auditFilter: 'all',
		exportFormat: 'sv',
		asmText: '',
		hexInput: '',
		asmResult: null,
		disasmResult: null,
		audit: null,
		saveTimer: null
	};

	/* ========================================================================
	   Utilities
	   ====================================================================== */
	function esc(val) {
		return String(val === undefined || val === null ? '' : val)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	function parseNum(val, fallback) {
		if (Schema && typeof Schema.parseNumber === 'function') {
			return Schema.parseNumber(val, fallback);
		}
		if (typeof val === 'number' && !isNaN(val)) return val;
		if (typeof val === 'string') {
			var s = val.trim();
			if (!s) return fallback;
			if (/^0x/i.test(s)) {
				var h = parseInt(s.slice(2), 16);
				return isNaN(h) ? fallback : h;
			}
			if (/^0b/i.test(s)) {
				var b = parseInt(s.slice(2), 2);
				return isNaN(b) ? fallback : b;
			}
			var d = Number(s);
			return isNaN(d) ? fallback : d;
		}
		return fallback;
	}

	function fmtHex(n, digits) {
		if (n === null || n === undefined || isNaN(n)) return '';
		if (Schema && typeof Schema.formatHex === 'function') {
			return Schema.formatHex(n, digits || 2);
		}
		var s = (n >>> 0).toString(16).toUpperCase();
		while (s.length < (digits || 2)) s = '0' + s;
		return '0x' + s;
	}

	function fmtBytes(bytes) {
		if (Schema && typeof Schema.formatBytes === 'function') {
			return Schema.formatBytes(bytes);
		}
		if (!isFinite(bytes) || bytes < 0) return '0 B';
		var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB'];
		var u = 0;
		var v = bytes;
		while (v >= 1024 && u < units.length - 1) {
			v /= 1024;
			u++;
		}
		return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(2)) + ' ' + units[u];
	}

	function makeUid(prefix) {
		if (Schema && typeof Schema.uid === 'function') {
			return Schema.uid(prefix);
		}
		return (prefix || 'id') + '_' + Math.random().toString(36).slice(2, 9);
	}

	function splitCsv(str) {
		return String(str || '')
			.split(',')
			.map(function (s) { return s.trim(); })
			.filter(Boolean);
	}

	function showToast(message, kind) {
		var stack = document.getElementById('toast-stack');
		if (!stack) return;
		var el = document.createElement('div');
		el.className = 'toast' + (kind ? ' toast--' + kind : '');
		el.textContent = message;
		stack.appendChild(el);
		setTimeout(function () {
			if (el.parentNode) el.parentNode.removeChild(el);
		}, 2800);
	}

	function copyToClipboard(text) {
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(function () {
				showToast(t('notice.copied'), 'ok');
			}).catch(function () {
				fallbackCopy(text);
			});
		} else {
			fallbackCopy(text);
		}
	}

	function fallbackCopy(text) {
		var ta = document.createElement('textarea');
		ta.value = text;
		ta.style.position = 'fixed';
		ta.style.opacity = '0';
		document.body.appendChild(ta);
		ta.select();
		try {
			document.execCommand('copy');
			showToast(t('notice.copied'), 'ok');
		} catch (e) {
			showToast(String(e), 'err');
		}
		document.body.removeChild(ta);
	}

	function downloadFile(filename, content, mime) {
		var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
		var url = URL.createObjectURL(blob);
		var a = document.createElement('a');
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
		showToast(t('notice.downloaded', { file: filename }), 'ok');
	}

	function slugify(name) {
		return String(name || 'custom_isa')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '_')
			.replace(/^_+|_+$/g, '') || 'custom_isa';
	}

	/* ========================================================================
	   Theme, Accent & Language
	   ====================================================================== */
	function initThemeAndAccent() {
		var theme = 'light';
		var accent = 'bordeaux';
		try {
			var savedTheme = localStorage.getItem(STORAGE_THEME);
			if (savedTheme === 'dark' || savedTheme === 'light') theme = savedTheme;
			var savedAccent = localStorage.getItem(STORAGE_ACCENT);
			if (['bordeaux', 'miku', 'prussian', 'ochre'].indexOf(savedAccent) >= 0) accent = savedAccent;
		} catch (e) {}
		applyTheme(theme, false);
		applyAccent(accent, false);
	}

	function applyTheme(theme, persist) {
		document.documentElement.setAttribute('data-theme', theme);
		var btn = document.getElementById('btn-theme');
		if (btn) btn.textContent = theme === 'dark' ? '☾' : '☀';
		if (persist !== false) {
			try { localStorage.setItem(STORAGE_THEME, theme); } catch (e) {}
		}
	}

	function applyAccent(accent, persist) {
		document.documentElement.setAttribute('data-accent', accent);
		document.querySelectorAll('.accent-dot').forEach(function (dot) {
			dot.classList.toggle('is-active', dot.getAttribute('data-accent-pick') === accent);
		});
		if (persist !== false) {
			try { localStorage.setItem(STORAGE_ACCENT, accent); } catch (e) {}
		}
	}

	function syncLangUI() {
		if (!I18n) return;
		document.documentElement.lang = I18n.lang;
		I18n.applyDOM(document);
		var btn = document.getElementById('btn-lang');
		if (btn) btn.textContent = I18n.lang === 'zh-CN' ? 'EN' : '中文';
	}

	/* ========================================================================
	   State Persistence & Audit Refresh
	   ====================================================================== */
	function normalizeISA(raw) {
		if (Schema && typeof Schema.normalizeISA === 'function') {
			return Schema.normalizeISA(raw);
		}
		return raw;
	}

	function loadInitialProject() {
		var loaded = null;
		try {
			var rawStr = localStorage.getItem(STORAGE_PROJECT);
			if (rawStr) {
				var parsed = JSON.parse(rawStr);
				if (parsed && parsed.meta && parsed.hardware) {
					loaded = normalizeISA(parsed);
				}
			}
		} catch (e) {
			loaded = null;
		}
		if (!loaded) {
			loaded = (Presets && typeof Presets.get === 'function')
				? Presets.get('rv32-mini')
				: Schema.createBlankISA('fixed');
		}
		setISA(loaded, false);
	}

	function setISA(isa, persist) {
		state.isa = normalizeISA(isa);
		state.selectedBankId = state.isa.registerBanks[0] ? state.isa.registerBanks[0].id : null;
		state.selectedFormatId = state.isa.formats[0] ? state.isa.formats[0].id : null;
		state.selectedInstId = state.isa.instructions[0] ? state.isa.instructions[0].id : null;
		state.instCategory = '__ALL__';
		state.selectedMatrixOpcode = null;
		state.asmText = buildSampleAssembly(state.isa);
		state.hexInput = '';
		state.asmResult = null;
		state.disasmResult = null;
		if (persist !== false) saveProjectImmediate();
		syncMasthead();
		refreshAudit();
		runAssemble(true);
		renderActiveTab();
	}

	function saveProject() {
		clearTimeout(state.saveTimer);
		state.saveTimer = setTimeout(saveProjectImmediate, 180);
	}

	function saveProjectImmediate() {
		try {
			localStorage.setItem(STORAGE_PROJECT, JSON.stringify(state.isa));
		} catch (e) {}
	}

	function syncMasthead() {
		var nameInput = document.getElementById('isa-name-input');
		if (nameInput && document.activeElement !== nameInput) {
			nameInput.value = state.isa.meta.name || '';
		}
		var modeBadge = document.getElementById('isa-mode-badge');
		if (modeBadge) {
			var isVar = state.isa.meta.encodingMode === 'variable';
			modeBadge.textContent = isVar
				? ('VAR BYTE (' + (state.isa.hardware.instructionAlignBytes || 1) + 'B)')
				: ('FIXED ' + (state.isa.hardware.instructionWidth || 32) + 'b');
		}
	}

	function refreshAudit() {
		if (Auditor && typeof Auditor.audit === 'function') {
			try {
				state.audit = Auditor.audit(state.isa);
			} catch (e) {
				console.error('Auditor error:', e);
				state.audit = {
					errors: [],
					warnings: [],
					info: [],
					summary: { errorCount: 0, warningCount: 0, instructionCount: state.isa.instructions.length, opcodeCoverage: 0, uniqueOpcodes: 0, maxOpcodes: 256 },
					opcodeMatrix: []
				};
			}
		} else {
			state.audit = {
				errors: [], warnings: [], info: [],
				summary: { errorCount: 0, warningCount: 0, instructionCount: state.isa.instructions.length, opcodeCoverage: 0, uniqueOpcodes: 0, maxOpcodes: 256 },
				opcodeMatrix: []
			};
		}

		var errCount = state.audit.summary ? state.audit.summary.errorCount : state.audit.errors.length;
		var warnCount = state.audit.summary ? state.audit.summary.warningCount : state.audit.warnings.length;

		var pill = document.getElementById('audit-status-badge');
		var pillText = document.getElementById('audit-status-text');
		if (pill && pillText) {
			pill.className = 'audit-pill mono ' + (errCount > 0 ? 'audit-pill--err' : (warnCount > 0 ? 'audit-pill--warn' : 'audit-pill--ok'));
			if (errCount > 0) {
				pillText.textContent = errCount + ' ERR' + (warnCount > 0 ? ' · ' + warnCount + ' WARN' : '');
			} else if (warnCount > 0) {
				pillText.textContent = warnCount + ' WARN';
			} else {
				pillText.textContent = '0 ERR · OK';
			}
		}

		var instCountEl = document.getElementById('tab-count-inst');
		if (instCountEl) instCountEl.textContent = String(state.isa.instructions.length);

		var auditCountEl = document.getElementById('tab-count-audit');
		if (auditCountEl) {
			var totalIssues = errCount + warnCount;
			auditCountEl.textContent = String(totalIssues);
			auditCountEl.className = 'tab-btn__count mono' + (errCount > 0 ? ' has-err' : (warnCount > 0 ? ' has-warn' : ''));
		}
	}

	function switchTab(tabId) {
		state.activeTab = tabId;
		document.querySelectorAll('.tab-btn').forEach(function (btn) {
			var active = btn.getAttribute('data-tab') === tabId;
			btn.classList.toggle('is-active', active);
			btn.setAttribute('aria-selected', active ? 'true' : 'false');
		});
		document.querySelectorAll('.workspace-panel').forEach(function (panel) {
			var active = panel.id === 'panel-' + tabId;
			panel.classList.toggle('is-active', active);
			panel.hidden = !active;
		});
		renderActiveTab();
	}

	function renderActiveTab() {
		switch (state.activeTab) {
			case 'hardware': renderHardwareTab(); break;
			case 'registers': renderRegistersTab(); break;
			case 'encoding': renderEncodingTab(); break;
			case 'instructions': renderInstructionsTab(); break;
			case 'matrix': renderMatrixTab(); break;
			case 'sandbox': renderSandboxTab(); break;
		}
	}

	/* ========================================================================
	   Shared Visual Bit / Byte Encoding Diagram
	   ====================================================================== */
	function renderBitDiagramHTML(isa, instOrFormat, isFormatPreview) {
		var instObj = instOrFormat;
		var layout = null;
		try {
			layout = Schema.computeInstructionLayout(isa, instObj);
		} catch (e) {
			layout = { mode: isa.meta.encodingMode, totalBits: 0, totalBytes: 0, aligned: false, segments: [], error: String(e) };
		}

		var segments = (layout && layout.segments) ? layout.segments : [];
		var isFixed = isa.meta.encodingMode === 'fixed';
		var sorted = segments.slice();
		if (isFixed) {
			sorted.sort(function (a, b) { return (b.msb || 0) - (a.msb || 0); });
		}

		var alignedBadge = layout && layout.aligned
			? '<span class="badge badge--ok">' + esc(t('enc.fmt.aligned')) + '</span>'
			: '<span class="badge badge--err">' + esc(t('enc.fmt.misaligned')) + '</span>';

		var totalStr = (layout ? layout.totalBits : 0) + ' bits (' + (layout ? layout.totalBytes : 0) + ' B)';

		var stripHTML = sorted.length === 0
			? '<div class="empty-state" style="width:100%;padding:12px;">' + esc(t('cmn.empty')) + '</div>'
			: sorted.map(function (seg) {
				var kind = seg.kind || 'const';
				var rangeStr;
				if (isFixed) {
					rangeStr = seg.msb === seg.lsb ? '[' + seg.msb + ']' : '[' + seg.msb + ':' + seg.lsb + ']';
				} else if (seg.bits === 4 && seg.nibbleOffset !== undefined) {
					rangeStr = 'B' + (seg.byteOffset || 0) + (seg.nibbleOffset === 0 ? '.hi' : '.lo');
				} else {
					rangeStr = 'B' + (seg.byteOffset || 0) + ' · ' + seg.bits + 'b';
				}
				var valText = seg.bits + 'b';
				if (seg.fixedValue !== null && seg.fixedValue !== undefined && seg.fixedValue !== '') {
					var fv = parseNum(seg.fixedValue, null);
					valText = fv !== null ? fmtHex(fv, Math.ceil(seg.bits / 4)) : String(seg.fixedValue);
				} else if (kind === 'opcode' && !isFormatPreview && instObj.opcode !== null && instObj.opcode !== undefined) {
					valText = fmtHex(instObj.opcode, Math.ceil(seg.bits / 4));
				} else if (kind === 'sub_opcode' && !isFormatPreview && instObj.subOpcode !== null && instObj.subOpcode !== undefined) {
					valText = fmtHex(instObj.subOpcode, Math.ceil(seg.bits / 4));
				}
				return '<div class="bit-seg bit-seg--' + esc(kind) + '" style="flex:' + Math.max(1, seg.bits || 1) + ' 1 ' + Math.max(46, (seg.bits || 1) * 9) + 'px" title="' + esc((seg.label || seg.fieldCode) + ' (' + kind + ', ' + seg.bits + ' bits)') + '">' +
					'<span class="bit-seg__range">' + esc(rangeStr) + '</span>' +
					'<span class="bit-seg__code">' + esc(seg.label || seg.fieldCode || '?') + '</span>' +
					'<span class="bit-seg__val">' + esc(valText) + '</span>' +
				'</div>';
			}).join('');

		var errHtml = (layout && layout.error)
			? '<div style="margin-top:6px;color:var(--red);font-family:var(--font-mono);font-size:11px;">⚠ ' + esc(layout.error) + '</div>'
			: '';

		return '<div class="bit-diagram">' +
			'<div class="bit-diagram__meta">' +
				'<span class="mono" style="font-size:11px;font-weight:700;color:var(--ink-1);">' + esc(t('enc.fmt.total')) + ': ' + esc(totalStr) + '</span>' +
				'<div style="display:flex;gap:6px;align-items:center;">' +
					'<span class="badge">' + (isFixed ? 'MSB → LSB' : 'BYTE 0 → N') + '</span>' +
					alignedBadge +
				'</div>' +
			'</div>' +
			'<div class="bit-diagram__strip">' + stripHTML + '</div>' +
			errHtml +
			'<div class="bit-legend">' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-opcode-bd)"></span>opcode</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-subop-bd)"></span>sub_opcode</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-reg-bd)"></span>reg</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-imm-bd)"></span>imm / offset</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-addr-bd)"></span>addr</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-const-bd)"></span>const</span>' +
				'<span class="bit-legend__item"><span class="bit-legend__swatch" style="background:var(--seg-pad-bd)"></span>pad</span>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   TAB 1: Hardware & Microarchitecture
	   ====================================================================== */
	function renderMemBarHTML() {
		var regions = state.isa.memoryMap || [];
		if (!regions.length) {
			return '<div class="mem-bar"><div style="margin:auto;font-size:11px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</div></div>';
		}
		var sorted = regions.slice().sort(function (a, b) { return (a.start || 0) - (b.start || 0); });
		var totalSize = sorted.reduce(function (acc, r) { return acc + Math.max(1, Number(r.size) || 1); }, 0);
		return '<div class="mem-bar">' + sorted.map(function (r) {
			var sz = Math.max(1, Number(r.size) || 1);
			var weight = Math.max(6, Math.round(Math.log2(sz + 1) * 10));
			var pct = ((sz / totalSize) * 100).toFixed(1);
			return '<div class="mem-bar__seg mem-bar__seg--' + esc(r.type || 'RAM') + '" style="flex:' + weight + ' 1 0" title="' + esc(r.name + ' | ' + fmtHex(r.start, 8) + ' (' + fmtBytes(sz) + ', ' + pct + '%)') + '">' +
				esc(r.name || r.type) + ' · ' + esc(fmtBytes(sz)) +
			'</div>';
		}).join('') + '</div>';
	}

	function renderPipelineBarHTML() {
		var stages = (state.isa.microarch && state.isa.microarch.pipelineStages) || [];
		if (!stages.length) {
			return '<div class="empty-state" style="padding:10px;margin-bottom:10px;">' + esc(t('cmn.empty')) + '</div>';
		}
		return '<div class="pipeline-bar">' + stages.map(function (st, idx) {
			return '<div class="pipeline-stage" title="' + esc(st.description || st.name) + '">' +
				'<span class="pipeline-stage__idx">S' + (idx + 1) + '</span>' +
				'<span class="pipeline-stage__abbr">' + esc(st.abbr || ('S' + (idx + 1))) + '</span>' +
				'<span class="pipeline-stage__name">' + esc(st.name || '') + '</span>' +
			'</div>';
		}).join('') + '</div>';
	}

	function renderHardwareTab() {
		var panel = document.getElementById('panel-hardware');
		if (!panel) return;
		var isa = state.isa;
		var meta = isa.meta;
		var hw = isa.hardware;
		var uarch = isa.microarch;
		var isVar = meta.encodingMode === 'variable';
		var addrSpaceStr = fmtBytes(Math.pow(2, hw.addressWidth || 32));

		panel.innerHTML = '<div class="stack">' +
			/* Card 1: Core Architecture & Bus */
			'<div class="card card--accent">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('hw.core.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('hw.core.title')) + '</h2>' +
					'</div>' +
					'<span class="badge badge--mode mono" id="hw-space-badge">' + esc(t('hw.addrSpace')) + ': ' + esc(addrSpaceStr) + '</span>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="field-grid">' +
						'<div class="field"><label class="field__label">' + esc(t('hw.name')) + '</label><input class="ctrl-input" data-hw-meta="name" value="' + esc(meta.name) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.version')) + '</label><input class="ctrl-input ctrl-input--mono" data-hw-meta="version" value="' + esc(meta.version) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.author')) + '</label><input class="ctrl-input" data-hw-meta="author" value="' + esc(meta.author) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.license')) + '</label><input class="ctrl-input ctrl-input--mono" data-hw-meta="license" value="' + esc(meta.license) + '" /></div>' +

						'<div class="field"><label class="field__label">' + esc(t('hw.encodingMode')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full" data-hw-meta-change="encodingMode">' +
								'<option value="fixed"' + (!isVar ? ' selected' : '') + '>' + esc(t('hw.mode.fixed')) + '</option>' +
								'<option value="variable"' + (isVar ? ' selected' : '') + '>' + esc(t('hw.mode.variable')) + '</option>' +
							'</select>' +
						'</div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.archType')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full" data-hw-meta-change="architectureType">' +
								'<option value="harvard"' + (meta.architectureType === 'harvard' ? ' selected' : '') + '>' + esc(t('hw.arch.harvard')) + '</option>' +
								'<option value="von_neumann"' + (meta.architectureType === 'von_neumann' ? ' selected' : '') + '>' + esc(t('hw.arch.von_neumann')) + '</option>' +
							'</select>' +
						'</div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.endian')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full" data-hw-meta-change="endianness">' +
								'<option value="little"' + (meta.endianness === 'little' ? ' selected' : '') + '>' + esc(t('hw.endian.little')) + '</option>' +
								'<option value="big"' + (meta.endianness === 'big' ? ' selected' : '') + '>' + esc(t('hw.endian.big')) + '</option>' +
								'<option value="switchable"' + (meta.endianness === 'switchable' ? ' selected' : '') + '>' + esc(t('hw.endian.switchable')) + '</option>' +
							'</select>' +
						'</div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.dataWidth')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full mono" data-hw-num-change="dataWidth">' +
								[8, 16, 32, 64].map(function (w) {
									return '<option value="' + w + '"' + (Number(hw.dataWidth) === w ? ' selected' : '') + '>' + w + '-bit</option>';
								}).join('') +
							'</select>' +
						'</div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.addrWidth')) + '<span class="field__hint" id="hw-addr-hint">' + esc(addrSpaceStr) + '</span></label>' +
							'<input type="number" min="4" max="64" class="ctrl-input ctrl-input--mono" data-hw-num="addressWidth" value="' + esc(hw.addressWidth) + '" />' +
						'</div>' +
						'<div class="field"><label class="field__label">' + esc(t('hw.opcodeBits')) + '</label>' +
							'<input type="number" min="2" max="16" class="ctrl-input ctrl-input--mono" data-hw-num="opcodeBits" value="' + esc(hw.opcodeBits) + '" />' +
						'</div>' +
						(!isVar
							? '<div class="field"><label class="field__label">' + esc(t('hw.instWidth')) + '</label>' +
								'<select class="ctrl-select ctrl-select--full mono" data-hw-num-change="instructionWidth">' +
									[8, 16, 24, 32, 48, 64].map(function (w) {
										return '<option value="' + w + '"' + (Number(hw.instructionWidth) === w ? ' selected' : '') + '>' + w + '-bit</option>';
									}).join('') +
								'</select></div>'
							: '<div class="field"><label class="field__label">' + esc(t('hw.instAlign')) + '</label>' +
								'<input type="number" min="1" max="8" class="ctrl-input ctrl-input--mono" data-hw-num="instructionAlignBytes" value="' + esc(hw.instructionAlignBytes) + '" /></div>' +
							  '<div class="field"><label class="field__label">' + esc(t('hw.maxInstBytes')) + '</label>' +
								'<input type="number" min="1" max="64" class="ctrl-input ctrl-input--mono" data-hw-num="maxInstructionBytes" value="' + esc(hw.maxInstructionBytes) + '" /></div>'
						) +
						'<div class="field field--full"><label class="field__label">' + esc(t('hw.desc')) + '</label>' +
							'<input class="ctrl-input" data-hw-meta="description" value="' + esc(meta.description) + '" />' +
						'</div>' +
					'</div>' +
				'</div>' +
			'</div>' +

			/* Card 2: Memory Map */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('hw.mem.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('hw.mem.title')) + '</h2>' +
					'</div>' +
					'<button type="button" class="btn btn--sm btn--accent" data-action="add-mem">' + esc(t('hw.mem.add')) + '</button>' +
				'</div>' +
				'<div class="card__body">' +
					'<div id="mem-map-bar">' + renderMemBarHTML() + '</div>' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th>' + esc(t('cmn.name')) + '</th>' +
							'<th>' + esc(t('hw.mem.start')) + '</th>' +
							'<th>' + esc(t('hw.mem.size')) + '</th>' +
							'<th>' + esc(t('cmn.type')) + '</th>' +
							'<th>' + esc(t('hw.mem.access')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(isa.memoryMap.length ? isa.memoryMap.map(function (m, idx) {
							return '<tr>' +
								'<td><input class="cell-input mono" data-mem="' + idx + '.name" value="' + esc(m.name) + '" /></td>' +
								'<td><input class="cell-input mono" data-mem-hex="' + idx + '.start" value="' + esc(fmtHex(m.start, 8)) + '" /></td>' +
								'<td><input class="cell-input mono" data-mem-hex="' + idx + '.size" value="' + esc(fmtHex(m.size, 4)) + '" title="' + esc(fmtBytes(m.size)) + '" /></td>' +
								'<td><select class="cell-select mono" data-mem-chg="' + idx + '.type">' +
									['ROM', 'RAM', 'MMIO', 'STACK', 'RESERVED'].map(function (tp) {
										return '<option value="' + tp + '"' + (m.type === tp ? ' selected' : '') + '>' + tp + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><select class="cell-select mono" data-mem-chg="' + idx + '.access">' +
									['R', 'RW', 'RX', 'RWX'].map(function (ac) {
										return '<option value="' + ac + '"' + (m.access === ac ? ' selected' : '') + '>' + ac + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><input class="cell-input" data-mem="' + idx + '.description" value="' + esc(m.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-mem" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>' +

			/* Card 3: I/O Ports */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('hw.io.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('hw.io.title')) + '</h2>' +
					'</div>' +
					'<button type="button" class="btn btn--sm btn--accent" data-action="add-port">' + esc(t('hw.io.add')) + '</button>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th>' + esc(t('hw.io.addr')) + '</th>' +
							'<th>' + esc(t('hw.io.width')) + '</th>' +
							'<th>' + esc(t('hw.io.dir')) + '</th>' +
							'<th>' + esc(t('cmn.name')) + '</th>' +
							'<th>' + esc(t('hw.io.proto')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(isa.ioPorts.length ? isa.ioPorts.map(function (p, idx) {
							return '<tr>' +
								'<td><input class="cell-input mono" data-port-hex="' + idx + '.address" value="' + esc(fmtHex(p.address, 2)) + '" /></td>' +
								'<td><input type="number" class="cell-input mono" style="width:68px" data-port-num="' + idx + '.width" value="' + esc(p.width) + '" /></td>' +
								'<td><select class="cell-select mono" data-port-chg="' + idx + '.direction">' +
									['IN', 'OUT', 'RW'].map(function (d) {
										return '<option value="' + d + '"' + (p.direction === d ? ' selected' : '') + '>' + d + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><input class="cell-input mono" data-port="' + idx + '.name" value="' + esc(p.name) + '" /></td>' +
								'<td><input class="cell-input mono" data-port="' + idx + '.protocol" value="' + esc(p.protocol) + '" /></td>' +
								'<td><input class="cell-input" data-port="' + idx + '.description" value="' + esc(p.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-port" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>' +

			/* Card 4: Privilege Modes & Interrupt Vector Table */
			'<div class="grid-2">' +
				'<div class="card">' +
					'<div class="card__head">' +
						'<div class="card__title-wrap">' +
							'<span class="card__kicker">' + esc(t('hw.priv.kicker')) + '</span>' +
							'<h2 class="card__title">' + esc(t('hw.priv.title')) + '</h2>' +
						'</div>' +
						'<button type="button" class="btn btn--sm" data-action="add-priv">' + esc(t('hw.priv.add')) + '</button>' +
					'</div>' +
					'<div class="card__body">' +
						'<div class="table-wrap"><table class="data-table">' +
							'<thead><tr><th>' + esc(t('hw.priv.level')) + '</th><th>' + esc(t('cmn.name')) + '</th><th>' + esc(t('cmn.desc')) + '</th><th></th></tr></thead><tbody>' +
							isa.privilegeModes.map(function (pm, idx) {
								return '<tr>' +
									'<td><input type="number" class="cell-input mono" style="width:54px" data-priv-num="' + idx + '.level" value="' + esc(pm.level) + '" /></td>' +
									'<td><input class="cell-input mono" data-priv="' + idx + '.name" value="' + esc(pm.name) + '" /></td>' +
									'<td><input class="cell-input" data-priv="' + idx + '.description" value="' + esc(pm.description) + '" /></td>' +
									'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-priv" data-idx="' + idx + '">✕</button></td>' +
								'</tr>';
							}).join('') +
							'</tbody></table></div>' +
					'</div>' +
				'</div>' +

				'<div class="card">' +
					'<div class="card__head">' +
						'<div class="card__title-wrap">' +
							'<span class="card__kicker">IVT // EXCEPTIONS & IRQS</span>' +
							'<h2 class="card__title">' + esc(t('hw.irq.title')) + '</h2>' +
						'</div>' +
						'<button type="button" class="btn btn--sm" data-action="add-irq">' + esc(t('hw.irq.add')) + '</button>' +
					'</div>' +
					'<div class="card__body">' +
						'<div class="table-wrap"><table class="data-table">' +
							'<thead><tr><th>' + esc(t('hw.irq.vector')) + '</th><th>' + esc(t('cmn.name')) + '</th><th>' + esc(t('hw.irq.kind')) + '</th><th>' + esc(t('hw.irq.ret')) + '</th><th>' + esc(t('cmn.desc')) + '</th><th></th></tr></thead><tbody>' +
							isa.interrupts.map(function (iv, idx) {
								return '<tr>' +
									'<td><input class="cell-input mono" style="width:62px" data-irq-hex="' + idx + '.vector" value="' + esc(fmtHex(iv.vector, 2)) + '" /></td>' +
									'<td><input class="cell-input mono" data-irq="' + idx + '.name" value="' + esc(iv.name) + '" /></td>' +
									'<td><select class="cell-select mono" data-irq-chg="' + idx + '.kind">' +
										['exception', 'irq', 'syscall', 'trap'].map(function (k) {
											return '<option value="' + k + '"' + (iv.kind === k ? ' selected' : '') + '>' + k + '</option>';
										}).join('') +
									'</select></td>' +
									'<td><select class="cell-select mono" data-irq-chg="' + idx + '.returnAddr">' +
										['next', 'fault'].map(function (r) {
											return '<option value="' + r + '"' + (iv.returnAddr === r ? ' selected' : '') + '>' + r + '</option>';
										}).join('') +
									'</select></td>' +
									'<td><input class="cell-input" data-irq="' + idx + '.description" value="' + esc(iv.description) + '" /></td>' +
									'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-irq" data-idx="' + idx + '">✕</button></td>' +
								'</tr>';
							}).join('') +
							'</tbody></table></div>' +
					'</div>' +
				'</div>' +
			'</div>' +

			/* Card 5: Microarchitecture, Cache, Virtual Memory & ABI */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('hw.uarch.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('hw.uarch.title')) + '</h2>' +
					'</div>' +
					'<label class="check-pill' + (uarch.outOfOrder ? ' is-checked' : '') + '">' +
						'<input type="checkbox" data-uarch-bool="outOfOrder"' + (uarch.outOfOrder ? ' checked' : '') + ' />' +
						'<span>' + esc(t('hw.pipe.ooo')) + '</span>' +
					'</label>' +
				'</div>' +
				'<div class="card__body stack">' +
					/* Pipeline */
					'<div>' +
						'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
							'<h3 style="font-size:14px;">' + esc(t('hw.pipe.title')) + '</h3>' +
							'<button type="button" class="btn btn--xs" data-action="add-stage">' + esc(t('hw.pipe.add')) + '</button>' +
						'</div>' +
						'<div id="pipeline-bar-wrap">' + renderPipelineBarHTML() + '</div>' +
						'<div class="table-wrap"><table class="data-table">' +
							'<thead><tr><th>#</th><th>' + esc(t('hw.pipe.abbr')) + '</th><th>' + esc(t('cmn.name')) + '</th><th>' + esc(t('cmn.desc')) + '</th><th></th></tr></thead><tbody>' +
							uarch.pipelineStages.map(function (st, idx) {
								return '<tr>' +
									'<td class="mono" style="width:32px;color:var(--ink-3);">' + (idx + 1) + '</td>' +
									'<td style="width:84px"><input class="cell-input mono" data-stage="' + idx + '.abbr" value="' + esc(st.abbr) + '" /></td>' +
									'<td style="width:180px"><input class="cell-input" data-stage="' + idx + '.name" value="' + esc(st.name) + '" /></td>' +
									'<td><input class="cell-input" data-stage="' + idx + '.description" value="' + esc(st.description) + '" /></td>' +
									'<td style="white-space:nowrap;width:96px">' +
										'<button type="button" class="btn btn--xs btn--ghost" data-action="move-stage" data-idx="' + idx + '" data-dir="-1">↑</button>' +
										'<button type="button" class="btn btn--xs btn--ghost" data-action="move-stage" data-idx="' + idx + '" data-dir="1">↓</button>' +
										'<button type="button" class="btn btn--xs btn--danger" data-action="del-stage" data-idx="' + idx + '">✕</button>' +
									'</td>' +
								'</tr>';
							}).join('') +
							'</tbody></table></div>' +
					'</div>' +

					/* Coprocessors + Cache + VM */
					'<div class="grid-3">' +
						'<div>' +
							'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
								'<h3 style="font-size:14px;">' + esc(t('hw.cop.title')) + '</h3>' +
								'<button type="button" class="btn btn--xs" data-action="add-cop">' + esc(t('hw.cop.add')) + '</button>' +
							'</div>' +
							'<div class="table-wrap"><table class="data-table">' +
								'<thead><tr><th>' + esc(t('cmn.name')) + '</th><th>' + esc(t('hw.cop.arch')) + '</th><th>' + esc(t('cmn.desc')) + '</th><th></th></tr></thead><tbody>' +
								(uarch.coprocessors.length ? uarch.coprocessors.map(function (c, idx) {
									return '<tr>' +
										'<td><input class="cell-input mono" data-cop="' + idx + '.name" value="' + esc(c.name) + '" /></td>' +
										'<td><input class="cell-input mono" data-cop="' + idx + '.arch" value="' + esc(c.arch) + '" /></td>' +
										'<td><input class="cell-input" data-cop="' + idx + '.description" value="' + esc(c.description) + '" /></td>' +
										'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-cop" data-idx="' + idx + '">✕</button></td>' +
									'</tr>';
								}).join('') : '<tr><td colspan="4" style="text-align:center;color:var(--ink-3);padding:8px;">' + esc(t('cmn.empty')) + '</td></tr>') +
								'</tbody></table></div>' +
						'</div>' +

						'<div>' +
							'<h3 style="font-size:14px;margin-bottom:8px;">' + esc(t('hw.cache.title')) + '</h3>' +
							'<div class="field-grid">' +
								'<div class="field"><label class="field__label">' + esc(t('hw.cache.l1i')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-cache-num="l1iKB" value="' + esc(uarch.cache.l1iKB) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.cache.l1d')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-cache-num="l1dKB" value="' + esc(uarch.cache.l1dKB) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.cache.l2')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-cache-num="l2KB" value="' + esc(uarch.cache.l2KB) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.cache.line')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-cache-num="lineBytes" value="' + esc(uarch.cache.lineBytes) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.cache.assoc')) + '</label><input class="ctrl-input ctrl-input--mono" data-cache="associativity" value="' + esc(uarch.cache.associativity) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.notes')) + '</label><input class="ctrl-input" data-cache="notes" value="' + esc(uarch.cache.notes) + '" /></div>' +
							'</div>' +
						'</div>' +

						'<div>' +
							'<h3 style="font-size:14px;margin-bottom:8px;">' + esc(t('hw.vm.title')) + '</h3>' +
							'<div class="field-grid">' +
								'<div class="field field--full"><label class="check-pill' + (uarch.virtualMemory.supported ? ' is-checked' : '') + '"><input type="checkbox" data-vm-bool="supported"' + (uarch.virtualMemory.supported ? ' checked' : '') + ' /><span>' + esc(t('hw.vm.supported')) + '</span></label></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.vm.pageSize')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-vm-num="pageSizeBytes" value="' + esc(uarch.virtualMemory.pageSizeBytes) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.vm.levels')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-vm-num="levels" value="' + esc(uarch.virtualMemory.levels) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.vm.trans')) + '</label><input class="ctrl-input ctrl-input--mono" data-vm="translation" value="' + esc(uarch.virtualMemory.translation) + '" /></div>' +
								'<div class="field"><label class="field__label">' + esc(t('hw.notes')) + '</label><input class="ctrl-input" data-vm="notes" value="' + esc(uarch.virtualMemory.notes) + '" /></div>' +
							'</div>' +
						'</div>' +
					'</div>' +

					/* ABI Calling Conventions */
					'<div>' +
						'<h3 style="font-size:14px;margin-bottom:8px;">' + esc(t('hw.abi.title')) + '</h3>' +
						'<div class="field-grid">' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.intRet')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi="intReturn" value="' + esc(uarch.abi.intReturn) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.intArgs')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi-csv="intArgs" value="' + esc((uarch.abi.intArgs || []).join(', ')) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.fpRet')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi-csv="fpReturn" value="' + esc((uarch.abi.fpReturn || []).join(', ')) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.fpArgs')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi-csv="fpArgs" value="' + esc((uarch.abi.fpArgs || []).join(', ')) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.sysArgs')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi-csv="syscallArgs" value="' + esc((uarch.abi.syscallArgs || []).join(', ')) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.callee')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi-csv="calleeSaved" value="' + esc((uarch.abi.calleeSaved || []).join(', ')) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.sp')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi="stackPointer" value="' + esc(uarch.abi.stackPointer) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.fp')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi="framePointer" value="' + esc(uarch.abi.framePointer) + '" /></div>' +
							'<div class="field"><label class="field__label">' + esc(t('hw.abi.lr')) + '</label><input class="ctrl-input ctrl-input--mono" data-abi="linkRegister" value="' + esc(uarch.abi.linkRegister) + '" /></div>' +
							'<div class="field field--span2"><label class="field__label">' + esc(t('hw.notes')) + '</label><input class="ctrl-input" data-abi="notes" value="' + esc(uarch.abi.notes) + '" /></div>' +
						'</div>' +
					'</div>' +
				'</div>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   TAB 2: Registers & Flags
	   ====================================================================== */
	function renderFlagRulerHTML() {
		var width = Math.max(8, Math.min(64, Number(state.isa.hardware.dataWidth) || 32));
		var byBit = {};
		(state.isa.flags || []).forEach(function (f) {
			var b = Number(f.bit);
			if (!byBit[b]) byBit[b] = [];
			byBit[b].push(f);
		});
		var cells = [];
		for (var bit = width - 1; bit >= 0; bit--) {
			var list = byBit[bit] || [];
			var cls = 'flag-bit';
			var label = '·';
			var title = 'Bit ' + bit + ' (click to add flag)';
			if (list.length > 1) {
				cls += ' is-conflict';
				label = list.map(function (x) { return x.name; }).join('/');
				title = 'CONFLICT on bit ' + bit + ': ' + label;
			} else if (list.length === 1) {
				cls += list[0].register === 'STATUS' ? ' is-status' : ' is-used';
				label = list[0].name || ('F' + bit);
				title = label + ' (' + (list[0].register || 'FLAGS') + ' bit ' + bit + ', reset=' + list[0].resetValue + ')';
			}
			cells.push(
				'<button type="button" class="' + cls + '" data-action="click-flag-bit" data-bit="' + bit + '" title="' + esc(title) + '">' +
					'<span class="flag-bit__num">' + bit + '</span>' +
					'<span class="flag-bit__name">' + esc(label) + '</span>' +
				'</button>'
			);
		}
		return '<div class="flag-ruler">' + cells.join('') + '</div>';
	}

	function renderRegistersTab() {
		var panel = document.getElementById('panel-registers');
		if (!panel) return;
		var isa = state.isa;
		var banks = isa.registerBanks || [];
		var bank = banks.find(function (b) { return b.id === state.selectedBankId; }) || banks[0] || null;
		if (bank) state.selectedBankId = bank.id;

		var bankListHTML = banks.map(function (b) {
			var active = bank && b.id === bank.id;
			return '<button type="button" class="side-item' + (active ? ' is-active' : '') + '" data-action="select-bank" data-id="' + esc(b.id) + '">' +
				'<div class="side-item__main">' +
					'<span class="side-item__title">' + esc(b.name || b.id) + '</span>' +
					'<span class="side-item__sub mono">' + esc(b.kind) + ' · ' + esc(b.bitWidth) + 'b</span>' +
				'</div>' +
				'<span class="badge">' + (b.registers ? b.registers.length : 0) + '</span>' +
			'</button>';
		}).join('');

		var bankDetailHTML = bank
			? '<div class="card card--accent">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(bank.kind) + ' // ' + esc(bank.bitWidth) + '-BIT BANK</span>' +
						'<h2 class="card__title">' + esc(bank.name) + '</h2>' +
					'</div>' +
					'<div class="card__actions">' +
						'<button type="button" class="btn btn--sm btn--accent" data-action="add-reg">' + esc(t('reg.add')) + '</button>' +
						'<button type="button" class="btn btn--sm btn--danger" data-action="del-bank" data-id="' + esc(bank.id) + '">' + esc(t('cmn.delete')) + '</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body stack">' +
					'<div class="field-grid">' +
						'<div class="field"><label class="field__label">' + esc(t('cmn.name')) + '</label><input class="ctrl-input" data-bank-prop="name" value="' + esc(bank.name) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('reg.bank.kind')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full mono" data-bank-chg="kind">' +
								['GPR', 'FPR', 'CR', 'KR', 'SPECIAL'].map(function (k) {
									return '<option value="' + k + '"' + (bank.kind === k ? ' selected' : '') + '>' + k + '</option>';
								}).join('') +
							'</select></div>' +
						'<div class="field"><label class="field__label">' + esc(t('reg.bank.width')) + '</label><input type="number" class="ctrl-input ctrl-input--mono" data-bank-num="bitWidth" value="' + esc(bank.bitWidth) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('reg.bank.priv')) + '</label><input class="ctrl-input mono" data-bank-prop="minPrivilege" value="' + esc(bank.minPrivilege || '') + '" placeholder="user / kernel" /></div>' +
					'</div>' +

					/* Quick Generate N Registers Strip */
					'<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line);background:var(--paper-1);">' +
						'<span class="mono" style="font-size:11px;font-weight:700;color:var(--ink-2);">QUICK GEN:</span>' +
						'<input id="reg-gen-prefix" class="ctrl-input ctrl-input--mono" style="width:70px" value="' + (bank.kind === 'FPR' ? 'f' : 'r') + '" placeholder="' + esc(t('reg.gen.prefix')) + '" />' +
						'<input id="reg-gen-count" type="number" min="1" max="128" class="ctrl-input ctrl-input--mono" style="width:74px" value="16" placeholder="' + esc(t('reg.gen.count')) + '" />' +
						'<button type="button" class="btn btn--sm" data-action="gen-regs">' + esc(t('reg.gen.btn')) + '</button>' +
					'</div>' +

					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th style="width:62px">' + esc(t('reg.idx')) + '</th>' +
							'<th style="width:100px">' + esc(t('cmn.name')) + '</th>' +
							'<th>' + esc(t('reg.aliases')) + '</th>' +
							'<th style="width:78px">' + esc(t('reg.zero')) + '</th>' +
							'<th>' + esc(t('reg.role')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(bank.registers.length ? bank.registers.map(function (r, idx) {
							return '<tr>' +
								'<td><input type="number" class="cell-input mono" data-reg-num="' + idx + '.index" value="' + esc(r.index) + '" /></td>' +
								'<td><input class="cell-input mono" data-reg="' + idx + '.name" value="' + esc(r.name) + '" /></td>' +
								'<td><input class="cell-input mono" data-reg-csv="' + idx + '.aliases" value="' + esc((r.aliases || []).join(', ')) + '" /></td>' +
								'<td style="text-align:center"><input type="checkbox" class="cell-check" data-reg-bool="' + idx + '.hardwiredZero"' + (r.hardwiredZero ? ' checked' : '') + ' /></td>' +
								'<td><input class="cell-input mono" data-reg="' + idx + '.role" value="' + esc(r.role) + '" /></td>' +
								'<td><input class="cell-input" data-reg="' + idx + '.description" value="' + esc(r.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-reg" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:14px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>'
			: '<div class="empty-state">' + esc(t('cmn.empty')) + '</div>';

		panel.innerHTML = '<div class="stack">' +
			'<div class="split-layout">' +
				'<div class="side-list">' +
					'<div class="side-list__head">' +
						'<div style="display:flex;justify-content:space-between;align-items:center;">' +
							'<strong class="mono" style="font-size:11px;letter-spacing:0.08em;">' + esc(t('reg.banks.kicker')) + '</strong>' +
							'<button type="button" class="btn btn--xs btn--accent" data-action="add-bank">' + esc(t('reg.banks.add')) + '</button>' +
						'</div>' +
					'</div>' +
					'<div class="side-list__scroll">' + bankListHTML + '</div>' +
				'</div>' +
				bankDetailHTML +
			'</div>' +

			/* Flags & Status Bit-Grid Card */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('flag.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('flag.title')) + '</h2>' +
					'</div>' +
					'<div class="card__actions">' +
						'<span class="mono" style="font-size:10.5px;color:var(--ink-3);">' + esc(t('flag.hint')) + '</span>' +
						'<button type="button" class="btn btn--sm btn--accent" data-action="add-flag">' + esc(t('flag.add')) + '</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body">' +
					'<div id="flag-ruler-wrap">' + renderFlagRulerHTML() + '</div>' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th style="width:66px">' + esc(t('flag.bit')) + '</th>' +
							'<th style="width:110px">' + esc(t('cmn.name')) + '</th>' +
							'<th style="width:110px">' + esc(t('flag.reg')) + '</th>' +
							'<th style="width:76px">' + esc(t('flag.reset')) + '</th>' +
							'<th style="width:92px">' + esc(t('flag.access')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(isa.flags.length ? isa.flags.map(function (fl, idx) {
							return '<tr>' +
								'<td><input type="number" min="0" max="63" class="cell-input mono" data-flag-num="' + idx + '.bit" value="' + esc(fl.bit) + '" /></td>' +
								'<td><input class="cell-input mono" data-flag="' + idx + '.name" value="' + esc(fl.name) + '" /></td>' +
								'<td><select class="cell-select mono" data-flag-chg="' + idx + '.register">' +
									['FLAGS', 'STATUS'].map(function (rg) {
										return '<option value="' + rg + '"' + (fl.register === rg ? ' selected' : '') + '>' + rg + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><select class="cell-select mono" data-flag-num-chg="' + idx + '.resetValue">' +
									'<option value="0"' + (Number(fl.resetValue) === 0 ? ' selected' : '') + '>0</option>' +
									'<option value="1"' + (Number(fl.resetValue) === 1 ? ' selected' : '') + '>1</option>' +
								'</select></td>' +
								'<td><select class="cell-select mono" data-flag-chg="' + idx + '.access">' +
									['RW', 'RO', 'W1C'].map(function (ac) {
										return '<option value="' + ac + '"' + (fl.access === ac ? ' selected' : '') + '>' + ac + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><input class="cell-input" data-flag="' + idx + '.description" value="' + esc(fl.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-flag" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   TAB 3: Encoding Fields, Prefixes & Format Templates
	   ====================================================================== */
	function renderEncodingTab() {
		var panel = document.getElementById('panel-encoding');
		if (!panel) return;
		var isa = state.isa;
		var isFixed = isa.meta.encodingMode === 'fixed';
		var formats = isa.formats || [];
		var fmt = formats.find(function (f) { return f.id === state.selectedFormatId; }) || formats[0] || null;
		if (fmt) state.selectedFormatId = fmt.id;

		var fieldKinds = ['opcode', 'sub_opcode', 'reg', 'imm_u', 'imm_s', 'addr', 'offset_s', 'scale', 'const', 'pad'];
		var bankOpts = '<option value="">—</option>' + (isa.registerBanks || []).map(function (b) {
			return '<option value="' + esc(b.id) + '">' + esc(b.name + ' (' + b.kind + ')') + '</option>';
		}).join('');

		var fmtListHTML = formats.map(function (f) {
			var active = fmt && f.id === fmt.id;
			return '<button type="button" class="side-item' + (active ? ' is-active' : '') + '" data-action="select-format" data-id="' + esc(f.id) + '">' +
				'<div class="side-item__main">' +
					'<span class="side-item__title">' + esc(f.name) + '</span>' +
					'<span class="side-item__sub">' + esc(f.description || (f.slots.length + ' slots')) + '</span>' +
				'</div>' +
				'<span class="badge">' + f.slots.length + '</span>' +
			'</button>';
		}).join('');

		var fieldCodeOpts = function (selectedCode) {
			var opts = (isa.fields || []).map(function (fl) {
				return '<option value="' + esc(fl.code) + '"' + (fl.code === selectedCode ? ' selected' : '') + '>' + esc(fl.code + ' (' + fl.bits + 'b · ' + fl.kind + ')') + '</option>';
			});
			opts.push('<option value="CONST"' + (selectedCode === 'CONST' ? ' selected' : '') + '>CONST (literal)</option>');
			if (selectedCode && selectedCode !== 'CONST' && !(isa.fields || []).some(function (fl) { return fl.code === selectedCode; })) {
				opts.unshift('<option value="' + esc(selectedCode) + '" selected>' + esc(selectedCode) + '</option>');
			}
			return opts.join('');
		};

		var fmtDetailHTML = fmt
			? '<div class="card card--accent">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">TEMPLATE // ' + (isFixed ? 'FIXED BIT-SLICES' : 'VARIABLE STREAM') + '</span>' +
						'<h2 class="card__title">' + esc(fmt.name) + '</h2>' +
					'</div>' +
					'<div class="card__actions">' +
						'<button type="button" class="btn btn--sm btn--accent" data-action="add-slot">' + esc(t('enc.fmt.addSlot')) + '</button>' +
						'<button type="button" class="btn btn--sm btn--danger" data-action="del-format" data-id="' + esc(fmt.id) + '">' + esc(t('cmn.delete')) + '</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body stack">' +
					'<div id="fmt-bit-diagram">' + renderBitDiagramHTML(isa, fmt, true) + '</div>' +
					'<div class="grid-2">' +
						'<div class="field"><label class="field__label">' + esc(t('cmn.name')) + '</label><input class="ctrl-input mono" data-fmt-prop="name" value="' + esc(fmt.name) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('cmn.desc')) + '</label><input class="ctrl-input" data-fmt-prop="description" value="' + esc(fmt.description) + '" /></div>' +
					'</div>' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th>#</th>' +
							'<th>' + esc(t('enc.fmt.field')) + '</th>' +
							'<th>' + esc(t('enc.fmt.label')) + '</th>' +
							(isFixed
								? '<th style="width:66px">' + esc(t('enc.fmt.msb')) + '</th><th style="width:66px">' + esc(t('enc.fmt.lsb')) + '</th>'
								: '<th style="width:70px">' + esc(t('cmn.bits')) + '</th>') +
							'<th>' + esc(t('enc.fmt.fixedVal')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(fmt.slots.length ? fmt.slots.map(function (sl, idx) {
							var fDef = (isa.fields || []).find(function (f) { return f.code === sl.fieldCode; });
							var wBits = isFixed
								? ((Number(sl.msb) || 0) - (Number(sl.lsb) || 0) + 1)
								: (sl.bits || (fDef ? fDef.bits : 4));
							return '<tr>' +
								'<td class="mono" style="color:var(--ink-3);width:28px;">' + idx + '</td>' +
								'<td><select class="cell-select mono" data-slot-chg="' + idx + '.fieldCode">' + fieldCodeOpts(sl.fieldCode) + '</select></td>' +
								'<td><input class="cell-input mono" data-slot="' + idx + '.label" value="' + esc(sl.label || '') + '" placeholder="' + esc(sl.fieldCode) + '" /></td>' +
								(isFixed
									? '<td><input type="number" min="0" max="63" class="cell-input mono" data-slot-num="' + idx + '.msb" value="' + esc(sl.msb !== undefined ? sl.msb : 0) + '" /></td>' +
									  '<td><input type="number" min="0" max="63" class="cell-input mono" data-slot-num="' + idx + '.lsb" value="' + esc(sl.lsb !== undefined ? sl.lsb : 0) + '" /></td>'
									: '<td><input type="number" min="1" max="64" class="cell-input mono" data-slot-num="' + idx + '.bits" value="' + esc(wBits) + '" /></td>') +
								'<td><input class="cell-input mono" data-slot="' + idx + '.fixedValue" value="' + esc(sl.fixedValue !== null && sl.fixedValue !== undefined ? sl.fixedValue : '') + '" placeholder="e.g. 0x0 / 000" /></td>' +
								'<td style="white-space:nowrap;width:96px">' +
									'<button type="button" class="btn btn--xs btn--ghost" data-action="move-slot" data-idx="' + idx + '" data-dir="-1">↑</button>' +
									'<button type="button" class="btn btn--xs btn--ghost" data-action="move-slot" data-idx="' + idx + '" data-dir="1">↓</button>' +
									'<button type="button" class="btn btn--xs btn--danger" data-action="del-slot" data-idx="' + idx + '">✕</button>' +
								'</td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>'
			: '<div class="empty-state">' + esc(t('cmn.empty')) + '</div>';

		panel.innerHTML = '<div class="stack">' +
			/* Format Templates Section (Top for immediate blueprint visibility) */
			'<div class="split-layout">' +
				'<div class="side-list">' +
					'<div class="side-list__head">' +
						'<div style="display:flex;justify-content:space-between;align-items:center;">' +
							'<strong class="mono" style="font-size:11px;letter-spacing:0.08em;">' + esc(t('enc.fmt.kicker')) + '</strong>' +
							'<button type="button" class="btn btn--xs btn--accent" data-action="add-format">' + esc(t('enc.fmt.add')) + '</button>' +
						'</div>' +
					'</div>' +
					'<div class="side-list__scroll">' + fmtListHTML + '</div>' +
				'</div>' +
				fmtDetailHTML +
			'</div>' +

			/* Encoding Field Dictionary */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('enc.fields.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('enc.fields.title')) + '</h2>' +
					'</div>' +
					'<button type="button" class="btn btn--sm btn--accent" data-action="add-field">' + esc(t('enc.fields.add')) + '</button>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th style="width:86px">' + esc(t('enc.fields.code')) + '</th>' +
							'<th>' + esc(t('cmn.name')) + '</th>' +
							'<th style="width:66px">' + esc(t('cmn.bits')) + '</th>' +
							'<th style="width:120px">' + esc(t('enc.fields.kind')) + '</th>' +
							'<th style="width:150px">' + esc(t('enc.fields.bank')) + '</th>' +
							'<th style="width:84px">' + esc(t('enc.fields.def')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(isa.fields.length ? isa.fields.map(function (fl, idx) {
							var bOpts = '<option value="">—</option>' + (isa.registerBanks || []).map(function (b) {
								return '<option value="' + esc(b.id) + '"' + (fl.bankId === b.id ? ' selected' : '') + '>' + esc(b.name) + '</option>';
							}).join('');
							return '<tr>' +
								'<td><input class="cell-input mono" data-field="' + idx + '.code" value="' + esc(fl.code) + '" /></td>' +
								'<td><input class="cell-input" data-field="' + idx + '.name" value="' + esc(fl.name) + '" /></td>' +
								'<td><input type="number" min="1" max="64" class="cell-input mono" data-field-num="' + idx + '.bits" value="' + esc(fl.bits) + '" /></td>' +
								'<td><select class="cell-select mono" data-field-chg="' + idx + '.kind">' +
									fieldKinds.map(function (k) {
										return '<option value="' + k + '"' + (fl.kind === k ? ' selected' : '') + '>' + k + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><select class="cell-select mono" data-field-chg="' + idx + '.bankId">' + bOpts + '</select></td>' +
								'<td><input class="cell-input mono" data-field="' + idx + '.defaultValue" value="' + esc(fl.defaultValue !== undefined && fl.defaultValue !== null ? fl.defaultValue : '') + '" /></td>' +
								'<td><input class="cell-input" data-field="' + idx + '.description" value="' + esc(fl.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-field" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="8" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>' +

			/* Prefix Table */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('enc.prefix.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('enc.prefix.title')) + '</h2>' +
					'</div>' +
					'<button type="button" class="btn btn--sm btn--accent" data-action="add-prefix">' + esc(t('enc.prefix.add')) + '</button>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="table-wrap"><table class="data-table">' +
						'<thead><tr>' +
							'<th style="width:100px">' + esc(t('cmn.name')) + '</th>' +
							'<th style="width:94px">' + esc(t('enc.prefix.byte')) + '</th>' +
							'<th style="width:116px">' + esc(t('cmn.type')) + '</th>' +
							'<th>' + esc(t('enc.prefix.extends')) + '</th>' +
							'<th style="width:82px">' + esc(t('enc.prefix.extra')) + '</th>' +
							'<th>' + esc(t('cmn.desc')) + '</th>' +
							'<th></th>' +
						'</tr></thead><tbody>' +
						(isa.prefixes.length ? isa.prefixes.map(function (px, idx) {
							return '<tr>' +
								'<td><input class="cell-input mono" data-prefix="' + idx + '.name" value="' + esc(px.name) + '" /></td>' +
								'<td><input class="cell-input mono" data-prefix-hex="' + idx + '.byteValue" value="' + esc(fmtHex(px.byteValue, 2)) + '" /></td>' +
								'<td><select class="cell-select mono" data-prefix-chg="' + idx + '.kind">' +
									['rex', 'lock', 'extension', 'length', 'other'].map(function (k) {
										return '<option value="' + k + '"' + (px.kind === k ? ' selected' : '') + '>' + k + '</option>';
									}).join('') +
								'</select></td>' +
								'<td><input class="cell-input mono" data-prefix-csv="' + idx + '.extendsFields" value="' + esc((px.extendsFields || []).join(', ')) + '" placeholder="DRG, SR1, SR2" /></td>' +
								'<td><input type="number" min="0" max="8" class="cell-input mono" data-prefix-num="' + idx + '.extraBits" value="' + esc(px.extraBits || 0) + '" /></td>' +
								'<td><input class="cell-input" data-prefix="' + idx + '.description" value="' + esc(px.description) + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-prefix" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') : '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--ink-3);">' + esc(t('cmn.empty')) + '</td></tr>') +
						'</tbody></table></div>' +
				'</div>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   TAB 4: Instructions & Operators (Master-Detail)
	   ====================================================================== */
	function getInstIssueLevel(instId) {
		if (!state.audit) return null;
		var hasErr = (state.audit.errors || []).some(function (i) { return i.targetType === 'instruction' && i.targetId === instId; });
		if (hasErr) return 'err';
		var hasWarn = (state.audit.warnings || []).some(function (i) { return i.targetType === 'instruction' && i.targetId === instId; });
		if (hasWarn) return 'warn';
		return null;
	}

	function renderInstructionsTab() {
		var panel = document.getElementById('panel-instructions');
		if (!panel) return;
		var isa = state.isa;
		var allInsts = isa.instructions || [];
		var isFixed = isa.meta.encodingMode === 'fixed';

		var categories = [];
		allInsts.forEach(function (ins) {
			var c = ins.category || 'general';
			if (categories.indexOf(c) < 0) categories.push(c);
		});

		var q = state.instSearch.trim().toLowerCase();
		var filtered = allInsts.filter(function (ins) {
			if (state.instCategory !== '__ALL__' && (ins.category || 'general') !== state.instCategory) return false;
			if (!q) return true;
			var hay = [
				ins.mnemonic, ins.category, ins.description, ins.rtl, ins.asmTemplate,
				ins.opcode !== null && ins.opcode !== undefined ? fmtHex(ins.opcode, 2) : '',
				ins.subOpcode !== null && ins.subOpcode !== undefined ? fmtHex(ins.subOpcode, 2) : ''
			].join(' ').toLowerCase();
			return hay.indexOf(q) >= 0;
		});

		var inst = allInsts.find(function (x) { return x.id === state.selectedInstId; }) || filtered[0] || allInsts[0] || null;
		if (inst) state.selectedInstId = inst.id;

		var catChipsHTML = '<button type="button" class="chip' + (state.instCategory === '__ALL__' ? ' is-active' : '') + '" data-action="filter-cat" data-cat="__ALL__">' + esc(t('cmn.all')) + ' (' + allInsts.length + ')</button>' +
			categories.map(function (c) {
				return '<button type="button" class="chip' + (state.instCategory === c ? ' is-active' : '') + '" data-action="filter-cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
			}).join('');

		var listHTML = filtered.length ? filtered.map(function (ins) {
			var active = inst && ins.id === inst.id;
			var lvl = getInstIssueLevel(ins.id);
			var fmtObj = (isa.formats || []).find(function (f) { return f.id === ins.formatId; });
			var opStr = ins.opcode !== null && ins.opcode !== undefined ? fmtHex(ins.opcode, 2) : '—';
			if (ins.subOpcode !== null && ins.subOpcode !== undefined) opStr += '/' + fmtHex(ins.subOpcode, 2);
			return '<button type="button" class="side-item' + (active ? ' is-active' : '') + '" data-action="select-inst" data-id="' + esc(ins.id) + '">' +
				'<div class="side-item__main">' +
					'<span class="side-item__title">' +
						(lvl ? '<span class="status-dot status-dot--' + lvl + '"></span>' : '') +
						esc(ins.mnemonic || 'UNNAMED') +
					'</span>' +
					'<span class="side-item__sub">' + esc(ins.asmTemplate || ins.description || ins.category) + '</span>' +
				'</div>' +
				'<div class="side-item__meta">' +
					'<span class="badge">' + esc(opStr) + '</span>' +
					'<span class="badge">' + esc(ins.customSlots ? 'CUSTOM' : (fmtObj ? fmtObj.name : '?')) + '</span>' +
				'</div>' +
			'</button>';
		}).join('') : '<div class="empty-state" style="margin:10px;">' + esc(t('cmn.empty')) + '</div>';

		var detailHTML = '';
		if (!inst) {
			detailHTML = '<div class="empty-state">' + esc(t('inst.selectPrompt')) + '</div>';
		} else {
			var activeSlots = Schema.getInstructionSlots(isa, inst) || [];
			var fixedBitSlots = activeSlots.filter(function (sl, idx) {
				var fDef = (isa.fields || []).find(function (f) { return f.code === sl.fieldCode; });
				var kind = fDef ? fDef.kind : (sl.fieldCode === 'CONST' ? 'const' : '');
				return kind === 'sub_opcode' || kind === 'const' || (sl.label && /funct/i.test(sl.label));
			});
			var fbKeys = Object.keys(inst.fixedBits || {});
			var fbEntriesMap = {};
			fixedBitSlots.forEach(function (sl) {
				var hasCode = sl.fieldCode && inst.fixedBits && Object.prototype.hasOwnProperty.call(inst.fixedBits, sl.fieldCode);
				var hasLabel = sl.label && inst.fixedBits && Object.prototype.hasOwnProperty.call(inst.fixedBits, sl.label);
				var key = hasCode ? sl.fieldCode : (hasLabel ? sl.label : (sl.fieldCode || sl.label));
				if (key) fbEntriesMap[key] = (inst.fixedBits && inst.fixedBits[key] !== undefined) ? inst.fixedBits[key] : (sl.fixedValue !== undefined && sl.fixedValue !== null ? sl.fixedValue : '');
			});
			fbKeys.forEach(function (k) {
				fbEntriesMap[k] = inst.fixedBits[k];
			});

			var fixedBitsHTML = '';
			var allFbKeys = Object.keys(fbEntriesMap);
			if (isFixed || allFbKeys.length > 0) {
				fixedBitsHTML = '<div class="field field--full">' +
					'<label class="field__label">' + esc(t('inst.fixedBits')) +
						'<button type="button" class="btn btn--xs" data-action="add-fixedbit">+ Key</button>' +
					'</label>' +
					'<div class="field-grid">' +
						(allFbKeys.length ? allFbKeys.map(function (k) {
							return '<div class="field" style="flex-direction:row;align-items:center;gap:6px;">' +
								'<span class="badge mono">' + esc(k) + '</span>' +
								'<input class="ctrl-input ctrl-input--mono" data-inst-fb="' + esc(k) + '" value="' + esc(fbEntriesMap[k]) + '" placeholder="0x0 / 0b000" />' +
								'<button type="button" class="btn btn--xs btn--ghost" data-action="del-fixedbit" data-key="' + esc(k) + '">✕</button>' +
							'</div>';
						}).join('') : '<span class="mono" style="font-size:11px;color:var(--ink-3);">' + esc(t('cmn.none')) + '</span>') +
					'</div>' +
				'</div>';
			}

			var customSlotsHTML = '';
			if (Array.isArray(inst.customSlots)) {
				var fieldCodeOpts = function (sel) {
					var opts = (isa.fields || []).map(function (fl) {
						return '<option value="' + esc(fl.code) + '"' + (fl.code === sel ? ' selected' : '') + '>' + esc(fl.code + ' (' + fl.bits + 'b)') + '</option>';
					});
					opts.push('<option value="CONST"' + (sel === 'CONST' ? ' selected' : '') + '>CONST</option>');
					return opts.join('');
				};
				customSlotsHTML = '<div class="field field--full">' +
					'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
						'<label class="field__label">CUSTOM SLOTS</label>' +
						'<button type="button" class="btn btn--xs" data-action="add-cslot">' + esc(t('enc.fmt.addSlot')) + '</button>' +
					'</div>' +
					'<div class="table-wrap"><table class="data-table"><thead><tr>' +
						'<th>Field</th><th>Label</th>' +
						(isFixed ? '<th>MSB</th><th>LSB</th>' : '<th>Bits</th>') +
						'<th>FixedVal</th><th></th></tr></thead><tbody>' +
						inst.customSlots.map(function (sl, idx) {
							return '<tr>' +
								'<td><select class="cell-select mono" data-cslot-chg="' + idx + '.fieldCode">' + fieldCodeOpts(sl.fieldCode) + '</select></td>' +
								'<td><input class="cell-input mono" data-cslot="' + idx + '.label" value="' + esc(sl.label || '') + '" /></td>' +
								(isFixed
									? '<td><input type="number" class="cell-input mono" data-cslot-num="' + idx + '.msb" value="' + esc(sl.msb || 0) + '" /></td>' +
									  '<td><input type="number" class="cell-input mono" data-cslot-num="' + idx + '.lsb" value="' + esc(sl.lsb || 0) + '" /></td>'
									: '<td><input type="number" class="cell-input mono" data-cslot-num="' + idx + '.bits" value="' + esc(sl.bits || 4) + '" /></td>') +
								'<td><input class="cell-input mono" data-cslot="' + idx + '.fixedValue" value="' + esc(sl.fixedValue !== null && sl.fixedValue !== undefined ? sl.fixedValue : '') + '" /></td>' +
								'<td><button type="button" class="btn btn--xs btn--danger" data-action="del-cslot" data-idx="' + idx + '">✕</button></td>' +
							'</tr>';
						}).join('') +
					'</tbody></table></div>' +
				'</div>';
			}

			var allowedPrefixPills = (isa.prefixes || []).length
				? (isa.prefixes || []).map(function (px) {
					var checked = (inst.allowedPrefixes || []).indexOf(px.name) >= 0 || (inst.allowedPrefixes || []).indexOf(px.id) >= 0;
					return '<label class="check-pill' + (checked ? ' is-checked' : '') + '">' +
						'<input type="checkbox" data-inst-prefix="' + esc(px.name) + '"' + (checked ? ' checked' : '') + ' />' +
						'<span>' + esc(px.name + ' (' + fmtHex(px.byteValue, 2) + ')') + '</span>' +
					'</label>';
				}).join('')
				: '<span class="mono" style="font-size:11px;color:var(--ink-3);">' + esc(t('cmn.none')) + '</span>';

			var flagPills = (isa.flags || []).length
				? (isa.flags || []).map(function (fl) {
					var checked = (inst.modifyFlags || []).indexOf(fl.name) >= 0;
					return '<label class="check-pill' + (checked ? ' is-checked' : '') + '">' +
						'<input type="checkbox" data-inst-flag="' + esc(fl.name) + '"' + (checked ? ' checked' : '') + ' />' +
						'<span>' + esc(fl.name) + '</span>' +
					'</label>';
				}).join('')
				: '<span class="mono" style="font-size:11px;color:var(--ink-3);">' + esc(t('cmn.none')) + '</span>';

			detailHTML = '<div class="card card--accent">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc((inst.category || 'GENERAL').toUpperCase() + ' // ' + t('inst.diagram')) + '</span>' +
						'<h2 class="card__title mono">' + esc(inst.mnemonic || 'UNNAMED') + '</h2>' +
					'</div>' +
					'<div class="card__actions">' +
						'<button type="button" class="btn btn--sm" data-action="dup-inst">' + esc(t('cmn.duplicate')) + '</button>' +
						'<button type="button" class="btn btn--sm btn--danger" data-action="del-inst">' + esc(t('cmn.delete')) + '</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body stack">' +
					'<div id="inst-bit-diagram">' + renderBitDiagramHTML(isa, inst, false) + '</div>' +

					'<div class="field-grid">' +
						'<div class="field"><label class="field__label">' + esc(t('inst.mnemonic')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst="mnemonic" value="' + esc(inst.mnemonic) + '" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.category')) + '</label><input class="ctrl-input ctrl-input--mono" list="cat-datalist" data-inst="category" value="' + esc(inst.category) + '" />' +
							'<datalist id="cat-datalist">' +
								['alu', 'arithmetic', 'logic', 'memory', 'branch', 'jump', 'control', 'system', 'io', 'fpu', 'stack', 'data'].map(function (c) { return '<option value="' + c + '"></option>'; }).join('') +
							'</datalist></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.format')) + '</label>' +
							'<select class="ctrl-select ctrl-select--full mono" data-inst-chg="formatId"' + (Array.isArray(inst.customSlots) ? ' disabled' : '') + '>' +
								(isa.formats || []).map(function (f) {
									return '<option value="' + esc(f.id) + '"' + (inst.formatId === f.id ? ' selected' : '') + '>' + esc(f.name) + '</option>';
								}).join('') +
							'</select></div>' +
						'<div class="field" style="justify-content:flex-end;">' +
							'<label class="check-pill' + (Array.isArray(inst.customSlots) ? ' is-checked' : '') + '">' +
								'<input type="checkbox" data-action="toggle-custom-slots"' + (Array.isArray(inst.customSlots) ? ' checked' : '') + ' />' +
								'<span>' + esc(t('inst.customSlots')) + '</span>' +
							'</label></div>' +

						'<div class="field"><label class="field__label">' + esc(t('inst.opcode')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst-hex="opcode" value="' + esc(inst.opcode !== null && inst.opcode !== undefined ? fmtHex(inst.opcode, 2) : '') + '" placeholder="0x00" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.subOpcode')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst-hex="subOpcode" value="' + esc(inst.subOpcode !== null && inst.subOpcode !== undefined ? fmtHex(inst.subOpcode, 2) : '') + '" placeholder="—" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.priv')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst="minPrivilege" value="' + esc(inst.minPrivilege || '') + '" placeholder="user / kernel" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.cop')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst="coprocessor" value="' + esc(inst.coprocessor || '') + '" placeholder="CPU / FPU" /></div>' +
						'<div class="field"><label class="field__label">' + esc(t('inst.cycles')) + '</label><input type="number" min="1" class="ctrl-input ctrl-input--mono" data-inst-num="cycles" value="' + esc(inst.cycles || 1) + '" /></div>' +

						fixedBitsHTML +
						customSlotsHTML +

						'<div class="field field--full"><label class="field__label">' + esc(t('inst.prefixes')) + '</label><div class="check-pills">' + allowedPrefixPills + '</div></div>' +
						'<div class="field field--full"><label class="field__label">' + esc(t('inst.flags')) + '</label><div class="check-pills">' + flagPills + '</div></div>' +
						'<div class="field field--full"><label class="field__label">' + esc(t('inst.asmTpl')) + '</label><input class="ctrl-input ctrl-input--mono" data-inst="asmTemplate" value="' + esc(inst.asmTemplate || '') + '" placeholder="{mnemonic} {rd}, {rs1}, {rs2}" /></div>' +
						'<div class="field field--full"><label class="field__label">' + esc(t('inst.rtl')) + '</label><textarea class="ctrl-textarea ctrl-textarea--mono" rows="2" data-inst="rtl" placeholder="GPR[rd] = GPR[rs1] + GPR[rs2]">' + esc(inst.rtl || '') + '</textarea></div>' +
						'<div class="field field--full"><label class="field__label">' + esc(t('cmn.desc')) + '</label><input class="ctrl-input" data-inst="description" value="' + esc(inst.description || '') + '" /></div>' +
					'</div>' +
				'</div>' +
			'</div>';
		}

		panel.innerHTML = '<div class="split-layout split-layout--inst">' +
			'<div class="side-list">' +
				'<div class="side-list__head">' +
					'<div style="display:flex;gap:6px;">' +
						'<input id="inst-search-input" class="ctrl-input ctrl-input--mono" value="' + esc(state.instSearch) + '" placeholder="' + esc(t('inst.search')) + '" />' +
						'<button type="button" class="btn btn--sm btn--accent" data-action="new-inst">' + esc(t('inst.new')) + '</button>' +
					'</div>' +
					'<div class="chip-row">' + catChipsHTML + '</div>' +
				'</div>' +
				'<div class="side-list__scroll">' + listHTML + '</div>' +
			'</div>' +
			detailHTML +
		'</div>';
	}

	/* ========================================================================
	   TAB 5: Opcode Matrix Heatmap & Rule Auditor
	   ====================================================================== */
	function renderMatrixTab() {
		var panel = document.getElementById('panel-matrix');
		if (!panel) return;
		var isa = state.isa;
		var audit = state.audit || { errors: [], warnings: [], info: [], summary: {}, opcodeMatrix: [] };
		var summary = audit.summary || {};
		var matrix = audit.opcodeMatrix || [];

		var totalCells = matrix.length || Math.min(256, Math.pow(2, Math.min(8, Number(isa.hardware.opcodeBits) || 8)));
		var cols = totalCells >= 128 ? 16 : (totalCells >= 32 ? 8 : 4);
		var rows = Math.ceil(totalCells / cols);

		/* Category color index mapping */
		var catIndex = {};
		var catList = [];
		(isa.instructions || []).forEach(function (ins) {
			var c = ins.category || 'general';
			if (catIndex[c] === undefined) {
				catIndex[c] = catList.length % 6;
				catList.push(c);
			}
		});

		var gridStyle = 'grid-template-columns: 36px repeat(' + cols + ', minmax(40px, 1fr));';
		var gridCells = ['<div class="opcode-grid__hdr">HEX</div>'];
		for (var c = 0; c < cols; c++) {
			gridCells.push('<div class="opcode-grid__hdr">_' + c.toString(16).toUpperCase() + '</div>');
		}

		for (var r = 0; r < rows; r++) {
			gridCells.push('<div class="opcode-grid__hdr">' + (r * cols).toString(16).toUpperCase().padStart(2, '0') + '</div>');
			for (var col = 0; col < cols; col++) {
				var op = r * cols + col;
				if (op >= totalCells) {
					gridCells.push('<div class="opcode-cell is-empty"></div>');
					continue;
				}
				var cell = matrix[op] || { opcode: op, hex: fmtHex(op, 2), instructions: [], hasSubOpcodes: false, hasConflict: false, primaryCategory: null };
				var count = cell.instructions ? cell.instructions.length : 0;
				var cls = 'opcode-cell';
				if (count === 0) {
					cls += ' is-empty';
				} else {
					var tint = catIndex[cell.primaryCategory || (cell.instructions[0] && cell.instructions[0].category) || 'general'] || 0;
					cls += ' cat-tint-' + tint;
				}
				if (cell.hasConflict) cls += ' is-conflict';
				if (state.selectedMatrixOpcode === op) cls += ' is-selected';

				var labelHtml = '';
				if (count === 0) {
					labelHtml = '<span class="opcode-cell__mnem">·</span>';
				} else if (count === 1) {
					labelHtml = '<span class="opcode-cell__mnem">' + esc(cell.instructions[0].mnemonic) + '</span>';
				} else {
					labelHtml = '<span class="opcode-cell__mnem">' + esc(cell.instructions[0].mnemonic) + '</span>' +
						'<span class="opcode-cell__badge">SUB (' + count + ')</span>';
				}

				var titleStr = cell.hex + (count ? ': ' + cell.instructions.map(function (x) { return x.mnemonic; }).join(', ') : ' (empty — click to create)');
				gridCells.push(
					'<button type="button" class="' + cls + '" data-action="matrix-cell" data-opcode="' + op + '" title="' + esc(titleStr) + '">' +
						'<span class="opcode-cell__hex">' + esc(op.toString(16).toUpperCase().padStart(2, '0')) + '</span>' +
						labelHtml +
					'</button>'
				);
			}
		}

		/* Drilldown Panel if a multi-instruction opcode cell is selected */
		var drillHTML = '';
		if (state.selectedMatrixOpcode !== null && matrix[state.selectedMatrixOpcode]) {
			var selCell = matrix[state.selectedMatrixOpcode];
			if (selCell.instructions && selCell.instructions.length > 0) {
				drillHTML = '<div class="drilldown-box">' +
					'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">' +
						'<div><strong class="mono">' + esc(t('matrix.drillTitle')) + ' · ' + esc(selCell.hex) + '</strong> <span class="badge">' + selCell.instructions.length + '</span></div>' +
						'<div style="display:flex;gap:6px;">' +
							'<button type="button" class="btn btn--xs btn--accent" data-action="quick-create-op" data-opcode="' + selCell.opcode + '">' + esc(t('matrix.addSub')) + '</button>' +
							'<button type="button" class="btn btn--xs btn--ghost" data-action="close-drill">✕</button>' +
						'</div>' +
					'</div>' +
					'<div class="table-wrap"><table class="data-table"><thead><tr><th>Mnemonic</th><th>Category</th><th>Sub-Opcode</th><th>Format / Fixed</th><th></th></tr></thead><tbody>' +
					selCell.instructions.map(function (entry) {
						var fullInst = (isa.instructions || []).find(function (x) { return x.id === entry.id; }) || entry;
						var fmtObj = (isa.formats || []).find(function (f) { return f.id === fullInst.formatId; });
						var fbSummary = fullInst.fixedBits ? Object.keys(fullInst.fixedBits).map(function (k) { return k + '=' + fullInst.fixedBits[k]; }).join(', ') : '';
						return '<tr>' +
							'<td class="mono" style="font-weight:700">' + esc(fullInst.mnemonic) + '</td>' +
							'<td class="mono">' + esc(fullInst.category || '—') + '</td>' +
							'<td class="mono">' + esc(fullInst.subOpcode !== null && fullInst.subOpcode !== undefined ? fmtHex(fullInst.subOpcode, 2) : '—') + '</td>' +
							'<td class="mono">' + esc((fmtObj ? fmtObj.name : 'CUSTOM') + (fbSummary ? ' · ' + fbSummary : '')) + '</td>' +
							'<td style="text-align:right"><button type="button" class="btn btn--xs" data-action="jump-inst" data-id="' + esc(fullInst.id) + '">' + esc(t('matrix.openInst')) + '</button></td>' +
						'</tr>';
					}).join('') +
					'</tbody></table></div>' +
				'</div>';
			}
		}

		/* Auditor Diagnostics */
		var allIssues = [].concat(audit.errors || [], audit.warnings || [], audit.info || []);
		var filteredIssues = allIssues.filter(function (iss) {
			if (state.auditFilter === 'error') return iss.severity === 'error';
			if (state.auditFilter === 'warning') return iss.severity === 'warning';
			return true;
		});

		var isEn = I18n && I18n.lang === 'en';
		var issuesHTML = filteredIssues.length
			? '<div class="issue-list">' + filteredIssues.map(function (iss) {
				var msg = isEn ? (iss.messageEn || iss.message) : (iss.message || iss.messageEn);
				var badgeCls = iss.severity === 'error' ? 'badge--err' : (iss.severity === 'warning' ? 'badge--warn' : 'badge--info');
				return '<div class="issue-item issue-item--' + esc(iss.severity) + '" data-action="jump-issue" data-target-type="' + esc(iss.targetType || '') + '" data-target-id="' + esc(iss.targetId || '') + '">' +
					'<span class="badge ' + badgeCls + '">' + esc(String(iss.severity || 'info').toUpperCase()) + '</span>' +
					'<div class="issue-item__text"><span class="issue-item__code">[' + esc(iss.code || 'RULE') + ']</span>' + esc(msg) + '</div>' +
					'<span class="badge">' + esc(iss.targetType || 'isa') + '</span>' +
					'<button type="button" class="btn btn--xs">' + esc(t('audit.jump')) + '</button>' +
				'</div>';
			}).join('') + '</div>'
			: '<div class="empty-state" style="color:var(--green);border-color:var(--green);background:var(--green-soft);">✓ ' + esc(t('audit.clean')) + '</div>';

		var covPct = summary.opcodeCoverage !== undefined
			? Number(summary.opcodeCoverage || 0).toFixed(1)
			: '0.0';

		var legendHTML = catList.map(function (c) {
			return '<span class="bit-legend__item"><span class="bit-legend__swatch cat-tint-' + catIndex[c] + '"></span>' + esc(c) + '</span>';
		}).join('');

		panel.innerHTML = '<div class="stack">' +
			/* KPI Strip */
			'<div class="kpi-strip">' +
				'<div class="kpi-box ' + ((summary.errorCount || 0) > 0 ? 'kpi-box--err' : 'kpi-box--ok') + '">' +
					'<div class="kpi-box__label">' + esc(t('audit.errors')) + '</div>' +
					'<div class="kpi-box__value">' + (summary.errorCount || 0) + '</div>' +
				'</div>' +
				'<div class="kpi-box ' + ((summary.warningCount || 0) > 0 ? 'kpi-box--warn' : 'kpi-box--ok') + '">' +
					'<div class="kpi-box__label">' + esc(t('audit.warnings')) + '</div>' +
					'<div class="kpi-box__value">' + (summary.warningCount || 0) + '</div>' +
				'</div>' +
				'<div class="kpi-box kpi-box--accent">' +
					'<div class="kpi-box__label">' + esc(t('audit.instCount')) + '</div>' +
					'<div class="kpi-box__value">' + (summary.instructionCount !== undefined ? summary.instructionCount : isa.instructions.length) + '</div>' +
				'</div>' +
				'<div class="kpi-box">' +
					'<div class="kpi-box__label">' + esc(t('audit.coverage')) + '</div>' +
					'<div class="kpi-box__value">' + covPct + '% <span style="font-size:12px;font-weight:400;color:var(--ink-3);">(' + (summary.uniqueOpcodes || 0) + '/' + (summary.maxOpcodes || totalCells) + ')</span></div>' +
				'</div>' +
			'</div>' +

			/* Matrix Card */
			'<div class="card card--accent">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('matrix.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('matrix.title')) + '</h2>' +
					'</div>' +
					'<span class="mono" style="font-size:10.5px;color:var(--ink-3);">' + esc(t('matrix.hint')) + '</span>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="matrix-scroll"><div class="opcode-grid" style="' + gridStyle + '">' + gridCells.join('') + '</div></div>' +
					(legendHTML ? '<div class="bit-legend">' + legendHTML + '</div>' : '') +
					drillHTML +
				'</div>' +
			'</div>' +

			/* Auditor Diagnostics Card */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('audit.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('audit.title')) + '</h2>' +
					'</div>' +
					'<div class="chip-row">' +
						'<button type="button" class="chip' + (state.auditFilter === 'all' ? ' is-active' : '') + '" data-action="audit-filter" data-filter="all">' + esc(t('cmn.all')) + ' (' + allIssues.length + ')</button>' +
						'<button type="button" class="chip' + (state.auditFilter === 'error' ? ' is-active' : '') + '" data-action="audit-filter" data-filter="error">Errors (' + (audit.errors ? audit.errors.length : 0) + ')</button>' +
						'<button type="button" class="chip' + (state.auditFilter === 'warning' ? ' is-active' : '') + '" data-action="audit-filter" data-filter="warning">Warnings (' + (audit.warnings ? audit.warnings.length : 0) + ')</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body">' + issuesHTML + '</div>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   TAB 6: Bidirectional Live Codec Sandbox & Multi-Format Exporter
	   ====================================================================== */
	function buildSampleAssembly(isa) {
		var name = String((isa && isa.meta && isa.meta.name) || '').toLowerCase();
		if (Presets && typeof Presets.getSampleAsm === 'function') {
			var matchedId = null;
			if (name.indexOf('rv32') >= 0) matchedId = 'rv32-mini';
			else if (name.indexOf('toy') >= 0) matchedId = 'toy-16';
			else if (name.indexOf('hayneko') >= 0) matchedId = 'hayneko-arch32s';
			if (matchedId) {
				var presetSample = Presets.getSampleAsm(matchedId);
				if (presetSample && presetSample.trim()) return presetSample;
			}
		}
		var gprBank = (isa.registerBanks || []).find(function (b) { return b.kind === 'GPR'; }) || (isa.registerBanks || [])[0];
		var regs = (gprBank && gprBank.registers) ? gprBank.registers : [];
		var r1 = regs[1] ? regs[1].name : 'r1';
		var r2 = regs[2] ? regs[2].name : 'r2';
		var r3 = regs[3] ? regs[3].name : 'r3';
		var r0 = regs[0] ? regs[0].name : 'r0';

		var hasMnem = function (m) {
			return (isa.instructions || []).some(function (i) { return String(i.mnemonic).toUpperCase() === m; });
		};

		if (name.indexOf('rv32') >= 0 && hasMnem('ADDI') && hasMnem('ADD')) {
			var lines = [
				'; RV32-Mini Sample Program',
				'ADDI ' + r1 + ', ' + r0 + ', 10',
				'ADDI ' + r2 + ', ' + r0 + ', 20',
				'ADD ' + r3 + ', ' + r1 + ', ' + r2
			];
			if (hasMnem('SUB')) lines.push('SUB ' + r1 + ', ' + r3 + ', ' + r2);
			return lines.join('\n');
		}
		if (name.indexOf('toy') >= 0 && hasMnem('LDI') && hasMnem('ADD')) {
			var tLines = [
				'; Toy-16 Sample Program',
				'LDI ' + r1 + ', 5',
				'LDI ' + r2 + ', 7',
				'ADD ' + r3 + ', ' + r1 + ', ' + r2
			];
			if (hasMnem('HALT')) tLines.push('HALT');
			else if (hasMnem('NOP')) tLines.push('NOP');
			return tLines.join('\n');
		}
		if (name.indexOf('hayneko') >= 0) {
			var hLines = ['; Hayneko_Arch32S Sample Program'];
			if (hasMnem('MOVI')) {
				hLines.push('MOVI ' + r1 + ', 0x2A');
				hLines.push('MOVI ' + r2 + ', 0x10');
			}
			if (hasMnem('ADD')) hLines.push('ADD ' + r3 + ', ' + r1 + ', ' + r2);
			if (hasMnem('MOV') && regs.length > 18) hLines.push('MOV ' + regs[18].name + ', ' + r3);
			if (hasMnem('NOP')) hLines.push('NOP');
			if (hLines.length > 1) return hLines.join('\n');
		}

		/* Generic fallback: derive from first 4 instructions' asmTemplate */
		var out = ['; ' + (isa.meta.name || 'Custom ISA') + ' Sample'];
		(isa.instructions || []).slice(0, 4).forEach(function (ins) {
			if (ins.asmTemplate) {
				var line = ins.asmTemplate
					.replace(/\{mnemonic\}/gi, ins.mnemonic)
					.replace(/\{(rd|drg|dst|r_d)\}/gi, r3)
					.replace(/\{(rs1|sr1|src1|rs)\}/gi, r1)
					.replace(/\{(rs2|sr2|src2|rt)\}/gi, r2)
					.replace(/\{[^}]*imm[^}]*\}/gi, '8')
					.replace(/\{[^}]*off[^}]*\}/gi, '4')
					.replace(/\{[^}]*addr[^}]*\}/gi, '0x10')
					.replace(/\{[^}]+\}/g, '1');
				out.push(line);
			} else {
				out.push(ins.mnemonic);
			}
		});
		return out.join('\n');
	}

	function runAssemble(silent) {
		if (!Codec || typeof Codec.assembleProgram !== 'function') return;
		try {
			state.asmResult = Codec.assembleProgram(state.isa, state.asmText || '');
			if (state.asmResult && state.asmResult.hex && !state.hexInput) {
				state.hexInput = state.asmResult.hex;
				runDisassemble(true);
			}
		} catch (e) {
			state.asmResult = { ok: false, lines: [], bytes: [], hex: '', errors: [String(e)] };
		}
		if (!silent) updateCodecDOM();
	}

	function runDisassemble(silent) {
		if (!Codec || typeof Codec.disassembleBytes !== 'function') return;
		try {
			state.disasmResult = Codec.disassembleBytes(state.isa, state.hexInput || '');
		} catch (e) {
			state.disasmResult = { ok: false, items: [], errors: [String(e)] };
		}
		if (!silent) updateCodecDOM();
	}

	function renderCodecSegmentsHTML(segments) {
		if (!segments || !segments.length) return '';
		return '<div class="bit-diagram__strip" style="margin-top:6px;">' + segments.map(function (seg) {
			var kind = seg.kind || 'const';
			var val = seg.hexStr || seg.bitStr || (seg.rawValue !== undefined ? String(seg.rawValue) : '');
			return '<div class="bit-seg bit-seg--' + esc(kind) + '" style="flex:' + Math.max(1, seg.bits || 4) + ' 1 44px;padding:3px 4px;">' +
				'<span class="bit-seg__code" style="font-size:10.5px;">' + esc(seg.label || seg.fieldCode || kind) + '</span>' +
				'<span class="bit-seg__val" style="font-size:9.5px;">' + esc(val) + '</span>' +
			'</div>';
		}).join('') + '</div>';
	}

	function renderAsmOutputHTML() {
		var res = state.asmResult;
		if (!res) return '<div class="empty-state" style="padding:12px;">—</div>';
		var lines = res.lines || [];
		var rows = lines.map(function (ln) {
			var srcText = (ln.text || ln.source || ln.mnemonic || '').trim();
			if (ln.ok === false || ln.error) {
				return '<div class="codec-row codec-row--err">' +
					'<div class="codec-row__top"><span class="codec-row__asm">' + esc(srcText) + '</span><span class="badge badge--err">ERROR</span></div>' +
					'<div class="mono" style="font-size:11px;color:var(--red);">' + esc(ln.error || 'Assembly failed') + '</div>' +
				'</div>';
			}
			var pxBadges = (ln.prefixesUsed && ln.prefixesUsed.length)
				? ln.prefixesUsed.map(function (p) { return '<span class="badge badge--warn">PREFIX: ' + esc(p) + '</span>'; }).join(' ')
				: '';
			var pcBadge = ln.pc !== undefined ? '<span class="badge mono" style="margin-right:6px;">+' + esc(fmtHex(ln.pc, 2)) + '</span>' : '';
			return '<div class="codec-row">' +
				'<div class="codec-row__top">' +
					'<div>' + pcBadge + '<span class="codec-row__asm">' + esc(srcText) + '</span></div>' +
					'<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
						pxBadges +
						'<span class="codec-row__hex">' + esc(ln.hex || '') + '</span>' +
					'</div>' +
				'</div>' +
				(ln.binary ? '<div class="mono" style="font-size:10px;color:var(--ink-3);word-break:break-all;">BIN: ' + esc(ln.binary) + '</div>' : '') +
				renderCodecSegmentsHTML(ln.segments) +
			'</div>';
		}).join('');

		var ribbon = res.hex
			? '<div class="hex-ribbon">' +
				'<span class="hex-ribbon__bytes">' + esc(res.hex) + '</span>' +
				'<div style="display:flex;gap:6px;">' +
					'<button type="button" class="btn btn--xs" style="color:var(--plate-ink);border-color:rgba(255,255,255,0.3);background:transparent;" data-action="copy-asm-hex">' + esc(t('codec.asm.copyHex')) + '</button>' +
					'<button type="button" class="btn btn--xs btn--accent" data-action="send-to-disasm">' + esc(t('codec.asm.send')) + '</button>' +
				'</div>' +
			'</div>'
			: '';

		return ribbon + '<div class="codec-results">' + (rows || '<div class="empty-state" style="padding:12px;">' + esc(t('cmn.empty')) + '</div>') + '</div>';
	}

	function renderDisasmOutputHTML() {
		var res = state.disasmResult;
		if (!res) return '<div class="empty-state" style="padding:12px;">—</div>';
		var items = res.items || [];
		var errs = (res.errors || []).map(function (e) {
			return '<div class="codec-row codec-row--err"><span class="mono" style="font-size:11px;color:var(--red);">⚠ ' + esc(typeof e === 'string' ? e : (e.error || JSON.stringify(e))) + '</span></div>';
		}).join('');

		var rows = items.map(function (it) {
			var fieldPills = (it.fields || []).map(function (f) {
				return '<span class="badge">' + esc(f.label + '=' + (f.formatted !== undefined ? f.formatted : f.value)) + '</span>';
			}).join(' ');
			return '<div class="codec-row">' +
				'<div class="codec-row__top">' +
					'<div><span class="badge mono" style="margin-right:6px;">+' + esc(fmtHex(it.offset || 0, 2)) + '</span><span class="codec-row__asm">' + esc(it.asm || it.mnemonic || '???') + '</span></div>' +
					'<span class="codec-row__hex">' + esc(it.rawHex || '') + '</span>' +
				'</div>' +
				(fieldPills ? '<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">' + fieldPills + '</div>' : '') +
				renderCodecSegmentsHTML(it.segments) +
				(it.rtl ? '<div class="codec-row__rtl">RTL: ' + esc(it.rtl) + '</div>' : '') +
			'</div>';
		}).join('');

		return '<div class="codec-results">' + errs + (rows || '<div class="empty-state" style="padding:12px;">' + esc(t('cmn.empty')) + '</div>') + '</div>';
	}

	function updateCodecDOM() {
		var asmOut = document.getElementById('codec-asm-out');
		if (asmOut) asmOut.innerHTML = renderAsmOutputHTML();
		var disOut = document.getElementById('codec-dis-out');
		if (disOut) disOut.innerHTML = renderDisasmOutputHTML();
	}

	function getExportCatalog() {
		if (Exporters && typeof Exporters.formats === 'function') {
			var list = Exporters.formats();
			if (Array.isArray(list) && list.length) return list;
		}
		return [
			{ id: 'sv', label: 'SystemVerilog (.sv)', ext: '.sv' },
			{ id: 'rdl', label: 'SystemRDL 2.0 (.rdl)', ext: '.rdl' },
			{ id: 'sleigh', label: 'Ghidra SLEIGH (.slaspec)', ext: '.slaspec' },
			{ id: 'json', label: 'Canonical JSON (.json)', ext: '.json' },
			{ id: 'hayneko', label: 'Hayneko JSON (.json)', ext: '.json' },
			{ id: 'md', label: 'Markdown Spec (.md)', ext: '.md' }
		];
	}

	function generateExportCode(formatId) {
		if (!Exporters) return '// Exporters module not loaded';
		try {
			if (typeof Exporters.exportFormat === 'function') {
				var res = Exporters.exportFormat(state.isa, formatId);
				if (typeof res === 'string') return res;
				if (res && typeof res.content === 'string') return res.content;
			}
			switch (formatId) {
				case 'sv': case 'systemverilog': return Exporters.toSystemVerilog(state.isa);
				case 'rdl': case 'systemrdl': return Exporters.toSystemRDL(state.isa);
				case 'sleigh': return Exporters.toSleigh(state.isa);
				case 'json': case 'canonical': return Exporters.toCanonicalJSON(state.isa);
				case 'hayneko': return Exporters.toHaynekoJSON(state.isa);
				case 'md': case 'markdown': return Exporters.toMarkdownSpec(state.isa);
			}
		} catch (e) {
			return '// Export error: ' + String(e);
		}
		return '';
	}

	function getExportExt(fmtObj) {
		if (fmtObj && fmtObj.ext) return fmtObj.ext.charAt(0) === '.' ? fmtObj.ext : '.' + fmtObj.ext;
		var map = { sv: '.sv', systemverilog: '.sv', rdl: '.rdl', systemrdl: '.rdl', sleigh: '.slaspec', json: '.json', canonical: '.json', hayneko: '.hayneko.json', md: '.md', markdown: '.md' };
		return map[fmtObj.id] || '.txt';
	}

	function getExportDescKey(formatId) {
		var id = String(formatId || '').toLowerCase();
		if (id.indexOf('sv') >= 0 || id.indexOf('verilog') >= 0) return 'exp.desc.sv';
		if (id.indexOf('rdl') >= 0) return 'exp.desc.rdl';
		if (id.indexOf('sleigh') >= 0) return 'exp.desc.sleigh';
		if (id.indexOf('hayneko') >= 0) return 'exp.desc.hayneko';
		if (id.indexOf('md') >= 0 || id.indexOf('mark') >= 0) return 'exp.desc.md';
		return 'exp.desc.json';
	}

	function renderSandboxTab() {
		var panel = document.getElementById('panel-sandbox');
		if (!panel) return;
		if (!state.asmResult) runAssemble(true);
		if (state.hexInput && !state.disasmResult) runDisassemble(true);

		var formats = getExportCatalog();
		if (!formats.some(function (f) { return f.id === state.exportFormat; })) {
			state.exportFormat = formats[0].id;
		}
		var codeText = generateExportCode(state.exportFormat);
		var lineCount = codeText.split('\n').length;
		var gutterLines = [];
		for (var i = 1; i <= lineCount; i++) gutterLines.push(String(i));

		var curFmtMeta = formats.find(function (f) { return f.id === state.exportFormat; }) || formats[0];
		var exportTabsHTML = formats.map(function (f) {
			var active = f.id === state.exportFormat;
			var tabLabel = f.label || (f.name ? (f.name + (f.ext ? ' (.' + String(f.ext).replace(/^\./, '') + ')' : '')) : f.id);
			return '<button type="button" class="chip' + (active ? ' is-active' : '') + '" data-action="select-export" data-fmt="' + esc(f.id) + '">' + esc(tabLabel) + '</button>';
		}).join('');
		var expBannerBadge = (curFmtMeta && curFmtMeta.badge) ? '<span class="badge badge--mode" style="margin-right:8px;">' + esc(curFmtMeta.badge) + '</span>' : '';

		panel.innerHTML = '<div class="stack">' +
			/* Top Half: Bidirectional Codec Sandbox */
			'<div class="grid-2">' +
				'<div class="card card--accent">' +
					'<div class="card__head">' +
						'<div class="card__title-wrap">' +
							'<span class="card__kicker">' + esc(t('codec.asm.kicker')) + '</span>' +
							'<h2 class="card__title">' + esc(t('codec.asm.title')) + '</h2>' +
						'</div>' +
						'<div class="card__actions">' +
							'<button type="button" class="btn btn--xs" data-action="load-asm-sample">' + esc(t('codec.asm.sample')) + '</button>' +
							'<button type="button" class="btn btn--xs btn--accent" data-action="run-asm">' + esc(t('codec.asm.run')) + '</button>' +
						'</div>' +
					'</div>' +
					'<div class="card__body">' +
						'<textarea id="codec-asm-input" class="codec-editor" spellcheck="false">' + esc(state.asmText) + '</textarea>' +
						'<div id="codec-asm-out">' + renderAsmOutputHTML() + '</div>' +
					'</div>' +
				'</div>' +

				'<div class="card card--accent">' +
					'<div class="card__head">' +
						'<div class="card__title-wrap">' +
							'<span class="card__kicker">' + esc(t('codec.dis.kicker')) + '</span>' +
							'<h2 class="card__title">' + esc(t('codec.dis.title')) + '</h2>' +
						'</div>' +
						'<div class="card__actions">' +
							'<button type="button" class="btn btn--xs btn--accent" data-action="run-disasm">' + esc(t('codec.dis.run')) + '</button>' +
						'</div>' +
					'</div>' +
					'<div class="card__body">' +
						'<textarea id="codec-hex-input" class="codec-editor" spellcheck="false" placeholder="' + esc(t('codec.dis.placeholder')) + '">' + esc(state.hexInput) + '</textarea>' +
						'<div id="codec-dis-out">' + renderDisasmOutputHTML() + '</div>' +
					'</div>' +
				'</div>' +
			'</div>' +

			/* Bottom Half: Multi-Format Standard Exporter */
			'<div class="card">' +
				'<div class="card__head">' +
					'<div class="card__title-wrap">' +
						'<span class="card__kicker">' + esc(t('exp.kicker')) + '</span>' +
						'<h2 class="card__title">' + esc(t('exp.title')) + '</h2>' +
					'</div>' +
					'<div class="card__actions">' +
						'<button type="button" class="btn btn--sm" data-action="copy-export">' + esc(t('cmn.copy')) + '</button>' +
						'<button type="button" class="btn btn--sm btn--accent" data-action="download-export">' + esc(t('cmn.download')) + '</button>' +
						'<button type="button" class="btn btn--sm" data-action="download-all">' + esc(t('cmn.downloadAll')) + '</button>' +
					'</div>' +
				'</div>' +
				'<div class="card__body">' +
					'<div class="export-tabs">' + exportTabsHTML + '</div>' +
					'<div class="export-banner">' +
						'<span>' + expBannerBadge + esc(t(getExportDescKey(state.exportFormat))) + '</span>' +
						'<span class="badge mono">' + lineCount + ' lines · ' + fmtBytes(codeText.length) + '</span>' +
					'</div>' +
					'<div class="code-viewer">' +
						'<div class="code-viewer__gutter">' + gutterLines.join('\n') + '</div>' +
						'<pre class="code-viewer__code" id="export-code-pre">' + esc(codeText) + '</pre>' +
					'</div>' +
				'</div>' +
			'</div>' +
		'</div>';
	}

	/* ========================================================================
	   Quick-Create Instruction Modal (from Opcode Matrix empty cell)
	   ====================================================================== */
	function openQuickCreateModal(opcodeVal) {
		var backdrop = document.getElementById('modal-backdrop');
		var folio = document.getElementById('modal-folio');
		var title = document.getElementById('modal-title');
		var body = document.getElementById('modal-body');
		var foot = document.getElementById('modal-foot');
		if (!backdrop || !body || !foot) return;

		folio.textContent = 'QUICK CREATE // OPCODE ' + fmtHex(opcodeVal, 2);
		title.textContent = t('matrix.quickCreate');

		var fmtOpts = (state.isa.formats || []).map(function (f) {
			return '<option value="' + esc(f.id) + '">' + esc(f.name) + '</option>';
		}).join('');

		body.innerHTML = '<div class="field-grid">' +
			'<div class="field"><label class="field__label">' + esc(t('inst.mnemonic')) + '</label><input id="qc-mnem" class="ctrl-input ctrl-input--mono" value="OP_' + opcodeVal.toString(16).toUpperCase().padStart(2, '0') + '" /></div>' +
			'<div class="field"><label class="field__label">' + esc(t('inst.opcode')) + '</label><input id="qc-opcode" class="ctrl-input ctrl-input--mono" value="' + esc(fmtHex(opcodeVal, 2)) + '" /></div>' +
			'<div class="field"><label class="field__label">' + esc(t('inst.category')) + '</label><input id="qc-cat" class="ctrl-input ctrl-input--mono" value="alu" /></div>' +
			'<div class="field"><label class="field__label">' + esc(t('inst.format')) + '</label><select id="qc-fmt" class="ctrl-select ctrl-select--full mono">' + fmtOpts + '</select></div>' +
			'<div class="field field--full"><label class="field__label">' + esc(t('cmn.desc')) + '</label><input id="qc-desc" class="ctrl-input" value="" placeholder="Custom instruction" /></div>' +
		'</div>';

		foot.innerHTML = '<button type="button" class="btn btn--sm" id="qc-cancel">' + esc(t('cmn.cancel')) + '</button>' +
			'<button type="button" class="btn btn--sm btn--accent" id="qc-submit">' + esc(t('cmn.create')) + '</button>';

		backdrop.hidden = false;
		var mnemInput = document.getElementById('qc-mnem');
		if (mnemInput) { mnemInput.focus(); mnemInput.select(); }

		document.getElementById('qc-cancel').onclick = closeModal;
		document.getElementById('qc-submit').onclick = function () {
			var mnem = (document.getElementById('qc-mnem').value || 'NEW_OP').trim().toUpperCase();
			var op = parseNum(document.getElementById('qc-opcode').value, opcodeVal);
			var cat = (document.getElementById('qc-cat').value || 'alu').trim();
			var fmtId = document.getElementById('qc-fmt').value || (state.isa.formats[0] ? state.isa.formats[0].id : '');
			var desc = (document.getElementById('qc-desc').value || '').trim();
			var newInst = {
				id: makeUid('inst'),
				mnemonic: mnem,
				category: cat,
				formatId: fmtId,
				customSlots: null,
				opcode: op,
				subOpcode: null,
				fixedBits: {},
				allowedPrefixes: [],
				modifyFlags: [],
				minPrivilege: '',
				coprocessor: '',
				cycles: 1,
				rtl: '',
				asmTemplate: '{mnemonic}',
				description: desc
			};
			state.isa.instructions.push(newInst);
			state.selectedInstId = newInst.id;
			saveProjectImmediate();
			refreshAudit();
			closeModal();
			showToast(t('notice.created', { mnem: mnem }), 'ok');
			switchTab('instructions');
		};
	}

	function closeModal() {
		var backdrop = document.getElementById('modal-backdrop');
		if (backdrop) backdrop.hidden = true;
	}

	/* ========================================================================
	   Import JSON (Canonical OR Hayneko Arch32S v1/v2)
	   ====================================================================== */
	function handleImportJSONText(text, filename) {
		try {
			var obj = JSON.parse(text);
			var imported = null;
			if (HaynekoIO && typeof HaynekoIO.isHaynekoJSON === 'function' && HaynekoIO.isHaynekoJSON(obj)) {
				imported = HaynekoIO.importHaynekoJSON(obj);
			} else {
				imported = normalizeISA(obj);
			}
			setISA(imported, true);
			showToast(t('notice.imported', { name: imported.meta.name || filename || 'JSON' }), 'ok');
		} catch (e) {
			showToast(t('notice.importErr', { err: e.message || String(e) }), 'err');
		}
	}

	function readImportedFile(file) {
		if (!file) return;
		var reader = new FileReader();
		reader.onload = function () {
			handleImportJSONText(String(reader.result || ''), file.name);
		};
		reader.readAsText(file);
	}

	/* ========================================================================
	   Global & Delegated Event Wiring
	   ====================================================================== */
	function bindGlobalEvents() {
		/* Tab Rail */
		document.getElementById('tab-rail').addEventListener('click', function (e) {
			var btn = e.target.closest('.tab-btn');
			if (!btn) return;
			switchTab(btn.getAttribute('data-tab'));
		});

		/* Masthead Name Input */
		document.getElementById('isa-name-input').addEventListener('input', function (e) {
			state.isa.meta.name = e.target.value;
			saveProject();
			if (state.activeTab === 'hardware') {
				var hwName = document.querySelector('[data-hw-meta="name"]');
				if (hwName) hwName.value = e.target.value;
			}
		});

		/* Preset Selector */
		document.getElementById('preset-select').addEventListener('change', function (e) {
			var val = e.target.value;
			if (val === '__blank_fixed') {
				state.currentPresetId = val;
				setISA(Schema.createBlankISA('fixed'), true);
				showToast(t('notice.presetLoaded', { name: 'Blank Fixed 32b' }), 'ok');
			} else if (val === '__blank_variable') {
				state.currentPresetId = val;
				setISA(Schema.createBlankISA('variable'), true);
				showToast(t('notice.presetLoaded', { name: 'Blank Variable Byte' }), 'ok');
			} else if (Presets && typeof Presets.get === 'function') {
				state.currentPresetId = val;
				var preset = Presets.get(val);
				setISA(preset, true);
				showToast(t('notice.presetLoaded', { name: preset.meta.name }), 'ok');
			}
		});

		/* Import & Reset */
		var fileInput = document.getElementById('file-import-input');
		document.getElementById('btn-import').addEventListener('click', function () {
			fileInput.value = '';
			fileInput.click();
		});
		fileInput.addEventListener('change', function () {
			if (fileInput.files && fileInput.files[0]) readImportedFile(fileInput.files[0]);
		});

		document.getElementById('btn-reset').addEventListener('click', function () {
			var target = state.currentPresetId || 'rv32-mini';
			if (target === '__blank_fixed') setISA(Schema.createBlankISA('fixed'), true);
			else if (target === '__blank_variable') setISA(Schema.createBlankISA('variable'), true);
			else setISA(Presets.get(target), true);
			showToast(t('notice.resetDone'), 'ok');
		});

		/* Audit Pill -> Jump to Tab 5 */
		document.getElementById('audit-status-badge').addEventListener('click', function () {
			switchTab('matrix');
		});

		/* Accent Dots */
		document.querySelectorAll('.accent-dot').forEach(function (dot) {
			dot.addEventListener('click', function () {
				applyAccent(dot.getAttribute('data-accent-pick'), true);
			});
		});

		/* Theme Toggle */
		document.getElementById('btn-theme').addEventListener('click', function () {
			var cur = document.documentElement.getAttribute('data-theme') || 'light';
			applyTheme(cur === 'dark' ? 'light' : 'dark', true);
		});

		/* Language Toggle */
		document.getElementById('btn-lang').addEventListener('click', function () {
			if (!I18n) return;
			I18n.toggle();
			syncLangUI();
			renderActiveTab();
		});

		/* Modal Close */
		document.getElementById('modal-close').addEventListener('click', closeModal);
		document.getElementById('modal-backdrop').addEventListener('click', function (e) {
			if (e.target.id === 'modal-backdrop') closeModal();
		});
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape') closeModal();
		});

		/* Page-wide Drag & Drop JSON Import */
		var dragDepth = 0;
		var overlay = document.getElementById('drop-overlay');
		window.addEventListener('dragenter', function (e) {
			e.preventDefault();
			dragDepth++;
			if (overlay) overlay.hidden = false;
		});
		window.addEventListener('dragover', function (e) {
			e.preventDefault();
		});
		window.addEventListener('dragleave', function (e) {
			e.preventDefault();
			dragDepth = Math.max(0, dragDepth - 1);
			if (dragDepth === 0 && overlay) overlay.hidden = true;
		});
		window.addEventListener('drop', function (e) {
			e.preventDefault();
			dragDepth = 0;
			if (overlay) overlay.hidden = true;
			var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
			if (file) readImportedFile(file);
		});
	}

	/* ========================================================================
	   Workspace Event Delegation (All 6 Tabs)
	   ====================================================================== */
	function bindWorkspaceEvents() {
		var ws = document.getElementById('workspace');

		/* --- INPUT events (live focus-preserving edits) --- */
		ws.addEventListener('input', function (e) {
			var el = e.target;
			var isa = state.isa;

			/* Hardware Meta & Specs */
			if (el.hasAttribute('data-hw-meta')) {
				var k = el.getAttribute('data-hw-meta');
				isa.meta[k] = el.value;
				if (k === 'name') syncMasthead();
				saveProject();
				return;
			}
			if (el.hasAttribute('data-hw-num')) {
				var hk = el.getAttribute('data-hw-num');
				isa.hardware[hk] = Math.max(1, parseNum(el.value, isa.hardware[hk]));
				if (hk === 'addressWidth') {
					var sp = fmtBytes(Math.pow(2, isa.hardware.addressWidth));
					var hint = document.getElementById('hw-addr-hint');
					var badge = document.getElementById('hw-space-badge');
					if (hint) hint.textContent = sp;
					if (badge) badge.textContent = t('hw.addrSpace') + ': ' + sp;
				}
				syncMasthead();
				refreshAudit();
				saveProject();
				return;
			}

			/* Memory Map */
			if (el.hasAttribute('data-mem') || el.hasAttribute('data-mem-hex')) {
				var isHex = el.hasAttribute('data-mem-hex');
				var parts = el.getAttribute(isHex ? 'data-mem-hex' : 'data-mem').split('.');
				var row = isa.memoryMap[Number(parts[0])];
				if (row) {
					row[parts[1]] = isHex ? parseNum(el.value, row[parts[1]]) : el.value;
					var bar = document.getElementById('mem-map-bar');
					if (bar) bar.innerHTML = renderMemBarHTML();
					refreshAudit();
					saveProject();
				}
				return;
			}

			/* I/O Ports */
			if (el.hasAttribute('data-port') || el.hasAttribute('data-port-hex') || el.hasAttribute('data-port-num')) {
				var pAttr = el.hasAttribute('data-port-hex') ? 'data-port-hex' : (el.hasAttribute('data-port-num') ? 'data-port-num' : 'data-port');
				var pp = el.getAttribute(pAttr).split('.');
				var port = isa.ioPorts[Number(pp[0])];
				if (port) {
					port[pp[1]] = pAttr === 'data-port' ? el.value : parseNum(el.value, port[pp[1]]);
					refreshAudit();
					saveProject();
				}
				return;
			}

			/* Privilege Modes */
			if (el.hasAttribute('data-priv') || el.hasAttribute('data-priv-num')) {
				var pvAttr = el.hasAttribute('data-priv-num') ? 'data-priv-num' : 'data-priv';
				var pvp = el.getAttribute(pvAttr).split('.');
				var pm = isa.privilegeModes[Number(pvp[0])];
				if (pm) {
					pm[pvp[1]] = pvAttr === 'data-priv-num' ? parseNum(el.value, pm[pvp[1]]) : el.value;
					saveProject();
				}
				return;
			}

			/* Interrupts */
			if (el.hasAttribute('data-irq') || el.hasAttribute('data-irq-hex')) {
				var iqAttr = el.hasAttribute('data-irq-hex') ? 'data-irq-hex' : 'data-irq';
				var iqp = el.getAttribute(iqAttr).split('.');
				var iv = isa.interrupts[Number(iqp[0])];
				if (iv) {
					iv[iqp[1]] = iqAttr === 'data-irq-hex' ? parseNum(el.value, iv[iqp[1]]) : el.value;
					saveProject();
				}
				return;
			}

			/* Pipeline Stages */
			if (el.hasAttribute('data-stage')) {
				var sp = el.getAttribute('data-stage').split('.');
				var st = isa.microarch.pipelineStages[Number(sp[0])];
				if (st) {
					st[sp[1]] = el.value;
					var pw = document.getElementById('pipeline-bar-wrap');
					if (pw) pw.innerHTML = renderPipelineBarHTML();
					saveProject();
				}
				return;
			}

			/* Coprocessors, Cache, VM, ABI */
			if (el.hasAttribute('data-cop')) {
				var cp = el.getAttribute('data-cop').split('.');
				if (isa.microarch.coprocessors[Number(cp[0])]) {
					isa.microarch.coprocessors[Number(cp[0])][cp[1]] = el.value;
					saveProject();
				}
				return;
			}
			if (el.hasAttribute('data-cache') || el.hasAttribute('data-cache-num')) {
				var cNum = el.hasAttribute('data-cache-num');
				var ck = el.getAttribute(cNum ? 'data-cache-num' : 'data-cache');
				isa.microarch.cache[ck] = cNum ? parseNum(el.value, 0) : el.value;
				saveProject();
				return;
			}
			if (el.hasAttribute('data-vm') || el.hasAttribute('data-vm-num')) {
				var vNum = el.hasAttribute('data-vm-num');
				var vk = el.getAttribute(vNum ? 'data-vm-num' : 'data-vm');
				isa.microarch.virtualMemory[vk] = vNum ? parseNum(el.value, 0) : el.value;
				saveProject();
				return;
			}
			if (el.hasAttribute('data-abi') || el.hasAttribute('data-abi-csv')) {
				var isCsv = el.hasAttribute('data-abi-csv');
				var ak = el.getAttribute(isCsv ? 'data-abi-csv' : 'data-abi');
				isa.microarch.abi[ak] = isCsv ? splitCsv(el.value) : el.value;
				saveProject();
				return;
			}

			/* Register Bank & Registers */
			if (el.hasAttribute('data-bank-prop') || el.hasAttribute('data-bank-num')) {
				var bNum = el.hasAttribute('data-bank-num');
				var bk = el.getAttribute(bNum ? 'data-bank-num' : 'data-bank-prop');
				var bank = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (bank) {
					bank[bk] = bNum ? parseNum(el.value, bank[bk]) : el.value;
					saveProject();
				}
				return;
			}
			if (el.hasAttribute('data-reg') || el.hasAttribute('data-reg-num') || el.hasAttribute('data-reg-csv')) {
				var rBank = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (!rBank) return;
				var rAttr = el.hasAttribute('data-reg-num') ? 'data-reg-num' : (el.hasAttribute('data-reg-csv') ? 'data-reg-csv' : 'data-reg');
				var rp = el.getAttribute(rAttr).split('.');
				var reg = rBank.registers[Number(rp[0])];
				if (reg) {
					reg[rp[1]] = rAttr === 'data-reg-num' ? parseNum(el.value, reg[rp[1]]) : (rAttr === 'data-reg-csv' ? splitCsv(el.value) : el.value);
					refreshAudit();
					saveProject();
				}
				return;
			}

			/* Flags */
			if (el.hasAttribute('data-flag') || el.hasAttribute('data-flag-num')) {
				var fNum = el.hasAttribute('data-flag-num');
				var fp = el.getAttribute(fNum ? 'data-flag-num' : 'data-flag').split('.');
				var fl = isa.flags[Number(fp[0])];
				if (fl) {
					fl[fp[1]] = fNum ? parseNum(el.value, fl[fp[1]]) : el.value;
					var fr = document.getElementById('flag-ruler-wrap');
					if (fr) fr.innerHTML = renderFlagRulerHTML();
					refreshAudit();
					saveProject();
				}
				return;
			}

			/* Encoding Fields, Prefixes, Format Props, Format Slots */
			if (el.hasAttribute('data-field') || el.hasAttribute('data-field-num')) {
				var efNum = el.hasAttribute('data-field-num');
				var efp = el.getAttribute(efNum ? 'data-field-num' : 'data-field').split('.');
				var ef = isa.fields[Number(efp[0])];
				if (ef) {
					ef[efp[1]] = efNum ? parseNum(el.value, ef[efp[1]]) : el.value;
					var curFmt = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
					var fbd = document.getElementById('fmt-bit-diagram');
					if (curFmt && fbd) fbd.innerHTML = renderBitDiagramHTML(isa, curFmt, true);
					refreshAudit();
					saveProject();
				}
				return;
			}
			if (el.hasAttribute('data-prefix') || el.hasAttribute('data-prefix-hex') || el.hasAttribute('data-prefix-num') || el.hasAttribute('data-prefix-csv')) {
				var pxAttr = el.hasAttribute('data-prefix-hex') ? 'data-prefix-hex'
					: (el.hasAttribute('data-prefix-num') ? 'data-prefix-num'
					: (el.hasAttribute('data-prefix-csv') ? 'data-prefix-csv' : 'data-prefix'));
				var pxp = el.getAttribute(pxAttr).split('.');
				var px = isa.prefixes[Number(pxp[0])];
				if (px) {
					if (pxAttr === 'data-prefix') px[pxp[1]] = el.value;
					else if (pxAttr === 'data-prefix-csv') px[pxp[1]] = splitCsv(el.value);
					else px[pxp[1]] = parseNum(el.value, px[pxp[1]]);
					refreshAudit();
					saveProject();
				}
				return;
			}
			if (el.hasAttribute('data-fmt-prop')) {
				var fm = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				if (fm) {
					fm[el.getAttribute('data-fmt-prop')] = el.value;
					saveProject();
				}
				return;
			}
			if (el.hasAttribute('data-slot') || el.hasAttribute('data-slot-num')) {
				var sNum = el.hasAttribute('data-slot-num');
				var slp = el.getAttribute(sNum ? 'data-slot-num' : 'data-slot').split('.');
				var sFm = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				var slot = sFm && sFm.slots[Number(slp[0])];
				if (slot) {
					slot[slp[1]] = sNum ? parseNum(el.value, 0) : (slp[1] === 'fixedValue' && el.value.trim() === '' ? null : el.value);
					var fbd2 = document.getElementById('fmt-bit-diagram');
					if (fbd2) fbd2.innerHTML = renderBitDiagramHTML(isa, sFm, true);
					refreshAudit();
					saveProject();
				}
				return;
			}

			/* Instructions Search & Editor */
			if (el.id === 'inst-search-input') {
				state.instSearch = el.value;
				renderInstructionsTab();
				var si = document.getElementById('inst-search-input');
				if (si) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
				return;
			}
			if (el.hasAttribute('data-inst') || el.hasAttribute('data-inst-hex') || el.hasAttribute('data-inst-num') || el.hasAttribute('data-inst-fb') || el.hasAttribute('data-cslot') || el.hasAttribute('data-cslot-num')) {
				var curInst = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (!curInst) return;
				if (el.hasAttribute('data-inst')) {
					var ik = el.getAttribute('data-inst');
					curInst[ik] = el.value;
					if (ik === 'mnemonic') {
						var cardTitle = document.querySelector('#panel-instructions .card__title');
						if (cardTitle) cardTitle.textContent = el.value || 'UNNAMED';
						var activeItemTitle = document.querySelector('#panel-instructions .side-item.is-active .side-item__title');
						if (activeItemTitle) {
							var dot = activeItemTitle.querySelector('.status-dot');
							activeItemTitle.textContent = el.value || 'UNNAMED';
							if (dot) activeItemTitle.prepend(dot);
						}
					}
				} else if (el.hasAttribute('data-inst-hex')) {
					var ihk = el.getAttribute('data-inst-hex');
					curInst[ihk] = el.value.trim() === '' ? null : parseNum(el.value, curInst[ihk]);
				} else if (el.hasAttribute('data-inst-num')) {
					curInst[el.getAttribute('data-inst-num')] = Math.max(1, parseNum(el.value, 1));
				} else if (el.hasAttribute('data-inst-fb')) {
					curInst.fixedBits = curInst.fixedBits || {};
					var fbk = el.getAttribute('data-inst-fb');
					if (el.value.trim() === '') delete curInst.fixedBits[fbk];
					else curInst.fixedBits[fbk] = el.value.trim();
				} else if (el.hasAttribute('data-cslot') || el.hasAttribute('data-cslot-num')) {
					var csNum = el.hasAttribute('data-cslot-num');
					var csp = el.getAttribute(csNum ? 'data-cslot-num' : 'data-cslot').split('.');
					var csl = curInst.customSlots && curInst.customSlots[Number(csp[0])];
					if (csl) csl[csp[1]] = csNum ? parseNum(el.value, 0) : (csp[1] === 'fixedValue' && el.value.trim() === '' ? null : el.value);
				}
				var ibd = document.getElementById('inst-bit-diagram');
				if (ibd) ibd.innerHTML = renderBitDiagramHTML(isa, curInst, false);
				refreshAudit();
				saveProject();
				return;
			}

			/* Codec Sandbox Live Input */
			if (el.id === 'codec-asm-input') {
				state.asmText = el.value;
				runAssemble(false);
				return;
			}
			if (el.id === 'codec-hex-input') {
				state.hexInput = el.value;
				runDisassemble(false);
				return;
			}
		});

		/* --- CHANGE events (selects, checkboxes, structural switches) --- */
		ws.addEventListener('change', function (e) {
			var el = e.target;
			var isa = state.isa;

			if (el.hasAttribute('data-hw-meta-change')) {
				isa.meta[el.getAttribute('data-hw-meta-change')] = el.value;
				syncMasthead();
				refreshAudit();
				saveProjectImmediate();
				renderActiveTab();
				return;
			}
			if (el.hasAttribute('data-hw-num-change')) {
				isa.hardware[el.getAttribute('data-hw-num-change')] = parseNum(el.value, 32);
				syncMasthead();
				refreshAudit();
				saveProjectImmediate();
				renderActiveTab();
				return;
			}
			if (el.hasAttribute('data-mem-chg')) {
				var mp = el.getAttribute('data-mem-chg').split('.');
				if (isa.memoryMap[Number(mp[0])]) {
					isa.memoryMap[Number(mp[0])][mp[1]] = el.value;
					var mb = document.getElementById('mem-map-bar');
					if (mb) mb.innerHTML = renderMemBarHTML();
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-port-chg')) {
				var pp = el.getAttribute('data-port-chg').split('.');
				if (isa.ioPorts[Number(pp[0])]) {
					isa.ioPorts[Number(pp[0])][pp[1]] = el.value;
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-irq-chg')) {
				var ip = el.getAttribute('data-irq-chg').split('.');
				if (isa.interrupts[Number(ip[0])]) {
					isa.interrupts[Number(ip[0])][ip[1]] = el.value;
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-uarch-bool')) {
				isa.microarch[el.getAttribute('data-uarch-bool')] = !!el.checked;
				el.closest('.check-pill').classList.toggle('is-checked', !!el.checked);
				saveProjectImmediate();
				return;
			}
			if (el.hasAttribute('data-vm-bool')) {
				isa.microarch.virtualMemory[el.getAttribute('data-vm-bool')] = !!el.checked;
				el.closest('.check-pill').classList.toggle('is-checked', !!el.checked);
				saveProjectImmediate();
				return;
			}
			if (el.hasAttribute('data-bank-chg')) {
				var bk = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (bk) {
					bk[el.getAttribute('data-bank-chg')] = el.value;
					saveProjectImmediate();
					renderRegistersTab();
				}
				return;
			}
			if (el.hasAttribute('data-reg-bool')) {
				var rb = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				var rbp = el.getAttribute('data-reg-bool').split('.');
				if (rb && rb.registers[Number(rbp[0])]) {
					rb.registers[Number(rbp[0])][rbp[1]] = !!el.checked;
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-flag-chg') || el.hasAttribute('data-flag-num-chg')) {
				var isN = el.hasAttribute('data-flag-num-chg');
				var flp = el.getAttribute(isN ? 'data-flag-num-chg' : 'data-flag-chg').split('.');
				if (isa.flags[Number(flp[0])]) {
					isa.flags[Number(flp[0])][flp[1]] = isN ? parseNum(el.value, 0) : el.value;
					var fr = document.getElementById('flag-ruler-wrap');
					if (fr) fr.innerHTML = renderFlagRulerHTML();
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-field-chg')) {
				var fcp = el.getAttribute('data-field-chg').split('.');
				if (isa.fields[Number(fcp[0])]) {
					isa.fields[Number(fcp[0])][fcp[1]] = el.value;
					refreshAudit();
					saveProjectImmediate();
					renderEncodingTab();
				}
				return;
			}
			if (el.hasAttribute('data-prefix-chg')) {
				var pcp = el.getAttribute('data-prefix-chg').split('.');
				if (isa.prefixes[Number(pcp[0])]) {
					isa.prefixes[Number(pcp[0])][pcp[1]] = el.value;
					refreshAudit();
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-slot-chg')) {
				var scp = el.getAttribute('data-slot-chg').split('.');
				var fm = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				if (fm && fm.slots[Number(scp[0])]) {
					fm.slots[Number(scp[0])][scp[1]] = el.value;
					refreshAudit();
					saveProjectImmediate();
					renderEncodingTab();
				}
				return;
			}
			if (el.hasAttribute('data-inst-chg')) {
				var ins = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (ins) {
					ins[el.getAttribute('data-inst-chg')] = el.value;
					refreshAudit();
					saveProjectImmediate();
					renderInstructionsTab();
				}
				return;
			}
			if (el.hasAttribute('data-cslot-chg')) {
				var ci = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				var cscp = el.getAttribute('data-cslot-chg').split('.');
				if (ci && ci.customSlots && ci.customSlots[Number(cscp[0])]) {
					ci.customSlots[Number(cscp[0])][cscp[1]] = el.value;
					refreshAudit();
					saveProjectImmediate();
					renderInstructionsTab();
				}
				return;
			}
			if (el.getAttribute('data-action') === 'toggle-custom-slots') {
				var ti = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (ti) {
					if (el.checked) {
						var baseSlots = Schema.getInstructionSlots(isa, ti) || [];
						ti.customSlots = JSON.parse(JSON.stringify(baseSlots));
					} else {
						ti.customSlots = null;
					}
					refreshAudit();
					saveProjectImmediate();
					renderInstructionsTab();
				}
				return;
			}
			if (el.hasAttribute('data-inst-prefix')) {
				var pi = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (pi) {
					var pName = el.getAttribute('data-inst-prefix');
					pi.allowedPrefixes = pi.allowedPrefixes || [];
					if (el.checked && pi.allowedPrefixes.indexOf(pName) < 0) pi.allowedPrefixes.push(pName);
					else if (!el.checked) pi.allowedPrefixes = pi.allowedPrefixes.filter(function (x) { return x !== pName; });
					el.closest('.check-pill').classList.toggle('is-checked', !!el.checked);
					refreshAudit();
					saveProjectImmediate();
				}
				return;
			}
			if (el.hasAttribute('data-inst-flag')) {
				var fi = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (fi) {
					var fName = el.getAttribute('data-inst-flag');
					fi.modifyFlags = fi.modifyFlags || [];
					if (el.checked && fi.modifyFlags.indexOf(fName) < 0) fi.modifyFlags.push(fName);
					else if (!el.checked) fi.modifyFlags = fi.modifyFlags.filter(function (x) { return x !== fName; });
					el.closest('.check-pill').classList.toggle('is-checked', !!el.checked);
					saveProjectImmediate();
				}
				return;
			}
		});

		/* --- CLICK events (buttons, list items, matrix cells, jumps) --- */
		ws.addEventListener('click', function (e) {
			var btn = e.target.closest('[data-action]');
			if (!btn) return;
			var act = btn.getAttribute('data-action');
			var isa = state.isa;
			var idx = Number(btn.getAttribute('data-idx'));

			/* Hardware tab actions */
			if (act === 'add-mem') {
				isa.memoryMap.push({ id: makeUid('mem'), name: 'REGION_' + isa.memoryMap.length, start: 0, size: 0x1000, type: 'RAM', access: 'RW', description: '' });
				refreshAudit(); saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-mem') { isa.memoryMap.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderHardwareTab(); return; }
			if (act === 'add-port') {
				isa.ioPorts.push({ id: makeUid('io'), address: isa.ioPorts.length, width: 8, direction: 'RW', name: 'PORT_' + isa.ioPorts.length, protocol: 'PIO', description: '' });
				refreshAudit(); saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-port') { isa.ioPorts.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderHardwareTab(); return; }
			if (act === 'add-priv') {
				isa.privilegeModes.push({ id: makeUid('priv'), level: isa.privilegeModes.length, name: 'RING' + isa.privilegeModes.length, description: '' });
				saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-priv') { isa.privilegeModes.splice(idx, 1); saveProjectImmediate(); renderHardwareTab(); return; }
			if (act === 'add-irq') {
				isa.interrupts.push({ vector: isa.interrupts.length, name: 'IRQ_' + isa.interrupts.length, kind: 'irq', returnAddr: 'next', description: '' });
				saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-irq') { isa.interrupts.splice(idx, 1); saveProjectImmediate(); renderHardwareTab(); return; }
			if (act === 'add-stage') {
				isa.microarch.pipelineStages.push({ name: 'Stage ' + (isa.microarch.pipelineStages.length + 1), abbr: 'S' + (isa.microarch.pipelineStages.length + 1), description: '' });
				saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-stage') { isa.microarch.pipelineStages.splice(idx, 1); saveProjectImmediate(); renderHardwareTab(); return; }
			if (act === 'move-stage') {
				var dir = Number(btn.getAttribute('data-dir'));
				var stages = isa.microarch.pipelineStages;
				var next = idx + dir;
				if (next >= 0 && next < stages.length) {
					var tmp = stages[idx]; stages[idx] = stages[next]; stages[next] = tmp;
					saveProjectImmediate(); renderHardwareTab();
				}
				return;
			}
			if (act === 'add-cop') {
				isa.microarch.coprocessors.push({ name: 'COP' + isa.microarch.coprocessors.length, arch: 'Custom', description: '' });
				saveProjectImmediate(); renderHardwareTab(); return;
			}
			if (act === 'del-cop') { isa.microarch.coprocessors.splice(idx, 1); saveProjectImmediate(); renderHardwareTab(); return; }

			/* Registers & Flags actions */
			if (act === 'select-bank') { state.selectedBankId = btn.getAttribute('data-id'); renderRegistersTab(); return; }
			if (act === 'add-bank') {
				var nb = { id: makeUid('bank'), name: 'BANK_' + isa.registerBanks.length, kind: 'GPR', bitWidth: isa.hardware.dataWidth || 32, minPrivilege: 'user', registers: [] };
				isa.registerBanks.push(nb);
				state.selectedBankId = nb.id;
				saveProjectImmediate(); renderRegistersTab(); return;
			}
			if (act === 'del-bank') {
				var bid = btn.getAttribute('data-id');
				isa.registerBanks = isa.registerBanks.filter(function (b) { return b.id !== bid; });
				state.selectedBankId = isa.registerBanks[0] ? isa.registerBanks[0].id : null;
				refreshAudit(); saveProjectImmediate(); renderRegistersTab(); return;
			}
			if (act === 'add-reg') {
				var ab = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (ab) {
					var ni = ab.registers.length;
					ab.registers.push({ index: ni, name: (ab.kind === 'FPR' ? 'f' : 'r') + ni, aliases: [], hardwiredZero: false, role: '', description: '' });
					refreshAudit(); saveProjectImmediate(); renderRegistersTab();
				}
				return;
			}
			if (act === 'del-reg') {
				var db = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (db) { db.registers.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderRegistersTab(); }
				return;
			}
			if (act === 'gen-regs') {
				var gb = isa.registerBanks.find(function (b) { return b.id === state.selectedBankId; });
				if (!gb) return;
				var prefix = (document.getElementById('reg-gen-prefix').value || 'r').trim();
				var count = Math.max(1, Math.min(128, parseNum(document.getElementById('reg-gen-count').value, 16)));
				gb.registers = [];
				for (var ri = 0; ri < count; ri++) {
					gb.registers.push({ index: ri, name: prefix + ri, aliases: [], hardwiredZero: false, role: '', description: '' });
				}
				refreshAudit(); saveProjectImmediate(); renderRegistersTab();
				showToast(t('notice.generatedRegs', { n: count }), 'ok');
				return;
			}
			if (act === 'add-flag') {
				var used = isa.flags.map(function (f) { return Number(f.bit); });
				var freeBit = 0;
				while (used.indexOf(freeBit) >= 0 && freeBit < 63) freeBit++;
				isa.flags.push({ id: makeUid('flag'), bit: freeBit, name: 'F' + freeBit, register: 'FLAGS', resetValue: 0, access: 'RW', description: '' });
				refreshAudit(); saveProjectImmediate(); renderRegistersTab(); return;
			}
			if (act === 'click-flag-bit') {
				var clickedBit = Number(btn.getAttribute('data-bit'));
				var existing = isa.flags.find(function (f) { return Number(f.bit) === clickedBit; });
				if (!existing) {
					isa.flags.push({ id: makeUid('flag'), bit: clickedBit, name: 'F' + clickedBit, register: 'FLAGS', resetValue: 0, access: 'RW', description: '' });
					isa.flags.sort(function (a, b) { return Number(a.bit) - Number(b.bit); });
					refreshAudit(); saveProjectImmediate(); renderRegistersTab();
				}
				return;
			}
			if (act === 'del-flag') { isa.flags.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderRegistersTab(); return; }

			/* Encoding & Formats actions */
			if (act === 'select-format') { state.selectedFormatId = btn.getAttribute('data-id'); renderEncodingTab(); return; }
			if (act === 'add-format') {
				var nf = { id: makeUid('fmt'), name: 'FMT_' + isa.formats.length, description: '', slots: [] };
				isa.formats.push(nf);
				state.selectedFormatId = nf.id;
				saveProjectImmediate(); renderEncodingTab(); return;
			}
			if (act === 'del-format') {
				var fid = btn.getAttribute('data-id');
				isa.formats = isa.formats.filter(function (f) { return f.id !== fid; });
				state.selectedFormatId = isa.formats[0] ? isa.formats[0].id : null;
				refreshAudit(); saveProjectImmediate(); renderEncodingTab(); return;
			}
			if (act === 'add-slot') {
				var sf = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				if (sf) {
					var defField = isa.fields[0] ? isa.fields[0].code : 'CONST';
					sf.slots.push({ fieldCode: defField, msb: 7, lsb: 0, bits: 8, fixedValue: null, label: defField });
					refreshAudit(); saveProjectImmediate(); renderEncodingTab();
				}
				return;
			}
			if (act === 'del-slot') {
				var dsf = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				if (dsf) { dsf.slots.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderEncodingTab(); }
				return;
			}
			if (act === 'move-slot') {
				var msf = isa.formats.find(function (f) { return f.id === state.selectedFormatId; });
				var sdir = Number(btn.getAttribute('data-dir'));
				if (msf && idx + sdir >= 0 && idx + sdir < msf.slots.length) {
					var stmp = msf.slots[idx]; msf.slots[idx] = msf.slots[idx + sdir]; msf.slots[idx + sdir] = stmp;
					refreshAudit(); saveProjectImmediate(); renderEncodingTab();
				}
				return;
			}
			if (act === 'add-field') {
				isa.fields.push({ id: makeUid('fld'), code: 'F' + isa.fields.length, name: 'Field ' + isa.fields.length, bits: 4, kind: 'imm_u', bankId: '', defaultValue: '', description: '' });
				saveProjectImmediate(); renderEncodingTab(); return;
			}
			if (act === 'del-field') { isa.fields.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderEncodingTab(); return; }
			if (act === 'add-prefix') {
				isa.prefixes.push({ id: makeUid('px'), name: 'PFX' + isa.prefixes.length, byteValue: 0x40 + isa.prefixes.length, kind: 'rex', extendsFields: [], extraBits: 1, description: '' });
				refreshAudit(); saveProjectImmediate(); renderEncodingTab(); return;
			}
			if (act === 'del-prefix') { isa.prefixes.splice(idx, 1); refreshAudit(); saveProjectImmediate(); renderEncodingTab(); return; }

			/* Instructions tab actions */
			if (act === 'filter-cat') { state.instCategory = btn.getAttribute('data-cat'); renderInstructionsTab(); return; }
			if (act === 'select-inst') { state.selectedInstId = btn.getAttribute('data-id'); renderInstructionsTab(); return; }
			if (act === 'new-inst') {
				var maxOp = isa.instructions.reduce(function (m, x) { return Math.max(m, Number(x.opcode) || 0); }, -1);
				var newIns = {
					id: makeUid('inst'),
					mnemonic: 'OP' + isa.instructions.length,
					category: state.instCategory !== '__ALL__' ? state.instCategory : 'alu',
					formatId: isa.formats[0] ? isa.formats[0].id : '',
					customSlots: null,
					opcode: (maxOp + 1) & ((1 << (isa.hardware.opcodeBits || 8)) - 1),
					subOpcode: null,
					fixedBits: {},
					allowedPrefixes: [],
					modifyFlags: [],
					minPrivilege: '',
					coprocessor: '',
					cycles: 1,
					rtl: '',
					asmTemplate: '{mnemonic}',
					description: ''
				};
				isa.instructions.push(newIns);
				state.selectedInstId = newIns.id;
				refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
				return;
			}
			if (act === 'dup-inst') {
				var src = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (src) {
					var clone = JSON.parse(JSON.stringify(src));
					clone.id = makeUid('inst');
					clone.mnemonic = src.mnemonic + '_COPY';
					isa.instructions.push(clone);
					state.selectedInstId = clone.id;
					refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
				}
				return;
			}
			if (act === 'del-inst') {
				isa.instructions = isa.instructions.filter(function (x) { return x.id !== state.selectedInstId; });
				state.selectedInstId = isa.instructions[0] ? isa.instructions[0].id : null;
				refreshAudit(); saveProjectImmediate(); renderInstructionsTab(); return;
			}
			if (act === 'add-fixedbit') {
				var fbi = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (fbi) {
					var key = window.prompt('Fixed sub-field key (e.g. funct3, funct7, CONST):', 'funct3');
					if (key && key.trim()) {
						fbi.fixedBits = fbi.fixedBits || {};
						fbi.fixedBits[key.trim()] = '0x0';
						refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
					}
				}
				return;
			}
			if (act === 'del-fixedbit') {
				var dfbi = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (dfbi && dfbi.fixedBits) {
					delete dfbi.fixedBits[btn.getAttribute('data-key')];
					refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
				}
				return;
			}
			if (act === 'add-cslot') {
				var aci = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (aci && Array.isArray(aci.customSlots)) {
					aci.customSlots.push({ fieldCode: isa.fields[0] ? isa.fields[0].code : 'CONST', msb: 7, lsb: 0, bits: 8, fixedValue: null, label: '' });
					refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
				}
				return;
			}
			if (act === 'del-cslot') {
				var dci = isa.instructions.find(function (x) { return x.id === state.selectedInstId; });
				if (dci && Array.isArray(dci.customSlots)) {
					dci.customSlots.splice(idx, 1);
					refreshAudit(); saveProjectImmediate(); renderInstructionsTab();
				}
				return;
			}

			/* Opcode Matrix & Audit actions */
			if (act === 'matrix-cell') {
				var opVal = Number(btn.getAttribute('data-opcode'));
				var mat = (state.audit && state.audit.opcodeMatrix) || [];
				var cell = mat[opVal];
				if (!cell || !cell.instructions || cell.instructions.length === 0) {
					openQuickCreateModal(opVal);
				} else if (cell.instructions.length === 1) {
					state.selectedInstId = cell.instructions[0].id;
					switchTab('instructions');
				} else {
					state.selectedMatrixOpcode = (state.selectedMatrixOpcode === opVal) ? null : opVal;
					renderMatrixTab();
				}
				return;
			}
			if (act === 'close-drill') { state.selectedMatrixOpcode = null; renderMatrixTab(); return; }
			if (act === 'quick-create-op') { openQuickCreateModal(Number(btn.getAttribute('data-opcode'))); return; }
			if (act === 'jump-inst') {
				state.selectedInstId = btn.getAttribute('data-id');
				switchTab('instructions');
				return;
			}
			if (act === 'audit-filter') {
				state.auditFilter = btn.getAttribute('data-filter');
				renderMatrixTab();
				return;
			}
			if (act === 'jump-issue') {
				var tType = btn.getAttribute('data-target-type');
				var tId = btn.getAttribute('data-target-id');
				if (tType === 'instruction') {
					if (tId) state.selectedInstId = tId;
					switchTab('instructions');
				} else if (tType === 'flag' || tType === 'register') {
					if (tType === 'register' && tId && isa.registerBanks.some(function (b) { return b.id === tId; })) {
						state.selectedBankId = tId;
					}
					switchTab('registers');
				} else if (tType === 'format') {
					if (tId) state.selectedFormatId = tId;
					switchTab('encoding');
				} else {
					switchTab('hardware');
				}
				return;
			}

			/* Codec & Exporter actions */
			if (act === 'load-asm-sample') {
				state.asmText = buildSampleAssembly(isa);
				var ta = document.getElementById('codec-asm-input');
				if (ta) ta.value = state.asmText;
				runAssemble(false);
				return;
			}
			if (act === 'run-asm') { runAssemble(false); return; }
			if (act === 'run-disasm') { runDisassemble(false); return; }
			if (act === 'copy-asm-hex') {
				if (state.asmResult && state.asmResult.hex) copyToClipboard(state.asmResult.hex);
				return;
			}
			if (act === 'send-to-disasm') {
				if (state.asmResult && state.asmResult.hex) {
					state.hexInput = state.asmResult.hex;
					var hta = document.getElementById('codec-hex-input');
					if (hta) hta.value = state.hexInput;
					runDisassemble(false);
				}
				return;
			}
			if (act === 'select-export') {
				state.exportFormat = btn.getAttribute('data-fmt');
				renderSandboxTab();
				return;
			}
			if (act === 'copy-export') {
				copyToClipboard(generateExportCode(state.exportFormat));
				return;
			}
			if (act === 'download-export') {
				var fmts = getExportCatalog();
				var curFmt = fmts.find(function (f) { return f.id === state.exportFormat; }) || fmts[0];
				var fname = slugify(isa.meta.name) + getExportExt(curFmt);
				downloadFile(fname, generateExportCode(curFmt.id));
				return;
			}
			if (act === 'download-all') {
				var allFmts = getExportCatalog();
				var base = slugify(isa.meta.name);
				allFmts.forEach(function (f, i) {
					setTimeout(function () {
						downloadFile(base + getExportExt(f), generateExportCode(f.id));
					}, i * 180);
				});
				return;
			}
		});
	}

	/* ========================================================================
	   Bootstrap
	   ====================================================================== */
	function boot() {
		Studio = root.ISAStudio || {};
		I18n = Studio.I18n;
		Schema = Studio.Schema;
		Presets = Studio.Presets;
		HaynekoIO = Studio.HaynekoIO;
		Auditor = Studio.Auditor;
		Codec = Studio.Codec;
		Exporters = Studio.Exporters;

		initThemeAndAccent();
		syncLangUI();
		bindGlobalEvents();
		bindWorkspaceEvents();
		loadInitialProject();
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', boot);
	} else {
		boot();
	}

	root.ISAStudio = root.ISAStudio || {};
	root.ISAStudio.App = { state: state, switchTab: switchTab, renderActiveTab: renderActiveTab };
})(typeof window !== 'undefined' ? window : globalThis);
