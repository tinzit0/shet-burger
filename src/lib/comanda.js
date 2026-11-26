import { getOrderStage, isAwaitingPayment, isDeliveryOrder, isRejectedOrder } from './orderStatus.js';
import { isLate, minutesSince } from './insights.js';

// Pantalla de comanda: qué ve la cocina de cada pedido y en qué orden.
// Todo sale de los pedidos ya cargados en el panel.

export const COMANDA_LANES = [
  { id: 'new', stage: 0, label: 'Nueva', action: 'EMPEZAR PREPARACIÓN' },
  { id: 'cooking', stage: 1, label: 'En preparación', action: 'MARCAR LISTA' },
  { id: 'ready', stage: 2, label: 'Lista', action: null },
  { id: 'done', stage: 3, label: 'Entregada', action: null },
];

export const laneOf = order => COMANDA_LANES.find(lane => lane.stage === getOrderStage(order)) || COMANDA_LANES[0];

const variantText = item => typeof item.variant === 'string' ? item.variant : item.variant?.label || item.variant?.name || '';

// Cada producto con sus especificaciones en líneas cortas, listas para leer de lejos.
export function comandaItem(item) {
  const details = [];
  const variant = variantText(item);
  if (variant && !/^(normal|única|unica|simple)$/i.test(variant)) details.push(variant);
  if (item.burger_choices?.length) details.push(`Hamburguesas: ${item.burger_choices.join(', ')}`);
  for (const selection of item.selections || []) if (selection?.label && selection?.value) details.push(`${selection.label}: ${selection.value}`);
  return {
    quantity: Number(item.quantity) || 1,
    name: item.product?.name || item.name || 'Producto',
    details,
    note: String(item.note || '').trim(),
  };
}

const startOfDay = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const createdAt = order => new Date(order.created_at || Date.now()).getTime();

// Pedidos de la comanda: pagados y sin entregar, del más antiguo al más nuevo.
// Los entregados solo aparecen si se piden, y solo los de hoy.
export function comandaBoard(orders, { now = Date.now(), mode = 'all', lanes = ['new', 'cooking', 'ready'] } = {}) {
  const today = startOfDay(now);
  const list = orders
    .filter(order => !isAwaitingPayment(order) && !isRejectedOrder(order) && !order.cancelled)
    .map(order => ({ order, lane: laneOf(order) }))
    .filter(({ order, lane }) => lane.id !== 'done' || createdAt(order) >= today);
  const counts = Object.fromEntries(COMANDA_LANES.map(lane => [lane.id, list.filter(entry => entry.lane.id === lane.id).length]));
  const tickets = list
    .filter(({ order, lane }) => lanes.includes(lane.id) && (mode === 'all' || (mode === 'delivery') === isDeliveryOrder(order)))
    .sort((a, b) => (a.lane.id === 'done') - (b.lane.id === 'done') || (a.lane.id === 'done' ? createdAt(b.order) - createdAt(a.order) : createdAt(a.order) - createdAt(b.order)))
    .map(({ order, lane }) => ({
      order,
      lane,
      minutes: minutesSince(order, now),
      late: isLate(order, now),
      delivery: isDeliveryOrder(order),
      items: (order.items || []).map(comandaItem),
    }));
  return { tickets, counts };
}
