import test from 'node:test';
import assert from 'node:assert/strict';
import { comandaBoard, comandaItem } from '../src/lib/comanda.js';

const now = new Date(2026, 10, 14, 21, 0).getTime();
const at = (minutesAgo, extra = {}) => ({ id: extra.id || `o${minutesAgo}`, created_at: new Date(now - minutesAgo * 60000).toISOString(), items: [], ...extra });

test('la comanda deja fuera pagos sin confirmar y rechazados', () => {
  const orders = [
    at(5, { id: 'a', status: 'Pago confirmado' }),
    at(3, { id: 'b', status: 'Pedido recibido' }),
    at(2, { id: 'c', status: 'Pedido rechazado' }),
    at(9, { id: 'd', status: 'En preparación' }),
  ];
  const board = comandaBoard(orders, { now });
  assert.deepEqual(board.tickets.map(t => t.order.id), ['d', 'a']);
  assert.equal(board.counts.new, 1); assert.equal(board.counts.cooking, 1);
});

test('filtra por modalidad y muestra entregados de hoy solo si se piden', () => {
  const orders = [
    at(5, { id: 'a', status: 'Pago confirmado', fulfillment: 'delivery' }),
    at(6, { id: 'b', status: 'Listo para servir' }),
    at(30, { id: 'c', status: 'Pedido entregado' }),
    at(60 * 30, { id: 'd', status: 'Pedido entregado' }),
  ];
  assert.deepEqual(comandaBoard(orders, { now, mode: 'delivery' }).tickets.map(t => t.order.id), ['a']);
  assert.deepEqual(comandaBoard(orders, { now, mode: 'pickup' }).tickets.map(t => t.order.id), ['b']);
  const withDone = comandaBoard(orders, { now, lanes: ['new', 'ready', 'done'] });
  assert.deepEqual(withDone.tickets.map(t => t.order.id), ['b', 'a', 'c']);
  assert.equal(withDone.counts.done, 1);
});

test('marca atrasados según el tiempo de espera', () => {
  const [ticket] = comandaBoard([at(25, { status: 'En preparación' })], { now }).tickets;
  assert.equal(ticket.minutes, 25); assert.equal(ticket.late, true);
});

test('cada producto trae sus especificaciones y la nota aparte', () => {
  const item = comandaItem({ quantity: 2, product: { name: 'Doble' }, variant: 'Doble', burger_choices: ['Cheese', 'Bacon'], selections: [{ label: 'Extra hamburguesa', value: '1 × Tocino' }], note: ' sin cebolla ' });
  assert.deepEqual(item, { quantity: 2, name: 'Doble', details: ['Doble', 'Hamburguesas: Cheese, Bacon', 'Extra hamburguesa: 1 × Tocino'], note: 'sin cebolla' });
  assert.deepEqual(comandaItem({ name: 'Bebida', variant: { label: 'Normal' } }).details, []);
});
