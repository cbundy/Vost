/**
 * A DOM for tests that run in Node, holding what `writeLegend` uses. It parses
 * the legend's markup and records every node taken out of its parent, which is
 * what a browser needs to lose a click or a tooltip.
 */
export class FakeNode {
  parentElement: FakeElement | null = null;
  /** Set once the node was taken out of a parent, even if put back. */
  detached = false;

  get nextSibling(): FakeNode | null {
    const siblings = this.parentElement?.childNodes;
    return siblings?.[siblings.indexOf(this) + 1] ?? null;
  }

  remove(): void {
    const parent = this.parentElement;
    if (!parent) return;
    parent.childNodes.splice(parent.childNodes.indexOf(this), 1);
    this.parentElement = null;
    this.detached = true;
  }
}

class FakeText extends FakeNode {
  constructor(readonly raw: string) {
    super();
  }
  get outerHTML(): string {
    return this.raw;
  }
}

export class FakeElement extends FakeNode {
  childNodes: FakeNode[] = [];

  constructor(
    readonly tag: string,
    public attrs: Record<string, string> = {},
  ) {
    super();
  }

  readonly ownerDocument = { createElement: (tag: string) => new FakeElement(tag) };

  get className(): string {
    return this.attrs.class ?? '';
  }
  set className(value: string) {
    this.attrs.class = value;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get innerHTML(): string {
    return this.childNodes.map((c) => (c as FakeElement).outerHTML).join('');
  }
  set innerHTML(html: string) {
    for (const child of [...this.childNodes]) child.remove();
    let open: FakeElement = this;
    for (const [token] of html.matchAll(/<[^>]*>|[^<]+/g)) {
      if (token.startsWith('</')) open = open.parentElement!;
      else if (token.startsWith('<')) {
        const [, tag, rest] = /^<(\w+)([^>]*)>$/.exec(token)!;
        const attrs = Object.fromEntries([...rest.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
        const el = new FakeElement(tag, attrs);
        open.insertBefore(el, null);
        open = el;
      } else open.insertBefore(new FakeText(token), null);
    }
  }
  get outerHTML(): string {
    const attrs = Object.entries(this.attrs).map(([k, v]) => ` ${k}="${v}"`).join('');
    return `<${this.tag}${attrs}>${this.innerHTML}</${this.tag}>`;
  }
  /** The text content. */
  get textContent(): string {
    return this.innerHTML.replace(/<[^>]*>/g, '');
  }

  insertBefore(node: FakeNode, before: FakeNode | null): void {
    node.remove();
    this.childNodes.splice(before ? this.childNodes.indexOf(before) : this.childNodes.length, 0, node);
    node.parentElement = this;
  }

  /** Only class selectors. */
  querySelector(selector: string): FakeElement | null {
    for (const child of this.childNodes) {
      if (!(child instanceof FakeElement)) continue;
      if (child.className.split(' ').includes(selector.slice(1))) return child;
      const found = child.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}
