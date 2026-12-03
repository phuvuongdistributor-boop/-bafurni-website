(() => {
  if (window.BA_TAXONOMY) return;

  const groups = [
    {
      id: "OFFICE_CHAIR",
      slug: "ghe-van-phong",
      name: "Ghế văn phòng",
      shortName: "Ghế",
      description: "Ghế làm việc, ghế lãnh đạo, ghế lưới và ghế phòng họp.",
      image: "/assets/category/approved/category-office-chair.webp",
      filterKeys: ["function", "leg", "material", "brand"],
      subcategories: [
        ["EXECUTIVE_CHAIR", "ghe-giam-doc", "Ghế giám đốc"],
        ["MANAGER_CHAIR", "ghe-truong-phong", "Ghế trưởng phòng / leader"],
        ["MESH_CHAIR", "ghe-luoi", "Ghế lưới"],
        ["LEATHER_CHAIR", "ghe-da", "Ghế da"],
        ["SWIVEL_CHAIR", "ghe-xoay", "Ghế xoay"],
        ["VISITOR_CHAIR", "ghe-chan-quy", "Ghế chân quỳ"],
        ["MEETING_CHAIR", "ghe-phong-hop", "Ghế phòng họp"],
        ["TRAINING_CHAIR", "ghe-training", "Ghế training"],
        ["FOLDING_CHAIR", "ghe-gap", "Ghế gấp"],
        ["HALL_CHAIR", "ghe-hoi-truong", "Ghế hội trường"],
        ["BAR_CHAIR", "ghe-bar", "Ghế bar"],
        ["CAFE_CHAIR", "ghe-cafe", "Ghế cafe"]
      ]
    },
    {
      id: "OFFICE_DESK",
      slug: "ban-van-phong",
      name: "Bàn văn phòng",
      shortName: "Bàn",
      description: "Bàn nhân viên, bàn quản lý, bàn cụm, bàn máy tính và quầy lễ tân.",
      image: "/assets/category/approved/category-office-desk.webp",
      filterKeys: ["function", "size", "material", "leg"],
      subcategories: [
        ["STAFF_DESK", "ban-nhan-vien", "Bàn nhân viên"],
        ["MANAGER_DESK", "ban-truong-phong", "Bàn trưởng phòng / quản lý"],
        ["EXECUTIVE_DESK", "ban-giam-doc", "Bàn giám đốc"],
        ["WORKSTATION_DESK", "ban-cum-module", "Bàn cụm / module"],
        ["COMPUTER_DESK", "ban-may-tinh", "Bàn máy tính"],
        ["FOLDING_DESK", "ban-gap", "Bàn gấp"],
        ["TRAINING_DESK", "ban-dao-tao", "Bàn đào tạo"],
        ["RECEPTION_DESK", "ban-le-tan", "Bàn lễ tân"]
      ]
    },
    {
      id: "MEETING_TABLE",
      slug: "ban-hop",
      name: "Bàn họp",
      shortName: "Bàn họp",
      description: "Bàn họp nhiều quy mô cho phòng trao đổi, đào tạo và điều hành.",
      image: "/assets/category/approved/category-meeting-table.webp",
      filterKeys: ["function", "size", "material", "leg"],
      subcategories: [
        ["SMALL_MEETING_TABLE", "ban-hop-nho", "Bàn họp nhỏ"],
        ["LARGE_MEETING_TABLE", "ban-hop-lon", "Bàn họp lớn"],
        ["OVAL_MEETING_TABLE", "ban-hop-oval", "Bàn họp oval"],
        ["MODULE_MEETING_TABLE", "ban-hop-module", "Bàn họp module"],
        ["HALL_TABLE", "ban-hoi-truong", "Bàn hội trường"]
      ]
    },
    {
      id: "CABINET_STORAGE",
      slug: "tu-ho-so",
      name: "Tủ và hộc tài liệu",
      shortName: "Tủ và hộc",
      description: "Tủ hồ sơ, tủ tài liệu, hộc di động và giải pháp lưu trữ.",
      image: "/assets/category/approved/category-cabinet-pedestal.webp",
      filterKeys: ["function", "material", "size", "door"],
      subcategories: [
        ["WOOD_CABINET", "tu-go-van-phong", "Tủ gỗ văn phòng"],
        ["FILE_CABINET", "tu-ho-so", "Tủ hồ sơ"],
        ["DOCUMENT_CABINET", "tu-tai-lieu", "Tủ tài liệu"],
        ["MOBILE_PEDESTAL", "hoc-di-dong", "Hộc di động"],
        ["STEEL_PEDESTAL", "hoc-sat", "Hộc sắt"],
        ["LOW_CABINET", "tu-thap", "Tủ thấp"],
        ["WARDROBE_OFFICE", "tu-ao-van-phong", "Tủ áo văn phòng"]
      ]
    },
    {
      id: "LOCKER_STEEL",
      slug: "tu-locker",
      name: "Tủ sắt và locker",
      shortName: "Locker",
      description: "Tủ locker, tủ sắt quần áo, tủ công cụ và tủ chuyên dụng.",
      image: "/assets/category/approved/category-locker.webp",
      filterKeys: ["function", "material", "size", "door"],
      subcategories: [
        ["STEEL_CABINET", "tu-sat-van-phong", "Tủ sắt văn phòng"],
        ["STEEL_LOCKER", "tu-locker", "Tủ locker"],
        ["PHONE_LOCKER", "tu-locker-dien-thoai", "Tủ locker điện thoại"],
        ["TOOL_CABINET", "tu-cong-cu", "Tủ công cụ"],
        ["STEEL_WARDROBE", "tu-sat-quan-ao", "Tủ sắt quần áo"],
        ["KINDERGARTEN_CABINET", "tu-mam-non", "Tủ mầm non"],
        ["CUSTOM_STEEL_CABINET", "tu-sat-gia-cong", "Tủ sắt gia công"]
      ]
    },
    {
      id: "SOFA_WAITING",
      slug: "sofa-ghe-cho",
      name: "Sofa và ghế chờ",
      shortName: "Sofa",
      description: "Sofa văn phòng, ghế sảnh và khu vực chờ.",
      image: "/assets/category/approved/category-sofa-waiting.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["OFFICE_SOFA", "sofa-van-phong", "Sofa văn phòng"],
        ["CORNER_SOFA", "bo-sofa-goc", "Bộ sofa góc"],
        ["SOFA_SET", "bo-ghe-sofa", "Bộ ghế sofa"],
        ["WAITING_CHAIR", "ghe-cho", "Ghế chờ"],
        ["LOBBY_SOFA", "sofa-sanh", "Sofa sảnh"],
        ["SOFA_TABLE", "ban-sofa", "Bàn sofa"]
      ]
    },
    {
      id: "SCHOOL_FURNITURE",
      slug: "noi-that-truong-hoc",
      name: "Nội thất trường học",
      shortName: "Trường học",
      description: "Bàn ghế học sinh, bàn giáo viên và nội thất đồng bộ cho giáo dục.",
      image: "/assets/category/approved/category-school.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["STUDENT_DESK", "ban-hoc-sinh", "Bàn học sinh"],
        ["STUDENT_CHAIR", "ghe-hoc-sinh", "Ghế học sinh"],
        ["TEACHER_DESK", "ban-giao-vien", "Bàn giáo viên"],
        ["CLASSROOM_SET", "ban-ghe-lop-hoc", "Bàn ghế lớp học"],
        ["LIBRARY_FURNITURE", "noi-that-thu-vien", "Nội thất thư viện"],
        ["KINDERGARTEN_FURNITURE", "noi-that-mam-non", "Nội thất mầm non"],
        ["SCHOOL_STORAGE", "tu-ke-truong-hoc", "Tủ / kệ trường học"]
      ]
    },
    {
      id: "SHELVING_RACK",
      slug: "ke-gia-kho",
      name: "Kệ và giá kho",
      shortName: "Kệ và giá kho",
      description: "Kệ sắt, giá kho và hệ thống lưu trữ cho vận hành.",
      image: "/assets/category/approved/category-storage-rack.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["STEEL_SHELVING", "ke-sat", "Kệ sắt"],
        ["WAREHOUSE_RACK", "gia-kho", "Giá kho"],
        ["DISPLAY_SHELF", "ke-trung-bay", "Kệ trưng bày"],
        ["ARCHIVE_SHELF", "ke-luu-tru", "Kệ lưu trữ hồ sơ"]
      ]
    },
    {
      id: "PUBLIC_PROJECT",
      slug: "noi-that-cong-cong-cong-trinh",
      name: "Nội thất công cộng và công trình",
      shortName: "Công trình",
      description: "Hội trường, bục phát biểu, ghế công cộng và hạng mục theo bản vẽ.",
      image: "/assets/category/approved/category-school.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["PROJECT_FURNITURE", "noi-that-cong-trinh", "Nội thất công trình"],
        ["AUDITORIUM_FURNITURE", "noi-that-hoi-truong", "Nội thất hội trường"],
        ["PODIUM", "buc-phat-bieu", "Bục phát biểu"],
        ["PUBLIC_SEATING", "ghe-cong-cong", "Ghế khu công cộng"],
        ["CANTEEN_FURNITURE", "ban-ghe-an-cong-nghiep", "Bàn ghế ăn công nghiệp"],
        ["CONSTRUCTION_CUSTOM", "hang-muc-theo-ban-ve", "Hạng mục theo bản vẽ"]
      ]
    },
    {
      id: "MEDICAL_FURNITURE",
      slug: "noi-that-y-te",
      name: "Nội thất y tế",
      shortName: "Y tế",
      description: "Giường y tế, bàn khám, tủ thuốc, xe đẩy và nội thất phòng y tế.",
      image: "/assets/category/approved/category-cabinet-pedestal.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["MEDICAL_BED", "giuong-y-te", "Giường y tế"],
        ["EXAM_TABLE", "ban-kham-benh", "Bàn khám bệnh"],
        ["MEDICAL_CABINET", "tu-thuoc-y-te", "Tủ thuốc / tủ y tế"],
        ["MEDICAL_TROLLEY", "xe-day-y-te", "Xe đẩy y tế"],
        ["CLINIC_FURNITURE", "noi-that-phong-y-te", "Nội thất phòng y tế"]
      ]
    },
    {
      id: "HOME_UTILITY",
      slug: "noi-that-gia-dinh-gia-dung",
      name: "Nội thất gia đình và gia dụng",
      shortName: "Gia đình",
      description: "Nội thất gia đình, gia dụng và các sản phẩm dùng trong nhà.",
      image: "/assets/category/approved/category-office-desk.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["HOME_FURNITURE", "noi-that-gia-dinh", "Nội thất gia đình"],
        ["HOME_UTILITY_PRODUCT", "san-pham-gia-dung", "Sản phẩm gia dụng"],
        ["BED", "giuong", "Giường"],
        ["HOME_SOFA", "sofa-gia-dinh", "Sofa gia đình"]
      ]
    },
    {
      id: "PARTITION_ACCESSORY",
      slug: "vach-phu-kien",
      name: "Vách và phụ kiện",
      shortName: "Vách và phụ kiện",
      description: "Vách văn phòng, phụ kiện nội thất và linh kiện thay thế.",
      image: "/assets/category/approved/category-office-desk.webp",
      filterKeys: ["function", "material", "size", "brand"],
      subcategories: [
        ["OFFICE_PARTITION", "vach-van-phong", "Vách văn phòng"],
        ["ACCESSORY", "phu-kien-noi-that", "Phụ kiện nội thất"],
        ["SPARE_PART", "linh-kien-thay-the", "Linh kiện / chi tiết thay thế"]
      ]
    }
  ];

  const groupBySlug = new Map(groups.map((group) => [group.slug, group]));
  const aliases = {
    "tu-hoc": "tu-ho-so",
    "tu-hoc-tai-lieu": "tu-ho-so",
    "tu-sat-locker": "tu-locker",
    locker: "tu-locker",
    sofa: "sofa-ghe-cho",
    "truong-hoc": "noi-that-truong-hoc"
  };

  function clean(value) {
    return String(value == null ? "" : value).trim();
  }

  function upper(value) {
    return clean(value).toUpperCase();
  }

  function searchable(row) {
    return [row.ProductName, row.Category, row.SubCategory, row.Source_Group, row.Description, row.Material, row.Size]
      .map(clean)
      .join(" ")
      .replaceAll("_", " ")
      .replaceAll("-", " ")
      .toUpperCase();
  }

  function parseDimensions(value) {
    const raw = clean(value);
    if (!raw || /thiết kế theo yêu cầu|tính theo m²/i.test(raw)) return null;
    const numbers = [...raw.matchAll(/(\d+(?:[.,]\d+)?)/g)].map((match) => Number(match[1].replace(",", ".")));
    if (numbers.length < 3 || numbers.slice(0, 3).some((number) => !Number.isFinite(number) || number <= 0)) return null;
    const unit = /cm\b/i.test(raw) && !/mm\b/i.test(raw) ? 10 : 1;
    return { widthMm: Math.round(numbers[0] * unit), depthMm: Math.round(numbers[1] * unit), heightMm: Math.round(numbers[2] * unit), raw };
  }

  function sizeBucket(row, groupSlug) {
    const dimensions = parseDimensions(row?.Size);
    if (!dimensions) return "UNKNOWN";
    const width = dimensions.widthMm;
    if (groupSlug === "ghe-van-phong") {
      if (width <= 500) return "Gọn";
      if (width <= 650) return "Tiêu chuẩn";
      return "Rộng";
    }
    if (["ban-van-phong", "ban-hop"].includes(groupSlug)) {
      if (width <= 1200) return "Nhỏ";
      if (width <= 1800) return "Trung bình";
      return "Lớn";
    }
    if (["tu-ho-so", "tu-locker"].includes(groupSlug)) {
      if (width <= 900) return "Gọn";
      if (width <= 1200) return "Tiêu chuẩn";
      return "Lớn";
    }
    if (width <= 1000) return "Nhỏ";
    if (width <= 1600) return "Trung bình";
    return "Lớn";
  }

  function materialValues(row) {
    const raw = clean(row?.Material);
    if (!raw) return [];
    const value = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
    const values = [];
    const add = (label) => { if (!values.includes(label)) values.push(label); };
    if (value.includes("melamine")) add("Gỗ công nghiệp Melamine");
    if (value.includes("laminate")) add("Gỗ công nghiệp Laminate");
    if (value.includes("veneer")) add("Gỗ Veneer");
    if (value.includes("pu")) add("Gỗ công nghiệp PU");
    if (!values.some((item) => item.startsWith("Gỗ công nghiệp ") || item === "Gỗ Veneer") && (value.includes("go cn") || value.includes("go cong nghiep"))) add("Gỗ công nghiệp khác");
    if (value.includes("go tu nhien")) add("Gỗ tự nhiên");
    if (!values.some((item) => item.startsWith("Gỗ ")) && value.includes("go")) add("Gỗ khác");
    if (value.includes("da")) add("Da");
    if (value.includes("pvc")) add("PVC");
    if (value.includes("vai")) add("Vải");
    if (value.includes("luoi")) add("Lưới");
    if (value.includes("inox")) add("Inox");
    else if (/(sat|thep|kim loai)/.test(value)) add("Sắt/thép/kim loại");
    if (value.includes("nhua")) add("Nhựa");
    if (value.includes("kinh")) add("Kính");
    return values;
  }

  // This is the recovered source-backed taxonomy rule. It uses existing
  // Category/SubCategory/Source_Group values only; it does not invent fields.
  function classifyRow(row) {
    const category = upper(row.Category);
    const subcategory = upper(row.SubCategory);
    const source = upper(row.Source_Group);
    const text = searchable(row);
    if (source === "NOI_THAT_TRUONG_HOC" || category === "TRUONG_HOC" || subcategory === "NOI_THAT_TRUONG_HOC") return "noi-that-truong-hoc";
    if (source === "NOI_THAT_Y_TE" || category === "Y_TE" || ["GIUONG_Y_TE", "BAN_KHAM_BENH", "NOI_THAT_Y_TE", "XE_AY_Y_TE"].includes(subcategory)) return "noi-that-y-te";
    if (source === "NOI_THAT_CONG_TRINH" || category === "CONG_TRINH" || ["SAN_PHAM_CONG_TRINH", "BUC_PHAT_BIEU", "BUC_TUONG", "BAN_HOI_TRUONG", "GHE_HOI_TRUONG"].includes(subcategory)) return "noi-that-cong-cong-cong-trinh";
    if (source === "VACH_VAN_PHONG" || category === "VÁCH" || subcategory === "OFFICE_PARTITION") return "vach-phu-kien";
    if (source === "SOFA" || category === "SOFA VĂN PHÒNG" || ["BAN_SOFA", "BO_SOFA_GOC", "BO_GHE_SOFA", "GHE_SOFA"].includes(subcategory)) return "sofa-ghe-cho";
    if (source === "GIA_KE_SAT" || category === "KỆ" || ["STEEL_SHELVING", "KE"].includes(subcategory)) return "ke-gia-kho";
    if (source === "BAN_HOP" || subcategory === "MEETING_TABLE") return "ban-hop";
    if (source === "BAN_VAN_PHONG" || source === "BAN_MAY_TINH" || ["OFFICE_DESK", "COMPUTER_DESK"].includes(subcategory)) return "ban-van-phong";
    if (["TỦ GIA CÔNG", "TỦ GIA CÔNG 2"].includes(source) || subcategory === "TỦ GIA CÔNG") return "tu-locker";
    if (source === "NOI_THAT_GIA_DINH" || source === "NOI_THAT_GIA_DUNG" || ["GIA_DINH", "GIA_DUNG"].includes(category) || ["NOI_THAT_GIA_INH", "SAN_PHAM_GIA_DUNG", "GIUONG", "BAN", "GHE"].includes(subcategory)) return "noi-that-gia-dinh-gia-dung";
    if (["LOCKER", "STEEL_LOCKER", "STEEL_PHONE_LOCKER", "STEEL_TOOL_CABINET", "STEEL_WARDROBE", "STEEL_CABINET_KINDERGARTEN"].includes(subcategory) || /\bLOCKER\b/.test(text)) return "tu-locker";
    if (source === "GHE_VAN_PHONG" || source === "GHE_NHAP" || ["OFFICE_CHAIR", "GHE_GAP", "GHE_HOI_TRUONG", "GHE_AU"].includes(subcategory) || category === "GHẾ") return "ghe-van-phong";
    if (["TU_VAN_PHONG", "HOC_TU_PHU_GO", "HOC_SAT", "TỦ GIA CÔNG", "TỦ GIA CÔNG 2"].includes(source) || ["TỦ", "HỘC"].includes(category) || ["WOOD_CABINET", "WOOD_PEDESTAL", "STEEL_CABINET", "STEEL_PEDESTAL", "STEEL_WARDROBE", "STEEL_CABINET_KINDERGARTEN", "TU", "TỦ GIA CÔNG"].includes(subcategory)) return "tu-ho-so";
    return "";
  }

  // Returns null for legacy subcategories whose historical matcher remains
  // valid. A boolean result means R04.1 has an explicit evidence-backed rule.
  function matchesSubcategory(row, slug) {
    const folded = searchable(row).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
    const subcategory = upper(row?.SubCategory).replaceAll("_", " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const source = upper(row?.Source_Group).replaceAll("_", " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (slug === "ban-hop-nho") return classifyRow(row) === "ban-hop" && ["Nhỏ", "Trung bình"].includes(sizeBucket(row, "ban-hop"));
    if (slug === "ban-hop-lon") return classifyRow(row) === "ban-hop" && sizeBucket(row, "ban-hop") === "Lớn";
    if (slug === "ghe-phong-hop") return subcategory === "OFFICE CHAIR" && /phong hop|ghe hop/.test(folded);
    if (slug === "ghe-gap") return subcategory === "GHE GAP" || /ghe gap/.test(folded);
    if (slug === "ghe-cho") return ["WAITING CHAIR", "GHE CHO"].includes(subcategory) || /ghe cho|bang cho/.test(folded);
    if (slug === "tu-go-van-phong") return subcategory === "WOOD CABINET";
    if (slug === "tu-sat-gia-cong") return source === "TU GIA CONG" || source === "TU GIA CONG 2" || subcategory === "TU GIA CONG";
    if (slug === "vach-van-phong") return source === "VACH VAN PHONG" || subcategory === "OFFICE PARTITION";
    return null;
  }

  window.BA_TAXONOMY = {
    version: "web-r04-1-source-backed-v2",
    groups,
    aliases,
    groupBySlug,
    classifyRow,
    matchesSubcategory,
    parseDimensions,
    sizeBucket,
    materialValues,
    filterLabels: {
      function: "Công năng / phân nhóm nguồn",
      leg: "Kiểu chân",
      material: "Chất liệu",
      brand: "Thương hiệu",
      size: "Kích thước",
      door: "Số cánh / số ngăn"
    },
    filterSources: {
      function: "SubCategory + historical taxonomy matcher",
      material: "Material",
      size: "Size",
      leg: "NOT_AVAILABLE",
      brand: "NOT_AVAILABLE",
      door: "NOT_AVAILABLE"
    },
    counts: {
      "ghe-van-phong": 305,
      "ban-van-phong": 478,
      "ban-hop": 51,
      "tu-ho-so": 224,
      "tu-locker": 207,
      "sofa-ghe-cho": 182,
      "noi-that-truong-hoc": 385,
      "ke-gia-kho": 48,
      "noi-that-cong-cong-cong-trinh": 231,
      "noi-that-y-te": 29,
      "noi-that-gia-dinh-gia-dung": 462,
      "vach-phu-kien": 4
    }
  };
  window.BA_TAXONOMY_COUNTS = window.BA_TAXONOMY.counts;
})();
