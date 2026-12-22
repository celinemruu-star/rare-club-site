-- À exécuter dans la Console D1 (même base que "inscriptions"), une seule fois.
CREATE TABLE IF NOT EXISTS billets (
  id TEXT PRIMARY KEY,
  event_slug TEXT NOT NULL,
  prenom TEXT NOT NULL,
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  option_type TEXT NOT NULL,
  option_label TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL,
  stripe_session_id TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  checked_in INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  tel TEXT,
  source TEXT
);
CREATE INDEX IF NOT EXISTS idx_billets_event ON billets(event_slug, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_billets_session ON billets(stripe_session_id);

-- Base créée avant le 22 décembre 2026 : ajouter les deux colonnes.
-- ALTER TABLE billets ADD COLUMN tel TEXT;
-- ALTER TABLE billets ADD COLUMN source TEXT;
