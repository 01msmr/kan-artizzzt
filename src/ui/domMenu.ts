import { activate, type MenuItem, type MenuPart } from './menuModel';

/** Dieselben Einträge als Buttons auf der Seite (Desktop/iPad, außerhalb von XR). */
export class DomMenu {
  private box: HTMLElement;
  private lastKey = '';
  private items: readonly MenuItem[] = [];

  constructor(parent: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'menu-dom';
    this.box.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('button[data-id]') as HTMLElement | null;
      if (!el) return;
      const item = this.items.find((i) => i.id === el.dataset.id);
      if (item) activate(item, (el.dataset.part as MenuPart | undefined) ?? 'main');
    });
    parent.appendChild(this.box);
  }

  set visible(v: boolean) { this.box.style.display = v ? '' : 'none'; }

  update(items: readonly MenuItem[]): void {
    this.items = items;
    const key = JSON.stringify(items.map((i) => [i.id, (i as { label: string }).label, (i as { value?: unknown }).value, (i as { enabled?: boolean }).enabled]));
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.box.innerHTML = '';
    const add = (id: string, text: string, opts: { part?: MenuPart; disabled?: boolean; on?: boolean } = {}) => {
      const b = document.createElement('button');
      b.dataset.id = id; if (opts.part) b.dataset.part = opts.part;
      b.textContent = text; b.disabled = !!opts.disabled;
      if (opts.on) b.classList.add('on');
      this.box.appendChild(b);
    };
    for (const it of items) {
      if (it.kind === 'button') add(it.id, it.label, { disabled: it.enabled === false });
      else if (it.kind === 'toggle') add(it.id, `${it.label}: ${it.value ? 'an' : 'aus'}`, { on: it.value });
      else if (it.kind === 'cycle') add(it.id, `${it.label}: ${it.value}`);
      else { add(it.id, '−', { part: 'minus' }); const l = document.createElement('span'); l.textContent = `${it.label} ${it.value}`; this.box.appendChild(l); add(it.id, '+', { part: 'plus' }); }
    }
  }
}
