// Starts stremio-core (worker source and wasm come as strings in core.js, written by build.js) and
// speaks its bridge protocol, like stremio-web's CoreTransport.
(function () {
  'use strict';
  var data = window.__mystremioCore;
  var version = data.version || "0.0.0";
  window.__mystremioCore = null; // 6 MB of base64, needed once

  // Runs inside the worker, before its own code. A packaged app cannot fetch its own files, so the wasm
  // binary is handed out from memory; and the worker derives URLs from its own address, which as a blob:
  // address is not a valid base, so it gets the page's address.
  function prepare(scope, wasmBase64, pageUrl) {
    Object.defineProperty(scope, 'document', { get: function () { return { baseURI: pageUrl }; }, set: function () {} });
    var nativeFetch = scope.fetch, off = [];
    // Addons switched off on this TV: the page sends their addresses, and the core gets an empty answer
    // instead of a request to them.
    scope.addEventListener('message', function (e) { if (e.data && e.data.disabledAddons) off = e.data.disabledAddons; });
    // MyStremio's build of the core asks on this channel which addons may answer meta requests and holds
    // Cinemeta's back for five seconds without an answer. A page opened from a file cannot be heard on such a
    // channel by its worker, so the answer is given in here. (The "metadata addon" choice of the desktop is not built.)
    try {
      var gate = new scope.BroadcastChannel('mystremio-metadata-meta-gate');
      gate.onmessage = function (e) { if (e.data && e.data.type === 'request-sync') gate.postMessage({ type: 'sync', explicit: false, transports: [], allowCinemeta: true }); };
    } catch (e) {}
    scope.fetch = function (input) {
      var url = typeof input === 'string' ? input : input && input.url ? input.url : String(input);
      if (off.some(function (base) { return url.indexOf(base + '/') === 0; }) && !/\/manifest\.json/.test(url)) {
        var empty = /\/stream\//.test(url) ? '{"streams":[]}' : /\/catalog\//.test(url) ? '{"metas":[]}' : /\/subtitles\//.test(url) ? '{"subtitles":[]}' : '{"meta":null}';
        return Promise.resolve(new Response(empty, { headers: { 'Content-Type': 'application/json' } }));
      }
      if (!/stremio_core_web_bg\.wasm/.test(url)) return nativeFetch.apply(scope, arguments);
      var binary = atob(wasmBase64);
      wasmBase64 = null; // Free the ~6 MB base64 string once decoded.
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return Promise.resolve(new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } }));
    };
  }

  var blobUrl = URL.createObjectURL(new Blob(
    ['(', prepare.toString(), ')(self,"', data.wasm, '",', JSON.stringify(location.href.split('#')[0]), ');\n', data.worker],
    { type: 'application/javascript' }
  ));
  var worker = new Worker(blobUrl);
  setTimeout(function () { try { URL.revokeObjectURL(blobUrl); } catch (e) {} }, 5000);
  data = null;

  var disabledCache = null, disabledRaw = null;
  function disabledAddons() {
    try {
      var raw = localStorage.getItem('mystremio.disabledAddons');
      if (raw === disabledRaw && disabledCache) return disabledCache;
      disabledRaw = raw;
      disabledCache = JSON.parse(raw) || [];
      return disabledCache;
    } catch (e) { return []; }
  }
  function syncDisabled() {
    worker.postMessage({ disabledAddons: disabledAddons().map(function (u) { return u.replace(/\/manifest\.json$/, '').replace(/\/+$/, ''); }) });
  }
  syncDisabled();

  var pending = {}, nextId = 0, stateListeners = [], eventListeners = [];

  // The core reads and writes localStorage and reports its events through this.
  var scope = {
    localStorage: window.localStorage,
    location: window.location,
    onCoreEvent: function (ev) {
      if (!ev) return;
      var list = ev.name === 'NewState' ? stateListeners : ev.name === 'CoreEvent' ? eventListeners : [];
      list.slice().forEach(function (fn) {
        try { fn(ev.args); } catch (e) { console.error('[MyStremio] core listener failed', e); }
      });
    },
  };

  worker.addEventListener('message', function (message) {
    var request = message.data && message.data.request, response = message.data && message.data.response;
    if (response && pending[response.id]) {
      var p = pending[response.id];
      delete pending[response.id];
      if ('error' in response.result) p.reject(response.result.error); else p.resolve(response.result.data);
    }
    if (!request) return;
    new Promise(function (resolve) {
      var value = request.path.reduce(function (o, key) { return o[key]; }, scope);
      if (typeof value !== 'function') return resolve(value);
      resolve(value.apply(request.path.slice(0, -1).reduce(function (o, key) { return o[key]; }, scope), request.args));
    }).then(
      function (result) { worker.postMessage({ response: { id: request.id, result: { data: result } } }); },
      function (error) { worker.postMessage({ response: { id: request.id, result: { error: String(error) } } }); }
    );
  });
  worker.addEventListener('error', function (e) { console.error('[MyStremio] core worker error: ' + e.message); });

  function call(name, args) {
    return new Promise(function (resolve, reject) {
      var id = 'm' + (++nextId);
      pending[id] = { resolve: resolve, reject: reject };
      worker.postMessage({ request: { id: id, path: [name], args: args } });
    });
  }

  window.Core = {
    version: version,
    // No notification templates: the server must not send this TV a notice it has no screen for.
    init: function () { return call('init', [{ appVersion: version, shellVersion: null, platform: 'web', os: 'webos', notificationTemplates: [] }]); },
    getState: function (model) { return call('getState', [model]); },
    /** model is the state the action is for ('board', 'meta_details', 'player', ...); omit for 'Ctx' actions. */
    dispatch: function (action, model) {
      return call('dispatch', [action, model, location.hash]).catch(function (e) { console.error('[MyStremio] dispatch failed', action, e); });
    },
    decodeStream: function (text) { return call('decodeStream', [text]); },
    /** Addons switched off on this TV only: they stay installed but the core gets empty answers from them. */
    disabledAddons: disabledAddons,
    setAddonDisabled: function (transportUrl, off) {
      var urls = disabledAddons().filter(function (u) { return u !== transportUrl; });
      if (off) urls.push(transportUrl);
      localStorage.setItem('mystremio.disabledAddons', JSON.stringify(urls));
      syncDisabled();
    },
    /** fn(models: string[]) whenever the listed states changed. */
    onState: function (fn) { stateListeners.push(fn); },
    /** fn({ event, args }) for core events such as UserAuthenticated, AddonInstalled or Error. */
    onEvent: function (fn) { eventListeners.push(fn); },
  };
})();
