-- Scores used to run from 900 down to 0. Now they run from 0 up to 900.
CREATE TABLE flipped (score INTEGER PRIMARY KEY, n INTEGER NOT NULL);
INSERT INTO flipped (score, n) SELECT 900 - score, n FROM scores;
DROP TABLE scores;
ALTER TABLE flipped RENAME TO scores;
