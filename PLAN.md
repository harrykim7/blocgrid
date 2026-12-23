# BlocGrid Implementation Plan

> **For Claude Code:** Save this as `PLAN.md` in an empty repo. Build one task at a time, in order, ticking boxes as you go. If the superpowers plugin is installed, use `superpowers:executing-plans`. Stop at the **GATE** after Task 5 and wait for Harry.

**Goal:** A free daily 3×3 grid game that plays like GeoGrid, where every row and column is about geopolitics or international relations.

**Architecture:** A Python pipeline turns sourced category files into frozen daily boards. A Cloudflare Worker serves today's board, checks guesses and counts answers in D1. A React app draws the game. The browser never receives the answers until the player finishes.

**Tech stack:** Python 3.12 + uv + pytest; Vite + React + TypeScript + Vitest; Cloudflare Workers (static assets) + D1; Playwright.

`BlocGrid` is a working title. Its availability has not been checked. Keep the name in one constant, `SITE_NAME`.

---

# Part 1: Design

## What we are matching

Seen on the live GeoGrid site on 23 Dec 2026.

| GeoGrid feature | Ours | When |
|---|---|---|
| Daily 3×3 board, resets at the player's local midnight | Same | v1 |
| 10 guesses, each country once per board | Same | v1 |
| Unlimited-guesses switch, plus a setting to default it on | Same | v1 |
| Score starts at 900; each filled cell replaces 100 with its rarity %; lowest wins | Same | v1 |
| Six rarity tiers with a pop-out key | Same cut-offs, our own names | v1 |
| `···` on each category opens its definition and source | Same, plus as-of date and contested cases | v1 |
| Finish & reveal; Share board | Same | v1 |
| Archive calendar, random old board | Same | v1 |
| Statistics: streaks, average, best, win %, tier totals, score distribution | Same | v1 |
| Searchable Categories Atlas | Same | v1 |
| How to play, suggest a category, feedback | Same (last two are a `mailto:` or form link) | v1 |
| Create a board (shows the answer count per cell) and community boards | Same | v1.1 |
| Gazette: themed special editions with a different skin | "Dispatch" | v1.2 |
| World / USA tabs | Today / Cold War tabs | v2 |
| Live 1v1 | Same | v2 |
| Accounts, paid pass, ads | Not planned | n/a |

Match the layout and the rules. Do **not** copy GeoGrid's name, code, wording, icons or colours.

## Layout

```
 [Dispatch]            BLOCGRID              [Create] [Menu]
                    ( Today | Cold War )          <- hidden until v2

 ┌────────┬────────┬────────┬────────┐   ┌──────────┐
 │ Board  │ Nuclear│ Mon-   │ Coup   │   │ Score    │
 │   12   │ armed  │ archy  │ since  │   │   900    │
 ├────────┼────────┼────────┼────────┤   ├──────────┤
 │ BRICS  │   +    │        │        │   │ Guesses  │
 ├────────┼────────┼────────┼────────┤   │  10/10   │
 │ In Asia│        │        │        │   │ ∞ switch │
 ├────────┼────────┼────────┼────────┤   ├──────────┤
 │ Not in │        │        │        │   │Rarity key│
 │ the ICC│        │        │        │   │ Share    │
 └────────┴────────┴────────┴────────┘   │ Finish   │
                                         └──────────┘
```

The sketch shows layout only; it is not a checked board. Under 720 px wide, the side panel moves below the grid and the grid fills the width.

**Look:** dark map-room. Page `#0F1F24`, category tile `#1B333A`, empty cell `#132A30`, text `#EAF2F1`, accent `#F2B544`. IBM Plex Sans Condensed on tiles, IBM Plex Sans elsewhere. A filled cell shows the flag, country name, share % and tier icon.

**Tiers:**

| Share of answers | Tier | Icon |
|---|---|---|
| ≥ 25% | Headline | 🟦 |
| ≥ 10% | Briefing | 📄 |
| ≥ 5% | Cable | 📨 |
| ≥ 2% | Backchannel | 🤝 |
| ≥ 0.5% | Classified | 🗝️ |
| < 0.5% | Top Secret | 🕶️ |

## The four decisions that matter

### 1. Every fact has dates and one of four states

GeoGrid's facts mostly hold still. These do not. Examples from the last year:

