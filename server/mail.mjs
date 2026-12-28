import 'dotenv/config';
import nodemailer from 'nodemailer';
import {resolvePublicUrl} from './public-url.mjs';

const sender=process.env.EMAIL_FROM||'';
const smtp=process.env.SMTP_URL||'';
const resendKey=process.env.RESEND_API_KEY||'';
const provider=process.env.EMAIL_TRANSPORT||'smtp';
if(!['smtp','resend'].includes(provider))throw Error('EMAIL_TRANSPORT must be smtp or resend');
const transport=provider==='smtp'&&smtp&&sender?nodemailer.createTransport(smtp,{connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000}):null;
export const mailReady=provider==='resend'?Boolean(resendKey&&sender):Boolean(transport);

export function buildAccountMessage(email,purpose,token,from,env=process.env){
 const u=new URL('/',resolvePublicUrl(env));u.searchParams.set(purpose==='verify'?'verify':'reset',token);
 const subject=purpose==='verify'?'Verify your VINK Track email':'Reset your VINK Track password';
 return {from,to:email,subject,text:subject+'\n\nOpen the link below. It is single-use and expires in '+(purpose==='verify'?'24 hours':'30 minutes')+'.\n'+u.href+'\n\nIf you did not request this action, ignore this message.'};
}

export async function sendResend(message,key,fetchImpl=fetch){
 let response;
 try{
  response=await fetchImpl('https://api.resend.com/emails',{
   method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
   body:JSON.stringify({...message,to:[message.to]}),redirect:'error',signal:AbortSignal.timeout(15000)
  });
 }catch{throw Error('Account email delivery unavailable')}
 if(!response.ok)throw Error('Account email delivery failed');
}

export async function sendAccountMail(email,purpose,token){
 if(!mailReady)throw Error('Account email not configured');
 const message=buildAccountMessage(email,purpose,token,sender);
 if(provider==='resend')await sendResend(message,resendKey);
 else await transport.sendMail({...message,to:{address:email,name:''}});
}
