import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { Db } from './db';

@Injectable()
export class Access {
  constructor(private readonly db: Db) {}
  async workspace(userId: string, workspaceId: string, action: 'read' | 'write' | 'manage' = 'read') {
    const membership = await this.db.membership.findUnique({
      where: { userId_workspaceId: { userId, workspaceId } },
    });
    // Hide the existence of workspaces from non-members.
    if (!membership) throw new NotFoundException('Workspace not found.');
    if (action === 'write' && membership.role === Role.VIEWER)
      throw new ForbiddenException('Viewers cannot make changes.');
    if (action === 'manage' && !([Role.OWNER, Role.ADMIN] as Role[]).includes(membership.role))
      throw new ForbiddenException('Only workspace owners and admins can manage this.');
    return membership;
  }
  async project(userId: string, projectId: string, action: 'read' | 'write' | 'manage' = 'read') {
    const project = await this.db.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found.');
    await this.workspace(userId, project.workspaceId, action);
    return project;
  }
  async issue(userId: string, issueId: string, action: 'read' | 'write' | 'manage' = 'read') {
    const issue = await this.db.issue.findUnique({ where: { id: issueId } });
    if (!issue) throw new NotFoundException('Issue not found.');
    const project = await this.project(userId, issue.projectId, action);
    return { issue, project };
  }
}
