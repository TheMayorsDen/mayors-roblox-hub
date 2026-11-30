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
try {
  const result = await getJson(`https://badges.roblox.com/v1/users/${user.id}/badges?limit=100&sortOrder=Desc`);
  badges = (result.data || []).map(b => ({
    id: b.id, name: b.name, description: b.description,
    icon: null,
    awardedAt: null
  }));
  // Resolve badge artwork in one thumbnail request rather than one request per badge.
  if (badges.length) {
    try {
      const ids = badges.map(b => b.id).join(",");
      const icons = await getJson(`https://thumbnails.roblox.com/v1/badges/icons?badgeIds=${ids}&size=150x150&format=Png&isCircular=false`);
      const byId = new Map((icons.data || []).map(item => [String(item.targetId), item.imageUrl]));
      for (const badge of badges) badge.icon = byId.get(String(badge.id)) || null;
    } catch (e) { errors.push(`Badge icons: ${e.message}`); }
  }
} catch (e) { errors.push(`Badge list unavailable: ${e.message}`); }

let friends = [];
let friendCount = null;
if (config.trackFriends) {
  try {
    const result = await getJson(`https://friends.roblox.com/v1/users/${user.id}/friends/count`);
    friendCount = result.count ?? null;
  } catch (e) { errors.push(`Friend count unavailable: ${e.message}`); }
  errors.push("Friends leaderboard unavailable: Roblox now requires authentication for full friend lists.");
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
  games.push(entry);
}

const oldBadgeIds = new Set((previous?.me?.badges || []).map(b => String(b.id)));
const newBadges = badges.filter(b => !oldBadgeIds.has(String(b.id)));
const oldMilestones = previous?.milestones || [];
const milestones = [...new Set([...oldMilestones, ...config.milestones.filter(n => badges.length >= n)])].sort((a,b)=>a-b);
const snapshot = {
  updatedAt: new Date().toISOString(),
  source: "Roblox public endpoints",
  me: { ...profile, badges },
  friends,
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
console.log(`Synced ${profile.name}: ${badges.length} badges, ${friends.length} friends; ${errors.length} warning(s).`);
if (errors.length) console.log(errors.join("\n"));
