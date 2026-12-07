# Teen to adult graduation

Status: built on `feature/live-scheduling-and-mute`. The migration (`0053_circles_teen_graduation.sql`) is
prepared and not applied to any live database.

## Product rules

- A teen decides, for each circle they own in Teen Space, whether it moves to Adult Space after their 18th
  birthday or stays behind.
- Choices open seven days before the birthday and close at it. A teen who has not chosen by then keeps
  their circles in Teen Space, as today.
- A move creates a new adult circle with the same name, description, category and privacy, owned by the
  teen. Members do not carry over. Their follows, DMs, and posts stay in Teen Space.
- Members of a moved circle are not notified. Only the owner's own status screen changes.
- Moves run after the birthday, through the normal circle creation path, so the new circle is in Adult
  Space. Each move is recorded as it happens, so a retry never creates a second copy.
- A move, once made, is final. A later choice does not change it.

## Where it lives

- Migration: `operations/migrations/0053_circles_teen_graduation.sql`. One table, `teenGraduationChoices`,
  one row per owner and circle, with the runtime policy and sequence grant used by 0037 and 0052.
- Types: `drizzle/graduation-schema.ts`.
- Logic: `server/teen-graduation.ts`.
  - Pure: `graduationBirthday`, `graduationNoticeOpen`.
  - Database: `getTeenGraduationStatus`, `recordGraduationChoice`, `runGraduationMoves`.
- Routes (in `server/social-router.ts`): `graduationStatus`, `setGraduationChoice`, `runGraduationMoves`.
- Client: `components/graduation-banner.tsx` (shown at the top of Home while a choice is open),
  `app/account/graduation.tsx` (the choice screen), and `lib/graduation-ui.ts`. A graduation push opens the
  same screen through `lib/push-routing.ts`.
- Tests: `tests/teen-graduation-real-postgres.test.ts` (real PostgreSQL, 12 cases).

## Enforced rules

- Choices: only a teen, only inside the window, only for a circle they own, only for a Teen Space circle.
- Moves: only once the owner is an adult.
- Idempotent: a move is recorded with its new circle id, and only unmoved choices are picked up.

## Not built yet

- A push reminder before the birthday. The graduation screen shows the choice. The reminder rides on the
  scheduled-streams work and needs its own job.
- Anything about the teen's followers, DMs, or old posts. They stay in Teen Space by design.

## Known edge cases

- Birthday arithmetic uses UTC dates. A February 29 birthday rolls to March 1 in a non-leap year.
- Dates use the database's `current_date`, so the teen and adult bands match what the rest of the app uses.
