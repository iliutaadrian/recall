// Recall — iPhone widget (Scriptable app)
// Shows cards-to-work-on + day streak. The Recall server computes these live
// from state.json + decks/ and returns them under "anki.summary" in the
// /api/sync echo (no Mac/launchd push needed).
// Setup: install "Scriptable" (free, App Store) > new script > paste this >
// long-press home screen > add Scriptable widget (small) > choose this script.
// Tap opens the site URL directly (Safari / default browser).

const BASE = "https://recall.iliutaadrian.com"; // public (works on- and off-LAN)
const cache = Keychain.contains("recall.anki")
  ? JSON.parse(Keychain.get("recall.anki"))
  : { due: 0, streak: 0, reviewedToday: 0, updated: "" };

// The recall-sync /api/sync store echoes the full key map; Mac writes "anki.summary".
let data = cache, live = false;
try {
  const req = new Request(BASE + "/api/sync");
  req.method = "POST";
  req.headers = { "Content-Type": "application/json" };
  req.body = JSON.stringify({ keys: {} });
  req.timeoutInterval = 5;
  const resp = await req.loadJSON();
  const entry = resp.keys && resp.keys["anki.summary"];
  if (entry && entry.v) {
    data = entry.v;
    Keychain.set("recall.anki", JSON.stringify(data));
    live = true;
  }
} catch (e) { /* off-LAN or Mac asleep: show last cached numbers */ }

const w = new ListWidget();
w.backgroundColor = new Color("#14606b");
// tap → open the site
w.url = BASE;
w.setPadding(14, 16, 14, 16);

const title = w.addText("ANKI");
title.font = Font.semiboldSystemFont(10);
title.textColor = new Color("#ffffff", 0.55);

w.addSpacer();

const due = w.addText(String(data.due));
due.font = Font.boldSystemFont(40);
due.textColor = Color.white();
const dueLabel = w.addText(data.due === 1 ? "card to study" : "cards to study");
dueLabel.font = Font.systemFont(12);
dueLabel.textColor = new Color("#ffffff", 0.75);

w.addSpacer(8);

const streak = w.addText(`🔥 ${data.streak} day streak`);
streak.font = Font.mediumSystemFont(13);
streak.textColor = new Color("#ffffff", 0.9);

// tiny freshness footer: formatted on-device so the timezone is always local
const fmt = ms => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const when = data.updatedAt ? fmt(data.updatedAt) : data.updated;
const foot = w.addText(live && when ? `updated ${when}` : "offline · cached");
foot.font = Font.systemFont(9);
foot.textColor = new Color("#ffffff", 0.4);

// hint iOS to re-run this script soon; actual cadence is still OS-controlled
w.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000);

Script.setWidget(w);
Script.complete();
