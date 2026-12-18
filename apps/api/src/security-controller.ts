import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard, AuthRequest } from './auth';
import { Security } from './security';
class FactorDto {
  @Matches(/^[a-f0-9]{64}$/) challenge!: string;
  @IsString() @Length(6,32) code!: string;
}
class ManageDto {
  @IsOptional() @IsString() @Length(12,128) password?: string;
  @IsOptional() @IsString() @Length(6,32) code?: string;
}
@Controller('auth/mfa')
export class SecurityController {
  constructor(private readonly security: Security) {}
  @Post('verify') @Throttle({default:{limit:20,ttl:60000}})
  verify(@Body() dto:FactorDto) { return this.security.challenge(dto.challenge,dto.code); }
  @Get() @UseGuards(AuthGuard) status(@Req() r:AuthRequest) { return this.security.status(r.userId); }
  private fresh(r:AuthRequest) { return r.authMethod==='google' && (r.authTime || 0)>Date.now()/1000-300; }
  @Post('setup') @UseGuards(AuthGuard) @Throttle({default:{limit:10,ttl:60000}})
  setup(@Req() r:AuthRequest,@Body() d:ManageDto) {return this.security.manage(r.userId,d.password,d.code,'setup',this.fresh(r));}
  @Post('enable') @UseGuards(AuthGuard) @Throttle({default:{limit:10,ttl:60000}})
  enable(@Req() r:AuthRequest,@Body() d:ManageDto) {return this.security.manage(r.userId,d.password,d.code,'enable',this.fresh(r));}
  @Post('disable') @UseGuards(AuthGuard) @Throttle({default:{limit:10,ttl:60000}})
  disable(@Req() r:AuthRequest,@Body() d:ManageDto) {return this.security.manage(r.userId,d.password,d.code,'disable',this.fresh(r));}
  @Post('recovery-codes') @UseGuards(AuthGuard) @Throttle({default:{limit:10,ttl:60000}})
  codes(@Req() r:AuthRequest,@Body() d:ManageDto) {return this.security.manage(r.userId,d.password,d.code,'codes',this.fresh(r));}
}
