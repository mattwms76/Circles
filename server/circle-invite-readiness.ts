import { sql } from "drizzle-orm";
import { apiError } from "./api-error";
import type { Database, SocialTransaction } from "./social-core";
/** Feature-local schema-first gate. Operational readiness/recovery additionally validates full grants/index/FK/policy definitions. */
export async function requireCircleInviteSchema(
  db: Database | SocialTransaction,
): Promise<void> {
  const result = await db.execute<{ ready: boolean }>(sql`
    with expected(table_name, ordinal, column_name, type_name, nonnull, identity_kind, default_expr) as (values
      ('circleInvites',1,'id','integer',true,'d',null),
      ('circleInvites',2,'circleId','integer',true,'',null),
      ('circleInvites',3,'createdBy','integer',true,'',null),
      ('circleInvites',4,'tokenHash','character varying(64)',true,'',null),
      ('circleInvites',5,'createdAt','timestamp with time zone',true,'','now()'),
      ('circleInvites',6,'expiresAt','timestamp with time zone',true,'',null),
      ('circleInvites',7,'maxUses','integer',true,'','10'),
      ('circleInvites',8,'uses','integer',true,'','0'),
      ('circleInvites',9,'revokedAt','timestamp with time zone',false,'',null),
      ('circleInviteAcceptances',1,'inviteId','integer',true,'',null),
      ('circleInviteAcceptances',2,'userId','integer',true,'',null),
      ('circleInviteAcceptances',3,'membershipId','integer',false,'',null),
      ('circleInviteAcceptances',4,'acceptedAt','timestamp with time zone',true,'','now()')
    ), actual as (
      select c.relname::text as table_name, a.attnum as ordinal, a.attname::text as column_name,
        pg_catalog.format_type(a.atttypid,a.atttypmod) as type_name, a.attnotnull as nonnull,
        a.attidentity::text as identity_kind, pg_catalog.pg_get_expr(d.adbin,d.adrelid) as default_expr
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
      left join pg_catalog.pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum
      where n.nspname='circles_app' and c.relname in ('circleInvites','circleInviteAcceptances')
    ) select
      not exists (select 1 from expected e full join actual a using(table_name,ordinal)
        where e.column_name is distinct from a.column_name or e.type_name is distinct from a.type_name
          or e.nonnull is distinct from a.nonnull or e.identity_kind is distinct from a.identity_kind
          or e.default_expr is distinct from a.default_expr)
      and (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
        where n.nspname='circles_app' and c.relname in ('circleInvites','circleInviteAcceptances')
          and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity)=2
      and pg_catalog.to_regclass('circles_app."circleBans"') is not null
      as ready limit 1
  `);
  if (result.rows[0]?.ready !== true)
    apiError("SERVICE_UNAVAILABLE", "Invitations are not available yet");
}
