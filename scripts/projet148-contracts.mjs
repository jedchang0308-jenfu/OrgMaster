import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const dir = 'contracts/orgmaster-administration'
const out = dir + '/v6'
const principal = 'contracts/projet-principal/v2'
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const files = {}
function save(path, value) {
  const body = JSON.stringify(value, null, 2) + '\n'
  files[path] = createHash('sha256').update(body).digest('hex')
  if (process.argv.includes('--check')) {
    if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== body) throw Error(path)
  } else writeFileSync(path, body)
}
if (!process.argv.includes('--check')) {
  for (const path of [out,principal]) mkdirSync(path, {recursive:true})
}
for (const kind of ['command','batch-command','policy']) {
  const name = kind + '.schema.json'
  const schema = read(dir + '/v5/' + name)
  const p = schema.properties
  p.contractVersion.const = p.contractVersion.const.replace(/v(\d+)$/, (_,n) => 'v' + (Number(n)+1))
  if (p.applications) p.applications.uniqueItems = true
  save(out + '/' + name, JSON.parse(JSON.stringify(schema, (_,v) => v === 'projed' ? 'projet' : v)))
}
const source = read('config/access-control/projed-administrative-capability-definition.v1.json')
const binding = read(dir + '/v4/administrative-definitions.json').definitions.find(d => d.applicationId === source.applicationId)
if (!binding || source.profileId !== binding.profileId || source.definitionVersion !== binding.definitionVersion) throw Error('binding drift')
save(out + '/projet-administrative-definition.json', {
  applicationId:'projet', displayName:'ProJet', authority: binding, source
})
const publication = read('contracts/projed-principal/v1/publication.schema.json')
publication.$id = 'urn:orgmaster:projet-principal:v2'
publication.title = 'ProJet minimum Principal publication'
publication.properties.contractVersion.const = 'orgmaster.projet-principal.v2'
save(principal + '/publication.schema.json', publication)
save(out + '/contract-manifest.json', {
  contractVersion:'orgmaster.administration-manifest.v6', predecessor:'orgmaster.administration-manifest.v5',
  owner:'orgmaster', status:'candidate', alias:{projet:'projed'}, automaticGrants:false, files
})
