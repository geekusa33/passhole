import {httpServer} from './http.js'
import {postgres} from './postgres.js'

const hosted = Boolean(process.env.AMPLIFY_BACKEND_BRANCH_ARN)
if (!hosted && !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(process.env.AMPLIFY_BACKEND_URL)) {
  throw Error('Amplify backend missing. Start with aws amplifygen3 local run.')
}
const store = await postgres()
const port = Number(process.env.PORT || 3000)
httpServer(store,{hosted}).listen(port, process.env.HOST || '127.0.0.1',
  () => console.log('Passhole listening on port',port))
