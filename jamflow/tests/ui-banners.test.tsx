import { Fragment, h } from 'preact';
import type { ComponentChild, VNode } from 'preact';
import { describe, expect, it, vi } from 'vitest';
import { StatusBanners } from '../src/ui/components/StatusBanners';

function walk(node: ComponentChild, visit: (vnode: VNode) => void): void {
  if (node == null || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit));
    return;
  }
  if (typeof node === 'string' || typeof node === 'number') return;

  if (node.type === Fragment) {
    walk(node.props.children, visit);
    return;
  }

  if (typeof node.type === 'function') {
    walk(node.type(node.props), visit);
    return;
  }

  visit(node);
  walk(node.props.children, visit);
}

function textContent(node: ComponentChild): string {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(textContent).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (node.type === Fragment) return textContent(node.props.children);
  if (typeof node.type === 'function') return textContent(node.type(node.props));
  return textContent(node.props.children);
}

function countByClass(node: ComponentChild, className: string): number {
  let count = 0;
  walk(node, (vnode) => {
    const classes = String(vnode.props.class ?? '').split(/\s+/);
    if (classes.includes(className)) count += 1;
  });
  return count;
}

function renderStatusBanners(
  props: Partial<Parameters<typeof StatusBanners>[0]> = {},
) {
  return (
    <StatusBanners
      seedState="ready"
      onboardingDismissed={true}
      orphanCount={0}
      onRemoveSeed={vi.fn()}
      onDismissOnboarding={vi.fn()}
      onCleanOrphans={vi.fn()}
      {...props}
    />
  );
}

describe('StatusBanners', () => {
  it('does not render onboarding while seed setup is missing', () => {
    const tree = renderStatusBanners({
      seedState: 'missing',
      onboardingDismissed: false,
      orphanCount: 1,
    });

    expect(textContent(tree)).toContain('플러그인 사용이 처음이신가요?');
    expect(textContent(tree)).not.toContain('JamFlow으로 화살표를 빠르게 그려보세요');
    expect(textContent(tree)).not.toContain('연결이 끊어진 화살표');
    expect(countByClass(tree, 'banner')).toBe(1);
  });

  it('renders no banners when seed is ready and there are no orphaned arrows', () => {
    const tree = renderStatusBanners();

    expect(textContent(tree)).toBe('');
    expect(countByClass(tree, 'banner')).toBe(0);
  });

  it('renders one cleanup banner when seed is ready and an orphaned arrow exists', () => {
    const tree = renderStatusBanners({ orphanCount: 1 });

    expect(textContent(tree)).toContain('연결이 끊어진 화살표에 남은 라벨 1개가 있어요');
    expect(countByClass(tree, 'banner')).toBe(1);
  });
});
