import fs from "node:fs/promises";
import sharp from "sharp";

export async function updateDiscordGraphic({ webhook, snapshot, games, profile, dataDir }) {
  const statePath = dataDir + "/discord-forum.json";
  let state = null;
  try { state = JSON.parse(await fs.readFile(statePath, "utf8")); } catch {}
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
  const fmt = v => v == null ? "—" : Number(v).toLocaleString("en-GB");
  const stamp = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/London",dateStyle:"medium",timeStyle:"short"}).format(new Date(snapshot.updatedAt));
  const cards = games.slice(0,4).map((g,i) => {
    const x = i%2 ? 820 : 70, y = i<2 ? 330 : 690, p = g.progress, pct = p?.total ? Math.max(0,Math.min(100,p.percent||0)) : 0, s=g.stats||{};
    return '<g><rect x="'+x+'" y="'+y+'" width="710" height="300" rx="24" fill="#211b2d" stroke="#40334f" stroke-width="2"/>'+
      '<text x="'+(x+34)+'" y="'+(y+58)+'" fill="#f4efff" font-family="DejaVu Sans" font-size="27" font-weight="700">'+esc(g.name)+'</text>'+
      '<text x="'+(x+34)+'" y="'+(y+92)+'" fill="#aaa0b9" font-family="DejaVu Sans" font-size="17">By '+esc(g.creator||"Roblox")+'</text>'+
      '<text x="'+(x+34)+'" y="'+(y+153)+'" fill="#d9c6f5" font-family="DejaVu Sans" font-size="19">BADGE PROGRESS</text>'+
      '<text x="'+(x+676)+'" y="'+(y+153)+'" text-anchor="end" fill="#e18ac8" font-family="DejaVu Sans" font-size="30" font-weight="700">'+(p?.total?pct+"%":"—")+'</text>'+
      '<rect x="'+(x+34)+'" y="'+(y+176)+'" width="642" height="18" rx="9" fill="#ffffff" fill-opacity=".12"/>'+
      '<rect x="'+(x+34)+'" y="'+(y+176)+'" width="'+(642*pct/100)+'" height="18" rx="9" fill="url(#bar)"/>'+
      '<text x="'+(x+34)+'" y="'+(y+235)+'" fill="#aaa0b9" font-family="DejaVu Sans" font-size="17">'+(p?.total?fmt(p.earned)+" / "+fmt(p.total)+" badges":"Badge progress unavailable")+'</text>'+
      '<text x="'+(x+34)+'" y="'+(y+270)+'" fill="#827891" font-family="DejaVu Sans" font-size="14">Playing '+fmt(s.playing)+'  ·  Visits '+fmt(s.visits)+'</text></g>';
  }).join("");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1120" viewBox="0 0 1600 1120"><defs>'+
    '<radialGradient id="bg" cx="82%" cy="0%" r="75%"><stop offset="0" stop-color="#342047"/><stop offset="1" stop-color="#100d18"/></radialGradient>'+
    '<linearGradient id="bar"><stop stop-color="#9b72e8"/><stop offset="1" stop-color="#e18ac8"/></linearGradient></defs>'+
    '<rect width="1600" height="1120" fill="url(#bg)"/>'+
    '<text x="70" y="78" fill="#c18bff" font-family="DejaVu Sans" font-size="18" letter-spacing="5">THE MAYOR\'S ROBLOX HUB</text>'+
    '<text x="70" y="160" fill="#f4efff" font-family="DejaVu Sans" font-size="58" font-weight="700">Saturday Gaming Tracker</text>'+
    '<text x="70" y="205" fill="#aaa0b9" font-family="DejaVu Sans" font-size="22">Weekly multiplayer progress · @'+esc(profile.name)+'</text>'+
    '<rect x="70" y="238" width="1460" height="66" rx="18" fill="#1b1726" stroke="#30283e"/>'+
    '<text x="105" y="279" fill="#aaa0b9" font-family="DejaVu Sans" font-size="18">TOTAL ROBLOX BADGES</text>'+
    '<text x="470" y="282" fill="#f4efff" font-family="DejaVu Sans" font-size="30" font-weight="700">'+fmt(snapshot.me.badges?.length||0)+'</text>'+
    '<text x="1490" y="279" text-anchor="end" fill="#aaa0b9" font-family="DejaVu Sans" font-size="17">UPDATED '+esc(stamp.toUpperCase())+' UK TIME</text>'+
    cards+
    '<text x="70" y="1060" fill="#aaa0b9" font-family="DejaVu Sans" font-size="16">Progress measures badges earned against each game\'s enabled public badge catalogue.</text>'+
    '<text x="1530" y="1060" text-anchor="end" fill="#c18bff" font-family="DejaVu Sans" font-size="16">THEMAYORSDEN.GITHUB.IO</text></svg>';
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  const filename = "saturday-gaming-tracker.png";
  const embed = {title:"Saturday Gaming Tracker",url:"https://themayorsden.github.io/mayors-roblox-hub/",image:{url:"attachment://"+filename},color:12683775};
  const send = async (url, method, threadName) => {
    const payload = {embeds:[embed],attachments:[{id:0,filename}]};
    if (threadName) payload.thread_name = threadName;
    const form = new FormData();
    form.append("payload_json",JSON.stringify(payload));
    form.append("files[0]",new Blob([png],{type:"image/png"}),filename);
    const res = await fetch(url,{method,body:form}), raw=await res.text();
    if (!res.ok) throw new Error("Discord upload failed: HTTP "+res.status+" "+raw.slice(0,400));
    return raw ? JSON.parse(raw) : {};
  };
  const base = webhook.replace(/\/$/,"");
  if (state?.threadId && state?.messageId) {
    await send(base+"/messages/"+state.messageId+"?thread_id="+state.threadId,"PATCH");
    state.updatedAt=snapshot.updatedAt;
    await fs.writeFile(statePath,JSON.stringify(state,null,2)+"\n");
    console.log("Updated dashboard graphic in Discord forum thread "+state.threadId+".");
  } else {
    const created=await send(base+"?wait=true","POST","Saturday Gaming Tracker");
    if (!created.channel_id || !created.id) throw new Error("Discord did not return forum post IDs.");
    state={threadId:created.channel_id,messageId:created.id,updatedAt:snapshot.updatedAt};
    await fs.writeFile(statePath,JSON.stringify(state,null,2)+"\n");
    console.log("Created dashboard graphic forum post in thread "+state.threadId+".");
  }
}
