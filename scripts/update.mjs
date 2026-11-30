import fs from "node:fs/promises";

const config = JSON.parse(await fs.readFile("config.json", "utf8"));
const dataDir = "data";
await fs.mkdir(dataDir, { recursive: true });
const currentPath = `${dataDir}/current.json`;
let previous = null;
try { previous = JSON.parse(await fs.readFile(currentPath, "utf8")); } catch {}

const headers = { "Content-Type": "application/json", "User-Agent": "MayorsRobloxHub/1.0 (GitHub Actions)" };
async function getJson(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { ...headers, ...(options.headers || {}) } });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return response.json();
}
const errors = [];
const lookup = await getJson("https://users.roblox.com/v1/usernames/users", {
  method: "POST",
  body: JSON.stringify({ usernames: [config.robloxUsername], excludeBannedUsers: false })
});
const user = lookup.data?.[0];
if (!user?.id) throw new Error(`Could not find Roblox username: ${config.robloxUsername}`);

let profile = { id: user.id, name: user.name, displayName: user.displayName };
try {
  const details = await getJson(`https://users.roblox.com/v1/users/${user.id}`);
  profile = { ...profile, name: details.name, displayName: details.displayName, description: details.description, created: details.created };
} catch (e) { errors.push(`Profile details: ${e.message}`); }

try {
  const thumbs = await getJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=150x150&format=Png&isCircular=false`);
  profile.avatar = thumbs.data?.[0]?.imageUrl || null;
} catch (e) { errors.push(`Avatar: ${e.message}`); }

let badges = [];
const openCloudKey = process.env.ROBLOX_OPEN_CLOUD_API_KEY;
if (openCloudKey) {
  try {
    const inventoryItems = [];
    let pageToken = "";
    // Roblox returns inventory pages; keep the filter identical on every page.
    for (let page = 0; page < 100; page++) {
      const params = new URLSearchParams({ filter: "badges=true", maxPageSize: "100" });
      if (pageToken) params.set("pageToken", pageToken);
      const result = await getJson(`https://apis.roblox.com/cloud/v2/users/${user.id}/inventory-items?${params}`, {
        headers: { "x-api-key": openCloudKey }
      });
      const items = result.inventoryItems || [];
      inventoryItems.push(...items);
      pageToken = result.nextPageToken || "";
      if (!pageToken || !items.length) break;
      if (page === 99) errors.push("Badge inventory reached the 10,000-item safety limit.");
    }

    const badgeRows = inventoryItems
      .map(item => ({
        id: item.badgeDetails?.badgeId || item.badgeDetails?.id || item.badgeId || null,
        awardedAt: item.addTime || item.badgeDetails?.addTime || null
      }))
      .filter(item => item.id != null);

    // Resolve badge names/descriptions with a small concurrency limit.
    let cursor = 0;
    const workers = Array.from({ length: Math.min(8, badgeRows.length) }, async () => {
      while (cursor < badgeRows.length) {
        const index = cursor++;
        const badge = badgeRows[index];
        try {
          const details = await getJson(`https://badges.roblox.com/v1/badges/${badge.id}`);
          badge.name = details.name || `Roblox badge #${badge.id}`;
          badge.description = details.description || "";
        } catch {
          badge.name = `Roblox badge #${badge.id}`;
          badge.description = "";
        }
      }
    });
    await Promise.all(workers);
    badges = badgeRows.map(b => ({
      id: String(b.id),
      name: b.name,
      description: b.description,
      icon: null,
      awardedAt: b.awardedAt
    }));

    // Resolve badge artwork in batches of 100.
    for (let i = 0; i < badges.length; i += 100) {
      const batch = badges.slice(i, i + 100);
      try {
        const ids = batch.map(b => b.id).join(",");
        const icons = await getJson(`https://thumbnails.roblox.com/v1/badges/icons?badgeIds=${ids}&size=150x150&format=Png&isCircular=false`);
        const byId = new Map((icons.data || []).map(item => [String(item.targetId), item.imageUrl]));
        for (const badge of batch) badge.icon = byId.get(String(badge.id)) || null;
      } catch (e) { errors.push(`Badge icons: ${e.message}`); }
    }
  } catch (e) {
    errors.push(`Open Cloud badge inventory unavailable: ${e.message}`);
  }
} else {
  try {
    const result = await getJson(`https://badges.roblox.com/v1/users/${user.id}/badges?limit=100&sortOrder=Desc`);
    badges = (result.data || []).map(b => ({
      id: b.id, name: b.name, description: b.description,
      icon: null, awardedAt: null
    }));
  } catch (e) { errors.push(`Badge list unavailable: ${e.message}`); }
}
let friends = [];
let friendCount = null;
if (config.trackFriends) {
  try {
    const result = await getJson(`https://friends.roblox.com/v1/users/${user.id}/friends/count`);
    friendCount = result.count ?? null;
  } catch (e) { errors.push(`Friend count unavailable: ${e.message}`); }
  errors.push("Friends leaderboard unavailable: Roblox now requires authentication for full friend lists.");
}

