CREATE TABLE IF NOT EXISTS liste_attente_billets (
  id TEXT PRIMARY KEY,
  event_slug TEXT NOT NULL,
  prenom TEXT NOT NULL,
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  tel TEXT,
  source TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_liste_attente_billets_event ON liste_attente_billets(event_slug);
