import {
  BadRequestException, Body, Controller, Delete, Get, Injectable, Param,
  ParseUUIDPipe, Patch, Post, Req, UseGuards,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { Access } from './access';
import { AuthGuard, AuthRequest } from './auth';
import { Db, publicUser } from './db';
import { CommentDto, IssueDto, MemberDto, ProjectDto, UpdateIssueDto, WorkspaceDto } from './dto';

const issueInclude = {
  assignee: { select: publicUser }, reporter: { select: publicUser },
  _count: { select: { comments: true } },
} as const;
@Injectable()
export class WorkService {
  constructor(private readonly db: Db, private readonly access: Access) {}
  workspaces(userId: string) {
    return this.db.workspace.findMany({
      where: { memberships: { some: { userId } } },
      include: { memberships: { where: { userId }, select: { role: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }
  createWorkspace(userId: string, dto: WorkspaceDto) {
    return this.db.workspace.create({
      data: { name: dto.name, memberships: { create: { userId, role: Role.OWNER } } },
    });
  }
  async members(userId: string, workspaceId: string) {
    await this.access.workspace(userId, workspaceId);
    return this.db.membership.findMany({
      where: { workspaceId }, include: { user: { select: publicUser } }, orderBy: { user: { name: 'asc' } },
    });
  }
  async addMember(userId: string, workspaceId: string, dto: MemberDto) {
    const actor = await this.access.workspace(userId, workspaceId, 'manage');
    const user = await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() }, select: publicUser });
    if (!user) throw new BadRequestException('This person must create an IssueTrack account first.');
    const existing = await this.db.membership.findUnique({ where: { userId_workspaceId: { userId: user.id, workspaceId } } });
    if (existing?.role === Role.OWNER) throw new BadRequestException('The workspace owner role cannot be changed.');
    if (actor.role === Role.ADMIN && (dto.role === Role.ADMIN || existing?.role === Role.ADMIN))
      throw new BadRequestException('Only the owner can appoint or change admins.');
    return this.db.membership.upsert({
      where: { userId_workspaceId: { userId: user.id, workspaceId } },
      create: { userId: user.id, workspaceId, role: dto.role }, update: { role: dto.role },
      include: { user: { select: publicUser } },
    });
  }
  async removeMember(userId: string, workspaceId: string, targetId: string) {
    const actor = await this.access.workspace(userId, workspaceId, 'manage');
    const target = await this.db.membership.findUnique({ where: { userId_workspaceId: { userId: targetId, workspaceId } } });
    if (!target) throw new BadRequestException('Member not found.');
    if (target.role === Role.OWNER || (target.role === Role.ADMIN && actor.role !== Role.OWNER))
      throw new BadRequestException('You cannot remove this member.');
    return this.db.$transaction(async tx => {
      await tx.issue.updateMany({ where: { project: { workspaceId }, assigneeId: targetId }, data: { assigneeId: null } });
      await tx.membership.delete({ where: { userId_workspaceId: { userId: targetId, workspaceId } } });
      return { ok: true };
    });
  }
  async projects(userId: string, workspaceId: string) {
    await this.access.workspace(userId, workspaceId);
    return this.db.project.findMany({
      where: { workspaceId }, include: { _count: { select: { issues: true } } }, orderBy: { createdAt: 'asc' },
    });
  }
  async createProject(userId: string, workspaceId: string, dto: ProjectDto) {
    await this.access.workspace(userId, workspaceId, 'manage');
    return this.db.project.create({ data: { ...dto, workspaceId } });
  }
  async issues(userId: string, projectId: string) {
    await this.access.project(userId, projectId);
    return this.db.issue.findMany({ where: { projectId }, include: issueInclude, orderBy: { number: 'desc' } });
  }
  private async checkAssignee(assigneeId: string | null | undefined, workspaceId: string) {
    if (!assigneeId) return;
    const member = await this.db.membership.findUnique({ where: { userId_workspaceId: { userId: assigneeId, workspaceId } } });
    if (!member) throw new BadRequestException('Assignees must belong to this workspace.');
  }
  async createIssue(userId: string, projectId: string, dto: IssueDto) {
    const project = await this.access.project(userId, projectId, 'write');
    await this.checkAssignee(dto.assigneeId, project.workspaceId);
    // Atomic increment serializes numbering even for concurrent creates.
    return this.db.$transaction(async tx => {
      const next = await tx.project.update({ where: { id: projectId }, data: { issueCount: { increment: 1 } } });
      return tx.issue.create({ data: { ...dto, projectId, number: next.issueCount, reporterId: userId }, include: issueInclude });
    });
  }
  async updateIssue(userId: string, issueId: string, dto: UpdateIssueDto) {
    const { project } = await this.access.issue(userId, issueId, 'write');
    await this.checkAssignee(dto.assigneeId, project.workspaceId);
    return this.db.issue.update({ where: { id: issueId }, data: dto, include: issueInclude });
  }
  async deleteIssue(userId: string, issueId: string) {
    await this.access.issue(userId, issueId, 'manage');
    await this.db.issue.delete({ where: { id: issueId } });
    return { ok: true };
  }
  async comments(userId: string, issueId: string) {
    await this.access.issue(userId, issueId);
    return this.db.comment.findMany({
      where: { issueId }, include: { author: { select: publicUser } }, orderBy: { createdAt: 'asc' },
    });
  }
  async comment(userId: string, issueId: string, dto: CommentDto) {
    await this.access.issue(userId, issueId, 'write');
    return this.db.comment.create({ data: { issueId, authorId: userId, body: dto.body }, include: { author: { select: publicUser } } });
  }
}
@Controller()
@UseGuards(AuthGuard)
export class WorkController {
  constructor(private readonly work: WorkService) {}
  @Get('workspaces') workspaces(@Req() r: AuthRequest) { return this.work.workspaces(r.userId); }
  @Post('workspaces') createWorkspace(@Req() r: AuthRequest, @Body() dto: WorkspaceDto) { return this.work.createWorkspace(r.userId, dto); }
  @Get('workspaces/:id/members') members(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.work.members(r.userId, id); }
  @Post('workspaces/:id/members') addMember(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberDto) { return this.work.addMember(r.userId, id, dto); }
  @Delete('workspaces/:id/members/:userId') removeMember(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) { return this.work.removeMember(r.userId, id, userId); }
  @Get('workspaces/:id/projects') projects(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.work.projects(r.userId, id); }
  @Post('workspaces/:id/projects') createProject(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ProjectDto) { return this.work.createProject(r.userId, id, dto); }
  @Get('projects/:id/issues') issues(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.work.issues(r.userId, id); }
  @Post('projects/:id/issues') createIssue(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: IssueDto) { return this.work.createIssue(r.userId, id, dto); }
  @Patch('issues/:id') updateIssue(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateIssueDto) { return this.work.updateIssue(r.userId, id, dto); }
  @Delete('issues/:id') deleteIssue(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.work.deleteIssue(r.userId, id); }
  @Get('issues/:id/comments') comments(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.work.comments(r.userId, id); }
  @Post('issues/:id/comments') comment(@Req() r: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto) { return this.work.comment(r.userId, id, dto); }
}
