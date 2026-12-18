import { Controller, Post, Req, UnauthorizedException, ServiceUnavailableException, RawBodyRequest } from '@nestjs/common';
import { Request } from 'express';
import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import { Prisma, Status } from '@prisma/client';
import { Db } from './db';
@Controller('integrations/github')
export class GithubController {
 constructor(private readonly db:Db){}
 @Post() async webhook(@Req() r:RawBodyRequest<Request>) {
  const secret=process.env.GITHUB_WEBHOOK_SECRET,repo=process.env.GITHUB_REPOSITORY,projectId=process.env.GITHUB_PROJECT_ID;
  if(!secret||!repo||!projectId)throw new ServiceUnavailableException('GitHub synchronization is not configured.');
  const signature=r.headers['x-hub-signature-256'];
  if(!r.rawBody||typeof signature!=='string'||!/^sha256=[a-f0-9]{64}$/.test(signature))throw new UnauthorizedException('Invalid webhook signature.');
  if(!timingSafeEqual(createHmac('sha256',secret).update(r.rawBody).digest(),Buffer.from(signature.slice(7),'hex')))throw new UnauthorizedException('Invalid webhook signature.');
  const body=r.body;
  if(body.repository?.full_name?.toLowerCase()!==repo.toLowerCase())throw new UnauthorizedException('Unexpected repository.');
  const event=r.headers['x-github-event'];
  if(!['issues','push','pull_request'].includes(String(event)))return {ignored:true};
  const receipt=createHash('sha256').update(r.rawBody).digest('hex');
  try {
   return await this.db.$transaction(async tx=>{
    await tx.webhookReceipt.create({data:{id:receipt}});
    // Serialize events for the same project before checking the external issue mapping.
    const project=await tx.project.update({where:{id:projectId},data:{issueCount:{increment:0}}});
    const owner=await tx.membership.findFirstOrThrow({where:{workspaceId:project.workspaceId,role:'OWNER'}});
    if(event==='issues' && body.issue && !body.issue.pull_request && ['opened','edited','closed','reopened'].includes(body.action)){
     const issue=body.issue,number=Number(issue.number);
     if(!Number.isSafeInteger(number)||number<1)throw new Error('Invalid issue number');
     const existing=await tx.githubIssue.findUnique({where:{projectId_number:{projectId,number}}});
     const data={title:String(issue.title||'Untitled GitHub issue').slice(0,200),description:String(issue.body||'').slice(0,10000),status:(issue.state==='closed'?'DONE':'TODO') as Status};
     if(existing){
      const local=await tx.issue.findUnique({where:{id:existing.issueId}});
      if(local)await tx.issue.update({where:{id:local.id},data:{...data,...(body.action==='edited'?{status:local.status}:{})}});
     }else{
      const next=await tx.project.update({where:{id:projectId},data:{issueCount:{increment:1}}});
      const created=await tx.issue.create({data:{...data,projectId,number:next.issueCount,reporterId:owner.userId}});
      await tx.githubIssue.create({data:{projectId,number,issueId:created.id}});
     }
    }else{
     let content='',done=false;
     if(event==='push'&&body.ref==='refs/heads/'+body.repository.default_branch){content=(Array.isArray(body.commits)?body.commits:[]).map((c:any)=>String(c.message)).join('\n');done=true;}
     if(event==='pull_request'&&body.pull_request?.base?.ref===body.repository.default_branch){
      const pr=body.pull_request;
      if(['opened','reopened','synchronize'].includes(body.action)||body.action==='closed'&&pr.merged){content=String(pr.title||'')+'\n'+String(pr.body||'');done=body.action==='closed'&&!!pr.merged;}
     }
     const key=project.key;
     const pattern=new RegExp(done?'\\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)\\s+'+key+'-(\\d+)\\b':'\\b'+key+'-(\\d+)\\b','gi');
     const numbers=[...content.matchAll(pattern)].map(m=>Number(m[1])).filter(Number.isSafeInteger);
     if(numbers.length)await tx.issue.updateMany({where:{projectId,number:{in:numbers},...(done?{}:{status:{in:['BACKLOG','TODO']}})},data:{status:done?'DONE':'IN_PROGRESS'}});
    }
    return {ok:true};
   });
  }catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')return {duplicate:true};throw e;}
 }
}