const trackedFriends = [];
for (const friend of (config.trackedFriends || [])) {
  try {
    const found = await getJson("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      body: JSON.stringify({ usernames: [friend.username], excludeBannedUsers: false })
    });
    const match = found.data?.[0];
    if (!match?.id) {
      errors.push(`Tracked friend not found: ${friend.username}`);
      continue;
    }
    const friendEntry = { id: match.id, name: match.name, displayName: match.displayName };
    try {
      const avatar = await getJson(`https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${match.id}&size=150x150&format=Png&isCircular=false`);
      friendEntry.avatar = avatar.data?.[0]?.imageUrl || null;
    } catch (e) { errors.push(`Friend avatar (${friend.username}): ${e.message}`); }
    try {
      const details = await getJson(`https://users.roblox.com/v1/users/${match.id}`);
      friendEntry.description = details.description || "";
      friendEntry.created = details.created || null;
    } catch (e) { errors.push(`Friend profile (${friend.username}): ${e.message}`); }
    trackedFriends.push(friendEntry);
  } catch (e) { errors.push(`Tracked friend lookup (${friend.username}): ${e.message}`); }
}

const games = [];
for (const game of (config.games || [])) {
  const entry = { name: game.name, creator: game.creator, placeId: game.placeId, universeId: game.universeId, url: game.url };
  try {
    const result = await getJson(`https://games.roblox.com/v1/games?universeIds=${game.universeId}`);
    const details = result.data?.[0];
    if (details) {
      entry.stats = {
        playing: details.playing ?? null,
        visits: details.visits ?? null,
        favorites: details.favoritedCount ?? null,
        maxPlayers: details.maxPlayers ?? null,
        updated: details.updated ?? null
      };
    } else errors.push(`Game stats unavailable for ${game.name}: no public game record returned.`);
  } catch (e) { errors.push(`Game stats unavailable for ${game.name}: ${e.message}`); }

  // Compare the player's owned badge inventory with the game's public badge catalogue.
  try {
    const gameBadgeIds = new Set();
    let cursor = "";
    for (let page = 0; page < 100; page++) {
      const params = new URLSearchParams({ limit: "100", sortOrder: "Asc" });
      if (cursor) params.set("cursor", cursor);
      const result = await getJson(`https://badges.roblox.com/v1/universes/${game.universeId}/badges?${params}`);
      for (const badge of (result.data || [])) {
        if (badge.enabled !== false) gameBadgeIds.add(String(badge.id));
      }
      cursor = result.nextPageCursor || "";
      if (!cursor) break;
      if (page === 99) errors.push(`Badge catalogue for ${game.name} reached the 10,000-badge safety limit.`);
    }
    const earnedIds = new Set(badges.map(b => String(b.id)));
    const earned = [...gameBadgeIds].filter(id => earnedIds.has(id)).length;
    const total = gameBadgeIds.size;
    entry.progress = { earned, total, percent: total ? Math.round(earned / total * 100) : 0 };
  } catch (e) {
    errors.push(`Game badge progress unavailable for ${game.name}: ${e.message}`);
    entry.progress = null;
  }
  games.push(entry);
}

