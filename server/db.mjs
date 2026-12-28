import 'dotenv/config';
import pg from 'pg';
if(!process.env.DATABASE_URL)throw Error('Set DATABASE_URL in .env');
export const db=new pg.Pool({connectionString:process.env.DATABASE_URL,max:10});
export async function transaction(fn){
 const c=await db.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}
}
