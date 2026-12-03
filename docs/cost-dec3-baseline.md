# RTDB download baseline, 3 December 2026

Written for Junid at the start of the December cost work. Every figure below is measured by the cost watcher's profiler capture, not estimated. Dollars are RTDB download at the registry rate (about $0.976 per GiB measured, $1 per GB billed).

## What was actually broken

The capture never failed. The capture chain has run every 15 minutes throughout. What died on 21 November was the *rollup* that folds captures into hours: it parsed three days of captures into memory at once, the captures had grown to about 1.5 GB a day, and Node ran out of heap on every run. With no hours rolled up, the 07:00 report found no data and mailed Junid "CAPTURE FAILED" each morning, and the alert pass that runs after the rollup never ran at all. The rollup now streams one batch of hours at a time and resumes by itself; the twelve missing days below were recovered from the raw captures, which were all still on disk.

## The twelve days nobody saw (21 November to 2 December; 20 November is the last day that was reported, shown for comparison)

| Day | Measured $ | MB | Coverage | of which mirror MB |
|---|--:|--:|--:|--:|
| 2026-11-20 | $8.63 | 9052.2 | 98.9% | 326.2 |
| 2026-11-21 | $5.95 | 6241.1 | 91.9% | 263.7 |
| 2026-11-22 | $6.49 | 6811.9 | 100.0% | 150.3 |
| 2026-11-23 | $6.10 | 6397.0 | 95.3% | 332.7 |
| 2026-11-24 | $7.97 | 8364.8 | 98.9% | 192.0 |
| 2026-11-25 | $8.89 | 9326.3 | 100.0% | 739.0 |
| 2026-11-26 | $10.98 | 11515.8 | 100.0% | 792.6 |
| 2026-11-27 | $10.47 | 10984.1 | 100.0% | 544.4 |
| 2026-11-28 | $11.52 | 12082.9 | 97.8% | 393.3 |
| 2026-11-29 | $6.17 | 6475.7 | 71.2% | 261.3 |
| 2026-11-30 | $10.61 | 11132.4 | 95.4% | 323.2 |
| 2026-12-01 | $11.18 | 11726.0 | 98.9% | 387.7 |
| 2026-12-02 | $11.67 | 12247.2 | 100.0% | 647.6 |

The bill did not stay at the 20 November level. It rose from $8.63 to $11.67 a day, and the campaign node accounts for roughly three quarters of the rise (its Mac mini and Cloud Function rows together went from about $1.4 to about $3.9 a day). Days differ slightly in coverage (the table shows it), so these are measured costs, not bills.

## Full trading day: 2026-12-02 ($11.67, 12247.2 MB, coverage 100.0%)

### By kind of client

| # | Client | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | server-script | 5024.1 | 4.789 | 1072232 |
| 2 | workstation | 3169.3 | 3.021 | 197854 |
| 3 | cloud-function | 2386.0 | 2.274 | 964140 |
| 4 | web-client | 1667.8 | 1.590 | 357468 |
| 5 | unknown-app | 0.0 | 0.000 | 2163 |

### Ranked causes

