import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ResolveDialog from '../components/ResolveDialog';
import AiTriageCard from '../components/AiTriageCard';
import { ApiError } from '../api/client';

describe('ResolveDialog', () => {
  test('requires a meaningful note before calling the API', async () => {
    const onConfirm = vi.fn();
    render(<ResolveDialog incidentKey="INC-001" allAlertsCleared onConfirm={onConfirm} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText(/how was it resolved/i), 'ok');
    await userEvent.click(screen.getByRole('button', { name: /resolve incident/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 5 characters/);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test('sends the trimmed note', async () => {
    const onConfirm = vi.fn(async () => {});
    render(<ResolveDialog incidentKey="INC-001" allAlertsCleared onConfirm={onConfirm} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText(/how was it resolved/i), '  Rolled back v2.14.0  ');
    await userEvent.click(screen.getByRole('button', { name: /resolve incident/i }));
    expect(onConfirm).toHaveBeenCalledWith('Rolled back v2.14.0');
  });

  test('warns when alerts are still firing and shows server errors', async () => {
    const onConfirm = vi.fn(async () => {
      throw new ApiError(409, 'Cannot resolve an incident that is resolved');
    });
    render(<ResolveDialog incidentKey="INC-001" allAlertsCleared={false} onConfirm={onConfirm} onClose={() => {}} />);
    expect(screen.getByText(/still firing/i)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/how was it resolved/i), 'Restarted the pod');
    await userEvent.click(screen.getByRole('button', { name: /resolve incident/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Cannot resolve/);
  });
});

describe('AiTriageCard', () => {
  const ready = {
    status: 'ready',
    source: 'rules',
    summary: '2 unique alerts across payments-db',
    likelyCause: 'CPU saturation on payments-db',
    firstSteps: ['Check slow queries', 'Check traffic'],
    confidence: 'low',
    generatedAt: '2026-12-19T10:00:00Z',
    stale: true,
  };

  test('shows a waiting state while pending', () => {
    render(<AiTriageCard ai={{ status: 'pending' }} onRerun={() => {}} onFeedback={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent(/waiting for related alerts/i);
  });

  test('renders the result, labels its source and flags stale analysis', () => {
    render(<AiTriageCard ai={ready} onRerun={() => {}} onFeedback={() => {}} />);
    expect(screen.getByText('Rule-based')).toBeInTheDocument();
    expect(screen.getByText(/CPU saturation/)).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/new alerts arrived/i)).toBeInTheDocument();
    expect(screen.getByText(/verify before acting/i)).toBeInTheDocument();
  });

  test('feedback buttons report helpful / not helpful', async () => {
    const onFeedback = vi.fn();
    render(<AiTriageCard ai={{ ...ready, stale: false }} onRerun={() => {}} onFeedback={onFeedback} />);
    await userEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await userEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onFeedback.mock.calls).toEqual([[true], [false]]);
  });
});
