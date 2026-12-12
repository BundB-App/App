// Bestand richtig halten (Review 2026-12-12):
// 1. Inventur mit Stichtag in der Vergangenheit rechnet gegen den Bestand am Stichtag, spätere Buchungen bleiben.
// 2. Veranstaltung löschen bucht entnommene Ware nicht zurück.
// 3. „Aus Lager entnehmen“ auf zwei Geräten gleichzeitig zieht nur einmal ab (feste IDs).
import { assert, ok, device, syncNow, done, seedRealData } from './harness.mjs';

seedRealData();
const A = await device(); const pa = A.page;

// Testartikel: am 01.11. 10 Stück, vor 2 Tagen 3 entnommen → heute 7
const T = await pa.evaluate(() => {
  const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  const a = put('articles', { id: uid(), name: 'Testware Review', unit: 'Stück', unitPl: 'Stück', kind: 'ware', category: 'Test', desc: '', min: 0, lastPrice: 0 });
  put('movements', { id: uid(), articleId: a.id, qty: 10, type: 'manual', date: d(40), note: 'Start' });
  put('movements', { id: uid(), articleId: a.id, qty: -3, type: 'manual', date: d(2), note: 'Entnahme' });
  persist(); return { id: a.id, stich: d(10), future: d(-3) };
});
const stock = (p, at) => p.evaluate(([id, at]) => stockMap(at)[id] || 0, [T.id, at]);
assert.equal(await stock(pa), 7); assert.equal(await stock(pa, T.stich), 10); ok('Testartikel: heute 7, am Stichtag 10');

// --- 1. Inventur
await pa.evaluate(() => { view = 'inventur'; render(); });
await pa.fill('#invDate', T.future); await pa.dispatchEvent('#invDate', 'change');
assert.notEqual(await pa.inputValue('#invDate'), T.future); ok('Stichtag in der Zukunft wird abgelehnt');
await pa.fill('#invDate', T.stich); await pa.dispatchEvent('#invDate', 'change');
assert.equal(await pa.inputValue('#invDate'), T.stich); ok('Gewählter Stichtag bleibt beim Neuzeichnen stehen');
await pa.evaluate(id => { invCounts[id] = '8'; render(); }, T.id);
await pa.click('[data-act=bookInv]');
assert.equal(await stock(pa, T.stich), 8, 'am Stichtag gezählt 8');
assert.equal(await stock(pa), 5, 'Entnahme nach dem Stichtag bleibt erhalten (8 − 3)');
assert.match(await pa.textContent('#toast, .toast').catch(() => ''), /spätere Buchungen|Differenz/);
ok('Inventur zum Stichtag: −2 am Stichtag, spätere Entnahme bleibt → heute 5 (vorher wäre es 8 gewesen)');

// --- 3. zwei Geräte entnehmen gleichzeitig
const evId = await pa.evaluate(id => {
  const e = put('ekEvents', { id: uid(), name: 'Review-Fest', date: today(), party: '', offerNo: '', file: '', note: '' });
  put('ekLines', { id: uid(), eventId: e.id, desc: 'Testware', qty: 2, unit: 'Stück', articleId: id, how: 'manuell', src: 'manuell', pos: 1 });
  persist(); return e.id;
}, T.id);
await syncNow(pa);
const B = await device({ viewport: { width: 390, height: 844 } }); const pb = B.page;
assert.equal(await stock(pb), 5); ok('Gerät B hat den Stand');
await pa.evaluate(id => ekTake(id, true), evId);
await pb.evaluate(id => ekTake(id, true), evId);
await syncNow(pa); await syncNow(pb); await syncNow(pa);
const took = p => p.evaluate(id => ekTookMv(id).length, evId);
assert.equal(await took(pa), 1); assert.equal(await took(pb), 1);
assert.equal(await stock(pa), 3); assert.equal(await stock(pb), 3);
ok('Beide Geräte entnehmen: nach dem Sync nur 1 Buchung, Bestand 5 → 3 (vorher 1)');

// Zurücknehmen und erneut entnehmen nutzt dieselbe ID wieder
await pa.evaluate(id => { ekUntake(id); ekTake(id, true); }, evId);
assert.equal(await took(pa), 1); assert.equal(await stock(pa), 3); ok('Zurücknehmen + neu entnehmen: weiterhin 1 Buchung');

// --- 2. Veranstaltung löschen
await pa.evaluate(id => { ekId = id; view = 'ekEvent'; render(); }, evId);
await pa.click('[data-act=ekDel]'); await pa.click('[data-act=ekDel]');
assert.equal(await pa.evaluate(id => !!ES.ekEvents[id].deleted, evId), true);
assert.equal(await took(pa), 1); assert.equal(await stock(pa), 3);
await syncNow(pa); await syncNow(pb); assert.equal(await stock(pb), 3);
ok('Veranstaltung gelöscht: Ware bleibt ausgebucht (Bestand 3), auch auf Gerät B');

await done();
