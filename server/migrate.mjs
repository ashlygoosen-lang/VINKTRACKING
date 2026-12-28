import {readFile} from 'node:fs/promises';
import {transaction,db} from './db.mjs';
try{await transaction(async c=>{for(const file of ['schema.sql','upgrade.sql'])await c.query(await readFile(new URL('./'+file,import.meta.url),'utf8'))});console.log('Database schema applied')}finally{await db.end()}
