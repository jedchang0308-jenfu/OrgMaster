import subprocess as s,time,pathlib
def run(*args,**kw):return s.check_output(['docker',*args],**kw).decode().strip()
cid=run('run','--pull=never','-d','--network=none','--tmpfs','/var/lib/postgresql/data:rw,size=320m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17')
try:
 for _ in range(50):
  if s.run(['docker','exec',cid,'pg_isready','-U','postgres'],stdout=s.DEVNULL).returncode==0:break
  time.sleep(.4)
 original=pathlib.Path('db/migrations/094_dev057_erp_expense_authority.sql').read_text(encoding="utf8")
 fence=original[original.index('CREATE TABLE orgmaster_core.erp_publication_before_v1'):original.index('DO $triggers$')]
 data='\n'.join(pathlib.Path(p).read_text(encoding="utf8") for p in ['scripts/erp149-test/setup.sql','db/migrations/128_dev057_erp_admin_authority.sql','db/migrations/129_dev057_erp_alias_revocation.sql','db/migrations/130_dev057_erp_sensitive_definition.sql','db/migrations/131_dev057_erp_ratification_immutable.sql','db/migrations/132_dev057_erp_employee_revocation.sql','scripts/erp149-test/assert.sql','db/migrations/133_dev057_erp_appointment_binding.sql','scripts/erp149-test/appointment.sql','scripts/erp149-test/immutable.sql','db/migrations/134_dev057_erp_ordinary_roles.sql','db/migrations/135_dev057_erp_admin_decision.sql','scripts/erp149-test/decision.sql','scripts/erp149-test/reader-before.sql','db/migrations/136_dev057_erp_r32_reader.sql','scripts/erp149-test/reader-after.sql'])
 data=data.replace('-- DB-CHANGE',pathlib.Path('scripts/erp149-test/lifecycle.sql').read_text(encoding="utf8")+'\n'+fence+'\nRESET ROLE;\n-- DB-CHANGE',1)
 data+='\n'+pathlib.Path('scripts/erp149-test/owner-pair.sql').read_text().replace('-- OWNER_QUERY',pathlib.Path('scripts/erp149-decision.sql').read_text())
 data+='\n'+pathlib.Path('scripts/erp149-test/claims.sql').read_text(encoding="utf8")
 print(run('exec','-i',cid,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres',input=data.encode())[-140:])
finally:assert run('rm','-f',cid)==cid
