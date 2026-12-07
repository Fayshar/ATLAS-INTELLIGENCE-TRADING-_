import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { createAtlasApp } from './app.ts';
import { bufferToBase64Url } from '../lib/operatorVerificationStore.ts';

function makeTempStatePath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-operator-verif-test-'));
  return { dir, stateFilePath: path.join(dir, 'atlas-state.json') };
}

function buildAuthenticatorData(rpId: string, flagsByte: number, signCount: number): Buffer {
  const rpIdHash = crypto.createHash('sha256').update(rpId, 'utf8').digest();
  const flags = Buffer.from([flagsByte]);
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(signCount, 0);
  return Buffer.concat([rpIdHash, flags, counter]);
}

describe('Operator Identity Vault & WebAuthn Biometric Verification Routes', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    delete process.env.ATLAS_PAPER_MASTER_KEK_HEX;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects unauthenticated access, encrypts KYC PII at rest, and verifies real ECDSA WebAuthn biometric signatures', async () => {
    delete process.env.ATLAS_PAPER_MASTER_KEK_HEX;
    const { dir, stateFilePath } = makeTempStatePath();
    tempDirs.push(dir);

    const { app, runtime } = createAtlasApp({ rootDir: process.cwd(), stateFilePath });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const testOrigin = 'http://localhost:3000';

    try {
      // 1. Unauthenticated access must fail with 401
      const unauthStatus = await fetch(`${baseUrl}/api/auth/verification/status`);
      expect(unauthStatus.status).toBe(401);

      const unauthIdentity = await fetch(`${baseUrl}/api/auth/verification/identity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'Unauth User' }),
      });
      expect(unauthIdentity.status).toBe(401);

      // 2. Register operator session
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'operator.verify@atlas.inst',
          password: 'Atlas!VerifyPass99',
          displayName: 'ATLAS Primary Operator',
        }),
      });
      expect(regRes.status).toBe(201);
      const { token } = (await regRes.json()) as { token: string };
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        Origin: testOrigin,
      };

      // 3a. Without configured ATLAS_PAPER_MASTER_KEK_HEX, PII envelope sealing fails closed cleanly
      const rawNin = 'CM9201234567AB';
      const rawPhone = '+256772123456';
      const unconfiguredKekRes = await fetch(`${baseUrl}/api/auth/verification/identity`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'ATLAS Primary Operator',
          nationality: 'UG',
          idType: 'NATIONAL_ID',
          idNumber: rawNin,
          dateOfBirth: '1992-05-14',
          phoneNumber: '0772123456',
          taxIdTin: '1001234567',
          residentialAddress: 'Kampala Central, Plot 14',
        }),
      });
      expect(unconfiguredKekRes.status).toBe(400);
      const unconfiguredJson = (await unconfiguredKekRes.json()) as { code: string };
      expect(unconfiguredJson.code).toBe('MASTER_KEK_NOT_CONFIGURED');

      // 3b. With ATLAS_PAPER_MASTER_KEK_HEX configured -> sealed AES-256-GCM on disk, masked in API
      process.env.ATLAS_PAPER_MASTER_KEK_HEX = '44'.repeat(32);
      const idRes = await fetch(`${baseUrl}/api/auth/verification/identity`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fullName: 'ATLAS Primary Operator',
          nationality: 'UG',
          idType: 'NATIONAL_ID',
          idNumber: rawNin,
          dateOfBirth: '1992-05-14',
          phoneNumber: '0772123456',
          taxIdTin: '1001234567',
          residentialAddress: 'Kampala Central, Plot 14',
        }),
      });
      expect(idRes.status).toBe(201);
      expect(idRes.headers.get('cache-control')).toBe('no-store');
      const idJsonText = await idRes.text();
      expect(idJsonText).not.toContain(rawNin);
      expect(idJsonText).not.toContain(rawPhone);

      const idJson = JSON.parse(idJsonText) as {
        success: boolean;
        profile: {
          identity: {
            verified: boolean;
            maskedIdHint: string;
            maskedTinHint: string;
          };
        };
      };
      expect(idJson.success).toBe(true);
      expect(idJson.profile.identity.verified).toBe(true);
      expect(idJson.profile.identity.maskedIdHint).toBe('CM92****67AB');
      expect(idJson.profile.identity.maskedTinHint).toBe('1001****4567');

      // Ensure raw NIN / phone never stored in plaintext on disk
      const diskContent = fs.readFileSync(stateFilePath, 'utf8');
      expect(diskContent).not.toContain(rawNin);
      expect(diskContent).not.toContain(rawPhone);

      // Confirm AES-256-GCM envelope unseals cleanly inside server manager
      const storedRecord = runtime.operatorVerifications['operator.verify@atlas.inst'];
      expect(storedRecord).toBeDefined();
      const unsealed = runtime.operatorVerificationManager.unsealOperatorIdentityForAuditCheck(
        storedRecord,
        'org-atlas-primary'
      );
      expect(unsealed?.idNumberNormalized).toBe(rawNin);
      expect(unsealed?.phoneNumberNormalized).toBe(rawPhone);

      // 4. WebAuthn Real Cryptographic Fingerprint Registration (ECDSA P-256)
      const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      });
      const publicKeySpkiDer = publicKey.export({ type: 'spki', format: 'der' });
      const credentialIdB64Url = bufferToBase64Url(crypto.randomBytes(32));

      const regOptRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/register-options`, {
        method: 'POST',
        headers,
      });
      expect(regOptRes.status).toBe(200);
      const regOptJson = (await regOptRes.json()) as {
        options: { challenge: string; rp: { id: string } };
      };
      expect(regOptJson.options.rp.id).toBe('localhost');

      const regClientData = bufferToBase64Url(
        Buffer.from(
          JSON.stringify({
            type: 'webauthn.create',
            challenge: regOptJson.options.challenge,
            origin: testOrigin,
          }),
          'utf8'
        )
      );
      const regAuthData = bufferToBase64Url(buildAuthenticatorData('localhost', 0x05, 1));

      const regVerifyRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/register-verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          credentialId: credentialIdB64Url,
          clientDataJSON: regClientData,
          authenticatorData: regAuthData,
          publicKeySpki: bufferToBase64Url(publicKeySpkiDer),
          publicKeyAlg: -7,
          transports: ['internal'],
          deviceLabel: 'Android Biometric Sensor',
        }),
      });
      expect(regVerifyRes.status).toBe(201);
      const regVerifyJson = (await regVerifyRes.json()) as {
        profile: {
          biometric: { registeredCount: number; verified: boolean };
        };
      };
      expect(regVerifyJson.profile.biometric.registeredCount).toBe(1);
      expect(regVerifyJson.profile.biometric.verified).toBe(true);

      // 5. WebAuthn Assertion Challenge-Response Verification
      const authOptRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-options`, {
        method: 'POST',
        headers,
      });
      expect(authOptRes.status).toBe(200);
      const authOptJson = (await authOptRes.json()) as {
        options: { challenge: string; rpId: string };
      };

      const authClientDataBuf = Buffer.from(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: authOptJson.options.challenge,
          origin: testOrigin,
        }),
        'utf8'
      );
      const authDataBuf = buildAuthenticatorData('localhost', 0x05, 2);
      const clientDataHash = crypto.createHash('sha256').update(authClientDataBuf).digest();
      const signatureBuf = crypto.sign('sha256', Buffer.concat([authDataBuf, clientDataHash]), privateKey);

      const authVerifyRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          credentialId: credentialIdB64Url,
          clientDataJSON: bufferToBase64Url(authClientDataBuf),
          authenticatorData: bufferToBase64Url(authDataBuf),
          signature: bufferToBase64Url(signatureBuf),
        }),
      });
      expect(authVerifyRes.status).toBe(200);
      const authVerifyJson = (await authVerifyRes.json()) as {
        profile: {
          biometric: {
            verified: boolean;
            lastMethod: string;
            credentials: Array<{ signCount: number }>;
          };
        };
      };
      expect(authVerifyJson.profile.biometric.verified).toBe(true);
      expect(authVerifyJson.profile.biometric.lastMethod).toBe('WEBAUTHN_FINGERPRINT');
      expect(authVerifyJson.profile.biometric.credentials[0].signCount).toBe(2);

      // 6. Reject forged/corrupted signature -> 401
      const forgedOptRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-options`, {
        method: 'POST',
        headers,
      });
      const forgedOptJson = (await forgedOptRes.json()) as {
        options: { challenge: string };
      };
      const forgedClientDataBuf = Buffer.from(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: forgedOptJson.options.challenge,
          origin: testOrigin,
        }),
        'utf8'
      );
      const badSig = Buffer.from(signatureBuf);
      badSig[badSig.length - 1] ^= 0xff;
      const forgedVerifyRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          credentialId: credentialIdB64Url,
          clientDataJSON: bufferToBase64Url(forgedClientDataBuf),
          authenticatorData: bufferToBase64Url(buildAuthenticatorData('localhost', 0x05, 3)),
          signature: bufferToBase64Url(badSig),
        }),
      });
      expect(forgedVerifyRes.status).toBe(401);

      // 7. Reject signCount replay (1 <= stored signCount 2) -> 400
      const replayOptRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-options`, {
        method: 'POST',
        headers,
      });
      const replayOptJson = (await replayOptRes.json()) as {
        options: { challenge: string };
      };
      const replayClientDataBuf = Buffer.from(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: replayOptJson.options.challenge,
          origin: testOrigin,
        }),
        'utf8'
      );
      const replayAuthBuf = buildAuthenticatorData('localhost', 0x05, 1);
      const replaySig = crypto.sign(
        'sha256',
        Buffer.concat([
          replayAuthBuf,
          crypto.createHash('sha256').update(replayClientDataBuf).digest(),
        ]),
        privateKey
      );
      const replayVerifyRes = await fetch(`${baseUrl}/api/auth/verification/webauthn/auth-verify`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          credentialId: credentialIdB64Url,
          clientDataJSON: bufferToBase64Url(replayClientDataBuf),
          authenticatorData: bufferToBase64Url(replayAuthBuf),
          signature: bufferToBase64Url(replaySig),
        }),
      });
      expect(replayVerifyRes.status).toBe(400);
      const replayErr = (await replayVerifyRes.json()) as { code: string };
      expect(replayErr.code).toBe('WEBAUTHN_SIGN_COUNT_REPLAY_DETECTED');

      // 8. Delete biometric credential -> 200
      const delRes = await fetch(
        `${baseUrl}/api/auth/verification/webauthn/${encodeURIComponent(credentialIdB64Url)}`,
        {
          method: 'DELETE',
          headers,
        }
      );
      expect(delRes.status).toBe(200);
      const delJson = (await delRes.json()) as {
        profile: { biometric: { registeredCount: number; verified: boolean } };
      };
      expect(delJson.profile.biometric.registeredCount).toBe(0);
      expect(delJson.profile.biometric.verified).toBe(false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
