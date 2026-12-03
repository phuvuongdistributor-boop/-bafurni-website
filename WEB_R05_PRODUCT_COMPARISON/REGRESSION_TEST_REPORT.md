# Regression test report

- Compare Data Readiness source rows: 2606; generated per-SKU records: 2606; unique records: 2606.
- ProductDB and MASTER_PRODUCTDB were not changed.
- Functional QA: 5/5 scenarios passed; edge cases passed; no real lead was submitted.
- Performance QA: 0 blockers across 12 route/profile groups; compare interaction blockers: 0.
- Browser regression QA: 9/9 gates passed; console/page/request errors: 0.
- Preserved paths checked by browser/static review: homepage featured cards 8/8, TQ05 gallery 1/1 approved image, specifications 13/13, related cards 4/4, source SKU count 2606/2,606, taxonomy groups 12/12, live filters, URL state, 48-card initial listing, Xem thêm/Xem tất cả and mobile styles.
- Lead/Telegram/Google Sheet and SEO paths were not removed; QA only opened SKU-specific lead context and did not submit a lead.
- TQ05 compare readiness uses its existing approved source fields; no image or specification was invented.
- Production deployment: not performed.
