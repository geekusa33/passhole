import {readFileSync, readdirSync} from 'node:fs'
import assert from 'node:assert/strict'

const root = '.amplify'
const manifest = JSON.parse(readFileSync(root+'/deployment-manifest.json'))
const {directory,entrypoint} = manifest.compute.default
const dir = root+'/'+directory
assert.ok(readFileSync(dir+'/'+entrypoint).length)
for (const path of ['amplify-server.js','postgres.js','http.js',
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  ...readdirSync('public').map(name=>'public/'+name)]) {
  assert.ok(readFileSync(dir+'/app/'+path).equals(readFileSync(path)),path)
}
for (const path of readdirSync(root,{recursive:true})) {
  assert.doesNotMatch(path,/(^|\/)(\.secrets|\.env[^/]*|amplify\.local\.json|db_password|[^/]*\.(sqlite[^/]*|key|pem))($|\/)/)
}
console.log('Verified Amplify server, assets and local file exclusions')
