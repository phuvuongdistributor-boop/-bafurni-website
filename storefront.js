(() => {
  const root = document.querySelector("#storefront-root");
  const catalog = window.BAProductCatalog;
  if (!root || !catalog) return;

  const APPROVED_CODES = new Set([
    "TQ05",
    "TQ01",
    "DT1890V2",
    "DT2010V2",
    "TU09K7CK",
    "TU983-3KS",
    "GMG101A-2",
    "BMG101A-2"
  ]);

  const CATEGORY_DEFINITIONS = (window.BA_TAXONOMY?.groups || []).map((group) => ({
    ...group,
    dataSlug: group.slug
  }));

  const CATEGORY_ALIASES = window.BA_TAXONOMY?.aliases || {
    "tu-hoc": "tu-ho-so",
    "tu-hoc-tai-lieu": "tu-ho-so",
    "tu-sat-locker": "tu-locker",
    locker: "tu-locker",
    sofa: "sofa-ghe-cho",
    "truong-hoc": "noi-that-truong-hoc"
  };

  const CATEGORY_BY_SLUG = new Map(CATEGORY_DEFINITIONS.map((item) => [item.slug, item]));
  const APPLICATION_BY_CATEGORY = {
    "ghe-van-phong": "Phù hợp: Văn phòng · Phòng lãnh đạo · Phòng họp",
    "ban-van-phong": "Phù hợp: Nhân viên · Lãnh đạo · Văn phòng dự án",
    "ban-hop": "Phù hợp: Phòng họp · Hội nghị · Đào tạo",
    "tu-ho-so": "Phù hợp: Lưu trữ hồ sơ · Văn phòng · Cơ quan",
    "tu-locker": "Phù hợp: Nhân viên · Trường học · Nhà máy",
    "sofa-ghe-cho": "Phù hợp: Tiếp khách · Khu chờ · Sảnh",
    "noi-that-truong-hoc": "Phù hợp: Lớp học · Phòng giáo viên · Trường học",
    "ke-gia-kho": "Phù hợp: Kho hàng · Nhà máy · Khu lưu trữ"
  };
  const DEFAULT_APPLICATION = "Phù hợp: Văn phòng · Doanh nghiệp · Dự án";
  const text = (value) => String(value == null ? "" : value).trim();
  const html = (value) => text(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
  const normalize = (value) => text(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

  function currentCategorySlug() {
    const params = new URLSearchParams(window.location.search);
    const explicit = text(params.get("cat"));
    const segments = window.location.pathname.split("/").filter(Boolean);
    const routeSlug = segments[0] === "danh-muc" ? segments[1] : "";
    const requested = catalog.slugify(routeSlug || explicit);
    return CATEGORY_ALIASES[requested] || requested;
  }

  function setMeta(selector, attribute, value) {
    const target = document.querySelector(selector);
    if (target) target.setAttribute(attribute, value);
  }

  function setCanonical(url) {
    setMeta('link[rel="canonical"]', "href", url);
    setMeta('meta[property="og:url"]', "content", url);
  }

  function setDescription(description) {
    setMeta('meta[name="description"]', "content", description);
    setMeta('meta[property="og:description"]', "content", description);
  }

  function setRobots(value) {
    setMeta('meta[name="robots"]', "content", value);
  }

  function approvedImage(code) {
    const normalizedCode = text(code).toUpperCase();
    return APPROVED_CODES.has(normalizedCode)
      ? `/assets/products/approved/${encodeURIComponent(normalizedCode)}.webp`
      : "";
  }

  function productImage(row) {
    const approved = approvedImage(row.Code);
    if (approved) return { url: approved, source: "approved_local" };
    const candidate = text(row.Image_URL);
    if (/^https?:\/\//i.test(candidate) && !/\/images\/categories\//i.test(candidate)) {
      return { url: candidate, source: "productdb" };
    }
    return { url: "", source: "missing" };
  }

  function categoryImageMarkup(src, alt) {
    const mobileSrc = text(src).replace(/\.webp$/i, "-800.webp");
    return `<picture><source media="(max-width: 700px)" srcset="${html(mobileSrc)}" /><img src="${html(src)}" alt="${html(alt)}" width="1600" height="1200" loading="lazy" decoding="async" fetchpriority="low" /></picture>`;
  }

  function imageMarkup(row, options = {}) {
    const image = productImage(row);
    const loading = options.eager ? "eager" : "lazy";
    const priority = options.eager ? ' fetchpriority="high"' : "";
    if (!image.url) {
      return `<span class="sf-image-placeholder" data-image-status="missing">Đang cập nhật ảnh ${html(row.Code)}</span>`;
    }
    return `<img src="${html(image.url)}" alt="${html(row.ProductName)} — mã ${html(row.Code)}" width="1200" height="1000" loading="${loading}" decoding="async"${priority} data-product-code="${html(row.Code)}" data-image-source="${image.source}" />`;
  }

  function bindImageFallbacks(scope = document) {
    scope.querySelectorAll("img[data-product-code]").forEach((image) => {
      if (image.dataset.errorBound === "true") return;
      image.dataset.errorBound = "true";
      image.addEventListener("error", () => {
        const placeholder = document.createElement("span");
        placeholder.className = "sf-image-placeholder";
        placeholder.dataset.imageStatus = "load-error";
        placeholder.textContent = `Đang cập nhật ảnh ${image.dataset.productCode || "sản phẩm"}`;
        image.replaceWith(placeholder);
      }, { once: true });
    });
  }

  function detailUrl(row) {
    return `/product-detail.html?code=${encodeURIComponent(text(row.Code))}`;
  }

  function productCard(row, options = {}) {
    const href = detailUrl(row);
    const category = text(row.Category) || text(row.Source_Group).replaceAll("_", " ") || "Sản phẩm";
    const size = text(row.Size) || "Thông số theo cấu hình";
    return `
      <article class="pf-product-card" data-product-code="${html(row.Code)}">
        <a href="${href}" aria-label="Xem ${html(row.ProductName)}">${imageMarkup(row, options)}</a>
        <div>
          <p>${html(row.Code)}</p>
          <h3><a href="${href}">${html(row.ProductName)}</a></h3>
          <span>${html(category)} · ${html(size)}</span>
          <strong>${html(catalog.money(row.SalePrice))}</strong>
          <button class="sf-compare-select" type="button" data-compare-select="${html(row.Code)}" aria-pressed="false">Thêm so sánh</button>
        </div>
      </article>
    `;
  }

  function categoryDefinitionForRow(row) {
    const taxonomySlug = catalog.taxonomyGroup?.(row);
    if (taxonomySlug && CATEGORY_BY_SLUG.has(taxonomySlug)) return CATEGORY_BY_SLUG.get(taxonomySlug);
    const categoryText = normalize([row.ProductName, row.Category, row.SubCategory, row.Source_Group].join(" "));
    if (categoryText.includes("locker")) return CATEGORY_BY_SLUG.get("tu-locker");
    return CATEGORY_DEFINITIONS.find((definition) => catalog.matchesCategory(row, definition.dataSlug))
      || CATEGORY_DEFINITIONS[0];
  }

  function categoryRowScore(row) {
    const approved = APPROVED_CODES.has(text(row.Code).toUpperCase()) ? 100000000 : 0;
    const hasImage = productImage(row).url ? 10000000 : 0;
    const price = Number(row.SalePrice || 0);
    return approved + hasImage + price;
  }

  function rowSearchText(row) {
    return normalize([
      row.Code,
      row.ProductName,
      row.Category,
      row.SubCategory,
      row.Source_Group,
      row.Material,
      catalog.searchText?.(row) || row.Description
    ].join(" "));
  }

  function directValueOptions(rows, field, definition) {
    const counts = new Map();
    rows.forEach((row) => {
      const values = field === "Material"
        ? (window.BA_TAXONOMY?.materialValues?.(row) || [])
        : field === "Size"
          ? [window.BA_TAXONOMY?.sizeBucket?.(row, definition.slug) || "UNKNOWN"]
          : [text(row[field])];
      values.filter((value) => value && value !== "UNKNOWN").forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
    });
    return [...counts.entries()]
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0], "vi"))
      .map(([value, count]) => ({ value, label: value, count }));
  }

  function taxonomySubcategoryOptions(rows, definition) {
    return (definition.subcategories || [])
      .map(([, slug, label]) => ({
        value: slug,
        label,
        count: rows.filter((row) => catalog.matchesSubcategory(row, slug)).length
      }))
      .filter((option) => option.count > 0)
      .sort((first, second) => second.count - first.count || first.label.localeCompare(second.label, "vi"));
  }

  function filterDefinitions(rows, definition, presetOptions = null) {
    const keys = definition.filterKeys || ["function", "material", "size"];
    const definitions = [];
    if (keys.includes("function")) {
      const options = presetOptions?.function || taxonomySubcategoryOptions(rows, definition);
      if (options.length > 1) definitions.push({ key: "function", label: window.BA_TAXONOMY?.filterLabels?.function || "Công năng / phân nhóm nguồn", options });
    }
    if (keys.includes("material")) {
      const options = presetOptions?.material || directValueOptions(rows, "Material", definition);
      if (options.length > 1) definitions.push({ key: "material", label: "Chất liệu", options });
    }
    if (keys.includes("size")) {
      const options = presetOptions?.size || directValueOptions(rows, "Size", definition);
      if (options.length > 1) definitions.push({ key: "size", label: "Kích thước", options });
    }
    // The source contract currently has no trustworthy Brand, Leg_Type or
    // door/compartment field. Those controls are intentionally omitted.
    return definitions;
  }

  function filterValueMatches(row, key, value) {
    if (!value) return true;
    if (key === "function") return catalog.matchesSubcategory(row, value);
    if (key === "material") return (window.BA_TAXONOMY?.materialValues?.(row) || []).includes(value);
    if (key === "size") return window.BA_TAXONOMY?.sizeBucket?.(row, currentCategorySlug()) === value;
    return true;
  }

  function updateCategoryUrl(nextValues) {
    const url = new URL(window.location.href);
    Object.entries(nextValues).forEach(([key, value]) => {
      if (text(value)) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }

  function categoryTaxonomyMarkup(definition, optionRows, filterConfig = []) {
    const groups = CATEGORY_DEFINITIONS.map((item) => {
      const count = Number(item.count || window.BA_TAXONOMY_COUNTS?.[item.slug] || 0);
      return `<a class="sf-taxonomy-link${item.slug === definition.slug ? " is-active" : ""}" href="/danh-muc/${html(item.slug)}"><span>${html(item.name)}</span><strong>${count.toLocaleString("vi-VN")}</strong></a>`;
    }).join("");
    const functionCounts = new Map((filterConfig.find((item) => item.key === "function")?.options || []).map((item) => [item.value, item.count]));
    const subcategories = (definition.subcategories || [])
      .map(([, slug, label]) => {
        const count = functionCounts.has(slug) ? functionCounts.get(slug) : optionRows.filter((row) => catalog.matchesSubcategory(row, slug)).length;
        return count ? `<a href="${html(`/danh-muc/${definition.slug}?function=${encodeURIComponent(slug)}`)}">${html(label)} <span>${count.toLocaleString("vi-VN")}</span></a>` : "";
      })
      .filter(Boolean)
      .join("");
    return `
      <section class="sf-taxonomy-panel" aria-labelledby="taxonomy-panel-title">
        <div class="sf-taxonomy-panel__head">
          <div><p class="sf-kicker">Điều hướng danh mục</p><h2 id="taxonomy-panel-title">Tìm đúng nhóm sản phẩm</h2></div>
          <a class="sf-button sf-button-secondary" href="/category.html">Tất cả sản phẩm · 2.606</a>
        </div>
        <nav class="sf-taxonomy-groups" aria-label="Danh mục sản phẩm">${groups}</nav>
        ${subcategories ? `<div class="sf-subcategory-links"><strong>Danh mục con ${html(definition.name)}</strong><div>${subcategories}</div></div>` : ""}
      </section>
    `;
  }

  function renderCategory(rows) {
    const params = new URLSearchParams(window.location.search);
    const slug = currentCategorySlug();
    const definition = CATEGORY_BY_SLUG.get(slug);
    const isAllCatalog = !definition;
    const initialQuery = text(params.get("q"));
    const searchMode = !definition && Boolean(initialQuery);
    const activeDefinition = definition || {
      slug: "",
      dataSlug: "",
      name: searchMode ? `Kết quả cho “${initialQuery}”` : "Tất cả sản phẩm",
      shortName: "Danh mục sản phẩm",
      description: searchMode
        ? "Tìm theo mã, tên sản phẩm, nhóm sản phẩm hoặc chất liệu trong dữ liệu sản phẩm hiện hữu."
        : "Khám phá các nhóm sản phẩm nội thất chính của BA_Furniture.",
      image: "/assets/category/approved/category-office-desk.webp"
    };

    const canonical = definition
      ? `https://bafurni.com/danh-muc/${definition.slug}`
      : "https://bafurni.com/category.html";
    document.title = `${activeDefinition.name} | BA_Furniture`;
    setCanonical(canonical);
    setDescription(activeDefinition.description);
    setRobots(searchMode ? "noindex, follow" : "index, follow, max-image-preview:large");
    setMeta('meta[property="og:title"]', "content", document.title);
    setMeta('meta[property="og:image"]', "content", `https://bafurni.com${activeDefinition.image}`);

    window.BASiteShell?.setContext({
      pageType: "category",
      source: "bafurni-category",
      categoryName: activeDefinition.name,
      productCategory: definition?.slug || "",
      productCode: "",
      productName: ""
    });

    let baseRows = definition
      ? rows.filter((row) => catalog.matchesCategory(row, definition.dataSlug))
      : rows.slice();
    baseRows = baseRows
      .filter((row) => text(row.Code) && text(row.ProductName))
      .sort((first, second) => categoryRowScore(second) - categoryRowScore(first));

    const optionRows = baseRows;
    const filterConfig = definition ? filterDefinitions(optionRows, activeDefinition, catalog.filterOptions?.()) : [];
    const activeFilterValues = Object.fromEntries(filterConfig.map(({ key }) => [key, text(params.get(key))]));
    const filterMarkup = filterConfig.map(({ key, label, options }) => `
      <label class="sf-filter-field">${html(label)}
        <select data-live-filter="${html(key)}">
          <option value="">Tất cả</option>
          ${options.map((option) => `<option value="${html(option.value)}"${activeFilterValues[key] === option.value ? " selected" : ""}>${html(option.label)} · ${option.count.toLocaleString("vi-VN")}</option>`).join("")}
        </select>
      </label>
    `).join("");

    const viewAllParams = new URLSearchParams(window.location.search);
    viewAllParams.set("view", "all");
    const viewAllHref = `${window.location.pathname}?${viewAllParams.toString()}`;

    root.innerHTML = `
      <div class="sf-container">
        <nav class="sf-breadcrumb" aria-label="Breadcrumb">
          <a href="/">Trang chủ</a><span aria-hidden="true">/</span>
          <a href="/category.html">Sản phẩm</a><span aria-hidden="true">/</span>
          <span aria-current="page">${html(activeDefinition.name)}</span>
        </nav>
        <section class="sf-category-hero" aria-labelledby="category-title">
          <div class="sf-category-copy">
            <p class="sf-kicker">Danh mục BA_Furniture</p>
            <h1 id="category-title">${html(activeDefinition.name)}</h1>
            <p>${html(activeDefinition.description)}</p>
          </div>
          <figure class="sf-category-media">
            ${categoryImageMarkup(activeDefinition.image, activeDefinition.name)}
          </figure>
        </section>
         ${categoryTaxonomyMarkup(activeDefinition, optionRows, filterConfig)}
        <section class="sf-category-content" aria-labelledby="category-products-title">
           <div class="sf-filter-panel" data-filter-panel>
             <div class="sf-filter-panel__head">
               <div><p class="sf-kicker">Bộ lọc live</p><h2>Lọc theo dữ liệu có nguồn</h2></div>
               <button type="button" class="sf-filter-clear" data-clear-filters${filterMarkup ? "" : " hidden"}>Xóa bộ lọc</button>
             </div>
             ${filterMarkup ? `<div class="sf-filter-grid">${filterMarkup}</div>` : `<p class="sf-filter-note">Chưa có thuộc tính nguồn đủ tin cậy để bật bộ lọc cho nhóm này.</p>`}
             <p class="sf-filter-note">Bộ lọc chỉ đọc dữ liệu của danh mục hiện tại; không tải lại toàn bộ ProductDB.</p>
           </div>
          <div class="sf-toolbar">
            <div class="sf-section-head">
              <p class="sf-kicker">Sản phẩm hiện có</p>
              <h2 id="category-products-title">Chọn theo nhu cầu sử dụng</h2>
              <p class="sf-result-copy" data-result-copy></p>
            </div>
            <div class="sf-controls">
              <label>Tìm trong danh mục
                <input type="search" data-category-search value="${html(initialQuery)}" placeholder="Tên hoặc mã sản phẩm" />
              </label>
              <label>Sắp xếp
                <select data-category-sort>
                  <option value="featured">Nổi bật</option>
                  <option value="price-asc">Giá tăng dần</option>
                  <option value="price-desc">Giá giảm dần</option>
                  <option value="name">Tên A–Z</option>
                </select>
              </label>
            </div>
          </div>
          <div class="sf-product-grid" data-product-grid aria-live="polite"></div>
          <div class="sf-browse-controls" data-browse-controls>
            <div class="sf-browse-status" data-browse-status aria-live="polite"></div>
            <div class="sf-browse-actions">
              <button type="button" class="sf-button sf-button-primary" data-load-more>Xem thêm sản phẩm</button>
              <a class="sf-button sf-button-secondary" data-load-all href="${html(viewAllHref)}">Xem tất cả sản phẩm</a>
            </div>
            <div class="sf-product-sentinel" data-browse-sentinel aria-hidden="true"></div>
          </div>
        </section>
      </div>
    `;

    const searchField = root.querySelector("[data-category-search]");
    const sortField = root.querySelector("[data-category-sort]");
    const filterFields = [...root.querySelectorAll("[data-live-filter]")];
    const clearFiltersButton = root.querySelector("[data-clear-filters]");
    const resultCopy = root.querySelector("[data-result-copy]");
    const grid = root.querySelector("[data-product-grid]");
    const browseStatus = root.querySelector("[data-browse-status]");
    const loadMoreButton = root.querySelector("[data-load-more]");
    const loadAllLink = root.querySelector("[data-load-all]");
    const sentinel = root.querySelector("[data-browse-sentinel]");
    const PAGE_SIZE = 48;
    let viewAllRequested = params.get("view") === "all";
    const stateKey = `bafurni:r03:category:${window.location.pathname}:${window.location.search.replace(/([?&])view=all(&|$)/, "$1")}`;
    let visibleRows = [];
    let renderedCount = 0;
    let renderedCodes = new Set();
    let appendInProgress = false;
    let renderVersion = 0;
    let autoLoadTimer = 0;
    const filterState = { ...activeFilterValues };

    const expectedRows = () => catalog.expectedCategoryCount?.() || baseRows.length;
    const hasActiveRefinements = () => Boolean(
      searchField.value.trim()
      || sortField.value !== "featured"
      || Object.values(filterState).some((value) => text(value))
    );

    if (["featured", "price-asc", "price-desc", "name"].includes(text(params.get("sort")))) {
      sortField.value = text(params.get("sort"));
    }

    const nextFrame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));

    function readBrowseState() {
      try {
        const saved = window.sessionStorage.getItem(stateKey);
        return saved ? JSON.parse(saved) : null;
      } catch (_error) {
        return null;
      }
    }

    function saveBrowseState() {
      try {
        window.sessionStorage.setItem(stateKey, JSON.stringify({
          scrollY: window.scrollY,
          renderedCount,
          query: searchField.value,
          sort: sortField.value,
          filters: filterState
        }));
      } catch (_error) {
        // Session storage is a progressive enhancement for back navigation.
      }
    }

    function updateBrowseControls() {
      const total = isAllCatalog || (baseRows.length < expectedRows() && !hasActiveRefinements())
        ? Math.max(visibleRows.length, expectedRows())
        : visibleRows.length;
      const shown = Math.min(renderedCount, total);
      const statusText = `Đang xem ${shown.toLocaleString("vi-VN")}/${total.toLocaleString("vi-VN")} sản phẩm`;
      browseStatus.textContent = statusText;
      resultCopy.textContent = `${total.toLocaleString("vi-VN")} sản phẩm phù hợp · ${statusText.toLowerCase()}.`;
      loadMoreButton.disabled = appendInProgress || shown >= total || total === 0;
      loadMoreButton.hidden = total === 0 || shown >= total;
      loadAllLink.hidden = total === 0 || shown >= total;
      sentinel.hidden = total === 0 || shown >= total;
      window.BA_CATEGORY_QA = {
        ...(window.BA_CATEGORY_QA || {}),
        renderedCount: shown,
        loadedCount: shown,
        visibleCount: total,
        uniqueRenderedCount: renderedCodes.size,
        batchSize: PAGE_SIZE,
        viewAllRequested
      };
    }

    async function appendTo(targetCount) {
      if (appendInProgress) return;
      appendInProgress = true;
      const version = renderVersion;
      let target = Math.min(Math.max(targetCount, PAGE_SIZE), visibleRows.length);
      try {
        if (baseRows.length < expectedRows() && (viewAllRequested || targetCount > baseRows.length)) {
          const allRows = await catalog.loadAllRows();
          baseRows = (definition ? allRows.filter((row) => catalog.matchesCategory(row, definition.dataSlug)) : allRows.slice())
            .filter((row) => text(row.Code) && text(row.ProductName))
            .sort((first, second) => categoryRowScore(second) - categoryRowScore(first));
          visibleRows = getVisibleRows();
          target = viewAllRequested ? visibleRows.length : Math.min(Math.max(targetCount, PAGE_SIZE), visibleRows.length);
        }
        if (isAllCatalog && viewAllRequested && renderedCount < target && version === renderVersion) {
          // Keep the explicit “Xem tất cả” action as one layout transaction. The
          // previous 48-card animation caused dozens of post-input layout shifts
          // while the page grew, even though each individual batch was small.
          const nextRows = visibleRows
            .slice(renderedCount, target)
            .filter((row) => !renderedCodes.has(text(row.Code).toUpperCase()));
          if (nextRows.length) {
            const fragment = document.createRange().createContextualFragment(nextRows.map((row, index) => productCard(row, {
              eager: renderedCount === 0 && index === 0
            })).join(""));
            bindImageFallbacks(fragment);
            grid.append(fragment);
            nextRows.forEach((row) => renderedCodes.add(text(row.Code).toUpperCase()));
          }
          renderedCount = target;
          updateBrowseControls();
          saveBrowseState();
        }
        while (!(isAllCatalog && viewAllRequested) && renderedCount < target && version === renderVersion) {
          const nextCount = Math.min(renderedCount + PAGE_SIZE, target);
          const nextRows = visibleRows
            .slice(renderedCount, nextCount)
          .filter((row) => !renderedCodes.has(text(row.Code).toUpperCase()));
          if (nextRows.length) {
            const fragment = document.createRange().createContextualFragment(nextRows.map((row, index) => productCard(row, {
              eager: renderedCount === 0 && index === 0
            })).join(""));
            bindImageFallbacks(fragment);
            grid.append(fragment);
            nextRows.forEach((row) => renderedCodes.add(text(row.Code).toUpperCase()));
          }
          renderedCount = nextCount;
          updateBrowseControls();
          saveBrowseState();
          if (renderedCount < target) await nextFrame();
        }
      } finally {
        appendInProgress = false;
        updateBrowseControls();
      }
    }

    function getVisibleRows() {
      const query = normalize(searchField.value);
      let visible = baseRows.filter((row) => {
        if (query && !rowSearchText(row).includes(query)) return false;
        return filterConfig.every(({ key }) => filterValueMatches(row, key, filterState[key]));
      });
      if (sortField.value === "price-asc") visible.sort((a, b) => Number(a.SalePrice || 0) - Number(b.SalePrice || 0));
      if (sortField.value === "price-desc") visible.sort((a, b) => Number(b.SalePrice || 0) - Number(a.SalePrice || 0));
      if (sortField.value === "name") visible.sort((a, b) => text(a.ProductName).localeCompare(text(b.ProductName), "vi"));
      return visible;
    }

    async function ensureFullRows() {
      if (baseRows.length >= expectedRows()) return;
      const allRows = await catalog.loadAllRows();
      baseRows = (definition ? allRows.filter((row) => catalog.matchesCategory(row, definition.dataSlug)) : allRows.slice())
        .filter((row) => text(row.Code) && text(row.ProductName))
        .sort((first, second) => categoryRowScore(second) - categoryRowScore(first));
      visibleRows = getVisibleRows();
    }

    function paint(targetCount = PAGE_SIZE, scrollY = 0) {
      renderVersion += 1;
      visibleRows = getVisibleRows();
      renderedCount = 0;
      renderedCodes = new Set();
      grid.innerHTML = visibleRows.length
        ? ""
        : `<div class="sf-empty"><h3>Chưa tìm thấy sản phẩm phù hợp.</h3><p>Thử tìm bằng mã sản phẩm hoặc một từ khóa ngắn hơn.</p></div>`;
      updateBrowseControls();
      const requestedCount = isAllCatalog
        ? (viewAllRequested ? (catalog.expectedCategoryCount?.() || targetCount) : targetCount)
        : (viewAllRequested ? visibleRows.length : targetCount);
      void appendTo(requestedCount).then(() => {
        if (scrollY > 0) {
          void nextFrame().then(() => window.scrollTo({ top: scrollY, behavior: "auto" }));
        }
      });
    }

    loadMoreButton.addEventListener("click", () => {
      window.clearTimeout(autoLoadTimer);
      void appendTo(renderedCount + PAGE_SIZE);
    });
    loadAllLink.addEventListener("click", (event) => {
      event.preventDefault();
      window.clearTimeout(autoLoadTimer);
      viewAllRequested = true;
      updateCategoryUrl({ view: "all" });
      void appendTo(isAllCatalog ? (catalog.expectedCategoryCount?.() || visibleRows.length) : visibleRows.length);
    });
    searchField.addEventListener("input", async () => {
      updateCategoryUrl({ q: searchField.value });
      if (searchField.value.trim()) await catalog.loadSearchIndex?.();
      await ensureFullRows();
      paint();
    });
    sortField.addEventListener("change", async () => {
      updateCategoryUrl({ sort: sortField.value === "featured" ? "" : sortField.value });
      await ensureFullRows();
      paint();
    });
    filterFields.forEach((field) => field.addEventListener("change", async () => {
      filterState[field.dataset.liveFilter] = field.value;
      updateCategoryUrl({ [field.dataset.liveFilter]: field.value });
      await ensureFullRows();
      paint();
    }));
    clearFiltersButton?.addEventListener("click", async () => {
      filterFields.forEach((field) => {
        field.value = "";
        filterState[field.dataset.liveFilter] = "";
      });
      updateCategoryUrl(Object.fromEntries(filterConfig.map(({ key }) => [key, ""])));
      await ensureFullRows();
      paint();
    });
    grid.addEventListener("click", (event) => {
      if (event.target.closest("a[href*='product-detail']")) saveBrowseState();
    });
    window.addEventListener("pagehide", saveBrowseState);
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted) return;
      const saved = readBrowseState();
      const scrollY = Math.max(0, Number(saved?.scrollY) || 0);
      if (scrollY > 0) {
        void nextFrame().then(() => nextFrame()).then(() => window.scrollTo({ top: scrollY, behavior: "auto" }));
      }
    });

    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        window.clearTimeout(autoLoadTimer);
        autoLoadTimer = window.setTimeout(() => {
          void appendTo(renderedCount + PAGE_SIZE);
        }, 1500);
      }, { rootMargin: "800px 0px" });
      observer.observe(sentinel);
    }

    const savedState = readBrowseState();
    if (savedState) {
      if (typeof savedState.query === "string") searchField.value = savedState.query;
      if (["featured", "price-asc", "price-desc", "name"].includes(text(savedState.sort))) sortField.value = savedState.sort;
      Object.entries(savedState.filters || {}).forEach(([key, value]) => {
        if (!(key in filterState)) return;
        filterState[key] = text(value);
        const field = root.querySelector(`[data-live-filter="${CSS.escape(key)}"]`);
        if (field) field.value = filterState[key];
      });
    }
    const requestedCount = viewAllRequested && isAllCatalog
      ? (catalog.expectedCategoryCount?.() || PAGE_SIZE)
      : viewAllRequested
        ? visibleRows.length
      : Math.max(PAGE_SIZE, Number(savedState?.renderedCount) || PAGE_SIZE);
    paint(requestedCount, Number(savedState?.scrollY) || 0);
  }

  function addStructuredProduct(row, image, canonical) {
    const current = document.querySelector('script[data-product-schema="true"]');
    current?.remove();
    const schema = document.createElement("script");
    schema.type = "application/ld+json";
    schema.dataset.productSchema = "true";
    schema.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "Product",
      name: text(row.ProductName),
      sku: text(row.Code),
      description: text(row.Description),
      image: image ? new URL(image, window.location.origin).href : undefined,
      category: text(row.Category),
      url: canonical,
      offers: Number(row.SalePrice || 0) > 0 ? {
        "@type": "Offer",
        priceCurrency: "VND",
        price: Number(row.SalePrice),
        availability: "https://schema.org/InStock",
        url: canonical
      } : undefined
    });
    document.head.appendChild(schema);
  }

  function renderProductNotFound(requestedCode) {
    document.title = "Không tìm thấy sản phẩm | BA_Furniture";
    setRobots("noindex, follow");
    setCanonical("https://bafurni.com/product-detail.html");
    window.BASiteShell?.setContext({
      pageType: "product_detail",
      source: "bafurni-product-detail",
      productCode: requestedCode,
      productName: "",
      productCategory: "",
      categoryName: ""
    });
    root.innerHTML = `
      <section class="sf-error">
        <p class="sf-kicker">Mã sản phẩm chưa hợp lệ</p>
        <h1>Chưa tìm thấy sản phẩm${requestedCode ? ` ${html(requestedCode)}` : ""}.</h1>
        <p>Kiểm tra lại mã sản phẩm hoặc quay về danh mục để tiếp tục khám phá.</p>
        <a class="sf-button sf-button-primary" href="/category.html">Xem danh mục sản phẩm</a>
      </section>
    `;
    window.BA_PRODUCT_DETAIL_QA = {
      requestedCode,
      found: false,
      rowsLoaded: catalog.rows().length,
      status: 404
    };
  }

  function renderProduct(rows) {
    const requestedToken = catalog.routeToken();
    const row = catalog.resolveProduct(requestedToken);
    if (!row) {
      renderProductNotFound(requestedToken);
      return;
    }

    const definition = categoryDefinitionForRow(row);
    const application = APPLICATION_BY_CATEGORY[definition.slug] || DEFAULT_APPLICATION;
    const image = productImage(row);
    const canonical = `https://bafurni.com/product-detail.html?code=${encodeURIComponent(text(row.Code))}`;
    const description = text(row.Description)
      || `${text(row.ProductName)} mã ${text(row.Code)}, thuộc nhóm ${definition.name} tại BA_Furniture.`;
    document.title = `${text(row.ProductName)} (${text(row.Code)}) | BA_Furniture`;
    setDescription(description.slice(0, 160));
    setCanonical(canonical);
    setRobots("index, follow, max-image-preview:large");
    setMeta('meta[property="og:title"]', "content", document.title);
    if (image.url) setMeta('meta[property="og:image"]', "content", new URL(image.url, window.location.origin).href);
    addStructuredProduct(row, image.url, canonical);

    window.BASiteShell?.setContext({
      pageType: "product_detail",
      source: "bafurni-product-detail",
      productCode: row.Code,
      productName: row.ProductName,
      productCategory: definition.slug,
      categoryName: definition.name
    });

    const specifications = [
      ["Mã sản phẩm", row.Code],
      ["Tên sản phẩm", row.ProductName],
      ["Danh mục", row.Category],
      ["Nhóm sản phẩm", row.SubCategory],
      ["Nhóm nguồn", text(row.Source_Group).replaceAll("_", " ")],
      ["Kích thước", row.Size],
      ["Chất liệu", row.Material],
      ["Giá tham khảo", catalog.money(row.SalePrice)],
      ["Tình trạng", "Liên hệ xác nhận"],
      ["Tư vấn cấu hình", "Theo nhu cầu và số lượng"],
      ["Giao hàng", "Theo khu vực và tiến độ dự án"],
      ["Nguồn dữ liệu", row.Source_URL ? "ProductDB hiện hữu" : "BA_Furniture"],
      ["Mã đối chiếu", row.Code]
    ].filter(([, value]) => text(value));

    const related = rows
      .filter((candidate) => text(candidate.Code).toUpperCase() !== text(row.Code).toUpperCase())
      .filter((candidate) => catalog.matchesCategory(candidate, definition.dataSlug))
      .filter((candidate) => productImage(candidate).url)
      .sort((first, second) => categoryRowScore(second) - categoryRowScore(first))
      .slice(0, 4);

    root.innerHTML = `
      <div class="sf-container sf-product-page">
        <nav class="sf-breadcrumb" aria-label="Breadcrumb">
          <a href="/">Trang chủ</a><span aria-hidden="true">/</span>
          <a href="/danh-muc/${html(definition.slug)}">${html(definition.name)}</a><span aria-hidden="true">/</span>
          <span aria-current="page">${html(row.Code)}</span>
        </nav>
        <article class="sf-product-layout">
          <div class="sf-gallery">
            <div class="sf-gallery-main">${imageMarkup(row, { eager: true })}</div>
            <p class="sf-gallery-note">Hình ảnh dùng để nhận diện đúng mã sản phẩm. Màu sắc thực tế có thể thay đổi theo cấu hình vật liệu.</p>
          </div>
          <div class="sf-product-summary">
            <p class="sf-product-code">Mã sản phẩm ${html(row.Code)}</p>
            <h1>${html(row.ProductName)}</h1>
            <p class="sf-product-category">${html(definition.name)} · Tư vấn theo số lượng và yêu cầu triển khai.</p>
            <p class="sf-product-application">${html(application)}</p>
            <p class="sf-price">${html(catalog.money(row.SalePrice))}</p>
            <div class="sf-product-actions">
              <button class="sf-button sf-button-primary" type="button" data-open-wizard>Nhận báo giá</button>
              <a class="sf-button sf-button-secondary" href="tel:0929878666">Gọi 0929.878.666</a>
              <button class="sf-button sf-button-secondary sf-compare-select" type="button" data-compare-select="${html(row.Code)}" aria-pressed="false">Thêm so sánh</button>
            </div>
            <section class="sf-specs" aria-labelledby="spec-title">
              <h2 id="spec-title">Thông tin sản phẩm</h2>
              <dl class="sf-spec-list">
                ${specifications.map(([label, value]) => `<div class="sf-spec-row"><dt>${html(label)}</dt><dd>${html(value)}</dd></div>`).join("")}
              </dl>
            </section>
            <section class="sf-description" aria-labelledby="description-title">
              <h2 id="description-title">Mô tả sản phẩm</h2>
              <p class="sf-product-description">${html(description)}</p>
            </section>
            <p class="sf-origin-note">Thông tin được đọc từ ProductDB hiện hữu ở chế độ chỉ đọc. BA_Furniture sẽ xác nhận cấu hình, tồn kho và báo giá tại thời điểm tư vấn.</p>
          </div>
        </article>
        ${related.length ? `
          <section class="sf-related" aria-labelledby="related-title">
            <div class="sf-section-head">
              <p class="sf-kicker">Cùng nhóm sản phẩm</p>
              <h2 id="related-title">Sản phẩm liên quan</h2>
            </div>
            <div class="sf-product-grid">${related.map(productCard).join("")}</div>
          </section>
        ` : ""}
      </div>
    `;
    bindImageFallbacks(root);

    window.BA_PRODUCT_DETAIL_QA = {
      requestedCode: requestedToken,
      found: true,
      resolvedCode: text(row.Code),
      resolvedName: text(row.ProductName),
      rowsLoaded: rows.length,
      image: image.url,
      imageSource: image.source,
      categoryRoute: `/danh-muc/${definition.slug}`,
      specificationCount: specifications.length,
      relatedCount: related.length,
      leadContext: {
        source_page: document.querySelector('#quote-form [name="source_page"]')?.value,
        product_code: document.querySelector('#quote-form [name="product_code"]')?.value,
        product_name: document.querySelector('#quote-form [name="product_name"]')?.value
      }
    };
  }

  async function boot() {
    try {
      let rows = await catalog.load();
      if (new URLSearchParams(window.location.search).get("q")) {
        await catalog.loadSearchIndex?.();
        if (catalog.expectedCategoryCount?.() > rows.length) rows = await catalog.loadAllRows();
      }
      const mode = document.body.dataset.pageType;
      if (mode !== "product_detail") {
        const params = new URLSearchParams(window.location.search);
        const hasFilterState = ["sort", "function", "material", "size"].some((key) => params.get(key));
        if (hasFilterState && catalog.expectedCategoryCount?.() > rows.length) rows = await catalog.loadAllRows();
      }
      if (mode === "product_detail") renderProduct(rows);
      else renderCategory(rows);
      document.documentElement.dataset.storefront = "ready";
    } catch (error) {
      console.error("BAFurniture storefront failed to load", error);
      root.innerHTML = `
        <section class="sf-error">
          <p class="sf-kicker">BA_Furniture</p>
          <h1>Chưa thể tải dữ liệu sản phẩm.</h1>
          <p>Vui lòng tải lại trang hoặc gọi 0929.878.666 để được hỗ trợ.</p>
        </section>
      `;
      document.documentElement.dataset.storefront = "error";
    }
  }

  boot();
})();
