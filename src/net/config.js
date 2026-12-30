// Where the high scores are kept: the address of the server in server/ (its
// Cloudflare Worker), as wss://. Empty: the one set under Menu → Multiplayer
// → Advanced, if any.
export const SCORE_SERVER = import.meta.env?.VITE_SCORE_SERVER || '';
