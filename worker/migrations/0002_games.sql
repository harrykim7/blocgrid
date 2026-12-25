-- One row per player per grid, so a finished game counts once.
CREATE TABLE games (grid TEXT, player TEXT, PRIMARY KEY (grid, player)) WITHOUT ROWID;

-- How many finished games got each whole-number score.
CREATE TABLE scores (score INTEGER PRIMARY KEY, n INTEGER NOT NULL);
