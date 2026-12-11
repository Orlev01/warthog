-- 0129_vault_details — About you's fuller everyday details, protected documents with their
-- own fields and files, and no moving date (docs/adr/vault-details.md; founder decision
-- 10 December 2026).
--
-- 1. The moving date goes. A postal address no longer carries a "moving on" date and a
--    household's shared address no longer carries an upcoming address and its date. Nothing
--    ever swapped an address on the day: agents were handed the raw date and told to choose.
--    A postal address someone was moving to is already its own identity_fields row, so it
--    stays as another postal address. A household's upcoming address is sealed under the
--    household key and bound to its column, so it can't be moved into `current` here; no UI
--    ever set one (the household page sends only the current address), so it is dropped.
--
-- 2. More everyday kinds. Low-tier details now cover what forms, bookings and shopping ask
--    for: title, pronouns, date of birth, sex, place of birth, nationality, relationship
--    status, emergency contact, website, occupation, employer, height, weight, shoe and
--    clothing sizes, dietary requirements and accessibility needs. Each value is still one
--    DEK envelope (0022); only the kind list grows. A date of birth is now everyday by
--    default, and the person can still make it protected.
--
-- 3. Protected documents. A protected detail is now a document with its own fields (an
--    Australian passport's number, names, dates, place of birth and authority; a licence's
--    licence and card numbers, class and conditions; a Medicare card's number, reference
--    number, colour and expiry; and so on), all sealed together on the device as one value,
--    so the server still stores ciphertext only. The new types join the store's enum.
--    `issuer` is the plaintext country or state that issued it ("AU", "AU-NSW"), so the
--    list and an approval can say "Passport (Australia)" without unlocking. A value saved
--    before this change is a single sealed string and stays readable.
--
-- 4. Protected files. A scan or photo of a document (a birth certificate, a passport page)
--    is encrypted on the device with the vault key before upload, exactly like the detail
--    itself: the blob holds nonce || ciphertext || tag and the row holds only the blob key,
--    the sealed file name and type (`meta`, a device `v1:` envelope) and the stored size.
--    Files belong to a protected detail through a composite foreign key, so the database
--    refuses a file on another person's detail; removing the detail removes its rows (the
--    app deletes the blobs first, as for receipts).

ALTER TABLE identity_fields DROP COLUMN moving_on;
ALTER TABLE household_shared_address DROP COLUMN upcoming, DROP COLUMN moving_on;

ALTER TABLE identity_fields DROP CONSTRAINT identity_fields_kind_check;
ALTER TABLE identity_fields ADD CONSTRAINT identity_fields_kind_check CHECK (kind IN (
  'name', 'preferred_name', 'title', 'pronouns',
  'date_of_birth', 'sex', 'place_of_birth', 'nationality', 'relationship_status',
  'email', 'phone', 'postal_address', 'emergency_contact', 'website',
  'occupation', 'employer',
  'height', 'weight', 'shoe_size', 'top_size', 'pants_size', 'dress_size', 'ring_size',
  'dietary_requirements', 'accessibility_needs',
  'language', 'time_zone', 'preference'));

ALTER TABLE high_tier_fields DROP CONSTRAINT high_tier_fields_type_check;
ALTER TABLE high_tier_fields ADD CONSTRAINT high_tier_fields_type_check CHECK (type IN (
  'passport', 'driver_licence', 'medicare_card', 'proof_of_age_card', 'birth_certificate',
  'citizenship_certificate', 'visa', 'national_id', 'car_registration', 'date_of_birth',
  'custom'));
ALTER TABLE high_tier_fields ADD COLUMN issuer text NULL
  CHECK (issuer IS NULL OR issuer ~ '^[A-Z]{2}(-[A-Z0-9]{1,3})?$');
ALTER TABLE high_tier_fields ADD CONSTRAINT high_tier_fields_user_id_id_key UNIQUE (user_id, id);

CREATE TABLE protected_files (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  field_id   uuid NOT NULL,
  blob_key   text NOT NULL UNIQUE,
  meta       text NOT NULL CHECK (meta LIKE 'v1:%'),
  size       integer NOT NULL CHECK (size > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT protected_files_field_fk FOREIGN KEY (user_id, field_id)
    REFERENCES high_tier_fields (user_id, id) ON DELETE CASCADE
);

-- A detail's files are listed with it (WHERE user_id = $1 AND field_id = $2).
CREATE INDEX protected_files_field_idx ON protected_files (user_id, field_id);

-- A new table needs its own grant (0094 covered the tables that existed then). The purge
-- reads the blob keys to delete the blobs before the account's rows cascade away.
GRANT SELECT, INSERT, UPDATE, DELETE ON protected_files TO warthog_app;
GRANT SELECT (blob_key, user_id) ON protected_files TO warthog_purge;
