// Where the high scores are kept: the server in server/ (its Cloudflare
// Worker), as wss://. Only in the published game: a local copy or the tests
// use the one set under Menu → Multiplayer → Advanced, if any, so they don't
// put scores in the real tables. (Multiplayer itself has no built-in server.)
export const SCORE_SERVER = import.meta.env?.VITE_SCORE_SERVER || (import.meta.env?.PROD ? 'wss://rc-flight-sim.jon-sole.workers.dev' : '');
