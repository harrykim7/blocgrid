// The rules of the game: making a grid, checking guesses, scoring. No page code here.
var Game = (() => {
  const SITE_NAME = "BlocGrid";
  const GUESSES = 10, MIN_ANSWERS = 3, MAX_PER_FAMILY = 2, SUBSET_LIMIT = 0.95;
  const CANDIDATES = 12; // valid grids to compare before keeping the best one
  const PRIOR_WEIGHT = 50; // the estimate counts as much as this many players
  const TIERS = [
    { min: 25, name: "Headline", icon: "🟦", colour: "#29adff" },
    { min: 10, name: "Briefing", icon: "🟩", colour: "#00c853" },
    { min: 5, name: "Cable", icon: "🟨", colour: "#ffe01b" },
    { min: 2, name: "Backchannel", icon: "🟧", colour: "#ff8f00" },
    { min: 0.5, name: "Classified", icon: "🟥", colour: "#ff004d" },
    { min: 0, name: "Top Secret", icon: "🟪", colour: "#a13be8" },
  ];

  const SIM_PLAYERS = 1000, SIM_SKILL = 0.7;
  const RANKS = [
    { min: 95, name: "Secretary-General" },
    { min: 80, name: "Foreign Minister" },
    { min: 60, name: "Ambassador" },
    { min: 35, name: "Consul" },
    { min: 15, name: "Attaché" },
    { min: 0, name: "Intern" },
  ];

  /** Every category as it stands on one day (YYYY-MM-DD). */
  function prepare(data, day) {
    const on = ([, from, to]) => from <= day && day < to;
    const cats = {};
    for (const id in data.cats) {
      const c = data.cats[id];
      const inside = new Set(c.members.filter(on).map(s => s[0]));
      const contested = new Map(c.contested.filter(on).map(s => [s[0], s[3]]));
      const unknown = new Set(c.unknown);
      const yes = new Set(Object.keys(data.countries).filter(iso =>
        !unknown.has(iso) && !contested.has(iso) && inside.has(iso) !== c.complement));
      cats[id] = { ...c, id, yes, contested, unknown };
    }
    return { countries: data.countries, cats, day };
  }

  function stateOf(cat, iso) {
    if (cat.unknown.has(iso)) return "unknown";
    if (cat.contested.has(iso)) return "contested";
    return cat.yes.has(iso) ? "yes" : "no";
  }

  /** A repeatable random number source, for tests. */
  function seeded(n) {
    return () => {
      n = (n + 0x6d2b79f5) | 0;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rng) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Can every cell take a different country? (Bipartite matching.) */
  function canFill(cells) {
    const owner = {};
    const place = (n, seen) => cells[n].some(iso => {
      if (seen.has(iso)) return false;
      seen.add(iso);
      if (!(iso in owner) || place(owner[iso], seen)) { owner[iso] = n; return true; }
      return false;
    });
    return cells.every((_, n) => place(n, new Set()));
  }

  const overlap = (a, b) => [...a.yes].filter(iso => b.yes.has(iso));

  function together(a, b) {
    return a.base !== b.base &&
      overlap(a, b).length < SUBSET_LIMIT * Math.min(a.yes.size, b.yes.size);
  }

  function familiesOk(cats) {
    const n = {};
    return cats.every(c => (n[c.family] = (n[c.family] || 0) + 1) <= MAX_PER_FAMILY);
  }

  /** The best of several random valid grids built round one headline category. */
  function around(head, pool, rng) {
    const friends = pool.filter(c => c !== head && together(head, c));
    const crossing = friends.filter(c => overlap(head, c).length >= MIN_ANSWERS);
    let best = null, bestScore = -1;
    for (let tries = 0, found = 0; tries < 400 && found < CANDIDATES; tries++) {
      const cols = shuffle(crossing, rng).slice(0, 3);
      if (cols.length < 3 || !familiesOk([head, ...cols])) continue;
      const beside = shuffle(friends.filter(c => !cols.includes(c) &&
        cols.every(x => together(c, x) && overlap(c, x).length >= MIN_ANSWERS)), rng);
      for (let i = 0; i + 1 < beside.length && i < 6; i += 2) {
        const rows = [head, beside[i], beside[i + 1]];
        if (!together(rows[1], rows[2]) || !familiesOk([...rows, ...cols])) continue;
        if (!cols.every((x, n) => cols.slice(n + 1).every(y => together(x, y)))) break;
        const cells = rows.flatMap(r => cols.map(c => overlap(r, c)));
        if (!canFill(cells)) continue;
        found++;
        const score = cells.filter(c => c.length >= 5 && c.length <= 30).length + rng();
        if (score > bestScore) { best = { rows, cols }; bestScore = score; }
      }
    }
    return best;
  }

  /** One cell's answers, with each one's estimated share of guesses out of 100. */
  function answers(world, a, b) {
    const yes = [], notes = {}, unknown = [];
    for (const iso in world.countries) {
      const states = [stateOf(a, iso), stateOf(b, iso)];
      if (states.includes("no")) continue;
      if (states.includes("unknown")) unknown.push(iso);
      else if (states.includes("contested"))
        notes[iso] = [a, b].map(c => c.contested.get(iso)).filter(Boolean).join(" ");
      else yes.push(iso);
    }
    const fame = iso => world.countries[iso].views ** 0.75;
    const total = [...yes, ...Object.keys(notes)].reduce((sum, iso) => sum + fame(iso), 0);
    const estimate = iso => 100 * fame(iso) / total;
    return {
      yes: Object.fromEntries(yes.map(iso => [iso, estimate(iso)])),
      contested: Object.fromEntries(Object.entries(notes)
        .map(([iso, note]) => [iso, { share: estimate(iso), note }])),
      unknown,
    };
  }

  /** A new grid. `avoid` lists categories to leave out, such as the last grid's. */
  function makeGrid(world, rng = Math.random, avoid = []) {
    const pool = Object.values(world.cats).filter(c => !avoid.includes(c.id));
    for (const head of shuffle(pool.filter(c => c.headline), rng)) {
      const best = around(head, pool, rng);
      if (!best) continue;
      let sides = [shuffle(best.rows, rng), shuffle(best.cols, rng)];
      if (rng() < 0.5) sides.reverse();
      const [rows, cols] = sides;
      return {
        headline: head.id, rows: rows.map(c => c.id), cols: cols.map(c => c.id),
        cells: rows.flatMap(r => cols.map(c => answers(world, r, c))),
      };
    }
    throw new Error("no grid fits these categories");
  }

  /** The one grid everyone gets on a day (YYYY-MM-DD).
   *  It builds the week so far, so it can leave out the categories used the day before. */
  function daily(data, day) {
    const n = Date.parse(`${day}T00:00:00Z`) / 86400000;
    const monday = n - (new Date(n * 86400000).getUTCDay() + 6) % 7;
    let grid = null;
    for (let d = monday; d <= n; d++) {
      const world = prepare(data, new Date(d * 86400000).toISOString().slice(0, 10));
      grid = makeGrid(world, seeded(d), grid ? [...grid.rows, ...grid.cols] : []);
    }
    return grid;
  }

  function start(grid, unlimited = false) {
    return { grid, unlimited, guesses: GUESSES, over: false,
      cells: Array(9).fill(null), wrong: Array.from({ length: 9 }, () => []) };
  }

  /** Returns [new state, what happened]. Only right and wrong guesses cost one. */
  function guess(state, n, iso) {
    const say = result => [state, { result }];
    if (state.over) return say("over");
    if (state.cells[n]) return say("filled");
    if (state.cells.some(c => c && c.iso === iso)) return say("used");
    if (state.wrong[n].includes(iso)) return say("tried");
    const cell = state.grid.cells[n];
    if (cell.unknown.includes(iso)) return say("unknown");
    const next = { ...state, guesses: state.guesses - 1 };
    const disputed = cell.contested[iso];
    const part = disputed ? disputed.share : cell.yes[iso];
    let out;
    if (part === undefined) {
      next.wrong = state.wrong.map((w, i) => i === n ? [...w, iso] : w);
      out = { result: "wrong" };
    } else {
      const note = disputed ? disputed.note : "";
      next.cells = state.cells.map((c, i) => i === n ? { iso, share: part, note } : c);
      out = { result: disputed ? "contested" : "correct", share: part, note };
    }
    next.over = next.cells.every(Boolean) || (!state.unlimited && next.guesses <= 0);
    return [next, out];
  }

  const pairKey = (a, b) => [a, b].sort().join("~");

  /** Of `total` players, `n` said this; the estimate (out of 100) fills in for too few. */
  const share = (n, total, prior) =>
    (100 * n + PRIOR_WEIGHT * prior) / (total + PRIOR_WEIGHT);

  /** A cell with its estimated shares updated by real counts, {iso: players}. */
  function live(cell, counts) {
    const all = [...Object.keys(cell.yes), ...Object.keys(cell.contested)];
    const players = all.reduce((sum, iso) => sum + (counts[iso] || 0), 0);
    const now = (iso, prior) => share(counts[iso] || 0, players, prior);
    return {
      ...cell, players,
      yes: Object.fromEntries(Object.entries(cell.yes).map(([iso, p]) => [iso, now(iso, p)])),
      contested: Object.fromEntries(Object.entries(cell.contested)
        .map(([iso, c]) => [iso, { ...c, share: now(iso, c.share) }])),
    };
  }

  /** Swap a filled square's estimate for its share among real players. */
  function reshare(state, n, counts) {
    const got = state.cells[n];
    if (!got) return state;
    const cell = live(state.grid.cells[n], counts);
    const now = cell.yes[got.iso] ?? cell.contested[got.iso].share;
    return { ...state, cells: state.cells.map((c, i) =>
      i === n ? { ...c, share: now, players: cell.players } : c) };
  }

  /** Each filled cell earns 100 minus its share, so rarer answers earn more. Higher is better. */
  const score = state => state.cells.reduce((sum, c) => sum + (c ? 100 - c.share : 0), 0);
  const tier = share => TIERS.find(t => share >= t.min);

  /** Scores of made-up players on this grid. Each guess is right SIM_SKILL of the time,
   *  and a right guess picks a country as often as people are expected to. */
  function simulate(grid, rng = Math.random, players = SIM_PLAYERS) {
    const pools = grid.cells.map(c => [...Object.entries(c.yes),
      ...Object.entries(c.contested).map(([iso, x]) => [iso, x.share])]);
    return Array.from({ length: players }, () => {
      const used = new Set();
      let total = 0, n = 0;
      for (let g = 0; g < GUESSES && n < 9; g++) {
        if (rng() >= SIM_SKILL) continue;
        const left = pools[n++].filter(([iso]) => !used.has(iso));
        let at = rng() * left.reduce((sum, [, s]) => sum + s, 0);
        const pick = left.find(([, s]) => (at -= s) < 0) ?? left.at(-1);
        if (!pick) continue;
        used.add(pick[0]);
        total += 100 - pick[1];
      }
      return total;
    });
  }

  /** Where a score stands: `beat` is the share of games it is better than, from 1 to 99.
   *  `scores` are real games, {whole score: how many}. They outweigh the simulation as they grow. */
  function standing(mine, sims, scores = {}) {
    const real = Object.entries(scores).map(([s, n]) => [Number(s), n]);
    const games = real.reduce((sum, [, n]) => sum + n, 0);
    const worse = (list, me) => list.reduce((sum, [s, n]) => sum + (s < me ? n : s === me ? n / 2 : 0), 0);
    const made = sims.map(s => [s, 1]);
    const bin = s => Math.min(9, Math.floor(s / 90));
    const blend = f => share(f(real, Math.round(mine)), games, 100 * f(made, mine) / sims.length);
    return {
      games, mine: bin(mine), beat: Math.min(99, Math.max(1, blend(worse))),
      bins: Array.from({ length: 10 }, (_, i) =>
        blend(list => list.reduce((sum, [s, n]) => sum + (bin(s) === i ? n : 0), 0))),
    };
  }

  const rank = beat => RANKS.find(r => beat >= r.min);

  /** Rounds down, so 4.97% never reads as 5% beside the tier below 5%. */
  const percent = share => share >= 10 ? `${Math.floor(share)}%`
    : share < 0.1 ? "under 0.1%" : `${Math.floor(share * 10 + 1e-9) / 10}%`;

  /** Fold case, accents and punctuation. The same rules as pipeline/roster.py. */
  function normalise(text) {
    return text.toLowerCase().replace(/ı/g, "i").normalize("NFKD").replace(/\p{M}/gu, "")
      .replace(/&/g, " and ").replace(/['’‘ʻʿʾ`.]/g, "").replace(/[^\p{L}\p{N}_]+/gu, " ")
      .trim().replace(/^the /, "").replace(/\bst\b/g, "saint");
  }

  /** Countries matching what was typed: exact first, then starts-with, then the rest. */
  function search(countries, text, limit = 8) {
    const q = normalise(text);
    if (!q) return [];
    const found = [];
    for (const iso in countries) {
      const { name, aliases } = countries[iso];
      let best = null;
      [name, ...aliases].forEach((label, n) => {
        const t = normalise(label);
        const rank = t === q ? 0 : t.startsWith(q) ? 1 : t.includes(" " + q) ? 2
          : q.length > 2 && t.includes(q) ? 3 : 9;
        const key = rank * 2 + (n ? 1 : 0);
        if (rank < 9 && (!best || key < best.key)) best = { iso, name, key, via: n ? label : "" };
      });
      if (best) found.push(best);
    }
    return found.sort((a, b) => a.key - b.key || a.name.localeCompare(b.name)).slice(0, limit);
  }

  function shareText(state, line = "", label = "") {
    const icons = state.cells.map(c => c ? tier(c.share).icon : "⬜");
    const rows = [0, 3, 6].map(i => icons.slice(i, i + 3).join(""));
    return [`${SITE_NAME}${label && ` ${label}`} · ${Math.round(score(state))}${state.unlimited ? " ∞" : ""}`, ...(line ? [line] : []), ...rows].join("\n");
  }

  return { SITE_NAME, GUESSES, TIERS, prepare, stateOf, seeded, canFill, makeGrid, daily, answers, start, guess,
    simulate, standing, rank, score, tier, percent, pairKey, share, live, reshare, normalise, search, shareText };
})();
if (typeof module !== "undefined") module.exports = Game;
