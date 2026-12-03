# WEB-R04.2 QA

## Branch and scope

- Baseline: codex/web-r04-1-taxonomy-quality-20261203 @ 17338483fc6dbfe3ef6a065d0d851c148ba3d06e
- Experimental branch: codex/web-r04-2-performance-stability-20261203
- Local server: http://127.0.0.1:4179
- Production deploy: NO
- Main changed: NO
- ProductDB/taxonomy source changed: NO

## Acceptance status

- Route-aware listing/detail loading: PASS.
- Initial category/detail render does not wait for full ProductDB or all bridge parts: PASS by request/code audit and gate.
- Full catalog browsing: PASS, 2.606/2.606 unique after explicit view-all.
- CLS <=0,1: PASS for measured groups.
- First product <=2,5 s: PASS for most default routes; TQ05 mobile is near/slightly over median in final run and remains recorded, not waived.
- LCP <=2,5 s: NOT PASS for selected mobile routes/post-interaction all view; report keeps the measured values and identifies image/header timing as residual.
- TQ05 7-image preservation: NOT VERIFIED; current baseline exposes 1 approved gallery image. No image was invented.
- Console errors: PASS, 0 in performance gate and browser QA.

## Artifacts

- PERFORMANCE_GATE.json: raw 5×12 performance run.
- PERFORMANCE_BEFORE_AFTER.csv: median/p75 before-after comparison.
- BROWSER_QA.json and SCREENSHOTS/: functional QA and real PNG screenshots.
- TRACES/: Chrome traces for route/profile samples.

This branch is ready for user review only. Do not deploy until the residual LCP and TQ05 gallery decision are approved.
