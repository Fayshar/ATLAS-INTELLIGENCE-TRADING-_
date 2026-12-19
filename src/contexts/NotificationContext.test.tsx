import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext.tsx';
import {
  DEFAULT_NOTIFICATION_PREFS,
  NotificationProvider,
  useOptionalNotifications,
} from './NotificationContext.tsx';
import { IntelligenceCopilotDrawer } from '../components/IntelligenceCopilotDrawer.tsx';
import { NotificationBox } from '../components/NotificationBox.tsx';

const ProbeChild: React.FC = () => {
  const ctx = useOptionalNotifications();
  return (
    <div data-testid="probe">
      <span>unread:{ctx?.unreadCount ?? -1}</span>
      <span>toasts:{ctx?.toasts.length ?? -1}</span>
      <span>push:{String(ctx?.preferences.browserPushEnabled)}</span>
      <span>toastEnabled:{String(ctx?.preferences.toastEnabled)}</span>
    </div>
  );
};

describe('NotificationProvider, NotificationBox & IntelligenceCopilotDrawer', () => {
  it('defaults to silent in-box delivery with no screen popups', () => {
    expect(DEFAULT_NOTIFICATION_PREFS.toastEnabled).toBe(false);
    expect(DEFAULT_NOTIFICATION_PREFS.browserPushEnabled).toBe(false);
  });

  it('renders anchored NotificationBox cleanly without popups', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <NotificationProvider>
          <ProbeChild />
          <NotificationBox onNavigateTab={() => {}} onInspectWithCopilot={() => {}} />
          <IntelligenceCopilotDrawer
            open={true}
            launchContext={{ mode: 'SYSTEM_BRIEF', symbol: 'BTC/USD' }}
            defaultSymbol="BTC/USD"
            onClose={() => {}}
            onNavigateTab={() => {}}
          />
        </NotificationProvider>
      </AuthProvider>
    );

    expect(html).toContain('unread:0');
    expect(html).toContain('toastEnabled:false');
    expect(html).toContain('push:false');
    expect(html).toContain('Notification Box');
    expect(html).toContain('In-Box Only · No Screen Popups');
    expect(html).toContain('<table');
    expect(html).toContain('Event &amp; Details');
    expect(html).toContain('Severity');
    expect(html).toContain('Notification Box is empty');
    expect(html).toContain('ATLAS Intelligence Copilot');
  });
});
