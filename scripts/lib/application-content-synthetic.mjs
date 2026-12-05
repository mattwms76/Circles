import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import {
  withApplicationRecoverySource,
  SELECTED_LINEAGE,
  exportApplicationContentArchive,
} from "../application-content-recovery.mjs";
import {
  readContentCatalog,
  relationSql,
  quoted,
} from "./application-content-catalog.mjs";

export const SYNTHETIC_POST_A = "Retained private A — mañana 🧵";
export const SYNTHETIC_POST_B = "Retained private B — not actor A";
const env = () => ({
  PATH: "/usr/bin:/bin",
  HOME: os.tmpdir(),
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
});
// Fixed synthetic statements only; never archive SQL or caller SQL. Individual prepared
// statements preserve parameter bindings when a fixture recipe contains several commands.
async function parameterizedSeed(owner, { text, values }) {
  for (const statement of text.split(";").filter((s) => s.trim())) {
    const indexes = [
      ...new Set([...statement.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]))),
    ].sort((a, b) => a - b);
    await owner.query({
      text: statement.replace(
        /\$(\d+)/g,
        (_, i) => `$${indexes.indexOf(Number(i)) + 1}`,
      ),
      values: indexes.map((i) => values[i - 1]),
    });
  }
}
async function seed(source, objects, sourceDirectory) {
  const owner = source.fixture.owner;
  await owner.query(`INSERT INTO circles_app.users(id,"openId",email,name) VALUES (1,'application-recovery-a','a@example.invalid','Synthetic A'),(2,'application-recovery-b','b@example.invalid','Synthetic B');
  INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES (1,'1990-01-01','accepted','self_declared','self_declared'),(2,'1991-01-01','accepted','self_declared','self_declared');
  INSERT INTO circles_app.circles(id,"ownerId",name,description,category,privacy) VALUES(11,1,'Retained private circle','Recovery fixture','Art','private');
  INSERT INTO circles_app.memberships(id,"circleId","userId",role) VALUES(21,11,1,'owner'),(22,11,2,'member');`);
  await parameterizedSeed(owner, {
    text: 'INSERT INTO circles_app.posts(id,"authorId","circleId",text,"createdAt") VALUES(101,1,11,$1,\'2026-01-02 03:04:05.123456+00\'),(102,2,11,$2,\'2026-01-02 03:04:05.654321+00\')',
    values: [SYNTHETIC_POST_A, SYNTHETIC_POST_B],
  });
  await owner.query(`INSERT INTO circles_app.posts(id,"authorId",text) SELECT n,1,'Synthetic pagination '||n FROM generate_series(1000,1260) n;
  INSERT INTO circles_app.comments(id,"postId","authorId",text) VALUES(31,101,2,'Retained Unicode comment ñ');
  INSERT INTO circles_app.reactions(id,"postId","userId",type) VALUES(41,101,2,'love');
  INSERT INTO circles_app.bookmarks(id,"postId","userId") VALUES(51,101,1);
  INSERT INTO circles_app.conversations(id,kind,"directKey") VALUES(61,'direct','1:2');
  INSERT INTO circles_app."conversationParticipants"(id,"conversationId","userId") VALUES(71,61,1),(72,61,2);
  INSERT INTO circles_app.messages(id,"conversationId","authorId",text) VALUES(81,61,1,'Retained direct message');
  UPDATE circles_app."conversationParticipants" SET "lastReadMessageId"=81,"lastReadAt"='2026-01-02 03:04:05.123456+00' WHERE id=72;
  INSERT INTO circles_publish."postPublishReceipts"("actorId","operationId","payloadHash","postId",id) OVERRIDING SYSTEM VALUE VALUES(1,'recovery-post-0001',repeat('a',64),101,9007199254740993),(1,'recovery-post-deleted',repeat('b',64),NULL,9007199254740994);
  INSERT INTO circles_publish."commentWriteReceipts"("actorId","operationId","payloadHash","parentId","contentId") VALUES(2,'recovery-comment-01',repeat('c',64),101,31);
  INSERT INTO circles_publish."messageWriteReceipts"("actorId","operationId","payloadHash","parentId","contentId") VALUES(1,'recovery-message-01',repeat('d',64),61,81);
  INSERT INTO circles_app."circleMemberAudit"(id,"circleId","actorId","subjectId",action,detail) VALUES(91,11,1,2,'role_granted','Retained audit');
  INSERT INTO circles_app."moderationCases"(id,"circleId","postId","sourcePostId","subjectUserId",status,"reportCount",reasons) VALUES(111,11,NULL,99999,2,'removed',2,'["Retained deleted post evidence"]');
  INSERT INTO circles_app."moderationActions"(id,"caseId","reviewerId",decision,note) VALUES(112,111,1,'remove','Retained moderation history');
  INSERT INTO circles_app."safetyReports"(id,"reporterId","targetType","targetId","subjectUserId",reason) VALUES(113,1,'post',99999,2,'Retained evidence');
  INSERT INTO circles_app."circleInvites"(id,"circleId","createdBy","tokenHash","createdAt","expiresAt",uses) VALUES(121,11,1,repeat('e',64),'2026-01-01','2026-01-02',1);
  INSERT INTO circles_app."circleInviteAcceptances"("inviteId","userId","membershipId") VALUES(121,2,22);
  INSERT INTO circles_app."socialSeedMarkers"(key) VALUES('synthetic-recovery-seed');
  INSERT INTO circles_app."_dataMigrations"(key,"sourceTree","completedAt",summary) VALUES('synthetic-recovery-marker','synthetic-only',clock_timestamp(),'{"fixture":true}');
  INSERT INTO circles_identity.provider_links(provider_subject,user_id) VALUES('33333333-3333-4333-8333-333333333333',1);
  INSERT INTO circles_identity.google_subjects(issuer,subject,user_id) VALUES('https://accounts.google.com','synthetic-subject-b',2);
  INSERT INTO circles_auth.security_authorities(account_fingerprint,generation) VALUES(repeat('f',64),9007199254740993);
  INSERT INTO circles_auth.provider_erasure_receipts(receipt_fingerprint,upstream_unavailable) VALUES(repeat('1',64),false);
  INSERT INTO circles_auth.provider_erasure_jobs(id,receipt_fingerprint,provider,issuer,subject,attempts,last_error) VALUES('11111111-1111-4111-8111-111111111111',repeat('1',64),'google','https://accounts.google.com','synthetic-deleted-subject',3,'unavailable');
  INSERT INTO circles_auth.age_verification_requests(request_id,user_id,method,band,status,attempts) VALUES('22222222-2222-4222-8222-222222222222',2,'synthetic_test','adult','pending',2);
  INSERT INTO circles_app."applicationSessions"("sessionFingerprint","userOpenId","appId","expiresAt","authOrder") VALUES(repeat('2',64),'application-recovery-a','circles-release-synthetic',clock_timestamp()+interval '1 day',1);
  INSERT INTO circles_auth.oauth_pending_states(state_fingerprint,flow_kind,cookie_binding_fingerprint,redirect_uri,nonce,frontend_origin,expires_at) VALUES(repeat('4',64),'web',repeat('5',64),'https://example.invalid/callback',repeat('6',64),'https://example.invalid',clock_timestamp()+interval '1 day');
  INSERT INTO circles_auth.google_flows(state_fingerprint,client_kind,purpose,binding_fingerprint,auth_order,expires_at) VALUES(repeat('7',64),'web','sign_in',repeat('8',64),1,clock_timestamp()+interval '1 day');
  INSERT INTO circles_auth.google_handoffs(ticket_fingerprint,device_fingerprint,purpose,user_id,auth_order,expires_at) VALUES(repeat('9',64),repeat('a',64),'sign_in',1,1,clock_timestamp()+interval '1 day');
  INSERT INTO circles_auth.google_deletion_proofs(proof_fingerprint,user_id,issuer,subject,expires_at) VALUES(repeat('3',64),1,'https://accounts.google.com','synthetic-subject',clock_timestamp()+interval '1 day');
  INSERT INTO circles_ops.health_runs(run_id,ran_at,healthy,error_code,checks) OVERRIDING SYSTEM VALUE VALUES(9007199254740993,'2026-01-02 03:04:05.123456+00',false,'drift_detected','{"synthetic_history":true}');
  INSERT INTO circles_retention.holds(target,record_key,reason) VALUES('all','synthetic-retention-key','Retained operational hold');`);
  for (const [index, object] of objects.entries()) {
    const id = index + 1;
    await parameterizedSeed(owner, {
      text: 'INSERT INTO circles_app."socialUploads"(id,"userId","storageKey",url,"mimeType",bytes) VALUES($1,$2,$3,$4,\'image/jpeg\',$5)',
      values: [id, object.actor, object.key, object.url, object.bytes],
    });
    const storedFrame = await fs.readFile(
      path.join(sourceDirectory, object.key),
    );
    try {
      await owner.query({
        text: 'INSERT INTO circles_publish."mediaObjects"(key,bytes) VALUES($1,$2)',
        values: [object.key, storedFrame],
      });
    } finally {
      storedFrame.fill(0);
    }
    await parameterizedSeed(owner, {
      text: 'INSERT INTO circles_media."socialUploadReservations"("reservationId","userId","storageKey",url,"objectBytes",state) VALUES($1,$2,$3,$4,$5,\'recorded\')',
      values: [
        `synthetic-object-${id}`,
        object.actor,
        object.key,
        object.url,
        object.bytes + 36,
      ],
    });
    await parameterizedSeed(owner, {
      text: 'INSERT INTO circles_media."socialUploadBudgets"("userId","reservedObjects","reservedBytes") VALUES($1,1,$2) ON CONFLICT("userId") DO UPDATE SET "reservedObjects"=circles_media."socialUploadBudgets"."reservedObjects"+1,"reservedBytes"=circles_media."socialUploadBudgets"."reservedBytes"+$2',
      values: [object.actor, object.bytes + 36],
    });
  }
  await parameterizedSeed(owner, {
    text: "INSERT INTO circles_app.profiles(id,\"userId\",name,handle,bio,avatar,cover) VALUES(1,1,'Synthetic A','recoverya','Retained bio',$1,$1),(2,2,'Synthetic B','recoveryb','Retained bio B',$2,$2); UPDATE circles_app.circles SET image=$1 WHERE id=11; UPDATE circles_app.posts SET media=$1,\"mediaType\"='photo' WHERE id=101; INSERT INTO circles_app.\"postVideoPosters\"(\"postId\",poster) VALUES(101,$1); UPDATE circles_app.messages SET media=$2 WHERE id=81;",
    values: [objects[0].url, objects[1].url],
  });
  await parameterizedSeed(owner, {
    text: 'INSERT INTO circles_app.streams(id,"hostId",title,thumbnail,status,"endedAt") VALUES(131,1,\'Retained ended live\',$1,\'ended\',clock_timestamp()); INSERT INTO circles_app."liveChat"(id,"streamId","userId","userName",avatar,text) VALUES(132,131,2,\'Synthetic B\',$2,\'Retained live history\');',
    values: [objects[0].url, objects[1].url],
  });
  await parameterizedSeed(owner, {
    text: 'INSERT INTO circles_stories.stories(id,"authorId","operationId","payloadHash",text,media,"mediaType",space,"deletedAt") OVERRIDING SYSTEM VALUE VALUES(141,1,$1,repeat(\'a\',64),\'Retained held deleted Story\',$2,\'photo\',\'adult\',clock_timestamp()); INSERT INTO circles_stories.story_views("storyId","viewerId") VALUES(141,2); INSERT INTO circles_app."contentTakedowns"("targetType","targetId",reason) VALUES(\'story\',141,\'Synthetic active retention\'); INSERT INTO circles_app."mediaDeletionJobs"("storageKey",reason,attempts) VALUES($3,\'synthetic-retained\',4);',
    values: [randomUUID(), objects[2].url, objects[2].key],
  });
  const catalog = await readContentCatalog(owner);
  for (const sequence of catalog.sequences.filter((s) => s.owned_relation)) {
    const maximum = (
      await owner.query(
        `SELECT max(${quoted(sequence.owned_column)})::text AS maximum FROM ${relationSql(`${sequence.owned_schema}.${sequence.owned_relation}`)} LIMIT 1`,
      )
    ).rows[0].maximum;
    if (maximum !== null)
      await owner.query({
        text: "SELECT pg_catalog.setval($1::regclass,$2::bigint,true) LIMIT 1",
        values: [relationSql(`${sequence.schema}.${sequence.name}`), maximum],
      });
  }
  // Preserve called/uncalled sequences, including values larger than JS's exact integer range.
  await owner.query(`SELECT pg_catalog.setval('circles_app.posts_id_seq',1260,true) LIMIT 1;
  SELECT pg_catalog.setval('circles_publish."postPublishReceipts_id_seq"',9007199254740994,true) LIMIT 1;
  SELECT pg_catalog.setval('circles_ops.health_runs_run_id_seq',9007199254740993,true) LIMIT 1;
  SELECT pg_catalog.setval('circles_auth.security_order_seq',9007199254740994,true) LIMIT 1;`);
}

