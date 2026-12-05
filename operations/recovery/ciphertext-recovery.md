# All-account ciphertext continuity

This operator utility retrieves original Circles ciphertext from a **local, owner-exported object directory**, packages it with an exact read-only database-reference snapshot and explicitly staged media key material, and encrypts the complete package with `age`. It adds no global user/admin bearer, provider API, production restore destination, schedule or deployment. The ordinary media proxy remains per-viewer authorized.

## Inputs and safety

The directory must contain only the exact original `social-encrypted/<owner>/<UUID>.<extension>.enc` keys from `socialUploads`. It and all child directories must be owner-owned `0700`; object and input files must be regular, non-symlinked, owner-owned `0600`. Missing, extra, malformed and duplicate keys fail rather than producing a partial archive. Do not use a provider's plaintext-download endpoint. Obtaining a provider export, including historical versions when needed, still requires the owner's separate least-privileged provider procedure. No provider export was executed here.

A single repeatable-read, read-only transaction keyset-pages upload metadata and fixed physical-reference fields. It includes retained Story media, post video posters and copied live-chat avatars as well as profiles, circles, posts, messages and stream thumbnails. It reads no user content, DOB, sessions, tokens or encryption secrets. Every resource query is limited; scans, deadlines and total data are capped. Limits are 1,000 objects, 500 MiB of media, 100,000 reference rows and 20 MiB per object. A larger inventory is **blocked**, not claimed fully exported. The reference digest preserves exact source schema/table/column/row identity, URL and storage key rather than only counts.

Stage the **existing** derivation inputs deliberately in a private JSON file. Its exact shape is:

```json
{
  "format": "circles-media-key-material-v1",
  "dedicated": "EXISTING_CIRCLES_MEDIA_ENCRYPTION_KEY_STAGED_BY_OWNER",
  "legacy_session": "EXISTING_UNROTATED_CIRCLES_SESSION_SECRET_STAGED_BY_OWNER"
}
```

Use `null` only for an unavailable/unused derivation family; never generate replacements to pass recovery. New media uses the current dedicated 32-byte base64 key or SHA-256 passphrase derivation. Historical frames use SHA-256 of the existing session secret followed by `circles-media-v1`. Each original `CIRMED01` AES-GCM frame must authenticate under one of those preserved families at its exact declared length. Decrypted bytes exist briefly in memory for GCM authentication and are zeroed; no plaintext media or key file is written by the exporter/importer. JavaScript strings and OS/runtime memory are not a secure-erasure guarantee. Run on an owner-controlled machine without swap/core-dump capture and keep key custody outside Git and logs.

The `age` recipient is an explicitly staged public recipient in a private file, not an assumed historical repository recipient. The exporter never reads an age identity. Its only final output is an exclusive-created `0600` `.age` file; failures remove partial output. No private values or object identifiers are logged.

## Export

Use a protected shell with the existing approved PostgreSQL runtime configuration already injected. Do not place a DSN or a key on the command line. The tool never loads `.env`.

```sh
node scripts/recovery-continuity.mjs --export-current-ciphertext \
  --source-directory /private/circles-ciphertext \
  --key-material-file /private/circles-media-keys.json \
  --recipient-file /private/recipient.txt \
  --output-file /private/circles-media.age
```

`--export-ciphertext --snapshot-file /private/reference-snapshot.json` is also available for an already privately staged snapshot matching `circles-media-reference-snapshot-v1`. The programmatic `collectCiphertextSnapshot({client,origin})` API owns and closes its read-only client. A snapshot file is not evidence that an arbitrary production database/archive matches it. Prefer the current-snapshot mode to avoid unencrypted reference output.

The archive binds the current checksum-reviewed source recovery contract, reference digest, key fingerprints and every original ciphertext digest. A changed contract or key, corrupt/missing/extra object, invalid URL or foreign source identifier fails closed. It contains sensitive metadata and derivation material **inside age encryption** and must not be published.

## Isolated import rehearsal

```sh
node scripts/recovery-continuity.mjs --import-isolated \
  --archive-file /private/circles-media.age \
  --identity-file /private/offline-test-identity.agekey \
  --pg-major 17
```

Only PG 16 or 17 is supported. The importer accepts **no target DSN, port, existing database, arbitrary SQL, tar archive, output directory or provider credential**. It creates a unique disposable PostgreSQL cluster with no TCP listener and a short private Unix-socket directory, restores original ciphertext keys, upload IDs/ownership metadata, original reference schema/table/column/row IDs and URLs, then checks counts and digests. The original names are restored in minimal reference-projection tables, not complete application-content rows. Pools, cluster and all temporary files are destroyed before success is returned; cleanup failure is a failure.

**This is a media/reference/key continuity rehearsal, not a full application database restore or an application authorization test.** The encrypted full private DB archive, operational/helper routines, production row relationships, provider-owned auth, roles/passwords and deployment remain separate inputs. The importer intentionally does not execute a database dump or accept a production restore path. A full DB-plus-media isolated restore and actual app-authorized reads remain pending integration criteria.

## Executed focused proof

`operations/tests/recovery-ciphertext.node.mjs` uses actual `age`, synthetic AES-GCM frames and disposable PG 16/17 to exercise ciphertext packaging and import. It tests retained physical Story references, orphan references, incorrect keys, corrupt objects, extra keys, missing objects, symlinks and unsafe paths. This is real local crypto/PG proof on a synthetic projection, not provider/native/production evidence. No package or identity survives the tests.