| # | Cause | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | server-script:/bf_campaign_2026 | 3234.5 | 3.083 | 39092 |
| 2 | screen:Orders (whole /orders) | 1225.2 | 1.168 | 43557 |
| 3 | screen:app-level /products subscription | 1144.3 | 1.091 | 10508 |
| 4 | server-script:/online_orders | 1133.6 | 1.080 | 331062 |
| 5 | cloud-function:/bf_campaign_2026 | 813.6 | 0.776 | 315212 |
| 6 | screen:Refill queue (whole /refill_requests) | 389.8 | 0.372 | 35783 |
| 7 | fn:eft*Scan | 355.5 | 0.339 | 1314 |
| 8 | mirror:paged download or repair of /stock | 327.6 | 0.312 | 1608 |
| 9 | screen:Customers (whole /customers) | 322.3 | 0.307 | 12447 |
| 10 | fn:refillHealthScan (outstanding calc) | 290.0 | 0.276 | 641 |
| 11 | fn:refillHealthScan | 268.9 | 0.256 | 3200 |
| 12 | screen:POS (sales) | 176.0 | 0.168 | 6127 |
| 13 | mirror:paged download or repair of /products | 102.4 | 0.098 | 392 |
| 14 | screen:Display checks | 82.7 | 0.079 | 68 |
| 15 | server-script:/shopify_publish | 75.2 | 0.072 | 36268 |
| 16 | cloud-function:/products | 73.9 | 0.070 | 25480 |
| 17 | screen:app-level /stock subscription | 67.6 | 0.064 | 22765 |
| 18 | mirror:paged download or repair of /insights_log | 65.5 | 0.062 | 1055 |
| 19 | screen:Stock - movement history (whole /stock_movements) | 64.9 | 0.062 | 1384 |
| 20 | server-script:/products | 63.6 | 0.061 | 36562 |
| 21 | cloud-function:/pos | 58.0 | 0.055 | 3075 |
| 22 | cloud-function:/stock | 55.2 | 0.053 | 115500 |
| 23 | unmatched-path:/laybys | 53.8 | 0.051 | 249 |
| 24 | server-script:/new_arrivals | 34.2 | 0.033 | 20475 |
| 25 | server-script:/stock | 33.3 | 0.032 | 53900 |

### Ranked top-level paths

| # | Path | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | /bf_campaign_2026 | 4048.2 | 3.859 | 354304 |
| 2 | /products | 1567.6 | 1.494 | 164259 |
| 3 | /orders | 1308.9 | 1.248 | 50693 |
| 4 | /online_orders | 1172.8 | 1.118 | 332630 |
| 5 | /stock | 757.9 | 0.722 | 679691 |
| 6 | /refill_requests | 689.7 | 0.657 | 60583 |
| 7 | /stock_movements | 411.5 | 0.392 | 12589 |
| 8 | /eft_pool | 364.7 | 0.348 | 1350 |
| 9 | /customers | 338.8 | 0.323 | 14361 |
| 10 | /pos | 315.5 | 0.301 | 16528 |
| 11 | /laybys | 110.5 | 0.105 | 576 |
| 12 | /shopify_publish | 108.8 | 0.104 | 52892 |
| 13 | /displayChecks_active | 100.6 | 0.096 | 3356 |
| 14 | /insights_log | 82.8 | 0.079 | 1310 |

### Ranked devices

A device is an address plus a user-agent. This repository is public, so addresses and accounts are shown as stable labels (`network-xxxx`, `account-xxxx`): the same label is the same address or account everywhere in this file. The identified list is kept privately in the cost-watch repository and is in the report sent to Junid.

