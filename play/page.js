// Draws the game. The rules live in game.js.
{
  const $ = id => document.getElementById(id);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
  const world = Game.prepare(DATA, today);
  let state, asked = 0, active = 0, hits = [], sure = false;
  let early = false, scores = {}, saved = null, opening = 0; // for the results popup
  let said = "", counted = null, revealed = false; // real counts for the answer lists, once the game is over

  // Browsers can block storage. The game must still work.
  // Every visit opens on Daily. A refresh in the same tab stays in the mode you were in.
  const visit = {
    get() { try { return sessionStorage.getItem("mode"); } catch { return null; } },
    set(mode) { try { sessionStorage.setItem("mode", mode); } catch { /* play on */ } },
  };
  const memory = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* play on */ } },
  };

  /** Build an element. Text always goes in as text, never as markup. */
  function el(tag, props = {}, ...children) {
    const e = document.createElement(tag);
    for (const k in props) k in e && k !== "style" ? (e[k] = props[k]) : e.setAttribute(k, props[k]);
    e.append(...children);
    return e;
  }
  const flag = iso => el("img", { src: FLAGS[iso], alt: "" });
  const who = (iso, note = "") => el("span", { className: "who" }, flag(iso), el("span", {}, name(iso), ...(note ? [el("small", {}, note)] : [])));
  const dot = share => { const d = el("span", { className: "dot" }); d.style.setProperty("--c", Game.tier(share).colour); return d; };
  const rate = share => el("span", {}, dot(share), percent(share));

  // Real counts exist only when a server is there. Opened as a file, the page uses its estimate.
  const online = location.protocol.startsWith("http");
  const pair = n => Game.pairKey(...sides(n).map(c => c.id));
  async function api(path, body) {
    if (!online) return null;
    try {
      const r = await fetch(path, { signal: AbortSignal.timeout(5000), ...(body && { method: "POST", body: JSON.stringify(body) }) });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  function player() {
    let id = memory.get("player", null);
    if (typeof id !== "string") { id = crypto.randomUUID(); memory.set("player", id); }
    return id;
  }
  const name = iso => world.countries[iso].name;
  const percent = Game.percent;
  const sides = n => [world.cats[state.grid.rows[Math.floor(n / 3)]], world.cats[state.grid.cols[n % 3]]];

  function say(text, tone = "") { $("say").textContent = text; $("say").className = `panel ${tone}`; }

  // Two games can be open at once, one per mode. The one not on screen waits in `parked`.
  let mode = "random", posted = false, dailyGrid = null;
  const parked = {};
  const HOW = "Pick a square and name a country that fits both its row and its column.";
  const localDay = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].join();
  const dateText = opts => now.toLocaleDateString("en-GB", { day: "numeric", ...opts });

  function begin(grid, unlimited, text) {
    state = Game.start(grid, unlimited);
    counted = saved = null;
    revealed = early = posted = false;
    scores = {};
    said = "";
    clearTimeout(opening);
    say(text);
    draw();
  }

  function newGrid() {
    const last = memory.get("lastGrid", []);
    const grid = Game.makeGrid(world, Math.random, Array.isArray(last) ? last : []);
    memory.set("lastGrid", [...grid.rows, ...grid.cols]);
    begin(grid, $("unlimited").checked, HOW);
  }

  /** Keep today's daily game in the browser, so a refresh neither loses it nor allows a second try. */
  function keep() {
    if (mode !== "daily") return;
    const { grid, ...rest } = state;
    memory.set("daily", { day: today, sides: [...grid.rows, ...grid.cols], state: rest, early, scores, saved, posted });
  }

  function openDaily() {
    dailyGrid ??= Game.daily(DATA, today);
    const old = memory.get("daily", {}), s = old.state;
    begin(dailyGrid, false, `${dateText({ month: "long" })}: name a country that fits each square's row and column.`);
    const fits = old.day === today && String(old.sides) === String([...dailyGrid.rows, ...dailyGrid.cols]) &&
      s && Array.isArray(s.cells) && s.cells.length === 9 && Array.isArray(s.wrong) && s.wrong.length === 9;
    if (!fits) return;
    state = { ...s, grid: dailyGrid };
    ({ early, scores, saved, posted } = old);
    if (state.guesses < Game.GUESSES) say("Welcome back. Your daily grid is as you left it.");
    draw();
    if (state.over) { revealed = true; summary(); report(); }
  }

  function openMode(next) {
    if (localDay(new Date()) !== localDay(now)) { visit.set(next); location.reload(); return; }
    if (state) parked[mode] = { state, early, scores, saved, said, counted, revealed, posted, text: $("say").textContent, tone: $("say").classList.contains("bad") ? "bad" : "" };
    mode = next;
    visit.set(mode);
    const p = parked[mode];
    if (mode === "daily") openDaily();
    else if (!p) newGrid();
    else {
      clearTimeout(opening);
      ({ state, early, scores, saved, said, counted, revealed, posted } = p);
      say(p.text, p.tone);
      draw();
    }
  }

  function category(id) {
    const c = world.cats[id];
    return el("button", { className: "cat", type: "button", onclick: () => explain(c), "aria-label": `${c.label}. See the rule` }, el("span", {}, c.label));
  }

  function square(n) {
    const got = state.cells[n], [row, col] = sides(n);
    const where = `${row.label} and ${col.label}`;
    const b = el("button", { type: "button", title: got ? name(got.iso) : "", onclick: () => got || state.over ? answers(n) : ask(n) });
    if (got) {
      b.className = "cell done";
      b.style.setProperty("--c", Game.tier(got.share).colour);
      b.append(el("span", { className: "pic" }, flag(got.iso)), el("span", { className: "cap" }, el("span", { className: name(got.iso).length > 15 ? "long" : "" }, name(got.iso)), rate(got.share)));
      b.setAttribute("aria-label", `${where}: ${name(got.iso)}, ${percent(got.share)}${got.note ? ", disputed" : ""}`);
    } else if (state.over) {
      const cell = state.grid.cells[n];
      b.className = "cell missed";
      b.append(`${Object.keys(cell.yes).length + Object.keys(cell.contested).length} answers`);
      b.setAttribute("aria-label", `${where}: not filled. See the answers`);
    } else {
      b.className = "cell open";
      b.append(el("b", {}, "?"));
      b.setAttribute("aria-label", `${where}: empty`);
    }
    return b;
  }

  /** Run the score to its new value in a few steps, like an arcade counter. */
  let shown = 0, ticking = 0;
  function tally() {
    clearInterval(ticking);
    const goal = Math.round(Game.score(state)), from = shown;
    if (calm.matches || goal === from) { $("score").textContent = shown = goal; return; }
    let i = 0;
    ticking = setInterval(() => {
      $("score").textContent = shown = Math.round(from + (goal - from) * ++i / 8);
      if (i === 8) clearInterval(ticking);
    }, 45);
  }

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const NOTES = { right: [523, 659, 784, 1047], rare: [523, 659, 784, 1047, 1319, 1568], wrong: [196, 147], free: [440, 440], start: [392, 523], win: [523, 523, 523, 698, 880, 784, 880, 1047], over: [392, 330, 262, 196] };
  let audio;
  function beep(tune) {
    if (!$("sound").checked) return;
    try {
      audio ??= new AudioContext();
      audio.resume();
      NOTES[tune].forEach((hz, i) => {
        const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + i * .08;
        o.type = "square";
        o.frequency.value = hz;
        g.gain.setValueAtTime(.04, t);
        g.gain.exponentialRampToValueAtTime(.0005, t + .12);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + .13);
      });
    } catch { /* silent */ }
  }

  /** Throw square sparks out of a square, and float a label above it. */
  function burst(cell, colours, label, count = 18) {
    if (calm.matches) return;
    const box = cell.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    for (let i = 0; i < count; i++) {
      const bit = el("i", { className: "bit" }), turn = i / count * 2 * Math.PI, far = 70 + Math.random() * 80;
      bit.style.cssText = `left:${x}px;top:${y}px;background:${colours[i % colours.length]}`;
      document.body.append(bit);
      const dx = Math.cos(turn) * far, dy = Math.sin(turn) * far;
      bit.animate([{ transform: "none" }, { transform: `translate(${dx}px,${dy - 30}px)`, offset: .5 }, { transform: `translate(${dx * 1.3}px,${dy + 90}px)` }],
        { duration: 650 + Math.random() * 250, easing: "steps(10)" }).onfinish = () => bit.remove();
    }
    if (!label) return;
    const tag = el("span", { className: "tag", "aria-hidden": "true" }, label);
    tag.style.cssText = `left:${Math.min(Math.max(x, 90), innerWidth - 90)}px;top:${box.top}px`;
    document.body.append(tag);
    tag.animate([{ transform: "translateY(20px)" }, { transform: "translateY(-22px)", offset: .3 }, { transform: "translateY(-22px)" }], { duration: 1100, easing: "steps(8)" }).onfinish = () => tag.remove();
  }

  function react(n, r) {
    const cell = $("grid").querySelectorAll(".cell")[n];
    if (r.share !== undefined) {
      const t = Game.tier(r.share);
      cell.classList.add("land");
      setTimeout(() => cell.classList.remove("land"), 1200);
      burst(cell, [t.colour, "#fff", "#ffd21f"], t.name);
      beep(r.share < 5 ? "rare" : "right");
    } else {
      if (r.result === "wrong") {
        cell.classList.add("miss");
        setTimeout(() => cell.classList.remove("miss"), 400);
      }
      beep(r.result === "wrong" ? "wrong" : "free");
    }
    if (r.result !== "unknown") $("pips").children[state.guesses]?.classList.add("lost");
    if (state.over) setTimeout(() => {
      const won = state.cells.every(Boolean);
      beep(won ? "win" : "over");
      if (won) $("grid").querySelectorAll(".cell").forEach((c, i) => setTimeout(() => burst(c, Game.TIERS.map(t => t.colour), "", 12), i * 90));
    }, 700);
  }

  function draw() {
    const { rows, cols } = state.grid;
    $("grid").replaceChildren(el("div", { className: "cat corner" }, "Select a category to see its rule"), ...cols.map(category),
      ...rows.flatMap((r, i) => [category(r), ...[0, 1, 2].map(j => square(i * 3 + j))]));
    tally();
    $("pips").replaceChildren(...Array.from({ length: Game.GUESSES }, (_, i) => el("i", { className: state.unlimited || i < state.guesses ? "on" : "" })));
    $("left").textContent = state.unlimited ? "∞" : state.guesses;
    const begun = state.guesses < Game.GUESSES;
    $("unlimited").disabled = begun;
    $("finish").disabled = !begun && !state.over;
    $("share").hidden = !state.over;
    const isDaily = mode === "daily";
    $("daily").setAttribute("aria-pressed", isDaily);
    $("random").setAttribute("aria-pressed", !isDaily);
    $("new").hidden = $("unlimitedRow").hidden = isDaily;
    $("again").textContent = isDaily ? "Play random" : "New grid";
    sure = false;
    $("finish").textContent = state.over ? "See results" : "Finish";
  }

  function ask(n) {
    asked = n;
    const [row, col] = sides(n);
    $("pickTitle").textContent = `${row.label} + ${col.label}`;
    $("tried").textContent = state.wrong[n].length ? `Already tried here: ${state.wrong[n].map(name).join(", ")}` : "";
    $("q").value = "";
    find();
    $("pick").showModal();
    $("q").focus();
  }

  const used = iso => state.cells.some(c => c && c.iso === iso);
  const blocked = iso => used(iso) || state.wrong[asked].includes(iso);

  function find() {
    hits = Game.search(world.countries, $("q").value);
    active = Math.max(0, hits.findIndex(h => !blocked(h.iso)));
    drawHits();
  }

  function drawHits() {
    $("hits").replaceChildren(...hits.map((h, i) => el("li", {
      id: `hit${i}`, role: "option", "aria-selected": String(i === active), "aria-disabled": String(blocked(h.iso)),
      onclick: () => submit(h.iso),
    }, who(h.iso),
      el("small", {}, used(h.iso) ? "already on the grid" : blocked(h.iso) ? "already tried" : h.via))));
    if ($("q").value.trim() && !hits.length) $("hits").append(el("li", { "aria-disabled": "true" }, "No country by that name"));
    $("q").setAttribute("aria-expanded", String(hits.length > 0));
    hits.length ? $("q").setAttribute("aria-activedescendant", `hit${active}`) : $("q").removeAttribute("aria-activedescendant");
  }

  async function submit(iso) {
    if (blocked(iso)) return;
    const n = asked;
    const [row, col] = sides(n);
    const [next, r] = Game.guess(state, n, iso);
    state = next;
    $("pick").close();
    const messages = {
      correct: () => [`${name(iso)} is right.`, ""],
      contested: () => [`${name(iso)} counts, but it is disputed. ${r.note}`, ""],
      wrong: () => [`${name(iso)} does not fit "${row.label}" and "${col.label}".`, "bad"],
      unknown: () => [`There is no data for ${name(iso)} here, so that guess was free.`, ""],
    };
    if (messages[r.result]) say(...messages[r.result]());
    said = $("say").textContent;
    draw();
    keep();
    if (state.over) finished();
    $("grid").querySelectorAll(".cell")[n].focus({ focusVisible: false });
    react(n, r);
    if (r.share === undefined) return;
    const grid = state.grid;
    const reply = await api("/api/guess", { a: row.id, b: col.id, iso, player: player() });
    if (!reply || state.grid !== grid) return;
    state = Game.reshare(state, n, reply.counts);
    // Change only this square's numbers, so its landing is not cut short.
    const old = $("grid").querySelectorAll(".cell")[n], fresh = square(n);
    old.querySelector(".cap").replaceChildren(...fresh.querySelector(".cap").childNodes);
    old.style.cssText = fresh.style.cssText;
    old.setAttribute("aria-label", fresh.getAttribute("aria-label"));
    tally();
    keep();
    if (state.over) finished();
  }

  function summary() {
    const n = state.cells.filter(Boolean).length;
    say(`${said ? said + " " : ""}You filled ${n} of 9 and scored ${Math.round(Game.score(state))}. Select a square to see its answers.`);
    return n;
  }

  function finished() {
    const n = summary();
    if (revealed) { if ($("done").open) results(); return; }
    revealed = true;
    opening = setTimeout(() => { if (!document.querySelector("dialog[open]")) results(); }, calm.matches ? 300 : n === 9 ? 2200 : 1300);
    report();
  }

  /** Send a finished game once, and fetch the real counts behind its answers. */
  async function report() {
    const grid = state.grid;
    if (ranked() && !posted) api("/api/finish", { rows: grid.rows, cols: grid.cols, cells: state.cells.map(c => c && c.iso), player: player() }).then(reply => {
      if (!reply || state.grid !== grid) return;
      scores = reply.scores;
      posted = true;
      keep();
      if ($("done").open) results();
    });
    const all = await api(`/api/counts?pairs=${[...Array(9).keys()].map(pair).join()}`);
    if (all && state.grid === grid) counted = [...Array(9).keys()].map(i => Game.live(grid.cells[i], all[pair(i)] ?? {}));
  }

  function untilTomorrow() {
    const d = new Date(), mins = Math.ceil((new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) - d) / 60000);
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
  }

  /** Games that are compared with others: ten guesses, played to the end. */
  const ranked = () => !state.unlimited && !early;

  /** Beaten share and rank, or null in unlimited mode, where anyone can fill the grid. */
  function place() {
    if (state.unlimited) return null;
    // The same seed each time, so reopening the popup shows the same number.
    return Game.standing(Game.score(state), Game.simulate(state.grid, Game.seeded(1)), scores);
  }
  const beatLine = p => p ? `Better than ${Math.floor(p.beat)}% of games` : "";

  function results() {
    const total = Math.round(Game.score(state)), got = state.cells.filter(Boolean), p = place();
    if (!saved) {
      const old = memory.get("record", {}), games = old.games || 0;
      // Early versions kept a lowest score, counted down from 900.
      const best = Number.isFinite(old.high) ? old.high : Number.isFinite(old.best) ? 900 - old.best : null;
      saved = { isBest: best !== null && ranked() && total > best, best, games: games + (ranked() ? 1 : 0) };
      if (ranked() && (best === null || total > best)) saved.best = total;
      if (ranked()) memory.set("record", { high: saved.best, games: saved.games });
      keep();
    }
    const rarest = got.length ? got.reduce((a, b) => b.share < a.share ? b : a) : null;
    $("doneKind").textContent = (mode === "daily" ? `Daily, ${dateText({ month: "long" })}. ` : "") + (state.unlimited ? "Unlimited guesses" : got.length === 9 ? "Grid complete!" : early ? "Stopped early" : "Out of guesses");
    $("rank").textContent = p ? Game.rank(p.beat).name : "Practice";
    $("doneBody").className = $("done").open ? "still" : "";
    const top = p && Math.max(...p.bins);
    const row = (label, value) => el("li", {}, el("span", {}, label), el("span", {}, value));
    $("doneBody").replaceChildren(
      el("div", { className: "sum" },
        el("div", {}, el("span", { className: "hint" }, "Score"), el("b", {}, String(total)), ...(saved.isBest ? [el("span", { className: "new" }, "New best!")] : [])),
        el("div", { className: "mini", role: "img", "aria-label": `${got.length} of 9 squares filled` }, ...state.cells.map(c => {
          const i = el("i");
          if (c) i.style.setProperty("--c", Game.tier(c.share).colour);
          return i;
        }))),
      ...(p ? [
        el("p", { className: "beat" }, beatLine(p)),
        el("div", { className: "bars", "aria-hidden": "true" }, ...p.bins.map((b, i) => {
          const bar = el("i", { className: i === p.mine ? "me" : "" });
          bar.style.setProperty("--h", 72 * b / top);
          return bar;
        })),
        el("div", { className: "hint ends-of", "aria-hidden": "true" }, el("span", {}, "0"), el("span", {}, "900 (best)")),
        el("p", { className: "hint" }, (p.games ? `From ${p.games} finished ${p.games === 1 ? "game" : "games"} and 1,000 simulated ones.`
          : "An estimate from 1,000 simulated games, until real ones are counted.") + (early ? " This game is not added, because you stopped early." : "")),
      ] : [el("p", { className: "hint", style: "margin-top:16px" }, "Turn off unlimited guesses to get a rank.")]),
      el("ul", { className: "list" }, row("Squares filled", `${got.length} of 9`),
        ...(rarest ? [el("li", {}, el("span", {}, "Rarest pick"), el("span", { className: "who" }, flag(rarest.iso), el("span", {}, `${name(rarest.iso)}, ${percent(rarest.share)}`)))] : []),
        ...(saved.best !== null ? [row("Your best score", String(saved.best))] : []),
        ...(saved.games ? [row("Games finished", String(saved.games))] : []),
        ...(mode === "daily" ? [row("Next daily grid", untilTomorrow())] : [])));
    if (!$("done").open) { $("done").showModal(); $("done").scrollTop = 0; }
  }

  async function copy() {
    const text = Game.shareText(state, beatLine(place()), mode === "daily" ? `Daily ${dateText({ month: "short", year: "numeric" })}` : "");
    try { await navigator.clipboard.writeText(text); return true; }
    catch { $("done").close(); show("Copy your result", el("pre", {}, text)); return false; }
  }

  function show(title, ...body) {
    $("infoTitle").textContent = title;
    $("infoBody").replaceChildren(...body);
    $("info").showModal();
    $("info").scrollTop = 0;
  }

  function explain(c) {
    const body = [el("p", {}, c.rule), el("p", { className: "hint" }, "Source: ",
      el("a", { href: c.source.url, target: "_blank", rel: "noopener" }, c.source.name), `. Checked ${c.source.accessed}.`)];
    // Naming disputed countries during play would give answers away.
    if (state.over && c.contested.size) body.push(el("p", {}, "Disputed cases:"),
      el("ul", { className: "list" }, ...[...c.contested].map(([iso, note]) => el("li", {}, who(iso, note)))));
    show(c.label, ...body);
  }

  const basis = players => !players ? "This is an estimate. No one has been counted here yet."
    : `Based on ${players} ${players === 1 ? "player" : "players"}${players < 200 ? " and an estimate" : ""}.`;

  function answers(n) {
    const [row, col] = sides(n), mine = state.cells[n];
    const title = `${row.label} + ${col.label}`;
    if (!state.over) {
      return show(title, el("ul", { className: "list" }, el("li", {}, who(mine.iso, mine.note && `Disputed. ${mine.note}`), rate(mine.share))),
        el("p", { className: "hint", style: "margin-top:16px" }, `${Game.tier(mine.share).name}. ${basis(mine.players)}`));
    }
    const cell = counted ? counted[n] : state.grid.cells[n];
    const all = [...Object.entries(cell.yes).map(([iso, share]) => ({ iso, share, note: "" })),
      ...Object.entries(cell.contested).map(([iso, c]) => ({ iso, ...c }))].sort((a, b) => b.share - a.share);
    show(title, el("p", { className: "hint" }, basis(cell.players)), el("ul", { className: "list" }, ...all.map(a =>
      el("li", { className: mine && mine.iso === a.iso ? "mine" : "" }, who(a.iso, a.note && `Disputed. ${a.note}`), rate(a.share)))),
      ...(cell.unknown.length ? [el("p", { className: "hint", style: "margin-top:16px" }, `No data: ${cell.unknown.map(name).join(", ")}`)] : []));
  }

  const HELP = [
    "Fill all nine squares. Each needs a country that fits both its row and its column.",
    "You have 10 guesses, and each country can be used once. A right or wrong guess costs one. If there is no data for a country, the guess is free.",
    "Each filled square earns up to 100 points: 100 minus the share of people who pick that country. Rarer answers earn more, and the most you can get is just under 900.",
    "Some answers are disputed. They count, and the game tells you why.",
    "Rarity starts as an estimate from Wikipedia page views. Real players' answers take over as they come in.",
    "At the end you get a rank from how many games you beat. That starts as an estimate from 1,000 simulated players who get 7 in 10 guesses right, and real finished games take over as they come in.",
    "To count answers and games, the site stores your right answers and which grids you finished with a random ID kept in your browser. It also keeps a tally of final scores. It does not store your name, email or address, and uses no cookies.",
    "The game opens on Daily: one grid a day, the same for everyone, with one try. Random gives you a new grid every time.",
    "There are 197 countries here: the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan. That is a choice for the game, not a legal position.",
  ];

  $("name").textContent = Game.SITE_NAME;
  $("key").replaceChildren(...Game.TIERS.map((t, i) => el("li", {}, el("span", {}, dot(t.min), t.name),
    el("span", {}, i === Game.TIERS.length - 1 ? `< ${Game.TIERS[i - 1].min}%` : `${t.min}%+`))));
  $("unlimited").checked = memory.get("unlimited", false) === true;
  $("unlimited").onchange = () => {
    memory.set("unlimited", $("unlimited").checked);
    state = Game.start(state.grid, $("unlimited").checked);
    draw();
  };
  $("sound").checked = memory.get("sound", false) === true;
  $("sound").onchange = () => { memory.set("sound", $("sound").checked); beep("right"); };
  $("new").onclick = () => { newGrid(); beep("start"); };
  $("help").onclick = () => show("How to play", ...HELP.map(t => el("p", {}, t)));
  $("finish").onclick = () => {
    if (state.over) return results();
    if (!sure) { sure = true; $("finish").textContent = "Press again to finish"; return; }
    state = { ...state, over: true };
    early = true;
    said = "";
    draw();
    keep();
    finished();
    beep("over");
  };
  $("share").onclick = async () => {
    if (await copy()) say("Result copied.");
  };
  $("share2").onclick = async () => {
    if (!await copy()) return;
    $("share2").textContent = "Copied!";
    setTimeout(() => { $("share2").textContent = "Copy result"; }, 1500);
  };
  $("again").onclick = () => {
    $("done").close();
    if (mode === "daily") openMode("random");
    if (state.over) newGrid();
    beep("start");
  };
  $("daily").onclick = () => { if (mode !== "daily") openMode("daily"); };
  $("random").onclick = () => { if (mode !== "random") openMode("random"); };
  // A page left open overnight picks up the new day's grid.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && mode === "daily" && localDay(new Date()) !== localDay(now)) location.reload();
  });
  $("q").oninput = find;
  $("q").onkeydown = e => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
      e.preventDefault();
      active = (active + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      drawHits();
    } else if (e.key === "Enter" && hits.length) { e.preventDefault(); submit(hits[active].iso); }
  };
  for (const d of document.querySelectorAll("dialog"))
    d.onclick = e => { if (e.target === d || e.target.closest("[data-close]")) d.close(); };
  $("foot").textContent = (online ? "" : "Opened from a file, so rarity is an estimate and answers are not counted. ")
    + "Country data from world-countries (ODbL). Flags from flag-icons (MIT). Each category links to its source.";
  openMode(visit.get() === "random" ? "random" : "daily");
}
