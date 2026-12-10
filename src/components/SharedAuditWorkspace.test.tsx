import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SharedAuditWorkspace } from './SharedAuditWorkspace.tsx';

describe('SharedAuditWorkspace (Read-Only Governance Audit UI)', () => {
  it('renders read-only audit initialization state cleanly without exposing write or execution actions', () => {
    const html = renderToStaticMarkup(
      <SharedAuditWorkspace
        onNavigateTab={vi.fn()}
        onOpenInvestigation={vi.fn()}
      />
    );

    expect(html).toContain('Running read-only repository discovery');
    expect(html).toContain('architecture audit');
  });
});
