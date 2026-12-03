(() => {
  const ENGINE_SRC = "/compare-engine.js?v=web-r05-v1";
  let enginePromise = null;

  function loadEngine() {
    if (window.BACompare) return Promise.resolve(window.BACompare);
    if (enginePromise) return enginePromise;
    enginePromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = ENGINE_SRC;
      script.async = true;
      script.onload = () => resolve(window.BACompare || null);
      script.onerror = () => reject(new Error("Không tải được Compare Engine."));
      document.head.appendChild(script);
    });
    return enginePromise;
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-compare-select]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    loadEngine()
      .then((engine) => engine?.toggle(button.dataset.compareSelect))
      .catch(() => {
        button.setAttribute("data-compare-error", "true");
      });
  }, true);

  window.BACompareLoader = { load: loadEngine };
  try {
    const selected = JSON.parse(window.localStorage.getItem("ba_compare_selection") || "[]");
    if (Array.isArray(selected) && selected.length) {
      const start = () => loadEngine().catch(() => {});
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
      else start();
    }
  } catch (_) {
    // Storage can be disabled by privacy settings; comparison remains usable for the current page.
  }
})();
