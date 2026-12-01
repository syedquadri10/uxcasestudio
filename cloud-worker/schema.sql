CREATE TABLE IF NOT EXISTS case_study_data (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  projects_json TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
