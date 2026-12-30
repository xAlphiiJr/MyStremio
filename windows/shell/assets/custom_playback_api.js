(function () {
  'use strict';

  if (window.__stremioCustomPlaybackApi) return;
  window.__stremioCustomPlaybackApi = true;

  const msT = (text, vars) => window.MyStremioI18n.t(text, vars);
  const VIDEO_ATTR = 'data-stremio-custom-shell-video';
  const RS = {
    NOTHING: 0,
    METADATA: 1,
    CURRENT: 2,
    FUTURE: 3,
    ENOUGH: 4,
  };
  let shellMsgId = 12000;
  let shimVideo = null;
  let shimState = {
    currentTime: 0,
    duration: NaN,
    seeking: false,
    metadataLoaded: false,
  };
  let lastMpvTimeAt = 0;
  let seekClearTimer = null;
  const SEEK_SETTLE_MAX_MS = 2500;
  const SEEKING_CLASS = 'stremio-custom-seeking';
  let mpvCacheAheadSec = 0;
  let mpvCacheAheadReported = false;
  let mpvPause = false;
  let mpvPausedForCache = false;
  // What mpv says about the file, for the Player Info plugin (getMediaInfo)
  let mpvTracks = [];
  let mpvVideoParams = null;
  // Speed hint (syncSpeedHint)
  const SPEED_HINT_ID = 'mystremio-speed-hint';
  const SPEED_HINT_DELAY_MS = 2000;
  let mpvCacheSpeed = 0; // bytes/s, mpv's network rate into the cache
  let mpvFileSize = 0;
  let bufferingSince = 0;
  let speedHintTimer = null;
  let currentStreamPath = '';
  let preloadBoostApplied = false;
  let appliedPreloadSecs = 0;
  let recoveryMutedUntil = 0;
  let streamStartedAt = 0;
  let sessionNudgeGen = 0;
  let pollTimer = null;
  let hookInstalled = false;
  let autoPlaySuppressCount = 0;
  let startupBaselineTime = null;
  let playbackAdvanced = false;
  let startupRecoveryCount = 0;
  let lastSeekTarget = null;
  let lastSeekAt = 0;
  /** Throttle heavy time-pos fan-out (~5 Hz) while keeping heartbeat every tick. */
  const TIME_POS_HEAVY_MS = 200;
  let lastHeavyTimePosAt = 0;
  let pendingHeavyTimePos = null;
  let pendingHeavyTimePosTimer = null;
  /**
   * Playback owner states (logical):
   * idle | loading | playing | paused | leaving
   * Leave always pause→grace→stop; new path / re-entry cancels leave and unpauses.
   */
  /** Cancels a pending leave-stop when re-entering player / new loadfile arrives. */
  let leaveTeardownGen = 0;
  let leaveStopPending = false;
  /** Grace before hard stop so next-episode loadfile is not killed mid-transition. */
  const LEAVE_STOP_GRACE_MS = 0;
  const STARTUP_RECOVERY_MAX = 5;
  const STARTUP_RECOVERY_WINDOW_MS = 45000;
  const shimmedVideos = new WeakSet();

  function isPlayerRoute() {
    return /#\/player/.test(location.hash || '');
  }

  function isAutoPlaySuppressed() {
    return autoPlaySuppressCount > 0;
  }

  function suppressAutoPlay() {
    autoPlaySuppressCount += 1;
  }

  function releaseAutoPlay() {
    autoPlaySuppressCount = Math.max(0, autoPlaySuppressCount - 1);
  }

  function setSeekingClass(active) {
    try {
      document.documentElement.classList.toggle(SEEKING_CLASS, Boolean(active));
    } catch (_) {}
  }

  function endUserSeek() {
    if (seekClearTimer) {
      window.clearTimeout(seekClearTimer);
      seekClearTimer = null;
    }
    const wasSeeking = shimState.seeking;
    shimState.seeking = false;
    setSeekingClass(false);
    if (wasSeeking && Number.isFinite(shimState.currentTime)) {
      flushHeavyTimePos(shimState.currentTime, true);
    }
  }

  function beginUserSeek(seconds) {
    lastSeekTarget = seconds;
    lastSeekAt = Date.now();
    shimState.seeking = true;
    setSeekingClass(true);
    if (seekClearTimer) window.clearTimeout(seekClearTimer);
    seekClearTimer = window.setTimeout(() => {
      seekClearTimer = null;
      endUserSeek();
    }, SEEK_SETTLE_MAX_MS);
  }

  function sendMpvSetProp(prop, value) {
    if (!window.chrome?.webview?.postMessage) return false;
    try {
      shellMsgId += 1;
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellMsgId,
          args: ['mpv-set-prop', [prop, value]],
        })
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function sendMpvCommand(args) {
    if (!window.chrome?.webview?.postMessage || !Array.isArray(args) || !args.length) return false;
    try {
      shellMsgId += 1;
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellMsgId,
          args: ['mpv-command', args],
        })
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function sendMpvObserve(prop) {
    if (!window.chrome?.webview?.postMessage) return false;
    try {
      shellMsgId += 1;
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellMsgId,
          args: ['mpv-observe-prop', prop],
        })
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  function parseTimeLabel(text) {
    if (!text) return null;
    const cleaned = String(text).trim().replace(/^-/, '');
    const parts = cleaned.split(':').map((part) => Number(part));
    if (parts.some((part) => Number.isNaN(part))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return null;
  }

  function readTimeFromDom() {
    const labels = document.querySelectorAll('[class*="seek-bar-container"] [class*="label"]');
    for (const label of labels) {
      const text = label.textContent || '';
      if (!/^\d/.test(text.trim())) continue;
      const parsed = parseTimeLabel(text);
      if (parsed != null) return parsed;
    }
    return null;
  }

  function resolveCurrentTime() {
    const domTime = readTimeFromDom();
    const mpvFresh = lastMpvTimeAt > 0 && Date.now() - lastMpvTimeAt < 4000;
    const shimTime = Number.isFinite(shimState.currentTime) ? shimState.currentTime : 0;

    if (mpvFresh) return shimTime;

    if (domTime != null) return domTime;
    return shimTime;
  }

  function resolveDuration() {
    const domDuration = readDurationFromDom();
    const shimDuration = shimState.duration;
    const hintDuration = Number(window.__stremioPlaybackDurationHint);
    const progressHint = Number(window.__stremioPlaybackProgressHint);
    const current = resolveCurrentTime();
    if (Number.isFinite(shimDuration) && shimDuration > 0) {
      if (domDuration != null && domDuration > shimDuration + 1) {
        return domDuration;
      }
      return shimDuration;
    }
    if (domDuration != null && domDuration > 0) return domDuration;
    if (Number.isFinite(hintDuration) && hintDuration > 0) return hintDuration;
    if (
      Number.isFinite(progressHint) &&
      progressHint > 0.01 &&
      progressHint < 0.995 &&
      Number.isFinite(current) &&
      current > 0
    ) {
      const estimated = current / progressHint;
      if (Number.isFinite(estimated) && estimated > current + 5) return estimated;
    }
    return shimDuration;
  }

  function readDurationFromDom() {
    const labels = Array.from(document.querySelectorAll('[class*="seek-bar-container"] [class*="label"]'));
    const times = [];
    for (const label of labels) {
      const text = (label.textContent || '').trim();
      if (!text) continue;
      for (const part of text.split(/[/|]/)) {
        const parsed = parseTimeLabel(part.trim());
        if (parsed != null) times.push(parsed);
      }
    }
    if (times.length >= 2) return Math.max(...times);
    return null;
  }

  function extractDurationFromCorePlayer(player) {
    if (!player || typeof player !== 'object') return null;
    const meta = player.meta || player.item?.meta || {};
    const item = player.item || {};
    const candidates = [
      player.duration,
      item.duration,
      item.runtime,
      meta.duration,
      meta.runtime,
      player.seriesInfo?.episode?.runtime,
      player.seriesInfo?.episode?.duration,
    ];
    for (const candidate of candidates) {
      const seconds = Number(candidate);
      if (Number.isFinite(seconds) && seconds > 0) return seconds;
    }
    return null;
  }

  async function pollCorePlayerDuration() {
    if (!isPlayerRoute()) return;
    try {
      const getState =
        window.services?.core?.transport?.getState ||
        window.core?.getState;
      if (!getState) return;
      const player = await getState('player');
      const seconds = extractDurationFromCorePlayer(player);
      if (seconds != null) updateDuration(seconds);
    } catch (_) {}
  }

  function getManagedVideos() {
    const videos = [];
    const seen = new Set();
    const selectors = [
      '[class*="player-container"] [class*="video-container"] video',
      '[class*="player-container"] [class*="rendering"] video',
      '[class*="player-container"] video',
    ];
    for (const selector of selectors) {
      for (const video of document.querySelectorAll(selector)) {
        if (seen.has(video)) continue;
        seen.add(video);
        videos.push(video);
      }
    }
    return videos;
  }

  function applyReadyStateShim(video) {
    if (!video || shimmedVideos.has(video)) return;
    shimmedVideos.add(video);

    let readyStateValue = RS.NOTHING;
    const dispatched = Object.create(null);

    Object.defineProperty(video, 'readyState', {
      configurable: true,
      get() {
        return readyStateValue;
      },
    });

    video.__stremioSetReadyState = (next, eventNames) => {
      const prev = readyStateValue;
      readyStateValue = next;
      if (!Array.isArray(eventNames)) return;
      for (const name of eventNames) {
        const key = `${name}:${next}`;
        if (dispatched[key]) continue;
        if (next < prev && name !== 'timeupdate' && name !== 'progress') continue;
        try {
          video.dispatchEvent(new Event(name));
          dispatched[key] = true;
        } catch (_) {}
      }
    };

    video.__stremioResetReadyState = () => {
      readyStateValue = RS.NOTHING;
      Object.keys(dispatched).forEach((key) => {
        delete dispatched[key];
      });
    };
  }

  function isVideoGateOpen() {
    return true;
  }

  function closeVideoGate() {}

  function openVideoGate() {}

  function getMpvSnapshot() {
    return {
      hasStream: Boolean(currentStreamPath),
      position: shimState.currentTime,
      duration: resolveDuration(),
      timeFresh: lastMpvTimeAt > 0 && Date.now() - lastMpvTimeAt < 4000,
      buffering: mpvPausedForCache,
      paused: mpvPause && !uiShowsPlaying(),
      cacheAhead: mpvCacheAheadSec,
      cacheObserved: mpvCacheAheadReported,
      playbackAdvanced,
      seeking: shimState.seeking,
      startupAge: streamStartedAt > 0 ? Date.now() - streamStartedAt : 0,
    };
  }

  function resetStartupPlaybackTracking() {
    startupBaselineTime = null;
    playbackAdvanced = false;
    startupRecoveryCount = 0;
  }

  function noteMpvTimeProgress(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    if (startupBaselineTime == null) {
      startupBaselineTime = seconds;
      return;
    }
    if (seconds > startupBaselineTime + 0.12) {
      playbackAdvanced = true;
    }
  }

  /**
   * Applies DOM/shell fan-out for time-pos. Throttled to ~5 Hz unless forced
   * (pause/seek/end) so frame-rate mpv ticks do not saturate WebView2.
   * @param {number} seconds
   * @param {boolean} force
   */
  function flushHeavyTimePos(seconds, force) {
    if (!Number.isFinite(seconds)) return;
    const now = Date.now();
    const due = force || now - lastHeavyTimePosAt >= TIME_POS_HEAVY_MS;
    if (!due) {
      pendingHeavyTimePos = seconds;
      if (!pendingHeavyTimePosTimer) {
        pendingHeavyTimePosTimer = window.setTimeout(() => {
          pendingHeavyTimePosTimer = null;
          const next = pendingHeavyTimePos;
          pendingHeavyTimePos = null;
          if (Number.isFinite(next)) flushHeavyTimePos(next, true);
        }, TIME_POS_HEAVY_MS);
      }
      return;
    }
    if (pendingHeavyTimePosTimer) {
      window.clearTimeout(pendingHeavyTimePosTimer);
      pendingHeavyTimePosTimer = null;
    }
    pendingHeavyTimePos = null;
    lastHeavyTimePosAt = now;
    updateCurrentTime(seconds, 'mpv');
    maybeBoostPreload();
    syncShellVideoState();
    document.dispatchEvent(
      new CustomEvent('stremio-custom-mpv-time', {
        detail: { time: seconds },
      })
    );
  }

  function syncShellVideoState() {
    if (!isPlayerRoute()) return;
    const video = ensureShellVideo();
    if (!video) return;
    applyReadyStateShim(video);
  }

  function dispatchVideoEvent(name) {
    const video = ensureShellVideo();
    if (!video) return;
    applyReadyStateShim(video);
    try {
      video.dispatchEvent(new Event(name));
    } catch (_) {}
  }

  function getBufferedEndSec() {
    const current = shimState.currentTime;
    if (mpvCacheAheadSec > 0 && Number.isFinite(current) && current >= 0) {
      const duration = shimState.duration || readDurationFromDom();
      const end = current + mpvCacheAheadSec;
      if (duration && Number.isFinite(duration) && duration > 0) {
        return Math.min(end, duration);
      }
      return end;
    }
    return current;
  }

  function getBufferedRatio() {
    const duration = shimState.duration || readDurationFromDom();
    const current = shimState.currentTime;
    if (!duration || !Number.isFinite(duration) || duration <= 0) return 0;
    if (!Number.isFinite(current) || current < 0) return 0;
    const ahead = Math.max(0, getBufferedEndSec() - current);
    if (ahead <= 0) return 0;
    return Math.max(0, Math.min(1, ahead / duration));
  }

  function getBufferStartRatio() {
    const duration = shimState.duration || readDurationFromDom();
    const current = shimState.currentTime;
    if (!duration || !Number.isFinite(duration) || duration <= 0) return 0;
    if (!Number.isFinite(current) || current < 0) return 0;
    return Math.max(0, Math.min(1, current / duration));
  }

  function createBufferedRanges() {
    const current = shimState.currentTime;
    const end = getBufferedEndSec();
    if (end <= current) {
      return { length: 0, start() { return 0; }, end() { return 0; } };
    }
    return {
      length: 1,
      start(index) {
        return index === 0 ? current : 0;
      },
      end(index) {
        return index === 0 ? end : 0;
      },
    };
  }

  function updateDuration(nextDuration) {
    if (!Number.isFinite(nextDuration) || nextDuration <= 0) return;
    const changed = !Number.isFinite(shimState.duration) || Math.abs(shimState.duration - nextDuration) > 0.5;
    shimState.duration = nextDuration;
    if (changed && !shimState.metadataLoaded) {
      shimState.metadataLoaded = true;
      dispatchVideoEvent('loadedmetadata');
    }
    if (changed && getPreloadMode() === 'full') maybeBoostPreload();
    syncShellVideoState();
    if (changed) {
      document.dispatchEvent(
        new CustomEvent('stremio-custom-duration', {
          detail: { duration: nextDuration },
        })
      );
    }
  }

  function updateCurrentTime(nextTime, source) {
    if (!Number.isFinite(nextTime) || nextTime < 0) return;
    const prev = shimState.currentTime;
    if (Math.abs(prev - nextTime) < 0.08 && source !== 'user-seek') return;

    shimState.currentTime = nextTime;
    if (source === 'mpv') {
      lastMpvTimeAt = Date.now();
    }

    if (Math.abs(prev - nextTime) >= 0.2 || source === 'user-seek') {
      dispatchVideoEvent('timeupdate');
    }
    syncShellVideoState();
  }

  function parseShellPayload(raw) {
    if (raw == null) return null;
    try {
      const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!data) return null;
      if (Array.isArray(data) && data[0] === 'mpv-prop-change') return data;
      if (Array.isArray(data.args) && data.args[0] === 'mpv-prop-change') return data.args;
      if (data.type === 1 && Array.isArray(data.args) && data.args[0] === 'mpv-prop-change') {
        return data.args;
      }
    } catch (_) {}
    return null;
  }

  function notifyEpisodeEnded(raw) {
    let data = raw;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (_) {
        return;
      }
    }
    const list = Array.isArray(data)
      ? data
      : Array.isArray(data?.args)
        ? data.args
        : null;
    if (!list || list[0] !== 'mpv-event-ended') return;
    const reason = list[1] && list[1].reason;
    // Played-out is eof. Next episode is loadfile, which mpv reports as stop.
    if (reason !== 'eof' && reason !== 'stop') return;
    document.dispatchEvent(new CustomEvent('stremio-custom-episode-ended'));
  }

  /** Tells the Player Info plugin that getMediaInfo or the pause state changed. */
  function mediaInfoChanged() {
    document.dispatchEvent(new CustomEvent('mystremio-media-info'));
  }

  function handleMpvPropChange(payload) {
    const change = Array.isArray(payload) ? payload[1] : payload;
    if (!change?.name) return;

    if (change.name === 'track-list' && Array.isArray(change.data)) {
      change.data =
        window.__stremioSanitizeTrackList?.(change.data) ?? change.data;
      mpvTracks = change.data;
      mediaInfoChanged();
    }

    if (change.name === 'video-params') {
      mpvVideoParams = change.data && typeof change.data === 'object' ? change.data : null;
      mediaInfoChanged();
      return;
    }

    // mpv's chapters ([{ title, time }] in seconds) for the Skip Intro plugin's chapter fallback.
    if (change.name === 'chapter-list') {
      window.__mystremioChapters = Array.isArray(change.data) ? change.data : [];
      document.dispatchEvent(new CustomEvent('mystremio-chapters', { detail: window.__mystremioChapters }));
      return;
    }

    if (change.name === 'time-pos') {
      const seconds = Number(change.data);
      if (!Number.isFinite(seconds)) return;
      lastMpvTimeAt = Date.now();
      noteMpvTimeProgress(seconds);
      if (shimState.seeking) {
        if (lastSeekTarget != null && Math.abs(seconds - lastSeekTarget) < 0.4) {
          updateCurrentTime(seconds, 'mpv');
          endUserSeek();
        }
        return;
      }
      const startupAge = streamStartedAt > 0 ? Date.now() - streamStartedAt : 0;
      if (
        startupAge > 0 &&
        startupAge < 4000 &&
        Number.isFinite(shimState.currentTime) &&
        shimState.currentTime > 0.4 &&
        seconds + 0.35 < shimState.currentTime
      ) {
        return;
      }
      flushHeavyTimePos(seconds, false);
      return;
    }

    if (change.name === 'duration') {
      const seconds = Number(change.data);
      if (Number.isFinite(seconds)) {
        const hadDuration = Number.isFinite(shimState.duration) && shimState.duration > 0;
        updateDuration(seconds);
        syncShellVideoState();
      }
      return;
    }

    if (change.name === 'demuxer-cache-time') {
      const seconds = Number(change.data);
      if (Number.isFinite(seconds) && seconds >= 0) {
        mpvCacheAheadSec = seconds;
        mpvCacheAheadReported = true;
        dispatchVideoEvent('progress');
        maybeBoostPreload();
        syncShellVideoState();
      }
      return;
    }

    if (change.name === 'pause') {
      mpvPause = Boolean(change.data);
      if (mpvPause && Number.isFinite(shimState.currentTime)) {
        flushHeavyTimePos(shimState.currentTime, true);
      }
      mediaInfoChanged();
      return;
    }

    if (change.name === 'paused-for-cache') {
      const wasBuffering = mpvPausedForCache;
      mpvPausedForCache = Boolean(change.data);
      maybeBoostPreload();
      if (mpvPausedForCache && !wasBuffering) bufferingSince = Date.now();
      syncSpeedHint();
      return;
    }

    if (change.name === 'cache-speed' || change.name === 'file-size') {
      const value = Number(change.data);
      if (change.name === 'cache-speed') mpvCacheSpeed = Number.isFinite(value) ? value : 0;
      else {
        mpvFileSize = Number.isFinite(value) ? value : 0;
        mediaInfoChanged();
      }
      syncSpeedHint();
      return;
    }

    if (change.name === 'path') {
      const streamPath = typeof change.data === 'string' ? change.data : '';
      if (streamPath) {
        window.StremioCustomStreamCache?.setStreamPath?.(streamPath);
        onStreamPathChanged(streamPath);
      }
    }
  }

  function uiShowsPlaying() {
    const pauseBtn = document.querySelector(
      '[class*="player-container"] [class*="control-bar"] [title*="Pause"],' +
        '[class*="player-container"] [class*="control-bar"] [aria-label*="Pause"],' +
        '[class*="player-container"] [class*="control-bar"] [title*="pause"],' +
        '[class*="player-container"] [class*="control-bar"] [aria-label*="pause"]'
    );
    return Boolean(pauseBtn);
  }

  function applyStoredDurationHint() {
    const hintDuration = Number(window.__stremioPlaybackDurationHint);
    if (Number.isFinite(hintDuration) && hintDuration > 0) {
      updateDuration(hintDuration);
      return;
    }
    try {
      const raw = sessionStorage.getItem('stremio-cw-playback-hint');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || Date.now() - Number(parsed.at) > 120000) return;
      if (Number.isFinite(parsed.duration) && parsed.duration > 0) {
        window.__stremioPlaybackDurationHint = parsed.duration;
        updateDuration(parsed.duration);
      }
      if (Number.isFinite(parsed.progress) && parsed.progress > 0) {
        window.__stremioPlaybackProgressHint = parsed.progress;
      }
    } catch (_) {}
  }

  function onStreamPathChanged(streamPath) {
    if (!streamPath || streamPath === currentStreamPath) return;
    // New load cancels any pending leave-stop (next episode / quick re-entry).
    leaveStopPending = false;
    leaveTeardownGen += 1;
    currentStreamPath = streamPath;
    window.__stremioStreamPath = streamPath;
    streamStartedAt = Date.now();
    preloadBoostApplied = false;
    appliedPreloadSecs = 0;
    recoveryMutedUntil = 0;
    lastMpvTimeAt = 0;
    mpvCacheAheadSec = 0;
    mpvCacheAheadReported = false;
    resetStartupPlaybackTracking();
    shimState.currentTime = 0;
    shimState.duration = NaN;
    shimState.seeking = false;
    shimState.metadataLoaded = false;
    applyStoredDurationHint();
    // The old file's chapters; mpv reports the new file's once it is open.
    window.__mystremioChapters = [];
    // Same for its size: a stream without one (HLS) would keep the old file's.
    mpvFileSize = 0;
    document.dispatchEvent(
      new CustomEvent('stremio-custom-stream-started', {
        detail: { path: streamPath },
      })
    );
    window.__stremioCustomPlayerTransparencyEnsure?.();
    // Path often arrives after early session nudges; clear leave-pause residue and re-nudge.
    playShellPlayback();
    scheduleSessionNudge();
  }

  function nudgePlaybackAtCurrentTime() {
    if (isAutoPlaySuppressed()) return false;
    playShellPlayback();
    return true;
  }

  function scheduleSessionNudge() {
    sessionNudgeGen += 1;
    const gen = sessionNudgeGen;
    window.setTimeout(() => {
      if (gen !== sessionNudgeGen || !isPlayerRoute() || !currentStreamPath) return;
      playShellPlayback();
    }, 350);
    window.setTimeout(() => {
      if (gen !== sessionNudgeGen || !isPlayerRoute() || !currentStreamPath) return;
      playShellPlayback();
    }, 950);
  }

  function refreshMpvViewport() {
    if (!isPlayerRoute()) return;
    window.__stremioCustomPlayerTransparencyEnsure?.();
    if (isAutoPlaySuppressed()) return;
    // Only recover unintended startup pauses while the UI still shows playback as active.
    if (mpvPause && uiShowsPlaying() && Date.now() - streamStartedAt < 20000) {
      playShellPlayback();
    }
  }

  function runStartupPlaybackRecovery() {
    if (!isPlayerRoute() || !currentStreamPath) return;
    if (isAutoPlaySuppressed()) return;
    if (mpvPausedForCache) return;
    if (playbackAdvanced) return;
    if (Date.now() < recoveryMutedUntil) return;
    if (startupRecoveryCount >= STARTUP_RECOVERY_MAX) return;

    const age = Date.now() - streamStartedAt;
    if (age < 1500 || age > STARTUP_RECOVERY_WINDOW_MS) return;

    const userPaused = mpvPause && !uiShowsPlaying();
    if (userPaused) return;
    if (lastMpvTimeAt <= 0 || lastMpvTimeAt < streamStartedAt) return;

    const current = shimState.currentTime;
    const baseline = startupBaselineTime;
    const staleMs = Date.now() - lastMpvTimeAt;
    const stuckOnFrame =
      baseline != null &&
      Number.isFinite(current) &&
      Math.abs(current - baseline) < 0.2 &&
      age >= 2000;
    const timePosStale = staleMs >= 2500 && age >= 2500;

    if (!stuckOnFrame && !timePosStale) return;

    startupRecoveryCount += 1;
    recoveryMutedUntil = Date.now() + 1200;
    nudgePlaybackAtCurrentTime();
  }

  function onPlayerSessionStart() {
    leaveStopPending = false;
    leaveTeardownGen += 1;
    hookShellMessages();
    ensureShellVideo();
    requestMpvObservations();
    startPolling();
    // Clear pause residue from a prior leave so the first loadfile is not born paused.
    playShellPlayback();
    scheduleSessionNudge();
    applyStoredDurationHint();
    void pollCorePlayerDuration();
    window.__stremioCustomPlayerTransparencyEnsure?.();
  }

  /**
   * Leave player: pause + stop immediately. Next-episode stays on `#/player`
   * so `isPlayerRoute()` skips the stop.
   */
  function teardownPlaybackOnLeave() {
    if (window.__stremioCustomPipMode) return;

    stopPolling();
    document.querySelector(`video[${VIDEO_ATTR}]`)?.remove();

    if (!currentStreamPath) {
      resetPlaybackState();
      window.__stremioCustomPlayerTransparencyEnsure?.();
      return;
    }

    pauseShellPlayback();
    if (leaveStopPending) return;

    leaveStopPending = true;
    const gen = ++leaveTeardownGen;

    const finish = () => {
      leaveStopPending = false;
      if (gen !== leaveTeardownGen) return;
      if (isPlayerRoute()) return;
      if (window.__stremioCustomPipMode) return;

      sendMpvCommand(['stop']);
      sendMpvSetProp('pause', false);
      mpvPause = false;
      resetPlaybackState();
      document.dispatchEvent(new CustomEvent('stremio-custom-playback-stopped'));
      window.__stremioCustomPlayerTransparencyEnsure?.();
    };

    if (LEAVE_STOP_GRACE_MS <= 0) {
      finish();
      return;
    }
    window.setTimeout(finish, LEAVE_STOP_GRACE_MS);
  }

  function onPlayerSessionEnd() {
    sessionNudgeGen += 1;
    teardownPlaybackOnLeave();
  }

  function runPlaybackRecovery() {
    if (!isPlayerRoute() || !currentStreamPath) return;
    if (isAutoPlaySuppressed()) return;
    if (Date.now() < recoveryMutedUntil) return;
    if (mpvPausedForCache) return;
    if (Date.now() - streamStartedAt < 5000) return;

    const duration = shimState.duration || readDurationFromDom();
    if (!duration || !Number.isFinite(duration) || duration <= 0) return;

    const userPaused = mpvPause && !uiShowsPlaying();
    if (userPaused) return;

    const timeStale = lastMpvTimeAt > 0 && Date.now() - lastMpvTimeAt > 2500;
    if (!timeStale) return;

    const resumeAt = shimState.currentTime || readTimeFromDom() || 0;
    if (mpvPause) {
      playShellPlayback();
      recoveryMutedUntil = Date.now() + 1500;
      return;
    }

    playShellPlayback();
    recoveryMutedUntil = Date.now() + 2000;
  }

  function hookShellMessages() {
    if (hookInstalled) return;
    hookInstalled = true;

    const transport = window.qt?.webChannelTransport;
    if (transport && !transport.__stremioCustomPlaybackHooked) {
      transport.__stremioCustomPlaybackHooked = true;
      const original = transport.onmessage;
      transport.onmessage = function (ev) {
        const payload = parseShellPayload(ev?.data);
        if (payload) handleMpvPropChange(payload);
        notifyEpisodeEnded(ev?.data);
        if (typeof original === 'function') original.call(this, ev);
      };
    }

    if (window.chrome?.webview && !window.chrome.webview.__stremioCustomPlaybackHooked) {
      window.chrome.webview.__stremioCustomPlaybackHooked = true;
      window.chrome.webview.addEventListener('message', (ev) => {
        const payload = parseShellPayload(ev?.data);
        if (payload) handleMpvPropChange(payload);
        notifyEpisodeEnded(ev?.data);
      });
    }
  }

  function getVideoContainer() {
    return (
      document.querySelector('[class*="player-container"] [class*="video-container"] [class*="video"]') ||
      document.querySelector('[class*="player-container"] [class*="video-container"]')
    );
  }

  function pauseShellPlayback() {
    if (!window.chrome?.webview?.postMessage) return;
    try {
      shellMsgId += 1;
      window.chrome.webview.postMessage(
        JSON.stringify({
          id: shellMsgId,
          args: ['mpv-set-prop', ['pause', true]],
        })
      );
      mpvPause = true;
    } catch (_) {}
  }

  function playShellPlayback() {
    if (isAutoPlaySuppressed()) return;
    if (!sendMpvSetProp('pause', false)) return;
    mpvPause = false;
  }

  function setupVideoShim(video) {
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get() {
        return shimState.currentTime;
      },
      set(value) {
        const seconds = Number(value);
        if (!Number.isFinite(seconds)) return;
        if (
          lastSeekTarget != null &&
          Math.abs(lastSeekTarget - seconds) < 0.5 &&
          Date.now() - lastSeekAt < 1500
        ) {
          return;
        }

        lastSeekTarget = seconds;
        lastSeekAt = Date.now();
        if (playbackAdvanced) {
          beginUserSeek(seconds);
          updateCurrentTime(seconds, 'user-seek');
        } else {
          updateCurrentTime(seconds, 'resume');
        }
        sendMpvSetProp('time-pos', seconds);
      },
    });

    Object.defineProperty(video, 'duration', {
      configurable: true,
      get() {
        return shimState.duration;
      },
      set(value) {
        const seconds = Number(value);
        if (Number.isFinite(seconds)) {
          shimState.duration = seconds;
        }
      },
    });

    video.pause = () => {
      pauseShellPlayback();
    };
    video.play = () => {
      playShellPlayback();
      return Promise.resolve();
    };

    Object.defineProperty(video, 'buffered', {
      configurable: true,
      get() {
        return createBufferedRanges();
      },
    });
  }

  function ensureShellVideo() {
    const container = getVideoContainer();
    if (!container) return null;

    let video = container.querySelector(`video[${VIDEO_ATTR}]`);
    if (!video) {
      video = document.createElement('video');
      video.setAttribute(VIDEO_ATTR, '1');
      video.setAttribute('playsinline', 'true');
      video.setAttribute('preload', 'metadata');
      video.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;opacity:0;pointer-events:none;z-index:0;';
      setupVideoShim(video);
      container.appendChild(video);
      if (Number.isFinite(shimState.duration) && shimState.duration > 0) {
        dispatchVideoEvent('loadedmetadata');
      }
    }

    shimVideo = video;
    return video;
  }

  function requestMpvObservations() {
    sendMpvObserve('time-pos');
    sendMpvObserve('duration');
    sendMpvObserve('demuxer-cache-time');
    sendMpvObserve('path');
    sendMpvObserve('pause');
    sendMpvObserve('paused-for-cache');
    sendMpvObserve('chapter-list');
    sendMpvObserve('cache-speed');
    sendMpvObserve('file-size');
  }

  /**
   * Speed hint, as on webOS: buffering for 2 s or more while the network brings under 90 % of what the video
   * needs (file size / duration) shows a hint, so slow internet is not taken for a fault of the app.
   */
  function mbit(x) {
    return x < 10 ? x.toFixed(1) : String(Math.round(x));
  }

  function hideSpeedHint() {
    if (speedHintTimer) window.clearTimeout(speedHintTimer);
    speedHintTimer = null;
    const hint = document.getElementById(SPEED_HINT_ID);
    if (hint) {
      window.clearInterval(hint.__dotsTimer);
      hint.remove();
    }
  }

  function syncSpeedHint() {
    const duration = resolveDuration();
    const down = (mpvCacheSpeed * 8) / 1e6;
    const need = mpvFileSize > 0 && duration > 0 ? (mpvFileSize * 8) / duration / 1e6 : 0;
    const root = document.querySelector('[class*="player-container"]');
    if (!isPlayerRoute() || !root || !mpvPausedForCache || !down || !need || down >= need * 0.9) return hideSpeedHint();
    const wait = bufferingSince + SPEED_HINT_DELAY_MS - Date.now();
    if (wait > 0) {
      if (!speedHintTimer) speedHintTimer = window.setTimeout(() => { speedHintTimer = null; syncSpeedHint(); }, wait);
      return;
    }
    let hint = document.getElementById(SPEED_HINT_ID);
    if (!hint) {
      // Free text over the video (shadow for bright frames); the dots after "Buffering" count 1-2-3 so it reads as
      // "still loading". Fixed width, so the text does not shift.
      hint = document.createElement('div');
      hint.id = SPEED_HINT_ID;
      hint.setAttribute('role', 'status');
      hint.style.cssText =
        'position:absolute;left:50%;top:62%;transform:translateX(-50%);z-index:5;pointer-events:none;' +
        'display:flex;align-items:center;gap:8px;white-space:nowrap;color:var(--ms-text,#fff);' +
        'font-size:16px;font-weight:600;text-shadow:0 1px 2px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.6);';
      hint.innerHTML =
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="filter:drop-shadow(0 0 3px rgba(0,0,0,.8))">' +
        '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>' +
        '<span><span></span><span style="display:inline-block;width:.85em"></span><span></span></span>';
      const dots = hint.lastChild.children[1];
      let n = 0;
      const tick = () => { dots.textContent = '...'.slice(0, (n++ % 3) + 1); };
      tick();
      hint.__dotsTimer = window.setInterval(tick, 500);
    }
    if (hint.parentNode !== root) root.appendChild(hint);
    const [before, after = ''] = msT('Buffering{dots} · {down} of {need} Mbit/s', {
      dots: '\u0001',
      down: mbit(down),
      need: mbit(need),
    }).split('\u0001');
    hint.lastChild.children[0].textContent = before;
    hint.lastChild.children[2].textContent = after;
  }

  function maybeBoostPreload() {
    if (!isPlayerRoute() || !playbackAdvanced) return;
    applyPreloadSettings();
  }

  function getPreloadMode() {
    const PRELOAD_KEY = 'stremio-custom-preload-secs';
    try {
      const raw = localStorage.getItem(PRELOAD_KEY);
      if (raw === 'full') return 'full';
      const stored = Number(raw);
      if (Number.isFinite(stored) && stored >= 10) return stored;
    } catch (_) {}
    return 10;
  }

  function knownDurationSec() {
    const duration = shimState.duration || readDurationFromDom();
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
  }

  /**
   * Chosen buffer length → mpv cache target.
   * shortcut: byte cap assumes 80 Mbit/s and stops at 8 GiB; a heavier file fills fewer seconds than the setting.
   * @param {number|'full'} mode
   * @param {number} durationSec
   * @returns {{ secs: number, maxBytes: string } | null}
   */
  function planPreloadBuffer(mode, durationSec) {
    const BITRATE_BPS = 80_000_000;
    const MAX_MIB = 8 * 1024;
    const maxBytes = (secs) => {
      const mib = Math.ceil((secs * BITRATE_BPS) / 8 / (1024 * 1024));
      return `${Math.max(32, Math.min(MAX_MIB, mib))}MiB`;
    };
    if (mode === 'full') {
      if (!Number.isFinite(durationSec) || durationSec <= 0) return null;
      const secs = Math.ceil(durationSec);
      return { secs, maxBytes: maxBytes(secs) };
    }
    const stored = Number(mode);
    const secs = Math.min(600, Number.isFinite(stored) && stored >= 10 ? stored : 10);
    return { secs, maxBytes: maxBytes(secs) };
  }

  function applyPreloadSettings() {
    if (!playbackAdvanced) return 0;
    const plan = planPreloadBuffer(getPreloadMode(), knownDurationSec());
    if (!plan) return 0;
    if (preloadBoostApplied && plan.secs === appliedPreloadSecs) return plan.secs;

    sendMpvSetProp('cache-secs', plan.secs);
    sendMpvSetProp('demuxer-readahead-secs', plan.secs);
    sendMpvSetProp('demuxer-max-bytes', plan.maxBytes);
    sendMpvSetProp('demuxer-seekable-cache', 'yes');
    preloadBoostApplied = true;
    appliedPreloadSecs = plan.secs;
    return plan.secs;
  }

  function pollDomFallback() {
    if (!isPlayerRoute() || shimState.seeking) return;

    ensureShellVideo();

    const mpvFresh = lastMpvTimeAt > 0 && Date.now() - lastMpvTimeAt < 2500;
    // Healthy live playback: skip DOM reads / recovery; keep light sync only.
    if (
      mpvFresh &&
      playbackAdvanced &&
      Number.isFinite(shimState.duration) &&
      shimState.duration > 0 &&
      !mpvPausedForCache
    ) {
      maybeBoostPreload();
      dispatchVideoEvent('progress');
      syncShellVideoState();
      return;
    }

    const domTime = readTimeFromDom();
    if (domTime != null && !mpvFresh) {
      updateCurrentTime(domTime, 'dom');
    }

    const domDuration = readDurationFromDom();
    if (domDuration != null) {
      updateDuration(domDuration);
    }

    if (!Number.isFinite(shimState.duration) || shimState.duration <= 0) {
      void pollCorePlayerDuration();
    }

    if (mpvCacheAheadSec <= 0 && shimState.currentTime > 0) {
      sendMpvObserve('demuxer-cache-time');
    }

    maybeBoostPreload();
    dispatchVideoEvent('progress');
    syncShellVideoState();
    runStartupPlaybackRecovery();
    runPlaybackRecovery();
  }

  function startPolling() {
    if (pollTimer) return;
    pollTimer = window.setInterval(pollDomFallback, 1000);
    bindSeekPointerWatch();
  }

  function bindSeekPointerWatch() {
    if (window.__stremioCustomSeekPointerBound) return;
    window.__stremioCustomSeekPointerBound = true;
    const isSeekTarget = (target) =>
      Boolean(target?.closest?.('[class*="seek-bar-container"]'));
    document.addEventListener(
      'pointerdown',
      (event) => {
        if (!isPlayerRoute() || !isSeekTarget(event.target)) return;
        beginUserSeek(shimState.currentTime);
      },
      true
    );
    document.addEventListener(
      'pointerup',
      (event) => {
        if (!isPlayerRoute()) return;
        if (!shimState.seeking && !document.documentElement.classList.contains(SEEKING_CLASS)) {
          return;
        }
        window.setTimeout(() => {
          if (shimState.seeking) return;
          setSeekingClass(false);
        }, 80);
      },
      true
    );
  }

  function stopPolling() {
    if (!pollTimer) return;
    window.clearInterval(pollTimer);
    pollTimer = null;
  }

  function resetPlaybackState() {
    shimState.currentTime = 0;
    shimState.duration = NaN;
    shimState.seeking = false;
    shimState.metadataLoaded = false;
    lastMpvTimeAt = 0;
    lastSeekTarget = null;
    lastSeekAt = 0;
    mpvCacheAheadSec = 0;
    mpvCacheAheadReported = false;
    mpvPause = false;
    mpvPausedForCache = false;
    mpvCacheSpeed = 0;
    mpvFileSize = 0;
    mpvTracks = [];
    mpvVideoParams = null;
    hideSpeedHint();
    currentStreamPath = '';
    window.__stremioStreamPath = '';
    preloadBoostApplied = false;
    appliedPreloadSecs = 0;
    recoveryMutedUntil = 0;
    streamStartedAt = 0;
    shimVideo = null;
    resetStartupPlaybackTracking();
  }

  function ensurePlaybackApi() {
    if (!isPlayerRoute()) {
      teardownPlaybackOnLeave();
      return;
    }

    // Dead / ghost `#/player` without a stream path: keep leave-stop running,
    // stay opaque, and do not resume playback. Hooks stay ready for a later loadfile.
    if (!currentStreamPath) {
      hookShellMessages();
      window.__stremioCustomPlayerTransparencyEnsure?.();
      return;
    }

    const wasLeaving = leaveStopPending;
    leaveStopPending = false;
    leaveTeardownGen += 1;
    hookShellMessages();
    ensureShellVideo();
    requestMpvObservations();
    startPolling();
    syncShellVideoState();
    // Only clear pause residue when we cancelled an in-flight leave-stop.
    if (wasLeaving) playShellPlayback();
    window.__stremioCustomPlayerTransparencyEnsure?.();
  }

  window.StremioCustomPlayback = {
    getVideo: () => ensureShellVideo(),
    getCurrentTime: () => resolveCurrentTime(),
    getDuration: () => resolveDuration(),
    getBufferedEnd: () => getBufferedEndSec(),
    getBufferedRatio: () => getBufferedRatio(),
    getBufferStartRatio: () => getBufferStartRatio(),
    getCacheAheadSec: () => mpvCacheAheadSec,
    applyPreloadSettings,
    planPreloadBuffer,
    isVideoGateOpen,
    openVideoGate,
    closeVideoGate,
    getMpvSnapshot,
    getMediaInfo: () => ({
      tracks: mpvTracks,
      video: mpvVideoParams,
      size: mpvFileSize,
      paused: mpvPause,
      started: playbackAdvanced,
    }),
    refreshMpvViewport,
    suppressAutoPlay,
    releaseAutoPlay,
    isAutoPlaySuppressed,
    onPlayerSessionStart,
    onPlayerSessionEnd,
    stopPlayback: teardownPlaybackOnLeave,
    nudgePlayback: () => playShellPlayback(),
    isPresentationReady: isVideoGateOpen,
    seekTo: (seconds) => {
      const video = ensureShellVideo();
      if (video) video.currentTime = Number(seconds);
    },
    seekRelative: (deltaSec) => {
      const delta = Number(deltaSec);
      if (!Number.isFinite(delta) || delta === 0) return;
      let current = resolveCurrentTime();
      if (
        lastSeekTarget != null &&
        Date.now() - lastSeekAt < 2000 &&
        Number.isFinite(lastSeekTarget)
      ) {
        current = lastSeekTarget;
      }
      let target = current + delta;
      const duration = resolveDuration();
      if (Number.isFinite(duration) && duration > 0) {
        target = Math.min(duration, Math.max(0, target));
      } else {
        target = Math.max(0, target);
      }
      const applied = target - current;
      if (!Number.isFinite(applied) || applied === 0) return;
      if (playbackAdvanced) {
        beginUserSeek(target);
        updateCurrentTime(target, 'user-seek');
      } else {
        updateCurrentTime(target, 'resume');
      }
      sendMpvCommand(['seek', String(applied), 'exact']);
    },
    isShellPlayback: () => Boolean(window.chrome?.webview?.postMessage),
  };

  window.__stremioCustomPlaybackEnsure = ensurePlaybackApi;

  window.addEventListener('storage', (event) => {
    if (event.key === 'stremio-custom-preload-secs') {
      preloadBoostApplied = false;
      applyPreloadSettings();
    }
  });
  document.addEventListener('stremio-custom-preload-changed', () => {
    preloadBoostApplied = false;
    applyPreloadSettings();
  });

  document.addEventListener('stremio-custom-route-change', ensurePlaybackApi);
  document.addEventListener('stremio-custom-playback-route', ensurePlaybackApi);
  document.addEventListener('stremio-custom-bootstrap-ready', ensurePlaybackApi);
  document.addEventListener('stremio-custom-stream-started', () => {
    applyStoredDurationHint();
    void pollCorePlayerDuration();
  });
  document.addEventListener('stremio-custom-duration-hint', (event) => {
    const duration = Number(event?.detail?.duration);
    if (Number.isFinite(duration) && duration > 0) updateDuration(duration);
    const progress = Number(event?.detail?.progress);
    if (Number.isFinite(progress) && progress > 0) {
      window.__stremioPlaybackProgressHint = progress;
    }
  });

  if (document.readyState !== 'loading') {
    ensurePlaybackApi();
  } else {
    window.addEventListener('DOMContentLoaded', ensurePlaybackApi);
  }
})();
