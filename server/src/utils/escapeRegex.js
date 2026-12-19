/** Escape user input before using it inside a RegExp (prevents regex injection / ReDoS). */
module.exports = function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};
