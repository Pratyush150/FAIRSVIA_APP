import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

export const CHAT_REPORT_REASONS = [
  'harassment',
  'threats',
  'sexual',
  'hate',
  'spam',
  'other',
] as const;

export class ReportChatDto {
  @IsIn(CHAT_REPORT_REASONS as unknown as string[])
  reason!: (typeof CHAT_REPORT_REASONS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  /** Also block the other person (the app offers both in one step). */
  @IsOptional()
  @IsBoolean()
  block?: boolean;
}
