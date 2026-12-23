// Counts which countries players name for each pair of categories.
// It stores a random player ID and the answer. No names, addresses or cookies.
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

async function guess(request, env) {
  const text = await request.text();
  let body = null;
  try { if (text.length <= MAX_BODY) body = JSON.parse(text); } catch { /* refused below */ }
  const { a, b, iso, player } = body ?? {};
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
    const route = { "/api/guess": ["POST", guess], "/api/counts": ["GET", counts] }[url.pathname];
    if (!route) return refuse(404, "not found");
    if (request.method !== route[0]) return refuse(405, "wrong method");
    try {
      if (env.LIMIT) {
        // The address is only used to slow down floods. It is never stored.
        const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
        if (!(await env.LIMIT.limit({ key })).success) return refuse(429, "slow down");
      }
      return await (route[0] === "POST" ? guess(request, env) : counts(url, env));
    } catch (e) {
      console.error(e.message);
      return refuse(503, "counts are unavailable"); // the page falls back to its estimate
    }
  },
};
