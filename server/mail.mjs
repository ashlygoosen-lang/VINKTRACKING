import 'dotenv/config';
import nodemailer from 'nodemailer';
const sender=process.env.EMAIL_FROM||'';
const smtp=process.env.SMTP_URL||'';
const transport=smtp&&sender?nodemailer.createTransport(smtp,{connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000}):null;
export const mailReady=!!transport;
export async function sendAccountMail(email,purpose,token){
 if(!transport)throw Error('Account email not configured');
 const u=new URL('/',process.env.PUBLIC_URL||'http://localhost:8080');u.searchParams.set(purpose==='verify'?'verify':'reset',token);
 const subject=purpose==='verify'?'Verify your VINK Track email':'Reset your VINK Track password';
 await transport.sendMail({from:sender,to:{address:email,name:''},subject,text:subject+'\n\nOpen the link below. It is single-use and expires in '+(purpose==='verify'?'24 hours':'30 minutes')+'.\n'+u.href+'\n\nIf you did not request this action, ignore this message.'});
}
