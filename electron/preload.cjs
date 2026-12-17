const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // ── Core ─────────────────────────────────────────────────────────────────
  getBackendURL:   () => ipcRenderer.invoke('get-backend-url'),
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
  saveFile: (filename, content) => ipcRenderer.invoke('save-file', { filename, content }),

  // ── Privacy & data management ─────────────────────────────────────────────
  getPrivacyConsent: () => ipcRenderer.invoke('privacy:get-consent'),
  setPrivacyConsent: (accepted) => ipcRenderer.invoke('privacy:set-consent', accepted),
  clearAllData: () => ipcRenderer.invoke('data:clear-all'),
  setTheme: (pref) => ipcRenderer.invoke('theme:set', pref),

  // Read a file from the templates directory (works in packaged builds where
  // fetch('/templates/...') would resolve against the FS root)
  readTemplateFile: (filename) => ipcRenderer.invoke('read-template-file', filename),
  // True if the template file is bundled or downloadable (never downloads)
  templateAvailable: (filename) => ipcRenderer.invoke('template-available', filename),
  // Human-readable download phases ({ prefix, phase, message }); returns an unsubscribe function
  onTemplateStatus: (cb) => {
    const handler = (_e, ev) => cb(ev);
    ipcRenderer.on('template-status', handler);
    return () => ipcRenderer.removeListener('template-status', handler);
  },
  // Download progress ({ prefix, done, total } in bytes); returns an unsubscribe function
  onTemplateProgress: (cb) => {
    const handler = (_e, p) => cb(p);
    ipcRenderer.on('template-progress', handler);
    return () => ipcRenderer.removeListener('template-progress', handler);
  },

  // ── Component setup ───────────────────────────────────────────────────────

  /** @returns Promise<{ components: Array, selected: string[], freeGb: number }> */
  getSetupComponents: () => ipcRenderer.invoke('setup:components'),

  /**
   * Install the required components plus `ids`, verifying each one. `force`
   * reinstalls components even if they look healthy.
   * @returns Promise<{ ok: bool, results?: object, error?: string }>
   */
  installComponents: (options) => ipcRenderer.invoke('setup:install', options),

  /** @returns Promise<{ success: bool, error?: string }> */
  uninstallComponent: (id) => ipcRenderer.invoke('setup:uninstall', id),

  /**
   * Callback receives { type: 'component', id, state, error? } | { type: 'log', line } | { type: 'stage', label }.
   * @returns {Function} unsubscribe
   */
  onSetupProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('setup:progress', handler);
    return () => ipcRenderer.removeListener('setup:progress', handler);
  },

  /**
   * Stop an engine's service and delete its Python environment.
   * @param {'calliope'|'calliope07'|'adoptnet0'|'pypsa'|'osemosys'} engineId
   * @returns Promise<{ success: bool, error?: string }>
   */
  uninstallEngine: (engineId) => (
    ['calliope', 'calliope07', 'adoptnet0', 'pypsa', 'osemosys'].includes(engineId)
      ? ipcRenderer.invoke(`${engineId}:uninstall`)
      : Promise.resolve({ success: false, error: `Unknown engine: ${engineId}` })
  ),

  // ── Docker service management ─────────────────────────────────────────────

  /**
   * Get the running status of all TEMPO services (native or Docker).
   * @returns Promise<{ dockerAvailable: bool, services: Array }>
   */
  getDockerStatus: () => ipcRenderer.invoke('docker:status'),

  /**
   * Start one service: natively if its venv is installed, otherwise via Docker.
   * @param {string} serviceName  e.g. 'calliope-runner', 'calliope-geoserver'
   * @returns Promise<{ success: bool, error?: string }>
   */
  startDockerService: (serviceName) => ipcRenderer.invoke('docker:start', serviceName),

  /**
   * Start every service, or only the natively installed ones with { nativeOnly: true }.
   * @returns Promise<Record<string, { success: bool, error?: string }>>
   */
  startAllDockerServices: (options) => ipcRenderer.invoke('docker:start-all', options),

  /**
   * Subscribe to service start-up progress events.
   * Callback receives: { type: 'log'|'stage'|'done', line?: string, label?: string, failures?: string[] }
   * @returns {Function} unsubscribe
   */
  onDockerStartProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('docker:start-progress', handler);
    return () => ipcRenderer.removeListener('docker:start-progress', handler);
  },

  // ── Service URL resolution ────────────────────────────────────────────────

  /**
   * Get all TEMPO service URLs and whether each port is open.
   * @returns Promise<Record<string, { url: string, running: bool }>>
   */
  getServiceURLs: () => ipcRenderer.invoke('services:urls'),

  /**
   * Get the Calliope service URL (used by calliopeClient.js).
   * @returns Promise<{ url: string, running: bool }>
   */
  getCalliopeServiceURL: () => ipcRenderer.invoke('calliope:service-url'),

  // ── Calliope Python service (direct venv mode) ────────────────────────────

  /**
   * Check whether the Python venv exists and the service is running.
   * @returns Promise<{ envExists: bool, venvPath: string|null, serviceRunning: bool }>
   */
  checkCalliopeEnv: () => ipcRenderer.invoke('calliope:check'),

  /**
   * Full zero-touch install: create venv, pip install, verify, start service.
   * Streams progress via onCalliopeInstallProgress.
   * @param {string[]} [modules=['calliope']]  Module IDs to install
   * @param {boolean}  [downloadSolvers=false] Download CBC binary for Windows
   * @returns Promise<{ success: bool, error?: string }>
   */
  installCalliopeEnv: (modules = ['calliope'], downloadSolvers = false) =>
    ipcRenderer.invoke('calliope:install', modules, downloadSolvers),

  /**
   * Subscribe to Calliope install progress events.
   * @returns {Function} unsubscribe
   */
  onCalliopeInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('calliope:install-progress', handler);
    return () => ipcRenderer.removeListener('calliope:install-progress', handler);
  },

  /**
   * Restart the running Calliope uvicorn service.
   * @returns Promise<{ running: bool }>
   */
  restartCalliopeService: () => ipcRenderer.invoke('calliope:restart-service'),

  // ── Calliope 0.7 engine service (experimental, direct venv mode) ──────────

  /** Get the Calliope 0.7 service URL (used by calliopeClient.js for 0.7 models). */
  getCalliope07ServiceURL: () => ipcRenderer.invoke('calliope07:service-url'),

  /** Check whether the Calliope 0.7 venv exists and the service is running. */
  checkCalliope07Env: () => ipcRenderer.invoke('calliope07:check'),

  /**
   * Install the Calliope 0.7 venv (Python 3.10+, isolated from the 0.6.8 venv)
   * and start the service. Streams progress via onCalliope07InstallProgress.
   */
  installCalliope07Env: () => ipcRenderer.invoke('calliope07:install'),

  /** Subscribe to Calliope 0.7 install progress events. */
  onCalliope07InstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('calliope07:install-progress', handler);
    return () => ipcRenderer.removeListener('calliope07:install-progress', handler);
  },

  /** Restart the running Calliope 0.7 uvicorn service. */
  restartCalliope07Service: () => ipcRenderer.invoke('calliope07:restart-service'),

  // ── AdOpT-NET0 Python service (direct venv mode) ──────────────────────────

  /** Get the AdOpT-NET0 service URL (used by adoptnet0Client.js). */
  getAdoptnet0ServiceURL: () => ipcRenderer.invoke('adoptnet0:service-url'),

  /** Check whether the AdOpT-NET0 venv exists and the service is running. */
  checkAdoptnet0Env: () => ipcRenderer.invoke('adoptnet0:check'),

  /**
   * Install the AdOpT-NET0 venv (Python 3.12+) and start the service.
   * Streams progress via onAdoptnet0InstallProgress.
   */
  installAdoptnet0Env: () => ipcRenderer.invoke('adoptnet0:install'),

  /** Subscribe to AdOpT-NET0 install progress events. */
  onAdoptnet0InstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('adoptnet0:install-progress', handler);
    return () => ipcRenderer.removeListener('adoptnet0:install-progress', handler);
  },

  /** Restart the running AdOpT-NET0 uvicorn service. */
  restartAdoptnet0Service: () => ipcRenderer.invoke('adoptnet0:restart-service'),

  // ── PyPSA Python service (direct venv mode) ────────────────────────────────

  /** Get the PyPSA service URL. */
  getPypsaServiceURL: () => ipcRenderer.invoke('pypsa:service-url'),

  /** Check whether the PyPSA venv exists and the service is running. */
  checkPypsaEnv: () => ipcRenderer.invoke('pypsa:check'),

  /**
   * Install the PyPSA venv (Python 3.10+) and start the service.
   * Streams progress via onPypsaInstallProgress.
   */
  installPypsaEnv: () => ipcRenderer.invoke('pypsa:install'),

  /** Subscribe to PyPSA install progress events. */
  onPypsaInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('pypsa:install-progress', handler);
    return () => ipcRenderer.removeListener('pypsa:install-progress', handler);
  },

  /** Restart the running PyPSA uvicorn service. */
  restartPypsaService: () => ipcRenderer.invoke('pypsa:restart-service'),

  // ── OSeMOSYS Python service (direct venv mode) ─────────────────────────────

  /** Get the OSeMOSYS service URL. */
  getOsemosysServiceURL: () => ipcRenderer.invoke('osemosys:service-url'),

  /** Check whether the OSeMOSYS venv exists, glpsol is available, and the service is running. */
  checkOsemosysEnv: () => ipcRenderer.invoke('osemosys:check'),

  /**
   * Install the OSeMOSYS venv (Python 3.10+, otoole toolchain) and start the service.
   * Streams progress via onOsemosysInstallProgress.
   */
  installOsemosysEnv: () => ipcRenderer.invoke('osemosys:install'),

  /** Subscribe to OSeMOSYS install progress events. */
  onOsemosysInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('osemosys:install-progress', handler);
    return () => ipcRenderer.removeListener('osemosys:install-progress', handler);
  },

  /** Restart the running OSeMOSYS uvicorn service. */
  restartOsemosysService: () => ipcRenderer.invoke('osemosys:restart-service'),

  // ── opentech-db URL ───────────────────────────────────────────────────────

  /**
   * Get the opentech-db API base URL.
   * Returns the Go backend proxy path so requests go through /tech/* → https://otdb.th-deg.de.
   * Override the upstream with TEMPO_TECH_UPSTREAM_URL env var (see techproxy.go).
   * @returns Promise<string>
   */
  getTechApiURL: () => ipcRenderer.invoke('tech:api-url'),

  // ── Setup version tracking ────────────────────────────────────────────────

  /**
   * Returns the stored setup version and the current app version.
   * If setupVersion !== currentVersion (or setupVersion is null), setup must run.
   * @returns Promise<{ setupVersion: string|null, currentVersion: string }>
   */
  getSetupVersion: () => ipcRenderer.invoke('setup:get-version'),

  /**
   * Record that setup completed successfully for the running app version.
   * Call this once the user finishes the setup wizard.
   * @returns Promise<{ success: bool }>
   */
  markSetupComplete: () => ipcRenderer.invoke('setup:mark-complete'),

  // ── AI assistant (Results analysis) ───────────────────────────────────────
  // Keys are held encrypted in the main process; the renderer only ever sends
  // prompts and receives streamed text. See electron/ai/*.
  ai: {
    /** Store an API key for a provider (encrypted at rest). key='' clears it. */
    setKey: (provider, key) => ipcRenderer.invoke('ai:set-key', provider, key),
    /** Remove the stored key for a provider. */
    clearKey: (provider) => ipcRenderer.invoke('ai:clear-key', provider),
    /** @returns Promise<{ hasKey: boolean }> */
    keyStatus: (provider) => ipcRenderer.invoke('ai:key-status', provider),
    /** Quick round-trip to validate a stored key. @returns {ok, sample?|error?} */
    testKey: (opts) => ipcRenderer.invoke('ai:test-key', opts),
    /**
     * Start a streaming completion. Deltas arrive via onStream keyed by reqId.
     * @param {{reqId, provider, model, baseUrl?, system?, messages, maxTokens?}} payload
     */
    send: (payload) => ipcRenderer.invoke('ai:send', payload),
    /** Abort an in-flight request by reqId. */
    cancel: (reqId) => ipcRenderer.invoke('ai:cancel', reqId),
    /**
     * Subscribe to AI stream events.
     * Callback receives { reqId, type: 'delta'|'done'|'error'|'aborted', text?, error? }
     * @returns {Function} unsubscribe
     */
    onStream: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('ai:stream', handler);
      return () => ipcRenderer.removeListener('ai:stream', handler);
    },
  },

  // ── Open Energy Platform (scenario bundles) ───────────────────────────────
  // The OEP token stays in the main process; see electron/oep/client.cjs.
  oep: {
    /** Store the OEP API token (encrypted at rest). token='' clears it. */
    setToken: (token) => ipcRenderer.invoke('oep:set-token', token),
    /** @returns Promise<{ hasToken: boolean }> */
    tokenStatus: () => ipcRenderer.invoke('oep:token-status'),
    /** Create or replace a bundle. @param {{payload, oep}} req */
    publish: (req) => ipcRenderer.invoke('oep:publish', req),
    /** Read a bundle. @param {{uid?, acronym?}} req */
    pull: (req) => ipcRenderer.invoke('oep:pull', req),
  },

  // ── Custom title bar (frameless window) ───────────────────────────────────
  window: {
    action: (name) => ipcRenderer.send('window:action', name),
    state: () => ipcRenderer.invoke('window:state'),
    onStateChange: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('window:state-changed', handler);
      return () => ipcRenderer.removeListener('window:state-changed', handler);
    },
    onCommand: (callback) => {
      const handler = (_event, cmd) => callback(cmd);
      ipcRenderer.on('menu:command', handler);
      return () => ipcRenderer.removeListener('menu:command', handler);
    },
  },

  // ── App updates (GitHub Releases) ─────────────────────────────────────────
  updates: {
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    cancel: () => ipcRenderer.invoke('update:cancel'),
    install: () => ipcRenderer.invoke('update:install'),
    openPage: () => ipcRenderer.invoke('update:open-page'),
    onProgress: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on('update:progress', handler);
      return () => ipcRenderer.removeListener('update:progress', handler);
    },
    onCheckRequest: (callback) => {
      const handler = () => callback();
      ipcRenderer.on('update:check-request', handler);
      return () => ipcRenderer.removeListener('update:check-request', handler);
    },
  },

  // ── MEME remote server ────────────────────────────────────────────────────

  /**
   * Probe a MEME server's /capabilities endpoint from the main process
   * (avoids CORS when called from the renderer).
   * @param {string} url  Base URL of the MEME server (e.g. "http://localhost:8081")
   * @returns Promise<object|null>  Parsed /capabilities JSON, or null if unreachable.
   */
  memeCheck: (url) => ipcRenderer.invoke('meme:check', url),

  /**
   * General-purpose MEME HTTP proxy. Bypasses CORS — all MEME run traffic
   * goes through the main process, not the renderer.
   * @param {{ url: string, method?: string, body?: string, timeoutMs?: number }} opts
   * @returns Promise<{ ok: boolean, status: number, data: object|null, networkError?: string }>
   */
  memeFetch: (opts) => ipcRenderer.invoke('meme:fetch', opts),

  // ── Demandlib (BDEW load shapes for OSM Study-Area demand) ─────────────────

  /**
   * Whether the demand venv (service + demandlib) is installed.
   * @returns Promise<{ envExists: bool, venvPath: string|null, serviceRunning: bool, serviceLayerOk: bool, platform: string }>
   */
  checkDemandlib: () => ipcRenderer.invoke('demand:check'),

  /**
   * List the BDEW SLP codes the installed demandlib ships (feeds the wizard).
   * @param {number} [year]
   * @returns Promise<{ ok: bool, data?: { profiles: string[] }, error?: string }>
   */
  listDemandProfiles: (year) => ipcRenderer.invoke('demand:list-profiles', year),

  /**
   * Generate a normalised demand shape (mean ≈ 1 over a full year) via demandlib.
   * @param {{ start:string, end:string, resolution:string, sectors:Record<string,number>, country?:string }} payload
   * @returns Promise<{ ok: bool, data?: { datetimes:string[], values:number[], slp_columns:string[] }, error?: string }>
   */
  generateDemandProfile: (payload) => ipcRenderer.invoke('demand:profile', payload),

  /**
   * Install the demand venv on demand. Streams via onDemandInstallProgress.
   * @returns Promise<{ success: bool, error?: string }>
   */
  installDemandlib: () => ipcRenderer.invoke('demand:install'),

  /**
   * Subscribe to demandlib install progress events.
   * @returns {Function} unsubscribe
   */
  onDemandInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('demand:install-progress', handler);
    return () => ipcRenderer.removeListener('demand:install-progress', handler);
  },

  /**
   * Restart the local demand estimation service.
   * @returns Promise<{ running: bool }>
   */
  restartDemandService: () => ipcRenderer.invoke('demand:restart-service'),

  // ── Renewables profiles (PV from Open-Meteo + pvlib) ───────────────────────

  /**
   * Engine-service check for the renewables venv.
   * @returns Promise<{ envExists: bool, venvPath: string|null, serviceRunning: bool, serviceLayerOk: bool, platform: string }>
   */
  checkRenewables: () => ipcRenderer.invoke('renewables:check'),

  /**
   * Install the renewables venv. Streams via onRenewablesInstallProgress.
   * @returns Promise<{ success: bool, error?: string }>
   */
  installRenewables: () => ipcRenderer.invoke('renewables:install'),

  /**
   * Subscribe to renewables install progress events.
   * @returns {Function} unsubscribe
   */
  onRenewablesInstallProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('renewables:install-progress', handler);
    return () => ipcRenderer.removeListener('renewables:install-progress', handler);
  },

  /**
   * (Re)start the local renewables service.
   * @returns Promise<{ running: bool }>
   */
  restartRenewablesService: () => ipcRenderer.invoke('renewables:restart-service'),
});


