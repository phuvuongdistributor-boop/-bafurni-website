(() => {
  const STORAGE_KEY = "ba_compare_selection";
  const REPLACE_KEY = "ba_compare_replace_target";
  const MAX_PRODUCTS = 4;
  const UNKNOWN = "UNKNOWN";
  const text = (value) => String(value == null ? "" : value).trim();
  const escapeHtml = (value) => text(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[character]));
  const normalizeCode = (value) => text(value).toUpperCase();
  const displayValue = (value) => {
    if (value === UNKNOWN || value == null || value === "") return "Chưa có thông tin";
    if (Array.isArray(value)) return value.length ? value.join(", ") : "Chưa có thông tin";
    if (typeof value === "object") {
      const width = value.widthMm === UNKNOWN ? "?" : value.widthMm;
      const depth = value.depthMm === UNKNOWN ? "?" : value.depthMm;
      const height = value.heightMm === UNKNOWN ? "?" : value.heightMm;
      if (value.widthMm !== UNKNOWN || value.depthMm !== UNKNOWN || value.heightMm !== UNKNOWN) return `W${width} × D${depth} × H${height} mm`;
      return "Chưa có thông tin";
    }
    return text(value);
  };
  const compareValue = (value) => {
    if (value === UNKNOWN || value == null || value === "") return UNKNOWN;
    if (Array.isArray(value)) return value.map((item) => text(item).toLowerCase()).sort().join("|") || UNKNOWN;
    if (typeof value === "object") return JSON.stringify(value);
    return text(value).toLowerCase();
  };
  const formatPrice = (value) => value === UNKNOWN ? "Chưa có thông tin" : `${Number(value).toLocaleString("vi-VN")} đ`;
  const isKnown = (value) => value !== UNKNOWN && value !== "" && value != null;

  const state = {
    codes: [],
    records: new Map(),
    rejected: [],
    message: ""
  };

  function readCodes(value) {
    if (Array.isArray(value)) return value;
    if (typeof value === "string") return value.split(",");
    return [];
  }

  function queryCodes() {
    const params = new URLSearchParams(window.location.search);
    return [...params.getAll("sku"), ...readCodes(params.get("compare"))]
      .flatMap((value) => text(value).split(","))
      .map(normalizeCode)
      .filter(Boolean);
  }

  function storedCodes() {
    try {
      return readCodes(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]"));
    } catch (_) {
      return [];
    }
  }

  function uniqueCodes(codes) {
    return [...new Set(codes.map(normalizeCode).filter(Boolean))].slice(0, MAX_PRODUCTS);
  }

  function saveCodes() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.codes));
    } catch (_) {
      // The current-page selection still works when localStorage is unavailable.
    }
  }

  function recordUrl(code) {
    return `/data/web-r05/compare/${encodeURIComponent(normalizeCode(code))}.js?v=web-r05-v1`;
  }

  async function loadRecord(code) {
    const normalized = normalizeCode(code);
    if (state.records.has(normalized)) return state.records.get(normalized);
    const response = await fetch(recordUrl(normalized), { cache: "force-cache" });
    if (!response.ok) throw new Error(`Không tìm thấy SKU ${normalized}.`);
    const source = await response.text();
    const marker = "window.BA_COMPARE_RECORD = ";
    if (!source.startsWith(marker)) throw new Error(`Compare record không hợp lệ cho ${normalized}.`);
    const record = JSON.parse(source.slice(marker.length).replace(/;\s*$/, ""));
    state.records.set(normalized, record);
    return record;
  }

  function compatible(first, second) {
    if (!first?.compatibility || !second?.compatibility) return false;
    if (first.compatibility.domain === UNKNOWN || first.compatibility.domain !== second.compatibility.domain) return false;
    const keys = new Set(first.compatibility.keys || []);
    return (second.compatibility.keys || []).some((key) => keys.has(key));
  }

  function compareHref(codes = state.codes) {
    const query = codes.map((code) => `sku=${encodeURIComponent(code)}`).join("&");
    return `/compare.html${query ? `?${query}` : ""}`;
  }

  function announce(message) {
    state.message = message || "";
    const targets = document.querySelectorAll("[data-compare-status]");
    targets.forEach((target) => { target.textContent = state.message; });
  }

  function selectedRecordList() {
    return state.codes.map((code) => state.records.get(code)).filter(Boolean);
  }

  function compareButtonLabel(code) {
    return state.codes.includes(normalizeCode(code)) ? "Đã chọn" : "Thêm so sánh";
  }

  function updateSelectionButtons() {
    document.querySelectorAll("[data-compare-select]").forEach((button) => {
      const selected = state.codes.includes(normalizeCode(button.dataset.compareSelect));
      button.setAttribute("aria-pressed", String(selected));
      button.classList.toggle("is-selected", selected);
      button.textContent = compareButtonLabel(button.dataset.compareSelect);
      button.disabled = !selected && state.codes.length >= MAX_PRODUCTS;
      button.title = button.disabled ? "Đã chọn tối đa 4 sản phẩm" : "";
    });
  }

  function renderBar() {
    let bar = document.querySelector("[data-compare-bar]");
    if (!bar) {
      bar = document.createElement("aside");
      bar.className = "ba-compare-bar";
      bar.dataset.compareBar = "";
      bar.setAttribute("aria-label", "Thanh so sánh sản phẩm");
      document.body.appendChild(bar);
    }
    const records = selectedRecordList();
    if (!records.length) {
      bar.hidden = true;
      document.body.classList.remove("has-compare-bar");
      updateSelectionButtons();
      return;
    }
    bar.hidden = false;
    document.body.classList.add("has-compare-bar");
    const canCompare = records.length >= 2;
    bar.innerHTML = `
      <div class="ba-compare-bar__inner">
        <div class="ba-compare-bar__summary"><strong>So sánh sản phẩm</strong><span>${records.length}/${MAX_PRODUCTS} đã chọn</span></div>
        <div class="ba-compare-bar__items">
          ${records.map((record) => `
            <div class="ba-compare-chip">
              ${record.image !== UNKNOWN ? `<img src="${escapeHtml(record.image)}" alt="" width="42" height="42" loading="lazy" />` : "<span class=\"ba-compare-chip__missing\">?</span>"}
              <span>${escapeHtml(record.sku)}</span>
              <button type="button" data-compare-remove="${escapeHtml(record.sku)}" aria-label="Bỏ ${escapeHtml(record.sku)}">×</button>
            </div>
          `).join("")}
        </div>
        <div class="ba-compare-bar__actions">
          <a class="ba-compare-action ba-compare-action--primary${canCompare ? "" : " is-disabled"}" href="${canCompare ? compareHref() : "#"}"${canCompare ? "" : ' aria-disabled="true"'}>So sánh</a>
          <button class="ba-compare-action" type="button" data-compare-clear>Xóa tất cả</button>
        </div>
        <p class="ba-compare-status" data-compare-status aria-live="polite">${escapeHtml(state.message || (canCompare ? "" : "Chọn thêm 1 sản phẩm cùng công năng để so sánh."))}</p>
      </div>
    `;
    updateSelectionButtons();
  }

  function tableRows(records) {
    const rows = [
      ["Mã sản phẩm", "sku"],
      ["Tên sản phẩm", "name"],
      ["Nhóm công năng", "functions"],
      ["Thương hiệu", "brand"],
      ["Kích thước chuẩn hóa", "dimensionsMm"],
      ["Kích thước nguồn", "sizeRaw"],
      ["Nhóm kích thước", "sizeBucket"],
      ["Chất liệu", "material"],
      ["Giá tham khảo", "price"],
      ["Kiểu chân", "legType"],
      ["Số cánh", "doorCount"],
      ["Số ngăn", "compartmentCount"]
    ];
    return rows.map(([label, key]) => {
      const values = records.map((record) => {
        if (key === "functions") return record.functions;
        if (key === "price") return record.price;
        if (key === "legType" || key === "doorCount" || key === "compartmentCount") return record.attributes?.[key] || UNKNOWN;
        return record[key];
      });
      const different = new Set(values.map(compareValue)).size > 1;
      return { label, key, values, different };
    });
  }

  function renderComparePage() {
    const root = document.querySelector("#compare-root");
    if (!root) return;
    const records = selectedRecordList();
    const rows = tableRows(records);
    const onlyDifferences = document.querySelector("[data-compare-only-differences]")?.checked || false;
    const visibleRows = onlyDifferences ? rows.filter((row) => row.different) : rows;
    const rejected = state.rejected.length
      ? `<div class="ba-compare-alert" role="status">${state.rejected.map((item) => `<p>${escapeHtml(item.code)}: ${escapeHtml(item.reason)}</p>`).join("")}</div>`
      : "";
    if (records.length < 2) {
      root.innerHTML = `
        <section class="ba-compare-empty">
          <p class="sf-kicker">Compare</p>
          <h1>Chọn ít nhất 2 sản phẩm để so sánh</h1>
          <p>Chọn các sản phẩm cùng nhóm công năng từ danh mục. Website chỉ cho phép so sánh khi dữ liệu tương thích đã được xác minh.</p>
          ${rejected}
          <a class="sf-button sf-button-primary" href="/category.html">Mở danh mục sản phẩm</a>
        </section>
      `;
      return;
    }
    root.innerHTML = `
      <section class="ba-compare-head">
        <div><p class="sf-kicker">Compare</p><h1>Đối chiếu sản phẩm</h1><p>Chỉ hiển thị dữ liệu đã có trong nguồn xác minh. Giá là giá tham khảo; thông tin thiếu được ghi rõ.</p></div>
        <div class="ba-compare-tools">
          <label><input type="checkbox" data-compare-only-differences${onlyDifferences ? " checked" : ""} /> Chỉ xem điểm khác biệt</label>
          <button class="sf-button sf-button-secondary" type="button" data-compare-copy>Chia sẻ URL</button>
          <span class="ba-compare-status" data-compare-status aria-live="polite">${escapeHtml(state.message)}</span>
        </div>
      </section>
      ${rejected}
      <section class="ba-compare-products" aria-label="Sản phẩm đang so sánh">
        ${records.map((record) => `
          <article class="ba-compare-product">
            <div class="ba-compare-product__image">${record.image !== UNKNOWN ? `<img src="${escapeHtml(record.image)}" alt="${escapeHtml(record.name)}" width="600" height="600" loading="eager" />` : `<span>Chưa có ảnh</span>`}</div>
            <p class="ba-compare-product__code">${escapeHtml(record.sku)}</p>
            <h2>${escapeHtml(record.name)}</h2>
            <div class="ba-compare-product__actions">
              <a href="/product-detail.html?code=${encodeURIComponent(record.sku)}">Xem chi tiết</a>
              <button type="button" data-compare-replace="${escapeHtml(record.sku)}">Thay sản phẩm</button>
              <button type="button" data-compare-remove="${escapeHtml(record.sku)}">Bỏ sản phẩm</button>
              <button type="button" data-compare-quote="${escapeHtml(record.sku)}">Liên hệ báo giá</button>
            </div>
          </article>
        `).join("")}
      </section>
      <div class="ba-compare-table-wrap">
        <table class="ba-compare-table">
          <thead><tr><th scope="col">Thuộc tính</th>${records.map((record) => `<th scope="col">${escapeHtml(record.sku)}</th>`).join("")}</tr></thead>
          <tbody>
            ${visibleRows.map((row) => `<tr class="${row.different ? "is-different" : ""}"><th scope="row">${escapeHtml(row.label)}</th>${row.values.map((value) => `<td>${escapeHtml(row.key === "price" ? formatPrice(value) : displayValue(value))}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>
      </div>
      ${visibleRows.length === 0 ? `<p class="ba-compare-no-diff">Không có thuộc tính khác nhau trong dữ liệu đã xác minh.</p>` : ""}
      <p class="ba-compare-note">BA_Furniture không tự xếp hạng sản phẩm nào tốt hơn khi chưa có tiêu chí và dữ liệu xác minh tương ứng.</p>
    `;
  }

  async function syncCodes(requested) {
    state.codes = [];
    state.rejected = [];
    state.records.clear();
    for (const code of uniqueCodes(requested)) {
      try {
        const record = await loadRecord(code);
        if (state.codes.length && !state.codes.every((selected) => compatible(state.records.get(selected), record))) {
          state.rejected.push({ code, reason: "Không cùng nhóm công năng tương thích với sản phẩm đang chọn." });
          continue;
        }
        state.codes.push(record.sku);
      } catch (_) {
        state.rejected.push({ code, reason: "SKU không còn tồn tại hoặc chưa có Compare Data." });
      }
    }
    saveCodes();
  }

  async function toggle(code) {
    const normalized = normalizeCode(code);
    if (!normalized) return;
    if (state.codes.includes(normalized)) {
      state.codes = state.codes.filter((item) => item !== normalized);
      saveCodes();
      state.message = "";
      renderBar();
      if (document.querySelector("#compare-root")) renderComparePage();
      return;
    }
    if (state.codes.length >= MAX_PRODUCTS) {
      announce("Bạn chỉ có thể chọn tối đa 4 sản phẩm.");
      return;
    }
    const replaceTarget = window.localStorage.getItem(REPLACE_KEY);
    if (replaceTarget) {
      state.codes = state.codes.filter((item) => item !== normalizeCode(replaceTarget));
      window.localStorage.removeItem(REPLACE_KEY);
    }
    try {
      const record = await loadRecord(normalized);
      const current = selectedRecordList();
      if (current.length && !current.every((selected) => compatible(selected, record))) {
        announce("Sản phẩm này không cùng công năng tương thích với lựa chọn hiện tại.");
        renderBar();
        return;
      }
      state.codes.push(record.sku);
      state.message = "";
      saveCodes();
      renderBar();
      if (document.querySelector("#compare-root")) renderComparePage();
    } catch (_) {
      announce("Không tìm thấy Compare Data cho SKU này.");
    }
  }

  function remove(code) {
    state.codes = state.codes.filter((item) => item !== normalizeCode(code));
    saveCodes();
    renderBar();
    if (document.querySelector("#compare-root")) renderComparePage();
  }

  function clear() {
    state.codes = [];
    state.records.clear();
    state.rejected = [];
    saveCodes();
    renderBar();
    if (document.querySelector("#compare-root")) renderComparePage();
  }

  function copyUrl() {
    const url = new URL(compareHref(), window.location.origin).href;
    navigator.clipboard?.writeText(url).then(() => announce("Đã sao chép URL so sánh.")).catch(() => announce(url));
  }

  function quote(code) {
    const record = state.records.get(normalizeCode(code));
    if (!record) return;
    window.BASiteShell?.setContext({ pageType: "compare", source: "bafurni-compare", productCode: record.sku, productName: record.name, productCategory: record.categorySlug, categoryName: record.taxonomyGroup });
    document.querySelector("[data-open-wizard]")?.click();
  }

  function replace(code) {
    const record = state.records.get(normalizeCode(code));
    if (!record) return;
    try { window.localStorage.setItem(REPLACE_KEY, record.sku); } catch (_) {}
    window.location.href = record.categorySlug !== UNKNOWN ? `/danh-muc/${encodeURIComponent(record.categorySlug)}` : "/category.html";
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const removeButton = event.target.closest?.("[data-compare-remove]");
      if (removeButton) { event.preventDefault(); remove(removeButton.dataset.compareRemove); return; }
      const clearButton = event.target.closest?.("[data-compare-clear]");
      if (clearButton) { event.preventDefault(); clear(); return; }
      const copyButton = event.target.closest?.("[data-compare-copy]");
      if (copyButton) { event.preventDefault(); copyUrl(); return; }
      const quoteButton = event.target.closest?.("[data-compare-quote]");
      if (quoteButton) { event.preventDefault(); quote(quoteButton.dataset.compareQuote); return; }
      const replaceButton = event.target.closest?.("[data-compare-replace]");
      if (replaceButton) { event.preventDefault(); replace(replaceButton.dataset.compareReplace); return; }
      const onlyDifferences = event.target.closest?.("[data-compare-only-differences]");
      if (onlyDifferences) window.requestAnimationFrame(renderComparePage);
    });
  }

  async function init() {
    const query = queryCodes();
    const requested = document.body.dataset.pageType === "compare" && query.length ? query : storedCodes();
    if (requested.length) await syncCodes(requested);
    renderBar();
    if (document.querySelector("#compare-root")) renderComparePage();
  }

  window.BACompare = { toggle, remove, clear, loadRecord, getState: () => ({ codes: [...state.codes], records: selectedRecordList() }) };
  bindEvents();
  init().catch(() => announce("Compare chưa sẵn sàng. Vui lòng thử lại."));
})();
