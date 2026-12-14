export type User = { id: string; name: string; email: string };
export type Role = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export type Workspace = { id: string; name: string; memberships: { role: Role }[] };
export type Project = { id: string; name: string; key: string; description: string; _count?: { issues: number } };
export type Status = 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'DONE';
export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type Issue = {
  id: string; title: string; description: string; number: number; status: Status; priority: Priority;
  assignee: User | null; assigneeId: string | null; reporter: User;
  createdAt: string; updatedAt: string; _count: { comments: number };
};
export type Member = { userId: string; role: Role; user: User };
export type Comment = { id: string; body: string; createdAt: string; author: User };
export const statuses: Status[] = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'DONE'];
export const statusName: Record<Status, string> = { BACKLOG: 'Backlog', TODO: 'To do', IN_PROGRESS: 'In progress', DONE: 'Done' };
export const priorities: Priority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
export const initials = (name: string) => name.split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase();
