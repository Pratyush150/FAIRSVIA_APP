import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

/** Email sign-in, step 1. */
export class RequestEmailOtpDto {
  @IsString()
  @MaxLength(255)
  @IsEmail({}, { message: 'email must be a valid email address' })
  email!: string;
}

/** Email sign-in, step 2. */
export class VerifyEmailOtpDto {
  @IsString()
  @MaxLength(255)
  @IsEmail({}, { message: 'email must be a valid email address' })
  email!: string;

  @IsString()
  @Length(4, 6)
  code!: string;
}
