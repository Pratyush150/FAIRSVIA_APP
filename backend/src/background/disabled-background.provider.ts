import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import {
  BackgroundCheckProvider,
  BgcStatus,
  CandidateInput,
} from './background-check.interface';

/**
 * Production without CHECKR_API_KEY. The mock resolves every check to `clear`,
 * and a clear check sets docsVerified, so in production it would let any
 * driver verify themselves with two API calls and skip admin approval. This
 * provider orders nothing and never reports `clear`: drivers are verified by
 * an admin until Checkr is configured.
 */
@Injectable()
export class DisabledBackgroundProvider implements BackgroundCheckProvider {
  createCandidate(_input: CandidateInput): Promise<{ candidateId: string }> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Background checks are not available yet; an admin verifies drivers.',
      ),
    );
  }

  createReport(_candidateId: string): Promise<{ reportId: string; status: BgcStatus }> {
    return Promise.reject(
      new ServiceUnavailableException(
        'Background checks are not available yet; an admin verifies drivers.',
      ),
    );
  }

  async getReport(_reportId: string): Promise<{ status: BgcStatus }> {
    return { status: 'pending' };
  }
}
