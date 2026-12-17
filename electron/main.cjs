const { app, BrowserWindow, ipcMain, shell, dialog, session, nativeTheme } = require('electron');
const path = require('path');
const { spawn, execFile, execFileSync } = require('child_process');
const fs = require('fs');
const net = require('net');
const { createTemplateStore } = require('./templateStore.cjs');
const { createEngineService,findSystemPython310Plus, findSystemPython312Plus } = require('./engineService.cjs');
const { removeVenvDir } = require('./removeVenv.cjs');
const { COMPONENTS, resolveSelection, buildPlan, diskNeededGb, runPlan } = require('./setupComponents.cjs');
const { isPortFree, findFreePort, identifyService, choosePort, parseContainerStatus, CONTAINER_STATUS_FORMAT } = require('./servicePorts.cjs');

// ─── Top-level process handles ───────────────────────────────────────────────
// The optional engine services (Calliope 0.7, AdOpT-NET0, PyPSA, OSeMOSYS)
// are managed by engineService.cjs — see the `engines` registry below.
let mainWindow         = null;
let backendProcess     = null;   // Go REST backend (port 8082)
let calliopeService    = null;   // Python uvicorn service (port 5000, optional)

let BACKEND_PORT    = 8082;   // may be reassigned at startup if port is taken
let CALLIOPE_PORT   = 5000;   // may be reassigned at startup if port is taken
let ADOPTNET0_PORT  = 5001;   // may be reassigned at startup if port is taken
let CALLIOPE07_PORT = 5002;   // may be reassigned at startup if port is taken
let PYPSA_PORT      = 5003;   // may be reassigned at startup if port is taken
let OSEMOSYS_PORT   = 5004;   // may be reassigned at startup if port is taken
let DEMAND_PORT     = 5006;   // may be reassigned at startup if port is taken
let RENEWABLES_PORT = 5005;   // may be reassigned at startup if port is taken
let GEOSERVER_PORT  = 8081;   // may be reassigned at startup if port is taken
let POSTGIS_PORT    = 5432;   // may be reassigned at startup if port is taken
const IS_WIN        = process.platform === 'win32';
const IS_LINUX      = process.platform === 'linux';

// Ports already spoken for, so a service moved off a taken port never lands on
// another service's default.
const claimedPorts = new Set([BACKEND_PORT, CALLIOPE_PORT, ADOPTNET0_PORT, CALLIOPE07_PORT, PYPSA_PORT, OSEMOSYS_PORT, DEMAND_PORT, RENEWABLES_PORT, GEOSERVER_PORT, POSTGIS_PORT]);

async function claimPort(preferred, engine) {
  try {
    const port = await choosePort(preferred, engine, { exclude: claimedPorts });
    claimedPorts.add(port);
    return port;
  } catch {
    return preferred;
  }
}

// A Docker-only service must keep the port its existing container publishes;
// otherwise it takes the preferred port, or the next free one if that is taken.
async function claimDockerPort(name, preferred) {
  const st = await getContainerStatus(name);
  if (st.running && st.publishedPort) return st.publishedPort;
  const wanted = (!st.composeManaged && st.publishedPort) || preferred;
  try {
    if (await isPortFree(wanted)) return wanted;
    const port = await findFreePort(wanted, claimedPorts);
    claimedPorts.add(port);
    return port;
  } catch {
    return wanted;
  }
}

// ─── Service registry ───────────────────────────────────────────────────────
// Engine services run natively from their venv (`start`), with their Docker
// image as the fallback when the venv isn't installed. `engine` is what the
// service's GET /health reports. Entries without `start` are Docker-only.
function getServices() {
  const repoRoot = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked')
    : path.join(__dirname, '..');

  const geoComposeDir = app.isPackaged
    ? path.join(process.resourcesPath, 'geoserver')
    : repoRoot;

  const geoComposeFile = 'docker-compose.geoserver.yml';

  return [
    {
      name: 'tempo-backend',
      label: 'TEMPO Backend',
      port: BACKEND_PORT,
      required: true,
      start: startBackend,
      isInstalled: () => true,
    },
    {
      name: 'calliope-runner',
      label: 'Calliope Energy Optimizer',
      port: CALLIOPE_PORT,
      portEnv: 'TEMPO_CALLIOPE_PORT',
      setPort: (p) => { CALLIOPE_PORT = p; },
      engine: 'calliope-0.6.8',
      start: startCalliopeService,
      isInstalled: () => resolveVenv().exists,
      composeDir: repoRoot,
      required: true,
    },
    {
      name: 'calliope07-runner',
      label: 'Calliope 0.7 Optimizer',
      port: CALLIOPE07_PORT,
      portEnv: 'TEMPO_CALLIOPE07_PORT',
      setPort: (p) => { CALLIOPE07_PORT = p; },
      engine: 'calliope-0.7',
      start: engines.calliope07.start,
      isInstalled: engines.calliope07.isInstalled,
      composeDir: repoRoot,
      required: false,
    },
    {
      name: 'adoptnet0-runner',
      label: 'AdOpT-NET0 Energy Optimizer',
      port: ADOPTNET0_PORT,
      portEnv: 'TEMPO_ADOPTNET0_PORT',
      setPort: (p) => { ADOPTNET0_PORT = p; },
      engine: 'adoptnet0',
      start: engines.adoptnet0.start,
      isInstalled: engines.adoptnet0.isInstalled,
      composeDir: repoRoot,
      composeFile: 'docker-compose.adoptnet0.yml',
      required: false,
    },
    {
      name: 'pypsa-runner',
      label: 'PyPSA Optimizer',
      port: PYPSA_PORT,
      portEnv: 'TEMPO_PYPSA_PORT',
      setPort: (p) => { PYPSA_PORT = p; },
      engine: 'pypsa',
      start: engines.pypsa.start,
      isInstalled: engines.pypsa.isInstalled,
      composeDir: repoRoot,
      required: false,
    },
    {
      name: 'osemosys-runner',
      label: 'OSeMOSYS Optimizer',
      port: OSEMOSYS_PORT,
      portEnv: 'TEMPO_OSEMOSYS_PORT',
      setPort: (p) => { OSEMOSYS_PORT = p; },
      engine: 'osemosys',
      start: engines.osemosys.start,
      isInstalled: engines.osemosys.isInstalled,
      composeDir: repoRoot,
      required: false,
    },
    {
      // Named `-runner` so engineSteps()/serviceFor() find it. No composeDir:
      // there is no Docker image, so startViaDocker() refuses instead of building.
      name: 'demand-runner',
      label: 'Demand Estimation',
      port: DEMAND_PORT,
      portEnv: 'TEMPO_DEMAND_PORT',
      setPort: (p) => { DEMAND_PORT = p; },
      engine: 'demand',
      start: engines.demand.start,
      isInstalled: engines.demand.isInstalled,
      required: false,
    },
    {
      name: 'renewables-runner',
      label: 'Renewables Profiles',
      port: RENEWABLES_PORT,
      portEnv: 'TEMPO_RENEWABLES_PORT',
      setPort: (p) => { RENEWABLES_PORT = p; },
      engine: 'renewables',
      start: engines.renewables.start,
      isInstalled: engines.renewables.isInstalled,
      required: false,
    },
    {
      name: 'calliope-postgis',
      label: 'PostGIS Database',
      port: POSTGIS_PORT,
      portEnv: 'TEMPO_POSTGIS_PORT',
      composeDir: geoComposeDir,
      composeFile: geoComposeFile,
      required: false,
    },
    {
      name: 'calliope-geoserver',
      label: 'GeoServer (OSM Layers)',
      port: GEOSERVER_PORT,
      portEnv: 'TEMPO_GEOSERVER_PORT',
      composeDir: geoComposeDir,
      composeFile: geoComposeFile,
      required: false,
    },
  ];
}

// ─── Port helper ───────────────────────────────────────────────────────────
function isPortOpen(port) {
  return new Promise(resolve => {
    const sock = new net.Socket();
    sock.setTimeout(500);
    sock.on('connect',  () => { sock.destroy(); resolve(true); });
    sock.on('error',    () => resolve(false));
    sock.on('timeout',  () => { sock.destroy(); resolve(false); });
    sock.connect(port, '127.0.0.1');
  });
}

function waitForPort(port, timeoutMs = 30000, intervalMs = 400) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const attempt = () => {
      isPortOpen(port).then(open => {
        if (open) { resolve(); return; }
        if (Date.now() >= deadline) { reject(new Error(`Port ${port} not open after ${timeoutMs}ms`)); return; }
        setTimeout(attempt, intervalMs);
      });
    };
    attempt();
  });
}

// ─── Go backend ────────────────────────────────────────────────────────────
const BACKEND_START_ATTEMPTS = 3;

// The port can be taken between probing and binding (a Docker container with a
// restart policy coming up), so a backend that dies on start retries elsewhere.
async function startBackend() {
  for (let attempt = 1; attempt <= BACKEND_START_ATTEMPTS; attempt++) {
    try {
      BACKEND_PORT = await findFreePort(attempt === 1 ? BACKEND_PORT : BACKEND_PORT + 1, claimedPorts);
      claimedPorts.add(BACKEND_PORT);
    } catch { return; }
    if (await spawnBackend()) return;
    console.warn(`[backend] Failed to start on port ${BACKEND_PORT} (attempt ${attempt}/${BACKEND_START_ATTEMPTS})`);
  }
}

function spawnBackend() {
  const binName = IS_WIN ? 'backend.exe' : 'backend';
  const backendPath = app.isPackaged
    ? path.join(process.resourcesPath, 'backend-go', binName)
    : path.join(__dirname, '..', 'backend-go', binName);

  const dbPath = path.join(app.getPath('userData'), 'calliope.db');

  // OSM pipeline: python with psycopg2/osmium/geopandas lives in osm-venv
  const osmPython = IS_WIN
    ? path.join(app.getPath('userData'), 'osm-venv', 'Scripts', 'python.exe')
    : path.join(app.getPath('userData'), 'osm-venv', 'bin', 'python3');

  // OSM data (PBF downloads + GeoJSON extracts) must be written to a writable
  // directory; in packaged mode resources/ is read-only so we use userData.
  const osmDataDir = path.join(app.getPath('userData'), 'osm_data');
  const osmScriptsRoot = app.isPackaged
    ? process.resourcesPath
    : path.join(__dirname, '..');

  console.log('[backend] Starting:', backendPath);
  if (!fs.existsSync(backendPath)) {
    console.warn('[backend] Not found at:', backendPath);
    return Promise.resolve(true);
  }

  backendProcess = spawn(backendPath, ['--port', BACKEND_PORT.toString(), '--db', dbPath], {
    shell: false,
    cwd: osmScriptsRoot,
    env: {
      ...process.env,
      TEMPO_OSM_PYTHON: osmPython,
      TEMPO_DATA_DIR:   osmDataDir,
      TEMPO_OSM_SCRIPTS: osmScriptsRoot,
      TEMPO_GEOSERVER_URL: `http://localhost:${GEOSERVER_PORT}/geoserver`,
      TEMPO_POSTGIS_PORT: String(POSTGIS_PORT),
      TEMPO_CALLIOPE_URL: `http://localhost:${CALLIOPE_PORT}`,
    },
  });
  const child = backendProcess;
  child.stdout.on('data', d => console.log(`[backend] ${d.toString().trim()}`));
  child.stderr.on('data', d => console.error(`[backend] ${d.toString().trim()}`));
  child.on('error', err => console.warn(`[backend] Could not launch: ${err.message}`));
  child.on('close', code => {
    console.log(`[backend] Exited: ${code}`);
    if (backendProcess === child) backendProcess = null;
  });
  // Bind errors only surface after the DB opens, which is slow on large files.
  return Promise.race([
    new Promise(resolve => child.once('close', () => resolve(false))),
    waitForPort(BACKEND_PORT, 15000).then(() => true, () => true),
  ]);
}

function stopBackend() {
  if (backendProcess) { backendProcess.kill(); backendProcess = null; }
}

// ─── Docker helpers ─────────────────────────────────────────────────────────
function checkDocker() {
  return new Promise(resolve => {
    execFile('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 6000 }, (err, stdout) => {
      resolve(!err && stdout.trim().length > 0);
    });
  });
}

