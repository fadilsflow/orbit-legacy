import { Children, isValidElement, type ReactNode } from 'react';

const CODE_FENCE_LANGUAGE_REGEX = /(?:^|\s)language-([^\s]+)/;

/** The fence's own language, which the block's label names. */
export function extractFenceLanguage(className: string | undefined): string {
  const match = className?.match(CODE_FENCE_LANGUAGE_REGEX);
  return match?.[1] ?? 'text';
}

const FENCE_TITLE_ATTR_REGEX =
  /(?:^|\s)(?:title|file(?:name)?)=(?:"(?!\s*")([^"]+)"|'(?!\s*')([^']+)'|([^\s"']\S*))/i;
const FENCE_FILENAME_TOKEN_REGEX =
  /^(?:\/|(?:\.{1,2}\/)*)[\p{L}\p{N}_@][\p{L}\p{M}\p{N}_@./-]*\.[A-Za-z0-9]+$/u;
// Only when no ordinary file name is present, so a word like `.NET` cannot hide `app.cs`.
const FENCE_DOTFILE_TOKEN_REGEX =
  /^(?:\/|(?:\.{1,2}\/)*)\.[\p{L}][\p{L}\p{M}\p{N}_.-]*$/u;

export function extractFenceTitle(meta: string | undefined): string | null {
  if (!meta) return null;
  const attrMatch = FENCE_TITLE_ATTR_REGEX.exec(meta);
  const attrTitle = attrMatch?.[1] ?? attrMatch?.[2] ?? attrMatch?.[3];
  if (attrTitle) return attrTitle;
  const tokens = meta.split(/\s+/);
  return (
    tokens.find((candidate) => FENCE_FILENAME_TOKEN_REGEX.test(candidate)) ??
    tokens.find((candidate) => FENCE_DOTFILE_TOKEN_REGEX.test(candidate)) ??
    null
  );
}

export function extractPreCodeMeta(node: unknown): string | undefined {
  const children = (
    node as
      | {
          children?: Array<{
            type?: string;
            tagName?: string;
            data?: { meta?: unknown };
            properties?: { dataCodeMeta?: unknown };
          }>;
        }
      | undefined
  )?.children;
  const codeNode = children?.find(
    (child) => child?.type === 'element' && child.tagName === 'code',
  );
  const meta = codeNode?.properties?.dataCodeMeta ?? codeNode?.data?.meta;
  return typeof meta === 'string' && meta.trim().length > 0
    ? meta.trim()
    : undefined;
}

// Raw HTML code breaks its lines with <br>; only code blocks pass "\n" for it.
function nodeToPlainText(node: ReactNode, brText = ''): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map((child) => nodeToPlainText(child, brText)).join('');
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return node.type === 'br'
      ? brText
      : nodeToPlainText(node.props.children, brText);
  }
  return '';
}

export function extractCodeBlock(
  children: ReactNode,
): { className: string | undefined; code: string } | null {
  const childNodes = Children.toArray(children);
  if (childNodes.length !== 1) {
    return null;
  }

  const onlyChild = childNodes[0];
  if (
    !isValidElement<{
      className?: string;
      children?: ReactNode;
      node?: { tagName?: string };
    }>(onlyChild)
  ) {
    return null;
  }
  // With a custom `code` component the child's type is that component, not
  // the "code" tag — the hast node the renderer passes still names it.
  if (onlyChild.type !== 'code' && onlyChild.props.node?.tagName !== 'code') {
    return null;
  }

  return {
    className: onlyChild.props.className,
    code: nodeToPlainText(onlyChild.props.children, '\n'),
  };
}