- **ICC:** Hungary [cancelled its withdrawal](https://www.icc-cpi.int/news/international-criminal-court-welcomes-decision-hungary-remain-state-party-rome-statute) days before it took effect. Niger, Burkina Faso and Mali [gave notice in June 2026](https://www.hrw.org/news/2026/07/02/sahel-countries-withdrawal-from-icc-betrays-victims), effective a year later. Venezuela and Chad [followed](https://www.news4jax.com/news/world/2026/09/11/as-trump-squeezes-the-international-criminal-court-more-countries-are-leaving/). All five are still parties today.
- **OPEC:** the UAE [left on 1 May 2026](https://www.gisreportsonline.com/?p=93038), leaving 11 members.
- **BRICS:** Saudi Arabia is on the official list but [has never confirmed joining](https://www.businesstoday.in/latest/trends/photo/brics-quietly-grew-from-5-countries-to-11-heres-exactly-who-joined-when-and-the-one-holdout-554989-2026-09-11).
- **Mine Ban Treaty:** five states [withdrew](https://www.armscontrol.org/node/15044). Ukraine [says it has suspended participation](https://lop.parl.ca/en/researchpublications/202520e), which other parties reject.

So each country–category pair is one of:

| State | What happens to a guess |
|---|---|
| `yes` | Correct |
| `contested` | Correct, with a one-line note. Does not count toward a cell's minimum answers |
| `no` | Wrong, costs a guess |
| `unknown` (no data) | Rejected, costs nothing |

Missing data must never silently become `no`.

Withdrawals count from the day they take effect, not the day they are announced. A published board stores its answers permanently, so later events never change an old board.

### 2. Boards start from a headline category

I tested 35 draft categories over 197 countries. The lists were typed from memory, so treat the numbers as indicative.

- With a floor of five answers per cell, random boards almost never used the best categories. NATO appeared in 9% of valid boards, BRICS in 1%, and OPEC, ASEAN and nuclear states in under 1%. Boards filled up with ICC and conscription instead.
- With a floor of three, and the board built around a chosen headline category, there is plenty of room: BRICS had 6,835 valid boards, OPEC 7,431, nuclear states 16,702 and NATO 20,738.

**Rule:** pick the headline category first, then fill in the other five. Floor of three `yes` answers per cell.

### 3. Rarity must work with ten players

"Percent of players who chose this" means nothing at launch. Blend real counts with a starting estimate:

```
share = (n + K·p) / (N + K)      K = 50
```

- `n` = players who put this country in this cell, `N` = all correct answers in the cell, including the current one
- `p` = the country's share of fame among the cell's valid answers, where fame = (English Wikipedia pageviews over 12 months)^0.75

At N = 0 this is pure estimate. By N = 500 it is about 91% real players. A player's score uses the share at the moment of each guess and does not change afterwards.

### 4. Who counts as a country

197 entries: the 193 UN members, plus the Holy See, Palestine, Kosovo and Taiwan. State this on the How to Play page as a gameplay choice, not a legal position. A treaty or body that one of the four cannot join is `no`, not `unknown`.

## Approaches considered

| Approach | For | Against |
|---|---|---|
| **Worker + D1 (chosen)** | Free to run, live rarity, answers stay hidden, one deploy | Daily write cap (below) |
| Fully static site | Simplest possible | No real rarity, answers visible in the page source |
| Next.js + hosted Postgres | Familiar, room to grow | More moving parts for no gain at this size |

**Capacity on the free plan:** D1 allows [100,000 rows written a day](https://developers.cloudflare.com/d1/platform/pricing/), and [queries fail once you pass it](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/). A full game writes about 18 rows, so the ceiling is roughly 5,500 full games a day. Past that, fall back to the starting estimate; never block play. The next step up is $5 a month.

## Launch categories

★ = can be a headline. Anything not marked as a dataset is a hand-entered list from the body's own membership page.

| Family | Categories | Source |
|---|---|---|
| bloc | ★NATO · ★EU · Eurozone · ★BRICS · ★SCO · ★ASEAN · ★G20 (countries only) · ★OPEC · ★Arab League · ★African Union · OECD · ★Commonwealth | Each organisation |
| law | Party to the ICC · Not party to the ICC · Party to the nuclear ban treaty (TPNW) · Has not ratified the test ban treaty (CTBT) · Not party to the Mine Ban Treaty · Party to the cluster munitions convention · Not party to UNCLOS | UN Treaty Collection, UNODA |
| un | ★On the Security Council this year · Permanent, or elected 5+ times · Never on the Security Council · Did not vote for UNGA ES-11/1 (2 March 2022) · Top 20 peacekeeping contributor | UN |
| security | ★Nuclear-armed · ★Major non-NATO ally of the US · Has conscription · No standing army · State-based conflict on its territory last year · Military spending over 2.5% of GDP · Top 20 military spender | Lists; UCDP; SIPRI |
| regime | Liberal democracy · Electoral autocracy · Closed autocracy · Monarchy · ★Successful coup since 2000 | V-Dem; Powell & Thyne |
| diplomacy | ★Recognises Taiwan (ROC) · Does not recognise Palestine · Under a UN Security Council sanctions regime | Foreign ministries, UN |
| history | ★Former Soviet republic · Former British rule · Former French rule · Independent since 1990 · Founding UN member · Non-Aligned Movement member | UN, NAM |
| economy | Has an active IMF programme · Low-income country · Top 20 GDP · Fuels over half of goods exports | IMF, World Bank |
| geography | Landlocked · No land borders · 5+ land neighbours · Borders Russia or China · In Asia · In Africa · In the Americas · In Europe | UN M49, `world-countries` |

**Left out on purpose:** "US ally", "Belt and Road member", "hosts a US base", "in a territorial dispute". None has an authoritative list, so every board would start an argument.

## Data licences

| Source | Terms | What to do |
|---|---|---|
| V-Dem v16 | [CC BY-SA 4.0](https://v-dem.net/data/the-v-dem-dataset/) | Cite it. Publish our derived regime lists under the same licence |
| UCDP 26.1 | [CC BY 4.0](https://api.ourworldindata.org/v1/indicators/1270098.metadata.json) | Cite it. Use the bulk CSV; the [API now needs a token](https://ucdp.uu.se/apidocs/) |
| SIPRI | [Free for non-commercial use with credit; permission needed above 10% of a dataset](https://www.sipri.org/about/terms-and-conditions) | Show only who passes the threshold, never the figures. **A site with ads counts as commercial.** If ads are ever added, remove both SIPRI categories first or get a licence |
| Our World in Data | Its own work is CC BY; [third-party data keeps its original terms](https://ourworldindata.org/how-to-use-our-world-in-data) | Check the original source each time |
| Powell & Thyne, World Bank, IMF, Wikimedia | **Not checked** | Check and record terms in Task 3 before use |

## Not in v1

Accounts, ads, comments, a mobile app, translations, difficulty levels, and any AI-generated facts.

---

# Part 2: Build v1

## Global constraints

- Country key is ISO 3166-1 alpha-2; Kosovo is `XK`.
- Every category has a source URL, an accessed date, a one-sentence rule and a `review_by` date. The build fails without them.
- Claude Code must **not** fill in memberships from memory. Open the source, enter the list, record the date. If a source can't be opened, leave the category out and list it for Harry.
- `to` dates are exclusive: a member with `to: 2026-05-01` is not a member on 1 May.
- No ads, analytics cookies or personal data. A player is a random ID in localStorage.
- The answers for a board leave the server only through `/api/reveal`.
- Everything works by keyboard. No information is carried by colour alone.

## Review focus

The five things most likely to hurt a real player. Each has a test in the task named.

1. Types "Burma", "Ivory Coast", "Turkey", "DRC" or "Holland": the right country is offered (Task 1).
2. Leaves a board open past midnight: they finish the same board, and the streak goes to the board's date (Task 8).
3. D1 hits its daily cap: guesses still work, using the starting estimate (Task 7).
4. Double-clicks or loses connection mid-guess: one answer counted, one guess spent (Tasks 7 and 8).
5. localStorage is blocked or corrupt: the game still plays, and only saving is lost (Task 8).

## Files

```
data/categories/*.yaml        one file per category
data/raw/                     downloaded datasets (git-ignored)
data/build/                   countries.json, categories.json, boards.json
data/LICENSES.md
pipeline/                     roster.py  categories.py  derive.py
                              fame.py  generate.py  schedule.py  cli.py
pipeline/tests/
shared/                       types.ts  rarity.ts
worker/                       index.ts  boards.ts  guesses.ts
worker/migrations/0001_init.sql
src/                          App.tsx, components/, pages/, lib/
e2e/
```

---

### Task 1: Country roster

**Files:** `pipeline/roster.py`, `pipeline/tests/test_roster.py`, output `data/build/countries.json`

**Produces:** `load_roster() -> dict[str, Country]`, where `Country` has `iso2, iso3, name, aliases: list[str], region, landlocked: bool, neighbours: list[str]`; and `resolve(text: str) -> str | None`

- [ ] Write failing tests:
```python
def test_size():
    r = load_roster()
    assert len(r) == 197
    assert {"VA", "PS", "XK", "TW"} <= set(r)

@pytest.mark.parametrize("text,iso", [
    ("Burma", "MM"), ("Ivory Coast", "CI"), ("cote d'ivoire", "CI"),
    ("Turkey", "TR"), ("Türkiye", "TR"), ("DRC", "CD"), ("Holland", "NL"),
    ("Swaziland", "SZ"), ("South Korea", "KR"), ("UAE", "AE"), ("UK", "GB")])
def test_alias(text, iso):
    assert resolve(text) == iso

def test_ambiguous_names_do_not_guess():
    assert resolve("Congo") is None
    assert resolve("Korea") is None
```
- [ ] Build from the `world-countries` npm data plus a hand-kept alias file. Match without case, accents or punctuation.
- [ ] `uv run pytest pipeline/tests/test_roster.py` passes. Commit.

### Task 2: Category format and loader

**Files:** `pipeline/categories.py`, `pipeline/tests/test_categories.py`, first files `opec.yaml`, `icc-party.yaml`, `icc-nonparty.yaml`, `brics.yaml`, `mine-ban-nonparty.yaml`

**Produces:** `load_category(path) -> Category`; `state(cat, iso, on: date) -> Literal["yes","no","contested","unknown"]`; `members(cat, on: date) -> set[str]` (`yes` only)

Format:
```yaml
id: opec
label: OPEC member
family: bloc
headline: true
rule: Full members only. OPEC+ partners do not count.
source: {name: OPEC, url: "https://...", licence: "...", accessed: 2026-12-23}
review_by: 2027-06-30
members:
  - {iso: AE, from: 1967-01-01, to: 2026-05-01}
contested: []        # - {iso: SA, from: ..., note: "..."}
unknown: []
```
A complement category uses `complement_of: icc-party` instead of `members`. In a complement, `yes` and `no` swap; `contested` and `unknown` stay as they are.

- [ ] Write failing tests:
```python
def test_uae_leaves_opec():
    c = load("opec")
    assert state(c, "AE", date(2026, 4, 30)) == "yes"
    assert state(c, "AE", date(2026, 5, 1)) == "no"
    assert len(members(c, date(2026, 12, 23))) == 11

def test_icc_notice_is_not_exit():
    c = load("icc-party")
    today = date(2026, 12, 23)
    assert all(state(c, i, today) == "yes" for i in ["HU","BF","ML","NE","VE","TD"])
    assert len(members(c, today)) == 125
    assert state(c, "NE", date(2027, 6, 30)) == "no"

def test_contested_survives_complement():
    assert state(load("brics"), "SA", date(2026, 12, 23)) == "contested"
    assert state(load("mine-ban-nonparty"), "UA", date(2026, 12, 23)) == "contested"

def test_finland_mine_ban():
    c = load("mine-ban-nonparty")
    assert state(c, "FI", date(2026, 1, 9)) == "no"
    assert state(c, "FI", date(2026, 1, 10)) == "yes"
```
- [ ] Add validation tests: a missing source, rule or `review_by`, an unknown ISO code, `to` before `from`, and a country listed twice for overlapping dates each raise `CategoryError` naming the file.
- [ ] Implement, enter the five files from their sources, pass, commit. If a source disagrees with a test, stop and show Harry both.

### Task 3: Fill the launch categories

**Files:** the rest of `data/categories/*.yaml`, `pipeline/derive.py`, `data/LICENSES.md`, `pipeline/tests/test_facts.py`

**Produces:** `derive_threshold(rows, column, op, value) -> dict[iso, state]` and `derive_top_n(rows, column, n) -> dict[iso, state]`. A country with no row is `unknown`.

- [ ] Check the terms of Powell & Thyne, World Bank, IMF and Wikimedia. Record every source in `LICENSES.md`. Drop any that doesn't allow this use and tell Harry.
- [ ] Test `derive_threshold` with values 2.4, 2.5, 2.6 and missing against `> 2.5`: expect `no`, `no`, `yes`, `unknown`.
- [ ] For each dataset category, print the five countries closest to the cut-off for Harry to look over.
- [ ] Add one test per category with the expected member count and two easy-to-miss cases (one in, one out), taken from the source page.
- [ ] `uv run python -m pipeline.cli check` prints every category with its count, contested list and `review_by`. Commit.

### Task 4: Fame estimate

**Files:** `pipeline/fame.py`, `pipeline/tests/test_fame.py`

**Produces:** `cell_prior(answers: set[str], views: dict[str, int]) -> dict[str, float]`

- [ ] Write failing tests: values sum to 1; with views A=160,000 and B=10,000 the result is A≈0.889, B≈0.111; a country with no views gets the lowest view count in the roster, never 0.
- [ ] Fetch 12 months of English Wikipedia pageviews per country from the Wikimedia API and cache to `data/raw/`. Check by eye that titles such as Georgia and Jordan point to the country article.
- [ ] Pass, commit.

### Task 5: Board generator

**Files:** `pipeline/generate.py`, `pipeline/schedule.py`, `pipeline/cli.py`, tests for both

**Produces:** `generate(cats, on: date, headline: str, seed: int) -> Board`; `schedule(cats, start: date, days: int, seed: int) -> list[Board]`; output `boards.json`

A valid board:
1. Contains the chosen headline, in any row or column.
2. Uses at most two categories from one family.
3. Has at least three `yes` answers in every cell.
4. Can be completed with nine different countries (bipartite matching on `yes` answers).
5. Has no pair where 95% or more of the smaller list sits inside the larger, such as Eurozone × EU.
6. Has no category together with its own complement.

Among valid candidates, prefer the one with the most cells holding 5 to 30 answers.

Schedule rules: no category twice within 4 days, no headline twice within 10 days, no row–column pair twice within 60 days.

- [ ] Write one failing test per rule above, plus: the same seed gives the same board; 60 days schedule without error; every headline appears at least twice in 60 days.
- [ ] Implement. For the chosen headline, list the categories compatible with it, then search combinations.
- [ ] Freeze each board with its labels, rules, sources, `yes` lists, contested notes and priors. Rebuilding must never change a board already in `boards.json`; test this by editing a category and re-running.
- [ ] `cli preview --days 14` prints each board with answer counts and example answers. `cli approve <id>` marks it ready. Only approved boards ship.
- [ ] Pass, commit.

> ## GATE: Harry plays 14 boards on paper
>
> Play them with two or three people from the program before any website work. Continue if most boards make people argue about answers, not about whether the category is fair. If not, fix the category list first. This is the cheapest point to find out.

### Task 6: Rarity

**Files:** `shared/types.ts`, `shared/rarity.ts`, `shared/rarity.test.ts`

**Produces:** `share(n: number, total: number, prior: number, k = 50): number` (0–100), `tier(share: number): Tier`, `score(cells: (number | null)[]): number`

- [ ] Write failing tests: `share(0, 0, 0.2) === 20`; `share(10, 50, 0.2) === 20`; `share(50, 950, 0.1) === 5.5`; tier edges at exactly 25, 10, 5, 2 and 0.5 land in the higher-share tier; an empty board scores 900; one cell at 5.5 gives 805.5.
- [ ] Implement, pass, commit. Display whole numbers; store one decimal.

### Task 7: Worker API

**Files:** `worker/*`, `worker/migrations/0001_init.sql`, `wrangler.jsonc`, tests

```sql
CREATE TABLE guesses (board_id INTEGER, cell INTEGER, player_id TEXT, iso TEXT,
  PRIMARY KEY (board_id, cell, player_id)) WITHOUT ROWID;
CREATE TABLE counts (board_id INTEGER, cell INTEGER, iso TEXT, n INTEGER NOT NULL,
  PRIMARY KEY (board_id, cell, iso)) WITHOUT ROWID;
```

**Produces:**

| Route | Returns |
|---|---|
| `GET /api/board?date=YYYY-MM-DD` | Board number, labels, rules, sources. No answers |
| `GET /api/boards` | Number and date of every open board |
| `POST /api/guess` `{boardId, cell, iso, playerId}` | `{result, share?, note?}` |
| `POST /api/reveal` `{boardId}` | Every valid answer per cell with its current share |

- [ ] Write failing tests:
  - a board dated later than now + 14 hours UTC returns 404 (the furthest-ahead time zone)
  - the board response contains no answer lists
  - `yes` returns `correct` with a share; `contested` returns `contested` with a share and note; `no` returns `wrong`; `unknown` returns `unknown`
  - the same player sending the same cell twice raises the count by one
  - a second, different answer from that player for that cell does not change the counts
  - when D1 throws, a correct guess still returns `correct`, with the share taken from the prior
  - bad cell, ISO code or board number returns 400
- [ ] Implement. Insert the guess first; raise the count only if the insert added a row; then work out the share.
- [ ] Pass, commit.

### Task 8: The game

**Files:** `src/components/{Board,Cell,CategoryTile,GuessDialog,SidePanel,RarityKey}.tsx`, `src/lib/{game,storage,api}.ts`, tests

**Produces:** `reduce(state: GameState, event: GameEvent): GameState`; `loadGame(boardId)`, `saveGame(state)`

- [ ] Write failing tests for `reduce`: a wrong guess costs one; `unknown` costs none; reusing a country is refused and costs none; ten guesses used ends the game unless unlimited is on; unlimited can be switched only before the first guess; a second submit while one is waiting is ignored; a network failure costs none.
- [ ] Write failing tests for storage: blocked or corrupt localStorage gives a fresh, playable game; a finished board is credited to its own date.
- [ ] Build the layout above. Clicking a cell opens a dialog with the two categories and a search box over names and aliases. "Congo" and "Korea" show both countries. Never hint which countries fit.
- [ ] A contested answer fills the cell and shows its note.
- [ ] Playwright: complete a cell using only the keyboard; check the layout at 375 px and 1280 px. Commit.

### Task 9: Finish, reveal and share

**Files:** `src/components/{RevealPanel,ShareButton}.tsx`, `src/lib/share.ts`, tests

- [ ] "Finish & reveal" turns on after the first guess and asks for confirmation if guesses remain.
- [ ] The reveal lists each cell's answers from most to least common, with contested notes and a link to the source.
- [ ] Test the exact share text:
```
BlocGrid #12 · 412
🟦📄🕶️
📨⬛🟦
🗝️🤝📄
```
  Empty cells are ⬛. Unlimited games add ` ∞` after the score. The site link goes on a last line.
- [ ] Pass, commit.

### Task 10: Archive, statistics, settings, help

**Files:** `src/pages/{Archive,Stats,HowToPlay}.tsx`, `src/components/{Menu,Settings}.tsx`, `src/lib/stats.ts`, tests

- [ ] Test `stats(games)`: streaks count only boards finished on their own local date; archive games count toward totals but not streaks; unlimited games are kept separate; a win is nine filled cells within ten guesses.
- [ ] Archive is a month calendar showing each board's number and your score, with a random-board button.
- [ ] How to Play covers the rules, tiers, starting estimate, contested answers and the 197-country choice.
- [ ] Pass, commit.

### Task 11: Categories Atlas

**Files:** `src/pages/Atlas.tsx`, test

- [ ] Searchable list by family. Each entry shows the rule, source, licence, date checked and contested cases. It does not show the member list, because that would solve the board.
- [ ] The `···` on a tile opens that entry.
- [ ] Footer carries the V-Dem, UCDP and SIPRI credits. Commit.

### Task 12: Launch

- [ ] Approve at least 60 boards.
- [ ] Add `cli audit`: lists categories past `review_by`, and upcoming boards whose answers would now differ. Run it weekly in GitHub Actions and open an issue if it finds anything.
- [ ] Before launch, re-check every bloc and treaty list against its source. The Security Council's elected members change on 1 January.
- [ ] Set a 1,000-character limit on request bodies and a rate limit on `/api/guess`.
- [ ] Check the site name for existing sites and trademarks, then set `SITE_NAME`.
- [ ] `npx wrangler d1 migrations apply`, `npx wrangler deploy`, then play today's board on a phone. Commit and tag `v1.0`.

---

# Part 3: After launch

Write a separate plan for each. Start one only if people are coming back daily.

1. **v1.1 Create and community.** Pick six categories, see the live answer count per cell, share a link. The public list needs hide and report controls first.
2. **v1.2 Dispatch.** Occasional themed boards in a newspaper skin: "UNGA week", "2026 in review", "Sanctions".
3. **v2 Cold War tab.** Boards set on 1 January 1985. The dated memberships already support this, but it needs its own roster (USSR, Yugoslavia, two Germanys, two Yemens) and full historical dates. This is the feature GeoGrid can't easily copy.
4. **v2 Live 1v1.** Cloudflare Durable Objects, one room per match.

# First prompt for Claude Code

> Read PLAN.md in full. Do Task 1 only, tests first. When it passes, show me the test output and any alias you were unsure about, then stop.
