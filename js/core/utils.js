function esc(str) {
    return String(str ?? "").replace(/[&<>"']/g, m => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

function fmt(n) {
    return Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

let idFallbackCounter = 0;

function uid(prefix) {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return `${prefix}-${globalThis.crypto.randomUUID()}`;
    }
    idFallbackCounter += 1;
    return `${prefix}-${Date.now().toString(36).toUpperCase()}-${idFallbackCounter.toString(36).toUpperCase()}`;
  }

function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

function nowTimestamp() {
    const d = new Date();
    const date = d.toISOString().slice(0, 10);
    const time = d.toTimeString().slice(0, 5);
    return `${date} ${time}`;
  }

function addOneMonth(dateStr) {
    if (!dateStr) return todayStr();
    const d = new Date(dateStr + "T00:00:00");
    if (isNaN(d)) return todayStr();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
  }

export { esc, fmt, uid, todayStr, nowTimestamp, addOneMonth };
