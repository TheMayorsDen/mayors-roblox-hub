# Mayor's Roblox Hub

A cloud-hosted Roblox progress dashboard for Discord and OBS.

## Current project
- Roblox account configured: **TheMayorsDen**
- Public profile and avatar lookup
- Badge collection lookup and badge artwork
- Public friends list (up to 25)
- Scheduled cloud refresh through GitHub Actions (twice an hour)
- Dashboard deployment through GitHub Pages
- Optional Discord webhook announcements for newly detected badges

## Enable the dashboard
1. Open **Settings → Pages** in this repository.
2. Under **Build and deployment**, set **Source** to **GitHub Actions**.
3. Open the **Actions** tab and make sure workflows are enabled.
4. In **Actions → Refresh Roblox Hub data**, choose **Run workflow** to perform the first sync. Scheduled runs will then happen automatically.
5. Once the Pages deployment succeeds, the dashboard will be available at:
   https://themayorsden.github.io/mayors-roblox-hub/

## Optional Discord notifications
1. In Discord, create an incoming webhook in the channel where you want badge alerts.
2. In this GitHub repository, open **Settings → Secrets and variables → Actions**.
3. Add a repository secret named `DISCORD_WEBHOOK_URL` with the webhook URL as its value.
4. Do not paste the webhook URL into a source file or public issue.

## Data limitations
Roblox does not provide one universal public endpoint for every game's internal level, XP, quests, inventory, or playtime. The tracker only collects data exposed by public Roblox endpoints. Some badge and friend endpoints may return restricted or incomplete data depending on Roblox's current API access rules and account privacy. The dashboard reports what is actually returned.

Game-specific stats can be added later if a game has a documented public endpoint or another legitimate export/integration. Never provide a Roblox password, browser cookie, or session token to this project.

## Refresh schedule
GitHub Actions runs in the cloud on a schedule. GitHub may delay scheduled workflows, so this is not a guaranteed exact 30-minute interval.
