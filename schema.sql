-- Base de données D1 "rareclub" — à exécuter une seule fois à la création de la base.
-- Dans le dashboard Cloudflare : Workers & Pages > D1 > ta base > Console, colle ce contenu et exécute.

CREATE TABLE IF NOT EXISTS inscriptions (
  id TEXT PRIMARY KEY,
  event_slug TEXT NOT NULL,
  prenom TEXT NOT NULL,
  nom TEXT NOT NULL,
  email TEXT NOT NULL,
  telephone TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed', -- 'confirmed' ou 'waitlist'
  checked_in INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inscriptions_event ON inscriptions(event_slug, status);
