# CF Bench — Codeforces Friends Comparison (v1.1.0)

A lightweight, Manifest V3 Chrome extension that upgrades `codeforces.com/friends` with a fast, sortable friend comparison dashboard.

## Features
- **Leaderboard:** Compare current rating, peak rating, total solved, windowed solves (`7d` / `30d` / `90d` / `All`), submissions + AC%, average problem rating, difficulty-weighted score, and contests.
- **Head-to-Head:** Side-by-side stat comparison, on-demand SVG dual rating history chart, top tag breakdown, and clickable upsolve gaps (problems your friend solved that you haven't).
- **Rating Buckets:** Visual difficulty tier breakdown (`<1200` to `2200+`) and `1600+` solve share.
- **Smart Sync Engine:**
  - Hydrates all friends' ratings in **1 batched `user.info` call**.
  - **Skips offline unchanged friends** automatically using `lastOnlineTimeSeconds`.
  - Uses **incremental delta sync (`count=60`)** on subsequent visits instead of re-fetching thousands of submissions.
  - Fetches contest rating curves lazily only when you open Head-to-Head.
- **Extras:** Real-name aliases, custom handle tracking, Gym toggle, and Light/Dark mode.

## Local Installation (Chrome / Edge / Brave)
1. Extract `cf-bench-extension-v1.1.0.zip` into a permanent folder.
2. Open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder (containing `manifest.json`).
4. Visit `https://codeforces.com/friends`.

## Chrome Web Store Packaging
This archive contains `manifest.json`, icons (`16`, `48`, `128`), scoped assets, and `PRIVACY.md` with minimal permissions (`storage` and `https://codeforces.com/*`), ready for direct upload to the Chrome Web Store Developer Dashboard.
