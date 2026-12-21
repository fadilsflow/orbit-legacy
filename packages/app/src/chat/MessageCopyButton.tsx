import { Button } from '@orbit/ui/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@orbit/ui/components/ui/tooltip';
import { CheckIcon, CopyIcon } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';

// Adapted from T3 Code. See third-party-licenses/t3code.txt.
export const MessageCopyButton = memo(function MessageCopyButton({
  text,
  label: idleLabel = 'Copy message',
}: {
  text: string;
  label?: string;
}) {
  const [result, setResult] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setResult('Copied');
    } catch {
      setResult('Could not copy');
    }
    timer.current = setTimeout(() => setResult(''), 2_000);
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={idleLabel}
          onClick={() => void copy()}
          type="button"
          size="icon-xs"
          variant="ghost"
          className="text-muted-foreground"
        >
          {result === 'Copied' ? (
            <CheckIcon className="size-3 text-primary" />
          ) : (
            <CopyIcon className="size-3" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{result || idleLabel}</TooltipContent>
      <span
        role="status"
        className={
          result === 'Could not copy' ? 'text-xs text-destructive' : 'sr-only'
        }
      >
        {result}
      </span>
    </Tooltip>
  );
});
