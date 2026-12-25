# The answer counter

Serves the page and counts which countries players name for each pair of categories.

- Stored: a random player ID with the first right answer for each pair, and which grids that ID finished.
- Also stored: how many finished games got each score. Scores are not linked to players.
- Rarity is `(answers + 50 x estimate) / (players + 50)`, so real answers outweigh the estimate after 50 players.
- A percentile compares a score with every finished game, blended the same way with 1,000 simulated games.
  Unlimited games and games stopped early are not added.
- If the server or database is down, the page still works and shows the estimate.

Run it on this computer, then open http://localhost:8787:

    uv run python -m pipeline.cli export
    npx wrangler d1 migrations apply blocgrid --local
    npx wrangler dev

Put it online (needs a Cloudflare account; `wrangler login` opens the browser):

    npx wrangler login
    npx wrangler d1 create blocgrid        # copy the ID it prints into wrangler.jsonc
    npx wrangler d1 migrations apply blocgrid --remote
    uv run python -m pipeline.cli export
    npx wrangler deploy

Known limit: IDs are made in the browser, so someone determined could send fake answers.
The server only accepts right answers and takes 60 requests a minute from one address.
