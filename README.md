# CF Bench — Codeforces Friends Comparison

A lightweight Manifest V3 browser extension & userscript that upgrades `codeforces.com/friends` with a fast, sortable comparison dashboard.

[![Install on Microsoft Edge](https://img.shields.io/badge/Microsoft%20Edge-Install%20Extension-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/cf-bench-%E2%80%94-codeforces-fri/ppgmhfimejejdboicpojaphplbmfgkbp)
[![Install on Firefox](https://img.shields.io/badge/Firefox-Install%20Add--on-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/en-US/firefox/addon/cf-bench/)
[![Install on Greasy Fork](https://img.shields.io/badge/Chrome%20%2F%20Brave-Userscript%20%281--Click%29-670000?style=for-the-badge&logo=tampermonkey&logoColor=white)](https://greasyfork.org/en/scripts/611602-cf-bench-codeforces-friends-comparison)
[![Download Latest Release](https://img.shields.io/badge/Manual%20Install-Download%20ZIP-181717?style=for-the-badge&logo=github)](https://github.com/Shikhar369/Codeforces-bench/releases/latest)

![CF Bench Leaderboard](assets/screenshot-1-leaderboard-1280x800.png)
![CF Bench Highlighted Rank](assets/screenshot-2-your-rank-1280x800.png)

## Features
- **Leaderboard:** Current rating, peak rating, total solved, windowed solves (`7d` / `30d` / `90d` / `All`), submissions + AC%, average problem difficulty, weighted score, and contest count.
- **Head-to-Head:** Dual rating history chart, top tag breakdown, and clickable upsolve gaps (problems your friend solved that you haven't).
- **Rating Buckets:** Difficulty distribution from `<1200` to `2200+` plus `1600+` solve share.
- **Smart Sync Engine:** Batches ratings in 1 `user.info` call, skips offline unchanged friends, uses incremental delta sync (`count=60`), and caches locally with zero tracking.

## Installation

### Microsoft Edge (1-Click)
Install directly from the **[Microsoft Edge Add-ons Store](https://microsoftedge.microsoft.com/addons/detail/cf-bench-%E2%80%94-codeforces-fri/ppgmhfimejejdboicpojaphplbmfgkbp)**.

### Firefox (1-Click)
Install directly from **[Firefox Add-ons (AMO)](https://addons.mozilla.org/en-US/firefox/addon/cf-bench/)**.

### Chrome / Brave / Arc — Option A: Userscript (1-Click)
1. Make sure you have **Tampermonkey** or **Violentmonkey** installed.
2. Click **Install this script** on **[Greasy Fork](https://greasyfork.org/en/scripts/611602-cf-bench-codeforces-friends-comparison)**.
3. Visit `https://codeforces.com/friends`.

### Chrome / Brave / Arc — Option B: Manual Extension (30 seconds)
1. Download the latest `.zip` from **[Releases](https://github.com/Shikhar369/Codeforces-bench/releases/latest)** and extract it into a folder.
2. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
4. Visit `https://codeforces.com/friends`.

## Privacy
CF Bench makes zero third-party requests and collects no personal data. See [PRIVACY.md](PRIVACY.md).