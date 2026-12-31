import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ForgotPasswordUseCase } from '@/auth/application/use-cases/forgot-password.use-case';
import { ResetPasswordUseCase } from '@/auth/application/use-cases/reset-password.use-case';
import { VerifyEmailUseCase } from '@/auth/application/use-cases/verify-email.use-case';
import { ResendEmailVerificationUseCase } from '@/auth/application/use-cases/resend-email-verification.use-case';
import {
  AccountEmailDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from '@/auth/interface/dto/account-recovery.dto';
import { Public } from '@/core/auth/decorators/public.decorator';

// Per IP, on both named throttlers: a logged-in caller is counted by user
// under 'authenticated', so it needs the same limit
const ACCOUNT_EMAIL_LIMIT = { limit: 5, ttl: 15 * 60 * 1000 };
const AccountThrottle = (): MethodDecorator & ClassDecorator =>
  Throttle({
    global: ACCOUNT_EMAIL_LIMIT,
    authenticated: ACCOUNT_EMAIL_LIMIT,
  });

const ACCEPTED_MESSAGE =
  'If the e-mail is registered, a message was sent to it';

@ApiTags('Auth')
@Controller({
  path: 'auth',
  version: '1',
})
export class AccountController {
  constructor(
    private readonly forgotPasswordUseCase: ForgotPasswordUseCase,
    private readonly resetPasswordUseCase: ResetPasswordUseCase,
    private readonly verifyEmailUseCase: VerifyEmailUseCase,
    private readonly resendEmailVerificationUseCase: ResendEmailVerificationUseCase,
  ) {}

  @Public()
  @AccountThrottle()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'E-mail a password reset link',
    description: 'Same answer whether or not the e-mail is registered.',
  })
  @ApiResponse({ status: 202, description: ACCEPTED_MESSAGE })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  async forgotPassword(
    @Body() dto: AccountEmailDto,
  ): Promise<{ message: string }> {
    await this.forgotPasswordUseCase.execute(dto.email);
    return { message: ACCEPTED_MESSAGE };
  }

  @Public()
  @AccountThrottle()
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Set a new password with the e-mailed token',
    description:
      'Ends every session of the user, verifies the e-mail and activates a pending user.',
  })
  @ApiResponse({ status: 204, description: 'Password changed' })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.resetPasswordUseCase.execute(dto.token, dto.password);
  }

  @Public()
  @AccountThrottle()
  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Verify the e-mail with the e-mailed token',
    description: 'Also activates a pending user.',
  })
  @ApiResponse({ status: 204, description: 'E-mail verified' })
  @ApiResponse({ status: 400, description: 'Invalid or expired token' })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  async verifyEmail(@Body() dto: VerifyEmailDto): Promise<void> {
    await this.verifyEmailUseCase.execute(dto.token);
  }

  @Public()
  @AccountThrottle()
  @Post('verify-email/resend')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'E-mail a new verification link',
    description: 'Same answer whether or not the e-mail is registered.',
  })
  @ApiResponse({ status: 202, description: ACCEPTED_MESSAGE })
  @ApiResponse({ status: 429, description: 'Too many requests' })
  async resendEmailVerification(
    @Body() dto: AccountEmailDto,
  ): Promise<{ message: string }> {
    await this.resendEmailVerificationUseCase.execute(dto.email);
    return { message: ACCEPTED_MESSAGE };
  }
}
