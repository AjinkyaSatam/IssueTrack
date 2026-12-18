import { BadRequestException, Controller, Get, Injectable, Param, ParseUUIDPipe, Query, Req, Res, UseGuards } from '@nestjs/common';
import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { Priority } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { Response } from 'express';
import PDFDocument from 'pdfkit';
import { Access } from './access';
import { AuthGuard, AuthRequest } from './auth';
import { Db } from './db';

class ReportQuery {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsEnum(Priority) priority?: Priority;
  @IsOptional() @IsUUID() assigneeId?: string;
}
// Quoting alone does not stop spreadsheet formula execution.
export function csvCell(value: unknown) {
  let text = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
const status = (value: string) => value.toLowerCase().replace(/_/g, ' ');
@Injectable()
export class Reports {
  constructor(private readonly db: Db, private readonly access: Access) {}
  async data(userId: string, projectId: string, query: ReportQuery) {
    const project = await this.access.project(userId, projectId);
    let issues = await this.db.issue.findMany({ where: { projectId, ...(query.priority ? { priority: query.priority } : {}), ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}) }, include: { assignee: { select: { name: true } }, reporter: { select: { name: true } }, _count: { select: { comments: true } } }, orderBy: { number: 'asc' }, take: 10001 });
    if (issues.length > 10000) throw new BadRequestException('Report is too large. Narrow the filters to 10,000 issues or fewer.');
    if (query.q) { const q = query.q.toLowerCase(); issues = issues.filter(i => i.title.toLowerCase().includes(q) || (project.key + '-' + i.number).toLowerCase().includes(q)); }
    return { project, issues };
  }
  csv(data: Awaited<ReturnType<Reports['data']>>) {
    const rows = [['Issue', 'Title', 'Status', 'Priority', 'Assignee', 'Reporter', 'Created (UTC)', 'Updated (UTC)', 'Comments', 'Description'], ...data.issues.map(i => [data.project.key + '-' + i.number, i.title, status(i.status), status(i.priority), i.assignee?.name || 'Unassigned', i.reporter.name, i.createdAt.toISOString(), i.updatedAt.toISOString(), i._count.comments, i.description])];
    return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }
  pdf(data: Awaited<ReturnType<Reports['data']>>): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48, margins: { top: 100, right: 48, bottom: 60, left: 48 }, bufferPages: true, info: { Title: data.project.name + ' — Issue report', Author: 'IssueTrack' } });
      const chunks: Buffer[] = [];
      doc.on('data', chunk => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
      doc.registerFont('Body', require.resolve('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'));
      doc.registerFont('Strong', require.resolve('@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff'));
      const header = () => {
        doc.font('Strong').fontSize(16).fillColor('#7560df').text('IssueTrack', 48, 35, { lineBreak: false });
        doc.font('Body').fontSize(9).fillColor('#697386').text('PROJECT ISSUE REPORT', 330, 41, { width: 218, align: 'right', lineBreak: false });
        doc.moveTo(48, 73).lineTo(547, 73).strokeColor('#e5e7eb').stroke(); doc.font('Body').fontSize(10).fillColor('#374151'); doc.x = 48; doc.y = 100;
      };
      doc.on('pageAdded', header); header();
      doc.font('Strong').fontSize(22).fillColor('#242735').text(data.project.name);
      doc.moveDown(.3).font('Body').fontSize(10).fillColor('#697386').text('Generated ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC | ' + data.issues.length + ' matching issues');
      const done = data.issues.filter(i => i.status === 'DONE').length;
      doc.moveDown().text('Completed: ' + done + ' | In progress: ' + data.issues.filter(i => i.status === 'IN_PROGRESS').length + ' | Completion: ' + (data.issues.length ? Math.round(done / data.issues.length * 100) : 0) + '%');
      doc.moveDown(1.3);
      if (!data.issues.length) doc.text('No issues match the selected filters.');
      for (const i of data.issues) {
        if (doc.y > doc.page.height - 180) doc.addPage();
        doc.font('Strong').fontSize(13).fillColor('#242735').text(data.project.key + '-' + i.number + '  ' + i.title);
        doc.moveDown(.4).font('Body').fontSize(9).fillColor('#625a86').text(status(i.status) + '  |  ' + status(i.priority) + ' priority  |  Assigned to ' + (i.assignee?.name || 'Unassigned'));
        doc.moveDown(.3).fillColor('#697386').text('Reported by ' + i.reporter.name + ' | ' + i._count.comments + ' comments | Updated ' + i.updatedAt.toISOString().slice(0, 10));
        doc.moveDown(.6).fontSize(10).fillColor('#374151').text(i.description || 'No description.', { lineGap: 2 });
        doc.moveDown(1.3);
      }
      const pages = doc.bufferedPageRange();
      for (let page = 0; page < pages.count; page++) {
        doc.switchToPage(page);
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        doc.font('Body').fontSize(8).fillColor('#697386').text('IssueTrack | ' + data.project.key, 48, doc.page.height - 35, { lineBreak: false });
        doc.text('Page ' + (page + 1) + ' of ' + pages.count, 420, doc.page.height - 35, { width: 127, align: 'right', lineBreak: false });
        doc.page.margins.bottom = bottomMargin;
      }
      doc.end();
    });
  }
}
@Controller('projects/:id/reports') @UseGuards(AuthGuard)
export class ReportsController {
  constructor(private readonly reports: Reports) {}
  @Get(':format') @Throttle({ default: { limit: 10, ttl: 60000 } })
  async download(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('format') format: string, @Query() query: ReportQuery, @Res() res: Response) {
    if (format !== 'csv' && format !== 'pdf') throw new BadRequestException('Choose PDF or CSV.');
    const data = await this.reports.data(req.userId, id, query);
    const body = format === 'pdf' ? await this.reports.pdf(data) : this.reports.csv(data);
    res.setHeader('Content-Type', format === 'pdf' ? 'application/pdf' : 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + data.project.key + '-issues-' + new Date().toISOString().slice(0, 10) + '.' + format + '"');
    res.setHeader('Cache-Control', 'no-store'); res.send(body);
  }
}