function getContainerStatus(name) {
  return new Promise(resolve => {
    execFile(
      'docker',
      ['inspect', '--format', CONTAINER_STATUS_FORMAT, name],
      { timeout: 6000 },
      (err, stdout) => {
        if (err) { resolve({ name, running: false, healthy: null, status: 'not found', composeManaged: false, publishedPort: null }); return; }
        resolve(parseContainerStatus(name, stdout));
      },
    );
  });
}

async function getServiceStatus(svc, dockerAvailable) {
  const base = {
    name: svc.name, label: svc.label, port: svc.port, required: svc.required,
    installed: svc.isInstalled ? svc.isInstalled() : readSetupSelection().includes('geo'),
  };

  if (svc.engine) {
    const state = await identifyService(svc.port, svc.engine);
    return {
      ...base,
      running: state === 'match' || state === 'unresponsive',
      healthy: state === 'match' ? true : null,
      status: state,
      portConflict: state === 'foreign',
    };
  }

  const portOpen = await isPortOpen(svc.port);
  if (svc.start) {
    const running = !!backendProcess && portOpen;
    return { ...base, running, healthy: null, status: running ? 'running' : 'stopped', portConflict: !backendProcess && portOpen };
  }

  if (!dockerAvailable) return { ...base, running: false, healthy: null, status: 'docker not running', portConflict: portOpen };
  const st = await getContainerStatus(svc.name);
  return { ...base, running: st.running, healthy: st.healthy, status: st.status, portConflict: !st.running && portOpen };
}

async function getAllServiceStatus() {
  const dockerAvailable = await checkDocker();
  const services = await Promise.all(getServices().map(svc => getServiceStatus(svc, dockerAvailable)));
  return { dockerAvailable, services };
}

const sendStartProgress = (data) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('docker:start-progress', data);
  mainWindow.webContents.send('setup:progress', data); // the component installer starts services too
};

function runDocker(args, cwd) {
  // Every compose file publishes its ports through these variables.
  const portEnv = Object.fromEntries(getServices().filter(s => s.portEnv).map(s => [s.portEnv, String(s.port)]));
  return new Promise(resolve => {
    const child = spawn('docker', args, { cwd, shell: false, env: { ...process.env, ...portEnv } });
    let stderr = '';
    const logLines = d => { for (const line of d.toString().split('\n').filter(x => x.trim())) sendStartProgress({ type: 'log', line }); };
    child.stdout.on('data', logLines);
    child.stderr.on('data', d => { stderr += d.toString(); logLines(d); });
    child.on('close', code => { resolve(code === 0 ? { success: true } : { success: false, error: stderr.trim() || `Exit code ${code}` }); });
    child.on('error', err => resolve({ success: false, error: err.message }));
  });
}

async function startViaDocker(svc) {
  if (!await checkDocker()) return { success: false, error: 'Docker is not running' };

  const st = await getContainerStatus(svc.name);
  if (st.running) return { success: true };

  if (!svc.composeDir) return { success: false, error: `${svc.label} has no Docker fallback` };
  if (!fs.existsSync(svc.composeDir)) return { success: false, error: `Compose directory not found: ${svc.composeDir}` };

  if (await isPortOpen(svc.port)) {
    // The backend learns GeoServer/PostGIS ports when it spawns, so only engines can move now.
    if (!svc.engine) return { success: false, error: `Port ${svc.port} was taken after TEMPO started — restart TEMPO to move ${svc.label}` };
    const port = await findFreePort(svc.port, claimedPorts);
    claimedPorts.add(port);
    sendStartProgress({ type: 'log', line: `Port ${svc.port} is used by another application — ${svc.label} moves to ${port}` });
    svc.setPort(port);
    svc.port = port;
  }

  // A container made outside this compose project has a fixed port, and `compose up`
  // would clash on its name. It holds the user's data, so it is never recreated.
  if (st.status !== 'not found' && !st.composeManaged) {
    if (st.publishedPort !== svc.port) {
      return { success: false, error: `Existing container ${svc.name} is fixed to port ${st.publishedPort}, which is in use. Free that port, or remove the container to let TEMPO recreate it.` };
    }
    return runDocker(['start', svc.name], svc.composeDir);
  }
  // Compose recreates the container if its port changed; named volumes survive.
  return runDocker(['compose', ...(svc.composeFile ? ['-f', svc.composeFile] : []), 'up', '-d', svc.name], svc.composeDir);
}

async function startNative(svc) {
  if (svc.engine) {
    const state = await identifyService(svc.port, svc.engine);
    if (state === 'match' || state === 'unresponsive') return { success: true };
    if (state === 'foreign') {
      const port = await findFreePort(svc.port, claimedPorts);
      claimedPorts.add(port);
      sendStartProgress({ type: 'log', line: `Port ${svc.port} is used by another application — ${svc.label} moves to ${port}` });
      svc.setPort(port);
      svc.port = port;
    }
  } else if (backendProcess && await isPortOpen(svc.port)) {
    return { success: true };
  }

  await svc.start();

  let up = false;
  if (svc.engine) {
    // Importing a framework can outlast start()'s own wait on a cold machine.
    for (let attempt = 0; attempt < 15 && !up; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, 2000));
      up = await identifyService(svc.port, svc.engine) === 'match';
    }
  } else {
    up = !!backendProcess && await isPortOpen(BACKEND_PORT);
  }
  return up ? { success: true } : { success: false, error: `Did not come up on port ${svc.port} — see the terminal log` };
}

async function startService(svc) {
  sendStartProgress({ type: 'stage', label: `Starting ${svc.label}…` });
  const result = await (svc.start && svc.isInstalled() ? startNative(svc) : startViaDocker(svc))
    .catch(err => ({ success: false, error: err.message }));
  sendStartProgress(result.success
    ? { type: 'log', line: `✓ ${svc.label}` }
    : { type: 'log', line: `✗ ${svc.label}: ${result.error}` });
  return result;
}

// ─── IPC: service management ─────────────────────────────────────────────────
// Channels keep their docker: prefix for the preload API, but cover every service.
ipcMain.handle('docker:status', async () => getAllServiceStatus());

ipcMain.handle('docker:start', async (_event, serviceName) => {
  const svc = getServices().find(s => s.name === serviceName);
  return svc ? startService(svc) : { success: false, error: `Unknown service: ${serviceName}` };
});

// Only ever starts what the user has: an optional engine they never installed
// must not trigger a multi-GB Docker build. nativeOnly never touches Docker, so
// the automatic start on launch can't spin up containers nobody asked for.
ipcMain.handle('docker:start-all', async (_event, { nativeOnly = false } = {}) => {
  const services = getServices();
  const results = {};
  const native = services.filter(s => s.start && (s.isInstalled() || (s.required && !nativeOnly)));
  await Promise.all(native.map(async svc => { results[svc.name] = await startService(svc); }));
  if (!nativeOnly && readSetupSelection().includes('geo')) {
    // Sequential: GeoServer depends on PostGIS, which comes first in the registry.
    for (const svc of services.filter(s => !s.start)) results[svc.name] = await startService(svc);
  }

  const failures = services
    .filter(s => s.required && results[s.name] && !results[s.name].success)
    .map(s => `${s.label}: ${results[s.name].error}`);
  sendStartProgress({ type: 'done', failures });
  return results;
});

// ─── IPC: Service URL registry ───────────────────────────────────────────────
ipcMain.handle('services:urls', async () => {
  const [c, c07, a, py, osm, dm, rn, o, gs, be] = await Promise.all([
    isPortOpen(CALLIOPE_PORT), isPortOpen(CALLIOPE07_PORT), isPortOpen(ADOPTNET0_PORT), isPortOpen(PYPSA_PORT), isPortOpen(OSEMOSYS_PORT), isPortOpen(DEMAND_PORT), isPortOpen(RENEWABLES_PORT), isPortOpen(8000),
    isPortOpen(GEOSERVER_PORT), isPortOpen(BACKEND_PORT),
  ]);
  return {
    calliope:   { url: `http://localhost:${CALLIOPE_PORT}`,  running: c   },
    calliope07: { url: `http://localhost:${CALLIOPE07_PORT}`, running: c07 },
    adoptnet0:  { url: `http://localhost:${ADOPTNET0_PORT}`, running: a   },
    pypsa:      { url: `http://localhost:${PYPSA_PORT}`,     running: py  },
    osemosys:   { url: `http://localhost:${OSEMOSYS_PORT}`,  running: osm },
    demand:     { url: `http://localhost:${DEMAND_PORT}`,    running: dm  },
    renewables: { url: `http://localhost:${RENEWABLES_PORT}`, running: rn },
    opentech:   { url: 'https://otdb.th-deg.de',             running: o   },
    geoserver:  { url: `http://localhost:${GEOSERVER_PORT}`, running: gs  },
    backend:    { url: `http://localhost:${BACKEND_PORT}`,   running: be && !!backendProcess },
  };
});

// In production, proxy through Go backend. In dev, fetch directly from the
// public API — otdb.th-deg.de sends `access-control-allow-origin: http://localhost:5173`
// so CORS is satisfied without any proxy.
ipcMain.handle('tech:api-url', () =>
  app.isPackaged
    ? `http://localhost:${BACKEND_PORT}/tech`
    : 'https://otdb.th-deg.de'
);

// Backward compat — calliopeClient.js calls this
ipcMain.handle('calliope:service-url', async () => ({
  url:     `http://127.0.0.1:${CALLIOPE_PORT}`,
  running: await isPortOpen(CALLIOPE_PORT),
}));

// ─── IPC: General ───────────────────────────────────────────────────────────
ipcMain.handle('get-backend-url',    () => `http://localhost:${BACKEND_PORT}`);
ipcMain.handle('get-user-data-path', () => app.getPath('userData'));

// ─── Template file reader ────────────────────────────────────────────────────
// Bundled templates first; large third-party ones are downloaded on first use
// and cached in userData/templates (see templateStore.cjs).
let templateStore;
const templateLoggedMb = {};
const getTemplateStore = () => templateStore || (templateStore = createTemplateStore({
  bundledDir: app.isPackaged
    ? path.join(process.resourcesPath, 'templates')
    : path.join(__dirname, '..', 'public', 'templates'),
  cacheDir: path.join(app.getPath('userData'), 'templates'),
  onProgress: (p) => {
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('template-progress', p));
    // one console line per ~25 MB so the log shows a download is moving without flooding it
    if (Math.floor(p.done / 26214400) > (templateLoggedMb[p.prefix] || 0)) {
      templateLoggedMb[p.prefix] = Math.floor(p.done / 26214400);
      console.log(`[templates] ${p.prefix}: ${Math.round(p.done / 1048576)} / ${Math.round(p.total / 1048576)} MB`);
    }
  },
  onStatus: (ev) => {
    console.log(`[templates] ${ev.phase}: ${ev.message}`);
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('template-status', ev));
  },
}));

ipcMain.handle('read-template-file', async (_event, filename) => {
  const resolved = await getTemplateStore().resolve(filename);
  return resolved ? fs.readFileSync(resolved, 'utf-8') : null;
});

// Availability check that never triggers a download.
ipcMain.handle('template-available', (_event, filename) => getTemplateStore().available(filename));

ipcMain.handle('save-file', async (_event, { filename, content }) => {
  const safeName = path.basename(filename);
  if (!safeName || safeName === '.' || safeName === '..') throw new Error('Invalid filename');
  if (typeof content !== 'string' || content.length > 10 * 1024 * 1024) throw new Error('Content exceeds maximum size limit');

  const exportDir = path.resolve(app.getPath('userData'), 'exports');
  const savePath  = path.resolve(exportDir, safeName);
  if (!savePath.startsWith(exportDir + path.sep)) throw new Error('Path traversal detected');

  fs.mkdirSync(exportDir, { recursive: true });
  fs.writeFileSync(savePath, content, 'utf-8');
  return savePath;
});

// ─── IPC: Privacy consent ────────────────────────────────────────────────────
const CONSENT_VERSION = 1;

function getConsentFilePath() {
  return path.join(app.getPath('userData'), 'privacy-consent.json');
}

