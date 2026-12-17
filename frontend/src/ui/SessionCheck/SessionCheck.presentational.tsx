import type { useSessionCheck } from '../../hooks/useSessionCheck';
import { Button } from '../Controls/Controls.presentational';

export function SessionCheck({
  verification,
  retry,
}: ReturnType<typeof useSessionCheck>) {
  if (verification === 'checking')
    return <div role="status">Checking your editor session…</div>;
  if (verification !== 'unavailable') return null;
  return (
    <div role="alert">
      <p>
        We couldn’t verify your session. You can keep editing. Publishing is
        paused until you reconnect.
      </p>
      <Button type="button" variant="secondary" onClick={() => void retry()}>
        Retry session check
      </Button>
    </div>
  );
}
