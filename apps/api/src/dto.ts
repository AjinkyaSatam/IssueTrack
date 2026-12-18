import { Transform } from 'class-transformer';
import {
  IsEmail, IsEnum, IsIn, IsOptional, ValidateIf, IsString, IsUUID, Length, Matches, MaxLength,
} from 'class-validator';
import { Priority, Role, Status } from '@prisma/client';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
export class LoginDto {
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
  @IsString() @Length(12, 128) password!: string;
}
export class RegisterDto extends LoginDto {
  @Transform(trim) @IsString() @Length(2, 80) name!: string;
}
export class ProfileDto {
  @Transform(trim) @IsString() @Length(2, 80) name!: string;
}
export class ChangePasswordDto {
  @IsString() @Length(12, 128) currentPassword!: string;
  @IsString() @Length(12, 128) newPassword!: string;
}
export class WorkspaceDto {
  @Transform(trim) @IsString() @Length(2, 80) name!: string;
}
export class ProjectDto {
  @Transform(trim) @IsString() @Length(2, 100) name!: string;
  @Transform(trim) @Matches(/^[A-Z][A-Z0-9]{1,7}$/) key!: string;
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(2000) description?: string;
}
export class IssueDto {
  @Transform(trim) @IsString() @Length(1, 200) title!: string;
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(10000) description?: string;
  @ValidateIf((_, value) => value !== undefined) @IsEnum(Status) status?: Status;
  @ValidateIf((_, value) => value !== undefined) @IsEnum(Priority) priority?: Priority;
  @IsOptional() @IsUUID() assigneeId?: string | null;
}
export class UpdateIssueDto {
  @ValidateIf((_, value) => value !== undefined) @Transform(trim) @IsString() @Length(1, 200) title?: string;
  @ValidateIf((_, value) => value !== undefined) @IsString() @MaxLength(10000) description?: string;
  @ValidateIf((_, value) => value !== undefined) @IsEnum(Status) status?: Status;
  @ValidateIf((_, value) => value !== undefined) @IsEnum(Priority) priority?: Priority;
  @IsOptional() @IsUUID() assigneeId?: string | null;
}
export class CommentDto {
  @Transform(trim) @IsString() @Length(1, 4000) body!: string;
}
export class MemberDto {
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
  @IsIn([Role.ADMIN, Role.MEMBER, Role.VIEWER]) role!: Role;
}
export class ForgotPasswordDto {
  @Transform(trim) @IsEmail() @MaxLength(254) email!: string;
}
export class EmailCodeDto extends ForgotPasswordDto {
  @Matches(/^\d{6}$/) code!: string;
}
export class TokenDto {
  @Matches(/^[a-f0-9]{64}$/) token!: string;
}
export class ResetPasswordDto extends TokenDto {
  @IsString() @Length(12, 128) password!: string;
}