ipcMain.handle('privacy:get-consent', () => {
  const filePath = getConsentFilePath();
  if (!fs.existsSync(filePath)) return { accepted: false, timestamp: null, version: null };
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return { accepted: data.accepted === true, timestamp: data.timestamp || null, version: data.version || null };
  } catch {
    return { accepted: false, timestamp: null, version: null };
  }
});

ipcMain.handle('privacy:set-consent', (_event, accepted) => {
  const record = { version: CONSENT_VERSION, accepted: accepted === true, timestamp: new Date().toISOString() };
  try {
    fs.writeFileSync(getConsentFilePath(), JSON.stringify(record, null, 2), 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ─── IPC: Theme ─────────────────────────────────────────────────────────────
// The renderer keeps the preference in localStorage; a copy is kept here so the
// next window opens with the right background before the page loads.
function getThemeFilePath() {
  return path.join(app.getPath('userData'), 'theme.json');
}

function readThemePref() {
  try {
    const pref = JSON.parse(fs.readFileSync(getThemeFilePath(), 'utf-8')).theme;
    return ['light', 'dark', 'system'].includes(pref) ? pref : 'system';
  } catch {
    return 'system';
  }
}

ipcMain.handle('theme:set', (_event, pref) => {
  if (!['light', 'dark', 'system'].includes(pref)) return;
  nativeTheme.themeSource = pref;
  try { fs.writeFileSync(getThemeFilePath(), JSON.stringify({ theme: pref }), 'utf-8'); } catch { /* not critical */ }
});

// ─── IPC: Clear all user data (GDPR right to erasure) ───────────────────────
ipcMain.handle('data:clear-all', () => {
  const userData = app.getPath('userData');
  const toDelete = [
    path.join(userData, 'calliope.db'),
    path.join(userData, 'calliope.db-shm'),
    path.join(userData, 'calliope.db-wal'),
    path.join(userData, 'exports'),
    path.join(userData, 'privacy-consent.json'),
  ];

  const deleted = [];
  for (const target of toDelete) {
    try {
      if (!fs.existsSync(target)) continue;
      fs.statSync(target).isDirectory()
        ? fs.rmSync(target, { recursive: true, force: true })
        : fs.unlinkSync(target);
      deleted.push(path.basename(target));
    } catch (err) {
      console.warn(`[data:clear-all] Could not remove ${target}:`, err.message);
    }
  }
  return { success: true, deleted };
});

// ─── IPC: Setup version tracking ─────────────────────────────────────────────
// Shows the setup wizard whenever the user runs a *new* version of the app
// for the first time on this machine — even if the old env is still healthy.
function getSetupVersionFilePath() {
  return path.join(app.getPath('userData'), 'setup-version.json');
}

ipcMain.handle('setup:get-version', () => {
  const filePath = getSetupVersionFilePath();
  const currentVersion = app.getVersion();
  if (!fs.existsSync(filePath)) return { setupVersion: null, currentVersion };
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return { setupVersion: data.setupVersion || null, currentVersion };
  } catch {
    return { setupVersion: null, currentVersion };
  }
});

ipcMain.handle('setup:mark-complete', () => {
  const record = { setupVersion: app.getVersion(), timestamp: new Date().toISOString() };
  try {
    fs.writeFileSync(getSetupVersionFilePath(), JSON.stringify(record, null, 2), 'utf-8');
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ─── IPC: AI assistant (Results analysis) ────────────────────────────────────
// User-supplied API keys drive an LLM over the frozen result contract. The call
// happens here in main (no CORS, keys never enter the renderer). Deltas stream
// back over the 'ai:stream' channel keyed by reqId.
const { registerUpdater } = require('./updater.cjs');
registerUpdater();
const { registerWindowControls, attachWindowEvents } = require('./windowControls.cjs');
const { externalLinkHandler } = require('./externalLinks.cjs');
registerWindowControls();

const aiKeystore = require('./ai/keystore.cjs');
const { streamChat: aiStreamChat } = require('./ai/providers.cjs');
const aiAbortControllers = new Map();
// Local providers run on the user's machine and need no API key.
const AI_KEYLESS_PROVIDERS = new Set(['ollama']);

// 'oep' shares the keystore but is not an AI provider; the ai:* handlers must not touch its token.
const aiReserved = (provider) => provider === 'oep';

ipcMain.handle('ai:set-key',    (_e, provider, key) => (aiReserved(provider) ? { success: false, error: 'Unknown AI provider.' } : aiKeystore.setKey(provider, key)));
ipcMain.handle('ai:clear-key',  (_e, provider)      => (aiReserved(provider) ? { success: false, error: 'Unknown AI provider.' } : aiKeystore.clearKey(provider)));
ipcMain.handle('ai:key-status', (_e, provider)      => ({ hasKey: aiReserved(provider) ? false : aiKeystore.hasKey(provider) }));

ipcMain.handle('ai:test-key', async (_e, { provider, model, baseUrl } = {}) => {
  if (aiReserved(provider)) return { success: false, error: 'Unknown AI provider.' };
  const apiKey = aiKeystore.getKey(provider);
  if (!apiKey && !AI_KEYLESS_PROVIDERS.has(provider)) return { ok: false, error: 'No API key stored for this provider.' };
  try {
    let got = '';
    await aiStreamChat({
      provider, baseUrl, apiKey, model, maxTokens: 16,
      messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
      onDelta: (t) => { got += t; },
    });
    return { ok: true, sample: got.trim().slice(0, 40) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ai:send', async (_e, payload = {}) => {
  const { reqId, provider, model, baseUrl, system, messages, maxTokens } = payload;
  const apiKey = aiKeystore.getKey(provider);
  if (!apiKey && !AI_KEYLESS_PROVIDERS.has(provider)) return { ok: false, error: `No API key configured for ${provider}. Add one in Settings → Model Advisor.` };

  const controller = new AbortController();
  aiAbortControllers.set(reqId, controller);
  const send = (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ai:stream', { reqId, ...msg });
  };

  try {
    await aiStreamChat({
      provider, baseUrl, apiKey, model, system, messages, maxTokens,
      signal: controller.signal,
      onDelta: (t) => send({ type: 'delta', text: t }),
    });
    send({ type: 'done' });
    return { ok: true };
  } catch (err) {
    if (controller.signal.aborted || err?.name === 'AbortError') {
      send({ type: 'aborted' });
      return { ok: false, aborted: true };
    }
    send({ type: 'error', error: err.message });
    return { ok: false }; // error already delivered over the stream
  } finally {
    aiAbortControllers.delete(reqId);
  }
});

ipcMain.handle('ai:cancel', (_e, reqId) => {
  const c = aiAbortControllers.get(reqId);
  if (c) c.abort();
  return { success: true };
});

// ─── IPC: Open Energy Platform (scenario bundles) ────────────────────────────
// The OEP API token is kept in the same encrypted keystore as the AI keys (id 'oep')
// and every OEP request is made here, so the token never reaches the renderer.
const oep = require('./oep/client.cjs');
const oepClient = oep.createOepClient();
const oepSafe = (fn) => async (_e, req = {}) => {
  try { return await fn(req); } catch (e) { console.error('[oep]', e); return { ok: false, message: 'Cannot reach the OEP. Check the connection and try again.' }; }
};

ipcMain.handle('oep:set-token', (_e, token) => {
  const t = typeof token === 'string' ? token.trim() : '';
  if (t && !/^[A-Za-z0-9_-]+$/.test(t)) return { success: false, error: 'That does not look like an OEP token.' };
  return aiKeystore.setKey('oep', t);
});
ipcMain.handle('oep:token-status', () => ({ hasToken: aiKeystore.hasKey('oep') }));
ipcMain.handle('oep:publish', oepSafe(req => oep.publishBundle(oepClient, aiKeystore.getKey('oep'), req)));
ipcMain.handle('oep:pull',    oepSafe(req => oep.pullBundle(oepClient, req)));

// ─── IPC: MEME server proxy (avoids CORS from renderer) ──────────────────
ipcMain.handle('meme:check', async (_event, rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const base = rawUrl.trim().replace(/\/+$/, '');
  try {
    const { net } = require('electron');
    const res = await net.fetch(`${base}/capabilities`, {
      signal: AbortSignal.timeout(5000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
});

// General-purpose MEME HTTP proxy — renderer calls this for all MEME requests
// so they bypass CORS (main process has no origin restrictions).
// Returns { ok, status, data } where data is the parsed JSON body (or null).
ipcMain.handle('meme:fetch', async (_event, { url, method = 'GET', body, timeoutMs = 30000 }) => {
  try {
    const { net } = require('electron');
    const opts = { method, signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' };
    if (body) {
      opts.headers = { 'Content-Type': 'application/json' };
      opts.body = body;
    }
    const res = await net.fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON body */ }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: null, networkError: err.message };
  }
});

// ─── Python venv resolver ─────────────────────────────────────────────────
/**
 * Find the Calliope Python venv, whether it's the repo-local .venv-calliope
 * or a managed copy in userData/calliope-venv.
 *
 * Returns { venvDir, python, pip, exists }
 * where `exists` is true only when Calliope is actually installed.
 */
function resolveVenv() {
  const binDir = IS_WIN ? 'Scripts' : 'bin';
  const pyExe  = IS_WIN ? 'python.exe' : 'python3';
  const pipExe = IS_WIN ? 'pip.exe'    : 'pip3';

  const candidates = [
    app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', '.venv-calliope')
      : path.join(__dirname, '..', '.venv-calliope'),
    path.join(app.getPath('userData'), 'calliope-venv'),
  ];

  for (const venvDir of candidates) {
    const python = path.join(venvDir, binDir, pyExe);
    const pip    = path.join(venvDir, binDir, pipExe);
    // A leftover Scripts/ dir without pyvenv.cfg has a python.exe that can't run.
    if (!fs.existsSync(python) || !fs.existsSync(path.join(venvDir, 'pyvenv.cfg'))) continue;

    // Detect Calliope installation across Python version sub-dirs
    const siteWin   = path.join(venvDir, 'Lib', 'site-packages');
    const siteUnix  = path.join(venvDir, 'lib');
    const hasCalliope = (dir) => {
      try { return fs.readdirSync(dir).some(d => d.startsWith('calliope')); } catch { return false; }
    };
    let exists = hasCalliope(siteWin);
    if (!exists && fs.existsSync(siteUnix)) {
      exists = fs.readdirSync(siteUnix).some(ver => {
        try { return hasCalliope(path.join(siteUnix, ver, 'site-packages')); } catch { return false; }
      });
    }
    if (exists) return { venvDir, python, pip, exists };
  }

  const managedDir = path.join(app.getPath('userData'), 'calliope-venv');
  const binD = IS_WIN ? 'Scripts' : 'bin';
  return {
    venvDir: managedDir,
    python:  path.join(managedDir, binD, pyExe),
    pip:     path.join(managedDir, binD, pipExe),
    exists:  false,
  };
}

/**
 * Find the system Python 3 executable (used only to create a venv).
 * Only accepts 3.9–3.11 — calliope 0.6.8 is incompatible with 3.12+.
 */
function findSystemPython() {
  const candidates = IS_WIN
    ? ['python', 'python3', 'py']
    : ['python3.11', 'python3.10', 'python3.9', 'python3', 'python'];
  for (const cmd of candidates) {
    try {
      const out = execFileSync(cmd, ['--version'], { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
      if (/python 3\.[9](?:\D|$)|python 3\.1[01](?:\D|$)/i.test(out)) return cmd;
    } catch { /* continue */ }
  }
  return null;
}

// ─── Auto-install Python 3.11 on Windows ────────────────────────────────────

/**
 * Download Python 3.11.9 from the official NuGet package and extract it to
 * LocalAppData/TEMPO/python311. This avoids the flaky GUI installer path on
 * locked-down Windows machines and still provides a full interpreter with venv.
 * @param {Function} sendProgress
 * @returns {Promise<string>} path to python.exe
 */
async function downloadAndInstallPython311Win(sendProgress) {
  const https = require('https');
  const os    = require('os');

  const localAppData = process.env.LOCALAPPDATA || app.getPath('temp');
  const installDir = path.join(localAppData, 'TEMPO', 'python311');
  const pythonExe  = path.join(installDir, 'python.exe');
  const legacyInstallDir = path.join(app.getPath('userData'), 'python311');

  const getWinPythonCandidates = () => {
    const candidates = [
      pythonExe,
      path.join(installDir, 'Python311', 'python.exe'),
      path.join(installDir, 'tools', 'python.exe'),
      path.join(legacyInstallDir, 'python.exe'),
      path.join(legacyInstallDir, 'Python311', 'python.exe'),
      path.join(legacyInstallDir, 'tools', 'python.exe'),
      path.join(localAppData, 'Programs', 'Python', 'Python311', 'python.exe'),
      path.join(localAppData, 'Programs', 'Python', 'Python311-32', 'python.exe'),
    ];
    return [...new Set(candidates.filter(Boolean))];
  };

  const resolveInstalledPython311 = () => {
    for (const p of getWinPythonCandidates()) {
      if (fs.existsSync(p)) return p;
    }
    try {
      const pyPath = execFileSync('py', ['-3.11', '-c', 'import sys; print(sys.executable)'],
        { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
      if (pyPath) return pyPath;
    } catch {
      // py launcher may not be installed; ignore
    }
    return null;
  };

  // Re-use a previous download if it's there and healthy
  const cachedPython = resolveInstalledPython311();
  if (cachedPython) {
    sendProgress({ type: 'log', line: `Using cached Python 3.11: ${cachedPython}` });
    return cachedPython;
  }

  fs.mkdirSync(installDir, { recursive: true });

  const PY_URL = 'https://www.nuget.org/api/v2/package/python/3.11.9';
  const tmpPkg = path.join(os.tmpdir(), 'tempo-python-3.11.9.nupkg');
  const tmpZip = path.join(os.tmpdir(), 'tempo-python-3.11.9.zip');

  sendProgress({ type: 'stage', label: 'Downloading Python 3.11.9…' });
  sendProgress({ type: 'log',   line: 'Source: nuget.org/package/python/3.11.9' });
  sendProgress({ type: 'log',   line: 'Size: ~35 MB — please wait…' });

  // Fetch with redirect support
  await new Promise((resolve, reject) => {
    const file = fs.createWriteStream(tmpPkg);
    let downloaded = 0, lastPct = -10;

    function doGet(url) {
      const req = https.get(url, { timeout: 120_000 }, (res) => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          req.destroy(); doGet(res.headers.location); return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} downloading Python — check your internet connection`)); return;
        }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        res.on('data', chunk => {
          downloaded += chunk.length;
          const pct = total > 0 ? Math.floor(downloaded / total * 100) : 0;
          if (pct >= lastPct + 10) {
            lastPct = pct;
            sendProgress({ type: 'log', line: `  ${pct}% (${(downloaded / 1024 / 1024).toFixed(1)} MB)` });
          }
        });
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
        file.on('error',  reject);
        res.on('error',   reject);
      });
      req.on('error',   reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('Python download timed out')); });
    }
    doGet(PY_URL);
  });

  sendProgress({ type: 'stage', label: 'Extracting Python 3.11.9 (no admin required)…' });
  sendProgress({ type: 'log',   line: `Target: ${installDir}` });

  const waitForPython = async (timeoutMs = 120_000) => {
    const deadline = Date.now() + timeoutMs;
    let found = null;
    while (!found && Date.now() < deadline) {
      found = resolveInstalledPython311();
      if (found) break;
      await new Promise(r => setTimeout(r, 1000));
    }
    return found;
  };

  try {
    if (fs.existsSync(installDir)) {
      fs.rmSync(installDir, { recursive: true, force: true });
    }
    fs.mkdirSync(installDir, { recursive: true });
    fs.copyFileSync(tmpPkg, tmpZip);

    const ps = (s) => s.replace(/'/g, "''");
    const psCmd = `Expand-Archive -Path '${ps(tmpZip)}' -DestinationPath '${ps(installDir)}' -Force`;
    await new Promise((resolve, reject) => {
      const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { shell: false });
      let stderr = '';
      child.stderr.on('data', d => { stderr += d.toString(); });
      child.on('close', code => {
        if (code === 0) resolve();
        else reject(new Error(`Python package extraction failed (exit ${code}): ${stderr.trim()}`));
      });
      child.on('error', err => reject(new Error(`Cannot run PowerShell for Python extraction: ${err.message}`)));
    });
  } finally {
    try { fs.unlinkSync(tmpPkg); } catch { /* ignore cleanup errors */ }
    try { fs.unlinkSync(tmpZip); } catch { /* ignore cleanup errors */ }
  }

  const foundPython = await waitForPython(30_000);

  if (!foundPython) {
    const checked = getWinPythonCandidates().join('\n  - ');
    throw new Error(
      'Python 3.11 installation completed but no interpreter was found in known locations.\n' +
      `Checked:\n  - ${checked}\n` +
      'Install Python 3.11 manually (Add Python to PATH), then click Retry.'
    );
  }

  sendProgress({ type: 'log', line: `✓ Python 3.11.9 installed: ${foundPython}` });
  return foundPython;
}

/**
 * Download the CBC 2.10.x solver binary for Windows and place it in targetDir.
 * Uses the official COIN-OR GitHub release.
 * @param {string} targetDir   Directory where cbc.exe will be placed.
 * @param {Function} sendProgress
 */
async function downloadCbcWin(targetDir, sendProgress) {
  const https = require('https');
  const os    = require('os');

  // COIN-OR CBC release asset naming changed across versions (releases. prefix, w64 vs win64).
  // Try candidates in preference order — first HTTP-200 wins.
  const CBC_CANDIDATES = [
    { version: '2.10.13', zip: 'Cbc-releases.2.10.13-w64-msvc17-md.zip' },
    { version: '2.10.12', zip: 'Cbc-releases.2.10.12-w64-msvc17-md.zip' },
    { version: '2.10.11', zip: 'Cbc-releases.2.10.11-w64-msvc17-md.zip' },
    { version: '2.10.10', zip: 'Cbc-releases.2.10.10-w64-msvc17-md.zip' },
  ];

  const cbcExeDst = path.join(targetDir, 'cbc.exe');

  // Re-use an already-downloaded binary
  if (fs.existsSync(cbcExeDst)) {
    sendProgress({ type: 'log', line: `CBC already present: ${cbcExeDst}` });
    return;
  }

  // Find the first candidate URL that actually exists (HEAD check)
  let chosen = null;
  for (const c of CBC_CANDIDATES) {
    const url = `https://github.com/coin-or/Cbc/releases/download/releases/${c.version}/${c.zip}`;
    sendProgress({ type: 'log', line: `Checking CBC ${c.version}…` });
    const ok = await new Promise(resolve => {
      const req = https.request(url, { method: 'HEAD', timeout: 10_000 }, res => {
        resolve(res.statusCode === 200 || res.statusCode === 302 || res.statusCode === 301);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.end();
    });
    if (ok) { chosen = { ...c, url }; break; }
  }
  if (!chosen) throw new Error('No CBC binary found at any known URL — install manually via https://github.com/coin-or/Cbc/releases');

  const tmpZip     = path.join(os.tmpdir(), chosen.zip);
  const tmpExtract = path.join(os.tmpdir(), 'tempo-cbc-extract');

  sendProgress({ type: 'log', line: `Downloading CBC ${chosen.version} (~20 MB)…` });

  await new Promise((resolve, reject) => {
    const file = fs.createWriteStream(tmpZip);
    function doGet(url) {
      const req = https.get(url, { timeout: 120_000 }, res => {
        if (res.statusCode === 301 || res.statusCode === 302) { req.destroy(); doGet(res.headers.location); return; }
        if (res.statusCode !== 200) { reject(new Error(`HTTP ${res.statusCode} downloading CBC`)); return; }
        res.pipe(file);
        file.on('finish', () => file.close(resolve));
        file.on('error', reject);
        res.on('error', reject);
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('CBC download timed out')); });
    }
    doGet(chosen.url);
  });

  sendProgress({ type: 'log', line: 'Extracting cbc.exe…' });
  fs.mkdirSync(targetDir, { recursive: true });

  // Use PowerShell's Expand-Archive (built into Windows 5.1+) to extract the zip
  const ps = (s) => s.replace(/'/g, "''"); // PowerShell single-quote escape
  const psCmd = [
    `if (Test-Path '${ps(tmpExtract)}') { Remove-Item '${ps(tmpExtract)}' -Recurse -Force }`,
    `Expand-Archive -Path '${ps(tmpZip)}' -DestinationPath '${ps(tmpExtract)}' -Force`,
    `$f = Get-ChildItem -Path '${ps(tmpExtract)}' -Filter 'cbc.exe' -Recurse | Select-Object -First 1`,
    `if ($f) { Copy-Item $f.FullName -Destination '${ps(cbcExeDst)}' -Force } else { exit 1 }`,
  ].join('; ');

  await new Promise((resolve, reject) => {
    const child = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', psCmd], { shell: false });
    let stderr = '';
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('close', code => {
      try { if (fs.existsSync(tmpZip))     fs.unlinkSync(tmpZip);          } catch { /* ignore */ }
      try { if (fs.existsSync(tmpExtract)) fs.rmSync(tmpExtract, { recursive: true, force: true }); } catch { /* ignore */ }
      if (code === 0 && fs.existsSync(cbcExeDst)) resolve();
      else reject(new Error(`CBC extraction failed (exit ${code}): ${stderr.trim()}`));
    });
    child.on('error', err => reject(new Error(`Cannot run PowerShell for CBC extraction: ${err.message}`)));
  });

  sendProgress({ type: 'log', line: `✓ CBC ${chosen.version} installed: ${cbcExeDst}` });
}

/**
 * Resolve a Python 3.9–3.11 interpreter, auto-installing Python 3.11 on
 * Windows if no compatible version is present on the system PATH.
 * @param {Function} sendProgress
 * @returns {Promise<string>} path or command for the Python interpreter
 */
async function ensureCompatiblePython(sendProgress) {
  // Windows: try the py launcher so we can request a specific version
  if (IS_WIN) {
    for (const ver of ['3.11', '3.10', '3.9']) {
      try {
        const verOut = execFileSync('py', [`-${ver}`, '--version'],
          { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
        if (new RegExp(`Python ${ver.replace('.', '\\.')}`, 'i').test(verOut)) {
          const pyPath = execFileSync('py', [`-${ver}`, '-c', 'import sys; print(sys.executable)'],
            { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
          sendProgress({ type: 'log', line: `${verOut} → ${pyPath}` });
          return pyPath;
        }
      } catch { /* version not installed via py launcher */ }
    }
  }

  // Generic PATH search (3.9–3.11 only)
  const sysPy = findSystemPython();
  if (sysPy) {
    try {
      const verOut = execFileSync(sysPy, ['--version'],
        { timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();
      sendProgress({ type: 'log', line: `Found: ${verOut}` });
    } catch { /* ignore */ }
    return sysPy;
  }

  // Windows fallback: download + install Python 3.11 automatically
  if (IS_WIN) {
    sendProgress({ type: 'log', line: 'No Python 3.9–3.11 found on this machine — downloading Python 3.11.9…' });
    return downloadAndInstallPython311Win(sendProgress);
  }

  // Linux / macOS — tell the user what to install
  throw new Error(
    'Python 3.9–3.11 not found.\n' +
    'Install it, then relaunch TEMPO:\n' +
    '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv python3.11-pip\n' +
    '  macOS:         brew install python@3.11\n' +
    '  Other:         https://www.python.org/downloads/release/python-3119/',
  );
}

function getServicePaths() {
  const pythonDir = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'python')
    : path.join(__dirname, '..', 'python');
  return { pythonDir };
}

// ─── Demandlib one-shot (BDEW load shapes for OSM Study-Area demand) ──────────
// demandlib is invoked one-shot (no port) to generate a normalised demand shape
// at import time, from the demand service's venv (engines.demand) only. The old
// demandlib-venv is ignored (broken by pandas 3.1; it made the panel preview and
// the import disagree) and removed on demand uninstall. The renderer falls back
// to a synthetic JS shape when the venv is absent.

// python.exe alone only proves the venv was created: a failed install leaves that behind.
function venvHasPackage(venvDir, packagePrefix) {
  const hasPackage = (dir) => {
    try { return fs.readdirSync(dir).some(d => d.startsWith(packagePrefix)); } catch { return false; }
  };
  if (IS_WIN) return hasPackage(path.join(venvDir, 'Lib', 'site-packages'));
  try {
    return fs.readdirSync(path.join(venvDir, 'lib')).some(ver => hasPackage(path.join(venvDir, 'lib', ver, 'site-packages')));
  } catch {
    return false;
  }
}

function resolveDemandlibVenv() {
  const venvDir = path.join(app.getPath('userData'), 'demand-venv');
  const python  = path.join(venvDir, IS_WIN ? 'Scripts' : 'bin', IS_WIN ? 'python.exe' : 'python3');
  return { venvDir, python, exists: fs.existsSync(python) && venvHasPackage(venvDir, 'demandlib') };
}

/**
 * Run demandlib_profile.py one-shot. `args` are CLI args; `stdinStr` (or null)
 * is written to stdin. Resolves { ok:true, data } | { ok:false, error }.
 */
function runDemandlibOneShot(args, stdinStr, timeoutMs = 60000) {
  return new Promise((resolve) => {
    const { python, exists } = resolveDemandlibVenv();
    if (!exists) { resolve({ ok: false, error: 'demandlib venv not installed' }); return; }
    const { pythonDir } = getServicePaths();
    const script = path.join(pythonDir, 'demandlib_profile.py');
    let out = ''; let err = '';
    const child = spawn(python, [script, ...args], { shell: false });
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      resolve({ ok: false, error: `timed out after ${timeoutMs} ms` });
    }, timeoutMs);
    child.stdout.on('data', d => { out += d.toString(); });
    child.stderr.on('data', d => { err += d.toString(); });
    child.on('error', e => { clearTimeout(timer); resolve({ ok: false, error: e.message }); });
    child.on('close', code => {
      clearTimeout(timer);
      let parsed = null;
      const lines = out.trim().split('\n').filter(Boolean);
      try { parsed = JSON.parse(lines[lines.length - 1]); } catch { /* not JSON */ }
      if (code === 0 && parsed && !parsed.error) resolve({ ok: true, data: parsed });
      else resolve({ ok: false, error: (parsed && parsed.error) || err.trim() || `exited ${code}` });
    });
    if (stdinStr != null) child.stdin.write(stdinStr);
    child.stdin.end();
  });
}

/** Runs a child process, streaming its output as progress and rejecting with its tail on failure. */
function makeChildRunner(sendProgress) {
  const pipEnv = { ...process.env, PIP_PREFER_BINARY: '1', PIP_NO_CACHE_DIR: '1' };
  const recent = [];
  return (cmd, cargs, label) => new Promise((resolve, reject) => {
    const child = spawn(cmd, cargs, { shell: false, env: pipEnv });
    const onLine = l => { recent.push(l); if (recent.length > 30) recent.shift(); sendProgress({ type: 'log', line: l }); };
    child.stdout.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) onLine(l); });
    child.stderr.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) onLine(l); });
    child.on('close', c => (c === 0 ? resolve() : reject(new Error(`${label} failed (exit ${c})\n${recent.slice(-8).join('\n')}`))));
    child.on('error', e => reject(new Error(`${label} could not start: ${e.message}`)));
  });
}

// Every dependency the download pipeline imports at startup (download_world_osm →
// requests/tqdm, extract_osm_region → osmium, upload_to_postgis → psycopg2).
const OSM_VERIFY = 'import psycopg2, requests, osmium, tqdm; print("osm-ok")';

function osmVenvPython() {
  return path.join(app.getPath('userData'), 'osm-venv', IS_WIN ? 'Scripts' : 'bin', IS_WIN ? 'python.exe' : 'python3');
}

/** The regions list works without the OSM tools, so it is seeded regardless of the selection. */
function seedOsmRegions() {
  const osmExtractsDir = path.join(app.getPath('userData'), 'osm_data', 'osm_extracts');
  const dbDst = path.join(osmExtractsDir, 'regions_database.json');
  const dbSrc = app.isPackaged
    ? path.join(process.resourcesPath, 'osm_processing', 'geofabrik_regions_database.json')
    : path.join(__dirname, '..', 'osm_processing', 'geofabrik_regions_database.json');
  fs.mkdirSync(osmExtractsDir, { recursive: true });
  if (!fs.existsSync(dbDst) && fs.existsSync(dbSrc)) fs.copyFileSync(dbSrc, dbDst);
}

// Separate venv because osm_processing needs numpy>=1.24 (conflicts with
// calliope's pinned numpy==1.23.5) plus osmium, geopandas, psycopg2-binary.
async function installOsmVenv(sendProgress) {
  const runChild = makeChildRunner(sendProgress);
  const osmVenvDir = path.join(app.getPath('userData'), 'osm-venv');
  const osmVenvPy  = osmVenvPython();
  const osmReqFile = path.join(getServicePaths().pythonDir, 'requirements.osm.txt');

  const sysPy = await ensureCompatiblePython(sendProgress);
  sendProgress({ type: 'stage', label: 'Installing OSM processing tools…' });
  await runChild(sysPy, ['-m', 'venv', '--clear', osmVenvDir], 'osm-venv creation');
  try { await runChild(osmVenvPy, ['-m', 'ensurepip', '--upgrade'], 'osm ensurepip'); } catch { /* non-fatal */ }
  await runChild(osmVenvPy, ['-m', 'pip', 'install', '--upgrade', '--quiet', 'pip', 'setuptools', 'wheel'], 'osm pip upgrade');
  if (fs.existsSync(osmReqFile)) {
    await runChild(osmVenvPy, ['-m', 'pip', 'install', '--prefer-binary', '--no-cache-dir', '-r', osmReqFile], 'osm deps');
  }
  await runChild(osmVenvPy, ['-c', OSM_VERIFY], 'osm verify');
}

ipcMain.handle('demand:list-profiles', async (_event, year) => {
  const y = Number(year) || new Date().getFullYear();
  return runDemandlibOneShot(['--list-profiles', '--year', String(y)], '', 20000);
});

ipcMain.handle('demand:profile', async (_event, payload) =>
  runDemandlibOneShot([], JSON.stringify(payload || {}), 90000));

// ─── Calliope service (FastAPI / uvicorn) ────────────────────────────────────
let _svcIntentionalStop = false;  // set true before deliberate kills so no restart happens
let _svcRestartCount    = 0;
const _SVC_MAX_RESTARTS = 5;
let _svcStarting        = null;   // in-flight start, so concurrent callers don't spawn twice

/**
 * Start the persistent Calliope FastAPI service.
 * Used only when NOT relying on Docker (i.e. direct venv mode).
 */
function startCalliopeService({ isRestart = false } = {}) {
  if (!_svcStarting) {
    _svcStarting = doStartCalliopeService(isRestart).finally(() => { _svcStarting = null; });
  }
  return _svcStarting;
}

async function doStartCalliopeService(isRestart) {
  _svcIntentionalStop = false;
  if (!isRestart) _svcRestartCount = 0;
  if (await isPortOpen(CALLIOPE_PORT)) {
    console.log('[calliope-svc] Already running on port', CALLIOPE_PORT);
    return;
  }

  // Spawned earlier but still importing (slow on a cold start): wait, don't respawn.
  if (calliopeService) {
    await waitForPort(CALLIOPE_PORT, 15000).catch(() => {});
    return;
  }

  const { python, exists } = resolveVenv();
  if (!exists) {
    console.log('[calliope-svc] venv not ready — skipping autostart');
    return;
  }

  const { pythonDir } = getServicePaths();

  // Platform-specific solver directory (bundled with app)
  const solverSubdir = IS_WIN ? 'windows' : IS_LINUX ? 'linux' : '';
  const solverDir = solverSubdir
    ? (app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'solvers', solverSubdir)
      : path.join(__dirname, '..', 'solvers', solverSubdir))
    : null;

  // User-downloaded solver directory (e.g. CBC downloaded via setup screen)
  const userSolverDir = solverSubdir
    ? path.join(app.getPath('userData'), 'solvers', solverSubdir)
    : null;

  const childEnv = { ...process.env };
  // Prepend bundled solver dir, then user solver dir, to PATH
  const solverDirs = [solverDir, userSolverDir].filter(d => d && fs.existsSync(d));
  if (solverDirs.length > 0) {
    childEnv.PATH = solverDirs.join(path.delimiter) + path.delimiter + (childEnv.PATH || '');
    // Tell calliope_runner.py where to find solvers
    childEnv.CALLIOPE_SOLVER_DIR = solverDirs[0];
  }

  // Tell the Python runner where Calliope YAML templates are stored so it can
  // copy missing CSV files from the bundled templates rather than generating
  // placeholder data with wrong signs (demand CSVs need negative values).
  childEnv.TEMPO_TEMPLATES_PATH = app.isPackaged
    ? path.join(app.getPath('userData'), 'templates')
    : path.join(__dirname, '..', 'public', 'templates');

  console.log(`[calliope-svc] Starting uvicorn with: ${python}`);
  calliopeService = spawn(python, [
    '-m', 'uvicorn', 'calliope_service:app',
    '--host', '127.0.0.1',
    '--port', String(CALLIOPE_PORT),
    '--workers', '1',
    '--log-level', 'warning',
  ], { cwd: pythonDir, shell: false, env: childEnv });

  calliopeService.stdout.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) console.log(`[calliope-svc] ${l}`); });
  calliopeService.stderr.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) console.log(`[calliope-svc] ${l}`); });
  calliopeService.on('error', err => console.warn(`[calliope-svc] Could not launch: ${err.message}`));
  calliopeService.on('close', code => {
    console.log(`[calliope-svc] Exited: ${code}`);
    calliopeService = null;
    if (!_svcIntentionalStop && _svcRestartCount < _SVC_MAX_RESTARTS) {
      _svcRestartCount++;
      const delay = Math.min(2000 * _svcRestartCount, 10000);
      console.log(`[calliope-svc] Unexpected exit — restarting in ${delay}ms (attempt ${_svcRestartCount}/${_SVC_MAX_RESTARTS})`);
      setTimeout(() => startCalliopeService({ isRestart: true }).catch(e => console.warn('[calliope-svc] Restart failed:', e)), delay);
    } else if (!_svcIntentionalStop) {
      console.warn(`[calliope-svc] Gave up after ${_SVC_MAX_RESTARTS} restarts`);
    }
  });

  try {
    await waitForPort(CALLIOPE_PORT, 15000);
    console.log('[calliope-svc] Ready on port', CALLIOPE_PORT);
  } catch {
    console.warn('[calliope-svc] Did not start within 15 s — continuing anyway');
  }
}

function stopCalliopeService() {
  _svcIntentionalStop = true;
  if (calliopeService) { calliopeService.kill(); calliopeService = null; }
}

// ─── IPC: Calliope service management ───────────────────────────────────────

let _calliopeInstalling = false;

ipcMain.handle('calliope:uninstall', async () => {
  if (_calliopeInstalling) return { success: false, error: 'Calliope is being installed — wait for it to finish.' };
  stopCalliopeService();
  await new Promise(r => setTimeout(r, 2000)); // give Windows time to release handles
  return removeVenvDir(path.join(app.getPath('userData'), 'calliope-venv'));
});


async function checkCalliopeEnv() {
  const { python, exists, venvDir } = resolveVenv();
  const serviceRunning = await isPortOpen(CALLIOPE_PORT);

  // Deep health check: verify the packages that actually fail at runtime.
  // "import calliope" alone is NOT sufficient — it succeeds even with
  // ruamel.yaml 0.18+ or missing jinja2, because safe_load is only called
  // when calliope reads a YAML file, not at module import time.
  let importOk = false;
  if (exists && fs.existsSync(python)) {
    // Async spawn (NOT execFileSync): importing calliope takes several seconds.
    // A synchronous call blocks the main-process event loop and freezes the whole
    // app while Settings opens (every engine accordion runs its check on mount).
    importOk = await new Promise((resolve) => {
      execFile(python, ['-c',
        'import calliope, jinja2, ruamel.yaml as ry;' +
        'assert hasattr(ry, "safe_load"), ' +
          'f"ruamel.yaml {ry.version_info} incompatible (>= 0.18, safe_load removed)";' +
        'print("ok", calliope.__version__)'
      ], { timeout: 20000, windowsHide: true }, (err) => resolve(!err));
    });
  }

  return { envExists: importOk, venvPath: importOk ? venvDir : null, serviceRunning, platform: process.platform };
}

ipcMain.handle('calliope:check', checkCalliopeEnv);

const HIGHS_VERIFY = [
  'import highspy',
  'import pyomo.environ',
  'from pyomo.opt import SolverFactory',
  's = SolverFactory("appsi_highs")',
  'ok = type(s).__name__ != "UnknownSolver" and getattr(s, "available", lambda **kwargs: False)(exception_flag=False) is True',
  'assert ok, "appsi_highs registered but unavailable"',
  'print("solver-ok", "appsi_highs", getattr(highspy, "__file__", "module"))',
].join('; ');

async function installCalliope(sendProgress, selectedModules = ['calliope'], downloadSolvers = false) {
  // Verify imports expected per module
  const MODULE_VERIFY = {
    calliope: 'import calliope; print("calliope", calliope.__version__)',
    pypsa:    'import pypsa;    print("pypsa",    pypsa.__version__)',
    adopt:    'import adopt;    print("adopt OK")',
  };

  _calliopeInstalling = true;
  try {
    sendProgress({ type: 'stage', label: 'Locating Python 3.9–3.11…' });

    // ensureCompatiblePython resolves a Python 3.9–3.11 binary.
    // On Windows it auto-downloads Python 3.11 if no compatible version is found.
    const systemPython = await ensureCompatiblePython(sendProgress);

    // ── Always install to userData ──────────────────────────────────────
    // NEVER write to the app resources dir — it's in Program Files on some
    // machines and the path may change across installer upgrades.
    const venvDir = path.join(app.getPath('userData'), 'calliope-venv');
    const binDir  = IS_WIN ? 'Scripts' : 'bin';
    const pyExe   = IS_WIN ? 'python.exe' : 'python3';
    const venvPython = path.join(venvDir, binDir, pyExe);

    // Stop the running service BEFORE touching the venv.
    // On Windows, a running Python process holds file handles; rmSync would
    // silently skip locked files and leave a half-deleted corrupted venv.
    sendProgress({ type: 'log', line: 'Stopping any running Calliope service…' });
    stopCalliopeService();
    await new Promise(r => setTimeout(r, 2000)); // give Windows time to release handles

    // Wipe ALL known venv locations so there is no stale venv for resolveVenv()
    // to find on the next startup (e.g. old resources-dir venv from a prior version).
    const allVenvCandidates = [
      venvDir,  // userData/calliope-venv (primary target)
      app.isPackaged
        ? path.join(process.resourcesPath, 'app.asar.unpacked', '.venv-calliope')
        : path.join(__dirname, '..', '.venv-calliope'),
    ];
    for (const loc of allVenvCandidates) {
      if (!fs.existsSync(loc)) continue;
      sendProgress({ type: 'log', line: `Removing old environment: ${path.basename(loc)}…` });
      // On Windows use cmd /c rmdir which works even with some locked handles,
      // unlike Node's rmSync which silently skips locked files.
      if (IS_WIN) {
        try {
          execFileSync('cmd', ['/c', 'rmdir', '/s', '/q', loc],
            { timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
          sendProgress({ type: 'log', line: `⚠ rmdir warning: ${e.message}` });
        }
      } else {
        try { fs.rmSync(loc, { recursive: true, force: true }); } catch (e) {
          sendProgress({ type: 'log', line: `⚠ Remove warning: ${e.message}` });
        }
      }
      if (fs.existsSync(loc)) {
        sendProgress({ type: 'log', line: `⚠ ${loc} still exists after delete — some files may be locked by another process. Close all Python windows and click Retry.` });
      }
    }

    sendProgress({ type: 'stage', label: 'Creating fresh Python environment…' });
    sendProgress({ type: 'log', line: `Location: ${venvDir}` });
    fs.mkdirSync(path.dirname(venvDir), { recursive: true }); // ensure parent exists

    // ── Collect recent lines for error context ─────────────────────────────
    const recentLines = [];
    // PIP_PREFER_BINARY and PIP_NO_CACHE_DIR are env vars that pip reads in
    // EVERY invocation — including pip sub-processes spawned inside PEP-517
    // build isolation environments (where CLI flags like --prefer-binary never
    // reach).  This is the only reliable way to prevent source builds there.
    const pipEnv = {
      ...process.env,
      PIP_PREFER_BINARY: '1',
      PIP_NO_CACHE_DIR: '1',
    };
    const runChild = (cmd, args, label) => new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { shell: false, env: pipEnv });
      const onLine = l => {
        recentLines.push(l);
        if (recentLines.length > 50) recentLines.shift();
        sendProgress({ type: 'log', line: l });
      };
      child.stdout.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) onLine(l); });
      child.stderr.on('data', d => { for (const l of d.toString().split('\n').filter(x => x.trim())) onLine(l); });
      child.on('close', code => {
        if (code === 0) {
          resolve();
        } else {
          const tail = recentLines.slice(-10).join('\n');
          reject(new Error(`${label} failed (exit ${code})\n\n${tail}`));
        }
      });
      child.on('error', err => reject(new Error(`${label} could not start: ${err.message}`)));
    });

    // ── Create venv ────────────────────────────────────────────────────────
    await runChild(systemPython, ['-m', 'venv', '--clear', venvDir], 'venv creation');

    // Ensure pip is bootstrapped in the new venv (some Windows installs omit it)
    try {
      await runChild(venvPython, ['-m', 'ensurepip', '--upgrade'], 'ensurepip');
    } catch { /* non-fatal — pip may already be present */ }

    sendProgress({ type: 'stage', label: 'Upgrading build tools…' });
    recentLines.length = 0;
    await runChild(venvPython, [
      '-m', 'pip', 'install', '--upgrade', '--quiet',
      'pip', 'setuptools', 'wheel',
    ], 'pip/setuptools/wheel upgrade');

    const { pythonDir } = getServicePaths();
    // --prefer-binary  → prefer wheels over source distributions
    // --no-cache-dir   → ignore any cached (possibly corrupt) source builds from prior attempts
    const pipFlags = ['--prefer-binary', '--no-warn-script-location', '--no-cache-dir'];

    // ── Service layer (FastAPI + uvicorn) — always installed ────────────────
    sendProgress({ type: 'stage', label: 'Installing service layer…' });
    recentLines.length = 0;
    await runChild(venvPython, [
      '-m', 'pip', 'install', ...pipFlags,
      '-r', path.join(pythonDir, 'requirements.service.txt'),
    ], 'pip install (service layer)');

    // ── Selected modules ──────────────────────────────────────────────────
    for (const moduleId of selectedModules) {
      const reqFile = path.join(pythonDir, `requirements.${moduleId}.txt`);
      if (!fs.existsSync(reqFile)) {
        sendProgress({ type: 'log', line: `⚠ No requirements file for "${moduleId}" — skipping` });
        continue;
      }

      if (moduleId === 'calliope') {
        // calliope 0.6.8's PyPI metadata declares numpy<1.21.  numpy 1.20-1.22
        // ships no cp311-win_amd64 wheels, so pip would attempt a source build
        // and fail (requires MSVC).  We bypass this permanently by:
        //   1. Installing all of calliope's runtime deps from requirements.calliope.txt
        //      (which lists them with modern, wheel-friendly pin ranges and does NOT
        //      include calliope itself).
        //   2. Installing calliope with --no-deps so pip never reads or applies the
        //      broken numpy<1.21 constraint from calliope's own metadata.
        sendProgress({ type: 'stage', label: 'Installing calliope dependencies…' });
        recentLines.length = 0;
        await runChild(venvPython, [
          '-m', 'pip', 'install', ...pipFlags,
          '-r', reqFile,
        ], 'pip install (calliope deps)');
        sendProgress({ type: 'stage', label: 'Aligning numeric stack…' });
        sendProgress({ type: 'log', line: 'Pinning NumPy/Pandas/SciPy to a known Calliope-compatible wheel set…' });
        recentLines.length = 0;
        await runChild(venvPython, [
          '-m', 'pip', 'install',
          '--upgrade',
          '--force-reinstall',
          '--no-cache-dir',
          'numpy==1.23.5',
          'pandas==1.5.3',
          'scipy==1.10.1',
        ], 'numeric stack alignment');
        sendProgress({ type: 'stage', label: 'Installing calliope…' });
        sendProgress({ type: 'log', line: 'Using --no-deps to bypass outdated numpy<1.21 constraint in calliope metadata…' });
        recentLines.length = 0;
        await runChild(venvPython, [
          '-m', 'pip', 'install', '--no-deps', '--no-cache-dir',
          'calliope==0.6.8',
        ], 'pip install calliope (no-deps)');
      } else {
        sendProgress({ type: 'stage', label: `Installing ${moduleId}…` });
        recentLines.length = 0;
        await runChild(venvPython, [
          '-m', 'pip', 'install', ...pipFlags,
          '-r', reqFile,
        ], `pip install (${moduleId})`);
      }
    }

    // ── HiGHS solver (required for Calliope default) ───────────────────────
    if (selectedModules.includes('calliope')) {
      sendProgress({ type: 'log', line: 'Installing HiGHS solver…' });

      // Some locked-down Windows machines fail to load the newest highspy wheel
      // at runtime (ImportError: DLL load failed while importing _core).
      // Try a small list of known-good 1.x wheels and keep the first that imports.
      const highspyCandidates = [
        'highspy>=1.5,<2.0',
        'highspy==1.7.2',
        'highspy==1.5.3',
      ];

      let highspyOk = false;
      let highspyLastErr = '';
      for (const spec of highspyCandidates) {
        sendProgress({ type: 'log', line: `  Trying ${spec}…` });
        try {
          await runChild(venvPython, [
            '-m', 'pip', 'install',
            '--no-deps',
            '--only-binary=highspy',
            '--upgrade',
            '--force-reinstall',
            '--no-cache-dir',
            '--quiet',
            spec,
          ], `highspy install (${spec})`);

          recentLines.length = 0;
          await runChild(venvPython, ['-c', 'import highspy; print("highspy-import-ok", getattr(highspy, "__file__", "module"))'], `highspy import check (${spec})`);
          sendProgress({ type: 'log', line: `✓ HiGHS solver installed and importable (${spec})` });
          highspyOk = true;
          break;
        } catch (e) {
          highspyLastErr = e?.message || String(e);
          sendProgress({ type: 'log', line: `  ${spec} failed: ${highspyLastErr.split('\n')[0]}` });
        }
      }

      if (!highspyOk) {
        throw new Error(
          'HiGHS installation failed on this machine. highspy is installed but cannot load its native DLLs.\n\n' +
          `${highspyLastErr}\n\n` +
          'Install the Microsoft Visual C++ 2015-2022 Redistributable (x64) and retry setup.'
        );
      }
    }

    // ── Download CBC solver (optional — Windows only) ─────────────────────
    if (downloadSolvers && IS_WIN && selectedModules.includes('calliope')) {
      sendProgress({ type: 'stage', label: 'Downloading CBC solver…' });
      const cbcTargetDir = path.join(app.getPath('userData'), 'solvers', 'windows');
      try {
        await downloadCbcWin(cbcTargetDir, sendProgress);
      } catch (cbcErr) {
        sendProgress({ type: 'log', line: `⚠ CBC download failed: ${cbcErr.message}` });
        sendProgress({ type: 'log', line: '  HiGHS (via highspy) will be used instead — no action needed.' });
      }
    }

    // ── Verification ──────────────────────────────────────────────────────
    sendProgress({ type: 'stage', label: 'Verifying installation…' });
    const verifyStatements = selectedModules
      .map(m => MODULE_VERIFY[m])
      .filter(Boolean);
    if (verifyStatements.length > 0) {
      recentLines.length = 0;
      await runChild(venvPython, ['-c', verifyStatements.join('; ')], 'verification');
    }

    if (selectedModules.includes('calliope')) {
      recentLines.length = 0;
      await runChild(venvPython, ['-c', HIGHS_VERIFY], 'solver verification');
    }

    // ── Start Calliope service ────────────────────────────────────────────
    if (selectedModules.includes('calliope')) {
      sendProgress({ type: 'stage', label: 'Starting Calliope service…' });
      await startCalliopeService();
    }
  } finally {
    _calliopeInstalling = false;
  }
}

ipcMain.handle('calliope:install', async (_event, selectedModules, downloadSolvers) => {
  const sendProgress = (data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('calliope:install-progress', data);
  };
  try {
    await installCalliope(sendProgress, selectedModules, downloadSolvers);
    sendProgress({ type: 'done' });
    return { success: true };
  } catch (err) {
    const msg = err.message || String(err);
    sendProgress({ type: 'error', error: msg });
    return { success: false, error: msg };
  }
});

ipcMain.handle('calliope:restart-service', async () => {
  stopCalliopeService();
  await startCalliopeService();
  return { running: await isPortOpen(CALLIOPE_PORT) };
});

// ─── Optional Python engines (Calliope 0.7, AdOpT-NET0, PyPSA, OSeMOSYS) ────
// Each engine follows the identical lifecycle (own venv in userData, uvicorn
// service with auto-restart, check/install/restart IPC). engineService.cjs
// implements the lifecycle once; each engine below is just a spec object.
// Adding an engine = adding a spec entry (plus its requirements file).

/** Bundled + user solver dirs that may contain glpsol (mirrors calliope07 CBC lookup). */
function getGlpsolDirs() {
  const solverSubdir = IS_WIN ? 'windows' : IS_LINUX ? 'linux' : '';
  if (!solverSubdir) return [];
  const bundled = app.isPackaged
    ? path.join(process.resourcesPath, 'app.asar.unpacked', 'solvers', solverSubdir)
    : path.join(__dirname, '..', 'solvers', solverSubdir);
  const user = path.join(app.getPath('userData'), 'solvers', solverSubdir);
  return [bundled, user].filter(d => fs.existsSync(d));
}

// Same solver/template environment as the 0.6.8 service instance
function buildCalliope07Env() {
  const solverSubdir = IS_WIN ? 'windows' : IS_LINUX ? 'linux' : '';
  const solverDir = solverSubdir
    ? (app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'solvers', solverSubdir)
      : path.join(__dirname, '..', 'solvers', solverSubdir))
    : null;
  const userSolverDir = solverSubdir
    ? path.join(app.getPath('userData'), 'solvers', solverSubdir)
    : null;

  const childEnv = { ...process.env, TEMPO_RUNNER_MODULE: 'calliope07_runner' };
  const solverDirs = [solverDir, userSolverDir].filter(d => d && fs.existsSync(d));
  if (solverDirs.length > 0) {
    childEnv.PATH = solverDirs.join(path.delimiter) + path.delimiter + (childEnv.PATH || '');
    childEnv.CALLIOPE_SOLVER_DIR = solverDirs[0];
  }
  childEnv.TEMPO_TEMPLATES_PATH = app.isPackaged
    ? path.join(app.getPath('userData'), 'templates')
    : path.join(__dirname, '..', 'public', 'templates');
  return childEnv;
}

// glpsol must be resolvable from the service process (shutil.which)
function buildOsemosysEnv() {
  const childEnv = { ...process.env };
  const solverDirs = getGlpsolDirs();
  if (solverDirs.length > 0) {
    childEnv.PATH = solverDirs.join(path.delimiter) + path.delimiter + (childEnv.PATH || '');
  }
  return childEnv;
}

function buildDemandEnv() {
  return { ...process.env, TEMPO_DEMAND_DATA: path.join(app.getPath('userData'), 'demand-data') };
}

function buildRenewablesEnv() {
  return { ...process.env, TEMPO_WEATHER_CACHE: path.join(app.getPath('userData'), 'weather-cache') };
}

const engineDeps = { isPortOpen, waitForPort, getServicePaths, getMainWindow: () => mainWindow };

const engines = {
  // Calliope 0.7 engine (experimental) — second instance of calliope_service.py
  // running the 0.7 runner from an isolated venv (the 0.6.8 and 0.7 dependency
  // stacks are incompatible). Install is fully independent of 'calliope:install'.
  calliope07: createEngineService({
    id: 'calliope07',
    label: 'Calliope 0.7',
    logTag: 'calliope07-svc',
    venvName: 'calliope07-venv',
    packagePrefix: 'calliope',
    serviceApp: 'calliope_service:app',
    getPort: () => CALLIOPE07_PORT,
    python: {
      versionLabel: '3.10 to 3.13',
      find: findSystemPython310Plus,
      notFoundError:
        'Python 3.10 to 3.13 (64-bit) not found (required by Calliope 0.7).\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv\n' +
        '  macOS:         brew install python@3.11\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing Calliope 0.7 (pre-release)…',
      note: 'This may take several minutes…',
      requirements: 'requirements.calliope07.txt',
    },
    verifySnippet:
      'import calliope;' +
      'assert calliope.__version__.startswith("0.7"), f"unexpected version {calliope.__version__}";' +
      'print("calliope", calliope.__version__)',
    checkSnippet:
      'import calliope;' +
      'assert calliope.__version__.startswith("0.7"), calliope.__version__;' +
      'print("ok", calliope.__version__)',
    buildEnv: buildCalliope07Env,
    // The 0.7 engine solves with the CBC shell solver (calliope dev7's
    // pyomo-kernel models are incompatible with the HiGHS python interface).
    postInstall: async (sendProgress) => {
      if (await probeSolver('cbc')) {
        sendProgress({ type: 'log', line: '✓ CBC solver found' });
      } else if (IS_WIN) {
        sendProgress({ type: 'stage', label: 'Ensuring CBC solver…' });
        const userSolverDir = path.join(app.getPath('userData'), 'solvers', 'windows');
        try {
          await downloadCbcWin(userSolverDir, sendProgress);
        } catch (e) {
          sendProgress({ type: 'log', line: `⚠ CBC download failed: ${e.message} — runs will fail until CBC is available` });
        }
      } else {
        sendProgress({ type: 'log', line: 'Linux/macOS: ensure the CBC solver is installed (e.g. apt-get install coinor-cbc)' });
      }
    },
    deps: engineDeps,
  }),

  adoptnet0: createEngineService({
    id: 'adoptnet0',
    label: 'AdOpT-NET0',
    logTag: 'adoptnet0-svc',
    venvName: 'adoptnet0-venv',
    packagePrefix: 'adopt_net0',
    serviceApp: 'adoptnet0_service:app',
    getPort: () => ADOPTNET0_PORT,
    python: {
      versionLabel: '3.12 or 3.13',
      find: findSystemPython312Plus,
      notFoundError:
        'Python 3.12 or 3.13 (64-bit) not found.\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.12 python3.12-venv\n' +
        '  macOS:         brew install python@3.12\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing AdOpT-NET0…',
      note: 'This may take several minutes (many dependencies)…',
      requirements: 'requirements.adoptnet0.txt',
    },
    // adopt_net0 has no __version__; handle_input_data imports tsam, so a venv that cannot run fails here.
    verifySnippet: 'import adopt_net0.data_management.handle_input_data; from importlib.metadata import version; print("adopt_net0", version("adopt_net0"))',
    checkSnippet:  'import adopt_net0.data_management.handle_input_data; from importlib.metadata import version; print("ok", version("adopt_net0"))',
    deps: engineDeps,
  }),

  pypsa: createEngineService({
    id: 'pypsa',
    label: 'PyPSA',
    logTag: 'pypsa-svc',
    venvName: 'pypsa-venv',
    packagePrefix: 'pypsa',
    serviceApp: 'pypsa_service:app',
    getPort: () => PYPSA_PORT,
    python: {
      versionLabel: '3.10 to 3.13',
      find: findSystemPython310Plus,
      notFoundError:
        'Python 3.10 to 3.13 (64-bit) not found (required by PyPSA).\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv\n' +
        '  macOS:         brew install python@3.11\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing PyPSA…',
      note: 'This may take several minutes…',
      requirements: 'requirements.pypsa.txt',
    },
    verifySnippet:
      'import pypsa, highspy;' +
      'print("pypsa", pypsa.__version__)',
    checkSnippet: 'import pypsa; print("ok", pypsa.__version__)',
    deps: engineDeps,
  }),

  osemosys: createEngineService({
    id: 'osemosys',
    label: 'OSeMOSYS',
    logTag: 'osemosys-svc',
    venvName: 'osemosys-venv',
    packagePrefix: 'otoole',
    serviceApp: 'osemosys_service:app',
    getPort: () => OSEMOSYS_PORT,
    python: {
      versionLabel: '3.10 to 3.13',
      find: findSystemPython310Plus,
      notFoundError:
        'Python 3.10 to 3.13 (64-bit) not found (required by the OSeMOSYS toolchain).\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv\n' +
        '  macOS:         brew install python@3.11\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing OSeMOSYS toolchain (otoole)…',
      requirements: 'requirements.osemosys.txt',
    },
    verifySnippet:
      'from importlib.metadata import version;' +
      'print("otoole", version("otoole"))',
    checkSnippet: 'from importlib.metadata import version; print("ok", version("otoole"))',
    buildEnv: buildOsemosysEnv,
    extraCheck: () => {
      const glpsolName = IS_WIN ? 'glpsol.exe' : 'glpsol';
      return { glpsolFound: getGlpsolDirs().some(d => fs.existsSync(path.join(d, glpsolName))) };
    },
    // GLPK solver: bundled for Windows; package manager elsewhere
    postInstall: async (sendProgress) => {
      const glpsolName = IS_WIN ? 'glpsol.exe' : 'glpsol';
      const glpsolFound = getGlpsolDirs().some(d => fs.existsSync(path.join(d, glpsolName)));
      if (glpsolFound) {
        sendProgress({ type: 'log', line: '✓ GLPK solver (glpsol) found in bundled solvers' });
      } else if (IS_WIN) {
        sendProgress({ type: 'log', line: '⚠ glpsol.exe not found in solvers directory — runs will fail until it is present' });
      } else {
        sendProgress({ type: 'log', line: 'Linux/macOS: ensure GLPK is installed (e.g. apt-get install glpk-utils)' });
      }
    },
    deps: engineDeps,
  }),

  // Local demand estimation service (EC raster + land use → per-substation
  // demand). Its venv also serves the BDEW one-shot (resolveDemandlibVenv).
  demand: createEngineService({
    id: 'demand',
    label: 'Demand estimation',
    logTag: 'demand-svc',
    venvName: 'demand-venv',
    packagePrefix: 'demandlib',
    serviceApp: 'demand_service:app',
    getPort: () => DEMAND_PORT,
    python: {
      versionLabel: '3.10 to 3.13',
      find: findSystemPython310Plus,
      notFoundError:
        'Python 3.10 to 3.13 (64-bit) not found (required by demand estimation).\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv\n' +
        '  macOS:         brew install python@3.11\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing demand estimation (demandlib + geo stack)…',
      requirements: 'requirements.demand.txt',
    },
    verifySnippet: 'import demandlib, rasterio, shapely, pyproj; print("demand-ok")',
    checkSnippet: 'import demandlib, rasterio, shapely; print("ok")',
    buildEnv: buildDemandEnv,
    deps: engineDeps,
  }),

  // Weather-based PV (later wind) resource profiles: Open-Meteo ERA5 + pvlib.
  renewables: createEngineService({
    id: 'renewables',
    label: 'Renewables profiles',
    logTag: 'renewables-svc',
    venvName: 'renewables-venv',
    packagePrefix: 'pvlib',
    serviceApp: 'renewables_service:app',
    getPort: () => RENEWABLES_PORT,
    python: {
      versionLabel: '3.10 to 3.13',
      find: findSystemPython310Plus,
      notFoundError:
        'Python 3.10 to 3.13 (64-bit) not found (required by renewables profiles).\n' +
        'Install it, then relaunch TEMPO:\n' +
        '  Ubuntu/Debian: sudo apt-get install python3.11 python3.11-venv\n' +
        '  macOS:         brew install python@3.11\n' +
        '  Other:         https://www.python.org/downloads/',
    },
    install: {
      stageLabel: 'Installing renewables profiles (pvlib)…',
      requirements: 'requirements.renewables.txt',
    },
    verifySnippet: 'import pvlib, windpowerlib, rasterio, pycountry, pandas, requests; print("renewables-ok", pvlib.__version__)',
    checkSnippet: 'import pvlib, windpowerlib, rasterio, pycountry; print("ok")',
    buildEnv: buildRenewablesEnv,
    deps: engineDeps,
  }),
};

// ─── Component setup (what gets installed, and proving it works) ─────────────
const SOLVER_PROBES = { cbc: ['cbc', ['-quit']], glpk: ['glpsol', ['--version']] };

/** True if the solver binary actually runs, which also catches missing runtime DLLs. */
function probeSolver(id) {
  const [name, args] = SOLVER_PROBES[id];
  const exe = IS_WIN ? `${name}.exe` : name;
  const dir = getGlpsolDirs().find(d => fs.existsSync(path.join(d, exe)));
  return new Promise((resolve) => {
    execFile(dir ? path.join(dir, exe) : name, args, { timeout: 10000, windowsHide: true }, err => resolve(!err));
  });
}

function pythonSucceeds(python, code) {
  return new Promise((resolve) => {
    execFile(python, ['-c', code], { timeout: 60000, windowsHide: true }, err => resolve(!err));
  });
}

const setupSelectionPath = () => path.join(app.getPath('userData'), 'setup-components.json');

function readSetupSelection() {
  try {
    return JSON.parse(fs.readFileSync(setupSelectionPath(), 'utf-8')).selected || [];
  } catch {
    return [];
  }
}

function writeSetupSelection(selected) {
  fs.writeFileSync(setupSelectionPath(), JSON.stringify({ selected }, null, 2), 'utf-8');
}

async function geoContainersRunning() {
  const statuses = await Promise.all(['calliope-postgis', 'calliope-geoserver'].map(getContainerStatus));
  return statuses.every(s => s.running);
}

const serviceFor = (id) => getServices().find(s => s.name === `${id}-runner`);

// A framework works only if it imports AND its service answers as that engine.
async function serviceAnswers(id) {
  const result = await startNative(serviceFor(id));
  return result.success;
}

function engineSteps(id) {
  const engine = engines[id];
  return {
    isInstalled: () => engine.isInstalled(),
    install: async (log) => {
      const result = await engine.install(log);
      if (!result.success) throw new Error(result.error);
    },
    verify: async () => (await engine.check()).envExists && serviceAnswers(id),
    uninstall: () => engine.uninstall(),
  };
}

const COMPONENT_STEPS = {
  backend: {
    isInstalled: () => true,
    install: () => startBackend(),
    verify: async () => !!backendProcess && isPortOpen(BACKEND_PORT),
  },
  calliope: {
    isInstalled: () => resolveVenv().exists,
    install: (log) => installCalliope(log),
    verify: async () => (await checkCalliopeEnv()).envExists && serviceAnswers('calliope'),
  },
  highs: {
    isInstalled: () => resolveVenv().exists,
    verify: () => pythonSucceeds(resolveVenv().python, HIGHS_VERIFY),
  },
  cbc: {
    isInstalled: () => probeSolver('cbc'),
    unavailable: () => (IS_WIN ? null : 'Install it with your package manager, e.g. sudo apt-get install coinor-cbc'),
    install: (log) => downloadCbcWin(path.join(app.getPath('userData'), 'solvers', 'windows'), log),
    verify: () => probeSolver('cbc'),
  },
  glpk: {
    isInstalled: () => probeSolver('glpk'),
    unavailable: () => (IS_WIN
      ? 'glpsol.exe is missing from this TEMPO installation — reinstall TEMPO'
      : 'Install it with your package manager, e.g. sudo apt-get install glpk-utils'),
    verify: () => probeSolver('glpk'),
  },
  calliope07: engineSteps('calliope07'),
  pypsa: engineSteps('pypsa'),
  osemosys: engineSteps('osemosys'),
  adoptnet0: engineSteps('adoptnet0'),
  osm: {
    isInstalled: () => fs.existsSync(osmVenvPython()) && venvHasPackage(path.join(app.getPath('userData'), 'osm-venv'), 'osmium'),
    install: (log) => installOsmVenv(log),
    verify: () => pythonSucceeds(osmVenvPython(), OSM_VERIFY),
    uninstall: () => removeVenvDir(path.join(app.getPath('userData'), 'osm-venv')),
  },
  demand: {
    ...engineSteps('demand'),
    uninstall: async () => {
      const result = await engineSteps('demand').uninstall();
      const legacy = await removeVenvDir(path.join(app.getPath('userData'), 'demandlib-venv'));
      return result?.success === false ? result : legacy;
    },
  },
  renewables: engineSteps('renewables'),
  geo: {
    isInstalled: geoContainersRunning,
    unavailable: async () => (await checkDocker() ? null : 'Start Docker Desktop first, then install this from Settings'),
    install: async () => {
      // Sequential: GeoServer depends on PostGIS, which comes first in the registry.
      for (const svc of getServices().filter(s => !s.start)) {
        const result = await startViaDocker(svc);
        if (!result.success) throw new Error(result.error);
      }
    },
    verify: geoContainersRunning,
    // Stopped, not deleted: the containers hold the user's OSM database.
    uninstall: async () => {
      for (const svc of getServices().filter(s => !s.start)) await runDocker(['stop', svc.name], svc.composeDir);
      return { success: true };
    },
  },
};

async function getComponentStates() {
  const entries = await Promise.all(COMPONENTS.map(async ({ id }) => {
    const steps = COMPONENT_STEPS[id];
    const installed = await steps.isInstalled();
    const unavailable = !installed && steps.unavailable ? await steps.unavailable() : null;
    return [id, { installed, unavailable }];
  }));
  return Object.fromEntries(entries);
}

const sendSetupProgress = (data) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('setup:progress', data);
};

ipcMain.handle('setup:components', async () => {
  const states = await getComponentStates();
  const { bavail, bsize } = await fs.promises.statfs(app.getPath('userData'));
  return {
    components: COMPONENTS.map(c => ({ ...c, ...states[c.id], removable: !c.required && !!COMPONENT_STEPS[c.id].uninstall })),
    selected: readSetupSelection(),
    freeGb: (bavail * bsize) / 1e9,
  };
});

let setupRunning = false;

ipcMain.handle('setup:install', async (_event, { ids = [], force = [] } = {}) => {
  if (setupRunning) return { ok: false, error: 'An installation is already running.' };
  setupRunning = true;
  try {
    const plan = buildPlan(ids, await getComponentStates(), force);

    // venvs need temporary space for downloads on top of their final size.
    const neededGb = diskNeededGb(plan) * 1.5;
    const { bavail, bsize } = await fs.promises.statfs(app.getPath('userData'));
    const freeGb = (bavail * bsize) / 1e9;
    if (freeGb < neededGb) {
      return { ok: false, error: `Not enough disk space: this selection needs about ${neededGb.toFixed(1)} GB, and ${freeGb.toFixed(1)} GB is free.` };
    }

    seedOsmRegions();
    writeSetupSelection([...new Set([...readSetupSelection(), ...resolveSelection(ids)])]);

    // Component installers report their own done/error; runPlan decides the outcome.
    const log = (data) => { if (data.type === 'log' || data.type === 'stage') sendSetupProgress(data); };
    const { ok, results } = await runPlan({
      plan,
      install: (id) => COMPONENT_STEPS[id].install(log),
      verify: (id) => COMPONENT_STEPS[id].verify(),
      emit: (event) => sendSetupProgress({ type: 'component', ...event }),
    });
    return { ok, results };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    setupRunning = false;
  }
});

ipcMain.handle('setup:uninstall', async (_event, id) => {
  const component = COMPONENTS.find(c => c.id === id);
  const uninstall = COMPONENT_STEPS[id]?.uninstall;
  if (!component || component.required || !uninstall) return { success: false, error: `${id} cannot be uninstalled.` };
  if (setupRunning) return { success: false, error: 'An installation is running — wait for it to finish.' };
  const result = await uninstall();
  if (result.success) writeSetupSelection(readSetupSelection().filter(s => s !== id));
  return result;
});

// ─── Window ────────────────────────────────────────────────────────────────
async function createWindow() {
  nativeTheme.themeSource = readThemePref();
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#ffffff',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
    icon: path.join(__dirname, '..', 'public', 'icon.png'),
    show: false,
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  attachWindowEvents(mainWindow);
  mainWindow.webContents.setWindowOpenHandler(externalLinkHandler(shell));

  if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  } else {
    // Try common Vite dev-server ports (can shift if port is busy)
    let devPort = null;
    for (const port of [5173, 5174, 5175]) {
      if (await isPortOpen(port)) { devPort = port; break; }
    }

    if (devPort) {
      mainWindow.loadURL(`http://localhost:${devPort}`);
      mainWindow.webContents.openDevTools();
    } else {
      const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
      if (fs.existsSync(distIndex)) {
        mainWindow.loadFile(distIndex);
      } else {
        mainWindow.loadURL(
          'data:text/html,<body style="font-family:sans-serif;padding:2rem">'
          + '<h2>No build found</h2>'
          + '<p>Run <code>npm run dev</code> then relaunch Electron, '
          + 'or run <code>npm run build</code> first.</p></body>',
        );
      }
    }
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

function stopAll() {
  stopCalliopeService();
  for (const engine of Object.values(engines)) engine.stop();
  stopBackend();
}

app.whenReady().then(async () => {
  // ── OSM tile / Nominatim policy compliance ─────────────────────────────
  // Electron loads pages from file:// which sends no Referer header.
  // OSM tile servers and Nominatim REQUIRE a valid Referer + User-Agent per
  // their tile usage policy and Nominatim usage policy:
  //   https://operations.osmfoundation.org/policies/tiles/
  //   https://operations.osmfoundation.org/policies/nominatim/
  // Without a Referer the tile CDN returns 403.  We inject at the network
  // layer so every tile/geocode request from any renderer component is
  // compliant automatically — no per-component changes needed.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    {
      urls: [
        'https://*.tile.openstreetmap.org/*',
        'https://tile.openstreetmap.org/*',
        'https://nominatim.openstreetmap.org/*',
      ],
    },
    (details, callback) => {
      callback({
        requestHeaders: {
          ...details.requestHeaders,
          Referer: 'https://www.openstreetmap.org/',
          'User-Agent': `TEMPO-Energy-Tool/${app.getVersion()} (https://tempo-energy.app)`,
        },
      });
    },
  );

  // Allocate ports before starting services so we don't collide with other
  // applications. A port is kept only if it is free or already serves the same
  // engine (a leftover process or its Docker runner); anything else moves us.
  // startBackend() picks the backend's port itself.
  POSTGIS_PORT    = await claimDockerPort('calliope-postgis', POSTGIS_PORT);
  GEOSERVER_PORT  = await claimDockerPort('calliope-geoserver', GEOSERVER_PORT);
  CALLIOPE_PORT   = await claimPort(CALLIOPE_PORT, 'calliope-0.6.8');
  ADOPTNET0_PORT  = await claimPort(ADOPTNET0_PORT, 'adoptnet0');
  CALLIOPE07_PORT = await claimPort(CALLIOPE07_PORT, 'calliope-0.7');
  PYPSA_PORT      = await claimPort(PYPSA_PORT, 'pypsa');
  OSEMOSYS_PORT   = await claimPort(OSEMOSYS_PORT, 'osemosys');
  DEMAND_PORT     = await claimPort(DEMAND_PORT, 'demand');
  RENEWABLES_PORT = await claimPort(RENEWABLES_PORT, 'renewables');
  await startBackend();
  console.log(`[ports] backend=${BACKEND_PORT}  calliope=${CALLIOPE_PORT}  adoptnet0=${ADOPTNET0_PORT}  calliope07=${CALLIOPE07_PORT}  pypsa=${PYPSA_PORT}  osemosys=${OSEMOSYS_PORT}  demand=${DEMAND_PORT}  renewables=${RENEWABLES_PORT}  postgis=${POSTGIS_PORT}  geoserver=${GEOSERVER_PORT}`);

  // Start native calliope service (no-op if venv not installed yet)
  startCalliopeService().catch(err => console.warn('[calliope-svc] autostart error:', err.message));
  // Start optional engine services (each is a no-op if its venv is not installed yet)
  for (const [name, engine] of Object.entries(engines)) {
    engine.start().catch(err => console.warn(`[${name}] autostart error:`, err.message));
  }
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  stopAll();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', stopAll);
