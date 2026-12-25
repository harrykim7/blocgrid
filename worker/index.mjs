// Counts which countries players name for each pair of categories.
// It also keeps the scores of finished games, to compare new ones with.
// It stores a random player ID, right answers and which grids were finished. No names, addresses or cookies.
import Game from "../play/game.js";
import DATA from "../play/data.js";

const DAY = 86400000, MAX_BODY = 1000, MAX_PAIRS = 9;
const PLAYER = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const refuse = (status, error) => json({ error }, status);

const worlds = new Map();
function world(day) {
  if (!worlds.has(day)) {
    if (worlds.size > 5) worlds.clear();
    worlds.set(day, Game.prepare(DATA, day));
  }
  return worlds.get(day);
}

const isPair = (a, b) => typeof a === "string" && typeof b === "string" && a !== b &&
  Object.hasOwn(DATA.cats, a) && Object.hasOwn(DATA.cats, b);

/** Right today, or a day either side: players are in every time zone. */
function isAnswer(a, b, iso) {
  if (typeof iso !== "string" || !Object.hasOwn(DATA.countries, iso)) return false;
  return [0, -DAY, DAY].some(shift => {
    const { cats } = world(new Date(Date.now() + shift).toISOString().slice(0, 10));
    return [a, b].every(id => ["yes", "contested"].includes(Game.stateOf(cats[id], iso)));
  });
}

const readCounts = (env, pair) =>
  env.DB.prepare("SELECT iso, n FROM counts WHERE pair = ? ORDER BY n DESC, iso").bind(pair);
const asCounts = result => Object.fromEntries(result.results.map(r => [r.iso, r.n]));

async function readBody(request) {
  const text = await request.text();
  try { if (text.length <= MAX_BODY) return JSON.parse(text) ?? {}; } catch { /* refused by the caller */ }
  return {};
}

async function guess(request, env) {
  const { a, b, iso, player } = await readBody(request);
  if (!isPair(a, b) || typeof player !== "string" || !PLAYER.test(player) || !isAnswer(a, b, iso))
    return refuse(400, "not a valid answer");
  const pair = Game.pairKey(a, b);
  // A batch is one transaction. The count rises only if the first line added a row.
  const [, , counts] = await env.DB.batch([
    env.DB.prepare("INSERT INTO guesses (pair, player, iso) VALUES (?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(pair, player, iso),
    env.DB.prepare("INSERT INTO counts (pair, iso, n) SELECT ?, ?, 1 WHERE changes() > 0 " +
      "ON CONFLICT (pair, iso) DO UPDATE SET n = n + 1").bind(pair, iso),
    readCounts(env, pair),
  ]);
  return json({ counts: asCounts(counts) });
}

/** The nine cells if every answer given is right on one day near today, otherwise null. */
function filledGrid(rows, cols, given) {
  for (const shift of [0, -DAY, DAY]) {
    const { cats, countries } = world(new Date(Date.now() + shift).toISOString().slice(0, 10));
    const cells = rows.flatMap(r => cols.map(c => Game.answers({ countries }, cats[r], cats[c])));
    if (given.every((iso, i) => iso === null || (typeof iso === "string" &&
      (Object.hasOwn(cells[i].yes, iso) || Object.hasOwn(cells[i].contested, iso))))) return cells;
  }
  return null;
}

async function finish(request, env) {
  const { rows, cols, cells: given, player } = await readBody(request);
  const lists = Array.isArray(rows) && rows.length === 3 && Array.isArray(cols) && cols.length === 3 &&
    Array.isArray(given) && given.length === 9;
  const sides = lists ? [...rows, ...cols] : [];
  const named = lists ? given.filter(iso => iso !== null) : [];
  const ok = lists && typeof player === "string" && PLAYER.test(player) && new Set(sides).size === 6 &&
    sides.every(id => typeof id === "string" && Object.hasOwn(DATA.cats, id)) && new Set(named).size === named.length;
  const cells = ok && filledGrid(rows, cols, given);
  if (!cells) return refuse(400, "not a valid game");

  // The score is worked out here, never taken from the page.
  const pairs = rows.flatMap(r => cols.map(c => Game.pairKey(r, c)));
  const found = await env.DB.batch(pairs.map(p => readCounts(env, p)));
  const total = given.reduce((sum, iso, i) => {
    if (iso === null) return sum;
    const cell = Game.live(cells[i], asCounts(found[i]));
    return sum + 100 - (cell.yes[iso] ?? cell.contested[iso].share);
  }, 0);
  // Read the earlier games first, so a player is not compared with themselves.
  const [before] = await env.DB.batch([
    env.DB.prepare("SELECT score, n FROM scores"),
    env.DB.prepare("INSERT INTO games (grid, player) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(sides.sort().join("~"), player),
    env.DB.prepare("INSERT INTO scores (score, n) SELECT ?, 1 WHERE changes() > 0 " +
      "ON CONFLICT (score) DO UPDATE SET n = n + 1").bind(Math.round(total)),
  ]);
  return json({ scores: Object.fromEntries(before.results.map(r => [r.score, r.n])) });
}

async function counts(url, env) {
  const pairs = (url.searchParams.get("pairs") ?? "").split(",").map(p => p.split("~"));
  if (pairs.length > MAX_PAIRS || !pairs.every(p => p.length === 2 && isPair(...p)))
    return refuse(400, "not valid pairs");
  const keys = pairs.map(p => Game.pairKey(...p));
  const found = await env.DB.batch(keys.map(k => readCounts(env, k)));
  return json(Object.fromEntries(keys.map((k, i) => [k, asCounts(found[i])])));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = { "/api/guess": ["POST", guess], "/api/finish": ["POST", finish],
      "/api/counts": ["GET", counts] }[url.pathname];
    if (!route) return refuse(404, "not found");
    if (request.method !== route[0]) return refuse(405, "wrong method");
    try {
      if (env.LIMIT) {
        // The address is only used to slow down floods. It is never stored.
        const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
        if (!(await env.LIMIT.limit({ key })).success) return refuse(429, "slow down");
      }
      return await (route[0] === "POST" ? route[1](request, env) : counts(url, env));
    } catch (e) {
      console.error(e.message);
      return refuse(503, "counts are unavailable"); // the page falls back to its estimate
    }
  },
};
