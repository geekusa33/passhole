import {createHash, createHmac} from 'node:crypto'
import pg from 'pg'
import {createDatabaseConnector} from '@aws-amplifygen3/db-js'

export async function postgres(options,branch=process.env.AMPLIFY_BACKEND_BRANCH_ARN || 'local') {
  const connector = createDatabaseConnector(options)
  const pool = new pg.Pool({
    ...await connector.pgConfig(),
    max: 3, idleTimeoutMillis: 15000, connectionTimeoutMillis: 8000
  })
  pool.on('error', () => console.error('Idle database connection lost'))

  async function transaction(work) {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await work(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  }

  // Restores create a separate branch. Never serve a copy of old view counters.
  const identity=createHash('sha256').update(branch).digest('hex')
  try {
    await pool.query('INSERT INTO public.passhole_state (branch_hash) VALUES ($1) ON CONFLICT DO NOTHING',[identity])
    const bound=await pool.query('SELECT 1 FROM public.passhole_state WHERE branch_hash=$1',[identity])
    if (!bound.rowCount) throw Error('Database branch mismatch. Restored links must stay offline.')
  } catch (error) {
    await pool.end()
    throw error
  }

  async function cleanup() {
    await transaction(async client=>{
      const lease=await client.query(`
        UPDATE public.passhole_state SET cleaned_at=now()
        WHERE cleaned_at IS NULL OR cleaned_at < now()-interval '1 minute'`)
      if(!lease.rowCount) return
      await client.query('DELETE FROM public.secrets WHERE expires <= now()')
      await client.query('DELETE FROM public.passhole_limits WHERE minute < floor(extract(epoch from now())/60)-1')
    })
  }

  async function allow(route,address){
    const create=route==='/create'
    const counter=`INSERT INTO public.passhole_limits(minute,scope)
      VALUES (coalesce($1::bigint, floor(extract(epoch from now())/60)::bigint),$2)
      ON CONFLICT (minute,scope) DO UPDATE SET hits=passhole_limits.hits+1
      WHERE passhole_limits.hits < $3 RETURNING minute,salt`
    // Bound the number of distinct buckets and keep create traffic separate from reads.
    const total=await pool.query(counter,[null,route,create?120:600])
    if(!total.rowCount) return false
    const {minute,salt}=total.rows[0]
    const bucket=createHmac('sha256',salt).update(address).digest('hex')
    const result=await pool.query(counter,[minute,route+':'+bucket,create?12:60])
    return Boolean(result.rowCount)
  }

  const timer=setInterval(()=>cleanup().catch(()=>console.error('Cleanup failed')),300000).unref()
  return {
    allow, cleanup,
    close: () => {clearInterval(timer); return pool.end()},
    async available(statusId){
      const result=await pool.query(
        // A previous server version can still insert during a rolling deploy.
        `SELECT 1 FROM public.secrets
         WHERE (status_id=$1 OR (status_id IS NULL AND encode(sha256(convert_to(token,'UTF8')),'hex')=$1))
           AND remaining>0 AND expires>clock_timestamp() LIMIT 1`,
        [statusId])
      return result.rowCount>0
    },
    create: ({token, payload, ttl, views, statusId}) => transaction(async client => {
      // Serialize admissions across instances so parallel inserts respect the cap.
      await client.query('SELECT pg_advisory_xact_lock(749016)')
      await client.query('DELETE FROM public.secrets WHERE expires <= now()')
      const {rows} = await client.query('SELECT count(*)::integer AS total FROM public.secrets')
      if (rows[0].total >= 10000) return 503
      const result = await client.query(`
        INSERT INTO public.secrets (token, payload, expires, remaining, status_id)
        VALUES ($1, $2, clock_timestamp() + $3 * interval '1 second', $4, $5)
        ON CONFLICT DO NOTHING`, [token, payload, ttl, views, statusId])
      return result.rowCount ? 201 : 409
    }),
    consume: token => transaction(async client => {
      const {rows} = await client.query(
        'SELECT remaining FROM public.secrets WHERE token=$1 FOR UPDATE', [token])
      if (!rows.length) return
      // Recheck the deadline after acquiring the lock. Never return before commit.
      const operation = rows[0].remaining === 1
        ? 'DELETE FROM public.secrets'
        : 'UPDATE public.secrets SET remaining=remaining-1'
      const result = await client.query(operation +
        ' WHERE token=$1 AND expires > clock_timestamp() RETURNING payload', [token])
      if (!result.rowCount) await client.query('DELETE FROM public.secrets WHERE token=$1', [token])
      return result.rows[0]?.payload
    })
  }
}