| # | Device | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | Mac mini (this machine) [admin_node/native/firebase/13_10_0] | 3407.0 | 3.247 | 136034 |
| 2 | Google Cloud (Cloud Functions) [admin_node/native/firebase/12_7_0] | 1494.9 | 1.425 | 656805 |
| 3 | Mac mini (this machine) [admin_node/native/firebase/12_7_0] | 1151.6 | 1.098 | 659020 |
| 4 | Mac mini (this machine) - account-65d1 [admin_node/native/firebase/12_7_0] | 465.5 | 0.444 | 277127 |
| 5 | network-73ed - account-88de [android/desktop/chrome/158] | 430.4 | 0.410 | 3899 |
| 6 | network-a930 - account-88de [android/desktop/chrome/158] | 421.6 | 0.402 | 10217 |
| 7 | network-73ed - account-49ee [android/desktop/chrome/132] | 387.8 | 0.370 | 4486 |
| 8 | network-73ed - account-c988 [windows/desktop/chrome/158] | 357.8 | 0.341 | 4296 |
| 9 | network-c773 - account-15f9 [android/mobile/unknown/137_0_0_0] | 325.2 | 0.310 | 1358 |
| 10 | network-73ed - account-421c [windows/desktop/chrome/158] | 280.9 | 0.268 | 3823 |
| 11 | Google Cloud (Cloud Functions) - account-15f9 [admin_node/native/firebase/12_7_0] | 213.4 | 0.203 | 907 |
| 12 | network-f900 - account-15f9 [ios/mobile/unknown/27_2] | 176.6 | 0.168 | 27895 |
| 13 | network-c773 - account-15f9 [android/mobile/unknown/103_0_0_0] | 154.5 | 0.147 | 1229 |
| 14 | Google Cloud (Cloud Functions) - account-c988 [admin_node/native/firebase/12_7_0] | 137.4 | 0.131 | 1268 |
| 15 | network-c773 - account-8534 [windows/desktop/chrome/158] | 129.2 | 0.123 | 9788 |
| 16 | network-73ed - owner account [os_x/desktop/chrome/158] | 115.3 | 0.110 | 3584 |
| 17 | network-73ed [windows/desktop/chrome/158] | 110.2 | 0.105 | 1828 |
| 18 | network-73ed - account-85d9 [os_x/desktop/safari/26_6] | 94.3 | 0.090 | 693 |
| 19 | network-c516 - account-15f9 [ios/mobile/unknown/27_2] | 85.2 | 0.081 | 6839 |
| 20 | network-50c6 - account-15f9 [ios/mobile/unknown/27_0] | 77.2 | 0.074 | 1497 |
| 21 | network-c773 - account-b8e4 [android/desktop/chrome/158] | 64.4 | 0.061 | 5730 |
| 22 | Google Cloud (Cloud Functions) - account-421c [admin_node/native/firebase/12_7_0] | 58.3 | 0.056 | 712 |
| 23 | Google Cloud (Cloud Functions) - account-bb36 [admin_node/native/firebase/12_7_0] | 57.5 | 0.055 | 779 |
| 24 | network-c773 - account-15f9 [android/desktop/chrome/158] | 55.0 | 0.052 | 4055 |
| 25 | network-73ed - account-49ee [android/mobile/unknown/4_0] | 54.8 | 0.052 | 1639 |
| 26 | Google Cloud (Cloud Functions) - account-2bc0 [admin_node/native/firebase/12_7_0] | 53.1 | 0.051 | 39156 |
| 27 | network-1a6f - account-15f9 [ios/mobile/unknown/27_2] | 49.7 | 0.047 | 2518 |
| 28 | network-73ed - account-421c [windows/desktop/chrome/146] | 46.5 | 0.044 | 24 |
| 29 | network-b177 - owner account [ios/mobile/unknown/27_2] | 45.1 | 0.043 | 5212 |
| 30 | network-aec9 - account-85d9 [os_x/desktop/safari/26_6] | 45.0 | 0.043 | 1392 |

## 60 minutes of trading: 2026-12-02 09:00 to 10:00 SAST ($1.39, 1457.2 MB, coverage 100.0%)

This is the day's busiest hour, taken from four back-to-back 15-minute profiler runs of the capture chain. A second profiler cannot be attached while the chain runs (two profilers on one database both exit with code 2 within seconds), so the 60-minute window is cut from the chain's own continuous capture rather than taken separately.

### Causes in that hour

| # | Cause | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | screen:app-level /products subscription | 218.5 | 0.208 | 772 |
| 2 | screen:Orders (whole /orders) | 184.9 | 0.176 | 5367 |
| 3 | server-script:/bf_campaign_2026 | 123.1 | 0.117 | 1631 |
| 4 | mirror:paged download or repair of /stock | 122.6 | 0.117 | 543 |
| 5 | screen:Refill queue (whole /refill_requests) | 109.3 | 0.104 | 8402 |
| 6 | server-script:/online_orders | 78.4 | 0.075 | 15404 |
| 7 | mirror:paged download or repair of /insights_log | 65.5 | 0.062 | 1055 |
| 8 | screen:Stock - movement history (whole /stock_movements) | 64.9 | 0.062 | 1384 |
| 9 | fn:eft*Scan | 60.7 | 0.058 | 214 |
| 10 | screen:Customers (whole /customers) | 56.4 | 0.054 | 968 |
| 11 | cloud-function:/bf_campaign_2026 | 51.3 | 0.049 | 19265 |
| 12 | screen:Display checks | 33.4 | 0.032 | 27 |

