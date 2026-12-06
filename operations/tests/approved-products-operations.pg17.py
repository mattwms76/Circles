#!/usr/bin/env python3
"""Finite actual PG17.11 full approved installer/catalog proof; never accepts a DSN.
Evidence and capture source are owned under circles-approved-products/OPERATIONS.
The existing immutable full source and actual named installers execute unchanged.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys

sys.dont_write_bytecode = True
APP = Path(__file__).resolve().parents[2]
ADMIN = APP.parent / 'Circles-Admin'
OUTPUT_ROOT = Path('/home/ubuntu/circles-approved-products/OPERATIONS')
BIN = Path('/home/ubuntu/pg17/bin')

def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    loaded = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(loaded)
    return loaded

M = module('operations_source_lifecycle', ADMIN / 'scripts/rehearse-source-b22afaf8.py')
P = module('operations_parent_installers', ADMIN / 'scripts/rehearse-approved-products-native.py')

class OwnedRehearsal(M.Rehearsal):
    def cleanup(self):
        # Verify OS marker, PID, executable and exact data/socket/port before any stop.
        errors = []
        for name, record in self.clusters.items():
            path = record['path']; pidfile = path/'data/postmaster.pid'
            try:
                if path.is_symlink() or path.resolve() != path or (path/'.schema-owned').read_text() != str(os.getpid())+'\n':
                    raise RuntimeError('Owned path/marker unconfirmed')
                if pidfile.exists():
                    lines = pidfile.read_text().splitlines(); pid = int(lines[0])
                    if lines[1] != str(path/'data') or lines[3] != '55561' or lines[4] != str(path):
                        raise RuntimeError('Owned postmaster identity unconfirmed')
                    command = Path('/proc')/str(pid)/'cmdline'
                    args = command.read_bytes().split(b'\0')
                    if Path('/proc',str(pid),'exe').resolve() != BIN/'postgres' or b'-D' not in args or args[args.index(b'-D')+1] != str(path/'data').encode():
                        raise RuntimeError('Owned executable/data identity unconfirmed')
            except Exception as error:
                errors.append(name+': '+str(error))
        if errors:
            return {n:{'removed':False,'retainedForOwnershipReview':True} for n in self.clusters}, errors
        return super().cleanup()

CAPTURE_PATH = APP/'operations/recovery/approved-products-catalog-capture.sql'
MIGRATION = APP/'operations/migrations/0063_circles_approved_products_operations.sql'
PRESERVE = """SELECT jsonb_build_object(
 'functions',(SELECT jsonb_agg(jsonb_build_array(p.oid,pg_get_userbyid(p.proowner),p.proacl::text,pg_get_functiondef(p.oid)) ORDER BY p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname LIKE 'circles_%' AND p.proname<>'approved_products_catalog_exact'),
 'relations',(SELECT jsonb_agg(jsonb_build_array(c.oid,c.relname,c.relowner,c.relacl::text) ORDER BY c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%'),
 'schemas',(SELECT jsonb_agg(jsonb_build_array(n.oid,n.nspname,n.nspowner,n.nspacl::text) ORDER BY n.oid) FROM pg_namespace n WHERE n.nspname LIKE 'circles_%'),
 'columns',(SELECT jsonb_agg(jsonb_build_array(a.attrelid,a.attnum,a.attacl::text) ORDER BY a.attrelid,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname LIKE 'circles_%' AND a.attnum>0),
 'memberships',(SELECT jsonb_agg(to_jsonb(m) ORDER BY m.roleid,m.member,m.grantor) FROM pg_auth_members m),
 'jobs',(SELECT jsonb_agg(to_jsonb(j) ORDER BY j.jobid) FROM cron.job j),
 'history',(SELECT jsonb_agg(to_jsonb(h) ORDER BY h.run_id) FROM circles_ops.health_runs h)
) LIMIT 1;"""

def execute(output, mode, inject, cohort='all'):
    output = M.validate_path(str(output), 'Evidence output')
    if output.exists() or OUTPUT_ROOT not in output.parents or os.geteuid()==0:
        raise ValueError('New exclusively owned outside-repository evidence directory required')
    for program in ('postgres','initdb','pg_ctl','psql'):
        version = subprocess.run([str(BIN/program),'--version'],env=M.clean_environment(),capture_output=True,check=True,timeout=10).stdout.decode().strip()
        if version != f'{program} (PostgreSQL) 17.11':
            raise ValueError('Only supplied PostgreSQL17.11 accepted')
    fixture = ADMIN/'fixtures/circles-source-b22afaf8-schema.sql'
    if hashlib.sha256(fixture.read_bytes()).hexdigest()!='50c3a8c6c201a958b53d0592473b18b758e0e3875f689d9a66f80db5c9a27395':
        raise ValueError('Immutable complete source fixture mismatch')
    capture = CAPTURE_PATH.read_text().strip().rstrip(';')
    output.mkdir(mode=0o700,parents=True)
    runner = OwnedRehearsal(output); runner.log=(output/'rehearsal.log').open('w')
    result={'success':False,'mode':mode,'checks':[],'steps':runner.steps,'installerHashes':{},'fullExternalPlatformEquivalent':False,'dumpRestoreExecuted':False,'providerAcceptance':False,'nativeAcceptance':False}
    checks=result['checks']; counter=0
    def sql(name,label,query=None,file=None,expected=None,user='postgres'):
        nonlocal counter
        if query is not None:
            counter+=1; file=output/f'{counter:03}-{name}-{label}.sql'
            file.write_text("SET search_path=pg_catalog; SET statement_timeout='15s'; SET lock_timeout='2s';\n"+query+'\n')
            args=[str(BIN/'psql'),'-X','-w','-q','-t','-A','-h',str(runner.clusters[name]['path']),'-p','55561','-U',user,'-d','postgres','-v','ON_ERROR_STOP=1','-f',str(file)]
            return runner.run(name+'-'+label,args,capture=True,expected=expected)
        if file == MIGRATION:
            file=output/(name+'-'+label+'-owner-approved.sql')
            file.write_text(M.APPROVAL+MIGRATION.read_text())
        return runner.sql(name,name+'-'+label,file=file,expected=expected,user=user)
    def check(name,label,query,want='t',user='postgres'):
        actual=sql(name,label,query,user=user)
        if actual!=want: raise RuntimeError(label+': actual SQL result mismatch')
        checks.append({'cohort':name,'name':label,'passed':True})
    try:
        for name,old_hold in [('without-old-hold',False),('with-old-hold',True)]:
            if cohort != 'all' and name != cohort: continue
            runner.start(name)
            if inject=='after-start': raise RuntimeError('Injected owned after-start failure')
            sql(name,'complete-unchanged-source',file=fixture)
            sql(name,'synthetic-preserved-history',"INSERT INTO circles_ops.health_runs(healthy,checks,error_code) VALUES(false,'{\"synthetic_preservation_only\":true}'::jsonb,'drift_detected');")
            check(name,'actual49-and-320-source-columns',"SELECT count(*)=320 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped LIMIT 1;")
            for index,relative in enumerate(P.INSTALLERS):
                if not old_hold and '001_native_removal_hold.sql' in relative: continue
                path=(ADMIN/relative).resolve(); data=path.read_bytes()
                key=str(path.relative_to(APP.parent)); result['installerHashes'][key]=hashlib.sha256(data).hexdigest()
                local=output/f'{name}-{index:02}-{path.name}'; local.write_bytes(M.APPROVAL.encode()+data)
                sql(name,'install-'+path.name,file=local)
                if mode=='verify' and path.name=='0061_circles_source_actual49_operations.sql':
                    check(name,'old0061-real-health-before0062','SELECT circles_ops.source_actual49_catalog_exact() LIMIT 1;')
                if mode=='verify' and path.name=='0062_circles_approved_product_fields.sql':
                    check(name,'old0061-real-unavailable-after0062','SELECT circles_ops.source_actual49_catalog_exact() LIMIT 1;','f')
                    contract=(APP/'server/_core/approved-products-operations-contract.ts').read_text()
                    match=re.search(r'export const APPROVED_PRODUCTS_CATALOG_SQL: string\s*=\s*("(?:\\.|[^"\\])*")\s*;',contract)
                    if not match: raise RuntimeError('Exact shipped prerequisite SQL constant missing')
                    check(name,'partial-approved-stack-unavailable',json.loads(match.group(1))+';','f')
            if inject=='after-install': raise RuntimeError('Injected owned after-install failure')
            actual=json.loads(sql(name,'capture-exact-full-authority',capture+';'))
            (output/f'{name}-catalog.json').write_text(json.dumps(actual,indent=2,ensure_ascii=False)+'\n')
            hashes=json.loads(sql(name,'capture-exact-section-pins',"WITH captured AS ("+capture+") SELECT jsonb_object_agg(entries.key,encode(sha256(convert_to(entries.value::text,'UTF8')),'hex')) FROM captured CROSS JOIN LATERAL jsonb_each(captured.value) entries LIMIT 1;"))
            (output/f'{name}-pins.json').write_text(json.dumps(hashes,indent=2)+'\n')
            definitions=json.loads(sql(name,'capture-complete-function-definitions',M.EXTENDED_SQL))
            (output/f'{name}-definitions.json').write_text(json.dumps(definitions,indent=2,ensure_ascii=False)+'\n')
            tables=json.loads(sql(name,'capture-complete-private-source-tables',M.capture_sql(M.SCHEMAS)))
            (output/f'{name}-tables.json').write_text(json.dumps(tables,indent=2,ensure_ascii=False)+'\n')
            check(name,'actual49-and-322-product-columns',"SELECT count(*)=322 FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped LIMIT 1;")
            check(name,'force49-preserved',"SELECT count(*)=49 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND c.relkind='r' LIMIT 1;")
            if mode=='verify':
                verify_cohort(name,old_hold,sql,check,output,capture,runner)
            for key,expected in result['installerHashes'].items():
                if hashlib.sha256((APP.parent/key).read_bytes()).hexdigest()!=expected: raise RuntimeError('Source installer changed during owned drill')
        result['success']=True
    except Exception as error:
        result['error']=str(error)
        try:
            if name in runner.clusters and runner.clusters[name]['started']:
                failure_catalog=json.loads(sql(name,'actual-failure-state-functions',M.EXTENDED_SQL))
                (output/'failure-state-definitions.json').write_text(json.dumps(failure_catalog,indent=2,ensure_ascii=False)+'\n')
        except Exception as capture_error:
            result['failureCaptureError']=str(capture_error)
    finally:
        cleanup,errors=runner.cleanup(); result.update(cleanup=cleanup,cleanupErrors=errors)
        if errors: result['success']=False
        (output/'results.json').write_text(json.dumps(result,indent=2)+'\n');runner.log.close()
    print(('PASS' if result['success'] else 'FAIL')+' '+str(len(checks))+' actual PostgreSQL17 checks; '+str(output/'results.json'),flush=True)
    return 0 if result['success'] else 1

def verify_cohort(name,old_hold,sql,check,output,capture,runner):
    contract=(APP/'server/_core/approved-products-operations-contract.ts').read_text()
    def constant(name):
        match=re.search(r'export const '+name+r': string\s*=\s*("(?:\\.|[^"\\])*")\s*;',contract)
        if not match: raise RuntimeError('Exact shipped SQL constant missing')
        return json.loads(match.group(1))+';'
    predicate=constant('APPROVED_PRODUCTS_CATALOG_SQL')
    readiness=constant('APPROVED_PRODUCTS_READINESS_SQL')
    health='SELECT circles_ops.approved_products_catalog_exact() LIMIT 1;'
    check(name,'full-prerequisites-exact-before0063',predicate)
    check(name,'missing0063-runtime-unavailable','SET ROLE circles_app_runtime;'+readiness,'f')
    before=sql(name,'all-old-identities-before0063',PRESERVE)
    sql(name,'install-new0063',file=MIGRATION)
    check(name,'new0063-real-owner-health',health)
    check(name,'identical-runtime-catalog-predicate','SET ROLE circles_app_runtime;'+predicate)
    check(name,'exact-runtime-readiness-marker-seal','SET ROLE circles_app_runtime;'+readiness)
    after=sql(name,'all-old-identities-after0063',PRESERVE)
    if before!=after: raise RuntimeError('0063 changed old OIDs/body/ACL/schemas/grants/cron/history')
    check(name,'old0061-still-fail-closed', 'SELECT circles_ops.source_actual49_catalog_exact() LIMIT 1;','f')
    for role in ['anon','authenticated','service_role','circles_app_runtime','circles_admin_runtime','circles_admin_native_executor','circles_admin_report_threshold_reader','circles_admin_feature_reader']:
        sql(name,'owner-helper-denied-'+role,'SET ROLE '+role+';'+health,expected='permission denied')
        # Actual psql nonzero is recorded; no synthetic ready evidence.
    drifts=[
      ('missing-badge','ALTER TABLE circles_app.users DROP COLUMN "operatorVerified";'),
      ('missing-pause','ALTER TABLE circles_app.circles DROP COLUMN paused;'),
      ('badge-default','ALTER TABLE circles_app.users ALTER COLUMN "operatorVerified" SET DEFAULT true;'),
      ('pause-nullable','ALTER TABLE circles_app.circles ALTER COLUMN paused DROP NOT NULL;'),
      ('extra-column','ALTER TABLE circles_app.posts ADD COLUMN unreviewed text;'),
      ('extra-table','CREATE TABLE circles_app.unreviewed(id integer);'),
      ('extra-private-schema','CREATE SCHEMA circles_unreviewed;'),
      ('force','ALTER TABLE circles_app.users NO FORCE ROW LEVEL SECURITY;'),
      ('badge-policy','ALTER POLICY circles_admin_native_users_badge_only ON circles_app.users WITH CHECK(false);'),
      ('runtime-badge-update','GRANT UPDATE("operatorVerified") ON circles_app.users TO circles_app_runtime;'),
      ('runtime-pause-insert','GRANT INSERT(paused) ON circles_app.circles TO circles_app_runtime;'),
      ('admin-product-write','GRANT UPDATE(paused) ON circles_app.circles TO circles_admin_runtime;'),
      ('executor-old-users-write','GRANT UPDATE("updatedAt") ON circles_app.users TO circles_admin_native_executor;'),
      ('threshold-reader-public','GRANT EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() TO PUBLIC;'),
      ('threshold-owner-execute','REVOKE EXECUTE ON FUNCTION circles_admin.read_mobile_report_review_threshold_v1() FROM circles_admin_report_threshold_reader;'),
      ('threshold-owner-column','GRANT SELECT ON circles_admin.settings TO circles_admin_report_threshold_reader;'),
      ('threshold-policy','ALTER POLICY circles_admin_report_threshold_reader_select ON circles_admin.settings USING(false);'),
      ('handoff-default','ALTER TABLE circles_admin.review_handoffs ALTER COLUMN claim_origin SET DEFAULT \'self\';'),
      ('handoff-check','ALTER TABLE circles_admin.review_handoffs DROP CONSTRAINT review_handoffs_claim_origin_check;'),
      ('handoff-update','GRANT UPDATE ON circles_admin.review_handoffs TO circles_admin_runtime;'),
      ('handoff-helper-path','ALTER FUNCTION circles_admin.review_handoff_has_valid_provider_session(uuid) SET search_path=public;'),
      ('new-role-set','GRANT circles_admin_report_threshold_reader TO anon WITH SET TRUE;'),
      ('runtime-bypass','ALTER ROLE circles_app_runtime BYPASSRLS;'),
      ('runtime-inherit','ALTER ROLE circles_app_runtime INHERIT;'),
      ('runtime-outgoing-edge','GRANT circles_admin_native_executor TO circles_app_runtime WITH SET TRUE;'),
      ('runtime-sequence','REVOKE USAGE ON SEQUENCE circles_app.posts_id_seq FROM circles_app_runtime;'),
      ('sequence-increment','ALTER SEQUENCE circles_app.posts_id_seq INCREMENT BY 2;'),
      ('source-function','ALTER FUNCTION circles_app.keep_inbox_created_xid() SET search_path=public;'),
      ('native-replay-config','ALTER FUNCTION circles_admin.native_assert_product_replay(uuid,text,text,text,text,integer,integer) SET search_path=public;'),
      ('native-threshold-strict','ALTER FUNCTION circles_admin.native_assert_report_threshold_authority(uuid,text,text,text) STRICT;'),
      ('native-pause-parallel','ALTER FUNCTION circles_admin.native_circle_set_paused(uuid,text,text,text,uuid,text,text,integer,boolean) PARALLEL SAFE;'),
      ('native-badge-grant-option','GRANT EXECUTE ON FUNCTION circles_admin.native_user_set_verification(uuid,text,text,text,uuid,text,text,integer,boolean) TO circles_admin_runtime WITH GRANT OPTION;'),
      ('source-trigger','ALTER TABLE circles_app.circles DISABLE TRIGGER circles_space_immutable;'),
      ('ops-usage','GRANT USAGE ON SCHEMA circles_ops TO circles_app_runtime;'),
    ]
    for label,change in drifts:
        check(name,'refuses-'+label,'BEGIN;'+change+health+'ROLLBACK;','f',user='fixture_superuser')
        check(name,'runtime-refuses-'+label,'BEGIN;'+change+'SET LOCAL ROLE circles_app_runtime;'+readiness+'ROLLBACK;','f',user='fixture_superuser')
    seal_drifts=[('helper-public-execute','GRANT EXECUTE ON FUNCTION circles_ops.approved_products_catalog_exact() TO PUBLIC;'),('helper-config','ALTER FUNCTION circles_ops.approved_products_catalog_exact() SET search_path=public;'),('helper-strict','ALTER FUNCTION circles_ops.approved_products_catalog_exact() STRICT;'),('helper-overload','CREATE FUNCTION circles_ops.approved_products_catalog_exact(integer) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;')]
    for label,change in seal_drifts:
        check(name,'runtime-refuses-'+label,'BEGIN;'+change+'SET LOCAL ROLE circles_app_runtime;'+readiness+'ROLLBACK;','f',user='fixture_superuser')
    sql(name,'duplicate0063-refused',file=MIGRATION,expected='already exists')
    check(name,'duplicate0063-preserves-health',health)
    sql(name,'drop-owned0063-and-introduce-partial','DROP FUNCTION circles_ops.approved_products_catalog_exact(); ALTER TABLE circles_app.circles ALTER COLUMN paused SET DEFAULT true;')
    sql(name,'drifted0063-install-refused',file=MIGRATION,expected='approved products operational catalog refused')
    check(name,'refused0063-install-rolled-back',"SELECT to_regprocedure('circles_ops.approved_products_catalog_exact()') IS NULL LIMIT 1;")
    sql(name,'restore-only-synthetic-default','ALTER TABLE circles_app.circles ALTER COLUMN paused SET DEFAULT false;')
    sql(name,'install0063-after-drift-rollback',file=MIGRATION)
    check(name,'final-exact-owner',health)
    check(name,'final-exact-runtime','SET ROLE circles_app_runtime;'+readiness)
    socket=output/'owned-readiness-socket.txt'
    socket.write_text(str(sql(name,'actual-owned-socket',"SELECT current_setting('unix_socket_directories') LIMIT 1;",user='fixture_superuser')))
    owned_root=socket.read_text().strip()
    node=Path('/home/ubuntu/.nvm/versions/node/v22.23.4/bin/node')
    script=APP/'tests/approved-products-readiness.pg17.ts'
    # Rehearsal.run cleans all credentials; test script independently verifies marker/PID/executable.
    # The script acquires a real RuntimeRolePool and executes current source service SQL, not synthetic rows.
    runner.run(name+'-actual-runtime-readiness-service',[str(node),'--import',str(APP/'node_modules/tsx/dist/loader.mjs'),str(script),owned_root],timeout=45)
    function=json.loads(sql(name,'actual0063-complete-definition',"SELECT jsonb_build_object('definition',pg_get_functiondef(p.oid),'body',p.prosrc,'owner',pg_get_userbyid(p.proowner),'config',p.proconfig,'acl',p.proacl::text,'bodySha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='circles_ops' AND p.proname='approved_products_catalog_exact' LIMIT 1;"))
    (output/f'{name}-0063-function.json').write_text(json.dumps(function,indent=2)+'\n')

if __name__=='__main__':
    for sig in [signal.SIGINT,signal.SIGTERM]:
        signal.signal(sig,lambda s,f: (_ for _ in ()).throw(InterruptedError('Owned rehearsal interrupted')))
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',required=True,type=Path)
    parser.add_argument('--mode',choices=['capture','verify'],default='verify')
    parser.add_argument('--inject-failure',choices=['after-start','after-install'])
    parser.add_argument('--cohort',choices=['all','without-old-hold','with-old-hold'],default='all')
    args=parser.parse_args()
    sys.exit(execute(args.output,args.mode,args.inject_failure,args.cohort))
