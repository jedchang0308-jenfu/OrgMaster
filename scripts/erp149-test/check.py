import subprocess as s,time,pathlib
def run(*args,**kw):return s.check_output(['docker',*args],**kw).decode().strip()
cid=run('run','--pull=never','-d','--network=none','--tmpfs','/var/lib/postgresql/data:rw,size=320m','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17')
try:
 for _ in range(50):
  if s.run(['docker','exec',cid,'pg_isready','-U','postgres'],stdout=s.DEVNULL).returncode==0:break
  time.sleep(.4)
 data='\n'.join(pathlib.Path(p).read_text() for p in ['scripts/erp149-test/setup.sql','db/migrations/128_dev057_erp_admin_authority.sql','scripts/erp149-test/assert.sql'])
 print(run('exec','-i',cid,'psql','-X','-v','ON_ERROR_STOP=1','-U','postgres',input=data.encode())[-140:])
finally:assert run('rm','-f',cid)==cid