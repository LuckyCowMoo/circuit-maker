import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Editor, ExportScope, PlaceKind } from '../editor/Editor';
import { KIND_LABEL } from '../editor/Editor';
import { componentBounds, INPUT_WARN, MAX_INPUTS, pinPos, rotatedSize } from '../model/geometry';
import { choosePropsBox, type ScreenBox } from './propsPlace';
import { isModifierOnly, keyBindLabel } from '../model/keys';
import { NOTE_BG } from '../model/shapes';
import { THEMES, toHex6, wireColors } from '../model/themes';
import { bundleInput, bundleOutput, canRotate, isGate, isRibbonPort, type Component } from '../model/types';
import { pickFile } from '../io/download';
import { FILE_EXTENSION } from '../io/format';
import formatGuide from '../../docs/CIRCUIT_FORMAT.md?raw';
import { Examples } from './Examples';
import { ComponentIcon, Icons } from './icons';
import { SideList } from './SideLists';
import { useEditor } from './useEditor';

type Panel = 'save' | 'open' | 'theme' | 'help' | 'live' | 'puzzles' | null;

const GCSE_GATES: PlaceKind[] = ['and', 'or', 'not'];
const FULL_GATES: PlaceKind[] = ['and', 'or', 'xor', 'buffer', 'not'];

const PLACE_GROUPS: PlaceKind[][] = [
  FULL_GATES,
  ['switch', 'button', 'timer', 'bulb', 'rgb'],
  ['marker', 'note', 'table', 'puzzles'],
  ['port', 'ribbon-port', 'box'],
];

