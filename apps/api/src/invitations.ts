import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { Access } from './access';
import { AuthGuard, AuthRequest } from './auth';
import { Db } from './db';
import { MemberDto, TokenDto } from './dto';
import { Mail } from './mail';
import { newToken, tokenHash } from './recovery';

@Injectable()
export class Invitations {
  constructor(private readonly db: Db, private readonly access: Access, private readonly mail: Mail) {}
  async list(userId: string, workspaceId: string) {
    await this.access.workspace(userId, workspaceId, 'manage');
    const invites = await this.db.invitation.findMany({ where: { workspaceId, usedAt: null, revokedAt: null }, orderBy: { createdAt: 'desc' } });
    const jobs = await this.db.mailJob.findMany({ where: { id: { in: invites.map(i => i.mailId) } }, select: { id: true, sentAt: true, failedAt: true } });
    return invites.map(i => ({ id: i.id, email: i.email, role: i.role, expiresAt: i.expiresAt, delivery: jobs.find(j => j.id === i.mailId)?.sentAt ? 'SENT' : jobs.find(j => j.id === i.mailId)?.failedAt || !jobs.some(j => j.id === i.mailId) ? 'FAILED' : 'QUEUED' }));
  }
  async invite(userId: string, workspaceId: string, dto: MemberDto) {
    const actor = await this.access.workspace(userId, workspaceId, 'manage');
    if (dto.role === Role.ADMIN && actor.role !== Role.OWNER) throw new ForbiddenException('Only the owner can invite admins.');
    const email = dto.email.toLowerCase();
    if (await this.db.membership.findFirst({ where: { workspaceId, user: { email } } })) throw new BadRequestException('This person is already a member. Use Add member to change their role.');
    const workspace = await this.db.workspace.findUniqueOrThrow({ where: { id: workspaceId } });
    const token = newToken();
    const link = this.mail.link('invite', token);
    await this.db.$transaction(async tx => {
      const old = await tx.invitation.findUnique({ where: { workspaceId_email: { workspaceId, email } } });
      if (old?.role === Role.ADMIN && actor.role !== Role.OWNER) throw new ForbiddenException('Only the owner can change admin invitations.');
      if (old) await tx.mailJob.deleteMany({ where: { id: old.mailId, sentAt: null } });
      const job = await this.mail.enqueue(tx, { to: email, subject: 'You are invited to ' + workspace.name + ' on IssueTrack', text: 'You have been invited to join "' + workspace.name + '" as ' + dto.role.toLowerCase() + '.\n\n' + link + '\n\nSign in or create an account using ' + email + ', then accept this invitation. This link expires in 7 days. If this invitation was unexpected, you can ignore it.', action: { kind: 'invite', tokenHash: tokenHash(token) } });
      const data = { role: dto.role, invitedById: userId, tokenHash: tokenHash(token), expiresAt: new Date(Date.now() + 7 * 86400000), usedAt: null, revokedAt: null, createdAt: new Date(), mailId: job.id };
      await tx.invitation.upsert({ where: { workspaceId_email: { workspaceId, email } }, create: { workspaceId, email, ...data }, update: data });
    });
    return { message: 'Invitation queued for email delivery.' };
  }
  async revoke(userId: string, workspaceId: string, id: string) {
    const actor = await this.access.workspace(userId, workspaceId, 'manage');
    const invite = await this.db.invitation.findFirst({ where: { id, workspaceId, usedAt: null, revokedAt: null } });
    if (!invite) throw new BadRequestException('Invitation not found.');
    if (invite.role === Role.ADMIN && actor.role !== Role.OWNER) throw new ForbiddenException('Only the owner can revoke admin invitations.');
    await this.db.$transaction(async tx => {
      await tx.invitation.update({ where: { id }, data: { revokedAt: new Date() } });
      await tx.mailJob.deleteMany({ where: { id: invite.mailId, sentAt: null } });
    });
    return { ok: true };
  }
  async incoming(req: AuthRequest) {
    const { email } = await this.db.user.findUniqueOrThrow({ where: { id: req.userId }, select: { email: true } });
    const where = {
      email, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() },
      workspace: { memberships: { none: { userId: req.userId } } },
    };
    // Registration alone does not establish ownership of the email address.
    if (req.authMethod !== 'email-code') {
      return { count: await this.db.invitation.count({ where }), items: [] };
    }
    const items = await this.db.invitation.findMany({
      where, orderBy: { createdAt: 'desc' },
      select: { id: true, mailId: true, role: true, workspace: { select: { name: true } } },
    });
    return { count: items.length, items };
  }
  async accept(userId: string, proof: { token: string } | { id: string; mailId: string }) {
    return this.db.$transaction(async tx => {
      const invite = await tx.invitation.findUnique({
        where: 'token' in proof ? { tokenHash: tokenHash(proof.token) } : proof,
      });
      if (!invite || invite.usedAt || invite.revokedAt || invite.expiresAt <= new Date()) throw new BadRequestException('This invitation is invalid or expired. Ask your workspace admin for a new one.');
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (user.email !== invite.email) throw new ForbiddenException('Sign in with the email address that received this invitation.');
      const sender = await tx.membership.findUnique({ where: { userId_workspaceId: { userId: invite.invitedById, workspaceId: invite.workspaceId } } });
      if (!sender || !([Role.OWNER, Role.ADMIN] as Role[]).includes(sender.role) || (invite.role === Role.ADMIN && sender.role !== Role.OWNER)) throw new BadRequestException('The inviter can no longer grant this role. Ask your admin for a new invitation.');
      const claimed = await tx.invitation.updateMany({ where: { id: invite.id, tokenHash: invite.tokenHash, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
      if (!claimed.count) throw new BadRequestException('This invitation was already used or revoked.');
      // Invitations never change the role of an existing member (especially an owner).
      await tx.membership.upsert({ where: { userId_workspaceId: { userId, workspaceId: invite.workspaceId } }, create: { userId, workspaceId: invite.workspaceId, role: invite.role }, update: {} });
      return { workspaceId: invite.workspaceId, message: 'You joined the workspace.' };
    });
  }
}
@Controller() @UseGuards(AuthGuard)
export class InvitationsController {
  constructor(private readonly invitations: Invitations) {}
  @Get('workspaces/:id/invitations') list(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.invitations.list(r.userId, id); }
  @Post('workspaces/:id/invitations') @Throttle({ default: { limit: 10, ttl: 60000 } })
  invite(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberDto) { return this.invitations.invite(r.userId, id, dto); }
  @Delete('workspaces/:id/invitations/:invitationId') revoke(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('invitationId', ParseUUIDPipe) invitationId: string) { return this.invitations.revoke(r.userId, id, invitationId); }
  @Get('invitations/incoming') incoming(@Req() r: AuthRequest) { return this.invitations.incoming(r); }
  @Post('invitations/incoming/:id/:mailId/accept')
  join(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('mailId', ParseUUIDPipe) mailId: string) {
    if (r.authMethod !== 'email-code') throw new ForbiddenException('Sign in with an email code or open the invitation link.');
    return this.invitations.accept(r.userId, { id, mailId });
  }
  @Post('invitations/accept') accept(@Req() r: AuthRequest, @Body() dto: TokenDto) { return this.invitations.accept(r.userId, { token: dto.token }); }
}
