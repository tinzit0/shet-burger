import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, BadgeCheck, Bike, Check, ChefHat, Clock3, Maximize2, Minimize2, Printer, ShoppingBag, StickyNote } from 'lucide-react';
import { COMANDA_LANES, comandaBoard } from '../lib/comanda';
import { ORDER_STAGES } from '../lib/orderStatus';
import { displayDeliveryAddress } from '../lib/delivery';
import { useNow } from './AdminInsights';

// Preferencias de la pantalla (filtros, tamaño) y los productos tachados se guardan
// en este dispositivo: así la tablet de cocina recuerda cómo la dejó el dueño.
const PREFS_KEY = 'shet-comanda-prefs', CHECKS_KEY = 'shet-comanda-checks';
const DEFAULT_PREFS = { mode: 'all', lanes: ['new', 'cooking', 'ready'], size: 'md' };
const SIZES = [['sm', 'Compacta'], ['md', 'Normal'], ['lg', 'Grande']];
const LANE_NAMES = { new: 'Nuevas', cooking: 'Preparando', ready: 'Listas', done: 'Entregadas' };
const MODES = [['all', 'Todos'], ['delivery', 'Delivery'], ['pickup', 'Retiro']];
const readJson = (key, fallback) => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return fallback; } };
const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

const clock = value => new Date(value || Date.now()).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false });
const nameOf = order => order.customer?.name || order.customer_name || 'Cliente';
const numberOf = order => {
  const raw = String(order.order_number || order.id || '');
  // SHET-LX3K9-AB12 → #AB12: el sufijo basta para cantarlo en cocina.
  return raw.startsWith('SHET-') ? raw.split('-').pop() : raw.slice(-6);
};

