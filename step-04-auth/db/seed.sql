-- Demo seed ONLY (fictional users; demo passwords documented in NOTES.md).
-- Passwords stored as PBKDF2-HMAC-SHA256 hashes with per-user salts.
INSERT OR IGNORE INTO orgs (id, name, city) VALUES
  ('org-clifton', 'GarageLink Clifton Showroom', 'Karachi'),
  ('org-north', 'GarageLink North Nazimabad Parts', 'Karachi');
INSERT OR IGNORE INTO users (id, email, name, password_hash, password_salt, iterations, created_at) VALUES
  ('user-admin', 'admin@garagelink.example', 'Ayesha Khan (demo admin)',
   'a261fed2ea262e1c6838eb3db0427140d15185d5c332f6b0be893b789c8dac7f',
   'cd1a197e1a993d95805100cc47db23bc', 100000, '2026-12-14T00:00:00.000Z'),
  ('user-member', 'member@garagelink.example', 'Usman Tariq (demo member)',
   '323387c5d9fa27b5ef674c6e2c9b1cbe5db05becdeddc3125de52cf3505dd0e7',
   '474ac5b386757786a513454731571c19', 100000, '2026-12-14T00:00:00.000Z'),
  ('user-sara', 'sara@garagelink.example', 'Sara Iqbal (demo member)',
   '6720e1bb20f4378326c30aacdf00e41aeab01d9ccea8faaae2d2314a316217f4',
   'fd0f9c7c5734b373d663437cee542ffb', 100000, '2026-12-14T00:00:00.000Z');
INSERT OR IGNORE INTO memberships (user_id, org_id, role) VALUES
  ('user-admin', 'org-clifton', 'admin'),
  ('user-sara', 'org-clifton', 'member'),
  ('user-member', 'org-north', 'member');
