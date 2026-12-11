import { IsEmail, IsOptional, IsString, IsUrl, Matches, MaxLength } from 'class-validator';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  /** Only for accounts that have no email yet (phone sign-in). The email an
   *  account signs in with can't be changed here (it is the identity). */
  @IsOptional()
  @IsEmail()
  email?: string;

  /** Contact number for rider-driver calls (not verified: sign-in is by
   *  email). E.164, e.g. +919876543210. Empty string removes it. */
  @IsOptional()
  @IsString()
  @Matches(/^(\+[1-9]\d{7,14})?$/, {
    message: 'phone must be a valid E.164 number (e.g. +919876543210)',
  })
  phone?: string;

  @IsOptional()
  @IsUrl()
  photoUrl?: string;
}
