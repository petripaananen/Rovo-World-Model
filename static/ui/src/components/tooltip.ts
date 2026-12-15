/**
 * Reusable Tooltip, Date, Lozenge & Avatar Utilities (`static/ui/src/components/tooltip.ts`)
 *
 * Implements Atlassian Design System (ADS) helpers:
 * 1. `renderInfoTooltip(title, explanation, mathFormula)`: Renders a clean ADS `?` badge that reveals
 *    technical math/formulas on hover without cluttering the primary Jira view.
 * 2. `formatFriendlyDate(isoDate)`: Converts `2026-12-14` -> `Dec 14, 2026`.
 * 3. `renderJiraStatusLozenge(status)`: Renders an authentic rectangular Jira lozenge (`TO DO`, `IN PROGRESS`, `DONE`, `AT RISK`).
 * 4. `getInitials(name)`: Extracts 2-letter avatar initials (e.g. `PP`, `MC`).
 */

import { CausalNode, NodeSimulationStats } from '../../../../src/engine/types';

export function escapeHtmlText(str: string | undefined | null): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHexColor(
  color: string | undefined | null,
  fallback = '#0284C7'
): string {
  const trimmed = String(color ?? '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

export function formatFriendlyDate(
  isoDate: string | undefined | null,
  includeYear = false
): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return escapeHtmlText(String(isoDate ?? 'N/A'));
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const monthName = months[(m - 1) % 12] ?? 'Nov';
  return includeYear ? `${monthName} ${d}, ${y}` : `${monthName} ${d}`;
}

export function getInitials(name: string | undefined | null): string {
  if (!name || name.toLowerCase() === 'unassigned') return 'UA';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function renderJiraStatusLozenge(status: string | undefined | null): string {
  const safeStatus = String(status || 'To Do');
  const lower = safeStatus.toLowerCase();
  if (lower === 'done' || lower === 'completed') {
    return `<span class="jira-lozenge jira-lozenge-done">DONE</span>`;
  }
  if (lower.includes('risk') || lower.includes('block') || lower === 'off track') {
    return `<span class="jira-lozenge jira-lozenge-danger">${escapeHtmlText(safeStatus.toUpperCase())}</span>`;
  }
  if (lower.includes('progress')) {
    return `<span class="jira-lozenge jira-lozenge-inprogress">IN PROGRESS</span>`;
  }
  return `<span class="jira-lozenge jira-lozenge-todo">TO DO</span>`;
}

export function renderInfoTooltip(
  title: string,
  explanation: string,
  mathFormula?: string
): string {
  return `
    <span class="info-tooltip-wrap">
      <button type="button" class="info-badge" aria-label="More info: ${escapeHtmlText(title)}" aria-expanded="false">?</button>
      <span class="info-popover" role="tooltip">
        <strong class="info-popover-title">${escapeHtmlText(title)}</strong>
        <span class="info-popover-body">${escapeHtmlText(explanation)}</span>
        ${
          mathFormula
            ? `<code class="info-popover-math">📐 ${escapeHtmlText(mathFormula)}</code>`
            : ''
        }
      </span>
    </span>
  `;
}

export function resolveSubtaskProgress(
  node: CausalNode,
  stat?: NodeSimulationStats,
  temporalState?: 'Done' | 'In Progress' | 'At Risk / Blocked' | 'Scheduled'
): { doneSub: number; totalSub: number; progPct: number } {
  const totalSub =
    node.subtaskTotalCount ??
    Math.max(3, Math.min(8, Math.round(node.baseEstimateDays || 4)));

  if (
    temporalState === 'Done' ||
    (!temporalState && node.status.toLowerCase() === 'done')
  ) {
    if (
      typeof node.subtaskDoneCount === 'number' &&
      typeof node.subtaskTotalCount === 'number' &&
      node.subtaskTotalCount > 0
    ) {
      const doneSub = Math.min(totalSub, Math.max(0, node.subtaskDoneCount));
      const progPct = Math.round((doneSub / totalSub) * 100);
      return { doneSub, totalSub, progPct };
    }
    return { doneSub: totalSub, totalSub, progPct: 100 };
  }

  if (
    typeof node.subtaskDoneCount === 'number' &&
    typeof node.subtaskTotalCount === 'number' &&
    node.subtaskTotalCount > 0
  ) {
    const doneSub = Math.min(totalSub, Math.max(0, node.subtaskDoneCount));
    const progPct = Math.round((doneSub / totalSub) * 100);
    return { doneSub, totalSub, progPct };
  }

  let rawPct =
    node.subtaskProgressPct ??
    stat?.completionStepPct ??
    (temporalState === 'In Progress'
      ? 50
      : temporalState === 'At Risk / Blocked'
        ? 40
        : 0);
  if (temporalState === 'In Progress' && rawPct === 0) rawPct = 50;
  if (temporalState === 'At Risk / Blocked' && rawPct === 0) rawPct = 40;

  const progPct = Math.max(0, Math.min(100, Math.round(rawPct)));
  const doneSub =
    progPct >= 100
      ? totalSub
      : progPct <= 0
        ? 0
        : Math.min(totalSub - 1, Math.max(1, Math.round((progPct / 100) * totalSub)));

  return { doneSub, totalSub, progPct };
}

export type DraggablePanelId = 'left-rail' | 'dag' | 'scrubber' | 'scenario';

/**
 * Renders a prominent top-corner Drag & Drop grip badge (`⠿⇄`) so users immediately
 * notice that cockpit panels can be dragged or clicked to swap layout positions.
 */
export function renderDragHandleBadge(
  panelId: DraggablePanelId,
  panelLabel: string,
  isDark = false
): string {
  return `
    <button
      type="button"
      class="panel-drag-handle ${isDark ? 'panel-drag-handle-dark' : ''}"
      draggable="true"
      data-drag-panel="${escapeHtmlText(panelId)}"
      title="Drag &amp; Drop to move ${escapeHtmlText(panelLabel)} (or click to swap panel position)"
      aria-label="Drag and drop ${escapeHtmlText(panelLabel)}"
    >
      <svg class="drag-grip-svg" width="12" height="14" viewBox="0 0 12 14" aria-hidden="true">
        <circle cx="3.5" cy="3" r="1.35" fill="currentColor" />
        <circle cx="8.5" cy="3" r="1.35" fill="currentColor" />
        <circle cx="3.5" cy="7" r="1.35" fill="currentColor" />
        <circle cx="8.5" cy="7" r="1.35" fill="currentColor" />
        <circle cx="3.5" cy="11" r="1.35" fill="currentColor" />
        <circle cx="8.5" cy="11" r="1.35" fill="currentColor" />
      </svg>
      <span class="drag-grip-arrow">⇄</span>
    </button>
  `;
}
