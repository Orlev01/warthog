# Vault details: fuller everyday details, protected documents and files, no moving date

Decision date: 10 December 2026 (founder).

The founder found About you too thin to be useful: everyday details stopped at names, contact
details and preferences, so a date of birth, sex, height, weight or shoe size had nowhere to go.
Protected details were one value each, so an Australian passport meant a separate entry for its
number, its expiry and every other line on the data page, and there was nowhere to keep a scan of
a birth certificate. The postal address's "moving on" date was a relic of the removed moving-house
helper: nothing ever swapped an address on the day, agents were just handed the date.

## Decision

1. **Everyday details cover what forms, bookings and shopping ask for.** The kinds are title,
   pronouns, date of birth, sex, place of birth, nationality, relationship status, emergency
   contact, website, occupation, employer, height, weight, shoe, top, pants, dress and ring sizes,
   dietary requirements and accessibility needs, alongside the names, contact details and
   preferences already kept (`src/domain/vault/everyday-details.ts`, migration 0129). Each value
   is still one DEK envelope holding the words an agent reads ("1990-05-14", "180 cm",
   "5 ft 11 in"). The page gives each kind its input: a date, one of a set of options, a number in
   a unit, free text with suggestions. A value that doesn't fit its input is edited as text, so
   nothing is lost. A date of birth must be a real date, not in the future, and a choice one of
   its options; the server checks both.
2. **A date of birth is everyday by default.** It is what agents most often need for a form, and
   it is the person's choice to keep it protected: "Make protected" turns it into a protected date
   of birth (type `date_of_birth`, which agents still request by that name), and the protected
   form still offers one.
3. **A protected detail is a document with its own fields.** The types are passport, driver
   licence, Medicare card, proof of age card, birth certificate, citizenship certificate, visa,
   national ID card, car registration, date of birth and "something else"
   (`src/domain/vault/protected-details.ts`). Each lists the fields printed on it, all optional:
   an Australian passport's number, surname, given names, nationality, date of birth, sex, place
   of birth, dates of issue and expiry, and authority; a licence's licence and card numbers, name,
   address, class, type, conditions and dates; a Medicare card's number, reference number, name,
   colour and expiry. Some fields appear only for Australian documents (a licence's card number, a
   citizenship certificate's stock number). Notes are kept with it for the person only.
4. **The fields are sealed together on the device.** A document's fields and notes are one value,
   `{"v":1,"fields":{…},"notes":"…"}`, sealed under the vault key exactly as a single value was:
   the server still stores ciphertext only. A value saved before this change is a plain string; it
   opens in the document's first field and is released exactly as it was saved.
5. **Who issued it is plaintext metadata.** `high_tier_fields.issuer` is a country ("AU") or an
   Australian state or territory ("AU-NSW"), like the label, so the list and an approval can say
   "Passport (Australia)" or "Driver licence (NSW)" without unlocking. A Medicare card is always
   Australian; a date of birth or "something else" has none. The server accepts only a known
   country or state.
6. **Files are sealed on the device too.** A scan or photo (a birth certificate, a passport page)
   is encrypted with the vault key before upload, as nonce || ciphertext || tag, into the private
   blob store; its name and type are sealed as a `v1:` note in `protected_files.meta`. Images and
   PDFs up to 10 MiB, ten per detail. A composite foreign key ties each file to one of the owner's
   details. Removing a detail, a vault reset and an account purge delete the blobs before the
   rows, as for receipts.
7. **The person can open, change and remove what they saved.** Open unlocks the vault on this
   device, fetches the detail's locked copy (`openHighTierField`, owner only), opens it on the
   device and shows its fields to read or change; Save seals them again. A file opens on the
   device to download from `GET /api/vault/files/<id>`, which returns only the owner's sealed
   bytes. Closing forgets the opened values and the vault key. Everyday details can now be removed
   too; a postal address a card bills to stays until the card has another one.
8. **An agent gets a document as its fields.** On an approved release the device builds the
   value from the opened document: JSON with `document`, `name`, `issuedBy` and each saved field
   by key (`passportNumber`, `dateOfExpiry` …). Notes and files are never released. A date of
   birth or "something else" is released as its value, and a legacy value as saved. The release
   path, its five-minute single collection and its activity record are unchanged.
9. **No moving date.** `identity_fields.moving_on`, the household shared address's `upcoming`
   and `moving_on`, the moving-on date on agent suggestions, the "upcoming moves last" ordering of
   card billing choices and the `movingOn` agents saw in get_context are removed. An address
   someone was moving to is already its own row and stays as another postal address. No page ever
   set a household upcoming address, so dropping it loses nothing anyone entered. An older export
   that still carries `movingOn` imports, and the date is ignored.

## Rejected alternatives

- **One protected detail per line of a document** (the old model) is what the founder reported:
  ten entries for one passport, and an agent asking for each in turn.
- **Plaintext expiry dates for reminders** would leak more than the issuer does, and Life admin
  already keeps an ID document's expiry date (never its number) for reminders.
- **Releasing files to agents** would need a release channel for megabytes, not the 32 KiB value
  the release store holds today; files stay the person's own until that is designed.
- **Storing files in Postgres** would make deletes transactional, but the design keeps personal
  files in the private blob container, encrypted before upload, and receipts already work that way.
- **Structured JSON for everyday values** (an emergency contact as name, relationship and phone)
  would show agents JSON in their profile; plain words read the same to an agent and to a form.

## Consequences

- Brief "Identity vault", "Household", "Export and portability" and the primary journey are
  amended; the "Moving-house helper" requirement is removed. technical-design.md §4.1 and §4.2
  list the new columns and table.
- The "Filling in my details" built-in skill is at version 2 (everyday date of birth; documents
  released as JSON; no moving date), and "Building a profile" is at version 2 (a date of birth is
  now an everyday detail the person adds, not something encrypted on their device).
- The device export carries each protected detail's issuer; files are not part of the export
  (receipts aren't either).
- request_identity_detail lists the new types; collect_release describes the document JSON.
