-- One row per player per pair of categories: their first right answer.
CREATE TABLE guesses (pair TEXT, player TEXT, iso TEXT NOT NULL, PRIMARY KEY (pair, player)) WITHOUT ROWID;

-- How many players gave each answer. Kept in step with guesses by the same batch.
CREATE TABLE counts (pair TEXT, iso TEXT, n INTEGER NOT NULL, PRIMARY KEY (pair, iso)) WITHOUT ROWID;
