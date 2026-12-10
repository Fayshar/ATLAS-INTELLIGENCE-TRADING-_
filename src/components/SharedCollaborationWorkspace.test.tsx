import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../contexts/AuthContext.tsx';
import { COLLAB_FORBIDDEN_PRIVILEGES } from '../domain/sharedCollaboration.ts';
import { SharedCollaborationWorkspace } from './SharedCollaborationWorkspace.tsx';

describe('SharedCollaborationWorkspace (EADI-11 UI)', () => {
  it('renders authentication gate cleanly when operator is signed out without leaking execution controls', () => {
    const html = renderToStaticMarkup(
      <AuthProvider>
        <SharedCollaborationWorkspace
          currentTab="SHARED_COLLAB"
          selectedInstrument="BTC/USD"
          selectedTimeframe="15M"
          onNavigateTab={vi.fn()}
          onSyncNavigationContext={vi.fn()}
          onOpenInvestigation={vi.fn()}
        />
      </AuthProvider>
    );

    expect(html).toContain('EADI-11 SHARED SCREENS');
    expect(html).toContain('Authentication Required for Live Collaboration Rooms');
    expect(html).toContain('zero execution or capital privileges');
    expect(html).toContain('Sign In to Enter Collaboration Workspace');
    for (const forbidden of COLLAB_FORBIDDEN_PRIVILEGES) {
      expect(html).not.toContain(`>${forbidden}<`);
    }
  });
});