export default function AdminComanda({ orders, pendingPayments = 0, onAdvance, busyId, onOpenOrder, onGoConfirm }) {
  const now = useNow(15000);
  const [prefs, setPrefs] = useState(() => readJson(PREFS_KEY, DEFAULT_PREFS));
  const [checks, setChecks] = useState(() => readJson(CHECKS_KEY, {}));
  const [full, setFull] = useState(false), [printing, setPrinting] = useState(null);
  const root = useRef(null);

  const board = useMemo(() => comandaBoard(orders, { now, mode: prefs.mode, lanes: prefs.lanes }), [orders, now, prefs.mode, prefs.lanes]);
  const save = next => { setPrefs(next); writeJson(PREFS_KEY, next); };
  const toggleLane = id => {
    const lanes = prefs.lanes.includes(id) ? prefs.lanes.filter(lane => lane !== id) : [...prefs.lanes, id];
    if (lanes.length) save({ ...prefs, lanes });
  };

  // Los tachados de pedidos que ya salieron de la comanda se olvidan.
  useEffect(() => {
    const alive = new Set(orders.map(order => String(order.id)));
    const kept = Object.fromEntries(Object.entries(checks).filter(([id]) => alive.has(id)));
    if (Object.keys(kept).length !== Object.keys(checks).length) { setChecks(kept); writeJson(CHECKS_KEY, kept); }
  }, [orders]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleItem = (orderId, index) => setChecks(current => {
    const list = current[orderId] || [], nextList = list.includes(index) ? list.filter(i => i !== index) : [...list, index];
    const next = { ...current, [orderId]: nextList };
    writeJson(CHECKS_KEY, next);
    return next;
  });

  // Pantalla completa real cuando el navegador la permite; si no (iPhone), modo a pantalla entera por CSS.
  useEffect(() => {
    // Si el navegador sale de pantalla completa (Esc, gesto), la comanda vuelve a su sitio.
    const sync = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  useEffect(() => {
    if (!full) return;
    const onKey = event => { if (event.key === 'Escape' && !document.fullscreenElement) setFull(false); };
    window.addEventListener('keydown', onKey);
    document.documentElement.classList.add('comanda-locked');
    return () => { window.removeEventListener('keydown', onKey); document.documentElement.classList.remove('comanda-locked'); };
  }, [full]);
  const toggleFull = async () => {
    if (full) { if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); setFull(false); return; }
    setFull(true);
    if (root.current?.requestFullscreen) await root.current.requestFullscreen().catch(() => {});
  };

  // Imprime solo la comanda elegida (impresora térmica o PDF).
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done, { once: true });
    const id = requestAnimationFrame(() => window.print());
    return () => { cancelAnimationFrame(id); window.removeEventListener('afterprint', done); };
  }, [printing]);

  const lateCount = board.tickets.filter(ticket => ticket.late).length;
  const filtersOn = (prefs.mode !== 'all' ? 1 : 0) + (prefs.lanes.join() !== DEFAULT_PREFS.lanes.join() ? 1 : 0);

  return <section ref={root} className={`comanda is-${prefs.size}${full ? ' is-full' : ''}`} aria-label="Comanda de cocina">
    <header className="comanda-bar">
      <div className="comanda-bar__title">
        <ChefHat aria-hidden="true"/>
        <div><h2>Comanda</h2><p><span className="comanda-live" aria-hidden="true"/>En vivo · {clock(now)}</p></div>
      </div>
      {lateCount > 0 && <span className="comanda-late" role="status"><AlertTriangle aria-hidden="true"/><b>{lateCount}</b> {lateCount === 1 ? 'atrasada' : 'atrasadas'}</span>}
      <button type="button" className="comanda-full" onClick={toggleFull} aria-pressed={full} aria-label={full ? 'Salir de pantalla completa' : 'Pantalla completa'} title={full ? 'Salir de pantalla completa' : 'Pantalla completa'}>
        {full ? <Minimize2 aria-hidden="true"/> : <Maximize2 aria-hidden="true"/>}<span>{full ? 'Salir' : 'Pantalla completa'}</span>
      </button>
    </header>

    {/* Contadores y filtro de estado en uno: cada casilla muestra cuántos hay y se toca para mostrar u ocultar. */}
    <div className="comanda-lanes" role="group" aria-label="Estados visibles en la comanda">
      {COMANDA_LANES.map(lane => <button type="button" key={lane.id} className={`is-${lane.id}`} aria-pressed={prefs.lanes.includes(lane.id)} onClick={() => toggleLane(lane.id)}
        aria-label={`${LANE_NAMES[lane.id]}: ${board.counts[lane.id]}`}>
        <b>{board.counts[lane.id]}</b><span><i aria-hidden="true"/>{LANE_NAMES[lane.id]}</span>
      </button>)}
    </div>

    <div className="comanda-filters">
      <div className="comanda-seg comanda-seg--mode" role="group" aria-label="Modalidad">
        {MODES.map(([id, label]) => <button type="button" key={id} aria-pressed={prefs.mode === id} onClick={() => save({ ...prefs, mode: id })}>{label}</button>)}
      </div>
      <div className="comanda-seg comanda-seg--size" role="group" aria-label="Tamaño de letra">
        {SIZES.map(([id, label]) => <button type="button" key={id} className={`is-${id}`} aria-pressed={prefs.size === id} aria-label={`Letra ${label.toLowerCase()}`} title={`Letra ${label.toLowerCase()}`} onClick={() => save({ ...prefs, size: id })}>A</button>)}
      </div>
      {filtersOn > 0 && <button type="button" className="comanda-reset" onClick={() => save({ ...DEFAULT_PREFS, size: prefs.size })}>Limpiar filtros</button>}
    </div>

    {pendingPayments > 0 && <button type="button" className="comanda-payments" onClick={onGoConfirm}>
      <BadgeCheck aria-hidden="true"/><span><b>{pendingPayments}</b> {pendingPayments === 1 ? 'pago espera' : 'pagos esperan'} confirmación antes de entrar a la comanda</span><em>REVISAR</em>
    </button>}

    {!board.tickets.length ? <div className="comanda-empty">
      <ChefHat aria-hidden="true"/><h3>Plancha libre.</h3><p>{filtersOn ? 'No hay pedidos con estos filtros.' : 'Los pedidos aparecen aquí apenas confirmas el pago.'}</p>
    </div> : <div className="comanda-grid">
      {board.tickets.map(ticket => <Ticket key={ticket.order.id} ticket={ticket} checked={checks[ticket.order.id] || []} busy={busyId === ticket.order.id}
        printing={printing?.order.id === ticket.order.id} onToggleItem={index => toggleItem(ticket.order.id, index)}
        onAdvance={next => onAdvance(ticket.order, next)} onOpen={full ? null : () => onOpenOrder(ticket.order)} onPrint={() => setPrinting(ticket)}/>)}
    </div>}
    {printing && createPortal(<PrintTicket ticket={printing}/>, document.body)}
  </section>;
}

