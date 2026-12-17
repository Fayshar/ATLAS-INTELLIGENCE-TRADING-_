import {
  type EncryptedEnvelopePayload,
  type KeyRingScope,
  isMasterKekConfigured,
} from '../../../lib/cryptoEnvelope.ts';

export class EncryptionEnforcer {
  private readonly maxKeyAgeDays: number;

  constructor(maxKeyAgeDays = 90) {
    this.maxKeyAgeDays = maxKeyAgeDays;
  }

  public verifyEnvelopeCompliance(
    envelope: EncryptedEnvelopePayload,
    expectedScope: KeyRingScope
  ): { valid: boolean; reasonCode: string } {
    if (!envelope || envelope.alg !== 'AES-256-GCM') {
      return { valid: false, reasonCode: 'WEAK_OR_UNSUPPORTED_ENCRYPTION_ALG' };
    }
    if (envelope.scope && envelope.scope !== expectedScope) {
      return { valid: false, reasonCode: 'ENVELOPE_KEYRING_SCOPE_MISMATCH' };
    }
    if (!envelope.aadDigest || !envelope.wrappedDekB64 || !envelope.dataTagB64) {
      return { valid: false, reasonCode: 'INCOMPLETE_AEAD_ENVELOPE_METADATA' };
    }
    const createdMs = Date.parse(envelope.encryptedAtIso);
    if (Number.isFinite(createdMs)) {
      const ageDays = (Date.now() - createdMs) / (86_400_000);
      if (ageDays > this.maxKeyAgeDays) {
        return { valid: false, reasonCode: 'ENCRYPTION_KEY_ROTATION_OVERDUE' };
      }
    }
    return { valid: true, reasonCode: 'ENVELOPE_COMPLIANT' };
  }

  public getKeyRingStatus() {
    return {
      paperKekConfigured: isMasterKekConfigured('PAPER_RESEARCH'),
      liveKekConfigured: isMasterKekConfigured('LIVE_PRODUCTION'),
      algorithm: 'AES-256-GCM',
      maxKeyRotationAgeDays: this.maxKeyAgeDays,
    };
  }
}
