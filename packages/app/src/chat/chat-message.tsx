import { memo } from 'react';
import type { Components } from 'react-markdown';
import Markdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import { MarkdownCodeBlock } from './MarkdownCodeBlock';
import {
  extractCodeBlock,
  extractFenceLanguage,
  extractFenceTitle,
  extractPreCodeMeta,
} from './MarkdownCodeBlock.logic';
import { MessageCopyButton } from './MessageCopyButton';
import './chat.css';

const components: Components = {
  pre({ children, node }) {
    const block = extractCodeBlock(children);
    if (!block) return <pre>{children}</pre>;
    return (
      <MarkdownCodeBlock
        code={block.code}
        language={extractFenceLanguage(block.className)}
        fenceTitle={extractFenceTitle(extractPreCodeMeta(node))}
      >
        {children}
      </MarkdownCodeBlock>
    );
  },
  table({ children, node: _node, ...props }) {
    return (
      <div className="my-3 overflow-x-auto">
        <table {...props}>{children}</table>
      </div>
    );
  },
  // Model output can contain private local paths and untrusted URLs. Display them
  // without navigating the privileged renderer or loading external resources.
  a({ children, href }) {
    return (
      <span
        title={href}
        className="underline decoration-dotted underline-offset-2"
      >
        {children}
      </span>
    );
  },
  img({ alt }) {
    return alt ? <span className="italic">{alt}</span> : null;
  },
};

export const ChatMessage = memo(function ChatMessage({
  role,
  text,
  streaming = false,
}: {
  role: 'assistant' | 'user';
  text: string;
  streaming?: boolean;
}) {
  if (role === 'user') {
    return (
      <article className="ml-auto min-w-0 max-w-[88%] rounded-xl rounded-br-sm bg-accent px-3.5 py-2.5 text-accent-foreground sm:max-w-[78%]">
        <h3 className="sr-only">You</h3>
        <p
          dir="auto"
          className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap"
        >
          {text}
        </p>
      </article>
    );
  }

  return (
    <article className="min-w-0">
      <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
        Codex
      </h3>
      <div
        dir="auto"
        className="chat-prose text-sm leading-relaxed wrap-anywhere"
      >
        <Markdown
          skipHtml
          components={components}
          remarkPlugins={[remarkGfm]}
          rehypePlugins={streaming ? [] : [rehypeHighlight]}
        >
          {text}
        </Markdown>
      </div>
      {!streaming && (
        <div className="mt-1 flex items-center gap-1">
          <MessageCopyButton text={text} />
        </div>
      )}
    </article>
  );
});
