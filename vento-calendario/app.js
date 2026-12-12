'use strict';

const byId = id => document.getElementById(id);
const money = new Intl.NumberFormat('es-MX', {style: 'currency', currency: 'MXN'});
const readable = new Intl.DateTimeFormat('es-MX', {dateStyle: 'medium', timeZone: 'UTC'});
const format = cents => cents == null ? '—' : money.format(cents / 100);
const iso = date => date.toISOString().slice(0, 10);
const parse = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && iso(date) === value ? date : null;
};
const addDays = (date, days) => new Date(+date + days * 86400000);
const label = model => model.name + ' · ' + model.year;

let models = [];
let cutoffEdited = false;

function nextMonth(date) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const limit = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + 1, Math.min(date.getUTCDate(), limit)));
}

function resetDates() {
  const start = parse(byId('inicio').value);
  if (!start) return;
  const saturday = addDays(start, 7 + (6 - start.getUTCDay() + 7) % 7);
  byId('segundo').value = iso(saturday);
  byId('segundo').min = iso(addDays(start, 1));
  if (!cutoffEdited) byId('corte').value = iso(addDays(nextMonth(start), -1));
}

function getDates() {
  const start = parse(byId('inicio').value);
  const second = parse(byId('segundo').value);
  const cutoff = parse(byId('corte').value);
  if (!start || !second || !cutoff) throw Error('Completa las tres fechas.');
  if (second <= start || second.getUTCDay() !== 6) {
    throw Error('El segundo abono debe caer en un sábado posterior al inicio.');
  }
  const dates = [start];
  for (let i = 0; i < 25; i++) dates.push(addDays(second, i * 7));
  return {dates, cutoff, monthEnd: addDays(nextMonth(start), -1)};
}

function calculate(model, dates, monthEnd, cutoff) {
  const down = model.amount * 10;
  const weekly = model.weekly * 100;
  const monthCount = dates.filter(date => date <= monthEnd).length;
  const cutoffCount = dates.filter(date => date <= cutoff).length;
  return {
    down, weekly, monthCount, cutoffCount,
    inicial: down + weekly,
    mes: down + monthCount * weekly,
    corte: cutoffCount ? down + cutoffCount * weekly : 0,
    total: down + 26 * weekly,
  };
}

function cell(row, value) {
  const td = row.insertCell();
  td.textContent = value;
  return td;
}

function metric(id, value, detail = '') {
  byId(id).textContent = format(value);
  byId('detalle-' + id.replace('pagado', 'corte')).textContent = detail;
}

function render() {
  const status = byId('estado');
  let timeline;
  try {
    timeline = getDates();
    status.textContent = '';
    status.classList.remove('error');
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('error');
  }
  const selected = Number(byId('modelo').value || -1);
  const kind = byId('tipo').value;
  const query = byId('buscar').value.trim().toLocaleLowerCase('es-MX');
  const sort = byId('orden').value;
  const data = models.map((model, id) => ({
    model, id, quote: timeline && model.weekly != null
      ? calculate(model, timeline.dates, timeline.monthEnd, timeline.cutoff) : null,
  }));
  const shown = data
    .filter(({model}) => (!kind || model.type === kind) && label(model).toLocaleLowerCase('es-MX').includes(query))
    .sort((a, b) => (a.quote?.[sort] ?? Infinity) - (b.quote?.[sort] ?? Infinity) || a.id - b.id);
  byId('conteo').textContent = shown.length + ' de ' + models.length + ' versiones' +
    (timeline ? ' · primer mes hasta el ' + readable.format(timeline.monthEnd) + ', inclusive' : '');
  const body = byId('catalogo');
  body.replaceChildren();
  for (const {model, id, quote} of shown) {
    const row = body.insertRow();
    row.setAttribute('aria-current', String(id === selected));
    const name = cell(row, '');
    const button = document.createElement('button');
    button.className = 'pick';
    button.type = 'button';
    button.textContent = label(model);
    button.addEventListener('click', () => {
      byId('modelo').value = String(id);
      render();
      byId('modelo').focus();
    });
    const meta = document.createElement('span');
    meta.className = 'kind';
    meta.textContent = model.type + (model.weekly == null ? ' · Sin plazo publicado a 26 semanas' : '');
    name.append(button, meta);
    cell(row, format(model.amount * 100));
    cell(row, format(model.weekly == null ? null : model.amount * 10));
    cell(row, format(model.weekly == null ? null : model.weekly * 100));
    for (const key of ['inicial', 'mes', 'corte', 'total']) cell(row, format(quote?.[key]));
  }
  const calendar = byId('calendario');
  calendar.replaceChildren();
  const selection = data[selected];
  const quote = selection?.quote;
  if (!quote) {
    for (const id of ['inicial', 'mes', 'pagado', 'total']) metric(id, null);
    byId('nombre-calendario').textContent = selection?.model.weekly == null && selection
      ? 'Vento Credit no publicó un plazo de 26 semanas para ' + label(selection.model) + '.' : '';
    return;
  }
  const {dates, cutoff} = timeline;
  metric('inicial', quote.inicial, format(quote.down) + ' de enganche + primer abono');
  metric('mes', quote.mes, 'Enganche y ' + quote.monthCount + ' abono(s)');
  metric('pagado', quote.corte, quote.cutoffCount ? 'Enganche y ' + quote.cutoffCount + ' abono(s)' : 'Antes del inicio');
  metric('total', quote.total, format(quote.weekly) + ' por semana');
  byId('nombre-calendario').textContent = label(selection.model) + ' · en verde los movimientos incluidos hasta el ' + readable.format(cutoff);
  const events = [{date: dates[0], title: 'Enganche estimado', value: quote.down}];
  dates.forEach((date, index) => events.push({date, title: 'Abono ' + (index + 1) + ' de 26', value: quote.weekly}));
  let cumulative = 0;
  for (const event of events) {
    const row = calendar.insertRow();
    row.classList.toggle('en-corte', event.date <= cutoff);
    cell(row, readable.format(event.date));
    cell(row, event.title);
    cell(row, format(event.value));
    cumulative += event.value;
    cell(row, format(cumulative));
  }
}

const mexicoToday = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts();
const dateParts = Object.fromEntries(mexicoToday.map(part => [part.type, part.value]));
byId('inicio').value = [dateParts.year, dateParts.month, dateParts.day].join('-');
resetDates();
byId('inicio').addEventListener('change', () => { resetDates(); if (models.length) render(); });
byId('corte').addEventListener('change', () => { cutoffEdited = true; if (models.length) render(); });
for (const id of ['modelo', 'segundo', 'tipo', 'orden']) byId(id).addEventListener('change', () => { if (models.length) render(); });
byId('buscar').addEventListener('input', () => { if (models.length) render(); });

fetch('cotizaciones.json')
  .then(response => {
    if (!response.ok) throw Error('No se pudo cargar el catálogo.');
    return response.json();
  })
  .then(data => {
    models = data.models;
    const selector = byId('modelo');
    models.forEach((model, id) => selector.add(new Option(label(model), String(id))));
    selector.disabled = false;
    byId('fuente').textContent += ' · Consulta del ' + readable.format(parse(data.date));
    render();
  })
  .catch(() => {
    byId('estado').textContent = 'No se pudo cargar el catálogo. Recarga la página para volver a intentar.';
    byId('estado').classList.add('error');
  });
