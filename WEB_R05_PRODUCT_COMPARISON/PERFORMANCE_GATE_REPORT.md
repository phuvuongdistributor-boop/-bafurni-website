# Performance gate

Environment: local production-like static server, Chrome headless, five runs per route/profile, cold runs 1–2 and warm runs 3–5. Desktop 1440×900 / DPR1 / 40 ms / 10 Mbps; mobile 390×844 / DPR2 / 150 ms / 1.6 Mbps. These are lab results, not a production CWV certification.

| Profile | Route | TTFB median/p75 | FCP median/p75 | LCP median/p75 | CLS median/p75 | First product median/p75 | DOM median | Cards median |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| desktop | homepage | 40.90000009536743 / 41.200000047683716 | 472 / 484 | 484 / 492 | 0.0009407070081420396 / 0.0009407070081420396 | 461.60000014305115 / 467 | 603 | 8 |
| desktop | office-chair | 41.40000009536743 / 41.5 | 424 / 436 | 552 / 1004 | 0.030263090333035942 / 0.030263090333035942 | 475.59999990463257 / 489.2999999523163 | 941 | 48 |
| desktop | locker | 41.200000047683716 / 41.799999952316284 | 424 / 428 | 708 / 712 | 0.030263854277183 / 0.030263854277183 | 473.7000000476837 / 476.09999990463257 | 944 | 48 |
| desktop | detail-tq05 | 41.200000047683716 / 41.5 | 420 / 420 | 500 / 508 | 0.029944209203733176 / 0.029944209203733176 | 445.7000000476837 / 452 | 448 | 4 |
| desktop | all-catalog-default | 41.200000047683716 / 41.299999952316284 | 436 / 440 | 516 / 544 | 0.03026446543250064 / 0.03026446543250064 | 480 / 483.89999985694885 | 903 | 48 |
| desktop | all-catalog-after-view-all | 41.200000047683716 / 41.39999985694885 | 432 / 440 | 1008 / 1020 | 0.03026446543250064 / 0.03026446543250064 | 478.7999999523163 / 482.39999985694885 | 26484 | 2606 |
| mobile | homepage | 151.20000004768372 / 151.20000004768372 | 2156 / 2156 | 2164 / 2168 | 0 / 0 | 2136.7000000476837 / 2142.7000000476837 | 603 | 8 |
| mobile | office-chair | 151.20000004768372 / 151.29999995231628 | 2276 / 2308 | 2392 / 2416 | 0.000403281759428999 / 0.000403281759428999 | 2323.4000000953674 / 2344.699999809265 | 941 | 48 |
| mobile | locker | 151.30000019073486 / 151.30000019073486 | 2264 / 2264 | 2316 / 2316 | 0.00040609954701584217 / 0.00040609954701584217 | 2304.600000143051 / 2305.0999999046326 | 944 | 48 |
| mobile | detail-tq05 | 151.19999980926514 / 151.29999995231628 | 2208 / 2220 | 2272 / 2280 | 0.0004616510200602539 / 0.0004616510200602539 | 2231.899999856949 / 2235.5 | 448 | 4 |
| mobile | all-catalog-default | 151.20000004768372 / 151.29999995231628 | 2336 / 2344 | 2388 / 2412 | 0.0004077902195679481 / 0.0004077902195679481 | 2374.0999999046326 / 2399.7999999523163 | 903 | 48 |
| mobile | all-catalog-after-view-all | 151.40000009536743 / 151.5 | 2272 / 2312 | 2356 / 2364 | 0.0004077902195679481 / 0.0004077902195679481 | 2310.7000000476837 / 2351 | 26484 | 2606 |

All 60 route/profile runs were measured with PerformanceObserver and have no performance blockers. Category/detail routes did not load the full ProductDB through the compare feature. The all-catalog view renders 2,606 cards only after the explicit view-all action; compare data remains per-SKU.

## Compare interaction

| Profile | Selection of 2 SKUs median/p75 | Open compare page median/p75 | Record requests |
|---|---:|---:|---:|
| desktop | 306 / 308.75 ms | 916 / 944.5 ms | 2 |
| mobile | 2494.7000000476837 / 2500.649999976158 ms | 2699 / 2700 ms | 2 |

The known R04.3 mobile full-catalog interaction latency remains a separate interaction cost and was not relabeled as navigation LCP.
