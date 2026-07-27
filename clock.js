(() => {
  const SYNC_MS = 15000;
  let offsetMs = 0;

  function pad(n) {
    return String(n).padStart(2, "0");
  }

  function formatUtc(ms) {
    const d = new Date(ms);
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }

  function serverNow() {
    return Date.now() + offsetMs;
  }

  function paint() {
    const formatted = formatUtc(serverNow());
    const iso = new Date(serverNow()).toISOString();
    document.querySelectorAll("[data-server-clock]").forEach((el) => {
      el.textContent = formatted;
      if (el.tagName === "TIME") el.setAttribute("datetime", iso);
    });
  }

  async function sync() {
    try {
      const sent = Date.now();
      const res = await fetch("/api/time", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      const received = Date.now();
      offsetMs = data.now + (received - sent) / 2 - received;
      paint();
    } catch {
      // keep ticking on local UTC until the server is reachable
    }
  }

  function start() {
    paint();
    setInterval(paint, 250);
    sync();
    setInterval(sync, SYNC_MS);
  }

  window.GKS_ServerClock = {
    now: serverNow,
    format: formatUtc,
    sync,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