/** Fresh tool-owned source, synthetic material only; archive survives until operation returns. */
export async function withSyntheticApplicationArchive(pgMajor, operation) {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), "circles-application-drill-"),
  );
  let dedicated;
  let legacy;
  try {
    const identityFile = path.join(root, "identity.agekey");
    execFileSync("/usr/bin/age-keygen", ["-o", identityFile], {
      env: env(),
      stdio: "ignore",
      timeout: 15000,
    });
    await fs.chmod(identityFile, 0o600);
    const recipient = execFileSync(
      "/usr/bin/age-keygen",
      ["-y", identityFile],
      { env: env(), timeout: 15000 },
    )
      .toString()
      .trim();
    const recipientFile = path.join(root, "recipient");
    await fs.writeFile(recipientFile, recipient, { mode: 0o600 });
    dedicated = randomBytes(32);
    const legacySession = randomBytes(48).toString("base64url");
    legacy = createHash("sha256")
      .update(legacySession)
      .update("circles-media-v1")
      .digest();
    const keyMaterialFile = path.join(root, "keys.json");
    await fs.writeFile(
      keyMaterialFile,
      JSON.stringify({
        format: "circles-media-key-material-v1",
        dedicated: dedicated.toString("base64"),
        legacy_session: legacySession,
      }),
      { mode: 0o600 },
    );
    const sourceDirectory = path.join(root, "objects");
    await fs.mkdir(sourceDirectory, { mode: 0o700 });
    const objects = [];
    for (const index of [0, 1, 2]) {
      const actor = index === 1 ? 2 : 1;
      const key = `social-encrypted/${actor}/${randomUUID()}.jpg.enc`;
      const plaintext = Buffer.from(`synthetic-media-${index}`);
      const nonce = randomBytes(12);
      const cipher = createCipheriv(
        "aes-256-gcm",
        index === 1 ? legacy : dedicated,
        nonce,
      );
      const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const frame = Buffer.concat([
        Buffer.from("CIRMED01"),
        nonce,
        cipher.getAuthTag(),
        body,
      ]);
      const file = path.join(sourceDirectory, key);
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fs.writeFile(file, frame, { mode: 0o600 });
      objects.push({
        actor,
        key,
        url: `/media/${key}`,
        bytes: plaintext.length,
      });
      plaintext.fill(0);
      body.fill(0);
      frame.fill(0);
    }
    const archiveFile = path.join(root, "application-content.age");
    const exported = await withApplicationRecoverySource(
      { pgMajor, profile: SELECTED_LINEAGE },
      async (source) => {
        await seed(source, objects, sourceDirectory);
        return exportApplicationContentArchive({
          source,
          sourceDirectory,
          keyMaterialFile,
          recipientFile,
          outputFile: archiveFile,
        });
      },
    );
    return await operation({
      archiveFile,
      identityFile,
      recipientFile,
      exported,
      root,
    });
  } finally {
    dedicated?.fill(0);
    legacy?.fill(0);
    await fs.rm(root, { recursive: true, force: true });
  }
}