function Btn(props: {
  title: string;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`tb-btn ${props.active ? 'active' : ''} ${props.className ?? ''}`}
      title={props.title}
      aria-label={props.title}
      aria-pressed={props.active}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

const Sep = () => <div className="tb-sep" />;

/** Click, then press a key to bind a switch or button. Escape cancels. */
function KeyBindField({
  value,
  mixed,
  onChange,
}: {
  value: string | null;
  mixed: boolean;
  onChange: (code: string | null) => void;
}) {
  const [listening, setListening] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setListening(false);
        return;
      }
      if (e.repeat || isModifierOnly(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      onChangeRef.current(e.code);
      setListening(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening]);
  const label = listening ? 'Press a key…' : mixed ? 'mixed' : value ? keyBindLabel(value) : 'None';
  return (
    <div className="props-group">
      <span className="props-label">Key</span>
      <button
        type="button"
        className={`chip key-bind ${listening ? 'active' : ''}`}
        title={value ? `Bound to ${keyBindLabel(value)}. Click to change.` : 'Click, then press a key to bind'}
        onClick={() => setListening((v) => !v)}
        onBlur={() => setListening(false)}
      >
        {label}
      </button>
      {(value || mixed) && !listening && (
        <button type="button" className="chip" title="Clear key binding" onClick={() => onChange(null)}>
          Clear
        </button>
      )}
    </div>
  );
}

function ColorField({
  label,
  value,
  onChange,
  grow,
}: {
  label: string;
  value: string;
  onChange: (c: string) => void;
  grow?: boolean;
}) {
  return (
    <label className={`color-field${grow ? ' grow' : ''}`} title={`${label} colour`}>
      <span className="swatch" style={{ background: value }} />
      <input type="color" value={toHex6(value)} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}

function formatSeconds(n: number): string {
  if (!Number.isFinite(n)) return '';
  return String(Math.round(n * 1000) / 1000);
}

/** A seconds field that can be cleared while typing. A blank field restores the previous value on blur. */
function TimingField({ label, value, onCommit }: { label: string; value: number; onCommit: (n: number) => void }) {
  const [text, setText] = useState(() => formatSeconds(value));
  const focused = useRef(false);
  const before = useRef(value);
  useEffect(() => {
    if (!focused.current) setText(formatSeconds(value));
  }, [value]);
  const finish = () => {
    focused.current = false;
    const trimmed = text.trim();
    const n = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(n)) {
      setText(formatSeconds(before.current));
      return;
    }
    if (n !== value) onCommit(n);
    setText(formatSeconds(n));
  };
  return (
    <label className="props-group">
      <span className="props-label">{label}</span>
      <input
        className="number-input"
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={text}
        onFocus={() => {
          focused.current = true;
          before.current = value;
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      <span className="props-label">s</span>
    </label>
  );
}

function Stepper({ value, mixed, onChange }: { value: number; mixed: boolean; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(mixed ? '' : String(value)), [value, mixed]);
  const commit = (s: string) => {
    const n = parseInt(s, 10);
    if (Number.isFinite(n)) onChange(n);
    else setText(String(value));
  };
  return (
    <div className="stepper">
      <button type="button" title="Fewer inputs" onClick={() => onChange(value - 1)} disabled={value <= 1}>
        -
      </button>
      <input
        type="number"
        min={1}
        max={MAX_INPUTS}
        value={text}
        placeholder="mixed"
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      <button type="button" title="More inputs" onClick={() => onChange(value + 1)} disabled={value >= MAX_INPUTS}>
        +
      </button>
    </div>
  );
}

const COUNT_ORDER = [
  'AND',
  'NAND',
  'OR',
  'NOR',
  'XOR',
  'XNOR',
  'Buffer',
  'NOT',
  'Switch',
  'Button',
  'Timer',
  'Light bulb',
  'RGB bulb',
  'Wire port',
  'Ribbon port',
  'Marker',
  'Text box',
  'Truth table',
  'Puzzles',
  'Trace game',
  'Box',
];

function placedCounts(editor: Editor): { label: string; n: number }[] {
  const counts = new Map<string, number>();
  const add = (label: string) => counts.set(label, (counts.get(label) ?? 0) + 1);
  for (const c of editor.doc.components.values()) add(partTitle(c));
  if (editor.doc.boxes.size) counts.set('Box', (counts.get('Box') ?? 0) + editor.doc.boxes.size);
  const rows: { label: string; n: number }[] = [];
  for (const label of COUNT_ORDER) {
    const n = counts.get(label);
    if (n) rows.push({ label, n });
    counts.delete(label);
  }
  for (const [label, n] of counts) if (n) rows.push({ label, n });
  return rows;
}

function partTitle(c: Component): string {
  if (isGate(c.kind)) {
    if (c.kind === 'buffer') return c.negate ? 'NOT' : 'Buffer';
    return (c.negate ? 'N' : '') + c.kind.toUpperCase();
  }
  if (c.kind === 'port') return isRibbonPort(c) || c.inputs > 1 ? 'Ribbon port' : 'Wire port';
  return KIND_LABEL[c.kind];
}

function selectionClientRect(editor: Editor): { left: number; top: number; right: number; bottom: number } | null {
  const canvas = editor.canvas?.getBoundingClientRect();
  if (!canvas) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number, w: number, h: number) => {
    const a = editor.toScreen({ x, y });
    const b = editor.toScreen({ x: x + w, y: y + h });
    minX = Math.min(minX, a.x, b.x);
    minY = Math.min(minY, a.y, b.y);
    maxX = Math.max(maxX, a.x, b.x);
    maxY = Math.max(maxY, a.y, b.y);
  };
  for (const c of editor.selectedComponents()) {
    const r = componentBounds(c);
    add(r.x, r.y, r.w, r.h);
  }
  for (const b of editor.selectedBoxes()) add(b.x, b.y, b.w, b.h);
  for (const w of editor.selectedWires()) {
    const src = editor.doc.components.get(w.from);
    const dst = editor.doc.components.get(w.to);
    const p0 = src ? pinPos(src, -1 - (w.lane ?? 0)) : null;
    const p1 = dst ? pinPos(dst, w.input) : null;
    if (p0) add(p0.x, p0.y, 0, 0);
    if (p1) add(p1.x, p1.y, 0, 0);
  }
  if (!Number.isFinite(minX)) return null;
  return {
    left: canvas.left + minX,
    top: canvas.top + minY,
    right: canvas.left + maxX,
    bottom: canvas.top + maxY,
  };
}

function screenBoxOf(r: DOMRect): ScreenBox {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** Parts near the selection, in screen space, so the menu can sit in the clearest gap. */
function nearbyObstacles(editor: Editor, anchor: ScreenBox, menuW: number, menuH: number): ScreenBox[] {
  const canvas = editor.canvas?.getBoundingClientRect();
  if (!canvas) return [];
  const z = editor.cam.zoom || 1;
  const pad = (Math.hypot(menuW, menuH) + 48) / z;
  const wx0 = editor.cam.x + (anchor.left - canvas.left) / z - pad;
  const wy0 = editor.cam.y + (anchor.top - canvas.top) / z - pad;
  const wx1 = editor.cam.x + (anchor.right - canvas.left) / z + pad;
  const wy1 = editor.cam.y + (anchor.bottom - canvas.top) / z + pad;
  const out: ScreenBox[] = [];
  for (const c of editor.doc.components.values()) {
    if (editor.selection.has(c.id)) continue;
    const s = rotatedSize(c);
    if (c.x > wx1 || c.y > wy1 || c.x + s.w < wx0 || c.y + s.h < wy0) continue;
    const a = editor.toScreen({ x: c.x, y: c.y });
    const b = editor.toScreen({ x: c.x + s.w, y: c.y + s.h });
    out.push({
      left: canvas.left + Math.min(a.x, b.x),
      top: canvas.top + Math.min(a.y, b.y),
      right: canvas.left + Math.max(a.x, b.x),
      bottom: canvas.top + Math.max(a.y, b.y),
    });
  }
  for (const node of document.querySelectorAll('.io-wrap.open .io-list, .panel')) {
    if (!(node instanceof HTMLElement)) continue;
    const r = node.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) out.push(screenBoxOf(r));
  }
  return out;
}

/** Puts the selection menu just outside the part, on the side that covers the least. */
function placeProps(editor: Editor, el: HTMLElement): void {
  const anchor = selectionClientRect(editor);
  if (!anchor) return;
  const menuW = el.offsetWidth;
  const menuH = el.offsetHeight;
  if (menuW < 2 || menuH < 2) return;
  const edge = 8;
  const dockTop = el.closest('.dock')?.getBoundingClientRect().top ?? window.innerHeight;
  const box = choosePropsBox(anchor, menuW, menuH, {
    left: edge,
    top: edge,
    right: window.innerWidth - edge,
    bottom: Math.min(window.innerHeight, dockTop) - edge,
  }, nearbyObstacles(editor, anchor, menuW, menuH));
  el.style.left = `${Math.round(box.left)}px`;
  el.style.top = `${Math.round(box.top)}px`;
}

function PropsBar({ editor }: { editor: Editor }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = editor.propsNear;
  const selected = editor.selection.size > 0;
  useLayoutEffect(() => {
    if (!near || !selected) return;
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const tick = () => {
      const node = ref.current;
      if (node) placeProps(editor, node);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [near, selected, editor]);

  const theme = editor.theme;
  const comps = editor.selectedComponents();
  const boxes = editor.selectedBoxes();
  const wires = editor.selectedWires();
  const total = comps.length + boxes.length + wires.length;
  if (!total) return null;
  const gates = comps.filter((c) => isGate(c.kind));
  const ports = comps.filter((c) => c.kind === 'port');
  const inputGates = gates.filter((g) => g.kind !== 'buffer');
  const widthParts = [...inputGates, ...ports];
  const colourable = comps.filter((c) => c.kind !== 'marker' && c.kind !== 'port' && c.kind !== 'note' && c.kind !== 'puzzles' && c.kind !== 'trace');
  const rotatable = comps.filter((c) => canRotate(c.kind));
  const markers = comps.filter((c) => c.kind === 'marker');
  const notes = comps.filter((c) => c.kind === 'note');
  const puzzles = comps.filter((c) => c.kind === 'puzzles');
  const bulbs = comps.filter((c) => c.kind === 'bulb');
  const rgbBulbs = comps.filter((c) => c.kind === 'rgb');
  const timers = comps.filter((c) => c.kind === 'timer');
  const keyable = comps.filter((c) => c.kind === 'switch' || c.kind === 'button');
  const named = total === 1 ? ((comps[0] && !isGate(comps[0].kind) ? comps[0] : null) ?? boxes[0] ?? null) : null;
  const tinted = [...markers, ...notes, ...puzzles, ...boxes];
  const title =
    total === 1
      ? comps[0]
        ? partTitle(comps[0])
        : boxes[0]
          ? 'Box'
          : wires[0]?.cable
            ? 'Ribbon cable'
            : 'Wire'
      : `${total} selected`;

  const groups: ReactNode[] = [<span className="props-title" key="title">{title}</span>];
  if (widthParts.length > 0 || gates.length > 0) {
    groups.push(
        <div className="props-group" key="inputs">
          {widthParts.length > 0 && (
            <>
              <span className="props-label">{widthParts.every((p) => p.kind === 'port') ? 'Width' : 'Inputs'}</span>
              <Stepper
                value={widthParts[0].inputs || 1}
                mixed={!widthParts.every((p) => (p.inputs || 1) === (widthParts[0].inputs || 1))}
                onChange={(n) => editor.setInputs(n)}
              />
            </>
          )}
          {inputGates.some((g) => g.inputs > INPUT_WARN) && (
            <span className="warn" title="Very large gates are fine to simulate but hard to wire and read.">
              large
            </span>
          )}
          {gates.length > 0 && (
            <button
              type="button"
              className={`chip ${gates.every((g) => g.negate) ? 'active' : ''}`}
              title="NOT bubble"
              onClick={() => editor.setNegate(!gates.every((g) => g.negate))}
            >
              NOT
            </button>
          )}
        </div>,
    );
  }
  if (ports.length > 0 && ports.every(isRibbonPort)) {
    groups.push(
          <div className="props-group" key="in-face">
            <span className="props-label">Input side</span>
            <button
              type="button"
              className={`chip ${ports.every(bundleInput) ? 'active' : ''}`}
              onClick={() => editor.setPortFace('input', true)}
            >
              Cable
            </button>
            <button
              type="button"
              className={`chip ${ports.every((p) => !bundleInput(p)) ? 'active' : ''}`}
              onClick={() => editor.setPortFace('input', false)}
            >
              Wires
            </button>
          </div>,
    );
    groups.push(
          <div className="props-group" key="out-face">
            <span className="props-label">Output side</span>
            <button
              type="button"
              className={`chip ${ports.every(bundleOutput) ? 'active' : ''}`}
              onClick={() => editor.setPortFace('output', true)}
            >
              Cable
            </button>
            <button
              type="button"
              className={`chip ${ports.every((p) => !bundleOutput(p)) ? 'active' : ''}`}
              onClick={() => editor.setPortFace('output', false)}
            >
              Wires
            </button>
          </div>,
    );
  }
  if (rgbBulbs.length > 0) {
    groups.push(
        <div className="props-group" key="rgb">
          <span className="props-label">Input</span>
          <button
            type="button"
            className={`chip ${rgbBulbs.every(bundleInput) ? 'active' : ''}`}
            onClick={() => editor.setRgbInput(true)}
          >
            Cable
          </button>
          <button
            type="button"
            className={`chip ${rgbBulbs.every((c) => !bundleInput(c)) ? 'active' : ''}`}
            onClick={() => editor.setRgbInput(false)}
          >
            Wires
          </button>
        </div>,
    );
  }
  if (timers.length === 1) {
    const timer = timers[0];
    groups.push(
      <TimingField
        key="cycle"
        label="Cycle"
        value={timer.period ?? 5}
        onCommit={(period) => editor.setTimerTiming(period, timer.pulse ?? 1)}
      />,
    );
    groups.push(
      <TimingField
        key="pulse"
        label="Pulse"
        value={timer.pulse ?? 1}
        onCommit={(pulse) => editor.setTimerTiming(timer.period ?? 5, pulse)}
      />,
    );
  }
  if (keyable.length > 0) {
    groups.push(
        <KeyBindField
          key="key"
          value={keyable[0].key ?? null}
          mixed={!keyable.every((c) => (c.key ?? null) === (keyable[0].key ?? null))}
          onChange={(code) => editor.setKeyBind(code)}
        />,
    );
  }
  if (rotatable.length > 0) {
    groups.push(
        <div className="props-group" key="turn">
          <button type="button" className="chip icon-chip" title="Rotate" onClick={() => editor.rotateSelection(1)}>
            {Icons.rotate}
          </button>
          <button type="button" className="chip icon-chip" title="Flip" onClick={() => editor.flipSelection()}>
            {Icons.flip}
          </button>
        </div>,
    );
  }
  if (colourable.length > 0) {
    groups.push(
        <div className="props-group" key="paint">
          <ColorField grow label="Outline" value={colourable[0].stroke ?? theme.stroke} onChange={(c) => editor.setStroke(c)} />
          <ColorField grow label="Fill" value={colourable[0].fill ?? theme.fill} onChange={(c) => editor.setFill(c)} />
          {bulbs.length > 0 && (
            <ColorField label="Light" value={bulbs[0].color ?? theme.bulb} onChange={(c) => editor.setColor(c)} />
          )}
          {colourable.some((c) => c.stroke || c.fill || (c.kind === 'bulb' && c.color)) && (
            <button
              type="button"
              className="chip"
              title="Theme colours"
              onClick={() => {
                editor.setStroke(null);
                editor.setFill(null);
                if (bulbs.length) editor.setColor(null);
              }}
            >
              Reset
            </button>
          )}
        </div>,
    );
  }
  if (named || tinted.length > 0) {
    groups.push(
        <div className="props-group" key="name">
          {named && (
            <input
              className="name-input"
              value={named.name}
              placeholder="Label"
              aria-label="Label"
              onChange={(e) => editor.setName(e.target.value)}
            />
          )}
          {tinted.length > 0 && (
            <ColorField
              label={notes.length && tinted.length === notes.length ? 'Background' : 'Colour'}
              value={
                tinted[0].color ??
                (!('kind' in tinted[0])
                  ? theme.box
                  : tinted[0].kind === 'note'
                    ? NOTE_BG
                    : tinted[0].kind === 'puzzles'
                      ? theme.on
                      : theme.marker)
              }
              onChange={(c) => editor.setColor(c)}
            />
          )}
        </div>,
    );
  }
  groups.push(
      <div className="props-group" key="actions">
        {(comps.length > 0 || boxes.length > 0) && (
          <button type="button" className="chip" title="Duplicate" onClick={() => editor.duplicateSelection()}>
            Duplicate
          </button>
        )}
        {boxes.length > 0 && (
          <button type="button" className="chip" title="Unbox" onClick={() => editor.unboxSelection()}>
            Unbox
          </button>
        )}
        <button type="button" className="chip danger" title="Delete" onClick={() => editor.deleteSelection()}>
          {Icons.trash}
        </button>
      </div>,
  );

  const mid = Math.ceil(groups.length / 2);
  const rows = near && groups.length > 1 ? [groups.slice(0, mid), groups.slice(mid)] : [groups];
  return (
    <div ref={ref} className={near ? 'props props-near' : 'props'} onPointerDown={(e) => e.stopPropagation()}>
      {rows.map((row, i) => (
        <div className="props-row" key={i}>
          {row}
        </div>
      ))}
    </div>
  );
}

function phaseText(phase: string): string {
  if (phase === 'gathering') return 'Building a code…';
  if (phase === 'waiting') return 'Waiting for the other person';
  if (phase === 'connecting') return 'Connecting…';
  if (phase === 'connected') return 'Connected';
  if (phase === 'failed') return 'Could not connect. This network may be blocking a direct link.';
  return 'Not connected';
}

function LivePanel({ editor }: { editor: Editor }) {
  const session = editor.session;
  const [joinCode, setJoinCode] = useState('');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    editor.toast('Code copied.');
  };
  const run = async (work: () => Promise<void>) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      if (session.role === 'guest' && session.phase !== 'connected') session.leave();
    }
  };
  return (
    <div className="panel">
      <div className="panel-title">Multiplayer</div>
      {session.role === 'idle' && (
        <>
          <p className="live-status">Host this circuit, or paste a host code to join it. No server is used.</p>
          <div className="panel-actions">
            <button type="button" onClick={() => run(() => session.startHost())}>
              Host
            </button>
          </div>
          <textarea
            className="live-code"
            value={joinCode}
            placeholder="Paste a host code"
            aria-label="Host code"
            onChange={(e) => setJoinCode(e.target.value)}
          />
          <div className="panel-actions">
            <button type="button" disabled={!joinCode.trim()} onClick={() => run(() => session.join(joinCode))}>
              Join
            </button>
          </div>
        </>
      )}
      {session.role === 'host' && (
        <>
          <p className="live-status">
            {session.peers.filter((p) => p.phase === 'connected').length} connected. Each guest needs their own code.
          </p>
          {session.peers.map((peer) => (
            <div className="live-peer" key={peer.id}>
              <p className={`live-status ${peer.phase === 'failed' ? 'failed' : ''}`}>{phaseText(peer.phase)}</p>
              {peer.offerCode && peer.phase !== 'connected' && peer.phase !== 'failed' && (
                <>
                  <textarea className="live-code" readOnly value={peer.offerCode} aria-label="Host code" />
                  <div className="panel-actions">
                    <button type="button" onClick={() => copy(peer.offerCode)}>
                      {Icons.copy} Copy code
                    </button>
                  </div>
                  <textarea
                    className="live-code"
                    value={replies[peer.id] ?? ''}
                    placeholder="Paste their reply code"
                    aria-label="Reply code"
                    onChange={(e) => setReplies((cur) => ({ ...cur, [peer.id]: e.target.value }))}
                  />
                  <div className="panel-actions">
                    <button
                      type="button"
                      disabled={!replies[peer.id]?.trim()}
                      onClick={() => run(() => session.acceptReply(peer.id, replies[peer.id] ?? ''))}
                    >
                      Connect
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
          <div className="panel-actions">
            <button type="button" onClick={() => run(() => session.addGuest())}>
              New guest
            </button>
            <button type="button" onClick={() => session.leave()}>
              Leave
            </button>
          </div>
        </>
      )}
      {session.role === 'guest' && (
        <>
          <p className={`live-status ${session.phase === 'failed' ? 'failed' : ''}`}>{phaseText(session.phase)}</p>
          {session.answerCode && session.phase !== 'connected' && session.phase !== 'failed' && (
            <>
              <p className="live-status">Send this reply code back to the host.</p>
              <textarea className="live-code" readOnly value={session.answerCode} aria-label="Reply code" />
              <div className="panel-actions">
                <button type="button" onClick={() => copy(session.answerCode)}>
                  {Icons.copy} Copy reply
                </button>
              </div>
            </>
          )}
          <div className="panel-actions">
            <button type="button" onClick={() => session.leave()}>
              Leave
            </button>
          </div>
        </>
      )}
      {error && <p className="live-status failed">{error}</p>}
    </div>
  );
}

export const SEGMENT_PRIORITY: readonly string[] = [
  'gates',
  'io',
];

export function computeOpenSegments(
  availableRoom: number,
  thinWidth: number,
  iconWidth: number,
  bodyWidths: Record<string, number>,
): Set<string> {
  const nextOpen = new Set<string>();
  let currentW = thinWidth;
  for (const id of SEGMENT_PRIORITY) {
    const bodyW = bodyWidths[id] ?? 0;
    const delta = Math.max(0, bodyW - iconWidth);
    if (currentW + delta <= availableRoom) {
      nextOpen.add(id);
      currentW += delta;
    }
  }
  return nextOpen;
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

export function Toolbar({ editor }: { editor: Editor }) {
  useEditor(editor);
  const [panel, setPanel] = useState<Panel>(null);
  const [scope, setScope] = useState<ExportScope>('all');
  const [transparent, setTransparent] = useState(false);
  const [live, setLive] = useState(true);
  const [lists, setLists] = useState({ inputs: false, outputs: false });
  const [mode, setMode] = useState<'full' | 'compact'>('full');
  const [openSegments, setOpenSegments] = useState<Set<string>>(() => new Set(SEGMENT_PRIORITY));
  const [popSeg, setPopSeg] = useState<string | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const thinRef = useRef<HTMLDivElement>(null);
  const ioMeasureRef = useRef<HTMLDivElement>(null);
  const theme = editor.theme;
  const hasSelection = editor.selection.size > 0;

  useEffect(() => {
    editor.openSave = () => setPanel('save');
    editor.openPuzzles = () => {
      setPanel('puzzles');
      setPopSeg(null);
    };
    return () => {
      editor.openSave = null;
      editor.openPuzzles = null;
    };
  }, [editor]);

  useEffect(() => {
    if (!panel) return;
    const close = (e: PointerEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) setPanel(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPanel(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [panel]);

  useEffect(() => {
    if (!hasSelection && scope === 'selection') setScope('all');
  }, [hasSelection, scope]);

  const toggle = (p: Panel) => {
    setPanel((cur) => (cur === p ? null : p));
    setPopSeg(null);
  };

  useEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    const thin = thinRef.current;
    const ioMeasure = ioMeasureRef.current;
    if (!row || !measure || !thin || !ioMeasure) return;
    const check = () => {
      let ioW = 0;
      ioMeasure.querySelectorAll('.io-toggle').forEach((el) => {
        ioW += (el as HTMLElement).offsetWidth;
      });
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const fullRoom = row.clientWidth - ioW - gap * 2;
      const shortRoom = row.clientWidth;
      const widths: Record<string, number> = {};
      row.querySelectorAll('.tb-body-probe').forEach((el) => {
        const id = (el as HTMLElement).dataset.seg;
        if (!id) return;
        widths[id] = (el as HTMLElement).offsetWidth;
      });
      const icon = thin.querySelector('.tb-btn')?.getBoundingClientRect().width ?? 40;

      if (measure.offsetWidth <= fullRoom + 1) {
        setMode('full');
        setOpenSegments((cur) => (cur.size === SEGMENT_PRIORITY.length ? cur : new Set(SEGMENT_PRIORITY)));
        setPopSeg(null);
      } else {
        setMode('compact');
        const availableRoom = shortRoom - 4;
        const nextOpen = computeOpenSegments(availableRoom, thin.offsetWidth, icon, widths);
        setOpenSegments((cur) => {
          if (setsEqual(cur, nextOpen)) return cur;
          setPopSeg((pop) => (pop && nextOpen.has(pop) ? null : pop));
          return nextOpen;
        });
      }
    };
    const ro = new ResizeObserver(check);
    ro.observe(row);
    ro.observe(measure);
    ro.observe(thin);
    ro.observe(ioMeasure);
    row.querySelectorAll('.tb-body-probe').forEach((el) => ro.observe(el));
    check();
    return () => ro.disconnect();
  }, [lists.inputs, lists.outputs, editor.gateMode]);

  useEffect(() => {
    if (!popSeg) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPopSeg(null);
    const outside = (e: PointerEvent) => {
      const host = rowRef.current?.querySelector(`[data-seg="${popSeg}"]`);
      if (host && !host.contains(e.target as Node)) setPopSeg(null);
    };
    const resize = () => setPopSeg(null);
    window.addEventListener('keydown', esc);
    window.addEventListener('pointerdown', outside);
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', esc);
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', resize);
    };
  }, [popSeg]);

  const clampPop = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.left < 8) {
      el.style.transform = `translateX(calc(-50% + ${Math.ceil(8 - rect.left)}px))`;
    } else if (rect.right > window.innerWidth - 8) {
      el.style.transform = `translateX(calc(-50% - ${Math.ceil(rect.right - (window.innerWidth - 8))}px))`;
    }
  }, []);

  const openFile = async (mode: 'tab' | 'merge') => {
    const file = await pickFile(`${FILE_EXTENSION},.json,application/json`);
    if (!file) return;
    const text = await file.text();
    setPanel(null);
    setPopSeg(null);
    if (mode === 'tab') editor.openInNewTab(text);
    else editor.loadText(text, 'merge');
  };

  const gateList = editor.gateMode === 'gcse' ? GCSE_GATES : FULL_GATES;

  const placeButton = (kind: PlaceKind) => {
    const isGcseNot = editor.gateMode === 'gcse' && kind === 'not';
    const label = isGcseNot ? 'NOT gate' : KIND_LABEL[kind];
    return (
      <button
        key={kind}
        type="button"
        className={`tb-btn place ${editor.placing === kind ? 'active' : ''}`}
        title={label}
        aria-label={label}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          if (editor.placing === kind) {
            editor.cancelPlacing();
          } else {
            editor.beginPlace(kind, e.nativeEvent);
            setPopSeg(null);
          }
        }}
      >
        <ComponentIcon
          kind={isGcseNot ? 'buffer' : kind}
          negate={isGcseNot ? true : undefined}
          theme={theme}
          wave={editor.waveSelection && editor.placing === kind}
        />
      </button>
    );
  };

  const navigation = (
    <>
      <Btn
        title="Select"
        active={editor.tool === 'select'}
        onClick={() => {
          editor.setTool('select');
          setPopSeg(null);
        }}
      >
        {Icons.select}
      </Btn>
      <Btn
        title="Pan"
        active={editor.tool === 'pan'}
        onClick={() => {
          editor.setTool('pan');
          setPopSeg(null);
        }}
      >
        {Icons.pan}
      </Btn>
    </>
  );
  const gates = <>{gateList.map(placeButton)}</>;
  const io = <>{PLACE_GROUPS[1].map(placeButton)}</>;
  const comments = <>{PLACE_GROUPS[2].map(placeButton)}</>;
  const components = <>{PLACE_GROUPS[3].map(placeButton)}</>;
  const time = (
    <>
      <Btn title="Undo" disabled={!editor.canUndo} onClick={() => editor.undo()}>
        {Icons.undo}
      </Btn>
      <Btn title="Redo" disabled={!editor.canRedo} onClick={() => editor.redo()}>
        {Icons.redo}
      </Btn>
      <Btn
        title="Fit to view"
        onClick={() => {
          editor.fitView();
          setPopSeg(null);
        }}
      >
        {Icons.fit}
      </Btn>
    </>
  );
  const menu = (
    <>
      <Btn title="Open" active={panel === 'open'} onClick={() => toggle('open')}>
        {Icons.open}
      </Btn>
      <Btn title="Save (Ctrl+S)" active={panel === 'save'} onClick={() => toggle('save')}>
        {Icons.save}
      </Btn>
      <Btn title="Theme" active={panel === 'theme'} onClick={() => toggle('theme')}>
        {Icons.theme}
      </Btn>
      <Btn title="Multiplayer" active={panel === 'live'} onClick={() => toggle('live')}>
        {Icons.people}
      </Btn>
      <Btn title="Help" active={panel === 'help'} onClick={() => toggle('help')}>
        {Icons.help}
      </Btn>
    </>
  );
  const toolbarBody = (
    <>
      {navigation}
      <Sep />
      {gates}
      <Sep />
      {io}
      <Sep />
      {comments}
      <Sep />
      {components}
      <Sep />
      {time}
      <Sep />
      {menu}
    </>
  );
  const placing = editor.placing;
  const SEGMENTS: { id: string; title: string; icon: ReactNode; active: boolean; body: ReactNode }[] = [
    { id: 'navigation', title: 'Navigation', icon: Icons.navigation, active: editor.tool === 'pan', body: navigation },
    { id: 'gates', title: 'Gates', icon: Icons.gates, active: !!placing && gateList.includes(placing), body: gates },
    { id: 'io', title: 'I/O', icon: Icons.io, active: !!placing && PLACE_GROUPS[1].includes(placing), body: io },
    { id: 'comments', title: 'Comments', icon: Icons.comments, active: !!placing && PLACE_GROUPS[2].includes(placing), body: comments },
    { id: 'components', title: 'Components', icon: Icons.components, active: !!placing && PLACE_GROUPS[3].includes(placing), body: components },
    { id: 'time', title: 'Time', icon: Icons.time, active: false, body: time },
    { id: 'menu', title: 'Menu', icon: Icons.menu, active: panel !== null && panel !== 'puzzles', body: menu },
  ];

  return (
    <div className="dock" ref={dockRef}>
      {editor.toastMessage && (
        <div className={`toast${editor.toastMessage.startsWith('Building ') ? ' building' : ''}`} role="status">
          {editor.toastMessage}
          {editor.toastAction && (
            <button
              type="button"
              className="chip"
              onClick={() => {
                editor.toastAction?.run();
                editor.toast('');
              }}
            >
              {editor.toastAction.label}
            </button>
          )}
        </div>
      )}

      {panel === 'save' && (
        <div className="panel">
          <div className="panel-title">Save</div>
          <label className="field">
            <span>Name</span>
            <input value={editor.doc.name} onChange={(e) => editor.setDocName(e.target.value)} />
          </label>
          <div className="seg">
            <button type="button" className={scope === 'all' ? 'active' : ''} onClick={() => setScope('all')}>
              Whole project
            </button>
            <button
              type="button"
              className={scope === 'selection' ? 'active' : ''}
              disabled={!hasSelection}
              onClick={() => setScope('selection')}
            >
              Selection only
            </button>
          </div>
          <div className="seg">
            <button type="button" className={transparent ? '' : 'active'} onClick={() => setTransparent(false)}>
              Solid background
            </button>
            <button type="button" className={transparent ? 'active' : ''} onClick={() => setTransparent(true)}>
              Transparent background
            </button>
          </div>
          <div className="seg">
            <button type="button" className={live ? 'active' : ''} onClick={() => setLive(true)}>
              Simulation on
            </button>
            <button type="button" className={live ? '' : 'active'} onClick={() => setLive(false)}>
              Simulation off
            </button>
          </div>
          <div className="panel-actions column">
            <button type="button" onClick={() => editor.exportAs('project', scope)}>
              Project file ({FILE_EXTENSION})
            </button>
            <button type="button" onClick={() => editor.exportAs('svg', scope, { transparent, live })}>
              SVG image
            </button>
            <button type="button" onClick={() => editor.exportAs('png', scope, { transparent, live })}>
              PNG image
            </button>
          </div>
        </div>
      )}

      {panel === 'open' && (
        <div className="panel open-panel">
          <div className="panel-title">Open</div>
          <div className="open-big">
            <button type="button" onClick={() => openFile('tab')}>
              {Icons.newTab}
              <b>Open project</b>
              <span>in a new tab</span>
            </button>
            <button type="button" onClick={() => openFile('merge')}>
              {Icons.add}
              <b>Add to project</b>
              <span>into this one</span>
            </button>
          </div>
          <button
            type="button"
            className="open-wide"
            onClick={() => {
              setPanel(null);
              editor.openInNewTab(null);
            }}
          >
            <span>{Icons.blank} New blank project</span>
          </button>
          <div className="panel-sub">Examples</div>
          <Examples editor={editor} onPicked={() => setPanel(null)} />
        </div>
      )}

      {panel === 'puzzles' && (
        <div className="panel open-panel">
          <Examples editor={editor} onPicked={() => setPanel(null)} group="Puzzles" />
        </div>
      )}

      {panel === 'theme' && (
        <div className="panel">
          <div className="panel-title">Theme</div>
          <div className="themes">
            {THEMES.map((t) => {
              const cols = wireColors('preview', t);
              return (
                <button
                  type="button"
                  key={t.id}
                  className={`theme-card ${t.id === theme.id ? 'active' : ''}`}
                  onClick={() => editor.setTheme(t.id)}
                >
                  <svg viewBox="-24 -4 110 48" style={{ background: t.bg }} aria-hidden="true">
                    <path d="M-20 10C-10 10 -10 10 0 10" stroke={cols.glow} strokeWidth="8" fill="none" />
                    <path d="M-20 10C-10 10 -10 10 0 10" stroke={cols.on} strokeWidth="3" fill="none" />
                    <path d="M-20 30H0" stroke={wireColors('other', t).off} strokeWidth="3" />
                    <path d="M0 0H30A20 20 0 0 1 30 40H0Z" fill={t.fill} stroke={t.stroke} strokeWidth="3" />
                    <path d="M50 20H80" stroke={t.stroke} strokeWidth="3" />
                  </svg>
                  <span>{t.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {panel === 'live' && <LivePanel editor={editor} />}

      {panel === 'help' && (
        <div className="panel help">
          <div className="panel-title">Controls</div>
          <div className="wire-style">
            <span>Gate catalogue</span>
            <div className="seg">
              <button
                type="button"
                className={editor.gateMode === 'gcse' ? 'active' : ''}
                onClick={() => editor.setGateMode('gcse')}
              >
                GCSE
              </button>
              <button
                type="button"
                className={editor.gateMode === 'full' ? 'active' : ''}
                onClick={() => editor.setGateMode('full')}
              >
                FULL
              </button>
            </div>
          </div>
          <div className="wire-style">
            <span>Wires</span>
            <div className="seg">
              <button type="button" className={editor.wireStyle === 'curve' ? 'active' : ''} onClick={() => editor.setWireStyle('curve')}>Bendy</button>
              <button type="button" className={editor.wireStyle === 'avoid' ? 'active' : ''} onClick={() => editor.setWireStyle('avoid')}>Bendy + avoid</button>
              <button type="button" className={editor.wireStyle === 'square' ? 'active' : ''} onClick={() => editor.setWireStyle('square')}>Square</button>
            </div>
          </div>
          <div className="wire-style">
            <span>Selection</span>
            <div className="seg">
              <button type="button" className={!editor.waveSelection ? 'active' : ''} title="Blue square outline" onClick={() => editor.setWaveSelection(false)}>Blue box</button>
              <button type="button" className={editor.waveSelection ? 'active' : ''} title="Colour wave" onClick={() => editor.setWaveSelection(true)}>Colour wave</button>
            </div>
          </div>
          <div className="wire-style">
            <span>Component menu</span>
            <div className="seg">
              <button type="button" className={!editor.propsNear ? 'active' : ''} onClick={() => editor.setPropsNear(false)}>Above toolbar</button>
              <button type="button" className={editor.propsNear ? 'active' : ''} onClick={() => editor.setPropsNear(true)}>Around part</button>
            </div>
          </div>
          <div className="panel-sub">Placed</div>
          {(() => {
            const rows = placedCounts(editor);
            const total = rows.reduce((sum, row) => sum + row.n, 0);
            if (!total) return <p className="placed-empty">Nothing placed yet.</p>;
            return (
              <div className="part-counts">
                {rows.map((row) => (
                  <div key={row.label}>
                    <span>{row.label}</span>
                    <b>{row.n}</b>
                  </div>
                ))}
                <div className="part-total">
                  <span>Total</span>
                  <b>{total}</b>
                </div>
              </div>
            );
          })()}
          <ul className="keys">
            <li><b>Drag</b> a part from the toolbar, or click it then click the canvas</li>
            <li><b>Drag from a pin</b> to wire it; on a touchscreen, hold the pin first. Drop on empty space to add a connected part</li>
            <li><b>Drag from a wired input</b> to move or remove that wire</li>
            <li><b>Click the knob</b> of a switch to toggle it, or hold a button's knob to press it. <b>Double-click</b>, or click the housing, to select it. Select one and set a <b>Key</b> to control it from the keyboard</li>
            <li><b>Drag the NOT bubble</b> onto a gate to invert it</li>
            <li><b>Two fingers</b> to pan and <b>pinch</b> to zoom. A second finger cancels a one-finger drag. With a mouse, <b>wheel</b> zooms and <b>right-drag</b> pans</li>
            <li><b>Right-click</b> or <b>hold</b> for the add menu. On a touchscreen, one finger on empty space pans, and a hold then a drag selects a box</li>
            <li><b>Click inside a box</b> to select it; <b>drag its edges or corners</b> to resize</li>
            <li><b>Box</b> with items selected wraps them in a box; wires through its walls get connectors you can label and slide</li>
            <li><b>Shift</b>+click / drag to add to the selection</li>
            <li><kbd>R</kbd> rotate, <kbd>M</kbd> flip, <kbd>+</kbd>/<kbd>-</kbd> inputs, <kbd>N</kbd> NOT, <kbd>F</kbd> fit view</li>
            <li><kbd>Ctrl</kbd>+<kbd>Z</kbd>/<kbd>Y</kbd> undo/redo, <kbd>Ctrl</kbd>+<kbd>C</kbd>/<kbd>V</kbd>/<kbd>D</kbd> copy/paste/duplicate, <kbd>Ctrl</kbd>+<kbd>S</kbd> save</li>
          </ul>
          <div className="panel-actions">
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(formatGuide);
                editor.toast('Format guide copied to the clipboard.');
              }}
            >
              {Icons.copy} Copy guide
            </button>
            <button
              type="button"
              className="full-accent"
              onClick={() => window.open('https://luckycowmoo.github.io/', '_blank', 'noopener,noreferrer')}
            >
              Other projects
            </button>
          </div>
        </div>
      )}

      <PropsBar editor={editor} />

      <div className={`tb-row${mode === 'full' ? '' : ' compact'}`} ref={rowRef}>
        <div className="io-measure" ref={ioMeasureRef} aria-hidden="true">
          <button type="button" className="io-toggle" tabIndex={-1}>
            {Icons.inputs}
            <span>{editor.ioList('inputs').length}</span>
            <span className="io-chevron">{Icons.chevron}</span>
          </button>
          <button type="button" className="io-toggle" tabIndex={-1}>
            {Icons.outputs}
            <span>{editor.ioList('outputs').length}</span>
            <span className="io-chevron">{Icons.chevron}</span>
          </button>
        </div>
        <div className="toolbar tb-measure" ref={measureRef} aria-hidden="true">
          {toolbarBody}
        </div>
        <div className="toolbar tb-measure" ref={thinRef} aria-hidden="true">
          {SEGMENTS.map((seg, i) => (
            <Fragment key={seg.id}>
              {i > 0 && <Sep />}
              <Btn title={seg.title}>{seg.icon}</Btn>
            </Fragment>
          ))}
        </div>
        {SEGMENTS.map((seg) => (
          <div className="tb-body-probe" data-seg={seg.id} key={seg.id} aria-hidden="true">
            {seg.body}
          </div>
        ))}
        {mode === 'full' && (
          <SideList
            editor={editor}
            which="inputs"
            open={lists.inputs}
            onToggle={() => setLists((l) => ({ ...l, inputs: !l.inputs }))}
          />
        )}
        <div
          className={`toolbar${mode === 'full' ? '' : ' compact'}`}
          role="toolbar"
          aria-label="Circuit Maker tools"
        >
          {mode === 'full'
            ? toolbarBody
            : SEGMENTS.map((seg, i) => {
                const isOpen = openSegments.has(seg.id);
                const isPop = popSeg === seg.id && !isOpen;
                return (
                  <Fragment key={seg.id}>
                    {i > 0 && <Sep />}
                    <div
                      className={`tb-slot${isOpen ? ' open' : ''} ${!isOpen ? 'tb-seg' : ''}`}
                      data-seg={seg.id}
                      onPointerDown={!isOpen ? (e) => e.stopPropagation() : undefined}
                    >
                      {!isOpen && (
                        <Btn
                          title={seg.title}
                          active={isPop || seg.active}
                          onClick={() => {
                            setPopSeg((cur) => (cur === seg.id ? null : seg.id));
                          }}
                        >
                          {seg.icon}
                        </Btn>
                      )}
                      {isOpen && (
                        <div className="tb-group">
                          {seg.body}
                        </div>
                      )}
                      {isPop && (
                        <div className="surface tb-pop" ref={clampPop}>
                          {seg.body}
                        </div>
                      )}
                    </div>
                  </Fragment>
                );
              })}
        </div>
        {mode === 'full' && (
          <SideList
            editor={editor}
            which="outputs"
            open={lists.outputs}
            onToggle={() => setLists((l) => ({ ...l, outputs: !l.outputs }))}
          />
        )}
      </div>
    </div>
  );
}
