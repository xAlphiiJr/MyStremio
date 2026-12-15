/**
 * @name Intro Skip
 * @description Skip intros, recaps, credits, and previews using TheIntroDB, IntroDB, and AniSkip
 * @version 2.2.0
 * @author MyStremio
 */
/* jshint esversion: 11, browser: true, devel: true */
/* global StremioEnhancedAPI */

(function() {
	"use strict";

	const PLUGIN_VERSION = "2.2.0";
	const LOG_PREFIX = "[IntroSkip]";
	const msT = (text, vars) => window.MyStremioI18n.t(text, vars);
	const CONTRIBUTE_TOAST_ID = "tidb-contribute-toast";
	const PLUGIN_ID = "tidb";
	const THEINTRODB_SERVER_URL = "https://api.theintrodb.org/v3";
	// Writes live on v4. Frozen v3 only still serves GET /media.
	const THEINTRODB_SUBMIT_URL = "https://api.theintrodb.org/v4/submit";
	const INTRODB_SERVER_URL = "https://api.introdb.app";
	const ACTIVE_BTN_ID = "tidb-active-btn";
	const CONTRIBUTE_BTN_ID = "tidb-contribute-btn";
	const CONTRIBUTE_PANEL_ID = "tidb-contribute-panel";
	const CONTRIBUTE_STYLE_ID = "tidb-contribute-styles";
	const CONTRIBUTE_BTN_CLASS = "tidb-contribute-control-btn";
	const CONTRIBUTE_OVERLAY_LOCK_CLASS = "tidb-contribute-overlay-lock";
	const MAX_RETRIES = 3;
	const RETRY_DELAY = 2000;
	const TIDB_API_KEY_SETTING = "tidb_api_key";
	const INTRODB_API_KEY_SETTING = "introdb_api_key";
	const USE_THEINTRODB_SETTING = "use_theintrodb";
	const USE_INTRODB_SETTING = "use_introdb";
	const USE_ANISKIP_SETTING = "use_aniskip";
	const USE_CHAPTERS_SETTING = "use_chapters";
	const ANALYTICS_SETTING = "anonymous_usage_reporting";
	const AUTOSKIP_COUNTDOWN_SETTING = "autoskip_countdown_seconds";
	const SKIP_CREDITS_TO_END_SETTING = "skip_credits_to_end";
	const DEFAULT_AUTOSKIP_COUNTDOWN_SEC = 10;
	const MIN_AUTOSKIP_COUNTDOWN_SEC = 3;
	const MAX_AUTOSKIP_COUNTDOWN_SEC = 30;
	const PLUGIN_USER_AGENT = "MyStremio Intro Skip Plugin";
	const SUBMIT_TARGET_THEINTRODB = "theintrodb";
	const SUBMIT_TARGET_INTRODB = "introdb";
	const SUBMIT_TARGET_BOTH = "both";
	const ANISKIP_TYPE_MAP = {
		op: "intro",
		ed: "credits",
		recap: "recap"
	};

	const THEMES = {
		default: {
			background: "#19191b",
			hover: "#232325",
			border: "none",
			backdropFilter: "none"
		},
		glass: {
			background: "rgba(70, 70, 70, 0.22)",
			hover: "rgba(90, 90, 90, 0.32)",
			border: "1px solid rgba(255, 255, 255, 0.04)",
			backdropFilter: "none",
			boxShadow: "0 8px 32px rgba(0, 0, 0, 0.2), 0 4px 16px rgba(0, 0, 0, 0.1), inset 0 1px 0 rgba(255, 255, 255, 0.15), inset 0 -1px 0 rgba(0, 0, 0, 0.1)"
		}
	};

	const SEGMENT_BUTTON_SETTINGS = {
		intro: "show_intro_button",
		recap: "show_recap_button",
		credits: "show_credits_button",
		preview: "show_preview_button"
	};
	const SEGMENT_TYPES = Object.keys(SEGMENT_BUTTON_SETTINGS);

	function isLiquidGlassThemeActive() {
		try {
			const appTheme = localStorage.getItem("currentTheme") || "";
			return appTheme.includes("liquid-glass");
		} catch {
			return false;
		}
	}

	function resolveThemeName() {
		if (isLiquidGlassThemeActive()) {
			return "glass";
		}
		return "default";
	}

	const AUTOSKIP_STORAGE_KEYS = {
		intro: "stremio-custom-autoskip-intro",
		credits: "stremio-custom-autoskip-credits",
		recap: "stremio-custom-autoskip-recap",
		preview: "stremio-custom-autoskip-preview"
	};

	function isAutoSkipEnabled(segmentType) {
		if (window.StremioCustomAutoskip?.isEnabled) {
			return window.StremioCustomAutoskip.isEnabled(segmentType);
		}
		const storageKey = AUTOSKIP_STORAGE_KEYS[segmentType];
		if (!storageKey) {
			return false;
		}
		try {
			return localStorage.getItem(storageKey) === "true";
		} catch {
			return false;
		}
	}
	const SEGMENT_LABELS = Object.freeze({
		intro: "Skip intro",
		recap: "Skip recap",
		credits: "Skip credits",
		preview: "Skip preview"
	});
	const SEGMENT_SUBMIT_LABELS = Object.freeze({
		intro: "Intro",
		recap: "Recap",
		credits: "Credits",
		preview: "Preview"
	});
	const SEGMENT_COLORS = Object.freeze({
		intro: "rgba(255, 217, 0, 0.6)",
		recap: "rgba(255, 165, 0, 0.6)",
		credits: "rgba(100, 149, 237, 0.6)",
		preview: "rgba(144, 238, 144, 0.6)"
	});
	const HIDE_TIMEOUT = 5000;

	const APTABASE_APP_KEY = "A-SH-3524453842";
	const APTABASE_HOST = "https://analytics.theintrodb.org";
	const APTABASE_SDK_VERSION = "aptabase-web@userscript";
	const APTABASE_SESSION_TIMEOUT_SEC = 1 * 60 * 60;

	let _aptabaseAppKey = "";
	let _aptabaseApiUrl = null;
	let _aptabaseAppVersion = "";
	let _aptabaseIsDebug = null;
	let _aptabaseLocale = null;
	let _aptabaseSessionId = null;
	let _aptabaseLastTouched = 0;

	function aptabaseNewSessionId() {
		const epochInSeconds = Math.floor(Date.now() / 1000).toString();
		const random = Math.floor(Math.random() * 100000000).toString().padStart(8, "0");
		return epochInSeconds + random;
	}

	function aptabaseInMemorySessionId(timeoutSec) {
		const now = Date.now();
		const diffInSec = Math.floor((now - _aptabaseLastTouched) / 1000);
		if (!_aptabaseSessionId || diffInSec > timeoutSec) {
			_aptabaseSessionId = aptabaseNewSessionId();
		}
		_aptabaseLastTouched = now;
		return _aptabaseSessionId;
	}

	function aptabaseGetBrowserLocale() {
		if (_aptabaseLocale) return _aptabaseLocale;
		if (typeof navigator === "undefined") return undefined;
		_aptabaseLocale = (navigator.languages && navigator.languages.length > 0) ? navigator.languages[0] : navigator.language;
		return _aptabaseLocale;
	}

	function aptabaseGetIsDebug() {
		if (_aptabaseIsDebug !== null) return _aptabaseIsDebug;
		if (typeof location === "undefined") {
			_aptabaseIsDebug = false;
			return _aptabaseIsDebug;
		}
		_aptabaseIsDebug = location.hostname === "localhost";
		return _aptabaseIsDebug;
	}

	function aptabaseValidateAppKey(appKey) {
		const parts = String(appKey || "").split("-");
		return parts.length === 3 && ["US", "EU", "DEV", "SH"].includes(parts[1]);
	}

	function aptabaseGetApiUrl(appKey, options) {
		const region = String(appKey || "").split("-")[1];
		if (region === "SH") {
			if (!options || !options.host) return null;
			return `${options.host}/api/v0/event`;
		}
		const hosts = {
			US: "https://us.aptabase.com",
			EU: "https://eu.aptabase.com",
			DEV: "https://localhost:3000"
		};
		const host = (options && options.host) ? options.host : hosts[region];
		return host ? `${host}/api/v0/event` : null;
	}

	function aptabaseInit(appKey, options) {
		if (!aptabaseValidateAppKey(appKey)) return false;
		_aptabaseApiUrl = (options && options.apiUrl) ? options.apiUrl : aptabaseGetApiUrl(appKey, options);
		if (!_aptabaseApiUrl) return false;
		_aptabaseAppKey = appKey;
		_aptabaseAppVersion = (options && options.appVersion) ? String(options.appVersion) : "";
		return true;
	}

	async function aptabaseSendEvent(eventName, props) {
		if (typeof fetch !== "function" || !_aptabaseApiUrl || !_aptabaseAppKey) return;
		try {
			const sessionId = aptabaseInMemorySessionId(APTABASE_SESSION_TIMEOUT_SEC);
			const response = await fetch(_aptabaseApiUrl, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"App-Key": _aptabaseAppKey
				},
				credentials: "omit",
				body: JSON.stringify({
					timestamp: new Date().toISOString(),
					sessionId,
					eventName,
					systemProps: {
						locale: aptabaseGetBrowserLocale(),
						isDebug: aptabaseGetIsDebug(),
						appVersion: _aptabaseAppVersion,
						sdkVersion: APTABASE_SDK_VERSION
					},
					props
				})
			});
			if (response.status >= 300) {
				const responseBody = await response.text();
				console.warn(`Failed to send event "${eventName}": ${response.status} ${responseBody}`);
			}
		} catch (e) {
			console.warn(`Failed to send event "${eventName}"`);
			console.warn(e);
		}
	}

	function aptabaseTrackEvent(eventName, props) {
		aptabaseSendEvent(eventName, props);
	}

	function initAnalyticsOnce() {
		if (window.__tidbAnalyticsInitialized) return;
		const ok = aptabaseInit(APTABASE_APP_KEY, {
			host: APTABASE_HOST,
			appVersion: PLUGIN_VERSION
		});
		if (!ok) return;
		window.__tidbAnalyticsInitialized = true;
		aptabaseTrackEvent("plugin_started", {
			version: PLUGIN_VERSION
		});
	}

	function capitalize(value) {
		const str = String(value || "");
		return str ? str.charAt(0).toUpperCase() + str.slice(1) : str;
	}

	function emptySegments() {
		return Object.fromEntries(SEGMENT_TYPES.map((type) => [type, []]));
	}

	const FILE_SEGMENTS_LS = "mystremio-tidb-file-segments-v1";
	const FILE_SEGMENTS_MAX = 60;
	const FILE_SEGMENTS_TTL_MS = 14 * 24 * 60 * 60 * 1000;
	const INFO_HASH_RE = /^[0-9a-f]{40}$/i;

	function normalizeFileName(name) {
		return String(name || "")
			.replace(/\\/g, "/")
			.split("/")
			.pop()
			.trim()
			.toLowerCase();
	}

	function parseInfoHashFromUrl(url) {
		try {
			const parsed = new URL(String(url || ""), location.href);
			const parts = parsed.pathname.split("/").filter(Boolean);
			if (parts[0] === "proxy") parts.shift();
			if (!parts.length || !INFO_HASH_RE.test(parts[0])) return null;
			const infoHash = parts[0].toLowerCase();
			const rawIndex = parts[1];
			const numericIndex = Number(rawIndex);
			if (Number.isInteger(numericIndex) && numericIndex >= 0) {
				return { infoHash, fileIndex: numericIndex, fileName: null };
			}
			return {
				infoHash,
				fileIndex: null,
				fileName: rawIndex ? decodeURIComponent(rawIndex) : null
			};
		} catch (_) {
			return null;
		}
	}

	function streamFileCacheKey(stream, video) {
		const fromUrl = parseInfoHashFromUrl(video && (video.currentSrc || video.src));
		const infoHash = String((stream && stream.infoHash) || (fromUrl && fromUrl.infoHash) || "").toLowerCase();
		const hints = stream && stream.behaviorHints ? stream.behaviorHints : {};
		const fileName = normalizeFileName(
			hints.filename || (stream && stream.name) || (fromUrl && fromUrl.fileName) || ""
		);
		const fileIdx = stream && (stream.fileIdx != null ? stream.fileIdx : stream.fileIndex);
		const fromUrlIdx = fromUrl && fromUrl.fileIndex;
		if (INFO_HASH_RE.test(infoHash)) {
			if (fileName) return `ih:${infoHash}:${fileName}`;
			if (fileIdx != null && Number.isInteger(Number(fileIdx))) return `ih:${infoHash}:${fileIdx}`;
			if (fromUrlIdx != null) return `ih:${infoHash}:${fromUrlIdx}`;
			return `ih:${infoHash}`;
		}
		if (fileName && fileName.length > 8) return `fn:${fileName}`;
		return null;
	}

	function segmentsHaveHits(segments) {
		if (!segments || typeof segments !== "object") return false;
		return Object.values(segments).flat().length > 0;
	}

	function cloneSegments(segments) {
		const cloned = emptySegments();
		if (!segments || typeof segments !== "object") return cloned;
		for (const type of SEGMENT_TYPES) {
			const list = Array.isArray(segments[type]) ? segments[type] : [];
			cloned[type] = list
				// Chapter segments come from the file each time; the cache keeps only what a provider or the user gave.
				.filter((item) => !(item && item.chapter))
				.map((item) => ({
					start: Number(item && item.start),
					end: item && item.end != null && Number.isFinite(Number(item.end)) ? Number(item.end) : null
				}))
				.filter((item) => Number.isFinite(item.start));
		}
		return cloned;
	}

	function readFileSegmentCache(fileKey) {
		if (!fileKey) return null;
		try {
			const raw = localStorage.getItem(FILE_SEGMENTS_LS);
			if (!raw) return null;
			const store = JSON.parse(raw);
			const entry = store && store[fileKey];
			if (!entry || !entry.at || Date.now() - Number(entry.at) > FILE_SEGMENTS_TTL_MS) return null;
			const segments = cloneSegments(entry.segments);
			return segmentsHaveHits(segments) ? segments : null;
		} catch (_) {
			return null;
		}
	}

	function deleteFileSegmentCache(fileKey) {
		if (!fileKey) return;
		try {
			const raw = localStorage.getItem(FILE_SEGMENTS_LS);
			if (!raw) return;
			const store = JSON.parse(raw);
			if (!store || typeof store !== "object" || !store[fileKey]) return;
			delete store[fileKey];
			localStorage.setItem(FILE_SEGMENTS_LS, JSON.stringify(store));
		} catch (_) {}
	}

	function deleteFileSegmentCacheForUnload(stream) {
		const ctx = window.StremioCustomStreamCache?.getStreamContext?.() || null;
		const keys = new Set();
		const add = (value) => {
			const key = streamFileCacheKey(value, null);
			if (key) keys.add(key);
		};
		add(stream);
		if (ctx && ctx.infoHash) {
			add({
				infoHash: ctx.infoHash,
				fileIdx: ctx.fileIndex,
				name: ctx.fileName || "",
				behaviorHints: ctx.fileName ? { filename: ctx.fileName } : {}
			});
		}
		keys.forEach((key) => deleteFileSegmentCache(key));
		const hash = String((ctx && ctx.infoHash) || (stream && stream.infoHash) || "").toLowerCase();
		if (!INFO_HASH_RE.test(hash)) return;
		try {
			const raw = localStorage.getItem(FILE_SEGMENTS_LS);
			if (!raw) return;
			const store = JSON.parse(raw);
			if (!store || typeof store !== "object") return;
			const prefix = `ih:${hash}`;
			let changed = false;
			for (const key of Object.keys(store)) {
				if (key === prefix || key.startsWith(`${prefix}:`)) {
					delete store[key];
					changed = true;
				}
			}
			if (changed) localStorage.setItem(FILE_SEGMENTS_LS, JSON.stringify(store));
		} catch (_) {}
	}

	function writeFileSegmentCache(fileKey, segments) {
		if (!fileKey || !segmentsHaveHits(segments)) return;
		try {
			let store = {};
			const raw = localStorage.getItem(FILE_SEGMENTS_LS);
			if (raw) {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === "object") store = parsed;
			}
			store[fileKey] = { at: Date.now(), segments: cloneSegments(segments) };
			const keys = Object.keys(store);
			if (keys.length > FILE_SEGMENTS_MAX) {
				keys
					.sort((a, b) => Number(store[a] && store[a].at) - Number(store[b] && store[b].at))
					.slice(0, keys.length - FILE_SEGMENTS_MAX)
					.forEach((key) => {
						delete store[key];
					});
			}
			localStorage.setItem(FILE_SEGMENTS_LS, JSON.stringify(store));
		} catch (_) {}
	}

	/**
	 * Normalize a TheIntroDB API key (`theintrodb:user_…:…`).
	 *
	 * @param {unknown} value Raw setting value.
	 * @returns {string} Normalized key or empty string.
	 */
	function normalizeTheIntroDbApiKey(value) {
		const raw = typeof value === "string" ? value.trim() : "";
		if (!raw) return "";

		const unquoted = raw.replace(/^["']|["']$/g, "");
		if (/^theintrodb:user_/i.test(unquoted)) {
			return unquoted;
		}

		return unquoted;
	}

	/**
	 * Normalize an IntroDB API key (`idb_…`).
	 *
	 * @param {unknown} value Raw setting value.
	 * @returns {string} Normalized key or empty string.
	 */
	function normalizeIntroDbApiKey(value) {
		const raw = typeof value === "string" ? value.trim() : "";
		if (!raw) return "";

		const unquoted = raw.replace(/^["']|["']$/g, "");
		const idbMatch = unquoted.match(/idb_[A-Za-z0-9_-]+/);
		if (idbMatch) return idbMatch[0];

		return /^idb_/i.test(unquoted) ? unquoted : "";
	}

	function formatTheIntroDbApiKeyHint() {
		return msT("Copy the full key from theintrodb.org Docs/API (theintrodb:user_…:…). Do not paste only the part after the colon.");
	}

	/**
	 * Strip reqwest "error sending request for url (...)" noise from proxy errors.
	 *
	 * @param {unknown} message
	 * @returns {string}
	 */
	function sanitizeProxyError(message) {
		const text = String(message || "").trim();
		if (!text) return msT("Network error.");
		const cleaned = text
			.replace(/error sending request for url \([^)]+\)(?::\s*)?/gi, "")
			.replace(/https?:\/\/\S+/gi, "")
			.replace(/\s+/g, " ")
			.trim();
		return cleaned || msT("TheIntroDB could not be reached. Try again.");
	}

	function formatIntroDbApiKeyHint() {
		return msT("Copy your API key from introdb.app (format: idb_…).");
	}

	/**
	 * Convert a provider segment object to seconds for the unified player model.
	 *
	 * @param {{start_ms?: number|null, end_ms?: number|null, start_sec?: number|null, end_sec?: number|null}|null|undefined} segment
	 * @returns {{start: number, end: number|null}|null}
	 */
	function segmentObjectToSeconds(segment) {
		if (!segment || typeof segment !== "object") return null;

		let start = null;
		if (segment.start_sec != null && Number.isFinite(segment.start_sec)) {
			start = segment.start_sec;
		} else if (segment.start_ms != null && Number.isFinite(segment.start_ms)) {
			start = segment.start_ms / 1000;
		}

		let end = null;
		if (segment.end_sec != null && Number.isFinite(segment.end_sec)) {
			end = segment.end_sec;
		} else if (segment.end_ms != null && Number.isFinite(segment.end_ms)) {
			end = segment.end_ms / 1000;
		}

		if (start == null || !Number.isFinite(start)) return null;
		return { start, end: end != null && Number.isFinite(end) ? end : null };
	}

	/**
	 * Pick the first non-empty interval list for each segment type.
	 * Priority is the order of `priorityList` (IntroDB, TheIntroDB, AniSkip).
	 *
	 * @param {Array<Record<string, Array<{start: number, end: number|null}>>>} priorityList
	 * @returns {Record<string, Array<{start: number, end: number|null}>>}
	 */
	function pickProviderSegments(priorityList) {
		const picked = emptySegments();
		const sources = Array.isArray(priorityList) ? priorityList : [];
		for (const segmentType of SEGMENT_TYPES) {
			for (const provider of sources) {
				const list = (provider && provider[segmentType]) || [];
				if (list.length > 0) {
					picked[segmentType] = [list[0]];
					break;
				}
			}
		}
		return picked;
	}

	/**
	 * Fill missing segment types from `incoming` without replacing an existing interval.
	 *
	 * @param {Record<string, Array<{start: number, end: number|null}>>} current
	 * @param {Record<string, Array<{start: number, end: number|null}>>} incoming
	 * @returns {Record<string, Array<{start: number, end: number|null}>>}
	 */
	function mergeMissingSegmentTypes(current, incoming) {
		const next = emptySegments();
		for (const segmentType of SEGMENT_TYPES) {
			const have = (current && current[segmentType]) || [];
			const extra = (incoming && incoming[segmentType]) || [];
			// A segment from the file's chapters gives way to a provider's.
			if (have.length && !have[0].chapter) next[segmentType] = [have[0]];
			else if (extra.length) next[segmentType] = [extra[0]];
			else if (have.length) next[segmentType] = [have[0]];
		}
		return next;
	}

	/**
	 * Skip segments from the file's chapters (mpv chapter-list: [{ title, time }], seconds), for the types no
	 * provider knows: chapters named like an opening, ending, recap or preview. Same rules as webOS (logic.js).
	 * A chapter lasts until the next one; the last one until the end of the file (end null).
	 *
	 * @param {Array<{title?: string, time: number}>|null|undefined} chapters
	 * @returns {Record<string, Array<{start: number, end: number|null, chapter: true}>>}
	 */
	function chapterSegments(chapters) {
		const names = [["intro", /^(opening|intro|op)(\b|\d)/i], ["credits", /^(ending|outro|ed|credits|end credits)(\b|\d)/i],
			["recap", /^(recap|previously)\b/i], ["preview", /^(preview|next episode|next time)\b/i]];
		const list = (Array.isArray(chapters) ? chapters : [])
			.filter((c) => c && Number.isFinite(Number(c.time)))
			.sort((a, b) => a.time - b.time);
		const out = emptySegments();
		list.forEach((c, i) => {
			const title = String(c.title || "").trim();
			const hit = names.find((n) => n[1].test(title));
			if (!hit || out[hit[0]].length) return;
			out[hit[0]] = [{ start: Number(c.time), end: list[i + 1] ? Number(list[i + 1].time) : null, chapter: true }];
		});
		return out;
	}

	/**
	 * True when two skip intervals are the same type and overlap in time.
	 *
	 * @param {{type: string, start: number, end: number|null}|null} a
	 * @param {{type: string, start: number, end: number|null}|null} b
	 * @returns {boolean}
	 */
	function segmentsOverlap(a, b) {
		if (!a || !b || a.type !== b.type) return false;
		const aStart = Number(a.start);
		const bStart = Number(b.start);
		if (!Number.isFinite(aStart) || !Number.isFinite(bStart)) return false;
		const aEnd = a.end != null && Number.isFinite(a.end) ? a.end : Infinity;
		const bEnd = b.end != null && Number.isFinite(b.end) ? b.end : Infinity;
		return aStart < bEnd && bStart < aEnd;
	}

	/**
	 * Typical anime episode length — AniSkip may scale to this; only then as a gap-filler.
	 *
	 * @param {number|null|undefined} durationSecs
	 * @returns {boolean}
	 */
	function isPlausibleAniSkipLength(durationSecs) {
		return Number.isFinite(durationSecs) && durationSecs >= 18 * 60 && durationSecs <= 30 * 60;
	}

	function resolveSegmentEndSec(type, segment, durationSec) {
		if (segment && segment.end != null && Number.isFinite(segment.end)) return segment.end;
		if (type === "credits" || type === "preview") return durationSec;
		return null;
	}

	function seekBarHighlightBox(startSec, endSec, durationSec) {
		if (!Number.isFinite(durationSec) || durationSec <= 0) return null;
		if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) return null;
		const leftPct = Math.max(0, Math.min(100, (startSec / durationSec) * 100));
		let widthPct = ((endSec - startSec) / durationSec) * 100;
		if (leftPct + widthPct > 100) widthPct = Math.max(0, 100 - leftPct);
		if (!(widthPct > 0)) return null;
		return { leftPct, widthPct };
	}

	/**
	 * Extract a numeric Kitsu anime ID from a catalog / episode id.
	 *
	 * @param {string|null|undefined} value
	 * @returns {number|null}
	 */
	function extractKitsuId(value) {
		if (!value) return null;
		const match = String(value).match(/(?:^|:|\/|\\)kitsu:(\d+)/i);
		if (!match) return null;
		const id = Number(match[1]);
		return Number.isFinite(id) && id > 0 ? id : null;
	}

	/**
	 * Anime catalog / MAL / Kitsu — AniSkip should run. Western TV should not hit Jikan.
	 *
	 * @param {string|null|undefined} episodeId
	 * @param {object|null|undefined} meta
	 * @param {string|null|undefined} extraId
	 * @returns {boolean}
	 */
	function looksLikeAnime(episodeId, meta, extraId) {
		if (extractKitsuId(episodeId) || extractKitsuId(meta && meta.id) || extractKitsuId(extraId)) {
			return true;
		}
		if (extractMalIdFromMeta(meta)) return true;
		if (String(meta && meta.type ? meta.type : "").toLowerCase() === "anime") return true;
		const genres = []
			.concat((meta && meta.genre) || [], (meta && meta.genres) || [])
			.map((g) => String(g).toLowerCase());
		return genres.some((g) => g === "anime" || g.startsWith("anime "));
	}

	/**
	 * Extract a MyAnimeList ID from meta links / ids when present.
	 *
	 * @param {object|null|undefined} meta
	 * @returns {number|null}
	 */
	function extractMalIdFromMeta(meta) {
		if (!meta) return null;
		const candidates = [meta.mal_id, meta.malId, meta.id];
		if (Array.isArray(meta.links)) {
			for (const link of meta.links) {
				candidates.push(link.url, link.name, link.id);
			}
		}
		if (Array.isArray(meta.extra)) {
			for (const item of meta.extra) {
				candidates.push(item.id, item.url, item.name);
			}
		}
		for (const candidate of candidates) {
			if (candidate == null) continue;
			const str = String(candidate);
			const malUrl = str.match(/myanimelist\.net\/anime\/(\d+)/i);
			if (malUrl) {
				const id = Number(malUrl[1]);
				if (Number.isFinite(id) && id > 0) return id;
			}
			const malPrefix = str.match(/(?:^|:|\/|\\)mal:(\d+)/i);
			if (malPrefix) {
				const id = Number(malPrefix[1]);
				if (Number.isFinite(id) && id > 0) return id;
			}
		}
		return null;
	}

	/**
	 * Call a shell-side AniSkip helper (bypasses browser CORS).
	 *
	 * @param {string} method
	 * @param {object} params
	 * @returns {Promise<*>}
	 */
	async function invokeAniSkipProxy(method, params, timeoutMs) {
		const api = window.StremioCustomAPI || window.StremioEnhancedAPI;
		if (!api || typeof api.invoke !== "function") {
			throw new Error("AniSkip proxy is unavailable in this shell.");
		}
		return typeof timeoutMs === "number" && timeoutMs > 0
			? api.invoke(method, params, timeoutMs)
			: api.invoke(method, params, 4000);
	}

	/**
	 * Map the plugin segment type to IntroDB's submit enum.
	 *
	 * @param {string} segmentType Plugin segment type.
	 * @returns {string|null} IntroDB segment type or null when unsupported.
	 */
	function mapSegmentTypeToIntroDb(segmentType) {
		if (segmentType === "credits") return "outro";
		if (segmentType === "intro" || segmentType === "recap") return segmentType;
		return null;
	}

	/**
	 * Call the shell-side IntroDB / TheIntroDB proxy (bypasses browser CORS).
	 *
	 * @param {string} method Custom API method name.
	 * @param {object} params Request parameters.
	 * @param {number} [timeoutMs]
	 * @returns {Promise<*>}
	 */
	async function invokeIntroDbProxy(method, params, timeoutMs) {
		const api = window.StremioCustomAPI || window.StremioEnhancedAPI;
		if (!api || typeof api.invoke !== "function") {
			throw new Error("IntroDB proxy is unavailable in this shell.");
		}
		return typeof timeoutMs === "number" && timeoutMs > 0
			? api.invoke(method, params, timeoutMs)
			: api.invoke(method, params);
	}

	async function invokeMapTvEpisodeLayout(imdbId, season, episode, tmdbLengths) {
		const api = window.StremioCustomAPI || window.StremioEnhancedAPI;
		if (!api || typeof api.invoke !== "function") return null;
		try {
			return await api.invoke("map-tv-episode-layout", {
				imdbId,
				season: Number(season),
				episode: Number(episode),
				tmdbLengths: Array.isArray(tmdbLengths) ? tmdbLengths : undefined
			}, 5000);
		} catch (_) {
			return null;
		}
	}

	function parseSubmissionResponse(responseJson) {
		if (!responseJson || !Array.isArray(responseJson.submissions)) {
			return { ok: false, count: 0, statuses: [] };
		}
		const submissions = responseJson.submissions;
		const statuses = submissions.map((entry) => entry.status || entry.state || "unknown");
		return {
			ok: submissions.length > 0,
			count: submissions.length,
			statuses
		};
	}

	function formatSubmissionSuccessMessage(result, targetLabel) {
		const pending = result.statuses.filter((status) => String(status).toLowerCase() === "pending").length;
		if (pending > 0) {
			return msT("Submitted to {target} ({pending} pending).", { target: targetLabel, pending });
		}
		return msT("Timestamp submitted successfully to {target}.", { target: targetLabel });
	}

	function formatCombinedSubmissionSuccessMessage(results) {
		const labels = results.length === 2
			? msT("{first} and {second}", { first: results[0].label, second: results[1].label })
			: results.map((entry) => entry.label).join(" and ");
		const pending = results.reduce((count, entry) => {
			return count + entry.statuses.filter((status) => String(status).toLowerCase() === "pending").length;
		}, 0);
		if (pending > 0) {
			return msT("Submitted to {target} ({pending} pending).", { target: labels, pending });
		}
		return msT("Timestamp submitted successfully to {target}.", { target: labels });
	}

	function parseIntroDbSubmissionResponse(responseJson) {
		if (!responseJson || responseJson.ok !== true) {
			return { ok: false, statuses: [] };
		}
		const status = responseJson.submission?.status || "pending";
		return { ok: true, statuses: [status] };
	}

	function extractImdbId(value) {
		if (!value) return null;
		const str = String(value);
		const ttMatch = str.match(/tt\d{7,8}/i);
		if (ttMatch) return ttMatch[0].toLowerCase();
		const imdbPrefixMatch = str.match(/\bimdb(\d{7,8})\b/i);
		if (imdbPrefixMatch) return `tt${imdbPrefixMatch[1]}`;
		return null;
	}

	function collectImdbFromMeta(meta, seriesInfo, state) {
		const candidates = [];
		if (meta) {
			candidates.push(meta.imdb_id, meta.imdbId, meta.id);
			if (Array.isArray(meta.links)) {
				for (const link of meta.links) {
					candidates.push(link.url, link.name, link.id);
				}
			}
			if (Array.isArray(meta.extra)) {
				for (const item of meta.extra) {
					candidates.push(item.id, item.url, item.name);
				}
			}
		}
		if (seriesInfo) {
			candidates.push(seriesInfo.id, seriesInfo.imdb_id, seriesInfo.imdbId);
		}
		if (state) {
			const libraryMeta =
				state.libraryItem?.content ||
				state.libraryItem?.state?.meta ||
				state.libraryItem?.meta;
			if (libraryMeta) {
				candidates.push(libraryMeta.id, libraryMeta.imdb_id, libraryMeta.imdbId);
			}
			if (state.selected) {
				candidates.push(state.selected.id, state.selected.imdb_id, state.selected.imdbId);
			}
		}
		for (const candidate of candidates) {
			const imdbId = extractImdbId(candidate);
			if (imdbId) return imdbId;
		}
		return null;
	}

	function extractTmdbIdFromCatalogId(value) {
		if (!value) return null;
		const str = String(value);
		const prefixMatch = str.match(/(?:^|:|\/|\\)tmdb:(\d+)/i);
		if (prefixMatch && isValidTmdbId(prefixMatch[1])) {
			return Number(prefixMatch[1]);
		}
		return null;
	}

	function readExplicitTmdbId(value) {
		if (value == null || value === "") return null;
		if (isValidTmdbId(value)) return Number(value);
		return extractTmdbIdFromCatalogId(value);
	}

	function extractTmdbId(value) {
		return extractTmdbIdFromCatalogId(value);
	}

	function pickSeriesImdbId(seriesInfo, state) {
		const candidates = [];
		if (seriesInfo) {
			candidates.push(seriesInfo.id, seriesInfo.imdb_id, seriesInfo.imdbId);
		}
		if (state) {
			const libraryMeta =
				state.libraryItem?.content ||
				state.libraryItem?.state?.meta ||
				state.libraryItem?.meta;
			if (libraryMeta) {
				candidates.push(libraryMeta.id, libraryMeta.imdb_id, libraryMeta.imdbId);
			}
		}
		for (const candidate of candidates) {
			const imdbId = extractImdbId(candidate);
			if (imdbId) return imdbId;
		}
		return null;
	}

	function readTmdbIdField(value) {
		if (value == null || value === "") return null;
		return isValidTmdbId(value) ? Number(value) : null;
	}

	function isPlausibleSeason(value) {
		const season = Number(value);
		return Number.isInteger(season) && season >= 1 && season <= 250;
	}

	function isPlausibleEpisode(value) {
		const episode = Number(value);
		return Number.isInteger(episode) && episode >= 1 && episode <= 500;
	}

	function parseTvEpisodeId(episodeId) {
		const parts = String(episodeId || "").split(":");
		if (parts.length < 3) return null;

		if (parts[0].toLowerCase() === "kitsu") {
			const episode = Number(parts[2]);
			return {
				idPart: `kitsu:${parts[1]}`,
				tmdbId: null,
				imdbId: null,
				season: null,
				episode: isPlausibleEpisode(episode) ? episode : null
			};
		}

		if (parts[0].toLowerCase() === "tmdb" && parts.length >= 4) {
			const tmdbId = readTmdbIdField(parts[1]);
			const season = Number(parts[2]);
			const episode = Number(parts[3]);
			return {
				idPart: `tmdb:${parts[1]}`,
				tmdbId,
				season: isPlausibleSeason(season) ? season : null,
				episode: isPlausibleEpisode(episode) ? episode : null
			};
		}

		const season = Number(parts[1]);
		const episode = Number(parts[2]);
		return {
			idPart: parts[0],
			tmdbId: extractTmdbIdFromCatalogId(parts[0]),
			imdbId: extractImdbId(parts[0]),
			season: isPlausibleSeason(season) ? season : null,
			episode: isPlausibleEpisode(episode) ? episode : null
		};
	}

	/**
	 * Prefer an episode id that already includes season/episode.
	 * @param {string|null|undefined} primary
	 * @param {string|null|undefined} secondary
	 * @returns {string|null}
	 */
	function pickRicherEpisodeId(primary, secondary) {
		const a = String(primary || "");
		const b = String(secondary || "");
		if (parseTvEpisodeId(a)) return a;
		if (parseTvEpisodeId(b)) return b;
		return a || b || null;
	}

	/**
	 * Per-season episode counts from Cinemeta/TMDB video lists (season 0 ignored).
	 * @param {object[]|null|undefined} videos
	 * @returns {number[]}
	 */
	function seasonLengthsFromVideos(videos) {
		const counts = new Map();
		if (!Array.isArray(videos)) return [];
		for (const video of videos) {
			const season = Number(video && video.season);
			if (!Number.isInteger(season) || season < 1) continue;
			counts.set(season, (counts.get(season) || 0) + 1);
		}
		if (!counts.size) return [];
		const maxSeason = Math.max(...counts.keys());
		const lengths = [];
		for (let season = 1; season <= maxSeason; season++) {
			lengths.push(counts.get(season) || 0);
		}
		return lengths;
	}

	function absoluteFromSeasonEpisode(lengths, season, episode) {
		let absolute = Number(episode);
		if (!Number.isFinite(absolute) || absolute < 1) return null;
		for (let i = 0; i < Number(season) - 1; i++) {
			absolute += lengths[i] || 0;
		}
		return absolute;
	}

	function parseYearHint(value) {
		const match = String(value || "").match(/(19|20)\d{2}/);
		return match ? Number(match[0]) : null;
	}

	function collectTmdbFromMeta(meta, seriesInfo, state, isTv) {
		const fieldValues = [];
		const catalogIds = [];

		const pushObject = (obj) => {
			if (!obj) return;
			fieldValues.push(obj.tmdb_id, obj.tmdbId);
			catalogIds.push(obj.id);
		};

		if (isTv && seriesInfo) {
			pushObject(seriesInfo);
		}
		if (meta) {
			pushObject(meta);
			if (Array.isArray(meta.links)) {
				for (const link of meta.links) {
					catalogIds.push(link.url, link.name, link.id);
				}
			}
			if (Array.isArray(meta.extra)) {
				for (const item of meta.extra) {
					catalogIds.push(item.id, item.url, item.name);
				}
			}
		}
		if (seriesInfo && !isTv) {
			pushObject(seriesInfo);
		}
		if (state) {
			const libraryMeta =
				state.libraryItem?.content ||
				state.libraryItem?.state?.meta ||
				state.libraryItem?.meta;
			pushObject(libraryMeta);
			pushObject(state.selected);
		}

		for (const value of fieldValues) {
			const tmdbId = readTmdbIdField(value);
			if (tmdbId) return tmdbId;
		}
		for (const value of catalogIds) {
			const tmdbId = extractTmdbIdFromCatalogId(value);
			if (tmdbId) return tmdbId;
		}
		return null;
	}

	function buildTvEpisodeId(seriesInfo, state, meta) {
		if (!seriesInfo || seriesInfo.season == null || seriesInfo.episode == null) {
			return null;
		}
		const metaId = meta && meta.id ? String(meta.id) : "";
		const kitsuId = extractKitsuId(metaId);
		const seriesImdbId = pickSeriesImdbId(seriesInfo, state);
		const seriesTmdbId = collectTmdbFromMeta(meta, seriesInfo, state, true);
		const seriesPart =
			seriesImdbId ||
			(seriesTmdbId ? `tmdb:${seriesTmdbId}` : null) ||
			(meta && extractImdbId(meta.id)) ||
			(meta && extractTmdbIdFromCatalogId(meta.id) ? `tmdb:${extractTmdbIdFromCatalogId(meta.id)}` : null) ||
			(kitsuId ? `kitsu:${kitsuId}` : null);
		if (!seriesPart) return null;
		if (String(seriesPart).toLowerCase().startsWith("kitsu:")) {
			return `${seriesPart}:${seriesInfo.episode}`;
		}
		return `${seriesPart}:${seriesInfo.season}:${seriesInfo.episode}`;
	}

	function seriesTitleFromDisplayTitle(title) {
		return String(title || "")
			.replace(/\s+S\d{1,2}E\d{1,3}\s*$/i, "")
			.trim();
	}

	function isValidTmdbId(value) {
		const numeric = Number(value);
		return Number.isInteger(numeric) && numeric >= 1 && numeric <= 10000000;
	}

	function normalizeToggleValue(value, fallback = true) {
		if (value === true || value === "true" || value === 1 || value === "1") return true;
		if (value === false || value === "false" || value === 0 || value === "0") return false;
		return fallback;
	}

	function normalizeAutoSkipCountdown(value) {
		const parsed = Number(String(value ?? "").trim().replace(",", "."));
		if (!Number.isFinite(parsed)) return DEFAULT_AUTOSKIP_COUNTDOWN_SEC;
		return Math.min(MAX_AUTOSKIP_COUNTDOWN_SEC, Math.max(MIN_AUTOSKIP_COUNTDOWN_SEC, Math.round(parsed)));
	}

	function playbackReadyForSkip(snap) {
		if (!snap) return false;
		return Boolean(snap.playbackAdvanced && snap.timeFresh && !snap.seeking && !snap.buffering);
	}

	function shouldRefetchSegments(pathMatches, episodeId, requestedPath, activePath) {
		return Boolean(!pathMatches && episodeId && requestedPath !== activePath);
	}

	function getVideoDurationMs(video) {
		const playbackDuration = window.StremioCustomPlayback?.getDuration?.();
		if (Number.isFinite(playbackDuration) && playbackDuration > 0) {
			return Math.round(playbackDuration * 1000);
		}
		const durationSec = video && typeof video.duration === "number" ? video.duration : NaN;
		if (!Number.isFinite(durationSec) || durationSec <= 0) return null;
		const durationMs = Math.round(durationSec * 1000);
		return durationMs > 0 ? durationMs : null;
	}

	function formatClockTime(seconds) {
		if (seconds == null || !Number.isFinite(seconds)) return "";
		const total = Math.max(0, Math.round(seconds * 1000) / 1000);
		const h = Math.floor(total / 3600);
		const m = Math.floor((total % 3600) / 60);
		const s = Math.floor(total % 60);
		if (h > 0) {
			return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
		}
		return `${m}:${String(s).padStart(2, "0")}`;
	}

	function parseTimeInput(value) {
		const raw = String(value || "").trim();
		if (!raw) return null;
		if (/^\d+(\.\d+)?$/.test(raw)) {
			return Math.max(0, parseFloat(raw));
		}
		const parts = raw.split(":").map((part) => Number(part));
		if (parts.some((part) => !Number.isFinite(part))) return null;
		if (parts.length === 2) return parts[0] * 60 + parts[1];
		if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
		return null;
	}

	function readTimeFromSeekBarDom() {
		const labels = document.querySelectorAll('[class*="seek-bar-container"] [class*="label"]');
		for (const label of labels) {
			const text = (label.textContent || "").trim();
			if (!/^\d/.test(text) || text.startsWith("-")) continue;
			const parsed = parseTimeInput(text);
			if (parsed != null && Number.isFinite(parsed)) return parsed;
		}
		return null;
	}

	function readDurationFromSeekBarDom() {
		const labels = Array.from(document.querySelectorAll('[class*="seek-bar-container"] [class*="label"]'));
		const times = labels
			.map((label) => parseTimeInput((label.textContent || "").trim()))
			.filter((value) => value != null && Number.isFinite(value));
		if (times.length >= 2) return Math.max(...times);
		return null;
	}

	function resolvePlaybackTimeSec() {
		const api = window.StremioCustomPlayback;
		const snap = api?.getMpvSnapshot?.();
		const domTime = readTimeFromSeekBarDom();

		if (snap?.timeFresh && Number.isFinite(snap.position)) {
			if (snap.playbackAdvanced && domTime != null && domTime > snap.position + 1.5) {
				return domTime;
			}
			return snap.position;
		}

		if (snap && !snap.playbackAdvanced) {
			return Number.isFinite(snap.position) ? snap.position : 0;
		}

		if (domTime != null) return domTime;

		const shimTime = api?.getCurrentTime?.();
		if (Number.isFinite(shimTime) && shimTime > 0) return shimTime;

		const video =
			api?.getVideo?.() ||
			document.querySelector('[class*="player-container"] video') ||
			document.querySelector("video");
		if (video && Number.isFinite(video.currentTime) && video.currentTime > 0) {
			return video.currentTime;
		}

		return Number.isFinite(shimTime) ? shimTime : 0;
	}

	function resolvePlaybackDurationSec() {
		const api = window.StremioCustomPlayback;
		const domDuration = readDurationFromSeekBarDom();
		const shimDuration = api?.getDuration?.();
		if (Number.isFinite(shimDuration) && shimDuration > 0) {
			if (domDuration != null && domDuration > shimDuration + 1) {
				return domDuration;
			}
			return shimDuration;
		}
		if (domDuration != null && domDuration > 0) return domDuration;
		const video =
			api?.getVideo?.() ||
			document.querySelector('[class*="player-container"] video') ||
			document.querySelector("video");
		if (video && Number.isFinite(video.duration) && video.duration > 0) {
			return video.duration;
		}
		return null;
	}

	function getContributeButtonTemplate() {
		const container = document.querySelector(
			'[class*="player-container"] [class*="control-bar-buttons-container"]'
		);
		if (!container) return null;
		return container.querySelector('[class*="control-bar-button"]:not([class*="menu"])');
	}

	function buildContributeIconSvg(className) {
		const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		svg.setAttribute("viewBox", "-1 -1 26 26");
		svg.setAttribute("fill", "none");
		svg.setAttribute("stroke", "currentColor");
		svg.setAttribute("stroke-width", "1.625");
		svg.setAttribute("stroke-linecap", "round");
		svg.setAttribute("stroke-linejoin", "round");
		svg.setAttribute("aria-hidden", "true");
		if (className) {
			svg.setAttribute("class", className);
		}

		// Clock with an upward arrow: submit a timestamp.
		for (const d of ["M12 7v5l1.5 1", "M12.5 21a9 9 0 1 1 8.2-8", "m15 18 3-3 3 3", "M18 15v6"]) {
			const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
			path.setAttribute("d", d);
			svg.appendChild(path);
		}

		return svg;
	}

	function replaceContributeIcon(button) {
		const icon = button.querySelector("svg");
		const svg = buildContributeIconSvg(icon?.getAttribute("class") || "");
		if (icon) icon.replaceWith(svg);
		else button.appendChild(svg);
	}

	function isStaleContributeButton(button) {
		if (!button) return true;
		return !button.className.includes("control-bar-button");
	}

	function injectContributeStyles() {
		let style = document.getElementById(CONTRIBUTE_STYLE_ID);
		if (!style) {
			style = document.createElement("style");
			style.id = CONTRIBUTE_STYLE_ID;
			(document.head || document.documentElement).appendChild(style);
		}
		style.textContent = `
			#${CONTRIBUTE_PANEL_ID} .mystremio-panel-stepper { margin-bottom: 0.5rem; }
			#${CONTRIBUTE_PANEL_ID} input[type="text"] {
				width: 100%;
				height: 2.25rem;
				padding: 0 0.75rem;
				border-radius: 999px;
				border: 1px solid rgba(255, 255, 255, 0.14);
				background: rgba(0, 0, 0, 0.28);
				color: #fff;
				font-size: 0.875rem;
				font-variant-numeric: tabular-nums;
				text-align: center;
				user-select: text;
			}
			#${CONTRIBUTE_PANEL_ID} input[type="text"]::placeholder {
				color: rgba(255, 255, 255, 0.55);
			}
			#${CONTRIBUTE_PANEL_ID} :is(.tidb-contribute-mark-hint, .tidb-contribute-status) {
				margin-top: 1rem;
				font-size: 0.875rem;
				color: rgba(255, 255, 255, 0.72);
			}
			#${CONTRIBUTE_PANEL_ID} :is(.tidb-contribute-mark-hint, .tidb-contribute-status):empty {
				display: none;
			}
			#${CONTRIBUTE_PANEL_ID} .tidb-contribute-status.error {
				color: #ff8f8f;
			}
			#${CONTRIBUTE_PANEL_ID} .tidb-contribute-status.success {
				color: #9be49b;
			}
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] {
				cursor: default !important;
			}
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="nav-bar-layer"],
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="control-bar-layer"],
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="menu-layer"],
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="side-drawer-button-layer"],
			html.${CONTRIBUTE_OVERLAY_LOCK_CLASS} [class*="player-container"] [class*="seek-bar-container"] {
				opacity: 1 !important;
				visibility: visible !important;
				pointer-events: auto !important;
			}
			#${CONTRIBUTE_TOAST_ID} {
				position: fixed;
				left: 50%;
				bottom: 5.5rem;
				transform: translateX(-50%);
				z-index: 2147483646;
				max-width: min(28rem, calc(100vw - 2rem));
				padding: 0.75rem 1rem;
				border-radius: 12px;
				border: 1px solid rgba(255, 255, 255, 0.14);
				background: rgba(42, 42, 46, 0.88);
				color: #fff;
				font-size: 0.875rem;
				line-height: 1.4;
				text-align: center;
				box-shadow: 0 8px 32px rgba(0, 0, 0, 0.38);
				display: none;
				pointer-events: none;
			}
			#${CONTRIBUTE_TOAST_ID}.visible {
				display: block;
			}
			#${CONTRIBUTE_TOAST_ID}.success {
				border-color: rgba(74, 222, 128, 0.45);
			}
			#${CONTRIBUTE_TOAST_ID}.error {
				border-color: rgba(248, 113, 113, 0.45);
			}
		`;
	}

	class IntroSkipPlugin {
		constructor() {
			this.video = null;
			this.episodeId = null;
			this.title = null;
			this.seriesTitle = null;
			this.segments = emptySegments();
			this.activeSegment = null;
			this.displayedSegmentType = null;
			this._displayedSegment = null;
			this.skipButtonTimeout = null;
			this.overlayObserver = null;
			this.userApiKey = "";
			this.introDbApiKey = "";
			this.useTheIntroDb = true;
			this.useIntroDb = true;
			this.useAniSkip = true;
			this.useChapters = true;
			this.analyticsEnabled = true;
			this.autoSkipCountdownSec = DEFAULT_AUTOSKIP_COUNTDOWN_SEC;
			this.skipCreditsToEnd = false;
			this.theme = "glass";
			this.segmentButtonVisibility = Object.fromEntries(SEGMENT_TYPES.map((type) => [type, true]));
			this.onTimeUpdate = null;
			this.onSeekedHandler = null;
			this.onMouseMoveHandler = null;
			this.onLoadedMetadataHandler = null;
			this.settingsReady = this.initializeSettings();
			this._checkingPlayback = false;
			this._lastSeenUrl = null;
			this._lastStateContext = null;
			this._lastStateCheckAt = 0;
			this._lastVideoSource = null;
			this._lastFetchedDurationMs = null;
			this._checkTimer = null;
			this._observer = null;
			this._autoSkippedKeys = new Set();
			this._autoSkipCancelledKeys = new Set();
			this._fetchRequestedPath = null;
			this._fetchGeneration = 0;
			this._segmentsLoadedEpisodeId = null;
			this.mediaImdbId = null;
			this.seriesImdbId = null;
			this.playbackSeason = null;
			this.playbackEpisode = null;
			this.resolvedTmdbId = null;
			this.contributePanelOpen = false;
			this.contributeMarkedStartSec = null;
			this.contributeSelectedSegment = "intro";
			this.contributeSubmitTarget = SUBMIT_TARGET_THEINTRODB;
			this.contributeSubmitting = false;
			this.contributeOutsideHandler = null;
			this.contributeKeyHandler = null;
			this.contributeDismissGuardUntil = 0;
			this.contributeFormDraft = null;
			this.contributeResumeOnClose = false;
			this.contributeOverlayTimer = null;
			this.contributeToastTimer = null;
			this.contributeUiWatcher = null;
			this.init();
		}

		init() {
			this.startDomObserver();
			this._checkTimer = setInterval(() => this.checkPlaybackChange(), 700);
			document.addEventListener("stremio-custom-route-change", () => {
				this._lastSeenUrl = null;
				setTimeout(() => {
					this.checkPlaybackChange();
					this.ensureContributeUi();
				}, 80);
			});
			document.addEventListener("stremio-custom-episode-ended", () => {
				const stream = this._lastStateContext && this._lastStateContext.stream;
				deleteFileSegmentCacheForUnload(stream);
				this.segments = emptySegments();
				this._segmentsLoadedEpisodeId = null;
				this._segmentsStreamPath = null;
				this.activeSegment = null;
				this._fetchGeneration += 1;
				this._fetchRequestedPath = null;
				this.stopSegmentWatcher();
				this.removeActiveButton();
				document.querySelectorAll(".segment-highlight").forEach((node) => node.remove());
			});
			document.addEventListener("stremio-custom-stream-started", (event) => {
				const path = String(event?.detail?.path || "");
				if (!path || path === this._activeStreamPath) return;
				this._activeStreamPath = path;
				this._segmentsStreamPath = null;
				this.segments = emptySegments();
				this._segmentsLoadedEpisodeId = null;
				this.activeSegment = null;
				this._fetchGeneration += 1;
				this._fetchRequestedPath = null;
				this._autoSkippedKeys.clear();
				this._autoSkipCancelledKeys.clear();
				this.stopSegmentWatcher();
				this.removeActiveButton();
				document.querySelectorAll(".segment-highlight").forEach((node) => node.remove());
			});
			document.addEventListener("mystremio-chapters", () => this.applyChapterSegments());
			this.checkPlaybackChange();
			this.settingsReady.then(() => this.loadSettings()).then(() => {
				this.ensureContributeUi();
				this.startContributeUiWatcher();
			}).catch(() => {});
		}

		startDomObserver() {
			if (this._observer || typeof MutationObserver === "undefined") return;
			this._observer = new MutationObserver(() => {
				if (!this.isOnPlayerRoute()) return;
				this.checkPlaybackChange();
			});
			this._observer.observe(document.body, {
				childList: true,
				subtree: true
			});
		}

		stopDomObserver() {
			if (!this._observer) return;
			this._observer.disconnect();
			this._observer = null;
		}

		/**
		 * @returns {boolean}
		 */
		isOverlayHidden() {
			const el = document.querySelector('[class*="player-container"]');
			if (!el) return false;
			for (const className of el.classList) {
				if (String(className).includes("overlayHidden")) return true;
			}
			return false;
		}

		startContributeUiWatcher() {
			if (this.contributeUiWatcher) return;
			this.contributeUiWatcher = window.setInterval(() => {
				if (!this.isOnPlayerRoute()) return;
				if (!this.hasAnySubmitApiKey()) return;
				if (this.isOverlayHidden()) return;
				this.ensureContributeUi();
			}, 1000);
		}

		stopContributeUiWatcher() {
			if (!this.contributeUiWatcher) return;
			window.clearInterval(this.contributeUiWatcher);
			this.contributeUiWatcher = null;
		}

		async initializeSettings() {
			const api = window.StremioCustomAPI || window.StremioEnhancedAPI;
			if (!api) {
				return;
			}

			if (window.__tidbSettingsRegistered) {
				return;
			}

			try {
				const schema = [{
						key: USE_THEINTRODB_SETTING,
						type: "toggle",
						label: "TheIntroDB",
						description:
							"Load intro, recap, credits, and preview segments from TheIntroDB. Disable to ignore this provider entirely.",
						defaultValue: true
					},
					{
						key: TIDB_API_KEY_SETTING,
						type: "input",
						label: "API Key",
						description:
							"Copy your full API key from theintrodb.org Docs/API (format: theintrodb:user_…:…). Required for TheIntroDB submissions.",
						defaultValue: ""
					},
					{
						key: USE_INTRODB_SETTING,
						type: "toggle",
						label: "IntroDB",
						description:
							"Load intro, recap, and credits segments from IntroDB. Disable to ignore this provider entirely.",
						defaultValue: true
					},
					{
						key: INTRODB_API_KEY_SETTING,
						type: "input",
						label: "API Key",
						description:
							"Copy your API key from introdb.app (format: idb_…). Required for IntroDB submissions.",
						defaultValue: ""
					},
					{
						key: USE_ANISKIP_SETTING,
						type: "toggle",
						label: "AniSkip",
						description:
							"Load opening/ending/recap skip times from AniSkip (best with Kitsu titles). Fetch-only — no submit.",
						defaultValue: true
					},
					{
						key: USE_CHAPTERS_SETTING,
						type: "toggle",
						label: "Chapters",
						description:
							"Use the file's chapters (Opening, Ending, Recap, Preview) when no provider has that segment, and offer to submit them.",
						defaultValue: true
					}
				];

				for (const segmentType of SEGMENT_TYPES) {
					schema.push({
						key: SEGMENT_BUTTON_SETTINGS[segmentType],
						type: "toggle",
						label: `Show ${capitalize(segmentType)} Button`,
						defaultValue: true
					});
				}

				schema.push({
					key: AUTOSKIP_COUNTDOWN_SETTING,
					type: "input",
					inputType: "number",
					label: "AutoSkip delay (seconds)",
					description: `Seconds to wait before AutoSkip jumps over a segment (${MIN_AUTOSKIP_COUNTDOWN_SEC}–${MAX_AUTOSKIP_COUNTDOWN_SEC}). Default ${DEFAULT_AUTOSKIP_COUNTDOWN_SEC}.`,
					placeholder: String(DEFAULT_AUTOSKIP_COUNTDOWN_SEC),
					defaultValue: String(DEFAULT_AUTOSKIP_COUNTDOWN_SEC)
				});

				schema.push({
					key: SKIP_CREDITS_TO_END_SETTING,
					type: "toggle",
					label: "Skip credits to episode end",
					description:
						"When on, skipping a credits segment jumps to the end of the episode instead of the marked credits end. Off by default.",
					defaultValue: false
				});

				schema.push({
					key: ANALYTICS_SETTING,
					type: "toggle",
					label: "Anonymous usage reporting",
					description: "Send anonymous feature usage events (e.g. button shown/clicked) to help improve the plugin. No media IDs or titles are sent.",
					defaultValue: true
				});

				await api.registerSettings(PLUGIN_ID, schema);
				window.__tidbSettingsRegistered = true;
				if (api.onSettingsSaved) {
					api.onSettingsSaved(PLUGIN_ID, () => {
						this.loadSettings().then(() => {
							this.ensureContributeUi();
							this.updateContributeSubmitTargetVisibility();
							if (this.isOnPlayerRoute() && this.episodeId) {
								this.fetchData().catch(() => {});
							}
						}).catch(() => {});
					});
				}
			} catch (err) {
				const message = err && err.message ? String(err.message) : "";
				if (message.includes("settings schema registered")) {
					window.__tidbSettingsRegistered = true;
					return;
				}
				console.warn(`${LOG_PREFIX} Failed to register settings:`, err);
			}
		}

		getSettingsApi() {
			return window.StremioCustomAPI || window.StremioEnhancedAPI || null;
		}

		getSetting(key) {
			const api = this.getSettingsApi();
			return api ? api.getSetting(PLUGIN_ID, key) : Promise.resolve(null);
		}

		getCrossPluginSetting(pluginId, key) {
			const api = this.getSettingsApi();
			return api ? api.getSetting(pluginId, key) : Promise.resolve(null);
		}

		async loadSettings() {
			const api = this.getSettingsApi();
			if (!api) return;

			this.theme = resolveThemeName();
			this.useTheIntroDb = normalizeToggleValue(await this.getSetting(USE_THEINTRODB_SETTING));
			this.useIntroDb = normalizeToggleValue(await this.getSetting(USE_INTRODB_SETTING));
			this.useAniSkip = normalizeToggleValue(await this.getSetting(USE_ANISKIP_SETTING));
			this.useChapters = normalizeToggleValue(await this.getSetting(USE_CHAPTERS_SETTING));
			this.applyChapterSegments();
			this.userApiKey = normalizeTheIntroDbApiKey(await this.getSetting(TIDB_API_KEY_SETTING));
			this.introDbApiKey = normalizeIntroDbApiKey(await this.getSetting(INTRODB_API_KEY_SETTING));
			this.analyticsEnabled = normalizeToggleValue(await this.getSetting(ANALYTICS_SETTING));
			this.autoSkipCountdownSec = normalizeAutoSkipCountdown(await this.getSetting(AUTOSKIP_COUNTDOWN_SETTING));
			this.skipCreditsToEnd = normalizeToggleValue(
				await this.getSetting(SKIP_CREDITS_TO_END_SETTING),
				false
			);
			if (this.analyticsEnabled) initAnalyticsOnce();

			const visibility = {};
			for (const [segmentType, settingKey] of Object.entries(SEGMENT_BUTTON_SETTINGS)) {
				visibility[segmentType] = normalizeToggleValue(await this.getSetting(settingKey));
			}
			this.segmentButtonVisibility = visibility;
			if (this.isOnPlayerRoute()) {
				this.ensureContributeUi();
			}
		}

		track(eventName, props) {
			if (!this.analyticsEnabled) return;
			initAnalyticsOnce();
			aptabaseTrackEvent(eventName, props);
		}

		/**
		 * Fills the segment types no provider has from the file's chapters (window.__mystremioChapters, set by the
		 * shell's playback module), or takes them away again when the Chapters setting is off.
		 */
		applyChapterSegments() {
			if (!this.episodeId) return;
			const found = this.useChapters ? chapterSegments(window.__mystremioChapters) : emptySegments();
			const next = { ...this.segments };
			let changed = false;
			for (const type of SEGMENT_TYPES) {
				const have = (this.segments[type] || [])[0];
				if (have && !have.chapter) continue;
				const want = found[type][0];
				if (have && want && have.start === want.start && have.end === want.end) continue;
				if (!have && !want) continue;
				next[type] = want ? [want] : [];
				changed = true;
			}
			if (!changed) return;
			this.segments = next;
			this._segmentsLoadedEpisodeId = this.episodeId;
			this.waitAndHighlight();
			this.startSegmentWatcher();
		}

		canSubmitChapterSegment(segmentType) {
			return this.canSubmitToTheIntroDb() || (this.canSubmitToIntroDb() && this.isSegmentSupportedByIntroDb(segmentType));
		}

		/**
		 * "Submit intro" on the skip button of a chapter segment: sends the chapter's times to every provider the
		 * user can submit to, through the same requests as the contribute panel. On success the segment counts as
		 * the user's own, so the button goes away.
		 */
		async submitChapterSegment(segment, pill) {
			if (this.contributeSubmitting) return;
			const durationMs = getVideoDurationMs(this.getPlaybackVideo());
			const durationSec = this.getPlaybackDurationSec();
			if (durationMs == null) {
				this.showContributeToast(msT("Episode duration not available yet — please wait a moment."), "error");
				return;
			}
			const times = this.normalizeSubmissionTimes(segment.type, segment.start, segment.end, durationSec);
			if (times.error) {
				this.showContributeToast(times.error, "error");
				return;
			}
			this.contributeSubmitting = true;
			pill.disabled = true;
			try {
				const mediaContext = await this.prepareSubmissionMediaContext(durationMs);
				if (!mediaContext || (!mediaContext.imdbId && !mediaContext.tmdbId)) {
					this.showContributeToast(
						msT("Could not resolve a valid IMDB or TMDB ID for this title. Use a Cinemeta/IMDB-linked source."),
						"error"
					);
					return;
				}
				const jobs = [];
				if (this.canSubmitToTheIntroDb()) {
					jobs.push(this.submitToTheIntroDb(segment.type, times.start, times.end, durationMs, mediaContext));
				}
				if (this.canSubmitToIntroDb() && this.isSegmentSupportedByIntroDb(segment.type)) {
					jobs.push(this.submitToIntroDb(segment.type, times.start, times.end, mediaContext, durationSec));
				}
				const settled = await Promise.all(jobs);
				const ok = settled.filter((result) => result.ok);
				if (!ok.length) {
					this.showContributeToast(settled.map((result) => result.message).find(Boolean) || msT("Submission failed."), "error");
					return;
				}
				this.showContributeToast(
					ok.length === 1 ? formatSubmissionSuccessMessage(ok[0], ok[0].label) : formatCombinedSubmissionSuccessMessage(ok),
					"success"
				);
				this.track("timestamp_submitted", { segment: segment.type, target: "chapter" });
				const list = this.segments[segment.type] || [];
				if (list[0] && list[0].chapter) {
					this.segments = { ...this.segments, [segment.type]: [{ start: list[0].start, end: list[0].end }] };
				}
				pill.remove();
			} catch (error) {
				console.error(`${LOG_PREFIX} Chapter submit failed:`, error);
				this.showContributeToast(msT("Network error while submitting."), "error");
			} finally {
				this.contributeSubmitting = false;
				pill.disabled = false;
			}
		}

		isSegmentButtonEnabled(segmentType) {
			if (!this.segmentButtonVisibility || !(segmentType in this.segmentButtonVisibility)) {
				return true;
			}
			return this.segmentButtonVisibility[segmentType] !== false;
		}

		getPlaybackVideo() {
			return (
				window.StremioCustomPlayback?.getVideo?.() ||
				document.querySelector('[class*="player-container"] video') ||
				document.querySelector("video")
			);
		}

		findActiveSegment(currentTime, duration) {
			if (!Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) {
				return null;
			}

			for (const segmentType of SEGMENT_TYPES) {
				const segmentList = this.segments[segmentType] || [];
				for (const segment of segmentList) {
					const end = resolveSegmentEndSec(segmentType, segment, duration);
					if (end == null || !(currentTime >= segment.start && currentTime < end)) continue;
					return {
						type: segmentType,
						start: segment.start,
						end,
						chapter: Boolean(segment.chapter)
					};
				}
			}

			return null;
		}

		getAutoSkipKey(seg) {
			return `${this.episodeId || "unknown"}:${seg.type}:${seg.start}`;
		}

		resolveSkipTarget(seg, duration) {
			if (
				seg?.type === "credits" &&
				this.skipCreditsToEnd &&
				Number.isFinite(duration) &&
				duration > 0
			) {
				return duration;
			}
			return seg?.end;
		}

		seekToSegment(video, segment) {
			if (!video || !segment || !this.isPlaybackReadyForSkip()) return false;
			const duration = window.StremioCustomPlayback?.getDuration?.() || video.duration;
			const target = this.resolveSkipTarget(segment, duration);
			if (target == null || !Number.isFinite(target)) return false;
			const now = this.getPlaybackCurrentTime(video);
			if (!(now >= segment.start && now < target)) return false;
			const skipKey = this.getAutoSkipKey(segment);
			try {
				video.currentTime = target;
			} catch (error) {
				console.warn(`${LOG_PREFIX} Skip seek failed:`, error);
				this._autoSkippedKeys.add(skipKey);
				return false;
			}
			this._autoSkippedKeys.add(skipKey);
			console.log(`${LOG_PREFIX} Skipping ${segment.type}: targetTime=${target}`);
			return true;
		}

		tryAutoSkip(video, seg) {
			const skipKey = this.getAutoSkipKey(seg);
			if (this._autoSkippedKeys.has(skipKey)) {
				this.removeActiveButton();
				this.displayedSegmentType = null;
				return true;
			}
			if (!this.seekToSegment(video, seg)) return false;
			this.removeActiveButton();
			this.displayedSegmentType = null;
			this.track("auto_skip", {
				segment: seg.type
			});
			return true;
		}

		getPlaybackCurrentTime(video) {
			return resolvePlaybackTimeSec();
		}

		isPlaybackReadyForSkip() {
			return playbackReadyForSkip(window.StremioCustomPlayback?.getMpvSnapshot?.());
		}

		isSkipButtonShowReady() {
			const snap = window.StremioCustomPlayback?.getMpvSnapshot?.();
			if (!snap) return false;
			return Boolean(snap.hasStream && (snap.timeFresh || Number.isFinite(snap.position)));
		}

		syncSkipButton() {
			const video = this.getPlaybackVideo();
			const duration = this.getPlaybackDurationSec() || video?.duration;
			if (!video || !Number.isFinite(duration) || duration <= 0) {
				this.removeActiveButton();
				this.activeSegment = null;
				return;
			}
			if (
				Object.values(this.segments).flat().length &&
				Math.abs((this._highlightDurationSec || 0) - duration) >= 1
			) {
				this.highlightRangeOnBar();
			}

			if (!this.episodeId || this._segmentsLoadedEpisodeId !== this.episodeId) {
				this.removeActiveButton();
				this.activeSegment = null;
				return;
			}

			this.video = video;
			const currentTime = this.getPlaybackCurrentTime(video);
			let seg = this.findActiveSegment(currentTime, duration);
			this.activeSegment = seg;

			if (!seg) {
				this.removeActiveButton();
				return;
			}

			if (this._autoSkippedKeys.has(this.getAutoSkipKey(seg))) {
				this.removeActiveButton();
				return;
			}

			if (!this.isSegmentButtonEnabled(seg.type)) {
				this.removeActiveButton();
				return;
			}

			const existing = document.getElementById(ACTIVE_BTN_ID);
			const segKey = this.getSkipSegmentKey(seg);
			if (existing) {
				const existingKey = existing.getAttribute("data-segment-key");
				if (existingKey === segKey || segmentsOverlap(this._displayedSegment, seg)) {
					this.updateSkipButtonSegment(existing, seg);
					this.syncSkipButtonChromeVisibility();
					this.syncAutoSkipCountdown(video, seg);
					return;
				}
			}

			if (!this.isSkipButtonShowReady()) {
				return;
			}

			this.showSkipButton(seg);
		}

		startSegmentWatcher() {
			if (this.segmentWatcher) clearInterval(this.segmentWatcher);
			this.syncSkipButton();
			this.segmentWatcher = setInterval(() => {
				// Keep syncing during grace even if chrome is hidden; after grace,
				// chrome visibility is handled separately but segment exit still needs sync.
				this.syncSkipButton();
				this.syncSkipButtonChromeVisibility();
			}, 300);
			this.startSkipChromeWatcher();
		}

		stopSegmentWatcher() {
			if (this.segmentWatcher) {
				clearInterval(this.segmentWatcher);
				this.segmentWatcher = null;
			}
			this.stopSkipChromeWatcher();
		}

		hasTheIntroDbApiKey() {
			return Boolean(this.userApiKey);
		}

		hasIntroDbApiKey() {
			return Boolean(this.introDbApiKey);
		}

		isTheIntroDbServiceEnabled() {
			return this.useTheIntroDb === true;
		}

		isIntroDbServiceEnabled() {
			return this.useIntroDb === true;
		}

		isAniSkipServiceEnabled() {
			return this.useAniSkip === true;
		}

		canLoadFromAnyProvider() {
			return (
				this.isTheIntroDbServiceEnabled() ||
				this.isIntroDbServiceEnabled() ||
				this.isAniSkipServiceEnabled()
			);
		}

		canSubmitToTheIntroDb() {
			return this.isTheIntroDbServiceEnabled() && this.hasTheIntroDbApiKey();
		}

		canSubmitToIntroDb() {
			return this.isIntroDbServiceEnabled() && this.hasIntroDbApiKey();
		}

		hasAnySubmitApiKey() {
			return this.canSubmitToTheIntroDb() || this.canSubmitToIntroDb();
		}

		canChooseSubmitTarget() {
			return this.canSubmitToTheIntroDb() && this.canSubmitToIntroDb();
		}

		/**
		 * Resolve the effective submit target from the panel selection and configured keys.
		 *
		 * @param {string} selectedValue Panel selection value.
		 * @returns {string|null} `theintrodb`, `introdb`, `both`, or null when no provider is available.
		 */
		resolveSubmitTarget(selectedValue) {
			if (this.canChooseSubmitTarget()) {
				if (selectedValue === SUBMIT_TARGET_INTRODB || selectedValue === SUBMIT_TARGET_BOTH) {
					return selectedValue;
				}
				return SUBMIT_TARGET_THEINTRODB;
			}
			if (this.canSubmitToTheIntroDb()) return SUBMIT_TARGET_THEINTRODB;
			if (this.canSubmitToIntroDb()) return SUBMIT_TARGET_INTRODB;
			return null;
		}

		isSegmentSupportedByIntroDb(segmentType) {
			return mapSegmentTypeToIntroDb(segmentType) != null;
		}

		getTidbHeaders() {
			const headers = {
				"User-Agent": PLUGIN_USER_AGENT
			};

			if (this.userApiKey) {
				headers.Authorization = `Bearer ${this.userApiKey}`;
			}

			return headers;
		}

		getIntroDbHeaders() {
			return {
				"User-Agent": PLUGIN_USER_AGENT,
				"X-API-Key": this.introDbApiKey,
				Accept: "application/json",
				"Content-Type": "application/json"
			};
		}

		async validateApiKey() {
			if (!this.userApiKey) return false;
			try {
				const res = await fetch(`${THEINTRODB_SERVER_URL}/user/stats`, {
					headers: {
						...this.getTidbHeaders(),
						Accept: "application/json"
					},
					credentials: "omit"
				});
				return res.ok;
			} catch (_) {
				return false;
			}
		}

		formatSubmitAuthError(apiMessage, provider) {
			const message = String(apiMessage || "").trim();
			if (provider === SUBMIT_TARGET_INTRODB) {
				if (message.toLowerCase().includes("invalid api key")) {
					return `${message}. ${formatIntroDbApiKeyHint()}`;
				}
				return message;
			}
			if (
				message.toLowerCase().includes("invalid or expired token") ||
				message.toLowerCase().includes("invalid api key") ||
				message.toLowerCase().includes("missing authorization")
			) {
				return `${message}. ${formatTheIntroDbApiKeyHint()}`;
			}
			return message;
		}

		getVideoSource(video) {
			return video ? (video.currentSrc || video.src || video.getAttribute("src") || null) : null;
		}

		extractTitleFromDocument() {
			const raw = document && document.title ? String(document.title).trim() : "";
			if (!raw) {
				return null;
			}
			const cleaned = raw.replace(/\s+-\s+Stremio.*$/i, "").trim();
			return cleaned || raw;
		}

		async resolvePlaybackContext(urlChanged, sourceChanged) {
			const now = Date.now();
			const routeIds = this.extractIdsFromPlayerRoute();
			const urlEpisodeId = routeIds && routeIds.episodeId ? routeIds.episodeId : this.extractEpisodeIdFromUrl();
			const parsedUrl = urlEpisodeId ? parseTvEpisodeId(urlEpisodeId) : null;
			const urlContext = urlEpisodeId
				? {
					episodeId: urlEpisodeId,
					title: this.extractTitleFromDocument(),
					imdbId: (routeIds && routeIds.imdbId) || extractImdbId(urlEpisodeId) || parsedUrl?.imdbId || null,
					tmdbId: (routeIds && routeIds.tmdbId) || parsedUrl?.tmdbId || extractTmdbIdFromCatalogId(urlEpisodeId) || null,
					season: parsedUrl?.season ?? routeIds?.season ?? null,
					episode: parsedUrl?.episode ?? routeIds?.episode ?? null
				}
				: null;

			const shouldRefreshState = sourceChanged || urlChanged || now - this._lastStateCheckAt > 5000 || !this._lastStateContext;
			if (!shouldRefreshState && !urlChanged) {
				return this.mergePlaybackContext(this._lastStateContext, urlContext);
			}

			if (urlContext && urlContext.episodeId) {
				if (shouldRefreshState) {
					this._lastStateCheckAt = now;
					this.getPlaybackContextFromState()
						.then((state) => {
							this._lastStateContext = state;
						})
						.catch(() => {});
				}
				return this.mergePlaybackContext(this._lastStateContext, urlContext);
			}

			if (shouldRefreshState) {
				this._lastStateCheckAt = now;
				this._lastStateContext = await this.getPlaybackContextFromState();
			}

			return this.mergePlaybackContext(this._lastStateContext, urlContext);
		}

		/**
		 * Core player meta wins. Hash IDs fill gaps; magnet/filename never supply IMDb.
		 * @param {object|null} stateContext
		 * @param {object|null} urlContext
		 */
		mergePlaybackContext(stateContext, urlContext) {
			if (!stateContext && !urlContext) return null;
			if (!stateContext) return urlContext;
			if (!urlContext) return stateContext;
			const stateId = String(stateContext.episodeId || "");
			const urlId = String(urlContext.episodeId || "");
			return {
				...urlContext,
				...stateContext,
				episodeId: pickRicherEpisodeId(stateId, urlId),
				imdbId: stateContext.imdbId || urlContext.imdbId || null,
				tmdbId: stateContext.tmdbId || urlContext.tmdbId || null,
				season: stateContext.season ?? urlContext.season ?? null,
				episode: stateContext.episode ?? urlContext.episode ?? null,
				title: stateContext.title || urlContext.title || null,
				seriesTitle: stateContext.seriesTitle || urlContext.seriesTitle || null
			};
		}

		isOnPlayerRoute() {
			return /#\/player/.test(window.location.href);
		}

		async checkPlaybackChange() {
			if (this._checkingPlayback) return;
			this._checkingPlayback = true;

			const video = this.getPlaybackVideo();
			try {
				if (!video) return;
				const currentUrl = window.location.href;
				const urlChanged = currentUrl !== this._lastSeenUrl;
				const videoChanged = video !== this.video;
				const currentVideoSource = this.getVideoSource(video);
				const sourceChanged = Boolean(currentVideoSource && currentVideoSource !== this._lastVideoSource);
				this._lastSeenUrl = currentUrl;
				this._lastVideoSource = currentVideoSource;

				const context = await this.resolvePlaybackContext(urlChanged, sourceChanged);
				const nextEpisodeId = context && context.episodeId ? context.episodeId : null;
				if (!nextEpisodeId) {
					if (this.isOnPlayerRoute()) {
						this.removeActiveButton();
						this.ensureContributeUi();
					} else {
						this.removeContributeUi();
					}
					return;
				}

				const episodeChanged = nextEpisodeId !== this.episodeId;
				if (episodeChanged || videoChanged || sourceChanged) {
					this.removeActiveButton();
				}
				if (!episodeChanged && !videoChanged && !urlChanged) {
					const pathMatches =
						!this._activeStreamPath || this._segmentsStreamPath === this._activeStreamPath;
					const durationMs = getVideoDurationMs(video);
					if (pathMatches && durationMs != null && durationMs !== this._lastFetchedDurationMs) {
						this.fetchData().catch(() => {});
					}
					if (shouldRefetchSegments(pathMatches, this.episodeId, this._fetchRequestedPath, this._activeStreamPath)) {
						this._fetchRequestedPath = this._activeStreamPath || "";
						this.fetchData().catch(() => {});
					}
					// Chapters can arrive before the episode is known, and providers can disable all fetching.
					this.applyChapterSegments();
					if (
						pathMatches &&
						!this.segmentWatcher &&
						Object.values(this.segments).flat().length > 0
					) {
						this.startSegmentWatcher();
					}
					this.ensureContributeUi();
					return;
				}
				if (this.video || this.episodeId) this.cleanup();

				this.video = video;
				this.episodeId = nextEpisodeId;
				this.title = context.title || null;
				this.seriesTitle = context.seriesTitle || seriesTitleFromDisplayTitle(context.title) || null;
				this.mediaImdbId = context.imdbId || extractImdbId(nextEpisodeId) || null;
				this.seriesImdbId = context.seriesImdbId || null;
				this.playbackSeason = context.season ?? null;
				this.playbackEpisode = context.episode ?? null;
				this.resolvedTmdbId =
					(context.tmdbId && isValidTmdbId(context.tmdbId) ? Number(context.tmdbId) : null) ||
					extractTmdbIdFromCatalogId(nextEpisodeId) ||
					null;

				if (!this.onLoadedMetadataHandler) this.onLoadedMetadataHandler = () => this.checkPlaybackChange();
				this.video.removeEventListener("loadedmetadata", this.onLoadedMetadataHandler);
				this.video.addEventListener("loadedmetadata", this.onLoadedMetadataHandler);

				await this.settingsReady;
				this.loadSettings().catch(() => {});

				console.log(`${LOG_PREFIX} \nEpisode ID: ${this.episodeId}, \nTitle: ${this.title || "Unknown Title"}`);
				this.fetchData().catch((error) => {
					console.error(`${LOG_PREFIX} Segment fetch failed:`, error);
				});
				this.attachUiObservers();
				this.ensureContributeUi();
			} finally {
				this._checkingPlayback = false;
			}
		}

		extractEpisodeIdFromUrl() {
			const routeIds = this.extractIdsFromPlayerRoute();
			if (routeIds && routeIds.episodeId) {
				return routeIds.episodeId;
			}

			const url = window.location.href;
			let m = url.match(/\/detail\/series\/([^/?#]+)\/(\d+)\/(\d+)/);
			if (m) {
				const episodeId = `${m[1]}:${m[2]}:${m[3]}`;
				return episodeId;
			}
			m = url.match(/\/detail\/series\/([^/?#]+)/);
			if (m) {
				const s = url.match(/[?&]season=(\d+)/),
					e = url.match(/[?&]episode=(\d+)/);
				if (s && e) {
					const episodeId = `${m[1]}:${s[1]}:${e[1]}`;
					return episodeId;
				}
			}
			m = url.match(/\/detail\/movie\/([^/?#]+)/);
			if (m) {
				const episodeId = m[1].split(":")[0];
				return episodeId;
			}

			try {
				const decoded = decodeURIComponent(url);

				m = decoded.match(/\/series\/[^/]+\/([^/?#]+)/);
				if (m) {
					const parts = m[1].split(":");
					if (parts.length >= 3) {
						const episodeId = `${parts[0]}:${parts[1]}:${parts[2]}`;
						return episodeId;
					}
				}

				m = decoded.match(/\/movie\/([^/]+)\/([^/?#]+)/);
				if (m) {
					for (const candidate of [m[2], m[1]]) {
						if (!candidate) continue;
						const imdbMatch = String(candidate).match(/tt\d{7,8}/);
						if (imdbMatch) {
							return imdbMatch[0];
						}
						const raw = String(candidate).split(":")[0];
						if (/^\d+$/.test(raw)) {
							return raw;
						}
						if (raw) {
							return raw;
						}
					}
				}
			} catch (_) {}

			return null;
		}

		extractIdsFromPlayerRoute() {
			const sources = [
				window.location.hash || "",
				decodeURIComponent(window.location.hash || "")
			];
			for (const source of sources) {
				const tvMatch = source.match(/(tt\d{7,8})[:/](\d{1,3})[:/](\d{1,4})(?:\b|$)/i);
				if (tvMatch) {
					const imdbId = tvMatch[1].toLowerCase();
					return {
						episodeId: `${imdbId}:${tvMatch[2]}:${tvMatch[3]}`,
						imdbId,
						season: Number(tvMatch[2]),
						episode: Number(tvMatch[3])
					};
				}
			}
			for (const source of sources) {
				const imdbMatch = source.match(/(tt\d{7,8})/i);
				if (imdbMatch) {
					const imdbId = imdbMatch[1].toLowerCase();
					return {
						episodeId: imdbId,
						imdbId
					};
				}
			}
			return null;
		}

		async getPlaybackContextFromState() {
			const state = await this.waitForPlayerState();
			const meta =
				state && state.metaItem && state.metaItem.content
					? state.metaItem.content
					: state && state.meta
						? state.meta
						: state && state.selected && state.selected.meta
							? state.selected.meta
							: null;
			if (!meta || !meta.id) return null;

			const seriesInfo = state.seriesInfo;
			const parsedMeta = parseTvEpisodeId(meta.id);
			const selectedVideoId =
				(state.selected && (state.selected.videoId || state.selected.id)) || null;
			const parsedSelected = parseTvEpisodeId(selectedVideoId);
			const fromSeriesInfo =
				seriesInfo &&
				isPlausibleSeason(seriesInfo.season) &&
				isPlausibleEpisode(seriesInfo.episode);
			const season = fromSeriesInfo
				? Number(seriesInfo.season)
				: parsedMeta?.season || parsedSelected?.season || null;
			const episode = fromSeriesInfo
				? Number(seriesInfo.episode)
				: parsedMeta?.episode || parsedSelected?.episode || null;
			const isTv = isPlausibleSeason(season) && isPlausibleEpisode(episode);
			const episodeId = pickRicherEpisodeId(
				fromSeriesInfo ? buildTvEpisodeId(seriesInfo, state, meta) : null,
				pickRicherEpisodeId(String(meta.id), selectedVideoId)
			);

			let title = meta.name ? String(meta.name) : null;
			const seriesTitle = title;
			if (title && isTv) {
				title = `${title} S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`;
			}

			const seriesImdbId = isTv ? pickSeriesImdbId(seriesInfo, state) : null;
			const imdbId = seriesImdbId || collectImdbFromMeta(meta, seriesInfo, state);
			const tmdbId = collectTmdbFromMeta(meta, seriesInfo, state, isTv);
			const stream =
				(state && state.stream) ||
				(state && state.selected && state.selected.stream) ||
				null;

			return {
				episodeId,
				title,
				seriesTitle,
				imdbId,
				seriesImdbId,
				tmdbId,
				meta,
				stream,
				season: isTv ? Number(season) : null,
				episode: isTv ? Number(episode) : null
			};
		}

		async prepareSubmissionMediaContext(durationMs) {
			const stateContext = await this.getPlaybackContextFromState();
			if (stateContext) {
				if (stateContext.episodeId) this.episodeId = stateContext.episodeId;
				if (stateContext.imdbId) this.mediaImdbId = stateContext.imdbId;
				if (stateContext.seriesImdbId) this.seriesImdbId = stateContext.seriesImdbId;
				if (stateContext.title) this.title = stateContext.title;
				if (stateContext.seriesTitle) this.seriesTitle = stateContext.seriesTitle;
				if (stateContext.season != null) this.playbackSeason = stateContext.season;
				if (stateContext.episode != null) this.playbackEpisode = stateContext.episode;
				if (stateContext.tmdbId && isValidTmdbId(stateContext.tmdbId)) {
					this.resolvedTmdbId = Number(stateContext.tmdbId);
				}
			}

			const routeIds = this.extractIdsFromPlayerRoute();
			if (routeIds && !stateContext) {
				if (routeIds.imdbId) {
					this.mediaImdbId = routeIds.imdbId;
					if (String(this.episodeId || "").split(":").length >= 3) {
						this.seriesImdbId = routeIds.imdbId;
					}
				}
				if (routeIds.episodeId) {
					this.episodeId = routeIds.episodeId;
					const parsedRoute = parseTvEpisodeId(routeIds.episodeId);
					if (parsedRoute?.season) this.playbackSeason = parsedRoute.season;
					if (parsedRoute?.episode) this.playbackEpisode = parsedRoute.episode;
				}
			} else if (routeIds && stateContext) {
				if (routeIds.imdbId && !this.seriesImdbId) {
					this.mediaImdbId = routeIds.imdbId;
					this.seriesImdbId = routeIds.imdbId;
				}
				if (routeIds.tmdbId && isValidTmdbId(routeIds.tmdbId) && !this.resolvedTmdbId) {
					this.resolvedTmdbId = Number(routeIds.tmdbId);
				}
			}

			let media = this.parseMediaContext();
			if (!media) return null;

			if (media.tmdbId && isValidTmdbId(media.tmdbId)) {
				return media;
			}

			let tmdbId = null;
			if (media.submissionImdbId || media.imdbId) {
				tmdbId = await this.fetchTmdbIdFromMediaApi(media, durationMs);
			}
			if (!tmdbId) {
				tmdbId = await this.fetchTmdbIdViaTmdbFind(
					media.submissionImdbId || media.imdbId,
					media.type
				);
			}
			if (!tmdbId && media.tmdbId && isValidTmdbId(media.tmdbId)) {
				const catalogPart = String(this.episodeId || "").split(":")[0];
				if (extractTmdbIdFromCatalogId(catalogPart)) {
					tmdbId = Number(media.tmdbId);
				}
			}
			if (tmdbId) {
				this.resolvedTmdbId = tmdbId;
				media = this.parseMediaContext();
			} else {
				this.resolvedTmdbId = null;
				media = this.parseMediaContext();
			}

			return media;
		}

		async fetchTmdbIdViaTmdbFind(imdbId, type) {
			if (!imdbId) return null;
			const api = this.getSettingsApi();
			let apiKey = null;
			if (api?.getApiKey) {
				apiKey = await api.getApiKey("tmdb");
			}
			if (!apiKey && api?.getSetting) {
				apiKey = await api.getSetting(PLUGIN_ID, "tmdbApiKey");
			}
			if (!apiKey) return null;
			try {
				const res = await fetch(
					`https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}?api_key=${encodeURIComponent(apiKey)}&external_source=imdb_id`,
					{ credentials: "omit" }
				);
				if (!res.ok) return null;
				const data = await res.json();
				if (type === "tv" && data.tv_results && data.tv_results[0] && isValidTmdbId(data.tv_results[0].id)) {
					return Number(data.tv_results[0].id);
				}
				if (type === "movie" && data.movie_results && data.movie_results[0] && isValidTmdbId(data.movie_results[0].id)) {
					return Number(data.movie_results[0].id);
				}
				if (data.tv_results && data.tv_results[0] && isValidTmdbId(data.tv_results[0].id)) {
					return Number(data.tv_results[0].id);
				}
				if (data.movie_results && data.movie_results[0] && isValidTmdbId(data.movie_results[0].id)) {
					return Number(data.movie_results[0].id);
				}
			} catch (_) {}
			return null;
		}

		async getTmdbApiKey() {
			const api = this.getSettingsApi();
			if (api?.getApiKey) {
				const key = await api.getApiKey("tmdb");
				if (key) return key;
			}
			if (api?.getSetting) {
				return api.getSetting(PLUGIN_ID, "tmdbApiKey");
			}
			return null;
		}

		/**
		 * TMDB addon titles often lack imdb_id. IntroDB needs tt… so resolve via external_ids.
		 * @param {number} tmdbId
		 * @param {boolean} isTvShow
		 * @returns {Promise<string|null>}
		 */
		async resolveImdbFromTmdb(tmdbId, isTvShow) {
			if (!isValidTmdbId(tmdbId)) return null;
			if (this.mediaImdbId) return extractImdbId(this.mediaImdbId);
			const apiKey = await this.getTmdbApiKey();
			if (!apiKey) return null;
			const type = isTvShow ? "tv" : "movie";
			try {
				const res = await fetch(
					`https://api.themoviedb.org/3/${type}/${tmdbId}/external_ids?api_key=${encodeURIComponent(apiKey)}`,
					{ credentials: "omit" }
				);
				if (!res.ok) return null;
				const data = await res.json();
				return extractImdbId(data && data.imdb_id) || null;
			} catch (_) {
				return null;
			}
		}

		parseTmdbIdFromMediaResponse(res) {
			if (res.status === 204) return null;
			if (!res.ok) return null;
			return res
				.text()
				.then((text) => {
					if (!text) return null;
					try {
						const json = JSON.parse(text);
						return isValidTmdbId(json.tmdb_id) ? Number(json.tmdb_id) : null;
					} catch (_) {
						return null;
					}
				})
				.catch(() => null);
		}

		async fetchTmdbIdFromMediaApi(media, durationMs) {
			if (!media) return null;
			const queryParams = new URLSearchParams();
			const lookupImdbId = media.submissionImdbId || media.imdbId;
			if (lookupImdbId) {
				queryParams.set("imdb_id", lookupImdbId);
			} else if (media.tmdbId && isValidTmdbId(media.tmdbId)) {
				queryParams.set("tmdb_id", String(media.tmdbId));
			} else {
				return null;
			}
			if (media.type === "tv") {
				queryParams.set("season", String(media.season));
				queryParams.set("episode", String(media.episode));
			}

			const durationAttempts = [];
			if (durationMs != null) durationAttempts.push(durationMs);
			durationAttempts.push(null);

			for (const attemptDuration of durationAttempts) {
				const params = new URLSearchParams(queryParams);
				if (attemptDuration != null) {
					params.set("duration_ms", String(attemptDuration));
				}
				try {
					const res = await fetch(`${THEINTRODB_SERVER_URL}/media?${params}`, {
						headers: this.getTidbHeaders()
					});
					const tmdbId = await this.parseTmdbIdFromMediaResponse(res);
					if (tmdbId) return tmdbId;
				} catch (_) {}
			}
			return null;
		}

		async waitForPlayerState() {
			for (let i = 0; i < 30; i++) {
				let state = null;
				if (window.core && typeof window.core.getState === "function") {
					try {
						state = await window.core.getState("player");
					} catch (_) {}
				}
				if (!state || !state.metaItem) {
					state = await this.evalInPage(
						"window.services && window.services.core && window.services.core.transport && window.services.core.transport.getState('player')"
					);
				}
				const meta =
					state && state.metaItem && state.metaItem.content
						? state.metaItem.content
						: state && state.meta
							? state.meta
							: state && state.selected && state.selected.meta
								? state.selected.meta
								: null;
				if (state && meta && meta.id) return state;
				await new Promise((resolve) => setTimeout(resolve, i < 8 ? 80 : 180));
			}
			return null;
		}

		evalInPage(js) {
			return new Promise((resolve) => {
				const event = "stremio-enhanced-" + Math.random().toString(36).slice(2);
				const script = document.createElement("script");

				window.addEventListener(event, (browserEvent) => {
					script.remove();
					resolve(browserEvent.detail);
				}, {
					once: true
				});

				script.textContent = `(async()=>{try{const out=await (${js});window.dispatchEvent(new CustomEvent("${event}",{detail:out}));}catch(err){console.error(err);window.dispatchEvent(new CustomEvent("${event}",{detail:null}));}})();`;

				document.head.appendChild(script);
			});
		}

		/**
		 * Fetch segment data from TheIntroDB for the current episode.
		 *
		 * @param {object} query Query parameters for `/media`.
		 * @returns {Promise<{segments: Record<string, Array<{start: number, end: number|null}>>, tmdbId: number|null}>}
		 */
		async fetchTheIntroDbSegments(query) {
			const durationAttempts = query.durationMs != null ? [null, query.durationMs] : [null];
			const identity = query.imdbId
				? { imdbId: query.imdbId, tmdbId: null }
				: query.tmdbId && isValidTmdbId(query.tmdbId)
					? { imdbId: null, tmdbId: query.tmdbId }
					: null;
			if (!identity) {
				return { segments: emptySegments(), tmdbId: null };
			}

			let lastEmpty = { segments: emptySegments(), tmdbId: null };
			for (const durationMs of durationAttempts) {
				const params = new URLSearchParams();
				if (identity.imdbId) {
					params.set("imdb_id", identity.imdbId);
				} else {
					params.set("tmdb_id", String(identity.tmdbId));
				}
				if (query.isTvShow) {
					params.set("season", String(query.season));
					params.set("episode", String(query.episode));
				}
				if (durationMs != null) {
					params.set("duration_ms", String(durationMs));
				}

				const controller = new AbortController();
				const timer = window.setTimeout(() => controller.abort(), 4000);
				let res;
				try {
					res = await fetch(`${THEINTRODB_SERVER_URL}/media?${params}`, {
						headers: this.getTidbHeaders(),
						signal: controller.signal
					});
				} catch (_) {
					window.clearTimeout(timer);
					continue;
				}
				window.clearTimeout(timer);

				if (res.status === 204 || res.status === 404 || !res.ok) {
					lastEmpty = { segments: emptySegments(), tmdbId: null };
					continue;
				}

				const json = await res.json();
				const segments = emptySegments();
				for (const segmentType of SEGMENT_TYPES) {
					if (json[segmentType] && json[segmentType].length > 0) {
						segments[segmentType] = json[segmentType].map((segment) => ({
							start: segment.start_ms == null ? 0 : segment.start_ms / 1000,
							end: segment.end_ms == null ? null : segment.end_ms / 1000
						}));
					}
				}

				const payload = {
					segments,
					tmdbId: isValidTmdbId(json.tmdb_id) ? Number(json.tmdb_id) : null
				};
				if (Object.values(segments).flat().length > 0) return payload;
				lastEmpty = payload;
			}
			return lastEmpty;
		}

		/**
		 * Fetch segment data from IntroDB for the current TV episode.
		 *
		 * @param {string} imdbId Series IMDb ID.
		 * @param {number} season Season number.
		 * @param {number} episode Episode number.
		 * @returns {Promise<Record<string, Array<{start: number, end: number|null}>>>}
		 */
		async fetchIntroDbSegments(imdbId, season, episode) {
			if (!imdbId || !isPlausibleSeason(season) || !isPlausibleEpisode(episode)) {
				return emptySegments();
			}

			try {
				const json = await invokeIntroDbProxy("introdb-get-segments", {
					imdbId,
					season: Number(season),
					episode: Number(episode)
				}, 5000);
				if (!json || typeof json !== "object") {
					return emptySegments();
				}

				const segments = emptySegments();
				const intro = segmentObjectToSeconds(json.intro);
				const recap = segmentObjectToSeconds(json.recap);
				const outro = segmentObjectToSeconds(json.outro);

				if (intro) segments.intro = [intro];
				if (recap) segments.recap = [recap];
				if (outro) segments.credits = [outro];

				return segments;
			} catch (error) {
				console.warn(`${LOG_PREFIX} IntroDB segment proxy failed:`, error);
				return emptySegments();
			}
		}

		/**
		 * Resolve a MAL ID for AniSkip (meta links → Kitsu mappings → Jikan title search).
		 *
		 * @param {object} options
		 * @param {string|null} options.episodeId
		 * @param {object|null} options.meta
		 * @param {string|null} options.title
		 * @returns {Promise<number|null>}
		 */
		async resolveMalIdForAniSkip(options) {
			const meta = options.meta || null;
			const fromMeta = extractMalIdFromMeta(meta);
			if (fromMeta) return fromMeta;

			const kitsuId =
				extractKitsuId(options.episodeId) ||
				extractKitsuId(meta && meta.id) ||
				extractKitsuId(this.seriesImdbId) ||
				null;
			if (kitsuId) {
				try {
					const payload = await invokeAniSkipProxy("aniskip-resolve-mal-kitsu", {
						kitsuId
					}, 4000);
					const malId = Number(payload && payload.malId);
					if (Number.isFinite(malId) && malId > 0) return malId;
				} catch (error) {
					console.warn(`${LOG_PREFIX} Kitsu→MAL resolve failed:`, error);
				}
				return null;
			}

			if (!looksLikeAnime(options.episodeId, meta, this.seriesImdbId)) {
				return null;
			}

			const title = seriesTitleFromDisplayTitle(
				options.title || (meta && meta.name) || this.seriesTitle || this.title || ""
			);
			if (!title) return null;

			const year = parseYearHint(meta && (meta.year || meta.releaseInfo));
			const parseMal = (payload) => {
				const malId = Number(payload && payload.malId);
				return Number.isFinite(malId) && malId > 0 ? malId : null;
			};
			return new Promise((resolve) => {
				let pending = 2;
				let settled = false;
				const finish = (value) => {
					if (settled) return;
					if (value || pending <= 0) {
						settled = true;
						resolve(value || null);
					}
				};
				const timer = window.setTimeout(() => {
					pending = 0;
					finish(null);
				}, 3000);
				const hop = (method, params) => {
					invokeAniSkipProxy(method, params, 3000)
						.then((payload) => {
							pending -= 1;
							const malId = parseMal(payload);
							if (malId) {
								window.clearTimeout(timer);
								finish(malId);
							} else if (pending <= 0) {
								window.clearTimeout(timer);
								finish(null);
							}
						})
						.catch(() => {
							pending -= 1;
							if (pending <= 0) {
								window.clearTimeout(timer);
								finish(null);
							}
						});
				};
				hop("aniskip-resolve-mal-jikan", { title, year });
				hop("aniskip-resolve-mal-kitsu-title", { title });
			});
		}

		/**
		 * Fetch AniSkip segments (seconds) and map op/ed/recap into Intro Skip types.
		 *
		 * @param {number} malId
		 * @param {number} episode
		 * @param {number|null} [episodeLengthSecs]
		 * @returns {Promise<Record<string, Array<{start: number, end: number|null}>>>}
		 */
		async fetchAniSkipSegments(malId, episode, episodeLengthSecs) {
			if (!malId || !episode) return emptySegments();
			try {
				const params = { malId, episode };
				if (Number.isFinite(episodeLengthSecs) && episodeLengthSecs > 0) {
					params.episodeLength = episodeLengthSecs;
				}
				const payload = await invokeAniSkipProxy("aniskip-get-skip-times", params, 4000);
				const segments = emptySegments();
				if (!payload || payload.found !== true || !Array.isArray(payload.results)) {
					return segments;
				}
				for (const entry of payload.results) {
					const skipType = String(
						entry.skipType || entry.skip_type || ""
					).toLowerCase();
					const mapped = ANISKIP_TYPE_MAP[skipType];
					if (!mapped) continue;
					const interval = entry.interval || {};
					const start = Number(
						interval.startTime != null ? interval.startTime : interval.start_time
					);
					const end = Number(
						interval.endTime != null ? interval.endTime : interval.end_time
					);
					if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
					segments[mapped].push({ start, end });
				}
				return segments;
			} catch (error) {
				console.warn(`${LOG_PREFIX} AniSkip segment fetch failed:`, error);
				return emptySegments();
			}
		}

		async fetchData() {
			const video = this.video;
			const episodeId = this.episodeId;
			if (!video || !episodeId) {
				return null;
			}

			if (!this.canLoadFromAnyProvider()) {
				this.segments = emptySegments();
				this._segmentsLoadedEpisodeId = episodeId;
				this.stopSegmentWatcher();
				this.removeActiveButton();
				this.displayedSegmentType = null;
				this.activeSegment = null;
				console.log(`${LOG_PREFIX} All segment providers disabled for episode ${episodeId}`);
				return null;
			}

			const fetchGeneration = ++this._fetchGeneration;
			this._fetchRequestedPath = this._activeStreamPath || "";
			const fetchPath = this._activeStreamPath || "";
			const parsedEpisode = parseTvEpisodeId(episodeId);
			const id = parsedEpisode?.idPart || String(episodeId).split(":")[0];
			const season =
				isPlausibleSeason(this.playbackSeason) ? this.playbackSeason : parsedEpisode?.season;
			const episode =
				isPlausibleEpisode(this.playbackEpisode) ? this.playbackEpisode : parsedEpisode?.episode;
			const isTvShow = isPlausibleSeason(season) && isPlausibleEpisode(episode);
			const stillThis = () =>
				fetchGeneration === this._fetchGeneration &&
				this.episodeId === episodeId &&
				(this._activeStreamPath || "") === fetchPath;

			// Set once the stream is known (inside the try below); applyIncoming caches under it.
			let fileKey = null;
			const applyIncoming = (incoming, replacePresent) => {
				if (!stillThis() || !incoming) return;
				this.segments = replacePresent
					? (() => {
							const next = emptySegments();
							for (const segmentType of SEGMENT_TYPES) {
								const neu = (incoming[segmentType] || [])[0];
								const have = (this.segments[segmentType] || [])[0];
								next[segmentType] = neu ? [neu] : have ? [have] : [];
							}
							return next;
						})()
					: mergeMissingSegmentTypes(this.segments, incoming);
				this._segmentsLoadedEpisodeId = episodeId;
				this._segmentsStreamPath = fetchPath || null;
				this.waitAndHighlight();
				this.startSegmentWatcher();
				if (fileKey && Object.values(this.segments).flat().length > 0) {
					writeFileSegmentCache(fileKey, this.segments);
				}
			};

			console.log(`${LOG_PREFIX} Fetching segments for episode ${episodeId}`);

			try {
					let imdbId =
						extractImdbId(id) ||
						this.seriesImdbId ||
						this.mediaImdbId ||
						extractImdbId(episodeId) ||
						null;
					const tmdbFromId =
						extractTmdbIdFromCatalogId(id) || parsedEpisode?.tmdbId || null;
					const durationMs = getVideoDurationMs(video);
					this._lastFetchedDurationMs = durationMs;

					const loadTheIntroDb =
						this.isTheIntroDbServiceEnabled() && Boolean(imdbId || tmdbFromId);
					const loadIntroDbNow = this.isIntroDbServiceEnabled() && isTvShow && Boolean(imdbId);
					const loadAniSkip = this.isAniSkipServiceEnabled();

					if (!loadTheIntroDb && !loadIntroDbNow && !loadAniSkip && !(this.isIntroDbServiceEnabled() && isTvShow && tmdbFromId)) {
						console.warn(
							`${LOG_PREFIX} No provider can load for episode ${episodeId} (missing IMDB/TMDB and AniSkip off)`
						);
						return null;
					}

					const meta =
						(this._lastStateContext && this._lastStateContext.meta) ||
						(this._lastStateContext &&
							this._lastStateContext.metaItem &&
							this._lastStateContext.metaItem.content) ||
						null;
					const stream =
						(this._lastStateContext && this._lastStateContext.stream) ||
						null;
					fileKey = streamFileCacheKey(stream, video);
					const cachedFileSegments =
						fileKey && !/^ih:[^:]+$/i.test(fileKey) ? readFileSegmentCache(fileKey) : null;
					if (cachedFileSegments && stillThis()) {
						this.segments = cachedFileSegments;
						this._segmentsStreamPath = fetchPath || null;
						console.log(`${LOG_PREFIX} File-cache hit for ${fileKey}`);
						this._segmentsLoadedEpisodeId = episodeId;
						this.waitAndHighlight();
						this.startSegmentWatcher();
						this.track("segments_loaded", {
							has_intro: this.segments.intro && this.segments.intro.length > 0,
							has_recap: this.segments.recap && this.segments.recap.length > 0,
							has_credits: this.segments.credits && this.segments.credits.length > 0,
							has_preview: this.segments.preview && this.segments.preview.length > 0,
							total: Object.values(this.segments).reduce((acc, list) => acc + (list ? list.length : 0), 0),
							source: "file-cache"
						});
						return null;
					}

					const sourceLengths = seasonLengthsFromVideos(meta && meta.videos);
					let introSeason = season;
					let introEpisode = episode;
					let tmdbSeason = season;
					let tmdbEpisode = episode;
					let absEpisode = sourceLengths.length
						? absoluteFromSeasonEpisode(sourceLengths, season, episode)
						: episode;

					const introDbPromise = loadIntroDbNow
						? this.fetchIntroDbSegments(imdbId, introSeason, introEpisode)
						: Promise.resolve(emptySegments());
					const theIntroDbPromise = loadTheIntroDb
						? this.fetchTheIntroDbSegments({
							imdbId,
							tmdbId: tmdbFromId,
							isTvShow,
							season: tmdbSeason,
							episode: tmdbEpisode,
							durationMs
						})
						: Promise.resolve({ segments: emptySegments(), tmdbId: null });

					introDbPromise.then((segs) => {
						const hit = Object.values(segs || {}).flat().length > 0;
						if (loadIntroDbNow && imdbId) {
							console.log(
								`${LOG_PREFIX} IntroDB ${imdbId} S${introSeason}E${introEpisode} → ${hit ? "hit" : "empty"}`
							);
						}
						applyIncoming(segs, false);
					}).catch((error) => {
						console.warn(`${LOG_PREFIX} IntroDB fetch failed:`, error);
					});
					theIntroDbPromise.then((payload) => {
						if (payload && payload.tmdbId) this.resolvedTmdbId = payload.tmdbId;
						applyIncoming(payload && payload.segments, false);
					}).catch((error) => {
						console.warn(`${LOG_PREFIX} TheIntroDB fetch failed:`, error);
					});

					const mapPromise =
						imdbId && isPlausibleSeason(season) && isPlausibleEpisode(episode)
							? invokeMapTvEpisodeLayout(imdbId, season, episode, sourceLengths)
							: Promise.resolve(null);
					const malPromise = loadAniSkip
						? this.resolveMalIdForAniSkip({
							episodeId,
							meta,
							title: seriesTitleFromDisplayTitle(
								(meta && meta.name) ||
									(this._lastStateContext && this._lastStateContext.seriesTitle) ||
									this.seriesTitle ||
									this.title
							)
						})
						: Promise.resolve(null);
					const imdbPromise =
						!imdbId && tmdbFromId
							? this.resolveImdbFromTmdb(tmdbFromId, isTvShow)
							: Promise.resolve(imdbId);

					imdbPromise.then(async (resolved) => {
						if (!stillThis() || !resolved) return;
						if (!imdbId) {
							imdbId = resolved;
							this.mediaImdbId = resolved;
							this.seriesImdbId = this.seriesImdbId || resolved;
						}
						if (this.isIntroDbServiceEnabled() && isTvShow && !loadIntroDbNow) {
							const segs = await this.fetchIntroDbSegments(resolved, introSeason, introEpisode);
							applyIncoming(segs, false);
						}
					}).catch(() => {});

					mapPromise.then((mapped) => {
						if (!stillThis() || !mapped || !mapped.cinemetaSeason || !mapped.cinemetaEpisode) return;
						const nextIntroS = Number(mapped.cinemetaSeason);
						const nextIntroE = Number(mapped.cinemetaEpisode);
						const nextTmdbS = Number(mapped.tmdbSeason) > 0 ? Number(mapped.tmdbSeason) : tmdbSeason;
						const nextTmdbE = Number(mapped.tmdbEpisode) > 0 ? Number(mapped.tmdbEpisode) : tmdbEpisode;
						if (Number(mapped.absolute) > 0) absEpisode = Number(mapped.absolute);
						const coordsChanged =
							nextIntroS !== introSeason ||
							nextIntroE !== introEpisode ||
							nextTmdbS !== tmdbSeason ||
							nextTmdbE !== tmdbEpisode;
						introSeason = nextIntroS;
						introEpisode = nextIntroE;
						tmdbSeason = nextTmdbS;
						tmdbEpisode = nextTmdbE;
						if (!coordsChanged) return;
						if (this.isIntroDbServiceEnabled() && isTvShow && imdbId) {
							this.fetchIntroDbSegments(imdbId, introSeason, introEpisode).then((segs) => {
								applyIncoming(segs, true);
							}).catch(() => {});
						}
						if (loadTheIntroDb) {
							this.fetchTheIntroDbSegments({
								imdbId,
								tmdbId: tmdbFromId,
								isTvShow,
								season: tmdbSeason,
								episode: tmdbEpisode,
								durationMs
							}).then((payload) => {
								if (payload && payload.tmdbId) this.resolvedTmdbId = payload.tmdbId;
								applyIncoming(payload && payload.segments, true);
							}).catch(() => {});
						}
					}).catch(() => {});

					malPromise.then(async (aniSkipMalId) => {
						if (!stillThis()) return;
						const aniSkipEpisode = isPlausibleEpisode(absEpisode)
							? absEpisode
							: isPlausibleEpisode(episode)
								? episode
								: isPlausibleEpisode(this.playbackEpisode)
									? this.playbackEpisode
									: null;
						if (loadAniSkip && aniSkipEpisode && aniSkipMalId) {
							console.log(
								`${LOG_PREFIX} AniSkip: fetching MAL ${aniSkipMalId} episode ${aniSkipEpisode}`
							);
							const aniSkipSegments = await this.fetchAniSkipSegments(
								aniSkipMalId,
								aniSkipEpisode,
								null
							);
							applyIncoming(aniSkipSegments, false);
							const durationSecs =
								Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : null;
							const missingTypes = SEGMENT_TYPES.filter(
								(segmentType) => !(this.segments[segmentType] || []).some((s) => !s.chapter)
							);
							if (missingTypes.length && isPlausibleAniSkipLength(durationSecs)) {
								this.fetchAniSkipSegments(aniSkipMalId, aniSkipEpisode, durationSecs)
									.then((scaled) => {
										if (!stillThis()) return;
										const fill = emptySegments();
										for (const segmentType of missingTypes) {
											if ((scaled[segmentType] || []).length) {
												fill[segmentType] = [scaled[segmentType][0]];
											}
										}
										applyIncoming(fill, false);
									})
									.catch(() => {});
							}
						} else if (loadAniSkip && !aniSkipMalId) {
							console.log(`${LOG_PREFIX} AniSkip: could not resolve MAL id`);
						}
					}).catch(() => {});

					return null;
			} catch (err) {
				console.error(`${LOG_PREFIX} Error fetching segments for ${episodeId}:`, err);
				return null;
			}
		}

		waitAndHighlight() {
			let tries = 50;
			const attempt = () => {
				if (!this.video || !this.video.duration) {
					const playbackDuration = window.StremioCustomPlayback?.getDuration?.();
					if (Number.isFinite(playbackDuration) && playbackDuration > 0) {
						this.highlightRangeOnBar();
						this.syncSkipButton();
						return;
					}
					if (tries-- > 0) setTimeout(attempt, 180);
					return;
				}
				this.highlightRangeOnBar();
				this.syncSkipButton();
				setTimeout(() => {
					this.highlightRangeOnBar();
					this.syncSkipButton();
				}, 250);
			};
			attempt();
		}

		getSeekSliderContainer() {
			const seekBar = document.querySelector('[class*="seek-bar-container"]');
			return seekBar?.querySelector('[class*="slider-container"]') || null;
		}

		getSeekTrack(slider) {
			const tracks = slider.querySelectorAll('[class*="track"]');
			for (let i = 0; i < tracks.length; i += 1) {
				const className = tracks[i].className || "";
				if (className.includes("track-before") || className.includes("track-after")) continue;
				return tracks[i];
			}
			return null;
		}

		clearVolumeIndicatorHighlights() {
			document
				.querySelectorAll('[class*="volume-change-indicator"] .segment-highlight')
				.forEach((highlight) => highlight.remove());
		}

		highlightRangeOnBar() {
			const slider = this.getSeekSliderContainer();
			const duration = this.getPlaybackDurationSec() || this.video?.duration;
			if (!slider || !this.video || !Number.isFinite(duration) || duration <= 0) return;
			this._highlightDurationSec = duration;
			this.clearVolumeIndicatorHighlights();
			slider.querySelectorAll(".segment-highlight").forEach((highlight) => highlight.remove());

			const trackEl = this.getSeekTrack(slider) || slider.querySelector(".track-gItfW");
			if (!trackEl) return;

			const thumbEl = slider.querySelector(".thumb-PiTF5") || slider.querySelector('[class*="thumb-"]');
			const thumbLayer = thumbEl && thumbEl.parentNode;

			for (const [segmentType, segmentList] of Object.entries(this.segments)) {
				for (const segment of segmentList) {
					const box = seekBarHighlightBox(
						segment.start,
						resolveSegmentEndSec(segmentType, segment, duration),
						duration
					);
					if (!box) continue;
					const highlight = document.createElement("div");
					highlight.className = `segment-highlight segment-${segmentType}`;
					Object.assign(highlight.style, {
						position: "absolute",
						top: "50%",
						left: `${box.leftPct}%`,
						width: `${box.widthPct}%`,
						borderRadius: "4px",
						height: `${trackEl.clientHeight || 4}px`,
						transform: "translateY(-50%)",
						background: SEGMENT_COLORS[segmentType],
						pointerEvents: "none",
						zIndex: "1"
					});

					slider.insertBefore(highlight, thumbLayer && slider.contains(thumbLayer) ? thumbLayer : slider.firstChild);
				}
			}
		}

		ensureHighlightsPresent() {
			this.clearVolumeIndicatorHighlights();
			const slider = this.getSeekSliderContainer();
			if (!slider || !this.video || !this.video.duration) return;
			if (slider.querySelector(".segment-highlight")) return;
			if (Object.values(this.segments).flat().length === 0) return;
			this.highlightRangeOnBar();
		}

		attachUiObservers() {
			const playerContainer = this.getPlaybackVideo()?.closest('[class*="player-container"]');
			if (!playerContainer) return;

			if (this.overlayObserver) this.overlayObserver.disconnect();
			this.overlayObserver = new MutationObserver(() => {
				this.clearVolumeIndicatorHighlights();
				this.ensureHighlightsPresent();
				this.syncSkipButton();
				this.ensureContributeUi();
			});
			this.overlayObserver.observe(playerContainer, {
				attributes: true,
				attributeFilter: ["class"],
				childList: true,
				subtree: true
			});

			const seekBar = document.querySelector('[class*="seek-bar-container"]');
			if (seekBar) {
				if (this.seekBarObserver) this.seekBarObserver.disconnect();
				this.seekBarObserver = new MutationObserver(() => {
					this.ensureHighlightsPresent();
					this.syncSkipButton();
				});
				this.seekBarObserver.observe(seekBar, { childList: true, subtree: true });
			}
		}

		removeActiveButton() {
			this.clearSkipGraceTimer();
			this.clearSkipCountdownTimer();
			this._skipBtnHovered = false;
			this._autoSkipPending = false;
			document.getElementById(ACTIVE_BTN_ID)?.remove();
			document.getElementById("tidb-skip-btn-styles")?.remove();
			document.querySelectorAll(".tidb-skip-btn").forEach((button) => button.remove());
			this.displayedSegmentType = null;
			this._displayedSegment = null;
			this._skipGraceUntil = 0;
			this._skipGraceLeft = 0;
			this._skipGraceTickAt = 0;
			this._skipGraceSegmentKey = null;
		}

		clearSkipCountdownTimer() {
			if (this._skipCountdownTimer) {
				clearInterval(this._skipCountdownTimer);
				this._skipCountdownTimer = null;
			}
		}

		isAutoSkipPendingFor(segment) {
			if (!segment || !isAutoSkipEnabled(segment.type)) return false;
			if (this._autoSkipCancelledKeys.has(this.getAutoSkipKey(segment))) return false;
			if (this._autoSkippedKeys.has(this.getAutoSkipKey(segment))) return false;
			return true;
		}

		getAutoSkipCountdownMs() {
			return normalizeAutoSkipCountdown(this.autoSkipCountdownSec) * 1000;
		}

		getSkippingLabel(segment) {
			const name = SEGMENT_SUBMIT_LABELS[segment?.type] || capitalize(segment?.type || "segment");
			const skipping = {
				intro: msT("Skipping intro"),
				recap: msT("Skipping recap"),
				credits: msT("Skipping credits"),
				preview: msT("Skipping preview")
			}[segment?.type];
			return skipping || `Skipping ${name.toLowerCase()}`;
		}

		cancelPendingAutoSkip(segment) {
			if (!segment) return;
			this._autoSkipCancelledKeys.add(this.getAutoSkipKey(segment));
			this._autoSkipPending = false;
			this.clearSkipCountdownTimer();
			const btn = document.getElementById(ACTIVE_BTN_ID);
			btn?.querySelector(".tidb-skip-cancel")?.remove();
			const label = btn?.querySelector(".tidb-skip-label");
			if (label) label.textContent = msT(SEGMENT_LABELS[segment.type] || "Skip segment");
			btn?.classList.remove("tidb-skip-grace");
			this.syncSkipButtonChromeVisibility();
		}

		clearSkipGraceTimer() {
			if (this._skipGraceTimer) {
				clearTimeout(this._skipGraceTimer);
				this._skipGraceTimer = null;
			}
		}

		getSkipSegmentKey(segment) {
			if (!segment) return null;
			return `${segment.type}:${Number(segment.start)}:${Number(segment.end)}`;
		}

		updateSkipButtonSegment(btn, segment) {
			if (!btn || !segment) return;
			btn.setAttribute("data-segment-type", segment.type);
			btn.setAttribute("data-segment-key", this.getSkipSegmentKey(segment));
			// A provider (or the user's submit) now has this segment: nothing left to submit.
			if (!segment.chapter) btn.querySelector(".tidb-skip-submit")?.remove();
			this.displayedSegmentType = segment.type;
			this._displayedSegment = {
				type: segment.type,
				start: segment.start,
				end: segment.end
			};
			this.activeSegment = segment;
		}

		isSkipGraceActive() {
			if (this._autoSkipPending) return true;
			return Date.now() < Number(this._skipGraceUntil || 0);
		}

		// Countdown ticks only while playback is ready. A false start stays paused.
		syncAutoSkipCountdown(video, segment) {
			if (!this._autoSkipPending) return;
			const ready = this.isPlaybackReadyForSkip();
			const now = Date.now();
			if (this._skipGraceTickAt) {
				this._skipGraceLeft = Math.max(0, this._skipGraceLeft - (now - this._skipGraceTickAt));
			}
			this._skipGraceTickAt = ready ? now : 0;
			document.getElementById(ACTIVE_BTN_ID)?.classList.toggle("tidb-skip-paused", !ready);
			if (ready && !(this._skipGraceLeft > 0)) this.tryAutoSkip(video, segment);
		}

		ensureSkipButtonStyles() {
			let style = document.getElementById("tidb-skip-btn-styles");
			if (!style) {
				style = document.createElement("style");
				style.id = "tidb-skip-btn-styles";
				(document.head || document.documentElement).appendChild(style);
			}
			style.textContent = `
				.tidb-skip-btn {
					position: fixed;
					left: max(24px, 8vw);
					bottom: 140px;
					/* Below the player panels. */
					z-index: 2147482999;
					display: flex;
					align-items: center;
					gap: 0.5rem;
					height: 2.75rem;
					padding: 0 1.25rem 0 1rem;
					border-radius: 999px;
					color: #fff;
					cursor: pointer;
					overflow: hidden;
					isolation: isolate;
					transition: background-color 150ms ease;
				}
				.tidb-skip-btn:has(.tidb-skip-cancel, .tidb-skip-submit) {
					padding-right: 0.5rem;
				}
				/* "Submit intro": a segment only the file's chapters know. */
				.tidb-skip-submit {
					height: 1.75rem;
					padding: 0 0.75rem;
					border: none;
					border-radius: 999px;
					background: rgba(255, 255, 255, 0.14);
					color: #fff;
					font: inherit;
					font-size: 0.875rem;
					font-weight: 500;
					white-space: nowrap;
					cursor: pointer;
					transition: background-color 150ms ease;
				}
				.tidb-skip-submit:hover {
					background: rgba(255, 255, 255, 0.28);
				}
				.tidb-skip-submit:focus-visible {
					outline: var(--ms-focus, 2px solid rgba(255, 255, 255, 0.9));
				}
				.tidb-skip-submit:disabled {
					opacity: 0.6;
					cursor: default;
				}
				.tidb-skip-label {
					font-size: 1rem;
					font-weight: 500;
					white-space: nowrap;
				}
				/* Elevated opacity sweep L→R over the AutoSkip / grace window. */
				.tidb-skip-btn.tidb-skip-grace::after {
					content: "";
					position: absolute;
					inset: 0;
					border-radius: inherit;
					background: rgba(255, 255, 255, 0.22);
					pointer-events: none;
					z-index: 0;
					animation: tidb-skip-opacity-sweep var(--tidb-skip-grace-ms, 10000ms) linear forwards;
				}
				.tidb-skip-btn.tidb-skip-grace.tidb-skip-paused::after {
					animation-play-state: paused;
				}
				.tidb-skip-btn.tidb-skip-grace > * {
					position: relative;
					z-index: 1;
				}
				.tidb-skip-btn.tidb-skip-hidden {
					opacity: 0 !important;
					visibility: hidden !important;
					pointer-events: none !important;
				}
				.tidb-skip-cancel {
					display: flex;
					align-items: center;
					justify-content: center;
					width: 1.75rem;
					height: 1.75rem;
					border-radius: 999px;
					background: rgba(255, 255, 255, 0.14);
					color: #fff;
					cursor: pointer;
					transition: background-color 150ms ease;
				}
				.tidb-skip-cancel svg {
					width: 1rem;
					height: 1rem;
				}
				.tidb-skip-cancel:hover {
					background: rgba(255, 255, 255, 0.28);
				}
				@keyframes tidb-skip-opacity-sweep {
					from { clip-path: inset(0 0% 0 0); }
					to { clip-path: inset(0 100% 0 0); }
				}
			`;
		}

		/**
		 * After the 10s grace, follow control-bar visibility. During grace or hover, stay visible.
		 */
		syncSkipButtonChromeVisibility() {
			const btn = document.getElementById(ACTIVE_BTN_ID);
			if (!btn) return;
			if (this.isSkipGraceActive() || this._skipBtnHovered) {
				btn.classList.remove("tidb-skip-hidden");
				if (!this.isSkipGraceActive()) btn.classList.remove("tidb-skip-grace");
				return;
			}
			btn.classList.remove("tidb-skip-grace");
			if (this.isOverlayHidden()) {
				btn.classList.add("tidb-skip-hidden");
			} else {
				btn.classList.remove("tidb-skip-hidden");
			}
		}

		startSkipChromeWatcher() {
			if (this._skipChromeWatcher) return;
			this._skipChromeWatcher = window.setInterval(() => {
				if (!this.isOnPlayerRoute()) return;
				this.syncSkipButtonChromeVisibility();
			}, 200);
		}

		stopSkipChromeWatcher() {
			if (!this._skipChromeWatcher) return;
			clearInterval(this._skipChromeWatcher);
			this._skipChromeWatcher = null;
		}

		showSkipButton(segment) {
			if (!this.isSkipButtonShowReady()) return;
			const segmentType = segment.type;
			const theme = THEMES[this.theme] || THEMES.default;
			const segmentKey = this.getSkipSegmentKey(segment);

			if (!this.isSegmentButtonEnabled(segmentType)) return;

			const existing = document.getElementById(ACTIVE_BTN_ID);
			if (existing && (existing.getAttribute("data-segment-key") === segmentKey
				|| segmentsOverlap(this._displayedSegment, segment))) {
				this.updateSkipButtonSegment(existing, segment);
				this.syncSkipButtonChromeVisibility();
				return;
			}

			this.removeActiveButton();
			this.ensureSkipButtonStyles();
			this.track("skip_button_shown", {
				segment: segmentType
			});

			const skipBtn = document.createElement("button");

			skipBtn.id = ACTIVE_BTN_ID;
			skipBtn.setAttribute("data-segment-type", segmentType);
			skipBtn.setAttribute("data-segment-key", segmentKey);
			skipBtn.className = this.theme === "glass" || isLiquidGlassThemeActive()
				? "tidb-skip-btn tidb-theme-glass tidb-skip-grace"
				: "tidb-skip-btn tidb-theme-default tidb-skip-grace";

			const autoSkip = this.isAutoSkipPendingFor(segment);
			this._autoSkipPending = autoSkip;
			const graceMs = this.getAutoSkipCountdownMs();
			this._skipGraceLeft = autoSkip ? graceMs : 0;
			this._skipGraceTickAt = 0;
			this._skipGraceUntil = autoSkip ? 0 : Date.now() + graceMs;
			skipBtn.style.setProperty("--tidb-skip-grace-ms", `${graceMs}ms`);
			if (autoSkip) skipBtn.classList.add("tidb-skip-paused");
			const labelEl = document.createElement("span");
			labelEl.className = "tidb-skip-label";
			labelEl.textContent = autoSkip
				? this.getSkippingLabel(segment)
				: msT(SEGMENT_LABELS[segmentType] || "Skip segment");

			Object.assign(skipBtn.style, {
				background: theme.background,
				border: theme.border,
				backdropFilter: theme.backdropFilter,
				WebkitBackdropFilter: theme.backdropFilter,
				boxShadow: theme.boxShadow || "none"
			});

			skipBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14l10-7z"></path><path d="M19 5v14"></path></svg>';
			skipBtn.appendChild(labelEl);
			if (autoSkip) {
				const cancelBtn = document.createElement("button");
				cancelBtn.type = "button";
				cancelBtn.className = "tidb-skip-cancel";
				cancelBtn.setAttribute("aria-label", msT("Keep watching"));
				cancelBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg>';
				cancelBtn.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					this.cancelPendingAutoSkip(segment);
				});
				skipBtn.appendChild(cancelBtn);
			}
			if (segment.chapter && this.canSubmitChapterSegment(segmentType)) {
				const submitBtn = document.createElement("button");
				submitBtn.type = "button";
				submitBtn.className = "tidb-skip-submit";
				submitBtn.textContent = {
					intro: msT("Submit intro"),
					recap: msT("Submit recap"),
					credits: msT("Submit credits"),
					preview: msT("Submit preview")
				}[segmentType];
				submitBtn.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					this.submitChapterSegment(segment, submitBtn);
				});
				skipBtn.appendChild(submitBtn);
			}

			skipBtn.onmouseenter = () => {
				this._skipBtnHovered = true;
				skipBtn.style.background = theme.hover;
				skipBtn.classList.remove("tidb-skip-hidden");
			};
			skipBtn.onmouseleave = () => {
				this._skipBtnHovered = false;
				skipBtn.style.background = theme.background;
				this.syncSkipButtonChromeVisibility();
			};
			skipBtn.onclick = (event) => {
				if (event.target.closest(".tidb-skip-cancel, .tidb-skip-submit")) return;
				event.preventDefault();
				event.stopPropagation();
				this.track("skip_clicked", {
					segment: segmentType
				});
				const video = this.getPlaybackVideo();
				if (video && this.seekToSegment(video, segment)) {
					this.removeActiveButton();
				}
			};

			document.body.appendChild(skipBtn);
			this.updateSkipButtonSegment(skipBtn, segment);

			this._skipBtnHovered = false;
			this._skipGraceSegmentKey = segmentKey;
			this.clearSkipGraceTimer();
			this.clearSkipCountdownTimer();
			if (!autoSkip) {
				this._skipGraceTimer = setTimeout(() => {
					this._skipGraceTimer = null;
					skipBtn.classList.remove("tidb-skip-grace");
					this.syncSkipButtonChromeVisibility();
				}, graceMs);
			}
			this.startSkipChromeWatcher();
			this.syncSkipButtonChromeVisibility();
		}

		getPlaybackTimeSec() {
			return resolvePlaybackTimeSec();
		}

		getPlaybackDurationSec() {
			return resolvePlaybackDurationSec();
		}

		parseMediaContext() {
			if (!this.episodeId) return null;
			const parsedEpisode = parseTvEpisodeId(this.episodeId);
			const id = parsedEpisode?.idPart || String(this.episodeId).split(":")[0];
			const season =
				isPlausibleSeason(this.playbackSeason) ? this.playbackSeason : parsedEpisode?.season;
			const episode =
				isPlausibleEpisode(this.playbackEpisode) ? this.playbackEpisode : parsedEpisode?.episode;
			const isTv = isPlausibleSeason(season) && isPlausibleEpisode(episode);

			const context = {
				type: isTv ? "tv" : "movie"
			};
			if (isTv) {
				context.season = Number(season);
				context.episode = Number(episode);
			}

			const itemImdbId =
				extractImdbId(id) ||
				parsedEpisode?.imdbId ||
				this.mediaImdbId ||
				extractImdbId(this.episodeId);
			const seriesImdbId = isTv ? this.seriesImdbId : null;
			const submissionImdbId = isTv && seriesImdbId ? seriesImdbId : itemImdbId;

			if (itemImdbId) {
				context.imdbId = itemImdbId;
			}
			if (submissionImdbId) {
				context.submissionImdbId = submissionImdbId;
			}

			const tmdbCandidate =
				this.resolvedTmdbId && isValidTmdbId(this.resolvedTmdbId)
					? Number(this.resolvedTmdbId)
					: parsedEpisode?.tmdbId || extractTmdbIdFromCatalogId(id);
			if (tmdbCandidate) {
				context.tmdbId = tmdbCandidate;
			}

			if (context.imdbId || context.tmdbId) {
				return context;
			}

			return null;
		}

		normalizeSubmissionTimes(segment, startSec, endSec, durationSec) {
			let start = startSec;
			let end = endSec;
			if (segment === "intro" || segment === "recap") {
				if (start == null || !Number.isFinite(start)) start = 0;
			}
			if (segment === "credits" || segment === "preview") {
				if (end == null || !Number.isFinite(end)) end = null;
			}
			if (start != null && end != null && Number.isFinite(start) && Number.isFinite(end) && end < start) {
				return { error: msT("End time must be after start time.") };
			}
			if (durationSec != null && start != null && Number.isFinite(start) && start > durationSec) {
				return { error: msT("Start time is beyond the episode duration.") };
			}
			return { start, end };
		}

		buildIntroDbSubmissionBody(segment, startSec, endSec, mediaContext, durationSec) {
			const media = mediaContext || this.parseMediaContext();
			if (!media) return null;

			const introDbSegment = mapSegmentTypeToIntroDb(segment);
			if (!introDbSegment) return null;
			if (media.type !== "tv") return null;

			const imdbId = media.submissionImdbId || media.imdbId;
			if (!imdbId) return null;
			if (!isPlausibleSeason(media.season) || !isPlausibleEpisode(media.episode)) {
				return null;
			}
			if (startSec == null || !Number.isFinite(startSec)) return null;

			let resolvedEndSec = endSec;
			if (
				(segment === "credits" || introDbSegment === "outro") &&
				(resolvedEndSec == null || !Number.isFinite(resolvedEndSec)) &&
				durationSec != null &&
				Number.isFinite(durationSec)
			) {
				resolvedEndSec = durationSec;
			}
			if (resolvedEndSec == null || !Number.isFinite(resolvedEndSec)) return null;

			const body = {
				segment_type: introDbSegment,
				imdb_id: imdbId,
				season: Number(media.season),
				episode: Number(media.episode),
				start_sec: startSec,
				end_sec: resolvedEndSec
			};
			if (media.tmdbId != null && isValidTmdbId(media.tmdbId)) {
				body.tmdb_id = Number(media.tmdbId);
			}
			return body;
		}

		buildSubmissionBody(segment, startSec, endSec, durationMs, mediaContext) {
			const media = mediaContext || this.parseMediaContext();
			if (!media) return null;
			const body = {
				type: media.type,
				segment,
				video_duration_ms: durationMs
			};
			if (media.imdbId) {
				body.imdb_id = media.submissionImdbId || media.imdbId;
			}
			if (media.tmdbId != null && isValidTmdbId(media.tmdbId)) {
				body.tmdb_id = Number(media.tmdbId);
			}
			if (!body.tmdb_id) return null;
			if (!body.imdb_id && !body.tmdb_id) return null;
			if (media.type === "tv") {
				if (!isPlausibleSeason(media.season) || !isPlausibleEpisode(media.episode)) {
					return null;
				}
				body.season = Number(media.season);
				body.episode = Number(media.episode);
			}
			if (startSec != null && Number.isFinite(startSec)) {
				body.start_ms = Math.round(startSec * 1000);
			}
			if (endSec != null && Number.isFinite(endSec)) {
				body.end_ms = Math.round(endSec * 1000);
			}
			return body;
		}

		ensureContributePanelOpen() {
			const panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (!panel) return;
			panel.classList.add("open");
			this.contributePanelOpen = true;
		}

		hideContributeToast() {
			if (this.contributeToastTimer) {
				window.clearTimeout(this.contributeToastTimer);
				this.contributeToastTimer = null;
			}
			const toast = document.getElementById(CONTRIBUTE_TOAST_ID);
			if (!toast) return;
			toast.className = "";
			toast.textContent = "";
		}

		showContributeToast(message, kind) {
			if (!message) return;
			injectContributeStyles();
			let toast = document.getElementById(CONTRIBUTE_TOAST_ID);
			if (!toast) {
				toast = document.createElement("div");
				toast.id = CONTRIBUTE_TOAST_ID;
				document.body.appendChild(toast);
			}
			toast.textContent = message;
			toast.className = "visible" + (kind ? ` ${kind}` : "");
			if (this.contributeToastTimer) {
				window.clearTimeout(this.contributeToastTimer);
			}
			this.contributeToastTimer = window.setTimeout(() => {
				this.hideContributeToast();
			}, 5000);
		}

		setContributeStatus(message, kind) {
			if (kind === "success") {
				this.closeContributePanel();
				this.showContributeToast(message, kind);
			} else if (kind === "error") {
				this.ensureContributePanelOpen();
			}
			const panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (!panel) return;
			const status = panel.querySelector(".tidb-contribute-status");
			if (!status) return;
			status.textContent = message || "";
			status.classList.remove("error", "success");
			if (kind) status.classList.add(kind);
			this.positionContributePanel();
		}

		/**
		 * Native player menus use `.menu-layer { right: 4rem }` (2.5rem in narrow portrait).
		 * @returns {number} inset in CSS pixels
		 */
		getNativeMenuRightInsetPx() {
			const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
			const narrowPortrait =
				window.matchMedia("(orientation: portrait) and (max-width: 640px)").matches;
			return Math.round((narrowPortrait ? 2.5 : 4) * rootFont);
		}

		/**
		 * Places the contribute panel above the seek bar, right-aligned like native menus.
		 */
		positionContributePanel() {
			const panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (!panel) return;

			const panelWidth = panel.offsetWidth || 320;
			const panelHeight = panel.offsetHeight || 360;
			const margin = 14;
			const seekBar = document.querySelector('[class*="player-container"] [class*="seek-bar-container"]');
			const rightInset = this.getNativeMenuRightInsetPx();
			const left = Math.min(
				Math.max(margin, window.innerWidth - panelWidth - rightInset),
				window.innerWidth - panelWidth - margin
			);

			panel.style.left = `${left}px`;
			panel.style.right = "auto";

			if (seekBar) {
				const seekRect = seekBar.getBoundingClientRect();
				const top = seekRect.top - panelHeight - margin;
				if (top >= margin) {
					panel.style.top = `${top}px`;
					panel.style.bottom = "auto";
				} else {
					panel.style.top = `${margin}px`;
					panel.style.bottom = "auto";
				}
			} else {
				panel.style.top = "auto";
				panel.style.bottom = `${margin + 120}px`;
			}
		}

		sendMpvPause(paused) {
			if (!window.chrome?.webview?.postMessage) return;
			try {
				window.chrome.webview.postMessage(
					JSON.stringify({
						id: Date.now(),
						args: ["mpv-set-prop", ["pause", Boolean(paused)]]
					})
				);
			} catch (_) {}
		}

		shouldSuppressPlayerPointerEvent(event) {
			if (this.contributeDismissGuardUntil && Date.now() < this.contributeDismissGuardUntil) {
				event.preventDefault();
				event.stopPropagation();
				event.stopImmediatePropagation();
				return true;
			}
			return false;
		}

		isContributeOutsidePointer(event) {
			const panelEl = document.getElementById(CONTRIBUTE_PANEL_ID);
			const btnEl = document.getElementById(CONTRIBUTE_BTN_ID);
			if (!this.contributePanelOpen || !panelEl) return false;
			const target = event.target;
			if (!(target instanceof Node)) return false;
			if (panelEl.contains(target) || (btnEl && btnEl.contains(target))) return false;
			return true;
		}

		handleContributeOutsidePointer(event) {
			if (this.shouldSuppressPlayerPointerEvent(event)) return;
			if (this.contributeSubmitting) return;
			if (!this.isContributeOutsidePointer(event)) return;

			this.contributeDismissGuardUntil = Date.now() + 500;
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation();
			this.closeContributePanel();
		}

		pausePlaybackForContribute() {
			this.contributeResumeOnClose = true;
			const video = this.getPlaybackVideo();
			if (video && typeof video.pause === "function") {
				video.pause();
			} else {
				this.sendMpvPause(true);
			}
		}

		resumePlaybackForContribute() {
			if (!this.contributeResumeOnClose) return;
			this.contributeResumeOnClose = false;
			this.sendMpvPause(false);
		}

		lockPlayerOverlay() {
			document.documentElement.classList.add(CONTRIBUTE_OVERLAY_LOCK_CLASS);
			const playerContainer = document.querySelector('[class*="player-container"]');
			if (playerContainer) {
				playerContainer.classList.forEach((className) => {
					if (className.includes("overlayHidden")) {
						playerContainer.classList.remove(className);
					}
				});
			}
		}

		unlockPlayerOverlay() {
			document.documentElement.classList.remove(CONTRIBUTE_OVERLAY_LOCK_CLASS);
			this.stopContributeOverlayKeepAlive();
		}

		stopContributeOverlayKeepAlive() {
			if (this.contributeOverlayTimer) {
				window.clearInterval(this.contributeOverlayTimer);
				this.contributeOverlayTimer = null;
			}
			if (this.contributeOverlayObserver) {
				this.contributeOverlayObserver.disconnect();
				this.contributeOverlayObserver = null;
			}
		}

		startContributeOverlayKeepAlive() {
			this.stopContributeOverlayKeepAlive();
			if (!this.contributePanelOpen) return;
			this.lockPlayerOverlay();
			this.positionContributePanel();
			const playerContainer = document.querySelector('[class*="player-container"]');
			if (!playerContainer) return;
			this.contributeOverlayObserver = new MutationObserver(() => {
				if (!this.contributePanelOpen) {
					this.stopContributeOverlayKeepAlive();
					return;
				}
				this.lockPlayerOverlay();
				this.positionContributePanel();
			});
			this.contributeOverlayObserver.observe(playerContainer, {
				attributes: true,
				attributeFilter: ['class'],
			});
		}

		saveContributeFormDraft() {
			const fields = this.getContributePanelFields();
			if (!fields) return;
			this.contributeFormDraft = {
				segment: fields.segmentSelect.value,
				startValue: fields.startInput.value,
				endValue: fields.endInput.value,
				markedStartSec: this.contributeMarkedStartSec,
				submitTarget: fields.targetSelect ? fields.targetSelect.value : this.contributeSubmitTarget
			};
			this.contributeSelectedSegment = fields.segmentSelect.value;
		}

		restoreContributeFormDraft() {
			const fields = this.getContributePanelFields();
			if (!fields) return;
			if (this.contributeFormDraft) {
				fields.segmentSelect.value = this.contributeFormDraft.segment;
				fields.panel.querySelectorAll("[data-tidb-segment-value]").forEach((chip) => {
					chip.classList.toggle(
						"active",
						chip.getAttribute("data-tidb-segment-value") === this.contributeFormDraft.segment
					);
				});
				fields.startInput.value = this.contributeFormDraft.startValue;
				fields.endInput.value = this.contributeFormDraft.endValue;
				if (fields.targetSelect && this.contributeFormDraft.submitTarget) {
					fields.targetSelect.value = this.contributeFormDraft.submitTarget;
					fields.panel.querySelectorAll("[data-tidb-target-value]").forEach((chip) => {
						chip.classList.toggle(
							"active",
							chip.getAttribute("data-tidb-target-value") === this.contributeFormDraft.submitTarget
						);
					});
					this.contributeSubmitTarget = this.contributeFormDraft.submitTarget;
				}
				this.contributeSelectedSegment = this.contributeFormDraft.segment;
				this.contributeMarkedStartSec =
					this.contributeFormDraft.markedStartSec != null &&
					Number.isFinite(this.contributeFormDraft.markedStartSec)
						? this.contributeFormDraft.markedStartSec
						: null;
				this.refreshContributeMarkHint();
				return;
			}
			this.applyContributeDefaults(this.contributeSelectedSegment, { resetMarkedStart: true });
		}

		getContributePanelFields() {
			const panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (!panel) return null;
			return {
				panel,
				targetRow: panel.querySelector("[data-tidb-target-row]"),
				targetSelect: panel.querySelector("[data-tidb-target]"),
				segmentSelect: panel.querySelector("[data-tidb-segment]"),
				startInput: panel.querySelector("[data-tidb-start]"),
				endInput: panel.querySelector("[data-tidb-end]"),
				markHint: panel.querySelector(".tidb-contribute-mark-hint"),
				submitBtn: panel.querySelector("[data-tidb-submit]")
			};
		}

		updateContributeSubmitTargetVisibility() {
			const fields = this.getContributePanelFields();
			if (!fields || !fields.targetRow || !fields.targetSelect) return;

			const canChoose = this.canChooseSubmitTarget();
			fields.targetRow.hidden = !canChoose;
			fields.targetRow.style.display = canChoose ? "" : "none";

			if (!canChoose) {
				fields.targetSelect.value = this.resolveSubmitTarget(fields.targetSelect.value) || SUBMIT_TARGET_THEINTRODB;
				this.contributeSubmitTarget = fields.targetSelect.value;
				return;
			}

			const current = fields.targetSelect.value || this.contributeSubmitTarget || SUBMIT_TARGET_THEINTRODB;
			fields.targetSelect.value = current;
			fields.panel.querySelectorAll("[data-tidb-target-value]").forEach((chip) => {
				chip.classList.toggle(
					"active",
					chip.getAttribute("data-tidb-target-value") === current
				);
			});
			this.contributeSubmitTarget = current;
		}

		refreshContributeMarkHint() {
			const fields = this.getContributePanelFields();
			if (!fields || !fields.markHint) return;
			if (this.contributeMarkedStartSec == null) {
				fields.markHint.textContent = "";
				return;
			}
			fields.markHint.textContent = msT("Start marked at {time}. Keep watching, then press \"Set as end\".", { time: formatClockTime(this.contributeMarkedStartSec) });
			this.positionContributePanel();
		}

		applyContributeDefaults(segmentType, options = {}) {
			const fields = this.getContributePanelFields();
			if (!fields) return;
			const resetMarkedStart = Boolean(options.resetMarkedStart);
			const current = this.getPlaybackTimeSec();
			const duration = this.getPlaybackDurationSec();
			if (segmentType === "intro" || segmentType === "recap") {
				fields.startInput.value = formatClockTime(0);
				fields.endInput.value = formatClockTime(current);
			} else {
				fields.startInput.value = formatClockTime(current);
				fields.endInput.value = duration != null ? formatClockTime(duration) : "";
			}
			if (resetMarkedStart) {
				this.contributeMarkedStartSec = null;
				this.refreshContributeMarkHint();
			}
		}

		openContributePanel() {
			if (this.contributePanelOpen) {
				this.positionContributePanel();
				return;
			}

			injectContributeStyles();
			let panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (!panel) {
				panel = document.createElement("div");
				panel.id = CONTRIBUTE_PANEL_ID;
				panel.className = "mystremio-player-panel";
				panel.setAttribute("role", "dialog");
				panel.setAttribute("aria-label", msT("Submit timestamp"));
				panel.innerHTML = `
					<div class="mystremio-panel-header">
						<span class="mystremio-panel-title">${msT('Submit timestamp')}</span>
						<button type="button" class="mystremio-panel-icon-btn" data-tidb-close aria-label="${msT('Close')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"></path><path d="M6 6l12 12"></path></svg></button>
					</div>
					<div data-tidb-target-row hidden>
						<span class="mystremio-panel-label">${msT('Submit to')}</span>
						<div class="mystremio-panel-row" role="group" aria-label="${msT('Submit target')}">
							<button type="button" class="mystremio-panel-chip active" data-tidb-target-value="theintrodb">TheIntroDB</button>
							<button type="button" class="mystremio-panel-chip" data-tidb-target-value="introdb">IntroDB</button>
							<button type="button" class="mystremio-panel-chip" data-tidb-target-value="both">${msT('Both')}</button>
						</div>
						<input type="hidden" data-tidb-target value="theintrodb" />
					</div>
					<span class="mystremio-panel-label">${msT('Segment')}</span>
					<div class="mystremio-panel-row" data-tidb-segment-row role="group" aria-label="${msT('Segment')}">
						<button type="button" class="mystremio-panel-chip active" data-tidb-segment-value="intro">${msT('Intro')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-segment-value="recap">${msT('Recap')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-segment-value="credits">${msT('Credits')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-segment-value="preview">${msT('Preview')}</button>
					</div>
					<input type="hidden" id="tidb-contribute-segment" data-tidb-segment value="intro" />
					<label class="mystremio-panel-label" for="tidb-contribute-start">${msT('Start time')}</label>
					<div class="mystremio-panel-stepper">
						<button type="button" class="mystremio-panel-chip" data-tidb-start-minus aria-label="${msT('Decrease start by 1 second')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"></path></svg></button>
						<input id="tidb-contribute-start" data-tidb-start type="text" placeholder="${msT('0:00 or 90')}" />
						<button type="button" class="mystremio-panel-chip" data-tidb-start-plus aria-label="${msT('Increase start by 1 second')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"></path><path d="M12 5v14"></path></svg></button>
					</div>
					<div class="mystremio-panel-row">
						<button type="button" class="mystremio-panel-chip" data-tidb-start-current>${msT('Current position')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-start-begin>${msT('Episode start')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-mark-start>${msT('Mark start')}</button>
					</div>
					<label class="mystremio-panel-label" for="tidb-contribute-end">${msT('End time')}</label>
					<div class="mystremio-panel-stepper">
						<button type="button" class="mystremio-panel-chip" data-tidb-end-minus aria-label="${msT('Decrease end by 1 second')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"></path></svg></button>
						<input id="tidb-contribute-end" data-tidb-end type="text" placeholder="${msT('Empty = until episode end')}" />
						<button type="button" class="mystremio-panel-chip" data-tidb-end-plus aria-label="${msT('Increase end by 1 second')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"></path><path d="M12 5v14"></path></svg></button>
					</div>
					<div class="mystremio-panel-row">
						<button type="button" class="mystremio-panel-chip" data-tidb-end-current>${msT('Current position')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-end-finish>${msT('Episode end')}</button>
						<button type="button" class="mystremio-panel-chip" data-tidb-end-marked>${msT('Set as end')}</button>
					</div>
					<div class="tidb-contribute-mark-hint"></div>
					<div class="tidb-contribute-status"></div>
					<button type="button" class="mystremio-panel-primary" data-tidb-submit>${msT('Submit')}</button>
				`;
				document.body.appendChild(panel);

				panel.querySelector("[data-tidb-close]").addEventListener("click", () => this.closeContributePanel());
				panel.querySelectorAll("[data-tidb-target-value]").forEach((button) => {
					button.addEventListener("click", () => {
						const value = button.getAttribute("data-tidb-target-value");
						if (!value) return;
						const hidden = panel.querySelector("[data-tidb-target]");
						if (hidden) hidden.value = value;
						this.contributeSubmitTarget = value;
						panel.querySelectorAll("[data-tidb-target-value]").forEach((chip) => {
							chip.classList.toggle("active", chip === button);
						});
						this.saveContributeFormDraft();
					});
				});
				panel.querySelectorAll("[data-tidb-segment-value]").forEach((button) => {
					button.addEventListener("click", () => {
						const value = button.getAttribute("data-tidb-segment-value");
						if (!value) return;
						this.contributeSelectedSegment = value;
						const hidden = panel.querySelector("[data-tidb-segment]");
						if (hidden) hidden.value = value;
						panel.querySelectorAll("[data-tidb-segment-value]").forEach((chip) => {
							chip.classList.toggle("active", chip === button);
						});
						this.applyContributeDefaults(this.contributeSelectedSegment, { resetMarkedStart: true });
					});
				});
				/**
				 * Adjusts a contribute time input by ±1 second.
				 * @param {HTMLInputElement|null} input
				 * @param {number} deltaSec
				 */
				const nudgeTimeInput = (input, deltaSec) => {
					if (!input) return;
					const current = parseTimeInput(input.value);
					const base = current != null && Number.isFinite(current) ? current : 0;
					const next = Math.max(0, base + deltaSec);
					input.value = formatClockTime(next);
					this.saveContributeFormDraft();
				};
				panel.querySelector("[data-tidb-start-minus]")?.addEventListener("click", () => {
					nudgeTimeInput(this.getContributePanelFields()?.startInput, -1);
				});
				panel.querySelector("[data-tidb-start-plus]")?.addEventListener("click", () => {
					nudgeTimeInput(this.getContributePanelFields()?.startInput, 1);
				});
				panel.querySelector("[data-tidb-end-minus]")?.addEventListener("click", () => {
					nudgeTimeInput(this.getContributePanelFields()?.endInput, -1);
				});
				panel.querySelector("[data-tidb-end-plus]")?.addEventListener("click", () => {
					nudgeTimeInput(this.getContributePanelFields()?.endInput, 1);
				});
				panel.querySelector("[data-tidb-start-current]").addEventListener("click", () => {
					const fields = this.getContributePanelFields();
					if (fields) fields.startInput.value = formatClockTime(this.getPlaybackTimeSec());
				});
				panel.querySelector("[data-tidb-start-begin]").addEventListener("click", () => {
					const fields = this.getContributePanelFields();
					if (fields) fields.startInput.value = formatClockTime(0);
				});
				panel.querySelector("[data-tidb-mark-start]").addEventListener("click", () => {
					this.contributeMarkedStartSec = this.getPlaybackTimeSec();
					const fields = this.getContributePanelFields();
					if (fields) fields.startInput.value = formatClockTime(this.contributeMarkedStartSec);
					this.refreshContributeMarkHint();
					this.saveContributeFormDraft();
				});
				panel.querySelector("[data-tidb-end-current]").addEventListener("click", () => {
					const fields = this.getContributePanelFields();
					if (fields) fields.endInput.value = formatClockTime(this.getPlaybackTimeSec());
				});
				panel.querySelector("[data-tidb-end-finish]").addEventListener("click", () => {
					const duration = this.getPlaybackDurationSec();
					const fields = this.getContributePanelFields();
					if (!fields) return;
					fields.endInput.value = duration != null ? formatClockTime(duration) : "";
				});
				panel.querySelector("[data-tidb-end-marked]").addEventListener("click", () => {
					const fields = this.getContributePanelFields();
					if (!fields) return;
					fields.endInput.value = formatClockTime(this.getPlaybackTimeSec());
					if (this.contributeMarkedStartSec != null) {
						fields.startInput.value = formatClockTime(this.contributeMarkedStartSec);
					}
					this.contributeMarkedStartSec = null;
					this.refreshContributeMarkHint();
				});
				panel.querySelector("[data-tidb-submit]").addEventListener("click", () => {
					this.submitContributeTimestamp();
				});
			}

			this.restoreContributeFormDraft();
			this.updateContributeSubmitTargetVisibility();

			panel.classList.add("open");
			this.contributePanelOpen = true;
			this.setContributeStatus("");
			window.StremioCustomPlayback?.suppressAutoPlay?.();
			this.pausePlaybackForContribute();
			this.lockPlayerOverlay();
			this.startContributeOverlayKeepAlive();
			this.positionContributePanel();
			requestAnimationFrame(() => {
				if (this.contributePanelOpen) this.positionContributePanel();
			});

			if (!this.contributeOutsideHandler) {
				this.contributeOutsideHandler = (event) => {
					this.handleContributeOutsidePointer(event);
				};
				document.addEventListener("pointerdown", this.contributeOutsideHandler, true);
				document.addEventListener("mousedown", this.contributeOutsideHandler, true);
				document.addEventListener("click", this.contributeOutsideHandler, true);
			}
			if (!this.contributeKeyHandler) {
				this.contributeKeyHandler = (event) => {
					if (event.key !== "Escape" || !this.contributePanelOpen) return;
					event.preventDefault();
					event.stopImmediatePropagation();
					this.closeContributePanel();
				};
				document.addEventListener("keydown", this.contributeKeyHandler, true);
			}
		}

		closeContributePanel() {
			const wasOpen = this.contributePanelOpen;
			if (this.contributePanelOpen) {
				this.saveContributeFormDraft();
			}
			const panel = document.getElementById(CONTRIBUTE_PANEL_ID);
			if (panel) panel.classList.remove("open");
			this.contributePanelOpen = false;
			this.resumePlaybackForContribute();
			this.unlockPlayerOverlay();
			if (wasOpen) {
				window.StremioCustomPlayback?.releaseAutoPlay?.();
			}
		}

		toggleContributePanel() {
			if (this.contributePanelOpen) {
				this.closeContributePanel();
			} else {
				this.openContributePanel();
			}
		}

		removeContributeUi() {
			this.hideContributeToast();
			this.closeContributePanel();
			this.resumePlaybackForContribute();
			this.unlockPlayerOverlay();
			document.getElementById(CONTRIBUTE_BTN_ID)?.remove();
			document.getElementById(CONTRIBUTE_PANEL_ID)?.remove();
			if (this.contributeOutsideHandler) {
				document.removeEventListener("pointerdown", this.contributeOutsideHandler, true);
				document.removeEventListener("mousedown", this.contributeOutsideHandler, true);
				document.removeEventListener("click", this.contributeOutsideHandler, true);
				this.contributeOutsideHandler = null;
			}
			if (this.contributeKeyHandler) {
				document.removeEventListener("keydown", this.contributeKeyHandler, true);
				this.contributeKeyHandler = null;
			}
			this.contributeFormDraft = null;
			this.contributeMarkedStartSec = null;
		}

		ensureContributeUi() {
			injectContributeStyles();
			if (!this.hasAnySubmitApiKey() || !this.isOnPlayerRoute()) {
				this.removeContributeUi();
				return;
			}

			const container = document.querySelector('[class*="player-container"] [class*="control-bar-buttons-container"]');
			if (!container) return;

			let button = document.getElementById(CONTRIBUTE_BTN_ID);
			if (button && isStaleContributeButton(button)) {
				button.remove();
				button = null;
			}
			if (!button) {
				const template = getContributeButtonTemplate();
				if (template) {
					button = template.cloneNode(true);
					button.classList.remove("disabled");
					button.removeAttribute("tabindex");
					button.querySelectorAll('[class*="button-container"]').forEach((el) => el.remove());
				} else {
					button = document.createElement("button");
					button.type = "button";
				}
				button.id = CONTRIBUTE_BTN_ID;
				button.classList.add(CONTRIBUTE_BTN_CLASS);
				button.title = msT("Submit intro timestamp");
				button.setAttribute("aria-label", msT("Submit intro timestamp"));
				replaceContributeIcon(button);
				button.addEventListener("click", (event) => {
					event.preventDefault();
					event.stopPropagation();
					this.toggleContributePanel();
				});
				if (!container.contains(button)) container.appendChild(button);
			}
			window.__stremioCustomLayoutPlayerButtons?.();

			this.updateContributeSubmitTargetVisibility();

			if (this.contributePanelOpen) {
				this.positionContributePanel();
			}
		}

		async submitToTheIntroDb(segment, startSec, endSec, durationMs, mediaContext) {
			const body = this.buildSubmissionBody(segment, startSec, endSec, durationMs, mediaContext);
			if (!body) {
				const hasTmdbKey = Boolean(
					(this.getSettingsApi()?.getApiKey
						? await this.getSettingsApi().getApiKey("tmdb")
						: null) ||
						(await this.getSetting("tmdbApiKey"))
				);
				const badSeason =
					mediaContext &&
					mediaContext.type === "tv" &&
					(!isPlausibleSeason(mediaContext.season) || !isPlausibleEpisode(mediaContext.episode));
				return {
					ok: false,
					label: "TheIntroDB",
					message: badSeason
						? msT("Could not resolve season/episode for this title. Pause playback briefly and try again.")
						: hasTmdbKey
							? msT("Could not resolve TMDB ID for this episode (required for TheIntroDB submit). Wait a moment and try again.")
							: msT("Could not resolve TMDB ID. Add a TMDB API key in Settings > MyStremio > Plugins or use a Cinemeta/IMDB source.")
				};
			}

			console.log(`${LOG_PREFIX} TheIntroDB submit payload:`, body);

			const finishTheIntroDb = (status, responseJson) => {
				if (!Number.isFinite(status) || status < 200 || status >= 300) {
					const apiMessage = responseJson && (responseJson.message || responseJson.error);
					return {
						ok: false,
						label: "TheIntroDB",
						message: apiMessage
							? this.formatSubmitAuthError(String(apiMessage), SUBMIT_TARGET_THEINTRODB)
							: msT("TheIntroDB submission failed ({status}).", { status: status || "unknown" })
					};
				}
				const submissionResult = parseSubmissionResponse(responseJson);
				if (!submissionResult.ok) {
					const apiMessage = responseJson && (responseJson.message || responseJson.error);
					return {
						ok: false,
						label: "TheIntroDB",
						message: apiMessage
							? String(apiMessage)
							: msT("TheIntroDB accepted the request but did not return a submission.")
					};
				}
				return {
					ok: true,
					label: "TheIntroDB",
					statuses: submissionResult.statuses
				};
			};

			try {
				const controller = new AbortController();
				const timer = window.setTimeout(() => controller.abort(), 5000);
				const res = await fetch(THEINTRODB_SUBMIT_URL, {
					method: "POST",
					headers: {
						...this.getTidbHeaders(),
						"Content-Type": "application/json",
						Accept: "application/json"
					},
					credentials: "omit",
					body: JSON.stringify(body),
					signal: controller.signal
				});
				window.clearTimeout(timer);
				let responseJson = null;
				try {
					const text = await res.text();
					responseJson = text ? JSON.parse(text) : null;
				} catch (_) {}
				console.log(`${LOG_PREFIX} TheIntroDB submit (browser) response:`, res.status, responseJson);
				return finishTheIntroDb(res.status, responseJson);
			} catch (browserError) {
				console.warn(`${LOG_PREFIX} TheIntroDB browser submit failed, using proxy:`, browserError);
			}

			let proxyResult;
			try {
				proxyResult = await invokeIntroDbProxy(
					"theintrodb-submit",
					{
						apiKey: this.userApiKey,
						body
					},
					30000
				);
			} catch (error) {
				console.error(`${LOG_PREFIX} TheIntroDB submit proxy failed:`, error);
				return {
					ok: false,
					label: "TheIntroDB",
					message: sanitizeProxyError(error && error.message)
				};
			}

			const status = Number(proxyResult && proxyResult.status);
			const responseJson = proxyResult && proxyResult.body ? proxyResult.body : null;
			console.log(`${LOG_PREFIX} TheIntroDB submit (proxy) response:`, status, responseJson);
			return finishTheIntroDb(status, responseJson);
		}

		async submitToIntroDb(segment, startSec, endSec, mediaContext, durationSec) {
			const body = this.buildIntroDbSubmissionBody(segment, startSec, endSec, mediaContext, durationSec);
			if (!body) {
				if (segment === "preview") {
					return {
						ok: false,
						label: "IntroDB",
						message: msT("Preview segments can only be submitted to TheIntroDB.")
					};
				}
				if (!mediaContext || mediaContext.type !== "tv") {
					return {
						ok: false,
						label: "IntroDB",
						message: msT("IntroDB submissions require a TV episode with a valid IMDb ID.")
					};
				}
				return {
					ok: false,
					label: "IntroDB",
					message: msT("Could not build an IntroDB submission for this episode.")
				};
			}

			console.log(`${LOG_PREFIX} IntroDB submit payload:`, body);
			let proxyResult;
			try {
				proxyResult = await invokeIntroDbProxy(
					"introdb-submit",
					{
						apiKey: this.introDbApiKey,
						body
					},
					30000
				);
			} catch (error) {
				console.error(`${LOG_PREFIX} IntroDB submit proxy failed:`, error);
				return {
					ok: false,
					label: "IntroDB",
					message: sanitizeProxyError(error && error.message)
				};
			}

			const status = Number(proxyResult && proxyResult.status);
			const responseJson = proxyResult && proxyResult.body ? proxyResult.body : null;

			console.log(`${LOG_PREFIX} IntroDB submit response:`, status, responseJson);

			if (!Number.isFinite(status) || status < 200 || status >= 300) {
				const apiMessage = responseJson && (responseJson.message || responseJson.error);
				return {
					ok: false,
					label: "IntroDB",
					message: apiMessage
						? this.formatSubmitAuthError(apiMessage, SUBMIT_TARGET_INTRODB)
						: msT("IntroDB submission failed ({status}).", { status: status || "unknown" })
				};
			}

			const submissionResult = parseIntroDbSubmissionResponse(responseJson);
			if (!submissionResult.ok) {
				return {
					ok: false,
					label: "IntroDB",
					message: msT("IntroDB accepted the request but did not return a submission.")
				};
			}

			return {
				ok: true,
				label: "IntroDB",
				statuses: submissionResult.statuses
			};
		}

		async submitContributeTimestamp() {
			if (this.contributeSubmitting) return;

			const fields = this.getContributePanelFields();
			if (!fields) return;

			const submitTarget = this.resolveSubmitTarget(
				fields.targetSelect ? fields.targetSelect.value : this.contributeSubmitTarget
			);
			if (!submitTarget) {
				this.setContributeStatus(
					msT("Enable at least one provider and add its API key in the plugin settings."),
					"error"
				);
				return;
			}

			const wantsTheIntroDb =
				submitTarget === SUBMIT_TARGET_THEINTRODB || submitTarget === SUBMIT_TARGET_BOTH;
			let wantsIntroDb =
				submitTarget === SUBMIT_TARGET_INTRODB || submitTarget === SUBMIT_TARGET_BOTH;

			if (wantsTheIntroDb && !this.canSubmitToTheIntroDb()) {
				this.setContributeStatus(
					msT("TheIntroDB is disabled or missing an API key in the plugin settings."),
					"error"
				);
				return;
			}
			if (wantsIntroDb && !this.canSubmitToIntroDb()) {
				this.setContributeStatus(
					msT("IntroDB is disabled or missing an API key in the plugin settings."),
					"error"
				);
				return;
			}

			const segment = fields.segmentSelect.value;
			const durationSec = this.getPlaybackDurationSec();
			const durationMs = getVideoDurationMs(this.getPlaybackVideo());
			if (durationMs == null) {
				this.setContributeStatus(msT("Episode duration not available yet — please wait a moment."), "error");
				return;
			}

			const startRaw = fields.startInput.value.trim();
			const endRaw = fields.endInput.value.trim();
			let startSec = startRaw ? parseTimeInput(startRaw) : null;
			let endSec = endRaw ? parseTimeInput(endRaw) : null;

			if (startRaw && startSec == null) {
				this.setContributeStatus(msT("Invalid start time. Use seconds or mm:ss."), "error");
				return;
			}
			if (endRaw && endSec == null) {
				this.setContributeStatus(msT("Invalid end time. Use seconds or mm:ss."), "error");
				return;
			}
			if ((segment === "intro" || segment === "recap") && (endSec == null || !Number.isFinite(endSec))) {
				this.setContributeStatus(msT("Intro and recap require an end time."), "error");
				return;
			}
			if ((segment === "credits" || segment === "preview") && (startSec == null || !Number.isFinite(startSec))) {
				this.setContributeStatus(msT("Credits and preview require a start time."), "error");
				return;
			}

			const normalized = this.normalizeSubmissionTimes(segment, startSec, endSec, durationSec);
			if (normalized.error) {
				this.setContributeStatus(normalized.error, "error");
				return;
			}
			startSec = normalized.start;
			endSec = normalized.end;

			if (wantsIntroDb && !this.isSegmentSupportedByIntroDb(segment)) {
				if (!wantsTheIntroDb) {
					this.setContributeStatus(msT("Preview segments can only be submitted to TheIntroDB."), "error");
					return;
				}
				wantsIntroDb = false;
			}

			this.contributeSubmitting = true;
			fields.submitBtn.disabled = true;
			this.setContributeStatus(msT("Submitting…"));

			try {
				const mediaContext = await this.prepareSubmissionMediaContext(durationMs);
				if (!mediaContext || (!mediaContext.imdbId && !mediaContext.tmdbId)) {
					this.setContributeStatus(
						msT("Could not resolve a valid IMDB or TMDB ID for this title. Use a Cinemeta/IMDB-linked source."),
						"error"
					);
					return;
				}

				const results = [];
				const errors = [];
				const jobs = [];
				if (wantsTheIntroDb) {
					jobs.push(
						this.submitToTheIntroDb(segment, startSec, endSec, durationMs, mediaContext)
					);
				}
				if (wantsIntroDb) {
					jobs.push(
						this.submitToIntroDb(segment, startSec, endSec, mediaContext, durationSec)
					);
				}
				const settled = await Promise.all(jobs);
				for (const result of settled) {
					if (result.ok) results.push(result);
					else errors.push(result.message);
				}

				if (results.length === 0) {
					this.setContributeStatus(errors[0] || msT("Submission failed."), "error");
					return;
				}

				this.track("timestamp_submitted", {
					segment,
					target: submitTarget
				});

				const successMessage =
					results.length === 1
						? formatSubmissionSuccessMessage(results[0], results[0].label)
						: formatCombinedSubmissionSuccessMessage(results);

				if (errors.length > 0) {
					this.setContributeStatus(msT("{success} However: {errors}", { success: successMessage, errors: errors.join(" ") }), "success");
				} else {
					this.setContributeStatus(successMessage, "success");
					this.contributeFormDraft = null;
					this.contributeMarkedStartSec = null;
					this.refreshContributeMarkHint();
				}
				this.fetchData().catch((refetchError) => {
					console.warn(`${LOG_PREFIX} Refetch after submit failed:`, refetchError);
				});
			} catch (error) {
				console.error(`${LOG_PREFIX} Submit failed:`, error);
				this.setContributeStatus(msT("Network error while submitting."), "error");
			} finally {
				this.contributeSubmitting = false;
				fields.submitBtn.disabled = false;
			}
		}

		cleanup() {
			console.log(`${LOG_PREFIX} Cleaning up previous media...`);

			if (this.video && this.onLoadedMetadataHandler) {
				this.video.removeEventListener("loadedmetadata", this.onLoadedMetadataHandler);
			}

			this.stopSegmentWatcher();

			if (this.overlayObserver) {
				this.overlayObserver.disconnect();
				this.overlayObserver = null;
			}
			if (this.seekBarObserver) {
				this.seekBarObserver.disconnect();
				this.seekBarObserver = null;
			}
			this.removeActiveButton();
			this.removeContributeUi();
			this._fetchGeneration += 1;
			this._segmentsLoadedEpisodeId = null;
			if (this._autoSkippedKeys) {
				this._autoSkippedKeys.clear();
			}
			if (this._autoSkipCancelledKeys) {
				this._autoSkipCancelledKeys.clear();
			}
			this._fetchRequestedPath = null;
			Object.assign(this, {
				video: null,
				episodeId: null,
				title: null,
				segments: emptySegments(),
				activeSegment: null,
				displayedSegmentType: null,
				_displayedSegment: null,
				_lastFetchedDurationMs: null,
				mediaImdbId: null,
				seriesImdbId: null,
				playbackSeason: null,
				playbackEpisode: null,
				resolvedTmdbId: null
			});
		}

		destroy() {
			this.removeContributeUi();
			this.cleanup();
			if (this._observer) {
				this._observer.disconnect();
				this._observer = null;
			}
			if (this._checkTimer) {
				clearInterval(this._checkTimer);
				this._checkTimer = null;
			}
		}
	}

	if (window.tidbPlugin && typeof window.tidbPlugin.destroy === "function") {
		window.tidbPlugin.destroy();
	}

	window.tidbPlugin = new IntroSkipPlugin();
	window.__tidbHighlight = { seekBarHighlightBox, resolveSegmentEndSec };
	window.__stremioTidbSuspend = function () {
		try {
			const plugin = window.tidbPlugin;
			if (!plugin) return;
			plugin.closeContributePanel?.();
			plugin.unlockPlayerOverlay?.();
			plugin.stopContributeOverlayKeepAlive?.();
			plugin.cleanup?.();
			plugin.stopContributeUiWatcher?.();
			plugin.stopDomObserver?.();
			if (plugin.contributeOverlayTimer) {
				window.clearInterval(plugin.contributeOverlayTimer);
				plugin.contributeOverlayTimer = null;
			}
			if (plugin.contributeOverlayObserver) {
				plugin.contributeOverlayObserver.disconnect();
				plugin.contributeOverlayObserver = null;
			}
			if (plugin.segmentWatcher) {
				window.clearInterval(plugin.segmentWatcher);
				plugin.segmentWatcher = null;
			}
			if (plugin._checkTimer) {
				window.clearInterval(plugin._checkTimer);
				plugin._checkTimer = null;
			}
		} catch (_) {}
	};
	/**
	 * Hard unload for live disable — destroys instance so re-inject can recreate.
	 */
	window.__stremioTidbUnload = function () {
		try {
			window.__stremioTidbSuspend?.();
			if (window.tidbPlugin && typeof window.tidbPlugin.destroy === 'function') {
				window.tidbPlugin.destroy();
			}
		} catch (_) {}
		window.tidbPlugin = null;
	};
	document.addEventListener('stremio-custom-playback-stopped', () => {
		window.__stremioTidbSuspend?.();
	});
	document.addEventListener('stremio-custom-route-change', () => {
		if (!/#\/player/.test(location.hash || '')) {
			window.__stremioTidbSuspend?.();
			return;
		}
		const plugin = window.tidbPlugin;
		if (plugin && !plugin._checkTimer) {
			plugin._checkTimer = setInterval(() => plugin.checkPlaybackChange?.(), 700);
		}
		plugin?.startDomObserver?.();
		plugin?.startContributeUiWatcher?.();
	});
	if (!window.__tidbBeforeUnloadInstalled) {
		window.__tidbBeforeUnloadInstalled = true;
		window.addEventListener("beforeunload", () => {
			localStorage.removeItem("updateReminder");
		});
	}
})();