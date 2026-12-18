import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { initials, type Workspace } from './types';
import './WorkspaceSwitcher.css';

type Props = {
  items: Workspace[];
  current?: Workspace;
  select: (id: string) => void;
  create: () => void;
};

export function WorkspaceSwitcher({ items, current, select, create }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const expanded = open && items.length > 0;

  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    const options = list.current?.querySelectorAll('button');
    options?.[Math.max(0, items.findIndex(item => item.id === current?.id))]?.focus();
    return () => document.removeEventListener('pointerdown', outside);
  }, [expanded, current?.id, items]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }

  return <div className="workspace-switch" ref={root}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (event.key === 'Escape' && expanded) { close(); return; }
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || !items.length) return;
      event.preventDefault();
      if (!expanded) { setOpen(true); return; }
      const options = Array.from(list.current?.querySelectorAll('button') ?? []);
      const index = options.indexOf(event.target as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : (index + (event.key === 'ArrowUp' ? -1 : 1) + options.length) % options.length;
      options[next]?.focus();
    }}>
    <button className="workspace-trigger" ref={trigger} aria-expanded={expanded}
      aria-label={current ? 'Workspace: ' + current.name : 'Create workspace'}
      title={current?.name} onClick={() => items.length ? setOpen(!open) : create()}>
      <span className="workspace-icon">{current ? initials(current.name) : 'IT'}</span>
      <span className="workspace-name">{current?.name || 'Create workspace'}</span>
      {!!items.length && <ChevronDown size={16} />}
    </button>
    {expanded && <div className="workspace-options" role="group" aria-label="Workspaces" ref={list}>
      {items.map(item => <button key={item.id} aria-current={item.id === current?.id}
        onClick={() => { select(item.id); close(); }}>
        <span className="workspace-icon" aria-hidden="true">{initials(item.name)}</span>
        <span>{item.name}</span>
        {item.id === current?.id && <Check size={16} />}
      </button>)}
    </div>}
    <button className="icon-button" aria-label="New workspace" title="New workspace"
      onClick={() => { setOpen(false); create(); }}><Plus size={17} /></button>
  </div>;
}
