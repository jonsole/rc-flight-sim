/** A time in seconds as "1:23.4". */
export function formatTime(s) {
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
