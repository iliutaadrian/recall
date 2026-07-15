<div align="center">

# 🧠 Recall

**Self-hosted spaced-repetition flashcards, scheduled by FSRS-6 — with an iPhone widget.**

*Anki's brain, without Anki's $24.99 iOS app.*

<br>

<img src="docs/home.png" width="230" alt="Deck list with due badges"> <img src="docs/card-answer.png" width="230" alt="Reviewing a card — Again / Hard / Good / Easy"> <img src="docs/stats.png" width="230" alt="Progress: activity heatmap, due forecast, card maturity">

</div>

---

## Why this exists

Three honest reasons:

1. **I'm cheap.** Anki is a fantastic program, but the official iPhone app costs **$24.99**. Recall runs as a PWA on my phone for the price of a Docker container I was already paying for (free).
2. **I wanted a home-screen widget.** One glance at my phone tells me how many cards are waiting and whether my streak survives the day. No app store, no Swift — a 60-line [Scriptable](https://scriptable.app) script talks to my server.
3. **I want to experiment with FSRS.** The scheduling algorithm is the interesting part of spaced repetition. Owning the whole stack — scheduler, data, UI — means every knob (target retention, learning steps, fuzz, per-deck parameters) is mine to turn, and every review is a data point I keep.

<div align="center">
<img src="docs/widget.png" width="280" alt="iPhone home-screen widget: 35 cards to study, 2 day streak">

*The widget that started it all.*
</div>

---

## What it does

| | |
|---|---|
| 🗂 **Deck tree** | Decks nest with `::` paths (`Spanish Essentials::01. Greetings`), Anki-style. Tap a parent to study its whole subtree; badges show learning / due / new counts per node. |
| 🧮 **Real FSRS-6 scheduling** | The same modern algorithm Anki ships today (via [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)), not a hand-rolled SM-2 clone. Four grades — Again / Hard / Good / Easy — each button previews exactly when you'd see the card next (`<1m`, `2d`, `4mo`…). |
| 🎛 **Per-deck tuning** | Desired retention (0.70–0.98), new cards/day, reviews/day, card order, front↔back flip, exclude-from-daily — all adjustable in Settings, per deck or per group. |
| 📈 **Progress view** | GitHub-style activity heatmap, 7-day due forecast, card maturity breakdown (New / Learning / Young / Mature), streak counter. |
| 🔄 **Cross-device sync** | Review on the phone at lunch, continue on the laptop at night. Last-write-wins key sync — offline reviews are safe and merge when you're back. |
| 📱 **PWA + offline** | Installs to the home screen, service worker caches the app shell, keyboard shortcuts on desktop (`space` flip, `1–4` grade). |
| 🖼 **Media cards** | Images and audio live next to their deck (`decks/<deck>/media/`) and are served by the same process. |
| 🏠 **Self-hosted, one container** | A single Node/Express process serves the app, assembles decks, stores progress. CasaOS-ready compose file for homelab tiles. |

<div align="center">
<img src="docs/card-front.png" width="230" alt="Card front — question only"> <img src="docs/settings.png" width="230" alt="Per-deck settings: retention, new per day, order, exclude, flip">
</div>

---

## The algorithm (FSRS), explained

### The plain-English version

Your memory of a fact decays predictably. Review it *just before* you'd forget it, and two things happen: you almost always get it right, and the memory becomes dramatically more durable — so the next review can wait much longer. Do this repeatedly and intervals stretch from minutes → days → months → years, while you only ever review a small daily handful.

**FSRS** (Free Spaced Repetition Scheduler) is the state-of-the-art open-source model of that decay. Instead of fixed multipliers (the 1980s SM-2 approach), it tracks three numbers per card:

- **Difficulty (D)** — how inherently hard *this* card is for *you* (1–10).
- **Stability (S)** — how long the memory currently lasts: the number of days until your recall probability drops to 90%.
- **Retrievability (R)** — the probability you can recall the card *right now*, computed from S and the time since you last saw it.

Every time you grade a card (Again / Hard / Good / Easy), FSRS updates D and S using 21 parameters fitted to hundreds of millions of real Anki reviews, then schedules the next review for the moment R will sink to your **target retention** (90% by default). That's the whole trick: *the schedule falls out of the model.*

### The lifecycle of a card

```
             Good (graduates through 1m → 10m steps)
  NEW ──────────────────────────────▶ LEARNING ──────▶ REVIEW ──┐
                                         ▲                      │  Again
                                         │     RELEARNING ◀─────┘  (lapse)
                                         └──── (10m step, then back to Review)
```

- **New** — never studied. Enters via the daily new-card budget (default 20/group).
- **Learning** — short intra-day steps (`1m`, `10m`) until the card graduates.
- **Review** — the long game. Intervals grow with stability; capped at `maxIvl` (365d here).
- **Relearning** — failed a review ("Again")? Quick `10m` rehab step, then back into Review with reduced stability.

### The technical version

The forgetting curve FSRS-6 uses is a power law (flatter tail than an exponential — closer to how memory actually behaves):

```
R(t, S) = (1 + FACTOR · t/S)^DECAY
```

The next interval is solved directly from it for your requested retention `r`:

```
I(r, S) = S · (r^(1/DECAY) − 1) / FACTOR
```

so at the default `r = 0.9`, the interval is exactly the card's stability; drop `r` to 0.8 and intervals stretch ~2×, raise it to 0.95 and they shrink. **One dial trades daily workload against forgetting rate** — this is the `Desired retention` field in Settings.

On each grade, stability updates through one of three branches:

- **Successful review** — stability *grows* by a factor that is larger when the card was easy for you (low D), when the memory was mature (high S grows slower — saturation), and when you were close to forgetting (low R gives a bigger boost — the spacing effect, quantified):

  ```
  S′ = S · (1 + e^w8 · (11 − D) · S^(−w9) · (e^(w10·(1−R)) − 1) · hardPenalty · easyBonus)
  ```

- **Lapse ("Again")** — stability collapses to a fraction, based on D, S and R.
- **Same-day re-review** — a separate short-term memory formula handles intra-day steps.

Difficulty nudges toward easier on Easy, harder on Again, with mean-reversion so no card gets permanently condemned. A small deterministic **fuzz** (±5–15%) spreads due dates so reviews don't clump on the same weekday.

Recall uses the reference [`ts-fsrs`](https://github.com/open-spaced-repetition/ts-fsrs) implementation (FSRS-6, 21 default weights), vendored as a single ES module — the exact scheduler math Anki users spent years validating, running client-side in the browser.

**Further reading:** [The FSRS algorithm, formally](https://github.com/open-spaced-repetition/fsrs4anki/wiki/The-Algorithm) · [How it compares to SM-2](https://github.com/open-spaced-repetition/fsrs4anki/wiki)

---

## The iPhone widget

The server exposes a tiny live endpoint:

```
GET /summary   →   {"due":35,"streak":2,"reviewedToday":73,"updated":"23:26"}
```

`due` is the real number of cards you'd face if you opened the app right now — overdue reviews + due learning steps + today's remaining new-card budget, honoring per-deck exclusions. The widget is [`iphone/widget.js`](iphone/widget.js), a Scriptable script that polls the server and caches the last numbers in the Keychain, so it still renders on the subway.

**Setup (2 minutes):**
1. Install [Scriptable](https://apps.apple.com/app/scriptable/id1405459188) (free).
2. New script → paste `iphone/widget.js` → set `BASE` to your server URL.
3. Long-press the home screen → add a small Scriptable widget → point it at the script.

---

## How it's built (and why)

The design goal was *minimum moving parts* — this needs to run for years on a homelab without maintenance.

```mermaid
flowchart LR
    subgraph phone [" iPhone "]
        W["Scriptable widget"]
        P["PWA<br>(browser)"]
    end
    subgraph server [" one Docker container "]
        E["Express server<br>app/server.js"]
        D[("decks/*.json<br>+ media/")]
        S[("state.json<br>progress DB")]
    end
    L["Laptop browser"]

    P -- "reviews · FSRS runs client-side" --> P
    P <-- "POST /api/sync (last-write-wins)" --> E
    L <-- "POST /api/sync" --> E
    W -- "GET /summary" --> E
    E --- D
    E --- S
```

- **One process, one dependency.** A ~190-line Express server serves the static app, assembles `GET /decks.json` in memory from `decks/`, serves media, and owns `state.json`. No database, no build step, no framework.
- **Scheduling happens in the browser.** The client imports `fsrs.js` directly and grades cards locally, then syncs state keys opportunistically (every 20 ratings, on tab hide, on page close). The app is fully usable offline; sync is best-effort.
- **Content vs. progress are strictly separated.** Decks are versioned JSON baked into the image; progress is a single `state.json` bind-mounted on the host. Redeploying the app can never touch your review history.
- **Sync is last-write-wins per key** — trivially simple, and fine for a single user across a few devices. Every synced key carries a timestamp; server and client both keep whichever is newer.

### Deck format

A deck is just JSON — easy to write by hand, generate with a script, or export from anywhere:

```jsonc
{
  "name": "Spanish Essentials::01. Greetings & Politeness",  // "::" nests decks
  "preset": "Spanish",
  "cfg": { "retention": 0.9, "newPerDay": 30, "learnSteps": [1, 10], "maxIvl": 365 },
  "cards": [
    { "id": 1784043627688, "n": 1784043627687,
      "q": "Hello, how's it going?",
      "a": "<div class=\"es\">Hola, ¿qué tal?</div>" }
  ]
}
```

(`id` identifies the card, `n` groups siblings of one note so reviewing one buries the others for the day — HTML and `media/` references welcome in `q`/`a`.)

### Progress state

All of it lives in one flat key-value file:

| Key | Meaning |
|---|---|
| `c.<cardId>` | FSRS card state — difficulty, stability, due date, reps, lapses |
| `h.<date>` | Reviews done that day (feeds streak + heatmap) |
| `nq.<group>` | New-card budget used today per deck group |
| `b.<noteId>` | Sibling buried until date |
| `set.<deck>` | Per-deck setting overrides |

---

## Running it

**Local (Node ≥ 20):**

```bash
cd app && npm install && npm start     # http://localhost:8790
```

**Docker:**

```bash
docker compose up -d       # CasaOS-ready; progress persists in ./state.json
```

**Homelab:** `./deploy.sh` cross-builds the image on a Mac, ships it over SSH (`docker save | scp | docker load`) and restarts the stack — no registry needed. The homelab's `state.json` is the canonical progress store and is never overwritten by a deploy.

---

## Experimenting with FSRS

The reason this is fun to own. Places to poke:

- **`Desired retention`** (Settings, per group) — the single highest-leverage dial. Watch the interval previews on the grade buttons change instantly.
- **`cfg` in any deck JSON** — `learnSteps`, `relearnSteps`, `maxIvl`, `newPerDay` per deck.
- **`schedFor()` in `app/public/index.html`** — where scheduler instances are built; swap in custom FSRS weights (`w: [...]`) here to test parameters fitted to your own review history.
- **`state.json`** — every card's live difficulty/stability is readable JSON. Trivial to analyze, plot, or feed to the [FSRS optimizer](https://github.com/open-spaced-repetition/fsrs-optimizer) once enough reviews accumulate.

---

<div align="center">
<sub>Built out of stubbornness, a $25 grudge, and genuine curiosity about how forgetting works.</sub>
</div>
