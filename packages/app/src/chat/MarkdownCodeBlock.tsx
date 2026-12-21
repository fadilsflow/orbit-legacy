import { Button } from '@orbit/ui/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@orbit/ui/components/ui/tooltip';
import { WrapTextIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { MessageCopyButton } from './MessageCopyButton';

// Adapted from T3 Code. See third-party-licenses/t3code.txt.
export function MarkdownCodeBlock({
  code,
  language,
  fenceTitle,
  children,
}: {
  code: string;
  language: string;
  fenceTitle: string | null;
  children: ReactNode;
}) {
  const [wrapped, setWrapped] = useState(false);
  const wrapLabel = 'Wrap code lines';

  return (
    <div
      dir="ltr"
      className="my-3 min-w-0 overflow-hidden rounded-lg border bg-card text-start"
      data-language={language}
    >
      <div className="flex min-w-0 items-center justify-between gap-2 border-b bg-muted/60 py-1 pr-1.5 pl-3 select-none">
        <span className="truncate font-mono text-xs text-muted-foreground">
          {fenceTitle ?? language}
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={wrapped ? 'secondary' : 'ghost'}
                size="icon-xs"
                aria-pressed={wrapped}
                onClick={() => setWrapped(!wrapped)}
                aria-label={wrapLabel}
              >
                <WrapTextIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{wrapLabel}</TooltipContent>
          </Tooltip>
          <MessageCopyButton label="Copy code" text={code.replace(/\n$/, '')} />
        </span>
      </div>
      <pre
        className={`chat-code overflow-x-auto p-3 font-mono text-xs leading-relaxed ${wrapped ? 'wrap-anywhere whitespace-pre-wrap' : ''}`}
      >
        {children}
      </pre>
    </div>
  );
}