### Devices in that hour

| # | Device | MB | $ | reads |
|--:|---|--:|--:|--:|
| 1 | network-c773 - account-15f9 [android/mobile/unknown/137_0_0_0] | 325.2 | 0.310 | 1358 |
| 2 | network-73ed - account-c988 [windows/desktop/chrome/158] | 139.0 | 0.133 | 1595 |
| 3 | Mac mini (this machine) [admin_node/native/firebase/13_10_0] | 129.0 | 0.123 | 5805 |
| 4 | network-f900 - account-15f9 [ios/mobile/unknown/27_2] | 127.4 | 0.121 | 21064 |
| 5 | Mac mini (this machine) [admin_node/native/firebase/12_7_0] | 105.5 | 0.101 | 69438 |
| 6 | network-73ed - account-49ee [android/desktop/chrome/132] | 91.3 | 0.087 | 1326 |
| 7 | network-73ed - account-88de [android/desktop/chrome/158] | 91.2 | 0.087 | 366 |
| 8 | network-73ed - account-85d9 [os_x/desktop/safari/26_6] | 73.2 | 0.070 | 653 |
| 9 | Google Cloud (Cloud Functions), address range A [admin_node/native/firebase/12_7_0] | 70.7 | 0.067 | 129 |
| 10 | Google Cloud (Cloud Functions) - account-c988 [admin_node/native/firebase/12_7_0] | 50.9 | 0.048 | 559 |
| 11 | Google Cloud (Cloud Functions), address range B [admin_node/native/firebase/12_7_0] | 47.9 | 0.046 | 35006 |
| 12 | network-a930 - account-88de [android/desktop/chrome/158] | 28.2 | 0.027 | 475 |

## How this ranking differs from 20 November

| 20 Nov rank | Cause | 20 Nov $/day | 2 Dec $/day | 2 Dec rank |
|--:|---|--:|--:|--:|
| 1 | screen:app-level /products subscription | 1.78 | 1.09 | 3 |
| 2 | server-script:/bf_campaign_2026 | 0.99 | 3.08 | 1 |
| 3 | screen:Orders (whole /orders) | 0.93 | 1.17 | 2 |
| 4 | fn:refillHealthScan + (outstanding calc) | 0.54 to 1.28 | 0.53 | - |
| 5 | server-script:/online_orders | 0.41 | 1.08 | 4 |
| 6 | cloud-function:/bf_campaign_2026 | 0.37 to 0.55 | 0.78 | 5 |

The order of work follows the 2 December column: the campaign node first (Mac mini, then the Cloud Function), then the Orders screen, the app-level /products subscription and the Mac mini's /online_orders reads. refillHealthScan is next by size ($0.53 across its rows) but may only have its reads bounded if the computed plan can be proven identical, so it is examined rather than assumed; then the Refill queue screen, the eft scans and the mirror's /stock repairs.

## One correction to the brief

The brief says Black Friday is over and its job should be stopped and unloaded if the campaign has ended by its own dates. By its own configuration it has not: `CAMPAIGN.endDay` is `null` in marathon-group-poster (`src/bf/core.mjs`, "no end date (Junid, 20 Nov: ongoing daily plan until Pause)"), its jobs are loaded and tick every two minutes, and Junid changed its plan as recently as 2 December (the 100-a-day cap). So the campaign jobs are not unloaded; their reads are bounded instead. A `PAUSE` file has been in the poster's folder since 30 November 15:11; it is left exactly as it is.

## Why the campaign node costs so much

Two things, both visible in the capture and in the brain's own log:

1. The jobs are short-lived: every two minutes a new process starts and downloads the same campaign data again (items, picks, photos, posted, slots), day and night, whether or not anything changed. About 150 MB an hour at 03:00.
2. The brain asks for "albums of today" with a query the database has no index for, so the server sends the whole albums node (about 600 KB, growing with every album ever posted) three times a tick and the filtering happens on the Mac mini. The log says so on every run: `Using an unspecified index ... Consider adding ".indexOn": "day" at /bf_campaign_2026/brain/albums`. That one query is 1.3 GB a day.
