#!/usr/bin/env python3
"""Finite credential-free actual49 operational checks, not provider/native/restore proof.
Reuses the already reviewed source fixture lifecycle without modifying worker code.
No DSN/password/binary override, TCP listener, old SQL edits, or scheduler execution.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys

APP = Path(__file__).resolve().parents[2]
ADMIN = APP.parent/'Circles-Admin'
BASE = APP.parent/'circles-cross-app'
sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location('reviewed_source_lifecycle', ADMIN/'scripts/rehearse-source-b22afaf8.py')
M = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(M)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def quoted(value):
    return '"'+value.replace('"','""')+'"'


def overlay_sql(overlay):
    commands=[]
    for revoke in overlay.get('columnRevocations', []):
        commands.append('REVOKE '+revoke['entry'][2]+' ('+quoted(revoke['column'])+') ON circles_app.'+quoted(revoke['table'])+' FROM '+quoted(revoke['entry'][1])+';')
    marker=overlay.get('markerFunction')
    if marker:
        # Exact reviewed0012 source body, fixture only; never dynamic runtime SQL.
        commands.append('CREATE FUNCTION circles_admin.source_user_id_for_open_id(p_open_id text) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $identity_fixture$'+marker['source']+'$identity_fixture$;')
        commands.append('ALTER FUNCTION circles_admin.source_user_id_for_open_id(text) OWNER TO postgres; REVOKE ALL ON FUNCTION circles_admin.source_user_id_for_open_id(text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION circles_admin.source_user_id_for_open_id(text) TO circles_admin_runtime;')
    for grant in overlay['grants']:
        privilege=grant['entry'][2]
        if grant['columns'] is not None:
            privilege+=' ('+','.join(quoted(c) for c in grant['columns'])+')'
        commands.append('GRANT '+privilege+' ON circles_app.'+quoted(grant['table'])+' TO '+quoted(grant['entry'][1])+';')
    for grant in overlay['sequences']:
        commands.append('GRANT '+grant['entry'][2]+' ON SEQUENCE circles_app.'+quoted(grant['sequence'])+' TO '+quoted(grant['entry'][1])+';')
    for p in overlay['policies']:
        command='CREATE POLICY '+quoted(p['policyname'])+' ON circles_app.'+quoted(p['tablename'])+' AS '+p['permissive']+' FOR '+p['cmd']+' TO circles_admin_native_executor'
        if p['qual'] is not None:
            command+=' USING ('+p['qual']+')'
        if p['with_check'] is not None:
            command+=' WITH CHECK ('+p['with_check']+')'
        commands.append(command+';')
    commands.extend(t['definition']+';' for t in overlay['triggers'])
    return '\n'.join(commands)


def run(output):
    output=M.validate_path(str(output),'Evidence output')
    if output.exists() or APP in output.parents or ADMIN in output.parents:
        raise ValueError('New outside-repository evidence directory required')
    if os.geteuid()==0:
        raise ValueError('Unprivileged OS user required')
    provenance=json.loads((APP/'operations/recovery/source-actual49-baseline-provenance.json').read_text())
    fixture=ADMIN/'fixtures/circles-source-b22afaf8-schema.sql'
    if digest(fixture.read_bytes()) != provenance['fixtureSha256']:
        raise ValueError('Frozen actual59 whole-source fixture mismatch')
    for p in provenance['executionOrder']+provenance['unsupportedBoundaries']:
        if digest((APP/p['path']).read_bytes())!=p['sha256']:
            raise ValueError('Immutable SQL mismatch: '+p['path'])
    for program in ('postgres','initdb','pg_ctl','psql'):
        import subprocess
        version=subprocess.run([str(M.BIN/program),'--version'],env=M.clean_environment(),capture_output=True,check=True,timeout=10).stdout.decode().strip()
        if version!=f'{program} (PostgreSQL) 17.11':
            raise ValueError('Only reviewed PostgreSQL17.11 binaries accepted')
    output.mkdir(mode=0o700,parents=True)
    runner=M.Rehearsal(output)
    runner.log=(output/'rehearsal.log').open('w')
    checks=[]
    result={'kind':'actual-PG17.11-source-operational-successor','success':False,'tests':checks,'wholeSourceSqlFiles':59,'excludedHistories':provenance['unsupportedBoundaries'],'fullExternalPlatformEquivalent':False,'nativeAdminFunctionsTested':False,'dumpRestoreExecuted':False,'providerAcceptance':False}
    inventory=json.loads((APP/'operations/recovery/source-actual49-recovery-inventory.json').read_text())
    migration=APP/'operations/migrations/0061_circles_source_actual49_operations.sql'
    text=migration.read_text()
    predicate=text.split('AS $actual49$BEGIN\n RETURN (',1)[1].split(');\nEXCEPTION WHEN ',1)[0]
    HEALTH='SELECT circles_ops.source_actual49_catalog_exact() LIMIT 1;'
    # Every preexisting ops function identity/body/ACL, all ops relations/sequence ACLs,
    # schema ACLs, memberships, inert jobs and history rows are retained exactly.
    PRESERVE="""SELECT jsonb_build_object(
      'functions',(SELECT jsonb_agg(jsonb_build_array(p.oid,pg_get_userbyid(p.proowner),p.proacl::text,pg_get_functiondef(p.oid)) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='circles_ops' AND p.proname<>'source_actual49_catalog_exact'),
      'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relowner,c.relacl::text) ORDER BY c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_ops'),
      'schemas',(SELECT jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl::text) ORDER BY n.oid) FROM pg_namespace n WHERE n.nspname LIKE 'circles_%'),
      'memberships',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.roleid,m.member) FROM pg_auth_members m),
      'jobs',(SELECT jsonb_agg(to_jsonb(j) ORDER BY j.jobid) FROM cron.job j),
      'history',(SELECT jsonb_agg(to_jsonb(h) ORDER BY h.run_id) FROM circles_ops.health_runs h)
    ) LIMIT 1;"""
    counter=0
    def sql(label,query,expected=None,user='postgres'):
        nonlocal counter
        counter+=1
        file=output/f'{counter:03}-{label}.sql'
        file.write_text("SET statement_timeout='15s'; SET lock_timeout='2s';\n"+query+'\n')
        args=[str(M.BIN/'psql'),'-X','-w','-q','-t','-A','-h',str(runner.clusters['operations']['path']),'-p','55561','-U',user,'-d','postgres','-v','ON_ERROR_STOP=1','-f',str(file)]
        return runner.run(label,args,capture=True,expected=expected)
    def check(name,query,want='t',user='postgres'):
        actual=sql(name,query,user=user)
        if actual!=want:
            raise RuntimeError(name+': unexpected actual SQL result; inspect bounded log')
        checks.append({'name':name,'passed':True})
    try:
        runner.start('operations')
        runner.sql('operations','frozen-whole-source-fixture',file=fixture)
        sequence_metadata=sql('source-sequence-definitions',"""SELECT jsonb_build_object(
          'appSchema',(SELECT jsonb_build_array(pg_get_userbyid(n.nspowner),n.nspacl::text) FROM pg_namespace n WHERE n.nspname='circles_app'),
          'sequences',(SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',c.relname,'type',format_type(s.seqtypid,NULL),'start',s.seqstart,'increment',s.seqincrement,'min',s.seqmin,'max',s.seqmax,'cache',s.seqcache,'cycle',s.seqcycle,'dependencies',(SELECT jsonb_agg(jsonb_build_object('schema',rn.nspname,'table',r.relname,'column',a.attname,'kind',d.deptype) ORDER BY rn.nspname,r.relname,a.attname,d.deptype) FROM pg_depend d JOIN pg_class r ON r.oid=d.refobjid JOIN pg_namespace rn ON rn.oid=r.relnamespace JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum=d.refobjsubid WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.refclassid='pg_class'::regclass AND d.deptype IN ('a','i'))) ORDER BY n.nspname,c.relname) FROM pg_sequence s JOIN pg_class c ON c.oid=s.seqrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%' AND n.nspname<>'circles_admin')
        ) LIMIT 1;""")
        (output/'source-sequence-definitions.json').write_text(json.dumps(json.loads(sequence_metadata),indent=2)+'\n')
        # Synthetic preserved operational history; never call the old daily writer.
        sql('preserved-history-fixture',"INSERT INTO circles_ops.health_runs(healthy,checks,error_code) VALUES(false,'{\"synthetic_preservation_only\":true}'::jsonb,'drift_detected');")
        before=sql('operational-identities-before',PRESERVE)
        runner.sql('operations','successor0061-install',file=migration)
        check('exact-base-owner-health',HEALTH)
        check('exact-base-runtime-direct-catalog','SET ROLE circles_app_runtime;'+predicate+';')
        check('all49-force-rls',"SELECT count(*)=49 AND bool_and(c.relrowsecurity AND c.relforcerowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind IN ('r','p') LIMIT 1;")
        for role in ('anon','authenticated','service_role','circles_app_runtime','circles_admin_runtime','circles_admin_native_executor'):
            sql('owner-helper-denied-'+role,'SET ROLE '+role+';'+HEALTH,expected='permission denied')
            checks.append({'name':'owner-helper-denied-'+role,'passed':True})
        drifts=[
          ('extra-table','CREATE TABLE circles_app.synthetic_unapproved(id integer);'),
          ('missing-current-table','DROP TABLE circles_app."postVideoPosters";'),
          ('hold-default','ALTER TABLE circles_app."contentTakedowns" ALTER COLUMN "purgeAfter" SET DEFAULT now();'),
          ('force-rls','ALTER TABLE circles_app."userAgeRecords" NO FORCE ROW LEVEL SECURITY;'),
          ('runtime-policy','ALTER POLICY runtime_safety_reports_policy ON circles_app."safetyReports" USING(false);'),
          ('extra-policy','CREATE POLICY synthetic_unapproved ON circles_app.posts TO circles_app_runtime USING(true);'),
          ('extra-private-read','GRANT SELECT ON circles_app."userAgeRecords" TO circles_admin_runtime;'),
          ('runtime-sequence-revoke','REVOKE USAGE ON SEQUENCE circles_app.posts_id_seq FROM circles_app_runtime;'),
          ('source-sequence-definition','ALTER SEQUENCE circles_app.posts_id_seq INCREMENT BY 2;'),
          ('source-schema-api-grant','GRANT USAGE ON SCHEMA circles_app TO anon;'),
          ('runtime-membership','GRANT circles_app_runtime TO anon;'),
          ('runtime-outgoing-membership','GRANT circles_admin_native_executor TO circles_app_runtime;'),
          ('runtime-bypass','ALTER ROLE circles_app_runtime BYPASSRLS;'),
          ('source-trigger','ALTER TABLE circles_app.circles DISABLE TRIGGER circles_space_immutable;'),
          ('source-function','ALTER FUNCTION circles_app.keep_inbox_created_xid() SET search_path=public;'),
          ('ops-schema-boundary','GRANT USAGE ON SCHEMA circles_ops TO circles_app_runtime;'),
          ('partial-overlay-grant','GRANT SELECT("dateOfBirth") ON circles_app."userAgeRecords" TO circles_admin_native_executor;'),
        ]
        for name,change in drifts:
            check('refuses-'+name,'BEGIN;'+change+HEALTH+'ROLLBACK;','f')
            check('rollback-'+name,HEALTH)
        check('refuses-invalid-index','BEGIN; UPDATE pg_catalog.pg_index SET indisvalid=false WHERE indexrelid=\'circles_app.posts_pkey\'::regclass;'+HEALTH+'ROLLBACK;','f',user='fixture_superuser')
        check('rollback-invalid-index',HEALTH)
        for mask in range(1 << len(inventory['optionalAdminSourceOverlays'])):
            changes='\n'.join(overlay_sql(o) for bit,o in enumerate(inventory['optionalAdminSourceOverlays']) if mask & (1<<bit))
            check('complete-app-overlay-mask-'+str(mask),'BEGIN;'+changes+HEALTH+'ROLLBACK;')
        g09=inventory['optionalAdminSourceOverlays'][1]
        partial=overlay_sql(g09).split('CREATE POLICY',1)[0]
        check('refuses-grants-without-policies','BEGIN;'+partial+HEALTH+'ROLLBACK;','f')
        all_overlays='\n'.join(overlay_sql(o) for o in inventory['optionalAdminSourceOverlays'])
        check('refuses-reviewed-policy-body-drift','BEGIN;'+all_overlays+'ALTER POLICY circles_admin_g11_hold_delete ON circles_app."contentTakedowns" USING(false);'+HEALTH+'ROLLBACK;','f')
        check('refuses-reviewed-grant-expansion','BEGIN;'+all_overlays+'GRANT SELECT(reason) ON circles_app."contentTakedowns" TO circles_admin_native_executor;'+HEALTH+'ROLLBACK;','f')
        identity=next(o for o in inventory['optionalAdminSourceOverlays'] if o['id']=='ADMIN0012')
        identity_sql=overlay_sql(identity)
        identity_drifts=[
          ('identity-revoke-without-marker','REVOKE SELECT("openId") ON circles_app.users FROM circles_admin_runtime;'),
          ('identity-marker-without-revoke',identity_sql+'GRANT SELECT("openId") ON circles_app.users TO circles_admin_runtime;'),
          ('identity-marker-body',identity_sql+'CREATE OR REPLACE FUNCTION circles_admin.source_user_id_for_open_id(p_open_id text) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT 1 $$;'),
          ('identity-marker-owner',identity_sql+'ALTER FUNCTION circles_admin.source_user_id_for_open_id(text) OWNER TO circles_admin_native_executor;'),
          ('identity-marker-config',identity_sql+'ALTER FUNCTION circles_admin.source_user_id_for_open_id(text) SET search_path=public;'),
          ('identity-marker-public-execute',identity_sql+'GRANT EXECUTE ON FUNCTION circles_admin.source_user_id_for_open_id(text) TO PUBLIC;'),
          ('identity-marker-runtime-grant-option',identity_sql+'GRANT EXECUTE ON FUNCTION circles_admin.source_user_id_for_open_id(text) TO circles_admin_runtime WITH GRANT OPTION;'),
          ('identity-marker-overload',identity_sql+'CREATE FUNCTION circles_admin.source_user_id_for_open_id(integer) RETURNS integer LANGUAGE sql AS $$ SELECT 1 $$;'),
        ]
        for name,change in identity_drifts:
            user='fixture_superuser' if name=='identity-marker-owner' else 'postgres'
            check('refuses-'+name,'BEGIN;'+change+HEALTH+'ROLLBACK;','f',user=user)
            check('rollback-'+name,HEALTH)
        runner.sql('operations','duplicate0061-refused',file=migration,expected='already exists')
        checks.append({'name':'duplicate0061-refused-no-replacement','passed':True})
        after=sql('operational-identities-after',PRESERVE)
        if before!=after:
            raise RuntimeError('Historical OIDs/body/ACL/schema/grants/jobs/history changed')
        checks.append({'name':'old-ops-identities-grants-schedules-and-history-unchanged','passed':True})
        # Prove additive preflight refuses partial/current drift with no committed helper.
        sql('drop-owned-successor-only','DROP FUNCTION circles_ops.source_actual49_catalog_exact(); ALTER TABLE circles_app.posts ADD COLUMN synthetic_unapproved text;')
        runner.sql('operations','0061-partial-preflight-refusal',file=migration,expected='actual49 source operational catalog refused')
        check('refused-install-rolled-back-owned-helper',"SELECT to_regprocedure('circles_ops.source_actual49_catalog_exact()') IS NULL LIMIT 1;")
        sql('restore-synthetic-drift-only','ALTER TABLE circles_app.posts DROP COLUMN synthetic_unapproved;')
        runner.sql('operations','0061-install-again-after-owned-drop',file=migration)
        check('final-exact',HEALTH)
        result['success']=True
    except Exception as error:
        result['error']=str(error)
    finally:
        cleanup,errors=runner.cleanup()
        result.update(cleanup=cleanup,cleanupErrors=errors,steps=runner.steps)
        if errors:
            result['success']=False
        (output/'results.json').write_text(json.dumps(result,indent=2)+'\n')
        runner.log.close()
    print(('PASS' if result['success'] else 'FAIL')+' '+str(len(checks))+' actual PG17 checks; see '+str(output/'results.json'),flush=True)
    return 0 if result['success'] else 1


if __name__=='__main__':
    if len(sys.argv)!=2:
        raise SystemExit('Usage: python3 operations/tests/source-actual49-operations.pg17.py NEW_ABSOLUTE_OUTSIDE_EVIDENCE_DIRECTORY')
    raise SystemExit(run(Path(sys.argv[1])))
