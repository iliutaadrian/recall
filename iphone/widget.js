// Recall — iPhone widget (Scriptable app)
// Shows cards-to-work-on + day streak. The Recall server computes these live
// from state.json + decks/ and returns them under "anki.summary" in the
// /api/sync echo (no Mac/launchd push needed).
// Setup: install "Scriptable" (free, App Store) > new script > paste this >
// long-press home screen > add Scriptable widget (small) > choose this script.
//
// Tap-to-open-PWA setup (one time):
//   1. Add Recall to the Home Screen first: open https://recall.iliutaadrian.com
//      in Safari > Share > "Add to Home Screen" (installs the standalone PWA).
//   2. Shortcuts app > + > add action "Open App" > pick "Recall" (the web app).
//   3. Name the shortcut EXACTLY "Open Recall" (must match SHORTCUT below).
//   4. Done — tapping this widget runs that shortcut and opens the PWA.

const BASE = "https://recall.iliutaadrian.com"; // public (works on- and off-LAN)
const SHORTCUT = "Open Recall"; // Shortcuts name that opens the home-screen PWA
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
// tap → run the Shortcut that opens the installed PWA (not Safari)
w.url = "shortcuts://run-shortcut?name=" + encodeURIComponent(SHORTCUT);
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

// tiny freshness footer: last Mac push time, or a dot when showing stale cache
const foot = w.addText(live ? `updated ${data.updated}` : "offline · cached");
foot.font = Font.systemFont(9);
foot.textColor = new Color("#ffffff", 0.4);

Script.setWidget(w);
Script.complete();
