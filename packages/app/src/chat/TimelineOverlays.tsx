import { Button } from '@orbit/ui/components/ui/button';
import { ChevronDownIcon } from 'lucide-react';

// Adapted from T3 Code. See third-party-licenses/t3code.txt.
export function ScrollToEndButton({
  onScrollToEnd,
}: {
  onScrollToEnd: () => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-1 z-10 flex justify-center">
      <Button
        type="button"
        onPointerDown={(event) => event.preventDefault()}
        onClick={onScrollToEnd}
        className="pointer-events-auto shadow-sm"
        size="sm"
        variant="outline"
      >
        <ChevronDownIcon data-icon="inline-start" />
        Scroll to end
      </Button>
    </div>
  );
}
