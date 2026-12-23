// Draws the game. The rules live in game.js.
{
  const $ = id => document.getElementById(id);
  const now = new Date();
  const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0")).join("-");
  const world = Game.prepare(DATA, today);
  let state, asked = 0, active = 0, hits = [], sure = false;

  // Browsers can block storage. The game must still work.
  const memory = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* play on */ } },
  };

  /** Build an element. Text always goes in as text, never as markup. */
  function el(tag, props = {}, ...children) {
    const e = document.createElement(tag);
    for (const k in props) k in e ? (e[k] = props[k]) : e.setAttribute(k, props[k]);
    e.append(...children);
    return e;
  }
  const flag = iso => String.fromCodePoint(...[...iso].map(c => 0x1f1a5 + c.charCodeAt(0)));
  const name = iso => world.countries[iso].name;
  const percent = Game.percent;
  const sides = n => [world.cats[state.grid.rows[Math.floor(n / 3)]], world.cats[state.grid.cols[n % 3]]];

  function say(text, tone = "") { $("say").textContent = text; $("say").className = tone; }

  function newGrid() {
    const last = memory.get("lastGrid", []);
    const grid = Game.makeGrid(world, Math.random, Array.isArray(last) ? last : []);
    memory.set("lastGrid", [...grid.rows, ...grid.cols]);
    state = Game.start(grid, $("unlimited").checked);
    say("Pick a square and name a country that fits both its row and its column.");
    draw();
  }

  function category(id) {
    const c = world.cats[id];
    return el("button", { className: "cat", type: "button", onclick: () => explain(c), "aria-label": `${c.label}. What it means` },
      el("span", {}, c.label), el("i", { "aria-hidden": "true" }, "···"));
  }

  function square(n) {
    const got = state.cells[n], [row, col] = sides(n);
    const where = `${row.label} and ${col.label}`;
    const b = el("button", { className: "cell", type: "button", onclick: () => got || state.over ? answers(n) : ask(n) });
    if (got) {
      b.classList.add("done");
      b.append(el("span", { className: "flag", "aria-hidden": "true" }, flag(got.iso)), el("span", {}, name(got.iso)),
        el("small", {}, `${Game.tier(got.share).icon} ${percent(got.share)}${got.note ? " · disputed" : ""}`));
      b.setAttribute("aria-label", `${where}: ${name(got.iso)}, ${percent(got.share)}`);
    } else if (state.over) {
      b.classList.add("missed");
      const cell = state.grid.cells[n];
      b.append(el("small", {}, `${Object.keys(cell.yes).length + Object.keys(cell.contested).length} answers`));
      b.setAttribute("aria-label", `${where}: not filled. Show the answers`);
    } else {
      b.append(el("span", { className: "plus", "aria-hidden": "true" }, "+"));
      b.setAttribute("aria-label", `${where}: empty`);
    }
    return b;
  }

  function draw() {
    const { rows, cols } = state.grid;
    $("grid").replaceChildren(el("div", { className: "corner" }, "Tap a category for its rule"), ...cols.map(category),
      ...rows.flatMap((r, i) => [category(r), ...[0, 1, 2].map(j => square(i * 3 + j))]));
    $("score").textContent = Math.round(Game.score(state));
    $("left").textContent = state.unlimited ? "∞" : state.guesses;
    const begun = state.guesses < Game.GUESSES;
    $("unlimited").disabled = begun;
    $("finish").disabled = !begun || state.over;
    $("share").disabled = !state.over;
    sure = false;
    $("finish").textContent = "Finish and show answers";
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
    }, el("span", { "aria-hidden": "true" }, flag(h.iso)), el("span", {}, h.name),
      el("small", {}, used(h.iso) ? "already on the grid" : blocked(h.iso) ? "already tried" : h.via))));
    if ($("q").value.trim() && !hits.length) $("hits").append(el("li", { "aria-disabled": "true" }, "No country by that name"));
    $("q").setAttribute("aria-expanded", String(hits.length > 0));
    hits.length ? $("q").setAttribute("aria-activedescendant", `hit${active}`) : $("q").removeAttribute("aria-activedescendant");
  }

  function submit(iso) {
    if (blocked(iso)) return;
    const [row, col] = sides(asked);
    const [next, r] = Game.guess(state, asked, iso);
    state = next;
    $("pick").close();
    const messages = {
      correct: () => [`${name(iso)} is right. About ${percent(r.share)} of people would pick it.`, "good"],
      contested: () => [`${name(iso)} counts, but it is disputed. ${r.note}`, "good"],
      wrong: () => [`${name(iso)} does not fit "${row.label}" and "${col.label}".`, "bad"],
      unknown: () => [`There is no data for ${name(iso)} here, so that guess was free.`, ""],
    };
    if (messages[r.result]) say(...messages[r.result]());
    draw();
    if (state.over) finished();
    $("grid").querySelectorAll(".cell")[asked].focus();
  }

  function finished() {
    const n = state.cells.filter(Boolean).length;
    say(`${$("say").textContent} Finished: ${n} of 9 filled, score ${Math.round(Game.score(state))}. Open any square to see its answers.`,
      n === 9 ? "good" : "");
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
      el("ul", { className: "list" }, ...[...c.contested].map(([iso, note]) => el("li", {}, el("span", {}, name(iso), el("span", { className: "note" }, note))))));
    show(c.label, ...body);
  }

  function answers(n) {
    const [row, col] = sides(n), cell = state.grid.cells[n], mine = state.cells[n];
    const title = `${row.label} + ${col.label}`;
    if (!state.over) {
      return show(title, el("p", {}, `${flag(mine.iso)} ${name(mine.iso)}: about ${percent(mine.share)} of people would pick it. ${Game.tier(mine.share).icon} ${Game.tier(mine.share).name}.`),
        ...(mine.note ? [el("p", {}, `Disputed: ${mine.note}`)] : []));
    }
    const all = [...Object.entries(cell.yes).map(([iso, share]) => ({ iso, share, note: "" })),
      ...Object.entries(cell.contested).map(([iso, c]) => ({ iso, ...c }))].sort((a, b) => b.share - a.share);
    show(title, el("ul", { className: "list" }, ...all.map(a =>
      el("li", { className: mine && mine.iso === a.iso ? "mine" : "" },
        el("span", {}, `${flag(a.iso)} ${name(a.iso)}`, ...(a.note ? [el("span", { className: "note" }, `Disputed: ${a.note}`)] : [])),
        el("span", {}, `${Game.tier(a.share).icon} ${percent(a.share)}`)))),
      ...(cell.unknown.length ? [el("p", { className: "hint" }, `No data: ${cell.unknown.map(name).join(", ")}`)] : []));
  }

  const HELP = [
    "Fill all nine squares. Each needs a country that fits both its row and its column.",
    "You have 10 guesses, and each country can be used once. A right or wrong guess costs one. If there is no data for a country, the guess is free.",
    "Your score starts at 900. Each filled square swaps 100 points for the share of people likely to pick that country, so rarer answers score better. Lowest wins.",
    "Some answers are disputed. They count, and the game tells you why.",
    "Every refresh makes a new grid.",
    "There are 197 countries here: the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan. That is a choice for the game, not a legal position.",
  ];

  $("name").textContent = Game.SITE_NAME;
  $("key").replaceChildren(...Game.TIERS.map((t, i) => el("li", {}, el("span", {}, `${t.icon} ${t.name}`),
    el("span", {}, i === Game.TIERS.length - 1 ? `under ${Game.TIERS[i - 1].min}%` : `${t.min}% or more`))));
  $("unlimited").checked = memory.get("unlimited", false) === true;
  $("unlimited").onchange = () => {
    memory.set("unlimited", $("unlimited").checked);
    state = Game.start(state.grid, $("unlimited").checked);
    draw();
  };
  $("new").onclick = newGrid;
  $("help").onclick = () => show("How to play", ...HELP.map(t => el("p", {}, t)));
  $("finish").onclick = () => {
    if (!sure) { sure = true; $("finish").textContent = "Sure? Press again to finish"; return; }
    state = { ...state, over: true };
    say("");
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
  newGrid();
}
