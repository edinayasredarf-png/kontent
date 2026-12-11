import {NextRequest,NextResponse} from 'next/server';
import {timingSafeEqual} from 'node:crypto';
import {withLock} from '@/lib/db';
import {processQueue} from '@/lib/pipeline';
export const dynamic='force-dynamic';export const maxDuration=300;
export async function POST(req:NextRequest){const expected=process.env.CRON_SECRET?.trim();const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from(`Bearer ${expected}`);if(!expected||a.length!==b.length||!timingSafeEqual(a,b))return NextResponse.json({error:'Нет доступа'},{status:401});const result=await withLock(727002,()=>processQueue(15));return NextResponse.json({ok:true,...(result||{skipped:true})});}