const oldBadgeIds = new Set((previous?.me?.badges || []).map(b => String(b.id)));
const newBadges = badges.filter(b => !oldBadgeIds.has(String(b.id)));
const oldMilestones = previous?.milestones || [];
const milestones = [...new Set([...oldMilestones, ...config.milestones.filter(n => badges.length >= n)])].sort((a,b)=>a-b);
const snapshot = {
  updatedAt: new Date().toISOString(),
  source: openCloudKey ? "Roblox public endpoints and Open Cloud inventory" : "Roblox public endpoints",
  me: { ...profile, badges },
  friends,
  trackedFriends,
  friendCount,
  games,
  milestones,
  changes: { newBadges: newBadges.map(({id,name})=>({id,name})), errors }
};
await fs.writeFile(currentPath, JSON.stringify(snapshot, null, 2) + "\n");

const webhook = process.env.DISCORD_WEBHOOK_URL;
if (webhook && newBadges.length) {
  const names = newBadges.slice(0, 10).map(b => `• **${String(b.name).slice(0, 100)}**`).join("\n");
  const more = newBadges.length > 10 ? `\n…and ${newBadges.length - 10} more.` : "";
  const payload = { content: `🏅 **TheMayorsDen earned ${newBadges.length} new Roblox badge(s)!**\n${names}${more}\nhttps://www.roblox.com/users/${user.id}/profile` };
  const response = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!response.ok) console.error(`Discord webhook returned HTTP ${response.status}`);
}

const forumWebhook = process.env.DISCORD_FORUM_WEBHOOK_URL;
if (forumWebhook) {
  const statePath = `${dataDir}/discord-forum.json`;
  let forumState = null;
  try { forumState = JSON.parse(await fs.readFile(statePath, "utf8")); } catch {}

  const lines = games.map(game => {
    const progress = game.progress;
    const value = progress
      ? `**${progress.earned}/${progress.total} badges** (${progress.percent}%)`
      : "Badge progress currently unavailable";
    return `• [${game.name}](${game.url}) — ${value}`;
  });
  const updated = new Date(snapshot.updatedAt);
  const timestamp = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", dateStyle: "medium", timeStyle: "short"
  }).format(updated);
  const content = [
    "🎮 **Saturday Gaming Tracker**",
    "Your group's regular multiplayer games, with the latest progress currently available from Roblox.",
    "",
    ...lines,
    "",
    `**Last refreshed:** ${timestamp} (UK time)`,
    `[Open the full Roblox hub](https://themayorsden.github.io/mayors-roblox-hub/)`,
    "",
    "_Progress currently measures badges earned against each game's enabled public badges; it does not yet represent rooms, stages, wins or course completions._"
  ].join("\\n").slice(0, 1950);

  const apiBase = forumWebhook.replace(/\\/$/, "");
  const request = async (url, method, payload) => {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const raw = await response.text();
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    if (!response.ok) throw new Error(`Discord forum API HTTP ${response.status}: ${raw.slice(0, 500)}`);
    return body;
  };

  if (forumState?.threadId && forumState?.messageId) {
    const editUrl = `${apiBase}/messages/${forumState.messageId}?thread_id=${forumState.threadId}`;
    try {
      await request(editUrl, "PATCH", { content });
      forumState.updatedAt = snapshot.updatedAt;
      await fs.writeFile(statePath, JSON.stringify(forumState, null, 2) + "\\n");
      console.log(`Updated existing Discord forum post in thread ${forumState.threadId}.`);
    } catch (e) {
      if (!String(e.message).includes("HTTP 404")) throw e;
      console.log("Saved Discord forum post was not found; creating a replacement post.");
      forumState = null;
    }
  }

  if (!forumState?.threadId || !forumState?.messageId) {
    const created = await request(`${apiBase}?wait=true`, "POST", {
      thread_name: "Saturday Gaming Tracker",
      content
    });
    const threadId = created.channel_id;
    const messageId = created.id;
    if (!threadId || !messageId) throw new Error("Discord did not return the new forum thread/message IDs.");
    forumState = { threadId, messageId, updatedAt: snapshot.updatedAt };
    await fs.writeFile(statePath, JSON.stringify(forumState, null, 2) + "\\n");
    console.log(`Created Discord forum post in thread ${threadId}.`);
  }
}

console.log(`Synced ${profile.name}: ${badges.length} badges, ${friends.length} friends; ${errors.length} warning(s).`);
if (errors.length) console.log(errors.join("\n"));
