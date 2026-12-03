CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  profile_url TEXT NOT NULL,
  display_name TEXT,
  phones JSONB NOT NULL DEFAULT '[]'::jsonb,
  role TEXT NOT NULL DEFAULT 'land_owner',
  status TEXT NOT NULL DEFAULT 'new',
  note TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT contacts_profile_url_unique UNIQUE (profile_url)
);

CREATE TABLE IF NOT EXISTS captures (
  id SERIAL PRIMARY KEY,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  post_url TEXT,
  post_text TEXT,
  phones_found JSONB NOT NULL DEFAULT '[]'::jsonb,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'facebook_extension'
);

CREATE INDEX IF NOT EXISTS captures_contact_id_idx ON captures(contact_id);
CREATE INDEX IF NOT EXISTS captures_captured_at_idx ON captures(captured_at DESC);
CREATE INDEX IF NOT EXISTS contacts_last_seen_at_idx ON contacts(last_seen_at DESC);