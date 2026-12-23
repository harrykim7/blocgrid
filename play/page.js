// Draws the game. The rules live in game.js.
{
  const $ = id => document.getElementById(id);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
  const world = Game.prepare(DATA, today);
  let state, asked = 0, active = 0, hits = [], sure = false;
  let said = "", counted = null, revealed = false; // real counts for the answer lists, once the game is over

  // Browsers can block storage. The game must still work.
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

  function say(text, tone = "") { $("say").textContent = text; $("say").className = tone; }

  function newGrid() {
    const last = memory.get("lastGrid", []);
    const grid = Game.makeGrid(world, Math.random, Array.isArray(last) ? last : []);
    memory.set("lastGrid", [...grid.rows, ...grid.cols]);
    state = Game.start(grid, $("unlimited").checked);
    counted = null;
    revealed = false;
    said = "";
    say("Pick a square and name a country that fits both its row and its column.");
    draw();
  }

  function category(id) {
    const c = world.cats[id];
    return el("button", { className: "cat", type: "button", onclick: () => explain(c), "aria-label": `${c.label}. See the rule` }, el("span", {}, c.label));
  }

  function plus() {
    const t = document.createElement("template");
    t.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>';
    return t.content.firstChild;
  }

  function square(n) {
    const got = state.cells[n], [row, col] = sides(n);
    const where = `${row.label} and ${col.label}`;
    const b = el("button", { type: "button", title: got ? name(got.iso) : "", onclick: () => got || state.over ? answers(n) : ask(n) });
    if (got) {
      b.className = "cell done";
      b.append(flag(got.iso), el("span", { className: "cap" }, el("span", {}, name(got.iso)), rate(got.share)));
      b.setAttribute("aria-label", `${where}: ${name(got.iso)}, ${percent(got.share)}${got.note ? ", disputed" : ""}`);
    } else if (state.over) {
      const cell = state.grid.cells[n];
      b.className = "cell missed";
      b.append(`${Object.keys(cell.yes).length + Object.keys(cell.contested).length} answers`);
      b.setAttribute("aria-label", `${where}: not filled. See the answers`);
    } else {
      b.className = "cell open";
      b.append(plus());
      b.setAttribute("aria-label", `${where}: empty`);
    }
    return b;
  }

  function draw() {
    const { rows, cols } = state.grid;
    $("grid").replaceChildren(el("div", { className: "cat corner" }, "Select a category to see its rule"), ...cols.map(category),
      ...rows.flatMap((r, i) => [category(r), ...[0, 1, 2].map(j => square(i * 3 + j))]));
    $("score").textContent = Math.round(Game.score(state));
    $("left").textContent = state.unlimited ? "∞" : state.guesses;
    const begun = state.guesses < Game.GUESSES;
    $("unlimited").disabled = begun;
    $("finish").disabled = !begun || state.over;
    $("share").disabled = !state.over;
    sure = false;
    $("finish").textContent = "Finish";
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
    if (state.over) finished();
    $("grid").querySelectorAll(".cell")[n].focus();
    if (r.share === undefined) return;
    const grid = state.grid;
    const reply = await api("/api/guess", { a: row.id, b: col.id, iso, player: player() });
    if (!reply || state.grid !== grid) return;
    state = Game.reshare(state, n, reply.counts);
    const focus = [...$("grid").children].indexOf(document.activeElement);
    draw();
    if (focus >= 0) $("grid").children[focus].focus();
    if (state.over) finished();
  }

  async function finished() {
    const n = state.cells.filter(Boolean).length;
    say(`${said ? said + " " : ""}You filled ${n} of 9 and scored ${Math.round(Game.score(state))}. Select a square to see its answers.`);
    if (revealed) return;
    revealed = true;
    const grid = state.grid;
    const all = await api(`/api/counts?pairs=${[...Array(9).keys()].map(pair).join()}`);
    if (all && state.grid === grid) counted = [...Array(9).keys()].map(i => Game.live(grid.cells[i], all[pair(i)] ?? {}));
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
    "Your score starts at 900. Each filled square swaps 100 points for the share of people likely to pick that country, so rarer answers score better. Lowest wins.",
    "Some answers are disputed. They count, and the game tells you why.",
    "Rarity starts as an estimate from Wikipedia page views. Real players' answers take over as they come in.",
    "To count answers, the site stores each right answer with a random ID kept in your browser. It does not store your name, email or address, and uses no cookies.",
    "Every refresh makes a new grid.",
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
  $("new").onclick = newGrid;
  $("help").onclick = () => show("How to play", ...HELP.map(t => el("p", {}, t)));
  $("finish").onclick = () => {
    if (!sure) { sure = true; $("finish").textContent = "Press again to finish"; return; }
    state = { ...state, over: true };
    said = "";
    draw();
    finished();
  };
  $("share").onclick = async () => {
    const text = Game.shareText(state);
    try { await navigator.clipboard.writeText(text); say("Result copied."); }
    catch { show("Copy your result", el("pre", {}, text)); }
  };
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
  newGrid();
}
