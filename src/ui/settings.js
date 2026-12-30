// Persistent simulator settings.
const KEY = 'rcsim.settings.v1';

export const DEFAULT_SETTINGS = {
  cameraMode: 'los',
  aircraft: 'eflite-se5a-900', // see src/aircraft/index.js
  fieldLaunches: {}, // selected launch site per field
  startMode: 'runway', // 'runway' | 'air' | 'saved' (your saved position: X)
  location: 'waterbeach', // flying field, see src/sim/location.js
  assist: 'as3x',      // 'off' | 'as3x' | 'safe'
  shareScores: true,   // send challenge scores to the online tables (src/net/scores.js)
  challenge: 'none',   // src/game/challenges.js MODES
  challengeLevel: 'normal', // 'easy' | 'normal' | 'hard'
  balloonMinutes: 5,   // balloon burst time limit (2, 5 or 10)
  // FPV
  fpvMount: 'cockpit', // 'cockpit' | 'wing'
  fpvTilt: 4,          // degrees of camera uptilt
  fpvFov: 120,         // horizontal degrees
  fpvShake: true,
  fpvSystem: 'analog', // 'analog' | 'dji' | 'walksnail' | 'hdzero' | 'clear' (src/sim/videoLink.js)
  fpvPower: '25',      // video transmitter, mW
  // Line of sight
  losFov: 80,          // degrees across the screen
  losFovAcross: true,  // (older saves measured it top to bottom: converted on load)
  losZoom: 1,          // 0 off, 1 gentle, 2 strong
  pilotX: 0,
  pilotZ: 0,
  // Graphics (src/world/quality.js); blank = chosen for the device on first run
  graphics: '',          // 'low' | 'medium' | 'high'
  fpsLimit: 0,           // frames a second at most; 0 = no limit (src/view/pacer.js)
  autoSharpness: true,   // fewer pixels while the graphics card can't keep up (src/view/sharpness.js)
  vsync: true,           // draw in step with the screen's refreshes
  viewDistance: '',      // metres as a string, '0' = unlimited
  grassDistance: 'auto', // follows graphics quality until overridden
  treeStyle: 'fluffy',
  sunGlare: true,
  startSpots: {},        // your saved start position per field (main.js savedSpot; X saves it)
  mist: 'seasonal',      // 'seasonal' (spring and autumn mornings) | 'off' | 'light' | 'thick'  (src/world/mist.js)
  ice: 'seasonal',       // on the water: 'seasonal' (January and February, mostly) | 'off' | 'deep' (src/sim/ice.js)
  snow: 'seasonal',      // 'seasonal' (some winter days) | 'off' | 'dusting' | 'lying' | 'light' | 'heavy'  (src/world/snow.js)
  lowCloud: 'seasonal',  // 'seasonal' | 'off' | 'broken' | 'overcast'        // looking into the sun washes the picture out (src/view/glare.js)
  cardsFaceCamera: true, // leafy trees: leaf cards face the camera's position (false: the screen, as before)   // trees and bushes: 'fluffy' (leafy cards, src/world/fluffy.js) | 'classic' (solid)
  scenery: 'built',      // real sites: 'built' (from the site data) | 'google' (photorealistic 3D tiles)
  googleKey: '',         // your Google Maps Platform API key (stays in this browser)
  // Environment
  windSpeed: 3,
  windArrows: false,
  windArrowDensity: 'normal',
  windArrowRange: 'local',
  thermalStrength: 0,
  slopeLift: false,
  windDir: 270,
  turbulence: 0.3,
  timeOfDay: 14,         // hours, local solar time
  dayOfYear: 172,        // time of year (21 Jun): the sun, and the trees and grass
  moon: 'real',          // 'real' (its true place and phase) | 'full' (always full, up all night)
  cloudCover: 0.35,      // 0 clear .. 1 overcast
  godRays: true,
  clouds3d: true,         // High graphics
  clouds3dMedium: false,  // opt in separately on Medium
  cloudType: 'auto',     // src/world/clouds.js CLOUD_TYPES, or 'auto' (changing with the season and day)
  useClock: false,       // follow the computer's clock (time and date) instead
  // AI flyers (src/ml/aiFlyers.js)
  aiFlyers: '0',         // how many, '0'..'6'
  aiAircraft: 'mix',     // 'mix' | 'same' (as yours) | an aircraft id
  aiLabels: true,        // their names over them, and markers at the edge of the screen
  // Misc
  volume: 0.6,
  muted: false,
  showHud: true,
  showStall: false,
  smoke: false,
  propEffects: false,
  wingOverstress: true,
  showLoads: false,
  showPower: false,
  showControlFlow: false,
  // Debugging (src/view/perf.js)
  debugStats: 'off',     // 'off' | 'times' | 'parts'
  debugLod: false,       // colour the levels of detail
  debugPosition: false,  // where the plane and camera are, on the screen
  fullscreen: true,      // phones and tablets: full screen when you press Fly (src/ui/fullscreen.js)
  // Touch screens
  touchControls: 'auto', // 'auto' | 'on' | 'off'
  stickMode: '2',        // '2' = throttle left, '1' = throttle right
  // Multiplayer
  mpName: '',            // set to "Pilot NNN" on first run
  mpRoom: '',
  mpServer: '',          // the relay's wss:// address (no built-in one; invite links carry it)
};

export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && !s.losFovAcross && s.losFov != null) {
      // Line-of-sight FOV used to be top to bottom: the same view across a
      // 16:9 screen.
      const v = (Number(s.losFov) * Math.PI) / 180;
      s.losFov = Math.round((2 * Math.atan(Math.tan(v / 2) * (16 / 9)) * 180) / Math.PI);
      s.losFovAcross = true;
    }
    if (s && 'fpvAnalog' in s) {
      // The video effect used to be only on or off.
      if (s.fpvAnalog === false) s.fpvSystem ??= 'clear';
      delete s.fpvAnalog;
    }
    if (s) return { ...DEFAULT_SETTINGS, ...s };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

// Older profiles saved clouds3d=true even when Medium only drew the sheet.
// Keep that preference for High without enabling the extra passes on Medium.
export function cloudSettingKey(graphics) {
  if (graphics === 'high') return 'clouds3d';
  if (graphics === 'medium') return 'clouds3dMedium';
  return null;
}