function Ticket({ ticket, checked, busy, onToggleItem, onAdvance, onOpen, onPrint }) {
  const { order, lane, minutes, late, delivery, items } = ticket;
  const next = lane.stage < 3 ? ORDER_STAGES[lane.stage + 1] : null;
  const allChecked = items.length > 0 && items.every((_, i) => checked.includes(i));
  const action = lane.id === 'ready' ? (delivery ? 'SALIÓ A REPARTO' : 'ENTREGADA AL CLIENTE') : lane.action;
  const units = items.reduce((sum, item) => sum + item.quantity, 0);
  const address = delivery ? displayDeliveryAddress(order.customer?.address || order.address || '') : '';
  return <article className={`comanda-ticket is-${lane.id}${late ? ' is-late' : ''}`} aria-label={`Pedido ${numberOf(order)}, ${lane.label}`}>
    <header>
      <div className="comanda-ticket__row">
        {onOpen ? <button type="button" className="comanda-ticket__number" onClick={onOpen} title="Ver detalle del pedido">#{numberOf(order)}</button> : <span className="comanda-ticket__number">#{numberOf(order)}</span>}
        <span className="comanda-ticket__timer"><Clock3 aria-hidden="true"/>{lane.id === 'done' ? clock(order.created_at) : `${minutes} min`}</span>
      </div>
      <div className="comanda-ticket__row">
        <span className="comanda-ticket__mode">{delivery ? <Bike aria-hidden="true"/> : <ShoppingBag aria-hidden="true"/>}{delivery ? 'Delivery' : 'Retiro'}</span>
        <span className="comanda-ticket__state">{late ? 'ATRASADA' : lane.label}</span>
      </div>
      <div className="comanda-ticket__row comanda-ticket__meta">
        <strong>{nameOf(order)}</strong>
        <span>{clock(order.created_at)} · {units} {units === 1 ? 'producto' : 'productos'}</span>
      </div>
    </header>

    <ul className="comanda-items">
      {items.map((item, index) => {
        const done = checked.includes(index);
        return <li key={index}>
          <button type="button" className={done ? 'is-done' : ''} aria-pressed={done} onClick={() => onToggleItem(index)} disabled={lane.id === 'done'}>
            <span className="comanda-check" aria-hidden="true">{done && <Check/>}</span>
            <span className="comanda-item">
              <span className="comanda-item__name"><b>{item.quantity}×</b> {item.name}</span>
              {item.details.map((detail, i) => <span className="comanda-item__detail" key={i}>{detail}</span>)}
            </span>
          </button>
          {item.note && <p className="comanda-item__note"><StickyNote aria-hidden="true"/>{item.note}</p>}
        </li>;
      })}
    </ul>

    {address && <p className="comanda-ticket__address">{address}</p>}

    <footer>
      {action && next ? <button type="button" className={`comanda-advance is-${lane.id}${allChecked && lane.id === 'cooking' ? ' is-ready' : ''}`} disabled={busy} onClick={() => onAdvance(next)}>
        {busy ? 'GUARDANDO…' : action}
      </button> : <span className="comanda-ticket__closed"><Check aria-hidden="true"/> Pedido cerrado</span>}
      <button type="button" className="comanda-icon" onClick={onPrint} aria-label={`Imprimir comanda ${numberOf(order)}`} title="Imprimir comanda"><Printer/></button>
    </footer>
  </article>;
}

// Versión en papel: blanco y negro, ancho de boleta térmica (80 mm).
function PrintTicket({ ticket }) {
  const { order, delivery, items } = ticket;
  return <div className="comanda-print" aria-hidden="true">
    <p className="comanda-print__brand">SHET BURGER · COMANDA</p>
    <h1>#{numberOf(order)}</h1>
    <p><strong>{delivery ? 'DELIVERY' : 'RETIRO'}</strong> · {clock(order.created_at)}</p>
    <p>{nameOf(order)}{(order.customer?.phone || order.customer_phone) ? ` · ${order.customer?.phone || order.customer_phone}` : ''}</p>
    {delivery && <p>{displayDeliveryAddress(order.customer?.address || order.address || '')}</p>}
    <hr/>
    {items.map((item, index) => <div className="comanda-print__item" key={index}>
      <strong>{item.quantity} × {item.name}</strong>
      {item.details.map((detail, i) => <span key={i}>- {detail}</span>)}
      {item.note && <span className="comanda-print__note">NOTA: {item.note}</span>}
    </div>)}
    <hr/>
    <p>Impreso {clock(Date.now())}</p>
  </div>;
}
