const test = require("node:test");
const assert = require("node:assert/strict");
const Game = require("./game.js");
const DATA = require("./data.js");

const DAY = "2027-01-04";
const world = Game.prepare(DATA, DAY);
const grids = Array.from({ length: 1000 }, (_, n) => Game.makeGrid(world, Game.seeded(n)));
const ids = g => [...g.rows, ...g.cols];

test("every grid follows the plan's board rules", () => {
  for (const g of grids) {
    assert.equal(new Set(ids(g)).size, 6);
    assert.ok(ids(g).includes(g.headline) && world.cats[g.headline].headline);
    const families = ids(g).map(i => world.cats[i].family);
    for (const f of families) assert.ok(families.filter(x => x === f).length <= 2);
    const yes = g.cells.map(c => Object.keys(c.yes));
    assert.ok(yes.every(c => c.length >= 3));
    assert.ok(Game.canFill(yes));
    for (const a of ids(g)) for (const b of ids(g)) if (a !== b) {
      const [x, y] = [world.cats[a], world.cats[b]];
      assert.notEqual(x.base, y.base);
      const both = [...x.yes].filter(i => y.yes.has(i)).length;
      assert.ok(both < 0.95 * Math.min(x.yes.size, y.yes.size), `${a} sits inside ${b}`);
    }
  }
});

test("refreshing gives a different grid each time", () => {
  assert.equal(new Set(grids.map(g => [...ids(g)].sort().join())).size, 1000);
});

test("every headline and every category turns up", () => {
  const heads = Object.values(world.cats).filter(c => c.headline).map(c => c.id);
  assert.deepEqual(new Set(grids.map(g => g.headline)), new Set(heads));
  const seen = new Set(grids.flatMap(ids));
  assert.deepEqual(Object.keys(world.cats).filter(i => !seen.has(i)), []);
});

test("categories from the last grid are kept out of the next", () => {
  let last = [];
  for (let n = 0; n < 100; n++) {
    const g = Game.makeGrid(world, Game.seeded(1000 + n), last);
    assert.ok(!ids(g).some(i => last.includes(i)));
    last = ids(g);
  }
});

test("a cell's shares add up to 100", () => {
  for (const c of grids[0].cells) {
    const sum = [...Object.values(c.yes), ...Object.values(c.contested).map(x => x.share)]
      .reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) < 1e-6);
  }
});

// A small grid with known answers, to test the rules of play.
const cell = { yes: { FR: 60, DE: 5.5 }, contested: { PL: { share: 34.5, note: "Disputed." } }, unknown: ["TW"] };
const toy = { rows: [], cols: [], headline: "", cells: Array(9).fill(cell) };

test("right, contested, wrong, no data and repeated guesses", () => {
  let s = Game.start(toy), r;
  assert.equal(s.guesses, 10);
  [s, r] = Game.guess(s, 0, "DE");
  assert.deepEqual([r.result, s.guesses, Game.score(s)], ["correct", 9, 94.5]);
  [s, r] = Game.guess(s, 1, "PL");
  assert.deepEqual([r.result, r.note, s.guesses], ["contested", "Disputed.", 8]);
  [s, r] = Game.guess(s, 2, "US");
  assert.deepEqual([r.result, s.guesses, s.cells[2]], ["wrong", 7, null]);
  [s, r] = Game.guess(s, 2, "US");
  assert.deepEqual([r.result, s.guesses], ["tried", 7]);
  [s, r] = Game.guess(s, 2, "TW");
  assert.deepEqual([r.result, s.guesses], ["unknown", 7]);
  [s, r] = Game.guess(s, 2, "DE");
  assert.deepEqual([r.result, s.guesses], ["used", 7]);
  [s, r] = Game.guess(s, 0, "FR");
  assert.deepEqual([r.result, s.guesses], ["filled", 7]);
});

test("the game ends after ten guesses unless unlimited is on", () => {
  const wrong = ["US", "GB", "IT", "ES", "PT", "NL", "BE", "LU", "IE", "DK", "SE"];
  let s = Game.start(toy), u = Game.start(toy, true);
  for (const iso of wrong) { [s] = Game.guess(s, 0, iso); [u] = Game.guess(u, 0, iso); }
  assert.deepEqual([s.guesses, s.over, u.over], [0, true, false]);
  assert.equal(Game.guess(s, 0, "FR")[1].result, "over");
});

test("filling all nine ends the game", () => {
  const isos = ["AA", "AB", "AC", "AD", "AE", "AF", "AG", "AH", "AI"];
  const yes = Object.fromEntries(isos.map(i => [i, 100 / 9]));
  let s = Game.start({ ...toy, cells: Array(9).fill({ yes, contested: {}, unknown: [] }) });
  isos.forEach((iso, n) => { [s] = Game.guess(s, n, iso); });
  assert.equal(s.over, true);
  assert.ok(Math.abs(Game.score(s) - 800) < 1e-6);
});

test("tier edges fall in the more common tier", () => {
  assert.deepEqual([25, 24.9, 10, 5, 2, 0.5, 0.49].map(x => Game.tier(x).name),
    ["Headline", "Briefing", "Briefing", "Cable", "Backchannel", "Classified", "Top Secret"]);
});

