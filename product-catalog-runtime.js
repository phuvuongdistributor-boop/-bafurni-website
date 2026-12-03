(() => {
  const VERSION = "web-r04-3-v1";
  const DATA_ROOT = "/data/web-r02/";
  const TAXONOMY_ROOT = "/data/web-r04-2/";
  const DETAIL_ROOT = "/data/web-r04-2/";
  const CATEGORY_FILES = {
    all: `${TAXONOMY_ROOT}product-category-all-first.js`,
    "ghe-van-phong": `${TAXONOMY_ROOT}product-category-ghe-van-phong-first.js`,
    "ban-van-phong": `${TAXONOMY_ROOT}product-category-ban-van-phong-first.js`,
    "ban-hop": `${TAXONOMY_ROOT}product-category-ban-hop-first.js`,
    "tu-ho-so": `${TAXONOMY_ROOT}product-category-tu-ho-so-first.js`,
    "tu-locker": `${TAXONOMY_ROOT}product-category-tu-locker-first.js`,
    "sofa-ghe-cho": `${TAXONOMY_ROOT}product-category-sofa-ghe-cho-first.js`,
    "noi-that-truong-hoc": `${TAXONOMY_ROOT}product-category-noi-that-truong-hoc-first.js`,
    "ke-gia-kho": `${TAXONOMY_ROOT}product-category-ke-gia-kho-first.js`,
    "noi-that-cong-cong-cong-trinh": `${TAXONOMY_ROOT}product-category-noi-that-cong-cong-cong-trinh-first.js`,
    "noi-that-y-te": `${TAXONOMY_ROOT}product-category-noi-that-y-te-first.js`,
    "noi-that-gia-dinh-gia-dung": `${TAXONOMY_ROOT}product-category-noi-that-gia-dinh-gia-dung-first.js`,
    "vach-phu-kien": `${TAXONOMY_ROOT}product-category-vach-phu-kien-first.js`
  };
  const FULL_CATEGORY_FILES = {
    all: `${TAXONOMY_ROOT}product-category-all.js`,
    "ghe-van-phong": `${TAXONOMY_ROOT}product-category-ghe-van-phong.js`,
    "ban-van-phong": `${TAXONOMY_ROOT}product-category-ban-van-phong.js`,
    "ban-hop": `${TAXONOMY_ROOT}product-category-ban-hop.js`,
    "tu-ho-so": `${TAXONOMY_ROOT}product-category-tu-ho-so.js`,
    "tu-locker": `${TAXONOMY_ROOT}product-category-tu-locker.js`,
    "sofa-ghe-cho": `${TAXONOMY_ROOT}product-category-sofa-ghe-cho.js`,
    "noi-that-truong-hoc": `${TAXONOMY_ROOT}product-category-noi-that-truong-hoc.js`,
    "ke-gia-kho": `${TAXONOMY_ROOT}product-category-ke-gia-kho.js`,
    "noi-that-cong-cong-cong-trinh": `${TAXONOMY_ROOT}product-category-noi-that-cong-cong-cong-trinh.js`,
    "noi-that-y-te": `${TAXONOMY_ROOT}product-category-noi-that-y-te.js`,
    "noi-that-gia-dinh-gia-dung": `${TAXONOMY_ROOT}product-category-noi-that-gia-dinh-gia-dung.js`,
    "vach-phu-kien": `${TAXONOMY_ROOT}product-category-vach-phu-kien.js`
  };
  const CATEGORY_ALIASES = {
    "tu-hoc": "tu-ho-so",
    "tu-hoc-tai-lieu": "tu-ho-so",
    locker: "tu-locker",
    sofa: "sofa-ghe-cho",
    "truong-hoc": "noi-that-truong-hoc"
  };
  const loadedFiles = new Set();
  let loadPromise = null;
  let searchPromise = null;
  let allRowsPromise = null;

  function clean(value) {
    return String(value == null ? "" : value).trim();
  }

  function slugify(value) {
    return clean(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "san-pham";
  }

  function searchableText(row) {
    return slugify([
      row.Code,
      row.ProductName,
      row.Category,
      row.SubCategory,
      row.Source_Group,
      row.Material
    ].join(" ")).replace(/-/g, " ");
  }

  function normalizeCategorySlug(slug) {
    const value = slugify(slug || "ghe-van-phong");
    return CATEGORY_ALIASES[value] || value;
  }

  function rowGroup(row) {
    return clean(row.Source_Group).toUpperCase();
  }

  function rowSubCategory(row) {
    return clean(row.SubCategory).toUpperCase();
  }

  function rowCategory(row) {
    return clean(row.Category).toUpperCase();
  }

  function matchesCategory(row, requestedSlug) {
    const taxonomy = window.BA_TAXONOMY;
    if (taxonomy?.classifyRow) {
      const normalized = taxonomy.aliases?.[requestedSlug] || requestedSlug;
      if (taxonomy.groupBySlug?.has(normalized)) return taxonomy.classifyRow(row) === normalized;
    }
    const slug = requestedSlug === "tu-ho-so" ? "tu-hoc" : requestedSlug;
    const group = rowGroup(row);
    const subCategory = rowSubCategory(row);
    const category = rowCategory(row);
    const text = searchableText(row);
    if (slug === "ghe-van-phong") return group === "GHE_VAN_PHONG";
    if (slug === "ban-van-phong") return group === "BAN_VAN_PHONG" || group === "BAN_MAY_TINH";
    if (slug === "ban-hop") return group === "BAN_HOP" || subCategory === "MEETING_TABLE";
    if (slug === "locker") return subCategory === "LOCKER" || /\blocker\b/.test(text);
    if (slug === "tu-hoc") return subCategory !== "LOCKER" && ["TU_VAN_PHONG", "HOC_TU_PHU_GO", "HOC_SAT"].includes(group);
    if (slug === "sofa") return group === "SOFA" || category === "SOFA VĂN PHÒNG";
    if (slug === "truong-hoc") return group === "NOI_THAT_TRUONG_HOC";
    if (slug === "ke-gia-kho") return group === "GIA_KE_SAT" || category === "KỆ";
    return false;
  }

  function matchesSubcategory(row, requestedSlug) {
    const slug = slugify(requestedSlug);
    if (!slug) return true;
    const corrected = window.BA_TAXONOMY?.matchesSubcategory?.(row, slug);
    if (corrected !== null && corrected !== undefined) return corrected;
    const group = rowGroup(row);
    const subCategory = rowSubCategory(row);
    const text = searchableText(row);
    const patterns = {
      "ghe-giam-doc": /\b(ghe )?(giam doc|lanh dao)\b/,
      "ghe-truong-phong": /\b(truong phong|leader|quan ly)\b/,
      "ghe-luoi": /\bghe luoi\b|\bluoi\b/,
      "ghe-chan-quy": /\bchan quy\b/,
      "ghe-da": /\bghe da\b|\bda that\b|\bda cao cap\b/,
      "ghe-training": /\b(training|dao tao)\b/,
      "ghe-gap": /\bghe gap\b/,
      "ghe-hoi-truong": /\bhoi truong\b/,
      "ghe-phong-hop": /\b(ghe phong hop|phong hop)\b/,
      "ghe-bar": /\bbar\b/,
      "ghe-cafe": /\bcafe\b/,
      "ghe-xoay": /\bghe xoay\b|\bxoay\b/,
      "ban-nhan-vien": /\bban nhan vien\b/,
      "ban-truong-phong": /\bban (truong phong|quan ly)\b/,
      "ban-giam-doc": /\bban giam doc\b/,
      "ban-cum-module": /\b(cum ban|module)\b/,
      "ban-may-tinh": /\bban may tinh\b/,
      "ban-dao-tao": /\b(dao tao|training)\b/,
      "ban-gap": /\bban gap\b/,
      "ban-le-tan": /\ble tan\b/,
      "ban-lam-viec": /\bban lam viec\b/,
      "ban-hop-lon": /\bban hop\b/,
      "ban-hop-nho": /\bban hop\b/,
      "ban-hop-oval": /\b(oval|elip)\b/,
      "ban-hop-module": /\b(module|cum)\b/,
      "ban-hoi-truong": /\bhoi truong\b/,
      "tu-go-van-phong": /\btu go\b|\btu van phong\b/,
      "tu-tai-lieu": /\btu tai lieu\b/,
      "tu-ho-so": /\btu (ho so|tai lieu)\b/,
      "hoc-di-dong": /\bhoc (di dong|tai lieu|sat)\b/,
      "hoc-sat": /\bhoc sat\b/,
      "tu-thap": /\btu thap\b/,
      "tu-ao-van-phong": /\btu ao\b|\bwardrobe\b/,
      "tu-sat": /\btu sat\b/,
      "tu-locker": /\blocker\b/,
      "tu-sat-van-phong": /\btu sat\b/,
      "tu-locker-dien-thoai": /\blocker\b.*\bdien thoai\b/,
      "tu-cong-cu": /\btu cong cu\b/,
      "tu-sat-quan-ao": /\btu sat\b.*\bquan ao\b/,
      "tu-mam-non": /\btu mam non\b/,
      "sofa-van-phong": /\bsofa van phong\b|\bsofa\b/,
      "bo-sofa-goc": /\bsofa goc\b/,
      "bo-ghe-sofa": /\bbo ghe sofa\b/,
      "ban-sofa": /\bban sofa\b/,
      "sofa-sanh": /\bsofa\b.*\bsanh\b|\bsanh\b.*\bsofa\b/,
      "ghe-cho": /\bghe cho\b|\bbang cho\b/,
      "ban-hoc-sinh": /\bban (ghe )?hoc sinh\b/,
      "ghe-hoc-sinh": /\bghe hoc sinh\b/,
      "ban-giao-vien": /\bban giao vien\b/,
      "ban-ghe-lop-hoc": /\bban ghe (hoc sinh|lop hoc)\b/,
      "noi-that-thu-vien": /\bthu vien\b/,
      "noi-that-mam-non": /\bmam non\b/,
      "tu-ke-truong-hoc": /\btu (mam non|truong hoc)\b/,
      "ke-sat": /\bke sat\b/,
      "gia-kho": /\bgia kho\b|\bke kho\b/,
      "ke-luu-tru": /\bke (luu tru|tai lieu|sat)\b/,
      "ke-trung-bay": /\bke trung bay\b/,
      "noi-that-cong-trinh": /\bcong trinh\b/,
      "noi-that-hoi-truong": /\bhoi truong\b/,
      "buc-phat-bieu": /\bbuc phat bieu\b/,
      "ghe-cong-cong": /\bcong cong\b/,
      "ban-ghe-an-cong-nghiep": /\bban ghe an cong nghiep\b/,
      "hang-muc-theo-ban-ve": /\bban ve\b/,
      "giuong-y-te": /\bgiuong y te\b/,
      "ban-kham-benh": /\bban kham benh\b/,
      "tu-thuoc-y-te": /\btu thuoc\b|\by te\b/,
      "xe-day-y-te": /\bxe day y te\b/,
      "noi-that-phong-y-te": /\bphong y te\b/,
      "noi-that-gia-dinh": /\bnoi that gia dinh\b/,
      "san-pham-gia-dung": /\bsan pham gia dung\b/,
      "giuong": /\bgiuong\b/,
      "sofa-gia-dinh": /\bsofa gia dinh\b/,
      "vach-van-phong": /\bvach van phong\b/,
      "phu-kien-noi-that": /\bphu kien\b/,
      "linh-kien-thay-the": /\blinh kien\b/
    };
    if (slug === "ban-may-tinh") return group === "BAN_MAY_TINH" || patterns[slug].test(text);
    if (slug === "tu-locker") return subCategory === "LOCKER" || patterns[slug].test(text);
    if (slug === "tu-sat") return subCategory === "STEEL_CABINET" || patterns[slug].test(text);
    if (slug === "ban-hoi-truong") return subCategory === "BAN_HOI_TRUONG" || patterns[slug].test(text);
    if (slug === "ban-hoc-sinh") return subCategory === "BAN_HOC_SINH" || patterns[slug].test(text);
    if (slug === "ghe-hoc-sinh") return subCategory === "GHE_HOC_SINH" || patterns[slug].test(text);
    if (slug === "ke-sat" || slug === "gia-kho" || slug === "ke-luu-tru") {
      return subCategory === "STEEL_SHELVING" || patterns[slug].test(text);
    }
    return patterns[slug] ? patterns[slug].test(text) : true;
  }

  function money(value) {
    const amount = Number(value || 0);
    if (!Number.isFinite(amount) || amount <= 0) return "Liên hệ báo giá";
    return amount.toLocaleString("vi-VN") + "đ";
  }

  function detailUrl(row) {
    return `/san-pham/${slugify(`${row.Code || "sp"}-${row.ProductName || "san-pham"}`)}`;
  }

  function uniqueRows() {
    const source = Array.isArray(window.BA_PRODUCT_ROWS) ? window.BA_PRODUCT_ROWS : [];
    const seen = new Set();
    return source.filter((row) => {
      const code = clean(row && row.Code).toUpperCase();
      if (!code || !clean(row.ProductName) || seen.has(code)) return false;
      seen.add(code);
      return true;
    });
  }

  function routeToken(url = window.location) {
    const params = new URLSearchParams(url.search || "");
    const codeParam = clean(params.get("code"));
    if (codeParam) return slugify(codeParam);
    const parts = String(url.pathname || "").split("/").filter(Boolean);
    const tail = parts[parts.length - 1] || "";
    return tail && tail !== "product-detail.html" ? slugify(decodeURIComponent(tail)) : "";
  }

  function requestedCategorySlug(url = window.location) {
    const params = new URLSearchParams(url.search || "");
    const parts = String(url.pathname || "").split("/").filter(Boolean);
    const routeSlug = parts[0] === "danh-muc" ? parts[1] : "";
    const requested = slugify(routeSlug || params.get("cat") || "all");
    if (requested === "san-pham" || requested === "all") return "all";
    return CATEGORY_ALIASES[requested] || requested;
  }

  function resolveProduct(token = routeToken()) {
    const requested = slugify(token);
    if (!requested) return null;
    return uniqueRows()
      .slice()
      .sort((a, b) => slugify(b.Code).length - slugify(a.Code).length)
      .find((row) => {
        const code = slugify(row.Code);
        const full = slugify(`${row.Code}-${row.ProductName}`);
        return requested === code || requested === full || requested.startsWith(`${code}-`);
      }) || null;
  }

  function productsForCategory(categorySlug, subcategorySlug = "", limit = 8) {
    const rows = uniqueRows().filter((row) => matchesCategory(row, categorySlug));
    const filtered = subcategorySlug ? rows.filter((row) => matchesSubcategory(row, subcategorySlug)) : rows;
    return filtered
      .filter((row) => /^https?:\/\//i.test(clean(row.Image_URL)))
      .sort((a, b) => {
        const priceOrder = Number(b.SalePrice || 0) - Number(a.SalePrice || 0);
        return priceOrder || clean(a.Code).localeCompare(clean(b.Code), "vi");
      })
      .slice(0, limit);
  }

  function toCard(row) {
    return {
      code: clean(row.Code),
      name: clean(row.ProductName),
      image: clean(row.Image_URL),
      price: money(row.SalePrice),
      href: detailUrl(row)
    };
  }

  function preloadRouteData() {
    const detailCode = routeToken();
    const href = document.body?.dataset.pageType === "product_detail"
      ? (detailCode === "tq05" ? `${DETAIL_ROOT}product-detail-tq05.js` : `${TAXONOMY_ROOT}product-detail-index.js`)
      : CATEGORY_FILES[requestedCategorySlug()] || CATEGORY_FILES.all;
    const preloadHref = `${href}?v=${VERSION}`;
    if (document.head.querySelector(`link[rel="preload"][href="${preloadHref}"]`)) return;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "script";
    link.href = preloadHref;
    link.dataset.baProductdbPreload = "true";
    document.head.appendChild(link);
  }

  function loadScript(file) {
    if (loadedFiles.has(file)) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `${file}${file.includes("?") ? "&" : "?"}v=${VERSION}`;
      script.async = true;
      script.dataset.baProductdbFile = file;
      script.onload = () => {
        loadedFiles.add(file);
        resolve();
      };
      script.onerror = () => reject(new Error(`Cannot load ${file}`));
      document.head.appendChild(script);
    });
  }

  async function loadCategory() {
    const categorySlug = requestedCategorySlug();
    const file = CATEGORY_FILES[categorySlug] || CATEGORY_FILES.all;
    await loadScript(file);
    const payload = window.BA_PRODUCT_CATEGORY_DATA;
    if (!payload || !Array.isArray(payload.rows)) throw new Error(`Invalid category index: ${categorySlug}`);
    window.BA_PRODUCT_ROWS = payload.rows;
    window.BA_PRODUCT_FILTER_OPTIONS = payload.filterOptions || null;
    const rows = uniqueRows();
    window.BA_PRODUCT_CATALOG_QA = {
      mode: "category-shard",
      categorySlug,
      rowsLoaded: rows.length,
      expectedRows: payload.totalCount || payload.rowCount,
      bundleIntegrity: rows.every((row) => clean(row.Code) && clean(row.ProductName)),
      partial: rows.length < (payload.totalCount || payload.rowCount),
      dataFilesLoaded: loadedFiles.size,
      sourceFiles: [file]
    };
    return rows;
  }

  async function loadAllRows() {
    if (!allRowsPromise) {
      const categorySlug = requestedCategorySlug();
      const fullFile = FULL_CATEGORY_FILES[categorySlug] || FULL_CATEGORY_FILES.all;
      allRowsPromise = loadScript(fullFile).then(() => {
        const payload = window.BA_PRODUCT_CATEGORY_DATA;
        if (!payload || !Array.isArray(payload.rows)) throw new Error("Full category listing is unavailable");
        window.BA_PRODUCT_ROWS = payload.rows;
        window.BA_PRODUCT_FILTER_OPTIONS = null;
        const rows = uniqueRows();
        window.BA_PRODUCT_CATALOG_QA = {
          ...(window.BA_PRODUCT_CATALOG_QA || {}),
          mode: "category-shard",
          categorySlug,
          rowsLoaded: rows.length,
          expectedRows: payload.rowCount,
          bundleIntegrity: rows.length === payload.rowCount && rows.every((row) => clean(row.Code) && clean(row.ProductName)),
          partial: false,
          dataFilesLoaded: loadedFiles.size,
          sourceFiles: [CATEGORY_FILES[categorySlug] || CATEGORY_FILES.all, fullFile]
        };
        return rows;
      });
    }
    return allRowsPromise;
  }

  function expectedCategoryCount() {
    return Number(window.BA_PRODUCT_CATALOG_QA?.expectedRows || uniqueRows().length);
  }

  async function loadSearchIndex() {
    if (!searchPromise) {
      searchPromise = loadScript(`${TAXONOMY_ROOT}product-search-index.js`).then(() => {
        const index = window.BA_PRODUCT_SEARCH_INDEX;
        if (!index || !index.entries) throw new Error("Product search index is unavailable");
        return index;
      });
    }
    return searchPromise;
  }

  function searchText(row) {
    const description = window.BA_PRODUCT_SEARCH_INDEX?.entries?.[clean(row.Code).toUpperCase()]?.description || "";
    return [row.Code, row.ProductName, row.Category, row.SubCategory, row.Source_Group, row.Material, description].join(" ");
  }

  async function loadDetail() {
    const requested = routeToken();
    if (requested === "tq05") {
      const file = `${DETAIL_ROOT}product-detail-tq05.js`;
      await loadScript(file);
      const fastPath = window.BA_PRODUCT_DETAIL_FAST_PATH;
      if (!fastPath || !Array.isArray(fastPath.rows)) throw new Error("TQ05 detail fast path is unavailable");
      window.BA_PRODUCT_ROWS = fastPath.rows;
      const unique = uniqueRows();
      window.BA_PRODUCT_CATALOG_QA = {
        mode: "detail-fast-path",
        requestedCode: fastPath.code,
        rowsLoaded: unique.length,
        expectedRows: unique.length,
        bundleIntegrity: unique.some((row) => clean(row.Code).toUpperCase() === "TQ05"),
        dataFilesLoaded: loadedFiles.size,
        sourceFiles: [file]
      };
      return unique;
    }
    await loadScript(`${TAXONOMY_ROOT}product-detail-index.js`);
    const index = window.BA_PRODUCT_DETAIL_INDEX;
    if (!index || !Array.isArray(index.products)) throw new Error("Product detail index is unavailable");
    const tuple = index.products.find((item) => requested === slugify(item[0]) || requested.startsWith(`${slugify(item[0])}-`));
    const entry = tuple ? {
      code: tuple[0],
      shard: index.shards[tuple[1]],
      category: index.categories[tuple[2]],
      categoryIndex: tuple[2]
    } : null;
    if (!entry) throw new Error(`Product code is not indexed: ${requested}`);
    const firstCategoryShardIndex = index.firstShardByCategory?.[entry.categoryIndex];
    const firstCategoryShardValue = Number.isInteger(firstCategoryShardIndex) ? index.shards[firstCategoryShardIndex] : "";
    const firstCategoryShard = firstCategoryShardValue
      ? (firstCategoryShardValue.startsWith("/") ? firstCategoryShardValue : `${DETAIL_ROOT}${firstCategoryShardValue}`)
      : "";
    const detailShard = entry.shard.startsWith("/") ? entry.shard : `${DETAIL_ROOT}${entry.shard}`;
    const files = [...new Set([detailShard, firstCategoryShard].filter(Boolean))];
    await Promise.all(files.map(loadScript));
    const rows = files.flatMap((file) => {
      const match = file.match(/product-detail-shard-(\d+)\.js/);
      return match ? (window.BA_PRODUCT_DETAIL_SHARDS?.[match[1]] || []) : [];
    });
    window.BA_PRODUCT_ROWS = rows;
    const unique = uniqueRows();
    window.BA_PRODUCT_CATALOG_QA = {
      mode: "detail-shard",
      requestedCode: entry.code,
      rowsLoaded: unique.length,
      expectedRows: unique.length,
      bundleIntegrity: unique.some((row) => clean(row.Code).toUpperCase() === clean(entry.code).toUpperCase()),
      dataFilesLoaded: loadedFiles.size,
      sourceFiles: [`${TAXONOMY_ROOT}product-detail-index.js`, ...files]
    };
    return unique;
  }

  async function load() {
    if (loadPromise) return loadPromise;
    loadPromise = document.body?.dataset.pageType === "product_detail" ? loadDetail() : loadCategory();
    return loadPromise;
  }

  window.BAProductCatalog = {
    load,
    loadAllRows,
    expectedCategoryCount,
    loadSearchIndex,
    searchText,
    rows: uniqueRows,
    filterOptions: () => window.BA_PRODUCT_FILTER_OPTIONS || null,
    routeToken,
    resolveProduct,
    productsForCategory,
    matchesCategory,
    matchesSubcategory,
    taxonomyGroup: (row) => window.BA_TAXONOMY?.classifyRow?.(row) || "",
    normalizeCategorySlug,
    slugify,
    money,
    detailUrl,
    toCard
  };
  preloadRouteData();
})();
