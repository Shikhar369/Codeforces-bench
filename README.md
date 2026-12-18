# CF Bench — Codeforces Friends Comparison

A lightweight Manifest V3 browser extension that upgrades `codeforces.com/friends` with a fast, sortable comparison dashboard.

[![Install on Microsoft Edge](https://img.shields.io/badge/Microsoft%20Edge-Install%20Extension-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/cf-bench-%E2%80%94-codeforces-fri/ppgmhfimejejdboicpojaphplbmfgkbp)
[![Download Latest Release](https://img.shields.io/badge/Chrome%20%2F%20Brave-Download%20ZIP-181717?style=for-the-badge&logo=github)](https://github.com/Shikhar369/Codeforces-bench/releases/latest)

![CF Bench Leaderboard](assets/screenshot-1-leaderboard-1280x800.png)
![CF Bench Highlighted Rank](assets/screenshot-2-your-rank-1280x800.png)

## Features
- **Leaderboard:** Current rating, peak rating, total solved, windowed solves (`7d` / `30d` / `90d` / `All`), submissions + AC%, average problem difficulty, weighted score, and contest count.
- **Head-to-Head:** Dual rating history chart, top tag breakdown, and clickable upsolve gaps (problems your friend solved that you haven't).
- **Rating Buckets:** Difficulty distribution from `<1200` to `2200+` plus `1600+` solve share.
- **Smart Sync Engine:** Batches ratings in 1 `user.info` call, skips offline unchanged friends, uses incremental delta sync (`count=60`), and caches locally in `chrome.storage.local` with zero tracking.

## Installation

### Microsoft Edge (1-Click)
Install directly from the **[Microsoft Edge Add-ons Store](https://microsoftedge.microsoft.com/addons/detail/cf-bench-%E2%80%94-codeforces-fri/ppgmhfimejejdboicpojaphplbmfgkbp)**.

### Chrome / Brave / Arc (Manual — 30 seconds)
1. Download the latest `.zip` from **[Releases](https://github.com/Shikhar369/Codeforces-bench/releases/latest)** and extract it into a folder.
2. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Visit `https://codeforces.com/friends`.

## Privacy
CF Bench makes zero third-party requests and collects no personal data. See [PRIVACY.md](PRIVACY.md).