test("search finds countries by the names people type", () => {
  const find = q => Game.search(world.countries, q).map(x => x.iso);
  for (const [q, iso] of [["burma", "MM"], ["ivory coast", "CI"], ["turkey", "TR"], ["DRC", "CD"],
    ["holland", "NL"], ["cote d'ivoire", "CI"], ["usa", "US"], ["uk", "GB"], ["niger", "NE"]])
    assert.equal(find(q)[0], iso, q);
  assert.deepEqual(new Set(find("congo")), new Set(["CG", "CD"]));
  assert.ok(find("korea").includes("KP") && find("korea").includes("KR"));
  assert.deepEqual(find(""), []);
});

test("share text", () => {
  let s = Game.start(toy);
  [s] = Game.guess(s, 0, "FR"); [s] = Game.guess(s, 4, "DE");
  assert.equal(Game.shareText(s), "BlocGrid · 135\n🟦⬜⬜\n⬜🟨⬜\n⬜⬜⬜");
});

test("a displayed share never contradicts its tier", () => {
  assert.deepEqual([24.96, 10, 9.99, 4.97, 0.49, 0.04].map(Game.percent),
    ["24%", "10%", "9.9%", "4.9%", "0.4%", "under 0.1%"]);
});

test("share blends real answers with the estimate", () => {
  assert.equal(Game.share(0, 0, 20), 20);
  assert.equal(Game.share(10, 50, 20), 20);
  assert.equal(Game.share(50, 950, 10), 5.5);
});

test("live counts change a cell's shares, which still add up to 100", () => {
  const live = Game.live(cell, { FR: 5, DE: 40, PL: 5, US: 900 });
  assert.equal(live.players, 50); // US is not an answer here, so it is ignored
  assert.equal(live.yes.DE, 42.75); // (40 + 50 x 0.055) / 100
  assert.equal(live.contested.PL.note, "Disputed.");
  assert.ok(Math.abs(live.yes.FR + live.yes.DE + live.contested.PL.share - 100) < 1e-9);
  assert.deepEqual(Game.live(cell, {}).yes, cell.yes);
});

test("a filled square takes the live share it had when it was guessed", () => {
  let [s] = Game.guess(Game.start(toy), 0, "DE");
  s = Game.reshare(s, 0, { DE: 50 });
  assert.equal(s.cells[0].share, 52.75);
  assert.equal(s.cells[0].players, 50);
  assert.equal(Game.reshare(s, 3, { DE: 50 }), s);
});

test("a pair has one name whichever way round it is", () => {
  assert.equal(Game.pairKey("nato", "g7"), "g7~nato");
  assert.equal(Game.pairKey("g7", "nato"), "g7~nato");
});

test("the pixel font can draw every name and label", () => {
  const text = JSON.stringify([Object.values(DATA.countries).map(c => c.name), Object.values(DATA.cats).map(c => c.label)]);
  assert.deepEqual([...new Set(text)].filter(c => c > "\u00ff"), []);
});

test("simulated players give a spread of believable scores", () => {
  const grid = Game.makeGrid(world, Game.seeded(5));
  const sims = Game.simulate(grid, Game.seeded(1));
  assert.equal(sims.length, 1000);
  assert.deepEqual(sims, Game.simulate(grid, Game.seeded(1)));
  assert.ok(sims.every(s => s >= 0 && s < 900));
  assert.ok(new Set(sims.map(Math.round)).size > 100);
});

test("standing says what share of games you beat; higher scores are better", () => {
  const sims = [500, 600, 700, 800];
  assert.equal(Game.standing(750, sims).beat, 75);
  assert.equal(Game.standing(700, sims).beat, 62.5); // a tie counts half
  assert.equal(Game.standing(850, sims).beat, 99); // never 100
  assert.equal(Game.standing(0, sims).beat, 1);
  assert.equal(Game.standing(750, sims).games, 0);
});

test("real finished games take over from the simulation", () => {
  const s = Game.standing(750, [500, 600, 700, 800], { 800: 40, 400: 10 });
  assert.equal(s.games, 50);
  assert.equal(s.beat, 47.5); // half of 20% and 75%
  assert.equal(s.bins.length, 10);
  assert.ok(Math.abs(s.bins.reduce((a, b) => a + b) - 100) < 1e-9);
  assert.equal(s.mine, 8);
});

test("an empty grid scores nothing", () => {
  assert.equal(Game.score(Game.start(toy)), 0);
});

test("the daily grid is the same for everyone and changes every day", () => {
  const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 20 + i)).toISOString().slice(0, 10));
  const grids = days.map(d => Game.daily(DATA, d));
  assert.deepEqual(Game.daily(DATA, days[9]), grids[9]);
  assert.equal(new Set(grids.map(g => [...g.rows, ...g.cols].sort().join())).size, 60);
  grids.forEach((g, i) => {
    assert.ok(g.cells.every(c => Object.keys(c.yes).length >= 3), days[i]);
    // Within a week, no category comes back the next day. Weeks start on Monday.
    if (i && new Date(days[i]).getUTCDay() !== 1)
      assert.ok(![...g.rows, ...g.cols].some(c => [...grids[i - 1].rows, ...grids[i - 1].cols].includes(c)), days[i]);
  });
});

test("rank goes up with the share of games beaten", () => {
  assert.deepEqual([1, 15, 35, 60, 80, 95].map(b => Game.rank(b).name),
    ["Intern", "Attaché", "Consul", "Ambassador", "Foreign Minister", "Secretary-General"]);
});

test("the result can carry a percentile line", () => {
  assert.equal(Game.shareText(Game.start(toy), "Better than 80%").split("\n")[1], "Better than 80%");
});
