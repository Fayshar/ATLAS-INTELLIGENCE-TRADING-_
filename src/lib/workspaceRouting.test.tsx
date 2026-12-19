import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  TAB_TO_SLUG,
  WORKSPACE_CHORDS,
  formatWorkspaceDocumentTitle,
  parseTabFromHash,
  resolveChordTab,
  tabToHash,
} from './workspaceRouting';
import {
  WorkspaceErrorBoundary,
  WorkspaceLoadingState,
} from '../components/WorkspaceBoundary';
import { CommandPaletteModal } from '../components/CommandPaletteModal';
import { KeyboardShortcutsModal } from '../components/KeyboardShortcutsModal';
import { INITIAL_ASSETS } from '../data/mockMarketData';
import type { DeskTab } from '../types/atlas';

describe('Workspace Routing, Fault Isolation & Keyboard UX', () => {
  it('round-trips every DeskTab through URL hash slugs cleanly', () => {
    const tabs = Object.keys(TAB_TO_SLUG) as DeskTab[];
    expect(tabs).toHaveLength(23);
    expect(new Set(Object.values(TAB_TO_SLUG)).size).toBe(23);

    for (const tab of tabs) {
      const hash = tabToHash(tab);
      expect(hash.startsWith('#')).toBe(true);
      expect(parseTabFromHash(hash)).toBe(tab);
    }

    expect(parseTabFromHash('#/Execution-Desk?view=1')).toBe('EXECUTION_DESK');
    expect(parseTabFromHash('#RISK_CAPITAL')).toBe('RISK_CAPITAL');
    expect(parseTabFromHash('#non-existent-workspace')).toBeNull();
    expect(parseTabFromHash('')).toBeNull();
  });

  it('resolves unique g+<key> workspace chords and formats contextual document titles', () => {
    const keys = WORKSPACE_CHORDS.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(resolveChordTab('e')).toBe('EXECUTION_DESK');
    expect(resolveChordTab('R')).toBe('RISK_CAPITAL');
    expect(resolveChordTab('z')).toBeNull();

    expect(formatWorkspaceDocumentTitle('COMMAND_CENTRE', 'BTC/USD')).toBe(
      'Command Centre · BTC/USD — ATLAS'
    );
    expect(formatWorkspaceDocumentTitle('AUDIT_GOVERNANCE')).toBe(
      'Audit & Compliance — ATLAS Command Centre'
    );
  });

  it('renders WorkspaceLoadingState and WorkspaceErrorBoundary children cleanly', () => {
    const loadingHtml = renderToStaticMarkup(<WorkspaceLoadingState label="Execution Desk" />);
    expect(loadingHtml).toContain('role="status"');
    expect(loadingHtml).toContain('Loading Execution Desk');

    const safeHtml = renderToStaticMarkup(
      <WorkspaceErrorBoundary
        resetKey="EXECUTION_DESK"
        workspaceLabel="Execution Desk"
        onReturnCommandCentre={vi.fn()}
      >
        <div>Healthy Workspace Child</div>
      </WorkspaceErrorBoundary>
    );
    expect(safeHtml).toContain('Healthy Workspace Child');
  });

  it('renders CommandPaletteModal with combobox/listbox accessibility and KeyboardShortcutsModal', () => {
    const paletteHtml = renderToStaticMarkup(
      <CommandPaletteModal
        open={true}
        onClose={vi.fn()}
        activeTab="COMMAND_CENTRE"
        onSelectTab={vi.fn()}
        onOpenInvestigation={vi.fn()}
        onOpenShortcuts={vi.fn()}
        assets={INITIAL_ASSETS}
        onSelectAsset={vi.fn()}
      />
    );
    expect(paletteHtml).toContain('role="combobox"');
    expect(paletteHtml).toContain('role="listbox"');
    expect(paletteHtml).toContain('Workspaces in Workflow Order (23)');
    expect(paletteHtml).toContain('View Keyboard Shortcuts');

    const shortcutsHtml = renderToStaticMarkup(
      <KeyboardShortcutsModal
        open={true}
        onClose={vi.fn()}
        onSelectTab={vi.fn()}
      />
    );
    expect(shortcutsHtml).toContain('Operator Keyboard Navigation');
    expect(shortcutsHtml).toContain('Go-To Workspace Chords');
    expect(shortcutsHtml).toContain('Ctrl / Cmd + K');
  });
});
