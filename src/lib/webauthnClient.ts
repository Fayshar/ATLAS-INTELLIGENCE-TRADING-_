// Browser WebAuthn (Fingerprint / Platform Biometric Passkey) Helper

export interface WebAuthnSupportInfo {
  supported: boolean;
  platformBiometricAvailable: boolean;
  isEmbeddedIframe: boolean;
  reason: string | null;
}

export function arrayBufferToBase64Url(buf: ArrayBuffer | ArrayBufferLike): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToUint8Array(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function checkWebAuthnBiometricSupport(): Promise<WebAuthnSupportInfo> {
  const isEmbeddedIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return {
      supported: false,
      platformBiometricAvailable: false,
      isEmbeddedIframe,
      reason: 'This browser does not support WebAuthn / Passkey biometric verification.',
    };
  }

  let platformBiometricAvailable = false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      platformBiometricAvailable =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    platformBiometricAvailable = false;
  }

  return {
    supported: true,
    platformBiometricAvailable,
    isEmbeddedIframe,
    reason: null,
  };
}

export interface ServerRegistrationOptions {
  challenge: string;
  rp: { name: string; id: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
  timeout: number;
  attestation: AttestationConveyancePreference;
  authenticatorSelection: AuthenticatorSelectionCriteria;
  excludeCredentials?: Array<{ id: string; type: 'public-key'; transports?: string[] }>;
}

export async function createBrowserBiometricPasskey(
  options: ServerRegistrationOptions,
  attachmentMode: 'platform' | 'any' = 'platform'
): Promise<{
  credentialId: string;
  clientDataJSON: string;
  attestationObject: string;
  authenticatorData?: string;
  publicKeySpki?: string;
  publicKeyAlg?: number;
  transports: string[];
}> {
  const creationOptions: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToUint8Array(options.challenge),
    rp: options.rp,
    user: {
      id: base64UrlToUint8Array(options.user.id),
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    timeout: options.timeout,
    attestation: options.attestation,
    authenticatorSelection: {
      ...options.authenticatorSelection,
      ...(attachmentMode === 'platform' ? { authenticatorAttachment: 'platform' } : {}),
    },
    excludeCredentials: (options.excludeCredentials ?? []).map((c) => ({
      id: base64UrlToUint8Array(c.id),
      type: 'public-key',
      transports: c.transports as AuthenticatorTransport[] | undefined,
    })),
  };

  const cred = (await navigator.credentials.create({
    publicKey: creationOptions,
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Biometric registration was cancelled.');
  }

  const response = cred.response as AuthenticatorAttestationResponse;
  const authData =
    typeof response.getAuthenticatorData === 'function'
      ? response.getAuthenticatorData()
      : undefined;
  const spki =
    typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
  const alg =
    typeof response.getPublicKeyAlgorithm === 'function'
      ? response.getPublicKeyAlgorithm()
      : undefined;
  const transports =
    typeof response.getTransports === 'function' ? response.getTransports() : ['internal'];

  return {
    credentialId: arrayBufferToBase64Url(cred.rawId),
    clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
    attestationObject: arrayBufferToBase64Url(response.attestationObject),
    ...(authData ? { authenticatorData: arrayBufferToBase64Url(authData) } : {}),
    ...(spki ? { publicKeySpki: arrayBufferToBase64Url(spki) } : {}),
    ...(typeof alg === 'number' ? { publicKeyAlg: alg } : {}),
    transports,
  };
}

export interface ServerAuthenticationOptions {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: UserVerificationRequirement;
  allowCredentials: Array<{ id: string; type: 'public-key'; transports?: string[] }>;
}

export async function verifyBrowserBiometricAssertion(
  options: ServerAuthenticationOptions
): Promise<{
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}> {
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(options.challenge),
      rpId: options.rpId,
      timeout: options.timeout,
      userVerification: options.userVerification,
      allowCredentials: options.allowCredentials.map((c) => ({
        id: base64UrlToUint8Array(c.id),
        type: 'public-key',
        transports: c.transports as AuthenticatorTransport[] | undefined,
      })),
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Fingerprint / biometric verification was cancelled.');
  }

  const response = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: arrayBufferToBase64Url(assertion.rawId),
    clientDataJSON: arrayBufferToBase64Url(response.clientDataJSON),
    authenticatorData: arrayBufferToBase64Url(response.authenticatorData),
    signature: arrayBufferToBase64Url(response.signature),
  };
}

export function formatWebAuthnBrowserError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (/NotAllowedError|Permissions policy|publickey-credentials/i.test(raw)) {
    return 'Browser or embedded preview frame blocked hardware biometric prompt (NotAllowedError). Open the standalone app URL in a full browser tab to register your device fingerprint/Face ID, or verify with your TOTP Authenticator code below.';
  }
  if (/SecurityError/i.test(raw)) {
    return 'SecurityError: Domain mismatch in embedded frame. Open the app directly in a full tab to run WebAuthn fingerprint verification.';
  }
  return err instanceof Error ? err.message : 'Biometric verification failed.';
}
