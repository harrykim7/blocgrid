import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { getPlatformProxy } from "wrangler";
import worker from "./index.mjs";

let proxy, env;
const P = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const post = (body, e = env) => worker.fetch(new Request("https://x/api/guess", {
  method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), e);
const counts = async pairs => (await worker.fetch(new Request(`https://x/api/counts?pairs=${pairs}`), env)).json();
const good = { a: "nato", b: "g7", iso: "FR", player: P(1) };

before(async () => {
  proxy = await getPlatformProxy({ configPath: "wrangler.jsonc", persist: false });
  env = { DB: proxy.env.DB };
  const sql = readdirSync("worker/migrations").sort().map(f => readFileSync(`worker/migrations/${f}`, "utf8")).join("\n");
  for (const s of sql.split(";").map(x => x.trim()).filter(Boolean)) await env.DB.prepare(s).run();
});
after(() => proxy.dispose());
beforeEach(() => env.DB.batch([env.DB.prepare("DELETE FROM guesses"), env.DB.prepare("DELETE FROM counts"),
  env.DB.prepare("DELETE FROM games"), env.DB.prepare("DELETE FROM scores")]));

test("a right answer is counted and the counts come back", async () => {
  const r = await post(good);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { counts: { FR: 1 } });
  await post({ ...good, iso: "DE", player: P(2) });
  await post({ ...good, player: P(3) });
  assert.deepEqual(await counts("g7~nato"), { "g7~nato": { FR: 2, DE: 1 } });
});

test("row and column order makes no difference", async () => {
  await post(good);
  const r = await post({ ...good, a: "g7", b: "nato", player: P(2) });
  assert.deepEqual(await r.json(), { counts: { FR: 2 } });
});

test("one player counts once per pair, whatever they send", async () => {
  await Promise.all([post(good), post(good), post(good)]);
  const r = await post({ ...good, iso: "DE" });
  assert.deepEqual(await r.json(), { counts: { FR: 1 } });
});

test("wrong answers and nonsense are refused and never stored", async () => {
  for (const bad of [{ ...good, iso: "AT" }, { ...good, iso: "ZZ" }, { ...good, iso: "constructor" },
    { ...good, a: "nope" }, { ...good, a: "__proto__" }, { ...good, a: "g7" }, { ...good, player: "me" }, {}, null, "not json",
    { ...good, extra: "x".repeat(5000) }])
    assert.equal((await post(bad)).status, 400, JSON.stringify(bad)?.slice(0, 80));
  assert.deepEqual(await counts("g7~nato"), { "g7~nato": {} });
});

test("a contested answer counts", async () => {
  assert.equal((await post({ ...good, a: "brics", b: "in-asia", iso: "SA" })).status, 200);
});

test("counts takes nine pairs at most and only real ones", async () => {
  const get = q => worker.fetch(new Request(`https://x/api/counts?pairs=${q}`), env);
  assert.equal((await get("")).status, 400);
  assert.equal((await get("g7~nope")).status, 400);
  assert.equal((await get(Array(10).fill("g7~nato").join())).status, 400);
});

test("a full or broken database says so instead of crashing", async () => {
  const broken = { DB: { prepare() { throw new Error("daily limit"); } } };
  assert.equal((await post(good, broken)).status, 503);
});

test("too many requests are turned away", async () => {
  const limited = { ...env, LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await post(good, limited)).status, 429);
});

test("unknown paths and methods", async () => {
  assert.equal((await worker.fetch(new Request("https://x/api/zzz"), env)).status, 404);
  assert.equal((await worker.fetch(new Request("https://x/api/guess"), env)).status, 405);
});

const game = { rows: ["nato", "g20", "in-asia"], cols: ["g7", "brics", "landlocked"], cells: ["FR", ...Array(8).fill(null)], player: P(1) };
const finish = body => worker.fetch(new Request("https://x/api/finish", { method: "POST", body: JSON.stringify(body) }), env);

test("a finished game is compared with earlier ones, then counted", async () => {
  const first = await finish(game);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { scores: {} });
  const { scores } = await (await finish({ ...game, player: P(2) })).json();
  assert.equal(Object.values(scores).join(), "1");
  const [score] = Object.keys(scores).map(Number);
  assert.ok(score > 800 && score < 900, String(score));
});

test("the same game sent twice counts once", async () => {
  await Promise.all([finish(game), finish(game)]);
  await finish({ ...game, cells: Array(9).fill(null) });
  const { scores } = await (await finish({ ...game, player: P(3) })).json();
  assert.equal(Object.values(scores).join(), "1");
});

test("impossible games are refused", async () => {
  for (const bad of [{ ...game, cells: ["AT", ...Array(8).fill(null)] }, { ...game, cells: ["FR"] },
    { ...game, cells: ["FR", null, null, "FR", ...Array(5).fill(null)] }, { ...game, rows: ["nato", "nato", "g20"] },
    { ...game, rows: ["nato", "g20"] }, { ...game, cols: ["nope", "brics", "landlocked"] }, { ...game, rows: "nato" },
    { ...game, player: "me" }, { ...game, cells: null }, null])
    assert.equal((await finish(bad)).status, 400, JSON.stringify(bad));
});
