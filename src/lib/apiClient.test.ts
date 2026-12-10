import { describe, expect, it, vi } from 'vitest';
import { closeWebSocketSafely } from './apiClient';

describe('closeWebSocketSafely', () => {
  it('defers close until onopen when socket is CONNECTING (readyState = 0)', () => {
    const closeMock = vi.fn();
    const sendMock = vi.fn();
    const fakeWs = {
      readyState: 0,
      onopen: null as (() => void) | null,
      onerror: null as (() => void) | null,
      onmessage: vi.fn(),
      onclose: vi.fn(),
      close: closeMock,
      send: sendMock,
    } as unknown as WebSocket;

    closeWebSocketSafely(fakeWs, (ws) => {
      ws.send(JSON.stringify({ type: 'UNSUBSCRIBE_STREAM' }));
    });

    expect(closeMock).not.toHaveBeenCalled();
    expect(fakeWs.onmessage).toBeNull();
    expect(fakeWs.onclose).toBeNull();

    // Simulate handshake completion
    fakeWs.onopen?.(new Event('open'));
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it('invokes cleanup callback and closes immediately when socket is OPEN (readyState = 1)', () => {
    const closeMock = vi.fn();
    const sendMock = vi.fn();
    const fakeWs = {
      readyState: 1,
      close: closeMock,
      send: sendMock,
    } as unknown as WebSocket;

    closeWebSocketSafely(fakeWs, (ws) => {
      ws.send(JSON.stringify({ type: 'UNSUBSCRIBE_STREAM' }));
    });

    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it('no-ops cleanly on null or already closed sockets', () => {
    const closeMock = vi.fn();
    closeWebSocketSafely(null);
    closeWebSocketSafely({ readyState: 3, close: closeMock } as unknown as WebSocket);
    expect(closeMock).not.toHaveBeenCalled();
  });
});
