import { useEffect, useId, useRef, type RefObject } from 'react';
import { drawBranchArt, type ArtLayout, type Box } from './lib/branch-art';

// 組み枝と光の線の装飾（FR-050、DTP-UI-010〜022）。
// 容器の中の目印（data-art・data-art-card）の位置を測り、大きさや並びが変わったときだけ描き直す。
// 形は名前から決めた種で決まるので、描き直しても見た目は変わらない。

export function BranchTree({ container, remoteActive, localActive }: { container: RefObject<HTMLElement | null>; remoteActive: boolean; localActive: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const prefix = `kumie-art${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    const root = container.current;
    const target = svg.current;
    if (!root || !target) return;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const base = root.getBoundingClientRect();
      const box = (node: Element | null): Box | null => {
        if (!node) return null;
        const r = node.getBoundingClientRect();
        return { x: r.left - base.left + root.scrollLeft, y: r.top - base.top + root.scrollTop, w: r.width, h: r.height };
      };
      const part = (name: string) => box(root.querySelector(`[data-art="${name}"]`));
      const cards = (side: string) =>
        [...root.querySelectorAll(`[data-art-card="${side}"]`)].map((node) => ({ key: `${side}:${node.getAttribute('data-art-key') ?? ''}`, box: box(node)! }));
      const trunk = part('trunk'),
        band = part('band'),
        remote = part('remote'),
        local = part('local');
      if (!trunk || !band || !remote || !local) return;
      const layout: ArtLayout = {
        width: root.scrollWidth,
        height: root.scrollHeight,
        trunk,
        band,
        remote,
        local,
        remoteBoard: part('remote-board'),
        localBoard: part('local-board'),
        remoteActive,
        localActive,
        remoteCards: cards('remote'),
        localCards: cards('local'),
      };
      drawBranchArt(target, layout, prefix);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };

    // 欄やカードの大きさが変わったとき（画面の幅、カードの増減で並びが変わったとき）
    const resize = new ResizeObserver(schedule);
    const watch = () => {
      resize.disconnect();
      resize.observe(root);
      root.querySelectorAll('[data-art], [data-art-card]').forEach((n) => resize.observe(n));
    };
    // カードの増減（装飾の SVG 自身の書き換えは無視する）
    const mutation = new MutationObserver((records) => {
      if (records.every((r) => target.contains(r.target))) return;
      watch();
      schedule();
    });
    mutation.observe(root, { childList: true, subtree: true });
    watch();
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
    };
  }, [container, prefix, remoteActive, localActive]);

  return <svg ref={svg} aria-hidden="true" className="pointer-events-none absolute left-0 top-0 z-0 overflow-visible" data-testid="branch-tree" />;
}
